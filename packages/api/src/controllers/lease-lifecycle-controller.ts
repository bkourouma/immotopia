import { Request, Response } from 'express';
import { asyncHandler, ForbiddenError } from '../middleware/error-middleware';
import {
  getFinalSettlement,
  getLeaseEvents,
  recordAmendment,
  renewLease,
  reviseRent,
  terminateLease
} from '../lib/lease-lifecycle/service';

function requireTenantId(req: Request): string {
  // Jamais `req.params.tenantId` : seul le contexte posé par `requireTenantAccess` fait foi.
  const tenantId = req.tenantContext?.tenantId;
  if (!tenantId) throw new ForbiddenError();
  return tenantId;
}

export const getLeaseEventsHandler = asyncHandler(async (req: Request, res: Response) => {
  res.json({ success: true, data: await getLeaseEvents(requireTenantId(req), req.params.leaseId) });
});

export const reviseRentHandler = asyncHandler(async (req: Request, res: Response) => {
  const data = await reviseRent(requireTenantId(req), req.params.leaseId, req.body, req.user?.userId);
  res.status(201).json({ success: true, data });
});

export const renewLeaseHandler = asyncHandler(async (req: Request, res: Response) => {
  const data = await renewLease(requireTenantId(req), req.params.leaseId, req.body, req.user?.userId);
  res.status(201).json({ success: true, data });
});

export const recordAmendmentHandler = asyncHandler(async (req: Request, res: Response) => {
  const data = await recordAmendment(requireTenantId(req), req.params.leaseId, req.body, req.user?.userId);
  res.status(201).json({ success: true, data });
});

export const terminateLeaseHandler = asyncHandler(async (req: Request, res: Response) => {
  const data = await terminateLease(requireTenantId(req), req.params.leaseId, req.body, req.user?.userId);
  res.status(201).json({ success: true, data });
});

export const getFinalSettlementHandler = asyncHandler(async (req: Request, res: Response) => {
  res.json({ success: true, data: await getFinalSettlement(requireTenantId(req), req.params.leaseId) });
});
