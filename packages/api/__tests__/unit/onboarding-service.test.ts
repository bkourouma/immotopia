/**
 * Assistant de démarrage (spec 051, §8.1) : service — cache brut de 30 s par agence,
 * rendu et `canManage` refaits à chaque requête, objectifs écartés (« non concerné »).
 * Le moteur, le registre, les droits et Prisma sont simulés : aucun parcours réel.
 */
import type { RawOnboardingProgress } from '../../src/lib/onboarding/engine';
import type { OnboardingContext, OnboardingProgress, OnboardingTrackDefinition } from '../../src/lib/onboarding/types';

const subscriptionItemFindMany = jest.fn();
const tenantFindFirst = jest.fn();
const skippedFindMany = jest.fn();
const skippedCreateMany = jest.fn();
const skippedDeleteMany = jest.fn();
const getEntitlements = jest.fn();
const hasPermission = jest.fn();
const evaluateOnboarding = jest.fn();
const renderOnboardingProgress = jest.fn();
const tracksForTenant = jest.fn();

jest.mock('../../src/utils/database', () => ({
  prisma: {
    subscriptionItem: { findMany: (...a: unknown[]) => subscriptionItemFindMany(...a) },
    tenant: { findFirst: (...a: unknown[]) => tenantFindFirst(...a) },
    onboardingSkippedObjective: {
      findMany: (...a: unknown[]) => skippedFindMany(...a),
      createMany: (...a: unknown[]) => skippedCreateMany(...a),
      deleteMany: (...a: unknown[]) => skippedDeleteMany(...a)
    }
  }
}));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/services/subscription-v2-service', () => ({
  getEntitlements: (...a: unknown[]) => getEntitlements(...a)
}));
jest.mock('../../src/services/permission-service', () => ({
  hasPermission: (...a: unknown[]) => hasPermission(...a)
}));
jest.mock('../../src/lib/onboarding/engine', () => ({
  evaluateOnboarding: (...a: unknown[]) => evaluateOnboarding(...a),
  renderOnboardingProgress: (...a: unknown[]) => renderOnboardingProgress(...a)
}));
jest.mock('../../src/lib/onboarding/registry', () => ({
  tracksForTenant: (...a: unknown[]) => tracksForTenant(...a)
}));

import { NotFoundError } from '../../src/middleware/error-middleware';
import {
  ONBOARDING_CACHE_TTL_MS,
  ONBOARDING_FRESH_MIN_INTERVAL_MS,
  clearOnboardingCache,
  getOnboardingProgress,
  setObjectiveSkipped
} from '../../src/services/onboarding-service';

const TENANT_A = 'tenant-A';
const TENANT_B = 'tenant-B';
const KNOWN_KEY = 'test.etape.objectif-connu';

function fakeTrack(): OnboardingTrackDefinition {
  const text = () => 'Libellé';
  return {
    key: 'SYNDIC',
    label: text,
    stages: [
      {
        key: 'test.etape',
        label: text,
        objectives: [
          {
            key: KNOWN_KEY,
            label: text,
            description: text,
            points: 100,
            detect: async () => false,
            href: () => null,
            appliesTo: () => false
          }
        ]
      }
    ]
  };
}

