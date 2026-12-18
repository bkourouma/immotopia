import { InvitationStatus, Prisma, RoleScope } from '@prisma/client';
import { prisma, PrismaTransactionClient } from '../utils/database';
import { logger } from '../utils/logger';
import { t } from '../i18n';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  OptionNotIncludedError
} from '../middleware/error-middleware';
import { AuditActionKey } from '../types/audit-types';
import { recordAuditEvent } from './audit-service';
import { invalidatePermissionCache } from './permission-service';
import { isTenantOptionAvailable } from '../lib/subscription/option-access';
import { OPTION_PROVIDERS, type Feature } from '../lib/subscription/features';
import { DEFAULT_CATALOG } from '../lib/subscription/catalog';
import {
  MAX_CUSTOM_ROLES_PER_TENANT,
  generateCustomRoleKey,
  getAssignablePermissionKeys,
  tenantRoleScopeWhere
} from '../lib/rbac/tenant-roles';

/**
 * Profils d'utilisateurs propres à une agence : lecture, création, modification
 * et suppression.
 *
 * Règles qui tiennent tout le service :
 * - le périmètre d'agence est posé ICI (`Role` est exempté de la garde Prisma) :
 *   toute lecture par id passe par `tenantRoleScopeWhere` ; un profil d'une autre
 *   agence, inexistant, réservé ou de plateforme lève la même `NotFoundError` ;
 * - les profils standards (`tenantId` null) ne sont jamais modifiables ni supprimables ;
 * - l'écriture est verrouillée par le pack (option `CUSTOM_ROLES`) ; la lecture et
 *   la suppression restent possibles après une rétrogradation de pack ;
 * - toute écriture est sérialisée par agence (verrou consultatif) et ses contrôles
 *   (plafond, unicité du nom, permissions) sont rejoués sous ce verrou.
 */

export const ROLE_NAME_MIN = 2;
export const ROLE_NAME_MAX = 60;
export const ROLE_DESCRIPTION_MAX = 500;

/** Option de pack qui ouvre les profils personnalisés (`OPTION_PROVIDERS.CUSTOM_ROLES`). */
export const CUSTOM_ROLES_FEATURE = 'CUSTOM_ROLES' as const satisfies Feature;

/**
 * Noms de profils standards interdits aux profils personnalisés (comparaison
 * sans casse). Les `name` en base des profils standards s'y ajoutent au
 * moment de la vérification d'unicité.
 *
 * Reprend aussi les libellés de `ROLE_LABELS_FR`
 * (apps/web/src/constants/permissions-labels.ts) pour les profils standards de
 * scope TENANT : à tenir alignée avec ce fichier.
 */
export const STANDARD_ROLE_LABELS_FR: readonly string[] = Object.freeze([
  'Administrateur',
  "Administrateur de l'agence",
  'Gestionnaire',
  'Agent',
  'Agent immobilier',
  'Comptable',
  'Chef de chantier',
  'Magasinier',
  'Administrateur tenant',
  'Gestionnaire tenant',
  'Agent tenant',
  'Comptable tenant'
]);

/**
 * Libellés ANGLAIS et ARABES sous lesquels le web affiche les six profils
 * standards d'agence (TENANT_ADMIN, TENANT_MANAGER, TENANT_AGENT,
 * TENANT_ACCOUNTANT, TENANT_STOREKEEPER, TENANT_SITE_MANAGER). Valeurs relevées
 * dans les catalogues web (apps/web/src/i18n/locales/en et ar) pour les textes
 * français de `ROLE_LABELS_FR` (apps/web/src/constants/permissions-labels.ts) et
 * des libellés courts « Administrateur », « Gestionnaire », « Agent ».
 * Sans traduction dans les catalogues : « Administrateur tenant »,
 * « Gestionnaire tenant », « Agent tenant », « Comptable tenant » et
 * « Comptable » (affichés en français, donc couverts par
 * `STANDARD_ROLE_LABELS_FR`). À tenir alignée avec ces catalogues.
 */
