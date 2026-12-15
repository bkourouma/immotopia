/**
 * Dossiers contentieux du portail propriétaire et accord avant la phase judiciaire
 * (spec 053, lot 7, contracts.md §10.2, H7).
 *
 * Périmètre : dossiers OPEN de l'agence portant sur un bail d'un bien du propriétaire.
 * Un dossier hors périmètre, d'une autre agence ou mal formé répond la même
 * `NotFoundError`. Réponses construites champ par champ avec un `select` explicite :
 * JAMAIS de note, de donnée libre, de juridiction ou numéro de rôle, d'intervenant,
 * de journal, de provision, de montant de frais individuel ni d'identité du locataire.
 */
import { z } from 'zod';
import { t } from '../../../i18n';
import { AppError, ConflictError, NotFoundError } from '../../../middleware/error-middleware';
import { recordAuditEvent } from '../../../services/audit-service';
import { AuditActionKey } from '../../../types/audit-types';
import { prisma } from '../../../utils/database';
import type { PrismaTransactionClient } from '../../../utils/database';
import { logger } from '../../../utils/logger';
import { assertLeaseWritable } from '../lease-guards';
import { notifyLeaseManagers } from '../manager-notify';
import { pathIdSchema } from '../notices/notice-schemas';
import { getStepDefinition } from '../procedure-reference';
import { centsToMoney, computeLegalClaim, toCents } from '../legal/claim';
import { ownerDocumentLink } from './portal-shared';
import type { OwnerPortalCtx, PortalDocumentLink } from './portal-shared';

const CASE_NOT_FOUND = 'Dossier contentieux introuvable.';

export type OwnerConsentStatus = 'NOT_REQUIRED' | 'PENDING' | 'GRANTED' | 'REFUSED';

/** Forme exposée (identique au type `OwnerLegalCase` du service web). */
export interface OwnerLegalCase {
  id: string;
  reference: string;
  leaseNumber: string;
  propertyTitle: string;
  phase: 'AMICABLE' | 'PRELIMINARY' | 'JUDICIAL' | 'ENFORCEMENT' | 'CLOSING';
  currentStepLabel: string | null;
  nextDeadline: string | null;
  costsTotal: string;
  currentClaim: string;
  currency: string;
  ownerConsentStatus: OwnerConsentStatus;
  /** Dossier clos : en lecture seule, aucun accord ne peut plus être donné ni refusé. */
  closed: boolean;
  followupSheet: PortalDocumentLink | null;
}

export interface OwnerLegalCaseDetail extends OwnerLegalCase {
  steps: Array<{
    label: string;
    phase: OwnerLegalCase['phase'];
    status: 'TODO' | 'IN_PROGRESS' | 'DONE' | 'NOT_APPLICABLE';
    dueDate: string | null;
    doneAt: string | null;
  }>;
  hearings: Array<{ scheduledAt: string; result: string }>;
}

export const ownerConsentSchema = z
  .object({
    decision: z.enum(['GRANTED', 'REFUSED']),
    note: z.string().max(1000).nullable().optional(),
    confirm: z.literal(true)
  })
  .strict();
export type OwnerConsentBody = z.infer<typeof ownerConsentSchema>;

const OWNER_CASE_SELECT = {
  id: true,
  leaseId: true,
  reference: true,
  procedureVersion: true,
  track: true,
  phase: true,
  currentStepCode: true,
  nextDeadline: true,
  ownerConsentStatus: true,
  status: true,
  lease: { select: { lease_number: true, currency: true, property: { select: { title: true } } } }
} as const;

type OwnerCaseRow = {
  id: string;
  leaseId: string;
  reference: string;
  procedureVersion: string;
  track: Parameters<typeof getStepDefinition>[1];
  phase: OwnerLegalCase['phase'];
  currentStepCode: string | null;
  nextDeadline: Date | null;
  ownerConsentStatus: OwnerConsentStatus;
  status: 'OPEN' | 'CLOSED';
  lease: { lease_number: string; currency: string; property: { title: string } };
};

const dayOf = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);

function stepLabelOf(row: Pick<OwnerCaseRow, 'procedureVersion' | 'track'>, code: string): string | null {
  try {
    const def = getStepDefinition(row.procedureVersion, row.track, code);
    return def ? t(def.label) : null;
  } catch {
    // Version de référentiel disparue : pas de libellé, jamais le code brut.
    return null;
  }
}

