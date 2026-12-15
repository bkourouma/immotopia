/**
 * Spec 053, contracts.md §6 : rappel d'échéance de procédure par e-mail en plus de l'alerte
 * dans l'application (`LEGAL_CASE_DEADLINE_REMINDER`). Dépendances simulées, aucune base.
 */
const prismaMock = {
  legalCase: { findMany: jest.fn() },
  legalCaseHearing: { updateMany: jest.fn() },
  user: { findMany: jest.fn() },
  role: { findUnique: jest.fn() },
  userRole: { findMany: jest.fn() },
  tenant: { findUnique: jest.fn() }
};
const notify = jest.fn();
const markNotified = jest.fn();
const alreadyMarkedEntityIds = jest.fn();
const hasPermission = jest.fn();
const getEmailConfig = jest.fn();
const sendEmail = jest.fn();
const loggerWarn = jest.fn();

jest.mock('../../src/utils/database', () => ({ prisma: prismaMock }));
jest.mock('../../src/config/env', () => ({ env: { FRONTEND_URL: 'https://app.example.test/' } }));
jest.mock('../../src/services/permission-service', () => ({
  hasPermission: (...a: unknown[]) => hasPermission(...a)
}));
jest.mock('../../src/services/email-service', () => ({
  emailService: { sendEmail: (...a: unknown[]) => sendEmail(...a) }
}));
jest.mock('../../src/services/email-notification-config-service', () => ({
  getEmailNotificationConfig: (...a: unknown[]) => getEmailConfig(...a)
}));
jest.mock('../../src/lib/patrimoine/notification-channels', () => ({
  escapeHtml: (v: string) => String(v).replace(/</g, '&lt;'),
  applyTemplate: (tpl: string, vars: Record<string, string>) => tpl.replace(/\{\{(\w+)\}\}/g, (_m, k) => vars[k] ?? '')
}));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), debug: jest.fn(), error: jest.fn(), warn: (...a: unknown[]) => loggerWarn(...a) }
}));
jest.mock('../../src/lib/notifications/notify', () => ({ notify: (...a: unknown[]) => notify(...a) }));
jest.mock('../../src/lib/notification-markers', () => ({
  MARKER_KIND: { legalDeadline: 'LEGAL_CASE_DEADLINE_REMINDER_SENT' },
  markNotified: (...a: unknown[]) => markNotified(...a),
  alreadyMarkedEntityIds: (...a: unknown[]) => alreadyMarkedEntityIds(...a)
}));

import { remindLegalDeadlines } from '../../src/lib/lease-endings/legal/legal-reminders';

const TENANT = 'tenant-1';
const TODAY = new Date('2026-12-14T00:00:00.000Z');
const manager = {
  id: 'manager-1',
  email: 'gest@agence.test',
  fullName: 'Awa Gestionnaire',
  preferredLanguage: 'fr'
};

function legalCase(over: Record<string, unknown> = {}) {
  return {
    id: 'case-1',
    reference: 'CTX-2026-0001',
    track: 'HABITATION',
    procedureVersion: 'CI-2026-12-14',
    lease: { lease_number: 'B-001', created_by_user_id: 'manager-1', property: { title: 'Villa Cocody' } },
    steps: [],
    hearings: [],
    ...over
  };
}
const step = (code: string, due: string) => ({ id: 'step-1', code, dueDate: new Date(`${due}T00:00:00.000Z`) });

beforeEach(() => {
  jest.resetAllMocks();
  prismaMock.user.findMany.mockResolvedValue([manager]);
  prismaMock.tenant.findUnique.mockResolvedValue({ name: 'Agence Test' });
  prismaMock.legalCaseHearing.updateMany.mockResolvedValue({ count: 1 });
  alreadyMarkedEntityIds.mockResolvedValue(new Set());
  notify.mockResolvedValue({ notifications: [{ id: 'n1', recipientLabel: 'x', status: 'SENT' }] });
  hasPermission.mockResolvedValue(true);
  getEmailConfig.mockResolvedValue({ enabled: true, subjectOverride: null, bodyHtmlOverride: null });
  sendEmail.mockResolvedValue({ sent: true });
});

