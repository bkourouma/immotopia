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
import { logAuditEvent } from '../../../services/audit-service';
import { AuditActionKey } from '../../../types/audit-types';
import { prisma } from '../../../utils/database';
import { logger } from '../../../utils/logger';
import { assertLeaseWritable } from '../lease-guards';
import { pathIdSchema } from '../notices/notice-schemas';
import type { LeaseSituation } from '../situation';
import { addMonthsUtc, startOfUtcDay, toIsoDay } from '../term-dates';
import { notifyManagersFromPortal } from './portal-shared';
import type { OwnerPortalCtx } from './portal-shared';
import {
  computeLeaseBatch,
  instructionForCurrentTerm,
  PORTAL_LEASE_SELECT,
  resolveRenterNames
} from './portal-lease-facts';
import type { PortalLeaseComputed, PortalLeaseRow } from './portal-lease-facts';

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
function instructionBlock(row: PortalLeaseRow, computed: PortalLeaseComputed, today: Date): InstructBlock {
  if (row.closed_at) return 'NOT_OPEN';
  if (row.status !== 'ACTIVE' && row.status !== 'SUSPENDED') return 'NOT_ACTIVE';
  if (!row.end_date) return 'NO_TERM';
  if (startOfUtcDay(row.end_date) < startOfUtcDay(today)) return 'TERM_PASSED';
  if (computed.instructionForTerm) return 'ALREADY_GIVEN';
  if (computed.situation !== 'UPCOMING' && computed.situation !== 'TACIT_RENEWAL_PLANNED') return 'SITUATION';
  return 'OK';
}

function toDto(row: PortalLeaseRow, computed: PortalLeaseComputed, renterName: string, today: Date): OwnerLeaseEnding {
  const instruction =
    row.owner_instruction && instructionForCurrentTerm(row)
      ? {
          value: row.owner_instruction,
          at: (row.owner_instruction_at ?? row.owner_instruction_end_date ?? new Date(0)).toISOString(),
          note: row.owner_instruction_note ?? null
        }
      : null;
  return {
    leaseId: row.id,
    leaseNumber: row.lease_number,
    propertyTitle: row.property.title,
    renterName,
    endDate: row.end_date ? toIsoDay(row.end_date) : null,
    daysRemaining: computed.daysRemaining,
    renewalMode: row.renewal_mode,
    situation: computed.situation,
    noticeDeadline: computed.noticeDeadline ? toIsoDay(computed.noticeDeadline) : null,
    instruction,
    canInstruct: instructionBlock(row, computed, today) === 'OK'
  };
}

async function buildDtos(tenantId: string, rows: PortalLeaseRow[], today: Date): Promise<OwnerLeaseEnding[]> {
  const [computed, names] = await Promise.all([
    computeLeaseBatch(tenantId, rows, today),
    resolveRenterNames(
      tenantId,
      rows.map(r => r.primary_renter_client_id)
    )
  ]);
  return rows.map(row =>
    toDto(row, computed.get(row.id)!, names.get(row.primary_renter_client_id) ?? t('Locataire'), today)
  );
}

export async function listOwnerLeaseEndings(ctx: OwnerPortalCtx): Promise<OwnerLeaseEnding[]> {
  if (ctx.propertyIds.length === 0) return [];
  const today = new Date();
  const horizon = addMonthsUtc(today, WINDOW_MONTHS);
  const past = addMonthsUtc(today, -WINDOW_MONTHS);

  const rows = await prisma.rentalLease.findMany({
    where: {
      tenant_id: ctx.tenantId,
      property_id: { in: ctx.propertyIds },
      closed_at: null,
      status: { in: ['ACTIVE', 'SUSPENDED', 'ENDED'] },
      end_date: { not: null, lte: horizon }
    },
    select: PORTAL_LEASE_SELECT,
    orderBy: { end_date: 'asc' }
  });

  // Fenêtre vérifiée aussi ici : un bail ENDED trop ancien sort de la liste.
  const inWindow = rows
    .filter(r => r.end_date && startOfUtcDay(r.end_date) <= horizon)
    .filter(r => r.status !== 'ENDED' || (r.end_date && startOfUtcDay(r.end_date) >= past))
    .sort((a, b) => a.end_date!.getTime() - b.end_date!.getTime());
  return buildDtos(ctx.tenantId, inWindow, today);
}

