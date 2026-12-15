/**
 * `lib/lease-endings/exit/deposit-refund-alerts.ts` (spec 053, critère 7) : alerte du délai de
 * restitution du dépôt de garantie. Dépendances simulées, aucune base.
 */

const exitFindMany = jest.fn();
const leaseFindFirst = jest.fn();
const depositFindFirst = jest.fn();
const userFindFirst = jest.fn();
const userFindMany = jest.fn();
const roleFindUnique = jest.fn();
const userRoleFindMany = jest.fn();
const tenantFindUnique = jest.fn();
const termsFindFirst = jest.fn();
const getSettings = jest.fn();
const getEmailConfig = jest.fn();
const sendEmail = jest.fn();
const notifyMock = jest.fn();
const alreadyMarked = jest.fn();
const markNotifiedMock = jest.fn();
const loggerWarn = jest.fn();
const loggerError = jest.fn();

jest.mock('../../src/utils/database', () => ({
  prisma: {
    leaseExit: { findMany: (...a: unknown[]) => exitFindMany(...a) },
    rentalLease: { findFirst: (...a: unknown[]) => leaseFindFirst(...a) },
    leaseManagementTerms: { findFirst: (...a: unknown[]) => termsFindFirst(...a) },
    rentalSecurityDeposit: { findFirst: (...a: unknown[]) => depositFindFirst(...a) },
    user: {
      findFirst: (...a: unknown[]) => userFindFirst(...a),
      findMany: (...a: unknown[]) => userFindMany(...a)
    },
    role: { findUnique: (...a: unknown[]) => roleFindUnique(...a) },
    userRole: { findMany: (...a: unknown[]) => userRoleFindMany(...a) },
    tenant: { findUnique: (...a: unknown[]) => tenantFindUnique(...a) }
  }
}));
jest.mock('../../src/utils/logger', () => ({
  logger: {
    info: jest.fn(),
    debug: jest.fn(),
    warn: (...a: unknown[]) => loggerWarn(...a),
    error: (...a: unknown[]) => loggerError(...a)
  }
}));
jest.mock('../../src/config/env', () => ({ env: { FRONTEND_URL: 'https://app.example.test/' } }));
jest.mock('../../src/lib/lease-endings/settings', () => ({
  getLeaseEndingSettings: (...a: unknown[]) => getSettings(...a)
}));
jest.mock('../../src/services/email-notification-config-service', () => ({
  getEmailNotificationConfig: (...a: unknown[]) => getEmailConfig(...a)
}));
jest.mock('../../src/services/email-service', () => ({
  emailService: { sendEmail: (...a: unknown[]) => sendEmail(...a) }
}));
jest.mock('../../src/services/rental-deposit-service', () => ({
  computeDepositBalance: (d: { collected_amount: number; refunded_amount: number; forfeited_amount: number }) =>
    d.collected_amount - d.refunded_amount - d.forfeited_amount
}));
jest.mock('../../src/lib/notifications', () => ({ notify: (...a: unknown[]) => notifyMock(...a) }));
jest.mock('../../src/lib/notification-markers', () => ({
  MARKER_KIND: { depositRefundDue: 'LEASE_DEPOSIT_REFUND_DUE_SENT' },
  alreadyMarkedEntityIds: (...a: unknown[]) => alreadyMarked(...a),
  markNotified: (...a: unknown[]) => markNotifiedMock(...a)
}));
jest.mock('../../src/lib/patrimoine/notification-channels', () => ({
  escapeHtml: (v: string) => String(v).replace(/</g, '&lt;'),
  applyTemplate: (tpl: string, vars: Record<string, string>) => tpl.replace(/\{\{(\w+)\}\}/g, (_m, k) => vars[k] ?? '')
}));

import { alertDepositRefundDeadlines } from '../../src/lib/lease-endings/exit/deposit-refund-alerts';

const TENANT = 'tenant-1';
const TODAY = new Date('2026-12-15T00:00:00.000Z');

function day(offset: number): Date {
  return new Date(TODAY.getTime() + offset * 86_400_000);
}

function exitRow(id: string, offset: number) {
  return { id, leaseId: `lease-${id}`, depositRefundDeadline: day(offset) };
}

function whereOf(mock: jest.Mock) {
  return mock.mock.calls[0]![0].where;
}

