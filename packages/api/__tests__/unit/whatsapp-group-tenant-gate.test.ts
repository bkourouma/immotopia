/**
 * Groupe WhatsApp de la plateforme (A5-01, hypothèse H2) : destination et lien sont globaux,
 * seules les agences de WHATSAPP_GROUP_ALLOWED_TENANT_IDS peuvent s'en servir ; liste vide =
 * coupé pour tous ; aucun lien d'invitation en dur ; `target` n'est jamais renvoyé.
 */
const mockEnv: Record<string, unknown> = {};
jest.mock('../../src/config/env', () => ({ env: mockEnv }));

const writeFile = jest.fn().mockResolvedValue(undefined);
const mkdir = jest.fn().mockResolvedValue(undefined);
const readFile = jest.fn().mockRejectedValue(new Error('absent'));
jest.mock('fs/promises', () => ({
  writeFile: (...a: unknown[]) => writeFile(...a),
  mkdir: (...a: unknown[]) => mkdir(...a),
  readFile: (...a: unknown[]) => readFile(...a)
}));
jest.mock('../../src/utils/project-root', () => ({ getUploadsRoot: () => '/tmp/root/uploads' }));
const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
jest.mock('../../src/utils/logger', () => ({ logger: mockLogger }));

const mockSendText = jest.fn();
const mockSendImage = jest.fn();
jest.mock('../../src/services/providers/whatsapp.provider', () => ({
  configureWhatsAppProvider: () => true,
  getConfiguredWhatsAppProvider: () => 'twilio',
  sendText: (...a: unknown[]) => mockSendText(...a),
  sendImage: (...a: unknown[]) => mockSendImage(...a)
}));

const mockSendNotification = jest.fn();
jest.mock('../../src/services/whatsapp-notification-send-service', () => ({
  sendWhatsappNotification: (...a: unknown[]) => mockSendNotification(...a)
}));
const mockGetConfig = jest.fn();
jest.mock('../../src/services/whatsapp-notification-config-service', () => ({
  getWhatsappNotificationConfig: (...a: unknown[]) => mockGetConfig(...a),
  listWhatsappNotificationConfigs: jest.fn(),
  updateWhatsappNotificationConfig: jest.fn(),
  resetWhatsappNotificationConfig: jest.fn()
}));
jest.mock('../../src/lib/subscription/notification-feature-gate', () => ({ filterNotificationItems: jest.fn() }));

const mockPrisma = {
  whatsappGroupInviteLog: { findUnique: jest.fn(), upsert: jest.fn() },
  crmContact: { findFirst: jest.fn(), findMany: jest.fn() }
};
jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));

import * as fs from 'fs';
import * as path from 'path';
import {
  assertWhatsappGroupAllowedForTenant,
  isWhatsappGroupAllowedForTenant
} from '../../src/services/whatsapp-group-access';
import { sendManualGroupBroadcast } from '../../src/services/whatsapp-group-broadcast-service';
import {
  autoInviteContactToWhatsappGroup,
  sendGroupInviteToContact,
  sendGroupInviteToEligibleContacts,
  sendPropertyPublishedGroupBroadcast
} from '../../src/services/whatsapp-group-automation-service';
import {
  sendGroupBroadcastHandler,
  sendGroupInviteToAllHandler
} from '../../src/controllers/whatsapp-notification-config-controller';

const ALLOWED = 'tenant-ok';
const OTHER = 'tenant-autre';
const INVITE = 'https://chat.whatsapp.com/EXEMPLE-FACTICE';

function configure(overrides: Record<string, unknown> = {}) {
  for (const key of Object.keys(mockEnv)) delete mockEnv[key];
  Object.assign(mockEnv, {
    WHATSAPP_GROUP_ALLOWED_TENANT_IDS: [ALLOWED],
    WHATSAPP_GROUP_BROADCAST_TO: 'group-1',
    WHATSAPP_GROUP_INVITE_LINK: INVITE,
    WHATSAPP_GROUP_AUTO_INVITE_ON_CONTACT_CREATE: true,
    WHATSAPP_GROUP_NOTIFY_ON_PROPERTY_PUBLISH: true,
    WHATSAPP_GROUP_INVITE_APPEND_LINK_MESSAGE: true,
    WHATSAPP_GROUP_PROPERTY_APPEND_LINK_MESSAGE: true,
    PORT: 8001,
    ...overrides
  });
}

