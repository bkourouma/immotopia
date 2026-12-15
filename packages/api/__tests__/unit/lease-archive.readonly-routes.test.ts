/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Spec 053, lot 6, critère d'acceptation 11 : « un bail clos est en lecture seule ».
 *
 * Test TRANSVERSAL : chaque route d'écriture (POST, PUT, PATCH, DELETE) qui touche un bail
 * répond 409 `LEASE_CLOSED` quand le bail est clos, sans aucune écriture Prisma ni fichier
 * laissé sur disque ; un bail d'une autre agence reste un 404 (jamais 409).
 *
 * Deux parties :
 *  1. INVENTAIRE STATIQUE : `WRITE_ROUTES` ci-dessous liste TOUTE route d'écriture des routeurs
 *     du périmètre (`SCOPE`). Le test lit la pile réelle de chaque routeur Express et ÉCHOUE si
 *     une route d'écriture n'est pas dans le tableau (ou si une entrée ne correspond plus à rien),
 *     et si un nouveau fichier `src/routes/lease-*-routes.ts` n'est pas dans `SCOPE`.
 *  2. VÉRIFICATION DYNAMIQUE : par entrée `guarded`, une requête supertest sur un mini Express qui
 *     monte le routeur RÉEL (auth, agence et droits en passe-plats), contrôleurs et services réels,
 *     Prisma simulé (`lease-archive.readonly-helpers.ts`) où le bail est clos.
 *
 * COMMENT AJOUTER UNE ROUTE (ex. les routes du lot 1 : fins de bail, services du bail, cycle de vie) :
 *  - nouveau routeur : l'ajouter à `SCOPE` (clé = nom du fichier sans `-routes.ts`, préfixe de montage) ;
 *  - une entrée dans `WRITE_ROUTES` : `router`, `method`, `path` (tel que déclaré dans le routeur) puis
 *      · `status: 'guarded'` + `call` (méthode, URL, corps, éventuel `multipart`) : la route DOIT répondre
 *        409 LEASE_CLOSED sur le bail clos ; preuve (a) supertest. Variantes : `bulk` (réponse 200 dont
 *        `failed[]` porte le message du bail clos), `noCode` (écart connu : 409 sans `code`) ;
 *      · `status: 'exempt'` + `reason` (phrase complète : pourquoi la clôture ne doit pas la bloquer) ;
 *      · `status: 'pending'` + `owner` + `reason` : route qui ne refuse PAS encore (garde manquante ou
 *        squelette 501). Son test est `test.failing` : il passe tant que la garde manque et devient
 *        ROUGE dès qu'elle est posée, ce qui oblige à passer l'entrée en `guarded` (retirer `pending`).
 *  - lancer ce fichier : un oubli fait échouer « inventaire ».
 * Pénalité calculée à la main : couverte aussi par `lease-archive.penalty-closed.test.ts` (service).
 */
import '../helpers/app-shims';
import express, { type Router } from 'express';
import fs from 'fs';
import path from 'path';
import request from 'supertest';
import {
  CASE,
  CLIENT,
  OTHER_CLIENT,
  COST,
  DEPOSIT,
  DOC,
  EXIT,
  HEARING,
  INSPECTION,
  INSTALLMENT,
  LEASE,
  LINK,
  NOTICE,
  OPEN_LEASE,
  OTHER_TENANT,
  PAYMENT,
  PENALTY,
  PHOTO,
  PLAN,
  TENANT,
  resetState,
  state
} from './lease-archive.readonly-helpers';

jest.mock('../../src/middleware/auth-middleware', () => ({
  authenticate: (req: any, _res: any, next: any) => {
    req.user = { userId: '33333333-3333-4333-8333-333333333333', globalRole: 'USER' };
    next();
  }
}));
jest.mock('../../src/middleware/tenant-middleware', () => ({
  requireTenantAccess: (req: any, _res: any, next: any) => {
    // `router.use(requireTenantAccess)` (rental, document) passe avant les paramètres de route : on lit l'URL.
    const tenantId = req.params.tenantId ?? /\/tenants\/([0-9a-f-]{36})\//.exec(req.originalUrl)?.[1];
    req.tenantContext = { tenantId, isCollaborator: true, isClient: false };
    next();
  }
}));
jest.mock('../../src/middleware/rbac-middleware', () => ({
  requirePermission: () => (_req: any, _res: any, next: any) => next(),
  requireAllPermissions: () => (_req: any, _res: any, next: any) => next(),
  requireAnyPermission: () => (_req: any, _res: any, next: any) => next(),
  requireModule: () => (_req: any, _res: any, next: any) => next(),
  requireSubscriptionAccess: () => (_req: any, _res: any, next: any) => next()
}));
jest.mock('../../src/middleware/tenant-isolation-middleware', () => ({
  ...jest.requireActual('../../src/middleware/tenant-isolation-middleware'),
  enforceTenantIsolation: (_req: any, _res: any, next: any) => next()
}));
jest.mock('../../src/services/permission-service', () => ({
  ...jest.requireActual('../../src/services/permission-service'),
  hasPermission: jest.fn(async () => true)
}));
jest.mock('../../src/utils/database', () => ({
  prisma: require('./lease-archive.readonly-helpers').prismaMock
}));

/* eslint-disable @typescript-eslint/no-var-requires */
const { errorHandler } = require('../../src/middleware/error-middleware');

/** Routeurs du périmètre : clé = fichier sans `-routes.ts`, préfixe de montage de `app.ts`. */
const SCOPE: Record<string, { router: Router; mount: string }> = {
  'lease-archive': { router: require('../../src/routes/lease-archive-routes').default, mount: '/api' },
  'lease-attachments': { router: require('../../src/routes/lease-attachments-routes').default, mount: '/api' },
  'lease-ending-documents': {
    router: require('../../src/routes/lease-ending-documents-routes').default,
    mount: '/api'
  },
  'lease-endings': { router: require('../../src/routes/lease-endings-routes').default, mount: '/api' },
  'lease-endings-insights': {
    router: require('../../src/routes/lease-endings-insights-routes').default,
    mount: '/api'
  },
  'lease-exit': { router: require('../../src/routes/lease-exit-routes').default, mount: '/api' },
  'lease-inspection': { router: require('../../src/routes/lease-inspection-routes').default, mount: '/api' },
  'lease-lifecycle': { router: require('../../src/routes/lease-lifecycle-routes').default, mount: '/api' },
  'lease-notices': { router: require('../../src/routes/lease-notices-routes').default, mount: '/api' },
  'legal-cases': { router: require('../../src/routes/legal-cases-routes').default, mount: '/api' },
  rental: { router: require('../../src/routes/rental-routes').default, mount: '/api/tenants' },
  document: { router: require('../../src/routes/document-routes').default, mount: '/api/tenants' },
  'tenant-portal-lease-ending': {
    router: require('../../src/routes/tenant-portal-lease-ending-routes').default,
    mount: '/api/portal'
  },
  'owner-portal-lease-ending': {
    router: require('../../src/routes/owner-portal-lease-ending-routes').default,
    mount: '/api/owner-portal'
  }
};
/* eslint-enable @typescript-eslint/no-var-requires */

