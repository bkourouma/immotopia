import { z } from 'zod';
import { t } from '../../../i18n';
import { prisma } from '../../../utils/database';
import type { CopilotToolDefinition } from '../contracts';
import {
  containsText,
  displayPage,
  listFields,
  listJsonProperties,
  pageArgs,
  searchTerm,
  tenantPath,
  type ListRecord
} from './list-helpers';
import { assertToolPermission } from './tool-utils';

/**
 * Listings de personnes (contacts, propriétaires, locataires, copropriétaires,
 * collaborateurs). Les coordonnées ne sortent que si l'appel porte
 * `contactDetails: true` : téléphone, WhatsApp et e-mail pour les contacts
 * (`CRM_CONTACTS_VIEW`, la permission qui les montre à l'écran), e-mail seul
 * pour les collaborateurs (`USERS_VIEW`). Sans ce paramètre, elles ne sont ni
 * lues ni rendues. Jamais d'adresse, de pièce d'identité, de mot de passe ni de
 * donnée financière.
 */

const NO_NAME_HINT = ' SANS q renvoie directement la liste ; ne demande JAMAIS de nom à l’utilisateur pour lister.';

type RoleType = 'PROPRIETAIRE' | 'LOCATAIRE' | 'COPROPRIETAIRE' | 'COOWNER' | 'TENANT' | 'ACQUEREUR';

const OWNER_ROLES: RoleType[] = ['PROPRIETAIRE'];
const RENTER_ROLES: RoleType[] = ['LOCATAIRE', 'TENANT'];
const CO_OWNER_ROLES: RoleType[] = ['COPROPRIETAIRE', 'COOWNER'];

const ROLE_FILTERS = ['PROPRIETAIRE', 'LOCATAIRE', 'COPROPRIETAIRE', 'ACQUEREUR'] as const;
const ROLE_FILTER_MAP: Record<(typeof ROLE_FILTERS)[number], RoleType[]> = {
  PROPRIETAIRE: OWNER_ROLES,
  LOCATAIRE: RENTER_ROLES,
  COPROPRIETAIRE: CO_OWNER_ROLES,
  ACQUEREUR: ['ACQUEREUR']
};

const contactDetailsField = z.boolean().optional();
const plainSchema = z.object({ ...listFields, contactDetails: contactDetailsField }).strict();
const contactsSchema = z
  .object({ ...listFields, contactDetails: contactDetailsField, role: z.enum(ROLE_FILTERS).optional() })
  .strict();
const usersSchema = z
  .object({
    ...listFields,
    contactDetails: contactDetailsField,
    status: z.enum(['ACTIVE', 'PENDING_INVITE', 'DISABLED']).optional()
  })
  .strict();

const contactDetailsJson = {
  type: 'boolean',
  description:
    'Mets true quand l’utilisateur demande les contacts, les coordonnées, le téléphone, l’e-mail, le WhatsApp ou comment joindre ces personnes : ajoute les colonnes Téléphone, WhatsApp et E-mail. Sinon, omets-le.'
} as const;
const userContactDetailsJson = {
  type: 'boolean',
  description:
    'Mets true quand l’utilisateur demande les contacts, les coordonnées, l’e-mail ou comment joindre ces collaborateurs : ajoute la colonne E-mail (aucun téléphone n’existe pour un compte collaborateur). Sinon, omets-le.'
} as const;
const personJsonProperties = { ...listJsonProperties, contactDetails: contactDetailsJson } as const;
const plainJson = { type: 'object', additionalProperties: false, properties: personJsonProperties } as const;

const CONTACT_DETAILS_HINT =
  ' contactDetails: true ajoute téléphone, WhatsApp et e-mail (null si non renseigné) ; l’adresse n’est pas dans cette liste.';

/** Coordonnées d'un contact : lues en base seulement quand elles sont demandées. */
const CONTACT_DETAILS_SELECT = { phonePrimary: true, whatsappNumber: true, email: true } as const;

const contactDetailsValues = (row: ContactRow) => ({
  phone: row.phonePrimary || null,
  whatsapp: row.whatsappNumber || null,
  email: row.email || null
});

const contactDetailsColumns = () => [
  { key: 'phone', label: t('Téléphone') },
  { key: 'whatsapp', label: t('WhatsApp') },
  { key: 'email', label: t('E-mail') }
];

