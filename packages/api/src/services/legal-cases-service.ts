/**
 * Dossiers de contentieux (spec 053, lot 3, contracts.md §4).
 *
 * Un dossier suit la trame du référentiel (`lib/lease-endings/procedure-reference.ts`)
 * figée à son ouverture. Ce service n'écrit AUCUNE écriture comptable (H8 : les frais de
 * procédure sont suivis, jamais facturés ni passés en trésorerie) et ne propose jamais de
 * coupure, de changement de serrure ou de retrait de biens : l'expulsion est une décision
 * de justice exécutée par un commissaire de justice.
 *
 * Isolation : `tenantId` dans chaque `where` ; un dossier d'une autre agence lève la même
 * `NotFoundError` qu'un dossier inexistant ; `select` explicite sur `User`.
 */
import { Prisma } from '@prisma/client';
import type {
  LeaseCaseStepStatus,
  LegalCaseOutcome,
  LegalCasePhase,
  LegalCaseReason,
  LegalCaseTrack,
  LegalPartnerKind
} from '@prisma/client';
import { prisma } from '../utils/database';
import type { PrismaTransactionClient } from '../utils/database';
import { AppError, BadRequestError, ConflictError, NotFoundError } from '../middleware/error-middleware';
import { assertBelongsToTenant } from '../utils/tenant-ownership';
import { AuditActionKey } from '../types/audit-types';
import { recordAuditEvent } from './audit-service';
import { t } from '../i18n';
import { assertLeaseWritable } from '../lib/lease-endings/lease-guards';
import { openLeaseExitTx } from '../lib/lease-endings/exit-open';
import { getLeaseEndingSettings } from '../lib/lease-endings/settings';
import { DOCUMENT_REF_SELECT, toDocumentRef } from '../lib/lease-endings/attachments';
import type { DocumentRef } from '../lib/lease-endings/attachments';
import { CURRENT_PROCEDURE_VERSION, getStepDefinition, stepsOf } from '../lib/lease-endings/procedure-reference';
import type { ProcedureStepDefinition } from '../lib/lease-endings/procedure-reference';
import { assertStepData, computeStepDueDate, nextDeadlineOf, parseDay } from '../lib/lease-endings/legal-deadlines';
import type { LegalCaseFacts } from '../lib/lease-endings/legal-deadlines';
import { computeLegalClaim } from '../lib/lease-endings/legal/claim';
import type { ClaimBreakdownView } from '../lib/lease-endings/legal/claim';
import { allocateCaseReference } from '../lib/lease-endings/legal/case-reference';
import { loadPaymentPlansForCase } from './payment-plans-service';
import type { PaymentPlanView } from './payment-plans-service';
import type {
  CloseLegalCaseInput,
  CreateHearingInput,
  LegalCostInput,
  ListLegalCasesQuery,
  OpenLegalCaseInput,
  OwnerConsentInput,
  UpdateHearingInput,
  UpdateLegalCaseInput,
  UpdateLegalStepInput
} from '../lib/lease-endings/legal/legal-schemas';

// ---------------------------------------------------------------------------
// Types publics (contracts.md §0 et §4)
// ---------------------------------------------------------------------------

export interface LegalActor {
  userId: string;
}

export interface Pagination {
  page: number;
  limit: number;
}

export interface PaginationView {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface UserRef {
  id: string;
  fullName: string | null;
}

export interface LeaseRef {
  id: string;
  leaseNumber: string;
  status: string;
  property: { id: string; title: string; internalReference: string | null; address: string | null };
  renter: { clientId: string; name: string };
}

export type ConsentStatus = 'NOT_REQUIRED' | 'PENDING' | 'GRANTED' | 'REFUSED';

export interface LegalCaseSummary {
  id: string;
  reference: string;
  lease: LeaseRef;
  reason: LegalCaseReason;
  track: LegalCaseTrack;
  status: 'OPEN' | 'CLOSED';
  phase: LegalCasePhase;
  currentStepCode: string | null;
  currentStepLabel: string | null;
  nextDeadline: string | null;
  outcome: LegalCaseOutcome | null;
  claimAtOpening: string;
  currentClaim: string;
  costsTotal: string;
  currency: string;
  ownerConsentStatus: ConsentStatus;
  bailiff: { id: string; name: string } | null;
  lawyer: { id: string; name: string } | null;
  openedAt: string;
  closedAt: string | null;
}

export interface LegalCaseDetail extends LegalCaseSummary {
  procedureVersion: string;
  claimBreakdownAtOpening: ClaimBreakdownView;
  currentClaimBreakdown: ClaimBreakdownView;
  sourceInstallmentId: string | null;
  ownerConsent: {
    status: ConsentStatus;
    at: string | null;
    via: 'AGENCY' | 'OWNER_PORTAL' | null;
    documentId: string | null;
    note: string | null;
  };
  provision: {
    requestedAmount: string | null;
    requestedAt: string | null;
    receivedAmount: string | null;
    receivedAt: string | null;
  };
  court: string | null;
  docketNumber: string | null;
  steps: Array<{
    id: string;
    code: string;
    label: string;
    phase: LegalCasePhase;
    position: number;
    optional: boolean;
    status: LeaseCaseStepStatus;
    dueDate: string | null;
    doneAt: string | null;
    doneBy: UserRef | null;
    note: string | null;
    data: Record<string, unknown> | null;
    legalRef: string | null;
    suggestedDocTypes: string[];
    documents: DocumentRef[];
  }>;
  hearings: Array<{
    id: string;
    scheduledAt: string;
    court: string | null;
    chamber: string | null;
    purpose: string | null;
    result: 'PENDING' | 'POSTPONED' | 'DECIDED' | 'STRUCK_OFF';
    resultNote: string | null;
    postponedFromId: string | null;
  }>;
  costs: Array<{
    id: string;
    nature: string;
    label: string;
    amount: string;
    currency: string;
    incurredOn: string;
    advancedBy: 'AGENCY' | 'OWNER';
    recoverableFromTenant: boolean;
    recoveredAmount: string;
    receiptDocumentId: string | null;
  }>;
  costsTotals: { engaged: string; recoverable: string; recovered: string };
  paymentPlans: PaymentPlanView[];
  exitId: string | null;
  noViolenceNotice: true;
  closingNote: string | null;
}

export interface JournalEntryView {
  id: string;
  occurredAt: string;
  kind: string;
  label: string;
  data: Record<string, unknown> | null;
  user: UserRef | null;
}

// ---------------------------------------------------------------------------
// Aides : formats
// ---------------------------------------------------------------------------

const money = (value: Prisma.Decimal.Value | null | undefined): string => new Prisma.Decimal(value ?? 0).toFixed(2);
const moneyOrNull = (value: Prisma.Decimal.Value | null | undefined): string | null =>
  value === null || value === undefined ? null : money(value);
const dayString = (value: Date | null | undefined): string | null => (value ? value.toISOString().slice(0, 10) : null);
const instant = (value: Date | null | undefined): string | null => (value ? value.toISOString() : null);

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function toDay(value: string | null | undefined): Date | null {
  return value ? parseDay(value) : null;
}

async function mapInChunks<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  }
  return out;
}

