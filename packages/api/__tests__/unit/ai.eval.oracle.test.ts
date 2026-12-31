import { EVAL_BANK } from '../../src/lib/ai/eval/bank';
import {
  computeExpected,
  normalizeCurrency,
  prepareQuestion,
  resolveWhere,
  tenantWhere,
  type EvalContext,
  type EvalDb
} from '../../src/lib/ai/eval/oracle';
import type { EvalQuestion } from '../../src/lib/ai/eval/types';

const context = (params: EvalContext['params'] = {}): EvalContext => ({
  tenantId: 'agence-1',
  userId: 'user-1',
  now: new Date('2026-01-15T10:30:00Z'),
  params
});

interface Call {
  model: string;
  method: string;
  args: Record<string, unknown>;
}

function fakeDb(answers: Partial<Record<'count' | 'findMany' | 'findFirst', unknown>>) {
  const calls: Call[] = [];
  const delegate = (model: string) => {
    const reply = (method: 'count' | 'findMany' | 'findFirst') => async (args: Record<string, unknown>) => {
      calls.push({ model, method, args });
      return answers[method] ?? null;
    };
    return { count: reply('count'), findMany: reply('findMany'), findFirst: reply('findFirst') };
  };
  const db: EvalDb = {
    crmContact: delegate('crmContact'),
    rentalLease: delegate('rentalLease'),
    syndicateLot: delegate('syndicateLot')
  };
  return { db, calls };
}

const agencyFilter = { tenantId: 'agence-1' };

/* --- Base en mémoire : interprète réellement le `where` ---------------------- */

type Row = Record<string, unknown>;

const OPERATORS = ['in', 'notIn', 'not', 'gt', 'gte', 'lt', 'lte', 'contains', 'mode', 'has'];

function matchesValue(value: unknown, filter: unknown): boolean {
  if (filter === null) return value === null || value === undefined;
  if (typeof filter !== 'object' || filter instanceof Date) return value === filter;
  const rules = filter as Row;
  const fold = (input: unknown) => (rules.mode === 'insensitive' ? String(input).toLowerCase() : String(input));
  return Object.entries(rules).every(([operator, expected]) => {
    if (operator === 'mode') return true;
    if (operator === 'in') return (expected as unknown[]).map(fold).includes(fold(value));
    if (operator === 'notIn') return !(expected as unknown[]).map(fold).includes(fold(value));
    if (operator === 'not') return !matchesValue(value, expected);
    if (operator === 'contains') return fold(value).includes(fold(expected));
    if (operator === 'has') return (value as unknown[]).includes(expected);
    if (value === null || value === undefined) return false;
    if (operator === 'gt') return (value as number) > (expected as number);
    if (operator === 'gte') return (value as number) >= (expected as number);
    if (operator === 'lt') return (value as number) < (expected as number);
    if (operator === 'lte') return (value as number) <= (expected as number);
    throw new Error(`opérateur non géré ${operator}`);
  });
}

function matches(row: Row, where: unknown): boolean {
  return Object.entries((where ?? {}) as Row).every(([key, filter]) => {
    if (key === 'AND') return ([] as unknown[]).concat(filter).every(item => matches(row, item));
    if (key === 'OR') return (filter as unknown[]).some(item => matches(row, item));
    if (key === 'NOT') return !([] as unknown[]).concat(filter).some(item => matches(row, item));
    const value = row[key] ?? null;
    if (Array.isArray(value) && filter && typeof filter === 'object') {
      const list = value as Row[];
      return Object.entries(filter as Row).every(([quantifier, nested]) => {
        if (quantifier === 'some') return list.some(item => matches(item, nested));
        if (quantifier === 'none') return !list.some(item => matches(item, nested));
        if (quantifier === 'has') return (value as unknown[]).includes(nested);
        return list.every(item => matches(item, nested));
      });
    }
    const keys = filter && typeof filter === 'object' && !(filter instanceof Date) ? Object.keys(filter) : [];
    if (keys.length === 1 && keys[0] === 'is') {
      const nested = (filter as Row).is;
      return nested === null ? value === null : value !== null && matches(value as Row, nested);
    }
    if (keys.length > 0 && !keys.every(name => OPERATORS.includes(name))) {
      return value !== null && matches(value as Row, filter);
    }
    return matchesValue(value, filter);
  });
}

function memoryDb(tables: Record<string, Row[]>): EvalDb {
  return Object.fromEntries(
    Object.entries(tables).map(([name, rows]) => {
      const select = (args: Row) => rows.filter(row => matches(row, args.where));
      return [
        name,
        {
          count: async (args: Row) => select(args).length,
          findMany: async (args: Row) => select(args),
          findFirst: async (args: Row) => select(args)[0] ?? null
        }
      ];
    })
  );
}

