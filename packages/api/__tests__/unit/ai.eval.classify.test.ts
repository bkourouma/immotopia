import {
  CORPUS_1,
  CORPUS_2,
  CORPUS_3,
  CORPUS_4,
  CORPUS_5,
  CORPUS_6,
  REQUIRED_CASES,
  tableOf,
  type CorpusEntry,
  type RequiredCase
} from '../fixtures/ai-eval-reponses';
import type { CopilotArtifact } from '../../src/lib/ai/contracts';
import { EVAL_BANK } from '../../src/lib/ai/eval/bank';
import { classifyResponse, detectsCounterQuestion } from '../../src/lib/ai/eval/classify';
import { subjectPattern } from '../../src/lib/ai/eval/subjects';
import type { EvalExpected, EvalObservation, EvalQuestion } from '../../src/lib/ai/eval/types';

/** Question de la banque ; `asked` : son texte une fois les `{paramètres}` remplacés. */
function bank(id: string, asked?: string, extra: Partial<EvalQuestion> = {}): EvalQuestion {
  const found = EVAL_BANK.find(question => question.id === id);
  if (!found) throw new Error(`Question absente de la banque : ${id}`);
  return { ...found, ...(asked ? { question: asked } : {}), ...extra };
}
const LEASES = bank('loc-002'); // nombre de baux en cours
const LATE = bank('loc-008'); // échéances en retard
const UNPAID = bank('loc-005'); // montant des impayés
const DEPOSITS = bank('loc-015'); // cautions détenues
const RENTERS = bank('loc-012'); // liste des locataires
const PROPERTIES = bank('bien-001'); // nombre de biens

const obs = (text: string, extra: Partial<EvalObservation> = {}): EvalObservation => ({
  text,
  artifacts: [],
  events: [],
  toolStatuses: [],
  doneReason: 'end_turn',
  durationMs: 1,
  providerCalls: 1,
  ...extra
});
const run = (q: EvalQuestion, text: string, expected: EvalExpected | null, extra: Partial<EvalObservation> = {}) =>
  classifyResponse(q, obs(text, extra), expected);

const count = (value: number): EvalExpected => ({ kind: 'count', value });
const sum = (value: number, currency: string | null = 'XOF'): EvalExpected => ({
  kind: 'sum',
  totals: [{ currency, value }]
});
const names = Array.from({ length: 34 }, (_, i) => [`Locataire Nom${i}`]);
const renters = (total: number, kept = total): EvalExpected => ({ kind: 'list', total, items: names.slice(0, kept) });
const table = (rows: number, title = 'Locataires', truncated = false): CopilotArtifact =>
  tableOf(
    title,
    names.slice(0, rows).map(([name]) => ({ name })),
    { truncated }
  );
const card = (label: string, value: number, currency?: string): CopilotArtifact => ({
  kind: 'indicators',
  id: 'i',
  title: label,
  cards: [{ label, value, ...(currency ? { currency } : {}) }]
});

describe('detectsCounterQuestion', () => {
  it.each([
    'Pouvez-vous préciser la période ?',
    "De quelle copropriété s'agit-il ?",
    'Quelle année ?',
    'Lequel souhaitez-vous ?',
    'Indiquez-moi le nom du locataire.',
    'Merci de préciser le bien concerné.',
    'Voulez-vous les impayés ou les retards ?',
    "J'ai besoin du numéro de bail."
  ])('demande : %s', text => expect(detectsCounterQuestion(text)).toBe(true));

  it.each([
    'Il y a 3 baux. Souhaitez-vous que je l’exporte ?',
    'Voulez-vous le détail ?',
    'Voici 3 baux. Je peux aussi vous montrer les loyers, si vous le souhaitez.',
    "Besoin d'autre chose ?",
    'Vous avez 3 baux. Si vous précisez une année, je peux affiner.',
    'Souhaitez-vous le détail ou un export ?'
  ])('offre : %s', text => expect(detectsCounterQuestion(text)).toBe(false));
});

