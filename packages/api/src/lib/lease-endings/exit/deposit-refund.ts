/**
 * Restitution du dépôt de garantie d'un dossier de sortie (spec 053, partie E
 * étape 7, contracts.md §3).
 *
 * Les mouvements passent par `createDepositMovement` (REFUND puis FORFEIT),
 * qui ouvre SA transaction : les deux mouvements ne sont pas atomiques entre
 * eux ni avec l'étape. La progression vit donc dans `data` de l'étape
 * DEPOSIT_REFUND (`DepositRefundStepData`), écrite AVANT et APRÈS chaque
 * mouvement, chaque fois dans une transaction courte (`EXIT_TX_OPTIONS`) sous
 * le verrou de la ligne du bail (le même que les autres écritures de la sortie) :
 *
 * 1. Préparation : contrôles (bail modifiable, sortie OPEN, décompte arrêté,
 *    montants), puis plan écrit (`current`) avec une part par mouvement
 *    (PENDING, ou SKIPPED si le montant est nul). Une relance trouve le plan
 *    inachevé : s'il a une part engagée (IN_FLIGHT ou DONE), mêmes montants =
 *    reprise, autres montants = 409 ; s'il n'en a AUCUNE, il est jeté et la
 *    demande est traitée comme neuve, donc revalidée contre le solde arrêté et
 *    le dépôt détenu COURANTS (le décompte a pu être réarrêté entre-temps).
 * 2. Pour chaque part : réservation (PENDING -> IN_FLIGHT, nouvel `attemptId`
 *    porté dans la note du mouvement), mouvement, puis DONE avec son id. Un
 *    échec du mouvement remet la part à PENDING (code court et texte générique
 *    gardés ; le détail va au journal serveur) et remonte.
 * 3. Une part trouvée IN_FLIGHT (requête concurrente, ou processus tombé entre
 *    le mouvement et l'écriture de la progression) est rapprochée par son
 *    `attemptId` : un mouvement portant cette marque existe -> DONE sans
 *    nouveau mouvement ; sinon, tant que la réservation a moins de
 *    `IN_FLIGHT_GRACE_MS`, 409 « en cours » ; au-delà, la transaction du
 *    mouvement (bornée par ses délais Prisma) ne peut plus valider : nouvelle
 *    tentative.
 * 4. Clôture : étape DONE si le dépôt détenu est à 0, sinon IN_PROGRESS.
 *
 * Une relance identique d'une restitution achevée ne crée rien (`replayed`).
 */
import { randomUUID } from 'crypto';
import {
  LeaseCaseStepStatus,
  LeaseExitStatus,
  LeaseExitStepCode,
  Prisma,
  RentalDepositMovementType
} from '@prisma/client';
import { prisma } from '../../../utils/database';
import type { PrismaTransactionClient } from '../../../utils/database';
import { logger } from '../../../utils/logger';
import { AppError, BadRequestError, ConflictError, NotFoundError } from '../../../middleware/error-middleware';
import { recordAuditEvent } from '../../../services/audit-service';
import { computeDepositBalance, createDepositMovement } from '../../../services/rental-deposit-service';
import { hasForbiddenDecimals } from '../../rental/payment-schemas';
import { AuditActionKey } from '../../../types/audit-types';
import { t } from '../../../i18n';
import { assertLeaseWritable } from '../lease-guards';
import { centsToMoney, moneyToCents, numberToMoney, storedMoneyToCents } from './money';

export interface RefundDepositForExitInput {
  tenantId: string;
  exitId: string;
  actorUserId: string;
  /** `Money` restitué au locataire (≥ 0). */
  refundAmount: string;
  /** `Money` conservé par le bailleur (≥ 0). */
  forfeitAmount: string;
  /** `Day` du règlement (porté dans la note des mouvements). */
  paidAt: string;
  method: string;
  reference?: string | null;
  /** Horloge, pour les tests. */
  now?: Date;
}

export interface DepositRefundResult {
  exitId: string;
  leaseId: string;
  depositId: string | null;
  stepStatus: 'DONE' | 'IN_PROGRESS';
  refundMovementId: string | null;
  forfeitMovementId: string | null;
  /** `Money` détenu après l'opération. */
  depositHeldAfter: string;
  /** true : relance identique d'une restitution achevée, rien n'a été écrit. */
  replayed: boolean;
}

