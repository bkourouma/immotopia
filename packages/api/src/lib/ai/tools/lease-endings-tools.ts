import { z } from 'zod';
import { t } from '../../../i18n';
import { BadRequestError, NotFoundError } from '../../../middleware/error-middleware';
import { listLeaseEndings } from '../../../services/lease-endings-service';
import { prisma } from '../../../utils/database';
import { loadLeaseEndingCandidates } from '../../lease-endings/lease-facts';
import { LEASE_SITUATIONS, type ListLeaseEndingsQuery } from '../../lease-endings/lease-endings-schemas';
import { computeLegalClaim } from '../../lease-endings/legal/claim';
import { getStepDefinition } from '../../lease-endings/procedure-reference';
import type { CopilotToolContext, CopilotToolDefinition } from '../contracts';
import { assertToolPermission, clampLimit, isoDay, MAX_TOOL_ITEMS, outcome } from './tool-utils';

/**
 * Outils de lecture de l'assistant pour les fins de bail et les contentieux
 * (spec 053, lot 8, contracts.md §8) : `lease_endings` et `legal_case_status`.
 *
 * Agence et utilisateur viennent du seul contexte d'exécution. Jamais renvoyés :
 * coordonnées, notes libres (instruction du propriétaire, dossier, clôture,
 * consentement, journal, contestation), intervenants juridiques (huissier,
 * avocat) et montants de provision.
 */

const LEASES_VIEW = 'RENTAL_LEASES_VIEW';
const LITIGATION_VIEW = 'RENTAL_LITIGATION_VIEW';

const PERIODS = ['30d', '60d', '90d', 'current_quarter', 'next_quarter', 'current_year'] as const;
const MODES = ['upcoming', 'lease', 'notices'] as const;
const OPEN_NOTICE_STATUSES = ['NOTIFIED', 'CONTESTED'] as const;
const OPEN_NOTICE_KINDS = ['LANDLORD_NOTICE', 'TENANT_NOTICE', 'TERMINATION_REQUEST'] as const;

const leaseHref = (tenantId: string, leaseId: string) =>
  `/tenant/${encodeURIComponent(tenantId)}/rental/leases/${encodeURIComponent(leaseId)}`;
const caseHref = (tenantId: string, caseId: string) =>
  `/tenant/${encodeURIComponent(tenantId)}/rental/legal-cases/${encodeURIComponent(caseId)}`;

const propertyLabel = (property: { internalReference?: string | null; title?: string | null } | null | undefined) =>
  property ? `${property.internalReference ?? ''} — ${property.title ?? ''}` : '';

// ---------------------------------------------------------------------------
// lease_endings
// ---------------------------------------------------------------------------

const leaseEndingsSchema = z
  .object({
    mode: z.enum(MODES),
    period: z.enum(PERIODS).optional(),
    withoutTacitRenewal: z.boolean().optional(),
    leaseId: z.string().guid().optional(),
    limit: z.number().int().min(1).max(MAX_TOOL_ITEMS).optional()
  })
  .strict();

