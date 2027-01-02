/**
 * Messages sortants dans la langue du destinataire (es, zh, wo) : signature,
 * e-mails, bot de chantier, modèles WhatsApp, mesure des SMS. Aucune traduction
 * précise n'est affirmée ; aucun envoi réel (transports simulés).
 */
import fs from 'fs';
import path from 'path';

const sendTemplate = jest.fn(async (_options: Record<string, unknown>) => ({ messageId: 'm1' }));
const sendText = jest.fn(async (_options: Record<string, unknown>) => ({ messageId: 'm2' }));
jest.mock('../../src/services/providers/whatsapp.provider', () => ({
  configureWhatsAppProvider: () => true,
  getConfiguredWhatsAppProvider: () => 'twilio',
  supportsTemplateMessages: () => true,
  sendTemplate: (options: Record<string, unknown>) => sendTemplate(options),
  sendText: (options: Record<string, unknown>) => sendText(options),
  sendImage: jest.fn()
}));
jest.mock('../../src/services/whatsapp-notification-config-service', () => ({
  getWhatsappNotificationConfig: jest.fn(async () => ({
    enabled: true,
    contentSid: 'HXapproved',
    contentVariablesJson: null,
    bodyOverride: null
  }))
}));
jest.mock('../../src/lib/notifications/log-delivery', () => ({
  ...jest.requireActual('../../src/lib/notifications/log-delivery'),
  logDelivery: jest.fn()
}));

import * as i18n from '../../src/i18n';
import { consentLanguageOf, consentText, buildInviteMessage, buildOtpMessage } from '../../src/lib/signature/messages';
import { measureSms } from '../../src/lib/sms/segments';
import { formatBotNumber } from '../../src/lib/stock-whatsapp/bot-messages';
import { parseQuantityAnswer } from '../../src/lib/stock-whatsapp/engine/commands';
import { toMetaMessageBody } from '../../src/lib/stock-whatsapp/transport/message-limits';
import { sendWhatsappNotification } from '../../src/services/whatsapp-notification-send-service';
import { getEmailVerificationTemplate } from '../../src/utils/email-templates';

const { runWithLanguage } = i18n;
const NEW_LANGUAGES = ['es', 'zh', 'wo'] as const;
const CONSENT = 'Je reconnais avoir lu le document et je consens à le signer électroniquement.';

const base = {
  signerName: 'Awa',
  agencyName: 'Agence',
  title: 'Bail',
  url: 'https://app.example/signer/x',
  expiresAt: new Date('2027-03-05T00:00:00Z')
};

describe('signature', () => {
  afterEach(() => jest.restoreAllMocks());

  it('le consentement wolof reste en français, es et zh passent par leur catalogue', () => {
    const spy = jest.spyOn(i18n, 't').mockImplementation((key, _values, language) => `${language}:${key}`);
    expect(consentText('wo')).toBe(`fr:${CONSENT}`);
    expect(consentText('es')).toBe(`es:${CONSENT}`);
    expect(consentText('zh')).toBe(`zh:${CONSENT}`);
    expect(consentLanguageOf('wo')).toBe('fr');
    expect(consentLanguageOf('zh')).toBe('zh');
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['es', 'es-ES'],
    ['zh', 'zh-CN'],
    ['wo', 'fr-SN']
  ] as const)('%s : invitation et code dans la langue, date au format %s', (language, locale) => {
    const spy = jest.spyOn(i18n, 't');
    const date = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(base.expiresAt);
    expect(buildInviteMessage({ ...base, language }).text).toContain(date);
    buildOtpMessage({ agencyName: 'A', title: 'B', code: '123456', ttlMinutes: 10, language });
    expect(spy.mock.calls.length).toBeGreaterThan(0);
    for (const call of spy.mock.calls) expect(call[2]).toBe(language);
  });
});

describe('e-mails', () => {
  it.each([
    ['es', 'es'],
    ['zh', 'zh-CN'],
    ['wo', 'wo']
  ] as const)('%s : lang="%s" et sens gauche à droite', (language, lang) => {
    expect(getEmailVerificationTemplate('https://x', 'Awa', language)).toContain(`<html lang="${lang}" dir="ltr">`);
  });
});

