// Contexte de test de l'assistant de démarrage (spec 051), partagé par les tests des parcours.
// Usage : `const db = { tenant: fakeModel({ findFirst: jest.fn().mockResolvedValue(row) }) };`
// puis `createTestOnboardingContext({ db })` et `await objective.detect(ctx)` ; `memo` est le vrai.
import { createOnboardingContext } from '../../src/lib/onboarding/context';
import type { OnboardingContext, OnboardingDb } from '../../src/lib/onboarding/types';

export type FakeOnboardingDb = Record<string, Record<string, jest.Mock>>;

export interface FakeModel extends Record<string, jest.Mock> {
  findFirst: jest.Mock;
  findUnique: jest.Mock;
  findMany: jest.Mock;
  count: jest.Mock;
}

/** Modèle Prisma factice en lecture : aucune ligne par défaut, méthodes remplaçables. */
export function fakeModel(overrides: Partial<Record<string, jest.Mock>> = {}): FakeModel {
  const model: FakeModel = {
    findFirst: jest.fn().mockResolvedValue(null),
    findUnique: jest.fn().mockResolvedValue(null),
    findMany: jest.fn().mockResolvedValue([]),
    count: jest.fn().mockResolvedValue(0)
  };
  for (const [name, mock] of Object.entries(overrides)) {
    if (mock) model[name] = mock;
  }
  return model;
}

export function createTestOnboardingContext(options: {
  db: FakeOnboardingDb;
  tenantId?: string;
  tenantType?: string;
  packs?: string[];
  features?: string[];
  skippedKeys?: string[];
}): OnboardingContext {
  return createOnboardingContext({
    tenantId: options.tenantId ?? 'tenant-1',
    tenantType: options.tenantType ?? 'AGENCY',
    packs: options.packs ?? [],
    features: options.features ?? [],
    db: options.db as unknown as OnboardingDb,
    skippedKeys: options.skippedKeys ?? []
  });
}
