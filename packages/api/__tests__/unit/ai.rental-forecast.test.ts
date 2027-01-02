import { Prisma } from '@prisma/client';
import { replayArtifact } from '../../src/lib/ai/artifact-replay';
import type { AnalysisTable, CopilotToolContext } from '../../src/lib/ai/contracts';
import { buildSystemPrompt } from '../../src/lib/ai/system-prompt';
import { rentalForecastTool } from '../../src/lib/ai/tools/rental-forecast';
import { ALL_TOOLS } from '../../src/lib/ai/tools/registry';

const mockLeases = jest.fn();
const mockInstallments = jest.fn();
const mockExpiredCount = jest.fn();
const mockExpired = jest.fn();
const mockHistory = jest.fn();
jest.mock('../../src/utils/database', () => ({
  prisma: {
    rentalLease: {
      count: (...args: unknown[]) => mockExpiredCount(...args),
      // La lecture des baux expirés est la seule à être triée.
      findMany: (args: { orderBy?: unknown }) => (args.orderBy ? mockExpired(args) : mockLeases(args))
    },
    rentalInstallment: {
      // La lecture du taux est la seule bornée par date d'échéance.
      findMany: (args: { where: { due_date?: unknown } }) =>
        args.where.due_date ? mockHistory(args) : mockInstallments(args)
    }
  }
}));

const PERMISSIONS = ['RENTAL_INSTALLMENTS_VIEW', 'RENTAL_LEASES_VIEW', 'PROPERTIES_VIEW'];
const ctx: CopilotToolContext = {
  tenantId: 'tenant-1',
  userId: 'user-1',
  requestId: 'request-1',
  conversationId: 'conversation-1',
  permissions: new Set(PERMISSIONS),
  signal: new AbortController().signal,
  seenLeaseIds: new Set()
};

const money = (value: number) => new Prisma.Decimal(value);
const day = (value: string) => new Date(`${value}T12:00:00Z`);

const lease = (overrides: Record<string, unknown> = {}) => ({
  id: 'lease-1',
  tenant_id: 'tenant-1',
  lease_number: 'BAIL-1',
  start_date: day('2026-01-01'),
  end_date: null as Date | null,
  move_out_date: null as Date | null,
  billing_frequency: 'MONTHLY',
  due_day_of_month: 5,
  currency: 'FCFA',
  rent_amount: money(1000),
  service_charge_amount: money(100),
  events: [] as Record<string, unknown>[],
  ...overrides
});

const installment = (month: number, rent: number, overrides: Record<string, unknown> = {}) => ({
  lease_id: 'lease-1',
  period_year: 2027,
  period_month: month,
  currency: 'FCFA',
  amount_rent: money(rent),
  amount_service: money(0),
  amount_other_fees: money(5),
  ...overrides
});

const history = (expected: number, paid: number, currency = 'FCFA') => ({
  currency,
  amount_rent: money(expected),
  amount_service: money(0),
  amount_other_fees: money(0),
  amount_paid: money(paid)
});

async function run(input: { from?: string; months?: number } = {}) {
  const result = await rentalForecastTool.execute(input, ctx);
  if (result.uiEvent?.type !== 'artifact' || result.uiEvent.artifact.kind !== 'table') throw new Error('table');
  const table: AnalysisTable = result.uiEvent.artifact;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { table, rows: table.rows as any[], model: result.modelResult as any };
}
const column = (rows: Record<string, unknown>[], key: string) => rows.map(row => row[key]);

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2027-01-15T12:00:00Z'));
  mockLeases.mockReset().mockResolvedValue([lease()]);
  mockInstallments.mockReset().mockResolvedValue([]);
  mockHistory.mockReset().mockResolvedValue([]);
  mockExpiredCount.mockReset().mockResolvedValue(0);
  mockExpired.mockReset().mockResolvedValue([]);
});
afterEach(() => jest.useRealTimers());

