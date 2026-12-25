import { Request, Response } from 'express';
import { runInFrench, t } from '../i18n';
import { listMeetingsPage } from '../lib/syndics/meeting-reads';
import { closeMeetingRoom } from '../lib/syndics/meeting-visio';
import * as path from 'path';
import { assertUploadMatchesDeclaredType } from '../utils/file-signature';
import { prisma } from '../utils/database';
import * as fs from 'fs/promises';
import {
  listSyndicatesByTenant,
  getSyndicateWithLotsAndStats,
  buildSyndicateLotsSearchWhere,
  createSyndicateWithDefaults,
  createSyndicateLot,
  computeLotSharesWarnings,
  importLotsFromPropertiesBySyndicate,
  updateSyndicateLotByTenant,
  deleteSyndicateLotByTenant,
  addLotTenantBySyndicate,
  deactivateLotTenantAssignmentBySyndicate,
  updateSyndicateByTenant,
  deleteEmptySyndicateByTenant,
  listChargeCallsBySyndicate,
  countPaymentRemindersBySyndicate,
  countLatePaymentPenaltiesBySyndicate,
  countPaymentSchedulesBySyndicate,
  summarizeChargeCallsBySyndicate,
  countOwnerAccountTransactionsByLot,
  getChargeCallByTenant,
  createChargeCallAndUpdateStatus,
  recordChargePaymentWithStatusUpdate,
  listMeetingsBySyndicate,
  getMeetingByTenant,
  updateMeetingByTenant,
  addResolutionToMeeting,
  deleteResolutionFromMeeting,
  castVoteAndRecomputeResolutionCounters,
  listMeetingProxiesByTenant,
  createMeetingProxyByTenant,
  deleteMeetingProxyByTenant,
  listServiceProvidersBySyndicate,
  createServiceProvider,
  updateServiceProviderByTenant,
  deleteServiceProviderByTenant,
  listMaintenanceContractsBySyndicate,
  linkMaintenanceContractBySyndicate,
  listLinkedMaintenanceContractsBySyndicate,
  createMaintenanceContract,
  getMaintenanceContractByTenant,
  updateMaintenanceContractByTenant,
  deleteMaintenanceContractByTenant,
  listDocumentsBySyndicate,
  createDocumentForSyndicate,
  updateDocumentForSyndicate,
  getFinanceSummaryBySyndicate,
  listCommonAssetsBySyndicate,
  listOverdueDashboardBySyndicate,
  listPaymentRemindersBySyndicate,
  createManualReminderForChargeCall,
  runReminderBatchForSyndicate,
  previewReminderBatchForSyndicate,
  listLatePaymentPenaltiesBySyndicate,
  listPaymentSchedulesBySyndicate,
  createLatePaymentPenaltyForChargeCall,
  waiveLatePaymentPenaltyByTenant,
  createPaymentScheduleForChargeCall,
  createOwnerAccountAdjustmentByLot,
  getOwnerAccountByLot,
  getOwnerAccountStatementByLot,
  listOwnerAccountTransactionsByLot,
  createChartOfAccountBySyndicate,
  loadSyndicChartTemplateBySyndicate,
  listAccountingJournalsBySyndicate,
  createAccountingJournalBySyndicate,
  createJournalEntryBySyndicate,
  lockJournalEntryBySyndicate,
  listBudgetsBySyndicate,
  createBudgetBySyndicate,
  updateBudgetBySyndicate,
  recomputeBudgetAllocationsByBudget,
  listChargeCallBatchesBySyndicate,
  createChargeCallBatchBySyndicate,
  generateChargeCallsFromBudget,
  listLotOwnerProfilesBySyndicate,
  listIncompleteOwnerSharesBySyndicate,
  createLotOwnerProfileBySyndicate,
  updateLotOwnerProfileBySyndicate,
  listLotTenantProfilesBySyndicate,
  createLotTenantProfileBySyndicate,
  updateLotTenantProfileBySyndicate,
  linkMaintenanceRequestBySyndicate,
  listIncidentsBySyndicate,
  createIncidentBySyndicate,
  updateIncidentBySyndicate,
  addIncidentImputationBySyndicate,
  listFundsBySyndicate,
  createSyndicateFundBySyndicate,
  renameSyndicateFundByTenant,
  adjustSyndicateFundBalanceByTenant
} from '../lib/syndics/queries';
import {
  paginationQuerySchema,
  meetingsListQuerySchema,
  createSyndicateSchema,
  createLotSchema,
  importLotsFromPropertiesSchema,
  updateLotSchema,
  updateSyndicateSchema,
  createChargeCallSchema,
  createChargeCallBatchSchema,
  createBudgetSchema,
  updateBudgetSchema,
  generateBudgetChargeCallsSchema,
  budgetListQuerySchema,
  createLotOwnerProfileSchema,
  updateLotOwnerProfileSchema,
  createLotTenantProfileSchema,
  updateLotTenantProfileSchema,
  createLotTenantAssignmentSchema,
  linkMaintenanceRequestSchema,
  linkMaintenanceContractSchema,
  createIncidentSchema,
  updateIncidentSchema,
  createIncidentImputationSchema,
  createChargePaymentSchema,
  createMeetingSchema,
  updateMeetingSchema,
  createResolutionSchema,
  castVoteSchema,
  createMeetingProxySchema,
  createAgendaItemSchema,
  updateAgendaItemSchema,
  createServiceProviderSchema,
  updateServiceProviderSchema,
  createContractSchema,
  createDocumentSchema,
  updateDocumentSchema,
  updateContractSchema,
  createManualReminderSchema,
  createPenaltyRequestSchema,
  waivePenaltySchema,
  createScheduleRequestSchema,
  createOwnerAccountAdjustmentSchema,
  ownerAccountStatementQuerySchema,
  ownerAccountTransactionListQuerySchema,
  chargeCallListQuerySchema,
  chargeCallBatchListQuerySchema,
  paymentReminderListQuerySchema,
  latePenaltyListQuerySchema,
  paymentScheduleListQuerySchema,
  createChartOfAccountSchema,
  createAccountingJournalSchema,
  createJournalEntrySchema,
  lockJournalEntrySchema,
  createSyndicateFundSchema,
  renameSyndicateFundSchema,
  adjustSyndicateFundBalanceSchema,
  syndicLotsQuerySchema,
  profileLotFilterQuerySchema,
  incidentListQuerySchema
} from '../lib/syndics/schemas';
import { notifyChargeCall, notifyMeetingConvocation } from '../lib/syndics/notifications';
import { hasMeetingConvocationBeenSent } from '../lib/syndics/meeting-convocation-status';
import { deliverReminderNotification } from '../lib/syndics/reminder-delivery';
import { badRequest, conflict, notFound, unprocessableEntity } from '../lib/errors';
import { logger } from '../utils/logger';
import { runWithTenantContext } from '../utils/tenant-context';
import {
  IDEMPOTENCY_KEY_MAX_LENGTH,
  meetingCreationIdempotencyStore,
  meetingResolutionIdempotencyStore,
  fingerprintBody
} from '../utils/idempotency';
import { asyncHandler } from '../middleware/error-middleware';
import { presentSyndicateLots } from '../lib/syndics/lot-owner';
import { applyFieldModes } from '../lib/form-settings/apply';
import { getEffectiveFieldModes } from '../lib/form-settings/service';
import { buildMeetingMinutesDocx } from '../lib/syndics/minutes-generator';
import {
  addAgendaItemGuarded,
  createMeetingForTenant,
  deleteAgendaItemGuarded,
  updateAgendaItemGuarded
} from '../lib/syndics/meeting-writes';
import { buildOwnerAccountStatementPdf } from '../lib/syndics/owner-account-statement';
import { resolveDocumentBranding } from '../lib/documents/document-branding';
import { toSyndicateResponse } from '../lib/documents/syndicate-branding-view';
import {
  getSyndicateDocumentFileForTenant,
  syndicateDocumentFileUrl,
  syndicateDocumentsDir
} from '../lib/syndics/document-files';
import { parsePagination } from '../utils/pagination-helper';

