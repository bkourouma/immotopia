import { Request, Response } from 'express';
import { asyncHandler, ForbiddenError, UnauthorizedError } from '../middleware/error-middleware';
import {
  cancelExitBodySchema,
  completeExitBodySchema,
  depositRefundBodySchema,
  keysHandoverBodySchema,
  listExitsQuerySchema,
  lockFinalStatementBodySchema,
  openExitBodySchema,
  parseStepCodeParam,
  parseUuidParam,
  updateExitBodySchema,
  updateExitStepBodySchema
} from '../lib/lease-endings/exit/exit-schemas';
import {
  cancelExit,
  completeExit,
  getLeaseExit,
  listExits,
  lockFinalStatement,
  openLeaseExit,
  recordKeysHandover,
  refundDeposit,
  updateExit,
  updateExitStep
} from '../services/lease-exit-service';
import { parsePagination } from '../utils/pagination-helper';

/**
 * Dossier de sortie — spec 053, lot 4 (contrats : contracts.md §3).
 *
 * Corps et requêtes validés par des schémas zod stricts (`.parse()` en tête),
 * identifiants de chemin par `parseUuidParam` (mal formé = 404). L'agence vient
 * du contexte posé par `requireTenantAccess`, l'acteur du jeton. Aucun
 * `try/catch` : les erreurs typées remontent à `asyncHandler`.
 */
function tenantIdOf(req: Request): string {
  // Jamais `req.params.tenantId` : seul le contexte posé par `requireTenantAccess` fait foi.
  const tenantId = req.tenantContext?.tenantId;
  if (!tenantId) throw new ForbiddenError();
  return tenantId;
}

function actorIdOf(req: Request): string {
  const userId = req.user?.userId;
  if (!userId) throw new UnauthorizedError();
  return userId;
}

export const listExitsHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = listExitsQuerySchema.parse(req.query ?? {});
  const pagination = parsePagination(req.query, { defaultPage: 1, defaultLimit: 50 });
  const result = await listExits(tenantIdOf(req), actorIdOf(req), query, pagination);
  res.json({ success: true, data: result.items, pagination: result.pagination });
});

export const getLeaseExitHandler = asyncHandler(async (req: Request, res: Response) => {
  const leaseId = parseUuidParam(req.params.leaseId);
  const data = await getLeaseExit(tenantIdOf(req), actorIdOf(req), leaseId);
  res.json({ success: true, data });
});

export const openLeaseExitHandler = asyncHandler(async (req: Request, res: Response) => {
  const body = openExitBodySchema.parse(req.body ?? {});
  const leaseId = parseUuidParam(req.params.leaseId);
  const data = await openLeaseExit(tenantIdOf(req), actorIdOf(req), leaseId, body);
  res.status(201).json({ success: true, data });
});

export const updateExitHandler = asyncHandler(async (req: Request, res: Response) => {
  const exitId = parseUuidParam(req.params.exitId);
  const body = updateExitBodySchema.parse(req.body ?? {});
  const data = await updateExit(tenantIdOf(req), actorIdOf(req), exitId, body);
  res.json({ success: true, data });
});

export const updateExitStepHandler = asyncHandler(async (req: Request, res: Response) => {
  const exitId = parseUuidParam(req.params.exitId);
  const stepCode = parseStepCodeParam(req.params.stepCode);
  const body = updateExitStepBodySchema.parse(req.body ?? {});
  const data = await updateExitStep(tenantIdOf(req), actorIdOf(req), exitId, stepCode, body);
  res.json({ success: true, data });
});

export const recordKeysHandoverHandler = asyncHandler(async (req: Request, res: Response) => {
  const exitId = parseUuidParam(req.params.exitId);
  const body = keysHandoverBodySchema.parse(req.body ?? {});
  const data = await recordKeysHandover(tenantIdOf(req), actorIdOf(req), exitId, body);
  res.json({ success: true, data });
});

export const lockFinalStatementHandler = asyncHandler(async (req: Request, res: Response) => {
  const exitId = parseUuidParam(req.params.exitId);
  const body = lockFinalStatementBodySchema.parse(req.body ?? {});
  const data = await lockFinalStatement(tenantIdOf(req), actorIdOf(req), exitId, body);
  res.json({ success: true, data });
});

export const refundDepositHandler = asyncHandler(async (req: Request, res: Response) => {
  const exitId = parseUuidParam(req.params.exitId);
  const body = depositRefundBodySchema.parse(req.body ?? {});
  const data = await refundDeposit(tenantIdOf(req), actorIdOf(req), exitId, body);
  res.json({ success: true, data });
});

export const completeExitHandler = asyncHandler(async (req: Request, res: Response) => {
  const exitId = parseUuidParam(req.params.exitId);
  const body = completeExitBodySchema.parse(req.body ?? {});
  const data = await completeExit(tenantIdOf(req), actorIdOf(req), exitId, body);
  res.json({ success: true, data });
});

export const cancelExitHandler = asyncHandler(async (req: Request, res: Response) => {
  const exitId = parseUuidParam(req.params.exitId);
  const body = cancelExitBodySchema.parse(req.body ?? {});
  const data = await cancelExit(tenantIdOf(req), actorIdOf(req), exitId, body);
  res.json({ success: true, data });
});
