import { MobileMoneyOperator, Prisma, TreasuryAccountKind, TreasuryDocumentStatus } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../utils/database';
import type { PrismaTransactionClient } from '../../utils/database';
import { badRequest, conflict, notFound } from '../errors';
import { postDocumentEntryTx } from '../finance/accounting';
import { roundMoney } from '../finance/money';
import { journalResolver } from '../owner-account/accounts';
import { reverseDocumentEntryTx } from '../owner-account/sync';
import { DEFAULT_WITHHOLDING_ACCOUNT, getAgencyFinanceSettings } from '../settings/finance-settings';
import { ensureChartAccountTx, ensureDefaultTreasuryAccountTx, journalForKind } from './accounts';
import { assertTreasuryCanPayTx } from './balance';
import { escapeLike } from '../../utils/like-escape';
import { t } from '../../i18n';

/**
 * Trésorerie de l'agence — lot 10 (conformité SYSCOHADA).
 *
 * Trois familles de pièces : les comptes de trésorerie eux-mêmes (paramétrage,
 * pas de pièce comptable), les virements internes entre deux comptes
 * (`TreasuryTransfer`, numérotés VIR-AAAA-NNNN) et les versements à la DGI des
 * retenues à la source collectées (`TaxRemittance`, numérotés DGI-AAAA-NNNN).
 *
 * Numérotation annuelle : même motif que `createOwnerPayout`
 * (`lib/owner-account/service.ts`) — on relit le dernier numéro de l'année
 * dans la transaction, jamais de compteur séparé, sous un verrou consultatif
 * par agence (clé propre à chaque série : VIR-, DGI-) posé avant la lecture.
 *
 * Annulation : atomique. Le statut attendu (VALIDATED) est vérifié DANS la
 * transaction par un `updateMany` conditionnel ; une seconde annulation
 * concurrente lève un 409 et ne contre-passe rien.
 *
 * Chaque lecture et chaque écriture est filtrée par `tenantId` : une agence ne
 * voit et ne touche que sa propre trésorerie.
 */

// ---------------------------------------------------------------------------
// Comptes de trésorerie
// ---------------------------------------------------------------------------

export interface TreasuryAccountDto {
  id: string;
  kind: TreasuryAccountKind;
  label: string;
  accountNumber: string;
  mmOperator: MobileMoneyOperator | null;
  bankName: string | null;
  bankAccountRef: string | null;
  isDefault: boolean;
  isActive: boolean;
  balance: number;
}

type TreasuryAccountRow = Prisma.TreasuryAccountGetPayload<Record<string, never>>;

function toAccountDto(row: TreasuryAccountRow, balance: number): TreasuryAccountDto {
  return {
    id: row.id,
    kind: row.kind,
    label: row.label,
    accountNumber: row.accountNumber,
    mmOperator: row.mmOperator,
    bankName: row.bankName,
    bankAccountRef: row.bankAccountRef,
    isDefault: row.isDefault,
    isActive: row.isActive,
    balance
  };
}

/** Solde (débit − crédit) des comptes du plan désignés, agrégé en SQL. */
async function balancesByChartAccount(tenantId: string, chartOfAccountIds: string[]): Promise<Map<string, number>> {
  if (!chartOfAccountIds.length) return new Map();
  const grouped = await prisma.journalEntryLine.groupBy({
    by: ['accountId'],
    where: { account: { tenantId }, accountId: { in: chartOfAccountIds } },
    _sum: { debit: true, credit: true }
  });
  return new Map(
    grouped.map(row => [row.accountId, roundMoney(Number(row._sum.debit ?? 0) - Number(row._sum.credit ?? 0))])
  );
}

const accountOrder: Prisma.TreasuryAccountFindManyArgs['orderBy'] = [
  { isDefault: 'desc' },
  { kind: 'asc' },
  { createdAt: 'asc' }
];

export async function listAccounts(tenantId: string): Promise<TreasuryAccountDto[]> {
  let accounts = await prisma.treasuryAccount.findMany({ where: { tenantId }, orderBy: accountOrder });
  if (!accounts.length) {
    // Une agence qui n'a pas ouvert la page Trésorerie doit pouvoir encaisser
    // un loyer : on lui crée ses comptes par défaut avant de lister.
    await prisma.$transaction(async tx => {
      await ensureDefaultTreasuryAccountTx(tx, tenantId, TreasuryAccountKind.CASH);
      await ensureDefaultTreasuryAccountTx(tx, tenantId, TreasuryAccountKind.BANK);
    });
    accounts = await prisma.treasuryAccount.findMany({ where: { tenantId }, orderBy: accountOrder });
  }
  const balances = await balancesByChartAccount(
    tenantId,
    accounts.map(a => a.chartOfAccountId)
  );
  return accounts.map(a => toAccountDto(a, balances.get(a.chartOfAccountId) ?? 0));
}

