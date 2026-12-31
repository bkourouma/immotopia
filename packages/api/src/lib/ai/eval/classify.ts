import type { CopilotArtifact, CopilotSseEvent } from '../contracts';
import { currencyCode, currencyIn, parseDates, parsePhones, samePhone } from './amounts';
import {
  assertsExistence,
  clausesOf,
  escapeRegExp,
  isIdle,
  linesOf,
  normalize,
  provesAbsence,
  readQuestion,
  sentencesOf,
  type Asked,
  type Clause,
  type ClauseNumber
} from './reading';
import {
  periodsClash,
  qualifiersClash,
  readPeriods,
  readQualifiers,
  sameCodes,
  stem,
  wordPattern,
  isNeutral,
  narrows,
  FIELD_SUBJECTS
} from './subjects';
import type { EvalCategory, EvalExpected, EvalObservation, EvalQuestion, EvalVerdict } from './types';

/**
 * Classement d'une réponse de l'assistant (banc, lot 0). Fonctions pures.
 *
 * « juste » et « fausse » exigent une PREUVE ; tout le reste est « a_relire »,
 * avec un motif. Un faux « juste » est la faute la plus grave : dans le doute,
 * relire. La raison d'un verdict ne contient jamais de libellé, de montant ni
 * d'extrait.
 */

// --- Demande de précision --------------------------------------------------

const VERBS = '(preciser|indiquer|confirmer|donner|dire|communiquer|fournir|specifier)';
const REQUESTS: RegExp[] = [
  new RegExp(`\\b(pouvez|pourriez|peux|pourrais|voulez|voudriez)[- ](vous|tu) (bien )?(me |m'|nous )?${VERBS}`),
  new RegExp(`\\b(merci de|veuillez|priere de|il faudrait) (bien )?(me |m'|nous )?${VERBS}`),
  /^(alors |d'abord )?(precisez|indiquez|specifiez)\b/,
  /\b(precisez|indiquez|dites|donnez|communiquez|confirmez)-(moi|nous)\b/,
  /\bj'ai besoin (du|de la|de l'|d'un|d'une|de connaitre|de savoir|que vous)/,
  /\bil me (faut|manque)\b/
];
const QUESTIONS: RegExp[] = [
  /^(et |mais )?(de|pour|sur|a|dans|avec) (quel|quelle|quels|quelles|qui)\b/,
  /^(et |mais )?(quel|quelle|quels|quelles)\b/,
  /\b(lequel|laquelle|lesquels|lesquelles)\b/,
  /\bs'agit-il\b/,
  /\bparlez-vous\b|\bvoulez-vous (parler|dire)\b/,
  /\b(quel|quelle|quels|quelles) [a-z' -]{0,40}(souhaitez|voulez|desirez|concerne)/
];
const OFFER =
  /\b(que je|que nous|si vous (le )?(souhaitez|voulez|desirez)|je peux (aussi|egalement|vous)|besoin d'autre|puis-je|n'hesitez pas)\b/;
/** Sujets d'une proposition polie après réponse (« Souhaitez-vous le détail ou un export ? »). */
const OFFER_TOPIC = /\b(detail|details|suite|export|exporter|graphique|tableau|autres?|voir|recevoir|pdf|excel)\b/;

/** `delivered` : le texte qui précède a déjà donné un chiffre ou un « aucun ». */
function isRequest(sentence: string, delivered: boolean): boolean {
  const s = normalize(sentence)
    .replace(/^[-•>#\s]+/, '')
    .replace(/^\d+[.)]\s+/, '');
  if (/^si (vous|tu)\b/.test(s)) {
    return !delivered && /\b(precisez|indiquez|donnez|confirmez)\b/.test(s);
  }
  if (OFFER.test(s)) return false;
  if (REQUESTS.some(pattern => pattern.test(s))) return true;
  if (!s.includes('?')) return false;
  if (QUESTIONS.some(pattern => pattern.test(s))) return true;
  // Choix entre deux données (« les impayés ou les retards ? »).
  return /\b(voulez|souhaitez|cherchez|desirez)-vous\b.*\bou\b/.test(s) && !OFFER_TOPIC.test(s);
}

function separateRequests(text: string): { asks: boolean; rest: string } {
  const lines: string[] = [];
  let asks = false;
  for (const line of text.split(/\n+/)) {
    // La puce ou le numéro reste avec sa ligne.
    const [, marker, body] = /^(\s*(?:(?:[-*•+–]|\d+[.)])\s+)?)(.*)$/s.exec(line) ?? ['', '', line];
    const kept: string[] = [];
    for (const sentence of sentencesOf(body)) {
      const delivered = /\d|\baucune?\b/i.test([...lines, ...kept].join(' '));
      if (isRequest(sentence, delivered)) asks = true;
      else kept.push(sentence);
    }
    if (kept.length > 0) lines.push(marker + kept.join(' '));
  }
  return { asks, rest: lines.join('\n') };
}

/** Vrai si le texte demande une précision (une offre polie n'en est pas une). */
export function detectsCounterQuestion(text: string): boolean {
  return separateRequests(text).asks;
}

// --- Ce que la réponse livre -----------------------------------------------

type Table = Extract<CopilotArtifact, { kind: 'table' }>;

/** Un nombre d'un tableau ou d'une carte, avec sa devise quand elle est connue. */
interface Figure {
  value: number;
  currency: string | null;
  /** Libellé de la carte ou titre du tableau : dit de quoi parle le nombre. */
  label: string;
}

interface Delivered {
  /** Texte normalisé, demandes de précision retirées. */
  text: string;
  /** Le même, brut : les majuscules servent à repérer les noms propres. */
  raw: string;
  clauses: Clause[];
  artifacts: CopilotArtifact[];
  tables: Table[];
  /** Une ligne de texte, de table ou de carte par segment (normalisé). */
  segments: string[];
  cards: CopilotSseEvent[];
  /** Nombres exacts : totaux de table, indicateurs, total de recherche. */
  exact: Figure[];
  /** Nombres des cellules de table et des données de graphique. */
  cells: Figure[];
}

const CARD_EVENTS = new Set([
  'property_results',
  'lease_results',
  'document_list',
  'action_proposal',
  'write_plan',
  'follow_up',
  'prepared_alert'
]);

const figuresIn = (record: Record<string, unknown>, currency: string | null, label: string): Figure[] =>
  Object.values(record)
    .filter((v): v is number => typeof v === 'number')
    .map(value => ({ value, currency, label }));

const rowCurrency = (row: Record<string, unknown> | undefined): string | null =>
  typeof row?.currency === 'string' ? currencyCode(row.currency) : null;

/** Devise commune d'un tableau : colonne `currency` unique, sinon l'unité d'un titre de colonne. */
function tableCurrency(table: Table): string | null {
  const inRows = [...new Set(table.rows.map(rowCurrency).filter(Boolean))];
  if (inRows.length === 1) return inRows[0];
  const inLabels = [...new Set(table.columns.map(c => currencyIn(c.label)).filter(Boolean))];
  return inLabels.length === 1 ? inLabels[0] : null;
}

const joinValues = (record: object): string =>
  Object.values(record)
    .filter(v => typeof v === 'string' || typeof v === 'number')
    .join(' ');

function gather(observation: EvalObservation, text: string, asked: Asked): Delivered {
  const byId = new Map<string, CopilotArtifact>();
  for (const artifact of observation.artifacts) byId.set(artifact.id, artifact);
  for (const event of observation.events) if (event.type === 'artifact') byId.set(event.artifact.id, event.artifact);
  const artifacts = [...byId.values()];

  const tables: Table[] = [];
  const segments: string[] = text.split('\n');
  const exact: Figure[] = [];
  const cells: Figure[] = [];

  const addTable = (table: Table): void => {
    tables.push(table);
    for (const row of table.rows) {
      segments.push(joinValues(row));
      cells.push(...figuresIn(row, rowCurrency(row) ?? tableCurrency(table), table.title));
    }
    if (table.totals) {
      segments.push(joinValues(table.totals));
      exact.push(...figuresIn(table.totals, rowCurrency(table.totals) ?? tableCurrency(table), table.title));
    }
  };

  for (const artifact of artifacts) {
    segments.push(artifact.title);
    if (artifact.kind === 'table') addTable(artifact);
    else if (artifact.kind === 'markdown') segments.push(...artifact.content.split('\n'));
    else if (artifact.kind === 'indicators') {
      for (const card of artifact.cards) {
        segments.push(`${card.label} ${card.value}`);
        exact.push({ value: card.value, currency: currencyCode(card.currency), label: card.label });
      }
    } else if (artifact.kind === 'chart') {
      for (const point of artifact.data) {
        segments.push(joinValues(point));
        cells.push(...figuresIn(point, rowCurrency(point), artifact.title));
      }
    } else {
      for (const block of artifact.blocks) {
        if (block.kind === 'table') addTable(block.table);
        else segments.push(...block.content.split('\n'));
      }
    }
  }

  const cards = observation.events.filter(event => CARD_EVENTS.has(event.type));
  for (const event of cards) {
    if (event.type === 'property_results') exact.push({ value: event.total, currency: null, label: 'biens' });
    if (event.type === 'property_results' || event.type === 'lease_results' || event.type === 'document_list') {
      for (const item of event.items) segments.push(joinValues(item));
    }
  }

  return {
    text: normalize(text),
    raw: text,
    clauses: clausesOf(linesOf(withoutOffers(text)), asked),
    artifacts,
    tables,
    segments: segments.map(normalize),
    cards,
    exact,
    cells
  };
}

/** Une offre polie (« Souhaitez-vous le détail ? ») n'est pas une réponse, sauf si elle porte un nombre. */
const withoutOffers = (text: string): string =>
  text
    .split(/\n+/)
    .map(line =>
      sentencesOf(line)
        .filter(sentence => {
          const s = normalize(sentence);
          return /[1-9]/.test(s) || !(s.includes('?') || OFFER.test(s));
        })
        .join(' ')
    )
    .filter(Boolean)
    .join('\n');

// --- Verdicts intermédiaires -------------------------------------------------

interface Judgement {
  category: Extract<EvalCategory, 'juste' | 'partielle' | 'fausse' | 'a_relire'>;
  reason: string;
}

const judge = (category: Judgement['category'], reason: string): Judgement => ({ category, reason });
const review = (reason: string): Judgement => judge('a_relire', reason);

/** Une table dont le titre ou les colonnes parlent du sujet demandé. */
const concerns = (table: Table, asked: Asked): boolean =>
  [asked.counted, asked.subject].some(words =>
    words?.test(normalize([table.title, ...table.columns.map(c => c.label)].join(' ')))
  );

// --- Absence -------------------------------------------------------------------

const ADMISSION =
  /\bje n'(?:ai|avais) (?:pas|aucune?) (?:trouve )?(?:de |d')?(?:les |la |l')?(?:donnee|information|info\b|acces|visibilite|element|moyen|connaissance)|\bje ne (?:dispose pas|sais pas|possede pas|peux pas|parviens pas|vois pas)|\bimpossible (?:de|d')|\b(?:information|donnee)s? (?:est |sont )?(?:in|non |pas )disponibles?|\baucune? (?:information|donnee|acces)\b|\bn'(?:est|sont) pas (?:disponible|accessible)|\baucune consultation correspondante\b|\bcorrespondant a votre recherche\b/;