const notFound = () => new NotFoundError('Dossier contentieux introuvable.');

// ---------------------------------------------------------------------------
// Lectures communes
// ---------------------------------------------------------------------------

const CASE_SELECT = {
  id: true,
  leaseId: true,
  reference: true,
  reason: true,
  track: true,
  procedureVersion: true,
  status: true,
  phase: true,
  currentStepCode: true,
  nextDeadline: true,
  outcome: true,
  sourceInstallmentId: true,
  claimAtOpening: true,
  claimBreakdownAtOpening: true,
  ownerConsentStatus: true,
  ownerConsentAt: true,
  ownerConsentVia: true,
  ownerConsentDocumentId: true,
  ownerConsentNote: true,
  provisionRequestedAmount: true,
  provisionRequestedAt: true,
  provisionReceivedAmount: true,
  provisionReceivedAt: true,
  court: true,
  docketNumber: true,
  openedAt: true,
  closedAt: true,
  closingNote: true,
  bailiff: { select: { id: true, name: true } },
  lawyer: { select: { id: true, name: true } },
  lease: {
    select: {
      id: true,
      lease_number: true,
      status: true,
      currency: true,
      property: { select: { id: true, title: true, internalReference: true, address: true } },
      primaryRenter: { select: { id: true, user: { select: { fullName: true, email: true } } } }
    }
  }
} satisfies Prisma.LegalCaseSelect;

type CaseRow = Prisma.LegalCaseGetPayload<{ select: typeof CASE_SELECT }>;

const STEP_DOCUMENT_SELECT = {
  ...DOCUMENT_REF_SELECT,
  legal_case_step_id: true
} satisfies Prisma.RentalDocumentSelect;

async function findCaseRow(client: PrismaTransactionClient, tenantId: string, caseId: string): Promise<CaseRow> {
  const row = await client.legalCase.findFirst({ where: { id: caseId, tenantId }, select: CASE_SELECT });
  if (!row) throw notFound();
  return row;
}

function toLeaseRef(lease: CaseRow['lease']): LeaseRef {
  const user = lease.primaryRenter?.user;
  return {
    id: lease.id,
    leaseNumber: lease.lease_number,
    status: lease.status,
    property: {
      id: lease.property.id,
      title: lease.property.title,
      internalReference: lease.property.internalReference ?? null,
      address: lease.property.address ?? null
    },
    renter: { clientId: lease.primaryRenter?.id ?? '', name: user?.fullName || user?.email || '' }
  };
}

function stepDefOf(
  row: Pick<CaseRow, 'procedureVersion' | 'track'>,
  code: string
): ProcedureStepDefinition | undefined {
  try {
    return getStepDefinition(row.procedureVersion, row.track, code);
  } catch {
    // Version de référentiel disparue : l'étape s'affiche par son code.
    return undefined;
  }
}

function toSummary(row: CaseRow, claim: ClaimBreakdownView, costsTotal: string): LegalCaseSummary {
  const currentDef = row.currentStepCode ? stepDefOf(row, row.currentStepCode) : undefined;
  return {
    id: row.id,
    reference: row.reference,
    lease: toLeaseRef(row.lease),
    reason: row.reason,
    track: row.track,
    status: row.status,
    phase: row.phase,
    currentStepCode: row.currentStepCode,
    currentStepLabel: row.currentStepCode ? (currentDef ? t(currentDef.label) : row.currentStepCode) : null,
    nextDeadline: dayString(row.nextDeadline),
    outcome: row.outcome,
    claimAtOpening: money(row.claimAtOpening),
    currentClaim: claim.total,
    costsTotal,
    currency: row.lease.currency,
    ownerConsentStatus: row.ownerConsentStatus,
    bailiff: row.bailiff ? { id: row.bailiff.id, name: row.bailiff.name } : null,
    lawyer: row.lawyer ? { id: row.lawyer.id, name: row.lawyer.name } : null,
    openedAt: row.openedAt.toISOString(),
    closedAt: instant(row.closedAt)
  };
}

async function loadUserRefs(client: PrismaTransactionClient, ids: Array<string | null | undefined>) {
  const unique = Array.from(new Set(ids.filter((id): id is string => Boolean(id))));
  const map = new Map<string, UserRef>();
  if (unique.length === 0) return map;
  const users = await client.user.findMany({
    where: { id: { in: unique } },
    select: { id: true, fullName: true }
  });
  for (const u of users) map.set(u.id, { id: u.id, fullName: u.fullName ?? null });
  return map;
}

function sumDecimals(values: Prisma.Decimal.Value[]): Prisma.Decimal {
  return values.reduce<Prisma.Decimal>((acc, v) => acc.plus(new Prisma.Decimal(v)), new Prisma.Decimal(0));
}

function breakdownAtOpening(row: CaseRow): ClaimBreakdownView {
  const raw = asRecord(row.claimBreakdownAtOpening) ?? {};
  const pick = (key: string) => money(raw[key] as Prisma.Decimal.Value | undefined);
  return {
    rent: pick('rent'),
    charges: pick('charges'),
    penalties: pick('penalties'),
    occupancyIndemnities: pick('occupancyIndemnities'),
    costs: pick('costs'),
    total: raw.total !== undefined ? pick('total') : money(row.claimAtOpening)
  };
}

