import { DocumentType, Prisma, RentalDocumentStatus, RentalDocumentType, RentalPaymentStatus } from '@prisma/client';
import { t } from '../../i18n';
import { AppError, NotFoundError } from '../../middleware/error-middleware';
import { generateDocument } from '../../services/document-generation-service';
import { prisma } from '../../utils/database';
import { withExclusiveSection } from '../ai/advisory-lock';
import {
  assertReceiptPaymentEligible,
  ReceiptNotEligibleError,
  type ReceiptIneligibleReason
} from './payment-receipt-eligibility';

/**
 * Quittance idempotente d'un paiement de loyer (une seule par paiement).
 *
 * Point d'entrée commun de la route « Quittance » d'un paiement, de la génération groupée et du prélèvement
 * (`lib/direct-debit/collectors/rental.ts`) : tous prennent le même verrou, donc se suivent au lieu de
 * fabriquer deux numéros pour le même paiement.
 */

const RECEIPT_LOCK_OPTIONS = { maxWaitMs: 10_000, timeoutMs: 120_000 };

/** Nom historique de la clé (le prélèvement la prenait déjà) : conservé pour que les deux flux s'excluent. */
export const receiptLockKey = (tenantId: string, paymentId: string) => `direct-debit-receipt:${tenantId}:${paymentId}`;

export { ReceiptNotEligibleError };
export type { ReceiptIneligibleReason };

/** Relations renvoyées avec le document : mêmes que `generateDocument`, donc même DTO. */
export const RECEIPT_DOCUMENT_INCLUDE = {
  lease: { select: { id: true, lease_number: true } },
  installment: { select: { id: true, period_year: true, period_month: true } },
  payment: { select: { id: true, amount: true, method: true } },
  template: { select: { id: true, name: true, doc_type: true } },
  createdBy: { select: { id: true, email: true, fullName: true } }
} as const;

/** Du plus récent au plus ancien ; une date d'émission absente passe en dernier (tri déterministe). */
export const RECEIPT_ORDER_BY: Prisma.RentalDocumentOrderByWithRelationInput[] = [
  { issued_at: { sort: 'desc', nulls: 'last' } },
  { created_at: 'desc' }
];

export interface EnsureReceiptResult {
  /** Document locatif complet (à passer par `toRentalDocumentDto` avant de le renvoyer). */
  document: Awaited<ReturnType<typeof generateDocument>>;
  created: boolean;
}

export interface EnsureReceiptOptions {
  /** Échéance à laquelle rattacher la quittance (prélèvement) ; sinon la première affectation du paiement. */
  installmentId?: string;
}

/**
 * Renvoie la quittance FINAL du paiement, ou la génère si elle n'existe pas. Sous section exclusive : deux appels
 * simultanés (deux onglets, route et prélèvement) donnent un seul document.
 *
 * Erreurs : `NotFoundError` (paiement inconnu ou d'une autre agence), `ReceiptNotEligibleError` (400 : paiement
 * non réussi ou sans bail), puis celles de `generateDocument` (aucun modèle de quittance, champs manquants).
 */
export async function ensurePaymentReceipt(
  tenantId: string,
  paymentId: string,
  actorUserId: string,
  options: EnsureReceiptOptions = {}
): Promise<EnsureReceiptResult> {
  return withExclusiveSection(
    receiptLockKey(tenantId, paymentId),
    async () => {
      // Sous le verrou : un rejet ou une annulation survenu AVANT ce point est vu, comme une quittance déjà
      // fabriquée. Un changement de statut PENDANT le rendu ne l'est pas : il est rattrapé après l'insertion
      // (voir plus bas).
      await assertReceiptPaymentEligible(tenantId, paymentId);

      const existing = await prisma.rentalDocument.findFirst({
        where: {
          tenant_id: tenantId,
          type: RentalDocumentType.RENT_RECEIPT,
          status: RentalDocumentStatus.FINAL,
          payment_id: paymentId
        },
        orderBy: RECEIPT_ORDER_BY,
        include: RECEIPT_DOCUMENT_INCLUDE
      });
      if (existing) return { document: existing, created: false };

      const document = await generateDocument(
        tenantId,
        DocumentType.RENT_RECEIPT,
        paymentId,
        undefined,
        options.installmentId ? { installmentId: options.installmentId } : undefined,
        actorUserId
      );

      // Le statut est relu APRÈS la génération, toujours dans la section exclusive : si le paiement n'est plus
      // réussi, la quittance qui vient d'être créée est annulée et rien n'est renvoyé comme valide.
      // Il reste une fenêtre étroite : une annulation dont la transaction a déjà annulé les quittances FINAL,
      // mais n'est pas encore validée au moment de cette relecture. La fermer demanderait un verrou de ligne sur le paiement.
      const current = await prisma.rentalPayment.findFirst({
        where: { id: paymentId, tenant_id: tenantId },
        select: { status: true }
      });
      if (!current || current.status !== RentalPaymentStatus.SUCCESS) {
        await prisma.rentalDocument.updateMany({
          where: { id: document.id, tenant_id: tenantId },
          data: { status: RentalDocumentStatus.VOID }
        });
        throw new ReceiptNotEligibleError('NOT_SUCCESS', t('Seul un paiement réussi donne droit à une quittance.'));
      }
      return { document, created: true };
    },
    RECEIPT_LOCK_OPTIONS
  );
}

