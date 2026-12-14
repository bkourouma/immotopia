// Validates required configuration and aborts startup on an unsafe setup.
// Must be imported first so no module reads process.env before validation.
import { env, frontendUrl } from './config/env';
import express from 'express';
import cookieParser from 'cookie-parser';
import passport from 'passport';
import { getUploadsRoot } from './utils/project-root';
import { existsSync, mkdirSync } from 'fs';
import { configurePassport } from './config/passport';
import authRoutes from './routes/auth-routes';
import tenantRoutes from './routes/tenant-routes';
import adminRoutes from './routes/admin-routes';
import platformAiSettingsRoutes from './routes/platform-ai-settings-routes';
import roleRoutes from './routes/role-routes';
import crmRoutes from './routes/crm-routes';
import dashboardRoutes from './routes/dashboard-routes';
import contactSearchRoutes from './routes/contact-search-routes';
import propertyRoutes from './routes/property-routes';
import syndicRoutes from './routes/syndic-routes';
import syndicLotPaymentsRoutes from './routes/syndic-lot-payments-routes';
import syndicOnlinePaymentRoutes from './routes/syndic-online-payment-routes';
import syndicDeclaredPaymentRoutes from './routes/syndic-declared-payment-routes';
import syndicReceiptsRoutes from './routes/syndic-receipts-routes';
import syndicChargeSchedulesRoutes from './routes/syndic-charge-schedules-routes';
import syndicProviderInvoiceRoutes from './routes/syndic-provider-invoice-routes';
import documentBrandingRoutes from './routes/document-branding-routes';
import propertyPublicRoutes from './routes/property-public-routes';
import geographicRoutes from './routes/geographic-routes';
import rentalRoutes from './routes/rental-routes';
import rentalDeclaredPaymentRoutes from './routes/rental-declared-payment-routes';
import rentalOnlineReviewRoutes from './routes/rental-online-review-routes';
import rentalPaymentReminderRoutes from './routes/rental-payment-reminder-routes';
import tenantPortalDeclaredPaymentRoutes from './routes/tenant-portal-declared-payment-routes';
import documentRoutes from './routes/document-routes';
import aiRoutes from './routes/ai-routes';
import financeRoutes from './routes/finance-routes';
import financeSuppliersRoutes from './routes/finance-suppliers-routes';
import financeSitesRoutes from './routes/finance-sites-routes';
import financeBudgetsRoutes from './routes/finance-budgets-routes';
import financePurchaseOrdersRoutes from './routes/finance-purchase-orders-routes';
import financePilotageRoutes from './routes/finance-pilotage-routes';
import financeLandLeasesRoutes from './routes/finance-land-leases-routes';
import financeSalariesRoutes from './routes/finance-salaries-routes';
import financePartnershipsRoutes from './routes/finance-partnerships-routes';
import financeContractorsRoutes from './routes/finance-contractors-routes';
import financeRetentionsRoutes from './routes/finance-retentions-routes';
import financeSiteClosingRoutes from './routes/finance-site-closing-routes';
import financeStockReferentielRoutes from './routes/finance-stock-referentiel-routes';
import financeStockMouvementsRoutes from './routes/finance-stock-mouvements-routes';
import financeStockInventaireRoutes from './routes/finance-stock-inventaire-routes';
import financeStockRapprochementRoutes from './routes/finance-stock-rapprochement-routes';
import financeStockTransfertsRoutes from './routes/finance-stock-transferts-routes';
import financeStockJournalRoutes from './routes/finance-stock-journal-routes';
import financeStockPreuvesRoutes from './routes/finance-stock-preuves-routes';
import financeStockPilotageRoutes from './routes/finance-stock-pilotage-routes';
import financeStockWhatsappRoutes from './routes/finance-stock-whatsapp-routes';
import maintenanceRoutes from './routes/maintenance-routes';
import emailNotificationConfigRoutes from './routes/email-notification-config-routes';
import whatsappNotificationConfigRoutes from './routes/whatsapp-notification-config-routes';
import newsletterRoutes from './routes/newsletter-routes';
import newsletterPublicRoutes from './routes/newsletter-public-routes';
import whatsappWebhookRoutes from './routes/whatsapp.webhook.route';
import whatsappCloudWebhookRoutes, { WHATSAPP_CLOUD_WEBHOOK_PREFIX } from './routes/whatsapp-cloud-webhook-routes';
import livekitWebhookRoutes, { LIVEKIT_WEBHOOK_PREFIX } from './routes/livekit-webhook-routes';
import paymentGatewayPublicRoutes from './routes/payment-gateway-public-routes';
import secureLinkPublicRoutes, { PUBLIC_SECURE_LINKS_PREFIX } from './routes/secure-link-public-routes';
import signatureProviderWebhookRoutes, {
  PUBLIC_SIGNATURE_PROVIDER_PREFIX
} from './routes/signature-provider-webhook-routes';
import signaturePublicRoutes, { PUBLIC_SIGNATURES_PREFIX } from './routes/signature-public-routes';
import signatureRoutes from './routes/signature-routes';
import externalAccessPublicRoutes, { PUBLIC_EXTERNAL_ACCESS_PREFIX } from './routes/external-access-public-routes';
import meetingLivePublicRoutes, { PUBLIC_MEETING_LIVE_PREFIX } from './routes/meeting-live-public-routes';
import externalAccessRoutes from './routes/external-access-routes';
import tenantPortalRoutes from './routes/tenant-portal-routes';
import ownerPortalRoutes from './routes/owner-portal-routes';
import coOwnerPortalRoutes from './routes/coowner-portal-routes';
import {
  coOwnerPortalInboxRouter,
  tenantPortalInboxRouter,
  ownerPortalInboxRouter
} from './routes/portal-inbox-routes';
import patrimoineRoutes from './routes/patrimoine-routes';
import patrimoineEntitiesRoutes from './routes/patrimoine-entities-routes';
import patrimoineLandRoutes from './routes/patrimoine-land-routes';
import patrimoineInsuranceRoutes from './routes/patrimoine-insurance-routes';
import patrimoineAssetsRoutes from './routes/patrimoine-assets-routes';
import patrimoineExportsRoutes from './routes/patrimoine-exports-routes';
import personalSpaceRoutes from './routes/personal-space-routes';
import helpFeedbackRoutes, { helpFeedbackTenantRoutes } from './routes/help-feedback-routes';
import patrimoineProjectionsRoutes from './routes/patrimoine-projections-routes';
import ownerStatementsRoutes from './routes/owner-statements-routes';
import agencySettingsRoutes from './routes/agency-settings-routes';
import formSettingsRoutes from './routes/form-settings-routes';
import onboardingRoutes from './routes/onboarding-routes';
import coOwnerPortalFormModesRoutes from './routes/coowner-portal-form-modes-routes';
import tenantAuditRoutes from './routes/tenant-audit-routes';
import notificationRoutes from './routes/notification-routes';
import notificationAdminRoutes from './routes/notification-admin-routes';
import platformNotificationRoutes from './routes/platform-notification-routes';
import messagingRoutes from './routes/messaging-routes';
import managementFeeRoutes from './routes/management-fee-routes';
import ownerAccountRoutes, { ownerAccountPortalRouter } from './routes/owner-account-routes';
import leaseLifecycleRoutes from './routes/lease-lifecycle-routes';
import leaseInspectionRoutes from './routes/lease-inspection-routes';
import leaseEndingsRoutes from './routes/lease-endings-routes';
import leaseNoticesRoutes from './routes/lease-notices-routes';
import leaseExitRoutes from './routes/lease-exit-routes';
import leaseArchiveRoutes from './routes/lease-archive-routes';
import legalCasesRoutes from './routes/legal-cases-routes';
import leaseEndingDocumentsRoutes from './routes/lease-ending-documents-routes';
import leaseEndingsInsightsRoutes from './routes/lease-endings-insights-routes';
import leaseAttachmentsRoutes from './routes/lease-attachments-routes';
import tenantPortalLeaseEndingRoutes from './routes/tenant-portal-lease-ending-routes';
import ownerPortalLeaseEndingRoutes from './routes/owner-portal-lease-ending-routes';
import directDebitRoutes from './routes/direct-debit-routes';
import syndicDirectDebitRoutes from './routes/syndic-direct-debit-routes';
import accountingExportsRoutes from './routes/accounting-exports-routes';
import propertyOwnershipRoutes from './routes/property-ownership-routes';
import cashSessionRoutes from './routes/cash-session-routes';
import treasuryRoutes from './routes/treasury-routes';
import salesRoutes from './routes/sales-routes';
import { corsMiddleware } from './middleware/cors-middleware';
import { requestLogger } from './middleware/logging-middleware';
import { csrfOriginGuard } from './middleware/csrf-origin-middleware';
import { responseSanitizer } from './middleware/response-sanitizer-middleware';
import { requestContextMiddleware } from './middleware/request-context-middleware';
import { auditAccessMiddleware } from './middleware/audit-access-middleware';
import { resolveLanguage } from './middleware/language-middleware';
import { errorHandler } from './middleware/error-middleware';
import { compressionMiddleware } from './middleware/compression-middleware';
import { uploadsAccessGuard, applyUploadsResponseHeaders } from './middleware/uploads-access-middleware';
import { globalApiRateLimiter } from './middleware/rate-limit-middleware';
import { subscriptionRouteGuard } from './middleware/subscription-feature-middleware';
import helmet from 'helmet';

