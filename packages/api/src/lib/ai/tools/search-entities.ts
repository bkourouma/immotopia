import { z } from 'zod';
import { t } from '../../../i18n';
import { prisma } from '../../../utils/database';
import { propertyTenantWhere } from '../../../utils/property-tenant-guard';
import { mandateNumber } from '../../sales/numbering';
import type { CopilotToolDefinition } from '../contracts';
import {
  containsText,
  displayPage,
  listFields,
  listJsonProperties,
  listJsonSchema,
  pageArgs,
  searchTerm,
  tenantPath
} from './list-helpers';
import { assertToolPermission } from './tool-utils';

const searchSchema = z.object(listFields).strict();
const lotsSchema = z.object({ ...listFields, syndicateId: z.string().guid().optional() }).strict();
const lotsJsonSchema = {
  ...listJsonSchema,
  properties: { ...listJsonProperties, syndicateId: { type: 'string', format: 'uuid' } }
};
const uuid = z.string().guid();
const NO_NAME_NEEDED =
  ' Ne demande JAMAIS de nom à l’utilisateur pour lister : appelle l’outil sans q, puis pagine avec offset (nextOffset).';

export const searchSyndicatesTool: CopilotToolDefinition<typeof searchSchema> = {
  name: 'search_syndicates',
  description:
    'Liste ou recherche les copropriétés de l’agence. SANS q : renvoie directement la liste (triée par nom, paginée par offset, total exact). q (facultatif) filtre par nom, immatriculation ou référence cadastrale. Renvoie les identifiants utiles aux analyses syndic.' +
    NO_NAME_NEEDED,
  inputSchema: searchSchema,
  jsonSchema: listJsonSchema,
  requiredPermission: 'SYNDIC_VIEW',
  feature: 'SYNDIC',
  kind: 'read',
  async execute(input, ctx) {
    assertToolPermission(ctx, 'SYNDIC_VIEW');
    const q = searchTerm(input.q);
    const text = q ? containsText(q) : undefined;
    const page = pageArgs(input);
    const where = {
      tenantId: ctx.tenantId,
      status: { not: 'IN_LIQUIDATION' as const },
      ...(text ? { OR: [{ name: text }, { registrationNo: text }, { cadastralReference: text }] } : {})
    };
    const [total, rows] = await Promise.all([
      prisma.syndicate.count({ where }),
      prisma.syndicate.findMany({
        where,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true, registrationNo: true, cadastralReference: true },
        skip: page.offset,
        take: page.limit
      })
    ]);
    return displayPage(
      t('Copropriétés'),
      [
        { key: 'name', label: t('Copropriété'), linkKey: 'href' },
        { key: 'registrationNo', label: t('Immatriculation') },
        { key: 'cadastralReference', label: t('Référence cadastrale') }
      ],
      rows.map(row => ({ ...row, href: tenantPath(ctx) + '/syndics/' + row.id })),
      { ...page, total }
    );
  }
};

export const searchSyndicateLotsTool: CopilotToolDefinition<typeof lotsSchema> = {
  name: 'search_syndicate_lots',
  description:
    'Liste ou recherche les lots des copropriétés de l’agence. SANS q : renvoie directement la liste (triée par numéro de lot, paginée par offset, total exact). q (facultatif) filtre par numéro de lot (un seul caractère = numéro exact) ou par titre ou référence du bien lié. Avec syndicateId, limite à cette copropriété. Renvoie le lot et sa copropriété.' +
    NO_NAME_NEEDED,
  inputSchema: lotsSchema,
  jsonSchema: lotsJsonSchema,
  requiredPermission: 'SYNDIC_VIEW',
  feature: 'SYNDIC',
  kind: 'read',
  async execute(input, ctx) {
    assertToolPermission(ctx, 'SYNDIC_VIEW');
    const q = searchTerm(input.q);
    const text = q ? containsText(q) : undefined;
    const page = pageArgs(input);
    const where = {
      syndicate: { tenantId: ctx.tenantId, id: input.syndicateId, status: { not: 'IN_LIQUIDATION' as const } },
      ...(q && text
        ? {
            OR: [
              { lotNumber: q.length === 1 ? { equals: q, mode: 'insensitive' as const } : text },
              { property: { ...propertyTenantWhere(ctx.tenantId), OR: [{ title: text }, { internalReference: text }] } }
            ]
          }
        : {})
    };
    const [total, rows] = await Promise.all([
      prisma.syndicateLot.count({ where }),
      prisma.syndicateLot.findMany({
        where,
        orderBy: [{ lotNumber: 'asc' }, { id: 'asc' }],
        select: { id: true, lotNumber: true, lotType: true, syndicate: { select: { id: true, name: true } } },
        skip: page.offset,
        take: page.limit
      })
    ]);
    const lotTypes = {
      APARTMENT: t('Appartement'),
      PARKING: t('Parking'),
      CELLAR: t('Cave'),
      OFFICE: t('Bureau'),
      COMMERCIAL: t('Local commercial'),
      OTHER: t('Autre')
    };
    return displayPage(
      t('Lots de copropriété'),
      [
        { key: 'lotNumber', label: t('Numéro de lot'), linkKey: 'href' },
        { key: 'syndicateName', label: t('Copropriété') },
        { key: 'lotType', label: t('Type de lot') }
      ],
      rows.map(({ syndicate, ...row }) => ({
        ...row,
        lotType: lotTypes[row.lotType],
        syndicateId: syndicate.id,
        syndicateName: syndicate.name,
        href: tenantPath(ctx) + '/syndics/' + syndicate.id + '/lots'
      })),
      { ...page, total }
    );
  }
};

