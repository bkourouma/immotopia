import { t } from '../../../../i18n';
import { refuse, shown } from './refusal';
import { QUERY_MAX_CHARS } from './types';

/**
 * Contrôle AVANT l'analyse. Le parseur (nearley) coûte cher sur une entrée
 * profonde, et certaines constructions le rendent exponentiel : huit
 * `VALUES (` imbriqués épuisent la mémoire du processus. On découpe donc
 * d'abord le texte en jetons connus, on borne leur nombre et leur profondeur,
 * et on écarte les constructions refusées. Le parseur ne reçoit que ces jetons,
 * séparés par une espace : son découpage ne peut pas différer du nôtre.
 */

const MAX_TOKENS = 1_000;
const MAX_DEPTH = 10;
export const MAX_TEXT = 200;
/** Au-delà, un nombre JavaScript perdrait des chiffres en silence. */
const MAX_DIGITS = 15;

const TOKEN = /\s+|'(?:[^']|'')*'|"[^"]+"|[A-Za-z_][A-Za-z0-9_]*|\d+(?:\.\d*)?|\.\d+|<=|>=|<>|!=|::|[-+*/=<>(),.;]/y;

const sets = () =>
  t('UNION, INTERSECT et EXCEPT ne sont pas acceptés : fais une requête par résultat, ou utilise OR et IN.');
const joins = () =>
  t(
    'Seuls INNER JOIN et LEFT JOIN sont acceptés, avec une condition ON : écris « JOIN vue v ON v.colonne = u.colonne ».'
  );
const casts = () =>
  t(
    'Les conversions de type (CAST, ::) ne sont pas acceptées : utilise la colonne telle quelle, et écris une date entre apostrophes.'
  );
const lists = () => t('ANY, ALL, SOME et ARRAY ne sont pas acceptés : utilise IN (…).');
const writes = () => t('Seule une lecture est possible : la requête doit être un seul SELECT.');

const REFUSED_WORDS: ReadonlyMap<string, () => string> = new Map([
  ['union', sets],
  ['intersect', sets],
  ['except', sets],
  ['with', () => t('WITH n’est pas accepté : écris la sous-requête directement dans FROM (…) alias.')],
  ['case', () => t('CASE n’est pas accepté : utilise un agrégat avec FILTER (WHERE …), ou coalesce.')],
  ['cast', casts],
  ['array', lists],
  ['any', lists],
  ['some', lists],
  ['all', lists],
  ['lateral', joins],
  ['cross', joins],
  ['natural', joins],
  ['right', joins],
  ['full', joins],
  ['using', joins],
  ['for', () => t('FOR n’est pas accepté : la requête est une simple lecture.')],
  ['fetch', () => t('FETCH n’est pas accepté : utilise LIMIT.')],
  ['window', () => t('Les fenêtres (OVER, WINDOW) ne sont pas acceptées : utilise GROUP BY.')],
  ['similar', () => t('Seuls LIKE et ILIKE sont acceptés pour chercher un texte.')],
  ['collate', () => t('COLLATE n’est pas accepté.')],
  ['into', writes],
  ['returning', writes]
]);

/** Mots courants comme nom de colonne, refusés seulement devant une parenthèse. */
const REFUSED_CALLS: ReadonlyMap<string, () => string> = new Map([
  ['values', () => t('VALUES n’est pas accepté : une requête lit une vue.')],
  ['over', () => t('Les fenêtres (OVER, WINDOW) ne sont pas acceptées : utilise GROUP BY.')]
]);

export const tooComplex = () =>
  refuse(t('Requête trop longue ou trop imbriquée : simplifie-la ou découpe-la en plusieurs questions.'));

function checkNumber(token: string, next: string | undefined): void {
  if (next !== undefined && /[A-Za-z0-9_.]/.test(next))
    refuse(t('Nombre mal écrit près de « {{near}} » : écris-le en chiffres, sans exposant.', { near: shown(token) }));
  if (token.replace(/^[0.]+|\./g, '').length > MAX_DIGITS)
    refuse(t('Nombre trop long : {{max}} chiffres au plus.', { max: MAX_DIGITS }));
}

function checkText(token: string, before: string | undefined): void {
  // E'…', U&'…', B'…' : le contenu ne se lirait pas comme il est écrit.
  if (before !== undefined && /[A-Za-z0-9_]/.test(before) && !/^'\d{4}-/.test(token))
    refuse(t('Écris un texte simplement entre apostrophes, sans préfixe.'));
  if (token.length - 2 > MAX_TEXT) refuse(t('Texte trop long : {{max}} caractères au plus.', { max: MAX_TEXT }));
}

function tokenAt(source: string, position: number): string {
  if (source.startsWith('--', position) || source.startsWith('/*', position))
    refuse(t('Les commentaires ne sont pas acceptés dans la requête.'));
  TOKEN.lastIndex = position;
  const token = TOKEN.exec(source)?.[0];
  if (token !== undefined) return token;
  const character = String.fromCodePoint(source.codePointAt(position) ?? 0);
  if (character === "'" || character === '"') refuse(t('Apostrophe ou guillemet non fermé.'));
  return refuse(t('Caractère non accepté : « {{character}} ».', { character: shown(character) }));
}

/** Jetons de la requête, sans espaces ni point-virgule final. */
export function scan(source: string): string[] {
  if (typeof source !== 'string' || !source.trim()) refuse(writes());
  if (source.length > QUERY_MAX_CHARS)
    refuse(t('Requête trop longue : {{max}} caractères au plus.', { max: QUERY_MAX_CHARS }));
  // Octet nul et demi-caractères : la base les refuserait à l'exécution.
  if (/\0|[\ud800-\udfff]/u.test(source)) refuse(t('La requête contient un caractère invalide.'));

  const tokens: string[] = [];
  let depth = 0;
  for (let position = 0; position < source.length;) {
    const token = tokenAt(source, position);
    const end = position + token.length;
    if (/^\s/.test(token)) {
      position = end;
      continue;
    }
    if (tokens[tokens.length - 1] === ';' && token !== ';')
      refuse(t('Une seule instruction est acceptée : retire ce qui suit le point-virgule.'));
    if (/^(\d|\.\d)/.test(token)) checkNumber(token, source[end]);
    if (token[0] === "'") checkText(token, position ? source[position - 1] : undefined);
    if (/^[A-Za-z_]/.test(token)) {
      const reason = REFUSED_WORDS.get(token.toLowerCase());
      if (reason && tokens[tokens.length - 1] !== '.') refuse(reason());
    }
    if (token === '(') {
      if (++depth > MAX_DEPTH) tooComplex();
      const reason = REFUSED_CALLS.get((tokens[tokens.length - 1] ?? '').toLowerCase());
      if (reason) refuse(reason());
    }
    if (token === ')' && --depth < 0) refuse(t('Parenthèse fermante en trop.'));
    tokens.push(token);
    if (tokens.length > MAX_TOKENS) tooComplex();
    position = end;
  }
  if (depth) refuse(t('Parenthèse non fermée.'));
  while (tokens[tokens.length - 1] === ';') tokens.pop();
  if (tokens[0]?.toLowerCase() !== 'select') refuse(writes());
  return tokens;
}
