import { z } from 'zod';
import { t } from '../../../i18n';
import { NotFoundError } from '../../../middleware/error-middleware';
import { prisma } from '../../../utils/database';
import type { CopilotToolDefinition } from '../contracts';
import {
  containsText,
  displayPage,
  listFields,
  listJsonProperties,
  pageArgs,
  searchTerm,
  tenantPath
} from './list-helpers';
import { assertToolPermission, isoDay } from './tool-utils';

/**
 * Listings « opérations » : fournisseurs et assemblées générales. Aucune
 * recherche n'est exigée ; aucune coordonnée (téléphone, e-mail) ni donnée
 * financière n'est lue ni renvoyée.
 */

const SUPPLIER_KINDS = ['MATERIALS', 'SERVICES', 'MIXED'] as const;
const MEETING_STATUSES = ['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] as const;

const suppliersSchema = z
  .object({ ...listFields, kind: z.enum(SUPPLIER_KINDS).optional(), activeOnly: z.boolean().optional() })
  .strict();

export const listSuppliersTool: CopilotToolDefinition<typeof suppliersSchema> = {
  name: 'list_suppliers',
  description:
    'Liste les fournisseurs de l’agence (nom, type, actif). SANS q renvoie directement la liste ; ne demande JAMAIS de nom à l’utilisateur pour lister. Filtres facultatifs : kind (MATERIALS, SERVICES, MIXED), activeOnly (true = fournisseurs actifs seulement). q cherche dans le nom. Pagination par offset/nextOffset ; total exact.',
  inputSchema: suppliersSchema,
  jsonSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      ...listJsonProperties,
      kind: { type: 'string', enum: [...SUPPLIER_KINDS] },
      activeOnly: { type: 'boolean', description: 'true = seulement les fournisseurs actifs ; défaut : tous.' }
    }
  },
  requiredPermission: 'FINANCE_ACCOUNTS_READ',
  feature: 'CORE',
  kind: 'read',
  async execute(input, ctx) {
    assertToolPermission(ctx, 'FINANCE_ACCOUNTS_READ');
    const page = pageArgs(input);
    const q = searchTerm(input.q);
    const where = {
      tenantId: ctx.tenantId,
      ...(input.kind ? { kind: input.kind } : {}),
      ...(input.activeOnly ? { isActive: true } : {}),
      ...(q ? { OR: [{ name: containsText(q) }] } : {})
    };
    const [rows, total] = await Promise.all([
      prisma.supplier.findMany({
        where,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true, kind: true, isActive: true },
        skip: page.offset,
        take: page.limit
      }),
      prisma.supplier.count({ where })
    ]);
    const kinds = { MATERIALS: t('Matériaux'), SERVICES: t('Services'), MIXED: t('Mixte') };
    return displayPage(
      t('Fournisseurs'),
      [
        { key: 'name', label: t('Fournisseur') },
        { key: 'kind', label: t('Type') },
        { key: 'isActive', label: t('Actif') }
      ],
      rows.map(row => ({
        id: row.id,
        name: row.name,
        kind: kinds[row.kind],
        isActive: row.isActive ? t('Oui') : t('Non')
      })),
      { ...page, total }
    );
  }
};

const meetingsSchema = z
  .object({
    ...listFields,
    syndicateId: z.string().guid().optional(),
    status: z.enum(MEETING_STATUSES).optional()
  })
  .strict();

export const listGeneralMeetingsTool: CopilotToolDefinition<typeof meetingsSchema> = {
  name: 'list_general_meetings',
  description:
    'Liste les assemblées générales des copropriétés de l’agence (copropriété, type, date prévue, statut), les plus récentes d’abord. SANS q renvoie directement la liste ; ne demande JAMAIS de nom à l’utilisateur pour lister. Filtres facultatifs : syndicateId (une copropriété) et status (PLANNED, IN_PROGRESS, COMPLETED, CANCELLED). q cherche dans le nom de la copropriété et le lieu. Pagination par offset/nextOffset ; total exact.',
  inputSchema: meetingsSchema,
  jsonSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      ...listJsonProperties,
      syndicateId: { type: 'string', format: 'uuid' },
      status: { type: 'string', enum: [...MEETING_STATUSES] }
    }
  },
  requiredPermission: 'SYNDIC_VIEW',
  feature: 'SYNDIC',
  kind: 'read',
  async execute(input, ctx) {
    assertToolPermission(ctx, 'SYNDIC_VIEW');
    const page = pageArgs(input);
    const q = searchTerm(input.q);
    // Comme l’application, une copropriété en liquidation est introuvable.
    const listed = { tenantId: ctx.tenantId, status: { not: 'IN_LIQUIDATION' as const } };
    if (
      input.syndicateId &&
      !(await prisma.syndicate.findFirst({ where: { id: input.syndicateId, ...listed }, select: { id: true } }))
    ) {
      throw new NotFoundError(t('Copropriété introuvable ou inaccessible.'));
    }
    const where = {
      syndicate: { ...listed, ...(input.syndicateId ? { id: input.syndicateId } : {}) },
      ...(input.status ? { status: input.status } : {}),
      ...(q ? { OR: [{ syndicate: { name: containsText(q) } }, { location: containsText(q) }] } : {})
    };
    const [rows, total] = await Promise.all([
      prisma.generalMeeting.findMany({
        where,
        orderBy: [{ scheduledAt: 'desc' }, { id: 'asc' }],
        select: {
          id: true,
          type: true,
          scheduledAt: true,
          status: true,
          syndicate: { select: { id: true, name: true } }
        },
        skip: page.offset,
        take: page.limit
      }),
      prisma.generalMeeting.count({ where })
    ]);
    const types = { ORDINARY: t('Ordinaire'), EXTRAORDINARY: t('Extraordinaire') };
    const statuses = {
      PLANNED: t('Planifiée'),
      IN_PROGRESS: t('En cours'),
      COMPLETED: t('Terminée'),
      CANCELLED: t('Annulée')
    };
    return displayPage(
      t('Assemblées générales'),
      [
        { key: 'syndicateName', label: t('Copropriété'), linkKey: 'href' },
        { key: 'type', label: t('Type') },
        { key: 'scheduledAt', label: t('Date prévue') },
        { key: 'status', label: t('Statut') }
      ],
      rows.map(row => ({
        id: row.id,
        syndicateId: row.syndicate.id,
        syndicateName: row.syndicate.name,
        type: types[row.type],
        scheduledAt: isoDay(row.scheduledAt),
        status: statuses[row.status],
        href: tenantPath(ctx) + '/syndics/' + row.syndicate.id + '/assemblees/' + row.id
      })),
      { ...page, total }
    );
  }
};
