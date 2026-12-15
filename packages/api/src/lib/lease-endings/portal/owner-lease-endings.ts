/**
 * Fins de bail du portail propriétaire et instruction pour le terme (spec 053, lot 7,
 * contracts.md §10.2).
 *
 * Périmètre : les biens du propriétaire (`ctx.propertyIds`) dans l'agence résolue par le
 * middleware d'accès. Un bail hors périmètre ou d'une autre agence répond la même
 * `NotFoundError` qu'un bail inexistant. Les réponses sont construites champ par champ :
 * ni identifiant de locataire, ni loyer, ni e-mail ni téléphone.
 */
import { z } from 'zod';
import { t } from '../../../i18n';
import { ConflictError, NotFoundError } from '../../../middleware/error-middleware';
import { recordAuditEvent } from '../../../services/audit-service';
import { AuditActionKey } from '../../../types/audit-types';
import { prisma } from '../../../utils/database';
import type { PrismaTransactionClient } from '../../../utils/database';
import { logger } from '../../../utils/logger';
import { loadLeaseEndingCandidates } from '../lease-facts';
import type { LeaseEndingCandidate } from '../lease-facts';
import { assertLeaseWritable } from '../lease-guards';
import { notifyLeaseManagers } from '../manager-notify';
import { pathIdSchema } from '../notices/notice-schemas';
import type { LeaseSituation } from '../situation';
import { addMonthsUtc, startOfUtcDay, toIsoDay } from '../term-dates';
import { resolveRenterNames } from './portal-renter-names';
import type { OwnerPortalCtx } from './portal-shared';

const LEASE_NOT_FOUND = 'Bail introuvable.';
const WINDOW_MONTHS = 12;

export type OwnerInstructionValue = 'RENEW' | 'REPOSSESS' | 'AGENCY_DECIDES';

/** Forme exposée (identique au type `OwnerLeaseEnding` du service web). */
export interface OwnerLeaseEnding {
  leaseId: string;
  leaseNumber: string;
  propertyTitle: string;
  renterName: string;
  endDate: string | null;
  daysRemaining: number | null;
  renewalMode: 'TACIT' | 'EXPRESS_AGREEMENT' | 'NON_RENEWABLE' | null;
  situation: LeaseSituation;
  noticeDeadline: string | null;
  instruction: { value: OwnerInstructionValue; at: string; note: string | null } | null;
  canInstruct: boolean;
}

export const ownerInstructionSchema = z
  .object({
    value: z.enum(['RENEW', 'REPOSSESS', 'AGENCY_DECIDES']),
    note: z.string().max(1000).nullable().optional()
  })
  .strict();
export type OwnerInstructionBody = z.infer<typeof ownerInstructionSchema>;

type InstructBlock = 'OK' | 'NOT_OPEN' | 'NOT_ACTIVE' | 'NO_TERM' | 'TERM_PASSED' | 'ALREADY_GIVEN' | 'SITUATION';

/**
 * Règle unique de `canInstruct` et du refus de l'écriture : bail non clos, ACTIVE ou
 * SUSPENDED, terme non passé, aucune instruction pour ce terme, terme à venir sans
 * procédure en cours (situation UPCOMING ou TACIT_RENEWAL_PLANNED).
 */
function instructionBlock(row: LeaseEndingCandidate, today: Date): InstructBlock {
  if (row.closedAt) return 'NOT_OPEN';
  if (row.status !== 'ACTIVE' && row.status !== 'SUSPENDED') return 'NOT_ACTIVE';
  if (!row.endDate) return 'NO_TERM';
  if (startOfUtcDay(row.endDate) < startOfUtcDay(today)) return 'TERM_PASSED';
  if (row.ownerInstruction) return 'ALREADY_GIVEN';
  if (row.situation !== 'UPCOMING' && row.situation !== 'TACIT_RENEWAL_PLANNED') return 'SITUATION';
  return 'OK';
}

