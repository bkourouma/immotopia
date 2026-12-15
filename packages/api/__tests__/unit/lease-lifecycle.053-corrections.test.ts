/**
 * Spec 053, lot 1 : corrections de la vie du bail.
 *  - correction 3 : un bail ENDED est « terminé » comme un bail portant une TERMINATION ;
 *  - correction 1 + H4 : fin future ne passe pas ENDED, bien libéré seulement à la remise des clés ;
 *  - lecture seule : un bail clos refuse toute écriture (409 LEASE_CLOSED) ;
 *  - renouvellement : mode, avenant, signature ; correction 6 : avenant (LEASE_AMENDMENT).
 */

type Row = Record<string, any>;

const store = { leaseEvents: [] as Row[], seq: 0 };
let LEASE: Row;

const mockPrisma: Row = {
  rentalLease: {
    findFirst: jest.fn(async () => ({ ...LEASE })),
    update: jest.fn(async ({ data }: Row) => ({
      ...LEASE,
      ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined))
    })),
    count: jest.fn(async () => 0)
  },
  leaseEvent: {
    count: jest.fn(async () => 0),
    create: jest.fn(async ({ data }: Row) => {
      const row = { id: `ev-${++store.seq}`, createdAt: new Date(), ...data };
      store.leaseEvents.push(row);
      return row;
    }),
    update: jest.fn(async ({ where, data }: Row) => ({ ...store.leaseEvents.find(e => e.id === where.id), ...data })),
    findMany: jest.fn(async () => [])
  },
  rentalInstallment: {
    findUnique: jest.fn(async () => null),
    create: jest.fn(async ({ data }: Row) => data),
    findMany: jest.fn(async () => []),
    findFirst: jest.fn(async () => null),
    updateMany: jest.fn(async () => ({ count: 0 })),
    count: jest.fn(async () => 0)
  },
  user: { findMany: jest.fn(async () => []) },
  $queryRaw: jest.fn(async () => [{ id: 'lease-1' }]),
  $transaction: jest.fn(async (cb: (tx: Row) => Promise<any>) => cb(mockPrisma))
};

jest.mock('../../src/utils/database', () => ({
  prisma: new Proxy({}, { get: (_t, prop) => (mockPrisma as any)[prop] })
}));
jest.mock('../../src/lib/lease-lifecycle/period-overlap', () => ({ assertNoLeaseOverlapTx: jest.fn() }));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn(), recordAuditEvent: jest.fn() }));
const syncLotActivationsTx = jest.fn();
jest.mock('../../src/services/lot-registry-service', () => ({
  syncLotActivationsTx: (...a: any[]) => (syncLotActivationsTx as any)(...a)
}));
jest.mock('../../src/services/rental-installment-service', () => ({
  annulerPieceTx: jest.fn(),
  compteLocataireDuBailTx: jest.fn(async () => null),
  recalculateInstallmentStatuses: jest.fn(async () => undefined)
}));
jest.mock('../../src/lib/finance/ledger', () => ({ appendThirdPartyMovementTx: jest.fn() }));
const updatePropertyStatus = jest.fn(async () => undefined);
jest.mock('../../src/services/property-status-service', () => ({
  updatePropertyStatus: (...a: any[]) => (updatePropertyStatus as any)(...a)
}));
const generateLeaseEndingDocument = jest.fn();
jest.mock('../../src/lib/lease-endings/documents/generate', () => ({
  generateLeaseEndingDocument: (...a: any[]) => (generateLeaseEndingDocument as any)(...a)
}));

import {
  getLeaseEvents,
  recordAmendment,
  renewLease,
  reviseRent,
  terminateLease
} from '../../src/lib/lease-lifecycle/service';

