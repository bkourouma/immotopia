/**
 * Coupure de ligne des PDF, y compris pour le chinois, qui s'écrit sans espace.
 *
 * Un texte se découpe en unités insécables : un mot entier entre espaces, et,
 * à l'intérieur d'un mot qui contient du chinois, un caractère à la fois. Une
 * ponctuation fermante (« 。 », « ） ») reste collée à ce qui précède, une
 * ponctuation ouvrante (« （ ») à ce qui suit. Sans caractère chinois ou
 * japonais, le résultat est celui de `text.split(/\s+/)`.
 */

/** Caractères pleine chasse, entre lesquels une ligne peut se couper sans espace. */
const WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Bopomofo}\u3000-\u303F\uFF00-\uFFEF]/u;

/** Jamais en début de ligne. */
const NO_LINE_START = new Set('、。，．：；？！）］｝」』】〕〉》〗〙〛｠”’…—～·・々ー％‰℃°' + ',.:;?!)]}%»›');

/** Jamais en fin de ligne. */
const NO_LINE_END = new Set('（［｛「『【〔〈《〖〘〚｟“‘￥＄＃' + '([{$¥€£#«‹');

const COMBINING = /\p{M}/u;

export interface LineBreakUnit {
  text: string;
  /** Vrai si une espace séparait cette unité de la précédente. */
  spaceBefore: boolean;
}

function canBreakBetween(before: string, after: string): boolean {
  if (!WIDE.test(before) && !WIDE.test(after)) return false;
  return !NO_LINE_START.has(after) && !NO_LINE_END.has(before) && !COMBINING.test(after);
}

/** Découpe un texte en unités insécables (voir l'en-tête du fichier). */
export function lineBreakUnits(text: string): LineBreakUnit[] {
  const units: LineBreakUnit[] = [];
  for (const word of text.split(/\s+/)) {
    if (!word) continue;
    let spaceBefore = units.length > 0;
    if (!WIDE.test(word)) {
      units.push({ text: word, spaceBefore });
      continue;
    }
    let current = '';
    let previous = '';
    for (const char of word) {
      if (current && canBreakBetween(previous, char)) {
        units.push({ text: current, spaceBefore });
        spaceBefore = false;
        current = '';
      }
      current += char;
      previous = char;
    }
    units.push({ text: current, spaceBefore });
  }
  return units;
}

/** Ajoute une unité à une ligne, avec l'espace d'origine s'il y en avait une. */
export function appendUnit(line: string, unit: LineBreakUnit): string {
  return line ? `${line}${unit.spaceBefore ? ' ' : ''}${unit.text}` : unit.text;
}

/**
 * Coupe un texte en lignes acceptées par `fits`. Une unité trop large occupe sa
 * propre ligne : à l'appelant de la tronquer. Au-delà de `maxLines`, la dernière
 * ligne porte tout le reste du texte, pour que `truncate` l'abrège.
 */
export function wrapUnits(text: string, fits: (line: string) => boolean, maxLines = Infinity): string[] {
  const lines: string[] = [];
  let current = '';
  for (const unit of lineBreakUnits(text)) {
    const candidate = appendUnit(current, unit);
    if (!current || lines.length + 1 >= maxLines || fits(candidate)) {
      current = candidate;
      continue;
    }
    lines.push(current);
    current = unit.text;
  }
  if (current) lines.push(current);
  return lines;
}
