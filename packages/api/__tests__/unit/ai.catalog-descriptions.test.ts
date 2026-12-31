/**
 * Descriptions françaises du catalogue : toute lecture est décrite, aucun paramètre inventé.
 *
 * Part du catalogue commité : `ai.catalog.test.ts` garantit qu'il est identique à ce que
 * produit la pile Express réelle (résumés et paramètres compris).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { getCatalogEntries } from '../../src/lib/ai/gateway/catalog';
import { CATALOG_DESCRIPTIONS, DESCRIPTION_SOURCES } from '../../src/lib/ai/gateway/catalog-descriptions';
import { QUERY_KEY_PATTERN } from '../../src/lib/ai/gateway/request-utils';

const SRC = join(__dirname, '../../src');
const readable = getCatalogEntries().filter(entry => entry.method === 'GET' && !entry.sensitive);
const described = Object.entries(CATALOG_DESCRIPTIONS);

describe('descriptions du catalogue', () => {
  it('toute route GET lisible a un résumé français, recopié dans le catalogue', () => {
    expect(readable.length).toBeGreaterThan(300);
    const missing = readable.filter(entry => !CATALOG_DESCRIPTIONS[entry.id]).map(entry => entry.id);
    expect(missing).toEqual([]);
    const stale = readable
      .filter(entry => entry.summary !== CATALOG_DESCRIPTIONS[entry.id]!.summary)
      .map(entry => entry.id);
    expect(stale).toEqual([]);
  });

  it('aucune clé orpheline ni définie deux fois', () => {
    const ids = new Set(getCatalogEntries().map(entry => entry.id));
    expect(described.map(([id]) => id).filter(id => !ids.has(id) || !id.startsWith('GET '))).toEqual([]);
    const count = DESCRIPTION_SOURCES.reduce((sum, source) => sum + Object.keys(source).length, 0);
    expect(count).toBe(described.length);
  });

  it('noms de paramètres valides et uniques, jamais tenantId, énumérations non vides', () => {
    const offenders: string[] = [];
    for (const [id, { query }] of described) {
      if (new Set(query.map(param => param.name)).size !== query.length) offenders.push(`${id} : doublon`);
      for (const param of query) {
        if (!QUERY_KEY_PATTERN.test(param.name) || /^tenant_?id$/i.test(param.name)) {
          offenders.push(`${id} : ${param.name}`);
        }
        if (param.type === 'enum' && !param.values?.length) offenders.push(`${id} : ${param.name} sans valeur`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('chaque paramètre déclaré à la main est lu par un fichier `source` existant', () => {
    const offenders: string[] = [];
    for (const [id, { query, source }] of described) {
      const manual = query.filter(param => !param.zod);
      if (manual.length === 0) continue;
      const files = (source ?? []).map(file => join(SRC, file));
      if (files.length === 0 || !files.every(file => existsSync(file))) {
        offenders.push(`${id} : source absente ou introuvable`);
        continue;
      }
      const text = files.map(file => readFileSync(file, 'utf8')).join('\n');
      for (const param of manual) {
        if (!new RegExp(`\\b${param.name}\\b`).test(text)) offenders.push(`${id} : ${param.name}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('le catalogue n’écrit que nom, type et valeurs', () => {
    for (const entry of getCatalogEntries()) {
      for (const param of entry.query ?? []) {
        expect(Object.keys(param).filter(key => !['name', 'type', 'values'].includes(key))).toEqual([]);
      }
    }
  });

  it('les descriptions ne sont jamais chargées à l’exécution (générateur et tests seulement)', () => {
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap(name => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? walk(path) : path.endsWith('.ts') ? [path] : [];
      });
    const importers = walk(SRC).filter(file =>
      /^import (?!type\b)[^;]*?from '[^']*\/(catalog-builder|catalog-descriptions)';/m.test(readFileSync(file, 'utf8'))
    );
    expect(importers.map(file => file.replace(/\\/g, '/').split('/src/')[1])).toEqual([
      'lib/ai/gateway/catalog-builder.ts'
    ]);
  });
});
