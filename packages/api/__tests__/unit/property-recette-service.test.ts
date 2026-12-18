/**
 * Recette BIENS (A5, A6, A7) : refus métier en français, via erreurs typées.
 *  - A5 : passer un bien à CLIENT sans propriétaire est refusé (comme à la création).
 *  - A6 : une transition de statut interdite cite les libellés français.
 *  - A7 : un immeuble ne peut pas contenir un autre immeuble.
 */

const findUniqueMock = jest.fn();
const transactionMock = jest.fn();

jest.mock('../../src/utils/database', () => ({
  prisma: {
    property: { findUnique: (...a: any[]) => findUniqueMock(...a) },
    $transaction: (...a: any[]) => transactionMock(...a),
    membership: { findFirst: jest.fn().mockResolvedValue(null) }
  }
}));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn() }));
jest.mock('../../src/services/property-template-service', () => ({
  validatePropertyData: jest.fn().mockResolvedValue({ valid: true, errors: [] }),
  getTemplateByType: jest.fn(),
  getAllTemplates: jest.fn()
}));
jest.mock('../../src/services/property-quality-service', () => ({
  getLatestQualityScore: jest.fn(),
  calculateQualityScore: jest.fn(),
  calculateAndStoreQualityScore: jest.fn().mockResolvedValue(undefined)
}));
jest.mock('../../src/services/lot-registry-service', () => ({ syncLotActivationsTx: jest.fn() }));
jest.mock('../../src/services/own-assets-barrier-service', () => ({
  assertThirdPartyAllowedForTenant: jest.fn(),
  isThirdPartyOwnershipInput: jest.fn().mockReturnValue(false)
}));

import { createProperty, updateProperty } from '../../src/services/property-service';
import { validateStatusTransition } from '../../src/services/property-status-service';
import { BadRequestError } from '../../src/middleware/error-middleware';

const TENANT_ID = 'ace199d3-0d8a-44f8-aa9e-15f795c7d3cf';
const PROPERTY_ID = 'a1e199d3-0d8a-44f8-aa9e-15f795c7d3cf';
const OWNER_ID = 'b2e199d3-0d8a-44f8-aa9e-15f795c7d3cf';

const bienExistant = (surcharge: Record<string, unknown> = {}) => ({
  id: PROPERTY_ID,
  propertyType: 'APPARTEMENT',
  ownershipType: 'TENANT',
  tenantId: TENANT_ID,
  ownerUserId: null,
  isPublished: false,
  status: 'AVAILABLE',
  version: 1,
  mandates: [],
  ...surcharge
});

beforeEach(() => {
  jest.clearAllMocks();
  transactionMock.mockReset();
  transactionMock.mockImplementation(async (cb: (tx: unknown) => unknown) =>
    cb({ property: { update: jest.fn(async ({ data }: any) => ({ ...bienExistant(), ...data })) } })
  );
});

describe('A5 : updateProperty vers CLIENT', () => {
  it('refuse CLIENT sans propriétaire (ni reçu, ni existant)', async () => {
    findUniqueMock.mockResolvedValue(bienExistant());
    const promesse = updateProperty(PROPERTY_ID, { ownershipType: 'CLIENT' } as any, TENANT_ID, 'u1', 'u1');
    await expect(promesse).rejects.toBeInstanceOf(BadRequestError);
    await expect(promesse).rejects.toThrow('Un bien de client doit avoir un propriétaire.');
    expect(transactionMock).not.toHaveBeenCalled();
  });

  it('refuse CLIENT quand le propriétaire est retiré dans la même requête', async () => {
    findUniqueMock.mockResolvedValue(bienExistant({ ownerUserId: OWNER_ID }));
    await expect(
      updateProperty(PROPERTY_ID, { ownershipType: 'CLIENT', ownerUserId: null } as any, TENANT_ID, 'u1', 'u1')
    ).rejects.toBeInstanceOf(BadRequestError);
  });

  it('accepte CLIENT quand le bien a déjà un propriétaire', async () => {
    findUniqueMock.mockResolvedValue(bienExistant({ ownershipType: 'CLIENT', ownerUserId: OWNER_ID }));
    await expect(
      updateProperty(PROPERTY_ID, { ownershipType: 'CLIENT' } as any, TENANT_ID, 'u1', 'u1')
    ).resolves.toBeDefined();
  });
});

describe('A6 : transition de statut interdite', () => {
  it('cite les libellés français des deux statuts', () => {
    const resultat = validateStatusTransition('RENTED' as any, 'SOLD' as any, 'TENANT' as any, true);
    expect(resultat.valid).toBe(false);
    expect(resultat.error).toBe('Transition de statut impossible : de « Loué » à « Vendu ».');
  });

  it('une transition permise reste valide', () => {
    expect(validateStatusTransition('RENTED' as any, 'AVAILABLE' as any, 'TENANT' as any, true).valid).toBe(true);
  });
});

describe('A7 : immeuble dans un immeuble', () => {
  it('refuse un immeuble comme sous-bien d’un immeuble', async () => {
    findUniqueMock.mockResolvedValue({
      propertyType: 'IMMEUBLE',
      ownershipType: 'TENANT',
      tenantId: TENANT_ID,
      ownerUserId: null,
      isPublished: false,
      mandates: []
    });
    const promesse = createProperty(
      TENANT_ID,
      null,
      { propertyType: 'IMMEUBLE', ownershipType: 'TENANT', title: 'Tour B', containerParentId: PROPERTY_ID } as any,
      'u1'
    );
    await expect(promesse).rejects.toBeInstanceOf(BadRequestError);
    await expect(promesse).rejects.toThrow('Un immeuble ne peut pas contenir un autre immeuble.');
    expect(transactionMock).not.toHaveBeenCalled();
  });
});