/** Pagination des listes de recherche serveur : page de 20 par défaut, 100 au plus. */
const LIST_PAGINATION = { defaultPage: 1, defaultLimit: 20, maxLimit: 100 };

function buildListPagination(pagination: { page: number; limit: number }, total: number) {
  return {
    page: pagination.page,
    limit: pagination.limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / pagination.limit))
  };
}
import { logAuditEvent } from '../services/audit-service';
import { AuditActionKey } from '../types/audit-types';

export const listSyndicsHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la liste des coproprietes');
  }

  // Ecart recette (lot syndic-ecarts, T1) : `page`/`limit` valides ici (400
  // sur une valeur non entiere, < 1 ou un `limit` > 100) plutot que
  // coerces en silence vers la valeur par defaut.
  const { page, limit } = paginationQuerySchema.parse(req.query);
  const { items, total, totalPages } = await listSyndicatesByTenant(tenantId, { page, limit });

  res.json({
    success: true,
    data: items.map(toSyndicateResponse),
    pagination: { page, limit, total, totalPages }
  });
});

export const createSyndicHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la creation de copropriete');
  }

  const parsed = createSyndicateSchema.parse(req.body);
  const syndic = await createSyndicateWithDefaults(tenantId, parsed);

  res.status(201).json({
    success: true,
    data: toSyndicateResponse(syndic)
  });
});

export const getSyndicHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicId = req.params.syndicId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour le detail de copropriete');
  }

  const syndic = await getSyndicateWithLotsAndStats(tenantId, syndicId);

  if (!syndic) {
    throw notFound(t('Copropriété introuvable ou inaccessible'));
  }

  // Memes lots que `GET .../lots` : proprietaires actuels et etat d'acces au portail (« Résumé des lots »).
  const response = toSyndicateResponse(syndic);
  res.json({
    success: true,
    data: syndic.lots ? { ...response, lots: presentSyndicateLots(syndic.lots) } : response
  });
});

export const updateSyndicHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicId = req.params.syndicId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la mise a jour de copropriete');
  }

  const parsed = updateSyndicateSchema.parse(req.body);
  const syndic = await updateSyndicateByTenant(tenantId, syndicId, parsed);

  res.json({
    success: true,
    data: toSyndicateResponse(syndic)
  });
});

export const deleteSyndicHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicId = req.params.syndicId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la suppression de copropriete');
  }

  const syndic = await deleteEmptySyndicateByTenant(tenantId, syndicId, req.user?.userId ?? null);

  res.json({
    success: true,
    message: t('Copropriété supprimée'),
    data: toSyndicateResponse(syndic)
  });
});

export const listSyndicLotsHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicId = req.params.syndicId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la liste des lots');
  }

  // `search` / `limit` : facultatifs (400 si invalides) ; sans eux, la liste complète comme avant.
  const { search, limit } = syndicLotsQuerySchema.parse(req.query ?? {});
  const syndic = await getSyndicateWithLotsAndStats(tenantId, syndicId, {
    ...(search ? { where: buildSyndicateLotsSearchWhere(search) } : {}),
    ...(limit ? { take: limit } : {})
  });

  if (!syndic) {
    throw notFound(t('Copropriété introuvable ou inaccessible'));
  }

  // Chaque lot porte ses proprietaires actuels (`owners`, `ownersLabel`, indivision incluse)
  // et l'etat de leur acces au portail (`portalAccess`).
  const lots = presentSyndicateLots(syndic.lots || []);

  res.json({
    success: true,
    data: lots
  });
});

export const createSyndicLotHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la creation de lot');
  }

  const parsed = createLotSchema.parse({
    ...req.body,
    syndicateId
  });

  const lot = await createSyndicateLot(tenantId, parsed);
  const warnings = await computeLotSharesWarnings(tenantId, syndicateId);

  res.status(201).json({
    success: true,
    data: lot,
    warnings
  });
});

export const importSyndicLotsFromPropertiesHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;

  if (!tenantId) {
    throw badRequest("TenantId manquant pour l'import des lots");
  }

  const parsed = importLotsFromPropertiesSchema.parse(req.body ?? {});
  const result = await importLotsFromPropertiesBySyndicate(tenantId, syndicateId, parsed.propertyIds);
  // Mêmes avertissements non bloquants que la création d'un lot : chaque lot importé pèse 1 tantième,
  // la somme peut s'écarter du total de référence de la copropriété.
  const warnings = result.created.length > 0 ? await computeLotSharesWarnings(tenantId, syndicateId) : [];

  res.status(201).json({
    success: true,
    data: result,
    warnings
  });
});

export const updateSyndicLotHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const lotId = req.params.lotId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la mise a jour du lot');
  }

  const parsed = updateLotSchema.parse(req.body);
  const lot = await updateSyndicateLotByTenant(tenantId, syndicateId, lotId, parsed);
  const warnings = await computeLotSharesWarnings(tenantId, syndicateId);

  res.json({
    success: true,
    data: lot,
    warnings
  });
});

export const deleteSyndicLotHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la suppression du lot');
  }

  await deleteSyndicateLotByTenant(tenantId, req.params.syndicId, req.params.lotId);

  res.json({
    success: true,
    message: 'Lot supprime'
  });
});

export const addLotTenantHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const lotId = req.params.lotId;

  if (!tenantId) {
    throw badRequest("TenantId manquant pour l'affectation locataire");
  }

  const parsed = createLotTenantAssignmentSchema.parse(req.body ?? {});
  const assignment = await addLotTenantBySyndicate(tenantId, syndicateId, lotId, parsed);

  res.status(201).json({
    success: true,
    data: assignment
  });
});

export const deactivateLotTenantAssignmentHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const lotId = req.params.lotId;
  const assignmentId = req.params.assignmentId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la desactivation locataire');
  }

  const assignment = await deactivateLotTenantAssignmentBySyndicate(tenantId, syndicateId, lotId, assignmentId);
  res.json({
    success: true,
    data: assignment
  });
});

export const listChargeCallsHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la liste des appels de charges');
  }

  const criteria = chargeCallListQuerySchema.parse(req.query ?? {});
  const pagination = parsePagination(req.query, LIST_PAGINATION);
  const filters = {
    period: criteria.period,
    status: criteria.status,
    search: criteria.search,
    lotId: criteria.lotId,
    budgetId: criteria.budgetId,
    fundId: criteria.fundId
  };

  const [chargeCalls, summary] = await Promise.all([
    listChargeCallsBySyndicate(tenantId, syndicateId, { ...filters, pagination }),
    // Cartes de l'écran : agrégat sur TOUS les appels filtrés (mêmes filtres
    // que la liste), jamais sur la page renvoyée.
    summarizeChargeCallsBySyndicate(tenantId, syndicateId, filters)
  ]);

  res.json({
    success: true,
    data: chargeCalls,
    summary,
    // Même where que la liste : le total des cartes est le total paginé.
    pagination: buildListPagination(pagination, summary.totalCount)
  });
});

export const createChargeCallHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la creation d appel de charges');
  }

  const parsed = createChargeCallSchema.parse({
    ...req.body,
    syndicateId
  });

  const result = await createChargeCallAndUpdateStatus(tenantId, { ...parsed, actorUserId: req.user?.userId ?? null });

  if (result && typeof result === 'object' && 'id' in result) {
    try {
      await notifyChargeCall(result.id as string);
    } catch (notificationError: any) {
      logger.warn('Charge call created but notification failed', {
        chargeCallId: result.id,
        error: notificationError?.message || String(notificationError)
      });
    }
  } else if (result && typeof result === 'object' && 'chargeCalls' in result) {
    await Promise.allSettled(
      result.chargeCalls.map(async (chargeCall: any) => {
        try {
          await notifyChargeCall(chargeCall.id);
        } catch (notificationError: any) {
          logger.warn('Charge call created but notification failed', {
            chargeCallId: chargeCall.id,
            error: notificationError?.message || String(notificationError)
          });
        }
      })
    );
  }

  res.status(201).json({
    success: true,
    data: result
  });
});

