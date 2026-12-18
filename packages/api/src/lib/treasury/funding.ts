import { randomUUID } from 'crypto';
import { Prisma, TreasuryAccountKind } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../utils/database';
import { AuditActionKey } from '../../types/audit-types';
import { recordAuditEvent } from '../../services/audit-service';
import { badRequest, conflict, notFound } from '../errors';
import { postDocumentEntryTx } from '../finance/accounting';
import { roundMoney, roundMoneyXof } from '../finance/money';
import { MAX_MONEY_AMOUNT } from '../finance/schemas-suppliers';
import { journalResolver } from '../owner-account/accounts';
import { reverseDocumentEntryTx } from '../owner-account/sync';
import { ensureChartAccountTx } from './accounts';
import { assertTreasuryCanPayTx } from './balance';
import {
  emptyToUndefined,
  listLimitParam,
  listPageParam,
  operationDate,
  parseRange,
  refineRange,
  statusListSchema,
  voidSchema,
  ymd
} from './service';

/**
 * Apport / solde d'ouverture de trésorerie.
 *
 * La règle « jamais de solde négatif » (`assertTreasuryCanPayTx`) empêche une
 * agence neuve de valider le moindre règlement : il faut pouvoir alimenter la
 * trésorerie. Sans nouveau modèle ni migration : la pièce EST l'écriture
 * comptable (`JournalEntry`, documentType `TREASURY_FUNDING`), exactement comme
 * le seed d'historique (`prisma/seeds/pack-history/treasury-funding.ts`). Les
 * apports posés par ce seed apparaissent donc dans la liste.
 *
 * Écriture : débit du compte de trésorerie, crédit de la contrepartie choisie
 * par la nature de l'apport. Le numéro APP-AAAA-NNNN est la référence de
 * l'écriture ; on le relit dans la transaction sous un verrou consultatif par
 * agence (même motif que VIR-, DGI-). Les références du seed (APP-20260101-AB12C,
 * APP-1A2B3C4D) ne commencent pas par `APP-AAAA-` et ne perturbent pas la série.
 *
 * Annulation : contre-passation (`reverseDocumentEntryTx`) ; l'argent est
 * repris au compte de trésorerie, donc le contrôle de solde s'applique.
 * Le motif et la date d'annulation se relisent depuis l'écriture inverse.
 *
 * Hypothèse prudente : un solde d'ouverture est crédité sur le 4712, compte
 * d'attente que le comptable reclasse (report à nouveau, capital…).
 */

export const FUNDING_KINDS = ['PARTNER_CONTRIBUTION', 'CAPITAL_CALL', 'OPENING_BALANCE'] as const;
export type TreasuryFundingKind = (typeof FUNDING_KINDS)[number];
export type TreasuryFundingStatus = 'VALIDATED' | 'VOIDED';

export interface TreasuryFundingDto {
  /** `documentId` de l'écriture. */
  id: string;
  number: string;
  kind: TreasuryFundingKind;
  treasuryAccountId: string;
  treasuryLabel: string;
  amount: number;
  fundedAt: string;
  notes: string | null;
  status: TreasuryFundingStatus;
  voidReason: string | null;
  voidedAt: string | null;
}

const DOCUMENT_TYPE = 'TREASURY_FUNDING';
const NOTES_SEPARATOR = ' — ';

interface KindSpec {
  counterpartNumber: string;
  counterpartName: string;
  lineLabel: string;
  description: string;
}

const KIND_SPECS: Record<TreasuryFundingKind, KindSpec> = {
  PARTNER_CONTRIBUTION: {
    counterpartNumber: '4621',
    counterpartName: 'Associés, comptes courants',
    lineLabel: 'Apport de l’exploitant',
    description: 'Apport en compte courant d’associé'
  },
  CAPITAL_CALL: {
    counterpartNumber: '4191',
    counterpartName: 'Clients, avances et acomptes reçus',
    lineLabel: 'Appels de fonds acquéreurs',
    description: 'Appels de fonds acquéreurs encaissés'
  },
  OPENING_BALANCE: {
    counterpartNumber: '4712',
    counterpartName: 'Créditeurs divers — solde d’ouverture à régulariser',
    lineLabel: 'Solde d’ouverture',
    description: 'Solde d’ouverture de trésorerie'
  }
};

const KIND_BY_COUNTERPART: Record<string, TreasuryFundingKind> = {
  '4621': 'PARTNER_CONTRIBUTION',
  '4191': 'CAPITAL_CALL',
  '4712': 'OPENING_BALANCE'
};

