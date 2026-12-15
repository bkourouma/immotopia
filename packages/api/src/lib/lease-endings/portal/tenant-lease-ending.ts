/**
 * Portail locataire, fin de bail (spec 053, lot 7, contracts.md §10.1).
 *
 * - `getTenantLeaseEnding` : terme, préavis déposés, sortie en cours. Servi aussi sur un bail
 *   terminé, clos ou en lecture seule.
 * - `submitTenantNotice` : dépôt du préavis en ligne. La création, le contrôle de délai et la
 *   garde « bail clos » sont ceux du service des congés (lot 2), appelé tel quel.
 *
 * Aucune réponse n'étale une ligne Prisma : DTO champ par champ, `select` explicites.
 * Le contexte (`ctx`) vient du middleware d'accès du portail, jamais d'un identifiant libre.
 */
import { z } from 'zod';
import { AppError, BadRequestError, NotFoundError } from '../../../middleware/error-middleware';
import { t } from '../../../i18n';
import { recordAuditEvent } from '../../../services/audit-service';
import { AuditActionKey } from '../../../types/audit-types';
import { createLeaseNotice, notifyNotice, withdrawNotice } from '../../../services/lease-notices-service';
import { prisma } from '../../../utils/database';
import { assertUploadMatchesDeclaredType } from '../../../utils/file-signature';
import { logger } from '../../../utils/logger';
import { ATTACHMENT_ALLOWED_KINDS, uploadLeaseAttachment, type UploadedFileInput } from '../attachments';
import { generateLeaseEndingDocument } from '../documents/generate';
import { assertLeaseWritable } from '../lease-guards';
import { getLeaseTermReference } from '../lease-term-reference';
import { notifyLeaseManagers } from '../manager-notify';
import { requiredNoticeMonths } from '../notice-checks';
import { daySchema } from '../notices/notice-schemas';
import { getLeaseEndingSettings } from '../settings';
import { addMonthsUtc, startOfUtcDay, toIsoDay } from '../term-dates';
import { tenantDocumentLink, type PortalDocumentLink, type TenantPortalCtx } from './portal-shared';

const MSG = {
  lease: 'Bail introuvable.',
  readOnly: 'Votre bail est terminé : le portail est en lecture seule.'
} as const;

// ---------------------------------------------------------------------------
// Forme publique (apps/web/src/services/portal-lease-ending-service.ts)
// ---------------------------------------------------------------------------

export interface TenantLeaseEndingNoticeDto {
  id: string;
  kind: 'TENANT_NOTICE';
  status: string;
  requestedEffectiveDate: string;
  effectiveDate: string | null;
  isLate: boolean;
  receivedAt: string | null;
  acknowledgment: PortalDocumentLink | null;
}

export interface TenantLeaseEndingExitDto {
  status: 'OPEN' | 'COMPLETED';
  exitInspectionAt: string | null;
  keysReturnedAt: string | null;
  depositRefundDeadline: string | null;
  endCertificate: PortalDocumentLink | null;
}

export interface TenantLeaseEndingDto {
  endDate: string | null;
  renewalMode: 'TACIT' | 'EXPRESS_AGREEMENT' | 'NON_RENEWABLE' | null;
  tenantNoticeMonths: number;
  latestNoticeDateForEnd: string | null;
  notices: TenantLeaseEndingNoticeDto[];
  exit: TenantLeaseEndingExitDto | null;
  canSubmitNotice: boolean;
  /**
   * Portail en consultation seule : bail terminé ou suspendu (`req.tenantPortal.readOnly`) ou
   * bail clos. Aucune écriture n'est alors possible ; l'écran l'explique au locataire.
   */
  readOnly: boolean;
}

/**
 * Réponse du dépôt : le préavis déposé, plus `attachmentSaved` quand une pièce jointe a été
 * envoyée (`true` : enregistrée et rattachée au préavis ; `false` : le préavis est déposé mais
 * la pièce n'a pas pu être enregistrée, le locataire doit la renvoyer autrement). Le champ est
 * ABSENT quand aucune pièce n'a été envoyée.
 */
export type TenantNoticeSubmissionDto = TenantLeaseEndingNoticeDto & { attachmentSaved?: boolean };

// ---------------------------------------------------------------------------
// Périmètre
// ---------------------------------------------------------------------------

const LEASE_SELECT = {
  id: true,
  status: true,
  closed_at: true,
  end_date: true,
  renewal_mode: true,
  lease_type: true,
  lease_number: true,
  landlord_notice_months: true,
  tenant_notice_months: true
} as const;

