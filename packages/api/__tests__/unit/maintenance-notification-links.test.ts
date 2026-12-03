/**
 * BUG-2026-11-30-007 (partie API) : le lien journalisé d'une notification de
 * ticket de maintenance (celui de la cloche) est le chemin interne direct ;
 * l'e-mail garde l'URL de connexion `/login?redirect=…`.
 *
 * Prisma, le service d'e-mail et les configurations de notification sont remplacés.
 */
const mockPrisma: Record<string, any> = {
  maintenanceTicket: { findFirst: jest.fn() },
  tenant: { findUnique: jest.fn() },
  role: { findUnique: jest.fn() },
  userRole: { findMany: jest.fn() },
  user: { findMany: jest.fn(), findFirst: jest.fn() },
  membership: { findMany: jest.fn() },
  tenantClient: { findUnique: jest.fn() }
};

const mockEmailService = {
  sendMaintenanceTicketCreatedToAgency: jest.fn(),
  sendMaintenanceTicketCreatedToTenant: jest.fn(),
  sendMaintenanceTicketCreatedToOwner: jest.fn(),
  sendMaintenanceTicketStatusChangedToTenant: jest.fn(),
  sendMaintenanceTicketStatusChangedToOwner: jest.fn()
};

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/config/env', () => ({
  env: { FRONTEND_URL: 'https://app.example.test', CLIENT_URL: 'https://client.example.test' }
}));
jest.mock('../../src/services/email-service', () => ({ emailService: mockEmailService }));
jest.mock('../../src/services/email-notification-config-service', () => ({
  getEmailNotificationConfig: jest.fn(async (_tenantId: string, key: string) => ({
    enabled: !key.endsWith('_OWNER'),
    subjectOverride: null,
    bodyHtmlOverride: null
  }))
}));
jest.mock('../../src/services/whatsapp-notification-config-service', () => ({
  getWhatsappNotificationConfig: jest.fn(async () => ({ enabled: false }))
}));

import {
  sendStatusChangeNotification,
  sendTicketCreatedNotification
} from '../../src/services/maintenance-notification-service';

const TENANT = 'tenant-a';
const TICKET = 'ticket-1';
const BASE = 'https://app.example.test';

const ticketRow = {
  id: TICKET,
  title: 'Fuite',
  created_at: new Date('2026-11-30T10:00:00Z'),
  updated_at: new Date('2026-11-30T11:00:00Z'),
  created_by_contact_id: null,
  property: { id: 'p1', internalReference: 'REF-1', address: '1 rue X', title: 'Villa', owner: null },
  tenantContact: { id: 'c1', firstName: 'Awa', lastName: 'Koné', email: 'awa@example.test' },
  createdByUser: null,
  lease: null
};

beforeEach(() => {
  jest.clearAllMocks();
  mockPrisma.maintenanceTicket.findFirst.mockResolvedValue(ticketRow);
  mockPrisma.tenant.findUnique.mockResolvedValue({ name: 'Agence A' });
  mockPrisma.role.findUnique.mockResolvedValue({ id: 'role-admin' });
  mockPrisma.userRole.findMany.mockResolvedValue([{ userId: 'u1' }]);
  mockPrisma.user.findMany.mockResolvedValue([{ id: 'u1', email: 'admin@example.test', fullName: 'Admin' }]);
  Object.values(mockEmailService).forEach(fn => fn.mockResolvedValue(undefined));
});

describe('liens des notifications de ticket de maintenance', () => {
  it('ticket créé, agence : e-mail avec lien de connexion, journal avec chemin interne', async () => {
    await sendTicketCreatedNotification(TENANT, TICKET);

    const path = `/tenant/${TENANT}/admin/maintenance/tickets/${TICKET}`;
    expect(mockEmailService.sendMaintenanceTicketCreatedToAgency).toHaveBeenCalledTimes(1);
    const args = mockEmailService.sendMaintenanceTicketCreatedToAgency.mock.calls[0];
    expect(args[5]).toBe(`${BASE}/login?redirect=${encodeURIComponent(path)}`);
    expect(args[5]).toContain('%2Ftenant%2Ftenant-a%2Fadmin%2Fmaintenance%2Ftickets%2Fticket-1');
    expect(args[6].journal.link).toBe(path);
  });

  it('ticket créé, accusé locataire : e-mail avec lien de connexion, journal avec /tenant/maintenance', async () => {
    await sendTicketCreatedNotification(TENANT, TICKET);

    expect(mockEmailService.sendMaintenanceTicketCreatedToTenant).toHaveBeenCalledTimes(1);
    const args = mockEmailService.sendMaintenanceTicketCreatedToTenant.mock.calls[0];
    expect(args[5]).toBe(`${BASE}/login?redirect=%2Ftenant%2Fmaintenance`);
    expect(args[6].journal.link).toBe('/tenant/maintenance');
  });

  it('changement de statut, locataire : e-mail avec lien de connexion, journal avec /tenant/maintenance', async () => {
    await sendStatusChangeNotification(TENANT, TICKET, 'DECLARED' as any, 'IN_PROGRESS' as any);

    expect(mockEmailService.sendMaintenanceTicketStatusChangedToTenant).toHaveBeenCalledTimes(1);
    const args = mockEmailService.sendMaintenanceTicketStatusChangedToTenant.mock.calls[0];
    expect(args[5]).toBe(`${BASE}/login?redirect=%2Ftenant%2Fmaintenance`);
    expect(args[6].journal.link).toBe('/tenant/maintenance');
  });
});
