import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Garde-fou de `npm run i18n:extract` : le principe du module (voir
 * `docs/architecture/i18n.md`) est qu'une cle sans traduction retombe sur son
 * texte francais — jamais vide, jamais orpheline en silence. Ce test ne
 * verifie pas la QUALITE d'une traduction (hors de portee d'un test), juste
 * qu'aucune cle n'a ete oubliee et qu'aucun `*.orphans.json` produit par une
 * extraction n'est reste commis par erreur.
 */

const LOCALES_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'locales');
const LANGUAGES = ['en', 'ar'] as const;

describe('catalogues de traduction (en/ar)', () => {
  for (const language of LANGUAGES) {
    const dir = path.join(LOCALES_DIR, language);
    const entries = fs.readdirSync(dir);
    const orphanFiles = entries.filter(name => name.endsWith('.orphans.json'));
    const catalogFiles = entries.filter(name => name.endsWith('.json') && !name.endsWith('.orphans.json'));

    it(`${language} : aucun fichier d'orphelins commis`, () => {
      expect(orphanFiles).toEqual([]);
    });

    it(`${language} : au moins un catalogue present`, () => {
      expect(catalogFiles.length).toBeGreaterThan(0);
    });

    for (const file of catalogFiles) {
      it(`${language}/${file} : toutes les cles ont une traduction`, () => {
        const catalog = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) as Record<string, unknown>;
        const untranslated = Object.entries(catalog)
          .filter(([, value]) => typeof value !== 'string' || value.trim() === '')
          .map(([key]) => key);

        expect(untranslated).toEqual([]);
      });
    }
  }
});

describe('catalogues en cours de traduction (es/zh/wo)', () => {
  for (const language of ['es', 'zh', 'wo'] as const) {
    it(`${language} : aucun fichier d'orphelins commis`, () => {
      const dir = path.join(LOCALES_DIR, language);
      const entries = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
      expect(entries.filter(name => name.endsWith('.orphans.json'))).toEqual([]);
    });
  }
});

describe('catalogue principal et catalogue de l’assistant (es/zh)', () => {
  const read = (...parts: string[]) =>
    JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, ...parts), 'utf8')) as Record<string, string>;

  for (const language of ['es', 'zh'] as const) {
    // Le catalogue principal prime à l'écran : il ne doit pas changer un texte de l'assistant.
    it(`${language} : un texte commun et traduit garde la valeur de l'assistant`, () => {
      const assistant = read(`assistant-${language}.json`);
      const changed = fs
        .readdirSync(path.join(LOCALES_DIR, language))
        .filter(name => name.endsWith('.json'))
        .flatMap(name =>
          Object.entries(read(language, name))
            .filter(([key, value]) => value && assistant[key] && value !== assistant[key])
            .map(([key]) => `${name} : ${key}`)
        );

      expect(changed).toEqual([]);
    });
  }
});

describe('cohérence entre catalogues web d’une même langue', () => {
  // `loadCatalogs` fusionne les modules par `Object.assign` : la dernière valeur gagne en silence.
  for (const language of ['en', 'ar', 'es', 'zh', 'wo'] as const) {
    it(`${language} : une clé n’a qu’une seule valeur`, () => {
      const dir = path.join(LOCALES_DIR, language);
      const seen = new Map<string, { value: string; file: string }>();
      const conflicts: string[] = [];
      for (const file of fs.readdirSync(dir).filter(name => name.endsWith('.json'))) {
        const catalog = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) as Record<string, string>;
        for (const [key, value] of Object.entries(catalog)) {
          if (!value) continue;
          const first = seen.get(key);
          if (!first) seen.set(key, { value, file });
          else if (first.value !== value) conflicts.push(`${key} : ${first.file} / ${file}`);
        }
      }

      expect(conflicts).toEqual([]);
    });
  }
});
