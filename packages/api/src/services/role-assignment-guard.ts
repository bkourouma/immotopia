import { ForbiddenError } from '../middleware/error-middleware';
import { t } from '../i18n';
import { AssignableRole } from '../lib/rbac/tenant-roles';
import { getUserPermissions } from './permission-service';
import { isActiveTenantAdmin, isSuperAdminUser } from './tenant-admin-guard';

/**
 * Règle de non-escalade des profils d'utilisateurs personnalisés.
 *
 * Attribuer un profil PERSONNALISÉ (`tenantId` non nul) exige que l'acteur soit
 * super-admin, administrateur ACTIF de l'agence, ou détienne lui-même toutes
 * les permissions du profil : un gestionnaire ne se fabrique pas, ni ne
 * confère, plus de droits que les siens. Les profils standards gardent leurs
 * gardes actuelles (dont la garde administrateur) : ils ne sont pas contrôlés ici.
 *
 * Écrite une seule fois : membres (`updateMemberRoles`) et invitations
 * (création, renvoi, flux super-admin) l'appellent avec les rôles déjà résolus
 * par `findAssignableRolesOrThrow`. `actorMayAssignRoles` est la variante
 * booléenne, pour qu'un appelant choisisse lui-même son erreur (acceptation
 * d'une invitation : l'invité ne lit pas un message adressé à l'invitant).
 */
export async function actorMayAssignRoles(
  actorUserId: string | undefined,
  tenantId: string,
  roles: ReadonlyArray<Pick<AssignableRole, 'tenantId' | 'permissionKeys'>>
): Promise<boolean> {
  const customRoles = roles.filter(role => role.tenantId !== null);
  if (customRoles.length === 0) return true;
  if (!actorUserId) return false;
  if (await isSuperAdminUser(actorUserId)) return true;
  if (await isActiveTenantAdmin(actorUserId, tenantId)) return true;

  const held = new Set(await getUserPermissions(actorUserId, tenantId, { fresh: true }));
  return customRoles.every(role => role.permissionKeys.every(key => held.has(key)));
}

/** Variante qui lève `ForbiddenError` quand `actorMayAssignRoles` est faux. */
export async function assertActorMayAssignRoles(
  actorUserId: string | undefined,
  tenantId: string,
  roles: ReadonlyArray<Pick<AssignableRole, 'tenantId' | 'permissionKeys'>>
): Promise<void> {
  if (!(await actorMayAssignRoles(actorUserId, tenantId, roles))) {
    throw new ForbiddenError(t('Vous ne pouvez pas attribuer un profil qui donne plus de droits que les vôtres.'));
  }
}