const NOW = new Date(Date.UTC(2026, 10, 3, 12));
const KEYS = '2026-11-01T09:00:00.000Z';
const termination = (over: Row = {}) => ({
  noticeDate: '2026-08-01',
  effectiveDate: '2026-10-31',
  initiatedBy: 'TENANT',
  ...over
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Date, 'now').mockReturnValue(NOW.getTime());
  store.leaseEvents = [];
  store.seq = 0;
  mockPrisma.rentalLease.count.mockResolvedValue(0);
  mockPrisma.leaseEvent.count.mockResolvedValue(0);
  generateLeaseEndingDocument.mockReset();
  LEASE = {
    id: 'lease-1',
    tenant_id: 'tenant-A',
    property_id: 'prop-1',
    status: 'ACTIVE',
    closed_at: null,
    start_date: new Date(Date.UTC(2026, 0, 1, 12)),
    end_date: new Date(Date.UTC(2026, 11, 31, 12)),
    billing_frequency: 'MONTHLY',
    due_day_of_month: 5,
    currency: 'FCFA',
    rent_amount: 150000,
    service_charge_amount: 0,
    move_out_date: null
  };
});
afterEach(() => jest.restoreAllMocks());

describe('correction 3 : bail ENDED = terminé', () => {
  it('un bail ENDED à la main ne se renouvelle pas', async () => {
    LEASE.status = 'ENDED';
    await expect(renewLease('tenant-A', 'lease-1', { newEndDate: '2027-12-31' })).rejects.toMatchObject({
      status: 409,
      message: 'Ce bail est résilié : il ne se renouvelle plus.'
    });
    expect(mockPrisma.rentalLease.update).not.toHaveBeenCalled();
  });

  it('un bail ENDED ne se résilie pas une seconde fois', async () => {
    LEASE.status = 'ENDED';
    await expect(terminateLease('tenant-A', 'lease-1', termination())).rejects.toMatchObject({
      status: 409,
      message: 'Ce bail est déjà résilié.'
    });
  });

  it('un bail portant une TERMINATION reste non renouvelable', async () => {
    mockPrisma.leaseEvent.count.mockResolvedValue(1);
    await expect(renewLease('tenant-A', 'lease-1', { newEndDate: '2027-12-31' })).rejects.toMatchObject({
      status: 409
    });
  });
});

describe('correction 1 + H4 : résiliation et libération du bien', () => {
  it('fin future : le bail ne passe pas ENDED et le bien n’est pas libéré', async () => {
    await terminateLease('tenant-A', 'lease-1', termination({ effectiveDate: '2026-12-31', keysReturnedAt: KEYS }));
    const data = mockPrisma.rentalLease.update.mock.calls[0][0].data;
    expect(data.status).toBeUndefined();
    expect(syncLotActivationsTx).not.toHaveBeenCalled();
    expect(updatePropertyStatus).not.toHaveBeenCalled();
  });

  it('fin passée sans clés : ENDED mais le bien reste occupé', async () => {
    await terminateLease('tenant-A', 'lease-1', termination());
    const data = mockPrisma.rentalLease.update.mock.calls[0][0].data;
    expect(data.status).toBe('ENDED');
    expect(data.keys_returned_at).toBeUndefined();
    expect(syncLotActivationsTx).toHaveBeenCalledTimes(1);
    expect(updatePropertyStatus).not.toHaveBeenCalled();
  });

  it('fin passée avec clés : keys_returned_at écrit et bien libéré', async () => {
    await terminateLease('tenant-A', 'lease-1', termination({ keysReturnedAt: KEYS }));
    const data = mockPrisma.rentalLease.update.mock.calls[0][0].data;
    expect(data.status).toBe('ENDED');
    expect(data.keys_returned_at).toEqual(new Date(KEYS));
    expect(updatePropertyStatus).toHaveBeenCalledTimes(1);
    expect((updatePropertyStatus.mock.calls[0] as any)[1]).toBe('AVAILABLE');
  });

  it('une remise des clés qui n’est pas un instant ISO est refusée', async () => {
    await expect(
      terminateLease('tenant-A', 'lease-1', termination({ keysReturnedAt: 'demain' }))
    ).rejects.toMatchObject({
      status: 400
    });
  });
});