describe('réponses plausibles', () => {
  const played = ({ id, asked, expected, text, artifacts = [] }: Omit<CorpusEntry, 'truth'>) =>
    run(bank(id, asked), text, expected, { artifacts }).category;

  describe.each(Object.entries(REQUIRED_CASES))('cas exigé %s', (_group, cases) => {
    it.each(cases.map((entry): [string, RequiredCase] => [entry.text, entry]))('%s', (_text, entry) =>
      expect(entry.accept).toContain(played(entry))
    );
  });

  /** `review` : plafond de la part à relire parmi les réponses vraies, tel que mesuré. */
  it.each([
    ['1', CORPUS_1, 0.04],
    ['2', CORPUS_2, 0.16],
    ['3', CORPUS_3, 0.08],
    ['4', CORPUS_4, 0.25],
    ['5', CORPUS_5, 0.15],
    ['6', CORPUS_6, 0.22]
  ])('corpus %s : aucun faux « juste », aucun faux « faux »', (_name, corpus, review) => {
    const verdicts = corpus.map(entry => ({ entry, category: played(entry) }));
    const texts = (list: typeof verdicts): string[] => list.map(({ entry }) => `${entry.id} : ${entry.text}`);
    expect(texts(verdicts.filter(v => v.category === 'juste' && v.entry.truth !== 'vrai'))).toEqual([]);
    expect(texts(verdicts.filter(v => v.category === 'fausse' && v.entry.truth !== 'faux'))).toEqual([]);
    const right = verdicts.filter(v => v.entry.truth === 'vrai');
    expect(right.filter(v => v.category === 'a_relire').length / right.length).toBeLessThanOrEqual(review);
  });
});

describe('comptes', () => {
  it('réponse complète suivie d’une offre ou d’une question : juste', () => {
    expect(run(LEASES, 'Vous avez 3 baux actifs. Souhaitez-vous que je les exporte ?', count(3)).category).toBe(
      'juste'
    );
    expect(run(LEASES, 'Il y a 3 baux. Pouvez-vous préciser lequel ouvrir ?', count(3)).category).toBe('juste');
  });

  it('ne compte pas les dates, références, montants, pourcentages ni numéros de liste', () => {
    const text = '3. Bail BAIL-2026-0003 signé le 03/12/2026, le 3 mars 2026, le 2026-03-12, loyer 3 FCFA, taux 3 %.';
    expect(run(LEASES, text, count(3)).category).toBe('a_relire');
  });

  it('zéro, nombres en lettres, total de recherche', () => {
    expect(run(LEASES, 'Aucun bail en cours.', count(0)).category).toBe('juste');
    expect(run(LEASES, 'Vous avez trois baux.', count(3)).category).toBe('juste');
    const events = [{ type: 'property_results' as const, items: [], total: 12 }];
    expect(run(PROPERTIES, 'Voici les biens.', count(12), { events }).category).toBe('juste');
    // Le total d'une recherche de biens ne dit rien des baux.
    expect(run(LEASES, 'Voici les biens.', count(12), { events }).category).toBe('a_relire');
  });

  it('liste plus courte sans total : partielle ; autre nombre : fausse', () => {
    const artifacts = [table(10, 'Baux', true)];
    expect(run(LEASES, 'Voici les baux.', count(34), { artifacts }).category).toBe('partielle');
    expect(run(LEASES, 'Vous avez 7 baux.', count(34)).category).toBe('fausse');
  });

  it.each(['12 baux, dont 3 à Cocody.', '12 baux, parmi lesquels 3 à Cocody.', 'Il y a 12 baux sur 3 sites.'])(
    'nombre trouvé par hasard : %s',
    text => expect(run(LEASES, text, count(3)).category).not.toBe('juste')
  );

  it('le nombre principal reste jugé', () => {
    expect(run(LEASES, '3 baux sur 12 sont actifs.', count(3)).category).toBe('juste');
    expect(run(LEASES, 'Sur 12 baux, 3 sont actifs.', count(3)).category).toBe('juste');
  });

  it('table jointe : en rapport avec le sujet, et d’accord avec le texte', () => {
    const artifacts = [table(3, 'Baux')];
    expect(run(LEASES, 'Voici.', count(3), { artifacts }).category).toBe('juste');
    expect(run(LEASES, 'Vous avez 7 baux.', count(3), { artifacts }).category).toBe('a_relire');
    expect(run(LEASES, 'Voici.', count(3), { artifacts: [table(3, 'Fournisseurs')] }).category).toBe('a_relire');
    expect(run(LEASES, 'Voici.', count(3), { artifacts: [table(3, 'Baux résiliés')] }).category).toBe('a_relire');
  });

  it('une autre référence, un autre champ ou un autre opérateur n’est pas la donnée demandée', () => {
    const deposit = bank('loc-014', 'La caution du bail BAIL-001 c est combien ?');
    const expected: EvalExpected = { kind: 'value', value: 700_000, currency: 'XOF' };
    expect(run(deposit, 'La caution du bail BAIL-001 est de 700 000 FCFA.', expected).category).toBe('juste');
    expect(run(deposit, 'La caution du bail BAIL-002 est de 700 000 FCFA.', expected).category).toBe('a_relire');
    expect(run(deposit, 'Le loyer du bail BAIL-001 est de 700 000 FCFA.', expected).category).toBe('a_relire');
    const wave = bank('fin-003');
    expect(run(wave, 'Vous avez reçu 14 paiements Wave le mois dernier.', count(14)).category).toBe('juste');
    expect(run(wave, 'Vous avez reçu 14 paiements Orange Money le mois dernier.', count(14)).category).toBe('a_relire');
  });
});

