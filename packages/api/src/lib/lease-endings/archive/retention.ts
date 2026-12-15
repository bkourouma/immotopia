/**
 * Conservation des baux clos (spec 053, partie H, H10) et passe quotidienne
 * « signalement des dossiers à échéance de conservation » (contracts.md §9).
 *
 * H10 : conservation 10 ans par défaut, SANS purge automatique. Ce module ne
 * supprime rien et n'écrit rien : il calcule la date de fin de conservation et
 * compte, par agence, les baux dont l'échéance est passée (signalement seul).
 */
import { prisma } from '../../../utils/database';
import { logger } from '../../../utils/logger';

export interface RetentionExpiredInput {
  tenantId: string;
  /** Début de journée UTC du passage. */
  today: Date;
}

/** Début du jour UTC d'une date. */
export function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

/**
 * Fin de conservation : jour UTC de la clôture + `years` années civiles.
 * Un 29 février sans équivalent l'année cible bascule au 1er mars (la
 * conservation n'est jamais raccourcie : option prudente).
 */
export function computeRetentionUntil(closedAt: Date, years: number): Date {
  return new Date(Date.UTC(closedAt.getUTCFullYear() + years, closedAt.getUTCMonth(), closedAt.getUTCDate()));
}

/** Conservation échue : `retentionUntil` ≤ jour courant (UTC). Sans date, jamais échue. */
export function isRetentionExpired(retentionUntil: Date | null | undefined, today: Date): boolean {
  if (!retentionUntil) return false;
  return startOfUtcDay(retentionUntil).getTime() <= startOfUtcDay(today).getTime();
}

/**
 * Compte les baux clos de l'agence dont la conservation est échue. Signalement
 * seulement : un journal par agence, aucune notification, aucune écriture.
 */
export async function flagRetentionExpired(input: RetentionExpiredInput): Promise<{ count: number }> {
  const count = await prisma.rentalLease.count({
    where: {
      tenant_id: input.tenantId,
      closed_at: { not: null },
      retention_until: { lte: startOfUtcDay(input.today) }
    }
  });
  if (count > 0) {
    logger.info('Baux clos dont la conservation est échue (aucune purge automatique)', {
      tenantId: input.tenantId,
      count
    });
  }
  return { count };
}
