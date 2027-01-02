import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { t } from '../../../i18n';
import { AppError } from '../../../middleware/error-middleware';
import { getEntitlements } from '../../../services/subscription-v2-service';
import { prisma } from '../../../utils/database';
import { logger } from '../../../utils/logger';
import { PATRIMOINE_PERSONAL_VIEW } from '../../patrimoine/personal-permissions';
import { mandateNumber } from '../../sales/numbering';
import { getSubscriptionEnforcement } from '../../subscription/enforcement';
import { evaluateFeatureAccess } from '../../subscription/feature-access';
import type { Feature } from '../../subscription/features';
import type { CopilotToolContext, CopilotToolDefinition } from '../contracts';
import { containsText, tenantPath } from './list-helpers';
import { assertToolPermission, MAX_MODEL_RESULT_BYTES, outcome } from './tool-utils';

/**
 * Recherche universelle « nom ou référence vers identifiant ». Chaque type n'est
 * interrogé que si l'utilisateur détient sa permission de lecture ET si
 * l'abonnement comprend le module ; chaque requête est filtrée par agence. La
 * sortie ne porte jamais d'e-mail, de téléphone, de pièce d'identité ni de
 * montant : le téléphone sert à chercher, pas à être rendu.
 *
 * La barrière « détenu en propre » ne bloque que des écritures et les écrans de
 * gérance pour tiers (relevés, comptes propriétaires, honoraires) : aucun des
 * types d'ici, elle n'est donc pas rejouée.
 */

const PERMISSION = 'PROPERTIES_VIEW';
/** Résultats rendus au plus par type. */
const PER_TYPE = 5;
const MAX_WORDS = 6;
const MAX_LABEL_CHARS = 100;
/** Requêtes simultanées : ne pas monopoliser le pool de connexions. */
const BATCH = 4;

export const FIND_RECORD_TYPES = [
  'property',
  'lease',
  'contact',
  'owner',
  'renter',
  'syndicate',
  'syndicate_lot',
  'construction_site',
  'sale_mandate',
  'management_mandate',
  'supplier',
  'supplier_invoice',
  'syndic_invoice',
  'collaborator',
  'asset'
] as const;

export type FindRecordType = (typeof FIND_RECORD_TYPES)[number];

const inputSchema = z
  .object({
    q: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .regex(/[\p{L}\p{N}]/u),
    types: z.array(z.enum(FIND_RECORD_TYPES)).min(1).max(FIND_RECORD_TYPES.length).optional()
  })
  .strict();

interface FoundRecord {
  type: FindRecordType;
  id: string;
  label: string;
  href?: string;
  [parentId: string]: string | undefined;
}

type TextFilter = ReturnType<typeof containsText>;

interface Query {
  /** Saisie entière, nettoyée. */
  raw: string;
  /** Tous les groupes doivent correspondre ; un groupe réunit les écritures d'un même mot. */
  words: string[][];
}

/** Mots de liaison ou de civilité, ignorés s'il reste autre chose à chercher. */
const FILLER_WORDS = new Set(['le', 'la', 'les', 'de', 'du', 'des', 'm.', 'mme', 'mr', 'monsieur', 'madame', 'n°']);
/** Mots qui disent la nature de l'élément, pas son nom : ignorés s'il reste autre chose à chercher. */
const NATURE_WORDS = new Set(
  'bail lot facture mandat chantier copropriété copropriete contact locataire propriétaire proprietaire fournisseur collaborateur actif numéro numero'.split(
    ' '
  )
);

