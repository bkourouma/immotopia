/**
 * Approvisionnement des comptes de trésorerie avant un règlement fournisseur.
 *
 * Depuis le 29 septembre 2026 (BUG-2026-09-29-003) la validation d'un règlement
 * refuse toute sortie qui rendrait le compte négatif (« Solde insuffisant sur
 * <compte> »). Les générateurs d'historique validaient pourtant les règlements
 * AVANT d'avoir posé l'apport qui les finance : le premier règlement d'une
 * agence neuve échouait, et l'historique restait à moitié écrit (chantiers sans
 * règlements). Ce n'est pas un défaut de l'application, dont la règle est
 * voulue : c'est l'ordre du seed.
 *
 * `fundPaymentTx` se place dans la transaction du règlement, entre
 * `createSupplierPaymentTx` et `validateSupplierPaymentTx` : il résout le compte
 * débité exactement comme le moteur (même résolveur), lit son solde et, s'il est
 * insuffisant, passe un apport de l'exploitant (compte courant d'associé, 4621)
 * daté juste avant le règlement. La règle de l'application n'est jamais
 * contournée : l'apport est une vraie écriture, visible en comptabilité.
 */
import { createHash } from 'crypto';

import type { HistoryContext } from './types';

type Tx = Parameters<Parameters<typeof import('../../../src/utils/database').prisma.$transaction>[0]>[0];

/** Pas d'arrondi de l'apport : évite des soldes « pile » à chaque règlement. */
const FUNDING_STEP = 500_000;

