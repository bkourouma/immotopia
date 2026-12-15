/**
 * Alertes de fin de bail (spec 053, lot 1, contracts.md §6 et §9) :
 * paliers H13 une seule fois par palier, terme et destinataire ; avis au locataire
 * et au propriétaire selon leurs consentements (H12) ; alerte hebdomadaire d'échu ;
 * date limite de congé ; récapitulatif hebdomadaire ; remplacement de l'alerte à
 * 30 jours des agences traitées par la tâche (H20).
 *
 * Mock à la frontière : `utils/database`, marques anti-doublon (mémoire),
 * `notifyLeaseManagers`, services de configuration, d'e-mail et de WhatsApp. Le
 * routage de canaux et les gabarits sont réels.
 */
import type { LeaseEndingCandidate } from '../../src/lib/lease-endings/lease-facts';

type Row = Record<string, any>;

const T = 'tenant-a';

// --------------------------------------------------------------------------
// Mocks
// --------------------------------------------------------------------------
const clients: Row[] = [];
const contacts: Row[] = [];
const users: Row[] = [];
const shares: Row[] = [];
const rentalLeaseFindMany = jest.fn();

jest.mock('../../src/utils/database', () => ({
  prisma: {
    tenant: {
      findFirst: jest.fn(async () => ({ name: 'Agence Koumassi' })),
      findUnique: jest.fn(async () => ({ name: 'Agence Koumassi' }))
    },
    tenantClient: {
      findMany: jest.fn(async (args: Row) => clients.filter(c => (args.where.id.in as string[]).includes(c.id))),
      findFirst: jest.fn(async () => null)
    },
    crmContact: {
      findMany: jest.fn(async (args: Row) => contacts.filter(c => (args.where.id.in as string[]).includes(c.id)))
    },
    property: { findMany: jest.fn(async () => []) },
    propertyOwnershipShare: { findMany: jest.fn(async () => shares) },
    user: {
      findMany: jest.fn(async (args: Row) => users.filter(u => (args.where.id.in as string[]).includes(u.id)))
    },
    rentalLease: { findMany: (...a: any[]) => rentalLeaseFindMany(...a) }
  }
}));

const markerStore = new Set<string>();
jest.mock('../../src/lib/notification-markers', () => ({
  ...jest.requireActual('../../src/lib/notification-markers'),
  alreadyMarkedEntityIds: jest.fn(async (_t: string, kind: string, _e: string, ids: string[]) => {
    return new Set(ids.filter(id => markerStore.has(`${kind}|${id}`)));
  }),
  markNotified: jest.fn(async (_t: string, kind: string, _e: string, id: string) => {
    markerStore.add(`${kind}|${id}`);
  })
}));

let mockSettings: Row;
jest.mock('../../src/lib/lease-endings/settings', () => ({
  ...jest.requireActual('../../src/lib/lease-endings/settings'),
  getLeaseEndingSettings: jest.fn(async () => ({ settings: mockSettings, isDefault: true, updatedAt: null }))
}));

const loadCandidates = jest.fn();
jest.mock('../../src/lib/lease-endings/lease-facts', () => ({
  ...jest.requireActual('../../src/lib/lease-endings/lease-facts'),
  loadLeaseEndingCandidates: (...a: any[]) => loadCandidates(...a)
}));

const notifyLeaseManagers = jest.fn();
const managerIdsByLease: Record<string, string[]> = {};
jest.mock('../../src/lib/lease-endings/manager-notify', () => ({
  ...jest.requireActual('../../src/lib/lease-endings/manager-notify'),
  notifyLeaseManagers: (...a: any[]) => notifyLeaseManagers(...a),
  resolveLeaseManagerRecipients: jest.fn(async (_t: string, leaseId: string) =>
    (managerIdsByLease[leaseId] ?? []).map(userId => ({ userId }))
  )
}));