let rawCounter = 0;
function nextRaw(): RawOnboardingProgress {
  rawCounter += 1;
  return { tracks: [], objectives: {}, generatedAt: `raw-${rawCounter}` };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const DAY = 24 * 3600 * 1000;
function extensionItem(code: string, overrides: Record<string, unknown> = {}) {
  return {
    status: 'ACTIVE',
    startsAt: new Date(Date.now() - DAY),
    endsAt: null,
    catalogItem: { code },
    ...overrides
  };
}

function lastContext(): OnboardingContext {
  const calls = evaluateOnboarding.mock.calls;
  return calls[calls.length - 1][1] as OnboardingContext;
}

beforeEach(() => {
  jest.clearAllMocks();
  clearOnboardingCache();
  getEntitlements.mockResolvedValue({
    packs: ['SYNDIC'],
    moduleAccess: { MODULE_SYNDIC: 'FULL' },
    features: ['SYNDIC_CORE']
  });
  subscriptionItemFindMany.mockResolvedValue([]);
  tenantFindFirst.mockResolvedValue({ type: 'AGENCY' });
  skippedFindMany.mockResolvedValue([]);
  skippedCreateMany.mockResolvedValue({ count: 1 });
  skippedDeleteMany.mockResolvedValue({ count: 1 });
  hasPermission.mockResolvedValue(false);
  tracksForTenant.mockReturnValue([{ track: fakeTrack(), packs: ['SYNDIC'] }]);
  evaluateOnboarding.mockImplementation(async () => nextRaw());
  renderOnboardingProgress.mockImplementation(
    (raw: RawOnboardingProgress, options: { canManage: boolean }) =>
      ({ generatedAt: raw.generatedAt, canManage: options.canManage }) as unknown as OnboardingProgress
  );
});

afterEach(() => {
  jest.useRealTimers();
});

describe('getOnboardingProgress — cache de 30 s', () => {
  it('expose une durée de 30 s', () => {
    expect(ONBOARDING_CACHE_TTL_MS).toBe(30_000);
  });

  it('un second appel dans les 30 s ne recalcule pas ; au-delà, il recalcule', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-04T10:00:00Z') });
    const first = await getOnboardingProgress(TENANT_A, 'user-1');
    jest.advanceTimersByTime(ONBOARDING_CACHE_TTL_MS - 1);
    const second = await getOnboardingProgress(TENANT_A, 'user-1');
    expect(evaluateOnboarding).toHaveBeenCalledTimes(1);
    expect(second.generatedAt).toBe(first.generatedAt);

    jest.advanceTimersByTime(2);
    const third = await getOnboardingProgress(TENANT_A, 'user-1');
    expect(evaluateOnboarding).toHaveBeenCalledTimes(2);
    expect(third.generatedAt).not.toBe(first.generatedAt);
  });

  it('`fresh: true` sur une entrée de 5 s ou plus recalcule et remplace l’entrée', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-04T10:00:00Z') });
    const first = await getOnboardingProgress(TENANT_A, 'user-1');
    jest.advanceTimersByTime(ONBOARDING_FRESH_MIN_INTERVAL_MS);
    const fresh = await getOnboardingProgress(TENANT_A, 'user-1', { fresh: true });
    const after = await getOnboardingProgress(TENANT_A, 'user-1');
    expect(evaluateOnboarding).toHaveBeenCalledTimes(2);
    expect(fresh.generatedAt).not.toBe(first.generatedAt);
    expect(after.generatedAt).toBe(fresh.generatedAt);
  });

  it('le cache est isolé par agence', async () => {
    await getOnboardingProgress(TENANT_A, 'user-1');
    await getOnboardingProgress(TENANT_B, 'user-1');
    expect(evaluateOnboarding).toHaveBeenCalledTimes(2);
    expect(evaluateOnboarding.mock.calls.map(call => (call[1] as OnboardingContext).tenantId)).toEqual([
      TENANT_A,
      TENANT_B
    ]);
  });

  it('deux appels simultanés de la même agence partagent un seul calcul', async () => {
    const pending = deferred<RawOnboardingProgress>();
    evaluateOnboarding.mockImplementationOnce(() => pending.promise);
    const both = Promise.all([getOnboardingProgress(TENANT_A, 'user-1'), getOnboardingProgress(TENANT_A, 'user-2')]);
    await new Promise(resolve => setImmediate(resolve));
    pending.resolve(nextRaw());
    const [one, two] = await both;
    expect(evaluateOnboarding).toHaveBeenCalledTimes(1);
    expect(one.generatedAt).toBe(two.generatedAt);
  });

  it('un calcul rejeté n’est pas mis en cache', async () => {
    evaluateOnboarding.mockRejectedValueOnce(new Error('panne'));
    await expect(getOnboardingProgress(TENANT_A, 'user-1')).rejects.toThrow('panne');
    await getOnboardingProgress(TENANT_A, 'user-1');
    expect(evaluateOnboarding).toHaveBeenCalledTimes(2);
  });

  it('une invalidation pendant un calcul empêche ce résultat d’entrer en cache', async () => {
    const pending = deferred<RawOnboardingProgress>();
    evaluateOnboarding.mockImplementationOnce(() => pending.promise);
    const slow = getOnboardingProgress(TENANT_A, 'user-1');
    await new Promise(resolve => setImmediate(resolve));
    clearOnboardingCache(TENANT_A);
    const stale = nextRaw();
    pending.resolve(stale);
    expect((await slow).generatedAt).toBe(stale.generatedAt);

    const next = await getOnboardingProgress(TENANT_A, 'user-1');
    expect(evaluateOnboarding).toHaveBeenCalledTimes(2);
    expect(next.generatedAt).not.toBe(stale.generatedAt);
  });

  it('un ancien calcul périmé qui finit après un recalcul n’écrase pas le résultat plus récent', async () => {
    const older = deferred<RawOnboardingProgress>();
    evaluateOnboarding.mockImplementationOnce(() => older.promise);
    const slow = getOnboardingProgress(TENANT_A, 'user-1');
    await new Promise(resolve => setImmediate(resolve));
    clearOnboardingCache(TENANT_A);
    const newer = await getOnboardingProgress(TENANT_A, 'user-1', { fresh: true });
    older.resolve(nextRaw());
    await slow;
    expect((await getOnboardingProgress(TENANT_A, 'user-1')).generatedAt).toBe(newer.generatedAt);
    expect(evaluateOnboarding).toHaveBeenCalledTimes(2);
  });

  it('une agence inconnue lève NotFoundError et rien n’est mis en cache', async () => {
    tenantFindFirst.mockResolvedValueOnce(null);
    await expect(getOnboardingProgress(TENANT_A, 'user-1')).rejects.toBeInstanceOf(NotFoundError);
    expect(evaluateOnboarding).not.toHaveBeenCalled();
  });
});