export const getChargeCallHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const chargeCallId = req.params.chargeId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour le detail de l appel de charges');
  }

  const chargeCall = await getChargeCallByTenant(tenantId, syndicateId, chargeCallId);

  if (!chargeCall) {
    throw notFound('Appel de charges introuvable ou inaccessible');
  }

  res.json({
    success: true,
    data: chargeCall
  });
});

export const payChargeCallHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const chargeCallId = req.params.chargeId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour le paiement d appel de charges');
  }

  const parsed = createChargePaymentSchema.parse({
    ...req.body,
    chargeCallId
  });

  // Lot S2 : l'appel doit aussi appartenir a la copropriete du chemin ; le
  // trop-percu devient une avance du lot (voir recordChargePaymentWithStatusUpdate).
  const payment = await recordChargePaymentWithStatusUpdate(tenantId, {
    ...parsed,
    syndicateId: req.params.syndicId,
    actorUserId: req.user?.userId ?? null
  });

  res.status(201).json({
    success: true,
    data: payment
  });
});

export const listChargeCallBatchesHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la liste des batches');
  }

  const criteria = chargeCallBatchListQuerySchema.parse(req.query ?? {});
  const batches = await listChargeCallBatchesBySyndicate(tenantId, syndicateId, {
    status: criteria.status,
    period: criteria.period
  });

  res.json({
    success: true,
    data: batches
  });
});

export const createChargeCallBatchHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la creation du batch');
  }

  const parsed = createChargeCallBatchSchema.parse({
    ...req.body,
    syndicateId
  });

  const batch = await createChargeCallBatchBySyndicate(tenantId, syndicateId, {
    label: parsed.label,
    period: parsed.period,
    // Bornes de periode saisies (facultatives) : sans elles, deduites du libelle.
    periodStart: parsed.periodStart,
    periodEnd: parsed.periodEnd,
    dueDate: parsed.dueDate,
    batchType: parsed.batchType,
    budgetId: parsed.budgetId,
    totalAmount: parsed.totalAmount,
    currency: parsed.currency
  });

  res.status(201).json({
    success: true,
    data: batch
  });
});

export const listBudgetsHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la liste des budgets');
  }

  const parsed = budgetListQuerySchema.parse(req.query ?? {});
  const budgets = await listBudgetsBySyndicate(tenantId, syndicateId, parsed);

  res.json({
    success: true,
    data: budgets
  });
});

export const createBudgetHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la creation du budget');
  }

  const parsed = createBudgetSchema.parse({
    ...req.body,
    syndicateId
  });

  const budget = await createBudgetBySyndicate(tenantId, syndicateId, parsed);
  logger.info('Audit: budget created', {
    tenantId,
    syndicateId,
    budgetId: budget?.id,
    actorUserId: req.user?.userId
  });

  res.status(201).json({
    success: true,
    data: budget
  });
});

export const updateBudgetHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const budgetId = req.params.budgetId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la mise a jour du budget');
  }

  const parsed = updateBudgetSchema.parse(req.body ?? {});
  const budget = await updateBudgetBySyndicate(tenantId, syndicateId, budgetId, parsed);
  logger.info('Audit: budget updated', { tenantId, syndicateId, budgetId, actorUserId: req.user?.userId });

  res.json({
    success: true,
    data: budget
  });
});

export const recomputeBudgetAllocationsHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const budgetId = req.params.budgetId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour le recalcul des allocations budgetaires');
  }

  const allocations = await recomputeBudgetAllocationsByBudget(tenantId, syndicateId, budgetId);
  logger.info('Audit: budget allocations recomputed', {
    tenantId,
    syndicateId,
    budgetId,
    allocations: allocations.length,
    actorUserId: req.user?.userId
  });
  res.json({
    success: true,
    data: allocations
  });
});

export const generateBudgetChargeCallsHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const budgetId = req.params.budgetId;

  if (!tenantId) {
    throw badRequest("TenantId manquant pour la generation d'appels depuis budget");
  }

  const parsed = generateBudgetChargeCallsSchema.parse(req.body ?? {});
  const batch = await generateChargeCallsFromBudget(tenantId, syndicateId, budgetId, {
    ...parsed,
    actorUserId: req.user?.userId ?? null
  });

  const generatedChargeCalls = Array.isArray((batch as any)?.chargeCalls) ? (batch as any).chargeCalls : [];
  if (generatedChargeCalls.length > 0) {
    const notificationResults = await Promise.allSettled(
      generatedChargeCalls.map(async (chargeCall: any) => {
        try {
          return await notifyChargeCall(chargeCall.id);
        } catch (notificationError: any) {
          logger.warn('Budget charge call generated but notification failed', {
            chargeCallId: chargeCall.id,
            batchId: (batch as any)?.id,
            error: notificationError?.message || String(notificationError)
          });
          throw notificationError;
        }
      })
    );

    const notified = notificationResults.filter(result => result.status === 'fulfilled').length;
    const failed = notificationResults.length - notified;
    logger.info('Budget charge call notifications completed', {
      tenantId,
      syndicateId,
      budgetId,
      batchId: (batch as any)?.id,
      total: notificationResults.length,
      notified,
      failed
    });
  }

  logger.info('Audit: charge calls generated from budget', {
    tenantId,
    syndicateId,
    budgetId,
    batchId: batch?.id,
    actorUserId: req.user?.userId
  });
  res.status(201).json({
    success: true,
    data: batch
  });
});

export const listMeetingsHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la liste des assemblees');
  }

  const query = meetingsListQuerySchema.parse(req.query ?? {});
  if (query.paginated || query.search || query.type || query.from || query.to || (query.status?.length ?? 0) > 1) {
    const result = await listMeetingsPage(tenantId, syndicateId, query);
    res.json({ success: true, data: result.items, pagination: result.pagination });
    return;
  }
  const { status, page, limit } = query;
  const meetings = await listMeetingsBySyndicate(tenantId, syndicateId, {
    status: status?.[0],
    pagination: { page, limit }
  });

  res.json({
    success: true,
    data: meetings
  });
});

export const createMeetingHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la creation d assemblee');
  }

  const { sendConvocation, ...meetingBase } = createMeetingSchema.parse({
    ...req.body,
    syndicateId
  });

  const resolutions = Array.isArray(req.body.resolutions)
    ? req.body.resolutions.map((resolution: any) => createResolutionSchema.omit({ meetingId: true }).parse(resolution))
    : [];

  const idempotencyKey = req.header('Idempotency-Key')?.trim() || undefined;
  if (idempotencyKey && idempotencyKey.length > IDEMPOTENCY_KEY_MAX_LENGTH) {
    throw badRequest(`L'en-tête Idempotency-Key ne doit pas dépasser ${IDEMPOTENCY_KEY_MAX_LENGTH} caractères.`);
  }

  // Creation + planification de l'envoi : la reponse n'attend JAMAIS les e-mails /
  // WhatsApp (une AG de ~30 lots depassait le delai du proxy : 503 alors que l'AG
  // etait creee, puis un doublon au reessai).
  const create = async () => {
    const meeting = await createMeetingForTenant(tenantId, { ...meetingBase, resolutions });
    if (sendConvocation) {
      scheduleMeetingConvocation(tenantId, meeting.id, req.user?.userId);
    }
    return meeting;
  };

  let meeting: Awaited<ReturnType<typeof createMeetingForTenant>>;
  let replay = false;
  if (!idempotencyKey) {
    meeting = await create();
  } else {
    const actorId = req.user?.userId ?? 'anonymous';
    const storeKey = `${tenantId}:${syndicateId}:${idempotencyKey}`;
    const existing = meetingCreationIdempotencyStore.get(actorId, storeKey);
    if (existing) {
      replay = true;
      meeting = (await existing) as typeof meeting;
    } else {
      const pending = create();
      meetingCreationIdempotencyStore.set(actorId, storeKey, pending);
      // Une creation echouee ne doit pas verrouiller la cle : le reessai recommence.
      pending.catch(() => meetingCreationIdempotencyStore.delete(actorId, storeKey));
      meeting = await pending;
    }
  }

  res.status(replay ? 200 : 201).json({
    success: true,
    data: meeting,
    // Etat d'envoi : les convocations ne partent que sur demande (`sendConvocation`),
    // apres la reponse (journal par copropriétaire consultable, envoi ou renvoi
    // possible via .../convocation).
    convocation: { status: sendConvocation ? ('SENDING' as const) : ('NOT_SENT' as const) },
    ...(replay ? { replay: true } : {})
  });
});