/** Détail complet d'un dossier, relu dans l'agence (jamais d'objet d'une autre agence). */
async function loadDetail(client: PrismaTransactionClient, tenantId: string, caseId: string): Promise<LegalCaseDetail> {
  const row = await findCaseRow(client, tenantId, caseId);

  const [steps, hearings, costs, stepDocuments, exit, paymentPlans, currentBreakdown] = await Promise.all([
    client.legalCaseStep.findMany({ where: { tenantId, legalCaseId: caseId }, orderBy: { position: 'asc' } }),
    client.legalCaseHearing.findMany({ where: { tenantId, legalCaseId: caseId }, orderBy: { scheduledAt: 'asc' } }),
    client.legalCaseCost.findMany({
      where: { tenantId, legalCaseId: caseId },
      orderBy: [{ incurredOn: 'asc' }, { createdAt: 'asc' }]
    }),
    client.rentalDocument.findMany({
      where: { tenant_id: tenantId, legal_case_id: caseId, legal_case_step_id: { not: null } },
      select: STEP_DOCUMENT_SELECT,
      orderBy: { created_at: 'asc' }
    }),
    client.leaseExit.findFirst({
      where: { tenantId, legalCaseId: caseId },
      orderBy: { openedAt: 'desc' },
      select: { id: true }
    }),
    loadPaymentPlansForCase(client, tenantId, caseId),
    computeLegalClaim(client, tenantId, row.leaseId, { legalCaseId: caseId })
  ]);

  const users = await loadUserRefs(
    client,
    steps.map(s => s.doneByUserId)
  );

  const documentsByStep = new Map<string, DocumentRef[]>();
  for (const doc of stepDocuments) {
    if (!doc.legal_case_step_id) continue;
    const list = documentsByStep.get(doc.legal_case_step_id) ?? [];
    list.push(toDocumentRef(doc, tenantId, row.leaseId));
    documentsByStep.set(doc.legal_case_step_id, list);
  }

  const engaged = sumDecimals(costs.map(c => c.amount));
  const summary = toSummary(row, currentBreakdown, money(engaged));

  return {
    ...summary,
    procedureVersion: row.procedureVersion,
    claimBreakdownAtOpening: breakdownAtOpening(row),
    currentClaimBreakdown: currentBreakdown,
    sourceInstallmentId: row.sourceInstallmentId,
    ownerConsent: {
      status: row.ownerConsentStatus,
      at: instant(row.ownerConsentAt),
      via: row.ownerConsentVia,
      documentId: row.ownerConsentDocumentId,
      note: row.ownerConsentNote
    },
    provision: {
      requestedAmount: moneyOrNull(row.provisionRequestedAmount),
      requestedAt: dayString(row.provisionRequestedAt),
      receivedAmount: moneyOrNull(row.provisionReceivedAmount),
      receivedAt: dayString(row.provisionReceivedAt)
    },
    court: row.court,
    docketNumber: row.docketNumber,
    steps: steps.map(step => {
      const def = stepDefOf(row, step.code);
      return {
        id: step.id,
        code: step.code,
        label: def ? t(def.label) : step.code,
        phase: step.phase,
        position: step.position,
        optional: def?.optional ?? false,
        status: step.status,
        dueDate: dayString(step.dueDate),
        doneAt: instant(step.doneAt),
        doneBy: step.doneByUserId ? (users.get(step.doneByUserId) ?? { id: step.doneByUserId, fullName: null }) : null,
        note: step.note,
        data: asRecord(step.data),
        legalRef: def ? t(def.legalRef) : null,
        suggestedDocTypes: def ? [...def.documents] : [],
        documents: documentsByStep.get(step.id) ?? []
      };
    }),
    hearings: hearings.map(h => ({
      id: h.id,
      scheduledAt: h.scheduledAt.toISOString(),
      court: h.court,
      chamber: h.chamber,
      purpose: h.purpose,
      result: h.result,
      resultNote: h.resultNote,
      postponedFromId: h.postponedFromId
    })),
    costs: costs.map(c => ({
      id: c.id,
      nature: c.nature,
      label: c.label,
      amount: money(c.amount),
      currency: c.currency,
      incurredOn: dayString(c.incurredOn) ?? '',
      advancedBy: c.advancedBy,
      recoverableFromTenant: c.recoverableFromTenant,
      recoveredAmount: money(c.recoveredAmount),
      receiptDocumentId: c.receiptDocumentId
    })),
    costsTotals: {
      engaged: money(engaged),
      recoverable: money(sumDecimals(costs.filter(c => c.recoverableFromTenant).map(c => c.amount))),
      recovered: money(sumDecimals(costs.map(c => c.recoveredAmount)))
    },
    paymentPlans,
    exitId: exit?.id ?? null,
    noViolenceNotice: true,
    closingNote: row.closingNote
  };
}

// ---------------------------------------------------------------------------
// Aides : écriture
// ---------------------------------------------------------------------------

interface WritableCase {
  id: string;
  leaseId: string;
  reason: LegalCaseReason;
  track: LegalCaseTrack;
  procedureVersion: string;
  status: 'OPEN' | 'CLOSED';
  ownerConsentStatus: ConsentStatus;
  phase?: LegalCasePhase;
  court: string | null;
  bailiffPartnerId: string | null;
  lawyerPartnerId: string | null;
}

/** Relit le dossier dans l'agence ; refuse un bail clos (409 LEASE_CLOSED) ou un dossier clos (409). */
async function loadWritableCase(tx: PrismaTransactionClient, tenantId: string, caseId: string): Promise<WritableCase> {
  const found = await tx.legalCase.findFirst({
    where: { id: caseId, tenantId },
    select: {
      id: true,
      leaseId: true,
      reason: true,
      track: true,
      procedureVersion: true,
      status: true,
      ownerConsentStatus: true,
      phase: true,
      court: true,
      bailiffPartnerId: true,
      lawyerPartnerId: true
    }
  });
  if (!found) throw notFound();
  await assertLeaseWritable(tx, tenantId, found.leaseId);
  if (found.status !== 'OPEN') {
    throw new ConflictError('Ce dossier est clos : il est en lecture seule.');
  }
  return found;
}

async function writeJournal(
  tx: PrismaTransactionClient,
  tenantId: string,
  caseId: string,
  kind: string,
  userId: string,
  data?: Record<string, unknown>
): Promise<void> {
  await tx.legalCaseJournalEntry.create({
    data: {
      tenantId,
      legalCaseId: caseId,
      kind,
      userId,
      data: data ? (data as Prisma.InputJsonValue) : Prisma.DbNull
    }
  });
}

/**
 * Événement d'audit d'un dossier, dans la transaction de l'écriture. Charge utile : identifiants,
 * énumérations, dates AAAA-MM-JJ, nombres ; jamais de texte libre (note, motif, clôture, juridiction).
 */