type Method = 'post' | 'put' | 'patch' | 'delete';

interface Call {
  method: Method;
  url: string;
  body?: Record<string, unknown>;
  /** Dépôt de fichier : champs texte + fichier (`field`, contenu, nom, type). */
  multipart?: { fields?: Record<string, string>; file: { field: string; buffer: Buffer; name: string; type: string } };
  /** Surcharges de lignes Prisma propres au cas. */
  setup?: () => void;
  /** Réponse 200 `{ failed: [{ leaseId, message }] }` (génération en lot) au lieu d'un 409. */
  bulk?: boolean;
  /** Écart connu : le 409 existe mais la réponse ne porte pas `code`. */
  noCode?: boolean;
}

type WriteRoute = {
  router: string;
  method: Method;
  path: string;
} & (
  | { status: 'guarded'; call: Call }
  | { status: 'exempt'; reason: string }
  | { status: 'pending'; owner: string; reason: string; call?: Call; skeleton?: string }
);

const T = `/api/tenants/${TENANT}/rental`;
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c6300010000050001',
  'hex'
);

const LIFECYCLE_BODIES = {
  revision: { effectiveMonth: '2027-01', newRent: '120000' },
  renewal: { newEndDate: '2028-11-30' },
  amendment: { effectiveDate: '2026-12-02', summary: 'Avenant de test' },
  termination: { noticeDate: '2026-12-01', effectiveDate: '2027-03-01', initiatedBy: 'TENANT' }
} as const;

const EXEMPT_PAYMENT =
  "Encaissement : un paiement doit toujours pouvoir s'enregistrer sur un bail clos (contracts.md §11, règle H du plan).";

/* ------------------------------------------------------------------------------------------------
 * INVENTAIRE : une entrée par route d'écriture des routeurs du périmètre.
 * ---------------------------------------------------------------------------------------------- */