/**
 * Relit le bail du contexte dans le périmètre du locataire (agence, bail, locataire principal
 * ou colocataire). Hors périmètre : la même 404 qu'un bail inexistant.
 */
export async function loadTenantScopedLease(ctx: TenantPortalCtx) {
  const lease = await prisma.rentalLease.findFirst({
    where: {
      id: ctx.leaseId,
      tenant_id: ctx.tenantId,
      OR: [
        { primary_renter_client_id: ctx.tenantClientId },
        { coRenters: { some: { renter_client_id: ctx.tenantClientId } } }
      ]
    },
    select: LEASE_SELECT
  });
  if (!lease) throw new NotFoundError(t(MSG.lease));
  return lease;
}

// ---------------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------------

const dayOut = (value: Date | null | undefined): string | null => (value ? toIsoDay(value) : null);
const instantOut = (value: Date | null | undefined): string | null => (value ? value.toISOString() : null);

/** Documents générés, finals et visibles du locataire, rattachés à un congé ou à une sortie. */
async function loadVisibleDocuments(
  ctx: TenantPortalCtx,
  docType: 'TENANT_NOTICE_ACKNOWLEDGMENT' | 'LEASE_END_CERTIFICATE',
  link: { noticeIds?: string[]; exitId?: string }
) {
  const rows = await prisma.rentalDocument.findMany({
    where: {
      tenant_id: ctx.tenantId,
      lease_id: ctx.leaseId,
      origin: 'GENERATED',
      status: 'FINAL',
      visible_to_tenant: true,
      generated_doc_type: docType,
      ...(link.noticeIds ? { notice_id: { in: link.noticeIds } } : {}),
      ...(link.exitId ? { exit_id: link.exitId } : {})
    },
    orderBy: { created_at: 'desc' },
    select: { id: true, notice_id: true, exit_id: true }
  });
  return rows;
}

const NOTICE_SELECT = {
  id: true,
  kind: true,
  status: true,
  requestedEffectiveDate: true,
  effectiveDate: true,
  isLate: true,
  receivedAt: true
} as const;

type NoticeRow = {
  id: string;
  status: string;
  requestedEffectiveDate: Date;
  effectiveDate: Date | null;
  isLate: boolean;
  receivedAt: Date | null;
};

async function toNoticeDtos(ctx: TenantPortalCtx, rows: NoticeRow[]): Promise<TenantLeaseEndingNoticeDto[]> {
  if (rows.length === 0) return [];
  const docs = await loadVisibleDocuments(ctx, 'TENANT_NOTICE_ACKNOWLEDGMENT', { noticeIds: rows.map(r => r.id) });
  return rows.map(row => {
    const ack = docs.find(d => d.notice_id === row.id);
    return {
      id: row.id,
      kind: 'TENANT_NOTICE' as const,
      status: row.status,
      requestedEffectiveDate: toIsoDay(row.requestedEffectiveDate),
      effectiveDate: dayOut(row.effectiveDate),
      isLate: row.isLate,
      receivedAt: dayOut(row.receivedAt),
      acknowledgment: ack ? tenantDocumentLink(ack.id) : null
    };
  });
}

export async function getTenantLeaseEnding(ctx: TenantPortalCtx): Promise<TenantLeaseEndingDto> {
  const lease = await loadTenantScopedLease(ctx);
  const { settings } = await getLeaseEndingSettings(ctx.tenantId);
  // Même délai que le serveur au dépôt (minimum légal compris), jamais un délai inférieur affiché.
  const tenantNoticeMonths = requiredNoticeMonths('tenant', lease, getLeaseTermReference(), { settings });

  // Un brouillon n'est jamais listé, ni un retrait technique : un dépôt non abouti est retiré
  // avant toute notification (`notifiedAt` nul), le locataire n'a rien déposé.
  const noticeRows = await prisma.leaseNotice.findMany({
    where: {
      tenantId: ctx.tenantId,
      leaseId: ctx.leaseId,
      kind: 'TENANT_NOTICE',
      status: { not: 'DRAFT' },
      NOT: { status: 'WITHDRAWN', notifiedAt: null }
    },
    orderBy: { createdAt: 'desc' },
    select: NOTICE_SELECT
  });
  const notices = await toNoticeDtos(ctx, noticeRows);

  const exitRow = await prisma.leaseExit.findFirst({
    where: { tenantId: ctx.tenantId, leaseId: ctx.leaseId, status: { not: 'CANCELED' } },
    orderBy: { openedAt: 'desc' },
    select: { id: true, status: true, keysReturnedAt: true, depositRefundDeadline: true }
  });

  let exit: TenantLeaseEndingExitDto | null = null;
  if (exitRow && (exitRow.status === 'OPEN' || exitRow.status === 'COMPLETED')) {
    const inspection = await prisma.leaseInspection.findFirst({
      where: { tenantId: ctx.tenantId, leaseId: ctx.leaseId, type: 'EXIT' },
      orderBy: [{ inspectionDate: 'desc' }, { id: 'asc' }],
      select: { inspectionDate: true }
    });
    const [certificate] = await loadVisibleDocuments(ctx, 'LEASE_END_CERTIFICATE', { exitId: exitRow.id });
    exit = {
      status: exitRow.status,
      exitInspectionAt: instantOut(inspection?.inspectionDate),
      keysReturnedAt: instantOut(exitRow.keysReturnedAt),
      depositRefundDeadline: dayOut(exitRow.depositRefundDeadline),
      endCertificate: certificate ? tenantDocumentLink(certificate.id) : null
    };
  }

  const pending = noticeRows.some(n => n.status === 'NOTIFIED' || n.status === 'CONTESTED');
  const canSubmitNotice = !ctx.readOnly && lease.status === 'ACTIVE' && !lease.closed_at && !pending;

  return {
    endDate: dayOut(lease.end_date),
    renewalMode: lease.renewal_mode ?? null,
    tenantNoticeMonths,
    latestNoticeDateForEnd: lease.end_date ? toIsoDay(addMonthsUtc(lease.end_date, -tenantNoticeMonths)) : null,
    notices,
    exit,
    canSubmitNotice,
    readOnly: ctx.readOnly || Boolean(lease.closed_at)
  };
}