beforeEach(() => {
  jest.clearAllMocks();
  getSettings.mockResolvedValue({ settings: { depositRefundAlertDays: 7 } });
  getEmailConfig.mockResolvedValue({ enabled: true, subjectOverride: null, bodyHtmlOverride: null });
  tenantFindUnique.mockResolvedValue({ name: 'Agence Test', contactEmail: null });
  exitFindMany.mockResolvedValue([exitRow('e1', 7)]);
  termsFindFirst.mockResolvedValue(null);
  alreadyMarked.mockResolvedValue(new Set());
  leaseFindFirst.mockImplementation(async ({ where }: { where: { id: string } }) => ({
    id: where.id,
    lease_number: 'BAIL-001',
    created_by_user_id: 'manager-1',
    property: { title: 'Villa Cocody' }
  }));
  depositFindFirst.mockResolvedValue({
    collected_amount: 300000,
    refunded_amount: 0,
    forfeited_amount: 0,
    currency: 'FCFA'
  });
  userFindFirst.mockResolvedValue({
    id: 'manager-1',
    email: 'gest@agence.test',
    fullName: 'Awa Gestionnaire',
    preferredLanguage: 'fr'
  });
  notifyMock.mockResolvedValue({ notifications: [{ id: 'n1', recipientLabel: 'x', status: 'SENT' }] });
  sendEmail.mockResolvedValue({ sent: true });
  roleFindUnique.mockResolvedValue({ id: 'role-admin' });
  userRoleFindMany.mockResolvedValue([{ userId: 'admin-1' }]);
  userFindMany.mockResolvedValue([
    { id: 'admin-1', email: 'admin@agence.test', fullName: 'Admin', preferredLanguage: 'fr' }
  ]);
});