const WRITE_ROUTES: WriteRoute[] = [
  // ---- Clôture, archivage, réouverture : transitions de la clôture elle-même --------------------
  ...(['close', 'archive', 'unarchive', 'reopen'] as const).map((step): WriteRoute => ({
    router: 'lease-archive',
    method: 'post',
    path: `/tenants/:tenantId/rental/leases/:leaseId/${step}`,
    status: 'exempt',
    reason:
      'Transition de la clôture elle-même (close, archive, unarchive, reopen) : elle opère par définition sur un bail clos ou à clore ; ses propres règles sont testées dans lease-archive.service.test.ts.'
  })),

  // ---- Pièces déposées --------------------------------------------------------------------------
  {
    router: 'lease-attachments',
    method: 'post',
    path: '/tenants/:tenantId/rental/leases/:leaseId/attachments',
    status: 'guarded',
    call: {
      method: 'post',
      url: `${T}/leases/${LEASE}/attachments`,
      multipart: {
        fields: { payload: JSON.stringify({ category: 'OTHER', title: 'Pièce' }) },
        file: { field: 'file', buffer: PDF, name: 'piece.pdf', type: 'application/pdf' }
      }
    }
  },
  {
    router: 'lease-attachments',
    method: 'patch',
    path: '/tenants/:tenantId/rental/leases/:leaseId/attachments/:documentId',
    status: 'guarded',
    call: { method: 'patch', url: `${T}/leases/${LEASE}/attachments/${DOC}`, body: { title: 'Nouveau titre' } }
  },

  // ---- Documents de fin de bail -----------------------------------------------------------------
  {
    router: 'lease-ending-documents',
    method: 'post',
    path: '/tenants/:tenantId/rental/lease-ending-documents',
    status: 'guarded',
    call: {
      method: 'post',
      url: `${T}/lease-ending-documents`,
      body: { docType: 'LEASE_END_NOTICE', leaseId: LEASE }
    }
  },
  {
    router: 'lease-ending-documents',
    method: 'post',
    path: '/tenants/:tenantId/rental/lease-ending-documents/bulk',
    status: 'guarded',
    call: {
      method: 'post',
      url: `${T}/lease-ending-documents/bulk`,
      body: { docType: 'LEASE_END_NOTICE', leaseIds: [LEASE] },
      bulk: true
    }
  },

  // ---- Fins de bail (lot 1 : squelettes 501 à ce jour) ------------------------------------------
  {
    router: 'lease-endings',
    method: 'post',
    path: '/tenants/:tenantId/rental/leases/ending-terms/bulk',
    status: 'pending',
    owner: 'lot 1',
    reason: 'Squelette 501 ; contracts.md §1 : un bail clos est ignoré (`skipped` LEASE_CLOSED) ou refusé.',
    skeleton: 'controllers/lease-endings-controller.ts',
    call: {
      method: 'post',
      url: `${T}/leases/ending-terms/bulk`,
      body: { leaseIds: [LEASE], renewalMode: 'TACIT' }
    }
  },
  {
    router: 'lease-endings',
    method: 'patch',
    path: '/tenants/:tenantId/rental/leases/:leaseId/ending-terms',
    status: 'pending',
    owner: 'lot 1',
    reason: 'Squelette 501 ; contracts.md §1 : 409 LEASE_CLOSED attendu.',
    skeleton: 'controllers/lease-endings-controller.ts',
    call: { method: 'patch', url: `${T}/leases/${LEASE}/ending-terms`, body: { renewalMode: 'TACIT' } }
  },
  {
    router: 'lease-endings',
    method: 'put',
    path: '/tenants/:tenantId/rental/settings/lease-endings',
    status: 'exempt',
    reason: "Réglages d'agence (paliers, délais) : aucun bail précis n'est touché."
  },

  // ---- Remise en location anticipée (lot 8 : squelettes 501 ; relisting.ts porte déjà la garde) --
  ...(['post', 'delete'] as const).map((method): WriteRoute => ({
    router: 'lease-endings-insights',
    method,
    path: '/tenants/:tenantId/rental/leases/:leaseId/early-relisting',
    status: 'pending',
    owner: 'lot 8',
    reason:
      'Squelette 501 (le helper lib/lease-endings/relisting.ts appelle déjà assertLeaseWritable, mais le contrôleur ne le branche pas encore).',
    skeleton: 'controllers/lease-endings-insights-controller.ts',
    call: { method, url: `${T}/leases/${LEASE}/early-relisting`, body: {} }
  })),

  // ---- Dossier de sortie ------------------------------------------------------------------------
  {
    router: 'lease-exit',
    method: 'post',
    path: '/tenants/:tenantId/rental/leases/:leaseId/exit',
    status: 'guarded',
    call: { method: 'post', url: `${T}/leases/${LEASE}/exit`, body: { reason: 'TENANT_NOTICE' } }
  },
  {
    router: 'lease-exit',
    method: 'patch',
    path: '/tenants/:tenantId/rental/exits/:exitId',
    status: 'guarded',
    call: { method: 'patch', url: `${T}/exits/${EXIT}`, body: { plannedDepartureDate: '2027-01-01' } }
  },
  {
    router: 'lease-exit',
    method: 'patch',
    path: '/tenants/:tenantId/rental/exits/:exitId/steps/:stepCode',
    status: 'guarded',
    call: { method: 'patch', url: `${T}/exits/${EXIT}/steps/ANNOUNCEMENT`, body: { status: 'DONE' } }
  },
  {
    router: 'lease-exit',
    method: 'post',
    path: '/tenants/:tenantId/rental/exits/:exitId/keys-handover',
    status: 'guarded',
    call: {
      method: 'post',
      url: `${T}/exits/${EXIT}/keys-handover`,
      body: { keysReturnedAt: '2026-12-02T10:00:00.000Z', keysCount: 2 }
    }
  },
  {
    router: 'lease-exit',
    method: 'post',
    path: '/tenants/:tenantId/rental/exits/:exitId/final-statement/lock',
    status: 'guarded',
    call: { method: 'post', url: `${T}/exits/${EXIT}/final-statement/lock`, body: {} }
  },
  {
    router: 'lease-exit',
    method: 'post',
    path: '/tenants/:tenantId/rental/exits/:exitId/deposit-refund',
    status: 'guarded',
    call: {
      method: 'post',
      url: `${T}/exits/${EXIT}/deposit-refund`,
      body: { refundAmount: '0', forfeitAmount: '0', paidAt: '2026-12-02', method: 'CASH' }
    }
  },
  {
    router: 'lease-exit',
    method: 'post',
    path: '/tenants/:tenantId/rental/exits/:exitId/complete',
    status: 'guarded',
    call: { method: 'post', url: `${T}/exits/${EXIT}/complete`, body: {} }
  },
  {
    router: 'lease-exit',
    method: 'post',
    path: '/tenants/:tenantId/rental/exits/:exitId/cancel',
    status: 'guarded',
    call: { method: 'post', url: `${T}/exits/${EXIT}/cancel`, body: { reason: 'Annulée' } }
  },

  // ---- États des lieux --------------------------------------------------------------------------
  {
    router: 'lease-inspection',
    method: 'post',
    path: '/tenants/:tenantId/rental/leases/:leaseId/inspections',
    status: 'guarded',
    call: {
      method: 'post',
      url: `${T}/leases/${LEASE}/inspections`,
      body: { type: 'ENTRY', inspectionDate: '2026-12-01' }
    }
  },
  {
    router: 'lease-inspection',
    method: 'put',
    path: '/tenants/:tenantId/rental/leases/:leaseId/inspections/:id',
    status: 'guarded',
    call: { method: 'put', url: `${T}/leases/${LEASE}/inspections/${INSPECTION}`, body: { generalComment: 'x' } }
  },
  {
    router: 'lease-inspection',
    method: 'delete',
    path: '/tenants/:tenantId/rental/leases/:leaseId/inspections/:id',
    status: 'guarded',
    call: { method: 'delete', url: `${T}/leases/${LEASE}/inspections/${INSPECTION}` }
  },
  {
    router: 'lease-inspection',
    method: 'post',
    path: '/tenants/:tenantId/rental/leases/:leaseId/inspections/:id/finalize',
    status: 'guarded',
    call: { method: 'post', url: `${T}/leases/${LEASE}/inspections/${INSPECTION}/finalize`, body: {} }
  },
  {
    router: 'lease-inspection',
    method: 'post',
    path: '/tenants/:tenantId/rental/leases/:leaseId/inspections/:id/photos',
    status: 'guarded',
    call: {
      method: 'post',
      url: `${T}/leases/${LEASE}/inspections/${INSPECTION}/photos`,
      multipart: { file: { field: 'file', buffer: PNG, name: 'photo.png', type: 'image/png' } }
    }
  },
  {
    router: 'lease-inspection',
    method: 'delete',
    path: '/tenants/:tenantId/rental/leases/:leaseId/inspections/:id/photos/:photoId',
    status: 'guarded',
    call: { method: 'delete', url: `${T}/leases/${LEASE}/inspections/${INSPECTION}/photos/${PHOTO}` }
  },

  // ---- Vie du bail (lot 1 : services du bail, pas encore gardés) --------------------------------
  ...(['revision', 'renewal', 'amendment', 'termination'] as const).map((event): WriteRoute => ({
    router: 'lease-lifecycle',
    method: 'post',
    path: `/tenants/:tenantId/rental/leases/:leaseId/events/${event}`,
    status: 'pending',
    owner: 'lot 1',
    reason: `lib/lease-lifecycle/service.ts n'appelle pas assertLeaseWritable (garde annoncée au lot 1, plan.md §lot 6).`,
    call: { method: 'post', url: `${T}/leases/${LEASE}/events/${event}`, body: LIFECYCLE_BODIES[event] }
  })),

  // ---- Congés et préavis ------------------------------------------------------------------------
  {
    router: 'lease-notices',
    method: 'post',
    path: '/tenants/:tenantId/rental/leases/:leaseId/notices',
    status: 'guarded',
    call: {
      method: 'post',
      url: `${T}/leases/${LEASE}/notices`,
      body: { kind: 'TENANT_NOTICE', requestedEffectiveDate: '2027-03-01' }
    }
  },
  {
    router: 'lease-notices',
    method: 'post',
    path: '/tenants/:tenantId/rental/leases/:leaseId/notices/check',
    status: 'exempt',
    reason: 'Contrôle sans écriture (simulation de délais) : aucune donnée du bail ne change, il reste donc permis.'
  },
  {
    router: 'lease-notices',
    method: 'patch',
    path: '/tenants/:tenantId/rental/notices/:noticeId',
    status: 'guarded',
    call: { method: 'patch', url: `${T}/notices/${NOTICE}`, body: { reasonDetails: 'x' } }
  },
  {
    router: 'lease-notices',
    method: 'post',
    path: '/tenants/:tenantId/rental/notices/:noticeId/notify',
    status: 'guarded',
    call: {
      method: 'post',
      url: `${T}/notices/${NOTICE}/notify`,
      body: { deliveryMethod: 'HAND_DELIVERY_RECEIPT', sentAt: '2026-12-02' }
    }
  },
  {
    router: 'lease-notices',
    method: 'post',
    path: '/tenants/:tenantId/rental/notices/:noticeId/contest',
    status: 'guarded',
    call: {
      method: 'post',
      url: `${T}/notices/${NOTICE}/contest`,
      body: { contestedAt: '2026-12-03', note: 'Contesté' }
    }
  },
  {
    router: 'lease-notices',
    method: 'post',
    path: '/tenants/:tenantId/rental/notices/:noticeId/withdraw',
    status: 'guarded',
    call: { method: 'post', url: `${T}/notices/${NOTICE}/withdraw`, body: { reason: 'Retiré' } }
  },
  {
    router: 'lease-notices',
    method: 'post',
    path: '/tenants/:tenantId/rental/notices/:noticeId/make-effective',
    status: 'guarded',
    call: { method: 'post', url: `${T}/notices/${NOTICE}/make-effective`, body: {} }
  },

  // ---- Contentieux, échéanciers, intervenants, indemnité d'occupation --------------------------
  {
    router: 'legal-cases',
    method: 'post',
    path: '/tenants/:tenantId/rental/leases/:leaseId/legal-cases',
    status: 'guarded',
    call: { method: 'post', url: `${T}/leases/${LEASE}/legal-cases`, body: { reason: 'UNPAID_RENT' } }
  },
  {
    router: 'legal-cases',
    method: 'patch',
    path: '/tenants/:tenantId/rental/legal-cases/:caseId',
    status: 'guarded',
    call: { method: 'patch', url: `${T}/legal-cases/${CASE}`, body: { court: 'Tribunal' } }
  },
  {
    router: 'legal-cases',
    method: 'patch',
    path: '/tenants/:tenantId/rental/legal-cases/:caseId/steps/:stepCode',
    status: 'guarded',
    call: { method: 'patch', url: `${T}/legal-cases/${CASE}/steps/FORMAL_NOTICE`, body: { status: 'DONE' } }
  },
  {
    router: 'legal-cases',
    method: 'post',
    path: '/tenants/:tenantId/rental/legal-cases/:caseId/owner-consent',
    status: 'guarded',
    call: {
      method: 'post',
      url: `${T}/legal-cases/${CASE}/owner-consent`,
      body: { status: 'GRANTED', at: '2026-12-02' }
    }
  },
  {
    router: 'legal-cases',
    method: 'post',
    path: '/tenants/:tenantId/rental/legal-cases/:caseId/hearings',
    status: 'guarded',
    call: {
      method: 'post',
      url: `${T}/legal-cases/${CASE}/hearings`,
      body: { scheduledAt: '2027-01-10T09:00:00.000Z' }
    }
  },
  {
    router: 'legal-cases',
    method: 'patch',
    path: '/tenants/:tenantId/rental/legal-cases/:caseId/hearings/:hearingId',
    status: 'guarded',
    call: { method: 'patch', url: `${T}/legal-cases/${CASE}/hearings/${HEARING}`, body: { result: 'DECIDED' } }
  },
  {
    router: 'legal-cases',
    method: 'post',
    path: '/tenants/:tenantId/rental/legal-cases/:caseId/costs',
    status: 'guarded',
    call: {
      method: 'post',
      url: `${T}/legal-cases/${CASE}/costs`,
      body: { nature: 'BAILIFF_FEES', label: 'Acte', amount: '1000', incurredOn: '2026-12-02', advancedBy: 'AGENCY' }
    }
  },
  {
    router: 'legal-cases',
    method: 'patch',
    path: '/tenants/:tenantId/rental/legal-cases/:caseId/costs/:costId',
    status: 'guarded',
    call: {
      method: 'patch',
      url: `${T}/legal-cases/${CASE}/costs/${COST}`,
      body: { nature: 'BAILIFF_FEES', label: 'Acte', amount: '1000', incurredOn: '2026-12-02', advancedBy: 'AGENCY' }
    }
  },
  {
    router: 'legal-cases',
    method: 'delete',
    path: '/tenants/:tenantId/rental/legal-cases/:caseId/costs/:costId',
    status: 'guarded',
    call: { method: 'delete', url: `${T}/legal-cases/${CASE}/costs/${COST}` }
  },
  {
    router: 'legal-cases',
    method: 'post',
    path: '/tenants/:tenantId/rental/legal-cases/:caseId/close',
    status: 'guarded',
    call: { method: 'post', url: `${T}/legal-cases/${CASE}/close`, body: { outcome: 'SETTLED', exitAction: 'NONE' } }
  },
  {
    router: 'legal-cases',
    method: 'post',
    path: '/tenants/:tenantId/rental/leases/:leaseId/payment-plans',
    status: 'guarded',
    call: {
      method: 'post',
      url: `${T}/leases/${LEASE}/payment-plans`,
      body: { startDate: '2026-12-02', lines: [{ dueDate: '2027-01-01', amount: '1000' }] }
    }
  },
  {
    router: 'legal-cases',
    method: 'patch',
    path: '/tenants/:tenantId/rental/payment-plans/:planId',
    status: 'guarded',
    call: { method: 'patch', url: `${T}/payment-plans/${PLAN}`, body: { notes: 'x' } }
  },
  {
    router: 'legal-cases',
    method: 'post',
    path: '/tenants/:tenantId/rental/legal-partners',
    status: 'exempt',
    reason: "Annuaire d'agence (huissiers, avocats) : aucun bail précis n'est touché."
  },
  {
    router: 'legal-cases',
    method: 'patch',
    path: '/tenants/:tenantId/rental/legal-partners/:partnerId',
    status: 'exempt',
    reason: "Annuaire d'agence (huissiers, avocats) : aucun bail précis n'est touché."
  },
  {
    router: 'legal-cases',
    method: 'post',
    path: '/tenants/:tenantId/rental/leases/:leaseId/occupancy-indemnity',
    status: 'guarded',
    call: { method: 'post', url: `${T}/leases/${LEASE}/occupancy-indemnity`, body: {} }
  },
  {
    router: 'legal-cases',
    method: 'delete',
    path: '/tenants/:tenantId/rental/leases/:leaseId/occupancy-indemnity',
    status: 'guarded',
    call: { method: 'delete', url: `${T}/leases/${LEASE}/occupancy-indemnity` }
  },

  // ---- Bail (rental-lease-service : lot 1) ------------------------------------------------------
  {
    router: 'rental',
    method: 'post',
    path: '/:tenantId/rental/leases',
    status: 'exempt',
    reason: "Création d'un NOUVEAU bail : il n'existe pas encore, il ne peut donc pas être clos."
  },
  {
    router: 'rental',
    method: 'patch',
    path: '/:tenantId/rental/leases/:leaseId',
    status: 'pending',
    owner: 'lot 1',
    reason: 'rental-lease-service.ts updateLease : aucune référence à closed_at ni à assertLeaseWritable.',
    call: { method: 'patch', url: `${T}/leases/${LEASE}`, body: { endDate: '2027-12-31' } }
  },
  {
    router: 'rental',
    method: 'delete',
    path: '/:tenantId/rental/leases/:leaseId',
    status: 'pending',
    owner: 'lot 1',
    reason: 'rental-lease-service.ts deleteLease : aucune garde « bail clos ».',
    call: {
      method: 'delete',
      url: `${T}/leases/${LEASE}`,
      setup: () => {
        state.rows.rentalInstallment = null;
      }
    }
  },
  {
    router: 'rental',
    method: 'patch',
    path: '/:tenantId/rental/leases/:leaseId/status',
    status: 'pending',
    owner: 'lot 1',
    reason: 'rental-lease-service.ts updateLeaseStatus : aucune garde « bail clos ».',
    call: { method: 'patch', url: `${T}/leases/${LEASE}/status`, body: { status: 'SUSPENDED' } }
  },
  {
    router: 'rental',
    method: 'post',
    path: '/:tenantId/rental/leases/:leaseId/co-renters',
    status: 'pending',
    owner: 'lot 1',
    reason: 'rental-lease-service.ts addCoRenter : aucune garde « bail clos ».',
    call: {
      method: 'post',
      url: `${T}/leases/${LEASE}/co-renters`,
      body: { renterClientId: OTHER_CLIENT },
      setup: () => {
        state.rows.rentalLeaseCoRenter = null;
      }
    }
  },
  {
    router: 'rental',
    method: 'delete',
    path: '/:tenantId/rental/leases/:leaseId/co-renters/:renterClientId',
    status: 'pending',
    owner: 'lot 1',
    reason: 'rental-lease-service.ts removeCoRenter : aucune garde « bail clos ».',
    call: { method: 'delete', url: `${T}/leases/${LEASE}/co-renters/${CLIENT}` }
  },

  // ---- Échéances --------------------------------------------------------------------------------
  {
    router: 'rental',
    method: 'post',
    path: '/:tenantId/rental/leases/:leaseId/installments',
    status: 'guarded',
    call: { method: 'post', url: `${T}/leases/${LEASE}/installments`, body: {} }
  },
  {
    router: 'rental',
    method: 'delete',
    path: '/:tenantId/rental/leases/:leaseId/installments',
    status: 'guarded',
    call: { method: 'delete', url: `${T}/leases/${LEASE}/installments` }
  },
  {
    router: 'rental',
    method: 'post',
    path: '/:tenantId/rental/leases/:leaseId/installments/recalculate',
    status: 'exempt',
    reason:
      "Recalcul des statuts DÉRIVÉS des échéances (échu, payé) à partir des paiements ; la tâche quotidienne le fait aussi sur les baux clos. Choix prudent à confirmer : aucun montant ni échéance n'est créé ou supprimé."
  },
  {
    router: 'rental',
    method: 'post',
    path: '/:tenantId/rental/installments/:installmentId/payment-link',
    status: 'exempt',
    reason: `Lien de paiement Mobile Money d'une échéance : ouvre la voie à un encaissement. ${EXEMPT_PAYMENT}`
  },
  {
    router: 'rental',
    method: 'delete',
    path: '/:tenantId/rental/installments/:installmentId/payment-link/:linkId',
    status: 'exempt',
    reason: `Révocation d'un lien de paiement (même famille que sa création). ${EXEMPT_PAYMENT}`
  },

  // ---- Paiements et affectations : EXCEPTION VOULUE ---------------------------------------------
  {
    router: 'rental',
    method: 'post',
    path: '/:tenantId/rental/payments',
    status: 'exempt',
    reason: EXEMPT_PAYMENT
  },
  {
    router: 'rental',
    method: 'post',
    path: '/:tenantId/rental/payments/:paymentId/allocate',
    status: 'exempt',
    reason: `Affectation d'un encaissement aux échéances. ${EXEMPT_PAYMENT}`
  },
  {
    router: 'rental',
    method: 'patch',
    path: '/:tenantId/rental/payments/:paymentId/status',
    status: 'exempt',
    reason: `Statut d'un encaissement. ${EXEMPT_PAYMENT}`
  },
  {
    router: 'rental',
    method: 'post',
    path: '/:tenantId/rental/payments/:paymentId/online-check',
    status: 'exempt',
    reason: `Rapprochement d'un paiement en ligne. ${EXEMPT_PAYMENT}`
  },
  {
    router: 'rental',
    method: 'post',
    path: '/:tenantId/rental/payment-declarations/:declarationId/approve',
    status: 'exempt',
    reason: `Validation d'un paiement déclaré par le locataire (devient un encaissement). ${EXEMPT_PAYMENT}`
  },
  {
    router: 'rental',
    method: 'post',
    path: '/:tenantId/rental/payment-declarations/:declarationId/reject',
    status: 'exempt',
    reason: `Rejet d'un paiement déclaré : n'écrit rien sur le bail, traite un encaissement. ${EXEMPT_PAYMENT}`
  },

  // ---- Pénalités --------------------------------------------------------------------------------
  {
    router: 'rental',
    method: 'post',
    path: '/:tenantId/rental/penalties/calculate',
    status: 'guarded',
    call: { method: 'post', url: `${T}/penalties/calculate?installmentId=${INSTALLMENT}` }
  },
  {
    router: 'rental',
    method: 'patch',
    path: '/:tenantId/rental/penalties/:penaltyId',
    status: 'guarded',
    call: { method: 'patch', url: `${T}/penalties/${PENALTY}`, body: { amount: 1000, reason: 'Geste' } }
  },
  {
    router: 'rental',
    method: 'delete',
    path: '/:tenantId/rental/penalties/:penaltyId',
    status: 'guarded',
    call: { method: 'delete', url: `${T}/penalties/${PENALTY}` }
  },
  {
    router: 'rental',
    method: 'post',
    path: '/:tenantId/rental/penalties/:penaltyId/justification',
    status: 'guarded',
    call: {
      method: 'post',
      url: `${T}/penalties/${PENALTY}/justification`,
      multipart: { file: { field: 'file', buffer: PDF, name: 'justificatif.pdf', type: 'application/pdf' } }
    }
  },

  // ---- Dépôt de garantie ------------------------------------------------------------------------
  {
    router: 'rental',
    method: 'post',
    path: '/:tenantId/rental/leases/:leaseId/deposit',
    status: 'guarded',
    call: { method: 'post', url: `${T}/leases/${LEASE}/deposit`, body: {} }
  },
  {
    router: 'rental',
    method: 'post',
    path: '/:tenantId/rental/deposits/:depositId/movements',
    status: 'guarded',
    call: { method: 'post', url: `${T}/deposits/${DEPOSIT}/movements`, body: { type: 'COLLECT', amount: 1000 } }
  },

  // ---- Documents locatifs (contrats : bloqués ; reçus et relevés : permis) ----------------------
  {
    router: 'rental',
    method: 'post',
    path: '/:tenantId/rental/documents',
    status: 'pending',
    owner: 'à attribuer (hors lot 1 ?)',
    reason:
      'rental-document-service.ts generateDocument (type LEASE_CONTRACT / LEASE_ADDENDUM) crée un brouillon de contrat sur un bail clos sans garde ; seul document-generation-service.ts est gardé. Les reçus et relevés restent permis (contracts §11).',
    call: { method: 'post', url: `${T}/documents`, body: { type: 'LEASE_CONTRACT', leaseId: LEASE } }
  },
  {
    router: 'rental',
    method: 'patch',
    path: '/:tenantId/rental/documents/:documentId',
    status: 'pending',
    owner: 'à attribuer (hors lot 1 ?)',
    reason:
      "rental-document-service.ts updateDocumentStatus : change le statut (FINAL, VOID) d'un contrat de bail clos et annule sa demande de signature, sans garde.",
    call: {
      method: 'patch',
      url: `${T}/documents/${DOC}`,
      body: { status: 'VOID' },
      setup: () => {
        state.rows.rentalDocument = { type: 'LEASE_CONTRACT', origin: 'GENERATED' };
      }
    }
  },

  // ---- Génération par modèle (document-routes) --------------------------------------------------
  {
    router: 'document',
    method: 'post',
    path: '/:tenantId/documents/generate',
    status: 'guarded',
    call: {
      method: 'post',
      url: `/api/tenants/${TENANT}/documents/generate`,
      body: { docType: 'LEASE_HABITATION', sourceKey: LEASE },
      noCode: true
    }
  },
  {
    router: 'document',
    method: 'post',
    path: '/:tenantId/documents/:id/regenerate',
    status: 'guarded',
    call: {
      method: 'post',
      url: `/api/tenants/${TENANT}/documents/${DOC}/regenerate`,
      body: {},
      setup: () => {
        state.rows.rentalDocument = { origin: 'GENERATED', generated_doc_type: 'LEASE_HABITATION', template: null };
      }
    }
  },
  ...(
    [
      ['post', '/:tenantId/documents/templates/upload'],
      ['patch', '/:tenantId/documents/templates/:id'],
      ['post', '/:tenantId/documents/templates/:id/set-default'],
      ['delete', '/:tenantId/documents/templates/:id']
    ] as Array<[Method, string]>
  ).map(([method, p]): WriteRoute => ({
    router: 'document',
    method,
    path: p,
    status: 'exempt',
    reason: "Modèles de documents de l'agence : aucun bail précis n'est touché."
  })),

  // ---- Portails (lot 7 : squelettes 501) --------------------------------------------------------
  {
    router: 'tenant-portal-lease-ending',
    method: 'post',
    path: '/lease-ending/notice',
    status: 'pending',
    owner: 'lot 7',
    reason:
      'Squelette 501 : le portail locataire dépose un congé ; la garde (bail clos refusé) est à poser avec le contrôleur.',
    skeleton: 'controllers/portal-lease-ending-controller.ts'
  },
  {
    router: 'owner-portal-lease-ending',
    method: 'post',
    path: '/leases/:leaseId/instruction',
    status: 'pending',
    owner: 'lot 7',
    reason: 'Squelette 501 : instruction du propriétaire sur un bail ; garde à poser avec le contrôleur.',
    skeleton: 'controllers/portal-lease-ending-controller.ts'
  },
  {
    router: 'owner-portal-lease-ending',
    method: 'post',
    path: '/legal-cases/:caseId/consent',
    status: 'pending',
    owner: 'lot 7',
    reason:
      "Squelette 501 : accord du propriétaire sur un dossier ; la garde de legal-cases-service s'appliquera via le service.",
    skeleton: 'controllers/portal-lease-ending-controller.ts'
  }
];

