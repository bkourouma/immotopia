/**
 * Suppression d'un bien : un pret encore du (ACTIF ou EN DEFAUT) refuse la
 * suppression (409), car le pret disparaitrait en cascade avec le bien et la
 * dette avec lui (valeur nette, spec 023 FR-005). Sans pret du, la suppression
 * suit son cours. Prisma est simule : le comptage applique le filtre de statut
 * recu, donc un filtre trop etroit laisse passer le pret, comme en base.
 */

interface LoanCountArgs {
  where: { tenantId: string; propertyId: string; status: string | { in: string[] } };
}

/** Statuts des prets que porte le bien simule. */
let loanStatuses: string[] = [];
const propertyLoanCount = jest.fn(async ({ where: { status } }: LoanCountArgs) => {
  const accepted = typeof status === 'string' ? [status] : status.in;
  return loanStatuses.filter(loanStatus => accepted.includes(loanStatus)).length;
});
const txDelete = jest.fn(async () => undefined);
const txClient = {
  property: {
    findUnique: jest.fn(async () => ({ containerParentId: null, syndicateLots: [], siteLot: null })),
    delete: txDelete
  }
};

jest.mock('../../src/utils/database', () => ({
  prisma: {
    property: {
      findUnique: jest.fn(async () => ({
        id: 'bien-1',
        tenantId: 'tenant-A',
        ownerId: null,
        ownershipType: 'TENANT',
        internalReference: 'REF-1',
        title: 'Villa',
        mandates: [],
        syndicateLots: [],
        siteLot: null
      }))
    },
    crmDealProperty: { count: jest.fn(async () => 0) },
    // Blocages de suppression (BUG-2026-09-30-084) : aucun pour ce bien.
    rentalLease: { findMany: jest.fn(async () => []) },
    rentalInstallment: { count: jest.fn(async () => 0) },
    propertyMandate: { count: jest.fn(async () => 0) },
    propertyOwnershipShare: { count: jest.fn(async () => 0) },
    maintenanceTicket: { count: jest.fn(async () => 0) },
    saleMandate: { count: jest.fn(async () => 0) },
    saleAgreement: { count: jest.fn(async () => 0) },
    propertyVisit: { count: jest.fn(async () => 0) },
    propertyDocument: { count: jest.fn(async () => 0) },
    propertyLoan: { count: (args: LoanCountArgs) => propertyLoanCount(args) },
    membership: { findFirst: jest.fn(async () => null) },
    $transaction: (callback: (tx: any) => any) => callback(txClient)
  }
}));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn() }));
jest.mock('../../src/services/lot-registry-service', () => ({
  syncLotActivationsTx: jest.fn().mockResolvedValue(undefined)
}));
jest.mock('../../src/services/property-template-service', () => ({
  validatePropertyData: jest.fn(),
  getTemplateByType: jest.fn(),
  getAllTemplates: jest.fn()
}));
jest.mock('../../src/services/own-assets-barrier-service', () => ({
  assertThirdPartyAllowedForTenant: jest.fn(),
  isThirdPartyOwnershipInput: jest.fn().mockReturnValue(false),
  isThirdPartyOwnerUserId: jest.fn().mockResolvedValue(false)
}));
jest.mock('../../src/services/personal-space/free-tier', () => ({
  getAssetCapacityLimit: jest.fn(),
  lockTenantAssets: jest.fn(),
  assertFreeTierCapacityTx: jest.fn()
}));

import { deleteProperty } from '../../src/services/property-service';
import { ConflictError } from '../../src/middleware/error-middleware';
import { runWithLanguage } from '../../src/i18n';

const REFUSAL = {
  fr: 'Ce bien porte un prêt actif ou en défaut : soldez-le ou supprimez-le avant de supprimer le bien.',
  en: 'This property carries a loan that is active or in default: close or delete the loan before deleting the property.',
  ar: 'هذا العقار يحمل قرضًا نشطًا أو متعثّرًا: قم بتسديده أو حذفه قبل حذف العقار.'
};

beforeEach(() => {
  jest.clearAllMocks();
  loanStatuses = [];
});

describe('deleteProperty — pret encore du', () => {
  it.each(['ACTIVE', 'DEFAULTED'])(
    'refuse (409) quand le seul pret du bien est %s, sans rien supprimer',
    async status => {
      loanStatuses = [status];
      const refusal = deleteProperty('bien-1', 'tenant-A', 'user-1');
      await expect(refusal).rejects.toBeInstanceOf(ConflictError);
      await expect(refusal).rejects.toMatchObject({ statusCode: 409, message: REFUSAL.fr });
      expect(propertyLoanCount).toHaveBeenCalledWith({
        where: expect.objectContaining({ tenantId: 'tenant-A', propertyId: 'bien-1' })
      });
      expect(txDelete).not.toHaveBeenCalled();
    }
  );

  it.each(['en', 'ar'] as const)('traduit le refus (%s)', async language => {
    loanStatuses = ['DEFAULTED'];
    await expect(runWithLanguage(language, () => deleteProperty('bien-1', 'tenant-A', 'user-1'))).rejects.toMatchObject(
      { message: REFUSAL[language] }
    );
  });

  it.each([[[]], [['CLOSED']]])('supprime quand aucun pret du ne porte sur le bien (%j)', async statuses => {
    loanStatuses = statuses;
    await deleteProperty('bien-1', 'tenant-A', 'user-1');
    expect(txDelete).toHaveBeenCalledWith({ where: { id: 'bien-1' } });
  });
});
