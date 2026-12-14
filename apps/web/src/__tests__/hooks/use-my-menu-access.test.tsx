import React from 'react';
import { renderHook, act, waitFor } from '@testing-library/react';
import AuthContext from '../../context/AuthContext';
import type { AuthContextType } from '../../types/auth-types';

interface Call {
  tenantId: string | null | undefined;
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
}
const calls: Call[] = [];
vi.mock('../../services/role-menu-service', () => ({
  getMyMenuAccess: (tenantId?: string | null) =>
    new Promise((resolve, reject) => {
      calls.push({ tenantId, resolve, reject });
    })
}));

const { useMyMenuAccess, useMenuAccessReadFailure, useMenuEntryAccess } = await import('../../hooks/useMenuAccess');

const T1 = 'tenant-1';
const T2 = 'tenant-2';
const ok = (permissionKeys: string[] | null = null) => ({
  disabledMenuKeys: [],
  enabledMenuKeys: [],
  permissionKeys
});

function session(user: Record<string, unknown> | null) {
  const value = { user } as unknown as AuthContextType;
  const Session = ({ children }: { children: React.ReactNode }) => (
    <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
  );
  return Session;
}
const member = (tenantId: string, roleKeys: string[]) => ({
  tenantId,
  tenantName: tenantId,
  tenantSlug: null,
  tenantType: 'AGENCY',
  membershipId: 'm',
  roleKeys,
  permissions: []
});
const agent = session({ id: 'u', globalRole: 'USER', memberships: [member(T1, ['TENANT_AGENT'])] });

const last = () => calls[calls.length - 1];
async function settle(call: Call, kind: 'ok' | 'fail', value: unknown = ok()) {
  await act(async () => {
    if (kind === 'ok') call.resolve(value);
    else call.reject(new Error('réseau'));
  });
}

let currentUser: Record<string, unknown> | null = null;

beforeEach(() => {
  currentUser = null;
  calls.length = 0;
});

