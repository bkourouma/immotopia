/**
 * Forme publique du dossier de sortie (spec 053, contracts.md §3, `LeaseExit`).
 *
 * Dates : `Day` (AAAA-MM-JJ, jours UTC) pour les colonnes `@db.Date`, ISO
 * complet pour les `Instant`. Aucun calcul de jour en heure locale. Les
 * utilisateurs sont lus par `select` explicite `{ id, fullName }` (jamais
 * l'objet `User`, qui porte `passwordHash`). Aucun chemin disque dans la réponse.
 */
import { z } from 'zod';
import {
  LeaseCaseStepStatus,
  LeaseExitStatus,
  RentalDocumentStatus,
  type LeaseExitReason,
  type LeaseExitStepCode,
  type Prisma,
  type RentalLeaseStatus
} from '@prisma/client';
import { NotFoundError } from '../../../middleware/error-middleware';
import { prisma, type PrismaTransactionClient } from '../../../utils/database';
import { toDocumentRef, type DocumentRef } from '../attachments';
import { computeProvisionalStatement, type FinalStatement } from './final-statement';
import { centsToMoney } from './money';

// ---------------------------------------------------------------------------
// Types publics
// ---------------------------------------------------------------------------

export type FinalStatementDto = FinalStatement;

export interface UserRefDto {
  id: string;
  fullName: string | null;
}

export interface LeaseRefDto {
  id: string;
  leaseNumber: string;
  status: RentalLeaseStatus;
  property: { id: string; title: string; internalReference: string | null; address: string | null };
  renter: { clientId: string; name: string };
}

export interface ExitMetersDto {
  electricity?: string;
  water?: string;
  gas?: string;
}

export interface ExitStepDto {
  id: string;
  code: LeaseExitStepCode;
  position: number;
  status: LeaseCaseStepStatus;
  doneAt: string | null;
  doneBy: UserRefDto | null;
  note: string | null;
  data: Record<string, unknown> | null;
  documents: DocumentRef[];
}

export interface LeaseExitDto {
  id: string;
  lease: LeaseRefDto;
  reason: LeaseExitReason;
  status: LeaseExitStatus;
  noticeId: string | null;
  legalCaseId: string | null;
  plannedDepartureDate: string | null;
  availableFrom: string | null;
  keysReturnedAt: string | null;
  keysCount: number | null;
  meters: ExitMetersDto | null;
  tenantNewAddress: string | null;
  depositRefundDeadline: string | null;
  /** Négatif = dépassé. */
  depositRefundDaysLeft: number | null;
  finalStatement: FinalStatementDto | null;
  provisionalStatement: FinalStatementDto;
  finalStatementLockedAt: string | null;
  exitInspectionId: string | null;
  steps: ExitStepDto[];
  openedAt: string;
  openedBy: UserRefDto | null;
  completedAt: string | null;
  canceledAt: string | null;
  cancelReason: string | null;
}

/** Ligne de la liste : sans `steps[].documents` ni `provisionalStatement`. */
export type LeaseExitListRowDto = Omit<LeaseExitDto, 'provisionalStatement' | 'steps'> & {
  steps: Array<Omit<ExitStepDto, 'documents'>>;
};

export interface LoadLeaseExitDtoOptions {
  /** Défaut true. Faux : `steps[].documents` vaut `[]` (pas de requête). */
  includeDocuments?: boolean;
  /**
   * Défaut true. Faux : pas d'appel à `getFinalSettlement` ; `provisionalStatement`
   * reprend alors le décompte arrêté s'il existe, sinon un décompte à zéro
   * (devise du bail) à ne pas afficher.
   */
  includeProvisional?: boolean;
  /** Horloge (tests). Défaut : maintenant. */
  now?: Date;
}

// ---------------------------------------------------------------------------
// Fonctions pures
// ---------------------------------------------------------------------------

const DAY_MS = 86_400_000;

function utcDayNumber(date: Date): number {
  return Math.floor(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) / DAY_MS);
}

/** Jours entiers UTC entre `today` et l'échéance (négatif = dépassée) ; null sans échéance. */
export function depositRefundDaysLeft(deadline: Date | null | undefined, today: Date): number | null {
  if (!deadline) return null;
  return utcDayNumber(deadline) - utcDayNumber(today);
}

/** Première étape (par position) ni DONE ni NOT_APPLICABLE ; null si toutes sont faites. */
export function currentStepCode(
  steps: ReadonlyArray<{ code: LeaseExitStepCode; position: number; status: LeaseCaseStepStatus }>
): LeaseExitStepCode | null {
  const sorted = [...steps].sort((a, b) => a.position - b.position);
  const current = sorted.find(
    step => step.status !== LeaseCaseStepStatus.DONE && step.status !== LeaseCaseStepStatus.NOT_APPLICABLE
  );
  return current ? current.code : null;
}