/* ------------------------------------------------------------------------------------------------
 * Outils
 * ---------------------------------------------------------------------------------------------- */
const SRC = path.join(__dirname, '..', '..', 'src');

function writeRoutesOf(router: Router): Array<{ method: string; path: string }> {
  const found: Array<{ method: string; path: string }> = [];
  for (const layer of (router as any).stack as any[]) {
    if (!layer.route) continue;
    for (const [method, on] of Object.entries(layer.route.methods as Record<string, boolean>)) {
      if (on && method !== 'get' && method !== 'head' && method !== '_all') {
        found.push({ method, path: layer.route.path as string });
      }
    }
  }
  return found;
}

const keyOf = (r: string, method: string, p: string) => `${r} ${method.toUpperCase()} ${p}`;

function buildApp(entry: { router: string }) {
  const app = express();
  app.use(express.json());
  const { router, mount } = SCOPE[entry.router];
  app.use(mount, router);
  app.use(errorHandler);
  return app;
}

async function send(entry: { router: string }, call: Call, urlOverride?: string): Promise<request.Response> {
  const agent = request(buildApp(entry));
  const url = urlOverride ?? call.url;
  if (call.multipart) {
    let req = agent[call.method](url);
    for (const [k, v] of Object.entries(call.multipart.fields ?? {})) req = req.field(k, v);
    const f = call.multipart.file;
    return req.attach(f.field, f.buffer, { filename: f.name, contentType: f.type });
  }
  const req = agent[call.method](url);
  return call.body !== undefined ? req.send(call.body) : req.send();
}

