import { afterEach, describe, expect, it, vi } from 'vitest';
import { setImpersonationActive } from '../../utils/impersonation-state';

const leaveImpersonation = vi.fn();
const refreshSession = vi.fn();
vi.mock('../../utils/impersonation', () => ({ leaveImpersonation: () => leaveImpersonation() }));
vi.mock('../../utils/api-client', () => ({
  redirectToLogin: vi.fn(),
  refreshSession: () => refreshSession()
}));

import { postEventStream } from '../../utils/event-stream';

describe('postEventStream : accès support', () => {
  afterEach(() => {
    setImpersonationActive(false);
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('401 pendant l’accès support : leaveImpersonation, aucun rafraîchissement ni nouvel envoi', async () => {
    setImpersonationActive(true);
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 401 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(postEventStream('/tenants/t1/ai/chat', {}, { onEvent: () => {} })).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHORIZED'
    });
    expect(leaveImpersonation).toHaveBeenCalledTimes(1);
    expect(refreshSession).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