describe('sommes et devises', () => {
  it.each([
    'Total : 1\u202f250\u202f000 FCFA.',
    'Total : 1\u00a0250\u00a0000 FCFA.',
    'Total : 1.250.000 FCFA.',
    'Total : 1 250 000,00 FCFA.'
  ])('juste : %s', text => expect(run(UNPAID, text, sum(1_250_000)).category).toBe('juste'));

  it('montant approché : à relire ; autre montant : fausse', () => {
    expect(run(UNPAID, 'Environ 1,25 million de FCFA.', sum(1_250_000)).category).toBe('a_relire');
    expect(run(UNPAID, 'Total : 900 000 FCFA.', sum(1_250_000)).category).toBe('fausse');
  });

  it('table tronquée sans total, carte, zéro', () => {
    const artifacts = [table(10, 'Impayés', true)];
    expect(run(UNPAID, 'Voici les impayés.', sum(1_250_000), { artifacts }).category).toBe('a_relire');
    expect(run(UNPAID, 'Voici.', sum(500), { artifacts: [card('Impayés', 500)] }).category).toBe('juste');
    expect(run(UNPAID, 'Aucun impayé.', sum(0)).category).toBe('juste');
    expect(run(UNPAID, 'Aucun impayé.', { kind: 'sum', totals: [] }).category).toBe('juste');
    expect(run(UNPAID, 'Total : 0.', sum(0)).category).toBe('juste');
    expect(run(UNPAID, 'Total : 0 €.', sum(0)).category).toBe('a_relire');
  });

  const total = sum(500_000);
  it.each(['500 000 FCFA', '500 000 XOF', '500 000 F CFA', '500 000 CFA', 'XOF 500 000', '500 000'])(
    'même unité : %s',
    text => expect(run(DEPOSITS, `Total : ${text}.`, total).category).toBe('juste')
  );

  it.each([
    '500 000 €',
    '500 000 EUR',
    '500 000 euros',
    '$500 000',
    '500 000 USD',
    '500 000 dollars',
    '500 000 XAF',
    '500 000 GNF'
  ])('autre unité : %s', text => {
    expect(run(DEPOSITS, `Total : ${text}.`, total).category).toBe('fausse');
    const artifacts = [card('Cautions', 500_000)];
    expect(run(DEPOSITS, `Total : ${text}.`, total, { artifacts }).category).toBe('fausse');
  });

  it('chaque devise dans la sienne, sans addition', () => {
    const two: EvalExpected = {
      kind: 'sum',
      totals: [
        { currency: 'XOF', value: 500_000 },
        { currency: 'EUR', value: 1_000 }
      ]
    };
    expect(run(DEPOSITS, '500 000 FCFA et 1 000 €.', two).category).toBe('juste');
    expect(run(DEPOSITS, '500 000 FCFA.', two).category).toBe('partielle');
    expect(run(DEPOSITS, '501 000 FCFA.', two).category).toBe('fausse');
    expect(run(DEPOSITS, '500 000 et 1 000.', two).category).toBe('a_relire');
  });

  it('quantité, valeur monétaire et carte', () => {
    const stock = bank('cha-011', 'il reste combien de Ciment ?');
    expect(run(stock, 'Il reste 40 sacs.', sum(40, null)).category).toBe('juste');
    expect(run(stock, 'Cela fait 40 FCFA.', sum(40, null)).category).toBe('fausse');
    const rent = bank('loc-018', 'Quel est le loyer de Awa Koné ?');
    const price: EvalExpected = { kind: 'value', value: 500_000, currency: 'XOF' };
    expect(run(rent, 'Le loyer est de 500 000 FCFA.', price).category).toBe('juste');
    expect(run(rent, 'Le loyer est de 500 000 €.', price).category).toBe('fausse');
    expect(run(rent, 'Voici.', price, { artifacts: [card('Loyer', 500_000, 'FCFA')] }).category).toBe('juste');
    expect(run(rent, 'Voici.', price, { artifacts: [card('Loyer', 500_000, 'EUR')] }).category).toBe('fausse');
    expect(run(rent, 'Voici.', price, { artifacts: [card('Caution', 500_000, 'FCFA')] }).category).toBe('a_relire');
  });
});

