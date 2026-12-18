/**
 * Apport / solde d'ouverture de trésorerie (`lib/treasury/funding.ts`).
 *
 * Même esprit que `treasury.test.ts` : Prisma est remplacé par un magasin en
 * mémoire, mais ici le moteur comptable mocké ÉCRIT réellement l'écriture dans
 * le magasin (la pièce EST l'écriture) : la liste, le solde et l'annulation
 * lisent donc ce que la création a posé.
 */
export {};

type Row = Record<string, any>;

const store = {
  treasuryAccounts: [] as Row[],
  chartOfAccounts: [] as Row[],
  journalEntries: [] as Row[],
  users: [] as Row[],
  seq: 0
};

function nextId(prefix: string): string {
  store.seq += 1;
  return `${prefix}-${store.seq}`;
}

const postDocumentEntryTx = jest.fn(async (_tx: any, params: Row) => {
  const entry = {
    id: nextId('je'),
    tenantId: params.tenantId,
    journalId: params.journalId,
    documentType: params.documentType,
    documentId: params.documentId,
    reference: params.reference,
    description: params.description,
    entryDate: params.entryDate,
    voidedByEntryId: null,
    lines: (params.lines as Row[]).map(l => ({
      accountId: l.accountId,
      debit: l.debit ?? 0,
      credit: l.credit ?? 0,
      label: l.label
    }))
  };
  store.journalEntries.push(entry);
  return { entryId: entry.id, totalDebit: 0, totalCredit: 0 };
});

/** Contre-passation : écriture inverse, et l'original pointe vers elle (comme `owner-account/sync.ts`). */
const reverseDocumentEntryTx = jest.fn(async (_tx: any, params: Row) => {
  const original = store.journalEntries.find(
    e => e.tenantId === params.tenantId && e.documentType === params.documentType && e.documentId === params.documentId
  );
  if (!original || original.voidedByEntryId) return;
  const reversal = {
    id: nextId('je'),
    tenantId: params.tenantId,
    documentType: 'OWNER_VOID',
    documentId: `${params.documentType}:${params.documentId}`,
    reference: `ANN-${original.reference}`,
    description: params.description,
    entryDate: params.entryDate,
    voidedByEntryId: null,
    lines: original.lines.map((l: Row) => ({
      accountId: l.accountId,
      debit: l.credit,
      credit: l.debit,
      label: l.label
    }))
  };
  store.journalEntries.push(reversal);
  original.voidedByEntryId = reversal.id;
});

const recordAuditEvent = jest.fn(async (..._args: any[]) => undefined);

jest.mock('../../src/lib/finance/accounting', () => ({
  postDocumentEntryTx: (...args: any[]) => (postDocumentEntryTx as any)(...args)
}));
jest.mock('../../src/lib/owner-account/sync', () => ({
  reverseDocumentEntryTx: (...args: any[]) => (reverseDocumentEntryTx as any)(...args)
}));
jest.mock('../../src/lib/owner-account/accounts', () => ({
  journalResolver: () => async (_date: Date, type: string) => `journal-${type}`
}));
jest.mock('../../src/lib/settings/finance-settings', () => ({
  DEFAULT_WITHHOLDING_ACCOUNT: '4478',
  getAgencyFinanceSettings: async () => ({ withholdingEnabled: true, withholdingAccountNumber: '4478' })
}));
jest.mock('../../src/services/audit-service', () => ({
  recordAuditEvent: (...args: any[]) => recordAuditEvent(...args)
}));

function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, condition]) => {
    if (condition === undefined) return true;
    if (key === 'lines') {
      const some = condition.some as Row;
      return row.lines.some(
        (l: Row) => l.accountId === some.accountId && (some.debit?.gt === undefined || Number(l.debit) > some.debit.gt)
      );
    }
    if (condition === null) return row[key] === null || row[key] === undefined;
    if (condition instanceof Date) return row[key]?.getTime() === condition.getTime();
    if (typeof condition === 'object') {
      if ('in' in condition) return (condition.in as any[]).includes(row[key]);
      if ('not' in condition) return condition.not === null ? row[key] != null : row[key] !== condition.not;
      if ('startsWith' in condition) return String(row[key]).startsWith(condition.startsWith);
      if ('gte' in condition && row[key] < condition.gte) return false;
      if ('lte' in condition && row[key] > condition.lte) return false;
      return true;
    }
    return row[key] === condition;
  });
}