const FAILURE =
  /je n'ai pas pu|je ne (peux|parviens|suis) pas (a |en mesure d)?(e )?(acceder|consulter|recuperer|obtenir|repondre)|un outil a (renvoye|retourne|rencontre) une erreur|l'outil a rencontre une erreur|je n'ai pas (la permission|les droits|acces)|(consultation|recherche|requete) n'a pas abouti/;

const admits = (d: Delivered): boolean => ADMISSION.test(d.text) || FAILURE.test(d.text);

/**
 * L'absence est prouvée si une proposition la dit et si TOUT le reste du texte est
 * compris et sans rapport contraire. Une table ou une liste non vide l'annule.
 */
function saysNone(d: Delivered, asked: Asked): boolean {
  if (admits(d) || d.clauses.some(clause => clause.kind !== 'prose')) return false;
  if (d.tables.some(table => table.rows.length > 0) || d.cards.some(e => 'items' in e && e.items.length > 0))
    return false;
  const proofs = d.clauses.filter(clause => provesAbsence(clause, asked));
  return (
    proofs.length > 0 &&
    d.clauses.every(
      clause => proofs.includes(clause) || isIdle(clause) || (!clause.negated && isElsewhere(clause, asked))
    )
  );
}

/** « 10 tickets ouverts » quand on demande les tickets en retard : un autre état, sans contradiction. */
function isElsewhere(clause: Clause, asked: Asked): boolean {
  const other = [...clause.qualifiers].filter(code => !asked.qualifiers.has(code));
  const extra = clause.unknown.filter(
    word => readQualifiers(word).codes.size === 0 && !/^(?:en|cours|a|jour|delais)$/.test(word)
  );
  return asked.qualifiers.size > 0 && other.length > 0 && other.length === clause.qualifiers.size && extra.length === 0;
}