export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform(v => (v ? v : null));

const digitsAccountNumber = z
  .string()
  .trim()
  .refine(v => /^\d{2,20}$/.test(v), { message: 'Un numéro de compte ne contient que des chiffres' });

const ACCOUNT_NUMBER_PREFIXES: Record<TreasuryAccountKind, string[]> = {
  CASH: ['5711', '571'],
  BANK: ['52'],
  MOBILE_MONEY: ['55'],
  CHECKS_TO_CASH: ['513'],
  CARDS_TO_CASH: ['515']
};

function assertAccountNumberMatchesKind(kind: TreasuryAccountKind, accountNumber: string) {
  const prefixes = ACCOUNT_NUMBER_PREFIXES[kind];
  if (!prefixes.some(prefix => accountNumber.startsWith(prefix))) {
    throw badRequest(
      t('Le numéro de compte doit commencer par {{prefixes}} pour la nature {{nature}}', {
        prefixes: prefixes.join(' ou '),
        nature: kind
      })
    );
  }
}

const createAccountSchema = z.object({
  kind: z.nativeEnum(TreasuryAccountKind),
  label: z.string().trim().min(1).max(120),
  accountNumber: digitsAccountNumber,
  mmOperator: z.nativeEnum(MobileMoneyOperator).nullish(),
  bankName: optionalText(120),
  bankAccountRef: optionalText(60),
  isDefault: z.boolean().optional().default(false)
});

export async function createAccount(tenantId: string, body: unknown): Promise<TreasuryAccountDto> {
  const input = createAccountSchema.parse(body);
  assertAccountNumberMatchesKind(input.kind, input.accountNumber);

  const already = await prisma.treasuryAccount.findFirst({
    where: { tenantId, accountNumber: input.accountNumber },
    select: { id: true }
  });
  if (already)
    throw conflict(t('Un compte de trésorerie porte déjà le numéro {{numero}}', { numero: input.accountNumber }));

  const created = await prisma.$transaction(async tx => {
    const chartOfAccountId = await ensureChartAccountTx(tx, tenantId, input.accountNumber, input.label, 'ASSET');

    if (input.isDefault) {
      await tx.treasuryAccount.updateMany({
        where: {
          tenantId,
          kind: input.kind,
          isDefault: true,
          ...(input.kind === TreasuryAccountKind.MOBILE_MONEY ? { mmOperator: input.mmOperator ?? null } : {})
        },
        data: { isDefault: false }
      });
    }

    return tx.treasuryAccount.create({
      data: {
        tenantId,
        kind: input.kind,
        label: input.label,
        accountNumber: input.accountNumber,
        chartOfAccountId,
        mmOperator: input.kind === TreasuryAccountKind.MOBILE_MONEY ? (input.mmOperator ?? null) : null,
        bankName: input.bankName,
        bankAccountRef: input.bankAccountRef,
        isDefault: input.isDefault
      }
    });
  });
  return toAccountDto(created, 0);
}

const patchAccountSchema = z.object({
  label: z.string().trim().min(1).max(120).optional(),
  bankName: optionalText(120),
  bankAccountRef: optionalText(60),
  isDefault: z.boolean().optional(),
  isActive: z.boolean().optional()
});

/**
 * Modifie un compte de trésorerie. Le numéro et la nature ne se modifient
 * jamais : envoyés dans le corps, ils sont simplement ignorés — un compte
 * change de libellé ou de statut, jamais de classe comptable.
 */