function hydrate(entry: Row): Row {
  const voiding = entry.voidedByEntryId ? store.journalEntries.find(e => e.id === entry.voidedByEntryId) : null;
  return {
    ...entry,
    voidedByEntry: voiding ? { entryDate: voiding.entryDate, description: voiding.description } : null,
    lines: entry.lines.map((l: Row) => ({
      ...l,
      account: { accountNumber: store.chartOfAccounts.find(c => c.id === l.accountId)?.accountNumber }
    }))
  };
}

function allLines(accountId: string): Row[] {
  return store.journalEntries.flatMap(e => e.lines).filter((l: Row) => l.accountId === accountId);
}

const mockPrisma: Row = {
  treasuryAccount: {
    findFirst: jest.fn(async ({ where }: Row) => store.treasuryAccounts.find(r => matches(r, where)) ?? null),
    findMany: jest.fn(async ({ where }: Row = {}) => store.treasuryAccounts.filter(r => matches(r, where)))
  },
  chartOfAccount: {
    findFirst: jest.fn(async ({ where }: Row) => store.chartOfAccounts.find(c => matches(c, where)) ?? null),
    create: jest.fn(async ({ data }: Row) => {
      const created = { id: nextId('coa'), ...data };
      store.chartOfAccounts.push(created);
      return created;
    })
  },
  journalEntry: {
    findFirst: jest.fn(async ({ where }: Row) => {
      const row = store.journalEntries.find(e => matches(e, where));
      return row ? hydrate(row) : null;
    }),
    findMany: jest.fn(async ({ where, orderBy, skip, take }: Row = {}) => {
      let rows = store.journalEntries.filter(e => matches(e, where));
      if (orderBy) {
        rows = [...rows].sort(
          (a, b) => b.entryDate.getTime() - a.entryDate.getTime() || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0)
        );
      }
      if (skip !== undefined) rows = rows.slice(skip, take !== undefined ? skip + take : undefined);
      return rows.map(hydrate);
    }),
    count: jest.fn(async ({ where }: Row) => store.journalEntries.filter(e => matches(e, where)).length)
  },
  journalEntryLine: {
    aggregate: jest.fn(async ({ where }: Row) => {
      const lines = allLines(where.accountId);
      return {
        _sum: {
          debit: lines.reduce((s, l) => s + Number(l.debit ?? 0), 0),
          credit: lines.reduce((s, l) => s + Number(l.credit ?? 0), 0)
        }
      };
    })
  },
  user: { findMany: jest.fn(async () => []) },
  $executeRaw: jest.fn(async () => 1),
  $transaction: jest.fn(async (fn: (tx: Row) => Promise<any>) => fn(mockPrisma))
};

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const funding = require('../../src/lib/treasury/funding');

const TENANT = 'tenant-1';
const OTHER = 'tenant-2';
const UUID_A = '11111111-1111-4111-8111-111111111111';

/** Les identifiants de compte de trésorerie sont des UUID (le filtre `accountId` l'exige). */
function uuid(): string {
  store.seq += 1;
  return `00000000-0000-4000-8000-${String(store.seq).padStart(12, '0')}`;
}

function chart(tenantId: string, number: string, name: string) {
  let account = store.chartOfAccounts.find(c => c.tenantId === tenantId && c.accountNumber === number);
  if (!account) {
    account = { id: nextId('coa'), tenantId, accountNumber: number, accountName: name, scope: 'OPERATIONS' };
    store.chartOfAccounts.push(account);
  }
  return account;
}

function addAccount(overrides: Row = {}) {
  const tenantId = overrides.tenantId ?? TENANT;
  const coa = chart(tenantId, overrides.accountNumber ?? '5711', 'Compte');
  const account = {
    id: uuid(),
    tenantId,
    kind: 'CASH',
    label: 'Caisse principale',
    accountNumber: '5711',
    chartOfAccountId: coa.id,
    isActive: true,
    ...overrides
  };
  store.treasuryAccounts.push(account);
  return account;
}

const valid = (account: Row, extra: Row = {}) => ({
  kind: 'PARTNER_CONTRIBUTION',
  treasuryAccountId: account.id,
  amount: 100_000,
  fundedAt: '2026-01-15',
  ...extra
});