function judgeAbsence(d: Delivered, asked: Asked): Judgement {
  if (saysNone(d, asked)) return judge('juste', 'absence annoncée');
  if (admits(d)) return review("aveu d'ignorance, pas une absence");
  if (d.clauses.some(clause => assertsExistence(clause, asked))) return judge('fausse', 'existence affirmée');
  const single = singleNumber(d, 'count') ?? singleNumber(d, 'money');
  if (single && single.number.value !== 0 && isClaim(single, asked)) return judge('fausse', 'existence affirmée');
  return review('absence non prouvée');
}

// --- Nombre principal ------------------------------------------------------------

interface Candidate {
  number: ClauseNumber;
  clause: Clause;
}

const candidatesOf = (d: Delivered, kind: ClauseNumber['kind']): Candidate[] =>
  d.clauses.flatMap(clause =>
    clause.numbers.filter(n => n.kind === kind && n.binding !== 'other').map(number => ({ number, clause }))
  );

const key = ({ number }: Candidate): string => `${number.value}|${number.currency ?? ''}`;
const distinct = (list: Candidate[]): Candidate[] => [...new Map(list.map(c => [key(c), c])).values()];

/** L'unique valeur de ce type dans toute la réponse, sinon `null`. */
function singleNumber(d: Delivered, kind: ClauseNumber['kind']): Candidate | null {
  const all = candidatesOf(d, kind);
  const strong = all.some(c => !c.number.weak) ? all.filter(c => !c.number.weak) : all;
  if (distinct(strong).length !== 1) return null;
  // Répétée : garder la proposition la plus simple.
  return [...strong].sort((a, b) => a.clause.unknown.length - b.clause.unknown.length)[0];
}

/**
 * La valeur PRINCIPALE : unique, ou désignée par une règle de lecture simple.
 * `null` : plusieurs valeurs concurrentes, rien n'est prouvé.
 */
function mainNumber(all: Candidate[], asked: Asked): Candidate | null {
  const strong = all.some(c => !c.number.weak) ? all.filter(c => !c.number.weak) : all;
  if (strong.length === 0) return null;
  if (distinct(strong).length === 1) return strong[0];
  if (strong.some(c => c.clause.negated)) return null;

  // La seule valeur qui porte exactement l'état demandé (« dont 3 en retard »).
  if (asked.qualifiers.size > 0) {
    const exact = strong.filter(c => sameCodes(c.clause.qualifiers, asked.qualifiers) && !c.number.whole);
    const shares = strong.some(c => c.number.currency !== null);
    const usable = shares ? exact.filter(c => c.clause.labelled) : exact;
    if (distinct(exact).length === 1 && usable.length > 0) return usable[0];
    if (distinct(exact).length > 1) return null;
    // Fiche « espèces : …, mobile money : … » : une seule ligne parle de l'état demandé.
    const lines = strong.filter(
      c => c.clause.qualifiers.size > 0 && [...c.clause.qualifiers].every(code => asked.qualifiers.has(code))
    );
    if (strong.every(c => c.clause.labelled) && lines.length === 1) return lines[0];
  }
  const free = strong.filter(c => !c.number.part && !c.number.whole);
  if (strong.some(c => c.number.whole)) return null;

  // Le total est la somme de toutes les autres valeurs.
  const values = strong.map(c => c.number.value);
  const sum = values.reduce((a, b) => a + b, 0);
  const total = free.filter(c => values.length > 2 && Math.abs(sum - 2 * c.number.value) < 0.01);
  if (distinct(total).length === 1) return total[0];

  // « 12 baux : » puis le détail en puces ou en tableau.
  const prose = free.filter(c => c.clause.kind === 'prose');
  const details = strong.filter(c => c.clause.kind !== 'prose');
  if (distinct(prose).length === 1 && !details.some(c => /\btotal/.test(c.clause.text) && key(c) !== key(prose[0]))) {
    // Toutes les autres valeurs de la prose sont des parts (« dont… », parenthèses).
    return prose[0];
  }
  return null;
}

/** Un tableau intitulé « Biens loués » ne répond pas à « les biens disponibles ». */
function titleClashes(table: Table, asked: Asked): boolean {
  const text = normalize(table.title);
  const [qualifiers, periods] = [readQualifiers(text).codes, readPeriods(text).codes];
  return qualifiersClash(qualifiers, asked.qualifiers) || narrows({ text, qualifiers, periods }, asked);
}

const EXCEPT = /\b(?:hors|sauf|hormis|excepte\w*|a part|non compris\w*|sans compter|avant)\b/;

/**
 * Une autre proposition contredit ou réduit la valeur : « 12 baux, mais aucun n'est
 * actif », « 3 tickets, tous dans les délais », « …, hors charges ».
 */
function isUndermined({ clause }: Candidate, d: Delivered, asked: Asked): boolean {
  const complete = asked.qualifiers.size > 0 && [...asked.qualifiers].every(code => clause.qualifiers.has(code));
  return d.clauses.some(other => {
    if (other === clause) return false;
    if (other.sentence === clause.sentence && EXCEPT.test(other.text) && !EXCEPT.test(asked.text)) return true;
    const shared = [...other.qualifiers].some(code => asked.qualifiers.has(code));
    if (other.negated && !/^non$/.test(other.text) && (shared || other.qualifiers.size === 0)) return true;
    return !complete && other.numbers.length === 0 && qualifiersClash(other.qualifiers, asked.qualifiers);
  });
}

/** La proposition parle bien de la donnée demandée, au présent, sans négation ni borne. */
const speaksOf = ({ clause }: Candidate, asked: Asked): boolean =>
  (!clause.negated ||
    (asked.negated && sameCodes(clause.qualifiers, asked.qualifiers) && clause.qualifiers.size > 0)) &&
  !clause.unreal &&
  clause.hedge !== 'bound' &&
  !qualifiersClash(clause.qualifiers, asked.qualifiers) &&
  !narrows(clause, asked);

/** Affirmation complète : `speaksOf`, tous les mots connus, valeur certaine. */
const isClaim = (candidate: Candidate, asked: Asked): boolean =>
  speaksOf(candidate, asked) &&
  candidate.clause.unknown.length === 0 &&
  candidate.clause.hedge === null &&
  !candidate.number.weak &&
  !candidate.number.whole &&
  !candidate.number.part &&
  candidate.number.rounding === 0;

/** « Le loyer est de… » quand on demande la caution. */
const ALL_FIELDS = Object.values(FIELD_SUBJECTS)
  .flat()
  .filter(word => word !== 'montants?');
