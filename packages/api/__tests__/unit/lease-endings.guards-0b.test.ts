/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Spec 053, lot 0b : finitions des gardes. Dépendances simulées, aucune base.
 */
const rentalLeaseFindFirst = jest.fn();
const rentalDocumentFindFirst = jest.fn();

jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/utils/property-tenant-guard', () => ({ getPropertyForTenant: jest.fn() }));
jest.mock('../../src/utils/database', () => ({
  prisma: {
    rentalLease: { findFirst: (...a: unknown[]) => rentalLeaseFindFirst(...a) },
    rentalDocument: { findFirst: (...a: unknown[]) => rentalDocumentFindFirst(...a) }
  }
}));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn() }));
jest.mock('../../src/services/document-template-service', () => ({
  resolveTemplate: jest.fn().mockRejectedValue(new Error('STOP_APRES_GARDE'))
}));
jest.mock('../../src/services/document-context-builder', () => ({
  buildDocumentContext: jest.fn(),
  validateContext: jest.fn()
}));
jest.mock('../../src/services/docx-renderer', () => ({
  renderDocx: jest.fn(),
  calculateHash: jest.fn(),
  saveGeneratedDocument: jest.fn()
}));
jest.mock('../../src/services/document-number-lock', () => ({
  withDocumentNumberLock: (_k: string, fn: () => Promise<unknown>) => fn()
}));
jest.mock('../../src/lib/lease-endings/documents/generate', () => ({
  generateLeaseEndingDocument: jest.fn(),
  isLeaseEndingDocType: () => false
}));

import { NotFoundError } from '../../src/middleware/error-middleware';
import { openLeaseExitTx } from '../../src/lib/lease-endings/exit-open';
import { setRelistingAvailability } from '../../src/lib/lease-endings/relisting';
import { regenerateDocument } from '../../src/services/document-generation-service';
import { getPropertyForTenant } from '../../src/utils/property-tenant-guard';

const TENANT = 'tenant-a';
const LEASE = '11111111-1111-4111-8111-111111111111';

function makeTx() {
  return {
    rentalLease: { findFirst: jest.fn(), update: jest.fn() },
    leaseExit: { findFirst: jest.fn(), create: jest.fn() },
    leaseNotice: { findFirst: jest.fn(), update: jest.fn() },
    legalCase: { findFirst: jest.fn() },
    property: { update: jest.fn() },
    $queryRaw: jest.fn()
  };
}

describe('openLeaseExitTx : identifiant de bail mal formé', () => {
  it.each(['lease-1', '', "x'; DROP TABLE rental_leases;--"])('%p : NotFoundError, aucune requête brute', async bad => {
    const tx = makeTx();
    const error = await openLeaseExitTx(tx as never, {
      tenantId: TENANT,
      leaseId: bad,
      reason: 'LANDLORD_NOTICE',
      actorUserId: 'u1'
    }).catch(e => e);
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error.message).toBe('Bail introuvable.');
    expect(tx.$queryRaw).not.toHaveBeenCalled();
    expect(tx.leaseExit.create).not.toHaveBeenCalled();
  });

  it("le rattachement du congé porte l'agence dans le where", async () => {
    const tx = makeTx();
    tx.$queryRaw.mockResolvedValue([{ id: LEASE }]);
    tx.rentalLease.findFirst.mockResolvedValue({ closed_at: null });
    tx.leaseExit.findFirst.mockResolvedValue(null);
    tx.leaseNotice.findFirst.mockResolvedValue({ id: 'n1' });
    tx.leaseExit.create.mockResolvedValue({ id: 'exit-1' });
    await openLeaseExitTx(tx as never, {
      tenantId: TENANT,
      leaseId: LEASE,
      reason: 'LANDLORD_NOTICE',
      noticeId: 'n1',
      actorUserId: 'u1'
    });
    expect(tx.leaseNotice.update).toHaveBeenCalledWith({
      where: { id: 'n1', tenantId: TENANT },
      data: { exitId: 'exit-1' }
    });
  });
});

describe('setRelistingAvailability : bail clos et agence', () => {
  beforeEach(() => (getPropertyForTenant as jest.Mock).mockReset());

  it('refuse un bail clos (409 LEASE_CLOSED) sans rien écrire', async () => {
    const tx = makeTx();
    tx.rentalLease.findFirst.mockResolvedValue({ closed_at: new Date() });
    const error = await setRelistingAvailability(tx as never, TENANT, LEASE, new Date()).catch(e => e);
    expect(error.statusCode).toBe(409);
    expect(error.code).toBe('LEASE_CLOSED');
    expect(tx.rentalLease.update).not.toHaveBeenCalled();
    expect(tx.property.update).not.toHaveBeenCalled();
  });

  it("les deux update portent l'agence (tenant_id pour le bail, tenantId pour le bien)", async () => {
    const tx = makeTx();
    tx.rentalLease.findFirst.mockResolvedValue({
      id: LEASE,
      closed_at: null,
      property_id: 'p1',
      status: 'ACTIVE',
      keys_returned_at: null
    });
    (getPropertyForTenant as jest.Mock).mockResolvedValue({ id: 'p1', availability: 'UNAVAILABLE' });
    await setRelistingAvailability(tx as never, TENANT, LEASE, new Date('2027-02-01'));
    expect(tx.rentalLease.update.mock.calls[0][0].where).toEqual({ id: LEASE, tenant_id: TENANT });
    expect(tx.property.update.mock.calls[0][0].where).toEqual({ id: 'p1', tenantId: TENANT });
  });
});

describe('regenerateDocument : garde bail clos', () => {
  function doc(docType: string) {
    return {
      id: 'doc-1',
      origin: 'GENERATED',
      lease_id: LEASE,
      payment_id: null,
      template_id: 'tpl-1',
      generated_doc_type: null,
      template: { doc_type: docType }
    };
  }

  beforeEach(() => {
    jest.clearAllMocks();
    rentalLeaseFindFirst.mockResolvedValue({ closed_at: new Date() });
  });

  it.each(['LEASE_HABITATION', 'LEASE_COMMERCIAL'])('refuse un contrat %s sur un bail clos', async type => {
    rentalDocumentFindFirst.mockResolvedValue(doc(type));
    await expect(regenerateDocument(TENANT, 'doc-1', undefined, 'u1')).rejects.toMatchObject({
      statusCode: 409,
      code: 'LEASE_CLOSED'
    });
    expect(rentalLeaseFindFirst).toHaveBeenCalledWith({
      where: { id: LEASE, tenant_id: TENANT },
      select: { closed_at: true }
    });
  });

  it('laisse passer un reçu : la garde ne se déclenche pas', async () => {
    rentalDocumentFindFirst.mockResolvedValue(doc('RENT_RECEIPT'));
    await expect(regenerateDocument(TENANT, 'doc-1', undefined, 'u1')).rejects.toThrow('STOP_APRES_GARDE');
    expect(rentalLeaseFindFirst).not.toHaveBeenCalled();
  });
});