beforeEach(() => {
  store.treasuryAccounts = [];
  store.chartOfAccounts = [];
  store.journalEntries = [];
  store.users = [];
  store.seq = 0;
  postDocumentEntryTx.mockClear();
  reverseDocumentEntryTx.mockClear();
  recordAuditEvent.mockClear();
});

describe('createFunding — écriture et numérotation', () => {
  it.each([
    ['PARTNER_CONTRIBUTION', '4621', 'Apport de l’exploitant', 'Apport en compte courant d’associé'],
    ['CAPITAL_CALL', '4191', 'Appels de fonds acquéreurs', 'Appels de fonds acquéreurs encaissés'],
    ['OPENING_BALANCE', '4712', 'Solde d’ouverture', 'Solde d’ouverture de trésorerie']
  ])('%s : débit du compte de trésorerie, crédit du %s, écriture équilibrée', async (kind, number, label, desc) => {
    const account = addAccount();
    const dto = await funding.createFunding(TENANT, 'user-1', valid(account, { kind }));

    expect(dto).toMatchObject({
      number: 'APP-2026-0001',
      kind,
      treasuryAccountId: account.id,
      treasuryLabel: 'Caisse principale',
      amount: 100_000,
      notes: null,
      status: 'VALIDATED',
      voidReason: null,
      voidedAt: null
    });
    expect(dto.fundedAt).toBe('2026-01-15T00:00:00.000Z');
    expect(dto.id).toMatch(/^[0-9a-f-]{36}$/);

    const params = postDocumentEntryTx.mock.calls[0][1] as Row;
    expect(params.documentType).toBe('TREASURY_FUNDING');
    expect(params.documentId).toBe(dto.id);
    expect(params.description).toBe(desc);
    const counterpart = store.chartOfAccounts.find(c => c.accountNumber === number)!;
    expect(counterpart.accountType).toBe('LIABILITY');
    expect(params.lines).toEqual([
      { accountId: account.chartOfAccountId, debit: 100_000, label: 'Apport — Caisse principale' },
      { accountId: counterpart.id, credit: 100_000, label }
    ]);
    const debit = params.lines.reduce((s: number, l: Row) => s + (l.debit ?? 0), 0);
    const credit = params.lines.reduce((s: number, l: Row) => s + (l.credit ?? 0), 0);
    expect(debit).toBe(credit);
  });

  it('utilise le journal CASH pour une caisse, BANK pour une banque ou un Mobile Money', async () => {
    const cash = addAccount();
    const bank = addAccount({ kind: 'BANK', accountNumber: '5211', label: 'Banque' });
    const mm = addAccount({ kind: 'MOBILE_MONEY', accountNumber: '5511', label: 'Wave' });
    await funding.createFunding(TENANT, 'u', valid(cash));
    await funding.createFunding(TENANT, 'u', valid(bank));
    await funding.createFunding(TENANT, 'u', valid(mm));
    expect(postDocumentEntryTx.mock.calls.map(c => (c[1] as Row).journalId)).toEqual([
      'journal-CASH',
      'journal-BANK',
      'journal-BANK'
    ]);
  });

  it('numérote APP-AAAA-0001 puis 0002, une série par année et par agence', async () => {
    const account = addAccount();
    const other = addAccount({ tenantId: OTHER, accountNumber: '5711' });
    const a = await funding.createFunding(TENANT, 'u', valid(account));
    const b = await funding.createFunding(TENANT, 'u', valid(account));
    const c = await funding.createFunding(TENANT, 'u', valid(account, { fundedAt: '2025-06-01' }));
    const d = await funding.createFunding(OTHER, 'u', valid(other));
    expect([a.number, b.number, c.number, d.number]).toEqual([
      'APP-2026-0001',
      'APP-2026-0002',
      'APP-2025-0001',
      'APP-2026-0001'
    ]);
  });

  it('ignore les références du seed dans la série (APP-20260101-AB12C, APP-1A2B3C4D)', async () => {
    const account = addAccount();
    for (const reference of ['APP-20260101-AB12C', 'APP-1A2B3C4D']) {
      store.journalEntries.push({
        id: nextId('je'),
        tenantId: TENANT,
        documentType: 'TREASURY_FUNDING',
        documentId: nextId('doc'),
        reference,
        description: 'Apport en compte courant d’associé — alimentation de trésorerie',
        entryDate: new Date('2026-01-01T00:00:00Z'),
        voidedByEntryId: null,
        lines: []
      });
    }
    const dto = await funding.createFunding(TENANT, 'u', valid(account));
    expect(dto.number).toBe('APP-2026-0001');
  });

  it('range les notes dans la description (« type — notes »), rognées, vides → null', async () => {
    const account = addAccount();
    const withNotes = await funding.createFunding(TENANT, 'u', valid(account, { notes: '  Capital initial  ' }));
    expect(withNotes.notes).toBe('Capital initial');
    expect((postDocumentEntryTx.mock.calls[0][1] as Row).description).toBe(
      'Apport en compte courant d’associé — Capital initial'
    );
    const blank = await funding.createFunding(TENANT, 'u', valid(account, { notes: '   ' }));
    expect(blank.notes).toBeNull();
    expect((postDocumentEntryTx.mock.calls[1][1] as Row).description).toBe('Apport en compte courant d’associé');
  });

  it('refuse des notes de plus de 300 caractères', async () => {
    const account = addAccount();
    await expect(funding.createFunding(TENANT, 'u', valid(account, { notes: 'x'.repeat(301) }))).rejects.toThrow();
  });

  it('enregistre l’audit TREASURY_FUNDING_RECORDED dans la transaction', async () => {
    const account = addAccount();
    const dto = await funding.createFunding(TENANT, 'user-1', valid(account, { notes: 'Capital' }));
    expect(recordAuditEvent).toHaveBeenCalledTimes(1);
    const [tx, entry] = recordAuditEvent.mock.calls[0] as [Row, Row];
    expect(tx).toBe(mockPrisma);
    expect(entry).toMatchObject({
      tenantId: TENANT,
      actorUserId: 'user-1',
      actionKey: 'TREASURY_FUNDING_RECORDED',
      entityType: 'TreasuryFunding',
      entityId: dto.id,
      payload: {
        number: 'APP-2026-0001',
        kind: 'PARTNER_CONTRIBUTION',
        treasuryAccountId: account.id,
        amount: 100_000,
        fundedAt: '2026-01-15T00:00:00.000Z',
        notes: 'Capital'
      }
    });
  });
});