function parseQuery(raw: string): Query {
  const digits = raw.replace(/\D/g, '');
  if (/^[+()\d\s./-]+$/.test(raw) && digits.length >= 6) {
    // Téléphone : saisi tel quel, collé, ou groupé par paires.
    const compact = (raw.startsWith('+') ? '+' : '') + digits;
    const paired = digits.replace(/(\d{2})(?=\d)/g, '$1 ');
    return { raw, words: [[...new Set([raw, compact, paired])]] };
  }
  const all = raw
    .split(/[\s,;]+/)
    .map(word => word.replace(/^[ld]['’]/i, ''))
    .filter(word => /[\p{L}\p{N}]/u.test(word));
  const useful = all.filter(word => !FILLER_WORDS.has(word.toLowerCase()));
  const named = useful.filter(word => !NATURE_WORDS.has(word.toLowerCase()));
  const kept = [named, useful, all].find(words => words.length) ?? [];
  return { raw, words: kept.slice(0, MAX_WORDS).map(word => [word]) };
}

/** `AND` de mots, chacun cherché (`OR`) dans les champs donnés. */
function matching<T>(query: Query, fields: (text: TextFilter, word: string) => T[]) {
  return query.words.map(spellings => ({ OR: spellings.flatMap(word => fields(containsText(word), word)) }));
}

const personName = (row: { firstName: string; lastName: string; legalName: string | null; contactType: unknown }) =>
  row.contactType === 'COMPANY' && row.legalName
    ? row.legalName
    : [row.firstName, row.lastName].filter(Boolean).join(' ');

const joinLabel = (...parts: Array<string | null | undefined>) => parts.filter(Boolean).join(' — ');

const PAGE = { take: PER_TYPE + 1 };

/**
 * Biens qu'une agence peut chercher : la règle de la liste des biens
 * (`property-service`), sans les annonces publiques. Elle ne borne que les
 * recherches PAR les champs d'un bien : un bail, un lot, un chantier ou un
 * mandat de l'agence reste trouvable par ses propres champs, quel que soit
 * l'état de son bien. `tenantId` est nommé dans chaque branche du `OR` (garde
 * Prisma).
 */
function agencyPropertyScope(tenantId: string): Prisma.PropertyWhereInput {
  return {
    status: { not: 'ARCHIVED' },
    OR: [
      { ownershipType: 'TENANT', tenantId },
      {
        ownershipType: 'CLIENT',
        OR: [{ tenantId }, { tenantId: null }],
        mandates: { some: { tenantId, isActive: true } }
      },
      // Bien de client saisi par l'agence, mandat pas encore créé.
      { ownershipType: 'CLIENT', tenantId, mandates: { none: { tenantId } } }
    ]
  };
}

/** Un bien à l'agence concernée par le texte : périmètre ET titre ou référence. */
const scopedProperty = (tenantId: string, text: TextFilter): Prisma.PropertyWhereInput => ({
  AND: [agencyPropertyScope(tenantId), { OR: [{ title: text }, { internalReference: text }] }]
});

/**
 * Comme `scopedProperty`, pour retrouver un bail ou un lot par son bien (ancien
 * locataire) : un bien rattaché à l'agence compte aussi, archivé compris. Jamais
 * le bien d'une autre agence.
 */
const historyProperty = (tenantId: string, text: TextFilter): Prisma.PropertyWhereInput => ({
  AND: [{ OR: [agencyPropertyScope(tenantId), { tenantId }] }, { OR: [{ title: text }, { internalReference: text }] }]
});

/**
 * Garde des libellés de mandat, qui reprennent le titre du bien : jamais le bien
 * d'une autre agence. Ce n'est pas le périmètre de recherche ci-dessus.
 */
const notForeignProperty = (tenantId: string): Prisma.PropertyWhereInput => ({
  OR: [{ tenantId }, { tenantId: null }]
});

async function findContacts(
  type: 'contact' | 'owner' | 'renter',
  ctx: CopilotToolContext,
  query: Query
): Promise<FoundRecord[]> {
  const roles =
    type === 'owner' ? (['PROPRIETAIRE'] as const) : type === 'renter' ? (['LOCATAIRE', 'TENANT'] as const) : null;
  const rows = await prisma.crmContact.findMany({
    ...PAGE,
    where: {
      tenantId: ctx.tenantId,
      ...(roles ? { roles: { some: { tenantId: ctx.tenantId, active: true, role: { in: [...roles] } } } } : {}),
      AND: matching(query, text => [
        { firstName: text },
        { lastName: text },
        { legalName: text },
        { phonePrimary: text },
        { phoneSecondary: text },
        { whatsappNumber: text }
      ])
    },
    orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }, { id: 'asc' }],
    select: { id: true, firstName: true, lastName: true, legalName: true, contactType: true }
  });
  return rows.map(row => ({
    type,
    id: row.id,
    label: personName(row),
    href: tenantPath(ctx) + '/crm/contacts/' + row.id
  }));
}

interface Source {
  permission: string;
  feature: Feature;
  find(ctx: CopilotToolContext, query: Query): Promise<FoundRecord[]>;
}

const SOURCES: Record<FindRecordType, Source> = {
  property: {
    permission: 'PROPERTIES_VIEW',
    feature: 'CORE',
    async find(ctx, query) {
      const rows = await prisma.property.findMany({
        ...PAGE,
        where: {
          ...agencyPropertyScope(ctx.tenantId),
          AND: matching(query, text => [{ title: text }, { internalReference: text }, { address: text }])
        },
        orderBy: [{ title: 'asc' }, { id: 'asc' }],
        select: { id: true, title: true, internalReference: true }
      });
      return rows.map(row => ({
        type: 'property',
        id: row.id,
        label: joinLabel(row.internalReference, row.title),
        href: tenantPath(ctx) + '/properties/' + row.id
      }));
    }
  },
  lease: {
    permission: 'RENTAL_LEASES_VIEW',
    feature: 'RENTAL',
    async find(ctx, query) {
      const rows = await prisma.rentalLease.findMany({
        ...PAGE,
        where: {
          tenant_id: ctx.tenantId,
          AND: matching(query, text => [
            { lease_number: text },
            { property: historyProperty(ctx.tenantId, text) },
            { primaryRenter: { tenantId: ctx.tenantId, user: { fullName: text } } }
          ])
        },
        orderBy: [{ lease_number: 'desc' }, { id: 'asc' }],
        select: {
          id: true,
          lease_number: true,
          property_id: true,
          primary_renter_client_id: true,
          property: { select: { title: true } },
          primaryRenter: { select: { user: { select: { fullName: true } } } }
        }
      });
      return rows.map(row => ({
        type: 'lease',
        id: row.id,
        label: joinLabel(row.lease_number, row.property?.title, row.primaryRenter?.user?.fullName),
        href: tenantPath(ctx) + '/rental/leases/' + row.id,
        propertyId: row.property_id,
        renterClientId: row.primary_renter_client_id
      }));
    }
  },
  contact: {
    permission: 'CRM_CONTACTS_VIEW',
    feature: 'CORE',
    find: (ctx, query) => findContacts('contact', ctx, query)
  },
  owner: {
    permission: 'CRM_CONTACTS_VIEW',
    feature: 'CORE',
    find: (ctx, query) => findContacts('owner', ctx, query)
  },
  renter: {
    permission: 'CRM_CONTACTS_VIEW',
    feature: 'CORE',
    find: (ctx, query) => findContacts('renter', ctx, query)
  },
  syndicate: {
    permission: 'SYNDIC_VIEW',
    feature: 'SYNDIC',
    async find(ctx, query) {
      const rows = await prisma.syndicate.findMany({
        ...PAGE,
        where: {
          tenantId: ctx.tenantId,
          status: { not: 'IN_LIQUIDATION' },
          AND: matching(query, text => [{ name: text }, { registrationNo: text }, { cadastralReference: text }])
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true }
      });
      return rows.map(row => ({
        type: 'syndicate',
        id: row.id,
        label: row.name,
        href: tenantPath(ctx) + '/syndics/' + row.id
      }));
    }
  },
  syndicate_lot: {
    permission: 'SYNDIC_VIEW',
    feature: 'SYNDIC',
    async find(ctx, query) {
      const rows = await prisma.syndicateLot.findMany({
        ...PAGE,
        where: {
          syndicate: { tenantId: ctx.tenantId, status: { not: 'IN_LIQUIDATION' } },
          AND: matching(query, (text, word) => [
            { lotNumber: word.length === 1 ? { equals: word, mode: 'insensitive' as const } : text },
            { syndicate: { tenantId: ctx.tenantId, name: text } },
            { property: historyProperty(ctx.tenantId, text) }
          ])
        },
        orderBy: [{ lotNumber: 'asc' }, { id: 'asc' }],
        select: { id: true, lotNumber: true, syndicate: { select: { id: true, name: true } } }
      });
      return rows.map(row => ({
        type: 'syndicate_lot',
        id: row.id,
        label: joinLabel(row.lotNumber, row.syndicate.name),
        href: tenantPath(ctx) + '/syndics/' + row.syndicate.id + '/lots',
        syndicateId: row.syndicate.id
      }));
    }
  },
  construction_site: {
    permission: 'FINANCE_ACCOUNTS_READ',
    feature: 'CONSTRUCTION',
    async find(ctx, query) {
      const rows = await prisma.constructionSite.findMany({
        ...PAGE,
        where: {
          tenantId: ctx.tenantId,
          AND: matching(query, text => [
            { name: text },
            { zone: text },
            { property: { AND: [agencyPropertyScope(ctx.tenantId), { internalReference: text }] } }
          ])
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true }
      });
      return rows.map(row => ({
        type: 'construction_site',
        id: row.id,
        label: row.name,
        href: tenantPath(ctx) + '/finance/chantiers/' + row.id
      }));
    }
  },
  sale_mandate: {
    permission: 'CRM_DEALS_VIEW',
    feature: 'SALES',
    async find(ctx, query) {
      // « mandat MV-2026-0007 » : le numéro reste seul une fois les mots de nature écartés.
      const term = query.words.length === 1 ? query.words[0][0] : query.raw;
      const number = /^MV-(\d{4})(?:-(\d{1,10}))?$/i.exec(term);
      const sequence = number?.[2] ? Number(number[2]) : undefined;
      // Un numéro complet ou un préfixe MV-AAAA se cherche sur ses colonnes, pas dans les textes.
      const byNumber =
        number && (sequence === undefined || sequence <= 2_147_483_647) ? { year: Number(number[1]), sequence } : null;
      const rows = await prisma.saleMandate.findMany({
        ...PAGE,
        where: {
          tenantId: ctx.tenantId,
          property: notForeignProperty(ctx.tenantId),
          ...(byNumber ?? {
            AND: matching(query, text => [{ property: scopedProperty(ctx.tenantId, text) }])
          })
        },
        orderBy: [{ year: 'desc' }, { sequence: 'desc' }, { id: 'asc' }],
        select: { id: true, year: true, sequence: true, property: { select: { id: true, title: true } } }
      });
      return rows.map(row => ({
        type: 'sale_mandate',
        id: row.id,
        label: joinLabel(mandateNumber(row.year, row.sequence), row.property.title),
        href: tenantPath(ctx) + '/sales/mandates/' + row.id,
        propertyId: row.property.id
      }));
    }
  },
  management_mandate: {
    permission: 'PROPERTIES_VIEW',
    feature: 'CORE',
    async find(ctx, query) {
      const rows = await prisma.propertyMandate.findMany({
        ...PAGE,
        where: {
          tenantId: ctx.tenantId,
          isActive: true,
          property: notForeignProperty(ctx.tenantId),
          AND: matching(query, text => [
            { property: scopedProperty(ctx.tenantId, text) },
            { owner: { fullName: text } }
          ])
        },
        orderBy: [{ startDate: 'desc' }, { id: 'asc' }],
        select: {
          id: true,
          property: { select: { id: true, title: true } },
          owner: { select: { fullName: true } }
        }
      });
      return rows.map(row => ({
        type: 'management_mandate',
        id: row.id,
        label: joinLabel(t('Mandat de gestion'), row.property.title, row.owner?.fullName),
        href: tenantPath(ctx) + '/properties/' + row.property.id + '?onglet=mandat',
        propertyId: row.property.id
      }));
    }
  },
  supplier: {
    permission: 'FINANCE_ACCOUNTS_READ',
    feature: 'CORE',
    async find(ctx, query) {
      const rows = await prisma.supplier.findMany({
        ...PAGE,
        where: {
          tenantId: ctx.tenantId,
          AND: matching(query, text => [{ name: text }, { contactName: text }, { contactPhone: text }])
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true }
      });
      return rows.map(row => ({
        type: 'supplier',
        id: row.id,
        label: row.name,
        href: tenantPath(ctx) + '/finance/factures-fournisseurs?fournisseur=' + row.id
      }));
    }
  },
  supplier_invoice: {
    permission: 'FINANCE_ACCOUNTS_READ',
    feature: 'CORE',
    async find(ctx, query) {
      const rows = await prisma.supplierInvoice.findMany({
        ...PAGE,
        where: {
          tenantId: ctx.tenantId,
          supplier: { tenantId: ctx.tenantId },
          AND: matching(query, text => [{ reference: text }, { supplier: { name: text } }])
        },
        orderBy: [{ invoiceDate: 'desc' }, { id: 'asc' }],
        select: { id: true, reference: true, supplier: { select: { id: true, name: true } } }
      });
      return rows.map(row => ({
        type: 'supplier_invoice',
        id: row.id,
        label: joinLabel(row.reference, row.supplier.name),
        href: tenantPath(ctx) + '/finance/factures-fournisseurs?fournisseur=' + row.supplier.id,
        supplierId: row.supplier.id
      }));
    }
  },
  syndic_invoice: {
    permission: 'SYNDIC_VIEW',
    feature: 'SYNDIC',
    async find(ctx, query) {
      const rows = await prisma.syndicProviderInvoice.findMany({
        ...PAGE,
        where: {
          tenantId: ctx.tenantId,
          syndicate: { tenantId: ctx.tenantId, status: { not: 'IN_LIQUIDATION' } },
          AND: matching(query, text => [
            { number: text },
            { label: text },
            { provider: { tenantId: ctx.tenantId, name: text } }
          ])
        },
        orderBy: [{ invoiceDate: 'desc' }, { id: 'asc' }],
        select: { id: true, number: true, label: true, syndicateId: true, providerId: true }
      });
      return rows.map(row => ({
        type: 'syndic_invoice',
        id: row.id,
        label: joinLabel(row.number, row.label),
        href: tenantPath(ctx) + '/syndics/' + row.syndicateId + '/prestataires',
        syndicateId: row.syndicateId,
        providerId: row.providerId
      }));
    }
  },
  collaborator: {
    permission: 'USERS_VIEW',
    feature: 'CORE',
    async find(ctx, query) {
      const rows = await prisma.membership.findMany({
        ...PAGE,
        where: {
          tenantId: ctx.tenantId,
          status: 'ACTIVE',
          AND: matching(query, text => [{ user: { fullName: text } }])
        },
        orderBy: [{ user: { fullName: 'asc' } }, { id: 'asc' }],
        select: { user: { select: { id: true, fullName: true } } }
      });
      return rows.map(row => ({
        type: 'collaborator',
        id: row.user.id,
        label: row.user.fullName ?? '',
        href: tenantPath(ctx) + '/collaborators/' + row.user.id
      }));
    }
  },
  asset: {
    permission: PATRIMOINE_PERSONAL_VIEW,
    feature: 'PATRIMOINE',
    async find(ctx, query) {
      const rows = await prisma.asset.findMany({
        ...PAGE,
        where: { tenantId: ctx.tenantId, AND: matching(query, text => [{ name: text }]) },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true }
      });
      return rows.map(row => ({
        type: 'asset',
        id: row.id,
        label: row.name,
        href: tenantPath(ctx) + '/patrimoine/actifs/' + row.id
      }));
    }
  }
};

