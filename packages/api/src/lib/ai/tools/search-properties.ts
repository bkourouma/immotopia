import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { PropertyStatus, PropertyType, PropertyTransactionMode } from '@prisma/client';
import { t } from '../../../i18n';
import { listProperties } from '../../../services/property-service';
import type { CopilotToolContext, CopilotToolDefinition, PropertyCardItem } from '../contracts';
import { tenantPath } from './list-helpers';
import {
  assertToolPermission,
  clampPageSize,
  MAX_DISPLAY_ROWS,
  MAX_TOOL_ITEMS,
  outcome,
  sampleResult
} from './tool-utils';

const PERMISSION = 'PROPERTIES_VIEW';

const inputSchema = z
  .object({
    // Vide ou absent = lister tous les biens : aucun minimum de caractères.
    q: z.string().trim().max(100).optional(),
    city: z.string().trim().max(100).optional(),
    propertyType: z.nativeEnum(PropertyType).optional(),
    status: z.nativeEnum(PropertyStatus).optional(),
    transactionMode: z.nativeEnum(PropertyTransactionMode).optional(),
    minPrice: z.number().nonnegative().optional(),
    maxPrice: z.number().nonnegative().optional(),
    minBedrooms: z.number().int().min(0).max(50).optional(),
    limit: z.number().int().min(1).max(MAX_DISPLAY_ROWS).optional(),
    page: z.number().int().min(1).max(10_000).optional()
  })
  .strict();

/** Champs lus sur un bien de `listProperties` — le reste (propriétaire, e-mail…) est ignoré. */
interface PropertyRow {
  id: string;
  internalReference: string;
  title: string;
  propertyType: string;
  status: string;
  locationZone: string | null;
  address: string;
  price: number | null;
  currency: string;
  bedrooms: number | null;
  surfaceArea: number | null;
  media?: Array<{ fileUrl: string | null }>;
}

const typeLabels = (): Record<PropertyType, string> => ({
  APPARTEMENT: t('Appartement'),
  MAISON_VILLA: t('Maison / Villa'),
  STUDIO: t('Studio'),
  DUPLEX_TRIPLEX: t('Duplex / Triplex'),
  CHAMBRE_COLOCATION: t('Chambre / Colocation'),
  BUREAU: t('Bureau'),
  BOUTIQUE_COMMERCIAL: t('Boutique / Commercial'),
  ENTREPOT_INDUSTRIEL: t('Entrepôt / Industriel'),
  TERRAIN: t('Terrain'),
  IMMEUBLE: t('Immeuble'),
  PARKING_BOX: t('Parking / Box'),
  LOT_PROGRAMME_NEUF: t('Lot programme neuf')
});

const statusLabels = (): Record<PropertyStatus, string> => ({
  DRAFT: t('Brouillon'),
  UNDER_REVIEW: t('En révision'),
  AVAILABLE: t('Disponible'),
  RESERVED: t('Réservé'),
  UNDER_OFFER: t('Sous offre'),
  RENTED: t('Loué'),
  SOLD: t('Vendu'),
  ARCHIVED: t('Archivé')
});

/** Au-delà de `MAX_TOOL_ITEMS` biens, un tableau remplace les cartes. */
function propertyTable(
  ctx: CopilotToolContext,
  items: PropertyCardItem[],
  page: { total: number; offset: number },
  truncated: boolean
) {
  const types = typeLabels();
  const statuses = statusLabels();
  return {
    type: 'artifact' as const,
    artifact: {
      id: randomUUID(),
      kind: 'table' as const,
      title: t('Biens'),
      columns: [
        { key: 'reference', label: t('Référence'), linkKey: 'href' },
        { key: 'title', label: t('Titre') },
        { key: 'type', label: t('Type') },
        { key: 'status', label: t('Statut') },
        { key: 'zone', label: t('Zone') },
        { key: 'price', label: t('Prix'), type: 'currency' as const },
        { key: 'currency', label: t('Devise') },
        { key: 'bedrooms', label: t('Chambres'), type: 'number' as const }
      ],
      rows: items.map(item => ({
        reference: item.internalReference,
        title: item.title,
        type: types[item.propertyType as PropertyType] ?? item.propertyType,
        status: statuses[item.status as PropertyStatus] ?? item.status,
        zone: item.locationZone,
        price: item.price === null ? null : Number(item.price),
        currency: item.currency,
        bedrooms: item.bedrooms,
        href: tenantPath(ctx) + '/properties/' + item.id
      })),
      truncated,
      page
    }
  };
}

