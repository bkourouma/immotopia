/**
 * Recette BIENS (A8, A9) : réordonnancement des médias et visite clôturée.
 */

const mediaCount = jest.fn();
const mediaUpdateMany = jest.fn();
const visitFindFirst = jest.fn();
const visitUpdate = jest.fn();

jest.mock('../../src/utils/database', () => ({
  prisma: {
    propertyMedia: {
      count: (...a: unknown[]) => mediaCount(...a),
      updateMany: (...a: unknown[]) => mediaUpdateMany(...a)
    },
    propertyVisit: {
      findFirst: (...a: unknown[]) => visitFindFirst(...a),
      update: (...a: unknown[]) => visitUpdate(...a),
      findMany: jest.fn().mockResolvedValue([])
    }
  }
}));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn() }));
jest.mock('../../src/services/crm-activity-service', () => ({ createActivity: jest.fn() }));
jest.mock('../../src/utils/property-tenant-guard', () => ({
  getPropertyForTenant: jest.fn().mockResolvedValue({ id: 'p1', tenantId: 't1' })
}));

import { reorderMedia } from '../../src/services/property-media-service';
import { reorderMediaHandler } from '../../src/controllers/property-media-controller';
import { updateVisitStatus } from '../../src/services/property-visit-service';
import { BadRequestError, NotFoundError } from '../../src/middleware/error-middleware';

beforeEach(() => jest.clearAllMocks());

describe('A8 : reorderMedia', () => {
  const ordres = [
    { mediaId: 'm1', displayOrder: 1 },
    { mediaId: 'inconnu', displayOrder: 0 }
  ];

  it('refuse un média inconnu ou d’un autre bien, sans rien modifier', async () => {
    mediaCount.mockResolvedValue(1);
    const promesse = reorderMedia('p1', 't1', ordres);
    await expect(promesse).rejects.toBeInstanceOf(NotFoundError);
    await expect(promesse).rejects.toThrow("Média introuvable ou n'appartenant pas à ce bien");
    expect(mediaCount).toHaveBeenCalledWith({
      where: { id: { in: ['m1', 'inconnu'] }, propertyId: 'p1', tenantId: 't1' }
    });
    expect(mediaUpdateMany).not.toHaveBeenCalled();
  });

  it('met à jour quand tous les médias appartiennent au bien', async () => {
    mediaCount.mockResolvedValue(2);
    await reorderMedia('p1', 't1', ordres);
    expect(mediaUpdateMany).toHaveBeenCalledTimes(2);
  });

  it('le contrôleur répond en français', async () => {
    mediaCount.mockResolvedValue(2);
    const res: any = { json: jest.fn() };
    const req: any = {
      params: { id: 'p1', tenantId: 't1' },
      tenantContext: { tenantId: 't1' },
      user: { userId: 'u1' },
      body: { mediaOrders: ordres }
    };
    await reorderMediaHandler(req, res, jest.fn());
    expect(res.json).toHaveBeenCalledWith({ success: true, message: 'Ordre des médias mis à jour.' });
  });
});

describe('A9 : updateVisitStatus sur une visite effectuée', () => {
  const visite = (status: string) => ({
    id: 'v1',
    propertyId: 'p1',
    status,
    notes: null,
    scheduledAt: new Date(),
    duration: 30,
    tenantId: 't1',
    property: { id: 'p1', ownershipType: 'TENANT', tenantId: 't1' }
  });

  it('refuse de rouvrir une visite DONE', async () => {
    visitFindFirst.mockResolvedValue(visite('DONE'));
    const promesse = updateVisitStatus('v1', 'SCHEDULED' as never, 't1');
    await expect(promesse).rejects.toBeInstanceOf(BadRequestError);
    await expect(promesse).rejects.toThrow('Une visite effectuée ne peut plus changer de statut.');
    expect(visitUpdate).not.toHaveBeenCalled();
  });

  it('autorise toujours SCHEDULED -> DONE', async () => {
    visitFindFirst.mockResolvedValue(visite('SCHEDULED'));
    visitUpdate.mockResolvedValue({ id: 'v1' });
    await updateVisitStatus('v1', 'DONE' as never, 't1');
    expect(visitUpdate).toHaveBeenCalled();
  });
});