export async function patchAccount(tenantId: string, accountId: string, body: unknown): Promise<TreasuryAccountDto> {
  const input = patchAccountSchema.parse(body);
  const account = await prisma.treasuryAccount.findFirst({ where: { id: accountId, tenantId } });
  if (!account) throw notFound('Compte de trésorerie introuvable');

  if (input.isActive === false) {
    const otherActive = await prisma.treasuryAccount.count({
      where: { tenantId, kind: account.kind, isActive: true, id: { not: account.id } }
    });
    if (otherActive === 0) {
      throw badRequest('Impossible de désactiver le dernier compte actif de cette nature.');
    }
  }

  // Un compte désactivé ne peut pas porter le « défaut » de sa nature (recette F1, FIN-03).
  const willBeActive = input.isActive ?? account.isActive;
  if (input.isDefault && !willBeActive) {
    throw badRequest(t('Un compte désactivé ne peut pas être le compte par défaut de sa nature.'));
  }

  const updated = await prisma.$transaction(async tx => {
    const sameGroup = {
      tenantId,
      kind: account.kind,
      ...(account.kind === TreasuryAccountKind.MOBILE_MONEY ? { mmOperator: account.mmOperator } : {})
    };
    if (!willBeActive && account.isDefault) {
      // Le défaut passe au plus ancien autre compte actif du même groupe.
      const successor = await tx.treasuryAccount.findFirst({
        where: { ...sameGroup, isActive: true, id: { not: account.id } },
        orderBy: { createdAt: 'asc' },
        select: { id: true }
      });
      if (successor)
        await tx.treasuryAccount.update({ where: { id: successor.id, tenantId }, data: { isDefault: true } });
    }
    if (input.isDefault) {
      await tx.treasuryAccount.updateMany({
        where: {
          tenantId,
          kind: account.kind,
          isDefault: true,
          id: { not: account.id },
          ...(account.kind === TreasuryAccountKind.MOBILE_MONEY ? { mmOperator: account.mmOperator } : {})
        },
        data: { isDefault: false }
      });
    }
    return tx.treasuryAccount.update({
      // `tenantId` en plus de l'id : anticipe le futur garde-fou Prisma (lot D
      // du plan multi-tenant).
      where: { id: account.id, tenantId },
      data: {
        ...(input.label !== undefined ? { label: input.label } : {}),
        ...(input.bankName !== undefined ? { bankName: input.bankName } : {}),
        ...(input.bankAccountRef !== undefined ? { bankAccountRef: input.bankAccountRef } : {}),
        ...(!willBeActive ? { isDefault: false } : input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {})
      }
    });
  });

  const balances = await balancesByChartAccount(tenantId, [updated.chartOfAccountId]);
  return toAccountDto(updated, balances.get(updated.chartOfAccountId) ?? 0);
}

// ---------------------------------------------------------------------------
// Noms d'utilisateurs — même motif que `cash-sessions/service.ts`
// ---------------------------------------------------------------------------

async function userNames(ids: Array<string | null | undefined>): Promise<Map<string, string>> {
  const unique = Array.from(new Set(ids.filter((id): id is string => Boolean(id))));
  if (!unique.length) return new Map();
  const users = await prisma.user.findMany({
    where: { id: { in: unique } },
    select: { id: true, fullName: true, email: true }
  });
  return new Map(users.map(u => [u.id, u.fullName || u.email]));
}

export async function accountLabels(tenantId: string, ids: string[]): Promise<Map<string, string>> {
  const unique = Array.from(new Set(ids));
  if (!unique.length) return new Map();
  const accounts = await prisma.treasuryAccount.findMany({
    where: { tenantId, id: { in: unique } },
    select: { id: true, label: true }
  });
  return new Map(accounts.map(a => [a.id, a.label]));
}

// ---------------------------------------------------------------------------
// Virements internes
// ---------------------------------------------------------------------------

export interface TreasuryTransferDto {
  id: string;
  number: string;
  fromTreasuryAccountId: string;
  fromLabel: string;
  toTreasuryAccountId: string;
  toLabel: string;
  amount: number;
  transferredAt: string;
  reference: string | null;
  notes: string | null;
  status: TreasuryDocumentStatus;
  voidReason: string | null;
  voidedAt: string | null;
  createdByName: string | null;
}

const transferNumber = (year: number, sequence: number) => `VIR-${year}-${String(sequence).padStart(4, '0')}`;
const remittanceNumber = (year: number, sequence: number) => `DGI-${year}-${String(sequence).padStart(4, '0')}`;

type TransferRow = Prisma.TreasuryTransferGetPayload<Record<string, never>>;

function toTransferDto(row: TransferRow, labels: Map<string, string>, names: Map<string, string>): TreasuryTransferDto {
  return {
    id: row.id,
    number: transferNumber(row.year, row.sequence),
    fromTreasuryAccountId: row.fromTreasuryAccountId,
    fromLabel: labels.get(row.fromTreasuryAccountId) ?? '',
    toTreasuryAccountId: row.toTreasuryAccountId,
    toLabel: labels.get(row.toTreasuryAccountId) ?? '',
    amount: Number(row.amount),
    transferredAt: row.transferredAt.toISOString(),
    reference: row.reference,
    notes: row.notes,
    status: row.status,
    voidReason: row.voidReason,
    voidedAt: row.voidedAt ? row.voidedAt.toISOString() : null,
    createdByName: row.createdByUserId ? (names.get(row.createdByUserId) ?? null) : null
  };
}