const FUNDABLE_KINDS: TreasuryAccountKind[] = [
  TreasuryAccountKind.CASH,
  TreasuryAccountKind.BANK,
  TreasuryAccountKind.MOBILE_MONEY
];

const fundingNumber = (year: number, sequence: number) => `APP-${year}-${String(sequence).padStart(4, '0')}`;

/** Série de l'année : `APP-2026-0007` → 7 ; toute autre référence (seed) est ignorée. */
function sequenceOf(reference: string, year: number): number | null {
  const match = new RegExp(`^APP-${year}-(\\d+)$`).exec(reference);
  return match ? Number(match[1]) : null;
}

// ---------------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------------

const entrySelect = {
  id: true,
  documentId: true,
  reference: true,
  description: true,
  entryDate: true,
  voidedByEntryId: true,
  voidedByEntry: { select: { entryDate: true, description: true } },
  lines: {
    select: {
      accountId: true,
      debit: true,
      credit: true,
      account: { select: { accountNumber: true } }
    }
  }
} satisfies Prisma.JournalEntrySelect;

type FundingEntry = Prisma.JournalEntryGetPayload<{ select: typeof entrySelect }>;

/** Texte après le premier « — », rogné ; null s'il n'y en a pas. */
function afterSeparator(text: string): string | null {
  const index = text.indexOf(NOTES_SEPARATOR);
  if (index < 0) return null;
  return text.slice(index + NOTES_SEPARATOR.length).trim() || null;
}

/** Notes d'un apport : la description moins le préfixe du type (robuste aux écritures du seed). */
function notesOf(description: string): string | null {
  for (const spec of Object.values(KIND_SPECS)) {
    if (description === spec.description) return null;
    if (description.startsWith(spec.description + NOTES_SEPARATOR)) {
      return description.slice(spec.description.length + NOTES_SEPARATOR.length).trim() || null;
    }
  }
  return null;
}

interface FundingParts {
  debit: FundingEntry['lines'][number] | undefined;
  credit: FundingEntry['lines'][number] | undefined;
  kind: TreasuryFundingKind;
  amount: number;
}

function partsOf(entry: FundingEntry): FundingParts {
  const debit = entry.lines.find(line => Number(line.debit ?? 0) > 0);
  const credit = entry.lines.find(line => Number(line.credit ?? 0) > 0);
  return {
    debit,
    credit,
    kind: KIND_BY_COUNTERPART[credit?.account.accountNumber ?? ''] ?? 'PARTNER_CONTRIBUTION',
    amount: roundMoney(Number(debit?.debit ?? 0))
  };
}

interface AccountRef {
  id: string;
  label: string;
}

function toFundingDto(entry: FundingEntry, accountByChart: Map<string, AccountRef>): TreasuryFundingDto {
  const { debit, kind, amount } = partsOf(entry);
  const account = debit ? accountByChart.get(debit.accountId) : undefined;
  const voiding = entry.voidedByEntry;
  return {
    id: entry.documentId ?? entry.id,
    number: entry.reference,
    kind,
    treasuryAccountId: account?.id ?? '',
    treasuryLabel: account?.label ?? '',
    amount,
    fundedAt: entry.entryDate.toISOString(),
    notes: notesOf(entry.description),
    status: entry.voidedByEntryId ? 'VOIDED' : 'VALIDATED',
    voidReason: voiding ? afterSeparator(voiding.description) : null,
    voidedAt: voiding ? voiding.entryDate.toISOString() : null
  };
}

/** Compte de trésorerie qui porte chaque compte du plan (débité par ces apports). */
async function treasuryByChartAccount(tenantId: string, entries: FundingEntry[]): Promise<Map<string, AccountRef>> {
  const chartIds = Array.from(
    new Set(entries.map(entry => partsOf(entry).debit?.accountId).filter((id): id is string => Boolean(id)))
  );
  if (!chartIds.length) return new Map();
  const accounts = await prisma.treasuryAccount.findMany({
    where: { tenantId, chartOfAccountId: { in: chartIds } },
    select: { id: true, label: true, chartOfAccountId: true }
  });
  return new Map(accounts.map(a => [a.chartOfAccountId, { id: a.id, label: a.label }]));
}

const listFundingsFilterSchema = z
  .object({
    from: z.preprocess(emptyToUndefined, ymd.optional()),
    to: z.preprocess(emptyToUndefined, ymd.optional()),
    accountId: z.preprocess(emptyToUndefined, z.string().trim().guid().optional()),
    status: statusListSchema,
    page: listPageParam,
    limit: listLimitParam
  })
  .superRefine(refineRange);