/**
 * Construction de l'app Express, extraite de `index.ts` (lot E, multi-tenant)
 * pour que les tests d'etancheite puissent l'importer sans ouvrir de port ni
 * demarrer les jobs planifies. `index.ts` ne garde que `app.listen(...)` et le
 * demarrage des jobs — relire ce fichier avant toute modification de
 * `index.ts` pour ne rien laisser diverger entre les deux.
 */

const app = express();

// Trust proxy so req.ip is the real client IP when behind nginx/reverse proxy
app.set('trust proxy', 1);

// Configure Passport
configurePassport();

// Middleware
// Configure Helmet to allow static file serving
app.use(
  helmet({
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'blob:', env.BACKEND_URL, frontendUrl],
        mediaSrc: ["'self'", 'blob:', env.BACKEND_URL, frontendUrl]
      }
    }
  })
);
app.use(compressionMiddleware);
// Les liens securises publics (lot A3) ont leur propre parseur JSON borne a
// 1 Ko et leur propre gestion d'erreur de corps (404 uniforme avec en-tetes
// no-store, sans journaliser le message du parseur) : les parseurs globaux ne
// retraitent pas ce prefixe. Meme regle pour l'acces des tiers de confiance
// (lot B3). Tout le reste de l'app est inchange.
// Lot 041 (W6-R2) : le webhook Meta WhatsApp Cloud lit son corps BRUT
// (express.raw dans son routeur) pour verifier X-Hub-Signature-256 sur les
// octets recus ; les parseurs globaux ne doivent pas le consommer avant.
const PUBLIC_TOKEN_PREFIXES = [
  PUBLIC_SECURE_LINKS_PREFIX,
  PUBLIC_EXTERNAL_ACCESS_PREFIX,
  PUBLIC_SIGNATURES_PREFIX,
  PUBLIC_MEETING_LIVE_PREFIX,
  WHATSAPP_CLOUD_WEBHOOK_PREFIX,
  // Spec 045 : webhook LiveKit, corps BRUT pour verifier la signature.
  LIVEKIT_WEBHOOK_PREFIX,
  PUBLIC_SIGNATURE_PROVIDER_PREFIX
];
const skipSecureLinkPublic =
  (parser: express.RequestHandler): express.RequestHandler =>
  (req, res, next) =>
    PUBLIC_TOKEN_PREFIXES.some(prefix => req.path === prefix || req.path.startsWith(`${prefix}/`))
      ? next()
      : parser(req, res, next);
