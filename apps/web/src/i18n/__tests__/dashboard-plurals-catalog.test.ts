import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Pluriels du tableau de bord (BUG-2026-11-30-009).
 *
 * Le pluriel y était fabriqué en injectant un « s » dans la clé
 * (`échéance{{value}}`) : correct en français et en anglais, il produisait en
 * arabe « قسطs ». Chaque forme a désormais sa propre clé, donc sa propre
 * traduction. Le test garde les catalogues : pour chaque clé, la traduction
 * arabe existe, n'est pas le français et ne colle aucune lettre latine à un
 * mot arabe.
 */

const LOCALES_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'locales');

const CLES = [
  '{{count}} échéance',
  '{{count}} échéances',
  '{{count}} échéance en retard',
  '{{count}} échéances en retard',
  '{{declarations}} déclaration à valider',
  '{{declarations}} déclarations à valider',
  '{{nombre}} ticket en cours de traitement',
  '{{nombre}} tickets en cours de traitement',
  '{{published}} publié',
  '{{published}} publiés',
  '{{syndicates}} copropriété · {{lots}} lots',
  '{{syndicates}} copropriétés · {{lots}} lots',
  '{{total}} transaction suivie',
  '{{total}} transactions suivies',
  'Affaires par étape · {{count}} perdue',
  'Affaires par étape · {{count}} perdues',
  'contact',
  'contacts'
];

const ANCIENNES_CLES = [
  '{{count}} échéance{{value}}',
  '{{count}} échéance{{value}} en retard',
  '{{declarations}} déclaration{{value}} à valider',
  '{{nombre}} ticket{{s}} en cours de traitement',
  '{{published}} publié{{value}}',
  '{{syndicates}} copropriété{{value}} · {{lots}} lots',
  'Affaires par étape · {{count}} perdue{{value}}'
];

function catalogue(langue: 'en' | 'ar'): Record<string, string> {
  return JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, langue, 'common.json'), 'utf8'));
}

const variables = (texte: string) => (texte.match(/\{\{\w+\}\}/g) ?? []).sort();

describe('pluriels du tableau de bord — catalogues', () => {
  const en = catalogue('en');
  const ar = catalogue('ar');

  it.each(CLES)('arabe : « %s » est traduit, sans lettre latine collée à un mot arabe', cle => {
    const valeur = ar[cle];
    expect(typeof valeur).toBe('string');
    expect(valeur.trim()).not.toBe('');
    expect(valeur).not.toBe(cle);
    expect(valeur).not.toMatch(/[؀-ۿ][A-Za-z]/);
    expect(variables(valeur)).toEqual(variables(cle));
  });

  it.each(CLES)('anglais : « %s » est traduit', cle => {
    const valeur = en[cle];
    expect(typeof valeur).toBe('string');
    expect(valeur.trim()).not.toBe('');
    expect(variables(valeur)).toEqual(variables(cle));
  });

  it.each(ANCIENNES_CLES)('l’ancienne clé à « s » injecté « %s » a disparu', cle => {
    expect(cle in en).toBe(false);
    expect(cle in ar).toBe(false);
  });
});