export const searchPropertiesTool: CopilotToolDefinition<typeof inputSchema> = {
  name: 'search_properties',
  description:
    "Liste ou recherche les biens immobiliers de l'agence. SANS aucun filtre (ni q), renvoie directement la liste des biens ; q, commune ou zone, type, statut, prix et chambres sont facultatifs. Ne demande JAMAIS de nom à l'utilisateur pour lister. Affiche jusqu'à 100 biens par page avec le total exact (tableau au-delà de 10) ; tu n'en lis qu'un échantillon. truncated indique s'il en reste (page suivante : nextPage).",
  inputSchema,
  jsonSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      q: { type: 'string', description: 'Texte libre : titre, adresse ou référence interne.' },
      city: { type: 'string', description: "Commune ou zone (cherchée dans l'adresse et la zone)." },
      propertyType: { type: 'string', enum: Object.values(PropertyType) },
      status: { type: 'string', enum: Object.values(PropertyStatus) },
      transactionMode: { type: 'string', enum: Object.values(PropertyTransactionMode) },
      minPrice: { type: 'number', minimum: 0 },
      maxPrice: { type: 'number', minimum: 0 },
      minBedrooms: { type: 'integer', minimum: 0 },
      limit: {
        type: 'integer',
        minimum: 1,
        maximum: MAX_DISPLAY_ROWS,
        description: `Biens affichés à l’utilisateur par page (${MAX_DISPLAY_ROWS} par défaut et au maximum).`
      },
      page: {
        type: 'integer',
        minimum: 1,
        description: 'Page à lire (1 par défaut) ; reprendre nextPage du résultat précédent.'
      }
    }
  },
  requiredPermission: PERMISSION,
  feature: 'CORE',
  kind: 'read',
  async execute(input, ctx) {
    assertToolPermission(ctx, PERMISSION);
    const limit = clampPageSize(input.limit);
    const page = input.page ?? 1;
    const { properties, total } = await listProperties(ctx.tenantId, ctx.userId, {
      q: input.q || undefined,
      city: input.city || undefined,
      propertyType: input.propertyType,
      status: input.status,
      transactionMode: input.transactionMode,
      minPrice: input.minPrice,
      maxPrice: input.maxPrice,
      minBedrooms: input.minBedrooms,
      // Borné à l'agence dans la requête : total et pagination restent justes.
      excludePublicListings: true,
      page,
      limit
    });

    const rows = properties as unknown as PropertyRow[];

    const items: PropertyCardItem[] = rows.map(p => ({
      id: p.id,
      internalReference: p.internalReference,
      title: p.title,
      propertyType: p.propertyType,
      status: p.status,
      locationZone: p.locationZone ?? null,
      address: p.address,
      price: p.price ?? null,
      currency: p.currency,
      bedrooms: p.bedrooms ?? null,
      surfaceArea: p.surfaceArea ?? null,
      thumbnailUrl: p.media?.[0]?.fileUrl ?? null
    }));

    const offset = (page - 1) * limit;
    const truncated = offset + items.length < total;
    const { modelResult } = sampleResult(
      { total, offset, page, truncated, nextPage: truncated ? page + 1 : null },
      items.map(({ thumbnailUrl: _thumbnail, ...rest }) => rest),
      `page et limit (au plus ${MAX_TOOL_ITEMS}) permettent de lire d’autres lignes.`
    );
    return outcome(
      modelResult,
      items.length > MAX_TOOL_ITEMS
        ? propertyTable(ctx, items, { total, offset }, truncated)
        : { type: 'property_results', items, total }
    );
  }
};