const emailEnabled: Record<string, boolean> = {};
jest.mock('../../src/services/email-notification-config-service', () => ({
  getEmailNotificationConfig: jest.fn(async (_t: string, key: string) => ({
    enabled: emailEnabled[key] ?? true,
    subjectOverride: null,
    bodyHtmlOverride: null
  }))
}));
const whatsappEnabled: Record<string, boolean> = {};
jest.mock('../../src/services/whatsapp-notification-config-service', () => ({
  getWhatsappNotificationConfig: jest.fn(async (_t: string, key: string) => ({
    enabled: whatsappEnabled[key] ?? false
  }))
}));
const sendEmail = jest.fn();
jest.mock('../../src/services/email-service', () => ({
  emailService: { sendEmail: (...a: any[]) => sendEmail(...a) }
}));
const sendWhatsappNotification = jest.fn();
jest.mock('../../src/services/whatsapp-notification-send-service', () => ({
  sendWhatsappNotification: (...a: any[]) => sendWhatsappNotification(...a)
}));

let mockEnforcement = 'warn';
jest.mock('../../src/lib/subscription/enforcement', () => ({
  getSubscriptionEnforcement: () => mockEnforcement
}));
const getEntitlements = jest.fn();
jest.mock('../../src/services/subscription-v2-service', () => ({
  getEntitlements: (...a: any[]) => getEntitlements(...a)
}));
const evaluateFeatureAccess = jest.fn();
jest.mock('../../src/lib/subscription/feature-access', () => ({
  evaluateFeatureAccess: (...a: any[]) => evaluateFeatureAccess(...a)
}));

import { buildLeaseEndingCandidate, EMPTY_EXTRAS } from '../../src/lib/lease-endings/lease-facts';
import { cloneDefaultSettings } from '../../src/lib/lease-endings/settings';
import {
  isTenantHandledByLeaseEndingsJob,
  sendLeaseEndingAlerts
} from '../../src/lib/lease-endings/alerts/send-lease-ending-alerts';
import { sendWeeklyDigest } from '../../src/lib/lease-endings/alerts/weekly-digest';
import { currentThreshold, isoWeekKey, isoWeekday } from '../../src/lib/lease-endings/alerts/alert-texts';
import { alertExpiringLeases } from '../../src/lib/patrimoine/notifications';
import { MARKER_KIND } from '../../src/lib/notification-markers';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const MONDAY = day('2026-12-14');

function makeCandidate(
  over: Row = {},
  extras: Partial<typeof EMPTY_EXTRAS> = {},
  today: Date = MONDAY
): LeaseEndingCandidate {
  const raw: Row = {
    id: 'lease-1',
    lease_number: 'BAIL-001',
    status: 'ACTIVE',
    lease_type: 'HABITATION',
    renewal_mode: 'TACIT',
    start_date: day('2026-01-01'),
    end_date: day('2027-01-28'),
    duration_months: 12,
    renewal_term_months: null,
    landlord_notice_months: 3,
    tenant_notice_months: 3,
    termination_clause: false,
    operation_start_date: null,
    currency: 'XOF',
    closed_at: null,
    archived_at: null,
    keys_returned_at: null,
    owner_instruction: null,
    owner_instruction_end_date: null,
    owner_instruction_at: null,
    owner_instruction_note: null,
    auto_renewal_blocked_reason: null,
    property: { id: 'prop-1', title: 'Villa Cocody', internalReference: 'REF-1', address: null },
    primaryRenter: { id: 'renter-1', user: { fullName: 'Moussa Traoré' } },
    ownerClient: { id: 'owner-client', user: { fullName: 'Awa Koné' } },
    managementTerms: { agentUserId: 'u1', agent: { id: 'u1', fullName: 'Gestionnaire Un' } },
    ...over
  };
  return buildLeaseEndingCandidate(raw as any, { ...EMPTY_EXTRAS, ...extras }, mockSettings as any, today);
}

function setCandidates(list: LeaseEndingCandidate[]) {
  loadCandidates.mockResolvedValue({ candidates: list, settings: mockSettings, today: MONDAY });
}

const OWNER_CONTACT = {
  id: 'c-owner',
  email: 'owner@example.com',
  firstName: 'Awa',
  lastName: 'Koné',
  consentEmail: true,
  consentWhatsapp: null,
  whatsappNumber: null,
  phonePrimary: null,
  preferredContactChannel: null
};
const RENTER_CONTACT = {
  id: 'c-renter',
  email: 'locataire@example.com',
  firstName: 'Moussa',
  lastName: 'Traoré',
  consentEmail: true,
  consentWhatsapp: null,
  whatsappNumber: null,
  phonePrimary: null,
  preferredContactChannel: null
};