describe('WhatsApp : aucun code de langue sans modèle approuvé', () => {
  it.each(NEW_LANGUAGES)('%s : le modèle Twilio part par son seul identifiant', async language => {
    sendTemplate.mockClear();
    await runWithLanguage(language, () =>
      sendWhatsappNotification({
        tenantId: 't1',
        notificationKey: 'SIGNATURE_REQUEST' as never,
        variables: {},
        to: '+2250712345678',
        skipJournal: true
      })
    );
    expect(sendTemplate).toHaveBeenCalledTimes(1);
    expect(Object.keys(sendTemplate.mock.calls[0][0]).sort()).toEqual(['contentVariables', 'templateSid', 'to']);
    expect(sendText).not.toHaveBeenCalled();
  });

  it.each(NEW_LANGUAGES)('%s : le bot n’envoie ni modèle Meta ni code de langue', language => {
    const bodies = runWithLanguage(language, () => [
      toMetaMessageBody('+2250700000000', { kind: 'TEXT', text: 'x' }),
      toMetaMessageBody('+2250700000000', { kind: 'BUTTONS', text: 'x', buttons: [{ id: '1', title: 'a' }] })
    ]);
    for (const body of bodies) {
      expect(body.type).not.toBe('template');
      expect(JSON.stringify(body)).not.toMatch(/"language"/);
    }
  });
});

describe('bot de chantier : mots-clés et nombres', () => {
  const localesDir = path.join(__dirname, '../../src/i18n/locales');
  const source = fs.readFileSync(path.join(__dirname, '../../src/lib/stock-whatsapp/bot-messages.ts'), 'utf8');
  /** Mot français de la consigne -> formes reconnues par `parseCommand`. */
  const COMMANDS: Array<[RegExp, RegExp]> = [
    [/\bFIN\b/, /(^|[^A-Za-zÀ-ÿ])(FIN|END)(?![A-Za-zÀ-ÿ])/],
    [/\bAIDE\b/, /(^|[^A-Za-zÀ-ÿ])(AIDE|HELP)(?![A-Za-zÀ-ÿ])/],
    [/\bCHANTIER\b/, /(^|[^A-Za-zÀ-ÿ])(CHANTIER|SITE)(?![A-Za-zÀ-ÿ])/]
  ];

  it.each(['en', 'ar', 'es', 'es-assistant', 'zh', 'zh-assistant', 'wo'])(
    'catalogue %s : chaque traduction cite un mot reconnu',
    name => {
      const catalog = JSON.parse(fs.readFileSync(path.join(localesDir, `${name}.json`), 'utf8')) as Record<
        string,
        string
      >;
      const wrong = Object.entries(catalog).filter(
        ([key, value]) =>
          value &&
          source.includes(key) &&
          COMMANDS.some(([french, accepted]) => french.test(key) && !accepted.test(value))
      );
      expect(wrong).toEqual([]);
    }
  );

  it('le contrôle porte bien sur des consignes du bot', () => {
    const en = JSON.parse(fs.readFileSync(path.join(localesDir, 'en.json'), 'utf8')) as Record<string, string>;
    const keys = Object.keys(en).filter(key => source.includes(key) && COMMANDS.some(([french]) => french.test(key)));
    expect(keys.length).toBeGreaterThanOrEqual(5);
  });

  it.each([
    ['fr', '12,5'],
    ['es', '12,5'],
    ['wo', '12,5'],
    ['zh', '12.5'],
    ['en', '12.5'],
    ['ar', '12.5']
  ] as const)('%s : écrit %s, que la saisie relit', (language, expected) => {
    const written = runWithLanguage(language, () => formatBotNumber(12.5));
    expect(written).toBe(expected);
    expect(parseQuantityAnswer(written)).toEqual({ kind: 'NUMBER', value: 12.5 });
  });
});

describe('mesure des SMS', () => {
  it.each([
    ['a'.repeat(160), 'GSM-7', 1],
    ['a'.repeat(161), 'GSM-7', 2],
    ['a'.repeat(307), 'GSM-7', 3],
    ['€'.repeat(80), 'GSM-7', 1],
    ['a'.repeat(152) + '€' + 'a'.repeat(10), 'GSM-7', 2],
    ['中'.repeat(70), 'UCS-2', 1],
    ['中'.repeat(71), 'UCS-2', 2],
    ['中'.repeat(135), 'UCS-2', 3],
    ['ŋ' + 'a'.repeat(70), 'UCS-2', 2],
    ['a'.repeat(66) + '😀' + 'a'.repeat(5), 'UCS-2', 2]
  ] as const)('%#', (text, encoding, segments) => {
    expect(measureSms(text)).toEqual({ encoding, segments });
  });
});