async function summaries(tenantId: string, rows: OwnerCaseRow[]): Promise<OwnerLegalCase[]> {
  if (rows.length === 0) return [];
  const ids = rows.map(r => r.id);

  const [costs, sheets, claims] = await Promise.all([
    prisma.legalCaseCost.findMany({
      where: { tenantId, legalCaseId: { in: ids }, recoverableFromTenant: true },
      select: { legalCaseId: true, amount: true }
    }),
    prisma.rentalDocument.findMany({
      where: {
        tenant_id: tenantId,
        legal_case_id: { in: ids },
        origin: 'GENERATED',
        status: 'FINAL',
        generated_doc_type: 'LEGAL_CASE_FOLLOWUP_SHEET',
        visible_to_owner: true
      },
      select: { id: true, legal_case_id: true, created_at: true },
      orderBy: { created_at: 'desc' }
    }),
    Promise.all(rows.map(r => computeLegalClaim(prisma, tenantId, r.leaseId, { legalCaseId: r.id })))
  ]);

  const costCents = new Map<string, number>();
  for (const c of costs) costCents.set(c.legalCaseId, (costCents.get(c.legalCaseId) ?? 0) + toCents(c.amount));
  const sheetOf = new Map<string, string>();
  for (const s of [...sheets].sort((a, b) => b.created_at.getTime() - a.created_at.getTime())) {
    if (s.legal_case_id && !sheetOf.has(s.legal_case_id)) sheetOf.set(s.legal_case_id, s.id);
  }

  return rows.map((row, i) => {
    const sheetId = sheetOf.get(row.id);
    return {
      id: row.id,
      reference: row.reference,
      leaseNumber: row.lease.lease_number,
      propertyTitle: row.lease.property.title,
      phase: row.phase,
      currentStepLabel: row.currentStepCode ? stepLabelOf(row, row.currentStepCode) : null,
      nextDeadline: dayOf(row.nextDeadline),
      costsTotal: centsToMoney(costCents.get(row.id) ?? 0),
      currentClaim: claims[i].total,
      currency: row.lease.currency,
      ownerConsentStatus: row.ownerConsentStatus,
      closed: row.status !== 'OPEN',
      followupSheet: sheetId ? ownerDocumentLink(sheetId) : null
    };
  });
}

function scopeWhere(ctx: OwnerPortalCtx) {
  return { tenantId: ctx.tenantId, lease: { property_id: { in: ctx.propertyIds } } };
}

export async function listOwnerLegalCases(ctx: OwnerPortalCtx): Promise<OwnerLegalCase[]> {
  if (ctx.propertyIds.length === 0) return [];
  const rows = (await prisma.legalCase.findMany({
    where: { ...scopeWhere(ctx), status: 'OPEN' },
    select: OWNER_CASE_SELECT,
    orderBy: { nextDeadline: { sort: 'asc', nulls: 'last' } }
  })) as unknown as OwnerCaseRow[];

  const ordered = [...rows].sort((a, b) => {
    if (a.nextDeadline && b.nextDeadline) return a.nextDeadline.getTime() - b.nextDeadline.getTime();
    if (a.nextDeadline) return -1;
    if (b.nextDeadline) return 1;
    return 0;
  });
  return summaries(ctx.tenantId, ordered);
}

async function loadScopedCase(ctx: OwnerPortalCtx, caseIdParam: string): Promise<OwnerCaseRow> {
  const parsed = pathIdSchema.safeParse(caseIdParam);
  if (!parsed.success || ctx.propertyIds.length === 0) throw new NotFoundError(CASE_NOT_FOUND);
  const row = (await prisma.legalCase.findFirst({
    where: { id: parsed.data, ...scopeWhere(ctx) },
    select: OWNER_CASE_SELECT
  })) as unknown as OwnerCaseRow | null;
  if (!row) throw new NotFoundError(CASE_NOT_FOUND);
  return row;
}

export async function getOwnerLegalCase(ctx: OwnerPortalCtx, caseIdParam: string): Promise<OwnerLegalCaseDetail> {
  const row = await loadScopedCase(ctx, caseIdParam);
  const [summary] = await summaries(ctx.tenantId, [row]);

  const [steps, hearings] = await Promise.all([
    prisma.legalCaseStep.findMany({
      where: { tenantId: ctx.tenantId, legalCaseId: row.id, status: { not: 'NOT_APPLICABLE' } },
      select: { code: true, phase: true, status: true, dueDate: true, doneAt: true, position: true },
      orderBy: { position: 'asc' }
    }),
    prisma.legalCaseHearing.findMany({
      where: { tenantId: ctx.tenantId, legalCaseId: row.id },
      select: { scheduledAt: true, result: true },
      orderBy: { scheduledAt: 'asc' }
    })
  ]);

  return {
    ...summary,
    steps: steps
      .filter(s => s.status !== 'NOT_APPLICABLE')
      .sort((a, b) => a.position - b.position)
      .map(s => ({
        label: stepLabelOf(row, s.code) ?? t('Étape de la procédure'),
        phase: s.phase,
        status: s.status,
        dueDate: dayOf(s.dueDate),
        doneAt: s.doneAt ? s.doneAt.toISOString() : null
      })),
    hearings: hearings.map(h => ({ scheduledAt: h.scheduledAt.toISOString(), result: h.result }))
  };
}