export const STANDARD_ROLE_LABELS_TRANSLATED: readonly string[] = Object.freeze([
  // en
  'Administrator',
  'Manager',
  'Agent',
  'Site manager',
  'Storekeeper',
  // ar
  'مدير',
  'المدير',
  'الوكيل',
  'رئيس موقع',
  'أمين المخزن'
]);

/** Profil tel que la liste l'expose (contrat §3) ; dates en ISO 8601. */
export interface TenantRoleSummary {
  id: string;
  key: string;
  name: string;
  description: string | null;
  /** Vrai pour un profil créé par l'agence, faux pour un profil standard. */
  isCustom: boolean;
  permissionCount: number;
  memberCount: number;
  createdAt: string;
  updatedAt: string;
}

/** Profil avec ses clés de permission (triées). */
export interface TenantRoleDetail extends TenantRoleSummary {
  permissionKeys: string[];
}

/** Permission qu'un profil personnalisé peut porter. */
export interface AssignablePermission {
  key: string;
  description: string | null;
}

/** Ce que l'agence peut faire avec les profils personnalisés (pack, plafond). */
export interface TenantRoleCapabilities {
  customRolesAvailable: boolean;
  includedInPacks: string[];
  customRoleCount: number;
  maxCustomRoles: number;
}

export interface CreateTenantRoleInput {
  name: string;
  description?: string | null;
  permissionKeys: string[];
}

export interface UpdateTenantRoleInput {
  name?: string;
  description?: string | null;
  permissionKeys?: string[];
}

const ROLE_DETAIL_SELECT = {
  id: true,
  key: true,
  name: true,
  description: true,
  tenantId: true,
  createdAt: true,
  updatedAt: true,
  permissions: { select: { permission: { select: { key: true } } } }
} satisfies Prisma.RoleSelect;

type RoleDetailRow = Prisma.RoleGetPayload<{ select: typeof ROLE_DETAIL_SELECT }>;

/** Rang des profils standards dans la liste : l'ordre des clés ci-dessous, puis les autres. */
const STANDARD_KEY_ORDER: readonly string[] = ['TENANT_ADMIN', 'TENANT_MANAGER', 'TENANT_AGENT', 'TENANT_ACCOUNTANT'];

type RoleClient = Pick<PrismaTransactionClient, 'role'>;
type UserRoleClient = Pick<PrismaTransactionClient, 'userRole'>;

/**
 * Caractères de format interdits dans un nom : tout `\p{Cf}` sauf U+200C (ZWNJ)
 * et U+200D (ZWJ), employés par l'écriture arabe et persane. Liste explicite :
 * U+200B, marques de direction U+200E/U+200F, U+202A à U+202E, isolats U+2066 à
 * U+2069 et U+FEFF (que `trim()` avalerait en bord s'il n'était pas refusé).
 * S'y ajoutent les blancs invisibles qui ne sont ni des espaces ni des `\p{Cf}` :
 * U+115F et U+1160 (fillers Hangul), U+3164, U+FFA0 et U+2800 (Braille vide).
 * Les sélecteurs de variation ne sont PAS refusés (un émoji en porte) : le
 * squelette de comparaison les retire.
 */
const FORBIDDEN_FORMAT_CHARS =
  /[\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF\u115F\u1160\u3164\uFFA0\u2800]|(?![\u200C\u200D])\p{Cf}/u;

/** Suite d'espaces ordinaires ou Unicode (`\p{Z}`, dont U+00A0, U+2028 et U+2029). */
const SPACE_RUN = /[\s\p{Z}]+/gu;

/**
 * Vrai si le texte BRUT (avant tout nettoyage : `trim()` avalerait U+FEFF en
 * bord) ne contient ni virgule, ni `<`, ni `>`, ni caractère de contrôle, ni
 * caractère de format ou de direction interdit.
 */
