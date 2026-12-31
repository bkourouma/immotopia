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
 * collaborateurs) : jamais d'e-mail, de téléphone, de pièce d'identité ni de
 * donnée financière dans la sortie.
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

const plainSchema = z.object({ ...listFields }).strict();
const contactsSchema = z.object({ ...listFields, role: z.enum(ROLE_FILTERS).optional() }).strict();
const usersSchema = z
  .object({ ...listFields, status: z.enum(['ACTIVE', 'PENDING_INVITE', 'DISABLED']).optional() })
  .strict();

const plainJson = { type: 'object', additionalProperties: false, properties: listJsonProperties } as const;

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
  input: { q?: string; limit?: number; offset?: number },
  roles: RoleType[] | undefined,
  title: string
) {
  const page = pageArgs(input);
  const search = contactSearch(input.q);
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
        roles: { where: { tenantId: ctx.tenantId, active: true }, select: { role: true } }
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
    href: tenantPath(ctx) + '/crm/contacts/' + row.id
  }));
  return displayPage(
    title,
    [
      { key: 'name', label: t('Nom'), linkKey: 'href' },
      { key: 'type', label: t('Type') },
      { key: 'status', label: t('Statut') },
      { key: 'roles', label: t('Rôles') }
    ],
    records,
    { ...page, total }
  );
}

export const listContactsTool: CopilotToolDefinition<typeof contactsSchema> = {
  name: 'list_contacts',
  description:
    'Liste tous les contacts CRM de l’agence (personnes et sociétés), triés par nom, avec leur statut et leurs rôles actifs. Filtre facultatif role (PROPRIETAIRE, LOCATAIRE, COPROPRIETAIRE, ACQUEREUR). q facultatif cherche dans prénom, nom et raison sociale (jamais l’e-mail).' +
    NO_NAME_HINT,
  inputSchema: contactsSchema,
  jsonSchema: {
    type: 'object',
    additionalProperties: false,
    properties: { ...listJsonProperties, role: { type: 'string', enum: [...ROLE_FILTERS] } }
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
          _count: { select: { lotOwnerProfiles: { where: activeLots } } }
        }
      }),
      prisma.crmContact.count({ where })
    ]);
    const records: ListRecord[] = (rows as ContactRow[]).map(row => ({
      id: row.id,
      name: displayName(row),
      type: typeLabel(row),
      activeLots: row._count?.lotOwnerProfiles ?? 0,
      href: tenantPath(ctx) + '/crm/contacts/' + row.id
    }));
    return displayPage(
      t('Copropriétaires'),
      [
        { key: 'name', label: t('Nom'), linkKey: 'href' },
        { key: 'type', label: t('Type') },
        { key: 'activeLots', label: t('Lots actifs') }
      ],
      records,
      { ...page, total }
    );
  }
};

export const listUsersTool: CopilotToolDefinition<typeof usersSchema> = {
  name: 'list_users',
  description:
    'Liste les collaborateurs (membres) de l’agence courante, triés par nom, avec leur statut et leurs rôles dans l’agence. Par défaut seuls les membres ACTIVE sont listés ; passe status (ACTIVE, PENDING_INVITE, DISABLED) pour un autre statut. q facultatif cherche dans le nom complet. Aucun e-mail ni téléphone n’est renvoyé.' +
    NO_NAME_HINT,
  inputSchema: usersSchema,
  jsonSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      ...listJsonProperties,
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
        select: { id: true, status: true, user: { select: { id: true, fullName: true } } }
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
      href: tenantPath(ctx) + '/collaborators/' + row.user.id
    }));
    return displayPage(
      t('Collaborateurs'),
      [
        { key: 'name', label: t('Nom'), linkKey: 'href' },
        { key: 'status', label: t('Statut') },
        { key: 'roles', label: t('Rôles') }
      ],
      records,
      { ...page, total }
    );
  }
};