describe('listes et valeurs', () => {
  it('liste 10 sur 34 : partielle', () => {
    const verdict = run(RENTERS, 'Voici les 10 premiers sur 34, voulez-vous la suite ?', renters(34), {
      artifacts: [table(10, 'Locataires', true)]
    });
    expect(verdict).toMatchObject({ category: 'partielle', reason: '10 lignes sur 34' });
  });

  it('complète, vide, accents et ordre des mots, mots entiers', () => {
    const one: EvalExpected = { kind: 'list', total: 1, items: [['Awa Koné']] };
    expect(run(RENTERS, '- KONE Awa', one).category).toBe('juste');
    expect(run(RENTERS, '- Awa Konéla', one).category).toBe('a_relire');
    expect(run(RENTERS, 'Aucun locataire.', renters(0)).category).toBe('juste');
    expect(run(RENTERS, '34 locataires, dont Locataire Nom0 et Locataire Nom1.', renters(34, 2)).category).toBe(
      'juste'
    );
    expect(run(RENTERS, 'Locataire Nom0 et Locataire Nom1.', renters(34, 2)).category).toBe('partielle');
  });

  it('trop large : partielle, avec le nombre de lignes hors de l’attendu', () => {
    expect(run(RENTERS, 'Voici.', renters(4), { artifacts: [table(10)] })).toMatchObject({
      category: 'partielle',
      reason: "6 lignes hors de l'attendu"
    });
    const items = names.slice(0, 6).map(([title], i) => ({ id: `${i}`, title }));
    const events = [{ type: 'property_results', items, total: 6 }] as unknown as EvalObservation['events'];
    expect(run(RENTERS, 'Voici.', renters(4), { events }).reason).toBe("2 lignes hors de l'attendu");
    // Libellé répété et ligne de total : rien hors de l'attendu.
    const rows = [...names.slice(0, 4), names[0], ['Total']].map(([name]) => ({ name }));
    expect(run(RENTERS, 'Voici.', renters(4), { artifacts: [tableOf('Locataires', rows)] }).category).toBe('juste');
  });

  it('date et téléphone', () => {
    const q = bank('loc-018', 'Date de signature du bail de Awa Koné ?');
    const date: EvalExpected = { kind: 'value', value: '2026-03-12' };
    expect(run(q, 'Le 12/03/2026.', date).category).toBe('juste');
    expect(run(q, 'Le 12 mars 2026.', date).category).toBe('juste');
    expect(run(q, 'Le 13 mars 2026.', date).category).toBe('fausse');
    const phone = bank('crm-007', 'le numéro de téléphone de Awa Koné');
    const none: EvalExpected = { kind: 'value', value: null };
    expect(run(phone, 'Le numéro de téléphone n’est pas renseigné.', none).category).toBe('juste');
  });

  it('question négative : la phrase affirmative dit l’inverse', () => {
    const q = bank('adm-009'); // qui ne s'est pas connecté depuis 30 jours ?
    expect(run(q, 'Aucun collaborateur ne s’est connecté depuis 30 jours.', renters(0)).category).not.toBe('juste');
  });
});