describe('alertDepositRefundDeadlines', () => {
  it('alerte à J-7 (application et e-mail) et pose la marque', async () => {
    const result = await alertDepositRefundDeadlines({ tenantId: TENANT, today: TODAY });
    expect(result).toEqual({ count: 1 });
    expect(notifyMock).toHaveBeenCalledTimes(1);
    const input = notifyMock.mock.calls[0]![0];
    expect(input).toMatchObject({
      tenantId: TENANT,
      key: 'LEASE_DEPOSIT_REFUND_DUE',
      channels: ['IN_APP'],
      recipients: [{ userId: 'manager-1' }],
      link: `/tenant/${TENANT}/rental/leases/lease-e1?onglet=exit`
    });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const mail = sendEmail.mock.calls[0]![0];
    expect(mail.to).toBe('gest@agence.test');
    expect(mail.subject).toContain('BAIL-001');
    expect(mail.html).toContain('https://app.example.test/tenant/tenant-1/rental/leases/lease-e1?onglet=exit');
    expect(mail.html).toContain('il reste 7 jour(s).');
    expect(markNotifiedMock).toHaveBeenCalledWith(
      TENANT,
      'LEASE_DEPOSIT_REFUND_DUE_SENT',
      'LEASE_EXIT',
      `e1::${day(7).toISOString().slice(0, 10)}`,
      expect.any(Object)
    );
  });

  it("n'alerte pas à J-8 : la requête borne l'échéance à today + 7 jours", async () => {
    exitFindMany.mockImplementation(async ({ where }: { where: { depositRefundDeadline: { lte: Date } } }) =>
      [exitRow('e8', 8)].filter(e => e.depositRefundDeadline <= where.depositRefundDeadline.lte)
    );
    const result = await alertDepositRefundDeadlines({ tenantId: TENANT, today: TODAY });
    expect(result).toEqual({ count: 0 });
    expect(notifyMock).not.toHaveBeenCalled();
    expect(whereOf(exitFindMany).depositRefundDeadline.lte).toEqual(day(7));
  });

  it('alerte le jour même', async () => {
    exitFindMany.mockResolvedValue([exitRow('e0', 0)]);
    const result = await alertDepositRefundDeadlines({ tenantId: TENANT, today: TODAY });
    expect(result).toEqual({ count: 1 });
    expect(notifyMock.mock.calls[0]![0].body).toContain("aujourd'hui");
  });

  it('une marque déjà posée : rien ne part', async () => {
    alreadyMarked.mockResolvedValue(new Set([`e1::${day(7).toISOString().slice(0, 10)}`]));
    const result = await alertDepositRefundDeadlines({ tenantId: TENANT, today: TODAY });
    expect(result).toEqual({ count: 0 });
    expect(notifyMock).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(markNotifiedMock).not.toHaveBeenCalled();
    expect(alreadyMarked).toHaveBeenCalledWith(TENANT, 'LEASE_DEPOSIT_REFUND_DUE_SENT', 'LEASE_EXIT', [
      `e1::${day(7).toISOString().slice(0, 10)}`
    ]);
  });

  it('dépôt soldé : aucune alerte', async () => {
    depositFindFirst.mockResolvedValue({
      collected_amount: 300000,
      refunded_amount: 250000,
      forfeited_amount: 50000,
      currency: 'FCFA'
    });
    expect(await alertDepositRefundDeadlines({ tenantId: TENANT, today: TODAY })).toEqual({ count: 0 });
    expect(notifyMock).not.toHaveBeenCalled();
    expect(markNotifiedMock).not.toHaveBeenCalled();
  });

  it('dépôt absent : aucune alerte', async () => {
    depositFindFirst.mockResolvedValue(null);
    expect(await alertDepositRefundDeadlines({ tenantId: TENANT, today: TODAY })).toEqual({ count: 0 });
    expect(notifyMock).not.toHaveBeenCalled();
    expect(depositFindFirst.mock.calls[0]![0].where).toEqual({ tenant_id: TENANT, lease_id: 'lease-e1' });
  });

  it('exclut les sorties annulées par le statut de la requête', async () => {
    await alertDepositRefundDeadlines({ tenantId: TENANT, today: TODAY });
    const where = whereOf(exitFindMany);
    expect(where.status.in.sort()).toEqual(['COMPLETED', 'OPEN']);
    expect(where.depositRefundDeadline.not).toBeNull();
  });

  it('échéance dépassée : alertée une fois, message « dépassée », jamais « il reste 0 »', async () => {
    exitFindMany.mockResolvedValue([exitRow('eo', -5)]);
    expect(await alertDepositRefundDeadlines({ tenantId: TENANT, today: TODAY })).toEqual({ count: 1 });
    expect(notifyMock.mock.calls[0]![0].body).toContain('dépassée');
    const html = sendEmail.mock.calls[0]![0].html as string;
    expect(html).toContain('est dépassée depuis 5 jour(s)');
    expect(html).not.toContain('il reste');
    expect(markNotifiedMock).toHaveBeenCalledTimes(1);
  });

  describe('phrase du gabarit e-mail (deadlineSentence)', () => {
    async function htmlFor(offset: number): Promise<string> {
      exitFindMany.mockResolvedValue([exitRow('es', offset)]);
      await alertDepositRefundDeadlines({ tenantId: TENANT, today: TODAY });
      return sendEmail.mock.calls[0]![0].html as string;
    }

    it('échéance future : « il reste N jour(s) »', async () => {
      const html = await htmlFor(4);
      expect(html).toContain('Sa date limite de restitution approche : il reste 4 jour(s).');
      expect(html).not.toContain('{{');
    });

    it('jour même : « est aujourd’hui »', async () => {
      const html = await htmlFor(0);
      expect(html).toContain("Sa date limite de restitution est aujourd'hui.");
      expect(html).not.toContain('il reste');
    });

    it('dépassée de 3 jours : « est dépassée depuis 3 jour(s) », jamais « il reste 0 »', async () => {
      const html = await htmlFor(-3);
      expect(html).toContain('La date limite de restitution est dépassée depuis 3 jour(s).');
      expect(html).not.toMatch(/il reste\s*(<strong>)?0/);
    });

    it('la variable daysRemaining reste fournie aux gabarits personnalisés', async () => {
      getEmailConfig.mockResolvedValue({
        enabled: true,
        subjectOverride: null,
        bodyHtmlOverride: 'reste {{daysRemaining}} / {{deadlineSentence}}'
      });
      expect(await htmlFor(-3)).toBe('reste 0 / La date limite de restitution est dépassée depuis 3 jour(s).');
    });
  });

  it("respecte le réglage depositRefundAlertDays de l'agence", async () => {
    getSettings.mockResolvedValue({ settings: { depositRefundAlertDays: 3 } });
    await alertDepositRefundDeadlines({ tenantId: TENANT, today: TODAY });
    expect(whereOf(exitFindMany).depositRefundDeadline.lte).toEqual(day(3));
  });

  it("e-mail désactivé par l'agence : alerte applicative seule, marque posée", async () => {
    getEmailConfig.mockResolvedValue({ enabled: false, subjectOverride: null, bodyHtmlOverride: null });
    expect(await alertDepositRefundDeadlines({ tenantId: TENANT, today: TODAY })).toEqual({ count: 1 });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(notifyMock).toHaveBeenCalledTimes(1);
  });

  it("gestionnaire introuvable ou inactif : repli sur les administrateurs de l'agence", async () => {
    userFindFirst.mockResolvedValue(null);
    expect(await alertDepositRefundDeadlines({ tenantId: TENANT, today: TODAY })).toEqual({ count: 1 });
    expect(notifyMock.mock.calls[0]![0].recipients).toEqual([{ userId: 'admin-1' }]);
    expect(sendEmail.mock.calls[0]![0].to).toBe('admin@agence.test');
    expect(userFindMany.mock.calls[0]![0].select).toEqual({
      id: true,
      email: true,
      fullName: true,
      preferredLanguage: true
    });
  });

  it('le gestionnaire désigné du module « Gestionnaires et commissions » passe avant le créateur du bail', async () => {
    termsFindFirst.mockResolvedValue({ agentUserId: 'agent-9' });
    userFindFirst.mockImplementation(async ({ where }: { where: { id: string } }) => ({
      id: where.id,
      email: `${where.id}@agence.test`,
      fullName: 'Agent',
      preferredLanguage: 'fr'
    }));
    expect(await alertDepositRefundDeadlines({ tenantId: TENANT, today: TODAY })).toEqual({ count: 1 });
    expect(notifyMock.mock.calls[0]![0].recipients).toEqual([{ userId: 'agent-9' }]);
    expect(sendEmail.mock.calls[0]![0].to).toBe('agent-9@agence.test');
    expect(whereOf(termsFindFirst)).toEqual({ tenantId: TENANT, leaseId: 'lease-e1' });
  });

  it("envoi en échec pour tous les canaux : la marque n'est pas posée, la passe continue", async () => {
    exitFindMany.mockResolvedValue([exitRow('e1', 2), exitRow('e2', 3)]);
    notifyMock
      .mockResolvedValueOnce({ notifications: [{ id: 'n1', recipientLabel: 'x', status: 'FAILED' }] })
      .mockResolvedValueOnce({ notifications: [{ id: 'n2', recipientLabel: 'x', status: 'SENT' }] });
    sendEmail.mockRejectedValueOnce(new Error('smtp down')).mockResolvedValueOnce({ sent: true });
    const result = await alertDepositRefundDeadlines({ tenantId: TENANT, today: TODAY });
    expect(result).toEqual({ count: 1 });
    expect(markNotifiedMock).toHaveBeenCalledTimes(1);
    expect(markNotifiedMock.mock.calls[0]![3]).toContain('e2::');
    expect(loggerWarn).toHaveBeenCalled();
  });

  it("un destinataire en échec n'empêche pas les autres", async () => {
    userFindFirst.mockResolvedValue(null);
    userFindMany.mockResolvedValue([
      { id: 'a1', email: 'a1@agence.test', fullName: 'A1', preferredLanguage: 'fr' },
      { id: 'a2', email: 'a2@agence.test', fullName: 'A2', preferredLanguage: 'fr' }
    ]);
    userRoleFindMany.mockResolvedValue([{ userId: 'a1' }, { userId: 'a2' }]);
    notifyMock.mockRejectedValueOnce(new Error('boom'));
    sendEmail.mockRejectedValueOnce(new Error('smtp'));
    const result = await alertDepositRefundDeadlines({ tenantId: TENANT, today: TODAY });
    expect(result).toEqual({ count: 1 });
    expect(notifyMock).toHaveBeenCalledTimes(2);
    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(markNotifiedMock).toHaveBeenCalledTimes(1);
  });

  it('une sortie en erreur est journalisée et la suivante continue', async () => {
    exitFindMany.mockResolvedValue([exitRow('e1', 1), exitRow('e2', 2)]);
    depositFindFirst.mockRejectedValueOnce(new Error('db')).mockResolvedValueOnce({
      collected_amount: 100,
      refunded_amount: 0,
      forfeited_amount: 0,
      currency: 'FCFA'
    });
    expect(await alertDepositRefundDeadlines({ tenantId: TENANT, today: TODAY })).toEqual({ count: 1 });
    expect(loggerError).toHaveBeenCalled();
  });

  it("isolation : chaque requête est filtrée par tenantId et le User n'est lu que par select", async () => {
    await alertDepositRefundDeadlines({ tenantId: TENANT, today: TODAY });
    expect(whereOf(exitFindMany).tenantId).toBe(TENANT);
    expect(whereOf(leaseFindFirst)).toMatchObject({ tenant_id: TENANT });
    expect(whereOf(depositFindFirst).tenant_id).toBe(TENANT);
    expect(whereOf(userFindFirst).memberships.some.tenantId).toBe(TENANT);
    expect(userFindFirst.mock.calls[0]![0].select).toBeDefined();
    expect(userFindFirst.mock.calls[0]![0].include).toBeUndefined();
    expect(getSettings).toHaveBeenCalledWith(TENANT);
    expect(notifyMock.mock.calls[0]![0].tenantId).toBe(TENANT);
  });
});
