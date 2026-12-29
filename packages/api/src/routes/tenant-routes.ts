import { Router } from 'express';
import {
  getTenantPublicProfileHandler,
  getTenant,
  getTenantBySlugHandler,
  listTenants,
  getTenantClientsHandler,
  syncOwnerClientsHandler,
  getMyMemberships,
  unregisterFromTenant,
  updateTenantSelfHandler,
  uploadTenantLogoHandler
} from '../controllers/tenant-controller';
import { logoUpload } from '../middleware/logo-upload-middleware';
import {
  inviteCollaboratorHandler,
  resendInvitationHandler,
  revokeInvitationHandler,
  listInvitationsHandler
} from '../controllers/invitation-controller';
import {
  listMembersHandler,
  listAssignableMembersHandler,
  getMemberHandler,
  updateMemberHandler,
  disableMemberHandler,
  enableMemberHandler,
  resetPasswordHandler,
  revokeSessionsHandler
} from '../controllers/membership-controller';
import {
  listTenantRolesHandler,
  getTenantRoleCapabilitiesHandler,
  listAssignablePermissionsHandler,
  getTenantRoleHandler,
  createTenantRoleHandler,
  updateTenantRoleHandler,
  deleteTenantRoleHandler
} from '../controllers/tenant-role-controller';
import { authenticate } from '../middleware/auth-middleware';
import { requirePermission, requireAnyPermission } from '../middleware/rbac-middleware';
import { requireTenantAccess, requireTenantCollaborator } from '../middleware/tenant-middleware';
import { TENANT_CLIENTS_READ_PERMISSIONS } from '../lib/rbac/tenant-clients-access';
import { getEntitlementsHandler } from '../controllers/subscription-v2-controller';
import {
  createExtensionRequestHandler,
  getCheckoutHandler,
  paymentAvailabilityHandler,
  startCheckoutHandler,
  tenantGetInvoicePaymentHandler,
  tenantListExtensionRequestsHandler,
  tenantListExtensionOffersHandler
} from '../controllers/platform-billing-controller';
import { startUpgradeHandler } from '../controllers/subscription-upgrade-controller';
import { platformInvoiceTenantRouter } from './platform-invoice-routes';

const router = Router();

// Public routes — vitrine d'agence : seuls les champs de PUBLIC_TENANT_SELECT
// (services/tenant-service.ts) sortent.
router.get('/', listTenants);
router.get('/slug/:slug', getTenantBySlugHandler);

// Protected routes - MUST come before /:tenantId to avoid route conflicts
router.get('/my-memberships', authenticate, getMyMemberships);

// Tenant self-update route (requires tenant access and permission)
// Note: Placed before other /:tenantId routes to avoid conflicts
router.patch(
  '/:tenantId',
  authenticate,
  requireTenantAccess,
  requirePermission('TENANT_SETTINGS_EDIT'),
  updateTenantSelfHandler
);

// Depot du logo d'agence (lot G). Le super-admin passe (requireTenantAccess
// le laisse toujours entrer), un collaborateur a besoin de TENANT_SETTINGS_EDIT.
router.post(
  '/:tenantId/logo',
  authenticate,
  requireTenantAccess,
  requirePermission('TENANT_SETTINGS_EDIT'),
  logoUpload.single('logo'),
  uploadTenantLogoHandler
);

// Fiche d'une agence : reservee a ses collaborateurs et au super-admin. Le
// controleur n'y joint les collaborateurs (USERS_VIEW), l'abonnement et les
// factures (TENANT_SETTINGS_VIEW) et les clients (TENANT_CLIENTS_READ_PERMISSIONS)
// que pour qui a deja droit a leur route dediee ; seul le super-admin recoit la
// fiche complete.
router.get('/:tenantId', authenticate, requireTenantAccess, requireTenantCollaborator, getTenant);

// Fiche publique reduite (vitrine + contact) : ouverte a tout utilisateur
// rattache a l'agence, y compris un client de portail (TenantClient), qui n'a
// pas acces a la fiche complete ci-dessus.
router.get('/:tenantId/public-profile', authenticate, requireTenantAccess, getTenantPublicProfileHandler);