// ---------------------------------------------------------------------------
// Dépôt du préavis
// ---------------------------------------------------------------------------

export const submitTenantNoticePayloadSchema = z
  .object({
    requestedEffectiveDate: daySchema,
    reasonDetails: z.string().max(2000, 'Le détail ne dépasse pas 2000 caractères.').nullable().optional(),
    confirm: z.literal(true, { message: 'La confirmation est obligatoire.' })
  })
  .strict();
export type SubmitTenantNoticePayload = z.infer<typeof submitTenantNoticePayloadSchema>;

/** Champ multipart `payload` : du JSON en texte. `confirm` absent ou faux : 400. */
export function parseTenantNoticePayload(raw: unknown): SubmitTenantNoticePayload {
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new BadRequestError('Le champ « payload » est obligatoire.', [
      { field: 'payload', message: 'Champ obligatoire.' }
    ]);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new BadRequestError('Le champ « payload » doit être un JSON valide.', [
      { field: 'payload', message: 'JSON invalide.' }
    ]);
  }
  return submitTenantNoticePayloadSchema.parse(parsed);
}

/** Accepte un objet déjà décodé ou le texte JSON du champ multipart. */
function parseAnyPayload(raw: unknown): SubmitTenantNoticePayload {
  if (raw !== null && typeof raw === 'object') return submitTenantNoticePayloadSchema.parse(raw);
  return parseTenantNoticePayload(raw);
}

function logFailure(message: string, error: unknown, ctx: TenantPortalCtx, extra?: Record<string, unknown>): void {
  logger.error(message, { error, tenantId: ctx.tenantId, leaseId: ctx.leaseId, ...extra });
}