function seedContacts(owner: Row | null = OWNER_CONTACT, renter: Row | null = RENTER_CONTACT) {
  clients.length = 0;
  contacts.length = 0;
  clients.push(
    { id: 'owner-client', details: { crmContactId: 'c-owner' } },
    { id: 'renter-1', details: { crmContactId: 'c-renter' } }
  );
  if (owner) contacts.push(owner);
  if (renter) contacts.push(renter);
}

const markerKeys = () => [...markerStore];
const hasMarker = (kind: string, id: string) => markerStore.has(`${kind}|${id}`);
const emailsFor = (key: string) => sendEmail.mock.calls.map(c => c[0]).filter(a => a.journal?.key === key);

beforeEach(() => {
  jest.clearAllMocks();
  markerStore.clear();
  mockSettings = cloneDefaultSettings();
  mockEnforcement = 'warn';
  for (const k of Object.keys(emailEnabled)) delete emailEnabled[k];
  for (const k of Object.keys(whatsappEnabled)) delete whatsappEnabled[k];
  for (const k of Object.keys(managerIdsByLease)) delete managerIdsByLease[k];
  users.length = 0;
  shares.length = 0;
  seedContacts();
  notifyLeaseManagers.mockResolvedValue({ recipients: 1, notified: 1 });
  sendEmail.mockResolvedValue(undefined);
  sendWhatsappNotification.mockResolvedValue(true);
  setCandidates([]);
});

// --------------------------------------------------------------------------
describe('calculs purs', () => {
  it('palier courant : la plus petite valeur supérieure ou égale aux jours restants', () => {
    const paliers = [120, 90, 60, 30, 7, 0];
    expect(currentThreshold(paliers, 45)).toBe(60);
    expect(currentThreshold(paliers, 30)).toBe(30);
    expect(currentThreshold(paliers, 31)).toBe(60);
    expect(currentThreshold(paliers, 0)).toBe(0);
    expect(currentThreshold(paliers, 121)).toBeNull();
    expect(currentThreshold(paliers, -1)).toBeNull();
  });

  it('semaine ISO et jour ISO', () => {
    expect(isoWeekKey(day('2026-12-14'))).toBe('2026-S51');
    expect(isoWeekKey(day('2026-12-20'))).toBe('2026-S51');
    expect(isoWeekKey(day('2026-12-21'))).toBe('2026-S52');
    expect(isoWeekKey(day('2027-01-01'))).toBe('2026-S53');
    expect(isoWeekday(day('2026-12-14'))).toBe(1);
    expect(isoWeekday(day('2026-12-20'))).toBe(7);
  });
});