// Droits de l'agence (abonnement par packs) : modules, lecture seule,
// capacites et consommation. Lu par le menu et les gardes de la vague 2
// (docs/architecture/PLAN-ABONNEMENTS.md).
router.get(
  '/:tenantId/entitlements',
  authenticate,
  requireTenantAccess,
  requireTenantCollaborator,
  getEntitlementsHandler
);
// Factures PLATFORM de l'agence (vague 3, lot A) : liste, detail, PDF.
router.use(platformInvoiceTenantRouter);
// Abonnement vu par l'agence (vague 3, lot B) : paiement en ligne des
// factures sur le compte ImmoTopia et demandes d'extension. `/subscription`
// est EXEMPT dans lib/subscription/route-features.ts : une agence en lecture
// seule doit pouvoir payer pour en sortir.
router.get(
  '/:tenantId/subscription/payment-availability',
  authenticate,
  requireTenantAccess,
  requirePermission('TENANT_SETTINGS_VIEW'),
  paymentAvailabilityHandler
);
router.post(
  '/:tenantId/subscription/invoices/:invoiceId/checkout',
  authenticate,
  requireTenantAccess,
  requirePermission('TENANT_SETTINGS_EDIT'),
  startCheckoutHandler
);
// Montee de palier de l'espace particulier (lot 4D) : facture du premier mois
// du pack payant puis paiement en ligne ; le pack ne change qu'au reglement
// confirme par le serveur. `/subscription` est EXEMPT de la lecture seule.
router.post(
  '/:tenantId/subscription/upgrade',
  authenticate,
  requireTenantAccess,
  requirePermission('TENANT_SETTINGS_EDIT'),
  startUpgradeHandler
);
router.get(
  '/:tenantId/subscription/invoices/:invoiceId/payment',
  authenticate,
  requireTenantAccess,
  requirePermission('TENANT_SETTINGS_VIEW'),
  tenantGetInvoicePaymentHandler
);
router.get(
  '/:tenantId/subscription/checkouts/:codePaiement',
  authenticate,
  requireTenantAccess,
  requirePermission('TENANT_SETTINGS_VIEW'),
  getCheckoutHandler
);
router.get(
  '/:tenantId/subscription/extension-offers',
  authenticate,
  requireTenantAccess,
  requirePermission('TENANT_SETTINGS_VIEW'),
  tenantListExtensionOffersHandler
);
router.get(
  '/:tenantId/subscription/extension-requests',
  authenticate,
  requireTenantAccess,
  requirePermission('TENANT_SETTINGS_VIEW'),
  tenantListExtensionRequestsHandler
);
router.post(
  '/:tenantId/subscription/extension-requests',
  authenticate,
  requireTenantAccess,
  requirePermission('TENANT_SETTINGS_EDIT'),
  createExtensionRequestHandler
);
// L'auto-inscription (POST /:tenantId/register) est fermee : un compte client
// est cree par l'agence (invitation, conversion de contact).

// Annuaire des clients (noms et e-mails) : collaborateurs de l'agence qui ont le
// droit d'ecriture d'un des ecrans ou l'on choisit un client.
router.get(
  '/:tenantId/clients',
  authenticate,
  requireTenantAccess,
  requireTenantCollaborator,
  requireAnyPermission(TENANT_CLIENTS_READ_PERMISSIONS),
  getTenantClientsHandler
);

// Rattrapage idempotent des propriétaires : les contacts convertis au rôle
// Propriétaire avant que la conversion ne crée leur TenantClient. Écriture,
// donc POST (jamais dans le GET de la liste). Elle peut créer des comptes
// (sans aucune notification) : réservée à qui peut modifier les contacts (les
// appels du web tolèrent le refus et lisent alors la liste existante).
router.post(
  '/:tenantId/clients/sync-owners',
  authenticate,
  requireTenantAccess,
  requireTenantCollaborator,
  requirePermission('CRM_CONTACTS_EDIT'),
  syncOwnerClientsHandler
);

router.delete('/:tenantId/unregister', authenticate, unregisterFromTenant);

// L'alias POST /api/tenants a ete supprime (lot F2) : la creation d'agence
// est desormais POST /api/admin/tenants uniquement (provisionTenantHandler),
// qui remplace l'ancien `createTenantHandler` a comportement minimal.

// Tenant user management routes (require tenant context and permissions).
// `requireTenantCollaborator` : un membre désactivé resté client de l'agence
// passe `requireTenantAccess` (en client) ; il n'atteint plus la gestion des
// membres, quelles que soient ses anciennes lignes user_roles.
router.get(
  '/:tenantId/invitations',
  authenticate,
  requireTenantAccess,
  requireTenantCollaborator,
  requirePermission('USERS_VIEW'),
  listInvitationsHandler
);

router.post(
  '/:tenantId/users/invite',
  authenticate,
  requireTenantAccess,
  requireTenantCollaborator,
  requirePermission('USERS_CREATE'),
  inviteCollaboratorHandler
);

router.post(
  '/:tenantId/users/invitations/:invitationId/resend',
  authenticate,
  requireTenantAccess,
  requireTenantCollaborator,
  requirePermission('USERS_CREATE'),
  resendInvitationHandler
);

router.delete(
  '/:tenantId/users/invitations/:invitationId',
  authenticate,
  requireTenantAccess,
  requireTenantCollaborator,
  requirePermission('USERS_EDIT'),
  revokeInvitationHandler
);