const guarded = WRITE_ROUTES.filter((r): r is Extract<WriteRoute, { status: 'guarded' }> => r.status === 'guarded');
const pendingDyn = WRITE_ROUTES.filter(
  (r): r is Extract<WriteRoute, { status: 'pending' }> => r.status === 'pending' && !!r.call && !r.skeleton
);
const pendingSkeleton = WRITE_ROUTES.filter(
  (r): r is Extract<WriteRoute, { status: 'pending' }> => r.status === 'pending' && !!r.skeleton
);

let fsWrites: jest.SpyInstance[] = [];
let writeFileSpy: jest.SpyInstance;
let unlinkSpy: jest.SpyInstance;

beforeEach(() => {
  resetState();
  jest.clearAllMocks();
  const promises = fs.promises as any;
  fsWrites = [
    jest.spyOn(promises, 'mkdir').mockResolvedValue(undefined),
    (writeFileSpy = jest.spyOn(promises, 'writeFile').mockResolvedValue(undefined)),
    (unlinkSpy = jest.spyOn(promises, 'unlink').mockResolvedValue(undefined))
  ];
});
afterEach(() => {
  fsWrites.forEach(s => s.mockRestore());
});

/* ------------------------------------------------------------------------------------------------
 * 1. INVENTAIRE
 * ---------------------------------------------------------------------------------------------- */