describe('Prévision des encaissements locatifs', () => {
  it('couvre par défaut les 12 mois suivants pour un bail mensuel sans fin', async () => {
    const { table, rows, model } = await run();
    expect(table.title).toBe('Prévision des encaissements locatifs des 12 prochains mois');
    expect(table.provenance?.period).toBe('2027-02 – 2028-01');
    expect(table.query).toEqual({ tool: 'rental_forecast', months: 12 });
    expect(rows).toHaveLength(12);
    expect(new Set(column(rows, 'contractual'))).toEqual(new Set([1100]));
    expect(model.totals).toEqual([{ currency: 'XOF', contractual: 13200, central: 13200, prudent: 13200 }]);
    expect(model.items).toHaveLength(12);
    expect(model.items[0]).toEqual(['2027-02', 'XOF', 1100, 1100, 1100, 1, 0]);
    expect(model).not.toHaveProperty('truncated');
  });

  it('arrête le scénario prudent à la fin du bail, pas le central', async () => {
    mockLeases.mockResolvedValue([lease({ end_date: day('2027-03-31') })]);
    const { rows, model } = await run({ from: '2027-02', months: 4 });
    expect(column(rows, 'contractual')).toEqual([1100, 1100, 1100, 1100]);
    expect(column(rows, 'central')).toEqual([1100, 1100, 1100, 1100]);
    expect(column(rows, 'prudent')).toEqual([1100, 1100, 0, 0]);
    expect(column(rows, 'endingLeases')).toEqual([0, 1, 0, 0]);
    expect(model.endingLeases).toEqual({
      count: 1,
      items: [{ leaseNumber: 'BAIL-1', endDate: '2027-03-31', monthlyAmount: 1100, currency: 'XOF' }]
    });
    expect(JSON.stringify(model)).not.toMatch(/fullName|email|phone|renter/i);
  });

  it('retient l’échéance enregistrée, sans pénalité, plutôt que les termes du bail', async () => {
    mockInstallments.mockResolvedValue([installment(3, 700)]);
    const { rows } = await run({ from: '2027-02', months: 3 });
    expect(column(rows, 'contractual')).toEqual([1100, 705, 1100]);
  });

  it('suit le cycle de facturation d’un bail trimestriel', async () => {
    mockLeases.mockResolvedValue([lease({ billing_frequency: 'QUARTERLY', start_date: day('2026-02-01') })]);
    const { rows } = await run({ from: '2027-02', months: 6 });
    expect(column(rows, 'contractual')).toEqual([1100, 0, 0, 1100, 0, 0]);
    expect(column(rows, 'activeLeases')).toEqual([1, 1, 1, 1, 1, 1]);
  });

  it('applique une révision de loyer enregistrée à partir de son mois d’effet', async () => {
    mockLeases.mockResolvedValue([
      lease({
        events: [
          {
            type: 'REVISION',
            effectiveDate: day('2027-03-01'),
            newRent: money(2000),
            newCharges: money(100),
            previousRent: money(1000),
            previousCharges: money(100)
          }
        ]
      })
    ]);
    const { rows } = await run({ from: '2027-02', months: 2 });
    expect(column(rows, 'contractual')).toEqual([1100, 2100]);
  });

  it('arrête un bail avec départ enregistré dans tous les scénarios', async () => {
    mockLeases.mockResolvedValue([lease({ move_out_date: day('2027-03-31') })]);
    const { rows } = await run({ from: '2027-02', months: 4 });
    for (const key of ['contractual', 'central', 'prudent']) {
      expect(column(rows, key)).toEqual([1100, 1100, 0, 0]);
    }
    expect(column(rows, 'activeLeases')).toEqual([1, 1, 0, 0]);
  });

  it('ne reconduit pas un bail résilié et s’arrête à la date d’effet', async () => {
    mockLeases.mockResolvedValue([
      lease({
        end_date: day('2027-03-31'),
        move_out_date: day('2027-02-10'),
        events: [{ type: 'TERMINATION', effectiveDate: day('2027-03-31'), newRent: null }]
      })
    ]);
    const { rows } = await run({ from: '2027-02', months: 3 });
    expect(column(rows, 'contractual')).toEqual([1100, 1100, 0]);
    expect(column(rows, 'endingLeases')).toEqual([0, 0, 0]);
  });

  it('garde une échéance enregistrée après un départ ou une résiliation, dans les trois scénarios', async () => {
    mockLeases.mockResolvedValue([lease({ move_out_date: day('2027-02-28') })]);
    mockInstallments.mockResolvedValue([installment(4, 900)]);
    const { rows } = await run({ from: '2027-02', months: 4 });
    for (const key of ['contractual', 'central', 'prudent']) {
      expect(column(rows, key)).toEqual([1100, 0, 905, 0]);
    }
  });

  it('ignore une date de sortie postérieure à la fin du bail', async () => {
    mockLeases.mockResolvedValue([lease({ end_date: day('2027-03-31'), move_out_date: day('2027-05-15') })]);
    const { rows, model } = await run({ from: '2027-02', months: 4 });
    expect(column(rows, 'contractual')).toEqual([1100, 1100, 1100, 1100]);
    expect(column(rows, 'prudent')).toEqual([1100, 1100, 0, 0]);
    expect(model.endingLeases.count).toBe(1);
  });

  it('ne compte pas à terme un bail parti avant sa fin', async () => {
    mockLeases.mockResolvedValue([lease({ end_date: day('2027-03-31'), move_out_date: day('2027-02-15') })]);
    const { rows, model } = await run({ from: '2027-02', months: 3 });
    // Mois du départ projeté au prorata : 15 jours sur 28.
    expect(column(rows, 'contractual')).toEqual([590, 0, 0]);
    expect(column(rows, 'endingLeases')).toEqual([0, 0, 0]);
    expect(model.endingLeases).toEqual({ count: 0, items: [] });
  });

  it('garde un bail qui finit entre aujourd’hui et le premier mois prévu', async () => {
    mockLeases.mockResolvedValue([lease({ end_date: day('2027-03-31') })]);
    const { rows, model } = await run({ from: '2027-07', months: 2 });
    expect(column(rows, 'contractual')).toEqual([1100, 1100]);
    expect(column(rows, 'central')).toEqual([1100, 1100]);
    expect(column(rows, 'prudent')).toEqual([0, 0]);
    const currentStart = new Date('2027-01-01T00:00:00.000Z');
    expect(mockLeases.mock.calls[0][0].where.OR).toEqual([{ end_date: null }, { end_date: { gte: currentStart } }]);
    expect(mockExpiredCount.mock.calls[0][0].where.end_date).toEqual({ lt: currentStart });
    expect(model.expiredActiveLeases.count).toBe(0);
  });

  it('ne charge que les mois de l’horizon', async () => {
    await run({ from: '2027-11', months: 3 });
    expect(mockInstallments.mock.calls[0][0].where.OR).toEqual([
      { period_year: 2027, period_month: { in: [11, 12] } },
      { period_year: 2028, period_month: { in: [1] } }
    ]);
  });

  it.each([
    ['SEMIANNUAL', 6, 183.33],
    ['ANNUAL', 12, 91.67]
  ])('suit la périodicité %s et ramène au mois le bail arrivant à terme', async (frequency, cycle, monthly) => {
    mockLeases.mockResolvedValue([
      lease({ billing_frequency: frequency, currency: 'EUR', end_date: day('2027-12-31') })
    ]);
    const { rows, model } = await run({ from: '2027-01', months: 12 });
    const expected = Array.from({ length: 12 }, (_, index) => (index % cycle === 0 ? 1100 : 0));
    expect(column(rows, 'contractual')).toEqual(expected);
    expect(model.endingLeases.items[0].monthlyAmount).toBe(monthly);
  });

  it('proratise au jour un début et une fin en cours de mois, sans décimales en XOF', async () => {
    mockLeases.mockResolvedValue([lease({ start_date: day('2027-02-15'), end_date: day('2027-04-10') })]);
    const { rows } = await run({ from: '2027-02', months: 3 });
    // 14 jours sur 28, mois plein, 10 jours sur 30 : loyer et charges arrondis chacun.
    expect(column(rows, 'prudent')).toEqual([550, 1100, 366]);
    expect(column(rows, 'contractual')).toEqual([550, 1100, 1100]);
  });

  it('départage deux révisions de même date par ordre de création', async () => {
    const revision = (rent: number) => ({
      type: 'REVISION',
      effectiveDate: day('2027-02-01'),
      newRent: money(rent),
      newCharges: money(100),
      previousRent: money(1000),
      previousCharges: money(100)
    });
    mockLeases.mockResolvedValue([lease({ events: [revision(2000), revision(3000)] })]);
    const { rows } = await run({ from: '2027-02', months: 1 });
    expect(column(rows, 'contractual')).toEqual([3100]);
    expect(mockLeases.mock.calls[0][0].select.events.orderBy).toEqual({ createdAt: 'asc' });
  });

  it('calcule le taux hors pénalités, payé plafonné échéance par échéance', async () => {
    mockHistory.mockResolvedValue([
      { ...history(1000, 1000), penalty_amount: money(200) },
      history(1000, 1500),
      history(1000, 500)
    ]);
    const { model } = await run({ from: '2027-02', months: 1 });
    expect(model.rates[0].ratePercent).toBe(83.33);
    mockHistory.mockResolvedValue([{ ...history(1000, 1000), penalty_amount: money(200) }]);
    expect((await run({ from: '2027-02', months: 1 })).model.rates[0].ratePercent).toBe(100);
    expect(mockHistory.mock.calls[0][0].select).not.toHaveProperty('penalty_amount');
  });

  it('transmet au modèle les 48 lignes de 24 mois en deux devises, listes pleines', async () => {
    const many = Array.from({ length: 30 }, (_, index) =>
      lease({
        id: `lease-${index}`,
        lease_number: 'N'.repeat(200) + index,
        currency: index % 2 ? 'EUR' : 'XOF',
        rent_amount: money(9_000_000_000),
        end_date: day('2027-06-30')
      })
    );
    mockLeases.mockResolvedValue(many);
    mockExpiredCount.mockResolvedValue(40);
    mockExpired.mockResolvedValue(
      Array.from({ length: 15 }, () => ({ lease_number: 'X'.repeat(200), end_date: day('2026-06-30') }))
    );
    const { model } = await run({ from: '2027-02', months: 24 });
    expect(model.items).toHaveLength(48);
    expect(model).not.toHaveProperty('truncated');
    expect(model.endingLeases.items).toHaveLength(15);
    expect(model.endingLeases.items[0].leaseNumber).toHaveLength(60);
    expect(model.expiredActiveLeases.items[0].leaseNumber).toHaveLength(60);
  });

  it('borne les devises libres, leurs règles de taux et les lignes transmises', async () => {
    mockLeases.mockResolvedValue(
      Array.from({ length: 7 }, (_, index) => lease({ id: `lease-${index}`, currency: `DEVISE-${index}-TRES-LONGUE` }))
    );
    const { table, rows, model } = await run({ from: '2027-02', months: 8 });
    expect(rows[0].currency).toHaveLength(10);
    const rules = table.provenance?.rules ?? [];
    expect(rules.filter(rule => rule.startsWith('Aucun historique'))).toHaveLength(5);
    expect(rules).toContain('Autres devises : taux non détaillés.');
    expect(model.truncated).toBe(true);
  });

  it('applique le taux observé sur les 12 mois clos', async () => {
    mockHistory.mockResolvedValue([history(1000, 600), history(1000, 900, 'XOF')]);
    const { rows, model, table } = await run({ from: '2027-02', months: 1 });
    expect(rows[0]).toMatchObject({ contractual: 1100, central: 825, prudent: 825 });
    expect(model.rates).toEqual([{ currency: 'XOF', ratePercent: 75, from: '2026-01', to: '2026-12' }]);
    expect(table.provenance?.rules.join(' ')).toContain(
      '75 % des loyers, charges et frais des échéances de 2026-01 à 2026-12, hors pénalités.'
    );
    expect(table.provenance?.rules).toContain('Estimation, pas un engagement.');
  });

  it('borne le taux à 100 % et le laisse absent sans historique, devise par devise', async () => {
    mockLeases.mockResolvedValue([lease(), lease({ id: 'lease-2', currency: 'EUR', rent_amount: money(50) })]);
    mockHistory.mockResolvedValue([history(100, 500)]);
    const { rows, model, table } = await run({ from: '2027-02', months: 1 });
    expect(rows).toEqual([
      expect.objectContaining({ currency: 'EUR', contractual: 150, central: 150 }),
      expect.objectContaining({ currency: 'XOF', contractual: 1100, central: 1100 })
    ]);
    expect(model.rates).toEqual([
      expect.objectContaining({ currency: 'EUR', ratePercent: null }),
      expect.objectContaining({ currency: 'XOF', ratePercent: 100 })
    ]);
    expect(table.provenance?.rules.join(' ')).toContain('Aucun historique d’encaissement en EUR');
  });

  it('porte le filtre d’agence sur chaque lecture', async () => {
    await run({ from: '2027-02', months: 2 });
    const scope = { tenant_id: 'tenant-1', property: { tenantId: 'tenant-1' } };
    expect(mockLeases.mock.calls[0][0].where).toMatchObject({
      ...scope,
      status: 'ACTIVE',
      start_date: { lt: new Date('2027-04-01T00:00:00Z') }
    });
    expect(mockLeases.mock.calls[0][0].select.events.where.tenantId).toBe('tenant-1');
    expect(mockInstallments.mock.calls[0][0].where).toMatchObject({
      tenant_id: 'tenant-1',
      lease: scope
    });
    expect(mockHistory.mock.calls[0][0].where).toMatchObject({
      tenant_id: 'tenant-1',
      lease: scope,
      due_date: { gte: new Date('2026-01-01T00:00:00Z'), lt: new Date('2027-01-01T00:00:00Z') }
    });
  });

  it.each(PERMISSIONS)('refuse la lecture sans %s avant tout accès aux données', async missing => {
    const permissions = new Set(PERMISSIONS.filter(permission => permission !== missing));
    await expect(rentalForecastTool.execute({}, { ...ctx, permissions })).rejects.toMatchObject({ statusCode: 403 });
    expect(mockLeases).not.toHaveBeenCalled();
    expect(mockHistory).not.toHaveBeenCalled();
  });

  it('refuse plus de 24 mois et accepte le mois en cours sans règle de mois écoulés', async () => {
    expect(rentalForecastTool.inputSchema.safeParse({ months: 25 }).success).toBe(false);
    expect(rentalForecastTool.inputSchema.safeParse({ months: 24 }).success).toBe(true);
    const { table } = await run({ from: '2027-01', months: 1 });
    expect(table.provenance?.rules.join(' ')).not.toContain('mois déjà écoulés');
  });

  it('borne un début passé au mois courant, en gardant la fin et la requête demandées', async () => {
    const { table, rows, model } = await run({ from: '2026-11', months: 5 });
    expect(column(rows, 'period')).toEqual(['2027-01', '2027-02', '2027-03']);
    expect(table.query).toEqual({ tool: 'rental_forecast', from: '2026-11', months: 5 });
    expect(table.title).toBe('Prévision des encaissements locatifs de 2026-11 à 2027-03');
    expect(table.provenance?.period).toBe('2027-01 – 2027-03');
    expect(model).toMatchObject({ from: '2027-01', to: '2027-03', months: 3 });
    expect(table.provenance?.rules).toContain(
      'Les mois déjà écoulés (2026-11 à 2026-12) ne sont pas prévus : consultez le réalisé.'
    );
  });

  it('refuse un horizon entièrement passé avant toute lecture', async () => {
    await expect(rentalForecastTool.execute({ from: '2026-10', months: 3 }, ctx)).rejects.toMatchObject({
      statusCode: 400
    });
    expect(mockLeases).not.toHaveBeenCalled();
  });

  it('rejoue une requête sans début sur une fenêtre glissante', async () => {
    const { table } = await run({ months: 2 });
    expect(table.query).toEqual({ tool: 'rental_forecast', months: 2 });
    jest.setSystemTime(new Date('2027-05-10T12:00:00Z'));
    const fresh = (await replayArtifact(table, {
      tenantId: 'tenant-1',
      userId: 'user-1',
      conversationId: 'conversation-1',
      permissions: new Set(PERMISSIONS),
      tools: [rentalForecastTool]
    })) as AnalysisTable;
    expect(column(fresh.rows, 'period')).toEqual(['2027-06', '2027-07']);
    expect(fresh.title).toBe('Prévision des encaissements locatifs des 2 prochains mois');
    expect(fresh.provenance?.period).toBe('2027-06 – 2027-07');
    expect(fresh.provenance?.filters).toContainEqual({
      label: 'Date de début',
      value: 'À partir du mois prochain'
    });
  });

  it('signale les baux actifs dont la fin précède la période, filtrés par agence', async () => {
    mockExpiredCount.mockResolvedValue(17);
    mockExpired.mockResolvedValue([{ lease_number: 'BAIL-9', end_date: day('2026-06-30') }]);
    const { table, model } = await run({ from: '2027-02', months: 1 });
    const where = {
      tenant_id: 'tenant-1',
      property: { tenantId: 'tenant-1' },
      status: 'ACTIVE',
      end_date: { lt: new Date('2027-01-01T00:00:00Z') }
    };
    expect(mockExpiredCount).toHaveBeenCalledWith({ where });
    expect(mockExpired).toHaveBeenCalledWith(
      expect.objectContaining({ where, take: 15, select: { lease_number: true, end_date: true } })
    );
    expect(model.expiredActiveLeases).toEqual({
      count: 17,
      items: [{ leaseNumber: 'BAIL-9', endDate: '2026-06-30' }]
    });
    expect(table.provenance?.rules.join(' ')).toContain('non repris : 17.');
    expect(table.provenance?.rules.join(' ')).toContain('dont la date de fin est dépassée');
  });

  it('ne dit rien des baux expirés quand il n’y en a pas', async () => {
    const { table, model } = await run({ from: '2027-02', months: 1 });
    expect(model.expiredActiveLeases).toEqual({ count: 0, items: [] });
    expect(table.provenance?.rules.join(' ')).not.toContain('non repris');
  });

  it('se rejoue avec la période enregistrée', async () => {
    const { table } = await run({ from: '2027-03', months: 2 });
    const fresh = (await replayArtifact(table, {
      tenantId: 'tenant-1',
      userId: 'user-1',
      conversationId: 'conversation-1',
      permissions: new Set(PERMISSIONS),
      tools: [rentalForecastTool]
    })) as AnalysisTable;
    expect(fresh.id).toBe(table.id);
    expect(column(fresh.rows, 'period')).toEqual(['2027-03', '2027-04']);
  });

  it('n’ajoute la consigne de prévision au prompt que si l’outil est exposé', () => {
    expect(buildSystemPrompt('fr', ALL_TOOLS)).toContain('appelle rental_forecast');
    const without = ALL_TOOLS.filter(tool => tool.name !== 'rental_forecast');
    expect(buildSystemPrompt('fr', without)).not.toContain('rental_forecast');
  });
});
