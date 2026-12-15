/**
 * Congés et préavis, registre — service (spec 053, lot 2, contracts.md §2).
 *
 * Toute requête porte le `tenantId` de l'agence. Un identifiant de chemin mal
 * formé ou d'une autre agence lève la même `NotFoundError` qu'un objet
 * inexistant. Les erreurs sont typées (`error-middleware`), jamais devinées.
 *
 * Un congé tardif, un délai sous le minimum légal ou une vente en habitation
 * est ENREGISTRÉ avec avertissement (H5, critère 5) : seuls les refus listés
 * au contrat (motif non permis, bénéficiaire manquant, réponse sans demande…)
 * répondent 400.
 */
import { Prisma, type LeaseNoticeKind, type LeaseNoticeStatus, type RentalLeaseType } from '@prisma/client';
import { AppError, BadRequestError, NotFoundError } from '../middleware/error-middleware';
import { prisma, type PrismaTransactionClient } from '../utils/database';
import { parsePagination } from '../utils/pagination-helper';
import { AuditActionKey } from '../types/audit-types';
import { recordAuditEvent } from './audit-service';
import { DOCUMENT_REF_SELECT, toDocumentRef, type DocumentRef } from '../lib/lease-endings/attachments';
import { assertLeaseWritable } from '../lib/lease-endings/lease-guards';
import {
  CURRENT_LEASE_TERM_REFERENCE,
  getLeaseTermReference,
  type LeaseWarning
} from '../lib/lease-endings/lease-term-reference';
import { assertReasonAllowed, checkNotice, type NoticeCheckResult } from '../lib/lease-endings/notice-checks';
import { getLeaseEndingSettings } from '../lib/lease-endings/settings';
import { toIsoDay } from '../lib/lease-endings/term-dates';
import {
  applyNoticeEffect,
  findNoticeLeaseEvent,
  withLeaseNoticeLock
} from '../lib/lease-endings/notices/notice-effect';
import {
  pathIdSchema,
  type ContestNoticeBody,
  type MakeNoticeEffectiveBody,
  type NoticeInputBody,
  type NoticeRegisterQuery,
  type NoticeUpdateBody,
  type NotifyNoticeBody,
  type WithdrawNoticeBody
} from '../lib/lease-endings/notices/notice-schemas';

const MSG = {
  lease: 'Bail introuvable.',
  notice: 'Congé introuvable.'
} as const;

// ---------------------------------------------------------------------------
// Types de réponse (alignés sur apps/web/src/services/lease-notices-service.ts)
// ---------------------------------------------------------------------------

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

export interface NoticeDto {
  id: string;
  leaseId: string;
  lease: LeaseRef;
  kind: string;
  reason: string | null;
  reasonDetails: string | null;
  beneficiaryName: string | null;
  beneficiaryRelationship: string | null;
  deliveryMethod: string | null;
  sentAt: string | null;
  receivedAt: string | null;
  requestedEffectiveDate: string;
  proposedRent: string | null;
  proposedTermMonths: number | null;
  respondsToNoticeId: string | null;
  status: string;
  origin: string;
  effectiveDate: string | null;
  isLate: boolean;
  contestationDeadline: string | null;
  occupyByDate: string | null;
  warnings: LeaseWarning[];
  referenceVersion: string;
  notifiedAt: string | null;
  contestedAt: string | null;
  contestNote: string | null;
  withdrawnAt: string | null;
  withdrawnReason: string | null;
  effectiveAt: string | null;
  terminationEventId: string | null;
  exitId: string | null;
  documents: DocumentRef[];
  createdBy: UserRef | null;
  createdAt: string;
  updatedAt: string;
}

export type NoticeRegisterRowDto = Omit<NoticeDto, 'documents'> & { documentsCount: number };

export interface NoticeCheckDto {
  isLate: boolean;
  effectiveDate: string | null;
  contestationDeadline: string | null;
  occupyByDate: string | null;
  warnings: LeaseWarning[];
}

export interface MakeNoticeEffectiveResultDto {
  notice: NoticeDto;
  terminationEventId: string | null;
  renewalEventId: string | null;
  exitId: string | null;
}

// ---------------------------------------------------------------------------
// Aides
// ---------------------------------------------------------------------------

const toDay = (value: string | null | undefined): Date | null | undefined =>
  value === undefined ? undefined : value === null ? null : new Date(`${value}T00:00:00.000Z`);