/**
 * Envoi differe, non bloquant, des convocations d'une AG qui vient d'etre creee.
 * Garde le contexte d'agence (garde Prisma, audit) ; ne leve jamais et journalise
 * le resultat ou l'echec.
 */
export function scheduleMeetingConvocation(tenantId: string, meetingId: string, userId?: string): void {
  setImmediate(() => {
    void runWithTenantContext({ tenantId, userId }, async () => {
      const result = await sendMeetingConvocation(meetingId);
      logger.info('Meeting convocation sent in background', { tenantId, meetingId, result });
    }).catch(error => {
      logger.error('Meeting convocation background job crashed', {
        tenantId,
        meetingId,
        error: error instanceof Error ? error.message : String(error)
      });
    });
  });
}

/**
 * Convocation d'une AG : ne leve jamais. Le resultat (envoyes / echoues) est
 * rendu a l'ecran ; `error` n'est present que si l'envoi a echoue en bloc.
 */
async function sendMeetingConvocation(meetingId: string) {
  try {
    return await notifyMeetingConvocation(meetingId);
  } catch (notificationError: any) {
    logger.warn('Meeting created but convocation notification failed', {
      meetingId,
      error: notificationError?.message || String(notificationError)
    });
    return {
      owners: 0,
      emailEnabled: true,
      emailSent: 0,
      emailFailed: 0,
      emailSkippedNoAddress: 0,
      whatsappSent: 0,
      failures: [] as string[],
      error: 'CONVOCATION_FAILED' as const
    };
  }
}

export const resendMeetingConvocationHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const meetingId = req.params.meetingId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour le renvoi de la convocation');
  }

  const meeting = await getMeetingByTenant(tenantId, syndicateId, meetingId);
  if (!meeting) {
    throw notFound('Assemblee generale introuvable ou inaccessible');
  }
  if (meeting.status !== 'PLANNED') {
    throw conflict(t('La convocation ne peut être renvoyée que pour une assemblée planifiée'));
  }

  // Un renvoi par assemblee toutes les 10 minutes : sans cela, un clic repete
  // (ou un script) ré-envoie un e-mail a chaque copropriétaire a chaque appel.
  const retryAfter = reserveConvocationResend(tenantId, meetingId);
  if (retryAfter > 0) {
    res.set('Retry-After', String(retryAfter));
    throw conflict(
      t('La convocation a déjà été renvoyée récemment : réessayez dans {{minutes}} minute(s).', {
        minutes: Math.ceil(retryAfter / 60)
      })
    );
  }

  const convocation = await sendMeetingConvocation(meetingId);
  if ('error' in convocation) {
    // Echec en bloc : rien n'est parti, le renvoi reste immediatement possible.
    releaseConvocationResend(tenantId, meetingId);
  }

  res.json({
    success: true,
    convocation
  });
});

/** Delai minimal entre deux renvois de la convocation d'une meme assemblee. */
export const CONVOCATION_RESEND_INTERVAL_MS = 10 * 60 * 1000;
const convocationResendAt = new Map<string, number>();

/** Reserve le creneau d'envoi ; rend 0 si libre, sinon les secondes a attendre. */
export function reserveConvocationResend(tenantId: string, meetingId: string, now = Date.now()): number {
  for (const [key, at] of convocationResendAt) {
    if (now - at >= CONVOCATION_RESEND_INTERVAL_MS) convocationResendAt.delete(key);
  }
  const key = `${tenantId}:${meetingId}`;
  const last = convocationResendAt.get(key);
  if (last !== undefined && now - last < CONVOCATION_RESEND_INTERVAL_MS) {
    return Math.ceil((CONVOCATION_RESEND_INTERVAL_MS - (now - last)) / 1000);
  }
  convocationResendAt.set(key, now);
  return 0;
}

function releaseConvocationResend(tenantId: string, meetingId: string): void {
  convocationResendAt.delete(`${tenantId}:${meetingId}`);
}

/** Pour les tests uniquement. */
export function resetConvocationResendLimiter(): void {
  convocationResendAt.clear();
}

export const updateMeetingHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const meetingId = req.params.meetingId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la mise a jour de l assemblee');
  }

  const parsed = updateMeetingSchema.parse(req.body);
  const updatedMeeting = await updateMeetingByTenant(tenantId, syndicateId, meetingId, parsed);

  // Spec 045 : la cloture ou l'annulation ferme la salle de visio (au mieux, ne bloque pas la reponse).
  if (parsed.status === 'COMPLETED' || parsed.status === 'CANCELLED') {
    void closeMeetingRoom(tenantId, meetingId);
  }

  res.json({
    success: true,
    data: updatedMeeting
  });
});

export const getMeetingHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const meetingId = req.params.meetingId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour le detail de l assemblee');
  }

  const meeting = await getMeetingByTenant(tenantId, syndicateId, meetingId);

  if (!meeting) {
    throw notFound('Assemblee generale introuvable ou inaccessible');
  }

  const convocationSent = await hasMeetingConvocationBeenSent(tenantId, meeting.id);

  res.json({
    success: true,
    data: { ...meeting, convocationSent }
  });
});

export const addResolutionHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const meetingId = req.params.meetingId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la creation de resolution');
  }

  const parsed = createResolutionSchema.parse({
    ...req.body,
    meetingId
  });

  const idempotencyKey = req.header('Idempotency-Key')?.trim() || undefined;
  if (idempotencyKey && idempotencyKey.length > IDEMPOTENCY_KEY_MAX_LENGTH) {
    throw badRequest(`L'en-tête Idempotency-Key ne doit pas dépasser ${IDEMPOTENCY_KEY_MAX_LENGTH} caractères.`);
  }

  let resolution: Awaited<ReturnType<typeof addResolutionToMeeting>>;
  let replay = false;
  if (!idempotencyKey) {
    resolution = await addResolutionToMeeting(tenantId, syndicateId, parsed);
  } else {
    const actorId = req.user?.userId ?? 'anonymous';
    const storeKey = `${tenantId}:${syndicateId}:${meetingId}:${idempotencyKey}`;
    const fingerprint = fingerprintBody({
      title: parsed.title,
      description: parsed.description,
      majorityRule: parsed.majorityRule
    });
    const existing = meetingResolutionIdempotencyStore.get(actorId, storeKey);
    if (existing) {
      // Meme cle, autre corps : ce n'est pas un rejeu, on ne renvoie pas l'ancienne reponse.
      if (existing.fingerprint !== fingerprint) {
        throw unprocessableEntity(t("Cette clé d'idempotence a déjà servi pour une résolution différente."));
      }
      replay = true;
      resolution = (await existing.promise) as typeof resolution;
    } else {
      const pending = addResolutionToMeeting(tenantId, syndicateId, parsed);
      const entry = {
        fingerprint,
        meetingKey: `${tenantId}:${syndicateId}:${meetingId}`,
        promise: pending as Promise<unknown>,
        resolutionId: undefined as string | undefined
      };
      meetingResolutionIdempotencyStore.set(actorId, storeKey, entry);
      // Une creation echouee ne doit pas verrouiller la cle : le reessai recommence.
      pending.then(
        created => {
          entry.resolutionId = (created as { id?: string } | null)?.id;
        },
        () => meetingResolutionIdempotencyStore.delete(actorId, storeKey)
      );
      resolution = await pending;
    }
  }

  res.status(replay ? 200 : 201).json({
    success: true,
    data: resolution,
    ...(replay ? { replay: true } : {})
  });
});

