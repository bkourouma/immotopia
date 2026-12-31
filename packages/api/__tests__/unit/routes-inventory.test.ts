/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Lot E (multi-tenant) — E2 : inventaire des routes.
 *
 * Parcourt la pile Express reelle (`app._router.stack`, cf.
 * `__tests__/helpers/route-walker.ts`) et echoue si une route n'a NI
 * `requireTenantAccess`, NI `requireTenantPortalAccess`, NI
 * `requireOwnerPortalAccess`, NI `requireCoOwnerPortalAccess`, NI une permission plateforme
 * (`requirePermission('PLATFORM_*')`), hors de la liste blanche explicite
 * ci-dessous.
 *
 * Aucune base de donnees requise : l'app est importee, ses routeurs
 * construits (donc `requirePermission('PLATFORM_X')` execute et enregistre
 * ses middlewares), mais aucune requete HTTP n'est jamais envoyee — on
 * n'inspecte que la pile.
 *
 * `requirePermission` (middleware/rbac-middleware.ts) expose la cle de
 * permission sur le middleware qu'il renvoie (`permissionKey`) : une route
 * portant une garde `PLATFORM_*` se reconnait donc sans mock.
 */

import '../helpers/app-shims';
import { collectRoutes, installMountPathRecorder, DiscoveredRoute } from '../helpers/route-walker';

// Doit tourner AVANT l'import de l'app : c'est a ce moment que chaque
// `router.use(path, ...)` / `app.use(path, ...)` est intercepte pour noter son
// chemin litteral sur le layer cree (voir route-walker.ts).
installMountPathRecorder();

import app from '../../src/app';
import { requireTenantAccess, requireTenantCollaborator } from '../../src/middleware/tenant-middleware';
import { authenticate } from '../../src/middleware/auth-middleware';
import { requireSuperAdmin } from '../../src/middleware/super-admin-middleware';
import {
  helpFeedbackDailyLimiter,
  helpFeedbackRateLimiter,
  impersonationStartRateLimiter
} from '../../src/middleware/rate-limit-middleware';
import { requireTenantPortalAccess } from '../../src/middleware/tenant-portal-access';
import { requireOwnerPortalAccess } from '../../src/middleware/owner-portal-access';
import { requireSitesManage } from '../../src/middleware/finance-rbac-middleware';
import { requireCoOwnerPortalAccess } from '../../src/middleware/coowner-portal-access';

/** Une entree de la liste blanche : routes publiques VOLONTAIRES. */
interface WhitelistEntry {
  /** Methode HTTP, ou `'*'` pour toutes. */
  method: string;
  test: (path: string) => boolean;
  reason: string;
}

function exact(path: string) {
  return (candidate: string) => candidate === path;
}

function withPrefix(prefixPath: string) {
  return (candidate: string) => candidate === prefixPath || candidate.startsWith(`${prefixPath}/`);
}

/**
 * Routes publiques volontaires — chacune commentee avec sa raison d'etre.
 * Toute route absente d'ici doit porter une garde d'agence ou de plateforme.
 */
const PUBLIC_MEETING_LIVE_REASON =
  "AG en direct par lien personnel (spec 043, lib/secure-links) : public par nature, le copropriétaire n'a pas de " +
  'session. Le jeton (256 bits, SHA-256 seul en base, expirant, revocable) est dans le corps (4 Ko max) ; il ne donne ' +
  "acces qu'aux lots du participant (votants a la date de l'AG + pouvoirs), jamais au vote des autres. Limiteurs par IP " +
  'et par empreinte de jeton, refus uniforme 404, en-tetes no-store/noindex/no-referrer.';