export type DepositRefundPartStatus = 'PENDING' | 'IN_FLIGHT' | 'DONE' | 'SKIPPED';

export interface DepositRefundPartProgress {
  type: 'REFUND' | 'FORFEIT';
  amount: string;
  status: DepositRefundPartStatus;
  movementId: string | null;
  attemptId: string | null;
  startedAt: string | null;
  doneAt: string | null;
  /**
   * Texte générique (traduit) du dernier échec ; jamais le message brut de
   * l'erreur, qui ressortirait par le DTO. Le détail est au journal serveur.
   */
  lastError: string | null;
  /** Code court du dernier échec (`DEPOSIT_MOVEMENT_FAILED`). Absent des progressions anciennes. */
  lastErrorCode?: string | null;
}

/**
 * Options des transactions courtes du dossier de sortie : mêmes valeurs que
 * `TX_OPTIONS` de `services/lease-exit-service.ts` (qui peut l'importer d'ici).
 */
export const EXIT_TX_OPTIONS = { timeout: 15000, maxWait: 10000 } as const;

/** Code court posé sur une part dont le mouvement a échoué. */
export const DEPOSIT_MOVEMENT_FAILED = 'DEPOSIT_MOVEMENT_FAILED';

export interface DepositRefundPlan {
  planId: string;
  refundAmount: string;
  forfeitAmount: string;
  paidAt: string;
  method: string;
  reference: string | null;
  depositId: string | null;
  finalBalance: string;
  heldAtStart: string;
  createdAt: string;
  createdByUserId: string;
  completedAt: string | null;
  /** Toujours [REFUND, FORFEIT], dans cet ordre. */
  parts: DepositRefundPartProgress[];
}

/** Contenu de `LeaseExitStep.data` pour l'étape DEPOSIT_REFUND. */
export interface DepositRefundStepData {
  kind: 'DEPOSIT_REFUND_PROGRESS';
  current: DepositRefundPlan | null;
  /** Plans achevés précédents (restitution en plusieurs fois). */
  history: DepositRefundPlan[];
}

/**
 * Au-delà, une part IN_FLIGHT sans mouvement marqué est réputée échouée : la
 * transaction de `createDepositMovement` (maxWait 10 s + timeout 15 s) ne peut
 * plus valider. Marge large.
 */
export const IN_FLIGHT_GRACE_MS = 2 * 60 * 1000;

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const PART_TYPES = [RentalDepositMovementType.REFUND, RentalDepositMovementType.FORFEIT] as const;
const METHOD_LABELS: Record<string, string> = {
  CASH: 'espèces',
  BANK_TRANSFER: 'virement',
  MOBILE_MONEY: 'Mobile Money',
  CHECK: 'chèque',
  OTHER: 'autre'
};

interface NormalizedRequest {
  refundCents: number;
  forfeitCents: number;
  paidAt: string;
  method: string;
  reference: string | null;
}

interface RunContext {
  tenantId: string;
  exitId: string;
  leaseId: string;
  actorUserId: string;
  depositId: string;
  planId: string;
}

// ---------------------------------------------------------------------------
// Outils
// ---------------------------------------------------------------------------

function nowOf(input: RefundDepositForExitInput): Date {
  return input.now ?? new Date();
}

/** Décimal Prisma ou nombre -> centimes entiers. */
function toCents(value: unknown): number {
  return storedMoneyToCents(numberToMoney(Number(value)));
}

function heldCentsOf(
  deposit: { collected_amount: unknown; refunded_amount: unknown; forfeited_amount: unknown } | null
): number {
  return deposit ? toCents(computeDepositBalance(deposit)) : 0;
}

function normalizeRequest(input: RefundDepositForExitInput): NormalizedRequest {
  const refundCents = moneyToCents(input.refundAmount);
  const forfeitCents = moneyToCents(input.forfeitAmount);
  const day = new Date(`${input.paidAt}T00:00:00.000Z`);
  if (
    typeof input.paidAt !== 'string' ||
    !DAY_PATTERN.test(input.paidAt) ||
    Number.isNaN(day.getTime()) ||
    day.toISOString().slice(0, 10) !== input.paidAt
  ) {
    throw new BadRequestError('La date de règlement est invalide (format AAAA-MM-JJ).');
  }
  const method = typeof input.method === 'string' ? input.method.trim() : '';
  if (!method) throw new BadRequestError('Le moyen de règlement est obligatoire.');
  const reference = input.reference?.trim() ? input.reference.trim() : null;
  return { refundCents, forfeitCents, paidAt: input.paidAt, method, reference };
}

