/**
 * Aides des tests de concurrence de la fin de bail (spec 053, lot R3).
 *
 * Aucun test ici : ce fichier ne contient que de la mise en place (agence et
 * gestionnaire propres a chaque scenario, baux, sorties, depot), de la lecture
 * du journal d'audit et le declenchement d'appels simultanes. Il n'importe pas
 * l'application Express (le fichier de test s'en charge).
 *
 * Chaque scenario cree SA PROPRE agence (suffixe aleatoire) : les taches
 * quotidiennes (`processLeaseTerms`, `applyEffectiveNotices`...) parcourent toute
 * une agence, elles ne doivent pas toucher le bail d'un autre scenario. Rien ne
 * suppose une base vide : le fichier se rejoue sur la meme base.
 */

import { Prisma } from '@prisma/client';
import { prisma } from '../../src/utils/database';
import { LEASE_EXIT_STEP_ORDER } from '../../src/lib/lease-endings/exit-open';
import { flushAuditEvents } from '../../src/services/audit-service';
import {
  createRentalFixtureDirect,
  createTenantMemberUser,
  createTestTenant,
  RentalFixture,
  TestTenant,
  TestUser
} from '../helpers/fixtures';

// ---------------------------------------------------------------------------
// Garde : base dediee
// ---------------------------------------------------------------------------

const DATABASE_URL_TEST = process.env.DATABASE_URL_TEST;
/** Meme garde que `isolation.test.ts` : la base fournie doit etre celle du lanceur. */
export const HAS_TEST_DATABASE = Boolean(DATABASE_URL_TEST) && process.env.DATABASE_URL === DATABASE_URL_TEST;

// ---------------------------------------------------------------------------
// Dates (UTC)
// ---------------------------------------------------------------------------

/** Minuit UTC du jour courant decale de `offsetDays` jours. */
export function utcDay(offsetDays = 0): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offsetDays));
}

export const isoDay = (date: Date): string => date.toISOString().slice(0, 10);

/** Jour `dayOfMonth` du mois courant decale de `monthOffset` mois (jour 0 = veille du 1er). */
export function utcMonthDay(monthOffset: number, dayOfMonth: number): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + monthOffset, dayOfMonth));
}

// ---------------------------------------------------------------------------
// Appels simultanes et lecture des reponses
// ---------------------------------------------------------------------------

export interface Reply {
  status: number;
  body: any;
}

/**
 * Lance `count` appels EN MEME TEMPS : toutes les promesses sont creees avant
 * que la premiere ne soit attendue (les requetes `supertest` partent au premier
 * `then`, donc ensemble dans `Promise.all`). Aucune attente fixe.
 */
export function fire<T>(count: number, make: (index: number) => PromiseLike<T>): Promise<T[]> {
  return Promise.all(Array.from({ length: count }, (_, index) => make(index)));
}

export const isSuccess = (reply: Reply): boolean => reply.status >= 200 && reply.status < 300;

export function describeReplies(replies: Reply[]): Array<{ status: number; code?: string; message?: string }> {
  return replies.map(reply => ({ status: reply.status, code: reply.body?.code, message: reply.body?.message }));
}

/** Aucune reponse 5xx (jamais d'erreur serveur sous concurrence). */
export function serverErrorsOf(replies: Reply[]): unknown[] {
  return describeReplies(replies.filter(reply => reply.status >= 500));
}

export const dataOf = (reply: Reply): any => reply.body?.data ?? reply.body;

// ---------------------------------------------------------------------------
// Agence et gestionnaire d'un scenario
// ---------------------------------------------------------------------------

export const MANAGER_PERMISSIONS = [
  'RENTAL_LEASES_VIEW',
  'RENTAL_LEASES_EDIT',
  'RENTAL_LEASES_ARCHIVE',
  'RENTAL_DEPOSITS_EDIT',
  'RENTAL_DOCUMENTS_VIEW',
  'RENTAL_DOCUMENTS_EDIT',
  'RENTAL_LITIGATION_VIEW',
  'RENTAL_LITIGATION_MANAGE',
  'TENANT_SETTINGS_EDIT'
];

export interface World {
  tenant: TestTenant;
  manager: TestUser;
  /** `/api/tenants/<id>/rental` */
  rentalBase: string;
}

/** Agence + gestionnaire neufs. `registry` recoit l'agence : le fichier de test la nettoie. */
export async function createWorld(label: string, registry: string[]): Promise<World> {
  const tenant = await createTestTenant(`Conc053 ${label}`);
  registry.push(tenant.id);
  const manager = await createTenantMemberUser(
    tenant,
    `conc053-${label}`,
    'FDB053_CONCURRENCY_MANAGER',
    MANAGER_PERMISSIONS
  );
  return { tenant, manager, rentalBase: `/api/tenants/${tenant.id}/rental` };
}

