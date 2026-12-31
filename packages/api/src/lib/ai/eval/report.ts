import {
  EVAL_CATEGORIES,
  EVAL_MODULES,
  type EvalCategory,
  type EvalExpected,
  type EvalModule,
  type EvalObservation,
  type EvalQuestionType,
  type EvalResult,
  type EvalReview
} from './types';

/**
 * Rapport du banc (lot 0). Aucun texte de réponse ni donnée de l'agence, SAUF dans
 * la section « À relire », où un humain doit pouvoir trancher.
 */

export interface EvalReportMeta {
  generatedAt: string;
  provider: 'fake' | 'anthropic' | 'openrouter';
  notes: string[];
}

export type EvalTally = Record<EvalCategory, number> & {
  played: number;
  skipped: number;
  /** Parmi les justes : valeur attendue vide, donc peu probant. */
  justeOnEmpty: number;
  /** justes / (justes + fausses) ; `null` si aucune réponse n'est tranchée. */
  score: number | null;
  /** à relire / jouées : se lit toujours avec le score. */
  reviewShare: number | null;
};

export interface EvalFailure {
  id: string;
  module: EvalModule;
  type: EvalQuestionType;
  question: string;
  category: EvalCategory;
  reason: string;
  tools: string[];
  durationMs: number;
  providerCalls: number;
}

/** Une ligne par question jouée, pour relire aussi les « juste ». Ni donnée ni texte de réponse. */
export interface EvalOutcome {
  id: string;
  module: EvalModule;
  category: EvalCategory;
  verification: 'oracle' | 'structure';
  reason: string;
  emptyExpected: boolean;
  tools: string[];
}

export interface EvalToReview extends EvalReview {
  id: string;
  module: EvalModule;
  reason: string;
}

export interface EvalReport {
  meta: EvalReportMeta;
  global: EvalTally;
  modules: Record<EvalModule, EvalTally>;
  skipped: Array<{ id: string; module: EvalModule; reason: string }>;
  /** Questions jouées jugées sur la forme seulement. */
  structureOnly: number;
  providerCalls: number;
  failures: EvalFailure[];
  /** Hors du taux ; seule partie du rapport qui contient des données de l'agence. */
  toReview: EvalToReview[];
  results: EvalOutcome[];
}

function tally(results: EvalResult[]): EvalTally {
  const counts = Object.fromEntries(EVAL_CATEGORIES.map(c => [c, 0])) as Record<EvalCategory, number>;
  let played = 0;
  let justeOnEmpty = 0;
  for (const result of results) {
    if (!result.verdict) continue;
    played += 1;
    counts[result.verdict.category] += 1;
    if (result.verdict.category === 'juste' && result.verdict.emptyExpected) justeOnEmpty += 1;
  }
  const decided = counts.juste + counts.fausse;
  const score = decided ? counts.juste / decided : null;
  const reviewShare = played ? counts.a_relire / played : null;
  return { ...counts, played, skipped: results.length - played, justeOnEmpty, score, reviewShare };
}

