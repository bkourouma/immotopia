/**
 * Lot 4 des langues es/zh/wo : page publique du simulateur de paiement, formats
 * du procès-verbal et locale envoyée à Yousign. Aucune traduction précise n'est
 * affirmée : seulement `lang`, `dir` et les formats de nombres.
 */

import type { Request, Response } from 'express';

jest.mock('../../src/utils/database', () => ({ prisma: {} }));
jest.mock('../../src/services/platform-payment-service', () => ({}));
jest.mock('../../src/lib/payment-gateway/platform-account', () => ({}));
jest.mock('../../src/lib/syndics/online-payment/checkout-reconcile', () => ({}));
jest.mock('../../src/lib/syndics/online-payment/checkout-start', () => ({}));
jest.mock('../../src/lib/payment-gateway/checkout', () => ({
  findSimulatorCheckout: jest.fn(async () => ({ codePaiement: 'IMT-abcdefghij0123456789', amount: 1234567 }))
}));

import { simulatorPageHandler } from '../../src/controllers/payment-gateway-public-controller';
import { runWithLanguage, type Language } from '../../src/i18n';
import { formatPercent } from '../../src/lib/syndics/minutes-generator';
import { createYousignClient, type YousignHttpRequest } from '../../src/lib/signature/provider/external/yousign';

const PAGES: Array<[Language, string, 'ltr' | 'rtl', string]> = [
  ['fr', 'fr', 'ltr', 'fr-FR'],
  ['en', 'en', 'ltr', 'en-US'],
  ['ar', 'ar', 'rtl', 'ar'],
  ['es', 'es', 'ltr', 'es-ES'],
  ['zh', 'zh-CN', 'ltr', 'zh-CN'],
  ['wo', 'wo', 'ltr', 'fr-SN']
];

function renderPage(language: Language): Promise<string> {
  return runWithLanguage(
    language,
    () =>
      new Promise<string>((resolve, reject) => {
        const req = { params: { codePaiement: 'IMT-abcdefghij0123456789' } } as unknown as Request;
        const res = {
          setHeader: () => undefined,
          type: () => res,
          send: (html: string) => resolve(html)
        } as unknown as Response;
        simulatorPageHandler(req, res, (error?: unknown) => (error ? reject(error) : undefined));
      })
  );
}

describe('page publique du simulateur', () => {
  it.each(PAGES)('%s : lang, dir et montant dans la locale', async (language, lang, dir, locale) => {
    const html = await renderPage(language);
    expect(html).toContain(`<html lang="${lang}" dir="${dir}">`);
    expect(html).toContain(`${(1234567).toLocaleString(locale)} FCFA`);
    expect(html).toContain('/api/payment-gateway/simulator/IMT-abcdefghij0123456789/success');
  });
});

describe('pourcentages du procès-verbal', () => {
  const NBSP = '\u00a0';
  it.each<[Language, string]>([
    ['fr', `16,25${NBSP}%`],
    ['en', '16.25%'],
    ['ar', '16.25%'],
    ['es', `16,25${NBSP}%`],
    ['zh', '16.25%'],
    ['wo', `16,25${NBSP}%`]
  ])('%s', (language, expected) => {
    expect(runWithLanguage(language, () => formatPercent(16.25))).toBe(expected);
  });
});

describe('locale Yousign', () => {
  it.each([
    ['fr', 'fr'],
    ['en', 'en'],
    ['ar', 'fr'],
    ['es', 'fr'],
    ['zh', 'fr'],
    ['wo', 'fr']
  ])('%s envoie %s, jamais une locale non prise en charge', async (language, expected) => {
    const calls: YousignHttpRequest[] = [];
    const ids = ['sr-1', 'doc-1', 'sg-1', 'sr-1'];
    const client = createYousignClient({
      apiKey: 'cle-de-test',
      now: () => new Date('2026-10-16T08:00:00Z'),
      http: async request => {
        calls.push(request);
        return { status: 201, body: Buffer.from(JSON.stringify({ id: ids[calls.length - 1] })) };
      }
    });
    await client.create({
      requestId: 'req_1',
      title: 'Document',
      pdf: Buffer.from('%PDF-1.4'),
      language: language as 'fr',
      sequential: false,
      expiresAt: new Date('2026-10-23T08:00:00Z'),
      signers: [{ position: 0, fullName: 'Awa Traoré', email: 'awa@example.com', role: 'DEBITEUR' }]
    });
    expect((calls[2].json as { info: { locale: string } }).info.locale).toBe(expected);
  });
});