// Membres assignables : liste minimale (id, nom, role) pour les listes deroulantes
// des ecrans CRM, biens, ventes et maintenance. Ouverte a tout collaborateur qui
// lit l'un de ces modules, SANS USERS_VIEW (la liste complete reste reservee).
router.get(
  '/:tenantId/members/assignable',
  authenticate,
  requireTenantAccess,
  requireTenantCollaborator,
  requireAnyPermission([
    'CRM_CONTACTS_VIEW',
    'CRM_DEALS_VIEW',
    'CRM_ACTIVITIES_VIEW',
    'CRM_APPOINTMENTS_VIEW',
    'PROPERTIES_VIEW',
    'PROPERTIES_VISITS_SCHEDULE',
    'MAINTENANCE_ADMIN'
  ]),
  listAssignableMembersHandler
);

// Member management routes
router.get(
  '/:tenantId/users',
  authenticate,
  requireTenantAccess,
  requireTenantCollaborator,
  requirePermission('USERS_VIEW'),
  listMembersHandler
);

router.get(
  '/:tenantId/users/:userId',
  authenticate,
  requireTenantAccess,
  requireTenantCollaborator,
  requirePermission('USERS_VIEW'),
  getMemberHandler
);

router.patch(
  '/:tenantId/users/:userId',
  authenticate,
  requireTenantAccess,
  requireTenantCollaborator,
  requirePermission('USERS_EDIT'),
  updateMemberHandler
);

router.post(
  '/:tenantId/users/:userId/disable',
  authenticate,
  requireTenantAccess,
  requireTenantCollaborator,
  requirePermission('USERS_DISABLE'),
  disableMemberHandler
);

router.post(
  '/:tenantId/users/:userId/enable',
  authenticate,
  requireTenantAccess,
  requireTenantCollaborator,
  requirePermission('USERS_EDIT'),
  enableMemberHandler
);

router.post(
  '/:tenantId/users/:userId/reset-password',
  authenticate,
  requireTenantAccess,
  requireTenantCollaborator,
  requirePermission('USERS_EDIT'),
  resetPasswordHandler
);

router.post(
  '/:tenantId/users/:userId/revoke-sessions',
  authenticate,
  requireTenantAccess,
  requireTenantCollaborator,
  requirePermission('USERS_EDIT'),
  revokeSessionsHandler
);

// Profils d'utilisateurs propres à l'agence (profils standards + profils créés par
// l'agence). Lecture ouverte à qui gère ou attribue des collaborateurs, car les listes
// de choix de profil (invitation, fiche collaborateur) s'appuient sur `GET /roles` ;
// écriture réservée à TENANT_ROLES_MANAGE. Le verrou de pack (option CUSTOM_ROLES) est
// posé dans le service : `route-features.ts` classe `/roles` en CORE sans distinguer les
// méthodes. ORDRE : `/roles/permissions` et `/roles/capabilities` sont déclarées AVANT
// `/roles/:roleId`, sinon Express les prendrait pour un identifiant de profil.
const readTenantRoles = requireAnyPermission(['USERS_VIEW', 'USERS_CREATE', 'USERS_EDIT', 'TENANT_ROLES_MANAGE']);
const manageTenantRoles = requirePermission('TENANT_ROLES_MANAGE');

router.get(
  '/:tenantId/roles',
  authenticate,
  requireTenantAccess,
  requireTenantCollaborator,
  readTenantRoles,
  listTenantRolesHandler
);

router.get(
  '/:tenantId/roles/permissions',
  authenticate,
  requireTenantAccess,
  requireTenantCollaborator,
  manageTenantRoles,
  listAssignablePermissionsHandler
);

router.get(
  '/:tenantId/roles/capabilities',
  authenticate,
  requireTenantAccess,
  requireTenantCollaborator,
  readTenantRoles,
  getTenantRoleCapabilitiesHandler
);

router.get(
  '/:tenantId/roles/:roleId',
  authenticate,
  requireTenantAccess,
  requireTenantCollaborator,
  readTenantRoles,
  getTenantRoleHandler
);

router.post(
  '/:tenantId/roles',
  authenticate,
  requireTenantAccess,
  requireTenantCollaborator,
  manageTenantRoles,
  createTenantRoleHandler
);

router.patch(
  '/:tenantId/roles/:roleId',
  authenticate,
  requireTenantAccess,
  requireTenantCollaborator,
  manageTenantRoles,
  updateTenantRoleHandler
);

router.delete(
  '/:tenantId/roles/:roleId',
  authenticate,
  requireTenantAccess,
  requireTenantCollaborator,
  manageTenantRoles,
  deleteTenantRoleHandler
);

export default router;
