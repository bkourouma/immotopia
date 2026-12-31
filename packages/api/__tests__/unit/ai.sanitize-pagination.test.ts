/**
 * Réduction des réponses de `call_read` : le total et la pagination d'une liste
 * survivent toujours, sans jamais présenter la taille d'une page comme le total.
 * Le loopback est simulé : aucune base, aucun réseau.
 */
jest.mock('../../src/utils/database', () => ({ prisma: {} }));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import type { CopilotToolContext } from '../../src/lib/ai/contracts';
import { getCatalogEntries } from '../../src/lib/ai/gateway/catalog';
import { LIST_CAPS, reachedCaps } from '../../src/lib/ai/gateway/list-caps';
import * as loopback from '../../src/lib/ai/gateway/loopback';
import { describeList, MAX_MODEL_JSON_CHARS, REDACTED, reduceForModel } from '../../src/lib/ai/gateway/sanitize';
import { callReadTool } from '../../src/lib/ai/tools/call-read';

const LIST_CONTACTS = 'GET /api/tenants/:tenantId/crm/contacts';

/** Route sans aucun paramètre de pagination : sa réponse est toute la liste. */
const LIST_UNPAGED = 'GET /api/tenants/:tenantId/crm/tags';

const ctx: CopilotToolContext = {
  tenantId: 'tenant-a',
  userId: 'user-1',
  permissions: new Set(['PROPERTIES_VIEW']),
  requestId: 'req-1',
  conversationId: 'conv-1',
  signal: new AbortController().signal,
  seenLeaseIds: new Set(),
  loopbackHeaders: () => ({ Authorization: 'Bearer test' })
};

async function read(
  body: unknown,
  query?: Record<string, string | number>,
  capabilityId = LIST_CONTACTS,
  pathParams?: Record<string, string>
) {
  jest.spyOn(loopback, 'loopbackGet').mockResolvedValueOnce({
    status: 200,
    contentType: 'application/json',
    text: JSON.stringify(body),
    tooLarge: false
  });
  const input = callReadTool.inputSchema.parse({
    capabilityId,
    ...(query ? { query } : {}),
    ...(pathParams ? { pathParams } : {})
  });
  const { modelResult } = await callReadTool.execute(input, ctx);
  return modelResult as Record<string, any>;
}

const rows = (n: number, extra: Record<string, unknown> = {}) =>
  Array.from({ length: n }, (_, i) => ({ id: i, name: `Ligne ${i}`, ...extra }));

/** Lignes assez larges pour forcer les paliers les plus stricts. */
const wideRows = (n: number, fields: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: i,
    ...Object.fromEntries(Array.from({ length: fields }, (_, f) => [`champ${f}`, 'v'.repeat(400)]))
  }));

const size = (value: unknown) => JSON.stringify(value).length;

afterEach(() => jest.restoreAllMocks());

