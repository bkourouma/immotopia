/**
 * Briefing de l'assistant : le retard d'un jour s'écrit au singulier et le moyen
 * de paiement d'une déclaration sort en libellé, jamais en code (MOBILE_MONEY).
 */
const DAY = 86_400_000;

jest.mock('../../src/utils/database', () => ({
  prisma: new Proxy(
    {},
    {
      get: (_target, model: string) => ({
        findMany: async () => {
          if (model === 'rentalInstallment') {
            return [
              {
                id: 'echeance-1',
                due_date: new Date(Date.now() - DAY - 60_000),
                amount_rent: 1000,
                amount_service: 0,
                amount_other_fees: 0,
                penalty_amount: 0,
                amount_paid: 0,
                lease: null
              }
            ];
          }
          if (model === 'rentalPaymentDeclaration') {
            return [
              {
                id: 'declaration-1',
                amount: 500,
                payment_date: new Date(),
                payment_method: 'MOBILE_MONEY',
                lease: null
              }
            ];
          }
          return [];
        }
      })
    }
  )
}));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/services/permission-service', () => ({
  getUserPermissions: jest.fn(async () => ['RENTAL_INSTALLMENTS_VIEW', 'RENTAL_PAYMENTS_VIEW'])
}));
jest.mock('../../src/services/subscription-v2-service', () => ({
  getEntitlements: jest.fn(async () => ({ enforcement: 'off' }))
}));

import { runWithAssistantLanguage } from '../../src/i18n';
import { getAssistantBriefing } from '../../src/services/dashboard-service';

const descriptions = async (language: 'fr' | 'en') =>
  Object.fromEntries(
    (await runWithAssistantLanguage(language, () => getAssistantBriefing('tenant-A', 'u1'))).map(item => [
      item.id,
      item.description
    ])
  );

it('écrit « 1 j de retard » et le libellé du moyen de paiement', async () => {
  expect(await descriptions('fr')).toEqual({
    'installment:echeance-1': '1 j de retard',
    'declaration:declaration-1': 'Mobile Money'
  });
  expect((await descriptions('en'))['installment:echeance-1']).toBe('1 day overdue');
});