async function upcomingEndings(input: z.infer<typeof leaseEndingsSchema>, ctx: CopilotToolContext) {
  const limit = clampLimit(input.limit);
  const period = input.period ?? '90d';
  // Même service que le tableau, tri de priorité. Le filtre « sans reconduction
  // tacite » passe par le filtre de situation du tableau (toutes sauf TACIT_RENEWAL_PLANNED).
  const query = {
    period,
    sort: 'priority',
    order: 'asc',
    ...(input.withoutTacitRenewal ? { situation: LEASE_SITUATIONS.filter(s => s !== 'TACIT_RENEWAL_PLANNED') } : {})
  } as unknown as ListLeaseEndingsQuery;
  const result = await listLeaseEndings(ctx.tenantId, query, { page: 1, limit });
  const items = result.data.slice(0, limit).map(row => ({
    leaseNumber: row.lease.leaseNumber,
    property: propertyLabel(row.lease.property),
    renter: row.lease.renter.name,
    endDate: row.endDate,
    daysRemaining: row.daysRemaining,
    situation: row.situation,
    expectedAction: row.expectedAction.code,
    actionDeadline: row.expectedAction.deadline,
    actionOverdue: row.expectedAction.overdue,
    noticeDeadline: row.noticeDeadline,
    balanceDue: row.balanceDue,
    currency: row.currency,
    href: leaseHref(ctx.tenantId, row.lease.id)
  }));
  for (const row of result.data.slice(0, limit)) ctx.seenLeaseIds.add(row.lease.id);
  const total = result.pagination.total;
  return outcome({
    mode: 'upcoming',
    period: result.period,
    withoutTacitRenewal: input.withoutTacitRenewal === true,
    total,
    count: items.length,
    truncated: items.length < total,
    counters: result.counters,
    items
  });
}

async function leaseEnding(input: z.infer<typeof leaseEndingsSchema>, ctx: CopilotToolContext) {
  if (!input.leaseId) throw new BadRequestError(t('Précisez le bail concerné (leaseId).'));
  const { candidates } = await loadLeaseEndingCandidates(ctx.tenantId, {
    leaseWhere: { id: input.leaseId },
    includeArchived: true
  });
  // Bail inexistant ou d'une autre agence : même réponse.
  const lease = candidates[0];
  if (!lease) throw new NotFoundError(t('Bail introuvable.'));
  ctx.seenLeaseIds.add(lease.leaseId);
  const canSeeCases = ctx.permissions.has(LITIGATION_VIEW);
  return outcome({
    mode: 'lease',
    leaseId: lease.leaseId,
    leaseNumber: lease.leaseNumber,
    status: lease.status,
    property: propertyLabel(lease.property),
    renter: lease.renter.name,
    leaseType: lease.leaseType,
    renewalMode: lease.renewalMode,
    endDate: isoDay(lease.endDate),
    daysRemaining: lease.termDates.daysRemaining,
    noticeDeadline: isoDay(lease.termDates.noticeDeadline),
    renewalRequestDeadline: isoDay(lease.termDates.renewalRequestDeadline),
    landlordResponseDeadline: isoDay(lease.termDates.landlordResponseDeadline),
    situation: lease.situation,
    expectedAction: lease.expectedAction.code,
    actionDeadline: lease.expectedAction.deadline,
    actionOverdue: lease.expectedAction.overdue,
    openNotice: lease.openNotice
      ? { id: lease.openNotice.id, effectiveDate: isoDay(lease.openNotice.effectiveDate) }
      : null,
    hasOpenExit: lease.openExitId !== null,
    hasOpenLegalCase: lease.openLegalCaseId !== null,
    ...(canSeeCases && lease.openLegalCaseId ? { openLegalCaseId: lease.openLegalCaseId } : {}),
    balanceDue: lease.balanceDue,
    currency: lease.currency,
    href: leaseHref(ctx.tenantId, lease.leaseId)
  });
}

async function openNotices(input: z.infer<typeof leaseEndingsSchema>, ctx: CopilotToolContext) {
  const limit = clampLimit(input.limit);
  const rows = await prisma.leaseNotice.findMany({
    where: {
      tenantId: ctx.tenantId,
      status: { in: [...OPEN_NOTICE_STATUSES] },
      kind: { in: [...OPEN_NOTICE_KINDS] },
      lease: { tenant_id: ctx.tenantId, closed_at: null }
    },
    select: {
      id: true,
      kind: true,
      status: true,
      reason: true,
      effectiveDate: true,
      isLate: true,
      contestationDeadline: true,
      lease: {
        select: {
          id: true,
          lease_number: true,
          property: { select: { internalReference: true, title: true } },
          primaryRenter: { select: { user: { select: { fullName: true } } } }
        }
      }
    },
    orderBy: [{ effectiveDate: 'asc' }, { id: 'asc' }],
    take: limit + 1
  });
  const page = rows.slice(0, limit);
  const items = page.map(notice => ({
    kind: notice.kind,
    status: notice.status,
    reason: notice.reason,
    effectiveDate: isoDay(notice.effectiveDate),
    isLate: notice.isLate,
    contestationDeadline: isoDay(notice.contestationDeadline),
    leaseNumber: notice.lease.lease_number,
    property: propertyLabel(notice.lease.property),
    renter: notice.lease.primaryRenter?.user?.fullName ?? null,
    href: leaseHref(ctx.tenantId, notice.lease.id)
  }));
  for (const notice of page) ctx.seenLeaseIds.add(notice.lease.id);
  return outcome({ mode: 'notices', count: items.length, truncated: rows.length > limit, items });
}