export interface ListFundingsFilters {
  from?: unknown;
  to?: unknown;
  accountId?: unknown;
  status?: unknown;
  page?: unknown;
  limit?: unknown;
}

export async function listFundings(tenantId: string, filters: ListFundingsFilters = {}) {
  const f = listFundingsFilterSchema.parse(filters);
  const paged = f.page !== undefined || f.limit !== undefined;
  const page = f.page ?? 1;
  const limit = f.limit ?? 20;
  const empty = () => (paged ? { items: [] as TreasuryFundingDto[], total: 0, page, pageSize: limit } : []);

  const where: Prisma.JournalEntryWhereInput = { tenantId, documentType: DOCUMENT_TYPE };
  const { start, end } = parseRange(f.from, f.to);
  if (start || end) where.entryDate = { ...(start ? { gte: start } : {}), ...(end ? { lte: end } : {}) };
  if (f.accountId) {
    const account = await prisma.treasuryAccount.findFirst({
      where: { id: f.accountId, tenantId },
      select: { chartOfAccountId: true }
    });
    if (!account) return empty();
    where.lines = { some: { accountId: account.chartOfAccountId, debit: { gt: 0 } } };
  }
  if (f.status) {
    const voided = f.status.includes('VOIDED');
    const validated = f.status.includes('VALIDATED');
    if (voided && !validated) where.voidedByEntryId = { not: null };
    else if (validated && !voided) where.voidedByEntryId = null;
  }

  const query = {
    where,
    select: entrySelect,
    orderBy: [{ entryDate: 'desc' as const }, { createdAt: 'desc' as const }, { id: 'desc' as const }],
    ...(paged ? { skip: (page - 1) * limit, take: limit } : {})
  };
  const [entries, total] = paged
    ? await Promise.all([prisma.journalEntry.findMany(query), prisma.journalEntry.count({ where })])
    : [await prisma.journalEntry.findMany(query), 0];
  const accounts = await treasuryByChartAccount(tenantId, entries);
  const items = entries.map(entry => toFundingDto(entry, accounts));
  return paged ? { items, total, page, pageSize: limit } : items;
}

// ---------------------------------------------------------------------------
// Création
// ---------------------------------------------------------------------------

const createFundingSchema = z.object({
  kind: z.enum(FUNDING_KINDS),
  treasuryAccountId: z.string().trim().min(1),
  amount: z.coerce
    .number()
    .positive()
    .max(MAX_MONEY_AMOUNT, 'Le montant est trop élevé.')
    // Le franc CFA n'a pas de subdivision : l'écriture est arrondie à l'unité, la pièce aussi.
    .refine(value => roundMoneyXof(value) >= 1, { message: 'Le montant doit être d’au moins 1 FCFA.' }),
  fundedAt: operationDate,
  notes: z
    .string()
    .trim()
    .max(300)
    .nullish()
    .transform(v => (v ? v : null))
});

export async function createFunding(
  tenantId: string,
  userId: string | undefined,
  body: unknown
): Promise<TreasuryFundingDto> {
  const input = createFundingSchema.parse(body);
  const account = await prisma.treasuryAccount.findFirst({ where: { id: input.treasuryAccountId, tenantId } });
  if (!account) throw notFound('Compte de trésorerie introuvable');
  if (!account.isActive) throw badRequest('Le compte de trésorerie est désactivé');
  if (!FUNDABLE_KINDS.includes(account.kind)) {
    throw badRequest('Un apport ne peut alimenter qu’une caisse, une banque ou un compte Mobile Money.');
  }

  const amount = roundMoneyXof(input.amount);
  const spec = KIND_SPECS[input.kind];
  const year = input.fundedAt.getUTCFullYear();
  const documentId = randomUUID();
  const description = spec.description + (input.notes ? NOTES_SEPARATOR + input.notes : '');

  const number = await prisma.$transaction(async tx => {
    // Deux apports simultanés liraient le même dernier numéro : verrou par agence, posé avant la lecture.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`treasury-funding-seq:${tenantId}`}))`;
    const references = await tx.journalEntry.findMany({
      where: { tenantId, documentType: DOCUMENT_TYPE, reference: { startsWith: `APP-${year}-` } },
      select: { reference: true }
    });
    const last = references.reduce((max, row) => Math.max(max, sequenceOf(row.reference, year) ?? 0), 0);
    const reference = fundingNumber(year, last + 1);

    const counterpartId = await ensureChartAccountTx(
      tx,
      tenantId,
      spec.counterpartNumber,
      spec.counterpartName,
      'LIABILITY'
    );
    const journalFor = journalResolver(tx, tenantId);
    await postDocumentEntryTx(tx, {
      tenantId,
      journalId: await journalFor(input.fundedAt, account.kind === TreasuryAccountKind.CASH ? 'CASH' : 'BANK'),
      entryDate: input.fundedAt,
      reference,
      description,
      documentType: DOCUMENT_TYPE,
      documentId,
      lines: [
        { accountId: account.chartOfAccountId, debit: amount, label: `Apport — ${account.label}` },
        { accountId: counterpartId, credit: amount, label: spec.lineLabel }
      ]
    });
    await recordAuditEvent(tx, {
      tenantId,
      actorUserId: userId,
      actionKey: AuditActionKey.TREASURY_FUNDING_RECORDED,
      entityType: 'TreasuryFunding',
      entityId: documentId,
      payload: {
        number: reference,
        kind: input.kind,
        treasuryAccountId: account.id,
        amount,
        fundedAt: input.fundedAt.toISOString(),
        notes: input.notes
      }
    });
    return reference;
  });

  return {
    id: documentId,
    number,
    kind: input.kind,
    treasuryAccountId: account.id,
    treasuryLabel: account.label,
    amount,
    fundedAt: input.fundedAt.toISOString(),
    notes: input.notes,
    status: 'VALIDATED',
    voidReason: null,
    voidedAt: null
  };
}

