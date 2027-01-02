import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import es from '../../i18n/locales/assistant-es.json';
import hi from '../../i18n/locales/assistant-hi.json';
import zh from '../../i18n/locales/assistant-zh.json';

const root = path.resolve(__dirname, '../..');

const sources = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(file);
    return /\.tsx?$/.test(entry.name) ? [file] : [];
  });

// Textes littéraux passés à `t()` par l'écran de l'assistant.
const keys = new Set(
  ['components/copilot', 'pages/assistant']
    .flatMap(dir => sources(path.join(root, dir)))
    .flatMap(file => [...fs.readFileSync(file, 'utf8').matchAll(/\bt\(\s*'((?:[^'\\\n]|\\.)*)'/g)])
    .map(match => match[1].replace(/\\(.)/g, '$1'))
);

describe('catalogues de l’assistant', () => {
  it.each(Object.entries({ es, hi, zh }))('%s : tout texte de l’écran y figure', (_language, catalog) => {
    expect(keys.size).toBeGreaterThan(100);
    const values: Record<string, string> = catalog;
    expect([...keys].filter(key => !values[key])).toEqual([]);
  });
});