export function hasValidRoleNameCharacters(name: string): boolean {
  if (typeof name !== 'string') return false;
  return !/[,<>]/.test(name) && !/\p{Cc}/u.test(name) && !FORBIDDEN_FORMAT_CHARS.test(name);
}

/** Nom nettoyé : toute suite d'espaces (Unicode compris) devient un espace ordinaire, sans espace de bord. */
export function cleanRoleName(name: string): string {
  return name.replace(SPACE_RUN, ' ').trim();
}

/**
 * Vrai si le nom a des caractères autorisés (texte brut) et, une fois nettoyé,
 * 2 à 60 caractères. Le nom est ensuite affiché tel quel : pas de balisage.
 */
export function isValidRoleName(name: string): boolean {
  if (!hasValidRoleNameCharacters(name)) return false;
  const cleaned = cleanRoleName(name);
  return cleaned.length >= ROLE_NAME_MIN && cleaned.length <= ROLE_NAME_MAX;
}

/**
 * Squelette de comparaison d'unicité : NFKD, sans marques (`\p{M}` : accents
 * décomposés, U+034F, sélecteurs de variation) ni caractères de format
 * (`\p{Cf}`), espaces réduits, sans casse. « Gérant » et « Gerant » sont donc le
 * même nom, comme « ADMİNİSTRATEUR » (İ turc) et « Administrateur ». Le nom
 * STOCKÉ ne change pas (accents conservés). Limite connue : les homoglyphes
 * d'une autre écriture (« А » cyrillique, « ı » sans point) ne sont pas ramenés.
 */
function nameSkeleton(name: string): string {
  return cleanRoleName(name.normalize('NFKD').replace(/[\p{M}\p{Cf}]/gu, '')).toLowerCase();
}

/** Nom validé et nettoyé, sinon 400 (défense en profondeur : le contrôleur valide déjà). */
function requireValidName(name: string): string {
  if (!isValidRoleName(name)) throw new BadRequestError(t('Nom de profil invalide.'));
  return cleanRoleName(name);
}

/** Description nettoyée : vide ou null devient null ; trop longue, 400. */
function cleanDescription(description: string | null | undefined): string | null {
  const trimmed = typeof description === 'string' ? description.trim() : '';
  if (trimmed.length > ROLE_DESCRIPTION_MAX) throw new BadRequestError(t('Description de profil trop longue.'));
  return trimmed === '' ? null : trimmed;
}

/** Clés triées et sans doublon. */
function sortedUnique(keys: readonly string[]): string[] {
  return [...new Set(keys)].sort();
}

function permissionKeysOf(row: RoleDetailRow): string[] {
  return sortedUnique(row.permissions.map(rp => rp.permission.key));
}

function toDetail(row: RoleDetailRow, memberCount: number): TenantRoleDetail {
  const permissionKeys = permissionKeysOf(row);
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    description: row.description,
    isCustom: row.tenantId !== null,
    permissionCount: permissionKeys.length,
    memberCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    permissionKeys
  };
}

/**
 * Charge un profil DANS le périmètre de l'agence (lecture par id jamais isolée
 * de `tenantRoleScopeWhere`). Une ligne d'une autre agence est rejetée une
 * seconde fois en mémoire. Toutes les causes d'absence donnent la même 404.
 */
async function loadRoleInScope(client: RoleClient, tenantId: string, roleId: string): Promise<RoleDetailRow> {
  const row = await client.role.findFirst({
    where: { AND: [tenantRoleScopeWhere(tenantId), { id: roleId }] },
    select: ROLE_DETAIL_SELECT
  });
  if (!row || (row.tenantId !== null && row.tenantId !== tenantId)) {
    throw new NotFoundError(t('Profil introuvable.'));
  }
  return row;
}