function auditCase(
  tx: PrismaTransactionClient,
  tenantId: string,
  actor: LegalActor,
  actionKey: AuditActionKey,
  caseId: string,
  payload: Record<string, unknown>
): Promise<void> {
  return recordAuditEvent(tx, {
    actorUserId: actor.userId,
    tenantId,
    actionKey,
    entityType: 'LEGAL_CASE',
    entityId: caseId,
    payload: { caseId, ...payload }
  });
}

/** Recalcule `phase`, `currentStepCode` et `nextDeadline` d'un dossier OPEN ; renvoie la phase retenue. */
async function refreshProgress(tx: PrismaTransactionClient, tenantId: string, caseId: string): Promise<LegalCasePhase> {
  const [steps, hearings] = await Promise.all([
    tx.legalCaseStep.findMany({ where: { tenantId, legalCaseId: caseId } }),
    tx.legalCaseHearing.findMany({ where: { tenantId, legalCaseId: caseId } })
  ]);
  const ordered = [...steps].sort((a, b) => a.position - b.position);
  const current = ordered.find(s => s.status === 'TODO' || s.status === 'IN_PROGRESS');
  const nextDeadline = nextDeadlineOf({
    status: 'OPEN',
    steps: steps.map(s => ({ status: s.status, dueDate: s.dueDate })),
    hearings: hearings.map(h => ({ scheduledAt: h.scheduledAt, result: h.result }))
  });
  const phase: LegalCasePhase = current ? current.phase : 'CLOSING';
  await tx.legalCase.update({
    where: { id: caseId, tenantId },
    data: {
      phase,
      currentStepCode: current ? current.code : null,
      nextDeadline
    }
  });
  return phase;
}

/** Intervenant de l'agence, actif, du bon type : sinon 404 (comme un intervenant inexistant). */
async function assertPartner(
  tx: PrismaTransactionClient,
  tenantId: string,
  partnerId: string | null | undefined,
  kind: LegalPartnerKind,
  currentPartnerId?: string | null
): Promise<void> {
  if (!partnerId) return;
  // Intervenant déjà porté par le dossier : non revalidé (même désactivé depuis).
  if (currentPartnerId && partnerId === currentPartnerId) return;
  const found = await tx.legalPartner.findFirst({
    where: { id: partnerId, tenantId, kind, isActive: true },
    select: { id: true }
  });
  if (!found) throw new NotFoundError('Intervenant introuvable.');
}

/** Pièce déposée du MÊME dossier (et de la même agence), éventuellement d'une catégorie donnée. */
async function assertCaseDocument(
  tx: PrismaTransactionClient,
  tenantId: string,
  caseId: string,
  documentId: string | null | undefined,
  category?: 'OWNER_CONSENT'
): Promise<void> {
  if (!documentId) return;
  const found = await tx.rentalDocument.findFirst({
    where: { id: documentId, tenant_id: tenantId, legal_case_id: caseId, ...(category ? { category } : {}) },
    select: { id: true }
  });
  if (!found) throw new NotFoundError('Pièce introuvable.');
}

const consentRequiredError = () =>
  new AppError(
    "L'accord du propriétaire est requis avant de passer à la phase judiciaire.",
    409,
    'LEGAL_CONSENT_REQUIRED'
  );

// ---------------------------------------------------------------------------
// Liste
// ---------------------------------------------------------------------------

/** Mots de recherche ; « déguerpissement » (sous-titre de l'écran) ne filtre rien. */
function searchWords(search: string | undefined): string[] {
  if (!search) return [];
  return search
    .split(/\s+/)
    .map(w => w.trim())
    .filter(Boolean)
    .filter(w => w.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase() !== 'deguerpissement');
}

function buildListWhere(tenantId: string, query: ListLegalCasesQuery): Prisma.LegalCaseWhereInput {
  const and: Prisma.LegalCaseWhereInput[] = [];
  const leaseFilter: Prisma.RentalLeaseWhereInput = {};
  if (query.propertyId) leaseFilter.property_id = query.propertyId;
  if (query.ownerClientId) leaseFilter.owner_client_id = query.ownerClientId;
  if (Object.keys(leaseFilter).length > 0) and.push({ lease: leaseFilter });
  if (query.partnerId) {
    and.push({ OR: [{ bailiffPartnerId: query.partnerId }, { lawyerPartnerId: query.partnerId }] });
  }
  for (const word of searchWords(query.search)) {
    const contains = { contains: word, mode: 'insensitive' as const };
    and.push({
      OR: [
        { reference: contains },
        { lease: { lease_number: contains } },
        { lease: { property: { title: contains } } },
        { lease: { property: { internalReference: contains } } },
        { lease: { primaryRenter: { user: { fullName: contains } } } }
      ]
    });
  }
  return {
    tenantId,
    status: { in: query.status ?? ['OPEN'] },
    ...(query.phase ? { phase: { in: query.phase } } : {}),
    ...(query.reason ? { reason: { in: query.reason } } : {}),
    ...(query.leaseId ? { leaseId: query.leaseId } : {}),
    ...(and.length > 0 ? { AND: and } : {})
  };
}