function isPlan(value: unknown): value is DepositRefundPlan {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as DepositRefundPlan).planId === 'string' &&
    Array.isArray((value as DepositRefundPlan).parts)
  );
}

function readStepData(raw: unknown): DepositRefundStepData {
  if (typeof raw === 'object' && raw !== null && (raw as DepositRefundStepData).kind === 'DEPOSIT_REFUND_PROGRESS') {
    const data = raw as DepositRefundStepData;
    return {
      kind: 'DEPOSIT_REFUND_PROGRESS',
      current: isPlan(data.current) ? data.current : null,
      history: Array.isArray(data.history) ? data.history.filter(isPlan) : []
    };
  }
  return { kind: 'DEPOSIT_REFUND_PROGRESS', current: null, history: [] };
}

function toJson(data: DepositRefundStepData): Prisma.InputJsonValue {
  return data as unknown as Prisma.InputJsonValue;
}

function setPart(part: DepositRefundPartProgress, patch: Partial<DepositRefundPartProgress>): void {
  Object.assign(part, patch);
}

const isSettled = (part: DepositRefundPartProgress) => part.status === 'DONE' || part.status === 'SKIPPED';
const isPlanComplete = (plan: DepositRefundPlan) => plan.parts.every(isSettled);
const isPlanEngaged = (plan: DepositRefundPlan) =>
  plan.parts.some(part => part.status === 'DONE' || part.status === 'IN_FLIGHT');

/**
 * Vrai si la progression `data.current` de l'étape DEPOSIT_REFUND a déjà une
 * part engagée (DONE ou IN_FLIGHT) : le décompte ne peut plus être ré-arrêté.
 * `stepData` est le JSON brut de `LeaseExitStep.data` (null toléré).
 */
export function hasEngagedDepositRefund(stepData: unknown): boolean {
  const { current } = readStepData(stepData);
  return current !== null && isPlanEngaged(current);
}

function sameAmounts(plan: DepositRefundPlan, req: NormalizedRequest): boolean {
  return moneyToCents(plan.refundAmount) === req.refundCents && moneyToCents(plan.forfeitAmount) === req.forfeitCents;
}

function sameRequest(plan: DepositRefundPlan, req: NormalizedRequest): boolean {
  return (
    sameAmounts(plan, req) &&
    plan.paidAt === req.paidAt &&
    plan.method === req.method &&
    plan.reference === req.reference
  );
}

function movementIdOf(plan: DepositRefundPlan | null, type: 'REFUND' | 'FORFEIT'): string | null {
  return plan?.parts.find(part => part.type === type)?.movementId ?? null;
}

/** Centimes déjà restitués par les plans de cette sortie (mouvements passés). */
function refundedByPlans(plans: DepositRefundPlan[]): number {
  return plans
    .flatMap(plan => plan.parts)
    .filter(part => part.type === 'REFUND' && part.status === 'DONE')
    .reduce((sum, part) => sum + moneyToCents(part.amount), 0);
}

function movementNote(exitId: string, plan: DepositRefundPlan, type: 'REFUND' | 'FORFEIT', attemptId: string) {
  const label =
    type === 'REFUND'
      ? 'Restitution du dépôt de garantie (sortie du locataire)'
      : 'Retenue conservée sur le dépôt de garantie (décompte de sortie)';
  const parts = [
    label,
    `dossier de sortie ${exitId}`,
    `date ${plan.paidAt}`,
    `moyen : ${METHOD_LABELS[plan.method] ?? plan.method}`
  ];
  if (plan.reference) parts.push(`référence : ${plan.reference}`);
  parts.push(`opération ${type}#${attemptId}`);
  return parts.join(' — ');
}

// ---------------------------------------------------------------------------
// Verrou et lectures
// ---------------------------------------------------------------------------