/** Vrai si `v` (AAAA-MM-JJ) est un vrai jour du calendrier : 2026-02-31 devient le 3 mars, donc refusé. */
export const isRealDay = (v: string) => {
  const d = new Date(`${v}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};

export const ymd = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date attendue au format AAAA-MM-JJ.')
  .refine(isRealDay, 'Date invalide.');
export const emptyToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);
export const listPageParam = z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(1_000_000).optional());
export const listLimitParam = z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(100).optional());

/** Bornes [from 00:00:00, to 23:59:59.999] (UTC). */
export function parseRange(from: string | undefined, to: string | undefined) {
  const start = from ? new Date(`${from}T00:00:00.000Z`) : undefined;
  const end = to ? new Date(`${to}T23:59:59.999Z`) : undefined;
  const invalid = (start && Number.isNaN(start.getTime())) || (end && Number.isNaN(end.getTime()));
  return { start, end, invalid: Boolean(invalid), reversed: Boolean(start && end && start > end) };
}

export function refineRange(v: { from?: string; to?: string }, ctx: z.RefinementCtx) {
  const r = parseRange(v.from, v.to);
  if (r.invalid) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Date invalide.' });
  else if (r.reversed)
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'La date de début doit précéder la date de fin.' });
}

export const statusListSchema = z.preprocess(
  v => {
    const raw = emptyToUndefined(v);
    return typeof raw === 'string'
      ? raw
          .split(',')
          .map(x => x.trim())
          .filter(Boolean)
      : raw;
  },
  z.array(z.nativeEnum(TreasuryDocumentStatus)).min(1).optional()
);

const listTransfersFilterSchema = z
  .object({
    from: z.preprocess(emptyToUndefined, ymd.optional()),
    to: z.preprocess(emptyToUndefined, ymd.optional()),
    accountId: z.preprocess(emptyToUndefined, z.string().trim().guid().optional()),
    status: statusListSchema,
    search: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
    minAmount: z.preprocess(emptyToUndefined, z.coerce.number().finite().optional()),
    maxAmount: z.preprocess(emptyToUndefined, z.coerce.number().finite().optional()),
    page: listPageParam,
    limit: listLimitParam
  })
  .superRefine((value, ctx) => {
    refineRange(value, ctx);
    if (value.minAmount !== undefined && value.maxAmount !== undefined && value.minAmount > value.maxAmount)
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Le montant minimal doit précéder le montant maximal.' });
  });

export interface ListTransfersFilters {
  from?: unknown;
  to?: unknown;
  accountId?: unknown;
  status?: unknown;
  search?: unknown;
  minAmount?: unknown;
  maxAmount?: unknown;
  page?: unknown;
  limit?: unknown;
}

export async function listTransfers(tenantId: string, filters: ListTransfersFilters = {}) {
  const f = listTransfersFilterSchema.parse(filters);
  const paged = f.page !== undefined || f.limit !== undefined;
  const page = f.page ?? 1;
  const limit = f.limit ?? 20;
  const { start, end } = parseRange(f.from, f.to);
  const where: Prisma.TreasuryTransferWhereInput = { tenantId };
  if (start || end) where.transferredAt = { ...(start ? { gte: start } : {}), ...(end ? { lte: end } : {}) };
  if (f.accountId) where.OR = [{ fromTreasuryAccountId: f.accountId }, { toTreasuryAccountId: f.accountId }];
  if (f.status) where.status = { in: f.status };
  if (f.minAmount !== undefined || f.maxAmount !== undefined) {
    where.amount = {
      ...(f.minAmount !== undefined ? { gte: f.minAmount } : {}),
      ...(f.maxAmount !== undefined ? { lte: f.maxAmount } : {})
    };
  }
  if (f.search) {
    where.AND = [
      {
        OR: [
          { reference: { contains: escapeLike(f.search), mode: 'insensitive' } },
          { notes: { contains: escapeLike(f.search), mode: 'insensitive' } }
        ]
      }
    ];
  }
  const query = {
    where,
    orderBy: [{ transferredAt: 'desc' as const }, { id: 'desc' as const }],
    ...(paged ? { skip: (page - 1) * limit, take: limit } : {})
  };
  const [transfers, total] = paged
    ? await Promise.all([prisma.treasuryTransfer.findMany(query), prisma.treasuryTransfer.count({ where })])
    : [await prisma.treasuryTransfer.findMany(query), 0];
  const [labels, names] = await Promise.all([
    accountLabels(
      tenantId,
      transfers.flatMap(t => [t.fromTreasuryAccountId, t.toTreasuryAccountId])
    ),
    userNames(transfers.map(t => t.createdByUserId))
  ]);
  const items = transfers.map(t => toTransferDto(t, labels, names));
  return paged ? { items, total, page, pageSize: limit } : items;
}

/**
 * Date d'une pièce de trésorerie. `z.coerce.date()` seul laisse passer le
 * 31 février (reporté au 3 mars) et l'an 1900 ou 2099 (recette F1, FIN-04) :
 * on exige un vrai jour du calendrier, à partir de 2000, jamais dans le futur
 * (même règle que la date d'un reversement propriétaire ; un jour de marge
 * pour les fuseaux).
 */
export const operationDate = z
  .preprocess(
    v => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) && !isRealDay(v.slice(0, 10)) ? 'invalide' : v),
    z.coerce.date()
  )
  .refine(d => d.getUTCFullYear() >= 2000, { message: 'La date est trop ancienne (avant 2000).' })
  .refine(d => d.getTime() <= Date.now() + 24 * 3600 * 1000, { message: 'La date ne peut pas être dans le futur.' });

const createTransferSchema = z.object({
  fromTreasuryAccountId: z.string().trim().min(1),
  toTreasuryAccountId: z.string().trim().min(1),
  amount: z.coerce.number().positive(),
  transferredAt: operationDate,
  reference: optionalText(60),
  notes: optionalText(500)
});

export async function createTransfer(
  tenantId: string,
  userId: string | undefined,
  body: unknown
): Promise<TreasuryTransferDto> {
  const input = createTransferSchema.parse(body);
  if (input.fromTreasuryAccountId === input.toTreasuryAccountId) {
    throw badRequest('Le compte source et le compte destination doivent être différents.');
  }

  const [from, to] = await Promise.all([
    prisma.treasuryAccount.findFirst({ where: { id: input.fromTreasuryAccountId, tenantId } }),
    prisma.treasuryAccount.findFirst({ where: { id: input.toTreasuryAccountId, tenantId } })
  ]);
  if (!from) throw notFound('Compte de trésorerie source introuvable');
  if (!to) throw notFound('Compte de trésorerie destination introuvable');
  if (!from.isActive) throw badRequest('Le compte de trésorerie source est désactivé');
  if (!to.isActive) throw badRequest('Le compte de trésorerie destination est désactivé');

  const amount = roundMoney(input.amount);
  const journalType = from.kind === TreasuryAccountKind.CASH && to.kind === TreasuryAccountKind.CASH ? 'CASH' : 'BANK';

  const created = await prisma.$transaction(async tx => {
    // Le compte de départ doit couvrir la sortie (BUG-2026-09-29-003) : contrôle
    // et écriture dans la MÊME transaction, sous verrou du compte, avant toute
    // écriture.
    await assertTreasuryCanPayTx(tx, tenantId, from, amount);
    const year = input.transferredAt.getUTCFullYear();
    // Deux virements de comptes différents liraient le même dernier numéro :
    // verrou consultatif par agence (même motif que REV-), posé avant la lecture.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`treasury-transfer-seq:${tenantId}`}))`;
    const last = await tx.treasuryTransfer.findFirst({
      where: { tenantId, year },
      orderBy: { sequence: 'desc' },
      select: { sequence: true }
    });
    const sequence = (last?.sequence ?? 0) + 1;
    const transfer = await tx.treasuryTransfer.create({
      data: {
        tenantId,
        year,
        sequence,
        fromTreasuryAccountId: from.id,
        toTreasuryAccountId: to.id,
        amount,
        transferredAt: input.transferredAt,
        reference: input.reference,
        notes: input.notes,
        createdByUserId: userId ?? null
      }
    });
    const number = transferNumber(year, sequence);
    const label = `Virement ${number} — ${from.label} → ${to.label}`;
    const journalFor = journalResolver(tx, tenantId);
    await postDocumentEntryTx(tx, {
      tenantId,
      journalId: await journalFor(input.transferredAt, journalType),
      entryDate: input.transferredAt,
      reference: number,
      description: label,
      documentType: 'TREASURY_TRANSFER',
      documentId: transfer.id,
      lines: [
        { accountId: to.chartOfAccountId, debit: amount, label },
        { accountId: from.chartOfAccountId, credit: amount, label }
      ]
    });
    return transfer;
  });

  const [labels, names] = await Promise.all([
    accountLabels(tenantId, [created.fromTreasuryAccountId, created.toTreasuryAccountId]),
    userNames([created.createdByUserId])
  ]);
  return toTransferDto(created, labels, names);
}

