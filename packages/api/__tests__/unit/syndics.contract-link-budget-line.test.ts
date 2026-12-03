/**
 * A2-V1 : `SyndicateContractLink.budgetLineItemId` ne s'ecrit que si la ligne
 * de budget appartient a la copropriete ET a l'agence ; une reference
 * etrangere ou inexistante leve la meme NotFoundError, sans creation.
 */

const prismaMock: any = {
  syndicate: { findFirst: jest.fn() },
  maintenanceContract: { findFirst: jest.fn() },
  budgetLineItem: { findFirst: jest.fn() },
  syndicateContractLink: { create: jest.fn() }
};

jest.mock('../../src/utils/database', () => ({ prisma: prismaMock }));

import { linkMaintenanceContractBySyndicate } from '../../src/lib/syndics/queries';

const TENANT = 'tenant-1';
const SYNDICATE = '11111111-1111-4111-8111-111111111111';
const CONTRACT = '22222222-2222-4222-8222-222222222222';
const LINE = '33333333-3333-4333-8333-333333333333';

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.syndicate.findFirst.mockResolvedValue({ id: SYNDICATE });
  prismaMock.maintenanceContract.findFirst.mockResolvedValue({ id: CONTRACT });
  prismaMock.syndicateContractLink.create.mockResolvedValue({ id: 'link-1' });
});

describe('linkMaintenanceContractBySyndicate : ligne de budget', () => {
  it('ligne d une autre copropriete ou agence : NotFound, aucune creation', async () => {
    // Le filtre copropriete + agence ne retrouve rien.
    prismaMock.budgetLineItem.findFirst.mockResolvedValue(null);
    await expect(
      linkMaintenanceContractBySyndicate(TENANT, SYNDICATE, { maintenanceContractId: CONTRACT, budgetLineItemId: LINE })
    ).rejects.toMatchObject({ status: 404 });
    expect(prismaMock.budgetLineItem.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: LINE, budget: { syndicateId: SYNDICATE, syndicate: { tenantId: TENANT } } }
      })
    );
    expect(prismaMock.syndicateContractLink.create).not.toHaveBeenCalled();
  });

  it('identifiant qui n est pas un UUID : meme NotFound, sans requete', async () => {
    await expect(
      linkMaintenanceContractBySyndicate(TENANT, SYNDICATE, {
        maintenanceContractId: CONTRACT,
        budgetLineItemId: 'pas-un-uuid'
      })
    ).rejects.toMatchObject({ status: 404 });
    expect(prismaMock.syndicateContractLink.create).not.toHaveBeenCalled();
  });

  it('ligne valide : creation appelee avec la ligne', async () => {
    prismaMock.budgetLineItem.findFirst.mockResolvedValue({ id: LINE });
    await linkMaintenanceContractBySyndicate(TENANT, SYNDICATE, {
      maintenanceContractId: CONTRACT,
      budgetLineItemId: LINE
    });
    expect(prismaMock.syndicateContractLink.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ budgetLineItemId: LINE }) })
    );
  });

  it('sans ligne de budget : pas de controle, creation appelee', async () => {
    await linkMaintenanceContractBySyndicate(TENANT, SYNDICATE, { maintenanceContractId: CONTRACT });
    expect(prismaMock.budgetLineItem.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.syndicateContractLink.create).toHaveBeenCalledTimes(1);
  });
});