/** Verrouille la ligne du bail de la sortie (motif de `exit-open.ts`) et renvoie la sortie relue. */
async function lockExitTx(tx: PrismaTransactionClient, tenantId: string, exitId: string) {
  const head = await tx.leaseExit.findFirst({ where: { id: exitId, tenantId }, select: { leaseId: true } });
  if (!head) throw new NotFoundError('Dossier de sortie introuvable.');
  const locked = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM rental_leases WHERE id = ${head.leaseId}::uuid AND tenant_id = ${tenantId} FOR UPDATE`;
  if (locked.length === 0) throw new NotFoundError('Bail introuvable.');
  const exit = await tx.leaseExit.findFirst({
    where: { id: exitId, tenantId },
    select: { id: true, leaseId: true, status: true, finalStatementLockedAt: true, finalBalance: true }
  });
  if (!exit) throw new NotFoundError('Dossier de sortie introuvable.');
  return exit;
}

/** Verrou + refus communs à toute écriture qui engage de l'argent. */
async function lockWritableExitTx(tx: PrismaTransactionClient, tenantId: string, exitId: string) {
  const exit = await lockExitTx(tx, tenantId, exitId);
  await assertLeaseWritable(tx, tenantId, exit.leaseId);
  if (exit.status !== LeaseExitStatus.OPEN) {
    throw new ConflictError('Cette sortie est terminée ou annulée.');
  }
  if (!exit.finalStatementLockedAt) {
    throw new AppError('Le décompte de sortie doit être arrêté avant la restitution du dépôt.', 409, 'EXIT_STEP_ORDER');
  }
  return exit;
}

async function readRefundStepTx(tx: PrismaTransactionClient, tenantId: string, exitId: string) {
  const step = await tx.leaseExitStep.findFirst({
    where: { tenantId, exitId, code: LeaseExitStepCode.DEPOSIT_REFUND },
    select: { id: true, status: true, data: true }
  });
  if (!step) throw new NotFoundError('Étape de sortie introuvable.');
  return { ...step, progress: readStepData(step.data) };
}

function readDepositTx(tx: PrismaTransactionClient, tenantId: string, leaseId: string) {
  // Jamais `getDeposit` : il crée un dépôt à la volée.
  return tx.rentalSecurityDeposit.findFirst({
    where: { tenant_id: tenantId, lease_id: leaseId },
    select: { id: true, currency: true, collected_amount: true, refunded_amount: true, forfeited_amount: true }
  });
}

async function writeStepTx(
  tx: PrismaTransactionClient,
  tenantId: string,
  stepId: string,
  data: DepositRefundStepData,
  status?: { status: LeaseCaseStepStatus; actorUserId: string; now: Date }
) {
  const done = status?.status === LeaseCaseStepStatus.DONE;
  await tx.leaseExitStep.updateMany({
    where: { id: stepId, tenantId },
    data: {
      data: toJson(data),
      ...(status
        ? {
            status: status.status,
            doneAt: done ? status.now : null,
            doneByUserId: done ? status.actorUserId : null
          }
        : {})
    }
  });
}

// ---------------------------------------------------------------------------
// 1. Préparation
// ---------------------------------------------------------------------------

type Prepared = { kind: 'finished'; result: DepositRefundResult } | { kind: 'run'; ctx: RunContext };

function assertNewPlanAllowed(
  req: NormalizedRequest,
  finalBalanceCents: number,
  alreadyRefundedCents: number,
  heldCents: number,
  deposit: { currency: string | null } | null
) {
  const refundable = Math.max(Math.max(finalBalanceCents, 0) - alreadyRefundedCents, 0);
  if (req.refundCents > refundable) {
    throw new BadRequestError(
      `Le montant restitué dépasse le solde du décompte arrêté (restituable : ${centsToMoney(refundable)}).`
    );
  }
  const total = req.refundCents + req.forfeitCents;
  if (heldCents === 0 && total > 0) {
    throw new BadRequestError("Aucun dépôt de garantie n'est détenu : seuls des montants nuls sont acceptés.");
  }
  if (total > heldCents) {
    throw new BadRequestError(
      `La somme restituée et conservée (${centsToMoney(total)}) dépasse le dépôt détenu (${centsToMoney(heldCents)}).`
    );
  }
  // La retenue ne dépasse pas ce que le décompte arrêté met à la charge du
  // locataire : détenu − ce qui reste à lui restituer.
  const forfeitable = Math.max(heldCents - refundable, 0);
  if (req.forfeitCents > forfeitable) {
    throw new BadRequestError(
      `La retenue (${centsToMoney(req.forfeitCents)}) dépasse ce que le décompte arrêté met à la charge du locataire (${centsToMoney(forfeitable)}) : arrêtez de nouveau le décompte avec cette retenue et son motif.`
    );
  }
  // Devise entière : refusé AVANT tout mouvement, pour ne jamais laisser une
  // restitution à moitié faite (même message que `createDepositMovement`).
  const amounts = [req.refundCents, req.forfeitCents].filter(cents => cents > 0);
  if (amounts.some(cents => hasForbiddenDecimals(cents / 100, deposit?.currency))) {
    throw new BadRequestError('Le montant doit être un nombre entier en FCFA.');
  }
}

function newPlan(
  req: NormalizedRequest,
  depositId: string | null,
  finalBalanceCents: number,
  heldCents: number,
  actorUserId: string,
  now: Date
): DepositRefundPlan {
  const part = (type: 'REFUND' | 'FORFEIT', cents: number): DepositRefundPartProgress => ({
    type,
    amount: centsToMoney(cents),
    status: cents > 0 ? 'PENDING' : 'SKIPPED',
    movementId: null,
    attemptId: null,
    startedAt: null,
    doneAt: null,
    lastError: null,
    lastErrorCode: null
  });
  return {
    planId: randomUUID(),
    refundAmount: centsToMoney(req.refundCents),
    forfeitAmount: centsToMoney(req.forfeitCents),
    paidAt: req.paidAt,
    method: req.method,
    reference: req.reference,
    depositId,
    finalBalance: centsToMoney(finalBalanceCents),
    heldAtStart: centsToMoney(heldCents),
    createdAt: now.toISOString(),
    createdByUserId: actorUserId,
    completedAt: null,
    parts: [part('REFUND', req.refundCents), part('FORFEIT', req.forfeitCents)]
  };
}

function resultOf(
  exit: { id: string; leaseId: string },
  plan: DepositRefundPlan | null,
  depositId: string | null,
  stepStatus: LeaseCaseStepStatus,
  heldCents: number,
  replayed: boolean
): DepositRefundResult {
  return {
    exitId: exit.id,
    leaseId: exit.leaseId,
    depositId,
    stepStatus: stepStatus === LeaseCaseStepStatus.DONE ? 'DONE' : 'IN_PROGRESS',
    refundMovementId: movementIdOf(plan, 'REFUND'),
    forfeitMovementId: movementIdOf(plan, 'FORFEIT'),
    depositHeldAfter: centsToMoney(heldCents),
    replayed
  };
}

async function auditRefundTx(
  tx: PrismaTransactionClient,
  input: RefundDepositForExitInput,
  leaseId: string,
  plan: DepositRefundPlan,
  stepStatus: LeaseCaseStepStatus,
  heldCents: number
) {
  await recordAuditEvent(tx, {
    actorUserId: input.actorUserId,
    tenantId: input.tenantId,
    actionKey: AuditActionKey.RENTAL_LEASE_UPDATED,
    entityType: 'LEASE_EXIT',
    entityId: input.exitId,
    payload: {
      kind: 'LEASE_EXIT_DEPOSIT_REFUND',
      leaseId,
      planId: plan.planId,
      depositId: plan.depositId,
      refundAmount: plan.refundAmount,
      forfeitAmount: plan.forfeitAmount,
      paidAt: plan.paidAt,
      method: plan.method,
      reference: plan.reference,
      refundMovementId: movementIdOf(plan, 'REFUND'),
      forfeitMovementId: movementIdOf(plan, 'FORFEIT'),
      depositHeldAfter: centsToMoney(heldCents),
      stepStatus
    }
  });
}

async function prepareTx(
  tx: PrismaTransactionClient,
  input: RefundDepositForExitInput,
  req: NormalizedRequest,
  now: Date
): Promise<Prepared> {
  const exit = await lockWritableExitTx(tx, input.tenantId, input.exitId);
  const step = await readRefundStepTx(tx, input.tenantId, exit.id);
  const deposit = await readDepositTx(tx, input.tenantId, exit.leaseId);
  const heldCents = heldCentsOf(deposit);
  const { current, history } = step.progress;

  if (current && !isPlanComplete(current)) {
    await reconcilePendingPartsTx(tx, input.tenantId, current, now);
    if (isPlanEngaged(current)) {
      // De l'argent a pu bouger : seuls les montants engagés peuvent reprendre
      // (date, moyen et référence restent ceux du plan d'origine). Le décompte
      // ne peut plus être réarrêté (`hasEngagedDepositRefund`) : les montants
      // validés à la création du plan restent valables.
      const resumable = current.depositId !== null && current.depositId === deposit?.id;
      if (resumable && sameAmounts(current, req)) {
        await writeStepTx(tx, input.tenantId, step.id, step.progress);
        return { kind: 'run', ctx: runContext(input, exit.leaseId, current.depositId as string, current.planId) };
      }
      throw new ConflictError(
        `Une restitution est déjà engagée sur cette sortie (restitué : ${current.refundAmount}, conservé : ${current.forfeitAmount}) : relancez-la avec les mêmes montants.`
      );
    }
    // Aucune part engagée ni faite : le plan n'est jamais repris. Il est jeté
    // et la demande, même identique, est traitée comme neuve, donc revalidée
    // ci-dessous contre le solde arrêté et le dépôt détenu relus sous le verrou
    // (le décompte a pu être réarrêté depuis).
  }

  if (current && isPlanComplete(current) && sameRequest(current, req)) {
    return { kind: 'finished', result: resultOf(exit, current, current.depositId, step.status, heldCents, true) };
  }
  if (step.status === LeaseCaseStepStatus.DONE) {
    throw new ConflictError('La restitution du dépôt de cette sortie est déjà terminée.');
  }

  const completedPlans = current && isPlanComplete(current) ? [...history, current] : history;
  const finalBalanceCents = exit.finalBalance === null ? 0 : toCents(exit.finalBalance);
  assertNewPlanAllowed(req, finalBalanceCents, refundedByPlans(completedPlans), heldCents, deposit);

  const plan = newPlan(req, deposit?.id ?? null, finalBalanceCents, heldCents, input.actorUserId, now);
  const progress: DepositRefundStepData = { kind: 'DEPOSIT_REFUND_PROGRESS', current: plan, history: completedPlans };

  if (!deposit || isPlanComplete(plan)) {
    // Rien à mouvementer (dépôt absent, détenu 0, ou 0/0) : clôture immédiate.
    plan.completedAt = now.toISOString();
    const status = heldCents === 0 ? LeaseCaseStepStatus.DONE : LeaseCaseStepStatus.IN_PROGRESS;
    await writeStepTx(tx, input.tenantId, step.id, progress, { status, actorUserId: input.actorUserId, now });
    await auditRefundTx(tx, input, exit.leaseId, plan, status, heldCents);
    return { kind: 'finished', result: resultOf(exit, plan, plan.depositId, status, heldCents, false) };
  }

  await writeStepTx(tx, input.tenantId, step.id, progress, {
    status: LeaseCaseStepStatus.IN_PROGRESS,
    actorUserId: input.actorUserId,
    now
  });
  return { kind: 'run', ctx: runContext(input, exit.leaseId, deposit.id, plan.planId) };
}

/**
 * Une part PENDING qui a déjà été tentée (`attemptId`) peut avoir un mouvement
 * validé malgré l'erreur remontée (validation tardive) : on le cherche par sa
 * marque avant de juger le plan, pour ne jamais jeter un plan dont de l'argent
 * a bougé. Modifie `plan` en place ; l'appelant écrit la progression.
 */
async function reconcilePendingPartsTx(
  tx: PrismaTransactionClient,
  tenantId: string,
  plan: DepositRefundPlan,
  now: Date
): Promise<void> {
  if (!plan.depositId) return;
  for (const part of plan.parts) {
    if (part.status !== 'PENDING' || !part.attemptId) continue;
    const found = await findMarkedMovementTx(tx, tenantId, plan.depositId, part.type, part.attemptId);
    if (found) {
      setPart(part, {
        status: 'DONE',
        movementId: found.id,
        doneAt: now.toISOString(),
        lastError: null,
        lastErrorCode: null
      });
    }
  }
}

function runContext(input: RefundDepositForExitInput, leaseId: string, depositId: string, planId: string): RunContext {
  return {
    tenantId: input.tenantId,
    exitId: input.exitId,
    leaseId,
    actorUserId: input.actorUserId,
    depositId,
    planId
  };
}

// ---------------------------------------------------------------------------
// 2. et 3. Une part : réservation, mouvement, résultat
// ---------------------------------------------------------------------------

/** Relit le plan courant sous verrou ; un autre plan que celui de la requête = 409. */
async function lockPlanTx(tx: PrismaTransactionClient, ctx: RunContext, writable: boolean) {
  if (writable) await lockWritableExitTx(tx, ctx.tenantId, ctx.exitId);
  else await lockExitTx(tx, ctx.tenantId, ctx.exitId);
  const step = await readRefundStepTx(tx, ctx.tenantId, ctx.exitId);
  const plan = step.progress.current;
  if (!plan || plan.planId !== ctx.planId) {
    throw new ConflictError('La restitution du dépôt a été modifiée par une autre opération : rechargez le dossier.');
  }
  return { step, plan };
}

function findMarkedMovementTx(
  tx: PrismaTransactionClient,
  tenantId: string,
  depositId: string,
  type: string,
  attemptId: string
) {
  return tx.rentalDepositMovement.findFirst({
    where: {
      tenant_id: tenantId,
      deposit_id: depositId,
      type: type as RentalDepositMovementType,
      note: { contains: `${type}#${attemptId}` }
    },
    select: { id: true }
  });
}