const roleLabel = (role: string): string => {
  switch (role) {
    case 'PROPRIETAIRE':
      return t('Propriétaire');
    case 'LOCATAIRE':
    case 'TENANT':
      return t('Locataire');
    case 'COPROPRIETAIRE':
    case 'COOWNER':
      return t('Copropriétaire');
    case 'ACQUEREUR':
      return t('Acquéreur');
    default:
      return role;
  }
};

const statusLabel = (status: string): string => {
  switch (status) {
    case 'LEAD':
      return t('Prospect');
    case 'ACTIVE_CLIENT':
      return t('Client actif');
    case 'ARCHIVED':
      return t('Archivé');
    default:
      return status;
  }
};

interface ContactRow {
  id: string;
  firstName: string;
  lastName: string;
  legalName: string | null;
  contactType: string | null;
  status: string;
  phonePrimary?: string | null;
  whatsappNumber?: string | null;
  email?: string | null;
  roles?: Array<{ role: string }>;
  _count?: { lotOwnerProfiles: number };
}

const displayName = (row: ContactRow): string =>
  row.contactType === 'COMPANY' && row.legalName
    ? row.legalName
    : [row.firstName, row.lastName].filter(Boolean).join(' ');

const typeLabel = (row: ContactRow): string => (row.contactType === 'COMPANY' ? t('Société') : t('Personne'));

const uniqueRoleLabels = (rows: Array<{ role: string }> | undefined): string =>
  [...new Set((rows ?? []).map(r => roleLabel(r.role)))].join(', ');

/** Recherche sur prénom, nom et raison sociale uniquement (jamais l'e-mail). */
const contactSearch = (q: string | undefined) => {
  const term = searchTerm(q);
  if (!term) return undefined;
  const text = containsText(term);
  return { OR: [{ firstName: text }, { lastName: text }, { legalName: text }] };
};

const CONTACT_ORDER = [{ lastName: 'asc' as const }, { firstName: 'asc' as const }, { id: 'asc' as const }];

async function listContacts(
  ctx: Parameters<CopilotToolDefinition['execute']>[1],
  input: { q?: string; limit?: number; offset?: number; contactDetails?: boolean },
  roles: RoleType[] | undefined,
  title: string
) {
  const page = pageArgs(input);
  const search = contactSearch(input.q);
  const withDetails = input.contactDetails === true;
  const where = {
    tenantId: ctx.tenantId,
    ...(roles ? { roles: { some: { tenantId: ctx.tenantId, active: true, role: { in: roles } } } } : {}),
    ...(search ? { AND: [search] } : {})
  };
  const [rows, total] = await Promise.all([
    prisma.crmContact.findMany({
      where,
      orderBy: CONTACT_ORDER,
      skip: page.offset,
      take: page.limit,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        legalName: true,
        contactType: true,
        status: true,
        roles: { where: { tenantId: ctx.tenantId, active: true }, select: { role: true } },
        ...(withDetails ? CONTACT_DETAILS_SELECT : {})
      }
    }),
    prisma.crmContact.count({ where })
  ]);
  const records: ListRecord[] = (rows as ContactRow[]).map(row => ({
    id: row.id,
    name: displayName(row),
    type: typeLabel(row),
    status: statusLabel(row.status),
    roles: uniqueRoleLabels(row.roles),
    ...(withDetails ? contactDetailsValues(row) : {}),
    href: tenantPath(ctx) + '/crm/contacts/' + row.id
  }));
  return displayPage(
    title,
    [
      { key: 'name', label: t('Nom'), linkKey: 'href' },
      { key: 'type', label: t('Type') },
      { key: 'status', label: t('Statut') },
      { key: 'roles', label: t('Rôles') },
      ...(withDetails ? contactDetailsColumns() : [])
    ],
    records,
    { ...page, total }
  );
}