const property = (tenantId: string) => ({
  tenantId,
  propertyId: 'p1',
  propertyTitle: 'Villa',
  propertyReference: 'REF'
});

async function runHandler(handler: unknown, tenantId: string, body: Record<string, unknown> = {}) {
  const req = { params: { tenantId }, body, file: undefined };
  const res = { json: jest.fn() };
  const next = jest.fn();
  await (handler as (...a: unknown[]) => unknown)(req, res, next);
  return { res, next };
}

beforeEach(() => {
  jest.resetAllMocks();
  mockSendText.mockResolvedValue({ messageId: 'm-text' });
  mockSendImage.mockResolvedValue({ messageId: 'm-img' });
  mockSendNotification.mockResolvedValue(true);
  mockGetConfig.mockResolvedValue({ enabled: true, bodyOverride: null });
  mockPrisma.whatsappGroupInviteLog.findUnique.mockResolvedValue(null);
  mockPrisma.whatsappGroupInviteLog.upsert.mockResolvedValue({});
  mockPrisma.crmContact.findFirst.mockResolvedValue({
    firstName: 'A',
    lastName: 'B',
    whatsappNumber: null,
    phonePrimary: null
  });
  mockPrisma.crmContact.findMany.mockResolvedValue([]);
  writeFile.mockResolvedValue(undefined);
  mkdir.mockResolvedValue(undefined);
  readFile.mockRejectedValue(new Error('absent'));
  configure();
});

describe('point d entrée whatsapp-group-access', () => {
  it('autorise seulement les agences listées ; liste vide ou absente = coupé pour tous', () => {
    expect(isWhatsappGroupAllowedForTenant(ALLOWED)).toBe(true);
    expect(isWhatsappGroupAllowedForTenant(OTHER)).toBe(false);
    configure({ WHATSAPP_GROUP_ALLOWED_TENANT_IDS: [] });
    expect(isWhatsappGroupAllowedForTenant(ALLOWED)).toBe(false);
    configure({ WHATSAPP_GROUP_ALLOWED_TENANT_IDS: undefined });
    expect(isWhatsappGroupAllowedForTenant(ALLOWED)).toBe(false);
  });

  it('assert lève une 403 typée pour une agence hors liste', () => {
    expect(() => assertWhatsappGroupAllowedForTenant(OTHER)).toThrow(expect.objectContaining({ statusCode: 403 }));
    expect(() => assertWhatsappGroupAllowedForTenant(ALLOWED)).not.toThrow();
  });
});

describe('diffusion manuelle', () => {
  it('(a) agence hors liste : 403, aucune écriture, aucun transport (service)', async () => {
    await expect(sendManualGroupBroadcast({ tenantId: OTHER, message: 'x' })).rejects.toMatchObject({
      statusCode: 403
    });
    expect(writeFile).not.toHaveBeenCalled();
    expect(mockSendText).not.toHaveBeenCalled();
    expect(mockSendImage).not.toHaveBeenCalled();
  });

  it('(a) le handler laisse remonter la 403 telle quelle (pas de 400/500)', async () => {
    const { res, next } = await runHandler(sendGroupBroadcastHandler, OTHER, { message: 'x' });
    expect(res.json).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
    expect(mockSendText).not.toHaveBeenCalled();
  });

  it('(c)(e) agence autorisée : envoi conservé et réponse sans target', async () => {
    const { res } = await runHandler(sendGroupBroadcastHandler, ALLOWED, { message: 'bonjour' });
    expect(mockSendText).toHaveBeenCalledWith({ to: 'group-1', body: 'bonjour' });
    const payload = res.json.mock.calls[0][0];
    expect(Object.keys(payload.data).sort()).toEqual(['mediaUrl', 'messageId', 'provider', 'usedFallbackTextOnly']);
    expect(JSON.stringify(payload)).not.toContain('group-1');
  });

  it('(c) liste vide : coupé même pour une agence qui était autorisée', async () => {
    configure({ WHATSAPP_GROUP_ALLOWED_TENANT_IDS: [] });
    await expect(sendManualGroupBroadcast({ tenantId: ALLOWED, message: 'x' })).rejects.toMatchObject({
      statusCode: 403
    });
    expect(mockSendText).not.toHaveBeenCalled();
  });
});