const dayOf = (date: Date | null): string | null => (date ? date.toISOString().slice(0, 10) : null);
const instantOf = (date: Date | null): string | null => (date ? date.toISOString() : null);

const storedMoney = z.string().regex(/^-?\d+\.\d{2}$/);
const storedStatementSchema = z.object({
  depositHeld: storedMoney,
  arrears: storedMoney,
  deductions: z.array(z.object({ label: z.string(), amount: storedMoney, source: z.enum(['INSPECTION', 'MANUAL']) })),
  deductionsTotal: storedMoney,
  balance: storedMoney,
  currency: z.string(),
  computedAt: z.string()
});

/** Relit le JSON figé ; null s'il est absent ou n'a pas la forme attendue. */
export function parseStoredStatement(value: unknown): FinalStatementDto | null {
  const parsed = storedStatementSchema.safeParse(value);
  if (!parsed.success) return null;
  const { depositHeld, arrears, deductions, deductionsTotal, balance, currency, computedAt } = parsed.data;
  return {
    depositHeld,
    arrears,
    deductions: deductions.map(({ label, amount, source }) => ({ label, amount, source })),
    deductionsTotal,
    balance,
    currency,
    computedAt
  };
}

function parseMeters(value: unknown): ExitMetersDto | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const meters: ExitMetersDto = {};
  for (const key of ['electricity', 'water', 'gas'] as const) {
    if (typeof record[key] === 'string') meters[key] = record[key] as string;
  }
  return meters;
}

function parseStepData(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function emptyStatement(currency: string, now: Date): FinalStatementDto {
  return {
    depositHeld: centsToMoney(0),
    arrears: centsToMoney(0),
    deductions: [],
    deductionsTotal: centsToMoney(0),
    balance: centsToMoney(0),
    currency,
    computedAt: now.toISOString()
  };
}

// ---------------------------------------------------------------------------
// Lectures
// ---------------------------------------------------------------------------

const exitInclude = { steps: { orderBy: { position: 'asc' as const } } } satisfies Prisma.LeaseExitInclude;

/** Sortie et ses étapes, telles que les lit `loadLeaseExitDto` (à réutiliser dans les listes). */
export const EXIT_WITH_STEPS_INCLUDE = exitInclude;

export type StoredExit = Prisma.LeaseExitGetPayload<{ include: typeof exitInclude }>;

const leaseRowSelect = {
  id: true,
  lease_number: true,
  status: true,
  currency: true,
  relisting_available_from: true,
  primary_renter_client_id: true,
  property: { select: { id: true, title: true, internalReference: true, address: true } },
  primaryRenter: { select: { user: { select: { fullName: true, email: true } } } }
} satisfies Prisma.RentalLeaseSelect;

type LeaseRow = Prisma.RentalLeaseGetPayload<{ select: typeof leaseRowSelect }>;

async function loadLeaseRows(
  client: PrismaTransactionClient,
  tenantId: string,
  leaseIds: string[]
): Promise<Map<string, LeaseRow>> {
  const unique = [...new Set(leaseIds)];
  if (unique.length === 0) return new Map();
  const rows = await client.rentalLease.findMany({
    where: { tenant_id: tenantId, id: { in: unique } },
    select: leaseRowSelect
  });
  return new Map(rows.map(row => [row.id, row]));
}

function toLeaseRef(row: LeaseRow): LeaseRefDto {
  // Même règle que lib/finance/billing-run.ts : nom, puis e-mail, puis identifiant abrégé.
  const name =
    row.primaryRenter?.user?.fullName ||
    row.primaryRenter?.user?.email ||
    `Locataire ${row.primary_renter_client_id.slice(0, 8)}`;
  return {
    id: row.id,
    leaseNumber: row.lease_number,
    status: row.status,
    property: {
      id: row.property.id,
      title: row.property.title,
      internalReference: row.property.internalReference ?? null,
      address: row.property.address ?? null
    },
    renter: { clientId: row.primary_renter_client_id, name }
  };
}

/** Références de baux de l'agence ; un bail absent de l'agence est absent de la Map. */
export async function loadLeaseRefs(
  tenantId: string,
  leaseIds: string[],
  client: PrismaTransactionClient = prisma
): Promise<Map<string, LeaseRefDto>> {
  const rows = await loadLeaseRows(client, tenantId, leaseIds);
  return new Map([...rows].map(([id, row]) => [id, toLeaseRef(row)]));
}

/** Ce qu'une ligne lit hors de la sortie : bail, disponibilité, état des lieux de sortie, congé lié. */
export interface LeaseExitListContext {
  lease: LeaseRefDto;
  availableFrom: Date | null;
  exitInspectionId: string | null;
  noticeId: string | null;
}

/**
 * Contexte de plusieurs sorties en trois requêtes au plus (pas de N+1), indexé
 * par IDENTIFIANT DE SORTIE. Une sortie dont le bail n'est pas dans l'agence est absente.
 */
export async function loadLeaseExitListContexts(
  tenantId: string,
  exits: ReadonlyArray<{ id: string; leaseId: string }>,
  client: PrismaTransactionClient = prisma
): Promise<Map<string, LeaseExitListContext>> {
  const leaseIds = [...new Set(exits.map(exit => exit.leaseId))];
  const exitIds = exits.map(exit => exit.id);
  if (exits.length === 0) return new Map();
  const [rows, inspections, notices] = await Promise.all([
    loadLeaseRows(client, tenantId, leaseIds),
    client.leaseInspection.findMany({
      where: { tenantId, leaseId: { in: leaseIds }, type: 'EXIT' },
      select: { id: true, leaseId: true },
      orderBy: { createdAt: 'asc' }
    }),
    client.leaseNotice.findMany({
      where: { tenantId, exitId: { in: exitIds } },
      select: { id: true, exitId: true },
      orderBy: { createdAt: 'asc' }
    })
  ]);
  // Le plus récent gagne (tri croissant, la dernière écriture écrase).
  const inspectionByLease = new Map(inspections.map(item => [item.leaseId, item.id]));
  const noticeByExit = new Map(notices.map(item => [item.exitId, item.id]));
  const contexts = new Map<string, LeaseExitListContext>();
  for (const exit of exits) {
    const row = rows.get(exit.leaseId);
    if (!row) continue;
    contexts.set(exit.id, {
      lease: toLeaseRef(row),
      availableFrom: row.relisting_available_from,
      exitInspectionId: inspectionByLease.get(exit.leaseId) ?? null,
      noticeId: noticeByExit.get(exit.id) ?? null
    });
  }
  return contexts;
}

async function loadUserRefs(
  client: PrismaTransactionClient,
  userIds: Array<string | null | undefined>
): Promise<Map<string, UserRefDto>> {
  const ids = [...new Set(userIds.filter((id): id is string => Boolean(id)))];
  if (ids.length === 0) return new Map();
  const users = await client.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, fullName: true }
  });
  return new Map(users.map(user => [user.id, { id: user.id, fullName: user.fullName }]));
}