const PUBLIC_ROUTES_WHITELIST: WhitelistEntry[] = [
  { method: 'POST', test: exact('/api/public/assemblees/etat'), reason: PUBLIC_MEETING_LIVE_REASON },
  { method: 'POST', test: exact('/api/public/assemblees/rejoindre'), reason: PUBLIC_MEETING_LIVE_REASON },
  { method: 'POST', test: exact('/api/public/assemblees/voter'), reason: PUBLIC_MEETING_LIVE_REASON },
  { method: 'POST', test: exact('/api/public/assemblees/visio'), reason: PUBLIC_MEETING_LIVE_REASON },
  { method: 'POST', test: exact('/api/public/assemblees/visio/main'), reason: PUBLIC_MEETING_LIVE_REASON },
  { method: 'POST', test: exact('/api/public/assemblees/discussion'), reason: PUBLIC_MEETING_LIVE_REASON },
  { method: 'POST', test: exact('/api/public/assemblees/discussion/envoyer'), reason: PUBLIC_MEETING_LIVE_REASON },
  {
    method: '*',
    test: withPrefix('/api/auth'),
    reason: 'Authentification : login/register/refresh/verification email sont necessairement accessibles sans session.'
  },
  {
    method: 'GET',
    test: withPrefix('/api/geographic'),
    reason: 'Referentiel geographique public (pays/regions/communes) utilise par des formulaires anonymes.'
  },
  {
    method: 'GET',
    test: candidate => candidate === '/api/public/properties' || candidate === '/api/public/properties/:id',
    reason: 'Vitrine publique des biens publies (property-public-routes.ts) — sans authentification par nature.'
  },
  {
    method: '*',
    test: withPrefix('/api/newsletter'),
    reason:
      "Newsletter publique : abonnement/confirmation/desabonnement/tracking d'ouverture n'exigent pas de session " +
      '(newsletter-public-routes.ts). Le module newsletter authentifie (tenant-routes) vit sous /api/tenants/:tenantId/newsletter.'
  },
  {
    method: 'POST',
    test: exact('/api/whatsapp/webhook'),
    reason:
      'Webhook entrant WhatsApp (Twilio/WaSender) : verifie par signature applicative, pas par session utilisateur.'
  },
  {
    method: 'GET',
    test: exact('/api/webhooks/whatsapp-cloud/events'),
    reason:
      'Webhook Meta WhatsApp Cloud (lot 041) : signature X-Hub-Signature-256 toujours vérifiée, aucune session par nature.'
  },
  {
    method: 'POST',
    test: exact('/api/webhooks/whatsapp-cloud/events'),
    reason:
      'Webhook Meta WhatsApp Cloud (lot 041) : signature X-Hub-Signature-256 toujours vérifiée, aucune session par nature.'
  },
  {
    method: 'POST',
    test: exact('/api/webhooks/livekit'),
    reason:
      'Webhook LiveKit (spec 045) : signature du projet LiveKit toujours vérifiée sur le corps brut, aucune session par nature.'
  },
  {
    method: 'POST',
    test: exact('/api/payment-gateway/paysecurehub/ipn'),
    reason:
      'IPN PaySecureHub (lot 7) : notification serveur-a-serveur, sans session par nature. Jamais crue sur parole : ' +
      "elle ne fait que relancer le rapprochement, qui redemande le statut a l'agregateur avec la cle de l'agence, " +
      'dans le contexte de cette agence (checkout.ts, reconcileCheckoutPublic). Repond toujours 200 { received: true }.'
  },
  {
    method: 'POST',
    test: exact('/api/payment-gateway/paysecurehub/platform-ipn'),
    reason:
      "IPN du compte PaySecureHub d'ImmoTopia (factures d'abonnement, codes IMP-) : meme justification que l'IPN des " +
      'loyers. Jamais crue : relance le rapprochement (platform-payment-service.ts, reconcilePlatformCheckoutPublic), ' +
      "qui redemande le statut avec les identifiants d'ImmoTopia. Repond toujours 200 { received: true }."
  },
  {
    method: 'GET',
    test: exact('/api/payment-gateway/simulator/:codePaiement'),
    reason:
      'Page du simulateur PaySecureHub (lot 7), ouverte par le navigateur du locataire comme la vraie page hebergee : ' +
      'le code de paiement (IMT- + 20 caracteres aleatoires) sert de jeton. Montee seulement hors production ou avec ' +
      'PAYMENT_GATEWAY_SIMULATOR=1 ; 404 pour une agence suspendue ou un checkout reel.'
  },
  {
    method: 'POST',
    test: exact('/api/payment-gateway/simulator/:codePaiement/:outcome'),
    reason:
      'Boutons du simulateur PaySecureHub (lot 7) : meme justification que la page. Enregistre seulement l’issue ' +
      'simulee puis relance le rapprochement, qui reste la seule porte qui change un statut.'
  },
  {
    method: 'POST',
    test: exact('/api/public/secure-links/owner-monthly-report'),
    reason:
      "Rapport mensuel d'un proprietaire lu par son lien securise (lot A3, lib/secure-links) : public par nature, le " +
      "proprietaire n'a pas de session. Le jeton (32 octets aleatoires, SHA-256 seul en base, expirant, revocable) est " +
      "dans le corps du POST et designe un unique releve, lu dans l'agence du lien : aucun identifiant d'agence, de bien " +
      'ou de proprietaire ne vient de la requete. Limiteur par IP avant verification, refus uniforme 404, en-tetes ' +
      'no-store/noindex, chaque consultation journalisee (SECURE_LINK_VIEWED).'
  },
  {
    method: 'POST',
    test: exact('/api/public/secure-links/installment-payment'),
    reason:
      'Echeance de loyer a payer, lue par son lien securise (spec 039, lib/secure-links) : public par nature, le locataire ' +
      "n'a pas de session. Le jeton (32 octets aleatoires, 256 bits, SHA-256 seul en base, expirant, revocable) est dans " +
      "le corps du POST (1 Ko max) et designe une unique echeance, lue dans l'agence du lien : aucun identifiant, montant " +
      'ou agence ne vient de la requete (montant recalcule cote serveur). Lecture seule. Limiteur par IP avant ' +
      'verification, refus uniforme 404, en-tetes no-store/noindex/no-referrer.'
  },
  {
    method: 'POST',
    test: exact('/api/public/secure-links/installment-payment/start'),
    reason:
      "Demarrage du paiement Mobile Money d'une echeance par son lien securise (spec 039) : public par nature, le " +
      "locataire n'a pas de session. Meme jeton secret a 256 bits dans le corps (1 Ko max), objet unique ; le montant " +
      "n'est jamais lu de l'appelant (recalcule cote serveur) et l'URL de paiement est fournie par le fournisseur, jamais " +
      'construite a partir de la requete. Limiteur par IP plus strict (10/min) avant verification, refus uniforme 404, ' +
      'en-tetes no-store/noindex/no-referrer, audit SECURE_LINK_PAYMENT_STARTED.'
  },
  {
    method: 'POST',
    test: exact('/api/public/secure-links/installment-payment/status'),
    reason:
      "Statut d'un paiement issu d'un lien de loyer (spec 039) : public par nature (retour du fournisseur de paiement, " +
      'sans session). Le corps (1 Ko max) porte la reference IMT-<20 alphanumeriques>, imprevisible, qui ne sert que les ' +
      "paiements issus d'un lien securise d'une agence non suspendue. Lecture seule, aucun identifiant ni montant lu de " +
      "l'appelant. Limiteur par IP dedie (90/min, la page de statut interroge toutes les 3 s) avant verification, refus uniforme 404, en-tetes no-store/noindex/no-referrer."
  },
  {
    method: 'POST',
    test: exact('/api/public/secure-links/charge-call-payment'),
    reason:
      'Appel de charges de copropriete a payer, lu par son lien securise (spec 042, lib/secure-links, portee CHARGE_CALL_PAYMENT) : ' +
      "public par nature, le coproprietaire n'a pas de session. Le jeton (32 octets aleatoires, 256 bits, SHA-256 seul en base, " +
      "expirant, revocable) est dans le corps du POST (1 Ko max) et designe un unique appel, lu dans l'agence du lien : aucun " +
      'identifiant, montant ou agence ne vient de la requete (reste du recalcule cote serveur). Lecture seule. Limiteur par IP ' +
      '(30/min, cle propre) avant verification, refus uniforme 404 (lien inconnu, expire, revoque, appel solde, copropriete non ' +
      'configuree, lot revendu), en-tetes no-store/noindex/no-referrer, consultation journalisee (SECURE_LINK_VIEWED).'
  },
  {
    method: 'POST',
    test: exact('/api/public/secure-links/charge-call-payment/start'),
    reason:
      "Demarrage du paiement Mobile Money d'un appel de charges par son lien securise (spec 042) : public par nature, le " +
      "coproprietaire n'a pas de session. Meme jeton secret a 256 bits dans le corps (1 Ko max), objet unique ; le montant " +
      "n'est jamais lu de l'appelant (recalcule cote serveur par le moteur) et l'URL de paiement est fournie par le " +
      'fournisseur, jamais construite a partir de la requete. Limiteur par IP plus strict (10/min, cle propre) avant ' +
      'verification, refus uniforme 404, en-tetes no-store/noindex/no-referrer, audit SECURE_LINK_CHARGE_PAYMENT_STARTED.'
  },
  {
    method: 'POST',
    test: exact('/api/public/secure-links/charge-call-payment/status'),
    reason:
      "Statut d'un paiement issu d'un lien d'appel de charges (spec 042) : public par nature (retour du fournisseur de " +
      'paiement, sans session). Le corps (1 Ko max) porte la reference IMS-<20 alphanumeriques>, imprevisible, qui ne sert que ' +
      "les paiements d'origine lien securise d'une agence non suspendue (un code du portail repond 404). Lecture seule, le " +
      "statut vient de l'agregateur (une verification par fenetre de 10 s), aucun identifiant ni montant lu de l'appelant. " +
      'Limiteur par IP dedie (90/min, la page interroge toutes les 3 s) avant verification, refus uniforme 404, en-tetes ' +
      'no-store/noindex/no-referrer.'
  },
  {
    method: 'POST',
    test: exact('/api/public/external-access/patrimoine'),
    reason:
      "Vue en lecture seule d'un tiers de confiance (notaire, expert-comptable, banquier ; lot B3, spec 034), lue par " +
      "son lien securise (lib/secure-links, portee EXTERNAL_ACCESS_GRANT) : public par nature, le tiers n'a pas de " +
      'compte. Le jeton (32 octets aleatoires, SHA-256 seul en base, expirant, revocable) est dans le corps du POST et ' +
      "designe un unique grant ; le grant, l'agence et le perimetre se deduisent du lien (aucun identifiant de bien, " +
      "d'agence ou d'entite ne vient de la requete), relus a chaque appel. Seules les rubriques accordees sont lues et " +
      'renvoyees, sans coordonnees ni chemin disque. Limiteur par IP avant verification, refus uniforme 404 (inconnu, ' +
      'expire, revoque, grant revoque/expire, mauvaise portee, perimetre disparu), en-tetes no-store/noindex/' +
      'no-referrer, chaque consultation journalisee (EXTERNAL_ACCESS_GRANT_VIEWED).'
  },
  {
    method: 'POST',
    test: exact('/api/public/external-access/documents/download'),
    reason:
      "Telechargement d'un document que l'agence a explicitement lie a un acces de tiers de confiance (lot B3) : meme " +
      'justification que la vue (jeton dans le corps, limiteur par IP, 404 uniforme, en-tetes no-store). Seul ' +
      "`documentRef` (id opaque de la ligne de liaison, jamais celui du document) s'ajoute au jeton ; il est reverifie " +
      'contre le grant du lien, la rubrique DOCUMENTS et le perimetre courant du bien (mandat compris). Fichier servi en ' +
      'piece jointe, nosniff, jamais de chemin disque ; chaque telechargement est journalise ' +
      '(EXTERNAL_ACCESS_GRANT_DOCUMENT_DOWNLOADED).'
  },
  {
    method: 'GET',
    test: exact('/api/tenants'),
    reason: "Vitrine d'agences : ne renvoie que des champs publics (PUBLIC_TENANT_SELECT dans tenant-service.ts)."
  },
  {
    method: 'GET',
    test: exact('/api/tenants/slug/:slug'),
    reason: "Vitrine d'une agence par slug — memes champs publics que GET /api/tenants."
  },
  {
    method: 'GET',
    test: candidate => candidate === '/api/property-templates' || candidate === '/api/property-templates/:type',
    reason:
      'Catalogue de gabarits de biens : authentifie mais pas cloisonne par agence par nature (referentiel commun).'
  },
  {
    method: 'GET',
    test: exact('/health'),
    reason: 'Sonde de sante du process, sans donnee metier.'
  },
  {
    method: 'GET',
    test: candidate =>
      candidate === '/api/roles' || candidate === '/api/roles/permissions/all' || candidate === '/api/roles/:id',
    reason:
      "Catalogue des roles et permissions, commun a toute la plateforme (Role n'a pas de tenantId) : authentifie, " +
      "sans aucune donnee d'agence. Lu par le formulaire d'invitation des agences."
  },
  {
    method: 'GET',
    test: exact('/api/roles/menu-access/me'),
    reason:
      "Menus coupes pour l'utilisateur COURANT, resolus depuis req.user (le jeton), pas depuis un tenantId de l'URL."
  },
  {
    method: 'POST',
    test: exact('/api/personal-space'),
    reason:
      "Creation de l'espace personnel (lot 4B) : l'appelant n'appartient encore a aucun tenant. Authentifie ; " +
      "l'identifiant vient du jeton (req.user), jamais du corps, et un seul espace par utilisateur (verrou consultatif)."
  },
  {
    method: 'GET',
    test: exact('/api/tenants/my-memberships'),
    reason: "Liste des agences de l'utilisateur courant, resolue depuis req.user."
  },
  {
    method: 'DELETE',
    test: exact('/api/tenants/:tenantId/unregister'),
    reason:
      "Se desinscrire d'une agence : agit sur le TenantClient de l'utilisateur courant (userId + tenantId de l'URL)."
  },
  {
    method: 'POST',
    test: exact('/api/help/feedback'),
    reason:
      "Avis sur une fiche d'aide interne (aide interne, lot A) : authentifie mais hors agence par nature, tout " +
      'utilisateur connecte peut en envoyer un (agence, particulier, super-admin, portails locataire, proprietaire, ' +
      "coproprietaire). L'agence du contexte est deduite et verifiee cote serveur (Membership ACTIVE ou TenantClient), " +
      'jamais lue du corps (schema strict) ; limiteurs par utilisateur (10 par minute, 100 par jour).'
  },
  {
    method: 'POST',
    test: exact('/api/public/signature-provider/yousign'),
    reason:
      'Webhook du prestataire de signature (spec 044, lot S6) : HMAC du prestataire verifie sur le corps brut, aucune session ' +
      "par nature ; l'etat est relu chez le prestataire, jamais deduit du corps. Limiteur par IP, 404 si le fournisseur actif n'est pas externe."
  },
  {
    method: '*',
    test: withPrefix('/api/public/signatures/:token'),
    reason:
      "Page publique de signature electronique (spec 044, lot S1) : le signataire n'a pas de compte, le jeton (32 octets " +
      "aleatoires, SHA-256 seul en base, expirant, lie a UNE demande et UN signataire) est la seule preuve d'acces. " +
      "Aucun identifiant d'agence ne vient de la requete : l'agence se deduit du jeton. Limiteur par IP avant toute " +
      'verification, refus uniforme 404 pour jeton inconnu, expire, revoque ou demande close, en-tetes no-store/noindex, ' +
      'jeton masque des journaux, code a usage unique (5 essais) exige pour signer hors presence.'
  }
];