export const voidSchema = z.object({
  reason: z.string().trim().min(3).max(500)
});

export async function voidTransfer(
  tenantId: string,
  userId: string | undefined,
  transferId: string,
  body: unknown
): Promise<TreasuryTransferDto> {
  const input = voidSchema.parse(body);
  const transfer = await prisma.treasuryTransfer.findFirst({ where: { id: transferId, tenantId } });
  if (!transfer) throw notFound('Virement introuvable');
  if (transfer.status === TreasuryDocumentStatus.VOIDED) throw conflict('Ce virement est déjà annulé.');

  const now = new Date();
  const number = transferNumber(transfer.year, transfer.sequence);
  const updated = await prisma.$transaction(async tx => {
    // Le statut lu plus haut peut être périmé : on le revérifie ICI, de façon
    // atomique. L'`updateMany` conditionnel prend le verrou de la ligne ; une
    // annulation concurrente attend, puis voit count = 0 et s'arrête (409 « déjà
    // annulé ») AVANT le contrôle de solde : sinon elle recevrait un 400 trompeur.
    // Si le contrôle échoue ensuite, le rollback annule la revendication.
    const claimed = await tx.treasuryTransfer.updateMany({
      where: { id: transfer.id, tenantId, status: TreasuryDocumentStatus.VALIDATED },
      data: {
        status: TreasuryDocumentStatus.VOIDED,
        voidReason: input.reason,
        voidedAt: now,
        voidedByUserId: userId ?? null
      }
    });
    if (claimed.count !== 1) throw conflict('Ce virement est déjà annulé.');
    // Annuler un virement reprend l'argent du compte destination : si celui-ci
    // l'a déjà dépensé, la contre-passation le rendrait négatif (recette F1,
    // FIN-02). Même contrôle, même verrou, que pour toute autre sortie.
    const destination = await tx.treasuryAccount.findFirst({
      where: { id: transfer.toTreasuryAccountId, tenantId },
      select: { chartOfAccountId: true, label: true }
    });
    if (destination) {
      await assertTreasuryCanPayTx(tx, tenantId, destination, Number(transfer.amount));
    }
    const journalFor = journalResolver(tx, tenantId);
    await reverseDocumentEntryTx(tx, {
      tenantId,
      documentType: 'TREASURY_TRANSFER',
      documentId: transfer.id,
      entryDate: now,
      description: `Annulation du virement ${number} — ${input.reason}`,
      journalFor
    });
    const row = await tx.treasuryTransfer.findFirst({ where: { id: transfer.id, tenantId } });
    if (!row) throw notFound('Virement introuvable');
    return row;
  });

  const [labels, names] = await Promise.all([
    accountLabels(tenantId, [updated.fromTreasuryAccountId, updated.toTreasuryAccountId]),
    userNames([updated.createdByUserId, updated.voidedByUserId])
  ]);
  return toTransferDto(updated, labels, names);
}