function toDto(row: LeaseEndingCandidate, renterName: string, today: Date): OwnerLeaseEnding {
  const instruction = row.ownerInstruction
    ? {
        value: row.ownerInstruction.value,
        at: (row.ownerInstruction.at ?? row.ownerInstruction.forEndDate).toISOString(),
        note: row.ownerInstruction.note ?? null
      }
    : null;
  return {
    leaseId: row.leaseId,
    leaseNumber: row.leaseNumber,
    propertyTitle: row.property.title,
    renterName,
    endDate: row.endDate ? toIsoDay(row.endDate) : null,
    daysRemaining: row.termDates.daysRemaining,
    renewalMode: row.renewalMode,
    situation: row.situation,
    noticeDeadline: row.termDates.noticeDeadline ? toIsoDay(row.termDates.noticeDeadline) : null,
    instruction,
    canInstruct: instructionBlock(row, today) === 'OK'
  };
}

/** Nom du locataire : celui du compte (chargeur de faits), sinon fiche CRM ou « Locataire ». */
async function renterNamesOf(tenantId: string, rows: LeaseEndingCandidate[]): Promise<Map<string, string>> {
  const unnamed = rows.filter(r => !r.renter.name.trim()).map(r => r.renter.clientId);
  return resolveRenterNames(tenantId, unnamed);
}

async function buildDtos(tenantId: string, rows: LeaseEndingCandidate[], today: Date): Promise<OwnerLeaseEnding[]> {
  if (rows.length === 0) return [];
  const fallback = await renterNamesOf(tenantId, rows);
  return rows.map(row =>
    toDto(row, row.renter.name.trim() || fallback.get(row.renter.clientId) || t('Locataire'), today)
  );
}

export async function listOwnerLeaseEndings(ctx: OwnerPortalCtx): Promise<OwnerLeaseEnding[]> {
  if (ctx.propertyIds.length === 0) return [];
  const today = new Date();
  const horizon = addMonthsUtc(today, WINDOW_MONTHS);
  const past = addMonthsUtc(today, -WINDOW_MONTHS);

  // Faits chargés par le chargeur du lot 1, borné à l'agence ; le périmètre du propriétaire
  // (ses biens, hors baux clos) est ajouté par `leaseWhere`, qui ne peut que restreindre.
  const { candidates } = await loadLeaseEndingCandidates(ctx.tenantId, {
    today,
    leaseWhere: {
      property_id: { in: ctx.propertyIds },
      closed_at: null,
      status: { in: ['ACTIVE', 'SUSPENDED', 'ENDED'] },
      end_date: { not: null, lte: horizon }
    }
  });

  // Fenêtre vérifiée aussi ici : un bail ENDED trop ancien sort de la liste.
  const inWindow = candidates
    .filter(r => r.endDate && startOfUtcDay(r.endDate) <= horizon)
    .filter(r => r.status !== 'ENDED' || (r.endDate && startOfUtcDay(r.endDate) >= past))
    .sort((a, b) => a.endDate!.getTime() - b.endDate!.getTime());
  return buildDtos(ctx.tenantId, inWindow, today);
}

/** Bail du périmètre du propriétaire (dans l'agence), clos ou archivé compris ; sinon 404. */
async function loadScopedLease(ctx: OwnerPortalCtx, leaseId: string, today: Date): Promise<LeaseEndingCandidate> {
  const { candidates } = await loadLeaseEndingCandidates(ctx.tenantId, {
    today,
    includeArchived: true,
    leaseWhere: { id: leaseId, property_id: { in: ctx.propertyIds } }
  });
  const row = candidates.find(c => c.leaseId === leaseId);
  if (!row) throw new NotFoundError(LEASE_NOT_FOUND);
  return row;
}

function decisionText(value: OwnerInstructionValue): string {
  if (value === 'RENEW') return t('renouveler le bail');
  if (value === 'REPOSSESS') return t('reprendre le bien');
  return t('s’en remettre à l’agence');
}