const STEP_DOCUMENT_SELECT = {
  id: true,
  origin: true,
  generated_doc_type: true,
  category: true,
  title: true,
  document_number: true,
  document_date: true,
  issued_at: true,
  mime_type: true,
  size_bytes: true,
  original_filename: true,
  file_hash: true,
  visible_to_tenant: true,
  visible_to_owner: true,
  created_at: true,
  exit_step_id: true,
  createdBy: { select: { id: true, fullName: true } }
} satisfies Prisma.RentalDocumentSelect;

async function loadStepDocuments(
  client: PrismaTransactionClient,
  tenantId: string,
  leaseId: string,
  stepIds: string[]
): Promise<Map<string, DocumentRef[]>> {
  const byStep = new Map<string, DocumentRef[]>();
  if (stepIds.length === 0) return byStep;
  const documents = await client.rentalDocument.findMany({
    where: {
      tenant_id: tenantId,
      lease_id: leaseId,
      exit_step_id: { in: stepIds },
      // Même règle que la liste des pièces : ni annulée ni remplacée.
      status: { notIn: [RentalDocumentStatus.VOID, RentalDocumentStatus.SUPERSEDED] },
      // Une pièce de contentieux demande un droit propre : jamais dans le dossier de sortie.
      legal_case_id: null
    },
    select: STEP_DOCUMENT_SELECT,
    orderBy: [{ created_at: 'asc' }, { id: 'asc' }]
  });
  for (const document of documents) {
    if (!document.exit_step_id) continue;
    const list = byStep.get(document.exit_step_id) ?? [];
    list.push(toDocumentRef(document, tenantId, leaseId));
    byStep.set(document.exit_step_id, list);
  }
  return byStep;
}