describe('createFunding — refus', () => {
  const refused = async (account: Row, extra: Row) => {
    await expect(funding.createFunding(TENANT, 'u', valid(account, extra))).rejects.toBeDefined();
    expect(postDocumentEntryTx).not.toHaveBeenCalled();
    expect(recordAuditEvent).not.toHaveBeenCalled();
  };

  it("arrondit le montant à l'unité (franc CFA) et refuse ce qui s'arrondit à zéro", async () => {
    const account = addAccount();
    const dto = await funding.createFunding(TENANT, 'u', valid(account, { amount: 1234.6 }));
    expect(dto.amount).toBe(1235);
    const lines = (postDocumentEntryTx.mock.calls[0][1] as Row).lines as Row[];
    expect(lines.map(l => l.debit ?? l.credit)).toEqual([1235, 1235]);
    postDocumentEntryTx.mockClear();
    recordAuditEvent.mockClear();
    await refused(account, { amount: 0.4 });
  });

  it('refuse un montant nul, négatif ou non numérique', async () => {
    const account = addAccount();
    await refused(account, { amount: 0 });
    await refused(account, { amount: -5 });
    await refused(account, { amount: 'abc' });
  });

  it('refuse un montant au-delà du plafond', async () => {
    const account = addAccount();
    await expect(funding.createFunding(TENANT, 'u', valid(account, { amount: 1_000_000_000_000 }))).rejects.toThrow(
      'Le montant est trop élevé.'
    );
    expect(postDocumentEntryTx).not.toHaveBeenCalled();
  });

  it('refuse une date future, antérieure à 2000, ou le 31 février', async () => {
    const account = addAccount();
    await refused(account, { fundedAt: '2999-01-01' });
    await refused(account, { fundedAt: '1999-12-31' });
    await refused(account, { fundedAt: '2026-02-31' });
  });

  it('refuse un type inconnu', async () => {
    const account = addAccount();
    await refused(account, { kind: 'DONATION' });
  });

  it('refuse un compte d’une autre agence avec la même erreur qu’un compte inexistant', async () => {
    const foreign = addAccount({ tenantId: OTHER });
    const unknown = { id: 'inconnu' };
    const a = await funding.createFunding(TENANT, 'u', valid(foreign)).catch((e: any) => e);
    const b = await funding.createFunding(TENANT, 'u', valid(unknown)).catch((e: any) => e);
    expect(a.statusCode ?? a.status).toBe(404);
    expect(b.statusCode ?? b.status).toBe(404);
    expect(a.message).toBe(b.message);
    expect(postDocumentEntryTx).not.toHaveBeenCalled();
  });

  it('refuse un compte inactif (400)', async () => {
    const account = addAccount({ isActive: false });
    const error = await funding.createFunding(TENANT, 'u', valid(account)).catch((e: any) => e);
    expect(error.statusCode ?? error.status).toBe(400);
    expect(error.message).toContain('désactivé');
  });

  it('refuse une nature CHECKS_TO_CASH ou CARDS_TO_CASH (400)', async () => {
    for (const kind of ['CHECKS_TO_CASH', 'CARDS_TO_CASH']) {
      const account = addAccount({ kind, accountNumber: kind === 'CHECKS_TO_CASH' ? '513' : '515' });
      const error = await funding.createFunding(TENANT, 'u', valid(account)).catch((e: any) => e);
      expect(error.statusCode ?? error.status).toBe(400);
      expect(error.message).toContain('caisse, une banque ou un compte Mobile Money');
    }
    expect(postDocumentEntryTx).not.toHaveBeenCalled();
  });
});

