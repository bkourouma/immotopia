import { describe, it, expect, vi, beforeEach } from 'vitest';

const get = vi.fn();
const put = vi.fn();
vi.mock('../../utils/api-client', () => ({
  default: { get: (...args: unknown[]) => get(...args), put: (...args: unknown[]) => put(...args) }
}));

import { getOnboardingProgress, setOnboardingObjectiveSkipped } from '../../services/onboarding-service';

const PROGRESS = {
  percent: 40,
  canManage: true,
  doneCount: 4,
  totalCount: 10,
  completed: false,
  nextObjectives: [],
  tracks: [],
  generatedAt: '2026-12-04T08:00:00.000Z'
};

describe('getOnboardingProgress', () => {
  beforeEach(() => {
    get.mockReset();
  });

  it('appelle la route de l’agence, sans paramètre par défaut', async () => {
    get.mockResolvedValue({ data: { success: true, data: PROGRESS } });

    await getOnboardingProgress('t1');

    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith('/tenants/t1/onboarding', undefined);
  });

  it('ajoute fresh=1 quand le recalcul est demandé', async () => {
    get.mockResolvedValue({ data: { success: true, data: PROGRESS } });

    await getOnboardingProgress('t1', { fresh: true });

    expect(get).toHaveBeenCalledWith('/tenants/t1/onboarding', { params: { fresh: 1 } });
  });

  it('n’ajoute aucun paramètre quand fresh est faux', async () => {
    get.mockResolvedValue({ data: { success: true, data: PROGRESS } });

    await getOnboardingProgress('t1', { fresh: false });

    expect(get).toHaveBeenCalledWith('/tenants/t1/onboarding', undefined);
  });

  it('déplie l’enveloppe { success, data }', async () => {
    get.mockResolvedValue({ data: { success: true, data: PROGRESS } });

    await expect(getOnboardingProgress('t1')).resolves.toEqual(PROGRESS);
  });

  it('tolère un corps nu', async () => {
    get.mockResolvedValue({ data: PROGRESS });

    await expect(getOnboardingProgress('t1')).resolves.toEqual(PROGRESS);
  });

  it('propage l’erreur réseau', async () => {
    get.mockRejectedValue(new Error('réseau'));

    await expect(getOnboardingProgress('t1')).rejects.toThrow('réseau');
  });
});

describe('setOnboardingObjectiveSkipped', () => {
  beforeEach(() => {
    put.mockReset();
  });

  it('écarte un objectif : clé encodée dans l’URL, corps { skipped: true }', async () => {
    put.mockResolvedValue({ data: { success: true, data: PROGRESS } });

    await setOnboardingObjectiveSkipped('t1', 'syndic.copro/x', true);

    expect(put).toHaveBeenCalledWith('/tenants/t1/onboarding/objectives/syndic.copro%2Fx', { skipped: true });
  });

  it('réactive un objectif : corps { skipped: false }', async () => {
    put.mockResolvedValue({ data: { success: true, data: PROGRESS } });

    await setOnboardingObjectiveSkipped('t1', 'agence.profil', false);

    expect(put).toHaveBeenCalledWith('/tenants/t1/onboarding/objectives/agence.profil', { skipped: false });
  });

  it('déplie l’enveloppe et tolère un corps nu', async () => {
    put.mockResolvedValueOnce({ data: { success: true, data: PROGRESS } });
    await expect(setOnboardingObjectiveSkipped('t1', 'a', true)).resolves.toEqual(PROGRESS);

    put.mockResolvedValueOnce({ data: PROGRESS });
    await expect(setOnboardingObjectiveSkipped('t1', 'a', true)).resolves.toEqual(PROGRESS);
  });
});
