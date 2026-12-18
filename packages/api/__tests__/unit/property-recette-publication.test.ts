/**
 * Recette BIENS (A10) : le refus de publication affiche les statuts autorisés
 * en libellés français, pas en codes techniques.
 */

const findUniqueMock = jest.fn();

jest.mock('../../src/utils/database', () => ({
  prisma: { property: { findUnique: (...a: any[]) => findUniqueMock(...a), update: jest.fn() } }
}));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn() }));
jest.mock('../../src/services/property-service', () => ({ getPropertyById: jest.fn() }));
jest.mock('../../src/services/whatsapp-group-automation-service', () => ({
  sendPropertyPublishedGroupBroadcast: jest.fn()
}));

import { validatePublicationRequirements } from '../../src/services/property-publication-service';

describe('A10 : statut non publiable', () => {
  it('liste les statuts autorisés en français', async () => {
    findUniqueMock.mockResolvedValue({
      id: 'p1',
      title: 'Palmiers A1',
      description: 'Belle vue',
      address: 'Cocody',
      latitude: 5.3,
      longitude: -4,
      price: 250000,
      status: 'DRAFT',
      media: [{ id: 'm1' }],
      documents: []
    });
    const { valid, errors } = await validatePublicationRequirements('p1');
    expect(valid).toBe(false);
    expect(errors).toContain('Le statut du bien doit être : Disponible, Réservé, Sous offre');
    expect(errors.join(' ')).not.toMatch(/AVAILABLE|UNDER_OFFER/);
  });
});
