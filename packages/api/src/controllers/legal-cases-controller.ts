import { Request, Response } from 'express';
import { asyncHandler, ForbiddenError, NotFoundError, UnauthorizedError } from '../middleware/error-middleware';
import { t } from '../i18n';
import { parsePagination } from '../utils/pagination-helper';
import { getProcedureReference } from '../lib/lease-endings/procedure-reference';
import {
  closeLegalCaseSchema,
  createHearingSchema,
  createPaymentPlanSchema,
  journalQuerySchema,
  legalCostSchema,
  legalPartnerSchema,
  listLegalCasesQuerySchema,
  listLegalPartnersQuerySchema,
  openLegalCaseSchema,
  ownerConsentSchema,
  parsePathId,
  procedureReferenceQuerySchema,
  startOccupancyIndemnitySchema,
  updateHearingSchema,
  updateLegalCaseSchema,
  updateLegalStepSchema,
  updatePaymentPlanSchema
} from '../lib/lease-endings/legal/legal-schemas';
import {
  closeLegalCase,
  createLegalCost,
  createLegalHearing,
  deleteLegalCost,
  getLegalCase,
  getLegalCaseJournal,
  listLegalCases,
  openLegalCase,
  recordOwnerConsent,
  updateLegalCase,
  updateLegalCaseStep,
  updateLegalCost,
  updateLegalHearing,
  type LegalActor
} from '../services/legal-cases-service';
import { createLegalPartner, listLegalPartners, updateLegalPartner } from '../services/legal-partners-service';
import { createPaymentPlan, listPaymentPlans, updatePaymentPlan } from '../services/payment-plans-service';
import { enableOccupancyIndemnity, stopOccupancyIndemnity } from '../lib/lease-endings/legal/occupancy-indemnity';

/**
 * Contentieux, intervenants, échéancier et indemnité d'occupation — spec 053, contracts.md §4.
 *
 * Schémas zod stricts appelés en tête (`.parse()`), identifiants de chemin vérifiés
 * par `parsePathId` (mal formé = 404), erreurs typées des services remontées telles
 * quelles par `asyncHandler` : aucun `try/catch` ici. L'agence vient du contexte
 * posé par `requireTenantAccess`, l'utilisateur du jeton. Les routes sont déjà
 * gardées (droits `RENTAL_LITIGATION_*`) : ce fichier ne renvoie rien d'autre que
 * ce que les services lui donnent.
 */

function tenantIdOf(req: Request): string {
  // Jamais `req.params.tenantId` : seul le contexte posé par `requireTenantAccess` fait foi.
  const tenantId = req.tenantContext?.tenantId;
  if (!tenantId) throw new ForbiddenError();
  return tenantId;
}

function actorOf(req: Request): LegalActor {
  const userId = req.user?.userId;
  if (!userId) throw new UnauthorizedError();
  return { userId };
}

/** Code d'étape : 1 à 60 caractères MAJUSCULES, chiffres ou soulignement, sinon 404. */
function parseStepCode(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Z0-9_]{1,60}$/.test(value)) {
    throw new NotFoundError('Étape introuvable.');
  }
  return value;
}

const PAGE_OPTIONS = { defaultPage: 1, defaultLimit: 50, maxLimit: 1000 } as const;

// ---------------------------------------------------------------------------
// Dossiers
// ---------------------------------------------------------------------------

export const listLegalCasesHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = listLegalCasesQuerySchema.parse(req.query ?? {});
  const pagination = parsePagination(query, PAGE_OPTIONS);
  const result = await listLegalCases(tenantIdOf(req), query, pagination);
  res.json({ success: true, data: result.items, pagination: result.pagination, totals: result.totals });
});

export const openLegalCaseHandler = asyncHandler(async (req: Request, res: Response) => {
  const body = openLegalCaseSchema.parse(req.body ?? {});
  const leaseId = parsePathId(req.params.leaseId, 'Bail');
  const data = await openLegalCase(tenantIdOf(req), leaseId, body, actorOf(req));
  res.status(201).json({ success: true, data });
});