export async function listLegalCases(
  tenantId: string,
  query: ListLegalCasesQuery,
  p: Pagination
): Promise<{
  items: LegalCaseSummary[];
  pagination: PaginationView;
  totals: { openCases: number; claimInLitigation: string };
}> {
  const where = buildListWhere(tenantId, query);
  const sort = query.sort ?? 'nextDeadline';
  const order = query.order ?? 'asc';
  const sortByClaim = sort === 'currentClaim';

  let orderBy: Prisma.LegalCaseOrderByWithRelationInput[];
  if (sort === 'openedAt') orderBy = [{ openedAt: order }, { reference: 'asc' }];
  else if (sort === 'reference') orderBy = [{ reference: order }];
  else orderBy = [{ nextDeadline: { sort: order, nulls: 'last' } }, { reference: 'asc' }];

  // Tri par créance courante : valeur calculée, donc tri en mémoire sur tous les dossiers filtrés.
  const [total, rows] = await Promise.all([
    prisma.legalCase.count({ where }),
    prisma.legalCase.findMany({
      where,
      select: CASE_SELECT,
      orderBy,
      ...(sortByClaim ? {} : { skip: (p.page - 1) * p.limit, take: p.limit })
    })
  ]);

  const claims = await mapInChunks(rows, 10, r =>
    computeLegalClaim(prisma, tenantId, r.leaseId, { legalCaseId: r.id })
  );
  let entries = rows.map((row, index) => ({ row, claim: claims[index] }));
  if (sortByClaim) {
    const sign = order === 'desc' ? -1 : 1;
    entries.sort((a, b) => sign * new Prisma.Decimal(a.claim.total).comparedTo(b.claim.total));
    entries = entries.slice((p.page - 1) * p.limit, p.page * p.limit);
  }

  const costSums = entries.length
    ? await prisma.legalCaseCost.groupBy({
        by: ['legalCaseId'],
        where: { tenantId, legalCaseId: { in: entries.map(e => e.row.id) } },
        _sum: { amount: true }
      })
    : [];
  const costsByCase = new Map(costSums.map(c => [c.legalCaseId, money(c._sum.amount)]));

  const items = entries.map(({ row, claim }) => toSummary(row, claim, costsByCase.get(row.id) ?? money(0)));

  // Totaux de l'en-tête : tous les dossiers OPEN de l'agence (hors filtres de la liste).
  // Choix : somme des créances COURANTES (une requête de créance par dossier ouvert, par lots de 10).
  const openCases = await prisma.legalCase.findMany({
    where: { tenantId, status: 'OPEN' },
    select: { id: true, leaseId: true }
  });
  const openClaims = await mapInChunks(openCases, 10, c =>
    computeLegalClaim(prisma, tenantId, c.leaseId, { legalCaseId: c.id })
  );

  return {
    items,
    pagination: { page: p.page, limit: p.limit, total, totalPages: Math.ceil(total / p.limit) },
    totals: {
      openCases: openCases.length,
      claimInLitigation: money(sumDecimals(openClaims.map(c => c.total)))
    }
  };
}

// ---------------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------------

export async function getLegalCase(tenantId: string, caseId: string): Promise<LegalCaseDetail> {
  return loadDetail(prisma, tenantId, caseId);
}

// ---------------------------------------------------------------------------
// Ouverture
// ---------------------------------------------------------------------------

export async function openLegalCase(
  tenantId: string,
  leaseId: string,
  input: OpenLegalCaseInput,
  actor: LegalActor
): Promise<LegalCaseDetail> {
  const caseId = await prisma.$transaction(async tx => {
    await assertLeaseWritable(tx, tenantId, leaseId);
    const lease = await tx.rentalLease.findFirst({
      where: { id: leaseId, tenant_id: tenantId },
      select: { id: true, owner_client_id: true, lease_type: true }
    });
    if (!lease) throw new NotFoundError('Bail introuvable.');

    if (input.sourceInstallmentId) {
      await assertBelongsToTenant(tx, 'rentalInstallment', input.sourceInstallmentId, tenantId, {
        tenantField: 'tenant_id',
        message: 'Échéance introuvable.'
      });
      const sameLease = await tx.rentalInstallment.findFirst({
        where: { id: input.sourceInstallmentId, tenant_id: tenantId, lease_id: leaseId },
        select: { id: true }
      });
      if (!sameLease) throw new NotFoundError('Échéance introuvable.');
    }
    await assertPartner(tx, tenantId, input.bailiffPartnerId, 'BAILIFF');
    await assertPartner(tx, tenantId, input.lawyerPartnerId, 'LAWYER');

    // Le verrou de l'agence pris par l'allocation sérialise aussi le contrôle de doublon qui suit.
    const reference = await allocateCaseReference(tx, tenantId);
    const duplicate = await tx.legalCase.findFirst({
      where: { tenantId, leaseId, reason: input.reason, status: 'OPEN' },
      select: { id: true }
    });
    if (duplicate) {
      throw new AppError('Un dossier contentieux est déjà ouvert pour ce bail et ce motif.', 409, 'LEGAL_CASE_OPEN');
    }

    // Piste : abandon > bail professionnel > habitation (le type « Autre » suit l'habitation, option prudente).
    const track: LegalCaseTrack =
      input.track ??
      (input.reason === 'ABANDONMENT'
        ? 'ABANDONMENT'
        : lease.lease_type === 'PROFESSIONAL'
          ? 'PROFESSIONAL'
          : 'HABITATION');

    const claim = await computeLegalClaim(tx, tenantId, leaseId);
    const definitions = stepsOf(CURRENT_PROCEDURE_VERSION, track);

    const created = await tx.legalCase.create({
      data: {
        tenantId,
        leaseId,
        reference,
        reason: input.reason,
        track,
        procedureVersion: CURRENT_PROCEDURE_VERSION,
        sourceInstallmentId: input.sourceInstallmentId ?? null,
        claimAtOpening: claim.total,
        claimBreakdownAtOpening: claim as unknown as Prisma.InputJsonValue,
        bailiffPartnerId: input.bailiffPartnerId ?? null,
        lawyerPartnerId: input.lawyerPartnerId ?? null,
        ownerConsentStatus: lease.owner_client_id ? 'PENDING' : 'NOT_REQUIRED',
        openedByUserId: actor.userId,
        steps: {
          create: definitions.map(def => ({
            tenantId,
            code: def.code,
            phase: def.phase,
            position: def.position,
            status: 'TODO' as const
          }))
        }
      },
      select: { id: true }
    });

    await writeJournal(tx, tenantId, created.id, 'CASE_OPENED', actor.userId, {
      reason: input.reason,
      track,
      procedureVersion: CURRENT_PROCEDURE_VERSION,
      claimAtOpening: claim.total,
      note: input.note ?? null
    });
    const phase = await refreshProgress(tx, tenantId, created.id);
    await auditCase(tx, tenantId, actor, AuditActionKey.LEGAL_CASE_OPENED, created.id, {
      leaseId,
      reason: input.reason,
      track,
      procedureVersion: CURRENT_PROCEDURE_VERSION,
      phase,
      claimAtOpening: claim.total,
      sourceInstallmentId: input.sourceInstallmentId ?? null,
      ownerConsentStatus: lease.owner_client_id ? 'PENDING' : 'NOT_REQUIRED'
    });
    return created.id;
  });

  return loadDetail(prisma, tenantId, caseId);
}

// ---------------------------------------------------------------------------
// Modification du dossier
// ---------------------------------------------------------------------------

