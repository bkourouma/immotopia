/**
 * Destinataires des alertes de fin de bail (spec 053) : membres ACTIFS de l'agence
 * titulaires d'un droit, dans l'ordre « gestionnaire d'abord, puis administrateurs ».
 *
 * Règle commune aux rappels d'échéances de contentieux et au suivi des plans de paiement :
 *  1. le gestionnaire désigné (`preferredUserId`, créateur du bail ou du plan) s'il est
 *     utilisateur actif ET membre ACTIF de l'agence ; à défaut, les administrateurs de
 *     l'agence (rôle `TENANT_ADMIN`, `userRole` de l'agence) actifs et membres ACTIFS ;
 *  2. seuls les candidats titulaires du droit (`hasPermission`) sont retenus ;
 *  3. option `adminsWhenPreferredLacksPermission` : si le gestionnaire désigné n'a pas le
 *     droit, on retombe sur les administrateurs qui l'ont ;
 *  4. option `allowAnyMemberFallback` : si personne n'est retenu, les autres membres actifs
 *     de l'agence titulaires du droit.
 *
 * Isolation : `tenantId` dans chaque requête, `select` minimal sur `User` (jamais l'objet
 * complet, qui porte `passwordHash`). Le cache optionnel vaut pour UN passage : une seule
 * lecture des administrateurs, des membres et du droit par utilisateur.
 */
import { prisma } from '../../utils/database';
import { logger } from '../../utils/logger';
import { hasPermission } from '../../services/permission-service';

export interface ManagerRecipient {
  id: string;
  email: string;
  fullName: string | null;
  preferredLanguage: string | null;
}

/** Cache d'un passage (à créer avec `createRecipientCache`). */
export interface RecipientCache {
  admins?: ManagerRecipient[];
  members?: ManagerRecipient[];
  /** Gestionnaires désignés déjà lus (null = inactif ou non membre). */
  preferred: Map<string, ManagerRecipient | null>;
  /** Droit par `permission::utilisateur` (une seule lecture par passage). */
  allowed: Map<string, boolean>;
}

export function createRecipientCache(): RecipientCache {
  return { preferred: new Map(), allowed: new Map() };
}

export interface ResolveManagersInput {
  tenantId: string;
  /** Code du droit exigé (ex. `RENTAL_LITIGATION_VIEW`). */
  permission: string;
  /** Gestionnaire désigné (créateur du bail ou du plan), s'il y en a un. */
  preferredUserId?: string | null;
  cache?: RecipientCache;
  /** Si personne n'est retenu : les autres membres actifs titulaires du droit. */
  allowAnyMemberFallback?: boolean;
  /** Si le gestionnaire désigné n'a pas le droit : les administrateurs qui l'ont. */
  adminsWhenPreferredLacksPermission?: boolean;
  /** Libellé du journal quand personne n'est retenu (aucun journal si absent). */
  warnWhenEmpty?: string;
}

const RECIPIENT_SELECT = { id: true, email: true, fullName: true, preferredLanguage: true } as const;

async function canDo(userId: string, input: ResolveManagersInput, cache: RecipientCache): Promise<boolean> {
  const cacheKey = `${input.permission}::${userId}`;
  const known = cache.allowed.get(cacheKey);
  if (known !== undefined) return known;
  const allowed = await hasPermission(userId, input.permission, input.tenantId);
  cache.allowed.set(cacheKey, allowed);
  return allowed;
}

async function loadPreferred(
  tenantId: string,
  userId: string,
  cache: RecipientCache
): Promise<ManagerRecipient | null> {
  if (cache.preferred.has(userId)) return cache.preferred.get(userId) ?? null;
  const users = await prisma.user.findMany({
    where: { id: userId, isActive: true, memberships: { some: { tenantId, status: 'ACTIVE' } } },
    select: RECIPIENT_SELECT
  });
  const found = users[0] ?? null;
  cache.preferred.set(userId, found);
  return found;
}

async function loadAdmins(tenantId: string, cache: RecipientCache): Promise<ManagerRecipient[]> {
  if (cache.admins) return cache.admins;
  const role = await prisma.role.findUnique({ where: { key: 'TENANT_ADMIN' }, select: { id: true } });
  if (!role) {
    cache.admins = [];
    return cache.admins;
  }
  const links = await prisma.userRole.findMany({ where: { tenantId, roleId: role.id }, select: { userId: true } });
  const ids = [...new Set(links.map(link => link.userId))];
  cache.admins = ids.length
    ? await prisma.user.findMany({
        where: { id: { in: ids }, isActive: true, memberships: { some: { tenantId, status: 'ACTIVE' } } },
        select: RECIPIENT_SELECT
      })
    : [];
  return cache.admins;
}

async function loadMembers(tenantId: string, cache: RecipientCache): Promise<ManagerRecipient[]> {
  if (cache.members) return cache.members;
  cache.members = await prisma.user.findMany({
    where: { isActive: true, memberships: { some: { tenantId, status: 'ACTIVE' } } },
    select: RECIPIENT_SELECT
  });
  return cache.members;
}

/** Destinataires titulaires du droit, gestionnaire désigné d'abord. Liste vide si personne. */
export async function resolveManagersWithPermission(input: ResolveManagersInput): Promise<ManagerRecipient[]> {
  const { tenantId } = input;
  const cache = input.cache ?? createRecipientCache();

  const preferred = input.preferredUserId ? await loadPreferred(tenantId, input.preferredUserId, cache) : null;
  const candidates = preferred ? [preferred] : await loadAdmins(tenantId, cache);

  const selected: ManagerRecipient[] = [];
  const tried = new Set<string>();
  const collect = async (users: ManagerRecipient[]) => {
    for (const user of users) {
      if (tried.has(user.id)) continue;
      tried.add(user.id);
      if (await canDo(user.id, input, cache)) selected.push(user);
    }
  };

  await collect(candidates);
  if (selected.length === 0 && preferred && input.adminsWhenPreferredLacksPermission) {
    await collect(await loadAdmins(tenantId, cache));
  }
  if (selected.length === 0 && input.allowAnyMemberFallback) {
    await collect(await loadMembers(tenantId, cache));
  }
  if (selected.length === 0 && input.warnWhenEmpty) {
    logger.warn(input.warnWhenEmpty, { tenantId, permission: input.permission });
  }
  return selected;
}