// --------------------------------------------------------------------------
describe('sendLeaseEndingAlerts : paliers (H13)', () => {
  it('un bail à 45 jours ne déclenche que le palier 60, une seule fois par destinataire', async () => {
    setCandidates([makeCandidate()]);

    const first = await sendLeaseEndingAlerts({ tenantId: T, today: MONDAY });

    expect(first.count).toBe(3); // gestionnaire + propriétaire + locataire
    expect(notifyLeaseManagers).toHaveBeenCalledTimes(1);
    expect(emailsFor('LEASE_ENDING_SOON')).toHaveLength(1);
    expect(emailsFor('LEASE_ENDING_TENANT_NOTICE')).toHaveLength(1);
    const keys = markerKeys().filter(k => k.startsWith(MARKER_KIND.leaseEndingThreshold));
    expect(keys.sort()).toEqual(
      ['MANAGER', 'OWNER', 'TENANT']
        .map(d => `${MARKER_KIND.leaseEndingThreshold}|lease-1::2027-01-28::60::${d}`)
        .sort()
    );

    const second = await sendLeaseEndingAlerts({ tenantId: T, today: MONDAY });
    expect(second.count).toBe(0);
    expect(notifyLeaseManagers).toHaveBeenCalledTimes(1);

    // Le lendemain, même palier : rien.
    const next = await sendLeaseEndingAlerts({ tenantId: T, today: day('2026-12-15') });
    expect(next.count).toBe(0);
  });

  it('le palier suivant (30 jours) déclenche de nouvelles alertes', async () => {
    setCandidates([makeCandidate()]);
    await sendLeaseEndingAlerts({ tenantId: T, today: MONDAY });
    jest.clearAllMocks();
    notifyLeaseManagers.mockResolvedValue({ recipients: 1, notified: 1 });

    const today = day('2026-12-29');
    setCandidates([makeCandidate({}, {}, today)]);
    const r = await sendLeaseEndingAlerts({ tenantId: T, today });

    expect(r.count).toBe(3);
    expect(hasMarker(MARKER_KIND.leaseEndingThreshold, 'lease-1::2027-01-28::30::MANAGER')).toBe(true);
  });

  it('un bail reconduit change de terme : nouvelles marques, nouvelles alertes', async () => {
    for (const d of ['MANAGER', 'OWNER', 'TENANT']) {
      markerStore.add(`${MARKER_KIND.leaseEndingThreshold}|lease-1::2026-01-28::60::${d}`);
    }
    setCandidates([makeCandidate()]); // terme 2027-01-28, palier 60

    const r = await sendLeaseEndingAlerts({ tenantId: T, today: MONDAY });

    expect(r.count).toBe(3);
    expect(hasMarker(MARKER_KIND.leaseEndingThreshold, 'lease-1::2027-01-28::60::OWNER')).toBe(true);
  });

  it('le gestionnaire sans notification écrite n’est pas marqué (réessai au prochain passage)', async () => {
    notifyLeaseManagers.mockResolvedValue({ recipients: 0, notified: 0 });
    setCandidates([makeCandidate()]);

    await sendLeaseEndingAlerts({ tenantId: T, today: MONDAY });

    expect(hasMarker(MARKER_KIND.leaseEndingThreshold, 'lease-1::2027-01-28::60::MANAGER')).toBe(false);
  });

  it('une erreur sur un bail ne bloque pas les autres', async () => {
    notifyLeaseManagers.mockRejectedValueOnce(new Error('boom'));
    setCandidates([makeCandidate(), makeCandidate({ id: 'lease-2', lease_number: 'BAIL-002' })]);

    const r = await sendLeaseEndingAlerts({ tenantId: T, today: MONDAY });

    expect(r.count).toBeGreaterThanOrEqual(3);
    expect(hasMarker(MARKER_KIND.leaseEndingThreshold, 'lease-2::2027-01-28::60::MANAGER')).toBe(true);
  });

  it('alertOwner=false et alertTenant=false : seul le gestionnaire est alerté', async () => {
    mockSettings.alertOwner = false;
    mockSettings.alertTenant = false;
    setCandidates([makeCandidate()]);

    const r = await sendLeaseEndingAlerts({ tenantId: T, today: MONDAY });

    expect(r.count).toBe(1);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(sendWhatsappNotification).not.toHaveBeenCalled();
  });

  it('dossier de contentieux ouvert : pas d’alerte de terme', async () => {
    setCandidates([makeCandidate({}, { openLegalCaseId: 'case-1' })]);
    const r = await sendLeaseEndingAlerts({ tenantId: T, today: MONDAY });
    expect(r.count).toBe(0);
  });
});