app.use(skipSecureLinkPublic(express.json({ limit: '10mb' })));
app.use(cookieParser());
app.use(skipSecureLinkPublic(express.urlencoded({ extended: true, limit: '10mb' })));
app.use(passport.initialize());

// Static file serving for uploads
//
// La racine vient de `getProjectRoot()`, comme pour les services qui ecrivent
// ces fichiers. Le calcul fait ici ne remontait que d'un niveau : le serveur
// cherchait dans `packages/uploads` ce que le service des pieces jointes de
// maintenance ecrivait a la racine. Les vignettes des tickets revenaient
// introuvables, et un dossier `packages/uploads` vide se creait au demarrage.
const uploadsPath = getUploadsRoot(env.UPLOADS_DIR);
console.log('Serving static files from:', uploadsPath);
// Ensure uploads directory exists
if (!existsSync(uploadsPath)) {
  mkdirSync(uploadsPath, { recursive: true });
  console.log('Created uploads directory:', uploadsPath);
}
app.use(
  '/uploads',
  // Private documents (leases, payment proofs, attachments) require an
  // authenticated user with access to the owning tenant. Public listing media
  // passes straight through.
  uploadsAccessGuard,
  express.static(uploadsPath, {
    setHeaders: (res, filePath) => applyUploadsResponseHeaders(res, filePath, frontendUrl)
  })
);

