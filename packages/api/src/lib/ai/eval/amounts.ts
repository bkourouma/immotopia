/**
 * Nombres, montants, pourcentages, dates et téléphones lus dans un texte normalisé
 * (minuscules, sans accents). Fonctions pures, utilisées par le classement du banc.
 */

const MONTHS = [
  'janvier',
  'fevrier',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'aout',
  'septembre',
  'octobre',
  'novembre',
  'decembre'
];
const MONTH_PATTERN = MONTHS.join('|');
const NUMBER = '\\d{1,3}(?:[ .]\\d{3})+(?!\\d)(?:,\\d+)?|\\d+(?:[.,]\\d+)?';

/** FCFA, XOF, F CFA et CFA sont la même devise. L'ordre compte : « franc guinéen » avant « franc ». */
const UNITS: Array<[code: string, pattern: string]> = [
  ['GNF', 'francs? guineens?|gnf'],
  ['XAF', 'xaf'],
  ['XOF', 'fcfa|f ?cfa|xof|cfa|francs?(?: cfa)?|f'],
  ['EUR', '€|euros?|eur'],
  ['USD', '\\$|usd|dollars?( americains?)?']
];
const UNIT = `(?:${UNITS.map(([, pattern]) => pattern).join('|')})(?![a-z0-9'])`;

/** Code de la devise écrite (« F CFA », « € »…), `null` si ce n'est pas une devise. */
export function currencyCode(unit: string | null | undefined): string | null {
  if (!unit) return null;
  const text = unit.trim().toLowerCase();
  const found = UNITS.find(([, pattern]) => new RegExp(`^(?:${pattern})$`).test(text));
  return found ? found[0] : text.toUpperCase();
}

/** Devise écrite dans un libellé (« Montant (EUR) »). */
export function currencyIn(label: string): string | null {
  const match = new RegExp(`(?<![a-z'])${UNIT}`).exec(label.toLowerCase());
  return match ? currencyCode(match[0]) : null;
}

// --- Nombres en toutes lettres ---------------------------------------------

const UNITS_IN_WORDS: Record<string, number> = {
  un: 1,
  une: 1,
  deux: 2,
  trois: 3,
  quatre: 4,
  cinq: 5,
  six: 6,
  sept: 7,
  huit: 8,
  neuf: 9,
  dix: 10,
  onze: 11,
  douze: 12,
  treize: 13,
  quatorze: 14,
  quinze: 15,
  seize: 16,
  vingt: 20,
  vingts: 20,
  trente: 30,
  quarante: 40,
  cinquante: 50,
  soixante: 60,
  cent: 100,
  cents: 100,
  mille: 1e3,
  million: 1e6,
  millions: 1e6,
  milliard: 1e9,
  milliards: 1e9
};
const NUMBER_WORD = Object.keys(UNITS_IN_WORDS)
  .sort((a, b) => b.length - a.length)
  .join('|');
const NUMBER_WORDS = new RegExp(
  `(?<![a-z0-9'])(?:${NUMBER_WORD})(?:(?:[ -]|(?: |-)et(?: |-)(?=(?:une?|onze)(?![a-z])))(?:${NUMBER_WORD}))*(?![a-z0-9])`,
  'g'
);

/** Valeur d'une suite de mots (« deux cent quarante ») ; `null` si elle n'est pas un nombre. */
function valueOfWords(words: string[]): number | null {
  let total = 0;
  let group = 0;
  for (const word of words) {
    const value = UNITS_IN_WORDS[word];
    if (value >= 1e3) {
      total += (group || 1) * value;
      group = 0;
    } else if (value === 100) {
      if (group > 9) return null;
      group = (group || 1) * 100;
    } else if (value === 20 && group % 100 === 4) {
      group += 76;
    } else {
      // « soixante-dix », « vingt-deux » : on n'ajoute qu'à une dizaine ronde.
      const tens = group % 100;
      if (tens !== 0 && (tens % 10 !== 0 || value > 16 || (value > 9 && tens !== 60 && tens !== 80))) return null;
      group += value;
    }
  }
  return total + group;
}

/** « douze » → « 12 », « pour cent » → « % ». « un », « une » et « neuf » isolés sont ambigus : laissés. */
export function wordsToDigits(text: string): string {
  return text.replace(/(?<![a-z])pour ?cents?(?![a-z])/g, '%').replace(NUMBER_WORDS, (match, offset: number) => {
    const words = match.split(/[ -]/).filter(word => word !== 'et');
    const before = text.slice(0, offset);
    if (words.length === 1 && /^une?$/.test(match)) return match;
    if (match === 'neuf' && !/(?:^|\b(?:a|avez|avons|ont|compte|reste|sont|les|trouve|etes)|[:,.]) $|^$/.test(before)) {
      return match;
    }
    // « 3 millions » : l'échelle suit déjà un nombre écrit en chiffres.
    if (/\d ?$/.test(before)) return match;
    const value = valueOfWords(words);
    return value === null ? match : String(value);
  });
}

// --- Ce qui n'est pas une quantité -----------------------------------------

const PHONE = /(?<![\d.,])(?:\+|00)?\d{2,3}(?:[ .-]?\d{2}){4,6}(?!\d)|(?<![\d.,])\d{2}(?:[ .-]\d{2}){3,4}(?!\d)/g;