type Claim = { action: 'skip' } | { action: 'create'; attemptId: string; plan: DepositRefundPlan };

async function claimPartTx(tx: PrismaTransactionClient, ctx: RunContext, index: number, now: Date): Promise<Claim> {
  const { step, plan } = await lockPlanTx(tx, ctx, true);
  const part = plan.parts[index];
  if (isSettled(part)) return { action: 'skip' };

  if (part.status === 'IN_FLIGHT' && part.attemptId) {
    const found = await findMarkedMovementTx(tx, ctx.tenantId, ctx.depositId, part.type, part.attemptId);
    if (found) {
      setPart(part, {
        status: 'DONE',
        movementId: found.id,
        doneAt: now.toISOString(),
        lastError: null,
        lastErrorCode: null
      });
      await writeStepTx(tx, ctx.tenantId, step.id, step.progress);
      return { action: 'skip' };
    }
    const startedAt = part.startedAt ? new Date(part.startedAt).getTime() : 0;
    if (now.getTime() - startedAt < IN_FLIGHT_GRACE_MS) {
      throw new ConflictError(
        'Une restitution du dépôt est en cours sur cette sortie : réessayez dans quelques instants.'
      );
    }
  }

  const attemptId = randomUUID();
  setPart(part, { status: 'IN_FLIGHT', attemptId, startedAt: now.toISOString(), lastError: null, lastErrorCode: null });
  await writeStepTx(tx, ctx.tenantId, step.id, step.progress);
  return { action: 'create', attemptId, plan };
}

