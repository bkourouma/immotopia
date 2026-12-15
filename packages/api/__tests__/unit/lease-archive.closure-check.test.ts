/**
 * Contrôle de clôture d'un bail (spec 053, lot 6, contracts.md §7).
 * Dépendances simulées : aucune base de données.
 */
const mockClaim = jest.fn();
jest.mock('../../src/lib/lease-endings/legal/claim', () => ({
  ...jest.requireActual('../../src/lib/lease-endings/legal/claim'),
  computeLegalClaim: (...args: unknown[]) => mockClaim(...args)
}));

import { NotFoundError } from '../../src/middleware/error-middleware';
import { computeClosureCheck } from '../../src/lib/lease-endings/archive/closure-check';

const TENANT = 'tenant-a';
const LEASE = '11111111-1111-4111-8111-111111111111';

const client = {
  rentalLease: { findFirst: jest.fn() },
  leaseExit: { findFirst: jest.fn() },
  legalCase: { count: jest.fn(), findFirst: jest.fn() }
};

function setup(
  opts: {
    lease?: { status: string; closed_at: Date | null } | null;
    exit?: { status: string } | null;
    openCases?: number;
    lastClosed?: { outcome: string | null } | null;
    total?: string;
  } = {}
) {
  client.rentalLease.findFirst.mockResolvedValue(
    opts.lease === undefined ? { status: 'ENDED', closed_at: null } : opts.lease
  );
  client.leaseExit.findFirst.mockResolvedValue(opts.exit === undefined ? { status: 'COMPLETED' } : opts.exit);
  client.legalCase.count.mockResolvedValue(opts.openCases ?? 0);
  client.legalCase.findFirst.mockResolvedValue(opts.lastClosed ?? null);
  mockClaim.mockResolvedValue({ total: opts.total ?? '0.00' });
}

const run = () => computeClosureCheck(client as never, TENANT, LEASE);
const codes = (r: { blockers: Array<{ code: string }> }) => r.blockers.map(b => b.code);

beforeEach(() => {
  jest.clearAllMocks();
});

describe('computeClosureCheck', () => {
  it('bail terminé, sortie terminée, aucun dossier, solde nul : clôturable', async () => {
    setup();
    const result = await run();
    expect(result).toEqual({ closable: true, blockers: [], balance: '0.00', irrecoverable: false });
  });

  it("bail inexistant ou d'une autre agence : NotFoundError", async () => {
    setup({ lease: null });
    await expect(run()).rejects.toBeInstanceOf(NotFoundError);
    expect(client.rentalLease.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: LEASE, tenant_id: TENANT } })
    );
  });

  it('NOT_ENDED : bail encore actif', async () => {
    setup({ lease: { status: 'ACTIVE', closed_at: null } });
    const result = await run();
    expect(result.closable).toBe(false);
    expect(codes(result)).toEqual(['NOT_ENDED']);
  });

  it('ALREADY_CLOSED : closed_at posé', async () => {
    setup({ lease: { status: 'ENDED', closed_at: new Date() } });
    expect(codes(await run())).toEqual(['ALREADY_CLOSED']);
  });

  it('EXIT_NOT_COMPLETED : aucune sortie', async () => {
    setup({ exit: null });
    const result = await run();
    expect(codes(result)).toEqual(['EXIT_NOT_COMPLETED']);
    expect(result.blockers[0].message).toMatch(/dossier de sortie/);
  });

  it('EXIT_NOT_COMPLETED : dernière sortie non annulée encore ouverte', async () => {
    setup({ exit: { status: 'OPEN' } });
    const result = await run();
    expect(codes(result)).toEqual(['EXIT_NOT_COMPLETED']);
    expect(result.blockers[0].message).toBe('Terminez le dossier de sortie avant de clore le bail.');
  });

  it('ignore les sorties annulées (filtre sur le statut, tri récent)', async () => {
    setup();
    await run();
    expect(client.leaseExit.findFirst).toHaveBeenCalledWith({
      where: { tenantId: TENANT, leaseId: LEASE, status: { not: 'CANCELED' } },
      orderBy: { createdAt: 'desc' },
      select: { status: true }
    });
  });

  it('LEGAL_CASE_OPEN : au moins un dossier ouvert', async () => {
    setup({ openCases: 1 });
    expect(codes(await run())).toEqual(['LEGAL_CASE_OPEN']);
    expect(client.legalCase.count).toHaveBeenCalledWith({
      where: { tenantId: TENANT, leaseId: LEASE, status: 'OPEN' }
    });
  });

  it('BALANCE_NOT_ZERO : solde non nul sans dossier irrécouvrable', async () => {
    setup({ total: '45000.00' });
    const result = await run();
    expect(codes(result)).toEqual(['BALANCE_NOT_ZERO']);
    expect(result.balance).toBe('45000.00');
    expect(result.irrecoverable).toBe(false);
  });

  it("BALANCE_NOT_ZERO : le dernier dossier clos n'est pas irrécouvrable", async () => {
    setup({ total: '45000.00', lastClosed: { outcome: 'SETTLED' } });
    expect(codes(await run())).toEqual(['BALANCE_NOT_ZERO']);
  });

  it('solde non nul mais dernier dossier clos irrécouvrable : clôturable', async () => {
    setup({ total: '45000.00', lastClosed: { outcome: 'IRRECOVERABLE' } });
    const result = await run();
    expect(result.closable).toBe(true);
    expect(result.irrecoverable).toBe(true);
    expect(result.balance).toBe('45000.00');
    expect(client.legalCase.findFirst).toHaveBeenCalledWith({
      where: { tenantId: TENANT, leaseId: LEASE, status: 'CLOSED' },
      orderBy: { closedAt: 'desc' },
      select: { outcome: true }
    });
  });

  it('liste tous les blocages applicables, chacun avec un message', async () => {
    setup({
      lease: { status: 'ACTIVE', closed_at: new Date() },
      exit: { status: 'OPEN' },
      openCases: 2,
      total: '10.00'
    });
    const result = await run();
    expect(codes(result)).toEqual([
      'NOT_ENDED',
      'ALREADY_CLOSED',
      'EXIT_NOT_COMPLETED',
      'LEGAL_CASE_OPEN',
      'BALANCE_NOT_ZERO'
    ]);
    for (const blocker of result.blockers) expect(blocker.message.length).toBeGreaterThan(10);
  });

  it("réutilise computeLegalClaim avec l'agence et le bail", async () => {
    setup();
    await run();
    expect(mockClaim).toHaveBeenCalledWith(client, TENANT, LEASE);
  });
});