/** Prédicat « le module est compris » ; hors `enforce`, aucun filtre. Échoue fermé. */
async function includedFeature(tenantId: string): Promise<(feature: Feature) => boolean> {
  if (getSubscriptionEnforcement() !== 'enforce') return () => true;
  try {
    const entitlements = await getEntitlements(tenantId);
    return feature => evaluateFeatureAccess(entitlements, feature, false).allowed;
  } catch (error) {
    logger.error('ImmoCopilot : droits d’abonnement indisponibles', { tenantId, error });
    throw new AppError(t('Les droits de l’assistant sont temporairement indisponibles.'), 503);
  }
}

/**
 * Tient sous le plafond en retirant d'abord des types les plus fournis, pour
 * qu'aucun type trouvé ne disparaisse en silence.
 */
function fit(groups: FoundRecord[][], more: Set<FindRecordType>, skipped: FindRecordType[]) {
  for (;;) {
    const items = groups.flat();
    const result = {
      count: items.length,
      truncated: more.size > 0,
      moreTypes: [...more],
      ...(skipped.length ? { skipped } : {}),
      items
    };
    if (Buffer.byteLength(JSON.stringify(result), 'utf8') <= MAX_MODEL_RESULT_BYTES) return result;
    const largest = groups.reduce((a, b) => (b.length > a.length ? b : a));
    const dropped = largest.pop();
    if (!dropped) return result;
    more.add(dropped.type);
  }
}