async function notifyInstruction(ctx: OwnerPortalCtx, row: LeaseEndingCandidate, body: OwnerInstructionBody) {
  try {
    await notifyLeaseManagers({
      tenantId: ctx.tenantId,
      leaseId: row.leaseId,
      key: 'OWNER_INSTRUCTION_RECEIVED',
      title: t('Instruction du propriétaire reçue'),
      body: t('Le propriétaire a donné son instruction pour le bail {{leaseNumber}} : {{decision}}.', {
        leaseNumber: row.leaseNumber,
        decision: decisionText(body.value)
      }),
      relatedEntity: { type: 'RentalLease', id: row.leaseId }
    });
  } catch (error) {
    logger.error('Notification des gestionnaires (instruction du propriétaire) en échec', {
      error,
      leaseId: row.leaseId
    });
  }
}

const BLOCK_MESSAGE: Record<Exclude<InstructBlock, 'OK'>, string> = {
  NOT_OPEN: 'Ce bail est clos : il est en lecture seule.',
  NOT_ACTIVE: 'Ce bail n’est plus en cours : aucune instruction ne peut être donnée.',
  NO_TERM: 'Ce bail n’a pas de terme : aucune instruction n’est attendue.',
  TERM_PASSED: 'Le terme de ce bail est passé : aucune instruction ne peut plus être donnée.',
  ALREADY_GIVEN: 'Une instruction a déjà été donnée pour ce terme.',
  SITUATION: 'Aucune instruction n’est attendue pour ce bail dans sa situation actuelle.'
};

/**
 * Garde « bail clos », contrôles, écriture conditionnelle (anti-course) et journal d'audit :
 * une seule transaction, la garde AVANT toute écriture. Sans trace d'audit, pas d'instruction.
 * Charge utile du journal : valeur et terme seulement (jamais la note libre du propriétaire).
 */
async function writeInstruction(
  ctx: OwnerPortalCtx,
  row: LeaseEndingCandidate,
  body: OwnerInstructionBody,
  today: Date
): Promise<void> {
  const endDate = row.endDate as Date;
  await prisma.$transaction(async (tx: PrismaTransactionClient) => {
    await assertLeaseWritable(tx, ctx.tenantId, row.leaseId);
    const block = instructionBlock(row, today);
    if (block !== 'OK') throw new ConflictError(BLOCK_MESSAGE[block]);

    // Le terme lu doit toujours être le terme actuel, et aucune instruction ne doit déjà valoir pour lui.
    const written = await tx.rentalLease.updateMany({
      where: {
        id: row.leaseId,
        tenant_id: ctx.tenantId,
        property_id: { in: ctx.propertyIds },
        closed_at: null,
        end_date: endDate,
        OR: [
          { owner_instruction: null },
          { owner_instruction_end_date: null },
          { owner_instruction_end_date: { not: endDate } }
        ]
      },
      data: {
        owner_instruction: body.value,
        owner_instruction_end_date: endDate,
        owner_instruction_at: new Date(),
        owner_instruction_note: body.note ?? null
      }
    });
    if (written.count === 0) throw new ConflictError(BLOCK_MESSAGE.ALREADY_GIVEN);

    await recordAuditEvent(tx, {
      actorUserId: ctx.userId,
      tenantId: ctx.tenantId,
      actionKey: AuditActionKey.OWNER_INSTRUCTION_GIVEN,
      entityType: 'RENTAL_LEASE',
      entityId: row.leaseId,
      actorType: 'PORTAL',
      payload: { value: body.value, endDate: toIsoDay(endDate) }
    });
  });
}

export async function submitOwnerInstruction(
  ctx: OwnerPortalCtx,
  leaseIdParam: string,
  rawInput: unknown
): Promise<OwnerLeaseEnding> {
  const parsedId = pathIdSchema.safeParse(leaseIdParam);
  if (!parsedId.success || ctx.propertyIds.length === 0) throw new NotFoundError(LEASE_NOT_FOUND);
  const leaseId = parsedId.data;
  const body = ownerInstructionSchema.parse(rawInput);

  const today = new Date();
  const row = await loadScopedLease(ctx, leaseId, today);
  await writeInstruction(ctx, row, body, today);
  await notifyInstruction(ctx, row, body);

  const fresh = await loadScopedLease(ctx, leaseId, new Date());
  return (await buildDtos(ctx.tenantId, [fresh], new Date()))[0];
}