export const getLegalCaseHandler = asyncHandler(async (req: Request, res: Response) => {
  const caseId = parsePathId(req.params.caseId, 'Dossier');
  const data = await getLegalCase(tenantIdOf(req), caseId);
  res.json({ success: true, data });
});

export const updateLegalCaseHandler = asyncHandler(async (req: Request, res: Response) => {
  const body = updateLegalCaseSchema.parse(req.body ?? {});
  const caseId = parsePathId(req.params.caseId, 'Dossier');
  const data = await updateLegalCase(tenantIdOf(req), caseId, body, actorOf(req));
  res.json({ success: true, data });
});

export const updateLegalCaseStepHandler = asyncHandler(async (req: Request, res: Response) => {
  const body = updateLegalStepSchema.parse(req.body ?? {});
  const caseId = parsePathId(req.params.caseId, 'Dossier');
  const stepCode = parseStepCode(req.params.stepCode);
  const data = await updateLegalCaseStep(tenantIdOf(req), caseId, stepCode, body, actorOf(req));
  res.json({ success: true, data });
});

export const recordOwnerConsentHandler = asyncHandler(async (req: Request, res: Response) => {
  const body = ownerConsentSchema.parse(req.body ?? {});
  const caseId = parsePathId(req.params.caseId, 'Dossier');
  const data = await recordOwnerConsent(tenantIdOf(req), caseId, body, actorOf(req));
  res.json({ success: true, data });
});

export const createLegalHearingHandler = asyncHandler(async (req: Request, res: Response) => {
  const body = createHearingSchema.parse(req.body ?? {});
  const caseId = parsePathId(req.params.caseId, 'Dossier');
  const data = await createLegalHearing(tenantIdOf(req), caseId, body, actorOf(req));
  res.json({ success: true, data });
});

export const updateLegalHearingHandler = asyncHandler(async (req: Request, res: Response) => {
  const body = updateHearingSchema.parse(req.body ?? {});
  const caseId = parsePathId(req.params.caseId, 'Dossier');
  const hearingId = parsePathId(req.params.hearingId, 'Audience');
  const data = await updateLegalHearing(tenantIdOf(req), caseId, hearingId, body, actorOf(req));
  res.json({ success: true, data });
});

export const createLegalCostHandler = asyncHandler(async (req: Request, res: Response) => {
  const body = legalCostSchema.parse(req.body ?? {});
  const caseId = parsePathId(req.params.caseId, 'Dossier');
  const data = await createLegalCost(tenantIdOf(req), caseId, body, actorOf(req));
  res.json({ success: true, data });
});

export const updateLegalCostHandler = asyncHandler(async (req: Request, res: Response) => {
  const body = legalCostSchema.parse(req.body ?? {});
  const caseId = parsePathId(req.params.caseId, 'Dossier');
  const costId = parsePathId(req.params.costId, 'Frais');
  const data = await updateLegalCost(tenantIdOf(req), caseId, costId, body, actorOf(req));
  res.json({ success: true, data });
});

export const deleteLegalCostHandler = asyncHandler(async (req: Request, res: Response) => {
  const caseId = parsePathId(req.params.caseId, 'Dossier');
  const costId = parsePathId(req.params.costId, 'Frais');
  await deleteLegalCost(tenantIdOf(req), caseId, costId, actorOf(req));
  res.status(204).send();
});

export const closeLegalCaseHandler = asyncHandler(async (req: Request, res: Response) => {
  const body = closeLegalCaseSchema.parse(req.body ?? {});
  const caseId = parsePathId(req.params.caseId, 'Dossier');
  const data = await closeLegalCase(tenantIdOf(req), caseId, body, actorOf(req));
  res.json({ success: true, data: { legalCase: data.legalCase, exitId: data.exitId } });
});