// ---------------------------------------------------------------------------
// Retenue à la source et versements DGI
// ---------------------------------------------------------------------------

export interface WithholdingSummaryDto {
  enabled: boolean;
  accountNumber: string;
  collected: number;
  remitted: number;
  due: number;
}

async function computeWithholdingDue(
  tenantId: string,
  db: Pick<PrismaTransactionClient, 'rentWithholding' | 'taxRemittance'> = prisma
): Promise<{ collected: number; remitted: number; due: number }> {
  const [collectedAgg, remittedAgg] = await Promise.all([
    db.rentWithholding.aggregate({ where: { tenantId }, _sum: { amount: true } }),
    db.taxRemittance.aggregate({
      where: { tenantId, status: TreasuryDocumentStatus.VALIDATED },
      _sum: { amount: true }
    })
  ]);
  const collected = roundMoney(Number(collectedAgg._sum.amount ?? 0));
  const remitted = roundMoney(Number(remittedAgg._sum.amount ?? 0));
  const due = Math.max(0, roundMoney(collected - remitted));
  return { collected, remitted, due };
}

export async function getWithholdingSummary(tenantId: string): Promise<WithholdingSummaryDto> {
  const settings = await getAgencyFinanceSettings(tenantId);
  const { collected, remitted, due } = await computeWithholdingDue(tenantId);
  return {
    enabled: settings.withholdingEnabled,
    accountNumber: settings.withholdingAccountNumber ?? DEFAULT_WITHHOLDING_ACCOUNT,
    collected,
    remitted,
    due
  };
}