export const listContactsTool: CopilotToolDefinition<typeof contactsSchema> = {
  name: 'list_contacts',
  description:
    'Liste tous les contacts CRM de l’agence (personnes et sociétés), triés par nom, avec leur statut et leurs rôles actifs. Filtre facultatif role (PROPRIETAIRE, LOCATAIRE, COPROPRIETAIRE, ACQUEREUR). q facultatif cherche dans prénom, nom et raison sociale (la recherche ne porte ni sur l’e-mail ni sur le téléphone).' +
    CONTACT_DETAILS_HINT +
    NO_NAME_HINT,
  inputSchema: contactsSchema,
  jsonSchema: {
    type: 'object',
    additionalProperties: false,
    properties: { ...personJsonProperties, role: { type: 'string', enum: [...ROLE_FILTERS] } }
  },
  requiredPermission: 'CRM_CONTACTS_VIEW',
  feature: 'CORE',
  kind: 'read',
  async execute(input, ctx) {
    assertToolPermission(ctx, 'CRM_CONTACTS_VIEW');
    return listContacts(ctx, input, input.role ? ROLE_FILTER_MAP[input.role] : undefined, t('Contacts'));
  }
};

export const listOwnersTool: CopilotToolDefinition<typeof plainSchema> = {
  name: 'list_owners',
  description:
    'Liste tous les propriétaires de l’agence (contacts avec un rôle actif de propriétaire), triés par nom. q facultatif cherche dans prénom, nom et raison sociale.' +
    CONTACT_DETAILS_HINT +
    NO_NAME_HINT,
  inputSchema: plainSchema,
  jsonSchema: plainJson,
  requiredPermission: 'CRM_CONTACTS_VIEW',
  feature: 'CORE',
  kind: 'read',
  async execute(input, ctx) {
    assertToolPermission(ctx, 'CRM_CONTACTS_VIEW');
    return listContacts(ctx, input, OWNER_ROLES, t('Propriétaires'));
  }
};

export const listRentersTool: CopilotToolDefinition<typeof plainSchema> = {
  name: 'list_renters',
  description:
    'Liste tous les locataires de l’agence (contacts avec un rôle actif de locataire), triés par nom. q facultatif cherche dans prénom, nom et raison sociale.' +
    CONTACT_DETAILS_HINT +
    NO_NAME_HINT,
  inputSchema: plainSchema,
  jsonSchema: plainJson,
  requiredPermission: 'CRM_CONTACTS_VIEW',
  feature: 'CORE',
  kind: 'read',
  async execute(input, ctx) {
    assertToolPermission(ctx, 'CRM_CONTACTS_VIEW');
    return listContacts(ctx, input, RENTER_ROLES, t('Locataires'));
  }
};

export const listCoOwnersTool: CopilotToolDefinition<typeof plainSchema> = {
  name: 'list_co_owners',
  description:
    'Liste tous les copropriétaires de l’agence (rôle de copropriétaire ou propriété active d’un lot d’une copropriété de l’agence), avec leur nombre de lots actifs, triés par nom. q facultatif cherche dans prénom, nom et raison sociale.' +
    CONTACT_DETAILS_HINT +
    ' Si le résultat porte contactDetails: NOT_ALLOWED, dis que le rôle de l’utilisateur ne permet pas de voir les coordonnées (droit de consulter les contacts CRM manquant).' +
    NO_NAME_HINT,
  inputSchema: plainSchema,
  jsonSchema: plainJson,
  requiredPermission: 'SYNDIC_VIEW',
  feature: 'SYNDIC',
  kind: 'read',
  async execute(input, ctx) {
    assertToolPermission(ctx, 'SYNDIC_VIEW');
    const page = pageArgs(input);
    const search = contactSearch(input.q);
    // SYNDIC_VIEW ne montre pas les fiches CRM : les coordonnées exigent aussi leur permission.
    const withDetails = input.contactDetails === true && ctx.permissions.has('CRM_CONTACTS_VIEW');
    const denied = input.contactDetails === true && !withDetails;
    // Un lot d’une copropriété en liquidation ne fait plus un copropriétaire et n’est pas compté.
    const activeLots = {
      isActive: true,
      lot: { syndicate: { tenantId: ctx.tenantId, status: { not: 'IN_LIQUIDATION' as const } } }
    };
    const where = {
      tenantId: ctx.tenantId,
      OR: [
        { roles: { some: { tenantId: ctx.tenantId, active: true, role: { in: CO_OWNER_ROLES } } } },
        { lotOwnerProfiles: { some: activeLots } }
      ],
      ...(search ? { AND: [search] } : {})
    };
    const [rows, total] = await Promise.all([
      prisma.crmContact.findMany({
        where,
        orderBy: CONTACT_ORDER,
        skip: page.offset,
        take: page.limit,
        select: {
          id: true,
          firstName: true,
          lastName: true,
          legalName: true,
          contactType: true,
          status: true,
          _count: { select: { lotOwnerProfiles: { where: activeLots } } },
          ...(withDetails ? CONTACT_DETAILS_SELECT : {})
        }
      }),
      prisma.crmContact.count({ where })
    ]);
    const records: ListRecord[] = (rows as ContactRow[]).map(row => ({
      id: row.id,
      name: displayName(row),
      type: typeLabel(row),
      activeLots: row._count?.lotOwnerProfiles ?? 0,
      ...(withDetails ? contactDetailsValues(row) : {}),
      href: tenantPath(ctx) + '/crm/contacts/' + row.id
    }));
    return displayPage(
      t('Copropriétaires'),
      [
        { key: 'name', label: t('Nom'), linkKey: 'href' },
        { key: 'type', label: t('Type') },
        { key: 'activeLots', label: t('Lots actifs') },
        ...(withDetails ? contactDetailsColumns() : [])
      ],
      records,
      { ...page, total },
      denied ? { contactDetails: 'NOT_ALLOWED' } : undefined
    );
  }
};