const dayOut = (d: Date | null | undefined): string | null => (d ? toIsoDay(d) : null);
const instantOut = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);

function moneyOut(value: { toFixed(digits: number): string } | null | undefined): string | null {
  return value === null || value === undefined ? null : value.toFixed(2);
}

/** Identifiant de chemin mal formé = 404, comme un objet d'une autre agence. */
export function assertPathId(value: string | undefined, message: string): string {
  if (!value || !pathIdSchema.safeParse(value).success) throw new NotFoundError(message);
  return value;
}

/**
 * Événement d'audit d'un congé, écrit avec le client de la transaction de l'écriture.
 * Charge utile : identifiants, énumérations, dates AAAA-MM-JJ ; jamais de texte libre
 * (motif, détails, bénéficiaire, note de contestation, raison de retrait).
 */
function auditNotice(
  tx: PrismaTransactionClient,
  tenantId: string,
  actorUserId: string | undefined,
  actionKey: AuditActionKey,
  noticeId: string,
  payload: Record<string, unknown>
): Promise<void> {
  return recordAuditEvent(tx, {
    ...(actorUserId ? { actorUserId } : {}),
    tenantId,
    actionKey,
    entityType: 'LEASE_NOTICE',
    entityId: noticeId,
    payload: { noticeId, ...payload }
  });
}

function noticeState(message: string): AppError {
  return new AppError(message, 409, 'NOTICE_STATE');
}

const NOTICE_STATE_MESSAGE = 'Ce congé ne peut pas changer d’état depuis son état actuel.';

type LeaseForCheck = {
  lease_type: RentalLeaseType;
  end_date: Date | null;
  landlord_notice_months: number | null;
  tenant_notice_months: number | null;
};

const LEASE_CHECK_SELECT = {
  lease_type: true,
  end_date: true,
  landlord_notice_months: true,
  tenant_notice_months: true
} satisfies Prisma.RentalLeaseSelect;

async function loadLeaseForCheck(
  tenantId: string,
  leaseId: string,
  client: PrismaTransactionClient = prisma
): Promise<LeaseForCheck> {
  const lease = await client.rentalLease.findFirst({
    where: { id: leaseId, tenant_id: tenantId },
    select: LEASE_CHECK_SELECT
  });
  if (!lease) throw new NotFoundError(MSG.lease);
  return lease;
}

// `DOCUMENT_REF_SELECT` + clé de regroupement du congé.
const DOCUMENT_SELECT = {
  ...DOCUMENT_REF_SELECT,
  notice_id: true
} satisfies Prisma.RentalDocumentSelect;

type NoticeRow = Prisma.LeaseNoticeGetPayload<Record<string, never>>;

// ---------------------------------------------------------------------------
// Mapping vers le contrat
// ---------------------------------------------------------------------------

function warningsOf(value: Prisma.JsonValue): LeaseWarning[] {
  return Array.isArray(value) ? (value as unknown as LeaseWarning[]) : [];
}

async function resolveLeaseRefs(tenantId: string, leaseIds: string[]): Promise<Map<string, LeaseRef>> {
  const result = new Map<string, LeaseRef>();
  if (leaseIds.length === 0) return result;

  const leases = await prisma.rentalLease.findMany({
    where: { tenant_id: tenantId, id: { in: leaseIds } },
    select: {
      id: true,
      lease_number: true,
      status: true,
      primary_renter_client_id: true,
      property: { select: { id: true, title: true, internalReference: true, address: true } }
    }
  });

  // Nom du locataire principal : compte utilisateur, sinon fiche CRM (même résolution que rental-lease-service).
  const clientIds = [...new Set(leases.map(l => l.primary_renter_client_id))];
  const clients = clientIds.length
    ? await prisma.tenantClient.findMany({
        where: { tenantId, id: { in: clientIds } },
        select: { id: true, details: true, user: { select: { fullName: true } } }
      })
    : [];
  const names = new Map<string, string>();
  const crmByClient = new Map<string, string>();
  for (const client of clients) {
    const own = client.user?.fullName?.trim();
    if (own) names.set(client.id, own);
    else {
      const crmId = (client.details as { crmContactId?: string } | null)?.crmContactId;
      if (crmId) crmByClient.set(client.id, crmId);
    }
  }
  if (crmByClient.size > 0) {
    const contacts = await prisma.crmContact.findMany({
      where: { tenantId, id: { in: [...new Set(crmByClient.values())] } },
      select: { id: true, firstName: true, lastName: true, legalName: true }
    });
    const labelById = new Map<string, string>();
    for (const c of contacts) {
      const label = c.legalName?.trim() || `${c.firstName ?? ''} ${c.lastName ?? ''}`.trim();
      if (label) labelById.set(c.id, label);
    }
    for (const [clientId, crmId] of crmByClient) {
      const label = labelById.get(crmId);
      if (label) names.set(clientId, label);
    }
  }

  for (const l of leases) {
    result.set(l.id, {
      id: l.id,
      leaseNumber: l.lease_number,
      status: l.status,
      property: {
        id: l.property.id,
        title: l.property.title,
        internalReference: l.property.internalReference ?? null,
        address: l.property.address ?? null
      },
      renter: { clientId: l.primary_renter_client_id, name: names.get(l.primary_renter_client_id) ?? 'Locataire' }
    });
  }
  return result;
}