export const leaseEndingsTool: CopilotToolDefinition<typeof leaseEndingsSchema> = {
  name: 'lease_endings',
  description:
    "Répond aux questions sur les fins de bail (lecture seule, rien n'est modifié). mode « upcoming » : baux qui arrivent à échéance sur une période (30d, 60d, 90d par défaut, current_quarter, next_quarter, current_year), par priorité, avec situation, action attendue, date limite et solde dû ; withoutTacitRenewal exclut les baux dont la reconduction tacite est prévue (« quels baux finissent ce trimestre sans reconduction tacite ? »). mode « lease » : la situation d'un bail précis (leaseId obligatoire). mode « notices » : les congés notifiés ou contestés en cours. Renvoie au plus 10 lignes, sans coordonnées ni notes internes.",
  inputSchema: leaseEndingsSchema,
  jsonSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['mode'],
    properties: {
      mode: {
        type: 'string',
        enum: [...MODES],
        description: 'upcoming = échéances à venir ; lease = un bail précis ; notices = congés en cours.'
      },
      period: { type: 'string', enum: [...PERIODS], description: 'Période du mode upcoming (défaut 90d).' },
      withoutTacitRenewal: {
        type: 'boolean',
        description: 'Mode upcoming : exclut les baux dont la reconduction tacite est prévue.'
      },
      leaseId: { type: 'string', format: 'uuid', description: 'Identifiant du bail (obligatoire en mode lease).' },
      limit: { type: 'integer', minimum: 1, maximum: MAX_TOOL_ITEMS }
    }
  },
  requiredPermission: LEASES_VIEW,
  feature: 'RENTAL',
  kind: 'read',
  async execute(input, ctx) {
    assertToolPermission(ctx, LEASES_VIEW);
    if (input.mode === 'lease') return leaseEnding(input, ctx);
    if (input.mode === 'notices') return openNotices(input, ctx);
    return upcomingEndings(input, ctx);
  }
};

// ---------------------------------------------------------------------------
// legal_case_status
// ---------------------------------------------------------------------------

const legalCaseSchema = z
  .object({
    leaseId: z.string().guid().optional(),
    caseId: z.string().guid().optional(),
    status: z.enum(['OPEN', 'CLOSED']).optional(),
    limit: z.number().int().min(1).max(MAX_TOOL_ITEMS).optional()
  })
  .strict();

function stepLabel(version: string, track: Parameters<typeof getStepDefinition>[1], code: string | null) {
  if (!code) return null;
  try {
    const label = getStepDefinition(version, track, code)?.label;
    return label ? t(label) : code;
  } catch {
    return code; // version de trame inconnue : le code reste lisible
  }
}