export async function submitTenantNotice(
  ctx: TenantPortalCtx,
  rawPayload: unknown,
  file?: UploadedFileInput
): Promise<TenantNoticeSubmissionDto> {
  // (1) charge utile ; (2) bail dans le périmètre, non clos (409 LEASE_CLOSED) et portail ouvert en écriture
  const payload = parseAnyPayload(rawPayload);
  const lease = await loadTenantScopedLease(ctx);
  await assertLeaseWritable(prisma, ctx.tenantId, ctx.leaseId);
  if (ctx.readOnly || lease.status !== 'ACTIVE') {
    throw new AppError(t(MSG.readOnly), 403, 'PORTAL_READ_ONLY');
  }

  // (3) type réel de la pièce, avant toute écriture
  if (file) assertUploadMatchesDeclaredType(file, { allowedKinds: ATTACHMENT_ALLOWED_KINDS });

  // (4) création du brouillon (garde « bail clos », doublon : règles du service des congés)
  const created = await createLeaseNotice(
    ctx.tenantId,
    ctx.leaseId,
    {
      kind: 'TENANT_NOTICE',
      reason: 'TENANT_DEPARTURE',
      reasonDetails: payload.reasonDetails ?? null,
      requestedEffectiveDate: payload.requestedEffectiveDate
    },
    ctx.userId
  );
  const noticeId = created.id;

  try {
    // (5) origine portail, (6) notification : un préavis tardif est enregistré avec avertissement
    await prisma.leaseNotice.updateMany({
      where: { id: noticeId, tenantId: ctx.tenantId, leaseId: ctx.leaseId, status: 'DRAFT' },
      data: { origin: 'TENANT_PORTAL' }
    });
    const today = toIsoDay(startOfUtcDay(new Date()));
    await notifyNotice(
      ctx.tenantId,
      noticeId,
      { deliveryMethod: 'PORTAL', sentAt: today, receivedAt: today },
      ctx.userId
    );
  } catch (error) {
    try {
      await withdrawNotice(ctx.tenantId, noticeId, { reason: t('Dépôt au portail non abouti.') }, ctx.userId);
    } catch (withdrawError) {
      logFailure('Retrait du brouillon de préavis impossible', withdrawError, ctx, { noticeId });
    }
    throw error;
  }

  // (7) accusé de réception : un échec n'annule pas le congé
  try {
    await generateLeaseEndingDocument({
      tenantId: ctx.tenantId,
      leaseId: ctx.leaseId,
      noticeId,
      actorUserId: ctx.userId,
      docType: 'TENANT_NOTICE_ACKNOWLEDGMENT'
    });
  } catch (error) {
    logFailure('Accusé de réception du préavis non généré', error, ctx, { noticeId });
  }

  // (8) pièce jointe éventuelle, rattachée au congé sans droit d'agence : un échec n'annule pas
  // le préavis, mais la réponse le dit (`attachmentSaved: false`)
  let attachmentSaved: boolean | undefined;
  if (file) {
    attachmentSaved = false;
    try {
      const document = await uploadLeaseAttachment(
        ctx.tenantId,
        ctx.leaseId,
        {
          category: 'OTHER',
          title: t('Pièce jointe au préavis du locataire'),
          visibleToTenant: false,
          visibleToOwner: false
        },
        file,
        { userId: ctx.userId }
      );
      const linked = await prisma.rentalDocument.updateMany({
        where: { id: document.id, tenant_id: ctx.tenantId, lease_id: ctx.leaseId },
        data: { notice_id: noticeId }
      });
      attachmentSaved = linked.count > 0;
    } catch (error) {
      logFailure('Pièce jointe du préavis non enregistrée', error, ctx, { noticeId });
    }
  }

  // Relecture : l'état réel du congé (dates calculées, tardif) et l'accusé éventuel
  const row = await prisma.leaseNotice.findFirst({
    where: { id: noticeId, tenantId: ctx.tenantId, leaseId: ctx.leaseId },
    select: NOTICE_SELECT
  });
  if (!row) throw new NotFoundError(t('Congé introuvable.'));

  // (9) gestionnaires prévenus
  try {
    await notifyLeaseManagers({
      tenantId: ctx.tenantId,
      leaseId: ctx.leaseId,
      key: 'TENANT_NOTICE_RECEIVED',
      title: t('Préavis du locataire reçu'),
      body: t(
        'Le locataire du bail {{leaseNumber}} a déposé un préavis depuis son portail, pour une date d’effet au {{date}}.',
        {
          leaseNumber: lease.lease_number ?? '',
          date: dayOut(row.effectiveDate) ?? payload.requestedEffectiveDate
        }
      ),
      relatedEntity: { type: 'LeaseNotice', id: noticeId }
    });
  } catch (error) {
    logFailure('Gestionnaires non prévenus du préavis du locataire', error, ctx, { noticeId });
  }

  // (10) journal d'audit : attendu, sans donnée personnelle (identifiants, statut, dates). Le dépôt
  // traverse les services des congés, qui ont chacun leur transaction : la trace est écrite juste
  // après, et son échec est journalisé sans défaire un préavis déjà notifié.
  try {
    await recordAuditEvent(prisma, {
      actorUserId: ctx.userId,
      tenantId: ctx.tenantId,
      actionKey: AuditActionKey.LEASE_NOTICE_SUBMITTED,
      entityType: 'RENTAL_LEASE',
      entityId: ctx.leaseId,
      actorType: 'PORTAL',
      payload: {
        noticeId,
        status: row.status,
        isLate: row.isLate,
        requestedEffectiveDate: toIsoDay(row.requestedEffectiveDate),
        effectiveDate: dayOut(row.effectiveDate),
        origin: 'TENANT_PORTAL',
        ...(attachmentSaved === undefined ? {} : { attachmentSaved })
      }
    });
  } catch (error) {
    logFailure('Journal d’audit du préavis non écrit', error, ctx, { noticeId });
  }

  const dto = (await toNoticeDtos(ctx, [row]))[0]!;
  return attachmentSaved === undefined ? dto : { ...dto, attachmentSaved };
}