export const searchSaleMandatesTool: CopilotToolDefinition<typeof searchSchema> = {
  name: 'search_sale_mandates',
  description:
    'Liste ou recherche les mandats de vente de l’agence, tous statuts confondus. SANS q : renvoie directement la liste (du plus récent au plus ancien, paginée par offset, total exact). q (facultatif) filtre par numéro complet MV-AAAA-NNNN, préfixe MV-AAAA, titre ou référence du bien.' +
    NO_NAME_NEEDED,
  inputSchema: searchSchema,
  jsonSchema: listJsonSchema,
  requiredPermission: 'CRM_DEALS_VIEW',
  feature: 'SALES',
  kind: 'read',
  async execute(input, ctx) {
    assertToolPermission(ctx, 'CRM_DEALS_VIEW');
    const q = searchTerm(input.q);
    const text = q ? containsText(q) : undefined;
    const number = q ? /^MV-(\d{4})(?:-(\d{1,10}))?$/i.exec(q) : null;
    const sequence = number?.[2] ? Number(number[2]) : undefined;
    const page = pageArgs(input);
    const where = {
      tenantId: ctx.tenantId,
      property: propertyTenantWhere(ctx.tenantId),
      ...(text
        ? {
            OR: [
              ...(number && (sequence === undefined || sequence <= 2_147_483_647)
                ? [{ year: Number(number[1]), sequence }]
                : []),
              { property: { OR: [{ title: text }, { internalReference: text }] } }
            ]
          }
        : {})
    };
    const [total, rows] = await Promise.all([
      prisma.saleMandate.count({ where }),
      prisma.saleMandate.findMany({
        where,
        orderBy: [{ year: 'desc' }, { sequence: 'desc' }, { id: 'asc' }],
        select: { id: true, year: true, sequence: true, status: true, property: { select: { id: true, title: true } } },
        skip: page.offset,
        take: page.limit
      })
    ]);
    const statuses = { ACTIVE: t('Actif'), REVOKED: t('Révoqué'), COMPLETED: t('Terminé') };
    return displayPage(
      t('Mandats de vente'),
      [
        { key: 'number', label: t('Mandat'), linkKey: 'href' },
        { key: 'propertyName', label: t('Bien') },
        { key: 'status', label: t('Statut') }
      ],
      rows.map(row => ({
        id: row.id,
        status: statuses[row.status],
        propertyId: row.property.id,
        propertyName: row.property.title,
        number: mandateNumber(row.year, row.sequence),
        href: tenantPath(ctx) + '/sales/mandates/' + row.id
      })),
      { ...page, total }
    );
  }
};

export const searchConstructionSitesTool: CopilotToolDefinition<typeof searchSchema> = {
  name: 'search_construction_sites',
  description:
    'Liste ou recherche les chantiers de l’agence. SANS q : renvoie directement la liste (triée par nom, paginée par offset, total exact). q (facultatif) filtre par nom, zone, identifiant exact ou référence du bien lié. Renvoie les identifiants utiles aux analyses de construction.' +
    NO_NAME_NEEDED,
  inputSchema: searchSchema,
  jsonSchema: listJsonSchema,
  requiredPermission: 'FINANCE_ACCOUNTS_READ',
  feature: 'CONSTRUCTION',
  kind: 'read',
  async execute(input, ctx) {
    assertToolPermission(ctx, 'FINANCE_ACCOUNTS_READ');
    const q = searchTerm(input.q);
    const text = q ? containsText(q) : undefined;
    const page = pageArgs(input);
    const where = {
      tenantId: ctx.tenantId,
      ...(q && text
        ? {
            OR: [
              ...(uuid.safeParse(q).success ? [{ id: q }] : []),
              { name: text },
              { zone: text },
              { property: { ...propertyTenantWhere(ctx.tenantId), internalReference: text } }
            ]
          }
        : {})
    };
    const [total, rows] = await Promise.all([
      prisma.constructionSite.count({ where }),
      prisma.constructionSite.findMany({
        where,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true, zone: true, status: true },
        skip: page.offset,
        take: page.limit
      })
    ]);
    const statuses = {
      PLANNED: t('Planifié'),
      IN_PROGRESS: t('En cours'),
      SUSPENDED: t('Suspendu'),
      CLOSED: t('Clôturé')
    };
    return displayPage(
      t('Chantiers'),
      [
        { key: 'name', label: t('Chantier'), linkKey: 'href' },
        { key: 'zone', label: t('Zone') },
        { key: 'status', label: t('Statut') }
      ],
      rows.map(row => ({
        ...row,
        status: statuses[row.status],
        href: tenantPath(ctx) + '/finance/chantiers/' + row.id
      })),
      { ...page, total }
    );
  }
};