/** Un profil standard n'appartient pas à l'agence : il ne se modifie ni ne se supprime. */
function assertCustomRole(row: { tenantId: string | null }): void {
  if (row.tenantId === null) throw new ForbiddenError(t('Les profils standards ne sont pas modifiables.'));
}

/**
 * Les profils personnalisés sont une option de pack : sans elle, l'écriture est
 * refusée (403 `OPTION_NOT_INCLUDED`, même forme que le garde d'abonnement).
 * Les profils déjà créés restent lisibles, attribuables et supprimables.
 */
async function assertCustomRolesAvailable(tenantId: string): Promise<void> {
  if (await isTenantOptionAvailable(tenantId, CUSTOM_ROLES_FEATURE)) return;
  throw new OptionNotIncludedError(
    CUSTOM_ROLES_FEATURE,
    null,
    t("Les profils personnalisés ne sont pas compris dans l'abonnement de votre agence.")
  );
}

/**
 * Verrou consultatif de transaction par agence : deux écritures de profils de
 * la même agence se suivent, sinon le plafond et l'unicité du nom, vérifiés par
 * lecture, se contourneraient en parallèle. Même motif que `lockTenantAdminsTx`
 * (membership-service). Relâché au commit ou au rollback.
 */
async function lockTenantRolesTx(tx: PrismaTransactionClient, tenantId: string): Promise<void> {
  const key = `tenant-roles:${tenantId}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
}

/**
 * Porteurs d'un profil dans l'agence : lignes `user_roles` de l'agence dont
 * l'utilisateur a une appartenance à l'agence, quel que soit son statut.
 */
function memberWhere(tenantId: string, roleId: string): Prisma.UserRoleWhereInput {
  return { roleId, tenantId, user: { memberships: { some: { tenantId } } } };
}

function countMembers(client: UserRoleClient, tenantId: string, roleId: string): Promise<number> {
  return client.userRole.count({ where: memberWhere(tenantId, roleId) });
}

/** Vide le cache de permissions de chacun des utilisateurs (distincts) dans l'agence. */
function invalidateCaches(userIds: readonly string[], tenantId: string): void {
  for (const userId of new Set(userIds)) invalidatePermissionCache(userId, tenantId);
}

/**
 * Le nom est libre dans l'agence : ni profil de l'agence (autre que
 * `excludeId`), ni profil standard (en base), ni libellé standard connu.
 * À appeler sous le verrou de l'agence.
 */
async function assertNameAvailable(tx: RoleClient, tenantId: string, name: string, excludeId?: string): Promise<void> {
  const wanted = nameSkeleton(name);
  const conflict = () => new ConflictError(t('Un profil porte déjà ce nom.'));
  const knownLabels = [...STANDARD_ROLE_LABELS_FR, ...STANDARD_ROLE_LABELS_TRANSLATED];
  if (knownLabels.some(label => nameSkeleton(label) === wanted)) throw conflict();

  // Tous les profils standards (tenantId null), quel que soit leur scope : les
  // rôles de plateforme (PLATFORM_*) sont aussi interdits comme noms.
  const rows = await tx.role.findMany({
    where: { OR: [{ tenantId: null }, { tenantId }] },
    select: { id: true, name: true, tenantId: true }
  });
  if (rows.some(row => row.id !== excludeId && nameSkeleton(row.name) === wanted)) throw conflict();
}

/**
 * Clés demandées (au moins une, dédoublonnées, toutes attribuables) et leurs
 * identifiants. Rejouée sous le verrou : le catalogue attribuable peut changer.
 */
async function resolvePermissionIds(
  tx: PrismaTransactionClient,
  requestedKeys: readonly string[]
): Promise<{ keys: string[]; ids: string[] }> {
  const invalid = () => new BadRequestError(t('Permission inconnue ou non attribuable.'));
  const keys = sortedUnique(requestedKeys);
  if (keys.length === 0) throw invalid();

  const assignable = new Set(await getAssignablePermissionKeys(tx));
  if (keys.some(key => !assignable.has(key))) throw invalid();

  const rows = await tx.permission.findMany({ where: { key: { in: keys } }, select: { id: true, key: true } });
  if (rows.length !== keys.length) throw invalid();
  return { keys, ids: rows.map(row => row.id) };
}

function rankOf(row: { key: string; tenantId: string | null }): number {
  if (row.tenantId !== null) return 200;
  const index = STANDARD_KEY_ORDER.indexOf(row.key);
  return index >= 0 ? index : 100;
}

function compareRoles(
  a: { key: string; name: string; tenantId: string | null },
  b: { key: string; name: string; tenantId: string | null }
): number {
  return rankOf(a) - rankOf(b) || a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' });
}

/** Nombre de porteurs par profil, en une seule requête. */
async function countMembersByRole(tenantId: string, roleIds: string[]): Promise<Map<string, number>> {
  if (roleIds.length === 0) return new Map();
  const groups = await prisma.userRole.groupBy({
    by: ['roleId'],
    where: { tenantId, roleId: { in: roleIds }, user: { memberships: { some: { tenantId } } } },
    _count: { _all: true }
  });
  return new Map(groups.map(group => [group.roleId, group._count._all]));
}

/**
 * Profils visibles par l'agence : standards puis personnalisés, avec leurs
 * décomptes de permissions et de porteurs (une requête de décompte pour tous).
 */
export async function listTenantRoles(tenantId: string): Promise<TenantRoleSummary[]> {
  const rows = await prisma.role.findMany({
    where: tenantRoleScopeWhere(tenantId),
    select: {
      id: true,
      key: true,
      name: true,
      description: true,
      tenantId: true,
      createdAt: true,
      updatedAt: true,
      _count: { select: { permissions: true } }
    }
  });
  const visible = rows.filter(row => row.tenantId === null || row.tenantId === tenantId);
  const members = await countMembersByRole(
    tenantId,
    visible.map(row => row.id)
  );
  return visible.sort(compareRoles).map(row => ({
    id: row.id,
    key: row.key,
    name: row.name,
    description: row.description,
    isCustom: row.tenantId !== null,
    permissionCount: row._count.permissions,
    memberCount: members.get(row.id) ?? 0,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }));
}

/** Un profil de l'agence (ou standard) avec ses permissions ; 404 uniforme hors périmètre. */
export async function getTenantRole(tenantId: string, roleId: string): Promise<TenantRoleDetail> {
  const row = await loadRoleInScope(prisma, tenantId, roleId);
  return toDetail(row, await countMembers(prisma, tenantId, roleId));
}

/** Permissions qu'un profil personnalisé peut porter (catalogue de l'administrateur moins les clés interdites). */
export async function listAssignablePermissions(): Promise<AssignablePermission[]> {
  const keys = await getAssignablePermissionKeys();
  return prisma.permission.findMany({
    where: { key: { in: keys } },
    select: { key: true, description: true },
    orderBy: { key: 'asc' }
  });
}

interface PackLabel {
  code: string;
  name: string;
  sortOrder: number;
}

/**
 * Packs qui ouvrent l'option, avec le nom que le super-admin a pu éditer en
 * base ; repli sur le catalogue par défaut si la lecture échoue.
 */
async function loadPackLabels(codes: readonly string[]): Promise<PackLabel[]> {
  const defaults = new Map<string, PackLabel>(
    DEFAULT_CATALOG.filter(item => codes.includes(item.code)).map(item => [
      item.code,
      { code: item.code, name: item.name, sortOrder: item.sortOrder }
    ])
  );
  try {
    const rows = await prisma.catalogItem.findMany({
      where: { code: { in: [...codes] } },
      select: { code: true, name: true, sortOrder: true }
    });
    for (const row of rows) defaults.set(row.code, row);
  } catch (error) {
    logger.warn('Tenant roles: catalog unavailable, falling back to default catalog', {
      error: error instanceof Error ? error.message : String(error)
    });
  }
  return [...defaults.values()];
}

/**
 * Disponibilité des profils personnalisés pour l'agence : même calcul que le
 * verrou d'écriture, plus les packs qui l'incluent (pour proposer la montée
 * en gamme) et le plafond.
 */
export async function getTenantRoleCapabilities(tenantId: string): Promise<TenantRoleCapabilities> {
  const packCodes = OPTION_PROVIDERS[CUSTOM_ROLES_FEATURE]?.packs ?? [];
  const [customRolesAvailable, customRoleCount, labels] = await Promise.all([
    isTenantOptionAvailable(tenantId, CUSTOM_ROLES_FEATURE),
    prisma.role.count({ where: { tenantId, scope: RoleScope.TENANT } }),
    loadPackLabels(packCodes)
  ]);
  return {
    customRolesAvailable,
    includedInPacks: labels.sort((a, b) => a.sortOrder - b.sortOrder).map(label => t(label.name)),
    customRoleCount,
    maxCustomRoles: MAX_CUSTOM_ROLES_PER_TENANT
  };
}

/**
 * Crée un profil personnalisé. La clé, le scope et l'agence viennent du
 * serveur, jamais de l'entrée. Ordre : nom valide, pack, puis transaction
 * verrouillée qui rejoue plafond, unicité et permissions, et écrit l'audit.
 */
export async function createTenantRole(
  tenantId: string,
  actorUserId: string,
  input: CreateTenantRoleInput
): Promise<TenantRoleDetail> {
  const name = requireValidName(input.name);
  const description = cleanDescription(input.description);
  await assertCustomRolesAvailable(tenantId);

  return prisma.$transaction(async tx => {
    await lockTenantRolesTx(tx, tenantId);
    const existing = await tx.role.count({ where: { tenantId, scope: RoleScope.TENANT } });
    if (existing >= MAX_CUSTOM_ROLES_PER_TENANT) throw new ConflictError(t('Nombre maximal de profils atteint.'));
    await assertNameAvailable(tx, tenantId, name);
    const { keys, ids } = await resolvePermissionIds(tx, input.permissionKeys);

    const row = await tx.role.create({
      data: {
        key: generateCustomRoleKey(),
        name,
        description,
        scope: RoleScope.TENANT,
        tenantId,
        permissions: { create: ids.map(permissionId => ({ permissionId })) }
      },
      select: ROLE_DETAIL_SELECT
    });
    await recordAuditEvent(tx, {
      actorUserId,
      tenantId,
      actionKey: AuditActionKey.TENANT_ROLE_CREATED,
      entityType: 'Role',
      entityId: row.id,
      payload: { roleName: name },
      changes: { permissionKeys: { before: [], after: keys } }
    });
    return toDetail(row, 0);
  });
}

interface UpdateOutcome {
  detail: TenantRoleDetail;
  permissionsChanged: boolean;
}

/** Remplace l'ensemble des permissions du profil ; renvoie les nouvelles clés. */
async function replacePermissions(
  tx: PrismaTransactionClient,
  roleId: string,
  resolved: { keys: string[]; ids: string[] }
): Promise<string[]> {
  const { keys, ids } = resolved;
  await tx.rolePermission.deleteMany({ where: { roleId } });
  await tx.rolePermission.createMany({ data: ids.map(permissionId => ({ roleId, permissionId })) });
  return keys;
}

/** Champs réellement modifiés, au format du journal d'audit. */
function diffChanges(
  before: RoleDetailRow,
  after: RoleDetailRow,
  beforeKeys: string[],
  afterKeys: string[]
): Record<string, { before: unknown; after: unknown }> {
  const changes: Record<string, { before: unknown; after: unknown }> = {};
  if (before.name !== after.name) changes.name = { before: before.name, after: after.name };
  if (before.description !== after.description) {
    changes.description = { before: before.description, after: after.description };
  }
  if (beforeKeys.join('\u0000') !== afterKeys.join('\u0000')) {
    changes.permissionKeys = { before: beforeKeys, after: afterKeys };
  }
  return changes;
}

async function applyUpdate(
  tx: PrismaTransactionClient,
  tenantId: string,
  roleId: string,
  actorUserId: string,
  input: { name?: string; description?: string | null; permissionKeys?: string[] }
): Promise<UpdateOutcome> {
  await lockTenantRolesTx(tx, tenantId);
  const current = await loadRoleInScope(tx, tenantId, roleId);
  assertCustomRole(current);

  const beforeKeys = permissionKeysOf(current);
  const requestedKeys =
    input.permissionKeys === undefined ? undefined : await resolvePermissionIds(tx, input.permissionKeys);
  const nameChanged = input.name !== undefined && input.name !== current.name;
  const descriptionChanged = input.description !== undefined && input.description !== current.description;
  const permissionsDiffer =
    requestedKeys !== undefined && requestedKeys.keys.join('\u0000') !== beforeKeys.join('\u0000');

  // Aucun changement réel : ni écriture, ni audit, ni invalidation ; le détail courant.
  if (!nameChanged && !descriptionChanged && !permissionsDiffer) {
    return { detail: toDetail(current, await countMembers(tx, tenantId, roleId)), permissionsChanged: false };
  }

  if (nameChanged) await assertNameAvailable(tx, tenantId, input.name as string, roleId);
  const afterKeys =
    requestedKeys !== undefined && permissionsDiffer ? await replacePermissions(tx, roleId, requestedKeys) : beforeKeys;

  // Toujours appelé : `updatedAt` bouge même si seules les permissions changent.
  const updated = await tx.role.update({
    where: { id: roleId },
    data: { name: input.name, description: input.description },
    select: ROLE_DETAIL_SELECT
  });
  const changes = diffChanges(current, updated, beforeKeys, afterKeys);
  const added = afterKeys.filter(key => !beforeKeys.includes(key));
  const removed = beforeKeys.filter(key => !afterKeys.includes(key));
  await recordAuditEvent(tx, {
    actorUserId,
    tenantId,
    actionKey: AuditActionKey.TENANT_ROLE_UPDATED,
    entityType: 'Role',
    entityId: roleId,
    payload: { roleName: updated.name, added, removed },
    changes
  });
  return {
    detail: toDetail(updated, await countMembers(tx, tenantId, roleId)),
    permissionsChanged: 'permissionKeys' in changes
  };
}

/**
 * Modifie un profil personnalisé (nom, description, permissions remplacées en
 * bloc). Ordre des refus : introuvable (404), profil standard (403), pack (403),
 * puis validation et transaction verrouillée. Si les permissions ont changé, le
 * cache de permissions de chaque porteur est vidé après le commit.
 */
export async function updateTenantRole(
  tenantId: string,
  roleId: string,
  actorUserId: string,
  input: UpdateTenantRoleInput
): Promise<TenantRoleDetail> {
  assertCustomRole(await loadRoleInScope(prisma, tenantId, roleId));
  await assertCustomRolesAvailable(tenantId);

  const clean = {
    name: input.name === undefined ? undefined : requireValidName(input.name),
    description: input.description === undefined ? undefined : cleanDescription(input.description),
    permissionKeys: input.permissionKeys
  };
  const { detail, permissionsChanged } = await prisma.$transaction(tx =>
    applyUpdate(tx, tenantId, roleId, actorUserId, clean)
  );

  if (permissionsChanged) {
    const holders = await prisma.userRole.findMany({ where: { roleId, tenantId }, select: { userId: true } });
    invalidateCaches(
      holders.map(holder => holder.userId),
      tenantId
    );
  }
  return detail;
}

/** Refuse la suppression d'un profil encore porté ou promis par une invitation en attente. */
async function assertRoleUnused(tx: PrismaTransactionClient, tenantId: string, roleId: string): Promise<void> {
  const members = await countMembers(tx, tenantId, roleId);
  const invitations = await tx.invitation.count({
    where: {
      tenantId,
      status: InvitationStatus.PENDING,
      expiresAt: { gt: new Date() },
      roleIds: { has: roleId }
    }
  });
  if (members > 0 || invitations > 0) {
    // P6-08 : les deux décomptes (spec 052) et, en plus, les porteurs (3 au plus).
    const names = members > 0 ? await holderNames(tx, tenantId, roleId) : [];
    if (names.length > 0) {
      const others = Math.max(0, members - names.length);
      const shown =
        others > 0 ? t('{{names}} et {{others}} autre(s)', { names: names.join(', '), others }) : names.join(', ');
      throw new ConflictError(
        t(
          "Ce profil est encore utilisé : {{members}} collaborateur(s) ({{names}}) et {{invitations}} invitation(s) en attente. Retirez-le d'abord.",
          { members, names: shown, invitations }
        )
      );
    }
    throw new ConflictError(
      t(
        "Ce profil est encore utilisé : {{members}} collaborateur(s) et {{invitations}} invitation(s) en attente. Retirez-le d'abord.",
        { members, invitations }
      )
    );
  }
}

/** Noms (à défaut l'e-mail) de trois porteurs au plus du profil dans l'agence. */
async function holderNames(tx: PrismaTransactionClient, tenantId: string, roleId: string): Promise<string[]> {
  const rows = await tx.userRole.findMany({
    where: memberWhere(tenantId, roleId),
    orderBy: { createdAt: 'asc' },
    take: 3,
    select: { user: { select: { fullName: true, email: true } } }
  });
  return rows.map(row => row.user?.fullName?.trim() || row.user?.email || '').filter(Boolean);
}

async function applyDelete(
  tx: PrismaTransactionClient,
  tenantId: string,
  roleId: string,
  actorUserId: string
): Promise<string[]> {
  await lockTenantRolesTx(tx, tenantId);
  // Verrou de ligne : une attribution concurrente insère dans `user_roles` avec une
  // clé étrangère vers cette ligne ; elle attend donc la fin de la suppression (et
  // échoue), au lieu de se glisser entre le décompte des porteurs et le `DELETE`.
  await tx.$queryRaw`SELECT id FROM roles WHERE id = ${roleId} FOR UPDATE`;

  const current = await loadRoleInScope(tx, tenantId, roleId);
  assertCustomRole(current);
  await assertRoleUnused(tx, tenantId, roleId);

  // Lignes orphelines comprises (utilisateur sans appartenance) : leur cache doit aussi tomber.
  const holders = await tx.userRole.findMany({ where: { roleId, tenantId }, select: { userId: true } });
  await tx.role.delete({ where: { id: roleId } });
  await recordAuditEvent(tx, {
    actorUserId,
    tenantId,
    actionKey: AuditActionKey.TENANT_ROLE_DELETED,
    entityType: 'Role',
    entityId: roleId,
    payload: { roleName: current.name },
    changes: { permissionKeys: { before: permissionKeysOf(current), after: [] } }
  });
  return holders.map(holder => holder.userId);
}

/**
 * Supprime un profil personnalisé qu'aucun collaborateur ni aucune invitation
 * en attente n'utilise. Volontairement non soumise au verrou de pack : une
 * agence rétrogradée doit pouvoir faire le ménage.
 */
export async function deleteTenantRole(tenantId: string, roleId: string, actorUserId: string): Promise<void> {
  assertCustomRole(await loadRoleInScope(prisma, tenantId, roleId));
  const holderIds = await prisma.$transaction(tx => applyDelete(tx, tenantId, roleId, actorUserId));
  invalidateCaches(holderIds, tenantId);
}