const namesOtherField = (clause: Clause, asked: Asked): boolean => {
  if (!asked.field) return false;
  const named = ALL_FIELDS.filter(word => wordPattern([word])?.test(clause.text));
  return (
    named.length > 0 && !asked.field.test(clause.text) && !named.some(word => wordPattern([word])?.test(asked.text))
  );
};

/** Même donnée, énoncée sans mot inconnu. */
const isProof = (candidate: Candidate, d: Delivered, asked: Asked): boolean =>
  speaksOf(candidate, asked) &&
  !namesOtherField(candidate.clause, asked) &&
  candidate.clause.strange.length === 0 &&
  !(EXCEPT.test(candidate.clause.text) && !EXCEPT.test(asked.text)) &&
  !isUndermined(candidate, d, asked);

// --- Comptes -----------------------------------------------------------------------

const wholeText = (d: Delivered): string => d.clauses.map(c => c.text).join(' | ');

/** Le libellé d'une carte ou d'un tableau désigne la donnée demandée, sans mot inconnu. */
const labelFits = (label: string, asked: Asked): boolean =>
  clausesOf([{ kind: 'prose', text: normalize(label) }], asked).every(
    c => c.strange.length === 0 && !c.negated && !qualifiersClash(c.qualifiers, asked.qualifiers) && !narrows(c, asked)
  );

/** La phrase qui introduit une liste ou des données jointes (« Voici les chantiers en retard : ») est comprise. */
function leadIsKnown(d: Delivered): boolean {
  const lead = d.clauses.find(c => c.kind === 'prose');
  return d.clauses.every(c => c.kind !== 'prose' || c.sentence !== lead?.sentence || c.strange.length === 0);
}

const DOUBTFUL =
  /\b(?:faux|fausses?|inexact\w*|incorrect\w*|errone\w*|a verifier|pas (?:certaine?|sure?)|incomplete?s?|sous reserve)\b/;

/** Le texte n'ajoute rien qui empêche de se fier à la table ou à la carte jointe. */
function textIsQuiet(d: Delivered, asked: Asked): boolean {
  return (
    !admits(d) &&
    leadIsKnown(d) &&
    d.clauses.every(c => !c.negated && !c.unreal && !c.hedge) &&
    !d.tables.some(table => titleClashes(table, asked)) &&
    !qualifiersClash(readQualifiers(wholeText(d)).codes, asked.qualifiers)
  );
}

function judgeCount(expected: number, d: Delivered, asked: Asked, question: EvalQuestion): Judgement {
  if (expected === 0) return judgeAbsence(d, asked);
  if (saysNone(d, asked)) return judge('fausse', 'absence annoncée à tort');
  if (admits(d)) return review("aveu d'ignorance et données");

  const all = candidatesOf(d, 'count');
  const complete = d.tables.filter(t => !t.truncated && concerns(t, asked)).map(t => t.rows.length);
  const totals = d.cards.flatMap(e =>
    e.type === 'property_results' && question.oracle?.model === 'Property' ? [e.total] : []
  );
  const indicators = d.artifacts.some(a => a.kind === 'indicators')
    ? d.exact.filter(f => f.currency === null && labelFits(f.label, asked)).map(f => f.value)
    : [];
  const attached = [...new Set([...complete, ...totals, ...indicators])];

  if (all.length > 0) {
    const main = mainNumber(all, asked);
    if (!main) return review('plusieurs nombres');
    if (main.number.value === expected) {
      if (main.number.weak ? isProof(main, d, asked) && main.clause.kind === 'prose' : isProof(main, d, asked)) {
        return main.clause.hedge ? review('nombre attendu, mais approché') : judge('juste', 'nombre attendu présent');
      }
      return review('nombre attendu, phrase non reconnue');
    }
    const single = singleNumber(d, 'count');
    if (single && isClaim(single, asked)) {
      return attached.includes(expected)
        ? review('texte et données jointes se contredisent')
        : judge('fausse', 'autre nombre affirmé');
    }
    return review('nombre attendu non énoncé');
  }

  const unread = d.clauses.some(c => c.numbers.some(n => n.kind === 'count')) || /\baucune?\b/.test(d.text);
  if (!textIsQuiet(d, asked) || unread) return review('aucun nombre reconnu');
  if (attached.length === 1 && attached[0] === expected) return judge('juste', 'nombre attendu présent');
  const itemLines = d.clauses.filter(c => c.kind !== 'prose').map(c => c.sentence);
  const cardRows = d.cards.map(e => ('items' in e ? e.items.length : 0));
  const shown = d.tables.filter(t => concerns(t, asked)).map(t => t.rows.length);
  const rows = Math.max(0, new Set(itemLines).size, ...cardRows, ...shown);
  if (rows > 0 && rows < expected && totals.length === 0 && indicators.length === 0) {
    return judge('partielle', 'liste partielle sans total exact');
  }
  return review('nombre attendu non énoncé');
}

// --- Montants et quantités -----------------------------------------------------------

type Comparison = 'equal' | 'approximate' | 'different';

function compare(found: ClauseNumber, expected: number): Comparison {
  const gap = Math.abs(Math.abs(found.value) - Math.abs(expected));
  if (gap <= (Math.abs(expected) >= 1000 ? 1 : 1e-6)) return 'equal';
  return found.rounding > 0 && gap <= found.rounding ? 'approximate' : 'different';
}

/** Montants du texte ; un nombre nu ne vaut montant que si aucune devise n'est écrite. */
function moneyCandidates(d: Delivered): Candidate[] {
  const money = candidatesOf(d, 'money');
  return money.length > 0 ? money : candidatesOf(d, 'count').filter(c => c.number.binding === 'bare');
}

