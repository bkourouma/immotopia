/**
 * Référence de dossier contentieux `CTX-AAAA-NNNN` (spec 053, lot 3, plan.md §6).
 *
 * À appeler DANS la transaction qui crée le dossier : le verrou consultatif de
 * transaction (`pg_advisory_xact_lock`, motif de `lib/ai/advisory-lock.ts`) est
 * propre à l'agence et relâché au commit ou rollback ; deux ouvertures
 * simultanées se suivent donc, puis `max + 1`. L'unicité `(tenantId, reference)`
 * du schéma reste le filet de sécurité.
 */
import type { PrismaTransactionClient } from '../../../utils/database';

const PREFIX = 'CTX';

/** Rang d'une référence `CTX-<année>-N` de l'année donnée, ou `null` si elle n'en est pas une. */
export function parseCaseReferenceSequence(reference: string, year: number): number | null {
  const match = /^CTX-(\d{4})-(\d+)$/.exec(reference);
  if (!match || Number(match[1]) !== year) return null;
  const sequence = Number(match[2]);
  return Number.isSafeInteger(sequence) ? sequence : null;
}

export async function allocateCaseReference(
  tx: PrismaTransactionClient,
  tenantId: string,
  now: Date = new Date()
): Promise<string> {
  const year = now.getUTCFullYear();
  const key = `legal-case-ref:${tenantId}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;

  // Le tri texte place « CTX-2026-10000 » avant « CTX-2026-9999 » : on lit les
  // références de l'année et on compare les rangs numériquement.
  const rows = await tx.legalCase.findMany({
    where: { tenantId, reference: { startsWith: `${PREFIX}-${year}-` } },
    select: { reference: true }
  });
  let max = 0;
  for (const row of rows) {
    const sequence = parseCaseReferenceSequence(row.reference, year);
    if (sequence !== null && sequence > max) max = sequence;
  }
  return `${PREFIX}-${year}-${String(max + 1).padStart(4, '0')}`;
}