async function notifyConsent(
  ctx: OwnerPortalCtx,
  found: { id: string; leaseId: string; reference: string },
  decision: OwnerConsentBody['decision']
): Promise<void> {
  try {
    await notifyLeaseManagers({
      tenantId: ctx.tenantId,
      leaseId: found.leaseId,
      key: 'OWNER_INSTRUCTION_RECEIVED',
      title: t('Réponse du propriétaire reçue'),
      body:
        decision === 'GRANTED'
          ? t('Le propriétaire a donné son accord pour la suite de la procédure du dossier {{reference}}.', {
              reference: found.reference
            })
          : t('Le propriétaire a refusé la suite de la procédure du dossier {{reference}}.', {
              reference: found.reference
            }),
      relatedEntity: { type: 'LegalCase', id: found.id }
    });
  } catch (error) {
    logger.error('Notification des gestionnaires (accord du propriétaire) en échec', { error, caseId: found.id });
  }
}

export async function submitOwnerConsent(
  ctx: OwnerPortalCtx,
  caseIdParam: string,
  rawInput: unknown
): Promise<OwnerLegalCase> {
  const parsedId = pathIdSchema.safeParse(caseIdParam);
  if (!parsedId.success || ctx.propertyIds.length === 0) throw new NotFoundError(CASE_NOT_FOUND);
  const caseId = parsedId.data;
  const body = ownerConsentSchema.parse(rawInput);

  const found = await prisma.$transaction(async (tx: PrismaTransactionClient) => {
    const current = await tx.legalCase.findFirst({
      where: { id: caseId, ...scopeWhere(ctx) },
      select: { id: true, leaseId: true, reference: true, status: true, ownerConsentStatus: true }
    });
    if (!current) throw new NotFoundError(CASE_NOT_FOUND);
    await assertLeaseWritable(tx, ctx.tenantId, current.leaseId);
    if (current.status !== 'OPEN') {
      throw new AppError('Ce dossier est clos : il est en lecture seule.', 409, 'LEGAL_CASE_CLOSED');
    }
    if (current.ownerConsentStatus !== 'PENDING') {
      throw new ConflictError('Aucun accord n’est attendu pour ce dossier.');
    }

    const written = await tx.legalCase.updateMany({
      where: { id: caseId, tenantId: ctx.tenantId, ownerConsentStatus: 'PENDING', status: 'OPEN' },
      data: {
        ownerConsentStatus: body.decision,
        ownerConsentAt: new Date(),
        ownerConsentVia: 'OWNER_PORTAL',
        ownerConsentNote: body.note ?? null
      }
    });
    if (written.count === 0) throw new ConflictError('Aucun accord n’est attendu pour ce dossier.');

    await tx.legalCaseJournalEntry.create({
      data: {
        tenantId: ctx.tenantId,
        legalCaseId: caseId,
        kind: body.decision === 'GRANTED' ? 'CONSENT_GRANTED' : 'CONSENT_REFUSED',
        userId: ctx.userId,
        data: { via: 'OWNER_PORTAL' }
      }
    });
    // Audit dans la même transaction (même format que `recordOwnerConsent`) : identifiants et
    // décision en énumération, jamais la note libre.
    await recordAuditEvent(tx, {
      actorUserId: ctx.userId,
      tenantId: ctx.tenantId,
      actionKey: AuditActionKey.LEGAL_CASE_OWNER_CONSENT_RECORDED,
      entityType: 'LEGAL_CASE',
      entityId: caseId,
      actorType: 'PORTAL',
      payload: {
        caseId,
        leaseId: current.leaseId,
        decision: body.decision,
        previousStatus: current.ownerConsentStatus,
        via: 'OWNER_PORTAL',
        documentId: null
      }
    });
    return { id: current.id, leaseId: current.leaseId, reference: current.reference };
  });

  await notifyConsent(ctx, found, body.decision);

  const row = await loadScopedCase(ctx, caseId);
  return (await summaries(ctx.tenantId, [row]))[0];
}