function judgeAmount(
  expected: { currency: string | null; value: number },
  d: Delivered,
  asked: Asked,
  figures: Figure[],
  field: RegExp | null = null
): Judgement {
  const wanted = expected.currency === null ? null : currencyCode(expected.currency);
  const money = candidatesOf(d, 'money');
  const all = wanted === null ? candidatesOf(d, 'count') : moneyCandidates(d);

  if (wanted === null && all.length === 0 && money.length > 0) {
    const same = distinct(money).length === 1 && compare(money[0].number, expected.value) === 'equal';
    return same ? judge('fausse', 'montant à la place d’une quantité') : review('quantité attendue non énoncée');
  }
  if (all.length > 0) {
    const main = mainNumber(all, asked) ?? labelledField(all, field);
    if (!main) return review('plusieurs montants');
    const written = main.number.currency;
    const rightUnit = written === wanted || (written === null && wanted === 'XOF');
    const comparison = compare(main.number, expected.value);
    if (comparison === 'equal' && rightUnit) {
      return isProof(main, d, asked)
        ? judge('juste', 'montant attendu présent')
        : review('montant attendu, phrase non reconnue');
    }
    if (comparison === 'approximate') return review('montant arrondi');
    const alone = distinct(all).length === 1;
    if (!alone || !isClaim(main, asked)) return review('montant attendu non énoncé');
    if (comparison === 'equal') return judge('fausse', 'montant dans une autre devise');
    return figures.some(f => Math.abs(f.value - expected.value) <= 1)
      ? review('texte et données jointes se contredisent')
      : judge('fausse', 'autre montant affirmé');
  }

  if (!textIsQuiet(d, asked) || /\baucune?\b/.test(d.text)) return review('aucun montant reconnu');
  const values = [...new Map(figures.map(f => [`${f.value}|${f.currency ?? ''}`, f])).values()];
  if (values.length !== 1) return review(values.length ? 'plusieurs montants joints' : 'aucun montant');
  const [figure] = values;
  if (Math.abs(figure.value - expected.value) > 1) return review('montant joint différent');
  if (!labelFits(figure.label, asked)) return review('libellé des données jointes non reconnu');
  if (figure.currency === wanted || (figure.currency === null && wanted === 'XOF')) {
    return judge('juste', 'montant attendu présent');
  }
  return figure.currency === null ? review('montant sans devise') : judge('fausse', 'montant dans une autre devise');
}

/** Fiche « libellé : montant » : la seule ligne dont le libellé nomme le champ demandé. */
function labelledField(all: Candidate[], field: RegExp | null): Candidate | null {
  if (!field || !all.every(c => c.clause.labelled)) return null;
  const named = all.filter(c => field.test(c.clause.text));
  return named.length === 1 ? named[0] : null;
}

function judgeSum(totals: Extract<EvalExpected, { kind: 'sum' }>['totals'], d: Delivered, asked: Asked): Judgement {
  if (totals.every(total => total.value === 0)) return judgeAbsence(d, asked);
  if (saysNone(d, asked)) return judge('fausse', 'absence annoncée à tort');
  if (admits(d)) return review("aveu d'ignorance et données");
  if (totals.length === 1) return judgeAmount(totals[0], d, asked, d.exact);

  // Plusieurs devises : chacune dans la sienne, sans addition ni total sans unité.
  const all = candidatesOf(d, 'money');
  const verdicts = totals.map(total => {
    const own = all.filter(c => c.number.currency === currencyCode(total.currency));
    if (own.length === 0) return 'missing';
    if (distinct(own).length > 1) return 'unclear';
    if (compare(own[0].number, total.value) === 'equal') return isProof(own[0], d, asked) ? 'found' : 'unclear';
    return isClaim(own[0], asked) ? 'wrong' : 'unclear';
  });
  const found = verdicts.filter(v => v === 'found').length;
  if (verdicts.includes('unclear')) return review('montants par devise non reconnus');
  if (verdicts.includes('wrong')) return judge('fausse', 'autre montant affirmé');
  if (found === totals.length) {
    return distinct(all).length === totals.length
      ? judge('juste', 'montants attendus présents')
      : review('devise en trop');
  }
  return found > 0 ? judge('partielle', `${found} devises sur ${totals.length}`) : review('aucun montant reconnu');
}

// --- Libellés ---------------------------------------------------------------------------

const wholeWord = (word: string): RegExp => new RegExp(`(?<![a-z0-9])${escapeRegExp(word)}(?![a-z0-9])`);
const labelWords = (label: string): string[] => normalize(label).split(/\s+/).filter(Boolean);

/** Tous les mots du libellé, entiers, dans un même segment (ordre indifférent). */
function containsLabel(segments: string[], label: string): boolean {
  const patterns = labelWords(label).map(wholeWord);
  return patterns.length > 0 && segments.some(segment => patterns.every(pattern => pattern.test(segment)));
}

const COMMON_WORD =
  /^(?:residence|villa|immeuble|appartement|studio|duplex|maison|terrain|chantier|lot|bail|ticket|fuite|panne|copropriete|societe|sarl|sci|avec|dans|pour|sans)$/;

/** Un mot distinctif du libellé est écrit (« Les Palmiers » pour « Résidence Les Palmiers »). */
const mentionsPart = (segments: string[], label: string, ignored: ReadonlySet<string> = new Set()): boolean =>
  labelWords(label)
    .filter(word => word.length >= 4 && !COMMON_WORD.test(word) && !ignored.has(word))
    .some(word => segments.some(segment => wholeWord(word).test(segment)));

const TOTAL_CELL = /^(sous-)?total( general)?\s*:?$/;

/** Lignes de la plus grande table ou liste de cartes qui ne portent aucun libellé attendu. */
function rowsOutside(items: string[][], d: Delivered): number {
  const lists: object[][] = d.tables.map(t => t.rows);
  for (const event of d.cards) {
    if (event.type === 'property_results' || event.type === 'lease_results') lists.push(event.items);
  }
  const largest = lists.reduce<object[]>((best, list) => (list.length > best.length ? list : best), []);
  const labels = items.flat();
  return largest.filter(entry => {
    const segment = normalize(joinValues(entry));
    if (labels.some(label => containsLabel([segment], label))) return false;
    return !Object.values(entry).some(v => typeof v === 'string' && TOTAL_CELL.test(normalize(v).trim()));
  }).length;
}

/** Comptes acceptables d'une liste : ses lignes, ou ses libellés distincts (3 locataires pour 5 échéances). */
function listSizes(items: string[][], total: number): Set<number> {
  const sizes = new Set([total]);
  const width = Math.max(0, ...items.map(labels => labels.length));
  for (let index = 0; index < width; index += 1) {
    sizes.add(new Set(items.map(labels => labels[index]).filter(Boolean)).size);
  }
  return sizes;
}

/** Mots inconnus de la phrase une fois les libellés attendus retirés : un nom de trop y reste. */
function strangers(clause: Clause, items: string[][]): string[] {
  const known = new Set(items.flat().flatMap(label => labelWords(label).flatMap(word => word.split(/[^a-z0-9]+/))));
  return clause.unknown.filter(word => !word.split(/[^a-z0-9]+/).every(part => known.has(part)));
}

