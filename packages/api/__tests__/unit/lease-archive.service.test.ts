/**
 * Service et contrôleur de clôture, archivage, réouverture, conservation
 * (spec 053, lot 6, contracts.md §7). Dépendances simulées : aucune base de données.
 */
const mockTx = {
  $queryRaw: jest.fn(),
  rentalLease: { findFirst: jest.fn(), updateMany: jest.fn() }
};
const mockPrisma = {
  $transaction: jest.fn(),
  rentalLease: { findFirst: jest.fn(), count: jest.fn(), findMany: jest.fn() },
  legalCase: { findMany: jest.fn() }
};
const mockRecordAudit = jest.fn();
const mockCheck = jest.fn();
const mockSettings = jest.fn();
const mockLoadRefs = jest.fn();
const mockPrepareExport = jest.fn();

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/utils/logger', () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/services/audit-service', () => ({
  recordAuditEvent: (...args: unknown[]) => mockRecordAudit(...args)
}));
jest.mock('../../src/lib/lease-endings/archive/closure-check', () => ({
  computeClosureCheck: (...args: unknown[]) => mockCheck(...args)
}));
jest.mock('../../src/lib/lease-endings/settings', () => ({
  getLeaseEndingSettings: (...args: unknown[]) => mockSettings(...args)
}));
jest.mock('../../src/lib/lease-endings/exit/exit-dto', () => ({
  loadLeaseRefs: (...args: unknown[]) => mockLoadRefs(...args)
}));
jest.mock(
  '../../src/lib/lease-endings/archive/dossier-export',
  () => ({ prepareLeaseDossierExport: (...args: unknown[]) => mockPrepareExport(...args) }),
  { virtual: true }
);

import { AppError, BadRequestError, ConflictError, NotFoundError } from '../../src/middleware/error-middleware';
import {
  archiveLease,
  closeLease,
  getClosureCheck,
  listRetention,
  reopenLease,
  unarchiveLease
} from '../../src/services/lease-archive-service';
import {
  closeLeaseHandler,
  exportLeaseDossierHandler,
  getClosureCheckHandler,
  reopenLeaseHandler
} from '../../src/controllers/lease-archive-controller';

const TENANT = 'tenant-a';
const ACTOR = 'user-1';
const LEASE = '11111111-1111-4111-8111-111111111111';
const OK_CHECK = { closable: true, blockers: [], balance: '0.00', irrecoverable: false };

beforeEach(() => {
  jest.resetAllMocks();
  mockPrisma.$transaction.mockImplementation(async (cb: (tx: typeof mockTx) => unknown) => cb(mockTx));
  mockTx.$queryRaw.mockResolvedValue([{ id: LEASE }]);
  mockTx.rentalLease.updateMany.mockResolvedValue({ count: 1 });
  mockCheck.mockResolvedValue(OK_CHECK);
  mockSettings.mockResolvedValue({ settings: { retentionYears: 10 } });
});

const updateData = () => mockTx.rentalLease.updateMany.mock.calls[0][0].data;
const auditEntry = () => mockRecordAudit.mock.calls[0][1];

describe('getClosureCheck', () => {
  it('délègue au contrôle avec le client et l’agence', async () => {
    mockCheck.mockResolvedValue({ ...OK_CHECK, balance: '5.00' });
    await expect(getClosureCheck(TENANT, LEASE)).resolves.toEqual({ ...OK_CHECK, balance: '5.00' });
    expect(mockCheck).toHaveBeenCalledWith(mockPrisma, TENANT, LEASE);
  });
});