describe("inventaire des routes d'écriture (bail clos)", () => {
  it('chaque fichier src/routes/lease-*-routes.ts est dans le périmètre SCOPE', () => {
    const files = fs
      .readdirSync(path.join(SRC, 'routes'))
      .filter(f => /^lease-.*-routes\.ts$/.test(f))
      .map(f => f.replace(/-routes\.ts$/, ''));
    const missing = files.filter(f => !(f in SCOPE));
    expect({ routeursAbsentsDeSCOPE: missing }).toEqual({ routeursAbsentsDeSCOPE: [] });
  });

  it("toute route d'écriture des routeurs du périmètre figure dans WRITE_ROUTES", () => {
    const declared = new Set(WRITE_ROUTES.map(r => keyOf(r.router, r.method, r.path)));
    const missing: string[] = [];
    for (const [name, { router }] of Object.entries(SCOPE)) {
      for (const r of writeRoutesOf(router)) {
        const key = keyOf(name, r.method, r.path);
        if (!declared.has(key)) missing.push(key);
      }
    }
    expect({ routesAjouterAWRITE_ROUTES: missing }).toEqual({ routesAjouterAWRITE_ROUTES: [] });
  });

  it("aucune entrée de WRITE_ROUTES ne vise une route disparue, et aucune n'est en double", () => {
    const real = new Set<string>();
    for (const [name, { router }] of Object.entries(SCOPE)) {
      for (const r of writeRoutesOf(router)) real.add(keyOf(name, r.method, r.path));
    }
    const keys = WRITE_ROUTES.map(r => keyOf(r.router, r.method, r.path));
    expect({ obsoletes: keys.filter(k => !real.has(k)) }).toEqual({ obsoletes: [] });
    expect({ doublons: keys.filter((k, i) => keys.indexOf(k) !== i) }).toEqual({ doublons: [] });
  });

  it('chaque exemption et chaque route en attente porte une raison écrite', () => {
    for (const r of WRITE_ROUTES) {
      if (r.status === 'exempt')
        expect({ k: keyOf(r.router, r.method, r.path), ok: r.reason.length > 30 }).toMatchObject({ ok: true });
      if (r.status === 'pending')
        expect({ k: keyOf(r.router, r.method, r.path), ok: r.reason.length > 30 && !!r.owner }).toMatchObject({
          ok: true
        });
    }
  });
});