// --------------------------------------------------------------------------
describe('locataire (H12)', () => {
  it('sans consentement : rien ne part et aucune marque n’est posée', async () => {
    seedContacts(OWNER_CONTACT, { ...RENTER_CONTACT, consentEmail: false });
    setCandidates([makeCandidate()]);

    await sendLeaseEndingAlerts({ tenantId: T, today: MONDAY });

    expect(emailsFor('LEASE_ENDING_TENANT_NOTICE')).toHaveLength(0);
    expect(hasMarker(MARKER_KIND.leaseEndingThreshold, 'lease-1::2027-01-28::60::TENANT')).toBe(false);
    // Le propriétaire et le gestionnaire sont servis.
    expect(hasMarker(MARKER_KIND.leaseEndingThreshold, 'lease-1::2027-01-28::60::OWNER')).toBe(true);
  });

  it('sans contact CRM : rien ne part et aucune marque n’est posée', async () => {
    clients.length = 0;
    clients.push({ id: 'owner-client', details: { crmContactId: 'c-owner' } }, { id: 'renter-1', details: {} });
    setCandidates([makeCandidate()]);

    await sendLeaseEndingAlerts({ tenantId: T, today: MONDAY });

    expect(emailsFor('LEASE_ENDING_TENANT_NOTICE')).toHaveLength(0);
    expect(hasMarker(MARKER_KIND.leaseEndingThreshold, 'lease-1::2027-01-28::60::TENANT')).toBe(false);
  });

  it('consentement e-mail : e-mail LEASE_ENDING_TENANT_NOTICE avec les six variables', async () => {
    setCandidates([makeCandidate()]);

    await sendLeaseEndingAlerts({ tenantId: T, today: MONDAY });

    const [mail] = emailsFor('LEASE_ENDING_TENANT_NOTICE');
    expect(mail.to).toBe('locataire@example.com');
    expect(mail.subject).toContain('BAIL-001 — REF-1');
    const html = mail.html as string;
    expect(html).not.toContain('{{');
    for (const value of [
      'Moussa Traoré', // tenantName
      'BAIL-001 — REF-1', // leaseLabel
      'Villa Cocody', // propertyTitle
      '28/01/2027', // endDate
      'reconduit tacitement le 29/01/2027', // nextStep (reconduction prévue)
      'Agence Koumassi' // agencyName
    ]) {
      expect(html).toContain(value);
    }
  });

  it('WhatsApp : seulement si la clé LEASE_ENDING_SOON est activée par l’agence', async () => {
    seedContacts(OWNER_CONTACT, {
      ...RENTER_CONTACT,
      consentEmail: false,
      consentWhatsapp: true,
      whatsappNumber: '+2250700000000'
    });
    setCandidates([makeCandidate()]);

    await sendLeaseEndingAlerts({ tenantId: T, today: MONDAY });
    expect(sendWhatsappNotification).not.toHaveBeenCalled();
    expect(hasMarker(MARKER_KIND.leaseEndingThreshold, 'lease-1::2027-01-28::60::TENANT')).toBe(false);

    whatsappEnabled.LEASE_ENDING_SOON = true;
    await sendLeaseEndingAlerts({ tenantId: T, today: MONDAY });

    expect(sendWhatsappNotification).toHaveBeenCalledTimes(1);
    const arg = sendWhatsappNotification.mock.calls[0][0];
    expect(arg).toMatchObject({ notificationKey: 'LEASE_ENDING_SOON', contactId: 'c-renter' });
    expect(Object.keys(arg.variables).sort()).toEqual(
      ['agencyName', 'endDate', 'leaseLabel', 'nextStep', 'propertyTitle', 'tenantName'].sort()
    );
    expect(hasMarker(MARKER_KIND.leaseEndingThreshold, 'lease-1::2027-01-28::60::TENANT')).toBe(true);
  });

  it('bail à décision attendue : le texte demande une démarche avant la date limite', async () => {
    setCandidates([makeCandidate({ renewal_mode: 'EXPRESS_AGREEMENT' })]);
    await sendLeaseEndingAlerts({ tenantId: T, today: MONDAY });
    const html = emailsFor('LEASE_ENDING_TENANT_NOTICE')[0].html as string;
    expect(html).toContain('Une démarche est attendue avant le 28/10/2026');
  });
});