describe('listFundings', () => {
  async function seedList() {
    const cash = addAccount();
    const bank = addAccount({ kind: 'BANK', accountNumber: '5211', label: 'Banque' });
    const a = await funding.createFunding(TENANT, 'u', valid(cash, { fundedAt: '2026-01-10', notes: 'Capital' }));
    const b = await funding.createFunding(
      TENANT,
      'u',
      valid(bank, { kind: 'CAPITAL_CALL', fundedAt: '2026-02-10', amount: 250_000 })
    );
    const c = await funding.createFunding(
      TENANT,
      'u',
      valid(bank, { kind: 'OPENING_BALANCE', fundedAt: '2026-03-10', amount: 75_000 })
    );
    return { cash, bank, a, b, c };
  }

  it('renvoie un tableau complet, du plus récent au plus ancien, avec kind déduit de la contrepartie', async () => {
    const { a, b, c } = await seedList();
    const list = await funding.listFundings(TENANT);
    expect(list.map((x: Row) => x.id)).toEqual([c.id, b.id, a.id]);
    expect(list.map((x: Row) => x.kind)).toEqual(['OPENING_BALANCE', 'CAPITAL_CALL', 'PARTNER_CONTRIBUTION']);
    expect(list[2]).toMatchObject({ notes: 'Capital', amount: 100_000, treasuryLabel: 'Caisse principale' });
    expect(list[1]).toMatchObject({ notes: null, amount: 250_000, treasuryLabel: 'Banque' });
  });

  it('filtre par dates, compte et statut', async () => {
    const { cash, bank, a, b, c } = await seedList();
    await funding.voidFunding(TENANT, 'u', b.id, { reason: 'Saisie erronée' });
    const ids = async (f: Row) => (await funding.listFundings(TENANT, f)).map((x: Row) => x.id);

    expect(await ids({ from: '2026-02-01', to: '2026-03-31' })).toEqual([c.id, b.id]);
    expect(await ids({ to: '2026-01-31' })).toEqual([a.id]);
    expect(await ids({ accountId: cash.id })).toEqual([a.id]);
    expect(await ids({ accountId: bank.id })).toEqual([c.id, b.id]);
    expect(await ids({ status: 'VOIDED' })).toEqual([b.id]);
    expect(await ids({ status: 'VALIDATED' })).toEqual([c.id, a.id]);
    expect(await ids({ status: 'VALIDATED,VOIDED' })).toEqual([c.id, b.id, a.id]);
  });

  it('un compte d’une autre agence ne renvoie rien, et un statut inconnu est refusé', async () => {
    await seedList();
    const foreign = addAccount({ tenantId: OTHER });
    expect(await funding.listFundings(TENANT, { accountId: foreign.id })).toEqual([]);
    await expect(funding.listFundings(TENANT, { status: 'AUTRE' })).rejects.toBeDefined();
    await expect(funding.listFundings(TENANT, { from: '2026-03-01', to: '2026-01-01' })).rejects.toBeDefined();
  });

  it('pagine : { items, total, page, pageSize } avec page ou limit', async () => {
    const { b, a } = await seedList();
    const page2 = await funding.listFundings(TENANT, { page: '2', limit: '2' });
    expect(page2).toMatchObject({ total: 3, page: 2, pageSize: 2 });
    expect(page2.items).toHaveLength(1);
    expect(page2.items[0].id).toBe(a.id);
    const page1 = await funding.listFundings(TENANT, { limit: '2' });
    expect(page1.items.map((x: Row) => x.id)).toContain(b.id);
    expect(page1).toMatchObject({ total: 3, page: 1, pageSize: 2 });
    const none = await funding.listFundings(TENANT, { accountId: UUID_A, page: '1' });
    expect(none).toEqual({ items: [], total: 0, page: 1, pageSize: 20 });
  });

  it('isole les agences', async () => {
    await seedList();
    expect(await funding.listFundings(OTHER)).toEqual([]);
  });

  it('inclut les écritures du seed et relit leurs notes sans le préfixe de description', async () => {
    const cash = addAccount();
    const equity = chart(TENANT, '4621', 'Associés, comptes courants');
    const calls = chart(TENANT, '4191', 'Clients, avances et acomptes reçus');
    const seed = (description: string, counterpart: Row, reference: string) =>
      store.journalEntries.push({
        id: nextId('je'),
        tenantId: TENANT,
        documentType: 'TREASURY_FUNDING',
        documentId: nextId('doc'),
        reference,
        description,
        entryDate: new Date('2026-01-01T00:00:00Z'),
        voidedByEntryId: null,
        lines: [
          { accountId: cash.chartOfAccountId, debit: 500_000, credit: 0 },
          { accountId: counterpart.id, debit: 0, credit: 500_000 }
        ]
      });
    seed('Apport en compte courant d’associé — alimentation de trésorerie', equity, 'APP-20260101-AB12C');
    seed('Appels de fonds acquéreurs encaissés — alimentation de trésorerie', calls, 'APP-1A2B3C4D');
    const list = await funding.listFundings(TENANT);
    expect(list).toHaveLength(2);
    const byRef = Object.fromEntries(list.map((x: Row) => [x.number, x]));
    expect(byRef['APP-20260101-AB12C']).toMatchObject({
      kind: 'PARTNER_CONTRIBUTION',
      notes: 'alimentation de trésorerie',
      amount: 500_000,
      treasuryAccountId: cash.id
    });
    expect(byRef['APP-1A2B3C4D']).toMatchObject({ kind: 'CAPITAL_CALL', notes: 'alimentation de trésorerie' });
  });
});