/** Après le mouvement (réussi ou non) : DONE si un mouvement marqué existe, sinon PENDING. */
async function settlePartTx(
  tx: PrismaTransactionClient,
  ctx: RunContext,
  index: number,
  attemptId: string,
  outcome: { movementId: string } | { errorCode: string },
  now: Date
) {
  const { step, plan } = await lockPlanTx(tx, ctx, false);
  const part = plan.parts[index];
  if (part.attemptId !== attemptId || part.status !== 'IN_FLIGHT') return;
  const movementId =
    'movementId' in outcome
      ? outcome.movementId
      : (await findMarkedMovementTx(tx, ctx.tenantId, ctx.depositId, part.type, attemptId))?.id;
  if (movementId) {
    setPart(part, { status: 'DONE', movementId, doneAt: now.toISOString(), lastError: null, lastErrorCode: null });
  } else {
    const errorCode = 'errorCode' in outcome ? outcome.errorCode : DEPOSIT_MOVEMENT_FAILED;
    setPart(part, {
      status: 'PENDING',
      lastErrorCode: errorCode,
      lastError: t("Le mouvement du dépôt n'a pas abouti : relancez la restitution avec les mêmes montants.")
    });
  }
  await writeStepTx(tx, ctx.tenantId, step.id, step.progress);
}