async function resolveUsers(userIds: string[]): Promise<Map<string, UserRef>> {
  const map = new Map<string, UserRef>();
  if (userIds.length === 0) return map;
  const users = await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } });
  for (const u of users) map.set(u.id, { id: u.id, fullName: u.fullName });
  return map;
}

async function resolveDocuments(
  tenantId: string,
  rows: NoticeRow[]
): Promise<Map<string, Prisma.RentalDocumentGetPayload<{ select: typeof DOCUMENT_SELECT }>[]>> {
  const map = new Map<string, Prisma.RentalDocumentGetPayload<{ select: typeof DOCUMENT_SELECT }>[]>();
  if (rows.length === 0) return map;
  const docs = await prisma.rentalDocument.findMany({
    where: {
      tenant_id: tenantId,
      notice_id: { in: rows.map(r => r.id) },
      lease_id: { in: [...new Set(rows.map(r => r.leaseId))] },
      status: { notIn: ['VOID', 'SUPERSEDED'] }
    },
    select: DOCUMENT_SELECT,
    orderBy: { created_at: 'asc' }
  });
  for (const doc of docs) {
    if (!doc.notice_id) continue;
    const list = map.get(doc.notice_id) ?? [];
    list.push(doc);
    map.set(doc.notice_id, list);
  }
  return map;
}

function baseDto(row: NoticeRow, lease: LeaseRef, users: Map<string, UserRef>): Omit<NoticeDto, 'documents'> {
  return {
    id: row.id,
    leaseId: row.leaseId,
    lease,
    kind: row.kind,
    reason: row.reason,
    reasonDetails: row.reasonDetails,
    beneficiaryName: row.beneficiaryName,
    beneficiaryRelationship: row.beneficiaryRelationship,
    deliveryMethod: row.deliveryMethod,
    sentAt: dayOut(row.sentAt),
    receivedAt: dayOut(row.receivedAt),
    requestedEffectiveDate: toIsoDay(row.requestedEffectiveDate),
    proposedRent: moneyOut(row.proposedRent),
    proposedTermMonths: row.proposedTermMonths,
    respondsToNoticeId: row.respondsToNoticeId,
    status: row.status,
    origin: row.origin,
    effectiveDate: dayOut(row.effectiveDate),
    isLate: row.isLate,
    contestationDeadline: dayOut(row.contestationDeadline),
    occupyByDate: dayOut(row.occupyByDate),
    warnings: warningsOf(row.warnings),
    referenceVersion: row.referenceVersion,
    notifiedAt: instantOut(row.notifiedAt),
    contestedAt: instantOut(row.contestedAt),
    contestNote: row.contestNote,
    withdrawnAt: instantOut(row.withdrawnAt),
    withdrawnReason: row.withdrawnReason,
    effectiveAt: instantOut(row.effectiveAt),
    terminationEventId: row.terminationEventId,
    exitId: row.exitId,
    createdBy: row.createdByUserId ? (users.get(row.createdByUserId) ?? null) : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  };
}

async function context(tenantId: string, rows: NoticeRow[]) {
  const leases = await resolveLeaseRefs(tenantId, [...new Set(rows.map(r => r.leaseId))]);
  const users = await resolveUsers([...new Set(rows.map(r => r.createdByUserId).filter((v): v is string => !!v))]);
  const missing = rows.find(r => !leases.has(r.leaseId));
  if (missing) throw new NotFoundError(MSG.lease);
  return { leases, users };
}

