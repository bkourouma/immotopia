/* eslint-disable @typescript-eslint/no-explicit-any */
/** Modification d'un contrat de maintenance : memes regles qu'a la creation (chevauchement, champs obligatoires). */
jest.mock('@prisma/client', () => {
  const prisma = {
    maintenanceContract: { findFirst: jest.fn(), update: jest.fn() },
    serviceProvider: { findFirst: jest.fn() }
  };
  return { PrismaClient: jest.fn(() => prisma), __mockPrisma: prisma };
});

import { updateMaintenanceContractByTenant } from '../../src/lib/syndics/queries';

const { __mockPrisma: prisma } = jest.requireMock('@prisma/client') as {
  __mockPrisma: Record<string, Record<string, jest.Mock>>;
};

const existing = {
  id: 'c-1',
  providerId: 'p-1',
  nature: 'Ascenseur',
  startDate: new Date('2026-01-01'),
  endDate: null,
  status: 'ACTIVE'
};
const update = (data: any, check?: () => Promise<void>) =>
  updateMaintenanceContractByTenant('t-1', 's-1', 'c-1', data, check);

beforeEach(() => {
  jest.resetAllMocks();
  prisma.maintenanceContract.findFirst.mockResolvedValueOnce(existing);
  prisma.serviceProvider.findFirst.mockResolvedValue({ id: 'p-1' });
});

it('refuse le chevauchement en excluant le contrat lui-meme', async () => {
  prisma.maintenanceContract.findFirst.mockResolvedValueOnce({ id: 'c-2' });
  await expect(update({ startDate: new Date('2026-02-01') })).rejects.toMatchObject({ statusCode: 409 });
  expect(prisma.maintenanceContract.findFirst.mock.calls[1][0].where.id).toEqual({ not: 'c-1' });
  expect(prisma.maintenanceContract.update).not.toHaveBeenCalled();
});

it('applique les champs obligatoires quand les termes changent', async () => {
  const check = jest.fn().mockRejectedValue(new Error('obligatoire'));
  await expect(update({ status: 'TERMINATED' }, check)).rejects.toThrow('obligatoire');
  expect(prisma.maintenanceContract.update).not.toHaveBeenCalled();
});

it('ne durcit pas une modification sans changement de dates, statut ni perimetre', async () => {
  const check = jest.fn();
  await update({ ...existing, id: undefined, endDate: null, annualAmount: 10 }, check);
  expect(check).not.toHaveBeenCalled();
  expect(prisma.maintenanceContract.findFirst).toHaveBeenCalledTimes(1);
  expect(prisma.maintenanceContract.update).toHaveBeenCalled();
});