describe('invitations', () => {
  it('(b) création de contact hors liste : aucune invitation, journal sans donnée personnelle', async () => {
    await autoInviteContactToWhatsappGroup(OTHER, 'c1');
    expect(mockSendNotification).not.toHaveBeenCalled();
    expect(mockSendText).not.toHaveBeenCalled();
    expect(mockPrisma.whatsappGroupInviteLog.upsert).not.toHaveBeenCalled();
    const logged = JSON.stringify(mockLogger.info.mock.calls);
    expect(logged).toContain(OTHER);
    expect(logged).not.toContain('chat.whatsapp.com');
    expect(logged).not.toContain('group-1');
  });

  it('routes manuelles : 403 typée hors liste, aucun transport', async () => {
    await expect(sendGroupInviteToContact(OTHER, 'c1')).rejects.toMatchObject({ statusCode: 403 });
    await expect(sendGroupInviteToEligibleContacts(OTHER)).rejects.toMatchObject({ statusCode: 403 });
    const { next } = await runHandler(sendGroupInviteToAllHandler, OTHER);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
    expect(mockPrisma.crmContact.findMany).not.toHaveBeenCalled();
    expect(mockSendNotification).not.toHaveBeenCalled();
  });

  it('(c) agence autorisée : l invitation part avec le lien configuré', async () => {
    await autoInviteContactToWhatsappGroup(ALLOWED, 'c1');
    expect(mockSendNotification).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: ALLOWED, variables: expect.objectContaining({ inviteLink: INVITE }) })
    );
    expect(mockPrisma.whatsappGroupInviteLog.upsert).toHaveBeenCalled();
  });

  it('(d) sans WHATSAPP_GROUP_INVITE_LINK : aucune invitation, même pour une agence autorisée', async () => {
    configure({ WHATSAPP_GROUP_INVITE_LINK: undefined });
    await autoInviteContactToWhatsappGroup(ALLOWED, 'c1');
    expect(await sendGroupInviteToContact(ALLOWED, 'c1')).toBe(false);
    expect(mockSendNotification).not.toHaveBeenCalled();
    expect(mockSendText).not.toHaveBeenCalled();
    expect(mockPrisma.whatsappGroupInviteLog.upsert).not.toHaveBeenCalled();
  });
});

describe('publication d un bien', () => {
  it('(b) agence hors liste : false, config non lue, aucun transport', async () => {
    expect(await sendPropertyPublishedGroupBroadcast(property(OTHER))).toBe(false);
    expect(mockGetConfig).not.toHaveBeenCalled();
    expect(mockSendText).not.toHaveBeenCalled();
    expect(mockSendImage).not.toHaveBeenCalled();
    const logged = JSON.stringify(mockLogger.info.mock.calls);
    expect(logged).toContain('p1');
    expect(logged).not.toContain('group-1');
  });

  it('(c) agence autorisée : diffusion conservée vers la destination configurée', async () => {
    expect(await sendPropertyPublishedGroupBroadcast(property(ALLOWED))).toBe(true);
    expect(mockSendText).toHaveBeenCalledWith(expect.objectContaining({ to: 'group-1' }));
  });

  it('(c) liste vide : coupé pour tous', async () => {
    configure({ WHATSAPP_GROUP_ALLOWED_TENANT_IDS: [] });
    expect(await sendPropertyPublishedGroupBroadcast(property(ALLOWED))).toBe(false);
    expect(mockSendText).not.toHaveBeenCalled();
  });
});

describe('(f) garde statique', () => {
  function walk(dir: string, out: string[] = []): string[] {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full, out);
      else if (/\.(ts|tsx|js)$/.test(entry.name)) out.push(full);
    }
    return out;
  }

  it('aucun lien d invitation WhatsApp en dur ni process.env.WHATSAPP_GROUP dans src', () => {
    const root = path.join(__dirname, '..', '..');
    const offenders: string[] = [];
    for (const file of walk(path.join(root, 'src'))) {
      const text = fs.readFileSync(file, 'utf8');
      if (/chat\.whatsapp\.com\/[A-Za-z0-9]/.test(text) || /process\.env\.WHATSAPP_GROUP/.test(text)) {
        offenders.push(path.relative(root, file));
      }
    }
    expect(offenders).toEqual([]);
  });
});