/** Congés complets (avec pièces). */
async function toNotices(tenantId: string, rows: NoticeRow[]): Promise<NoticeDto[]> {
  const { leases, users } = await context(tenantId, rows);
  const docs = await resolveDocuments(tenantId, rows);
  return rows.map(row => ({
    ...baseDto(row, leases.get(row.leaseId)!, users),
    documents: (docs.get(row.id) ?? []).map(d => toDocumentRef(d, tenantId, row.leaseId))
  }));
}

/** Lignes du registre : sans pièces, avec leur nombre. */
async function toRegisterRows(tenantId: string, rows: NoticeRow[]): Promise<NoticeRegisterRowDto[]> {
  const { leases, users } = await context(tenantId, rows);
  const docs = await resolveDocuments(tenantId, rows);
  return rows.map(row => ({
    ...baseDto(row, leases.get(row.leaseId)!, users),
    documentsCount: (docs.get(row.id) ?? []).length
  }));
}

async function loadRow(tenantId: string, noticeId: string): Promise<NoticeRow> {
  const id = assertPathId(noticeId, MSG.notice);
  const row = await prisma.leaseNotice.findFirst({ where: { id, tenantId } });
  if (!row) throw new NotFoundError(MSG.notice);
  return row;
}

/** Relecture sous le verrou des congés du bail : l'état d'avant l'attente ne vaut plus. */
async function reloadRow(tx: PrismaTransactionClient, tenantId: string, noticeId: string): Promise<NoticeRow> {
  const row = await tx.leaseNotice.findFirst({ where: { id: noticeId, tenantId } });
  if (!row) throw new NotFoundError(MSG.notice);
  return row;
}

/**
 * Transition d'un congé sous le verrou des congés de son bail (`withLeaseNoticeLock`, même
 * clé que `applyNoticeEffect`) : la ligne est relue avec `tx`, la garde « bail clos » est
 * rejouée, puis `transition` écrit avec `tx`. Aucune transition ne s'intercale donc pendant
 * qu'un congé du même bail est rendu effectif.
 */
async function underNoticeLock(
  tenantId: string,
  noticeId: string,
  transition: (tx: PrismaTransactionClient, row: NoticeRow) => Promise<void>
): Promise<NoticeDto> {
  const head = await loadRow(tenantId, noticeId);
  await withLeaseNoticeLock(tenantId, head.leaseId, async tx => {
    const row = await reloadRow(tx, tenantId, head.id);
    await assertLeaseWritable(tx, tenantId, row.leaseId);
    await transition(tx, row);
  });
  return loadNotice(tenantId, head.id);
}

async function loadNotice(tenantId: string, noticeId: string): Promise<NoticeDto> {
  const row = await loadRow(tenantId, noticeId);
  return (await toNotices(tenantId, [row]))[0]!;
}

// ---------------------------------------------------------------------------
// Validation et contrôle
// ---------------------------------------------------------------------------

type NoticeFields = Omit<NoticeInputBody, 'kind'> & { kind: NoticeInputBody['kind'] };

async function validateFields(tenantId: string, leaseId: string, lease: LeaseForCheck, fields: NoticeFields) {
  assertReasonAllowed(lease.lease_type, fields.kind, fields.reason);

  if (fields.reason === 'REPOSSESSION_FOR_OCCUPATION' && !fields.beneficiaryName?.trim()) {
    throw new BadRequestError('Le bénéficiaire de la reprise est obligatoire.', [
      { field: 'beneficiaryName', message: 'Champ obligatoire pour une reprise pour occupation.' }
    ]);
  }

  if (fields.kind !== 'RENEWAL_RESPONSE') {
    for (const field of ['proposedRent', 'proposedTermMonths'] as const) {
      if (fields[field] !== null && fields[field] !== undefined) {
        throw new BadRequestError('Ce champ est réservé à la réponse à une demande de renouvellement.', [
          { field, message: 'Réservé à la réponse à une demande de renouvellement.' }
        ]);
      }
    }
    if (fields.respondsToNoticeId !== null && fields.respondsToNoticeId !== undefined) {
      throw new BadRequestError('Seule une réponse peut désigner une demande de renouvellement.', [
        { field: 'respondsToNoticeId', message: 'Réservé à la réponse à une demande de renouvellement.' }
      ]);
    }
    return;
  }

  if (!fields.respondsToNoticeId) {
    throw new BadRequestError('Une réponse doit désigner la demande de renouvellement à laquelle elle répond.', [
      { field: 'respondsToNoticeId', message: 'Champ obligatoire pour une réponse.' }
    ]);
  }
  const request = await prisma.leaseNotice.findFirst({
    where: { id: fields.respondsToNoticeId, tenantId },
    select: { id: true, leaseId: true, kind: true }
  });
  if (!request) throw new NotFoundError(MSG.notice);
  if (request.leaseId !== leaseId || request.kind !== 'RENEWAL_REQUEST') {
    throw new BadRequestError('La demande désignée doit être une demande de renouvellement de ce bail.', [
      { field: 'respondsToNoticeId', message: 'Demande de renouvellement du même bail attendue.' }
    ]);
  }
}

