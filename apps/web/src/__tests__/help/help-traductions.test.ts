import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { HELP_MODULES, helpLoaders } from '../../help/content/index';
import { getHelpEntry, resetHelpRegistryForTests } from '../../help/registry';
import type { HelpEntry, HelpModule } from '../../help/types';

/**
 * Parite des traductions facultatives de l'aide (es, zh, wo) avec le francais.
 * Generique : tout module qui recoit un `<langue>.ts` est controle d'office.
 */

const LANGS = ['es', 'zh', 'wo'] as const;
const CONTENT = path.resolve(__dirname, '../../help/content');

/** Champs techniques : jamais traduits. */
const IDENTICAL = new Set(['id', 'kind', 'value', 'key', 'helpId', 'to', 'target', 'feature', 'autoStart']);

const hasContent = (module: HelpModule, lang: string) => fs.existsSync(path.join(CONTENT, module, `${lang}.ts`));

const translated = HELP_MODULES.flatMap(module =>
  LANGS.filter(lang => hasContent(module, lang)).map(lang => [module, lang] as const)
);

async function load(module: HelpModule, lang: 'fr' | (typeof LANGS)[number]): Promise<HelpEntry[]> {
  return (await helpLoaders[module][lang]!()).default;
}

/** Ecarts de structure entre la fiche francaise et sa traduction. */
function differences(fr: unknown, other: unknown, at: string, name: string, out: string[]): string[] {
  if (name === 'keywords') {
    if (!Array.isArray(other) || other.length === 0) out.push(`${at} : keywords vide ou absent`);
  } else if (Array.isArray(fr)) {
    if (!Array.isArray(other)) out.push(`${at} : tableau attendu`);
    else if (other.length !== fr.length) out.push(`${at} : ${other.length} elements au lieu de ${fr.length}`);
    else fr.forEach((item, i) => differences(item, other[i], `${at}[${i}]`, name, out));
  } else if (fr !== null && typeof fr === 'object') {
    if (other === null || typeof other !== 'object' || Array.isArray(other)) out.push(`${at} : objet attendu`);
    else {
      const a = fr as Record<string, unknown>;
      const b = other as Record<string, unknown>;
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (!(key in b)) out.push(`${at}.${key} : cle absente`);
        else if (!(key in a)) out.push(`${at}.${key} : cle en trop`);
        else differences(a[key], b[key], `${at}.${key}`, key, out);
      }
    }
  } else if (typeof other !== typeof fr) {
    out.push(`${at} : type ${typeof other} au lieu de ${typeof fr}`);
  } else if (IDENTICAL.has(name) && other !== fr) {
    out.push(`${at} : « ${String(other)} » au lieu de « ${String(fr)} »`);
  }
  return out;
}

afterEach(() => {
  resetHelpRegistryForTests();
});

describe("traductions de l'aide : fichiers et chargeurs", () => {
  it.each(HELP_MODULES.flatMap(module => LANGS.map(lang => [module, lang] as const)))(
    '%s / %s : un contenu si et seulement si un chargeur',
    (module, lang) => {
      expect(Boolean(helpLoaders[module][lang])).toBe(hasContent(module, lang));
    }
  );

  it.each(LANGS)('portails est traduit en %s', lang => {
    expect(hasContent('portails', lang)).toBe(true);
    expect(helpLoaders.portails[lang]).toBeDefined();
  });
});

describe("traductions de l'aide : parite avec le francais", () => {
  it.each(translated)('%s / %s : memes fiches, meme structure', async (module, lang) => {
    const [fr, other] = await Promise.all([load(module, 'fr'), load(module, lang)]);
    const frIds = fr.map(entry => entry.id);
    const ids = other.map(entry => entry.id);
    const missing = frIds.filter(id => !ids.includes(id));
    const extra = ids.filter(id => !frIds.includes(id));
    expect({ missing, extra }, `id manquants : ${missing.join(', ')} ; en trop : ${extra.join(', ')}`).toEqual({
      missing: [],
      extra: []
    });
    expect(ids).toEqual(frIds);

    const problems = fr.flatMap((entry, i) => differences(entry, other[i], entry.id, '', []));
    expect(problems, problems.join('\n')).toEqual([]);
  });
});

describe("traductions de l'aide : repli", () => {
  it.each(LANGS)('%s : une fiche portails traduite n’est pas un repli', async lang => {
    const [first] = await load('portails', 'fr');
    expect(await getHelpEntry(first.id, lang)).toMatchObject({ language: lang, fallback: false });
  });

  it.each(LANGS)('%s : un module non traduit se replie sur le francais', async lang => {
    const module = HELP_MODULES.find(name => !helpLoaders[name][lang]);
    // Quand tous les modules seront traduits, il n'y aura plus de repli a controler.
    if (!module) return;
    const [first] = await load(module, 'fr');
    expect(await getHelpEntry(first.id, lang)).toMatchObject({ language: 'fr', fallback: true });
  });
});