describe('closeLease', () => {
  it('pose les colonnes, la conservation à 10 ans, archive par défaut, journalise', async () => {
    const result = await closeLease(TENANT, ACTOR, LEASE, { note: '  Dossier complet  ' });
    const data = updateData();
    expect(mockTx.rentalLease.updateMany.mock.calls[0][0].where).toEqual({ id: LEASE, tenant_id: TENANT });
    expect(data.closed_at).toBeInstanceOf(Date);
    expect(data.closed_by_user_id).toBe(ACTOR);
    expect(data.close_note).toBe('Dossier complet');
    expect(data.archived_at).toEqual(data.closed_at);
    expect(data.archived_by_user_id).toBe(ACTOR);
    const years = data.retention_until.getUTCFullYear() - data.closed_at.getUTCFullYear();
    expect(years).toBe(10);
    expect(data.retention_until.getUTCHours()).toBe(0);
    expect(result).toEqual({
      leaseId: LEASE,
      closedAt: data.closed_at.toISOString(),
      archivedAt: data.closed_at.toISOString(),
      retentionUntil: data.retention_until.toISOString().slice(0, 10)
    });
    expect(mockRecordAudit).toHaveBeenCalledTimes(1);
    expect(mockRecordAudit.mock.calls[0][0]).toBe(mockTx);
    expect(auditEntry()).toMatchObject({
      actorUserId: ACTOR,
      tenantId: TENANT,
      actionKey: 'RENTAL_LEASE_CLOSED',
      entityType: 'RENTAL_LEASE',
      entityId: LEASE,
      payload: { archived: true }
    });
  });

  it('archive: false ne pose pas archived_at', async () => {
    const result = await closeLease(TENANT, ACTOR, LEASE, { archive: false });
    expect(updateData().archived_at).toBeNull();
    expect(updateData().archived_by_user_id).toBeNull();
    expect(result.archivedAt).toBeNull();
    expect(result.closedAt).not.toBeNull();
  });

  it('utilise la durée de conservation des réglages', async () => {
    mockSettings.mockResolvedValue({ settings: { retentionYears: 5 } });
    await closeLease(TENANT, ACTOR, LEASE, {});
    const data = updateData();
    expect(data.retention_until.getUTCFullYear() - data.closed_at.getUTCFullYear()).toBe(5);
  });

  it('note vide : null', async () => {
    await closeLease(TENANT, ACTOR, LEASE, { note: '   ' });
    expect(updateData().close_note).toBeNull();
  });

  it('verrouille la ligne AVANT de recalculer le contrôle, dans la transaction', async () => {
    await closeLease(TENANT, ACTOR, LEASE, {});
    expect(mockTx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(mockCheck.mock.invocationCallOrder[0]);
    expect(mockCheck).toHaveBeenCalledWith(mockTx, TENANT, LEASE);
  });

  it('refuse un bail non clôturable : 409 LEASE_NOT_CLOSABLE avec les blocages, rien écrit', async () => {
    mockCheck.mockResolvedValue({
      closable: false,
      balance: '10.00',
      irrecoverable: false,
      blockers: [
        { code: 'EXIT_NOT_COMPLETED', message: 'Terminez le dossier de sortie avant de clore le bail.' },
        { code: 'BALANCE_NOT_ZERO', message: 'Solde non nul.' }
      ]
    });
    const error = await closeLease(TENANT, ACTOR, LEASE, {}).catch(e => e);
    expect(error).toBeInstanceOf(AppError);
    expect(error.statusCode).toBe(409);
    expect(error.code).toBe('LEASE_NOT_CLOSABLE');
    expect(error.errors).toEqual([
      { field: 'EXIT_NOT_COMPLETED', message: 'Terminez le dossier de sortie avant de clore le bail.' },
      { field: 'BALANCE_NOT_ZERO', message: 'Solde non nul.' }
    ]);
    expect(mockTx.rentalLease.updateMany).not.toHaveBeenCalled();
    expect(mockRecordAudit).not.toHaveBeenCalled();
  });

  it('double clôture : la seconde voit ALREADY_CLOSED sous le verrou et reçoit 409', async () => {
    mockCheck.mockResolvedValueOnce(OK_CHECK).mockResolvedValueOnce({
      ...OK_CHECK,
      closable: false,
      blockers: [{ code: 'ALREADY_CLOSED', message: 'Ce bail est déjà clos.' }]
    });
    await expect(closeLease(TENANT, ACTOR, LEASE, {})).resolves.toBeDefined();
    const second = await closeLease(TENANT, ACTOR, LEASE, {}).catch(e => e);
    expect(second.code).toBe('LEASE_NOT_CLOSABLE');
    expect(second.errors[0].field).toBe('ALREADY_CLOSED');
    expect(mockTx.rentalLease.updateMany).toHaveBeenCalledTimes(1);
  });

  it("bail d'une autre agence : NotFoundError au verrou", async () => {
    mockTx.$queryRaw.mockResolvedValue([]);
    await expect(closeLease(TENANT, ACTOR, LEASE, {})).rejects.toBeInstanceOf(NotFoundError);
    expect(mockCheck).not.toHaveBeenCalled();
  });

  it('note de plus de 1000 caractères : refusée', async () => {
    await expect(closeLease(TENANT, ACTOR, LEASE, { note: 'x'.repeat(1001) })).rejects.toBeInstanceOf(BadRequestError);
  });
});

describe('archiveLease / unarchiveLease', () => {
  const closedAt = new Date('2026-12-01T10:00:00.000Z');
  const retentionUntil = new Date('2036-12-01T00:00:00.000Z');

  it('archive un bail clos', async () => {
    mockTx.rentalLease.findFirst.mockResolvedValue({
      closed_at: closedAt,
      archived_at: null,
      retention_until: retentionUntil
    });
    const result = await archiveLease(TENANT, ACTOR, LEASE);
    expect(updateData().archived_at).toBeInstanceOf(Date);
    expect(updateData().archived_by_user_id).toBe(ACTOR);
    expect(result.retentionUntil).toBe('2036-12-01');
    expect(result.closedAt).toBe(closedAt.toISOString());
    expect(auditEntry().actionKey).toBe('RENTAL_LEASE_ARCHIVED');
  });

  it('refuse d’archiver un bail non clos', async () => {
    mockTx.rentalLease.findFirst.mockResolvedValue({ closed_at: null, archived_at: null, retention_until: null });
    await expect(archiveLease(TENANT, ACTOR, LEASE)).rejects.toThrow('Seul un bail clos peut être archivé.');
    await expect(archiveLease(TENANT, ACTOR, LEASE)).rejects.toBeInstanceOf(ConflictError);
  });

  it('refuse d’archiver un bail déjà archivé', async () => {
    mockTx.rentalLease.findFirst.mockResolvedValue({
      closed_at: closedAt,
      archived_at: closedAt,
      retention_until: retentionUntil
    });
    await expect(archiveLease(TENANT, ACTOR, LEASE)).rejects.toBeInstanceOf(ConflictError);
    expect(mockTx.rentalLease.updateMany).not.toHaveBeenCalled();
  });

  it('désarchive un bail archivé', async () => {
    mockTx.rentalLease.findFirst.mockResolvedValue({
      closed_at: closedAt,
      archived_at: closedAt,
      retention_until: retentionUntil
    });
    const result = await unarchiveLease(TENANT, ACTOR, LEASE);
    expect(updateData()).toEqual({ archived_at: null, archived_by_user_id: null });
    expect(result.archivedAt).toBeNull();
    expect(auditEntry().actionKey).toBe('RENTAL_LEASE_UNARCHIVED');
  });

  it('refuse de désarchiver un bail non archivé', async () => {
    mockTx.rentalLease.findFirst.mockResolvedValue({
      closed_at: closedAt,
      archived_at: null,
      retention_until: retentionUntil
    });
    await expect(unarchiveLease(TENANT, ACTOR, LEASE)).rejects.toBeInstanceOf(ConflictError);
  });

  it('bail introuvable : NotFoundError', async () => {
    mockTx.rentalLease.findFirst.mockResolvedValue(null);
    await expect(unarchiveLease(TENANT, ACTOR, LEASE)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('reopenLease', () => {
  const closedAt = new Date('2026-12-01T10:00:00.000Z');
  const reason = 'Erreur de décompte constatée';

  beforeEach(() => {
    mockTx.rentalLease.findFirst.mockResolvedValue({
      closed_at: closedAt,
      archived_at: closedAt,
      retention_until: new Date('2036-12-01T00:00:00.000Z')
    });
  });

  it('efface les colonnes de clôture, remet la conservation à null, pose la réouverture', async () => {
    const result = await reopenLease(TENANT, ACTOR, LEASE, { reason: `  ${reason}  ` });
    const data = updateData();
    expect(data).toMatchObject({
      closed_at: null,
      closed_by_user_id: null,
      close_note: null,
      archived_at: null,
      archived_by_user_id: null,
      retention_until: null,
      reopened_by_user_id: ACTOR,
      reopen_reason: reason
    });
    expect(data.reopened_at).toBeInstanceOf(Date);
    expect(result).toEqual({ leaseId: LEASE, closedAt: null, archivedAt: null, retentionUntil: null });
    expect(auditEntry().actionKey).toBe('RENTAL_LEASE_REOPENED');
    expect(auditEntry().payload).toMatchObject({ reason });
  });

  it.each(['court', '         x         ', 'x'.repeat(1001)])('motif invalide refusé (%#)', async bad => {
    await expect(reopenLease(TENANT, ACTOR, LEASE, { reason: bad })).rejects.toBeInstanceOf(BadRequestError);
    expect(mockTx.$queryRaw).not.toHaveBeenCalled();
  });

  it('bail non clos : 409', async () => {
    mockTx.rentalLease.findFirst.mockResolvedValue({ closed_at: null, archived_at: null, retention_until: null });
    await expect(reopenLease(TENANT, ACTOR, LEASE, { reason })).rejects.toThrow("Ce bail n'est pas clos.");
    expect(mockTx.rentalLease.updateMany).not.toHaveBeenCalled();
  });

  it('fonctionne sur un bail clos : n’appelle pas la garde de lecture seule', async () => {
    await expect(reopenLease(TENANT, ACTOR, LEASE, { reason })).resolves.toBeDefined();
  });
});

describe('listRetention', () => {
  const now = new Date('2026-12-14T09:00:00.000Z');
  const today = new Date('2026-12-14T00:00:00.000Z');
  const lease = (id: string) => ({ id, leaseNumber: `B-${id}` });
  const row = (id: string, retention: string) => ({
    id,
    closed_at: new Date('2016-01-05T10:00:00.000Z'),
    retention_until: new Date(`${retention}T00:00:00.000Z`)
  });

  beforeEach(() => {
    mockPrisma.rentalLease.count.mockResolvedValue(2);
    mockPrisma.rentalLease.findMany.mockResolvedValue([row('a', '2026-01-05'), row('b', '2026-12-14')]);
    mockLoadRefs.mockResolvedValue(
      new Map([
        ['a', lease('a')],
        ['b', lease('b')]
      ])
    );
    mockPrisma.legalCase.findMany.mockResolvedValue([{ leaseId: 'b' }]);
  });

  it('expired par défaut : filtre ≤ aujourd’hui, pagination serveur, tri stable', async () => {
    const result = await listRetention(TENANT, { page: 2, limit: 25 }, now);
    const args = mockPrisma.rentalLease.findMany.mock.calls[0][0];
    expect(args.where).toEqual({ tenant_id: TENANT, closed_at: { not: null }, retention_until: { lte: today } });
    expect(args.orderBy).toEqual([{ retention_until: 'asc' }, { id: 'asc' }]);
    expect(args.skip).toBe(25);
    expect(args.take).toBe(25);
    expect(mockPrisma.rentalLease.count).toHaveBeenCalledWith({ where: args.where });
    expect(result.pagination).toEqual({ page: 2, limit: 25, total: 2, totalPages: 1 });
  });

  it('upcoming : > aujourd’hui ; all : toute date renseignée', async () => {
    await listRetention(TENANT, { status: 'upcoming', page: 1, limit: 10 }, now);
    expect(mockPrisma.rentalLease.findMany.mock.calls[0][0].where.retention_until).toEqual({ gt: today });
    await listRetention(TENANT, { status: 'all', page: 1, limit: 10 }, now);
    expect(mockPrisma.rentalLease.findMany.mock.calls[1][0].where.retention_until).toEqual({ not: null });
  });

  it('purgeable = échue ET aucun dossier ouvert ; une seule requête groupée', async () => {
    const result = await listRetention(TENANT, { page: 1, limit: 10 }, now);
    expect(result.items.map(i => [i.lease.id, i.purgeable])).toEqual([
      ['a', true],
      ['b', false]
    ]);
    expect(result.items[0]).toMatchObject({ closedAt: '2016-01-05T10:00:00.000Z', retentionUntil: '2026-01-05' });
    expect(mockPrisma.legalCase.findMany).toHaveBeenCalledTimes(1);
    expect(mockPrisma.legalCase.findMany.mock.calls[0][0].where).toEqual({
      tenantId: TENANT,
      leaseId: { in: ['a', 'b'] },
      status: 'OPEN'
    });
    expect(mockLoadRefs).toHaveBeenCalledWith(TENANT, ['a', 'b']);
  });

  it('à venir : jamais purgeable', async () => {
    mockPrisma.rentalLease.findMany.mockResolvedValue([row('a', '2030-01-05')]);
    mockPrisma.legalCase.findMany.mockResolvedValue([]);
    const result = await listRetention(TENANT, { status: 'upcoming', page: 1, limit: 10 }, now);
    expect(result.items[0].purgeable).toBe(false);
  });

  it('page vide : pas de requête de dossiers', async () => {
    mockPrisma.rentalLease.count.mockResolvedValue(0);
    mockPrisma.rentalLease.findMany.mockResolvedValue([]);
    mockLoadRefs.mockResolvedValue(new Map());
    const result = await listRetention(TENANT, { page: 1, limit: 10 }, now);
    expect(result.items).toEqual([]);
    expect(mockPrisma.legalCase.findMany).not.toHaveBeenCalled();
  });
});

describe('contrôleur', () => {
  const makeRes = () => {
    const res: any = { json: jest.fn(), setHeader: jest.fn() };
    return res;
  };
  const makeReq = (over: Record<string, unknown> = {}): any => ({
    params: { leaseId: LEASE },
    body: {},
    query: {},
    tenantContext: { tenantId: TENANT },
    user: { userId: ACTOR },
    ...over
  });

  it('réouverture sans motif : erreur de validation (400)', async () => {
    const next = jest.fn();
    await reopenLeaseHandler(makeReq({ body: {} }), makeRes(), next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0][0].name).toBe('ZodError');
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it('réouverture : motif trop court = erreur de validation, champ inconnu aussi', async () => {
    const next = jest.fn();
    await reopenLeaseHandler(makeReq({ body: { reason: 'court' } }), makeRes(), next);
    await reopenLeaseHandler(makeReq({ body: { reason: 'Un motif assez long', extra: 1 } }), makeRes(), next);
    expect(next.mock.calls.map(c => c[0].name)).toEqual(['ZodError', 'ZodError']);
  });

  it('identifiant de chemin mal formé = NotFoundError (404)', async () => {
    const next = jest.fn();
    await closeLeaseHandler(makeReq({ params: { leaseId: 'pas-un-guid' } }), makeRes(), next);
    await getClosureCheckHandler(makeReq({ params: { leaseId: '123' } }), makeRes(), next);
    expect(next.mock.calls.map(c => c[0])).toEqual([expect.any(NotFoundError), expect.any(NotFoundError)]);
  });

  it('close : corps inconnu refusé', async () => {
    const next = jest.fn();
    await closeLeaseHandler(makeReq({ body: { archive: 'oui' } }), makeRes(), next);
    expect(next.mock.calls[0][0].name).toBe('ZodError');
  });

  it('closure-check : réponse { success, data }', async () => {
    const res = makeRes();
    await getClosureCheckHandler(makeReq(), res, jest.fn());
    expect(res.json).toHaveBeenCalledWith({ success: true, data: OK_CHECK });
  });

  it('export : en-têtes posés après la préparation, puis flux', async () => {
    const pipeTo = jest.fn().mockResolvedValue(undefined);
    mockPrepareExport.mockResolvedValue({ fileName: 'dossier-bail-B-1-20261214.zip', pipeTo });
    const res = makeRes();
    await exportLeaseDossierHandler(makeReq(), res, jest.fn());
    expect(mockPrepareExport).toHaveBeenCalledWith({ tenantId: TENANT, leaseId: LEASE, actorUserId: ACTOR });
    const headers = Object.fromEntries(res.setHeader.mock.calls);
    expect(headers['Content-Type']).toBe('application/zip');
    expect(headers['Content-Disposition']).toBe(
      `attachment; filename="dossier-bail-B-1-20261214.zip"; filename*=UTF-8''dossier-bail-B-1-20261214.zip`
    );
    expect(headers['Cache-Control']).toBe('private, no-store');
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(pipeTo).toHaveBeenCalledWith(res);
  });

  it('export : préparation refusée = aucun en-tête, erreur transmise', async () => {
    mockPrepareExport.mockRejectedValue(new NotFoundError('Bail introuvable.'));
    const res = makeRes();
    const next = jest.fn();
    await exportLeaseDossierHandler(makeReq(), res, next);
    expect(res.setHeader).not.toHaveBeenCalled();
    expect(next.mock.calls[0][0]).toBeInstanceOf(NotFoundError);
  });
});