describe('rappel d’échéance de procédure : e-mail', () => {
  it('envoie l’e-mail avec le gabarit de la clé et les bonnes variables', async () => {
    prismaMock.legalCase.findMany.mockResolvedValue([legalCase({ steps: [step('FORMAL_NOTICE', '2026-12-16')] })]);
    expect(await remindLegalDeadlines({ tenantId: TENANT, today: TODAY })).toEqual({ count: 1 });

    expect(getEmailConfig).toHaveBeenCalledWith(TENANT, 'LEGAL_CASE_DEADLINE_REMINDER');
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const mail = sendEmail.mock.calls[0]![0];
    expect(mail).toMatchObject({ to: 'gest@agence.test', tenantId: TENANT });
    expect(mail.subject).toBe('Échéance du dossier contentieux - B-001');
    expect(mail.html).toContain('Bonjour Awa Gestionnaire');
    expect(mail.html).toContain('<strong>B-001</strong>');
    expect(mail.html).toContain('Villa Cocody');
    expect(mail.html).toContain("Échéance d'une étape de la procédure");
    expect(mail.html).toContain('2026-12-16');
    expect(mail.html).toContain('Cette échéance est dans 2 jour(s).');
    expect(mail.html).toContain('href="https://app.example.test/tenant/tenant-1/rental/legal-cases/case-1"');
    expect(mail.html).toContain('Agence Test');
    expect(mail.html).not.toContain('{{');
    expect(mail.journal).toMatchObject({
      key: 'LEGAL_CASE_DEADLINE_REMINDER',
      recipient: { email: 'gest@agence.test' },
      relatedEntity: { type: 'LegalCase', id: 'case-1' }
    });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(markNotified).toHaveBeenCalledTimes(1);
  });

  it('libellé selon la nature : étape, délai de grâce, audience ; phrase selon les jours restants', async () => {
    prismaMock.legalCase.findMany.mockResolvedValue([
      legalCase({
        steps: [
          { ...step('GRACE_PERIOD', '2026-12-14'), id: 's-grace' },
          { ...step('FORMAL_NOTICE', '2026-12-10'), id: 's-over' }
        ],
        hearings: [{ id: 'h-1', scheduledAt: new Date('2026-12-17T09:00:00.000Z') }]
      })
    ]);
    expect(await remindLegalDeadlines({ tenantId: TENANT, today: TODAY })).toEqual({ count: 3 });
    const html = sendEmail.mock.calls.map(c => c[0].html as string);
    expect(html[0]).toContain('Fin du délai de grâce');
    expect(html[0]).toContain("Cette échéance est aujourd'hui.");
    expect(html[1]).toContain("Échéance d'une étape de la procédure");
    expect(html[1]).toContain('Cette échéance est dépassée depuis 4 jour(s).');
    expect(html[2]).toContain('Audience');
    expect(html[2]).toContain('Cette échéance est dans 3 jour(s).');
  });

  it("aucune coordonnée d'intervenant ni note interne dans le sujet ni le corps", async () => {
    prismaMock.legalCase.findMany.mockResolvedValue([
      legalCase({
        bailiff: { name: 'Me Kouassi', phone: '+225 07 00 00 00' },
        lawyer: { email: 'avocat@cabinet.test' },
        notes: 'note interne confidentielle',
        steps: [{ ...step('FORMAL_NOTICE', '2026-12-16'), notes: 'note interne confidentielle' }]
      })
    ]);
    await remindLegalDeadlines({ tenantId: TENANT, today: TODAY });
    const select = prismaMock.legalCase.findMany.mock.calls[0][0].select;
    expect(select.bailiff).toBeUndefined();
    expect(select.lawyer).toBeUndefined();
    expect(select.notes).toBeUndefined();
    const mail = sendEmail.mock.calls[0]![0];
    const text = `${mail.subject} ${mail.html} ${mail.journal.body}`;
    expect(text).not.toMatch(/Kouassi|avocat@|\+225|confidentielle|huissier|bailiff|lawyer/i);
    // Aucune adresse dans le contenu (le destinataire n'est que dans « to » et dans le journal).
    expect(text).not.toContain('@');
  });

  it('configuration désactivée : pas d’e-mail, alerte applicative envoyée et marque posée', async () => {
    getEmailConfig.mockResolvedValue({ enabled: false, subjectOverride: null, bodyHtmlOverride: null });
    prismaMock.legalCase.findMany.mockResolvedValue([legalCase({ steps: [step('FORMAL_NOTICE', '2026-12-16')] })]);
    expect(await remindLegalDeadlines({ tenantId: TENANT, today: TODAY })).toEqual({ count: 1 });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(markNotified).toHaveBeenCalledTimes(1);
  });

  it('échec d’envoi : journalisé, alerte applicative envoyée et marque posée', async () => {
    sendEmail.mockRejectedValue(new Error('smtp down'));
    prismaMock.legalCase.findMany.mockResolvedValue([legalCase({ steps: [step('FORMAL_NOTICE', '2026-12-16')] })]);
    expect(await remindLegalDeadlines({ tenantId: TENANT, today: TODAY })).toEqual({ count: 1 });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(markNotified).toHaveBeenCalledTimes(1);
    expect(loggerWarn).toHaveBeenCalled();
  });

  it('configuration illisible : aucun e-mail, la passe continue', async () => {
    getEmailConfig.mockRejectedValue(new Error('db'));
    prismaMock.legalCase.findMany.mockResolvedValue([legalCase({ steps: [step('FORMAL_NOTICE', '2026-12-16')] })]);
    expect(await remindLegalDeadlines({ tenantId: TENANT, today: TODAY })).toEqual({ count: 1 });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(markNotified).toHaveBeenCalledTimes(1);
  });

  it('mêmes destinataires que l’alerte applicative ; un destinataire sans e-mail est ignoré', async () => {
    prismaMock.user.findMany.mockResolvedValue([{ ...manager, email: '' }]);
    prismaMock.legalCase.findMany.mockResolvedValue([legalCase({ steps: [step('FORMAL_NOTICE', '2026-12-16')] })]);
    await remindLegalDeadlines({ tenantId: TENANT, today: TODAY });
    expect(notify.mock.calls[0][0].recipients).toEqual([{ userId: 'manager-1' }]);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('personne n’a le droit : ni alerte ni e-mail ni marque', async () => {
    hasPermission.mockResolvedValue(false);
    prismaMock.legalCase.findMany.mockResolvedValue([legalCase({ steps: [step('FORMAL_NOTICE', '2026-12-16')] })]);
    expect(await remindLegalDeadlines({ tenantId: TENANT, today: TODAY })).toEqual({ count: 0 });
    expect(notify).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(markNotified).not.toHaveBeenCalled();
  });

  it('configuration lue une seule fois par passage', async () => {
    prismaMock.legalCase.findMany.mockResolvedValue([
      legalCase({ id: 'c1', steps: [{ ...step('FORMAL_NOTICE', '2026-12-16'), id: 'a' }] }),
      legalCase({ id: 'c2', steps: [{ ...step('FORMAL_NOTICE', '2026-12-16'), id: 'b' }] })
    ]);
    await remindLegalDeadlines({ tenantId: TENANT, today: TODAY });
    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(getEmailConfig).toHaveBeenCalledTimes(1);
    expect(prismaMock.tenant.findUnique).toHaveBeenCalledTimes(1);
  });
});