export const deleteResolutionHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const meetingId = req.params.meetingId;
  const resolutionId = req.params.resolutionId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la suppression de resolution');
  }

  const deleted = await deleteResolutionFromMeeting(tenantId, syndicateId, meetingId, resolutionId);

  // Un rejeu d'une cle d'idempotence ne doit pas renvoyer une resolution supprimee.
  const meetingKey = `${tenantId}:${syndicateId}:${meetingId}`;
  meetingResolutionIdempotencyStore.deleteWhere(
    entry => entry.meetingKey === meetingKey && entry.resolutionId === deleted.id
  );

  res.json({
    success: true,
    data: { id: deleted.id }
  });
});

export const addAgendaItemHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const meetingId = req.params.meetingId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la creation d un point d ordre du jour');
  }

  const parsed = createAgendaItemSchema.parse({
    ...req.body,
    meetingId
  });

  const agendaItem = await addAgendaItemGuarded(tenantId, syndicateId, parsed);

  res.status(201).json({
    success: true,
    data: agendaItem
  });
});

export const updateAgendaItemHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const agendaItemId = req.params.agendaItemId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la mise a jour du point d ordre du jour');
  }

  const parsed = updateAgendaItemSchema.parse(req.body);
  const agendaItem = await updateAgendaItemGuarded(tenantId, syndicateId, agendaItemId, parsed);

  res.json({
    success: true,
    data: agendaItem
  });
});

export const deleteAgendaItemHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const agendaItemId = req.params.agendaItemId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la suppression du point d ordre du jour');
  }

  const deleted = await deleteAgendaItemGuarded(tenantId, syndicateId, agendaItemId);

  res.json({
    success: true,
    data: deleted
  });
});

export const castVoteHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const resolutionId = req.params.resolutionId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour le vote');
  }

  const parsed = castVoteSchema.parse({
    ...req.body,
    resolutionId
  });

  const meeting = await castVoteAndRecomputeResolutionCounters(
    tenantId,
    syndicateId,
    parsed.resolutionId,
    parsed.lotId,
    parsed.vote,
    { userId: req.user?.userId ?? null }
  );

  // Le sens du vote n'entre pas dans l'audit (spec 043).
  logAuditEvent({
    actorUserId: req.user?.userId ?? null,
    tenantId,
    actionKey: AuditActionKey.SYNDIC_MEETING_VOTE_CAST,
    entityType: 'GMResolution',
    entityId: parsed.resolutionId,
    payload: {
      meetingId: req.params.meetingId,
      resolutionId: parsed.resolutionId,
      lotId: parsed.lotId,
      source: 'MANAGER'
    }
  });

  res.json({
    success: true,
    data: meeting
  });
});

export const listMeetingProxiesHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const meetingId = req.params.meetingId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la liste des pouvoirs');
  }

  const proxies = await listMeetingProxiesByTenant(tenantId, syndicateId, meetingId);

  res.json({
    success: true,
    data: proxies
  });
});

export const createMeetingProxyHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const meetingId = req.params.meetingId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la creation du pouvoir');
  }

  const parsed = createMeetingProxySchema.parse({
    ...req.body,
    meetingId
  });

  const proxy = await createMeetingProxyByTenant(tenantId, syndicateId, parsed);

  res.status(201).json({
    success: true,
    data: proxy
  });
});

export const deleteMeetingProxyHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const meetingId = req.params.meetingId;
  const proxyId = req.params.proxyId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour le retrait du pouvoir');
  }

  const deleted = await deleteMeetingProxyByTenant(tenantId, syndicateId, meetingId, proxyId);

  res.json({
    success: true,
    data: deleted
  });
});

export const generateMeetingMinutesHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const meetingId = req.params.meetingId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la generation du compte rendu');
  }

  const meeting = await getMeetingByTenant(tenantId, syndicateId, meetingId);

  if (!meeting) {
    throw notFound('Assemblee generale introuvable ou inaccessible');
  }

  const branding = await resolveDocumentBranding(tenantId, syndicateId);
  const buffer = await runInFrench(() => buildMeetingMinutesDocx(meeting, tenantId, branding));
  const filename = `compte-rendu-${meetingId}.docx`;

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(filename)}"`);
  res.setHeader('Content-Length', buffer.length.toString());
  res.send(buffer);
});

export const listProvidersHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la liste des prestataires');
  }

  const [providers, contracts, assets] = await Promise.all([
    listServiceProvidersBySyndicate(tenantId, syndicateId),
    listMaintenanceContractsBySyndicate(tenantId, syndicateId),
    listCommonAssetsBySyndicate(tenantId, syndicateId)
  ]);

  res.json({
    success: true,
    data: {
      providers,
      contracts,
      commonAssets: assets
    }
  });
});

export const createProviderHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la creation de prestataire');
  }

  const parsed = createServiceProviderSchema.parse(req.body);
  const provider = await createServiceProvider(tenantId, parsed);

  res.status(201).json({
    success: true,
    data: provider
  });
});

export const updateProviderHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const providerId = req.params.providerId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la mise a jour du prestataire');
  }

  const parsed = updateServiceProviderSchema.parse(req.body);
  const provider = await updateServiceProviderByTenant(tenantId, providerId, parsed);

  res.json({
    success: true,
    data: provider
  });
});

export const deleteProviderHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const providerId = req.params.providerId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la suppression du prestataire');
  }

  const provider = await deleteServiceProviderByTenant(tenantId, providerId);

  res.json({
    success: true,
    message: 'Prestataire supprime',
    data: provider
  });
});

export const listContractsHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la liste des contrats');
  }

  const contracts = await listLinkedMaintenanceContractsBySyndicate(tenantId, syndicateId);

  res.json({
    success: true,
    data: contracts
  });
});

export const linkContractHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la liaison de contrat');
  }

  const parsed = linkMaintenanceContractSchema.parse(req.body ?? {});
  const contractLink = await linkMaintenanceContractBySyndicate(tenantId, syndicateId, parsed);

  res.status(201).json({
    success: true,
    data: contractLink
  });
});

export const createContractHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la creation de contrat');
  }

  const parsed = createContractSchema.parse({
    ...req.body,
    syndicateId
  });

  const contract = await createMaintenanceContract(tenantId, parsed);

  res.status(201).json({
    success: true,
    data: contract
  });
});

export const getContractHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const contractId = req.params.contractId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour le detail du contrat');
  }

  const contract = await getMaintenanceContractByTenant(tenantId, syndicateId, contractId);

  if (!contract) {
    throw notFound('Contrat introuvable ou inaccessible');
  }

  res.json({
    success: true,
    data: contract
  });
});

export const updateContractHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const contractId = req.params.contractId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la mise a jour du contrat');
  }

  const parsed = updateContractSchema.parse(req.body);
  // Champs obligatoires de l'agence : appliques par le service seulement si dates, statut ou perimetre changent.
  const contract = await updateMaintenanceContractByTenant(tenantId, syndicateId, contractId, parsed, async () => {
    const modes = await getEffectiveFieldModes(tenantId, 'syndic.contrat-maintenance');
    applyFieldModes({ ...parsed }, modes, { partial: true });
  });

  res.json({
    success: true,
    data: contract
  });
});

