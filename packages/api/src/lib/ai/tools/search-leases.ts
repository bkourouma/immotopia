import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { RentalLeaseStatus } from '@prisma/client';
import { t } from '../../../i18n';
import { listLeases } from '../../../services/rental-lease-service';
import { getPropertyForTenant } from '../../../utils/property-tenant-guard';
import type { CopilotToolContext, CopilotToolDefinition, LeaseCardItem } from '../contracts';
import { tenantPath } from './list-helpers';
import {
  assertToolPermission,
  clampPageSize,
  isoDay,
  MAX_DISPLAY_ROWS,
  MAX_TOOL_ITEMS,
  outcome,
  sampleResult
} from './tool-utils';

const PERMISSION = 'RENTAL_LEASES_VIEW';
const PAGE_SIZE = 100;
/** Parcours maximal quand on filtre en mémoire sur le nom du locataire. */
const MAX_SCANNED_PAGES = 10;

const inputSchema = z
  .object({
    // Vides ou absents = lister tous les baux : aucun minimum de caractères.
    leaseNumber: z.string().trim().max(60).optional(),
    renterName: z.string().trim().max(100).optional(),
    propertyId: z.string().guid().optional(),
    status: z.nativeEnum(RentalLeaseStatus).optional(),
    limit: z.number().int().min(1).max(MAX_DISPLAY_ROWS).optional(),
    page: z.number().int().min(1).max(10_000).optional()
  })
  .strict();

interface LeaseRow {
  id: string;
  lease_number: string;
  status: string;
  currency: string;
  rent_amount: { toString(): string } | string | number;
  start_date: Date | string;
  property?: { internalReference?: string; title?: string } | null;
  primaryRenter?: { user?: { fullName?: string | null } | null } | null;
}

const normalize = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const statusLabels = (): Record<RentalLeaseStatus, string> => ({
  DRAFT: t('Brouillon'),
  ACTIVE: t('Actif'),
  SUSPENDED: t('Suspendu'),
  ENDED: t('Terminé'),
  CANCELED: t('Annulé')
});

/**
 * Au-delà de `MAX_TOOL_ITEMS` baux, un tableau remplace les cartes. `page` est
 * absent quand le total n'est qu'un minimum : le tableau ne l'annonce pas.
 */
function leaseTable(
  ctx: CopilotToolContext,
  items: LeaseCardItem[],
  page: { total: number; offset: number } | undefined,
  truncated: boolean
) {
  const statuses = statusLabels();
  return {
    type: 'artifact' as const,
    artifact: {
      id: randomUUID(),
      kind: 'table' as const,
      title: t('Baux'),
      columns: [
        { key: 'leaseNumber', label: t('Numéro de bail'), linkKey: 'href' },
        { key: 'property', label: t('Bien') },
        { key: 'renter', label: t('Locataire') },
        { key: 'status', label: t('Statut') },
        { key: 'rent', label: t('Loyer'), type: 'currency' as const },
        { key: 'currency', label: t('Devise') },
        { key: 'startDate', label: t('Date de début'), type: 'date' as const }
      ],
      rows: items.map(item => ({
        leaseNumber: item.leaseNumber,
        property: item.propertyLabel,
        renter: item.renterName,
        status: statuses[item.status as RentalLeaseStatus] ?? item.status,
        rent: Number(item.rentAmount),
        currency: item.currency,
        startDate: item.startDate,
        href: tenantPath(ctx) + '/rental/leases/' + item.id
      })),
      truncated,
      ...(page ? { page } : {})
    }
  };
}