export const getLegalCaseJournalHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = journalQuerySchema.parse(req.query ?? {});
  const caseId = parsePathId(req.params.caseId, 'Dossier');
  const pagination = parsePagination(query, PAGE_OPTIONS);
  const result = await getLegalCaseJournal(tenantIdOf(req), caseId, pagination);
  res.json({ success: true, data: result.items, pagination: result.pagination });
});

export const getLegalProcedureReferenceHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = procedureReferenceQuerySchema.parse(req.query ?? {});
  // Version inconnue : 400 levé par la bibliothèque du référentiel.
  const reference = getProcedureReference(query.version);
  const translate = <S extends { label: string }>(steps: S[]): S[] => steps.map(s => ({ ...s, label: t(s.label) }));
  const data = {
    ...reference,
    tracks: {
      HABITATION: translate(reference.tracks.HABITATION),
      PROFESSIONAL: translate(reference.tracks.PROFESSIONAL),
      ABANDONMENT: translate(reference.tracks.ABANDONMENT)
    }
  };
  res.json({ success: true, data });
});

// ---------------------------------------------------------------------------
// Échéancier amiable
// ---------------------------------------------------------------------------

export const createPaymentPlanHandler = asyncHandler(async (req: Request, res: Response) => {
  const body = createPaymentPlanSchema.parse(req.body ?? {});
  const leaseId = parsePathId(req.params.leaseId, 'Bail');
  const data = await createPaymentPlan(tenantIdOf(req), leaseId, body, actorOf(req));
  res.status(201).json({ success: true, data });
});

export const listPaymentPlansHandler = asyncHandler(async (req: Request, res: Response) => {
  const leaseId = parsePathId(req.params.leaseId, 'Bail');
  const data = await listPaymentPlans(tenantIdOf(req), leaseId);
  res.json({ success: true, data });
});

export const updatePaymentPlanHandler = asyncHandler(async (req: Request, res: Response) => {
  const body = updatePaymentPlanSchema.parse(req.body ?? {});
  const planId = parsePathId(req.params.planId, 'Échéancier');
  const data = await updatePaymentPlan(tenantIdOf(req), planId, body, actorOf(req));
  res.json({ success: true, data });
});

// ---------------------------------------------------------------------------
// Intervenants
// ---------------------------------------------------------------------------

export const listLegalPartnersHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = listLegalPartnersQuerySchema.parse(req.query ?? {});
  const pagination = parsePagination(query, PAGE_OPTIONS);
  const result = await listLegalPartners(tenantIdOf(req), query, pagination);
  res.json({ success: true, data: result.items, pagination: result.pagination });
});

export const createLegalPartnerHandler = asyncHandler(async (req: Request, res: Response) => {
  const body = legalPartnerSchema.parse(req.body ?? {});
  const data = await createLegalPartner(tenantIdOf(req), body);
  res.status(201).json({ success: true, data });
});

export const updateLegalPartnerHandler = asyncHandler(async (req: Request, res: Response) => {
  const body = legalPartnerSchema.parse(req.body ?? {});
  const partnerId = parsePathId(req.params.partnerId, 'Intervenant');
  const data = await updateLegalPartner(tenantIdOf(req), partnerId, body);
  res.json({ success: true, data });
});

// ---------------------------------------------------------------------------
// Indemnité d'occupation (H9)
// ---------------------------------------------------------------------------

export const startOccupancyIndemnityHandler = asyncHandler(async (req: Request, res: Response) => {
  const body = startOccupancyIndemnitySchema.parse(req.body ?? {});
  const leaseId = parsePathId(req.params.leaseId, 'Bail');
  const data = await enableOccupancyIndemnity(tenantIdOf(req), leaseId, body, actorOf(req));
  res.json({ success: true, data });
});

export const stopOccupancyIndemnityHandler = asyncHandler(async (req: Request, res: Response) => {
  const leaseId = parsePathId(req.params.leaseId, 'Bail');
  const data = await stopOccupancyIndemnity(tenantIdOf(req), leaseId, actorOf(req));
  res.json({ success: true, data });
});