/** Attendu d'une question de la banque sur la base en mémoire. */
function expectedOf(id: string, db: EvalDb, params: EvalContext['params'] = {}) {
  const oracle = EVAL_BANK.find(question => question.id === id)?.oracle;
  if (!oracle) throw new Error(`pas d'oracle ${id}`);
  return computeExpected(oracle, db, context(params));
}

const listed = async (id: string, db: EvalDb, params: EvalContext['params'] = {}) => {
  const expected = await expectedOf(id, db, params);
  return expected.kind === 'list' ? expected.items.map(item => item[0]) : expected;
};

describe('oracle du banc', () => {
  it('résout les jetons de date (UTC), de nombre, d’utilisateur et de paramètre', () => {
    const resolved = resolveWhere(
      {
        date: { gte: '$monthStart', lt: '$nextMonthStart' },
        previous: '$lastMonthStart',
        month: '$lastMonth',
        year: '$lastMonthYear',
        current: '$month',
        owner: '$userId',
        id: '$param.bien',
        label: '$param.bien.value',
        status: { in: ['ACTIVE'] }
      },
      context({ bien: { id: 'b-1', value: 'Villa' } })
    );
    expect(resolved).toEqual({
      date: { gte: new Date('2026-01-01T00:00:00Z'), lt: new Date('2026-02-01T00:00:00Z') },
      previous: new Date('2025-12-01T00:00:00Z'),
      month: 12,
      year: 2025,
      current: 1,
      owner: 'user-1',
      id: 'b-1',
      label: 'Villa',
      status: { in: ['ACTIVE'] }
    });
    expect(() => resolveWhere({ a: '$inconnu' }, context())).toThrow('jeton non résolu');
  });

  it('construit le filtre d’agence, `some` compris, et refuse une source sans chemin', () => {
    expect(tenantWhere({ model: 'CrmContact' }, 'agence-1')).toEqual(agencyFilter);
    expect(tenantWhere({ model: 'User', tenantPath: 'memberships.some.tenantId' }, 'agence-1')).toEqual({
      memberships: { some: agencyFilter }
    });
    expect(() => tenantWhere({ model: 'User' }, 'agence-1')).toThrow('lecture refusée');
    expect(() => tenantWhere({ model: 'User', tenantPath: 'id' }, 'agence-1')).toThrow('lecture refusée');
  });

  it('ne lit rien sans chemin d’agence', async () => {
    const { db, calls } = fakeDb({});
    await expect(computeExpected({ kind: 'count', model: 'User' }, db, context())).rejects.toThrow('lecture refusée');
    expect(calls).toHaveLength(0);
  });

  it('compte avec le filtre d’agence toujours présent', async () => {
    const { db, calls } = fakeDb({ count: 3 });
    await expect(
      computeExpected({ kind: 'count', model: 'CrmContact', where: { OR: [{ id: 'x' }] } }, db, context())
    ).resolves.toEqual({ kind: 'count', value: 3 });
    expect(calls[0].args).toEqual({ where: { AND: [agencyFilter, { OR: [{ id: 'x' }] }] } });
  });

  it('somme ligne par ligne, décimaux compris, moins `minus`', async () => {
    const decimal = (value: number) => ({ toNumber: () => value });
    const { db, calls } = fakeDb({
      findMany: [
        { amountDue: decimal(100.1), amountPaid: decimal(40) },
        { amountDue: 50, amountPaid: null }
      ]
    });
    await expect(
      computeExpected(
        { kind: 'sum', model: 'RentalLease', fields: ['amountDue'], minus: ['amountPaid'] },
        db,
        context()
      )
    ).resolves.toEqual({ kind: 'sum', totals: [{ currency: 'XOF', value: 110.1 }] });
    expect(calls[0].args.select).toEqual({ amountDue: true, amountPaid: true, currency: true });
    // `RentalLease` est en snake_case : le filtre d'agence porte sur `tenant_id`.
    expect(calls[0].args.where).toEqual({ AND: [{ tenant_id: 'agence-1' }, {}] });
  });

  it('liste les libellés composés, les relations multiples et ignore les valeurs vides', async () => {
    const { db, calls } = fakeDb({
      count: 2,
      findMany: [
        { firstName: 'Awa', lastName: 'Koné', legalName: null, tags: [{ name: 'a' }, { name: 'b' }] },
        { firstName: null, lastName: '', legalName: 'SCI Test', tags: [] }
      ]
    });
    await expect(
      computeExpected(
        { kind: 'list', model: 'CrmContact', labels: ['firstName lastName', 'legalName', 'tags.name'] },
        db,
        context()
      )
    ).resolves.toEqual({ kind: 'list', total: 2, items: [['Awa Koné', 'a b'], ['SCI Test']] });
    const findMany = calls.find(call => call.method === 'findMany');
    expect(findMany?.args).toEqual({
      where: { AND: [agencyFilter, {}] },
      select: { firstName: true, lastName: true, legalName: true, tags: { select: { name: true } } },
      take: 500,
      orderBy: [{ id: 'asc' }]
    });
  });

  it('refuse un champ sensible', async () => {
    const { db } = fakeDb({});
    await expect(
      computeExpected({ kind: 'list', model: 'CrmContact', labels: ['user.passwordHash'] }, db, context())
    ).rejects.toThrow('champ sensible');
  });

  it('lit une valeur', async () => {
    const { db } = fakeDb({ findFirst: { startDate: new Date('2026-03-04T12:00:00Z') } });
    await expect(
      computeExpected({ kind: 'value', model: 'RentalLease', field: 'startDate' }, db, context())
    ).resolves.toEqual({ kind: 'value', value: '2026-03-04' });
  });

  const question: EvalQuestion = {
    id: 'syn-001',
    module: 'syndic',
    type: 'detail',
    question: 'Quel est le lot {lot} ?',
    permission: 'SYNDIC_VIEW',
    params: { lot: { model: 'SyndicateLot', tenantPath: 'syndicate.tenantId', field: 'lotNumber' } },
    criteria: { number: true }
  };

  it('remplit les paramètres avec une lecture filtrée par agence', async () => {
    const { db, calls } = fakeDb({ findFirst: { id: 'lot-9', lotNumber: 'A12' } });
    const prepared = await prepareQuestion(question, db, context());
    expect(prepared?.text).toBe('Quel est le lot A12 ?');
    expect(prepared?.context.params.lot).toEqual({ id: 'lot-9', value: 'A12' });
    expect(calls[0].args.where).toEqual({ AND: [{ syndicate: agencyFilter }, {}] });
  });

  it('renvoie null quand un paramètre n’a aucune donnée', async () => {
    const { db } = fakeDb({});
    await expect(prepareQuestion(question, db, context())).resolves.toBeNull();
  });
});