export async function updateLegalCase(
  tenantId: string,
  caseId: string,
  input: UpdateLegalCaseInput,
  actor: LegalActor
): Promise<LegalCaseDetail> {
  await prisma.$transaction(async tx => {
    const current = await loadWritableCase(tx, tenantId, caseId);

    if (input.bailiffPartnerId !== undefined) {
      await assertPartner(tx, tenantId, input.bailiffPartnerId, 'BAILIFF', current.bailiffPartnerId);
    }
    if (input.lawyerPartnerId !== undefined) {
      await assertPartner(tx, tenantId, input.lawyerPartnerId, 'LAWYER', current.lawyerPartnerId);
    }

    const data: Prisma.LegalCaseUncheckedUpdateInput = {};
    if (input.bailiffPartnerId !== undefined) data.bailiffPartnerId = input.bailiffPartnerId;
    if (input.lawyerPartnerId !== undefined) data.lawyerPartnerId = input.lawyerPartnerId;
    if (input.court !== undefined) data.court = input.court;
    if (input.docketNumber !== undefined) data.docketNumber = input.docketNumber;
    if (input.provisionRequestedAmount !== undefined) data.provisionRequestedAmount = input.provisionRequestedAmount;
    if (input.provisionRequestedAt !== undefined) data.provisionRequestedAt = toDay(input.provisionRequestedAt);
    if (input.provisionReceivedAmount !== undefined) data.provisionReceivedAmount = input.provisionReceivedAmount;
    if (input.provisionReceivedAt !== undefined) data.provisionReceivedAt = toDay(input.provisionReceivedAt);

    const fields = Object.keys(data);
    if (fields.length === 0) return;

    await tx.legalCase.update({ where: { id: caseId, tenantId }, data });
    await writeJournal(tx, tenantId, caseId, 'CASE_UPDATED', actor.userId, { fields });
  });
  return loadDetail(prisma, tenantId, caseId);
}

// ---------------------------------------------------------------------------
// Étapes
// ---------------------------------------------------------------------------

export async function updateLegalCaseStep(
  tenantId: string,
  caseId: string,
  stepCode: string,
  input: UpdateLegalStepInput,
  actor: LegalActor
): Promise<LegalCaseDetail> {
  // Réglage d'agence lu avant la transaction (lecture seule, utile aux seuls délais paramétrables).
  const settings = await getLeaseEndingSettings(tenantId);

  await prisma.$transaction(async tx => {
    const legalCase = await loadWritableCase(tx, tenantId, caseId);
    const phaseBefore = legalCase.phase;

    const steps = await tx.legalCaseStep.findMany({ where: { tenantId, legalCaseId: caseId } });
    const step = steps.find(s => s.code === stepCode);
    const def = step ? stepDefOf(legalCase, stepCode) : undefined;
    if (!step || !def) throw new NotFoundError('Étape introuvable.');

    if (input.status === 'NOT_APPLICABLE' && !def.optional) {
      throw new BadRequestError("Cette étape n'est pas facultative : elle ne peut pas être déclarée sans objet.");
    }

    // H7 : pas de passage judiciaire (ni exécution) sans accord du propriétaire.
    const starting = input.status === 'IN_PROGRESS' || input.status === 'DONE';
    const needsConsent = def.requiresOwnerConsent || def.phase === 'JUDICIAL' || def.phase === 'ENFORCEMENT';
    if (
      starting &&
      needsConsent &&
      (legalCase.ownerConsentStatus === 'PENDING' || legalCase.ownerConsentStatus === 'REFUSED')
    ) {
      throw consentRequiredError();
    }

    const facts: LegalCaseFacts = {
      steps: Object.fromEntries(
        steps.filter(s => s.code !== stepCode).map(s => [s.code, { doneAt: s.doneAt, data: asRecord(s.data) }])
      ),
      settings: { formalNoticeDays: settings.settings.formalNoticeDays }
    };

    let data: Record<string, unknown> | null = asRecord(step.data);
    if (input.data !== undefined) {
      data = input.data === null ? null : assertStepData(def, input.data, facts);
    }

    const dueDate = computeStepDueDate(def, { ...facts, stepData: data ?? {} });
    const done = input.status === 'DONE';
    const now = new Date();

    await tx.legalCaseStep.update({
      where: { id: step.id, tenantId },
      data: {
        status: input.status,
        note: input.note !== undefined ? input.note : step.note,
        data: data === null ? Prisma.DbNull : (data as Prisma.InputJsonValue),
        dueDate,
        doneAt: done ? (input.doneAt ? new Date(input.doneAt) : (step.doneAt ?? now)) : null,
        doneByUserId: done ? actor.userId : null
      }
    });

    await writeJournal(tx, tenantId, caseId, 'STEP_UPDATED', actor.userId, {
      stepCode,
      status: input.status,
      previousStatus: step.status
    });
    const newPhase = await refreshProgress(tx, tenantId, caseId);
    if (phaseBefore !== undefined && phaseBefore !== newPhase) {
      await auditCase(tx, tenantId, actor, AuditActionKey.LEGAL_CASE_PHASE_CHANGED, caseId, {
        leaseId: legalCase.leaseId,
        fromPhase: phaseBefore,
        toPhase: newPhase,
        stepCode,
        stepStatus: input.status
      });
    }
  });
  return loadDetail(prisma, tenantId, caseId);
}

// ---------------------------------------------------------------------------
// Accord du propriétaire (H7)
// ---------------------------------------------------------------------------

export async function recordOwnerConsent(
  tenantId: string,
  caseId: string,
  input: OwnerConsentInput,
  actor: LegalActor
): Promise<LegalCaseDetail> {
  await prisma.$transaction(async tx => {
    const legalCase = await loadWritableCase(tx, tenantId, caseId);
    if (legalCase.ownerConsentStatus === 'NOT_REQUIRED') {
      throw new ConflictError("Aucun accord du propriétaire n'est requis pour ce dossier.");
    }
    await assertCaseDocument(tx, tenantId, caseId, input.documentId, 'OWNER_CONSENT');
    const previousStatus = legalCase.ownerConsentStatus;

    await tx.legalCase.update({
      where: { id: caseId, tenantId },
      data: {
        ownerConsentStatus: input.status,
        ownerConsentAt: toDay(input.at),
        ownerConsentVia: 'AGENCY',
        ownerConsentDocumentId: input.documentId ?? null,
        ownerConsentNote: input.note ?? null
      }
    });
    await writeJournal(
      tx,
      tenantId,
      caseId,
      input.status === 'GRANTED' ? 'CONSENT_GRANTED' : 'CONSENT_REFUSED',
      actor.userId,
      { via: 'AGENCY', documentId: input.documentId ?? null }
    );
    await auditCase(tx, tenantId, actor, AuditActionKey.LEGAL_CASE_OWNER_CONSENT_RECORDED, caseId, {
      leaseId: legalCase.leaseId,
      decision: input.status,
      previousStatus,
      via: 'AGENCY',
      at: input.at ?? null,
      documentId: input.documentId ?? null
    });
  });
  return loadDetail(prisma, tenantId, caseId);
}