export const legalCaseStatusTool: CopilotToolDefinition<typeof legalCaseSchema> = {
  name: 'legal_case_status',
  description:
    "Donne l'état des dossiers contentieux locatifs (impayés, déguerpissement) en lecture seule : phase, étape en cours, prochaine échéance, prochaine audience, créance courante et accord du propriétaire. Filtres facultatifs : bail (leaseId), dossier précis (caseId), statut OPEN (défaut) ou CLOSED. Ne renvoie ni notes, ni intervenants juridiques, ni provisions. Au plus 10 dossiers.",
  inputSchema: legalCaseSchema,
  jsonSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      leaseId: { type: 'string', format: 'uuid', description: "Identifiant d'un bail de l'agence." },
      caseId: { type: 'string', format: 'uuid', description: "Identifiant d'un dossier : un seul dossier détaillé." },
      status: {
        type: 'string',
        enum: ['OPEN', 'CLOSED'],
        description: 'Défaut OPEN (sans effet par défaut si caseId).'
      },
      limit: { type: 'integer', minimum: 1, maximum: MAX_TOOL_ITEMS }
    }
  },
  requiredPermission: LEASES_VIEW,
  additionalPermissions: [LITIGATION_VIEW],
  feature: 'RENTAL',
  kind: 'read',
  async execute(input, ctx) {
    assertToolPermission(ctx, LEASES_VIEW);
    assertToolPermission(ctx, LITIGATION_VIEW);
    const limit = input.caseId ? 1 : clampLimit(input.limit);
    // Un dossier demandé par son identifiant est trouvé quel que soit son statut,
    // sauf si l'appelant en précise un.
    const status = input.status ?? (input.caseId ? undefined : 'OPEN');
    const rows = await prisma.legalCase.findMany({
      where: {
        tenantId: ctx.tenantId,
        lease: { tenant_id: ctx.tenantId },
        ...(status ? { status } : {}),
        ...(input.leaseId ? { leaseId: input.leaseId } : {}),
        ...(input.caseId ? { id: input.caseId } : {})
      },
      select: {
        id: true,
        reference: true,
        leaseId: true,
        reason: true,
        track: true,
        procedureVersion: true,
        phase: true,
        status: true,
        outcome: true,
        currentStepCode: true,
        nextDeadline: true,
        ownerConsentStatus: true,
        lease: {
          select: {
            lease_number: true,
            currency: true,
            property: { select: { internalReference: true, title: true } },
            primaryRenter: { select: { user: { select: { fullName: true } } } }
          }
        },
        hearings: {
          where: { tenantId: ctx.tenantId, result: 'PENDING' },
          orderBy: { scheduledAt: 'asc' },
          take: 1,
          select: { scheduledAt: true }
        }
      },
      orderBy: [{ nextDeadline: { sort: 'asc', nulls: 'last' } }, { reference: 'asc' }],
      take: limit + 1
    });
    if (input.caseId && rows.length === 0) throw new NotFoundError(t('Dossier introuvable.'));
    const page = rows.slice(0, limit);
    const claims = await Promise.all(
      page.map(row => computeLegalClaim(prisma, ctx.tenantId, row.leaseId, { legalCaseId: row.id }))
    );
    const items = page.map((row, index) => ({
      reference: row.reference,
      leaseNumber: row.lease.lease_number,
      property: propertyLabel(row.lease.property),
      renter: row.lease.primaryRenter?.user?.fullName ?? null,
      reason: row.reason,
      track: row.track,
      phase: row.phase,
      status: row.status,
      outcome: row.outcome,
      currentStep: stepLabel(row.procedureVersion, row.track, row.currentStepCode),
      nextDeadline: isoDay(row.nextDeadline),
      nextHearing: isoDay(row.hearings[0]?.scheduledAt),
      currentClaim: claims[index].total,
      currency: row.lease.currency,
      ownerConsent: row.ownerConsentStatus,
      href: caseHref(ctx.tenantId, row.id)
    }));
    for (const row of page) ctx.seenLeaseIds.add(row.leaseId);
    return outcome({ count: items.length, truncated: rows.length > limit, items });
  }
};

export const leaseEndingTools: CopilotToolDefinition[] = [
  leaseEndingsTool as unknown as CopilotToolDefinition,
  legalCaseStatusTool as unknown as CopilotToolDefinition
];