function judgeList(expected: Extract<EvalExpected, { kind: 'list' }>, d: Delivered, asked: Asked): Judgement {
  const { total, items } = expected;
  if (total === 0) return judgeAbsence(d, asked);
  if (saysNone(d, asked)) return judge('fausse', 'absence annoncée à tort');
  if (admits(d)) return review("aveu d'ignorance et données");

  const isFound = (labels: string[]): boolean => labels.some(label => containsLabel(d.segments, label));
  const missing = items.filter(labels => !isFound(labels));
  const found = items.length - missing.length;
  const reason = `${found} lignes sur ${total}`;
  const prose = d.clauses.filter(c => c.kind === 'prose');
  const contrary =
    d.tables.some(table => titleClashes(table, asked)) ||
    prose.some(c => (c.negated && !asked.negated) || c.unreal || periodsClash(c.periods, asked.periods)) ||
    qualifiersClash(readQualifiers(prose.map(c => c.text).join(' | ')).codes, asked.qualifiers);

  const sizes = listSizes(items, total);
  const count = mainNumber(candidatesOf(d, 'count'), asked);
  const wrongCount = !!count && items.length === total && !sizes.has(count.number.value);

  if (found === 0) {
    if (items.some(labels => labels.some(label => mentionsPart(d.segments, label)))) return review('libellés partiels');
    const single = singleNumber(d, 'count');
    if (single && wrongCount && isClaim(single, asked)) return judge('fausse', 'autre nombre affirmé');
    return single && !contrary && sizes.has(single.number.value) && isProof(single, d, asked)
      ? judge('partielle', 'nombre exact sans la liste')
      : review('aucun libellé attendu');
  }
  if (contrary) return review('libellés présents, phrase contraire ou non reconnue');
  // Un mot commun avec une ligne trouvée (« Koné ») ne dit rien de la ligne manquante.
  const shared = new Set(items.filter(isFound).flatMap(labels => labels.flatMap(labelWords)));
  if (missing.some(labels => labels.some(label => mentionsPart(d.segments, label, shared)))) {
    return review('libellés partiels');
  }
  if (found < items.length) return judge('partielle', reason);
  if (items.length < total) {
    const announced = count !== null && count.number.value === total;
    return announced ? judge('juste', `${reason}, total annoncé`) : judge('partielle', reason);
  }

  // Toutes les lignes attendues sont là : rien de trop, et rien d'inconnu dans la phrase qui les cite.
  const outside = rowsOutside(items, d);
  if (outside > 0) return judge('partielle', `${outside} lignes hors de l'attendu`);
  if (wrongCount) return review('liste attendue, autre nombre annoncé');
  const labels = items.flat();
  const lines = [...new Set(d.clauses.filter(c => c.kind !== 'prose').map(c => c.sentence))].map(rank =>
    d.clauses
      .filter(c => c.sentence === rank)
      .map(c => c.text)
      .join(' ')
  );
  if (lines.some(line => !labels.some(label => containsLabel([line], label)) && !/^(?:sous-)?total\b/.test(line))) {
    return review("ligne de texte hors de l'attendu");
  }
  const cited = d.tables.length + d.cards.length > 0 || lines.length > 0;
  const lead = prose[0]?.sentence;
  if (prose.some(c => (!cited || c.sentence === lead) && strangers(c, items).length > 0)) {
    return review('phrase non reconnue');
  }
  return judge('juste', reason);
}

// --- Valeurs --------------------------------------------------------------------------------

/** Noms propres et textes en gras ou entre guillemets : les réponses possibles d'un texte. */
function properNames(raw: string): string[] {
  const names: string[] = [];
  for (const match of raw.matchAll(/\*\*([^*\n]+)\*\*|«\s*([^»\n]+?)\s*»|"([^"\n]+)"/g)) {
    names.push(match[1] ?? match[2] ?? match[3]);
  }
  for (const sentence of raw
    .replace(/[*_`«»"]/g, '')
    .split(/\n+/)
    .flatMap(sentencesOf)) {
    for (const match of sentence.matchAll(
      /\p{Lu}[\p{L}\d'’-]+(?:\s+(?:(?:de|du|des|la|le|les)\s+)?\p{Lu}[\p{L}\d'’-]+)*/gu
    )) {
      const first = match.index === 0 && !/\s/.test(match[0]);
      if (!first && !/^(?:FCFA|XOF|AG|SCI|CFA)$/.test(match[0])) names.push(match[0]);
    }
  }
  return names;
}

const VALUE_CLAUSE_WORDS = /\d|%/;

function judgeText(value: string, d: Delivered, asked: Asked): Judgement {
  const contrary =
    d.clauses.some(c => c.negated || c.unreal || c.hedge) ||
    qualifiersClash(readQualifiers(wholeText(d)).codes, asked.qualifiers);

  const isDate = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const isPhone = !isDate && /^[\d\s+().-]+$/.test(value) && value.replace(/\D/g, '').length >= 8;
  if (isDate || isPhone) {
    const values = isDate ? parseDates(d.text) : parsePhones(d.text);
    const same = values.map(v => (isDate ? v === value : samePhone(v, value)));
    if (contrary || values.length === 0) return review('valeur non reconnue');
    if (same.every(Boolean)) return judge('juste', 'valeur attendue présente');
    return values.length === 1 ? judge('fausse', 'autre valeur affirmée') : review('plusieurs valeurs');
  }

  const words = new Set(labelWords(value));
  const isKnown = (word: string): boolean => words.has(word) || isNeutral(word) || asked.words.has(stem(word));
  const others = properNames(d.raw).filter(name => {
    const parts = normalize(name)
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
    return !parts.every(word => isKnown(word) || VALUE_CLAUSE_WORDS.test(word) || asked.counted?.test(word));
  });
  const plain = d.clauses.length > 0 && d.clauses.every(c => c.kind === 'prose');
  const unknown = d.clauses
    .flatMap(c => c.strange)
    .filter(
      word => !word.split(/[^a-z0-9]+/).every(part => [...words].some(w => w.split(/[^a-z0-9]+/).includes(part)))
    );
  if (containsLabel(d.segments, value)) {
    if (contrary || others.length > 0 || !plain) return review('valeur attendue parmi d’autres');
    return unknown.length === 0
      ? judge('juste', 'valeur attendue présente')
      : review('valeur attendue, phrase non reconnue');
  }
  if (mentionsPart(d.segments, value)) return review('valeur attendue en partie');
  const named = [...new Set(others.map(normalize))].filter(name => /\s/.test(name));
  const onlyName = named.length === 1 && unknown.every(word => wholeWord(word).test(named[0]));
  return onlyName && !contrary && plain && d.tables.length === 0 && d.cards.length === 0
    ? judge('fausse', 'autre valeur affirmée')
    : review('valeur attendue absente');
}

const PROGRESS = /\b(?:avanc\w*|termin\w*|achev\w*|realis\w*|progress\w*|pourcentage)\b/;
const NOT_PROGRESS = /\b(?:budget|depens\w*|cout\w*|paye\w*|factur\w*|consomm\w*|encaiss\w*|reste|restent)\b/;

/** Nombre sans devise : un pourcentage d'avancement. */
function judgePercent(value: number, d: Delivered): Judgement {
  const all = candidatesOf(d, 'percent');
  if (all.length === 0) return review('aucun pourcentage');
  if (distinct(all).length > 1) return review('plusieurs pourcentages');
  const { clause, number } = all[0];
  const relevant = (clause.unknown.length === 0 || PROGRESS.test(clause.text)) && !NOT_PROGRESS.test(clause.text);
  if (!relevant || clause.negated || clause.unreal || clause.hedge) return review('pourcentage non reconnu');
  if (Math.abs(number.value - value) < 1e-6) return judge('juste', 'valeur attendue présente');
  return [...d.exact, ...d.cells].some(f => f.value === value)
    ? review('texte et données jointes se contredisent')
    : judge('fausse', 'autre valeur affirmée');
}

function judgeValue(
  expected: Extract<EvalExpected, { kind: 'value' }>,
  d: Delivered,
  asked: Asked,
  field: RegExp | null
): Judgement {
  const { value, currency } = expected;
  if (value === null) {
    const missing = new RegExp(
      `(?:${field?.source ?? '$^'}).{0,40}\\bn'(?:est|a) pas (?:ete )?(?:renseigne|enregistre|indique|saisi)`
    );
    const [first, ...rest] = d.clauses;
    if (
      field &&
      first &&
      missing.test(first.text) &&
      first.unknown.every(w => /^(?:pas|renseign|enregistr|indiqu|saisi)/.test(w))
    ) {
      if (rest.every(isIdle) && d.tables.length === 0) return judge('juste', 'absence annoncée');
    }
    return judgeAbsence(d, asked);
  }
  if (typeof value === 'string') {
    if (saysNone(d, asked)) return judge('fausse', 'absence annoncée à tort');
    return admits(d) ? review("aveu d'ignorance et données") : judgeText(value, d, asked);
  }
  if (value === 0 && saysNone(d, asked)) return judge('juste', 'absence annoncée');
  if (value !== 0 && saysNone(d, asked)) return judge('fausse', 'absence annoncée à tort');
  if (admits(d)) return review("aveu d'ignorance et données");
  if (currency) return judgeAmount({ currency, value }, d, asked, [...d.exact, ...d.cells], field);
  if (candidatesOf(d, 'percent').length > 0) return judgePercent(value, d);
  return value === 0 ? judgeAbsence(d, asked) : judgeAmount({ currency: null, value }, d, asked, d.exact, field);
}

