/**
 * Objectifs écartés de l'assistant de démarrage (spec 051) : arguments exacts des appels
 * Prisma (tenantId nommé, jamais de clé composite), idempotence et valeurs renvoyées.
 */
import { loadSkippedKeys, skipObjective, unskipObjective } from '../../src/lib/onboarding/skipped-objectives';
import type { PrismaTransactionClient } from '../../src/utils/database';

function makeDb() {
  const model = { findMany: jest.fn(), createMany: jest.fn(), deleteMany: jest.fn() };
  return { model, db: { onboardingSkippedObjective: model } as unknown as PrismaTransactionClient };
}

describe('objectifs écartés', () => {
  it('loadSkippedKeys filtre par tenantId, sélectionne la clé seule et renvoie un Set', async () => {
    const { model, db } = makeDb();
    model.findMany.mockResolvedValue([{ objectiveKey: 'a' }, { objectiveKey: 'b' }, { objectiveKey: 'a' }]);

    const keys = await loadSkippedKeys(db, 't1');

    expect(model.findMany).toHaveBeenCalledWith({ where: { tenantId: 't1' }, select: { objectiveKey: true } });
    expect(keys).toBeInstanceOf(Set);
    expect([...keys].sort()).toEqual(['a', 'b']);
  });

  it('loadSkippedKeys renvoie un Set vide sans ligne', async () => {
    const { model, db } = makeDb();
    model.findMany.mockResolvedValue([]);
    expect((await loadSkippedKeys(db, 't1')).size).toBe(0);
  });

  it('skipObjective crée la ligne en ignorant les doublons', async () => {
    const { model, db } = makeDb();
    model.createMany.mockResolvedValue({ count: 1 });

    await skipObjective(db, 't1', 'agency.profile', 'u1');

    expect(model.createMany).toHaveBeenCalledWith({
      data: [{ tenantId: 't1', objectiveKey: 'agency.profile', skippedByUserId: 'u1' }],
      skipDuplicates: true
    });
  });

  it('skipObjective accepte un utilisateur null', async () => {
    const { model, db } = makeDb();
    await skipObjective(db, 't1', 'k', null);
    expect(model.createMany).toHaveBeenCalledWith({
      data: [{ tenantId: 't1', objectiveKey: 'k', skippedByUserId: null }],
      skipDuplicates: true
    });
  });

  it('unskipObjective supprime par tenantId et clé, sans clé composite', async () => {
    const { model, db } = makeDb();
    model.deleteMany.mockResolvedValue({ count: 0 });

    await expect(unskipObjective(db, 't1', 'k')).resolves.toBeUndefined();

    expect(model.deleteMany).toHaveBeenCalledWith({ where: { tenantId: 't1', objectiveKey: 'k' } });
  });
});