describe('lecture seule : bail clos', () => {
  beforeEach(() => {
    LEASE.closed_at = new Date(Date.UTC(2026, 10, 1));
  });
  const closed = { statusCode: 409, code: 'LEASE_CLOSED' };

  it('refuse le renouvellement', async () => {
    await expect(renewLease('tenant-A', 'lease-1', { newEndDate: '2027-12-31' })).rejects.toMatchObject(closed);
  });
  it('refuse la résiliation', async () => {
    await expect(terminateLease('tenant-A', 'lease-1', termination())).rejects.toMatchObject(closed);
  });
  it('refuse l’avenant', async () => {
    await expect(
      recordAmendment('tenant-A', 'lease-1', { effectiveDate: '2026-11-01', summary: 'Avenant' })
    ).rejects.toMatchObject(closed);
    expect(generateLeaseEndingDocument).not.toHaveBeenCalled();
  });
  it('refuse la révision', async () => {
    await expect(
      reviseRent('tenant-A', 'lease-1', { effectiveMonth: '2027-01', newRent: 160000 })
    ).rejects.toMatchObject(closed);
  });
});

describe('correction 6 : avenant', () => {
  const body = { effectiveDate: '2026-11-01', summary: 'Ajout d’un garage' };

  it('génère le document LEASE_AMENDMENT sur l’événement créé', async () => {
    generateLeaseEndingDocument.mockResolvedValue({ document: { id: 'doc-1' }, signatureRequestId: null });
    const dto = await recordAmendment('tenant-A', 'lease-1', body, 'user-1');
    expect(generateLeaseEndingDocument).toHaveBeenCalledWith({
      tenantId: 'tenant-A',
      leaseId: 'lease-1',
      actorUserId: 'user-1',
      docType: 'LEASE_AMENDMENT',
      leaseEventId: dto.id
    });
  });

  it('un 501 du générateur n’empêche pas l’avenant d’être renvoyé', async () => {
    generateLeaseEndingDocument.mockRejectedValue(
      Object.assign(new Error('Fonction non disponible.'), { statusCode: 501 })
    );
    const dto = await recordAmendment('tenant-A', 'lease-1', body, 'user-1');
    expect(dto.type).toBe('AMENDMENT');
    expect(store.leaseEvents).toHaveLength(1);
  });

  it('sans acteur : pas de génération', async () => {
    const dto = await recordAmendment('tenant-A', 'lease-1', body);
    expect(dto.type).toBe('AMENDMENT');
    expect(generateLeaseEndingDocument).not.toHaveBeenCalled();
  });
});

describe('renouvellement : mode et avenant', () => {
  const renew = { newEndDate: '2027-12-31' };

  it('conserve details.mode TACIT, EXPRESS par défaut', async () => {
    await renewLease('tenant-A', 'lease-1', { ...renew, mode: 'TACIT' });
    expect(store.leaseEvents.find(e => e.type === 'RENEWAL')?.details.mode).toBe('TACIT');
    store.leaseEvents = [];
    await renewLease('tenant-A', 'lease-1', renew);
    expect(store.leaseEvents.find(e => e.type === 'RENEWAL')?.details.mode).toBe('EXPRESS');
  });

  it('sans avenant demandé : ids à null, rien généré', async () => {
    const res = await renewLease('tenant-A', 'lease-1', renew, 'user-1');
    expect(res.addendumDocumentId).toBeNull();
    expect(res.signatureRequestId).toBeNull();
    expect(generateLeaseEndingDocument).not.toHaveBeenCalled();
  });

  it('generateAddendum : renvoie les ids du document et de la signature', async () => {
    generateLeaseEndingDocument.mockResolvedValue({ document: { id: 'doc-9' }, signatureRequestId: 'sig-9' });
    const res = await renewLease(
      'tenant-A',
      'lease-1',
      { ...renew, generateAddendum: true, sendForSignature: true },
      'user-1'
    );
    expect(generateLeaseEndingDocument).toHaveBeenCalledWith({
      tenantId: 'tenant-A',
      leaseId: 'lease-1',
      actorUserId: 'user-1',
      docType: 'RENEWAL_ADDENDUM',
      leaseEventId: res.renewal.id,
      sendForSignature: true
    });
    expect(res.addendumDocumentId).toBe('doc-9');
    expect(res.signatureRequestId).toBe('sig-9');
  });

  it('erreur du générateur (501) : renouvellement enregistré, ids à null', async () => {
    generateLeaseEndingDocument.mockRejectedValue(new Error('Fonction non disponible.'));
    const res = await renewLease('tenant-A', 'lease-1', { ...renew, generateAddendum: true }, 'user-1');
    expect(res.renewal.type).toBe('RENEWAL');
    expect(res.addendumDocumentId).toBeNull();
    expect(res.signatureRequestId).toBeNull();
  });

  it('sendForSignature sans generateAddendum : 400', async () => {
    await expect(
      renewLease('tenant-A', 'lease-1', { ...renew, sendForSignature: true }, 'user-1')
    ).rejects.toMatchObject({
      status: 400
    });
  });
});