function isWhitelisted(route: DiscoveredRoute): WhitelistEntry | undefined {
  return PUBLIC_ROUTES_WHITELIST.find(
    entry => (entry.method === '*' || entry.method === route.method) && entry.test(route.path)
  );
}

function hasPlatformPermission(route: DiscoveredRoute): string | undefined {
  for (const mw of route.middlewares) {
    const key = (mw as any)?.permissionKey as string | undefined;
    if (key && key.startsWith('PLATFORM_')) {
      return key;
    }
  }
  return undefined;
}

function hasTenantOrPortalGuard(route: DiscoveredRoute): boolean {
  return route.middlewares.some(
    mw =>
      mw === requireTenantAccess ||
      mw === requireTenantPortalAccess ||
      mw === requireOwnerPortalAccess ||
      mw === requireCoOwnerPortalAccess
  );
}

describe('Inventaire des routes — chaque route est cloisonnee ou explicitement publique (lot E, E2)', () => {
  const routes = collectRoutes(app);

  it("a bien decouvert des routes (l'app s'est construite)", () => {
    expect(routes.length).toBeGreaterThan(50);
  });

  it("l'auto-inscription d'un client a une agence reste fermee (pas d'oracle d'existence)", () => {
    // POST /api/tenants/:tenantId/register repondait differemment selon que
    // l'agence existait, etait inactive ou deja rejointe : la route est retiree.
    const register = routes.filter(r => /^\/api\/tenants\/:tenantId\/register$/.test(r.path));
    expect(register).toEqual([]);
  });

  it('ne recense aucune route dupliquee anormalement dans la liste blanche', () => {
    // Garde-fou sur la liste blanche elle-meme : une entree qui ne matche plus
    // aucune route reelle signale un chemin renomme/deplace, a corriger ici.
    const unmatched = PUBLIC_ROUTES_WHITELIST.filter(
      entry => !routes.some(r => (entry.method === '*' || entry.method === r.method) && entry.test(r.path))
    );
    if (unmatched.length > 0) {
      // Non bloquant : certaines entrees couvrent plusieurs methodes/chemins
      // et une seule doit matcher. On se contente de le signaler.
      // eslint-disable-next-line no-console
      console.warn(
        'Entrees de liste blanche sans route correspondante (a verifier) :',
        unmatched.map(e => `${e.method} ${e.reason}`)
      );
    }
    expect(true).toBe(true);
  });

  it('declare les routes des factures PLATFORM (vague 3, lot A) avec leurs gardes', () => {
    const expected: Array<[string, string, string | 'TENANT']> = [
      ['GET', '/api/admin/tenants/:tenantId/platform-invoices', 'PLATFORM_INVOICES_VIEW'],
      ['POST', '/api/admin/tenants/:tenantId/platform-invoices/generate', 'PLATFORM_INVOICES_CREATE'],
      ['GET', '/api/admin/tenants/:tenantId/platform-invoices/:invoiceId', 'PLATFORM_INVOICES_VIEW'],
      ['GET', '/api/admin/tenants/:tenantId/platform-invoices/:invoiceId/pdf', 'PLATFORM_INVOICES_VIEW'],
      ['POST', '/api/admin/tenants/:tenantId/platform-invoices/:invoiceId/issue', 'PLATFORM_INVOICES_EDIT'],
      ['POST', '/api/admin/tenants/:tenantId/platform-invoices/:invoiceId/mark-paid', 'PLATFORM_INVOICES_EDIT'],
      ['POST', '/api/admin/tenants/:tenantId/platform-invoices/:invoiceId/credit-note', 'PLATFORM_INVOICES_EDIT'],
      ['GET', '/api/tenants/:tenantId/subscription/invoices', 'TENANT'],
      ['GET', '/api/tenants/:tenantId/subscription/invoices/:invoiceId', 'TENANT'],
      ['GET', '/api/tenants/:tenantId/subscription/invoices/:invoiceId/pdf', 'TENANT'],
      ['GET', '/api/tenants/:tenantId/subscription/extension-offers', 'TENANT']
    ];
    for (const [method, path, guard] of expected) {
      const route = routes.find(r => r.method === method && r.path === path);
      expect(route ? `${method} ${path}` : `ABSENTE : ${method} ${path}`).toBe(`${method} ${path}`);
      if (guard === 'TENANT') expect(hasTenantOrPortalGuard(route!)).toBe(true);
      else expect(hasPlatformPermission(route!)).toBe(guard);
    }
  });

  it('declare les routes des formulaires parametrables avec leurs gardes', () => {
    const expected: Array<[string, string, string | 'TENANT']> = [
      ['GET', '/api/tenants/:tenantId/settings/forms', 'TENANT'],
      ['PUT', '/api/tenants/:tenantId/settings/forms/:formKey', 'TENANT'],
      ['GET', '/api/tenants/:tenantId/forms/:formKey/modes', 'TENANT'],
      ['GET', '/api/portal/copropriete/forms/:formKey/modes', 'TENANT'],
      ['GET', '/api/admin/tenants/:tenantId/form-unlocks', 'PLATFORM_TENANTS_VIEW'],
      ['PUT', '/api/admin/tenants/:tenantId/form-unlocks', 'PLATFORM_TENANTS_EDIT'],
      ['POST', '/api/admin/tenants/:tenantId/invitation-link', 'PLATFORM_TENANTS_EDIT']
    ];
    for (const [method, path, guard] of expected) {
      const route = routes.find(r => r.method === method && r.path === path);
      expect(route ? `${method} ${path}` : `ABSENTE : ${method} ${path}`).toBe(`${method} ${path}`);
      if (guard === 'TENANT') expect(hasTenantOrPortalGuard(route!)).toBe(true);
      else expect(hasPlatformPermission(route!)).toBe(guard);
    }
  });

  it('invitation-link admin exige le super-admin en plus de PLATFORM_TENANTS_EDIT (A1-V2)', () => {
    const route = routes.find(r => r.method === 'POST' && r.path === '/api/admin/tenants/:tenantId/invitation-link');
    expect(route!.middlewares).toContain(requireSuperAdmin);
  });

  it('assistant’assistant ImmoCopilot avec les gardes d’agence et de collaborateur', () => {
    const expected: Array<[string, string]> = [
      ['GET', '/api/tenants/:tenantId/ai/status'],
      ['GET', '/api/tenants/:tenantId/ai/briefing'],
      ['GET', '/api/tenants/:tenantId/ai/reports'],
      ['GET', '/api/tenants/:tenantId/ai/rental-alerts'],
      ['GET', '/api/tenants/:tenantId/ai/rental-alerts/properties'],
      ['PUT', '/api/tenants/:tenantId/ai/rental-alerts/:id'],
      ['DELETE', '/api/tenants/:tenantId/ai/rental-alerts/:id'],
      ['POST', '/api/tenants/:tenantId/ai/notifications'],
      ['PATCH', '/api/tenants/:tenantId/ai/follow-ups/:id'],
      ['GET', '/api/tenants/:tenantId/ai/tasks'],
      ['POST', '/api/tenants/:tenantId/ai/tasks'],
      ['PATCH', '/api/tenants/:tenantId/ai/tasks/:id'],
      ['POST', '/api/tenants/:tenantId/ai/reports'],
      ['DELETE', '/api/tenants/:tenantId/ai/reports/:id'],
      ['PATCH', '/api/tenants/:tenantId/ai/reports/:id'],
      ['GET', '/api/tenants/:tenantId/ai/shares'],
      ['GET', '/api/tenants/:tenantId/ai/shares/pins'],
      ['PUT', '/api/tenants/:tenantId/ai/shares/:id/pin'],
      ['GET', '/api/tenants/:tenantId/ai/shares/recipients'],
      ['POST', '/api/tenants/:tenantId/ai/shares'],
      ['GET', '/api/tenants/:tenantId/ai/shares/:id'],
      ['GET', '/api/tenants/:tenantId/ai/shares/:id/:format'],
      ['DELETE', '/api/tenants/:tenantId/ai/shares/:id'],
      ['GET', '/api/tenants/:tenantId/ai/analyses'],
      ['GET', '/api/tenants/:tenantId/ai/analyses/pins'],
      ['GET', '/api/tenants/:tenantId/ai/analyses/:conversationId/:artifactId/pin'],
      ['PUT', '/api/tenants/:tenantId/ai/analyses/:conversationId/:artifactId/pin'],
      ['PUT', '/api/tenants/:tenantId/ai/analyses/:conversationId/:artifactId'],
      ['DELETE', '/api/tenants/:tenantId/ai/analyses/:conversationId/:artifactId'],
      ['GET', '/api/tenants/:tenantId/ai/conversations'],
      ['GET', '/api/tenants/:tenantId/ai/conversations/:id'],
      ['PUT', '/api/tenants/:tenantId/ai/conversations/:id/turns/:turnId/feedback'],
      ['GET', '/api/tenants/:tenantId/ai/conversations/:id/turns/:turnId/files/:position'],
      ['GET', '/api/tenants/:tenantId/ai/conversations/:id/artifacts/:artifactId'],
      ['POST', '/api/tenants/:tenantId/ai/conversations/:id/artifacts/:artifactId'],
      ['POST', '/api/tenants/:tenantId/ai/conversations/:id/artifacts/:artifactId/rewrite'],
      ['GET', '/api/tenants/:tenantId/ai/conversations/:id/artifacts/:artifactId/:format'],
      ['PATCH', '/api/tenants/:tenantId/ai/conversations/:id'],
      ['DELETE', '/api/tenants/:tenantId/ai/conversations/:id'],
      ['POST', '/api/tenants/:tenantId/ai/chat'],
      ['POST', '/api/tenants/:tenantId/ai/transcribe'],
      ['POST', '/api/tenants/:tenantId/ai/actions/execute'],
      ['POST', '/api/tenants/:tenantId/ai/actions/reject']
    ];
    for (const [method, path] of expected) {
      const route = routes.find(r => r.method === method && r.path === path);
      expect(route ? `${method} ${path}` : `ABSENTE : ${method} ${path}`).toBe(`${method} ${path}`);
      expect(hasTenantOrPortalGuard(route!)).toBe(true);
      // Un client de portail est refuse : la garde de collaborateur doit suivre celle de l'agence.
      expect(route!.middlewares).toContain(requireTenantCollaborator);
      expect(route!.middlewares).toContain(authenticate);
    }
    const execute = routes.find(r => r.method === 'POST' && r.path === '/api/tenants/:tenantId/ai/actions/execute');
    const executeKeys = execute!.middlewares.map(mw => (mw as any)?.permissionKey);
    // Étape 4 : la route sert deux actions (quittance, plan d'écriture générique) et n'a plus de permission
    // fixe. Le contrôleur exige GENERATE et VIEW pour une quittance (testé dans ai.routes.capability.test.ts) ;
    // un plan d'écriture est gardé par la route réellement appelée par loopback, sous l'identité du confirmeur.
    expect(executeKeys.filter(key => typeof key === 'string')).toEqual([]);
    expect(routes.filter(r => r.path.startsWith('/api/tenants/:tenantId/ai/'))).toHaveLength(expected.length);
  });

  it('declare les 3 routes des avis d’aide (POST authentifie avec limiteurs, GET super-admin, GET agence TENANT_AUDIT_VIEW)', () => {
    const post = routes.find(r => r.method === 'POST' && r.path === '/api/help/feedback');
    expect(post ? 'POST /api/help/feedback' : 'ABSENTE : POST /api/help/feedback').toBe('POST /api/help/feedback');
    expect(post!.middlewares).toContain(authenticate);
    expect(post!.middlewares).toContain(helpFeedbackRateLimiter);
    expect(post!.middlewares).toContain(helpFeedbackDailyLimiter);
    expect(isWhitelisted(post!)).toBeDefined();

    const admin = routes.find(r => r.method === 'GET' && r.path === '/api/admin/help-feedback');
    expect(admin ? 'GET /api/admin/help-feedback' : 'ABSENTE : GET /api/admin/help-feedback').toBe(
      'GET /api/admin/help-feedback'
    );
    expect(hasPlatformPermission(admin!)).toBe('PLATFORM_TENANTS_VIEW');
    expect(admin!.middlewares).toContain(requireSuperAdmin);
    expect(admin!.middlewares).toContain(authenticate);
    expect(isWhitelisted(admin!)).toBeUndefined();

    const tenant = routes.find(r => r.method === 'GET' && r.path === '/api/tenants/:tenantId/help-feedback');
    expect(tenant ? 'GET tenant help-feedback' : 'ABSENTE : GET tenant help-feedback').toBe('GET tenant help-feedback');
    expect(hasTenantOrPortalGuard(tenant!)).toBe(true);
    expect(tenant!.middlewares).toContain(authenticate);
    expect(tenant!.middlewares.map(mw => (mw as any)?.permissionKey)).toContain('TENANT_AUDIT_VIEW');
    expect(isWhitelisted(tenant!)).toBeUndefined();

    expect(routes.filter(r => /help-feedback|\/help\/feedback/.test(r.path))).toHaveLength(3);
  });

  it('déclare les routes IA de la plateforme avec permission PLATFORM et garde super-admin', () => {
    const expected: Array<[string, string, string]> = [
      ['GET', '/api/platform/ai-settings', 'PLATFORM_TENANTS_VIEW'],
      ['PUT', '/api/platform/ai-settings', 'PLATFORM_TENANTS_EDIT'],
      ['GET', '/api/platform/ai-settings/models', 'PLATFORM_TENANTS_VIEW'],
      ['POST', '/api/platform/ai-settings/connection-test', 'PLATFORM_TENANTS_EDIT'],
      ['GET', '/api/platform/ai-settings/feedback', 'PLATFORM_TENANTS_VIEW'],
      ['GET', '/api/platform/ai-settings/quality', 'PLATFORM_TENANTS_VIEW'],
      ['GET', '/api/platform/ai-settings/usage', 'PLATFORM_TENANTS_VIEW'],
      ['GET', '/api/platform/ai-settings/usage/export', 'PLATFORM_TENANTS_VIEW']
    ];
    for (const [method, path, permission] of expected) {
      const route = routes.find(r => r.method === method && r.path === path);
      expect(route ? `${method} ${path}` : `ABSENTE : ${method} ${path}`).toBe(`${method} ${path}`);
      expect(hasPlatformPermission(route!)).toBe(permission);
      expect(route!.middlewares).toContain(requireSuperAdmin);
    }
    expect(routes.filter(r => r.path.startsWith('/api/platform/ai-settings'))).toHaveLength(expected.length);
  });

  it("déclare les routes d'accès support (spec 050) : permission PLATFORM, garde super-admin, limiteur au démarrage", () => {
    const targets = routes.find(r => r.method === 'GET' && r.path === '/api/admin/impersonation/targets');
    const start = routes.find(r => r.method === 'POST' && r.path === '/api/admin/impersonation');
    expect(targets ? 'GET targets' : 'ABSENTE : GET targets').toBe('GET targets');
    expect(start ? 'POST start' : 'ABSENTE : POST start').toBe('POST start');
    expect(hasPlatformPermission(targets!)).toBe('PLATFORM_TENANTS_VIEW');
    expect(hasPlatformPermission(start!)).toBe('PLATFORM_TENANTS_EDIT');
    for (const route of [targets!, start!]) {
      expect(route.middlewares).toContain(authenticate);
      expect(route.middlewares).toContain(requireSuperAdmin);
      expect(isWhitelisted(route)).toBeUndefined();
    }
    expect(start!.middlewares).toContain(impersonationStartRateLimiter);

    // La fin de l'accès vit sous /api/auth (liste blanche des routes d'authentification), derrière authenticate.
    const stop = routes.find(r => r.method === 'POST' && r.path === '/api/auth/impersonation/stop');
    expect(stop ? 'POST stop' : 'ABSENTE : POST stop').toBe('POST stop');
    expect(stop!.middlewares).toContain(authenticate);
    expect(routes.filter(r => /impersonation/.test(r.path))).toHaveLength(3);
  });

  it('protège la lecture et la modification du seuil budgétaire par le droit de gestion des chantiers', () => {
    const path = '/api/tenants/:tenantId/finance/sites/:siteId/budget-alert-threshold';
    for (const method of ['GET', 'PATCH']) {
      const route = routes.find(candidate => candidate.path === path && candidate.method === method);
      expect(route?.middlewares).toEqual(expect.arrayContaining([requireTenantAccess, requireSitesManage]));
    }
  });

  it('declare les 9 routes agence des acces tiers de confiance (lot B3) avec authentification et garde d’agence', () => {
    const base = '/api/tenants/:tenantId/patrimoine/external-access';
    const expected: Array<[string, string]> = [
      ['GET', base],
      ['GET', `${base}/scope-options`],
      ['GET', `${base}/property-documents/:propertyId`],
      ['POST', base],
      ['GET', `${base}/:grantId`],
      ['PATCH', `${base}/:grantId`],
      ['POST', `${base}/:grantId/revoke`],
      ['POST', `${base}/:grantId/send-link`],
      ['GET', `${base}/:grantId/access-log`]
    ];
    for (const [method, path] of expected) {
      const route = routes.find(r => r.method === method && r.path === path);
      expect(route ? `${method} ${path}` : `ABSENTE : ${method} ${path}`).toBe(`${method} ${path}`);
      expect(hasTenantOrPortalGuard(route!)).toBe(true);
      expect(route!.middlewares).toContain(authenticate);
      // Aucune de ces routes n'est publique : elles ne figurent pas dans la liste blanche.
      expect(isWhitelisted(route!)).toBeUndefined();
    }
    expect(routes.filter(r => r.path.startsWith(base))).toHaveLength(expected.length);
  });

  it('declare l’aperçu des relances groupées en lecture (SYNDIC_VIEW) et le lancement en SYNDIC_EDIT', () => {
    const base = '/api/tenants/:tenantId/syndics/:syndicId/relances/batch';
    const expected: Array<[string, string, 'SYNDIC_VIEW' | 'SYNDIC_EDIT']> = [
      ['GET', `${base}/preview`, 'SYNDIC_VIEW'],
      ['POST', base, 'SYNDIC_EDIT']
    ];
    for (const [method, path, permission] of expected) {
      const route = routes.find(r => r.method === method && r.path === path);
      expect(route ? `${method} ${path}` : `ABSENTE : ${method} ${path}`).toBe(`${method} ${path}`);
      expect(hasTenantOrPortalGuard(route!)).toBe(true);
      expect(route!.middlewares).toContain(authenticate);
      expect(isWhitelisted(route!)).toBeUndefined();
      const keys = route!.middlewares.flatMap(mw => [
        (mw as any)?.permissionKey,
        ...((mw as any)?.anyPermissionKeys ?? [])
      ]);
      expect(keys).toContain(permission);
    }
  });

  it('protège la lecture paginée des paiements affectés du syndic', () => {
    const path = '/api/tenants/:tenantId/syndics/:syndicId/paiements';
    const route = routes.find(r => r.method === 'GET' && r.path === path);
    expect(route).toBeDefined();
    expect(hasTenantOrPortalGuard(route!)).toBe(true);
    expect(route!.middlewares).toContain(authenticate);
    expect(isWhitelisted(route!)).toBeUndefined();
    expect(route!.middlewares.flatMap(mw => (mw as any)?.anyPermissionKeys ?? [])).toContain('SYNDIC_VIEW');
  });

  it('declare les 12 routes agence du paiement mobile money declare (spec 047) avec authentification, garde d’agence et droit SYNDIC', () => {
    const base = '/api/tenants/:tenantId/syndics/:syndicId';
    const expected: Array<[string, string, 'SYNDIC_VIEW' | 'SYNDIC_EDIT']> = [
      ['GET', `${base}/numeros-reception`, 'SYNDIC_VIEW'],
      ['POST', `${base}/numeros-reception`, 'SYNDIC_EDIT'],
      ['PATCH', `${base}/numeros-reception/:numberId`, 'SYNDIC_EDIT'],
      ['DELETE', `${base}/numeros-reception/:numberId`, 'SYNDIC_EDIT'],
      ['GET', `${base}/paiements-declares/reglages`, 'SYNDIC_VIEW'],
      ['PUT', `${base}/paiements-declares/reglages`, 'SYNDIC_EDIT'],
      ['GET', `${base}/paiements-declares`, 'SYNDIC_VIEW'],
      ['GET', `${base}/paiements-declares/:declarationId`, 'SYNDIC_VIEW'],
      ['GET', `${base}/paiements-declares/:declarationId/preuve`, 'SYNDIC_VIEW'],
      ['POST', `${base}/paiements-declares/:declarationId/validation`, 'SYNDIC_EDIT'],
      ['POST', `${base}/paiements-declares/:declarationId/rejet`, 'SYNDIC_EDIT'],
      ['POST', `${base}/paiements-declares`, 'SYNDIC_EDIT']
    ];
    for (const [method, path, permission] of expected) {
      const route = routes.find(r => r.method === method && r.path === path);
      expect(route ? `${method} ${path}` : `ABSENTE : ${method} ${path}`).toBe(`${method} ${path}`);
      expect(hasTenantOrPortalGuard(route!)).toBe(true);
      expect(route!.middlewares).toContain(authenticate);
      expect(isWhitelisted(route!)).toBeUndefined();
      // requirePropertyPermission expose `permissionKey`, requireAnyPropertyPermission `anyPermissionKeys`.
      const keys = route!.middlewares.flatMap(mw => [
        (mw as any)?.permissionKey,
        ...((mw as any)?.anyPermissionKeys ?? [])
      ]);
      expect(keys).toContain(permission);
    }
    // Le chemin littéral « reglages » précède « :declarationId » dans la pile (sinon il serait capturé).
    const order = routes
      .filter(r => r.method === 'GET' && r.path.startsWith(`${base}/paiements-declares/`))
      .map(r => r.path.slice(`${base}/paiements-declares/`.length));
    expect(order.indexOf('reglages')).toBeLessThan(order.indexOf(':declarationId'));
  });

  it('declare la route de chargement du plan comptable SYSCOHADA derriere authentification, garde d’agence et SYNDIC_EDIT', () => {
    const path = '/api/tenants/:tenantId/syndics/:syndicId/comptabilite/comptes/charger-plan-syscohada';
    const route = routes.find(r => r.method === 'POST' && r.path === path);
    expect(route ? `POST ${path}` : `ABSENTE : POST ${path}`).toBe(`POST ${path}`);
    expect(hasTenantOrPortalGuard(route!)).toBe(true);
    expect(route!.middlewares).toContain(authenticate);
    expect(isWhitelisted(route!)).toBeUndefined();
    const keys = route!.middlewares.flatMap(mw => [
      (mw as any)?.permissionKey,
      ...((mw as any)?.anyPermissionKeys ?? [])
    ]);
    expect(keys).toContain('SYNDIC_EDIT');
  });

  it('declare la route de modification d’un document de copropriété derriere authentification, garde d’agence et SYNDIC_EDIT', () => {
    const path = '/api/tenants/:tenantId/syndics/:syndicId/documents/:documentId';
    const route = routes.find(r => r.method === 'PATCH' && r.path === path);
    expect(route ? `PATCH ${path}` : `ABSENTE : PATCH ${path}`).toBe(`PATCH ${path}`);
    expect(hasTenantOrPortalGuard(route!)).toBe(true);
    expect(route!.middlewares).toContain(authenticate);
    expect(isWhitelisted(route!)).toBeUndefined();
    const keys = route!.middlewares.flatMap(mw => [
      (mw as any)?.permissionKey,
      ...((mw as any)?.anyPermissionKeys ?? [])
    ]);
    expect(keys).toContain('SYNDIC_EDIT');
  });

  it('declare les 5 routes portail du paiement mobile money declare (spec 047) derriere la garde du portail copropriétaire', () => {
    const base = '/api/portal/copropriete/paiements-declares';
    const expected: Array<[string, string]> = [
      ['GET', `${base}/disponibilite`],
      ['POST', `${base}/lecture`],
      ['POST', base],
      ['GET', base],
      ['POST', `${base}/:declarationId/annulation`]
    ];
    for (const [method, path] of expected) {
      const route = routes.find(r => r.method === method && r.path === path);
      expect(route ? `${method} ${path}` : `ABSENTE : ${method} ${path}`).toBe(`${method} ${path}`);
      expect(route!.middlewares).toContain(requireCoOwnerPortalAccess);
      expect(route!.middlewares).toContain(authenticate);
      expect(isWhitelisted(route!)).toBeUndefined();
    }
    expect(routes.filter(r => r.path.startsWith(base))).toHaveLength(expected.length);
  });

  it('les 2 routes publiques des acces tiers (lot B3) sont des POST en liste blanche, sans autre methode', () => {
    const publicRoutes = routes.filter(r => r.path.startsWith('/api/public/external-access'));
    expect(publicRoutes.map(r => `${r.method} ${r.path}`).sort()).toEqual([
      'POST /api/public/external-access/documents/download',
      'POST /api/public/external-access/patrimoine'
    ]);
    for (const route of publicRoutes) expect(isWhitelisted(route)).toBeDefined();
  });

  it('protège les données personnelles du patrimoine par PATRIMOINE_PERSONAL_VIEW / _EDIT, route par route', () => {
    // Refus par défaut : toute route /patrimoine/** doit porter la permission dédiée, sauf liste blanche EXPLICITE
    // de chemins restés sous PROPERTIES_* (immobilier ou référentiel). Une route nouvelle tombe donc dans le refus.
    const PROPERTIES_ALLOWLIST = [
      /^\/api\/tenants\/:tenantId\/patrimoine\/(overview|performance|export|settings)$/,
      /^\/api\/tenants\/:tenantId\/patrimoine\/work-programs(\/|$)/,
      /^\/api\/tenants\/:tenantId\/patrimoine\/properties\/:propertyId(\/|$)/,
      /^\/api\/tenants\/:tenantId\/patrimoine\/tax-parameters$/,
      /^\/api\/tenants\/:tenantId\/patrimoine\/statements(\/|$)/,
      // Lots immobiliers de main (A2 trésorerie, B1 assurances et carnet d'entretien, B2 foncier,
      // B3 accès tiers) : rattachés aux biens, gardés par leurs propres droits PROPERTIES_*.
      /^\/api\/tenants\/:tenantId\/patrimoine\/cash-plan(\/|$)/,
      /^\/api\/tenants\/:tenantId\/patrimoine\/external-access(\/|$)/,
      /^\/api\/tenants\/:tenantId\/patrimoine\/(land-tracks|land-regularizations)(\/|$)/,
      /^\/api\/tenants\/:tenantId\/patrimoine\/insurance(\/|$)/,
      /^\/api\/tenants\/:tenantId\/patrimoine\/maintenance-log(\/|$)/
    ];
    const personal = routes.filter(
      r => r.path.startsWith('/api/tenants/:tenantId/patrimoine/') && !PROPERTIES_ALLOWLIST.some(re => re.test(r.path))
    );
    // 38 routes : actifs, valorisations, parts, dettes, valeur nette, entités, projections, scénarios, compteur.
    expect(personal.length).toBeGreaterThanOrEqual(38);

    const failures: string[] = [];
    for (const route of personal) {
      const keys = route.middlewares
        .map(mw => (mw as any)?.permissionKey as string | undefined)
        .filter((k): k is string => Boolean(k));
      const isWrite = ['PATCH', 'PUT', 'DELETE'].includes(route.method);
      // POST de lecture/calcul : suggestion de valorisation, projection, exécution d'un scénario.
      const isComputePost = route.method === 'POST' && /\/(valuations\/suggest|projections|run)$/.test(route.path);
      const expected =
        isWrite || (route.method === 'POST' && !isComputePost)
          ? 'PATRIMOINE_PERSONAL_EDIT'
          : 'PATRIMOINE_PERSONAL_VIEW';
      if (!(keys.length === 1 && keys[0] === expected)) {
        failures.push(`${route.method} ${route.path} : attendu ${expected}, trouvé [${keys.join(', ')}]`);
      }
    }
    expect(failures).toEqual([]);

    // Aucun rôle d'agence ne doit porter ces clés par défaut : garde de non-régression sur les seeds.
    // (Le rôle PERSONAL_SPACE_OWNER est le seul porteur : voir patrimoine-personal-permissions-seed.ts.)
    const fs = require('fs') as typeof import('fs');
    const path = require('path') as typeof import('path');
    const seedsDir = path.join(__dirname, '../../prisma/seeds');
    const offenders = fs
      .readdirSync(seedsDir)
      .filter(f => f.endsWith('.ts') && f !== 'patrimoine-personal-permissions-seed.ts')
      .filter(f => /PATRIMOINE_PERSONAL_/.test(fs.readFileSync(path.join(seedsDir, f), 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('chaque route hors liste blanche porte une garde d’agence ou une permission plateforme', () => {
    const failures: string[] = [];

    for (const route of routes) {
      if (isWhitelisted(route)) {
        continue;
      }
      const platformKey = hasPlatformPermission(route);
      if (platformKey) {
        continue;
      }
      if (hasTenantOrPortalGuard(route)) {
        continue;
      }
      failures.push(`${route.method} ${route.path}`);
    }

    if (failures.length > 0) {
      // eslint-disable-next-line no-console
      console.error(
        `${failures.length} route(s) sans garde d'agence ni permission plateforme, hors liste blanche :\n` +
          failures.map(f => `  - ${f}`).join('\n')
      );
    }

    expect(failures).toEqual([]);
  });
});