async function runCheck(tenantId: string, lease: LeaseForCheck, fields: NoticeFields): Promise<NoticeCheckResult> {
  const { settings } = await getLeaseEndingSettings(tenantId);
  return checkNotice(
    {
      kind: fields.kind,
      reason: fields.reason ?? null,
      sentAt: toDay(fields.sentAt) ?? null,
      receivedAt: toDay(fields.receivedAt) ?? null,
      requestedEffectiveDate: toDay(fields.requestedEffectiveDate) as Date
    },
    lease,
    getLeaseTermReference(),
    new Date(),
    { settings }
  );
}

function checkData(result: NoticeCheckResult) {
  return {
    isLate: result.isLate,
    effectiveDate: result.effectiveDate,
    contestationDeadline: result.contestationDeadline,
    occupyByDate: result.occupyByDate,
    warnings: result.warnings as unknown as Prisma.InputJsonValue,
    referenceVersion: CURRENT_LEASE_TERM_REFERENCE
  };
}

function checkOut(result: NoticeCheckResult): NoticeCheckDto {
  return {
    isLate: result.isLate,
    effectiveDate: dayOut(result.effectiveDate),
    contestationDeadline: dayOut(result.contestationDeadline),
    occupyByDate: dayOut(result.occupyByDate),
    warnings: result.warnings
  };
}

/** Champs persistés d'un congé, depuis les champs de saisie (jours en dates). */
function fieldsData(fields: Partial<NoticeFields>) {
  const data: Record<string, unknown> = {};
  for (const key of [
    'reason',
    'reasonDetails',
    'beneficiaryName',
    'beneficiaryRelationship',
    'deliveryMethod',
    'proposedTermMonths',
    'respondsToNoticeId'
  ] as const) {
    if (fields[key] !== undefined) data[key] = fields[key];
  }
  for (const key of ['sentAt', 'receivedAt', 'requestedEffectiveDate'] as const) {
    if (fields[key] !== undefined) data[key] = toDay(fields[key]);
  }
  if (fields.proposedRent !== undefined) {
    data.proposedRent = fields.proposedRent === null ? null : new Prisma.Decimal(fields.proposedRent);
  }
  return data;
}

function rowToFields(row: NoticeRow): NoticeFields {
  return {
    kind: row.kind,
    reason: row.reason,
    reasonDetails: row.reasonDetails,
    beneficiaryName: row.beneficiaryName,
    beneficiaryRelationship: row.beneficiaryRelationship,
    deliveryMethod: row.deliveryMethod,
    sentAt: dayOut(row.sentAt),
    receivedAt: dayOut(row.receivedAt),
    requestedEffectiveDate: toIsoDay(row.requestedEffectiveDate),
    proposedRent: moneyOut(row.proposedRent),
    proposedTermMonths: row.proposedTermMonths,
    respondsToNoticeId: row.respondsToNoticeId
  };
}

// ---------------------------------------------------------------------------
// Lectures
// ---------------------------------------------------------------------------

export async function listLeaseNotices(tenantId: string, leaseId: string): Promise<NoticeDto[]> {
  const id = assertPathId(leaseId, MSG.lease);
  const lease = await prisma.rentalLease.findFirst({ where: { id, tenant_id: tenantId }, select: { id: true } });
  if (!lease) throw new NotFoundError(MSG.lease);
  const rows = await prisma.leaseNotice.findMany({
    where: { tenantId, leaseId: id },
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }]
  });
  return toNotices(tenantId, rows);
}

export async function getNotice(tenantId: string, noticeId: string): Promise<NoticeDto> {
  return loadNotice(tenantId, noticeId);
}