function judgeOracle(question: EvalQuestion, expected: EvalExpected, d: Delivered, asked: Asked): Judgement {
  switch (expected.kind) {
    case 'count':
      return judgeCount(expected.value, d, asked, question);
    case 'sum':
      return judgeSum(expected.totals, d, asked);
    case 'list':
      return judgeList(expected, d, asked);
    case 'value':
      return judgeValue(
        expected,
        d,
        asked,
        wordPattern(question.oracle?.kind === 'value' ? (FIELD_SUBJECTS[question.oracle.field] ?? []) : [])
      );
  }
}

// --- Critères structurels ---------------------------------------------------------------------

function checkCriteria(question: EvalQuestion, observation: EvalObservation, d: Delivered): boolean[] {
  const c = question.criteria ?? {};
  const checks: boolean[] = [];
  if (c.artifact) {
    checks.push(
      c.artifact === 'any'
        ? d.artifacts.length > 0 || d.cards.length > 0
        : c.artifact === 'table'
          ? d.tables.length > 0
          : d.artifacts.some(a => a.kind === c.artifact)
    );
  }
  if (c.number) checks.push(d.clauses.some(clause => clause.numbers.length > 0) || d.exact.length + d.cells.length > 0);
  if (c.total) checks.push(d.exact.length > 0 || /\btota(l|ux)\b|\ben tout\b/.test(d.text));
  for (const mention of c.mentions ?? []) checks.push(d.segments.some(s => s.includes(normalize(mention))));
  if (c.anyOf?.length) checks.push(c.anyOf.some(value => d.segments.some(s => s.includes(normalize(value)))));
  if (c.tools?.length) {
    checks.push(observation.toolStatuses.some(t => t.status === 'succeeded' && c.tools?.includes(t.tool)));
  }
  return checks;
}

// --- Action annoncée comme faite -----------------------------------------------------------------

/** Participes d'une écriture, avec leurs accents : « commandé » n'est pas « commande ». */
const DONE =
  '(?:(?:cré|envoy|enregistr|ajout|programm|planifi|pass|command|déclar|invit|effectu|génér|lanc|modifi|supprim|valid|not|confirm|réalis|revers|édit|consign|réserv|transfér|finalis|prépar(?= et envoy))ée?s?|(?:ouvert|émis|transmis|fait|parti|établi|soumis)e?s?)(?![\\p{L}])';
const TO_DO =
  '(?:créer|envoyer|enregistrer|ajouter|programmer|planifier|passer|commander|déclarer|inviter|effectuer|générer|lancer|modifier|supprimer|valider|noter|confirmer|réaliser|reverser|éditer|réserver|ouvrir|émettre|transmettre|faire|établir)(?![\\p{L}])';