export interface TaxRemittanceDto {
  id: string;
  number: string;
  amount: number;
  paidAt: string;
  periodLabel: string;
  treasuryAccountId: string;
  treasuryLabel: string;
  reference: string | null;
  status: TreasuryDocumentStatus;
  voidReason: string | null;
  voidedAt: string | null;
  createdByName: string | null;
}

type RemittanceRow = Prisma.TaxRemittanceGetPayload<Record<string, never>>;

function toRemittanceDto(
  row: RemittanceRow,
  labels: Map<string, string>,
  names: Map<string, string>
): TaxRemittanceDto {
  return {
    id: row.id,
    number: remittanceNumber(row.year, row.sequence),
    amount: Number(row.amount),
    paidAt: row.paidAt.toISOString(),
    periodLabel: row.periodLabel,
    treasuryAccountId: row.treasuryAccountId,
    treasuryLabel: labels.get(row.treasuryAccountId) ?? '',
    reference: row.reference,
    status: row.status,
    voidReason: row.voidReason,
    voidedAt: row.voidedAt ? row.voidedAt.toISOString() : null,
    createdByName: row.createdByUserId ? (names.get(row.createdByUserId) ?? null) : null
  };
}

const listRemittancesFilterSchema = z
  .object({
    from: z.preprocess(emptyToUndefined, ymd.optional()),
    to: z.preprocess(emptyToUndefined, ymd.optional()),
    status: statusListSchema,
    treasuryAccountId: z.preprocess(emptyToUndefined, z.string().trim().guid().optional()),
    search: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
    page: listPageParam,
    limit: listLimitParam
  })
  .superRefine(refineRange);

export interface ListTaxRemittancesFilters {
  from?: unknown;
  to?: unknown;
  status?: unknown;
  treasuryAccountId?: unknown;
  search?: unknown;
  page?: unknown;
  limit?: unknown;
}

export async function listTaxRemittances(tenantId: string, filters: ListTaxRemittancesFilters = {}) {
  const f = listRemittancesFilterSchema.parse(filters);
  const paged = f.page !== undefined || f.limit !== undefined;
  const page = f.page ?? 1;
  const limit = f.limit ?? 20;
  const { start, end } = parseRange(f.from, f.to);
  const where: Prisma.TaxRemittanceWhereInput = { tenantId };
  if (start || end) where.paidAt = { ...(start ? { gte: start } : {}), ...(end ? { lte: end } : {}) };
  if (f.status) where.status = { in: f.status };
  if (f.treasuryAccountId) where.treasuryAccountId = f.treasuryAccountId;
  const remittances = await prisma.taxRemittance.findMany({
    where,
    orderBy: [{ paidAt: 'desc' }, { id: 'desc' }],
    ...(!f.search && paged ? { skip: (page - 1) * limit, take: limit } : {})
  });
  const [labels, names] = await Promise.all([
    accountLabels(
      tenantId,
      remittances.map(r => r.treasuryAccountId)
    ),
    userNames(remittances.map(r => r.createdByUserId))
  ]);
  const mapped = remittances.map(r => toRemittanceDto(r, labels, names));
  const folded = (value: string) =>
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  const needle = f.search ? folded(f.search) : '';
  const matches = needle
    ? mapped.filter(item =>
        [item.number, item.periodLabel, item.treasuryLabel, item.reference ?? ''].some(value =>
          folded(value).includes(needle)
        )
      )
    : mapped;
  const total = paged ? (f.search ? matches.length : await prisma.taxRemittance.count({ where })) : matches.length;
  const items = paged && f.search ? matches.slice((page - 1) * limit, page * limit) : matches;
  return paged ? { items, total, page, pageSize: limit } : items;
}

const createRemittanceSchema = z.object({
  amount: z.coerce.number().positive(),
  paidAt: operationDate,
  periodLabel: z.string().trim().min(1).max(60),
  treasuryAccountId: z.string().trim().min(1),
  reference: optionalText(60)
});