// CORS
app.use(corsMiddleware);

// Baseline rate limiting for the whole API (tighter per-endpoint limiters
// remain on the sensitive auth routes). AVANT le garde CSRF (contre-audit
// PR #205) : aucune requete anonyme n'atteint un traitement du chemin sans
// avoir d'abord consomme le budget de son IP.
app.use(globalApiRateLimiter);

// CSRF (audit AUTH-05) : refuse une requete qui modifie, portee par le cookie
// accessToken, quand son origine n'est pas celle du front ; controle aussi le
// CSRF de connexion (login, register). Apres cookieParser, CORS et le
// limiteur global, avant tout routeur ; webhooks et routes publiques exclus
// (voir le middleware).
app.use(csrfOriginGuard);

// Request context (IP, User-Agent) for audit logs – must run before routes
app.use(requestContextMiddleware);

// Refus de droit, fichiers et exports servis -> journal d'audit (ADR-006, phase 3).
// Observe la reponse : un seul point pour toutes les routes, portails compris.
app.use(auditAccessMiddleware);

// Aucune reponse JSON ne porte d'empreinte de mot de passe ni de jeton, meme
// quand un service renvoie un `User` complet. Voir le middleware.
app.use(responseSanitizer);

// Langue de la requete (Accept-Language) — avant les routes, pour que les
// messages d'erreur sortent dans la langue de l'appelant. Voir
// `middleware/language-middleware.ts`.
app.use(resolveLanguage);

// Request logging
if (env.NODE_ENV !== 'test') {
  app.use(requestLogger);
}