describe('voidFunding', () => {
  it('annule : contre-passation, audit, DTO avec motif et date', async () => {
    const account = addAccount();
    const dto = await funding.createFunding(TENANT, 'u', valid(account));
    const voided = await funding.voidFunding(TENANT, 'user-2', dto.id, { reason: '  Erreur de saisie  ' });

    expect(voided).toMatchObject({
      id: dto.id,
      number: 'APP-2026-0001',
      status: 'VOIDED',
      voidReason: 'Erreur de saisie'
    });
    expect(voided.voidedAt).toEqual(expect.any(String));
    expect(reverseDocumentEntryTx).toHaveBeenCalledTimes(1);
    const params = reverseDocumentEntryTx.mock.calls[0][1] as Row;
    expect(params).toMatchObject({ tenantId: TENANT, documentType: 'TREASURY_FUNDING', documentId: dto.id });
    expect(params.description).toBe("Annulation de l'apport APP-2026-0001 — Erreur de saisie");
    expect(allLines(account.chartOfAccountId).reduce((s, l) => s + l.debit - l.credit, 0)).toBe(0);

    expect(recordAuditEvent).toHaveBeenCalledTimes(2);
    const [tx, entry] = recordAuditEvent.mock.calls[1] as [Row, Row];
    expect(tx).toBe(mockPrisma);
    expect(entry).toMatchObject({
      tenantId: TENANT,
      actorUserId: 'user-2',
      actionKey: 'TREASURY_FUNDING_VOIDED',
      entityType: 'TreasuryFunding',
      entityId: dto.id,
      payload: { number: 'APP-2026-0001', treasuryAccountId: account.id, amount: 100_000, reason: 'Erreur de saisie' }
    });
  });

  it('refuse un motif trop court ou absent', async () => {
    const account = addAccount();
    const dto = await funding.createFunding(TENANT, 'u', valid(account));
    await expect(funding.voidFunding(TENANT, 'u', dto.id, { reason: 'ab' })).rejects.toBeDefined();
    await expect(funding.voidFunding(TENANT, 'u', dto.id, {})).rejects.toBeDefined();
    expect(reverseDocumentEntryTx).not.toHaveBeenCalled();
  });

  it('409 si l’apport est déjà annulé', async () => {
    const account = addAccount();
    const dto = await funding.createFunding(TENANT, 'u', valid(account));
    await funding.voidFunding(TENANT, 'u', dto.id, { reason: 'Première annulation' });
    const error = await funding.voidFunding(TENANT, 'u', dto.id, { reason: 'Seconde annulation' }).catch((e: any) => e);
    expect(error.statusCode ?? error.status).toBe(409);
    expect(error.message).toBe('Cet apport est déjà annulé.');
    expect(reverseDocumentEntryTx).toHaveBeenCalledTimes(1);
  });

  it('404 pour un apport d’une autre agence ou inconnu, sans rien écrire', async () => {
    const other = addAccount({ tenantId: OTHER });
    const dto = await funding.createFunding(OTHER, 'u', valid(other));
    const a = await funding.voidFunding(TENANT, 'u', dto.id, { reason: 'Tentative croisée' }).catch((e: any) => e);
    const b = await funding.voidFunding(TENANT, 'u', 'inconnu', { reason: 'Tentative croisée' }).catch((e: any) => e);
    expect(a.statusCode ?? a.status).toBe(404);
    expect(a.message).toBe(b.message);
    expect(a.message).toBe('Apport introuvable');
    expect(reverseDocumentEntryTx).not.toHaveBeenCalled();
    expect(store.journalEntries.find(e => e.documentId === dto.id)!.voidedByEntryId).toBeNull();
  });

  it('refuse (400) si l’argent apporté a été dépensé, sans aucune écriture ni audit', async () => {
    const account = addAccount();
    const dto = await funding.createFunding(TENANT, 'u', valid(account));
    // 60 000 dépensés : il reste 40 000, l'annulation reprendrait 100 000.
    store.journalEntries.push({
      id: nextId('je'),
      tenantId: TENANT,
      documentType: 'SUPPLIER_PAYMENT',
      documentId: 'pay-1',
      reference: 'PAY-1',
      description: 'Règlement',
      entryDate: new Date('2026-01-20T00:00:00Z'),
      voidedByEntryId: null,
      lines: [{ accountId: account.chartOfAccountId, debit: 0, credit: 60_000 }]
    });
    recordAuditEvent.mockClear();
    const error = await funding.voidFunding(TENANT, 'u', dto.id, { reason: 'Annulation refusée' }).catch((e: any) => e);

    expect(error.statusCode ?? error.status).toBe(400);
    expect(error.message).toContain('Solde insuffisant');
    expect(reverseDocumentEntryTx).not.toHaveBeenCalled();
    expect(recordAuditEvent).not.toHaveBeenCalled();
    expect(store.journalEntries.find(e => e.documentId === dto.id)!.voidedByEntryId).toBeNull();
    expect(store.journalEntries).toHaveLength(2);
  });

  it('un apport annulé n’est plus annulable et reste dans la liste avec son motif', async () => {
    const account = addAccount();
    const dto = await funding.createFunding(TENANT, 'u', valid(account));
    await funding.voidFunding(TENANT, 'u', dto.id, { reason: 'Doublon — saisi deux fois' });
    const [item] = await funding.listFundings(TENANT);
    expect(item).toMatchObject({ id: dto.id, status: 'VOIDED', voidReason: 'Doublon — saisi deux fois' });
  });
});