// --------------------------------------------------------------------------
describe('propriétaire', () => {
  it('e-mail LEASE_ENDING_SOON : toutes les variables sont fournies, aucune ligne vide', async () => {
    setCandidates([makeCandidate()]);

    await sendLeaseEndingAlerts({ tenantId: T, today: MONDAY });

    const [mail] = emailsFor('LEASE_ENDING_SOON');
    expect(mail.to).toBe('owner@example.com');
    const html = mail.html as string;
    expect(html).not.toContain('{{');
    for (const value of [
      'Awa Koné',
      'BAIL-001 — REF-1',
      '28/01/2027',
      'Villa Cocody',
      'Moussa Traoré',
      'Le bail sera reconduit tacitement le 29/01/2027.',
      'Agence Koumassi'
    ]) {
      expect(html).toContain(value);
    }
  });

  it('WhatsApp OWNER_LEASE_ENDING_SOON : huit variables non vides', async () => {
    seedContacts(
      { ...OWNER_CONTACT, consentEmail: false, consentWhatsapp: true, whatsappNumber: '+2250711111111' },
      RENTER_CONTACT
    );
    whatsappEnabled.OWNER_LEASE_ENDING_SOON = true;
    setCandidates([makeCandidate({ renewal_mode: null })]);

    await sendLeaseEndingAlerts({ tenantId: T, today: MONDAY });

    const call = sendWhatsappNotification.mock.calls
      .map(c => c[0])
      .find(a => a.notificationKey === 'OWNER_LEASE_ENDING_SOON');
    expect(call).toBeDefined();
    const vars = call.variables as Record<string, string>;
    expect(Object.keys(vars).sort()).toEqual(
      [
        'agencyName',
        'contactName',
        'leaseEndDate',
        'leaseLabel',
        'nextStep',
        'ownerName',
        'propertyTitle',
        'tenantName'
      ].sort()
    );
    for (const value of Object.values(vars)) expect(value.trim()).not.toBe('');
    expect(vars.nextStep).toContain('Une décision est attendue avant le 28/10/2026');
  });

  it('sans propriétaire consentant : aucune marque OWNER', async () => {
    seedContacts({ ...OWNER_CONTACT, consentEmail: false }, RENTER_CONTACT);
    setCandidates([makeCandidate()]);
    await sendLeaseEndingAlerts({ tenantId: T, today: MONDAY });
    expect(emailsFor('LEASE_ENDING_SOON')).toHaveLength(0);
    expect(hasMarker(MARKER_KIND.leaseEndingThreshold, 'lease-1::2027-01-28::60::OWNER')).toBe(false);
  });
});

// --------------------------------------------------------------------------
describe('bail échu et date limite de congé', () => {
  const overdue = () => makeCandidate({ end_date: day('2026-12-01') });

  it('alerte hebdomadaire : une seule fois par semaine ISO, au gestionnaire, sans palier', async () => {
    setCandidates([overdue()]);

    const first = await sendLeaseEndingAlerts({ tenantId: T, today: MONDAY });
    expect(first.count).toBe(1);
    expect(hasMarker(MARKER_KIND.leaseEndingOverdueWeekly, 'lease-1::2026-12-01::2026-S51')).toBe(true);
    expect(markerKeys().some(k => k.startsWith(MARKER_KIND.leaseEndingThreshold))).toBe(false);
    expect(sendEmail).not.toHaveBeenCalled();

    expect((await sendLeaseEndingAlerts({ tenantId: T, today: MONDAY })).count).toBe(0);
    expect((await sendLeaseEndingAlerts({ tenantId: T, today: day('2026-12-18') })).count).toBe(0);
    expect((await sendLeaseEndingAlerts({ tenantId: T, today: day('2026-12-21') })).count).toBe(1);
    expect(notifyLeaseManagers).toHaveBeenCalledTimes(2);
  });

  it('weeklyOverdueAlert=false : aucune alerte hebdomadaire', async () => {
    mockSettings.weeklyOverdueAlert = false;
    setCandidates([overdue()]);
    expect((await sendLeaseEndingAlerts({ tenantId: T, today: MONDAY })).count).toBe(0);
  });

  describe('date limite de congé', () => {
    // Terme 2027-03-20, préavis 3 mois : date limite 2026-12-20, soit 6 jours.
    const open = (over: Row = {}, extras: Partial<typeof EMPTY_EXTRAS> = {}) =>
      makeCandidate({ end_date: day('2027-03-20'), renewal_mode: null, ...over }, extras);

    beforeEach(() => {
      mockSettings.alertDaysBefore = [7]; // pas de palier à 96 jours
      users.push({ id: 'u1', email: 'gest@example.com', fullName: 'Gestionnaire Un', preferredLanguage: 'fr' });
      managerIdsByLease['lease-1'] = ['u1'];
    });

    it('notification interne ET e-mail au gestionnaire, une seule fois par terme', async () => {
      setCandidates([open()]);

      const first = await sendLeaseEndingAlerts({ tenantId: T, today: MONDAY });

      expect(first.count).toBe(2);
      expect(notifyLeaseManagers.mock.calls[0][0].title).toContain('Date limite de congé');
      const [mail] = emailsFor('LEASE_NOTICE_DEADLINE_ALERT');
      expect(mail.to).toBe('gest@example.com');
      expect(mail.html).toContain('20/12/2026');
      expect(mail.html).not.toContain('{{');
      expect(hasMarker(MARKER_KIND.leaseNoticeDeadline, 'lease-1::2027-03-20::NOTICE')).toBe(true);

      expect((await sendLeaseEndingAlerts({ tenantId: T, today: MONDAY })).count).toBe(0);
      expect((await sendLeaseEndingAlerts({ tenantId: T, today: day('2026-12-15') })).count).toBe(0);
    });

    it('hors de la fenêtre : rien', async () => {
      mockSettings.noticeDeadlineAlertDays = 3;
      setCandidates([open()]);
      expect((await sendLeaseEndingAlerts({ tenantId: T, today: MONDAY })).count).toBe(0);
    });

    it('option 0 : le jour même seulement', async () => {
      mockSettings.noticeDeadlineAlertDays = 0;
      setCandidates([open()]);
      expect((await sendLeaseEndingAlerts({ tenantId: T, today: MONDAY })).count).toBe(0);
      const sameDay = day('2026-12-20');
      setCandidates([makeCandidate({ end_date: day('2027-03-20'), renewal_mode: null }, {}, sameDay)]);
      expect((await sendLeaseEndingAlerts({ tenantId: T, today: sameDay })).count).toBe(2);
    });

    it('congé déjà en cours : pas d’alerte', async () => {
      setCandidates([open({}, { openNotice: { id: 'n1', effectiveDate: day('2027-03-20') } })]);
      expect((await sendLeaseEndingAlerts({ tenantId: T, today: MONDAY })).count).toBe(0);
    });
  });
});