function dayBounds(from?: string, to?: string): Prisma.DateTimeFilter | undefined {
  if (!from && !to) return undefined;
  const filter: Prisma.DateTimeFilter = {};
  if (from) filter.gte = new Date(`${from}T00:00:00.000Z`);
  if (to) filter.lt = new Date(new Date(`${to}T00:00:00.000Z`).getTime() + 86_400_000);
  return filter;
}

export async function listNotices(
  tenantId: string,
  query: NoticeRegisterQuery
): Promise<{
  items: NoticeRegisterRowDto[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}> {
  const { page, limit } = parsePagination(query, { defaultPage: 1, defaultLimit: 50 });

  const and: Prisma.LeaseNoticeWhereInput[] = [];
  const leaseFilter: Prisma.RentalLeaseWhereInput = { tenant_id: tenantId };
  if (query.propertyId) leaseFilter.property_id = query.propertyId;
  if (query.ownerClientId) leaseFilter.owner_client_id = query.ownerClientId;
  and.push({ lease: leaseFilter });

  const search = query.search?.trim();
  if (search) {
    const like = { contains: search, mode: 'insensitive' as const };
    and.push({
      OR: [
        { lease: { lease_number: like } },
        { lease: { property: { OR: [{ title: like }, { internalReference: like }] } } },
        { lease: { primaryRenter: { user: { fullName: like } } } }
      ]
    });
  }

  const where: Prisma.LeaseNoticeWhereInput = {
    tenantId,
    ...(query.kind ? { kind: { in: query.kind } } : {}),
    ...(query.status ? { status: { in: query.status } } : {}),
    ...(query.leaseId ? { leaseId: query.leaseId } : {}),
    ...(dayBounds(query.from, query.to) ? { createdAt: dayBounds(query.from, query.to) } : {}),
    AND: and
  };

  const order = query.order ?? 'desc';
  const sort = query.sort ?? 'createdAt';
  const [total, rows] = await Promise.all([
    prisma.leaseNotice.count({ where }),
    prisma.leaseNotice.findMany({
      where,
      orderBy: [{ [sort]: order }, { id: 'asc' }] as Prisma.LeaseNoticeOrderByWithRelationInput[],
      skip: (page - 1) * limit,
      take: limit
    })
  ]);

  return {
    items: await toRegisterRows(tenantId, rows),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) }
  };
}

// ---------------------------------------------------------------------------
// Écritures
// ---------------------------------------------------------------------------

export async function checkLeaseNotice(
  tenantId: string,
  leaseId: string,
  input: NoticeInputBody
): Promise<NoticeCheckDto> {
  const id = assertPathId(leaseId, MSG.lease);
  const lease = await loadLeaseForCheck(tenantId, id);
  assertReasonAllowed(lease.lease_type, input.kind, input.reason);
  return checkOut(await runCheck(tenantId, lease, input));
}

async function assertNoPendingSameKind(
  client: PrismaTransactionClient,
  tenantId: string,
  leaseId: string,
  kind: LeaseNoticeKind,
  statuses: LeaseNoticeStatus[],
  excludeNoticeId?: string
): Promise<void> {
  const pending = await client.leaseNotice.findFirst({
    where: {
      tenantId,
      leaseId,
      kind,
      status: statuses.length === 1 ? statuses[0] : { in: statuses },
      ...(excludeNoticeId ? { id: { not: excludeNoticeId } } : {})
    },
    select: { id: true }
  });
  if (pending) throw noticeState('Un congé de même nature est déjà notifié sur ce bail.');
}

export async function createLeaseNotice(
  tenantId: string,
  leaseId: string,
  input: NoticeInputBody,
  actorUserId: string | undefined
): Promise<NoticeDto> {
  const id = assertPathId(leaseId, MSG.lease);
  await assertLeaseWritable(prisma, tenantId, id);
  const lease = await loadLeaseForCheck(tenantId, id);
  await validateFields(tenantId, id, lease, input);

  await assertNoPendingSameKind(prisma, tenantId, id, input.kind, ['NOTIFIED']);

  const result = await runCheck(tenantId, lease, input);
  const row = await prisma.$transaction(async client => {
    const tx = client as PrismaTransactionClient;
    const created = await tx.leaseNotice.create({
      data: {
        tenantId,
        leaseId: id,
        kind: input.kind,
        ...fieldsData(input),
        ...checkData(result),
        requestedEffectiveDate: toDay(input.requestedEffectiveDate) as Date,
        status: 'DRAFT',
        origin: 'AGENCY',
        createdByUserId: actorUserId ?? null,
        updatedByUserId: actorUserId ?? null
      }
    });
    await auditNotice(tx, tenantId, actorUserId, AuditActionKey.LEASE_NOTICE_CREATED, created.id, {
      leaseId: id,
      kind: created.kind,
      reason: created.reason ?? null,
      status: created.status,
      requestedEffectiveDate: dayOut(created.requestedEffectiveDate),
      isLate: created.isLate
    });
    return created;
  });
  return (await toNotices(tenantId, [row]))[0]!;
}