describe('getOnboardingProgress — `fresh` borné (audit de sécurité)', () => {
  const T0 = new Date('2026-12-04T10:00:00Z');

  it('expose un intervalle minimal de 5 s', () => {
    expect(ONBOARDING_FRESH_MIN_INTERVAL_MS).toBe(5_000);
  });

  it('deux `fresh` simultanés partagent un seul calcul', async () => {
    const pending = deferred<RawOnboardingProgress>();
    evaluateOnboarding.mockImplementationOnce(() => pending.promise);
    const both = Promise.all([
      getOnboardingProgress(TENANT_A, 'user-1', { fresh: true }),
      getOnboardingProgress(TENANT_A, 'user-2', { fresh: true })
    ]);
    await new Promise(resolve => setImmediate(resolve));
    pending.resolve(nextRaw());
    const [one, two] = await both;
    expect(evaluateOnboarding).toHaveBeenCalledTimes(1);
    expect(one.generatedAt).toBe(two.generatedAt);
  });

  it('un `fresh` arrivé pendant un calcul en cours le rejoint au lieu d’en lancer un second', async () => {
    const pending = deferred<RawOnboardingProgress>();
    evaluateOnboarding.mockImplementationOnce(() => pending.promise);
    const plain = getOnboardingProgress(TENANT_A, 'user-1');
    await new Promise(resolve => setImmediate(resolve));
    const fresh = getOnboardingProgress(TENANT_A, 'user-2', { fresh: true });
    pending.resolve(nextRaw());
    expect((await fresh).generatedAt).toBe((await plain).generatedAt);
    expect(evaluateOnboarding).toHaveBeenCalledTimes(1);
  });

  it('un `fresh` sur une entrée de moins de 5 s sert la valeur en cache ; à 5 s, il recalcule', async () => {
    jest.useFakeTimers({ now: T0 });
    const first = await getOnboardingProgress(TENANT_A, 'user-1');

    // Rafale de `fresh` dans la fenêtre : aucun calcul supplémentaire.
    for (let i = 0; i < 5; i += 1) {
      jest.advanceTimersByTime(ONBOARDING_FRESH_MIN_INTERVAL_MS / 5 - 1);
      // eslint-disable-next-line no-await-in-loop -- lectures successives voulues.
      const again = await getOnboardingProgress(TENANT_A, 'user-1', { fresh: true });
      expect(again.generatedAt).toBe(first.generatedAt);
    }
    expect(evaluateOnboarding).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(5); // 5 000 ms depuis la mise en cache.
    const refreshed = await getOnboardingProgress(TENANT_A, 'user-1', { fresh: true });
    expect(evaluateOnboarding).toHaveBeenCalledTimes(2);
    expect(refreshed.generatedAt).not.toBe(first.generatedAt);

    // La fenêtre repart de la nouvelle valeur.
    jest.advanceTimersByTime(ONBOARDING_FRESH_MIN_INTERVAL_MS - 1);
    expect((await getOnboardingProgress(TENANT_A, 'user-1', { fresh: true })).generatedAt).toBe(refreshed.generatedAt);
    expect(evaluateOnboarding).toHaveBeenCalledTimes(2);
  });

  it('après un `PUT` (écart d’objectif), la lecture est recalculée sans attendre les 5 s', async () => {
    jest.useFakeTimers({ now: T0 });
    const before = await getOnboardingProgress(TENANT_A, 'admin');
    jest.advanceTimersByTime(1_000);
    expect((await getOnboardingProgress(TENANT_A, 'admin', { fresh: true })).generatedAt).toBe(before.generatedAt);
    expect(evaluateOnboarding).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(1_000);
    const afterPut = await setObjectiveSkipped(TENANT_A, 'admin', KNOWN_KEY, true);
    expect(evaluateOnboarding).toHaveBeenCalledTimes(2);
    expect(afterPut.generatedAt).not.toBe(before.generatedAt);

    // Les lectures suivantes, `fresh` ou non, servent la valeur recalculée.
    jest.advanceTimersByTime(1_000);
    expect((await getOnboardingProgress(TENANT_A, 'admin', { fresh: true })).generatedAt).toBe(afterPut.generatedAt);
    expect((await getOnboardingProgress(TENANT_A, 'admin')).generatedAt).toBe(afterPut.generatedAt);
    expect(evaluateOnboarding).toHaveBeenCalledTimes(2);
  });

  it('une invalidation suivie d’un `fresh` ne rejoint pas le calcul périmé', async () => {
    const older = deferred<RawOnboardingProgress>();
    evaluateOnboarding.mockImplementationOnce(() => older.promise);
    const slow = getOnboardingProgress(TENANT_A, 'user-1');
    await new Promise(resolve => setImmediate(resolve));
    clearOnboardingCache(TENANT_A);
    const fresh = await getOnboardingProgress(TENANT_A, 'user-1', { fresh: true });
    expect(evaluateOnboarding).toHaveBeenCalledTimes(2);
    const stale = nextRaw();
    older.resolve(stale);
    await slow;
    expect(fresh.generatedAt).not.toBe(stale.generatedAt);
  });
});