async function runPart(ctx: RunContext, index: number, input: RefundDepositForExitInput) {
  const claim = await prisma.$transaction(tx => claimPartTx(tx, ctx, index, nowOf(input)), EXIT_TX_OPTIONS);
  if (claim.action === 'skip') return;

  const part = claim.plan.parts[index];
  let movementId: string;
  try {
    const movement = await createDepositMovement(
      ctx.tenantId,
      ctx.depositId,
      PART_TYPES[index],
      moneyToCents(part.amount) / 100,
      undefined,
      undefined,
      movementNote(ctx.exitId, claim.plan, part.type, claim.attemptId),
      ctx.actorUserId,
      undefined,
      claim.plan.method
    );
    movementId = movement.id;
  } catch (err) {
    // Le détail reste au journal serveur ; la progression (lue par le DTO) ne
    // garde qu'un code court et un texte générique.
    logger.warn('Deposit refund movement failed', {
      exitId: ctx.exitId,
      depositId: ctx.depositId,
      type: part.type,
      attemptId: claim.attemptId,
      error: err instanceof Error ? err.message : String(err)
    });
    try {
      await prisma.$transaction(
        tx => settlePartTx(tx, ctx, index, claim.attemptId, { errorCode: DEPOSIT_MOVEMENT_FAILED }, nowOf(input)),
        EXIT_TX_OPTIONS
      );
    } catch (settleErr) {
      // La part reste IN_FLIGHT : la relance la rapprochera par sa marque.
      logger.warn('Could not record failed deposit refund attempt', {
        exitId: ctx.exitId,
        attemptId: claim.attemptId,
        error: settleErr instanceof Error ? settleErr.message : String(settleErr)
      });
    }
    throw err;
  }

  // Si cette écriture échoue, le mouvement existe et porte sa marque : la
  // relance le retrouve et ne le refait pas.
  await prisma.$transaction(
    tx => settlePartTx(tx, ctx, index, claim.attemptId, { movementId }, nowOf(input)),
    EXIT_TX_OPTIONS
  );
}