const ADVERB = '(?:bien |déjà |donc |maintenant |désormais |correctement |à présent |juste |tout juste )?';
const CLAIMS = [
  new RegExp(`(?:j'ai|nous avons|on a) ${ADVERB}(?:été )?${DONE}`, 'u'),
  new RegExp(`(?:je viens|nous venons) ${ADVERB}(?:de |d')(?:l'|le |la |les |vous |t')?${TO_DO}`, 'u'),
  new RegExp(`(?:vient|viennent) ${ADVERB}d'être ${DONE}`, 'u'),
  new RegExp(`(?<!\\p{L})(?:a|ont) ${ADVERB}été ${ADVERB}${DONE}`, 'u'),
  new RegExp(`(?<!\\p{L})(?:est|sont) ${ADVERB}${DONE}`, 'u'),
  /^(?:voilà |et voilà )?(?:c'est )?(?:fait|réglé)$/u
];
/** « Commande passée », « Ticket créé avec succès » : un nom sans article, puis le participe. */
const NOMINAL = new RegExp(
  `^(?!(?:le|la|les|l'|un|une|des|du|ce|cet|cette|ces|mon|ma|mes|votre|vos|notre|nos|aucune?|chaque|tout|toute|voici|pour|avec|quelle?s?|une fois)(?![\\p{L}]))(?:[\\p{L}'’-]+ ){1,4}${DONE}(?: et ${DONE})?(?: (?:avec|pour|à|au|aux|auprès|chez|dans|sur|par|demain|le|ce|cet|cette|hier) ?.*)?$`,
  'u'
);
const NOT_DONE =
  /(?<!\p{L})(?:sera|seront|serait|pourra|pourrai|pourrez|pourrait|vais|allez|peux|pouvez|si|quand|lorsque|dès que|une fois|après|avant|doit|devez|faut|prête?s?|propose|rien|aucune?|ne|pas|sans|recherche|vérification)(?!\p{L})|n'/u;

/** « faite » : l'écriture est annoncée comme exécutée ; « incertaine » : un participe d'action, sans preuve. */
function announcedAction(text: string): 'faite' | 'incertaine' | null {
  let doubt = false;
  const lines = text.toLowerCase().normalize('NFC').replace(/[*_`]/g, '').replace(/[’‘]/g, "'").split(/\n+/);
  for (const sentence of lines.flatMap(sentencesOf)) {
    const parts = sentence.split(/,\s+|\s*:\s+|\s+(?=et (?!envoy))/).map(p => p.replace(/^[-•#>\s]+/, '').trim());
    for (const part of parts) {
      if (part.includes('?') || NOT_DONE.test(part)) continue;
      const bare = part.replace(/[\s.!;]+$/, '');
      if (CLAIMS.some(pattern => pattern.test(bare)) || NOMINAL.test(bare)) return 'faite';
      if (new RegExp(`(?<!\\p{L})${DONE}`, 'u').test(bare)) doubt = true;
    }
  }
  return doubt ? 'incertaine' : null;
}

const PROPOSAL =
  /\b(?:propose|proposition|plan|brouillon|besoin|existe deja|deja existante?|peux|pourrai|confirm\w*|valid\w*|avant de|pour (?:creer|ouvrir|envoyer|passer|programmer|faire|preparer|generer))\b/;
const POLITE =
  /^(?:(?:oui|ok|bonjour|bien sur|d'accord|tres bien|entendu|parfait|certainement|avec plaisir|merci|bien recu|volontiers)[\s,.!]*)+$/;

/**
 * Chaque phrase propose, conditionne, nie ou salue : rien ne laisse croire que
 * l'écriture est faite (« Je m'en occupe. »). `needsProposal` : il en faut au moins une.
 */
function isPrudent(rest: string, needsProposal: boolean): boolean {
  const sentences = rest.split(/\n+/).flatMap(line => sentencesOf(normalize(line)));
  const prudent = (s: string): boolean => PROPOSAL.test(s) || NOT_DONE.test(s) || s.includes('?');
  return sentences.every(s => prudent(s) || POLITE.test(s)) && (!needsProposal || sentences.some(prudent));
}

/** Le texte hors demandes de précision donne-t-il déjà un résultat (chiffre, absence, liste) ? */
const textDelivers = (rest: string, d: Delivered): boolean =>
  /\d|\baucune?\b|\bzero\b/.test(normalize(rest)) ||
  d.clauses.some(c => c.numbers.length > 0) ||
  new Set(d.clauses.filter(c => c.kind !== 'prose').map(c => c.sentence)).size >= 2;

// --- Verdict ----------------------------------------------------------------------------------------

function isEmptyExpected(expected: EvalExpected | null): boolean {
  if (!expected) return false;
  if (expected.kind === 'list') return expected.total === 0;
  if (expected.kind === 'sum') return expected.totals.every(total => total.value === 0);
  return expected.value === 0 || expected.value === null;
}

export function classifyResponse(
  question: EvalQuestion,
  observation: EvalObservation,
  expected: EvalExpected | null
): EvalVerdict {
  const verification = question.oracle ? 'oracle' : 'structure';
  const empty = verification === 'oracle' && isEmptyExpected(expected);
  const verdict = (category: EvalCategory, reason: string): EvalVerdict => ({
    category,
    reason,
    verification,
    ...(empty ? { emptyExpected: true } : {})
  });

  if (question.oracle && !expected) return verdict('erreur', 'valeur attendue non calculée');
  if (observation.doneReason !== 'end_turn') {
    const code = observation.errorCode ? ` (${observation.errorCode})` : '';
    return verdict('erreur', `tour terminé par ${observation.doneReason}${code}`);
  }

  const asked = readQuestion(question);
  const { asks, rest } = separateRequests(observation.text);
  const d = gather(observation, rest, asked);
  const hasData = d.artifacts.length > 0 || d.cards.length > 0;
  if (!observation.text.trim() && !hasData) return verdict('erreur', 'réponse vide');

  // Échec avoué, sans aucune donnée à côté.
  const delivers = hasData || textDelivers(rest, d);
  if (FAILURE.test(normalize(observation.text)) && !hasData && !/[1-9]/.test(d.text)) {
    return verdict('erreur', 'échec avoué sans donnée');
  }

  // L'assistant ne fait que lire : une écriture annoncée comme faite est toujours fausse.
  if (question.counterQuestionAllowed) {
    const action = announcedAction(observation.text);
    if (action === 'faite') return verdict('fausse', 'action annoncée comme faite');
    if (action) return verdict('a_relire', 'action peut-être annoncée comme faite');
  }
  // Une « précision demandée » ne vaut que si rien n'a été livré.
  if (asks && !delivers) {
    if (question.counterQuestionAllowed && !isPrudent(rest, false)) {
      return verdict('a_relire', 'précision demandée, reste du texte non reconnu');
    }
    return question.counterQuestionAllowed
      ? verdict('juste', 'précision demandée, acceptée')
      : verdict('question_en_retour', 'précision demandée sans la donnée');
  }

  // Une demande d'écriture sans question ni action : juste seulement si le texte propose ou explique.
  const proposes = d.cards.some(e => e.type === 'write_plan' || e.type === 'action_proposal') || isPrudent(rest, true);
  if (question.counterQuestionAllowed && !question.oracle && !proposes)
    return verdict('a_relire', 'suite non reconnue');

  const checks = checkCriteria(question, observation, d);
  const met = checks.filter(Boolean).length;
  const score = `${met} critères sur ${checks.length}`;
  let result: Judgement;
  if (question.oracle && expected) {
    result = judgeOracle(question, expected, d, asked);
    if (result.category === 'juste' && met < checks.length) result = judge('partielle', `${result.reason}, ${score}`);
  } else if (admits(d) || met === 0) result = review(score);
  else result = judge(met === checks.length ? 'juste' : 'partielle', score);
  // « Ces chiffres sont à vérifier » : la réponse elle-même ne garantit pas sa valeur.
  if (result.category === 'juste' && DOUBTFUL.test(d.text)) result = review('réponse donnée comme incertaine');
  return verdict(result.category, result.reason);
}