// ---------------------------------------------------------------------------
// Audiences
// ---------------------------------------------------------------------------

export async function createLegalHearing(
  tenantId: string,
  caseId: string,
  input: CreateHearingInput,
  actor: LegalActor
): Promise<LegalCaseDetail> {
  await prisma.$transaction(async tx => {
    const legalCase = await loadWritableCase(tx, tenantId, caseId);
    const created = await tx.legalCaseHearing.create({
      data: {
        tenantId,
        legalCaseId: caseId,
        scheduledAt: new Date(input.scheduledAt),
        court: input.court ?? legalCase.court ?? null,
        chamber: input.chamber ?? null,
        purpose: input.purpose ?? null,
        createdByUserId: actor.userId
      },
      select: { id: true }
    });
    await writeJournal(tx, tenantId, caseId, 'HEARING_ADDED', actor.userId, {
      hearingId: created.id,
      scheduledAt: input.scheduledAt
    });
    await refreshProgress(tx, tenantId, caseId);
  });
  return loadDetail(prisma, tenantId, caseId);
}

export async function updateLegalHearing(
  tenantId: string,
  caseId: string,
  hearingId: string,
  input: UpdateHearingInput,
  actor: LegalActor
): Promise<LegalCaseDetail> {
  await prisma.$transaction(async tx => {
    await loadWritableCase(tx, tenantId, caseId);
    const hearing = await tx.legalCaseHearing.findFirst({
      where: { id: hearingId, tenantId, legalCaseId: caseId }
    });
    if (!hearing) throw new NotFoundError('Audience introuvable.');

    if (input.postponeTo) {
      if (hearing.result !== 'PENDING') {
        throw new ConflictError('Seule une audience à venir peut être renvoyée.');
      }
      const next = await tx.legalCaseHearing.create({
        data: {
          tenantId,
          legalCaseId: caseId,
          scheduledAt: new Date(input.postponeTo),
          court: hearing.court,
          chamber: hearing.chamber,
          purpose: hearing.purpose,
          postponedFromId: hearing.id,
          createdByUserId: actor.userId
        },
        select: { id: true }
      });
      await tx.legalCaseHearing.update({
        where: { id: hearing.id, tenantId },
        data: {
          result: 'POSTPONED',
          resultNote: input.resultNote !== undefined ? input.resultNote : hearing.resultNote
        }
      });
      await writeJournal(tx, tenantId, caseId, 'HEARING_POSTPONED', actor.userId, {
        hearingId: hearing.id,
        nextHearingId: next.id,
        postponeTo: input.postponeTo
      });
    } else {
      const data: Prisma.LegalCaseHearingUncheckedUpdateInput = {};
      if (input.result !== undefined) data.result = input.result;
      if (input.resultNote !== undefined) data.resultNote = input.resultNote;
      if (input.scheduledAt !== undefined) data.scheduledAt = new Date(input.scheduledAt);
      if (Object.keys(data).length > 0) {
        await tx.legalCaseHearing.update({ where: { id: hearing.id, tenantId }, data });
      }
      await writeJournal(tx, tenantId, caseId, 'HEARING_UPDATED', actor.userId, {
        hearingId: hearing.id,
        fields: Object.keys(data)
      });
    }
    await refreshProgress(tx, tenantId, caseId);
  });
  return loadDetail(prisma, tenantId, caseId);
}

// ---------------------------------------------------------------------------
// Frais (H8 : suivi seul, aucune écriture comptable, aucune facture, aucun mouvement de trésorerie)
// ---------------------------------------------------------------------------

function assertRecoveredWithinAmount(amount: Prisma.Decimal.Value, recovered: Prisma.Decimal.Value): void {
  if (new Prisma.Decimal(recovered).greaterThan(amount)) {
    throw new BadRequestError('Le montant récupéré ne peut pas dépasser le montant du frais.');
  }
}

export async function createLegalCost(
  tenantId: string,
  caseId: string,
  input: LegalCostInput,
  actor: LegalActor
): Promise<LegalCaseDetail> {
  await prisma.$transaction(async tx => {
    const legalCase = await loadWritableCase(tx, tenantId, caseId);
    assertRecoveredWithinAmount(input.amount, input.recoveredAmount ?? 0);
    await assertCaseDocument(tx, tenantId, caseId, input.receiptDocumentId);

    const lease = await tx.rentalLease.findFirst({
      where: { id: legalCase.leaseId, tenant_id: tenantId },
      select: { currency: true }
    });
    const created = await tx.legalCaseCost.create({
      data: {
        tenantId,
        legalCaseId: caseId,
        nature: input.nature,
        label: input.label,
        amount: input.amount,
        currency: lease?.currency ?? 'FCFA',
        incurredOn: toDay(input.incurredOn) as Date,
        advancedBy: input.advancedBy,
        recoverableFromTenant: input.recoverableFromTenant ?? true,
        recoveredAmount: input.recoveredAmount ?? '0',
        receiptDocumentId: input.receiptDocumentId ?? null,
        createdByUserId: actor.userId
      },
      select: { id: true }
    });
    await writeJournal(tx, tenantId, caseId, 'COST_ADDED', actor.userId, {
      costId: created.id,
      nature: input.nature,
      amount: money(input.amount)
    });
  });
  return loadDetail(prisma, tenantId, caseId);
}