describe('call_read — listes', () => {
  it('liste paginée longue : total et pagination exacts', async () => {
    const result = await read({
      success: true,
      data: rows(100, { bio: 'b'.repeat(900) }),
      pagination: { total: 437, page: 1, limit: 100, totalPages: 5 }
    });
    expect(result.liste).toMatchObject({
      cle: 'data',
      total: 437,
      origineTotal: 'serveur',
      page: 1,
      limite: 100,
      pagesTotales: 5,
      autresPages: true,
      listeComplete: false,
      elementsRecus: 100
    });
    expect(result.liste.elementsTransmis).toBeGreaterThan(0);
    expect(result.liste.elementsOmis).toBe(100 - result.liste.elementsTransmis);
    expect(result.data.pagination).toEqual({ total: 437, page: 1, limit: 100, totalPages: 5 });
    expect(result.truncated).toBe(true);
    expect(result.manquant.champsConcernes).toContain('bio');
    expect(size(result)).toBeLessThanOrEqual(MAX_MODEL_JSON_CHARS);
  });

  it('au palier le plus strict : total, pagination et agrégats survivent', async () => {
    const result = await read({
      success: true,
      data: {
        items: wideRows(60, 40),
        total: 812,
        page: 1,
        pageSize: 60,
        totals: { montantDu: 1500000, montantPaye: 900000 }
      }
    });
    expect(result.liste).toMatchObject({ cle: 'data.items', total: 812, limite: 60, autresPages: true });
    expect(result.liste.elementsTransmis).toBeLessThanOrEqual(5);
    expect(result.data.data.totals).toEqual({ montantDu: 1500000, montantPaye: 900000 });
    expect(result.data.data.total).toBe(812);
    expect(size(result)).toBeLessThanOrEqual(MAX_MODEL_JSON_CHARS);
  });

  it('en aperçu texte : total exact, agrégats conservés, budget tenu', async () => {
    // Des objets larges à faible profondeur : même le palier le plus strict dépasse le budget.
    const huge = Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`bloc${i}`, wideRows(1, 15)[0]]));
    const result = await read({
      success: true,
      data: Array.from({ length: 30 }, () => huge),
      summary: { totalAmount: 42 },
      pagination: { total: 90, page: 1, limit: 30, totalPages: 3 }
    });
    expect(result.manquant.apercuTexte).toBe(true);
    expect(result.liste).toMatchObject({ total: 90, elementsRecus: 30, elementsTransmis: 0, elementsOmis: 30 });
    expect(result.data.agregats.summary).toEqual({ totalAmount: 42 });
    expect(size(result)).toBeLessThanOrEqual(MAX_MODEL_JSON_CHARS);
  });

  it('sans total serveur : une page pleine ou un curseur ne donnent jamais de faux total', async () => {
    const full = await read({ success: true, data: rows(20) }, { limit: 20 });
    expect(full.liste).toMatchObject({ total: null, origineTotal: 'inconnu', listeComplete: null, elementsRecus: 20 });
    expect(full.consigne).toContain("Le total n'est pas connu");

    const cursor = await read({ success: true, data: rows(25), meta: { nextCursor: 'abc' } });
    expect(cursor.liste).toMatchObject({ total: null, autresPages: true, curseurSuivant: true });
    expect(JSON.stringify(cursor.liste)).not.toContain('abc');

    const later = await read({ success: true, data: rows(3) }, { page: 4 });
    expect(later.liste).toMatchObject({ total: null, listeComplete: false });
  });

  it('route paginable et réponse muette : ni total ni liste réputée complète', async () => {
    const result = await read({ success: true, data: rows(3) });
    expect(result.liste).toMatchObject({
      total: null,
      origineTotal: 'inconnu',
      listeComplete: null,
      autresPages: null,
      elementsRecus: 3
    });
    expect(result.consigne).toContain("Le total n'est pas connu");

    // Dès que la réponse parle de pagination, elle fait foi.
    const said = await read({ success: true, data: rows(3), pagination: { page: 1, limit: 50 } });
    expect(said.liste).toMatchObject({ total: 3, listeComplete: true, autresPages: false });
  });

  it('route sans pagination : toute la réponse, le nombre reçu est annoncé comme tel', async () => {
    const result = await read({ success: true, data: rows(3) }, undefined, LIST_UNPAGED);
    expect(result.liste).toMatchObject({
      total: 3,
      origineTotal: 'elements_recus',
      listeComplete: true,
      autresPages: false,
      elementsTransmis: 3,
      elementsOmis: 0
    });
    expect(result.truncated).toBeUndefined();
    expect(result.consigne).toBeUndefined();
  });

  it('une fiche avec des lignes et un montant « total » n’est pas une liste', async () => {
    const result = await read({ success: true, data: { id: 'f1', total: 150000, items: rows(3) } });
    expect(result.liste).toBeUndefined();
    expect(describeList({ success: true, data: { total: 150000, label: 'x', items: rows(3) } })?.total).toBe(3);
  });

  it('secrets masqués et chemins disque retirés, y compris dans une réponse réduite ou en aperçu', async () => {
    const secret = { passwordHash: 'h4sh-secret', filePath: '/srv/uploads/secret.pdf', note: 'n'.repeat(900) };
    const reduced = await read({ success: true, data: rows(80, secret), meta: { accessToken: 'tok-secret' } });
    const wide = await read({
      success: true,
      data: Array.from({ length: 30 }, () =>
        Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`b${i}`, [secret, secret]]))
      )
    });
    for (const result of [reduced, wide]) {
      expect(result.truncated).toBe(true);
      expect(JSON.stringify(result)).not.toMatch(/h4sh-secret|tok-secret|srv\/uploads/);
      expect(size(result)).toBeLessThanOrEqual(MAX_MODEL_JSON_CHARS);
    }
    expect(reduced.data.data[0].passwordHash).toBe(REDACTED);
  });

  it('les métadonnées ne recopient aucune valeur de donnée', async () => {
    const result = await read({ success: true, data: rows(80, { bio: 'donnee-privee '.repeat(100) }) });
    const meta = JSON.stringify([result.liste, result.manquant, result.consigne]);
    expect(meta).not.toContain('donnee-privee');
  });
});