const MAX_ANSWER = 2000;
const MAX_ROWS = 10;
const cut = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max)}…` : text);
const joined = (values: string[]): string =>
  values.length > MAX_ROWS
    ? `${values.slice(0, MAX_ROWS).join(' ; ')} ; … (${values.length} au total)`
    : values.join(' ; ');

function describeExpected(expected: EvalExpected | null): string {
  if (!expected) return 'jugée sur la forme, aucune valeur attendue';
  switch (expected.kind) {
    case 'count':
      return String(expected.value);
    case 'sum':
      return expected.totals.map(t => `${t.value} ${t.currency ?? '(sans devise)'}`).join(' ; ') || 'aucun montant';
    case 'list':
      return `${expected.total} ligne(s)${expected.total ? ` : ${joined(expected.items.map(labels => labels.join(' / ')))}` : ''}`;
    case 'value':
      return expected.value === null ? 'aucune valeur' : `${expected.value} ${expected.currency ?? ''}`.trim();
  }
}

const describeRow = (record: object): string =>
  Object.values(record)
    .filter(value => typeof value === 'string' || typeof value === 'number')
    .join(', ');

/** Le texte, puis un aperçu des tableaux, indicateurs et cartes joints. */
function describeAnswer({ text, artifacts, events }: EvalObservation): string {
  const parts = [cut(text.trim(), MAX_ANSWER) || '(aucun texte)'];
  const attached = [...artifacts, ...events.flatMap(event => (event.type === 'artifact' ? [event.artifact] : []))];
  for (const artifact of new Map(attached.map(a => [a.id, a])).values()) {
    if (artifact.kind === 'table') {
      const total = artifact.totals ? ` ; totaux : ${describeRow(artifact.totals)}` : '';
      parts.push(`[Tableau « ${artifact.title} »] ${joined(artifact.rows.map(describeRow))}${total}`);
    } else if (artifact.kind === 'indicators') {
      const cards = artifact.cards.map(c => `${c.label} : ${c.value} ${c.currency ?? ''}`.trim());
      parts.push(`[Indicateurs « ${artifact.title} »] ${joined(cards)}`);
    } else parts.push(`[${artifact.kind} « ${artifact.title} »]`);
  }
  for (const event of events) {
    if (event.type === 'property_results') parts.push(`[Biens trouvés] ${event.total}`);
    else if (event.type === 'lease_results' || event.type === 'document_list') {
      parts.push(`[${event.type}] ${event.items.length} ligne(s)`);
    }
  }
  return parts.join('\n');
}

/** Ce qu'il faut à un humain pour trancher une réponse `a_relire`. */
export const reviewOf = (
  question: string,
  expected: EvalExpected | null,
  observation: EvalObservation
): EvalReview => ({ question, expected: describeExpected(expected), answer: describeAnswer(observation) });

export function buildReport(results: EvalResult[], meta: EvalReportMeta): EvalReport {
  const failures: EvalFailure[] = [];
  const skipped: EvalReport['skipped'] = [];
  const outcomes: EvalOutcome[] = [];
  const toReview: EvalToReview[] = [];
  for (const result of results) {
    const { id, module, type, question, verdict, tools, durationMs, providerCalls } = result;
    if (!verdict) {
      skipped.push({ id, module, reason: result.skipped ?? 'motif non précisé' });
      continue;
    }
    const { category, reason, verification, emptyExpected = false } = verdict;
    outcomes.push({ id, module, category, verification, reason, emptyExpected, tools });
    if (category === 'a_relire') {
      const review = result.review ?? { question, expected: 'non transmis', answer: 'non transmise' };
      toReview.push({ id, module, reason, ...review });
    } else if (category !== 'juste') {
      failures.push({ id, module, type, question, category, reason, tools, durationMs, providerCalls });
    }
  }
  return {
    meta,
    global: tally(results),
    modules: Object.fromEntries(
      EVAL_MODULES.map(module => [module, tally(results.filter(r => r.module === module))])
    ) as Record<EvalModule, EvalTally>,
    skipped,
    structureOnly: results.filter(r => r.verdict?.verification === 'structure').length,
    providerCalls: results.reduce((sum, r) => sum + r.providerCalls, 0),
    failures,
    toReview,
    results: outcomes
  };
}

const cell = (value: string | number): string =>
  String(value)
    .replace(/\|/g, '\\|')
    .replace(/\s*\n\s*/g, ' ');
const row = (values: Array<string | number>): string => `| ${values.map(cell).join(' | ')} |`;
const table = (header: string[], rows: Array<Array<string | number>>): string[] => [
  row(header),
  row(header.map(() => '---')),
  ...rows.map(row)
];
const percent = (score: number | null): string => (score === null ? 'non mesuré' : `${Math.round(score * 100)} %`);

const onEmpty = (count: number): string => `dont ${count} sur résultat attendu vide`;

const tallyRow = (label: string, t: EvalTally): Array<string | number> => [
  label,
  percent(t.score),
  t.played,
  t.justeOnEmpty ? `${t.juste} (${onEmpty(t.justeOnEmpty)})` : t.juste,
  t.fausse,
  t.a_relire ? `${t.a_relire} (${percent(t.reviewShare)})` : 0,
  t.partielle,
  t.question_en_retour,
  t.erreur,
  t.skipped
];

const quoted = (text: string): string[] => text.split(/\r?\n/).map(line => `  > ${line}`);

const reviewSection = (toReview: EvalToReview[]): string[] =>
  toReview.length === 0
    ? ['Aucune.']
    : [
        "Cette section contient des données de l'agence : ne pas partager ni committer ce rapport.",
        ...toReview.flatMap(item => [
          '',
          `### ${item.id} (${item.module})`,
          '',
          `- Motif : ${item.reason}`,
          `- Question : ${item.question}`,
          `- Attendu : ${item.expected}`,
          '- Réponse :',
          '',
          ...quoted(item.answer)
        ])
      ];

export function renderMarkdown(report: EvalReport): string {
  const { meta, global, skipped, failures, toReview } = report;
  const lines = [
    "# Banc d'évaluation de l'assistant",
    '',
    `- Date : ${meta.generatedAt}`,
    `- Fournisseur : ${meta.provider}`,
    `- Taux de réussite : ${percent(global.score)} (${global.juste} justes sur ${global.juste + global.fausse} tranchées, ${onEmpty(global.justeOnEmpty)})`,
    `- Part à relire : ${percent(global.reviewShare)} (${global.a_relire} sur ${global.played} jouées), hors du taux : à trancher à la main`,
    ...(global.a_relire
      ? ['- Taux provisoire : les mauvaises réponses partent plus souvent en relecture que les bonnes.']
      : []),
    `- Aussi hors du taux : ${global.partielle} partielles, ${global.question_en_retour} questions en retour, ${global.erreur} erreurs`,
    ...(global.justeOnEmpty
      ? ['- Les questions à résultat attendu vide mesurent peu : jouer le banc sur une base fournie.']
      : []),
    `- Jugées sur la structure seulement : ${report.structureOnly} sur ${global.played}`,
    `- Appels au fournisseur : ${report.providerCalls}`,
    ...meta.notes.map(note => `- Note : ${note}`),
    '',
    '## Résultats par module',
    '',
    ...table(
      [
        'Module',
        'Taux',
        'Jouées',
        'Justes',
        'Fausses',
        'À relire',
        'Partielles',
        'Questions en retour',
        'Erreurs',
        'Non jouées'
      ],
      [...EVAL_MODULES.map(m => tallyRow(m, report.modules[m])), tallyRow('Total', global)]
    ),
    '',
    `## Échecs (${failures.length})`,
    '',
    ...(failures.length
      ? table(
          ['Id', 'Module', 'Type', 'Question', 'Catégorie', 'Raison', 'Outils', 'Durée (ms)', 'Appels'],
          failures.map(f => [
            f.id,
            f.module,
            f.type,
            f.question,
            f.category,
            f.reason,
            f.tools.join(', '),
            f.durationMs,
            f.providerCalls
          ])
        )
      : ['Aucun.']),
    '',
    `## À relire (${toReview.length})`,
    '',
    ...reviewSection(toReview),
    '',
    `## Non jouées (${skipped.length})`,
    '',
    ...(skipped.length
      ? table(
          ['Id', 'Module', 'Motif'],
          skipped.map(s => [s.id, s.module, s.reason])
        )
      : ['Aucune.']),
    ''
  ];
  return lines.join('\n');
}
