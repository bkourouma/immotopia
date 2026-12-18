/** N3 : enable / revoke-sessions passent par asyncHandler (403/404 typés, pas de 400 deviné). */
const mockEnable = jest.fn();
const mockRevoke = jest.fn();
const mockUpdateRoles = jest.fn();
jest.mock('../../src/services/membership-service', () => ({
  listMembers: jest.fn(),
  listAssignableMembers: jest.fn(),
  getMemberById: jest.fn(),
  updateMemberRoles: (...a: unknown[]) => mockUpdateRoles(...a),
  disableMember: jest.fn(),
  enableMember: (...a: unknown[]) => mockEnable(...a),
  resetMemberPassword: jest.fn(),
  revokeMemberSessions: (...a: unknown[]) => mockRevoke(...a)
}));

import {
  enableMemberHandler,
  revokeSessionsHandler,
  updateMemberHandler
} from '../../src/controllers/membership-controller';
import { ForbiddenError, NotFoundError } from '../../src/middleware/error-middleware';

function run(handler: any) {
  const req: any = { user: { userId: 'actor' }, params: { tenantId: 't1', userId: 'u2' } };
  const res: any = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
  const next = jest.fn();
  return new Promise<{ res: any; next: jest.Mock }>(resolve => {
    next.mockImplementation(() => resolve({ res, next }));
    res.json.mockImplementation(() => {
      resolve({ res, next });
      return res;
    });
    handler(req, res, next);
  });
}

describe('membership-controller : erreurs typées', () => {
  it('PATCH des profils : 21 identifiants refusés (400), 20 acceptés', async () => {
    const ids = (n: number) =>
      Array.from({ length: n }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
    const call = async (roleIds: string[]) => {
      const req: any = { user: { userId: 'actor' }, params: { tenantId: 't1', userId: 'u2' }, body: { roleIds } };
      const res: any = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
      await updateMemberHandler(req, res, jest.fn());
      return res;
    };
    const tooMany = await call(ids(21));
    expect(tooMany.status).toHaveBeenCalledWith(400);
    expect(mockUpdateRoles).not.toHaveBeenCalled();
    mockUpdateRoles.mockResolvedValue({ id: 'm1' });
    const ok = await call(ids(20));
    expect(ok.status).not.toHaveBeenCalledWith(400);
    expect(mockUpdateRoles).toHaveBeenCalledTimes(1);
  });

  it('enable : ForbiddenError transmise (403), pas de réponse 400', async () => {
    mockEnable.mockRejectedValue(new ForbiddenError('non'));
    const { res, next } = await run(enableMemberHandler);
    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 403 });
    expect(res.status).not.toHaveBeenCalled();
  });

  it('revoke-sessions : ForbiddenError (403) et NotFoundError (404) transmises', async () => {
    mockRevoke.mockRejectedValue(new ForbiddenError('non'));
    expect((await run(revokeSessionsHandler)).next.mock.calls[0][0]).toMatchObject({ statusCode: 403 });
    mockRevoke.mockRejectedValue(new NotFoundError('absent'));
    expect((await run(revokeSessionsHandler)).next.mock.calls[0][0]).toMatchObject({ statusCode: 404 });
  });

  it('revoke-sessions : sessionsRevoked true et nombre de jetons révoqués (M1)', async () => {
    mockRevoke.mockResolvedValue({ sessionsRevoked: true, tokensRevoked: 3 });
    const { res } = await run(revokeSessionsHandler);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, sessionsRevoked: true, tokensRevoked: 3 })
    );
  });
});