function baseFields(exit: StoredExit, context: LeaseExitListContext, userRefs: Map<string, UserRefDto>, today: Date) {
  return {
    id: exit.id,
    lease: context.lease,
    reason: exit.reason,
    status: exit.status,
    noticeId: context.noticeId,
    legalCaseId: exit.legalCaseId,
    plannedDepartureDate: dayOf(exit.plannedDepartureDate),
    availableFrom: dayOf(context.availableFrom),
    keysReturnedAt: instantOf(exit.keysReturnedAt),
    keysCount: exit.keysCount,
    meters: parseMeters(exit.meters),
    tenantNewAddress: exit.tenantNewAddress,
    depositRefundDeadline: dayOf(exit.depositRefundDeadline),
    depositRefundDaysLeft: depositRefundDaysLeft(exit.depositRefundDeadline, today),
    finalStatement: parseStoredStatement(exit.finalStatement),
    finalStatementLockedAt: instantOf(exit.finalStatementLockedAt),
    exitInspectionId: context.exitInspectionId,
    openedAt: exit.openedAt.toISOString(),
    openedBy: exit.openedByUserId ? (userRefs.get(exit.openedByUserId) ?? null) : null,
    completedAt: instantOf(exit.completedAt),
    canceledAt: instantOf(exit.canceledAt),
    cancelReason: exit.cancelReason
  };
}

function stepBase(step: StoredExit['steps'][number], userRefs: Map<string, UserRefDto>) {
  return {
    id: step.id,
    code: step.code,
    position: step.position,
    status: step.status,
    doneAt: instantOf(step.doneAt),
    doneBy: step.doneByUserId ? (userRefs.get(step.doneByUserId) ?? null) : null,
    note: step.note,
    data: parseStepData(step.data)
  };
}

/**
 * Ligne de la liste `GET R/exits` : sans `steps[].documents` ni
 * `provisionalStatement`. `exit` vient d'une requête avec `EXIT_WITH_STEPS_INCLUDE`,
 * `context` de `loadLeaseExitListContexts`, `userRefs` des auteurs (ouverture, étapes).
 */
export function toLeaseExitListRow(
  exit: StoredExit,
  context: LeaseExitListContext,
  userRefs: Map<string, UserRefDto> = new Map(),
  today: Date = new Date()
): LeaseExitListRowDto {
  return {
    ...baseFields(exit, context, userRefs, today),
    steps: exit.steps.map(step => stepBase(step, userRefs))
  };
}

/** Auteurs (ouverture et étapes) d'un lot de sorties, pour `toLeaseExitListRow`. */
export async function loadExitUserRefs(
  exits: StoredExit[],
  client: PrismaTransactionClient = prisma
): Promise<Map<string, UserRefDto>> {
  return loadUserRefs(
    client,
    exits.flatMap(exit => [exit.openedByUserId, ...exit.steps.map(step => step.doneByUserId)])
  );
}

/**
 * Dossier complet d'une sortie de l'agence. `client` : client Prisma global ou
 * client de transaction. `NotFoundError` si la sortie n'existe pas dans l'agence
 * (même erreur pour une sortie d'une autre agence).
 *
 * `noticeId` : `LeaseExit` n'a pas de colonne congé ; le lien est porté par
 * `LeaseNotice.exitId` et lu ici.
 */
export async function loadLeaseExitDto(
  client: PrismaTransactionClient,
  tenantId: string,
  exitId: string,
  opts: LoadLeaseExitDtoOptions = {}
): Promise<LeaseExitDto> {
  const includeDocuments = opts.includeDocuments ?? true;
  const includeProvisional = opts.includeProvisional ?? true;
  const now = opts.now ?? new Date();

  const exit = await client.leaseExit.findFirst({
    where: { id: exitId, tenantId },
    include: exitInclude
  });
  if (!exit) throw new NotFoundError('Sortie introuvable.');

  const [contexts, userRefs, documentsByStep] = await Promise.all([
    loadLeaseExitListContexts(tenantId, [exit], client),
    loadUserRefs(client, [exit.openedByUserId, ...exit.steps.map(step => step.doneByUserId)]),
    includeDocuments
      ? loadStepDocuments(
          client,
          tenantId,
          exit.leaseId,
          exit.steps.map(step => step.id)
        )
      : Promise.resolve(new Map<string, DocumentRef[]>())
  ]);

  const context = contexts.get(exit.id);
  if (!context) throw new NotFoundError('Bail introuvable.');

  const finalStatement = parseStoredStatement(exit.finalStatement);
  let provisionalStatement: FinalStatementDto;
  if (includeProvisional) {
    provisionalStatement = await computeProvisionalStatement(tenantId, exit.leaseId, now);
  } else {
    const currency = await client.rentalLease.findFirst({
      where: { id: exit.leaseId, tenant_id: tenantId },
      select: { currency: true }
    });
    provisionalStatement = finalStatement ?? emptyStatement(currency?.currency ?? 'FCFA', now);
  }

  return {
    ...baseFields(exit, context, userRefs, now),
    provisionalStatement,
    steps: exit.steps.map(step => ({
      ...stepBase(step, userRefs),
      documents: documentsByStep.get(step.id) ?? []
    }))
  };
}
