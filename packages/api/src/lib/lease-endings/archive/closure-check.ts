/**
 * Contrôle de clôture d'un bail (spec 053, partie H, contracts.md §7).
 *
 * Lecture seule. Tous les blocages applicables sont listés, chacun avec ce
 * qu'il faut faire. Le solde vient de `computeLegalClaim` (aucun calcul de
 * solde réécrit ici).
 */
import { LeaseExitStatus, LegalCaseOutcome, LegalCaseStatus, RentalLeaseStatus } from '@prisma/client';
import { NotFoundError } from '../../../middleware/error-middleware';
import type { PrismaTransactionClient } from '../../../utils/database';
import { computeLegalClaim, toCents } from '../legal/claim';

export type ClosureBlockerCode =
  'NOT_ENDED' | 'ALREADY_CLOSED' | 'EXIT_NOT_COMPLETED' | 'LEGAL_CASE_OPEN' | 'BALANCE_NOT_ZERO';

export interface ClosureBlocker {
  code: ClosureBlockerCode;
  message: string;
}

export interface ClosureCheck {
  closable: boolean;
  blockers: ClosureBlocker[];
  /** Solde courant du bail (« 150000.00 »). */
  balance: string;
  /** Le dernier dossier contentieux clos est classé « irrécouvrable ». */
  irrecoverable: boolean;
}

export async function computeClosureCheck(
  client: PrismaTransactionClient,
  tenantId: string,
  leaseId: string
): Promise<ClosureCheck> {
  const lease = await client.rentalLease.findFirst({
    where: { id: leaseId, tenant_id: tenantId },
    select: { status: true, closed_at: true }
  });
  if (!lease) throw new NotFoundError('Bail introuvable.');

  const [lastExit, openCases, lastClosedCase, claim] = await Promise.all([
    client.leaseExit.findFirst({
      where: { tenantId, leaseId, status: { not: LeaseExitStatus.CANCELED } },
      orderBy: { createdAt: 'desc' },
      select: { status: true }
    }),
    client.legalCase.count({ where: { tenantId, leaseId, status: LegalCaseStatus.OPEN } }),
    client.legalCase.findFirst({
      where: { tenantId, leaseId, status: LegalCaseStatus.CLOSED },
      orderBy: { closedAt: 'desc' },
      select: { outcome: true }
    }),
    computeLegalClaim(client, tenantId, leaseId)
  ]);

  const irrecoverable = lastClosedCase?.outcome === LegalCaseOutcome.IRRECOVERABLE;
  const balanceIsZero = toCents(claim.total) === 0;
  const blockers: ClosureBlocker[] = [];

  if (lease.status !== RentalLeaseStatus.ENDED) {
    blockers.push({
      code: 'NOT_ENDED',
      message: "Le bail n'est pas terminé : mettez-y fin avant de le clore."
    });
  }
  if (lease.closed_at) {
    blockers.push({ code: 'ALREADY_CLOSED', message: 'Ce bail est déjà clos.' });
  }
  if (!lastExit || lastExit.status !== LeaseExitStatus.COMPLETED) {
    blockers.push({
      code: 'EXIT_NOT_COMPLETED',
      message: !lastExit
        ? 'Aucun dossier de sortie : ouvrez-le et terminez-le avant de clore le bail.'
        : 'Terminez le dossier de sortie avant de clore le bail.'
    });
  }
  if (openCases > 0) {
    blockers.push({
      code: 'LEGAL_CASE_OPEN',
      message: 'Un dossier contentieux est encore ouvert : clôturez-le avant de clore le bail.'
    });
  }
  if (!balanceIsZero && !irrecoverable) {
    blockers.push({
      code: 'BALANCE_NOT_ZERO',
      message:
        "Le solde du bail n'est pas nul : soldez-le, ou classez le dossier contentieux en « irrécouvrable », avant de clore le bail."
    });
  }

  return { closable: blockers.length === 0, blockers, balance: claim.total, irrecoverable };
}