// ---------------------------------------------------------------------------
// Annulation
// ---------------------------------------------------------------------------

async function loadFunding(client: Pick<typeof prisma, 'journalEntry'>, tenantId: string, documentId: string) {
  return client.journalEntry.findFirst({
    where: { tenantId, documentType: DOCUMENT_TYPE, documentId },
    select: entrySelect
  });
}

export async function voidFunding(
  tenantId: string,
  userId: string | undefined,
  fundingId: string,
  body: unknown
): Promise<TreasuryFundingDto> {
  const input = voidSchema.parse(body);
  const funding = await loadFunding(prisma, tenantId, fundingId);
  if (!funding) throw notFound('Apport introuvable');
  if (funding.voidedByEntryId) throw conflict('Cet apport est déjà annulé.');

  const now = new Date();
  await prisma.$transaction(async tx => {
    // Verrou propre à la pièce, puis relecture de l'état SOUS verrou : une annulation
    // concurrente voit l'apport annulé et reçoit 409 AVANT le contrôle de solde.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`treasury-funding-void:${tenantId}:${fundingId}`}))`;
    const current = await loadFunding(tx as unknown as typeof prisma, tenantId, fundingId);
    if (!current) throw notFound('Apport introuvable');
    if (current.voidedByEntryId) throw conflict('Cet apport est déjà annulé.');

    const { debit, kind, amount } = partsOf(current);
    const treasury = debit
      ? await tx.treasuryAccount.findFirst({
          where: { tenantId, chartOfAccountId: debit.accountId },
          select: { id: true, label: true, chartOfAccountId: true }
        })
      : null;
    // Annuler reprend l'argent du compte de trésorerie crédité : s'il l'a dépensé, refus.
    if (debit) {
      await assertTreasuryCanPayTx(
        tx,
        tenantId,
        { chartOfAccountId: debit.accountId, label: treasury?.label ?? debit.account.accountNumber },
        amount
      );
    }
    const journalFor = journalResolver(tx, tenantId);
    await reverseDocumentEntryTx(tx, {
      tenantId,
      documentType: DOCUMENT_TYPE,
      documentId: fundingId,
      entryDate: now,
      // Écrit en base : texte figé en français, jamais traduit (le motif se relit après « — »).
      description: `Annulation de l'apport ${current.reference} — ${input.reason}`,
      journalFor
    });
    await recordAuditEvent(tx, {
      tenantId,
      actorUserId: userId,
      actionKey: AuditActionKey.TREASURY_FUNDING_VOIDED,
      entityType: 'TreasuryFunding',
      entityId: fundingId,
      payload: {
        number: current.reference,
        kind,
        treasuryAccountId: treasury?.id ?? null,
        amount,
        fundedAt: current.entryDate.toISOString(),
        reason: input.reason
      }
    });
  });

  const updated = await loadFunding(prisma, tenantId, fundingId);
  if (!updated) throw notFound('Apport introuvable');
  const labels = await treasuryByChartAccount(tenantId, [updated]);
  return toFundingDto(updated, labels);
}