describe('useMyMenuAccess', () => {
  it('lecture réussie : null reste « sans restriction », un tableau devient un Set', async () => {
    const a = renderHook(() => useMyMenuAccess(T1), { wrapper: agent });
    expect(a.result.current.ready).toBe(false);
    await settle(last(), 'ok', ok(null));
    expect(a.result.current).toMatchObject({ permissions: null, ready: true, failed: false });

    const b = renderHook(() => useMyMenuAccess(T1), { wrapper: agent });
    await settle(last(), 'ok', ok(['PROPERTIES_VIEW']));
    expect(b.result.current.permissions).toEqual(new Set(['PROPERTIES_VIEW']));
    expect(b.result.current.failed).toBe(false);
  });

  it('échec, collaborateur : refus par défaut', async () => {
    const { result } = renderHook(() => useMyMenuAccess(T1), { wrapper: agent });
    await settle(last(), 'fail');
    expect(result.current.ready).toBe(true);
    expect(result.current.failed).toBe(true);
    expect(result.current.permissions).toEqual(new Set());
    expect(result.current.disabled.size).toBe(0);
    expect(result.current.enabled.size).toBe(0);
  });

  it.each([
    ['sans fournisseur', undefined],
    ['sans memberships', session({ id: 'u', globalRole: 'USER' })],
    ['membre d’une autre agence', session({ id: 'u', globalRole: 'USER', memberships: [member(T2, ['TENANT_ADMIN'])] })]
  ])('échec, %s : failed', async (_label, wrapper) => {
    const { result } = renderHook(() => useMyMenuAccess(T1), wrapper ? { wrapper } : undefined);
    await settle(last(), 'fail');
    expect(result.current).toMatchObject({ ready: true, failed: true });
    expect(result.current.permissions).not.toBeNull();
  });

  it.each([
    ['TENANT_ADMIN', session({ id: 'u', globalRole: 'USER', memberships: [member(T1, ['TENANT_ADMIN'])] }), T1],
    ['SUPER_ADMIN', session({ id: 'u', globalRole: 'SUPER_ADMIN' }), T1],
    ['sans tenantId', agent, null]
  ])('échec, %s : sans restriction', async (_label, wrapper, tenantId) => {
    const { result } = renderHook(() => useMyMenuAccess(tenantId), { wrapper });
    await settle(last(), 'fail');
    expect(result.current).toMatchObject({ permissions: null, ready: true, failed: false });
  });

  it('changement d’agence : jamais les droits de la précédente, réponse tardive ignorée', async () => {
    const seen: Array<{ ready: boolean; permissions: Set<string> | null }> = [];
    const { rerender } = renderHook(
      ({ tenantId }: { tenantId: string }) => {
        const state = useMyMenuAccess(tenantId);
        seen.push({ ready: state.ready, permissions: state.permissions });
        return state;
      },
      { wrapper: agent, initialProps: { tenantId: T1 } }
    );
    const first = last();
    await settle(first, 'ok', ok(['A']));
    seen.length = 0;

    rerender({ tenantId: T2 });
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every(s => !s.ready)).toBe(true);
    const second = last();
    expect(second.tenantId).toBe(T2);

    await settle(first, 'ok', ok(['LATE']));
    expect(seen.every(s => !s.ready)).toBe(true);

    await settle(second, 'ok', ok(['B']));
    expect(seen[seen.length - 1]).toEqual({ ready: true, permissions: new Set(['B']) });
  });

  it('aller-retour T1 → T2 → T1 avant la réponse de T2 : jamais l’ancienne lecture de T1', async () => {
    const seen: boolean[] = [];
    const { rerender } = renderHook(
      ({ tenantId }: { tenantId: string }) => {
        const state = useMyMenuAccess(tenantId);
        seen.push(state.ready);
        return state;
      },
      { wrapper: agent, initialProps: { tenantId: T1 } }
    );
    await settle(last(), 'ok', ok(['A']));

    rerender({ tenantId: T2 });
    const second = last();
    seen.length = 0;
    rerender({ tenantId: T1 });
    const third = last();
    expect(third.tenantId).toBe(T1);
    expect(seen.every(ready => !ready)).toBe(true);

    await settle(second, 'ok', ok(['LATE-T2']));
    expect(seen.every(ready => !ready)).toBe(true);

    await settle(third, 'ok', ok(['B']));
    expect(seen[seen.length - 1]).toBe(true);
  });

  it('session chargée après l’échec : l’administrateur n’est plus en échec', async () => {
    const admin = { id: 'u', globalRole: 'USER', memberships: [member(T1, ['TENANT_ADMIN'])] };
    const watcher = renderHook(() => useMenuAccessReadFailure());
    const { result, rerender } = renderHook(() => useMyMenuAccess(T1), {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <AuthContext.Provider value={{ user: currentUser } as unknown as AuthContextType}>
          {children}
        </AuthContext.Provider>
      )
    });
    await settle(last(), 'fail');
    expect(result.current.failed).toBe(true);
    await waitFor(() => expect(watcher.result.current.failed).toBe(true));

    currentUser = admin;
    rerender();
    expect(result.current).toMatchObject({ permissions: null, failed: false, ready: true });
    await waitFor(() => expect(watcher.result.current.failed).toBe(false));
  });

  it('relance : ready retombe à faux puis la lecture réussie efface failed', async () => {
    const { result } = renderHook(() => useMyMenuAccess(T1), { wrapper: agent });
    await settle(last(), 'fail');
    expect(result.current.failed).toBe(true);
    const retry = result.current.retry;

    act(() => result.current.retry());
    expect(result.current).toMatchObject({ ready: false, failed: false });
    expect(result.current.retry).toBe(retry);
    await settle(last(), 'ok', ok(['X']));
    expect(result.current).toMatchObject({ ready: true, failed: false });
  });

  it('un seul retry relit les instances en échec, pas celles en succès', async () => {
    const a = renderHook(() => useMyMenuAccess(T1), { wrapper: agent });
    const b = renderHook(() => useMyMenuAccess(T1), { wrapper: agent });
    const c = renderHook(() => useMyMenuAccess(T1), { wrapper: agent });
    const [ca, cb, cc] = calls.slice(-3);
    await settle(ca, 'fail');
    await settle(cb, 'fail');
    await settle(cc, 'ok', ok(['P']));
    const before = calls.length;

    act(() => a.result.current.retry());
    expect(calls.length).toBe(before + 2);
    expect(a.result.current.ready).toBe(false);
    expect(b.result.current.ready).toBe(false);
    expect(c.result.current.ready).toBe(true);
  });

  it('stabilité : mêmes références d’un rendu à l’autre', async () => {
    const { result, rerender } = renderHook(() => useMyMenuAccess(T1), { wrapper: agent });
    await settle(last(), 'ok', ok(['P']));
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
    expect(result.current.permissions).toBe(first.permissions);
    expect(result.current.disabled).toBe(first.disabled);
  });

  it('stabilité en échec', async () => {
    const { result, rerender } = renderHook(() => useMyMenuAccess(T1), { wrapper: agent });
    await settle(last(), 'fail');
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
  });
});

describe('useMenuAccessReadFailure', () => {
  it('vrai tant qu’une instance est en échec, faux après succès ou démontage', async () => {
    const watcher = renderHook(() => useMenuAccessReadFailure());
    expect(watcher.result.current.failed).toBe(false);

    const a = renderHook(() => useMyMenuAccess(T1), { wrapper: agent });
    await settle(last(), 'fail');
    await waitFor(() => expect(watcher.result.current.failed).toBe(true));

    act(() => watcher.result.current.retry());
    await settle(last(), 'ok', ok(['P']));
    await waitFor(() => expect(watcher.result.current.failed).toBe(false));

    const b = renderHook(() => useMyMenuAccess(T1), { wrapper: agent });
    await settle(last(), 'fail');
    await waitFor(() => expect(watcher.result.current.failed).toBe(true));
    b.unmount();
    await waitFor(() => expect(watcher.result.current.failed).toBe(false));
    a.unmount();
  });
});

describe('useMenuEntryAccess', () => {
  it('collaborateur en échec : entrée soumise à un droit refusée', async () => {
    const { result } = renderHook(() => useMenuEntryAccess(T1, 'agence-roles'), { wrapper: agent });
    await settle(last(), 'fail');
    expect(result.current).toMatchObject({ ready: true, allowed: false, failed: true });
  });

  it('administrateur en échec : autorisé', async () => {
    const admin = session({ id: 'u', globalRole: 'USER', memberships: [member(T1, ['TENANT_ADMIN'])] });
    const { result } = renderHook(() => useMenuEntryAccess(T1, 'agence-roles'), { wrapper: admin });
    await settle(last(), 'fail');
    expect(result.current).toMatchObject({ ready: true, allowed: true, failed: false });
  });
});