export async function updateNotice(
  tenantId: string,
  noticeId: string,
  patch: NoticeUpdateBody,
  actorUserId: string | undefined
): Promise<NoticeDto> {
  // Sous le verrou : une notification concurrente ne calcule pas ses dates sur des champs périmés.
  return underNoticeLock(tenantId, noticeId, async (tx, row) => {
    if (row.status !== 'DRAFT') throw noticeState('Seul un congé en brouillon peut être modifié.');

    const lease = await loadLeaseForCheck(tenantId, row.leaseId, tx);
    const merged: NoticeFields = { ...rowToFields(row), ...stripUndefined(patch) };
    await validateFields(tenantId, row.leaseId, lease, merged);
    const result = await runCheck(tenantId, lease, merged);

    const { count } = await tx.leaseNotice.updateMany({
      where: { id: row.id, tenantId, status: 'DRAFT' },
      data: { ...fieldsData(patch), ...checkData(result), updatedByUserId: actorUserId ?? null }
    });
    if (count !== 1) throw noticeState(NOTICE_STATE_MESSAGE);
    await auditNotice(tx, tenantId, actorUserId, AuditActionKey.LEASE_NOTICE_UPDATED, row.id, {
      leaseId: row.leaseId,
      kind: row.kind,
      fields: Object.keys(stripUndefined(patch)),
      isLate: result.isLate,
      effectiveDate: dayOut(result.effectiveDate)
    });
  });
}

function stripUndefined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;
}

export async function notifyNotice(
  tenantId: string,
  noticeId: string,
  input: NotifyNoticeBody,
  actorUserId: string | undefined
): Promise<NoticeDto> {
  // Sous le verrou : « aucun congé de même nature en cours » est vérifié puis écrit sans course.
  return underNoticeLock(tenantId, noticeId, async (tx, row) => {
    if (row.status !== 'DRAFT') throw noticeState('Seul un congé en brouillon peut être notifié.');

    await assertNoPendingSameKind(tx, tenantId, row.leaseId, row.kind, ['NOTIFIED', 'CONTESTED'], row.id);

    const lease = await loadLeaseForCheck(tenantId, row.leaseId, tx);
    const merged: NoticeFields = {
      ...rowToFields(row),
      deliveryMethod: input.deliveryMethod,
      sentAt: input.sentAt,
      receivedAt: input.receivedAt === undefined ? dayOut(row.receivedAt) : input.receivedAt
    };
    // Un congé tardif ou hors délai est accepté : le contrôle ne fait qu'avertir.
    const result = await runCheck(tenantId, lease, merged);

    const { count } = await tx.leaseNotice.updateMany({
      where: { id: row.id, tenantId, status: 'DRAFT' },
      data: {
        ...fieldsData({ deliveryMethod: merged.deliveryMethod, sentAt: merged.sentAt, receivedAt: merged.receivedAt }),
        ...checkData(result),
        status: 'NOTIFIED',
        notifiedAt: new Date(),
        updatedByUserId: actorUserId ?? null
      }
    });
    if (count !== 1) throw noticeState(NOTICE_STATE_MESSAGE);
    await auditNotice(tx, tenantId, actorUserId, AuditActionKey.LEASE_NOTICE_NOTIFIED, row.id, {
      leaseId: row.leaseId,
      kind: row.kind,
      status: 'NOTIFIED',
      deliveryMethod: merged.deliveryMethod ?? null,
      sentAt: merged.sentAt ?? null,
      receivedAt: merged.receivedAt ?? null,
      isLate: result.isLate,
      effectiveDate: dayOut(result.effectiveDate)
    });
  });
}