async function loadScopedLease(ctx: OwnerPortalCtx, leaseId: string): Promise<PortalLeaseRow> {
  const row = await prisma.rentalLease.findFirst({
    where: { id: leaseId, tenant_id: ctx.tenantId, property_id: { in: ctx.propertyIds } },
    select: PORTAL_LEASE_SELECT
  });
  if (!row) throw new NotFoundError(LEASE_NOT_FOUND);
  return row;
}

function decisionText(value: OwnerInstructionValue): string {
  if (value === 'RENEW') return t('renouveler le bail');
  if (value === 'REPOSSESS') return t('reprendre le bien');
  return t('s’en remettre à l’agence');
}

async function afterInstruction(ctx: OwnerPortalCtx, row: PortalLeaseRow, body: OwnerInstructionBody): Promise<void> {
  try {
    logAuditEvent({
      actorUserId: ctx.userId,
      tenantId: ctx.tenantId,
      actionKey: AuditActionKey.RENTAL_LEASE_UPDATED,
      entityType: 'RENTAL_LEASE',
      entityId: row.id,
      actorType: 'PORTAL',
      payload: {
        event: 'OWNER_INSTRUCTION',
        leaseNumber: row.lease_number,
        value: body.value,
        endDate: row.end_date ? toIsoDay(row.end_date) : null
      }
    });
  } catch (error) {
    logger.error('Journal d’audit de l’instruction du propriétaire en échec', { error, leaseId: row.id });
  }
  try {
    await notifyManagersFromPortal(prisma, {
      tenantId: ctx.tenantId,
      leaseId: row.id,
      key: 'OWNER_INSTRUCTION_RECEIVED',
      title: t('Instruction du propriétaire reçue'),
      body: t('Le propriétaire a donné son instruction pour le bail {{leaseNumber}} : {{decision}}.', {
        leaseNumber: row.lease_number,
        decision: decisionText(body.value)
      }),
      relatedEntityType: 'RentalLease',
      relatedEntityId: row.id
    });
  } catch (error) {
    logger.error('Notification des gestionnaires (instruction du propriétaire) en échec', {
      error,
      leaseId: row.id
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

export async function submitOwnerInstruction(
  ctx: OwnerPortalCtx,
  leaseIdParam: string,
  rawInput: unknown
): Promise<OwnerLeaseEnding> {
  const parsedId = pathIdSchema.safeParse(leaseIdParam);
  if (!parsedId.success || ctx.propertyIds.length === 0) throw new NotFoundError(LEASE_NOT_FOUND);
  const leaseId = parsedId.data;
  const body = ownerInstructionSchema.parse(rawInput);

  const row = await loadScopedLease(ctx, leaseId);
  await assertLeaseWritable(prisma, ctx.tenantId, leaseId);

  const today = new Date();
  const computed = (await computeLeaseBatch(ctx.tenantId, [row], today)).get(row.id)!;
  const block = instructionBlock(row, computed, today);
  if (block !== 'OK') throw new ConflictError(BLOCK_MESSAGE[block]);

  // Écriture conditionnelle (anti-course) : le terme lu doit toujours être le terme actuel,
  // et aucune instruction ne doit déjà valoir pour lui.
  const endDate = row.end_date as Date;
  const written = await prisma.rentalLease.updateMany({
    where: {
      id: leaseId,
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

  await afterInstruction(ctx, row, body);

  const fresh = await loadScopedLease(ctx, leaseId);
  return (await buildDtos(ctx.tenantId, [fresh], new Date()))[0];
}
