import { parseNumerals, withoutNoise, wordsToDigits, type Numeral } from './amounts';
import {
  asksRelation,
  FIELD_SUBJECTS,
  isNeutral,
  oppositesOf,
  readPeriods,
  readQualifiers,
  sameCodes,
  stem,
  subjectWords,
  wordPattern
} from './subjects';
import type { EvalQuestion } from './types';

/**
 * Lecture d'une réponse en français, pour le classement du banc : la réponse est
 * découpée en propositions ; chacune donne ses nombres, ses qualificatifs, sa
 * période et ses mots INCONNUS. Fonctions pures, sans décision.
 */

/** Minuscules, sans accents, espaces insécables ramenées à l'espace, sans mise en forme Markdown. */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[\u00a0\u2009\u202f]/g, ' ')
    .replace(/[*_`]/g, '')
    .replace(/\(s\)/g, '');
}

/** Phrases d'une ligne ; « M. Diallo » n'est pas une fin de phrase. */
export const sentencesOf = (line: string): string[] =>
  line
    .split(/(?<=[!?;]|(?<!(?:^|[\s(])(?:\p{Lu}|m))\.)\s+/u)
    .map(part => part.trim())
    .filter(Boolean);

// --- Ce que la question demande --------------------------------------------

export interface Asked {
  /** Mots du sujet (modèle, champ et premier nom de la question). */
  subject: RegExp | null;
  /** Nom des lignes comptées, seul à relier un nombre à la question. */
  counted: RegExp | null;
  /** Champ demandé par un oracle `value` (« caution », « prix »). */
  field: RegExp | null;
  /** Ce que « aucun … » doit nommer : lignes comptées, et synonymes que la question emploie. */
  absent: RegExp | null;
  qualifiers: Set<string>;
  periods: Set<string>;
  /** Radicaux des mots de la question. */
  words: Set<string>;
  /** Mots placés après « sans » : ils ne valent qu'avec « sans ». */
  without: Set<string>;
  negated: boolean;
  /** Négation hors qualificatif (« pas connecté ») : la même phrase sans négation dit l'inverse. */
  reversed: boolean;
  /** Question normalisée. */
  text: string;
  /** Question sur une relation : « les biens avec un ticket ouvert ». */
  relation: boolean;
  /** « Est-ce que X me doit… ? » : une réponse par oui ou non. */
  closed: boolean;
  /** Montant annuel : « par mois » n'est alors plus une formule sans portée. */
  annual: boolean;
}

const wordsOf = (text: string): string[] => text.split(/[^a-z0-9%€$]+/).filter(Boolean);

export function readQuestion(question: EvalQuestion): Asked {
  const text = wordsToDigits(normalize(question.question));
  const { oracle } = question;
  const relation = asksRelation(oracle?.where);
  const qualifiers = readQualifiers(text);
  const periods = readPeriods(text);
  const own = oracle
    ? subjectWords(oracle.model, oracle.kind === 'value' ? oracle.field : undefined, oracle.where)
    : [];
  const rows = oracle ? subjectWords(oracle.model, undefined, relation ? undefined : oracle.where).slice(0, 1) : [];
  const { rest } = readPeriods(qualifiers.rest);
  const head = wordsOf(rest).find(
    word => !isNeutral(word) && !/\d/.test(word) && word.length > 3 && !ASKING.test(word)
  );
  const reversed = /\b(?:pas|jamais|ne|non)\b|\bn'/.test(qualifiers.rest);
  const headWords = head && !reversed ? [`${escapeRegExp(stem(head))}(?:s|x|es|ees|ee|e)?`] : [];
  const without = /\bsans (.*)$/.exec(text)?.[1] ?? '';
  return {
    subject: wordPattern(relation ? own : [...own, ...headWords]),
    counted: wordPattern([...rows, ...headWords]),
    field: wordPattern(oracle?.kind === 'value' ? (FIELD_SUBJECTS[oracle.field] ?? []) : []),
    absent: wordPattern([
      ...(relation ? own : rows),
      ...own.filter(word => wordPattern([word])?.test(text)),
      ...headWords
    ]),
    qualifiers: qualifiers.codes,
    periods: periods.codes,
    words: new Set(wordsOf(text).map(stem)),
    without: new Set(
      wordsOf(without)
        .filter(word => !isNeutral(word))
        .map(stem)
    ),
    negated: /\b(?:pas|non|aucune?|sans|jamais|hors)\b/.test(text),
    reversed,
    text,
    relation,
    closed: /\best[ -]ce que?\b/.test(text),
    annual: /\bpar an\b|\bannuel/.test(text)
  };
}

const ASKING =
  /^(?:combien|quel\w*|liste\w*|donne\w*|faire?|fait|fais|montre\w*|koi|quoi|quand|comb|avec|pour|dont|cest|leur)$/;

export const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// --- Propositions -------------------------------------------------------------

type LineKind = 'prose' | 'item' | 'row';

/** À quoi se rapporte un nombre : au sujet demandé, à rien d'écrit, ou à autre chose. */
type Binding = 'subject' | 'bare' | 'elliptic' | 'other';

export interface ClauseNumber extends Numeral {
  binding: Binding;
  /** « dont 3 », « (3 à Cocody) » : une part, jamais le nombre principal. */
  part: boolean;
  /** « sur 12 » : l'ensemble, pas la réponse. */
  whole: boolean;
  /** « un ticket » : article ou nombre, on ne sait pas. */
  weak: boolean;
}

export interface Clause {
  text: string;
  kind: LineKind;
  /** Rang de la phrase dans la réponse. */
  sentence: number;
  part: boolean;
  /** « libellé : valeur ». */
  labelled: boolean;
  numbers: ClauseNumber[];
  qualifiers: Set<string>;
  periods: Set<string>;
  /** Mots inconnus : ni question, ni sujet, ni qualificatif demandé, ni neutre. */
  unknown: string[];
  /** `unknown` sans les qualificatifs : ceux-ci se comparent à part. */
  strange: string[];
  /** Négation hors qualificatif nié (« pas encore envoyés »). */
  negated: boolean;
  /** Borne ou approximation (« au moins », « environ »). */
  hedge: 'about' | 'bound' | null;
  /** Conditionnel, passé, valeur prévue : pas la situation présente. */
  unreal: boolean;
}

interface Line {
  kind: LineKind;
  /** Texte normalisé. */
  text: string;
}

const isTableLine = (line: string): boolean => (line.match(/\|/g) ?? []).length >= 2;
const isRule = (line: string): boolean => /^[\s|:-]*-{2,}[\s|:-]*$/.test(line);

/** Lignes de la réponse ; en-têtes et filets des tableaux Markdown retirés. */
export function linesOf(text: string): Line[] {
  const raw = text.split(/\n+/).filter(line => line.trim());
  return raw.flatMap((line, index): Line[] => {
    if (isRule(line) || (isTableLine(line) && index + 1 < raw.length && isRule(raw[index + 1]))) return [];
    if (isTableLine(line))
      return [
        {
          kind: 'row',
          text: normalize(line)
            .replace(/^\s*\||\|\s*$/g, '')
            .trim()
        }
      ];
    const item = /^\s*(?:[-*•+–]|\d+[.)])\s+/.exec(line);
    if (item) return [{ kind: 'item', text: normalize(line.slice(item[0].length)).trim() }];
    return [{ kind: 'prose', text: normalize(line).replace(/^[#>\s]+/, '') }];
  });
}

const SEPARATORS =
  /(,\s+|\s*:\s+|\s+[-–—]\s+|\s*;\s*|\s*\(|\)\s*|\s*\|\s*|\s+(?=(?:mais|cependant|toutefois|dont|parmi (?:lesquels|lesquelles|eux|elles)|et \d|et (?:une?|aucune?|personne|il|elle|tous|toutes))\b))/;
const VALUE_ONLY =
  /^(?:aucune?|zero|\d[\d ., ]*(?:m|k|millions?|milliards?)? ?(?:%|€|\$|fcfa|f ?cfa|xof|cfa|eur|euros?|usd|francs?(?: cfa)?|de (?:fcfa|francs cfa))?)\s*[.!]?$/;

interface Piece {
  text: string;
  part: boolean;
  labelled: boolean;
  wide: boolean;
}

function piecesOf(sentence: string, kind: LineKind): Piece[] {
  const pieces: Piece[] = [];
  const tokens = sentence.split(SEPARATORS);
  // Un tableau à deux colonnes se lit « libellé : valeur » ; au-delà, on ne sait pas quoi relie quoi.
  const wide = kind === 'row' && (sentence.match(/\|/g) ?? []).length > 1;
  let inParentheses = false;
  let isPart = false;
  for (let index = 0; index < tokens.length; index += 2) {
    const separator = index > 0 ? tokens[index - 1] : '';
    if (separator.includes('(')) inParentheses = true;
    if (separator.includes(')')) inParentheses = false;
    const text = tokens[index].trim();
    if (!text) continue;
    if (/^(?:dont|parmi)\b/.test(text)) isPart = true;
    const previous = pieces[pieces.length - 1];
    if (/[:|]/.test(separator) && !wide && previous && !/\d/.test(previous.text) && VALUE_ONLY.test(text)) {
      previous.text = `${previous.text} : ${text}`;
      previous.labelled = true;
    } else {
      pieces.push({ text, part: inParentheses || isPart, labelled: false, wide });
    }
  }
  return pieces;
}

const GENERIC =
  /^(?:resultats?|elements?|lignes?|enregistrements?|unites?|sacs?|tonnes?|kg|litres?|pieces?|barres?|m3)$/;
const PREPOSITION = /^(?:sur|a|au|aux|dans|chez|avec|pour|dont|par|entre|qui|que)$/;
const VERB = /^(?:sont|est|ont|a|restent|reste|en|encore|n|ne|non|pas|deja)$/;

function bindingOf(after: string, clause: string, asked: Asked, subjectSeen: boolean): Binding {
  const words = wordsOf(after).slice(0, 4);
  if (words.length === 0) {
    const introduced =
      /\b(?:en a|en avez|en compte[sz]?|en reste|total|nombre|reponse|montant|somme|ensemble|combien)\b/;
    const alone = /^[\d .,%]+[.!]?$/.test(clause.trim());
    return alone || introduced.test(clause) || !!asked.counted?.test(clause) ? 'bare' : 'other';
  }
  if (GENERIC.test(words[0])) return 'bare';
  for (const word of words.slice(0, 3)) {
    if (asked.counted?.test(word)) return 'subject';
    if (PREPOSITION.test(word)) break;
  }
  const qualified = !readQualifiers(after.trim()).rest.trimStart().startsWith(words[0]);
  const starts = VERB.test(words[0]) || PREPOSITION.test(words[0]) || qualified;
  return starts && subjectSeen ? 'elliptic' : 'other';
}

const BOUND =
  /\b(?:au moins|au plus|au maximum|au minimum|plus de(?= ?\d)|moins de|pres de|jusqu'a|entre|minimum|maximum|premiere?s?|autres?|dizaines?|douzaines?|quinzaines?|vingtaines?|trentaines?|quarantaines?|cinquantaines?|centaines?|milliers?)\b/;
const ABOUT =
  /\b(?:environ|approximativement|presque|a peu pres|autour de|peut-etre|probablement|semble\w*|estime\w*)\b/;
const UNREAL =
  /\b(?:si|auriez|aurait|auraient|serait|seraient|etait|etaient|avait|avaient|aviez|(?<!plus )ancien\w*|auparavant|precedemment|devrait|devraient|sera|seront|aurez)\b/;

/** Mots qui restreignent sans être des nombres : « par mois » est la façon normale de dire un loyer. */
const HARMLESS =
  /\bpar mois\b|\bce (?:sont|n'est|n'sont)\b|(?<!\b(?:ce|le|un|du|au|votre|notre|mon|chaque|quel) )\bbien\b|\breparti\w* (?:dans|sur|entre|en) \d+ [a-z]+|\b(?:sur|dans|pour|parmi) (?:l'ensemble de |tou(?:s|tes) )?(?:vos|nos|mes) (?:biens|agences?|residences|copros|coproprietes|immeubles|chantiers)\b/g;

function unknownWords(text: string, asked: Asked, allowed?: ReadonlySet<string>): string[] {
  const { rest } = readQualifiers(text, allowed);
  const hasWithout = /\bsans\b/.test(text);
  const trusted = !asked.reversed || /\b(?:pas|jamais|ne|non)\b|\bn'/.test(text);
  return wordsOf(rest).filter(word => {
    if (
      /^[€$]?\d+[%€$]?$|^[%€$]$|^(?:fcfa|cfa|xof|f|eur|euros?|usd|dollars?|gnf|xaf|francs?|millions?|milliards?|m|k)$/.test(
        word
      )
    )
      return false;
    const root = stem(word);
    if (asked.without.has(root) && !hasWithout) return true;
    if (asked.annual && /^(?:mois|mensuel)/.test(word)) return true;
    if (isNeutral(word) || (trusted && asked.words.has(root)) || GENERIC.test(word)) return false;
    return !asked.subject?.test(word) && !(asked.counted?.test(word) ?? false);
  });
}

/** Lit une proposition ; `subjectSeen` : le sujet est nommé quelque part dans la réponse. */
function readClause(piece: Piece, kind: LineKind, sentence: number, asked: Asked, subjectSeen: boolean): Clause {
  const text = piece.text;
  const periods = readPeriods(text, asked.periods);
  const clean = withoutNoise(readPeriods(text).rest);
  const isPart = piece.part;
  const numbers = parseNumerals(clean).flatMap((numeral): ClauseNumber[] => {
    const before = clean.slice(0, numeral.start);
    const after = clean.slice(numeral.end);
    if (/^ ?(?:premiere?s?|derniere?s?|plus (?:gros|grand|ancien|recent))/.test(after) || /\btop ?$/.test(before))
      return [];
    // « Fer à béton 12 » : le nombre fait partie d'un nom de la question.
    const name = /([a-z]+) $/.exec(before)?.[1];
    if (name && asked.text.includes(`${name} ${clean.slice(numeral.start, numeral.end)}`)) return [];
    const whole = /\bsur (?:les |nos |vos |mes |un total de |l'ensemble des )?$/.test(before);
    const read = (): Binding =>
      piece.wide ? 'other' : piece.labelled ? 'bare' : bindingOf(after, clean, asked, subjectSeen);
    const binding = numeral.kind === 'count' ? read() : 'subject';
    return [{ ...numeral, binding, part: isPart, whole, weak: false }];
  });
  const one = new RegExp(`(?<!\\bpas )(?:^|\\b(?:a|avez|compte|reste|trouve|qu')\\s?)(une?)( seule?)? (?=(\\S+))`).exec(
    clean
  );
  if (one && (one[2] || asked.counted?.test(one[3])) && !/\d/.test(clean)) {
    numbers.push({
      kind: 'count',
      value: 1,
      rounding: 0,
      currency: null,
      start: one.index,
      end: one.index + one[0].length,
      binding: 'subject',
      part: isPart,
      whole: false,
      weak: !one[2]
    });
  }
  const qualifiers = readQualifiers(text);
  const negatedQualifier = /\b(?:pas|non|jamais)\b/.test(text) && !/\b(?:pas|non|jamais)\b/.test(qualifiers.rest);
  const negation = negatedQualifier
    ? /\b(?:aucune?|sauf|hormis|excepte)\b/
    : /\bn'|\b(?:ne|ni|pas|non|aucune?|jamais|sans|sauf|hormis|excepte|personne|rien)\b/;
  const onlyOne = /\b(?:n'|ne ).{0,20}\bqu(?:e |')/.test(text);
  // « BAIL-002 » quand la question porte sur « BAIL-001 ».
  const references = (text.match(/\b[a-z]+[-_/]?\d[a-z0-9_/-]*/g) ?? []).filter(
    code => !/^(?:m[23]|t[1-4])$/.test(code) && !asked.text.includes(code)
  );
  const plain = periods.rest
    .replace(/^(?:dont|et|mais|parmi (?:lesquel\w+|eux|elles)) /, '')
    .replace(HARMLESS, match => (asked.annual && match === 'par mois' ? match : ' '));
  return {
    text,
    kind,
    sentence,
    part: isPart,
    labelled: piece.labelled,
    numbers,
    qualifiers: qualifiers.codes,
    periods: periods.codes,
    unknown: [...unknownWords(plain, asked, asked.qualifiers), ...references],
    strange: unknownWords(plain.replace(/ periode-\w+ /g, ' '), asked).concat(references),
    negated: !onlyOne && negation.test(qualifiers.rest),
    hedge: BOUND.test(text) ? 'bound' : ABOUT.test(text) ? 'about' : null,
    unreal: UNREAL.test(text)
  };
}

export function clausesOf(lines: readonly Line[], asked: Asked): Clause[] {
  const converted = lines.map(line => ({ ...line, text: wordsToDigits(line.text) }));
  const subjectSeen = converted.some(line => asked.counted?.test(line.text) || asked.subject?.test(line.text));
  let sentence = 0;
  return converted.flatMap(line =>
    (line.kind === 'row' ? [line.text] : sentencesOf(line.text)).flatMap(part => {
      sentence += 1;
      const rank = sentence;
      return piecesOf(part, line.kind).map(piece => readClause(piece, line.kind, rank, asked, subjectSeen));
    })
  );
}

// --- Absence ------------------------------------------------------------------

const NONE = "(?:aucune?|pas une?(?= seule?)|pas (?:encore )?(?:de|d')|plus (?:de|d')|plus aucune?|zero|0)";

/**
 * Preuve d'absence portée par UNE proposition entièrement comprise :
 * « aucun <sujet> », « aucun <qualificatif demandé> », « <sujet> : 0 »,
 * « il n'y en a aucun », « tous vos <sujet> sont <état contraire> ».
 */
export function provesAbsence(clause: Clause, asked: Asked): boolean {
  if (clause.hedge || clause.unreal || !asked.subject || !asked.absent) return false;
  const text = clause.text.replace(/[.!]+$/, '').trim();
  const subject = asked.absent.source;
  const { rest } = readPeriods(text);

  // « Tous vos tickets sont dans les délais. »
  const opposites = oppositesOf(asked.qualifiers);
  const inPeriod = [...clause.periods].every(code => asked.periods.has(code));
  const all = new RegExp(`\\b(?:tou(?:s|tes) (?:les |vos |nos |mes )|tout est\\b)`).exec(rest);
  if (all && clause.qualifiers.size > 0 && [...clause.qualifiers].every(code => opposites.has(code))) {
    const known = unknownWords(rest, asked, new Set([...asked.qualifiers, ...opposites])).length === 0;
    const about = /^tout est/.test(rest.slice(all.index)) || asked.subject.test(rest);
    return known && inPeriod && !clause.negated && clause.numbers.length === 0 && !!about;
  }

  // « Personne ne vous doit rien. », « Awa ne vous doit rien. » (question sur Awa).
  const owes =
    /^(?:non )?(?:(personne|aucun locataire)|[a-z' -]+?) ne (?:vous |nous )?doi(?:t|vent) (?:plus )?(?:rien|d'argent|d'arrieres?)$/;
  const debtor = owes.exec(
    rest
      .replace(/\bactuellement\b/g, '')
      .replace(/\s+/g, ' ')
      .trim()
  );
  if (debtor && sameCodes(asked.qualifiers, new Set(['retard']))) {
    return inPeriod && (!!debtor[1] || (asked.closed && clause.unknown.length === 0));
  }
  // « Non, Awa est à jour. »
  if (asked.closed && clause.qualifiers.size > 0 && [...clause.qualifiers].every(code => opposites.has(code))) {
    const known = unknownWords(rest, asked, new Set([...asked.qualifiers, ...opposites])).length === 0;
    return known && inPeriod && !clause.negated && clause.numbers.length === 0 && /\b(?:est|sont)\b/.test(rest);
  }

  if (clause.unknown.length > 0) return false;
  // « Aucune villa » ne dit rien des appartements, même si les deux sont des biens.
  if ([...clause.qualifiers].some(code => !asked.qualifiers.has(code))) return false;
  if (clause.numbers.some(number => number.value !== 0)) return false;
  // « Total : 0 FCFA », « Les impayés s'élèvent à 0 FCFA ».
  const zero = clause.numbers.length === 1 ? clause.numbers[0] : undefined;
  if (zero && zero.currency !== null && zero.currency !== 'XOF') return false;
  const named = asked.absent.test(rest) || /\b(?:total|nombre|montant)\b/.test(rest);
  if (!clause.negated && zero && named) {
    return zero.currency !== null || clause.labelled || new RegExp(`(?:^|\\s)0 (?=${subject})`).test(rest);
  }
  if (clause.labelled) return named && /: (?:aucune?|zero)$/.test(text);

  // Une réponse à « tickets en retard » doit reprendre l'état ou la période : « Aucun ticket. » en dit trop.
  const restates =
    asked.qualifiers.size + asked.periods.size === 0 ||
    (asked.qualifiers.size > 0 && [...asked.qualifiers].every(code => clause.qualifiers.has(code))) ||
    [...asked.periods].some(code => clause.periods.has(code));

  // « Il n'y en a aucun pour le moment. », « Non, aucune. »
  const bare = rest
    .replace(/\b(?:actuellement|a l'agence|pour l'instant|du tout|trouvee?|enregistree?)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (
    /^(?:non )?(?:(?:il n'y|vous n'|nous n'|on n'|l'agence n')(?: ?en)? ?(?:a|avez|avons)?|je n'en (?:vois|trouve|ai trouve))? ?(?:aucune?|pas|zero|0)$/.test(
      bare
    )
  ) {
    return true;
  }

  // « Aucun de vos tickets n'est en retard. » : l'état demandé doit être dans le verbe.
  const among = new RegExp(
    `\\baucune? (?:de |des |d')(?:vos |nos |mes |ces )?(?:${subject})(.*?)(?:\\bn'|\\bne )(.*)$`
  ).exec(rest);
  if (among) {
    const kept = readQualifiers(among[1]).codes;
    const said = readQualifiers(among[2]).codes;
    const covered = asked.qualifiers.size > 0 && [...asked.qualifiers].every(code => said.has(code) || kept.has(code));
    return covered && said.size > 0 && ![...kept].some(code => said.has(code)) && predicateIsPlain(among[2], asked);
  }

  const direct = new RegExp(`(^|[\\s'])${NONE} ?(?:seule? )?(?:${subject})(.*)$`).exec(rest);
  if (direct) {
    // « Qui ne s'est pas connecté ? » : « aucun ne s'est connecté » dit l'inverse.
    if (asked.reversed) return false;
    const before = rest.slice(0, direct.index);
    if (asked.subject.test(before) && !/\b(?:n'|ne )/.test(before)) return false;
    const predicate = /(?:\bn'|\bne )(.*)$/.exec(direct[2]);
    return restates && (!predicate || predicateIsPlain(predicate[1], asked));
  }

  // « Aucun bien n'a de ticket ouvert. »
  if (asked.relation && asked.counted) {
    const linked = new RegExp(
      `\\baucune? (?:${asked.counted.source}) n'(?:a|ont) (?:de |d'|aucune? )(?:${subject})(.*)$`
    ).exec(rest);
    if (linked) return predicateIsPlain(linked[1], asked);
  }

  // « aucun en retard », « aucun n'est en retard », « aucun retard ».
  const elliptic = /(?:^|\s)(?:aucune?|rien) (?:n'est |ne sont )?(.*)$/.exec(rest);
  if (elliptic && asked.qualifiers.size > 0) {
    const { codes, rest: left } = readQualifiers(elliptic[1]);
    return (
      [...asked.qualifiers].every(code => codes.has(code)) &&
      wordsOf(left).every(word => isNeutral(word) || asked.subject?.test(word))
    );
  }
  return false;
}

/**
 * Après « aucun ticket n'est… » : seulement l'état demandé ou un verbe neutre.
 * « Aucun ticket en retard n'a été relancé » suppose des tickets en retard.
 */
function predicateIsPlain(predicate: string, asked: Asked): boolean {
  // « Aucune assurance n'expire dans les 30 jours. » : le verbe même de la question, au présent.
  const [verb = '', ...others] = wordsOf(readPeriods(predicate).rest);
  if (!asked.negated && !isNeutral(verb) && asked.words.has(stem(verb))) return others.every(isNeutral);
  // « Aucun ticket n'est confié à <nom> » : le participe de la question, puis ses mots.
  const participle = /^(?:est|sont|a ete|ont ete) ([a-z]+)(.*)$/.exec(predicate.trim());
  const ofQuestion = (word: string): boolean => isNeutral(word) || asked.words.has(stem(word));
  if (
    !asked.negated &&
    participle &&
    asked.words.has(stem(participle[1])) &&
    wordsOf(participle[2]).every(ofQuestion)
  ) {
    return true;
  }
  // « … n'est enregistré pour <nom de la question> ».
  const plain = predicate.replace(/ pour (.*)$/, (tail, name: string) =>
    wordsOf(name).every(word => asked.words.has(stem(word))) ? '' : tail
  );
  const { rest } = readQualifiers(plain, asked.qualifiers);
  return wordsOf(rest).every(word => isNeutral(word) || (asked.subject?.test(word) ?? false));
}

/** « Des tickets sont en retard », « il y a plusieurs impayés » : l'existence est affirmée. */
export function assertsExistence(clause: Clause, asked: Asked): boolean {
  if (clause.negated || clause.unreal || clause.unknown.length > 0 || !asked.subject) return false;
  if (![...asked.qualifiers].every(code => clause.qualifiers.has(code))) return false;
  const some = `(?:^|\\b(?:il y a|vous avez|nous avons|il reste|j'ai trouve) )(?:des|plusieurs|quelques|certaine?s|de nombreu(?:x|ses)) `;
  return new RegExp(`${some}(?:${asked.subject.source})`).test(clause.text);
}

/** Proposition sans information : « Non », ou des mots tous connus qui n'affirment ni ne nient rien. */
export const isIdle = (clause: Clause): boolean =>
  /^non$/.test(clause.text) ||
  (clause.unknown.length === 0 &&
    clause.numbers.length === 0 &&
    !clause.negated &&
    !clause.unreal &&
    !clause.hedge &&
    !/^oui\b/.test(clause.text));