export async function contestNotice(
  tenantId: string,
  noticeId: string,
  input: ContestNoticeBody,
  actorUserId: string | undefined
): Promise<NoticeDto> {
  // Sous le verrou : une contestation attend la fin d'une application en cours, puis relit l'état.
  return underNoticeLock(tenantId, noticeId, async (tx, row) => {
    if (row.status !== 'NOTIFIED') throw noticeState('Seul un congé notifié peut être contesté.');
    await assertNoEffectProduced(tx, tenantId, row);

    const { count } = await tx.leaseNotice.updateMany({
      where: { id: row.id, tenantId, status: 'NOTIFIED', terminationEventId: null },
      data: {
        status: 'CONTESTED',
        contestedAt: toDay(input.contestedAt) as Date,
        contestNote: input.note,
        updatedByUserId: actorUserId ?? null
      }
    });
    if (count !== 1) throw noticeState(NOTICE_STATE_MESSAGE);
    await auditNotice(tx, tenantId, actorUserId, AuditActionKey.LEASE_NOTICE_CONTESTED, row.id, {
      leaseId: row.leaseId,
      kind: row.kind,
      status: 'CONTESTED',
      contestedAt: input.contestedAt
    });
  });
}

const ALREADY_EFFECTIVE_MESSAGE = 'Ce congé a déjà produit son effet sur le bail.';
const WITHDRAWABLE: LeaseNoticeStatus[] = ['DRAFT', 'NOTIFIED', 'CONTESTED'];

/**
 * Refus 409 si le congé a déjà produit son effet sur le bail, même quand l'application a
 * échoué avant de le passer à EFFECTIVE : identifiant de résiliation enregistré, ou, en
 * défense, événement de résiliation ou de renouvellement du bail portant son marqueur
 * (panne entre `terminateLease` et l'enregistrement de l'identifiant).
 */
async function assertNoEffectProduced(tx: PrismaTransactionClient, tenantId: string, row: NoticeRow): Promise<void> {
  if (row.terminationEventId) throw noticeState(ALREADY_EFFECTIVE_MESSAGE);
  if (await findNoticeLeaseEvent(tx, tenantId, row.leaseId, row.id)) {
    throw noticeState(ALREADY_EFFECTIVE_MESSAGE);
  }
}

export async function withdrawNotice(
  tenantId: string,
  noticeId: string,
  input: WithdrawNoticeBody,
  actorUserId: string | undefined
): Promise<NoticeDto> {
  // Sous le verrou : un retrait attend la fin d'une application en cours, puis relit l'état.
  return underNoticeLock(tenantId, noticeId, async (tx, row) => {
    if (!WITHDRAWABLE.includes(row.status)) {
      throw noticeState('Ce congé ne peut plus être retiré.');
    }
    await assertNoEffectProduced(tx, tenantId, row);
    const previousStatus = row.status;

    const { count } = await tx.leaseNotice.updateMany({
      where: { id: row.id, tenantId, status: previousStatus, terminationEventId: null },
      data: {
        status: 'WITHDRAWN',
        withdrawnAt: new Date(),
        withdrawnReason: input.reason,
        updatedByUserId: actorUserId ?? null
      }
    });
    if (count !== 1) throw noticeState(NOTICE_STATE_MESSAGE);
    await auditNotice(tx, tenantId, actorUserId, AuditActionKey.LEASE_NOTICE_WITHDRAWN, row.id, {
      leaseId: row.leaseId,
      kind: row.kind,
      previousStatus,
      status: 'WITHDRAWN'
    });
  });
}

export async function makeNoticeEffective(
  tenantId: string,
  noticeId: string,
  input: MakeNoticeEffectiveBody,
  actorUserId: string | undefined
): Promise<MakeNoticeEffectiveResultDto> {
  const row = await loadRow(tenantId, noticeId);
  await assertLeaseWritable(prisma, tenantId, row.leaseId);
  if (row.status !== 'NOTIFIED' && row.status !== 'CONTESTED') {
    throw noticeState('Seul un congé notifié ou contesté peut devenir effectif.');
  }

  const effect = await applyNoticeEffect({
    tenantId,
    noticeId: row.id,
    actorUserId: actorUserId ?? null,
    effectiveDate: input.effectiveDate ? (toDay(input.effectiveDate) as Date) : undefined,
    openExit: input.openExit ?? true,
    keysReturnedAt: input.keysReturnedAt ? new Date(input.keysReturnedAt) : undefined
  });

  return {
    notice: await loadNotice(tenantId, row.id),
    terminationEventId: effect.terminationEventId,
    renewalEventId: effect.renewalEventId,
    exitId: effect.exitId
  };
}