/** Identifiant stable de la pièce d'apport d'un règlement (idempotence). */
function fundingPieceId(tenantId: string, paymentId: string): string {
  const h = createHash('sha1').update(`${tenantId}:SEED_FUNDING:${paymentId}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/**
 * Garantit que le compte qui sera débité par la validation du règlement
 * `paymentId` couvre son montant. À appeler dans la transaction du règlement.
 */
export async function fundPaymentTx(tx: Tx, tenantId: string, paymentId: string): Promise<void> {
  const [{ unpackPaymentMethod }, accounts, balance, accounting] = await Promise.all([
    import('../../../src/lib/finance/supplier-payment-method'),
    import('../../../src/lib/treasury/accounts'),
    import('../../../src/lib/treasury/balance'),
    import('../../../src/lib/finance/accounting')
  ]);
  const payment = await tx.supplierPayment.findFirst({
    where: { id: paymentId, tenantId },
    select: { id: true, amount: true, method: true, paymentDate: true }
  });
  if (!payment) return;
  const amount = Number(payment.amount);
  const { method, treasuryAccountId } = unpackPaymentMethod(payment.method);
  const treasury = await accounts.resolveOutflowTreasuryAccountTx(tx, tenantId, { method, treasuryAccountId });
  const available = await balance.treasuryBalanceTx(tx, tenantId, treasury.chartOfAccountId);
  if (available >= amount) return;

  const shortfall = amount - available;
  const funding = Math.ceil(shortfall / FUNDING_STEP) * FUNDING_STEP;
  // Daté 3 h avant le règlement : l'histoire reste cohérente (l'argent est là avant d'être dépensé).
  const date = new Date(payment.paymentDate.getTime() - 3 * 3_600_000);
  const journalId = await accounting.ensureOperationalJournalTx(tx, tenantId, date.getUTCFullYear(), treasury.journal);
  const equityId = await accounts.ensureChartAccountTx(tx, tenantId, '4621', 'Associés, comptes courants', 'LIABILITY');
  await accounting.postDocumentEntryTx(tx, {
    tenantId,
    journalId,
    entryDate: date,
    reference: `APP-${paymentId.slice(0, 8).toUpperCase()}`,
    description: 'Apport en compte courant d’associé — alimentation de trésorerie',
    documentType: 'TREASURY_FUNDING' as never,
    documentId: fundingPieceId(tenantId, paymentId),
    lines: [
      { accountId: treasury.chartOfAccountId, debit: funding, label: `Apport — ${treasury.label}` },
      { accountId: equityId, credit: funding, label: 'Apport de l’exploitant' }
    ]
  });
}

/**
 * Garantit qu'un compte de trésorerie `source` couvre une sortie de `amount`
 * (virement, versement DGI) AVANT que le service ne la refuse. Le contrôle de
 * l'application lit le solde GLOBAL du compte, écritures futures comprises,
 * alors que le seed écrit l'histoire dans le désordre : les règlements de
 * chantier et la paie, rangés sur la banque, la rendent négative avant que les
 * apports mensuels ne soient passés. On passe donc, juste avant la sortie, un
 * apport qui comble exactement l'écart. Retourne le montant apporté (0 si rien).
 */
export async function ensureSourceFunded(
  ctx: HistoryContext,
  source: { id: string; chartOfAccountId: string; label: string; kind: string },
  amount: number,
  date: Date,
  withConstruction: boolean
): Promise<number> {
  const [{ prisma }, accounting, accounts, balance] = await Promise.all([
    import('../../../src/utils/database'),
    import('../../../src/lib/finance/accounting'),
    import('../../../src/lib/treasury/accounts'),
    import('../../../src/lib/treasury/balance')
  ]);
  const { tenantId } = ctx;
  return prisma.$transaction(
    async tx => {
      const available = await balance.treasuryBalanceTx(tx, tenantId, source.chartOfAccountId);
      if (available >= amount) return 0;
      const funding = Math.ceil((amount - available) / FUNDING_STEP) * FUNDING_STEP;
      const when = new Date(date.getTime() - 3_600_000);
      const journalId = await accounting.ensureOperationalJournalTx(
        tx,
        tenantId,
        when.getUTCFullYear(),
        source.kind === 'CASH' ? 'CASH' : 'BANK'
      );
      const counterpart = withConstruction
        ? await accounts.ensureChartAccountTx(tx, tenantId, '4191', 'Clients, avances et acomptes reçus', 'LIABILITY')
        : await accounts.ensureChartAccountTx(tx, tenantId, '4621', 'Associés, comptes courants', 'LIABILITY');
      const key = `${source.id}:${when.getTime()}:${amount}`;
      await accounting.postDocumentEntryTx(tx, {
        tenantId,
        journalId,
        entryDate: when,
        reference: `APP-${when.getUTCFullYear()}${String(when.getUTCMonth() + 1).padStart(2, '0')}${String(when.getUTCDate()).padStart(2, '0')}-${createHash('sha1').update(key).digest('hex').slice(0, 5).toUpperCase()}`,
        description: withConstruction
          ? 'Appels de fonds acquéreurs encaissés — alimentation de trésorerie'
          : 'Apport en compte courant d’associé — alimentation de trésorerie',
        documentType: 'TREASURY_FUNDING' as never,
        documentId: fundingPieceId(tenantId, key),
        lines: [
          { accountId: source.chartOfAccountId, debit: funding, label: `Apport — ${source.label}` },
          {
            accountId: counterpart,
            credit: funding,
            label: withConstruction ? 'Appels de fonds acquéreurs' : 'Apport de l’exploitant'
          }
        ]
      });
      return funding;
    },
    { timeout: 60_000 }
  );
}

/** Pièce d'apport d'un décaissement de caisse (retrouvée par `repointPaymentEntry`). */
export const cashFundingPieceId = fundingPieceId;

/**
 * Même chose que `fundPaymentTx` pour les décaissements que le moteur débite de
 * la caisse (règlements de tâcheron, de salaire, de loyer de terrain, pièces de
 * caisse) : depuis la recette du 16 décembre 2026 ils passent eux aussi par le
 * contrôle de solde. `documentId` est l'identifiant de la pièce (règlement ou
 * bon de caisse) : l'apport lui est rattaché, pour que le rangement ultérieur
 * des règlements sur la banque (`repointPaymentEntry`) emporte aussi l'apport et
 * que la caisse ne reste pas créditée de milliards.
 */
export async function fundCashOutflowTx(
  tx: Tx,
  tenantId: string,
  params: { documentId: string; amount: number; date: Date; treasuryAccountId?: string | null }
): Promise<void> {
  const [accounts, balance, accounting] = await Promise.all([
    import('../../../src/lib/treasury/accounts'),
    import('../../../src/lib/treasury/balance'),
    import('../../../src/lib/finance/accounting')
  ]);
  let treasury: { chartOfAccountId: string; label: string; journal: 'CASH' | 'BANK' };
  if (params.treasuryAccountId) {
    const row = await tx.treasuryAccount.findFirst({
      where: { id: params.treasuryAccountId, tenantId },
      select: { chartOfAccountId: true, label: true, kind: true }
    });
    if (!row) return;
    treasury = {
      chartOfAccountId: row.chartOfAccountId,
      label: row.label,
      journal: row.kind === 'CASH' ? 'CASH' : 'BANK'
    };
  } else {
    treasury = await accounts.ensureDefaultTreasuryAccountTx(tx, tenantId, 'CASH');
  }
  const available = await balance.treasuryBalanceTx(tx, tenantId, treasury.chartOfAccountId);
  if (available >= params.amount) return;
  const funding = Math.ceil((params.amount - available) / FUNDING_STEP) * FUNDING_STEP;
  const when = new Date(params.date.getTime() - 3 * 3_600_000);
  const journalId = await accounting.ensureOperationalJournalTx(tx, tenantId, when.getUTCFullYear(), treasury.journal);
  const counterpart = await accounts.ensureChartAccountTx(
    tx,
    tenantId,
    '4621',
    'Associés, comptes courants',
    'LIABILITY'
  );
  await accounting.postDocumentEntryTx(tx, {
    tenantId,
    journalId,
    entryDate: when,
    reference: `APP-${params.documentId.slice(0, 8).toUpperCase()}`,
    description: 'Apport en compte courant d’associé — alimentation de trésorerie',
    documentType: 'TREASURY_FUNDING' as never,
    documentId: fundingPieceId(tenantId, params.documentId),
    lines: [
      { accountId: treasury.chartOfAccountId, debit: funding, label: `Apport — ${treasury.label}` },
      { accountId: counterpart, credit: funding, label: 'Apport de l’exploitant' }
    ]
  });
}

/** Lit le montant et la date d'une pièce de décaissement de caisse, puis l'approvisionne (voir `fundCashOutflowTx`). */
export async function fundCashOutflowForTx(
  tx: Tx,
  tenantId: string,
  kind: 'contractorPayment' | 'salaryPayment' | 'landLeasePayment' | 'cashVoucher',
  id: string
): Promise<void> {
  const where = { id, tenantId };
  if (kind === 'cashVoucher') {
    const row = await tx.cashVoucher.findFirst({ where, select: { id: true, amount: true, voucherDate: true } });
    if (row)
      await fundCashOutflowTx(tx, tenantId, { documentId: row.id, amount: Number(row.amount), date: row.voucherDate });
    return;
  }
  if (kind === 'salaryPayment') {
    const row = await tx.salaryPayment.findFirst({
      where,
      select: { id: true, amount: true, paymentDate: true, treasuryAccountId: true }
    });
    if (row) {
      await fundCashOutflowTx(tx, tenantId, {
        documentId: row.id,
        amount: Number(row.amount),
        date: row.paymentDate,
        treasuryAccountId: row.treasuryAccountId
      });
    }
    return;
  }
  const row =
    kind === 'contractorPayment'
      ? await tx.contractorPayment.findFirst({ where, select: { id: true, amount: true, paymentDate: true } })
      : await tx.landLeasePayment.findFirst({ where, select: { id: true, amount: true, paymentDate: true } });
  if (row)
    await fundCashOutflowTx(tx, tenantId, { documentId: row.id, amount: Number(row.amount), date: row.paymentDate });
}

/**
 * Suit le rangement d'un règlement sur la banque / le Mobile Money : l'apport
 * passé pour lui (voir `fundCashOutflowTx`) change de compte avec lui, au lieu de
 * laisser la caisse créditée. Sans apport pour cette pièce, ne fait rien.
 */
export async function moveCashFundingTx(
  tx: Tx,
  tenantId: string,
  paymentDocumentId: string | null,
  cashChartOfAccountId: string,
  targetChartOfAccountId: string,
  bankJournalId: string
): Promise<void> {
  if (!paymentDocumentId) return;
  const funding = await tx.journalEntry.findFirst({
    where: {
      tenantId,
      documentType: 'TREASURY_FUNDING' as never,
      documentId: fundingPieceId(tenantId, paymentDocumentId)
    },
    select: { id: true }
  });
  if (!funding) return;
  const line = await tx.journalEntryLine.findFirst({
    where: { entryId: funding.id, accountId: cashChartOfAccountId, debit: { gt: 0 } },
    select: { id: true }
  });
  if (!line) return;
  await tx.journalEntryLine.update({ where: { id: line.id }, data: { accountId: targetChartOfAccountId } });
  await tx.journalEntry.update({ where: { id: funding.id }, data: { journalId: bankJournalId } });
}