export const listUsersTool: CopilotToolDefinition<typeof usersSchema> = {
  name: 'list_users',
  description:
    'Liste les collaborateurs (membres) de l’agence courante, triés par nom, avec leur statut et leurs rôles dans l’agence. Par défaut seuls les membres ACTIVE sont listés ; passe status (ACTIVE, PENDING_INVITE, DISABLED) pour un autre statut. q facultatif cherche dans le nom complet. contactDetails: true ajoute l’e-mail ; aucun téléphone n’existe pour un compte collaborateur.' +
    NO_NAME_HINT,
  inputSchema: usersSchema,
  jsonSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      ...listJsonProperties,
      contactDetails: userContactDetailsJson,
      status: { type: 'string', enum: ['ACTIVE', 'PENDING_INVITE', 'DISABLED'] }
    }
  },
  requiredPermission: 'USERS_VIEW',
  feature: 'CORE',
  kind: 'read',
  async execute(input, ctx) {
    assertToolPermission(ctx, 'USERS_VIEW');
    const page = pageArgs(input);
    const term = searchTerm(input.q);
    const withDetails = input.contactDetails === true;
    const where = {
      tenantId: ctx.tenantId,
      status: input.status ?? 'ACTIVE',
      ...(term ? { user: { fullName: containsText(term) } } : {})
    };
    const [rows, total] = await Promise.all([
      prisma.membership.findMany({
        where,
        orderBy: [{ user: { fullName: 'asc' } }, { id: 'asc' }],
        skip: page.offset,
        take: page.limit,
        select: {
          id: true,
          status: true,
          user: { select: { id: true, fullName: true, ...(withDetails ? { email: true } : {}) } }
        }
      }),
      prisma.membership.count({ where })
    ]);
    const userIds = rows.map(row => row.user.id);
    const roleRows = userIds.length
      ? await prisma.userRole.findMany({
          where: { tenantId: ctx.tenantId, userId: { in: userIds } },
          select: { userId: true, role: { select: { name: true } } }
        })
      : [];
    const rolesByUser = new Map<string, string[]>();
    for (const r of roleRows) rolesByUser.set(r.userId, [...(rolesByUser.get(r.userId) ?? []), r.role.name]);
    const statuses: Record<string, string> = {
      ACTIVE: t('Actif'),
      PENDING_INVITE: t('Invitation en attente'),
      DISABLED: t('Désactivé')
    };
    const records: ListRecord[] = rows.map(row => ({
      id: row.user.id,
      name: row.user.fullName,
      status: statuses[row.status] ?? row.status,
      roles: [...new Set(rolesByUser.get(row.user.id) ?? [])].join(', '),
      ...(withDetails ? { email: (row.user as { email?: string | null }).email || null } : {}),
      href: tenantPath(ctx) + '/collaborators/' + row.user.id
    }));
    return displayPage(
      t('Collaborateurs'),
      [
        { key: 'name', label: t('Nom'), linkKey: 'href' },
        { key: 'status', label: t('Statut') },
        { key: 'roles', label: t('Rôles') },
        ...(withDetails ? [{ key: 'email', label: t('E-mail') }] : [])
      ],
      records,
      { ...page, total }
    );
  }
};