/* ------------------------------------------------------------------------------------------------
 * 2. VÉRIFICATION DYNAMIQUE
 * ---------------------------------------------------------------------------------------------- */
describe('bail clos : 409 LEASE_CLOSED sans aucune écriture (preuve a : supertest, routeur réel)', () => {
  it.each(guarded.map(r => [keyOf(r.router, r.method, r.path), r] as const))('%s', async (_key, entry) => {
    const { call } = entry;
    call.setup?.();
    const res = await send(entry, call);

    if (call.bulk) {
      // Génération en lot : 200 avec le bail en échec et le message de garde, rien de généré.
      expect(res.status).toBe(200);
      expect(res.body.data.generated).toEqual([]);
      expect(res.body.data.failed).toEqual([
        { leaseId: LEASE, message: 'Ce bail est clos : il est en lecture seule.' }
      ]);
    } else {
      expect({ status: res.status, message: res.body?.message }).toEqual({
        status: 409,
        message: 'Ce bail est clos : il est en lecture seule.'
      });
      expect(res.body.message).toBe('Ce bail est clos : il est en lecture seule.');
      if (call.noCode) {
        // Écart connu (voir rapport) : le contrôleur répond 409 sans `code`.
        expect(res.body.code).toBeUndefined();
      } else {
        expect(res.body.code).toBe('LEASE_CLOSED');
      }
    }
    expect(state.writes).toEqual([]);
    // Un fichier éventuellement écrit avant la garde (pièces déposées) est retiré aussitôt.
    expect(writeFileSpy.mock.calls.map(c => c[0])).toEqual(unlinkSpy.mock.calls.map(c => c[0]));
  });

  it("le dépôt d'une pièce ne laisse aucun fichier orphelin (écrit puis supprimé)", async () => {
    const entry = guarded.find(r => r.router === 'lease-attachments' && r.method === 'post')!;
    await send(entry, entry.call);
    expect(writeFileSpy).toHaveBeenCalledTimes(1);
    expect(unlinkSpy).toHaveBeenCalledTimes(1);
    expect(unlinkSpy.mock.calls[0][0]).toBe(writeFileSpy.mock.calls[0][0]);
  });

  it("une route du périmètre « guarded » ne dépend pas du harnais : un bail OUVERT n'est pas refusé en 409 LEASE_CLOSED", async () => {
    const cases = [
      guarded.find(r => r.path.endsWith('/leases/:leaseId/notices'))!,
      guarded.find(r => r.path.endsWith('/leases/:leaseId/inspections') && r.method === 'post')!,
      guarded.find(r => r.path.endsWith('/leases/:leaseId/deposit'))!
    ];
    for (const entry of cases) {
      const res = await send(entry, entry.call, entry.call.url.replace(LEASE, OPEN_LEASE));
      expect({ k: entry.path, code: res.body?.code }).not.toMatchObject({ code: 'LEASE_CLOSED' });
    }
  });
});

