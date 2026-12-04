/**
 * Objectifs écartés de l'assistant de démarrage (spec 051) : une ligne = un objectif
 * « non concerné » ; réactiver = supprimer la ligne. Lecture et écriture se font toujours
 * par `tenantId` nommé, jamais par clé composite. La clé n'est pas validée ici.
 */
import type { PrismaTransactionClient } from '../../utils/database';

export async function loadSkippedKeys(db: PrismaTransactionClient, tenantId: string): Promise<Set<string>> {
  const rows = await db.onboardingSkippedObjective.findMany({
    where: { tenantId },
    select: { objectiveKey: true }
  });
  return new Set(rows.map(row => row.objectiveKey));
}

/** Idempotent : écarter deux fois le même objectif ne crée qu'une ligne. */
export async function skipObjective(
  db: PrismaTransactionClient,
  tenantId: string,
  objectiveKey: string,
  userId: string | null
): Promise<void> {
  await db.onboardingSkippedObjective.createMany({
    data: [{ tenantId, objectiveKey, skippedByUserId: userId }],
    skipDuplicates: true
  });
}

/** Idempotent : réactiver un objectif qui n'est pas écarté ne fait rien. */
export async function unskipObjective(
  db: PrismaTransactionClient,
  tenantId: string,
  objectiveKey: string
): Promise<void> {
  await db.onboardingSkippedObjective.deleteMany({ where: { tenantId, objectiveKey } });
}