// ---------------------------------------------------------------------------
// Donnees
// ---------------------------------------------------------------------------

/** Bail complet (bien, locataire, echeance payee) puis ajuste par `patch`. */
export async function createLease(
  world: World,
  label: string,
  patch: Prisma.RentalLeaseUncheckedUpdateInput = {}
): Promise<RentalFixture> {
  const fixture = await createRentalFixtureDirect(world.tenant.id, world.manager.id, label);
  if (Object.keys(patch).length > 0) {
    await prisma.rentalLease.update({ where: { id: fixture.leaseId }, data: patch });
  }
  return fixture;
}

/** Dossier de sortie et ses neuf etapes (comme `openLeaseExitTx`). */
export async function createExit(
  world: World,
  leaseId: string,
  data: Partial<Prisma.LeaseExitUncheckedCreateInput> = {}
) {
  const exit = await prisma.leaseExit.create({
    data: {
      tenantId: world.tenant.id,
      leaseId,
      reason: 'TERMINATION',
      status: 'OPEN',
      openedByUserId: world.manager.id,
      ...data
    }
  });
  await prisma.leaseExitStep.createMany({
    data: LEASE_EXIT_STEP_ORDER.map((code, index) => ({
      tenantId: world.tenant.id,
      exitId: exit.id,
      code,
      position: index + 1
    }))
  });
  return exit;
}

/** Depot de garantie encaisse en entier (ligne de depot + mouvement COLLECT coherents). */
export async function createDeposit(tenantId: string, leaseId: string, amount: number) {
  const deposit = await prisma.rentalSecurityDeposit.create({
    data: {
      tenant_id: tenantId,
      lease_id: leaseId,
      currency: 'FCFA',
      target_amount: amount,
      collected_amount: amount
    }
  });
  await prisma.rentalDepositMovement.create({
    data: {
      tenant_id: tenantId,
      deposit_id: deposit.id,
      type: 'COLLECT',
      currency: 'FCFA',
      amount,
      note: 'Encaissement de test (concurrence)'
    }
  });
  return deposit;
}

/** Conge deja notifie, de nature resiliante, sans retard, dont la date d'effet est `effectiveDate`. */
export function notifiedLandlordNotice(
  world: World,
  leaseId: string,
  effectiveDate: Date
): Prisma.LeaseNoticeUncheckedCreateInput {
  return {
    tenantId: world.tenant.id,
    leaseId,
    kind: 'LANDLORD_NOTICE',
    reason: 'SALE',
    deliveryMethod: 'REGISTERED_LETTER',
    sentAt: utcDay(-100),
    receivedAt: utcDay(-100),
    requestedEffectiveDate: effectiveDate,
    effectiveDate,
    isLate: false,
    status: 'NOTIFIED',
    notifiedAt: new Date(),
    referenceVersion: 'test-053-concurrence',
    createdByUserId: world.manager.id
  };
}

/** Ouvre un dossier contentieux directement en base (ligne minimale mais valide). */
export async function createLegalCaseDirect(
  world: World,
  leaseId: string,
  reference: string,
  data: Partial<Prisma.LegalCaseUncheckedCreateInput> = {}
) {
  const legalCase = await prisma.legalCase.create({
    data: {
      tenantId: world.tenant.id,
      leaseId,
      reference,
      reason: 'UNPAID_RENT',
      track: 'HABITATION',
      procedureVersion: 'CI-2026-12-14',
      currentStepCode: 'REMINDERS',
      claimBreakdownAtOpening: {
        rent: '0.00',
        charges: '0.00',
        penalties: '0.00',
        occupancyIndemnities: '0.00',
        costs: '0.00'
      },
      openedByUserId: world.manager.id,
      ...data
    }
  });
  await prisma.legalCaseStep.create({
    data: {
      tenantId: world.tenant.id,
      legalCaseId: legalCase.id,
      code: 'REMINDERS',
      phase: 'AMICABLE',
      position: 1,
      status: 'IN_PROGRESS'
    }
  });
  return legalCase;
}

// ---------------------------------------------------------------------------
// Journal d'audit
// ---------------------------------------------------------------------------

/**
 * Lignes d'audit d'une entite pour une action. La file memoire est videe avant la
 * lecture : certaines ecritures passent par `logAuditEvent` (file), d'autres par
 * `recordAuditEvent` (dans la transaction).
 */
export async function auditRowsOf(tenantId: string, entityId: string, actionKey: string) {
  await flushAuditEvents();
  return prisma.auditLog.findMany({ where: { tenantId, entityId, actionKey }, orderBy: { createdAt: 'asc' } });
}

export const payloadOf = (row: { payload: unknown }): Record<string, any> =>
  (row.payload && typeof row.payload === 'object' ? row.payload : {}) as Record<string, any>;