export const deleteContractHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const contractId = req.params.contractId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la suppression du contrat');
  }

  const contract = await deleteMaintenanceContractByTenant(tenantId, syndicateId, contractId);

  res.json({
    success: true,
    message: 'Contrat supprime',
    data: contract
  });
});

export const listDocumentsHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const rawType = typeof req.query.type === 'string' ? req.query.type : undefined;
  const mappedType =
    rawType === 'SYNDICATE_PV'
      ? 'GENERAL_MEETING_MINUTES'
      : rawType === 'SYNDICATE_BUDGET'
        ? 'BUDGET'
        : rawType === 'SYNDICATE_CONTRAT'
          ? 'OTHER'
          : rawType === 'SYNDICATE_REGL_COPRO'
            ? 'REGULATION'
            : rawType;
  const allowedTypes = new Set(['REGULATION', 'GENERAL_MEETING_MINUTES', 'DIAGNOSTIC', 'INSURANCE', 'BUDGET', 'OTHER']);
  const normalizedType = mappedType && allowedTypes.has(mappedType) ? mappedType : undefined;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la liste des documents');
  }

  const documents = await listDocumentsBySyndicate(tenantId, syndicateId, {
    type: normalizedType as
      'REGULATION' | 'GENERAL_MEETING_MINUTES' | 'DIAGNOSTIC' | 'INSURANCE' | 'BUDGET' | 'OTHER' | undefined
  });

  res.json({
    success: true,
    data: documents
  });
});

export const createDocumentHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la creation de document');
  }

  const parsed = createDocumentSchema.parse({
    ...req.body,
    syndicateId
  });

  let fileUrl = parsed.fileUrl;
  if (req.file) {
    // Racine de reference (`UPLOADS_DIR`, sinon `<monorepo>/uploads`). Le
    // calcul fait ici ne remontait que d'un niveau et ecrivait dans
    // `packages/uploads` : ces fichiers-la restent lus, voir
    // lib/syndics/document-files.ts. Le fichier n'est jamais servi en
    // statique, seulement par `downloadDocumentHandler` ci-dessous.
    // Contenu contrôlé contre le type déclaré (types du filtre multer
    // `documentFileFilter`) ; l'extension vient du type réel, jamais du nom
    // d'origine. Avant toute écriture disque.
    const { extension } = assertUploadMatchesDeclaredType(req.file, {
      allowedKinds: ['pdf', 'doc', 'docx', 'jpg', 'png', 'tiff']
    });
    // Appartenance de la copropriété contrôlée AVANT toute écriture disque
    // (sinon une copropriété d'une autre agence, ou inexistante, laissait un
    // fichier orphelin sur le volume). Même 404 que `createDocumentForSyndicate`.
    const syndicate = await prisma.syndicate.findFirst({
      where: { id: syndicateId, tenantId },
      select: { id: true }
    });
    if (!syndicate) {
      throw notFound('Copropriété introuvable ou inaccessible');
    }
    const uploadDir = syndicateDocumentsDir(syndicateId);
    await fs.mkdir(uploadDir, { recursive: true });

    const safeType = parsed.type.toLowerCase();
    const fileName = `${safeType}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${extension}`;
    const filePath = path.join(uploadDir, fileName);

    await fs.writeFile(filePath, req.file.buffer);
    fileUrl = syndicateDocumentFileUrl(syndicateId, fileName);
  }

  if (!fileUrl) {
    throw badRequest('Aucun fichier fourni');
  }

  const document = await createDocumentForSyndicate(tenantId, {
    ...parsed,
    fileUrl
  });

  res.status(201).json({
    success: true,
    data: document
  });
});

/**
 * Modification d'un document (titre, type, visibilite pour les copropietaires).
 * Le document doit appartenir au syndicat de l'URL ET a l'agence ; sinon 404.
 */
export const updateDocumentHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  if (!tenantId) {
    throw badRequest('TenantId manquant pour la modification de document');
  }

  const parsed = updateDocumentSchema.parse(req.body ?? {});
  const document = await updateDocumentForSyndicate(tenantId, req.params.syndicId, req.params.documentId, parsed);

  res.json({
    success: true,
    data: document
  });
});

/**
 * Telechargement d'un document de copropriete, cote gestion. Le document doit
 * appartenir a une copropriete de l'agence ; sinon 404, comme un document
 * inexistant. Remplace l'ouverture directe de `/uploads/syndics/...`, que le
 * service statique refuse desormais.
 */
