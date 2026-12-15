import type { Request, Response } from 'express';
import { asyncHandler, ForbiddenError } from '../middleware/error-middleware';
import {
  contestNoticeSchema,
  makeNoticeEffectiveSchema,
  noticeInputSchema,
  noticeRegisterQuerySchema,
  noticeUpdateSchema,
  notifyNoticeSchema,
  withdrawNoticeSchema
} from '../lib/lease-endings/notices/notice-schemas';
import {
  checkLeaseNotice,
  contestNotice,
  createLeaseNotice,
  getNotice,
  listLeaseNotices,
  listNotices,
  makeNoticeEffective,
  notifyNotice,
  updateNotice,
  withdrawNotice
} from '../services/lease-notices-service';

/**
 * Congés et préavis, registre — spec 053, lot 2 (contracts.md §2).
 *
 * Schéma zod strict appelé en tête (`.parse()`), erreurs typées du service
 * remontées par `asyncHandler` : aucun `try/catch` ici. Les identifiants de
 * chemin sont vérifiés par le service (mal formé = 404).
 */
function tenantIdOf(req: Request): string {
  // Jamais `req.params.tenantId` : seul le contexte posé par `requireTenantAccess` fait foi.
  const tenantId = req.tenantContext?.tenantId;
  if (!tenantId) throw new ForbiddenError();
  return tenantId;
}

const actorOf = (req: Request): string | undefined => req.user?.userId;

export const listNoticesHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = noticeRegisterQuerySchema.parse(req.query ?? {});
  const result = await listNotices(tenantIdOf(req), query);
  res.json({ success: true, data: result.items, pagination: result.pagination });
});

export const listLeaseNoticesHandler = asyncHandler(async (req: Request, res: Response) => {
  res.json({ success: true, data: await listLeaseNotices(tenantIdOf(req), req.params.leaseId) });
});

export const createLeaseNoticeHandler = asyncHandler(async (req: Request, res: Response) => {
  const body = noticeInputSchema.parse(req.body ?? {});
  const data = await createLeaseNotice(tenantIdOf(req), req.params.leaseId, body, actorOf(req));
  res.status(201).json({ success: true, data });
});

export const checkLeaseNoticeHandler = asyncHandler(async (req: Request, res: Response) => {
  const body = noticeInputSchema.parse(req.body ?? {});
  res.json({ success: true, data: await checkLeaseNotice(tenantIdOf(req), req.params.leaseId, body) });
});

export const getNoticeHandler = asyncHandler(async (req: Request, res: Response) => {
  res.json({ success: true, data: await getNotice(tenantIdOf(req), req.params.noticeId) });
});

export const updateNoticeHandler = asyncHandler(async (req: Request, res: Response) => {
  const body = noticeUpdateSchema.parse(req.body ?? {});
  res.json({ success: true, data: await updateNotice(tenantIdOf(req), req.params.noticeId, body, actorOf(req)) });
});

export const notifyNoticeHandler = asyncHandler(async (req: Request, res: Response) => {
  const body = notifyNoticeSchema.parse(req.body ?? {});
  res.json({ success: true, data: await notifyNotice(tenantIdOf(req), req.params.noticeId, body, actorOf(req)) });
});

export const contestNoticeHandler = asyncHandler(async (req: Request, res: Response) => {
  const body = contestNoticeSchema.parse(req.body ?? {});
  res.json({ success: true, data: await contestNotice(tenantIdOf(req), req.params.noticeId, body, actorOf(req)) });
});

export const withdrawNoticeHandler = asyncHandler(async (req: Request, res: Response) => {
  const body = withdrawNoticeSchema.parse(req.body ?? {});
  res.json({ success: true, data: await withdrawNotice(tenantIdOf(req), req.params.noticeId, body, actorOf(req)) });
});

export const makeNoticeEffectiveHandler = asyncHandler(async (req: Request, res: Response) => {
  const body = makeNoticeEffectiveSchema.parse(req.body ?? {});
  res.json({
    success: true,
    data: await makeNoticeEffective(tenantIdOf(req), req.params.noticeId, body, actorOf(req))
  });
});
