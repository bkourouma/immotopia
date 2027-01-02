/**
 * Six langues d'interface : négociation, replis (wolof, assistant es/zh),
 * préférence de compte, garde provisoire des PDF en chinois et en wolof.
 */
jest.mock('../../src/services/auth-service', () => ({
  setPreferredLanguage: jest.fn(async (_id: string, preferredLanguage: string) => ({ preferredLanguage })),
  setPreferredAssistantLanguage: jest.fn()
}));

import express from 'express';
import { PDFDocument } from 'pdf-lib';
import request from 'supertest';
import {
  LANGUAGES,
  currentLanguage,
  mergeCatalogs,
  negotiateLanguage,
  runWithAssistantLanguage,
  runWithLanguage,
  t
} from '../../src/i18n';
import { updateMyLanguage } from '../../src/controllers/auth-controller';
import { resolveLanguage } from '../../src/middleware/language-middleware';
import { buildArtifactPdf } from '../../src/lib/ai/artifact-pdf';
import { buildArtifactCsv } from '../../src/lib/ai/artifact-spreadsheet';
import { buildSystemPrompt } from '../../src/lib/ai/system-prompt';
import { requestTranscription } from '../../src/lib/ai/transcription';
import { languageOf as signatureLanguageOf } from '../../src/lib/signature/notify';
import { chefLanguage } from '../../src/lib/stock-whatsapp/registrations/access';
import esAssistant from '../../src/i18n/locales/es-assistant.json';
import es from '../../src/i18n/locales/es.json';
import zhAssistant from '../../src/i18n/locales/zh-assistant.json';
import zh from '../../src/i18n/locales/zh.json';
import { setPreferredLanguage } from '../../src/services/auth-service';

describe('Négociation et repli', () => {
  it.each([
    ['es-ES,es;q=0.9', 'es'],
    ['zh-CN', 'zh'],
    ['wo-SN,fr;q=0.8', 'wo'],
    ['de-DE,wo;q=0.5', 'wo'],
    ['hi-IN,de', null]
  ])('%s -> %s', (header, language) => {
    expect(negotiateLanguage(header)).toBe(language);
  });

  it('sort en français un texte absent du catalogue wolof', () => {
    expect(runWithLanguage('wo', () => t('Texte jamais traduit {{n}}', { n: 1 }))).toBe('Texte jamais traduit 1');
  });

  it('fait primer le catalogue principal non vide, sans qu’une valeur vide écrase le repli', () => {
    expect(mergeCatalogs({ a: 'principal', b: '' }, { a: 'repli', b: 'repli', c: 'repli' })).toEqual({
      a: 'principal',
      b: 'repli',
      c: 'repli'
    });
  });

  it('annonce le wolof au modèle', () => {
    expect(buildSystemPrompt('wo', [])).toContain('réponds en wolof');
  });
});

describe('Catalogue principal et catalogue de l’assistant', () => {
  it.each([
    ['es', es, esAssistant],
    ['zh', zh, zhAssistant]
  ] as const)('%s sert la valeur de l’assistant pour un texte commun', (language, main, assistant) => {
    const catalog = main as Record<string, string>;
    const common = Object.entries(assistant as Record<string, string>).filter(
      ([key, value]) => value && key in catalog
    );
    const served = common.map(([key]) => [key, t(key, undefined, language)]);
    expect(served).toEqual(common);
  });
});

describe('Repli français des messages pas encore traduits', () => {
  it.each(['es', 'zh', 'wo'])('%s -> français (signature, bot de chantier)', language => {
    expect(signatureLanguageOf(language)).toBe('fr');
    expect(chefLanguage(language)).toBe('fr');
  });
});

describe('Préférence de compte', () => {
  const call = async (language: string) => {
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    await updateMyLanguage({ user: { userId: 'u1' }, body: { language } } as any, res as any);
    return res;
  };

  it.each(['es', 'zh', 'wo'])('accepte %s', async language => {
    await call(language);
    expect(setPreferredLanguage).toHaveBeenLastCalledWith('u1', language);
  });

  it.each(['hi', 'de', ''])('refuse « %s »', async language => {
    await expect(call(language)).rejects.toThrow('Langue non prise en charge.');
  });
});