export const searchLeasesTool: CopilotToolDefinition<typeof inputSchema> = {
  name: 'search_leases',
  description:
    "Liste ou retrouve les baux de l'agence. SANS aucun filtre, renvoie directement la liste des baux ; numéro de bail (recherche partielle), nom du locataire, bien et statut sont facultatifs. Ne demande JAMAIS de nom ou de numéro à l'utilisateur pour lister. Affiche jusqu'à 100 baux par page avec le total (tableau au-delà de 10) ; tu n'en lis qu'un échantillon. S'il en reste : nextPage. Si totalIsMinimum est vrai, le total n'est qu'un minimum : dis « au moins ».",
  inputSchema,
  jsonSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      leaseNumber: { type: 'string', description: 'Numéro de bail, en tout ou partie (ex. « L-00012 »).' },
      renterName: { type: 'string', description: 'Nom du locataire principal, en tout ou partie.' },
      propertyId: { type: 'string', format: 'uuid', description: "Identifiant d'un bien de l'agence." },
      status: { type: 'string', enum: Object.values(RentalLeaseStatus) },
      limit: {
        type: 'integer',
        minimum: 1,
        maximum: MAX_DISPLAY_ROWS,
        description: `Baux affichés à l’utilisateur par page (${MAX_DISPLAY_ROWS} par défaut et au maximum).`
      },
      page: {
        type: 'integer',
        minimum: 1,
        description: 'Page à lire (1 par défaut) ; reprendre nextPage du résultat précédent.'
      }
    }
  },
  requiredPermission: PERMISSION,
  feature: 'RENTAL',
  kind: 'read',
  async execute(input, ctx) {
    assertToolPermission(ctx, PERMISSION);
    const limit = clampPageSize(input.limit);
    const page = input.page ?? 1;
    const offset = (page - 1) * limit;
    if (input.propertyId) await getPropertyForTenant(input.propertyId, ctx.tenantId);

    const filters = { status: input.status, propertyId: input.propertyId, search: input.leaseNumber };
    const wanted = input.renterName ? normalize(input.renterName) : null;
    let rows: LeaseRow[] = [];
    let total = 0;
    // Faux quand le filtre en mémoire n'a pas parcouru tous les baux : total minimal.
    let exact = true;

    if (!wanted) {
      const { data, pagination } = await listLeases(ctx.tenantId, filters, { page, limit });
      rows = data as unknown as LeaseRow[];
      total = pagination?.total ?? offset + rows.length;
    } else {
      // Pas de recherche par locataire côté service : filtre en mémoire, parcours borné.
      const matches: LeaseRow[] = [];
      exact = false;
      for (let scanned = 1; scanned <= MAX_SCANNED_PAGES && !exact; scanned += 1) {
        const { data, pagination } = await listLeases(ctx.tenantId, filters, { page: scanned, limit: PAGE_SIZE });
        for (const lease of data as unknown as LeaseRow[]) {
          const name = lease.primaryRenter?.user?.fullName;
          if (name && normalize(name).includes(wanted)) matches.push(lease);
        }
        exact = scanned >= pagination.totalPages;
      }
      total = matches.length;
      rows = matches.slice(offset, offset + limit);
    }

    const cards: LeaseCardItem[] = rows.slice(0, limit).map(lease => ({
      id: lease.id,
      leaseNumber: lease.lease_number,
      status: lease.status,
      propertyLabel: lease.property ? `${lease.property.internalReference ?? ''} — ${lease.property.title ?? ''}` : '',
      renterName: lease.primaryRenter?.user?.fullName ?? null,
      rentAmount: String(lease.rent_amount),
      currency: lease.currency,
      startDate: isoDay(lease.start_date) ?? ''
    }));

    const more = offset + cards.length < total;
    const truncated = !exact || more;
    const { modelResult, items } = sampleResult(
      {
        total,
        ...(exact
          ? {}
          : {
              totalIsMinimum: true,
              warning:
                'Recherche par locataire incomplète : total est un minimum. Propose de préciser le numéro de bail, le bien ou le statut.'
            }),
        offset,
        page,
        truncated,
        nextPage: more ? page + 1 : null
      },
      cards,
      `page et limit (au plus ${MAX_TOOL_ITEMS}) permettent de lire d’autres lignes.`
    );

    // Seuls les baux que le MODÈLE lit sont « vus » (défense contre l'injection).
    for (const item of items) ctx.seenLeaseIds.add(item.id);

    return outcome(
      modelResult,
      cards.length > MAX_TOOL_ITEMS
        ? leaseTable(ctx, cards, exact ? { total, offset } : undefined, truncated)
        : { type: 'lease_results', items: cards }
    );
  }
};