export async function createTaxRemittance(
  tenantId: string,
  userId: string | undefined,
  body: unknown
): Promise<TaxRemittanceDto> {
  const input = createRemittanceSchema.parse(body);
  const amount = roundMoney(input.amount);

  const treasury = await prisma.treasuryAccount.findFirst({ where: { id: input.treasuryAccountId, tenantId } });
  if (!treasury) throw notFound('Compte de trésorerie introuvable');
  if (!treasury.isActive) throw badRequest('Ce compte de trésorerie est désactivé');

  const settings = await getAgencyFinanceSettings(tenantId);
  const withholdingAccountNumber = settings.withholdingAccountNumber ?? DEFAULT_WITHHOLDING_ACCOUNT;

  const created = await prisma.$transaction(async tx => {
    // Verrou par agence AVANT de lire le dû : deux versements concurrents se
    // sérialisent, le second voit le premier dans le « déjà versé » et ne peut
    // pas dépasser le dû. Le même verrou protège la numérotation DGI-.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`tax-remittance-seq:${tenantId}`}))`;
    const { due } = await computeWithholdingDue(tenantId, tx);
    if (amount > due) {
      throw conflict(
        t('Le versement ({{montant}} FCFA) dépasse le montant dû à la DGI ({{du}} FCFA).', {
          montant: amount.toLocaleString('fr-FR'),
          du: due.toLocaleString('fr-FR')
        })
      );
    }
    // Un versement à la DGI est une sortie de trésorerie : même contrôle de solde.
    await assertTreasuryCanPayTx(tx, tenantId, treasury, amount);
    const year = input.paidAt.getUTCFullYear();
    const last = await tx.taxRemittance.findFirst({
      where: { tenantId, year },
      orderBy: { sequence: 'desc' },
      select: { sequence: true }
    });
    const sequence = (last?.sequence ?? 0) + 1;
    const remittance = await tx.taxRemittance.create({
      data: {
        tenantId,
        year,
        sequence,
        amount,
        paidAt: input.paidAt,
        periodLabel: input.periodLabel,
        treasuryAccountId: treasury.id,
        reference: input.reference,
        createdByUserId: userId ?? null
      }
    });
    const number = remittanceNumber(year, sequence);
    const label = `Versement DGI ${number} — ${input.periodLabel}`;
    const withholdingAccountId = await ensureChartAccountTx(
      tx,
      tenantId,
      withholdingAccountNumber,
      'Autres impôts et contributions retenus à la source',
      'LIABILITY'
    );
    const journalFor = journalResolver(tx, tenantId);
    await postDocumentEntryTx(tx, {
      tenantId,
      // Un versement sort de la trésorerie : il va au journal de sa banque ou de sa caisse.
      journalId: await journalFor(input.paidAt, journalForKind(treasury.kind)),
      entryDate: input.paidAt,
      reference: number,
      description: label,
      documentType: 'TAX_REMITTANCE',
      documentId: remittance.id,
      lines: [
        { accountId: withholdingAccountId, debit: amount, label },
        { accountId: treasury.chartOfAccountId, credit: amount, label }
      ]
    });
    return remittance;
  });

  const [labels, names] = await Promise.all([
    accountLabels(tenantId, [created.treasuryAccountId]),
    userNames([created.createdByUserId])
  ]);
  return toRemittanceDto(created, labels, names);
}

export async function voidTaxRemittance(
  tenantId: string,
  userId: string | undefined,
  remittanceId: string,
  body: unknown
): Promise<TaxRemittanceDto> {
  const input = voidSchema.parse(body);
  const remittance = await prisma.taxRemittance.findFirst({ where: { id: remittanceId, tenantId } });
  if (!remittance) throw notFound('Versement DGI introuvable');
  if (remittance.status === TreasuryDocumentStatus.VOIDED) throw conflict('Ce versement est déjà annulé.');

  const now = new Date();
  const number = remittanceNumber(remittance.year, remittance.sequence);
  const updated = await prisma.$transaction(async tx => {
    // Même garde atomique que `voidTransfer` : le statut est revérifié dans la transaction.
    const claimed = await tx.taxRemittance.updateMany({
      where: { id: remittance.id, tenantId, status: TreasuryDocumentStatus.VALIDATED },
      data: {
        status: TreasuryDocumentStatus.VOIDED,
        voidReason: input.reason,
        voidedAt: now,
        voidedByUserId: userId ?? null
      }
    });
    if (claimed.count !== 1) throw conflict('Ce versement est déjà annulé.');
    const journalFor = journalResolver(tx, tenantId);
    await reverseDocumentEntryTx(tx, {
      tenantId,
      documentType: 'TAX_REMITTANCE',
      documentId: remittance.id,
      entryDate: now,
      description: `Annulation du versement DGI ${number} — ${input.reason}`,
      journalFor
    });
    const row = await tx.taxRemittance.findFirst({ where: { id: remittance.id, tenantId } });
    if (!row) throw notFound('Versement DGI introuvable');
    return row;
  });

  const [labels, names] = await Promise.all([
    accountLabels(tenantId, [updated.treasuryAccountId]),
    userNames([updated.createdByUserId, updated.voidedByUserId])
  ]);
  return toRemittanceDto(updated, labels, names);
}

export type { PrismaTransactionClient };