describe('call_read — listes plafonnées sans pagination', () => {
  const T = 'GET /api/tenants/:tenantId';
  const RECIPIENTS = `${T}/admin/notifications/recipients`;
  const SUGGESTIONS = `${T}/crm/contacts-search/suggestions/:field`;
  const SCOPE = `${T}/patrimoine/external-access/scope-options`;
  const CALENDAR = `${T}/properties/visits/calendar`;
  const CLAIMS = `${T}/patrimoine/insurance/claims`;

  it('chaque plafond déclaré vise une lecture du catalogue et un code qui le porte encore', () => {
    const readable = new Set(
      getCatalogEntries()
        .filter(entry => entry.method === 'GET' && !entry.sensitive)
        .map(entry => entry.id)
    );
    const offenders: string[] = [];
    for (const [id, caps] of Object.entries(LIST_CAPS)) {
      if (!readable.has(id)) offenders.push(`${id} : hors catalogue`);
      for (const { source } of caps) {
        const file = join(__dirname, '../../src', source.fichier);
        if (!existsSync(file) || !readFileSync(file, 'utf8').includes(source.extrait)) {
          offenders.push(`${id} : ${source.fichier} « ${source.extrait} »`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('plafond atteint : total inconnu, liste incomplète, consigne qui le dit', async () => {
    const result = await read({ success: true, data: rows(50) }, undefined, RECIPIENTS);
    expect(result.liste).toMatchObject({
      total: null,
      origineTotal: 'inconnu',
      listeComplete: false,
      autresPages: null,
      elementsRecus: 50
    });
    expect(result.consigne).toContain('plafond');
    expect(result.consigne).not.toContain('page suivante');
    expect(result.plafonds).toBeUndefined();

    const bare = await read(
      Array.from({ length: 20 }, (_, i) => `Ville ${i}`),
      undefined,
      SUGGESTIONS,
      { field: 'city' }
    );
    expect(bare.liste).toMatchObject({ total: null, listeComplete: false, elementsRecus: 20 });
  });

  it('sous le plafond : le comportement ordinaire reste', async () => {
    const result = await read({ success: true, data: rows(49) }, undefined, RECIPIENTS);
    expect(result.liste).toMatchObject({ total: 49, origineTotal: 'elements_recus', listeComplete: true });
    expect(result.consigne ?? '').not.toContain('plafond');
  });

  it('plusieurs listes ou dictionnaire de listes : le plafond est annoncé à part', async () => {
    const scope = await read(
      { success: true, data: { owners: rows(500), properties: rows(2), entities: [] } },
      undefined,
      SCOPE
    );
    expect(scope.plafonds).toEqual([
      {
        cle: 'data.owners',
        plafond: 500,
        elementsRecus: 500,
        total: null,
        origineTotal: 'inconnu',
        listeComplete: false
      }
    ]);
    expect(scope.consigne).toContain('plafond');
    expect(size(scope)).toBeLessThanOrEqual(MAX_MODEL_JSON_CHARS);

    const days = { '2026-01-01': rows(1200), '2026-01-02': rows(800) };
    expect(reachedCaps(CALENDAR, { success: true, data: days })).toEqual([
      { cle: 'data', plafond: 2000, elementsRecus: 2000 }
    ]);
    expect(reachedCaps(CALENDAR, { success: true, data: { '2026-01-01': rows(3) } })).toEqual([]);
  });

  it('plafond selon la demande, et le total du serveur l’emporte', async () => {
    expect(reachedCaps(CLAIMS, { data: rows(200) })).toHaveLength(1);
    expect(reachedCaps(CLAIMS, { data: rows(200) }, { limit: 300 })).toEqual([]);
    expect(reachedCaps(CLAIMS, { data: rows(10) }, { limit: 10 })).toHaveLength(1);
    expect(reachedCaps(CLAIMS, { data: rows(10) }, { page: 1, limit: 10 })).toEqual([]);

    const result = await read(
      { success: true, data: rows(50), pagination: { total: 50, page: 1, limit: 50 } },
      undefined,
      RECIPIENTS
    );
    expect(result.liste).toMatchObject({ total: 50, origineTotal: 'serveur', listeComplete: true });
    expect(result.consigne ?? '').not.toContain('plafond');
  });
});

describe('call_read — listes plafonnées de la copropriété', () => {
  const S = 'GET /api/tenants/:tenantId/syndics/:syndicId';
  const MEETINGS = `${S}/assemblees`;
  const ACCOUNTS = `${S}/comptabilite/comptes`;
  const LOTS = `${S}/lots`;

  it('assemblées : 20 par défaut, et le total de la forme paginée l’emporte', async () => {
    expect(reachedCaps(MEETINGS, { data: rows(20) })).toHaveLength(1);
    expect(reachedCaps(MEETINGS, { data: rows(19) })).toEqual([]);
    expect(reachedCaps(MEETINGS, { data: rows(20) }, { limit: 100 })).toEqual([]);

    const bare = await read({ success: true, data: rows(20) }, undefined, MEETINGS, { syndicId: 's1' });
    expect(bare.liste).toMatchObject({ total: null, listeComplete: false, elementsRecus: 20 });

    const paged = await read(
      { success: true, data: rows(20), pagination: { total: 20, page: 1, limit: 20, totalPages: 1 } },
      { paginated: 'true' },
      MEETINGS,
      { syndicId: 's1' }
    );
    expect(paged.liste).toMatchObject({ total: 20, origineTotal: 'serveur', listeComplete: true });
  });

  it.each([
    ['comptes', ACCOUNTS, 100],
    ['lots', LOTS, 50]
  ])('%s : plafond seulement avec `limit`', (_nom, id, max) => {
    expect(reachedCaps(id, { data: rows(300) })).toEqual([]);
    expect(reachedCaps(id, { data: rows(10) }, { limit: 10 })).toEqual([
      { cle: 'data', plafond: 10, elementsRecus: 10 }
    ]);
    expect(reachedCaps(id, { data: rows(9) }, { limit: 10 })).toEqual([]);
    expect(reachedCaps(id, { data: rows(max) }, { limit: max })).toHaveLength(1);
  });
});

describe('reduceForModel — sans liste désignée', () => {
  it('l’aperçu texte respecte le budget même avec un texte très échappé', () => {
    const value = Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`k${i}`, rows(2, { q: '"'.repeat(80) })]));
    const { data, truncated } = reduceForModel(value, 600);
    expect(truncated).toBe(true);
    expect(size(data)).toBeLessThanOrEqual(600);
  });
});