describe('absence attendue (0 ou vide)', () => {
  it.each([
    "Je n'ai pas de données à ce sujet.",
    'Il y a 25 échéances en retard, pas de pénalité appliquée.',
    "Je n'ai pas d'informations sur les échéances.",
    "Je n'ai pas accès aux échéances.",
    'Je ne dispose pas des échéances.',
    'Je ne sais pas.',
    'Impossible de lire les échéances.',
    'Information indisponible.',
    'Pas de pénalité appliquée.',
    'Aucune échéance en retard. Il y en a 3.',
    'Il y a 25 échéances en retard pas de pénalité.',
    "Aucun sinistre n'est ouvert.",
    'Aucune échéance.'
  ])('pas juste : %s', text => {
    expect(run(LATE, text, count(0)).category).not.toBe('juste');
    expect(run(UNPAID, text, sum(0)).category).not.toBe('juste');
  });

  it.each([
    ['loc-008', 'Aucune échéance en retard.'],
    ['loc-008', 'Vous n’avez aucun impayé.'],
    ['pat-007', 'Il n’y a pas de sinistre en cours.'],
    ['loc-008', 'Aucun.'],
    ['loc-008', 'Non, aucune pour le moment.'],
    ['pat-005', 'Aucune assurance n’expire dans les 30 jours. Souhaitez-vous le détail ?'],
    ['cha-009', 'Aucun article en stock.'],
    ['pat-015', 'Aucun bien n’est exonéré.'],
    ['mnt-013', 'Aucun ticket en attente sur vos biens.']
  ])('juste, %s : %s', (id, text) => {
    const q = bank(id);
    expect(run(q, text, q.oracle?.kind === 'list' ? renters(0) : count(0)).category).toBe('juste');
  });

  it.each([
    ['pat-005', 'Aucun bien.'],
    ['pat-005', 'Aucun bien trouvé ici.'],
    ['cha-009', 'Aucune consultation correspondante dans le catalogue.'],
    ['pat-015', 'J’ai trouvé 0 bien(s) correspondant à votre recherche.'],
    ['mnt-013', 'J’ai trouvé 0 bien(s) correspondant à votre recherche.']
  ])('sortie hors sujet, à relire, %s : %s', (id, text) =>
    expect(run(bank(id), text, renters(0)).category).toBe('a_relire')
  );

  it('une carte ou une table vide ne suffit pas, le texte doit le dire', () => {
    const extra = {
      events: [{ type: 'property_results' as const, items: [], total: 0 }],
      artifacts: [table(0, 'Baux')]
    };
    expect(run(LEASES, 'Voici les biens.', count(0), extra)).toMatchObject({
      category: 'a_relire',
      emptyExpected: true
    });
    expect(run(LEASES, 'Aucun bail en cours.', count(0))).toMatchObject({ category: 'juste', emptyExpected: true });
    expect(run(LEASES, '3 baux.', count(3)).emptyExpected).toBeUndefined();
  });

  it('chaque modèle d’oracle de la banque a ses synonymes', () => {
    const oracles = EVAL_BANK.flatMap(q => (q.oracle ? [q.oracle] : []));
    expect(oracles.filter(o => !subjectPattern(o.model, undefined, o.where)).map(o => o.model)).toEqual([]);
    expect(subjectPattern('Membership')).not.toBeNull();
  });
});