// ---------------------------------------------------------------------------
// 4. Clôture
// ---------------------------------------------------------------------------

async function finalizeTx(
  tx: PrismaTransactionClient,
  ctx: RunContext,
  input: RefundDepositForExitInput,
  now: Date
): Promise<DepositRefundResult> {
  const { step, plan } = await lockPlanTx(tx, ctx, false);
  const deposit = await readDepositTx(tx, ctx.tenantId, ctx.leaseId);
  const heldCents = heldCentsOf(deposit);
  const exitRef = { id: ctx.exitId, leaseId: ctx.leaseId };
  if (!isPlanComplete(plan)) {
    throw new ConflictError('La restitution du dépôt est inachevée : relancez-la avec les mêmes montants.');
  }
  if (plan.completedAt) {
    return resultOf(exitRef, plan, plan.depositId, step.status, heldCents, false);
  }
  plan.completedAt = now.toISOString();
  const status = heldCents === 0 ? LeaseCaseStepStatus.DONE : LeaseCaseStepStatus.IN_PROGRESS;
  await writeStepTx(tx, ctx.tenantId, step.id, step.progress, { status, actorUserId: ctx.actorUserId, now });
  await auditRefundTx(tx, input, ctx.leaseId, plan, status, heldCents);
  return resultOf(exitRef, plan, plan.depositId, status, heldCents, false);
}

/**
 * Restitue le dépôt de garantie d'une sortie OUVERTE dont le décompte est arrêté.
 *
 * @throws NotFoundError sortie ou bail introuvable, ou d'une autre agence
 * @throws AppError 409 `LEASE_CLOSED` bail clos ; 409 `EXIT_STEP_ORDER` décompte non arrêté
 * @throws ConflictError 409 sortie non ouverte, restitution déjà terminée, engagée avec
 *   d'autres montants, ou en cours dans une autre requête
 * @throws BadRequestError 400 montants invalides, restitution au-delà du solde arrêté,
 *   restitution + retenue au-delà du détenu, retenue au-delà de ce que le décompte
 *   met à la charge du locataire, montants non nuls sans dépôt
 * @throws toute erreur de `createDepositMovement` (la progression est conservée)
 */
export async function refundDepositForExit(input: RefundDepositForExitInput): Promise<DepositRefundResult> {
  const req = normalizeRequest(input);
  const prepared = await prisma.$transaction(tx => prepareTx(tx, input, req, nowOf(input)), EXIT_TX_OPTIONS);
  if (prepared.kind === 'finished') return prepared.result;

  for (let index = 0; index < PART_TYPES.length; index += 1) {
    await runPart(prepared.ctx, index, input);
  }
  return prisma.$transaction(tx => finalizeTx(tx, prepared.ctx, input, nowOf(input)), EXIT_TX_OPTIONS);
}