export type ReceiptBatchReason = 'NOT_FOUND' | 'NOT_SUCCESS' | 'NO_LEASE' | 'FAILED';

export interface ReceiptDocumentSummary {
  id: string;
  document_number: string | null;
  issued_at: Date | null;
}

export interface ReceiptBatchResult {
  paymentId: string;
  outcome: 'CREATED' | 'EXISTING' | 'SKIPPED';
  reason?: ReceiptBatchReason;
  message?: string;
  document?: ReceiptDocumentSummary;
}

const summaryOf = (document: ReceiptDocumentSummary): ReceiptDocumentSummary => ({
  id: document.id,
  document_number: document.document_number,
  issued_at: document.issued_at
});

function skippedResult(paymentId: string, error: unknown): ReceiptBatchResult {
  if (error instanceof NotFoundError) return { paymentId, outcome: 'SKIPPED', reason: 'NOT_FOUND' };
  if (error instanceof ReceiptNotEligibleError) {
    return { paymentId, outcome: 'SKIPPED', reason: error.reason, message: error.message };
  }
  // Erreur typée (aucun modèle, champs manquants…) : son message est destiné à l'utilisateur. Une erreur
  // inattendue (disque, SQL) ne livre jamais son texte.
  const message = error instanceof AppError ? error.message : t('Erreur lors de la génération du document');
  return { paymentId, outcome: 'SKIPPED', reason: 'FAILED', message };
}

/** Budget de temps par défaut d'une génération groupée : au-delà, les paiements restants sont différés. */
export const RECEIPT_BATCH_TIME_BUDGET_MS = 90_000;

export interface ReceiptBatchOptions {
  /** Vrai quand le client est parti : on s'arrête avant le paiement suivant (aucun objet Express ici). */
  isAborted?: () => boolean;
  timeBudgetMs?: number;
  now?: () => number;
}

/**
 * Génère les quittances de plusieurs paiements, UN APRÈS L'AUTRE (le rendu est lourd), dans l'ordre reçu. Un
 * échec n'interrompt pas les suivants. `paymentIds` : identifiants valides, sans doublon (vérifié par l'appelant).
 *
 * Chaque paiement prend et relâche SA section exclusive (`ensurePaymentReceipt`) : jamais une section tenue sur
 * tout le lot, car le sémaphore sous-jacent est partagé par tout le processus (2 emplacements, toutes agences).
 * Entre deux paiements : client parti, on s'arrête et on renvoie ce qui est fait ; budget de temps épuisé, ce
 * paiement et les suivants sortent SKIPPED/FAILED (à relancer).
 */
export async function ensurePaymentReceiptsBatch(
  tenantId: string,
  paymentIds: string[],
  actorUserId: string,
  options: ReceiptBatchOptions = {}
): Promise<ReceiptBatchResult[]> {
  const { isAborted, timeBudgetMs = RECEIPT_BATCH_TIME_BUDGET_MS, now = Date.now } = options;
  const startedAt = now();
  const results: ReceiptBatchResult[] = [];
  for (const paymentId of paymentIds) {
    if (isAborted?.()) break;
    if (now() - startedAt >= timeBudgetMs) {
      results.push({
        paymentId,
        outcome: 'SKIPPED',
        reason: 'FAILED',
        message: t('Temps imparti dépassé : relancez la génération pour ce paiement.')
      });
      continue;
    }
    try {
      const { document, created } = await ensurePaymentReceipt(tenantId, paymentId, actorUserId);
      results.push({ paymentId, outcome: created ? 'CREATED' : 'EXISTING', document: summaryOf(document) });
    } catch (error) {
      results.push(skippedResult(paymentId, error));
    }
  }
  return results;
}

export interface PaymentReceiptRef {
  id: string;
  document_number: string | null;
  issued_at: string | null;
}

/**
 * Quittance FINAL la plus récente de chaque paiement, en UNE requête (jamais une par ligne). Les paiements sans
 * quittance n'ont pas d'entrée dans la table renvoyée.
 */
export async function loadLatestReceipts(
  tenantId: string,
  paymentIds: string[]
): Promise<Map<string, PaymentReceiptRef>> {
  const latest = new Map<string, PaymentReceiptRef>();
  if (paymentIds.length === 0) return latest;
  const rows = await prisma.rentalDocument.findMany({
    where: {
      tenant_id: tenantId,
      type: RentalDocumentType.RENT_RECEIPT,
      status: RentalDocumentStatus.FINAL,
      payment_id: { in: paymentIds }
    },
    orderBy: RECEIPT_ORDER_BY,
    select: { id: true, document_number: true, issued_at: true, payment_id: true }
  });
  for (const row of rows) {
    // Trié du plus récent au plus ancien : la première ligne d'un paiement est la bonne.
    if (!row.payment_id || latest.has(row.payment_id)) continue;
    latest.set(row.payment_id, {
      id: row.id,
      document_number: row.document_number,
      issued_at: row.issued_at ? row.issued_at.toISOString() : null
    });
  }
  return latest;
}