describe('oracles de la banque sur une base à deux agences', () => {
  const here = 'agence-1';
  const there = 'agence-2';

  it('ne compte pas un membre désactivé ici et actif ailleurs', async () => {
    const memberships = [
      { tenantId: here, status: 'DISABLED' },
      { tenantId: there, status: 'ACTIVE' }
    ];
    const gone = { fullName: 'Parti Ailleurs', lastLoginAt: null, memberships };
    const stayed = { fullName: 'Membre Ici', lastLoginAt: null, memberships: [{ tenantId: here, status: 'ACTIVE' }] };
    const role = { key: 'TENANT_ADMIN' };
    const db = memoryDb({
      membership: [
        { tenantId: here, status: 'DISABLED', user: gone },
        { tenantId: there, status: 'ACTIVE', user: gone },
        { tenantId: here, status: 'ACTIVE', user: stayed }
      ],
      userRole: [
        { tenantId: here, role, user: gone },
        { tenantId: here, role, user: stayed }
      ]
    });
    for (const id of ['adm-001', 'adm-004', 'adm-005', 'adm-009']) {
      await expect(listed(id, db)).resolves.toEqual(['Membre Ici']);
    }
    const param = EVAL_BANK.find(question => question.id === 'adm-016');
    const prepared = await prepareQuestion(param as EvalQuestion, db, context());
    expect(prepared?.context.params.collaborateur.value).toBe('Membre Ici');
  });

  const bien = (title: string, extra: Row): Row => ({
    title,
    internalReference: title,
    status: 'AVAILABLE',
    propertyType: 'MAISON_VILLA',
    ownershipType: 'CLIENT',
    tenantId: null,
    mandates: [],
    ...extra
  });
  const mandate = (tenantId: string, isActive = true) => ({ mandates: [{ tenantId, isActive }] });
  const properties = [
    bien('agence', { ownershipType: 'TENANT', tenantId: here }),
    bien('client-mandat-sans-agence', mandate(here)),
    bien('client-mandat-agence', { tenantId: here, ...mandate(here) }),
    bien('client-sans-mandat', { tenantId: here }),
    bien('archive', { ownershipType: 'TENANT', tenantId: here, status: 'ARCHIVED' }),
    bien('autre-agence', { ownershipType: 'TENANT', tenantId: there }),
    bien('mandat-ailleurs', mandate(there)),
    bien('mandat-revoque', mandate(here, false)),
    bien('public', { ownershipType: 'PUBLIC' })
  ];

  it('suit le périmètre de la liste des biens, archivés exclus', async () => {
    const db = memoryDb({ property: properties });
    await expect(expectedOf('bien-001', db)).resolves.toEqual({ kind: 'count', value: 4 });
    await expect(expectedOf('bien-004', db)).resolves.toEqual({ kind: 'count', value: 4 });
  });

  it('garde les archivés quand le statut est demandé', async () => {
    const db = memoryDb({ property: properties });
    await expect(
      computeExpected({ kind: 'count', model: 'Property', where: { status: 'ARCHIVED' } }, db, context())
    ).resolves.toEqual({ kind: 'count', value: 1 });
  });

  it('ignore le ticket qu’une autre agence a ouvert sur le même bien', async () => {
    const ticket = (tenantId: string) => [{ tenant_id: tenantId, status: 'DECLARED' }];
    const db = memoryDb({
      property: [
        bien('ici', { ownershipType: 'TENANT', tenantId: here, maintenanceTickets: ticket(here) }),
        bien('ailleurs', { ...mandate(here), maintenanceTickets: ticket(there) })
      ]
    });
    await expect(listed('mnt-013', db)).resolves.toEqual(['ici']);
  });

  it('n’additionne pas deux devises', async () => {
    const lease = (rent_amount: number, currency: string) => ({
      tenant_id: here,
      status: 'ACTIVE',
      rent_amount,
      currency
    });
    const db = memoryDb({
      rentalLease: [lease(100, 'FCFA'), lease(50, 'XOF'), lease(25, 'F CFA'), lease(7, 'EUR')]
    });
    await expect(expectedOf('loc-003', db)).resolves.toEqual({
      kind: 'sum',
      totals: [
        { currency: 'EUR', value: 7 },
        { currency: 'XOF', value: 175 }
      ]
    });
    await expect(expectedOf('loc-013', db)).resolves.toEqual({ kind: 'value', value: 100, currency: 'XOF' });
    expect(normalizeCurrency(' cfa ')).toBe('XOF');
  });

  it('lit la devise portée par une relation, XOF à défaut', async () => {
    const db = memoryDb({
      saleMandate: [
        { tenantId: here, status: 'ACTIVE', askingPrice: 10, property: { currency: 'EUR' } },
        { tenantId: here, status: 'ACTIVE', askingPrice: 20, property: { currency: 'FCFA' } }
      ],
      crmDeal: [{ tenantId: here, stage: 'NEW', expectedValue: 5 }]
    });
    await expect(expectedOf('bien-013', db)).resolves.toEqual({
      kind: 'sum',
      totals: [
        { currency: 'EUR', value: 10 },
        { currency: 'XOF', value: 20 }
      ]
    });
    await expect(expectedOf('crm-015', db)).resolves.toEqual({ kind: 'value', value: 5, currency: 'XOF' });
  });

  it('ne somme que les sacs de ciment, sans devise', async () => {
    const balance = (quantity: number, unit: string) => ({
      tenantId: here,
      quantity,
      item: { label: 'Ciment CPJ', unit }
    });
    const db = memoryDb({ stockBalance: [balance(40, 'Sac'), balance(10, 'sacs'), balance(3, 'tonne')] });
    await expect(expectedOf('cha-010', db)).resolves.toEqual({
      kind: 'sum',
      totals: [{ currency: null, value: 50 }]
    });
    await expect(expectedOf('cha-010', memoryDb({ stockBalance: [] }))).resolves.toEqual({
      kind: 'sum',
      totals: []
    });
  });

  it('exclut les biens vendus, archivés ou cédés d’une entité', async () => {
    const holding = (title: string, status: string, asset: Row | null = null) => ({
      tenantId: here,
      entityId: 'e-1',
      propertyId: title,
      property: { title, status, asset }
    });
    const db = memoryDb({
      propertyHolding: [
        holding('détenu', 'RENTED'),
        holding('vendu', 'SOLD'),
        holding('archivé', 'ARCHIVED'),
        holding('cédé', 'AVAILABLE', { status: 'DISPOSED' })
      ]
    });
    await expect(listed('pat-003', db, { entite: { id: 'e-1', value: 'SCI' } })).resolves.toEqual(['détenu']);
  });

  it('ne liste que les étiquettes posées', async () => {
    const db = memoryDb({
      crmTag: [
        { tenantId: here, name: 'VIP', contacts: [{ contactId: 'c-1' }] },
        { tenantId: here, name: 'Jamais posée', contacts: [] }
      ]
    });
    await expect(listed('crm-009', db)).resolves.toEqual(['VIP']);
  });
});