// --------------------------------------------------------------------------
describe('sendWeeklyDigest', () => {
  const WEDNESDAY = day('2026-12-16');

  beforeEach(() => {
    users.push(
      { id: 'u1', email: 'gest@example.com', fullName: 'Gestionnaire Un', preferredLanguage: 'fr' },
      { id: 'admin-1', email: 'admin@example.com', fullName: 'Admin', preferredLanguage: 'fr' }
    );
    managerIdsByLease['lease-1'] = ['u1'];
    managerIdsByLease['lease-2'] = ['admin-1'];
  });

  const pendingLeases = () => [
    makeCandidate({ end_date: day('2027-01-10'), renewal_mode: null }, {}, WEDNESDAY),
    makeCandidate(
      {
        id: 'lease-2',
        lease_number: 'BAIL-002',
        end_date: day('2026-12-01'),
        managementTerms: null,
        property: { id: 'prop-2', title: '<b>Studio</b>', internalReference: 'REF-2', address: null }
      },
      {},
      WEDNESDAY
    )
  ];

  it('envoyé seulement le jour réglé (mercredi oui, lundi non)', async () => {
    mockSettings.weeklyDigestWeekday = 3;
    setCandidates(pendingLeases());

    expect((await sendWeeklyDigest({ tenantId: T, today: MONDAY })).count).toBe(0);
    expect(sendEmail).not.toHaveBeenCalled();
    expect((await sendWeeklyDigest({ tenantId: T, today: WEDNESDAY })).count).toBe(2);
  });

  it('weekday=1 : envoyé le lundi, un e-mail par gestionnaire, HTML échappé', async () => {
    mockSettings.weeklyDigestWeekday = 1;
    setCandidates(pendingLeases());

    const r = await sendWeeklyDigest({ tenantId: T, today: MONDAY });

    expect(r.count).toBe(2);
    const mails = emailsFor('LEASE_ENDING_WEEKLY_DIGEST');
    expect(mails.map(m => m.to).sort()).toEqual(['admin@example.com', 'gest@example.com']);
    const adminMail = mails.find(m => m.to === 'admin@example.com');
    expect(adminMail.html).toContain('&lt;b&gt;Studio&lt;/b&gt;');
    expect(adminMail.html).not.toContain('<b>Studio');
    expect(hasMarker(MARKER_KIND.leaseEndingDigest, `${T}::u1::2026-S51`)).toBe(true);
  });

  it('une seule fois par semaine et par gestionnaire', async () => {
    mockSettings.weeklyDigestWeekday = 1;
    setCandidates(pendingLeases());
    await sendWeeklyDigest({ tenantId: T, today: MONDAY });
    sendEmail.mockClear();

    expect((await sendWeeklyDigest({ tenantId: T, today: MONDAY })).count).toBe(0);
    expect(sendEmail).not.toHaveBeenCalled();
    // La semaine suivante, les marques ne valent plus.
    expect((await sendWeeklyDigest({ tenantId: T, today: day('2026-12-21') })).count).toBe(2);
  });

  it('liste plafonnée à 10 lignes puis « et n autre(s) »', async () => {
    mockSettings.weeklyDigestWeekday = 1;
    setCandidates(
      Array.from({ length: 12 }, (_, i) => {
        managerIdsByLease[`lease-x${i}`] = ['u1'];
        return makeCandidate({
          id: `lease-x${i}`,
          lease_number: `BAIL-X${i}`,
          end_date: day('2027-01-10'),
          renewal_mode: null
        });
      })
    );

    await sendWeeklyDigest({ tenantId: T, today: MONDAY });

    const [mail] = emailsFor('LEASE_ENDING_WEEKLY_DIGEST');
    expect(mail.html).toContain('et 2 autre(s)');
    expect(mail.html).toContain('<strong>12</strong>');
  });

  it('rien si la liste est vide, ou si le récapitulatif est désactivé', async () => {
    mockSettings.weeklyDigestWeekday = 1;
    setCandidates([makeCandidate({ renewal_mode: 'TACIT' }, {}, MONDAY)]); // reconduction prévue : pas de décision
    expect((await sendWeeklyDigest({ tenantId: T, today: MONDAY })).count).toBe(0);

    mockSettings.weeklyDigestEnabled = false;
    setCandidates(pendingLeases());
    expect((await sendWeeklyDigest({ tenantId: T, today: MONDAY })).count).toBe(0);
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

// --------------------------------------------------------------------------
describe('alertExpiringLeases : remplacée pour les agences traitées (H20, correction 4)', () => {
  const NOW = new Date('2026-09-28T00:00:00.000Z');
  const legacyLease = () => ({
    id: 'lease-1',
    lease_number: 'BAIL-001',
    end_date: new Date('2026-10-15T00:00:00.000Z'),
    property_id: 'prop-1',
    owner_client_id: 'owner-client',
    property: { internalReference: 'REF-1', ownerUserId: null, title: 'Villa Cocody' },
    primaryRenter: { user: { fullName: 'Moussa Traoré' } }
  });

  beforeEach(() => {
    rentalLeaseFindMany.mockResolvedValue([legacyLease()]);
  });

  it('mode warn : agence traitée, aucun envoi', async () => {
    mockEnforcement = 'warn';
    const report = await alertExpiringLeases(T, { now: NOW });
    expect(report.skippedHandledByLeaseEndings).toBe(true);
    expect(report.sent).toBe(0);
    expect(rentalLeaseFindMany).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('enforce avec RENTAL ouvert : agence traitée, aucun envoi', async () => {
    mockEnforcement = 'enforce';
    getEntitlements.mockResolvedValue({});
    evaluateFeatureAccess.mockReturnValue({ allowed: true });
    expect(await isTenantHandledByLeaseEndingsJob(T)).toBe(true);
    const report = await alertExpiringLeases(T, { now: NOW });
    expect(report.skippedHandledByLeaseEndings).toBe(true);
    expect(rentalLeaseFindMany).not.toHaveBeenCalled();
  });

  it('enforce sans RENTAL : l’ancienne alerte continue, avec tenantName, propertyTitle et nextStep', async () => {
    mockEnforcement = 'enforce';
    getEntitlements.mockResolvedValue({});
    evaluateFeatureAccess.mockReturnValue({ allowed: false });
    expect(await isTenantHandledByLeaseEndingsJob(T)).toBe(false);

    const report = await alertExpiringLeases(T, { now: NOW });

    expect(report.sent).toBe(1);
    expect(report.skippedHandledByLeaseEndings).toBeUndefined();
    const html = sendEmail.mock.calls[0][0].html as string;
    expect(html).not.toContain('{{');
    expect(html).toContain('Moussa Traoré');
    expect(html).toContain('Villa Cocody');
    expect(html).toContain('contactez l’agence pour préparer la suite');
    // Le select du bail ne ramène jamais l'objet User complet.
    const select = rentalLeaseFindMany.mock.calls[0][0].select;
    expect(select.primaryRenter.select.user.select).toEqual({ fullName: true });
  });
});