describe('getOnboardingProgress — rendu et canManage hors cache', () => {
  it('canManage suit l’utilisateur sur un même résultat en cache', async () => {
    hasPermission.mockImplementation(async (userId: string) => userId === 'admin');
    const admin = await getOnboardingProgress(TENANT_A, 'admin');
    const agent = await getOnboardingProgress(TENANT_A, 'agent');
    expect(evaluateOnboarding).toHaveBeenCalledTimes(1);
    expect(admin.canManage).toBe(true);
    expect(agent.canManage).toBe(false);
    expect(hasPermission).toHaveBeenCalledWith('admin', 'TENANT_SETTINGS_EDIT', TENANT_A);
    expect(hasPermission).toHaveBeenCalledWith('agent', 'TENANT_SETTINGS_EDIT', TENANT_A);
  });

  it('le rendu (libellés traduits) est refait à chaque requête à partir du même brut', async () => {
    await getOnboardingProgress(TENANT_A, 'user-1');
    await getOnboardingProgress(TENANT_A, 'user-1');
    expect(renderOnboardingProgress).toHaveBeenCalledTimes(2);
    const [firstRaw] = renderOnboardingProgress.mock.calls[0];
    const [secondRaw] = renderOnboardingProgress.mock.calls[1];
    expect(secondRaw).toBe(firstRaw);
    expect(renderOnboardingProgress.mock.calls[0][1]).toEqual({ canManage: false });
  });
});