describe("bail d'une AUTRE agence : 404, jamais 409 (n'en révèle pas l'existence)", () => {
  const asOther = (url: string) => url.replace(TENANT, OTHER_TENANT);

  it.each([
    ['POST congé', 'lease-notices', 'post', '/tenants/:tenantId/rental/leases/:leaseId/notices'],
    ['POST pièce déposée', 'lease-attachments', 'post', '/tenants/:tenantId/rental/leases/:leaseId/attachments'],
    ['POST état des lieux', 'lease-inspection', 'post', '/tenants/:tenantId/rental/leases/:leaseId/inspections'],
    ['POST dossier contentieux', 'legal-cases', 'post', '/tenants/:tenantId/rental/leases/:leaseId/legal-cases'],
    ['POST ouverture de sortie', 'lease-exit', 'post', '/tenants/:tenantId/rental/leases/:leaseId/exit']
  ])('%s', async (_label, router, method, p) => {
    const entry = guarded.find(r => r.router === router && r.method === method && r.path === p)!;
    const res = await send(entry, entry.call, asOther(entry.call.url));
    expect(res.status).toBe(404);
    expect(res.body.code).not.toBe('LEASE_CLOSED');
    expect(state.writes).toEqual([]);
    expect(writeFileSpy.mock.calls.map(c => c[0])).toEqual(unlinkSpy.mock.calls.map(c => c[0]));
  });
});

/* ------------------------------------------------------------------------------------------------
 * Routes qui ne refusent PAS encore un bail clos : test.failing = rouge dès que la garde arrive.
 * ---------------------------------------------------------------------------------------------- */
describe("routes en attente de garde (test.failing : rouge quand la garde est posée, passer l'entrée en `guarded`)", () => {
  test.failing.each(pendingDyn.map(r => [`${keyOf(r.router, r.method, r.path)} (${r.owner})`, r] as const))(
    '%s',
    async (_key, entry) => {
      entry.call!.setup?.();
      const res = await send(entry, entry.call!);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('LEASE_CLOSED');
      expect(state.writes).toEqual([]);
    }
  );

  it.each(pendingSkeleton.map(r => [`${keyOf(r.router, r.method, r.path)} (${r.owner})`, r] as const))(
    'squelette 501 toujours en place : %s',
    (_key, entry) => {
      const source = fs.readFileSync(path.join(SRC, entry.skeleton!), 'utf8');
      // Dès que le contrôleur est rempli, ce test échoue : passer l'entrée en `guarded` (avec `call`) ou `exempt`.
      expect({ squelette: /NOT_IMPLEMENTED/.test(source) }).toEqual({ squelette: true });
    }
  );
});

/* ------------------------------------------------------------------------------------------------
 * 3. EXCEPTION VOULUE : encaissement et affectation restent possibles sur un bail clos
 * ---------------------------------------------------------------------------------------------- */
describe("exception voulue : un encaissement s'enregistre sur un bail clos", () => {
  const FORBIDDEN = /assertLeaseWritable|LEASE_CLOSED|lease-guards|closed_at/;
  const read = (rel: string) => fs.readFileSync(path.join(SRC, rel), 'utf8');

  it.each([
    'services/rental-payment-service.ts',
    'services/rental-payment-declaration-service.ts',
    'controllers/rental-payment-controller.ts',
    'controllers/rental-payment-declaration-controller.ts',
    'controllers/rental-installment-payment-link-controller.ts',
    'lib/payment-gateway/installment-payment-link.ts'
  ])('%s ne pose aucune garde « bail clos » (encaissement, affectation, déclaration, lien de paiement)', rel => {
    const hit = read(rel).match(FORBIDDEN);
    expect({ fichier: rel, garde: hit ? hit[0] : null }).toEqual({ fichier: rel, garde: null });
  });

  it("les fonctions d'encaissement et d'affectation existent toujours là où le test les cherche", () => {
    const source = read('services/rental-payment-service.ts');
    for (const fn of ['createPayment', 'allocatePayment', 'allocatePaymentTx', 'updatePaymentStatus']) {
      expect(source).toMatch(new RegExp(`export async function ${fn}\\b`));
    }
  });

  it('POST /payments sur un bail clos aboutit (201), le paiement est bien rattaché au bail clos', async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/tenants', SCOPE.rental.router);
    app.use(errorHandler);
    // Pas d'encaissement homonyme (idempotence) : le paiement est créé.
    state.rows.rentalPayment = null;
    const res = await request(app)
      .post(`${T}/payments`)
      .send({ leaseId: LEASE, method: 'CASH', amount: 50000, idempotencyKey: 'k-closed-1' });
    expect({ status: res.status, code: res.body?.code, message: res.body?.message }).toMatchObject({
      status: expect.any(Number)
    });
    expect(res.body.code).not.toBe('LEASE_CLOSED');
    expect(res.status).toBeLessThan(400);
    expect(state.writes).toContain('rentalPayment.create');
  });
});

// Garde-fou de lecture : pas d'identifiant inutilisé dans les importations.
void [PAYMENT, LINK];