export const downloadDocumentHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenantContext?.tenantId || req.params.tenantId;
  if (!tenantId) {
    throw badRequest('TenantId manquant pour le telechargement de document');
  }

  const file = await getSyndicateDocumentFileForTenant(tenantId, req.params.syndicId, req.params.documentId);

  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`);
  res.setHeader('Content-Length', file.buffer.length.toString());
  res.send(file.buffer);
});

export const getFinanceSummaryHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la synthese financiere');
  }

  const summary = await getFinanceSummaryBySyndicate(tenantId, syndicateId);

  res.json({
    success: true,
    data: summary
  });
});

export const getOverdueDashboardHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour le dashboard des retards');
  }

  const dashboard = await listOverdueDashboardBySyndicate(tenantId, syndicateId);

  res.json({
    success: true,
    data: dashboard
  });
});

export const listRemindersHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la liste des relances');
  }

  const criteria = paymentReminderListQuerySchema.parse(req.query ?? {});
  const pagination = parsePagination(req.query, LIST_PAGINATION);
  const filters = { ...pagination, ...criteria };

  const [reminders, total] = await Promise.all([
    listPaymentRemindersBySyndicate(tenantId, syndicateId, filters),
    countPaymentRemindersBySyndicate(tenantId, syndicateId, filters)
  ]);

  res.json({
    success: true,
    data: reminders,
    pagination: buildListPagination(pagination, total)
  });
});

export const createManualReminderHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const chargeCallId = req.params.chargeId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la creation de relance');
  }

  const parsed = createManualReminderSchema.parse(req.body ?? {});
  const reminder = await createManualReminderForChargeCall(tenantId, syndicateId, chargeCallId, parsed);
  // Un échec d'envoi n'annule pas la relance : elle passe à FAILED et la réponse le dit.
  const { notificationFailed, failureCode, failureMessage } = await deliverReminderNotification(reminder.id, tenantId);

  res.status(201).json({
    success: true,
    data: notificationFailed ? { ...reminder, status: 'FAILED', failureCode, failureMessage } : reminder,
    notificationFailed,
    ...(notificationFailed ? { failureCode, failureMessage } : {})
  });
});

export const previewReminderBatchHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;

  if (!tenantId) {
    throw badRequest("TenantId manquant pour l'apercu des relances");
  }

  const preview = await previewReminderBatchForSyndicate(tenantId, syndicateId);
  res.json({ success: true, data: preview });
});

export const runReminderBatchHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour le batch de relances');
  }

  const result = await runReminderBatchForSyndicate(tenantId, syndicateId);
  logger.info('Audit: reminder batch executed', {
    tenantId,
    syndicateId,
    processedCalls: result.processedCalls,
    remindersCreated: result.remindersCreated,
    actorUserId: req.user?.userId
  });
  let notificationsFailed = 0;
  const failuresByCause: Record<string, number> = {};
  for (const reminderId of result.createdReminderIds) {
    const { notificationFailed, failureCode } = await deliverReminderNotification(reminderId, tenantId);
    if (notificationFailed) {
      notificationsFailed += 1;
      const cause = failureCode ?? 'ERROR';
      failuresByCause[cause] = (failuresByCause[cause] ?? 0) + 1;
    }
  }

  res.json({
    success: true,
    data: { ...result, notificationsFailed, failuresByCause }
  });
});

export const listPenaltiesHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la liste des penalites');
  }

  const criteria = latePenaltyListQuerySchema.parse(req.query ?? {});
  const pagination = parsePagination(req.query, LIST_PAGINATION);
  const filters = { ...pagination, ...criteria };

  const [penalties, total] = await Promise.all([
    listLatePaymentPenaltiesBySyndicate(tenantId, syndicateId, filters),
    countLatePaymentPenaltiesBySyndicate(tenantId, syndicateId, filters)
  ]);

  res.json({
    success: true,
    data: penalties,
    pagination: buildListPagination(pagination, total)
  });
});

export const createPenaltyHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const chargeCallId = req.params.chargeId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la creation de penalite');
  }

  const parsed = createPenaltyRequestSchema.parse(req.body);
  const penalty = await createLatePaymentPenaltyForChargeCall(tenantId, syndicateId, chargeCallId, parsed);
  logger.info('Audit: late penalty created', {
    tenantId,
    syndicateId,
    chargeCallId,
    penaltyId: penalty.id,
    amount: penalty.penaltyAmount,
    actorUserId: req.user?.userId
  });

  res.status(201).json({
    success: true,
    data: penalty
  });
});

export const waivePenaltyHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const penaltyId = req.params.penaltyId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la remise de penalite');
  }

  const parsed = waivePenaltySchema.parse(req.body);
  const penalty = await waiveLatePaymentPenaltyByTenant(tenantId, syndicateId, penaltyId, parsed.waivedReason);
  logger.info('Audit: late penalty waived', { tenantId, syndicateId, penaltyId, actorUserId: req.user?.userId });

  res.json({
    success: true,
    data: penalty
  });
});

export const createPaymentScheduleHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const chargeCallId = req.params.chargeId;

  if (!tenantId) {
    throw badRequest("TenantId manquant pour la creation d'echeancier");
  }

  const parsed = createScheduleRequestSchema.parse(req.body);
  const schedule = await createPaymentScheduleForChargeCall(tenantId, syndicateId, chargeCallId, parsed);
  logger.info('Audit: payment schedule created', {
    tenantId,
    syndicateId,
    chargeCallId,
    scheduleId: schedule?.id ?? null,
    actorUserId: req.user?.userId
  });

  res.status(201).json({
    success: true,
    data: schedule
  });
});

export const listPaymentSchedulesHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la liste des echeanciers');
  }

  const criteria = paymentScheduleListQuerySchema.parse(req.query ?? {});
  const pagination = parsePagination(req.query, LIST_PAGINATION);
  const filters = { ...pagination, ...criteria };

  const [schedules, total] = await Promise.all([
    listPaymentSchedulesBySyndicate(tenantId, syndicateId, filters),
    countPaymentSchedulesBySyndicate(tenantId, syndicateId, filters)
  ]);

  res.json({
    success: true,
    data: schedules,
    pagination: buildListPagination(pagination, total)
  });
});

export const getLotOwnerAccountHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const lotId = req.params.lotId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la consultation du compte lot');
  }

  const account = await getOwnerAccountByLot(tenantId, syndicateId, lotId);

  res.json({
    success: true,
    data: account
  });
});

export const listLotOwnerAccountTransactionsHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const lotId = req.params.lotId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la liste des transactions compte lot');
  }

  const criteria = ownerAccountTransactionListQuerySchema.parse(req.query ?? {});
  const pagination = parsePagination(req.query, LIST_PAGINATION);
  const filters = { range: { from: criteria.from, to: criteria.to }, type: criteria.type, search: criteria.search };

  const [transactions, totalCount] = await Promise.all([
    listOwnerAccountTransactionsByLot(tenantId, syndicateId, lotId, { ...filters, pagination }),
    countOwnerAccountTransactionsByLot(tenantId, syndicateId, lotId, filters)
  ]);

  res.json({
    success: true,
    data: transactions,
    summary: { totalCount },
    pagination: buildListPagination(pagination, totalCount)
  });
});

export const createLotOwnerAccountAdjustmentHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const lotId = req.params.lotId;

  if (!tenantId) {
    throw badRequest("TenantId manquant pour la creation d'ajustement compte lot");
  }

  const parsed = createOwnerAccountAdjustmentSchema.parse(req.body ?? {});
  const transaction = await createOwnerAccountAdjustmentByLot(tenantId, syndicateId, lotId, parsed);

  res.status(201).json({
    success: true,
    data: transaction
  });
});

export const downloadLotOwnerAccountStatementHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const lotId = req.params.lotId;

  if (!tenantId) {
    throw badRequest('TenantId manquant pour la generation du releve compte lot');
  }

  const parsedRange = ownerAccountStatementQuerySchema.parse(req.query ?? {});
  const statement = await getOwnerAccountStatementByLot(tenantId, syndicateId, lotId, parsedRange);

  const ownerName =
    [statement.account.contact?.firstName ?? '', statement.account.contact?.lastName ?? ''].join(' ').trim() ||
    statement.account.contact?.legalName ||
    'Propriétaire';

  // Lot S1 : en-tete et signature du mandant de la copropriete, sinon de l'agence.
  const branding = await resolveDocumentBranding(tenantId, syndicateId);
  const pdfBuffer = await buildOwnerAccountStatementPdf(
    {
      syndicateName: statement.account.syndicate?.name || 'Copropriété',
      lotNumber: statement.account.lot?.lotNumber || lotId,
      ownerName,
      currency: statement.account.currency || 'XOF',
      openingBalance: statement.summary.openingBalance,
      closingBalance: statement.summary.closingBalance,
      transactions: statement.transactions.map(tx => ({
        transactionDate: tx.transactionDate,
        type: tx.type,
        label: tx.label,
        debit: tx.debit ? Number(tx.debit) : null,
        credit: tx.credit ? Number(tx.credit) : null,
        balanceAfter: Number(tx.balanceAfter)
      }))
    },
    branding
  );

  const filename = `releve-compte-lot-${lotId}.pdf`;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.status(200).send(pdfBuffer);
});

export const listLotOwnerProfilesHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  if (!tenantId) {
    throw badRequest('TenantId manquant pour la liste des profils proprietaires');
  }
  const { lotId } = profileLotFilterQuerySchema.parse({ lotId: req.query.lotId });
  const [profiles, incompleteLots] = await Promise.all([
    listLotOwnerProfilesBySyndicate(tenantId, syndicateId, lotId),
    listIncompleteOwnerSharesBySyndicate(tenantId, syndicateId)
  ]);
  // `summary.incompleteLots` : lots dont les parts actuelles totalisent moins de 100 % (bandeau d'avertissement).
  res.json({ success: true, data: profiles, summary: { incompleteLots } });
});

export const createLotOwnerProfileHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  if (!tenantId) {
    throw badRequest('TenantId manquant pour la creation du profil proprietaire');
  }
  const parsed = createLotOwnerProfileSchema.parse(req.body ?? {});
  const profile = await createLotOwnerProfileBySyndicate(tenantId, syndicateId, parsed);
  logger.info('Audit: owner profile created', {
    tenantId,
    syndicateId,
    profileId: profile.id,
    actorUserId: req.user?.userId
  });
  res.status(201).json({ success: true, data: profile });
});

export const updateLotOwnerProfileHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const profileId = req.params.ownerProfileId;
  if (!tenantId) {
    throw badRequest('TenantId manquant pour la mise a jour du profil proprietaire');
  }
  const parsed = updateLotOwnerProfileSchema.parse(req.body ?? {});
  const profile = await updateLotOwnerProfileBySyndicate(tenantId, syndicateId, profileId, parsed);
  logger.info('Audit: owner profile updated', { tenantId, syndicateId, profileId, actorUserId: req.user?.userId });
  res.json({ success: true, data: profile });
});

export const listLotTenantProfilesHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  if (!tenantId) {
    throw badRequest('TenantId manquant pour la liste des profils locataires');
  }
  const { lotId } = profileLotFilterQuerySchema.parse({ lotId: req.query.lotId });
  const profiles = await listLotTenantProfilesBySyndicate(tenantId, syndicateId, lotId);
  res.json({ success: true, data: profiles });
});

export const createLotTenantProfileHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  if (!tenantId) {
    throw badRequest('TenantId manquant pour la creation du profil locataire');
  }
  const parsed = createLotTenantProfileSchema.parse(req.body ?? {});
  const profile = await createLotTenantProfileBySyndicate(tenantId, syndicateId, parsed);
  logger.info('Audit: tenant profile created', {
    tenantId,
    syndicateId,
    profileId: profile.id,
    actorUserId: req.user?.userId
  });
  res.status(201).json({ success: true, data: profile });
});

export const updateLotTenantProfileHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const profileId = req.params.tenantProfileId;
  if (!tenantId) {
    throw badRequest('TenantId manquant pour la mise a jour du profil locataire');
  }
  const parsed = updateLotTenantProfileSchema.parse(req.body ?? {});
  const profile = await updateLotTenantProfileBySyndicate(tenantId, syndicateId, profileId, parsed);
  logger.info('Audit: tenant profile updated', { tenantId, syndicateId, profileId, actorUserId: req.user?.userId });
  res.json({ success: true, data: profile });
});

export const listIncidentsHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  if (!tenantId) {
    throw badRequest('TenantId manquant pour la liste des incidents');
  }
  // `?status=` : le service web l'envoie (listSyndicIncidents) ; il était ignoré ici.
  const { status } = incidentListQuerySchema.parse({ status: req.query.status });
  const incidents = await listIncidentsBySyndicate(tenantId, syndicateId, status ? { status } : undefined);
  res.json({ success: true, data: incidents });
});

export const linkIncidentHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  if (!tenantId) {
    throw badRequest("TenantId manquant pour la liaison d'incident maintenance");
  }
  const parsed = linkMaintenanceRequestSchema.parse(req.body ?? {});
  const link = await linkMaintenanceRequestBySyndicate(tenantId, syndicateId, parsed);
  res.status(201).json({ success: true, data: link });
});

export const createIncidentHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  if (!tenantId) {
    throw badRequest("TenantId manquant pour la creation de l'incident");
  }
  const parsed = createIncidentSchema.parse({
    ...req.body,
    syndicateId
  });
  const incident = await createIncidentBySyndicate(tenantId, syndicateId, parsed);
  logger.info('Audit: incident created', {
    tenantId,
    syndicateId,
    incidentId: incident.id,
    actorUserId: req.user?.userId
  });
  res.status(201).json({ success: true, data: incident });
});

export const updateIncidentHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const incidentId = req.params.incidentId;
  if (!tenantId) {
    throw badRequest("TenantId manquant pour la mise a jour de l'incident");
  }
  const parsed = updateIncidentSchema.parse(req.body ?? {});
  const incident = await updateIncidentBySyndicate(tenantId, syndicateId, incidentId, parsed);
  logger.info('Audit: incident updated', { tenantId, syndicateId, incidentId, actorUserId: req.user?.userId });
  res.json({ success: true, data: incident });
});

export const addIncidentImputationHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const incidentId = req.params.incidentId;
  if (!tenantId) {
    throw badRequest("TenantId manquant pour l'imputation d'incident");
  }
  const parsed = createIncidentImputationSchema.parse({
    ...req.body,
    incidentId
  });
  const imputation = await addIncidentImputationBySyndicate(tenantId, syndicateId, incidentId, parsed);
  logger.info('Audit: incident imputation created', {
    tenantId,
    syndicateId,
    incidentId,
    imputationId: imputation.id,
    actorUserId: req.user?.userId
  });
  res.status(201).json({ success: true, data: imputation });
});

export const createChartOfAccountHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  if (!tenantId) {
    throw badRequest('TenantId manquant pour la creation du compte comptable');
  }

  const parsed = createChartOfAccountSchema.parse(req.body ?? {});
  const account = await createChartOfAccountBySyndicate(tenantId, syndicateId, parsed);
  res.status(201).json({ success: true, data: account });
});

export const loadSyndicChartTemplateHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  if (!tenantId) {
    throw badRequest('TenantId manquant pour le chargement du plan comptable');
  }

  const data = await loadSyndicChartTemplateBySyndicate(tenantId, syndicateId);
  res.json({ success: true, data });
});

export const listAccountingJournalsHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  if (!tenantId) {
    throw badRequest('TenantId manquant pour la liste des journaux comptables');
  }

  const fiscalYear = req.query.fiscalYear ? Number(req.query.fiscalYear) : undefined;
  const journals = await listAccountingJournalsBySyndicate(tenantId, syndicateId, fiscalYear);
  res.json({ success: true, data: journals });
});

export const createAccountingJournalHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  if (!tenantId) {
    throw badRequest('TenantId manquant pour la creation du journal comptable');
  }

  const parsed = createAccountingJournalSchema.parse(req.body ?? {});
  const journal = await createAccountingJournalBySyndicate(tenantId, syndicateId, parsed);
  res.status(201).json({ success: true, data: journal });
});

export const createAccountingEntryHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  if (!tenantId) {
    throw badRequest("TenantId manquant pour la creation de l'ecriture comptable");
  }

  const parsed = createJournalEntrySchema.parse(req.body ?? {});
  const entry = await createJournalEntryBySyndicate(tenantId, syndicateId, parsed as any);
  logger.info('Audit: accounting entry created', {
    tenantId,
    syndicateId,
    entryId: entry?.id,
    actorUserId: req.user?.userId
  });

  res.status(201).json({ success: true, data: entry });
});

export const lockAccountingEntryHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const entryId = req.params.entryId;
  if (!tenantId) {
    throw badRequest("TenantId manquant pour le verrouillage de l'ecriture");
  }

  lockJournalEntrySchema.parse(req.body ?? { lock: true });
  const entry = await lockJournalEntryBySyndicate(tenantId, syndicateId, entryId);
  logger.info('Audit: accounting entry locked', { tenantId, syndicateId, entryId, actorUserId: req.user?.userId });
  res.json({ success: true, data: entry });
});

export const listFundsHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  if (!tenantId) {
    throw badRequest('TenantId manquant pour la liste des fonds');
  }
  const funds = await listFundsBySyndicate(tenantId, syndicateId);
  res.json({ success: true, data: funds });
});

export const createFundHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  if (!tenantId) {
    throw badRequest('TenantId manquant pour la creation du fonds');
  }
  const parsed = createSyndicateFundSchema.parse(req.body ?? {});
  const fund = await createSyndicateFundBySyndicate(tenantId, syndicateId, parsed, req.user?.userId);
  res.status(201).json({ success: true, data: fund });
});

export const renameFundHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const fundId = req.params.fundId;
  if (!tenantId) {
    throw badRequest('TenantId manquant pour le renommage du fonds');
  }
  const parsed = renameSyndicateFundSchema.parse(req.body ?? {});
  const fund = await renameSyndicateFundByTenant(tenantId, syndicateId, fundId, parsed, req.user?.userId);
  res.json({ success: true, data: fund });
});

export const adjustFundBalanceHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  const syndicateId = req.params.syndicId;
  const fundId = req.params.fundId;
  if (!tenantId) {
    throw badRequest("TenantId manquant pour l'ajustement du fonds");
  }
  const parsed = adjustSyndicateFundBalanceSchema.parse(req.body ?? {});
  const fund = await adjustSyndicateFundBalanceByTenant(tenantId, syndicateId, fundId, parsed, req.user?.userId);
  res.json({ success: true, data: fund });
});