/** Numéros de téléphone (8 chiffres ou plus), chiffres seuls. */
export function parsePhones(text: string): string[] {
  return [...text.matchAll(PHONE)].map(match => match[0].replace(/\D/g, '')).filter(digits => digits.length >= 8);
}

/** Même numéro, indicatif du pays écrit ou non. */
export function samePhone(a: string, b: string): boolean {
  const [short, long] = [a, b].map(v => v.replace(/\D/g, '').replace(/^00/, '')).sort((x, y) => x.length - y.length);
  return short.length >= 8 && long.endsWith(short) && long.length - short.length <= 3;
}

const pad = (value: string | number): string => String(value).padStart(2, '0');

/** Dates complètes du texte, au format AAAA-MM-JJ. */
export function parseDates(text: string): string[] {
  const found: string[] = [];
  for (const [, y, m, d] of text.matchAll(/(?<!\d)(\d{4})-(\d{2})-(\d{2})/g)) found.push(`${y}-${m}-${d}`);
  for (const [, d, m, y] of text.matchAll(/(?<!\d)(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?!\d)/g)) {
    found.push(`${y}-${pad(m)}-${pad(d)}`);
  }
  for (const [, d, month, y] of text.matchAll(
    new RegExp(`(?<!\\d)(\\d{1,2})(?:er)? (${MONTH_PATTERN}) (\\d{4})(?!\\d)`, 'g')
  )) {
    found.push(`${y}-${pad(MONTHS.indexOf(month) + 1)}-${pad(d)}`);
  }
  return [...new Set(found)];
}

/** Retire ce qui n'est pas une quantité : dates, références, heures, téléphones, rangs, numéros de lot. */
export function withoutNoise(text: string): string {
  return text
    .replace(/\b\d{4}-\d{2}(?:-\d{2}(?:t[\d:.]+z?)?)?\b/g, ' ')
    .replace(/\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/g, ' ')
    .replace(/\b\d{1,2}\/\d{4}\b/g, ' ')
    .replace(new RegExp(`\\b(?:\\d{1,2}(?:er)? )?(?:${MONTH_PATTERN})(?: \\d{4})?\\b`, 'g'), ' ')
    .replace(/\b[a-z]+(?:[-/][a-z0-9]+)*[-/]\d+(?:[-/][a-z0-9]+)*/g, ' ')
    .replace(PHONE, match => (match.replace(/\D/g, '').length >= 8 ? ' ' : match))
    .replace(/\b\d{1,2} ?h ?\d{0,2}\b/g, ' ')
    .replace(/\b\d+(?:er|ere|e|eme|nd|nde)\b/g, ' ')
    .replace(/(?:\b(?:lot|numero|batiment|appartement|villa|studio|etage|bloc|porte|page|etape|article)|n°) ?\d+/g, ' ')
    .replace(/\b(?:19|20)\d{2}\b(?! ?(?:%|f\b|fcfa|xof|€|f cfa))/g, ' ');
}

// --- Nombres ---------------------------------------------------------------

export interface Numeral {
  kind: 'count' | 'money' | 'percent';
  value: number;
  /** Écart admis du fait de l'arrondi (« 1,25 million »), 0 pour un nombre exact. */
  rounding: number;
  /** Devise écrite à côté du nombre, `null` sans unité. */
  currency: string | null;
  start: number;
  end: number;
}

const SCALES: Record<string, number> = {
  mille: 1e3,
  k: 1e3,
  m: 1e6,
  million: 1e6,
  millions: 1e6,
  milliard: 1e9,
  milliards: 1e9
};

/** Nombres d'un texte déjà débarrassé du bruit (`withoutNoise`). */
export function parseNumerals(clean: string): Numeral[] {
  const pattern = new RegExp(
    `(?<![\\d.,])(${NUMBER})(?: ?(milliards?|millions?|mille|k|m(?= ?${UNIT}))(?![a-z0-9]))?`,
    'g'
  );
  const after = new RegExp(`^ ?(?:de |d')?(${UNIT})`);
  // Unité placée avant (« $ 500 », « XOF 500 ») : pas celle du montant précédent.
  const before = new RegExp(`(?<!\\d ?)(?<![a-z])(€|\\$|usd|eur|xof|fcfa|gnf|xaf) ?$`);
  return [...clean.matchAll(pattern)].map(match => {
    let raw = match[1];
    if (/^\d{1,3}(?:[ .]\d{3})+(?:,\d+)?$/.test(raw)) raw = raw.replace(/[ .]/g, '');
    raw = raw.replace(',', '.');
    const scale = match[2] ? SCALES[match[2]] : 1;
    const decimals = raw.split('.')[1]?.length ?? 0;
    const start = match.index ?? 0;
    const numberEnd = start + match[0].length;
    const rest = clean.slice(numberEnd);
    const percent = /^ ?%/.exec(rest);
    const following = percent ? null : after.exec(rest);
    const preceding = percent || following ? null : before.exec(clean.slice(0, start));
    const currency = currencyCode((following ?? preceding)?.[1]);
    return {
      kind: percent ? 'percent' : currency ? 'money' : 'count',
      value: Number((Number(raw) * scale).toFixed(4)),
      rounding: scale > 1 ? scale / 10 ** decimals / 2 : 0,
      currency,
      start: preceding ? start - preceding[0].length : start,
      end: numberEnd + (percent?.[0].length ?? following?.[0].length ?? 0)
    };
  });
}