describe('getOnboardingProgress — contexte du moteur', () => {
  it('ajoute les extensions en vigueur aux packs, sans doublon ni extension terminée ou expirée', async () => {
    const now = Date.now();
    subscriptionItemFindMany.mockResolvedValue([
      extensionItem('EXT_INVENTAIRE_WHATSAPP'),
      extensionItem('EXT_INVENTAIRE_WHATSAPP'),
      extensionItem('EXT_EXPIREE', { endsAt: new Date(now - 1000) }),
      extensionItem('EXT_FUTURE', { startsAt: new Date(now + DAY) }),
      extensionItem('EXT_TERMINEE', { status: 'ENDED' }),
      extensionItem('SYNDIC')
    ]);
    await getOnboardingProgress(TENANT_A, 'user-1');

    expect(subscriptionItemFindMany).toHaveBeenCalledWith({
      where: { tenantId: TENANT_A, status: { not: 'ENDED' }, catalogItem: { kind: 'EXTENSION' } },
      select: { status: true, startsAt: true, endsAt: true, catalogItem: { select: { code: true } } }
    });
    const ctx = lastContext();
    expect(ctx.packs).toEqual(['SYNDIC', 'EXT_INVENTAIRE_WHATSAPP']);
    expect(ctx.features).toEqual(['SYNDIC_CORE']);
    expect(ctx.tenantType).toBe('AGENCY');
    expect(ctx.tenantId).toBe(TENANT_A);
  });

  it('tracksForTenant reçoit les packs et l’accès aux modules des droits', async () => {
    subscriptionItemFindMany.mockResolvedValue([extensionItem('EXT_INVENTAIRE_WHATSAPP')]);
    await getOnboardingProgress(TENANT_A, 'user-1');
    expect(tracksForTenant).toHaveBeenCalledWith({ packs: ['SYNDIC'], moduleAccess: { MODULE_SYNDIC: 'FULL' } });
    expect(evaluateOnboarding.mock.calls[0][0]).toEqual(tracksForTenant.mock.results[0].value);
  });

  it('transmet les objectifs écartés de l’agence, lus par tenantId', async () => {
    skippedFindMany.mockResolvedValue([{ objectiveKey: KNOWN_KEY }]);
    await getOnboardingProgress(TENANT_A, 'user-1');
    expect(skippedFindMany).toHaveBeenCalledWith({ where: { tenantId: TENANT_A }, select: { objectiveKey: true } });
    expect([...lastContext().skippedKeys]).toEqual([KNOWN_KEY]);
    expect(tenantFindFirst).toHaveBeenCalledWith({ where: { id: TENANT_A }, select: { type: true } });
  });
});