export async function updateLegalCost(
  tenantId: string,
  caseId: string,
  costId: string,
  input: LegalCostInput,
  actor: LegalActor
): Promise<LegalCaseDetail> {
  await prisma.$transaction(async tx => {
    await loadWritableCase(tx, tenantId, caseId);
    const cost = await tx.legalCaseCost.findFirst({ where: { id: costId, tenantId, legalCaseId: caseId } });
    if (!cost) throw new NotFoundError('Frais introuvable.');

    assertRecoveredWithinAmount(input.amount, input.recoveredAmount ?? cost.recoveredAmount);
    if (input.receiptDocumentId !== undefined) {
      await assertCaseDocument(tx, tenantId, caseId, input.receiptDocumentId);
    }

    await tx.legalCaseCost.update({
      where: { id: costId, tenantId },
      data: {
        nature: input.nature,
        label: input.label,
        amount: input.amount,
        incurredOn: toDay(input.incurredOn) as Date,
        advancedBy: input.advancedBy,
        ...(input.recoverableFromTenant !== undefined ? { recoverableFromTenant: input.recoverableFromTenant } : {}),
        ...(input.recoveredAmount !== undefined ? { recoveredAmount: input.recoveredAmount } : {}),
        ...(input.receiptDocumentId !== undefined ? { receiptDocumentId: input.receiptDocumentId } : {})
      }
    });
    await writeJournal(tx, tenantId, caseId, 'COST_UPDATED', actor.userId, {
      costId,
      nature: input.nature,
      amount: money(input.amount)
    });
  });
  return loadDetail(prisma, tenantId, caseId);
}

export async function deleteLegalCost(
  tenantId: string,
  caseId: string,
  costId: string,
  actor: LegalActor
): Promise<void> {
  await prisma.$transaction(async tx => {
    await loadWritableCase(tx, tenantId, caseId);
    const cost = await tx.legalCaseCost.findFirst({ where: { id: costId, tenantId, legalCaseId: caseId } });
    if (!cost) throw new NotFoundError('Frais introuvable.');

    await tx.legalCaseCost.delete({ where: { id: costId, tenantId } });
    await writeJournal(tx, tenantId, caseId, 'COST_DELETED', actor.userId, {
      costId,
      nature: cost.nature,
      amount: money(cost.amount)
    });
  });
}

// ---------------------------------------------------------------------------
// Clôture
// ---------------------------------------------------------------------------

export async function closeLegalCase(
  tenantId: string,
  caseId: string,
  input: CloseLegalCaseInput,
  actor: LegalActor
): Promise<{ legalCase: LegalCaseDetail; exitId: string | null }> {
  const exitId = await prisma.$transaction(async tx => {
    const legalCase = await loadWritableCase(tx, tenantId, caseId);

    // OPEN_EXIT et COMPLETE_EXIT ouvrent la sortie (idempotent) ; la fin de la sortie appartient au lot 4.
    let openedExitId: string | null = null;
    if (input.exitAction !== 'NONE') {
      const reason =
        input.outcome === 'EVICTION_EXECUTED'
          ? 'EVICTION'
          : input.outcome === 'ABANDONED' || legalCase.reason === 'ABANDONMENT'
            ? 'ABANDONMENT'
            : 'TERMINATION';
      const exit = await openLeaseExitTx(tx, {
        tenantId,
        leaseId: legalCase.leaseId,
        reason,
        legalCaseId: caseId,
        actorUserId: actor.userId
      });
      openedExitId = exit.id;
      // Sortie déjà ouverte sans dossier contentieux : on la rattache à ce dossier.
      if (!exit.legalCaseId) {
        await tx.leaseExit.update({ where: { id: exit.id, tenantId }, data: { legalCaseId: caseId } });
      }
    }

    await tx.legalCase.update({
      where: { id: caseId, tenantId },
      data: {
        status: 'CLOSED',
        outcome: input.outcome,
        closingNote: input.closingNote ?? null,
        closedAt: new Date(),
        closedByUserId: actor.userId,
        nextDeadline: null
      }
    });
    await writeJournal(tx, tenantId, caseId, 'CASE_CLOSED', actor.userId, {
      outcome: input.outcome,
      exitAction: input.exitAction,
      exitId: openedExitId
    });
    await auditCase(tx, tenantId, actor, AuditActionKey.LEGAL_CASE_CLOSED, caseId, {
      leaseId: legalCase.leaseId,
      outcome: input.outcome,
      exitAction: input.exitAction,
      exitId: openedExitId
    });
    return openedExitId;
  });

  return { legalCase: await loadDetail(prisma, tenantId, caseId), exitId };
}

// ---------------------------------------------------------------------------
// Journal
// ---------------------------------------------------------------------------

function journalLabel(kind: string): string {
  switch (kind) {
    case 'CASE_OPENED':
      return t('Dossier ouvert');
    case 'STEP_UPDATED':
      return t('Étape mise à jour');
    case 'CONSENT_GRANTED':
      return t('Accord du propriétaire donné');
    case 'CONSENT_REFUSED':
      return t('Accord du propriétaire refusé');
    case 'HEARING_ADDED':
      return t('Audience ajoutée');
    case 'HEARING_UPDATED':
      return t('Audience modifiée');
    case 'HEARING_POSTPONED':
      return t('Audience renvoyée');
    case 'COST_ADDED':
      return t('Frais ajouté');
    case 'COST_UPDATED':
      return t('Frais modifié');
    case 'COST_DELETED':
      return t('Frais supprimé');
    case 'CASE_UPDATED':
      return t('Dossier modifié');
    case 'CASE_CLOSED':
      return t('Dossier clos');
    case 'PLAN_CREATED':
      return t('Échéancier amiable créé');
    case 'PLAN_BROKEN':
      return t('Échéancier amiable rompu');
    case 'PLAN_COMPLETED':
      return t('Échéancier amiable soldé');
    case 'PLAN_CANCELED':
      return t('Échéancier amiable annulé');
    default:
      return kind;
  }
}

export async function getLegalCaseJournal(
  tenantId: string,
  caseId: string,
  p: Pagination
): Promise<{ items: JournalEntryView[]; pagination: PaginationView }> {
  const legalCase = await prisma.legalCase.findFirst({ where: { id: caseId, tenantId }, select: { id: true } });
  if (!legalCase) throw notFound();

  const where = { tenantId, legalCaseId: caseId };
  const [total, entries] = await Promise.all([
    prisma.legalCaseJournalEntry.count({ where }),
    prisma.legalCaseJournalEntry.findMany({
      where,
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      skip: (p.page - 1) * p.limit,
      take: p.limit
    })
  ]);
  const users = await loadUserRefs(
    prisma,
    entries.map(e => e.userId)
  );

  return {
    items: entries.map(e => ({
      id: e.id,
      occurredAt: e.occurredAt.toISOString(),
      kind: e.kind,
      label: journalLabel(e.kind),
      data: asRecord(e.data),
      user: e.userId ? (users.get(e.userId) ?? { id: e.userId, fullName: null }) : null
    })),
    pagination: { page: p.page, limit: p.limit, total, totalPages: Math.ceil(total / p.limit) }
  };
}