// Health check
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Routes
// Lot 041 (W6-R1) : webhook Meta WhatsApp Cloud (inventaire de chantier),
// public et signe. Monte AVANT whatsappWebhookRoutes, dont le
// router.use(express.urlencoded...) traverse toute requete /api/* : le corps
// doit arriver brut jusqu'a la verification de signature.
app.use(WHATSAPP_CLOUD_WEBHOOK_PREFIX, whatsappCloudWebhookRoutes);
// Spec 045 : webhook LiveKit (fin d'enregistrement), public et signe, corps brut.
app.use(LIVEKIT_WEBHOOK_PREFIX, livekitWebhookRoutes);
// WhatsApp incoming webhook must be mounted before any /api router
// that applies auth middleware globally (router.use(authenticate)).
app.use('/api', whatsappWebhookRoutes);
// Lot 7 : IPN PaySecureHub + simulateur, publics par nécessité — mêmes
// raisons que le webhook WhatsApp ci-dessus.
app.use('/api', paymentGatewayPublicRoutes);
// Lot A3 : lecture publique d'un rapport par lien securise (jeton dans le corps,
// limiteur par IP, parseur JSON propre de 1 Ko) — public par nature, monte avant
// les routeurs d'agence, apres CORS, plancher de debit global et journal de requetes.
app.use('/api', secureLinkPublicRoutes);
// Lot B3 : acces en lecture seule des tiers de confiance (meme gabarit, jeton dans le corps).
app.use('/api', externalAccessPublicRoutes);
// Spec 044 (S6) : webhook du prestataire de signature, corps brut, signature verifiee, etat relu chez le prestataire.
app.use(PUBLIC_SIGNATURE_PROVIDER_PREFIX, signatureProviderWebhookRoutes);
// Spec 044 : signature electronique, page publique du signataire (jeton dans le chemin, masque du journal).
app.use('/api', signaturePublicRoutes);
// Spec 043 : AG en direct par lien personnel (jeton dans le corps, JSON 4 Ko, limiteurs par IP et par jeton).
app.use('/api', meetingLivePublicRoutes);
app.use('/api/auth', authRoutes);
// Keep non-tenant endpoints before broad tenant-scoped routers mounted on /api.
// The syndic/patrimoine/owner-statements routers below call requireTenantAccess
// at router level, so they run for EVERY /api/* request that reaches them and
// reject anything without a tenant id in the path. /api/admin is platform-wide,
// so it has to be mounted before them or the whole back-office answers 400.
app.use('/api/admin', adminRoutes);
app.use('/api/platform/ai-settings', platformAiSettingsRoutes); // Réglage ImmoCopilot (super-admin)
app.use('/api/roles', roleRoutes);
app.use('/api/signatures', signatureRoutes); // Signature electronique, cote agence (spec 044)
app.use('/api', personalSpaceRoutes); // Espace personnel en libre-service (lot 4B, hors tenant : authentifié seulement)
app.use('/api', helpFeedbackRoutes); // Avis sur les fiches d'aide interne (aide interne, lot A) : gardes posées avec leur chemin
// Abonnement (vague 2) : fonctionnalite requise par chaque route d'agence,
// d'apres lib/subscription/route-features.ts. Monte AVEC son chemin et AVANT
// tout routeur qui sert /api/tenants/:tenantId/... ; les webhooks, l'IPN,
// les portails, l'auth et /api/admin ne passent pas par ce prefixe.
app.use('/api/tenants/:tenantId', subscriptionRouteGuard);
app.use('/api/tenants', tenantRoutes);
app.use('/api/tenants', dashboardRoutes); // Generic tenant dashboard figures
app.use('/api/tenants', crmRoutes); // CRM routes are tenant-scoped
app.use('/api/tenants/:tenantId/crm/contacts-search', contactSearchRoutes);
// Spec 053 (fin de bail) : routes STATIQUES sous /leases (ex. GET /leases/retention) montees AVANT
// rentalRoutes, dont GET /:tenantId/rental/leases/:leaseId les masquerait. Les huit routeurs d'agence
// restent ensemble ici ; gardes posees avec leur chemin dans chaque routeur.
app.use('/api', leaseEndingsRoutes); // Fins de bail : terme, reconduction, situation
app.use('/api', leaseNoticesRoutes); // Conges, preavis, lettres de resiliation
app.use('/api', leaseExitRoutes); // Sortie du locataire : etat des lieux, cles, depot
app.use('/api', leaseArchiveRoutes); // Archives et conservation des baux
app.use('/api', legalCasesRoutes); // Dossiers de contentieux
app.use('/api', leaseEndingDocumentsRoutes); // Documents de fin de bail
app.use('/api', leaseEndingsInsightsRoutes); // Indicateurs et syntheses de fin de bail
app.use('/api', leaseAttachmentsRoutes); // Pieces jointes d'un bail
app.use('/api/tenants', rentalRoutes); // Rental routes are tenant-scoped
// Paiement locatif, parite Syndic : routeurs gestionnaire montes sur /api (gardes posees avec leur chemin).
app.use('/api', rentalDeclaredPaymentRoutes); // Paiement de loyer declare, cote gestionnaire
app.use('/api', rentalOnlineReviewRoutes); // Paiement de loyer en ligne : verification et reversements
app.use('/api', rentalPaymentReminderRoutes); // Relances de paiement de loyer
app.use('/api/tenants', documentRoutes); // Document routes are tenant-scoped
app.use('/api/tenants/:tenantId/ai', aiRoutes); // Assistant ImmoCopilot (SSE, confirmation de proposition)
app.use('/api', financeRoutes); // Finance : balances, releves, campagnes de facturation
app.use('/api', financeSuppliersRoutes); // Finance lot 2 : fournisseurs, factures, reglements
// ORDRE DE MONTAGE : le pilotage passe AVANT les chantiers du lot 2.
//
// `GET /finance/sites/dashboard` (lot 3) et `GET /finance/sites/:siteId`
// (lot 2) ont la meme forme. Express essaie les routeurs dans leur ordre de
// montage : si celui du lot 2 venait d'abord, il happerait « dashboard » comme
// un identifiant de chantier et le rejetterait en 400, sans jamais laisser la
// requete atteindre le tableau de bord.
//
// Risque signale par l'agent du pilotage dans sa rubrique d'hypotheses, depuis
// son propre territoire, alors que le montage ne lui appartenait pas.
app.use('/api', financePilotageRoutes); // Finance lot 3 : avancement, alertes, tableau de bord
app.use('/api', financeSitesRoutes); // Finance lot 2 : chantiers, caisse, file de validation
app.use('/api', financeBudgetsRoutes); // Finance lot 3 : budgets de chantier et avenants
app.use('/api', financePurchaseOrdersRoutes); // Finance lot 3 : bons de commande et engage
app.use('/api', financeLandLeasesRoutes); // Finance lot 4 : baux de terrain
app.use('/api', financeSalariesRoutes); // Finance lot 4 : salaires
app.use('/api', financePartnershipsRoutes); // Finance lot 4 : associations
app.use('/api', financeContractorsRoutes); // Finance lot 4 : tacherons
app.use('/api', financeRetentionsRoutes); // Finance lot 4 : retenues de garantie
app.use('/api', financeSiteClosingRoutes); // Finance lot 4 : lots, cout de revient, cloture
app.use('/api', financeStockReferentielRoutes); // Finance lot 5 : articles, lieux, valorisation
app.use('/api', financeStockMouvementsRoutes); // Finance lot 5 : receptions, sorties, soldes
app.use('/api', financeStockInventaireRoutes); // Finance lot 5 : transferts et inventaire
app.use('/api', financeStockRapprochementRoutes); // Finance lot 5 : bascule et rapprochement
app.use('/api', financeStockTransfertsRoutes); // Lot 040 : transferts entre lieux (extraits de l'inventaire)
app.use('/api', financeStockJournalRoutes); // Lot 040 : journal, contexte terrain, preneurs
app.use('/api', financeStockPreuvesRoutes); // Lot 040 : bons PDF et pieces jointes
app.use('/api', financeStockPilotageRoutes); // Lot 040 : alertes, indicateurs, reglages de controle
app.use('/api', financeStockWhatsappRoutes); // Lot 041 : inventaire de chantier par WhatsApp
app.use('/api/tenants/:tenantId/maintenance', maintenanceRoutes); // Maintenance routes are tenant-scoped
app.use('/api/tenants/:tenantId/email-notifications', emailNotificationConfigRoutes); // Notifications email (activation + templates)
app.use('/api/tenants/:tenantId/whatsapp-notifications', whatsappNotificationConfigRoutes); // Notifications WhatsApp (WaSender/Twilio)
app.use('/api/tenants/:tenantId/newsletter', newsletterRoutes); // Newsletter / Mailing
app.use('/api/newsletter', newsletterPublicRoutes); // Newsletter public (subscribe, confirm, unsubscribe)
// Chemins litteraux du paiement declare AVANT les chemins a parametres de tenantPortalRoutes.
app.use('/api/portal/tenant', tenantPortalDeclaredPaymentRoutes); // Paiement de loyer declare, portail locataire
// Spec 053 : chemins litteraux /lease-ending* AVANT les chemins a parametres des portails.
app.use('/api/portal/tenant', tenantPortalLeaseEndingRoutes); // Portail locataire : fin de bail, preavis en ligne
app.use('/api/portal/owner', ownerPortalLeaseEndingRoutes); // Portail proprietaire : fins de bail, contentieux
app.use('/api/portal/tenant', tenantPortalRoutes); // Tenant portal routes
app.use('/api/portal/owner', ownerPortalRoutes); // Owner portal routes
app.use('/api/portal/owner', ownerAccountPortalRouter); // Compte courant du proprietaire connecte
app.use('/api/portal/copropriete', coOwnerPortalRoutes); // Portail coproprietaire (lecture seule)
app.use('/api/portal/copropriete', coOwnerPortalFormModesRoutes); // Modes des champs des formulaires du portail copropriétaire
app.use('/api/portal/copropriete', coOwnerPortalInboxRouter); // Notifications + messagerie (portail)
app.use('/api/portal/tenant', tenantPortalInboxRouter);
app.use('/api/portal/owner', ownerPortalInboxRouter);

