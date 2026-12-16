/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * COM-04 : l'e-mail d'activation de bail honore la personnalisation de l'agence,
 * sans perdre le lien de définition du mot de passe d'un compte neuf.
 */
import './../helpers/app-shims';

const tx = { rentalLease: { create: jest.fn() } };
const sendEmail = jest.fn(async (..._a: any[]) => ({ sent: true }));
const getOrCreate = jest.fn();
const getConfig = jest.fn();

jest.mock('../../src/utils/database', () => ({
  prisma: {
    $transaction: async (cb: (t: any) => any) => cb(tx),
    property: {
      findFirst: jest.fn(async () => ({
        id: 'bien-1',
        tenantId: 'tenant-1',
        status: 'RENTED',
        transactionModes: ['RENTAL']
      }))
    },
    rentalLease: { findFirst: jest.fn(async () => null) },
    tenantClient: {
      findFirst: jest.fn(async () => ({ id: 'c', userId: 'u' })),
      findUnique: jest.fn(async () => ({ details: {}, user: { email: 'loc@example.com', fullName: 'Awa' } }))
    },
    crmContact: { findMany: jest.fn(async () => []) },
    crmDeal: { findFirst: jest.fn() }
  }
}));
jest.mock('../../src/lib/lease-lifecycle/period-overlap', () => ({ assertNoLeaseOverlapTx: jest.fn() }));
jest.mock('../../src/services/tenant-service', () => ({
  getOrCreateTenantClientFromContact: (...a: any[]) => getOrCreate(...a),
  getTenantById: jest.fn(async () => ({ id: 'tenant-1', name: 'Agence Test' }))
}));
jest.mock('../../src/services/email-service', () => ({
  emailService: { sendAccountCreationEmail: jest.fn(), sendEmail: (...a: any[]) => sendEmail(...a) },
  renderTemplateOverrides: jest.requireActual('../../src/services/email-service').renderTemplateOverrides
}));
jest.mock('../../src/services/email-notification-config-service', () => ({
  getEmailNotificationConfig: (...a: any[]) => getConfig(...a)
}));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn(), recordAuditEvent: jest.fn() }));
jest.mock('../../src/services/property-status-service', () => ({
  updatePropertyStatus: jest.fn(),
  validateStatusTransition: () => ({ valid: true })
}));
jest.mock('../../src/services/lot-registry-service', () => ({ syncLotActivationsTx: jest.fn() }));
jest.mock('../../src/services/whatsapp-notification-send-service', () => ({
  sendWhatsappNotification: jest.fn(async () => true)
}));
jest.mock('../../src/services/whatsapp-contact-resolve', () => ({
  getCrmContactIdForWhatsApp: jest.fn(async () => null)
}));

import { createLease } from '../../src/services/rental-lease-service';

function run(isNewUser: boolean) {
  getOrCreate.mockResolvedValue({
    tenantClient: { id: 'client-loc' },
    isNewUser,
    passwordResetToken: isNewUser ? 'RESET-TOKEN' : undefined,
    user: { id: 'u-loc', email: 'loc@example.com', fullName: 'Awa' }
  });
  return createLease(
    'tenant-1',
    {
      propertyId: 'bien-1',
      leaseNumber: 'BAIL-2026-0001',
      startDate: new Date('2026-10-01'),
      dueDayOfMonth: 1,
      rentAmount: 900000,
      primaryRenterContactId: 'contact-1'
    } as any,
    'actor'
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  tx.rentalLease.create.mockResolvedValue({
    id: 'lease-1',
    lease_number: 'BAIL-2026-0001',
    property: { address: 'Rue 1' }
  });
  getConfig.mockResolvedValue({
    enabled: true,
    subjectOverride: 'Bail {{leaseLabel}}',
    bodyHtmlOverride: '<p>Bonjour {{contactName}}</p>'
  });
});

describe('COM-04 : e-mail d’activation de bail personnalisé', () => {
  it('compte neuf : le corps personnalisé garde le lien de définition du mot de passe', async () => {
    await run(true);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const mail = sendEmail.mock.calls[0][0] as any;
    expect(mail.subject).toBe('Bail BAIL-2026-0001');
    expect(mail.html).toContain('Bonjour Awa');
    expect(mail.html).toContain('/reset-password?token=RESET-TOKEN');
  });

  it('compte existant : pas de lien de mot de passe', async () => {
    await run(false);
    const mail = sendEmail.mock.calls[0][0] as any;
    expect(mail.html).toContain('Bonjour Awa');
    expect(mail.html).not.toContain('reset-password');
  });
});