describe('Garde provisoire des PDF (zh, wo)', () => {
  const app = express();
  app.use(express.json());
  app.use(resolveLanguage);
  app.use((_req, res) => {
    res.json({ language: currentLanguage() });
  });

  const languageOf = async (method: 'get' | 'post', url: string, header: string, body?: object) => {
    const response = await request(app)[method](url).set('Accept-Language', header).send(body);
    expect(response.headers['content-language']).toBe(response.body.language);
    return response.body.language;
  };

  it.each([
    ['get', '/api/tenants/t/finance/accounts/a/statement.pdf'],
    ['get', '/api/tenants/t/finance/cash-vouchers/v.pdf'],
    ['get', '/api/tenants/t/finance/stock/counts/c/report.pdf'],
    ['get', '/api/tenants/t/finance/stock/slips/s/pdf'],
    ['get', '/api/tenants/t/subscription/invoices/i/pdf'],
    ['get', '/api/admin/tenants/t/platform-invoices/i/pdf'],
    ['get', '/api/tenants/t/rental/direct-debit/mandates/m/authorization-pdf'],
    ['get', '/api/tenants/t/syndics/s/prelevements/mandats/m/autorisation-pdf'],
    ['get', '/api/tenants/t/syndics/s/charges/c/avis'],
    ['get', '/api/tenants/t/syndics/s/lots/l/compte/releve'],
    ['get', '/api/tenants/t/syndics/s/quittances/impression'],
    ['post', '/api/tenants/t/syndics/s/programmations/p/executer'],
    ['get', '/api/portal/copropriete/quittances/r/fichier'],
    ['get', '/api/portal/copropriete/lots/l/releve'],
    ['get', '/api/tenants/t/patrimoine/export?format=pdf'],
    ['get', '/api/tenants/t/patrimoine/net-worth/export?format=pdf'],
    ['get', '/api/tenants/t/properties/p/patrimoine/export?format=pdf'],
    ['post', '/api/signatures']
  ] as const)('%s %s est servi en français', async (method, url) => {
    expect(await languageOf(method, url, 'zh-CN')).toBe('fr');
    expect(await languageOf(method, url, 'wo')).toBe('fr');
    expect(await languageOf(method, url, 'es')).toBe('es');
    expect(await languageOf(method, url, 'ar')).toBe('ar');
  });

  it('ne détourne que la production de PDF', async () => {
    const report = '/api/portal/owner/reports/revenue';
    expect(await languageOf('post', report, 'zh', { format: 'pdf' })).toBe('fr');
    expect(await languageOf('post', report, 'zh', { format: 'csv' })).toBe('zh');
    expect(await languageOf('get', '/api/tenants/t/patrimoine/export?format=xlsx', 'wo')).toBe('wo');
    expect(await languageOf('get', '/api/signatures', 'wo')).toBe('wo');
    expect(await languageOf('get', '/api/tenants/t/properties', 'zh')).toBe('zh');
  });
});

describe('Exports de l’assistant', () => {
  const artifact = {
    kind: 'markdown',
    title: 'Ŋaari kër',
    content: 'Ŋaari néegu luye ñëw.'
  } as Parameters<typeof buildArtifactPdf>[0];

  it('produit un PDF en wolof avec « ŋ »', async () => {
    const pdf = await runWithAssistantLanguage('wo', () => buildArtifactPdf(artifact));
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    // Police Unicode embarquée : ŋ n'existe pas dans les polices standard.
    const objects = (await PDFDocument.load(pdf)).context.enumerateIndirectObjects();
    expect(objects.some(([, object]) => String(object).includes('NotoSansArabic'))).toBe(true);
  });

  it.each(LANGUAGES)('choisit le séparateur CSV de %s', language => {
    const table = {
      kind: 'table',
      title: 'T',
      columns: [
        { key: 'a', label: 'A' },
        { key: 'b', label: 'B' }
      ],
      rows: [{ a: 'x', b: 'y' }],
      provenance: { source: 's', period: '2027-01', calculatedAt: '2027-01-01T00:00:00Z', rules: [] }
    } as unknown as Parameters<typeof buildArtifactCsv>[0];
    const csv = runWithAssistantLanguage(language, () => buildArtifactCsv(table)).toString('utf8');
    expect(csv).toContain(['en', 'zh'].includes(language) ? '"A","B"' : '"A";"B"');
  });
});

describe('Dictée', () => {
  it('n’envoie aucune indication de langue pour le wolof', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async () => Response.json({ text: 'ok' }));
    const send = (language: string) =>
      requestTranscription(
        { provider: 'openai', model: 'whisper-1', key: 'test' } as Parameters<typeof requestTranscription>[0],
        Buffer.from('audio'),
        'webm',
        language,
        new AbortController().signal,
        () => undefined
      );
    await send('wo');
    await send('es');
    expect(fetchMock.mock.calls.map(([, init]) => (init?.body as FormData).get('language'))).toEqual([null, 'es']);
    fetchMock.mockRestore();
  });

  const transcribe = async (engine: Parameters<typeof requestTranscription>[0], reply: object) => {
    const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async () => Response.json(reply));
    await requestTranscription(
      engine,
      Buffer.from('audio'),
      'webm',
      'wo',
      new AbortController().signal,
      () => undefined
    );
    const body = fetchMock.mock.calls[0][1]?.body;
    fetchMock.mockRestore();
    return body;
  };

  it('n’envoie pas non plus `languages[]` aux modèles gpt-transcribe', async () => {
    const body = await transcribe({ provider: 'openai', model: 'gpt-transcribe', key: 'test' }, { text: 'ok' });
    expect((body as FormData).has('languages[]')).toBe(false);
    expect((body as FormData).has('language')).toBe(false);
  });

  const googleReply = {
    status: 'completed',
    steps: [{ type: 'model_output', content: [{ type: 'text', text: 'ok' }] }]
  };

  it('envoie une liste de langues vide au modèle de dictée Google', async () => {
    const body = await transcribe({ provider: 'google', model: 'gemini-transcribe', key: 'test' }, googleReply);
    expect(JSON.parse(body as string).generation_config.transcription_config.language_codes).toEqual([]);
  });

  it('n’annonce aucune langue attendue au modèle Google généraliste', async () => {
    const body = await transcribe({ provider: 'google', model: 'gemini-flash', key: 'test' }, googleReply);
    const instruction = JSON.parse(body as string).system_instruction as string;
    expect(instruction).toContain('original language');
    expect(instruction).not.toContain('expected language');
  });
});