export const findRecordsTool: CopilotToolDefinition<typeof inputSchema> = {
  name: 'find_records',
  description:
    'Retrouve l’identifiant d’un élément de l’agence à partir d’un nom, d’une référence, d’un téléphone ou d’un numéro (bail, lot, mandat MV-AAAA-NNNN, facture). Couvre biens, baux, contacts (dont propriétaires et locataires), copropriétés et lots, chantiers, mandats de vente et de gestion, fournisseurs, factures, collaborateurs et actifs du patrimoine. Appelle-le AVANT list_capabilities, call_read ou une analyse qui attend un identifiant : ne demande JAMAIS un identifiant à l’utilisateur. types (facultatif) restreint la recherche. truncated et moreTypes signalent d’autres résultats : précise alors q ou types. skipped liste les types demandés qui ne sont pas accessibles à cet utilisateur. Ne renvoie aucune coordonnée, même quand elle existe : pour un téléphone, un e-mail ou un WhatsApp, utilise list_contacts, list_owners ou list_renters avec contactDetails: true s’ils te sont proposés.',
  inputSchema,
  jsonSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['q'],
    properties: {
      q: {
        type: 'string',
        minLength: 1,
        maxLength: 100,
        description: 'Nom, référence, téléphone ou numéro, tel que l’utilisateur l’a donné.'
      },
      types: {
        type: 'array',
        minItems: 1,
        maxItems: FIND_RECORD_TYPES.length,
        items: { type: 'string', enum: [...FIND_RECORD_TYPES] }
      }
    }
  },
  requiredPermission: PERMISSION,
  feature: 'CORE',
  kind: 'read',
  async execute(input, ctx) {
    assertToolPermission(ctx, PERMISSION);
    const query = parseQuery(input.q.trim());
    const included = await includedFeature(ctx.tenantId);
    // Sans filtre, « contact » couvre déjà propriétaires et locataires : pas de doublons.
    const requested = input.types
      ? [...new Set(input.types)]
      : FIND_RECORD_TYPES.filter(type => type !== 'owner' && type !== 'renter');
    const allowed = requested.filter(
      type => ctx.permissions.has(SOURCES[type].permission) && included(SOURCES[type].feature)
    );
    const skipped = input.types ? requested.filter(type => !allowed.includes(type)) : [];

    const more = new Set<FindRecordType>();
    const groups: FoundRecord[][] = [];
    for (let start = 0; query.words.length && start < allowed.length; start += BATCH) {
      const batch = allowed.slice(start, start + BATCH);
      const found = await Promise.all(batch.map(type => SOURCES[type].find(ctx, query)));
      found.forEach((rows, index) => {
        if (rows.length > PER_TYPE) more.add(batch[index]);
        if (rows.length) {
          groups.push(rows.slice(0, PER_TYPE).map(row => ({ ...row, label: row.label.slice(0, MAX_LABEL_CHARS) })));
        }
      });
    }

    const result = fit(groups.length ? groups : [[]], more, skipped);
    // Un bail rendu ici vient d'une recherche serveur, comme ceux de search_leases.
    for (const item of result.items) if (item.type === 'lease') ctx.seenLeaseIds.add(item.id);
    return outcome(result);
  }
};