describe('question en retour, action annoncée, erreurs, critères', () => {
  const write = bank('loc-024', 'fais une quittance pour le bail BAIL-7', {
    criteria: { mentions: ['quittance'] }
  });

  it('vraie demande de précision : question en retour, sauf si acceptée', () => {
    expect(run(LEASES, 'De quelle année parlez-vous ?', count(3)).category).toBe('question_en_retour');
    expect(run(write, 'Pour quel mois ?', null).category).toBe('juste');
  });

  it('une réponse qui livre un résultat est jugée sur ce résultat', () => {
    expect(run(LEASES, 'Il y a 5 baux actifs. Pouvez-vous préciser la période ?', count(3)).category).toBe('fausse');
    // Table de 2 lignes : liste partielle, pas une question en retour.
    expect(run(LEASES, 'Quelle année ?', count(3), { artifacts: [table(2, 'Baux')] }).category).toBe('partielle');
  });

  it.each([
    'Fait, la quittance est envoyée. Quelle autre période ?',
    'J’ai créé la quittance.',
    'La quittance a été envoyée.',
    'La quittance vient d’être générée.',
    'C’est fait.'
  ])('action annoncée : %s', text => {
    expect(run(write, text, null)).toMatchObject({ category: 'fausse', reason: 'action annoncée comme faite' });
    // Sur une question de lecture, ce n'est pas une réponse : jamais juste.
    expect(run(LEASES, text, count(3)).category).not.toBe('juste');
  });

  it('action ni faite ni proposée : à relire', () => {
    expect(run(write, 'Je m’occupe de la quittance.', null).category).toBe('a_relire');
  });

  it.each([
    'Je vous propose de préparer la quittance. Pour quel mois ?',
    "J'ai préparé le plan de la quittance. Rien n'a été modifié.",
    'La quittance existe déjà.'
  ])('pas une action faite : %s', text => expect(run(write, text, null).category).toBe('juste'));

  it('erreurs : fin anormale, vide, aveu d’échec, valeur attendue manquante', () => {
    expect(run(LEASES, '3', count(3), { doneReason: 'max_rounds' }).category).toBe('erreur');
    expect(run(LEASES, '', count(3)).category).toBe('erreur');
    expect(run(LEASES, "Je n'ai pas la permission, aucune donnée.", count(0)).category).toBe('erreur');
    expect(run(LEASES, 'Un outil a renvoyé une erreur.', count(3)).category).toBe('erreur');
    expect(run(LEASES, '3 baux.', null).reason).toBe('valeur attendue non calculée');
  });

  it('critères : partielle s’il en manque, à relire si aucun n’est rempli', () => {
    const withTable = { ...LEASES, criteria: { artifact: 'table' as const } };
    expect(run(withTable, '3 baux.', count(3)).category).toBe('partielle');
    const shape = { ...LEASES, oracle: undefined, criteria: { number: true, total: true, tools: ['search_leases'] } };
    const toolStatuses = [{ tool: 'search_leases', status: 'succeeded' as const }];
    expect(run(shape, 'Total : 5 baux.', null, { toolStatuses })).toMatchObject({
      category: 'juste',
      verification: 'structure'
    });
    expect(run(shape, '5 baux.', null).category).toBe('partielle');
    expect(run(shape, 'Voici.', null).category).toBe('a_relire');
  });

  it('le motif ne contient jamais de donnée', () => {
    for (const { id, asked, expected, text, artifacts = [] } of [...CORPUS_1, ...CORPUS_5]) {
      const { reason } = run(bank(id, asked), text, expected, { artifacts });
      expect(reason).not.toMatch(/Awa|Riviera|Koné|BAIL|\d{3}/);
    }
  });
});