// Public routes must be mounted before any broad /api router
// that applies auth middleware globally (router.use(authenticate)).
app.use('/api/geographic', geographicRoutes); // Geographic routes (public)
app.use('/api', propertyPublicRoutes); // Property public routes (no auth required)

app.use('/api', propertyRoutes); // Property routes (tenant-scoped)
app.use('/api', syndicProviderInvoiceRoutes); // Syndic S6 : factures et paiements des prestataires
app.use('/api', documentBrandingRoutes); // Identite des documents : mandants, logos, signature et cachet (lot S1)
app.use('/api', syndicLotPaymentsRoutes); // Paiements par lot, avance et suivi mensuel des charges (lot S2)
app.use('/api', syndicOnlinePaymentRoutes); // Paiement mobile des coproprietaires, cote gestionnaire (spec 042)
app.use('/api', syndicDeclaredPaymentRoutes); // Paiement mobile money declare par le coproprietaire, cote gestionnaire (spec 047)
app.use('/api', syndicReceiptsRoutes); // Recus de paiement et quittances de charges, impression groupee (lot S3)
app.use('/api', syndicChargeSchedulesRoutes); // Programmations d'appels automatiques et avis d'appel PDF (lot S4)
app.use('/api', syndicRoutes); // Syndic (copropriétés) routes (tenant-scoped)
app.use('/api', patrimoineRoutes); // Patrimoine routes (tenant-scoped)
app.use('/api', patrimoineEntitiesRoutes); // Patrimoine — entités détentrices et fiscalité (lot P4, tenant-scoped)
app.use('/api', externalAccessRoutes); // Patrimoine — accès en lecture seule des tiers de confiance (lot B3, tenant-scoped)
app.use('/api', patrimoineLandRoutes); // Patrimoine — régularisation foncière (lot B2, tenant-scoped)
app.use('/api', patrimoineInsuranceRoutes); // Patrimoine — assurances, sinistres et carnet d'entretien (lot B1, tenant-scoped)
app.use('/api', patrimoineAssetsRoutes); // Patrimoine — actifs, dettes, valeur nette (lot 1 multi-actifs, tenant-scoped)
app.use('/api', patrimoineExportsRoutes); // Patrimoine — exports PDF/Excel de la situation patrimoniale (lot 5, tenant-scoped)
app.use('/api', patrimoineProjectionsRoutes); // Patrimoine — projections et scénarios (lot 3, tenant-scoped)
app.use('/api', ownerStatementsRoutes); // Owner statements routes (tenant-scoped)
app.use('/api', agencySettingsRoutes); // Parametres financiers de l'agence (tenant-scoped)
app.use('/api', formSettingsRoutes); // Formulaires paramétrables : réglage et lecture des modes (tenant-scoped)
app.use('/api', onboardingRoutes); // Assistant de démarrage : progression et objectifs écartés (tenant-scoped)
app.use('/api', tenantAuditRoutes); // Journal d'activite de l'agence (tenant-scoped, ADR-006)
app.use('/api', helpFeedbackTenantRoutes); // Avis d'aide d'une agence (aide interne, lot A) : apres le garde d'abonnement
app.use('/api', notificationRoutes); // Notifications persistantes de l'utilisateur (tenant-scoped)
app.use('/api', notificationAdminRoutes); // Journal des notifications de l'agence (TENANT_NOTIFICATIONS_ADMIN)
app.use('/api', platformNotificationRoutes); // Journal des notifications, toutes agences (super-admin)
app.use('/api', messagingRoutes); // Messagerie interne agence / clients portail (tenant-scoped)
app.use('/api', managementFeeRoutes); // Honoraires de gestion : conditions, gestionnaires, commissions
app.use('/api', ownerAccountRoutes); // Comptes proprietaires et reversements (agence et portail)
app.use('/api', leaseLifecycleRoutes); // Vie du bail : revision, renouvellement, avenant, resiliation
app.use('/api', leaseInspectionRoutes); // Etats des lieux d'entree et de sortie
app.use('/api', directDebitRoutes); // Prelevement bancaire : creanciers et mandats (spec 042)
app.use('/api', syndicDirectDebitRoutes); // Prelevement bancaire des coproprietes (spec 042, P4)
app.use('/api', accountingExportsRoutes); // Exports comptables : journal, grand livre, balance
app.use('/api', propertyOwnershipRoutes); // Indivision : quotes-parts des proprietaires d'un bien
app.use('/api', cashSessionRoutes); // Caisse d'agence : sessions, comptage, validation
app.use('/api', treasuryRoutes); // Tresorerie : comptes, virements internes, versements DGI
app.use('/api', salesRoutes); // Ventes immobilieres : mandats, offres, compromis, commissions

// 404 handler for unmatched routes (before the error handler, which only runs
// for actual errors).
app.use((_req, res) => {
  res.status(404).json({
    success: false,
    message: 'Route non trouvée.',
    code: 'NOT_FOUND'
  });
});

// Error handling middleware (must be last)
app.use(errorHandler);

export default app;
export { app };