describe('setObjectiveSkipped', () => {
  it('écarte un objectif connu, vide le cache de l’agence et renvoie l’avancement recalculé', async () => {
    const before = await getOnboardingProgress(TENANT_A, 'admin');
    const after = await setObjectiveSkipped(TENANT_A, 'admin', KNOWN_KEY, true);

    expect(skippedCreateMany).toHaveBeenCalledWith({
      data: [{ tenantId: TENANT_A, objectiveKey: KNOWN_KEY, skippedByUserId: 'admin' }],
      skipDuplicates: true
    });
    expect(skippedDeleteMany).not.toHaveBeenCalled();
    expect(evaluateOnboarding).toHaveBeenCalledTimes(2);
    expect(after.generatedAt).not.toBe(before.generatedAt);
    // Le résultat recalculé est celui qui reste en cache.
    expect((await getOnboardingProgress(TENANT_A, 'admin')).generatedAt).toBe(after.generatedAt);
    expect(evaluateOnboarding).toHaveBeenCalledTimes(2);
  });

  it('réactive un objectif par deleteMany nommant l’agence et vide le cache', async () => {
    await getOnboardingProgress(TENANT_A, 'admin');
    await setObjectiveSkipped(TENANT_A, 'admin', KNOWN_KEY, false);
    expect(skippedDeleteMany).toHaveBeenCalledWith({ where: { tenantId: TENANT_A, objectiveKey: KNOWN_KEY } });
    expect(skippedCreateMany).not.toHaveBeenCalled();
    expect(evaluateOnboarding).toHaveBeenCalledTimes(2);
  });

  it('est idempotent : deux écarts et deux réactivations répondent sans erreur', async () => {
    await setObjectiveSkipped(TENANT_A, 'admin', KNOWN_KEY, true);
    await setObjectiveSkipped(TENANT_A, 'admin', KNOWN_KEY, true);
    skippedDeleteMany.mockResolvedValue({ count: 0 });
    await setObjectiveSkipped(TENANT_A, 'admin', KNOWN_KEY, false);
    await setObjectiveSkipped(TENANT_A, 'admin', KNOWN_KEY, false);
    expect(skippedCreateMany).toHaveBeenCalledTimes(2);
    expect(skippedCreateMany.mock.calls.every(call => call[0].skipDuplicates === true)).toBe(true);
    expect(skippedDeleteMany).toHaveBeenCalledTimes(2);
  });

  it('une clé inconnue lève NotFoundError sans aucune écriture ni invalidation', async () => {
    await getOnboardingProgress(TENANT_A, 'admin');
    await expect(setObjectiveSkipped(TENANT_A, 'admin', 'cle.inconnue', true)).rejects.toBeInstanceOf(NotFoundError);
    await expect(setObjectiveSkipped(TENANT_A, 'admin', 'cle.inconnue', false)).rejects.toThrow(
      'Objectif introuvable.'
    );
    expect(skippedCreateMany).not.toHaveBeenCalled();
    expect(skippedDeleteMany).not.toHaveBeenCalled();
    await getOnboardingProgress(TENANT_A, 'admin');
    expect(evaluateOnboarding).toHaveBeenCalledTimes(1);
  });

  it('une clé d’un parcours non ouvert à l’agence est refusée', async () => {
    tracksForTenant.mockReturnValue([]);
    await expect(setObjectiveSkipped(TENANT_A, 'admin', KNOWN_KEY, true)).rejects.toBeInstanceOf(NotFoundError);
    expect(skippedCreateMany).not.toHaveBeenCalled();
  });

  it('accepte un objectif non applicable (appliesTo faux) d’un parcours ouvert', async () => {
    await expect(setObjectiveSkipped(TENANT_A, 'admin', KNOWN_KEY, true)).resolves.toBeDefined();
    expect(skippedCreateMany).toHaveBeenCalledTimes(1);
  });

  it('l’écriture sur l’agence A n’invalide pas le cache de l’agence B', async () => {
    const b = await getOnboardingProgress(TENANT_B, 'admin');
    await setObjectiveSkipped(TENANT_A, 'admin', KNOWN_KEY, true);
    const calls = evaluateOnboarding.mock.calls.length;
    expect((await getOnboardingProgress(TENANT_B, 'admin')).generatedAt).toBe(b.generatedAt);
    expect(evaluateOnboarding).toHaveBeenCalledTimes(calls);
  });
});