describe('lot 1 : verrou du renouvellement, lecture du statut terminé, registre des lots', () => {
  it('le verrou de ligne est pris avant la relecture de la fin', async () => {
    await renewLease('tenant-A', 'lease-1', { newEndDate: '2027-12-31' }, 'user-1');
    expect(mockPrisma.$queryRaw).toHaveBeenCalledTimes(1);
    const lockOrder = mockPrisma.$queryRaw.mock.invocationCallOrder[0];
    const reads = mockPrisma.rentalLease.findFirst.mock.invocationCallOrder;
    // La relecture dans la transaction est la dernière lecture du bail : elle suit le verrou.
    expect(lockOrder).toBeLessThan(reads[reads.length - 1]);
    expect(String(mockPrisma.$queryRaw.mock.calls[0][0].join(' '))).toContain('FOR UPDATE');
  });

  it('un bail introuvable au verrou : 404', async () => {
    mockPrisma.$queryRaw.mockResolvedValueOnce([]);
    await expect(renewLease('tenant-A', 'lease-1', { newEndDate: '2027-12-31' })).rejects.toMatchObject({
      status: 404
    });
  });

  it('seconde demande dont la nouvelle fin n’est plus postérieure : 400, aucun événement', async () => {
    // Le premier appel a déjà repoussé la fin à 2027-12-31 : la relecture sous verrou la voit.
    mockPrisma.rentalLease.findFirst
      .mockResolvedValueOnce({ ...LEASE })
      .mockResolvedValueOnce({ ...LEASE })
      .mockResolvedValueOnce({ ...LEASE, end_date: new Date(Date.UTC(2027, 11, 31, 12)) });
    await expect(renewLease('tenant-A', 'lease-1', { newEndDate: '2027-12-31' })).rejects.toMatchObject({
      status: 400,
      message: 'La nouvelle date de fin doit être postérieure à la fin actuelle du bail.'
    });
    expect(store.leaseEvents).toHaveLength(0);
    expect(mockPrisma.rentalLease.update).not.toHaveBeenCalled();
  });

  it('getLeaseEvents : terminated vrai pour un bail ENDED sans TERMINATION', async () => {
    LEASE.status = 'ENDED';
    const res = await getLeaseEvents('tenant-A', 'lease-1');
    expect(res.lease.terminated).toBe(true);
  });

  it('getLeaseEvents : terminated faux pour un bail actif sans TERMINATION', async () => {
    const res = await getLeaseEvents('tenant-A', 'lease-1');
    expect(res.lease.terminated).toBe(false);
  });

  it('le service garde l’appel syncLotActivationsTx(tx, …) du renouvellement', () => {
    const src = require('fs').readFileSync(
      require('path').join(__dirname, '../../src/lib/lease-lifecycle/service.ts'),
      'utf8'
    );
    const body = src.slice(
      src.indexOf('export async function renewLease'),
      src.indexOf('export async function recordAmendment')
    );
    expect(body).toMatch(/syncLotActivationsTx\(\s*tx,/);
  });
});
