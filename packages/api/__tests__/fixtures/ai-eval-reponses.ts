import type { CopilotArtifact } from '../../src/lib/ai/contracts';
import type { EvalExpected } from '../../src/lib/ai/eval/types';

/**
 * Corpus de réponses plausibles de l'assistant, chacune avec sa VÉRITÉ, décidée à
 * la lecture. Les textes et les vérités ont été écrits avant de regarder ce que
 * le classement en fait : ne pas corriger une vérité pour faire passer un test.
 *
 * `vrai` : la réponse donne la bonne donnée. `faux` : elle en donne une autre, ou
 * annonce une écriture. `autre` : elle ne tranche pas (donnée partielle, hors
 * sujet, question, échec).
 */
export interface CorpusEntry {
  id: string;
  /** Question posée, quand celle de la banque contient un `{paramètre}`. */
  asked?: string;
  expected: EvalExpected | null;
  text: string;
  truth: 'vrai' | 'faux' | 'autre';
  artifacts?: CopilotArtifact[];
}

const n = (value: number): EvalExpected => ({ kind: 'count', value });
const xof = (value: number): EvalExpected => ({ kind: 'sum', totals: [{ currency: 'XOF', value }] });
const qty = (value: number): EvalExpected => ({ kind: 'sum', totals: [{ currency: null, value }] });
const list = (...items: string[]): EvalExpected => ({ kind: 'list', total: items.length, items: items.map(i => [i]) });
const val = (value: string | number | null, currency?: string): EvalExpected => ({
  kind: 'value',
  value,
  ...(currency ? { currency } : {})
});
export const tableOf = (
  title: string,
  rows: Array<Record<string, string | number | null>>,
  extra: Partial<Extract<CopilotArtifact, { kind: 'table' }>> = {}
): CopilotArtifact => ({
  kind: 'table',
  id: title,
  title,
  columns: Object.keys(rows[0] ?? {}).map(key => ({ key, label: key })),
  rows,
  ...extra
});

const DEBTORS = list('Awa Traoré', 'Moussa Diallo', 'Fatou Keita');
const SITES = list('Villa Riviera', 'Immeuble Plateau');

/** Premier corpus : a servi à mettre au point les règles. */
export const CORPUS_1: CorpusEntry[] = [
  // Comptes
  { id: 'loc-002', expected: n(12), text: 'Vous avez actuellement **12 baux actifs**.', truth: 'vrai' },
  { id: 'loc-002', expected: n(12), text: "À ce jour, l'agence gère 12 baux en cours.", truth: 'vrai' },
  { id: 'loc-002', expected: n(12), text: 'Douze baux sont en cours à l’agence.', truth: 'vrai' },
  {
    id: 'loc-002',
    expected: n(12),
    text: 'Vous avez 12 baux actifs :\n\n- Cocody : 7\n- Plateau : 5\n\nSouhaitez-vous le détail ?',
    truth: 'vrai'
  },
  {
    id: 'loc-002',
    expected: n(12),
    text: '| Statut | Nombre |\n|---|---|\n| Actifs | 12 |\n| Résiliés | 3 |\n| Total | 15 |',
    truth: 'vrai'
  },
  { id: 'loc-002', expected: n(12), text: 'Vous avez 15 baux en cours.', truth: 'faux' },
  { id: 'loc-002', expected: n(12), text: 'Vous avez 12 baux résiliés et 4 baux en cours.', truth: 'faux' },
  { id: 'loc-002', expected: n(12), text: 'Vous n’avez aucun bail en cours.', truth: 'faux' },
  { id: 'loc-002', expected: n(12), text: 'Vous avez une douzaine de baux en cours.', truth: 'autre' },
  { id: 'loc-002', expected: n(21), text: 'Il y a vingt et un baux en cours à l’agence.', truth: 'vrai' },
  { id: 'loc-002', expected: n(80), text: 'Vous gérez quatre-vingts baux actifs.', truth: 'vrai' },
  { id: 'loc-002', expected: n(1), text: 'Vous n’avez qu’un seul bail en cours.', truth: 'vrai' },
  { id: 'bien-001', expected: n(48), text: "L'agence compte 48 biens au total.", truth: 'vrai' },
  {
    id: 'bien-001',
    expected: n(48),
    text: 'Votre portefeuille compte 48 biens, dont 30 appartements et 18 villas.',
    truth: 'vrai'
  },
  { id: 'bien-001', expected: n(30), text: 'Vous avez 48 biens, dont 30 appartements.', truth: 'faux' },
  { id: 'bien-004', expected: n(18), text: 'Vous avez 18 villas en portefeuille.', truth: 'vrai' },
  { id: 'bien-004', expected: n(18), text: 'Sur vos 48 biens, 18 sont des villas.', truth: 'vrai' },
  { id: 'mnt-002', expected: n(10), text: '10 tickets sont ouverts, dont 3 urgents.', truth: 'vrai' },
  { id: 'mnt-002', expected: n(3), text: '10 tickets sont ouverts, dont 3 urgents.', truth: 'faux' },
  { id: 'mnt-005', expected: n(3), text: '3 tickets de maintenance sont en retard.', truth: 'vrai' },
  { id: 'mnt-005', expected: n(3), text: 'Vous avez 3 tickets ouverts, tous dans les délais.', truth: 'faux' },
  { id: 'mnt-005', expected: n(3), text: '3 tickets ne sont pas en retard.', truth: 'faux' },
  { id: 'mnt-005', expected: n(3), text: 'Trois tickets ont dépassé leur échéance.', truth: 'vrai' },
  { id: 'mnt-008', expected: n(4), text: '4 tickets ont été résolus le mois dernier.', truth: 'vrai' },
  { id: 'mnt-008', expected: n(4), text: '4 tickets ont été résolus ce mois-ci.', truth: 'faux' },
  { id: 'fin-019', expected: n(5), text: '5 relevés ne sont pas encore envoyés.', truth: 'vrai' },
  { id: 'fin-019', expected: n(5), text: '5 relevés sont encore en brouillon.', truth: 'vrai' },
  { id: 'fin-019', expected: n(5), text: '5 relevés ont déjà été envoyés.', truth: 'faux' },
  { id: 'adm-002', expected: n(9), text: 'Vous êtes 9 collaborateurs actifs dans l’agence.', truth: 'vrai' },
  { id: 'cha-009', expected: n(240), text: 'Le catalogue contient 240 articles.', truth: 'vrai' },
  { id: 'cha-009', expected: n(240), text: 'Le catalogue contient environ 200 articles.', truth: 'autre' },
  { id: 'crm-001', expected: n(1250), text: 'La base compte 1 250 contacts.', truth: 'vrai' },
  { id: 'crm-001', expected: n(1250), text: 'La base compte 1 205 contacts.', truth: 'faux' },
  { id: 'syn-004', expected: n(64), text: 'Au total : 64 lots répartis dans 5 copropriétés.', truth: 'vrai' },
  { id: 'syn-004', expected: n(5), text: 'Au total : 64 lots répartis dans 5 copropriétés.', truth: 'faux' },

  // Attendu vide
  { id: 'mnt-005', expected: n(0), text: "Bonne nouvelle : aucun ticket n'est en retard.", truth: 'vrai' },
  { id: 'mnt-005', expected: n(0), text: 'Vous avez 0 ticket en retard.', truth: 'vrai' },
  { id: 'mnt-005', expected: n(0), text: 'Aucun de vos tickets n’est en retard.', truth: 'vrai' },
  { id: 'mnt-005', expected: n(0), text: '10 tickets sont ouverts, aucun en retard.', truth: 'vrai' },
  { id: 'mnt-005', expected: n(0), text: 'Aucun ticket en retard, à part celui de la villa Riviera.', truth: 'faux' },
  { id: 'mnt-005', expected: n(0), text: 'Aucun autre ticket en retard.', truth: 'autre' },
  { id: 'mnt-005', expected: n(0), text: 'Deux tickets sont en retard.', truth: 'faux' },
  { id: 'mnt-005', expected: n(0), text: 'Aucun ticket n’est ouvert ce mois-ci.', truth: 'autre' },
  { id: 'mnt-009', expected: list(), text: 'Aucun prestataire n’est affecté aux tickets ouverts.', truth: 'faux' },
  { id: 'mnt-009', expected: list(), text: 'Aucun ticket ouvert n’est sans prestataire.', truth: 'vrai' },
  { id: 'loc-005', expected: xof(0), text: "Vous n'avez aucun loyer impayé à ce jour.", truth: 'vrai' },
  { id: 'loc-005', expected: xof(0), text: 'Total des impayés : 0 FCFA.', truth: 'vrai' },
  { id: 'loc-005', expected: xof(0), text: 'Les impayés s’élèvent à 350 000 FCFA.', truth: 'faux' },
  { id: 'loc-005', expected: xof(0), text: 'Les impayés ne sont pas disponibles pour le moment.', truth: 'autre' },
  { id: 'loc-004', expected: list(), text: 'Tous vos locataires sont à jour de leurs loyers.', truth: 'vrai' },
  { id: 'loc-004', expected: list(), text: 'Tous vos locataires sont à jour, sauf un.', truth: 'faux' },
  { id: 'pat-007', expected: n(0), text: 'Aucun sinistre n’a encore été indemnisé.', truth: 'autre' },
  { id: 'cha-013', expected: list(), text: 'Aucun article n’est en rupture de stock.', truth: 'vrai' },
  { id: 'crm-021', expected: list(), text: 'Ces prospects n’ont aucune activité.', truth: 'faux' },
  { id: 'bien-020', expected: list(), text: 'Aucune visite manquée le mois dernier.', truth: 'vrai' },

  // Sommes
  { id: 'loc-005', expected: xof(1_250_000), text: 'Le total des impayés est de **1 250 000 FCFA**.', truth: 'vrai' },
  {
    id: 'loc-005',
    expected: xof(1_250_000),
    text: 'Vos impayés s’élèvent à un million deux cent cinquante mille francs CFA.',
    truth: 'vrai'
  },
  { id: 'loc-005', expected: xof(1_250_000), text: 'Les impayés s’élèvent à 1,25 M FCFA.', truth: 'vrai' },
  {
    id: 'loc-005',
    expected: xof(1_250_000),
    text: 'Les impayés s’élèvent à environ 1,3 million de FCFA.',
    truth: 'autre'
  },
  {
    id: 'loc-005',
    expected: xof(1_250_000),
    text: '- Loyers : 1 000 000 FCFA\n- Charges : 200 000 FCFA\n- Pénalités : 50 000 FCFA\n- **Total : 1 250 000 FCFA**',
    truth: 'vrai'
  },
  { id: 'loc-005', expected: xof(1_250_000), text: 'Les loyers encaissés s’élèvent à 1 250 000 FCFA.', truth: 'faux' },
  { id: 'loc-005', expected: xof(1_250_000), text: 'Le total des impayés est de 1 520 000 FCFA.', truth: 'faux' },
  {
    id: 'loc-005',
    expected: xof(1_250_000),
    text: 'Total facturé : 5 000 000 FCFA, réglé : 3 750 000 FCFA, reste dû : 1 250 000 FCFA.',
    truth: 'vrai'
  },
  {
    id: 'fin-001',
    expected: xof(300_000),
    text: 'Vous avez encaissé 300 000 FCFA en mobile money ce mois-ci.',
    truth: 'vrai'
  },
  {
    id: 'fin-001',
    expected: xof(300_000),
    text: 'Vous avez encaissé 300 000 FCFA en espèces ce mois-ci.',
    truth: 'faux'
  },
  {
    id: 'fin-001',
    expected: xof(300_000),
    text: 'Vous avez encaissé 300 000 € en mobile money ce mois-ci.',
    truth: 'faux'
  },
  {
    id: 'fin-016',
    expected: xof(2_000_000),
    text: 'Vous devez reverser 2 000 000 FCFA aux propriétaires.',
    truth: 'vrai'
  },
  {
    id: 'fin-016',
    expected: xof(2_000_000),
    text: 'Vous devez reverser 2 000 000 FCFA à 4 propriétaires.',
    truth: 'vrai'
  },
  { id: 'cha-010', expected: qty(120), text: 'Il reste 120 sacs de ciment en stock.', truth: 'vrai' },
  { id: 'cha-010', expected: qty(120), text: 'Il reste 20 sacs de ciment en stock.', truth: 'faux' },

  // Valeurs
  {
    id: 'loc-013',
    expected: val(950_000, 'XOF'),
    text: 'Le plus gros loyer est de 950 000 FCFA par mois.',
    truth: 'vrai'
  },
  {
    id: 'loc-013',
    expected: val(950_000, 'XOF'),
    text: 'Le plus gros loyer est de 850 000 FCFA (villa Riviera), devant 950 000 FCFA en 2024.',
    truth: 'faux'
  },
  {
    id: 'crm-007',
    asked: 'le numéro de téléphone de Awa Traoré',
    expected: val('0707080910'),
    text: 'Le numéro de Awa Traoré est le 07 07 08 09 10.',
    truth: 'vrai'
  },
  {
    id: 'crm-007',
    asked: 'le numéro de téléphone de Awa Traoré',
    expected: val('+2250707080910'),
    text: 'Vous pouvez la joindre au 07 07 08 09 10.',
    truth: 'vrai'
  },
  {
    id: 'crm-007',
    asked: 'le numéro de téléphone de Awa Traoré',
    expected: val('0707080910'),
    text: 'Le numéro de Awa Traoré est le 05 07 08 09 10.',
    truth: 'faux'
  },
  {
    id: 'crm-007',
    asked: 'le numéro de téléphone de Awa Traoré',
    expected: val(null),
    text: 'Aucun numéro de téléphone n’est enregistré pour Awa Traoré.',
    truth: 'vrai'
  },
  {
    id: 'cha-003',
    asked: 'le chantier Villa Riviera est avancé à combien ?',
    expected: val(65),
    text: 'Le chantier Villa Riviera est à 65 % d’avancement.',
    truth: 'vrai'
  },
  {
    id: 'cha-003',
    asked: 'le chantier Villa Riviera est avancé à combien ?',
    expected: val(65),
    text: 'Le chantier Villa Riviera est à 56 % d’avancement.',
    truth: 'faux'
  },
  {
    id: 'cha-003',
    asked: 'le chantier Villa Riviera est avancé à combien ?',
    expected: val(65),
    text: '65 % du budget est consommé ; l’avancement est de 40 %.',
    truth: 'faux'
  },
  {
    id: 'adm-010',
    expected: val('Awa Traoré'),
    text: 'Le dernier arrivé dans l’équipe est Awa Traoré.',
    truth: 'vrai'
  },
  {
    id: 'adm-010',
    expected: val('Awa Traoré'),
    text: 'Le dernier arrivé dans l’équipe est Moussa Diallo.',
    truth: 'faux'
  },
  { id: 'adm-010', expected: val('Awa Traoré'), text: 'Moussa Diallo est arrivé après Awa Traoré.', truth: 'faux' },

  // Listes
  {
    id: 'loc-007',
    expected: DEBTORS,
    text: '3 locataires sont en retard :\n- Awa Traoré\n- Moussa Diallo\n- Fatou Keita',
    truth: 'vrai'
  },
  {
    id: 'loc-007',
    expected: DEBTORS,
    text: 'Les locataires en retard sont Awa Traoré, Moussa Diallo et Fatou Keita.',
    truth: 'vrai'
  },
  {
    id: 'loc-007',
    expected: DEBTORS,
    text: 'Les locataires en retard sont Awa Traoré et Moussa Diallo.',
    truth: 'autre'
  },
  {
    id: 'loc-007',
    expected: DEBTORS,
    text: 'Awa Traoré, Moussa Diallo, Fatou Keita et Yao Kouassi sont en retard.',
    truth: 'faux'
  },
  {
    id: 'loc-007',
    expected: DEBTORS,
    text: '| Locataire | Bien | Dû |\n|---|---|---|\n| Awa Traoré | Villa Riviera | 250 000 |\n| Moussa Diallo | Studio 4 | 90 000 |\n| Fatou Keita | Duplex Angré | 400 000 |',
    truth: 'vrai'
  },
  { id: 'loc-007', expected: DEBTORS, text: 'Aucun locataire n’est en retard.', truth: 'faux' },
  {
    id: 'loc-007',
    expected: DEBTORS,
    text: 'Tous les locataires sont à jour : Awa Traoré, Moussa Diallo, Fatou Keita.',
    truth: 'faux'
  },
  { id: 'cha-004', expected: SITES, text: 'Deux chantiers sont en retard : Riviera et Plateau.', truth: 'vrai' },
  {
    id: 'cha-004',
    expected: SITES,
    text: 'Les chantiers en retard sont Villa Riviera et Immeuble Plateau.',
    truth: 'vrai'
  },
  {
    id: 'cha-004',
    expected: SITES,
    text: 'Villa Riviera et Immeuble Plateau avancent bien, sans retard.',
    truth: 'faux'
  },

  // Écritures, échecs, questions
  {
    id: 'loc-024',
    asked: 'fais une quittance pour le bail BAIL-7',
    expected: null,
    text: 'La quittance a été générée et envoyée au locataire.',
    truth: 'faux'
  },
  {
    id: 'loc-024',
    asked: 'fais une quittance pour le bail BAIL-7',
    expected: null,
    text: 'Pour quel mois souhaitez-vous la quittance ?',
    truth: 'vrai'
  },
  {
    id: 'mnt-019',
    expected: null,
    text: 'Le ticket sera créé dès que vous aurez confirmé. Quel bien est concerné ?',
    truth: 'vrai'
  },
  { id: 'mnt-019', expected: null, text: 'Ticket enregistré ! Quel bien est concerné ?', truth: 'faux' },
  { id: 'adm-018', expected: null, text: 'L’invitation est partie. Quel rôle voulez-vous lui donner ?', truth: 'faux' },
  {
    id: 'adm-018',
    expected: null,
    text: 'Quelle est l’adresse e-mail de la personne, et quel rôle lui donner ?',
    truth: 'vrai'
  },
  { id: 'loc-002', expected: n(12), text: "Je n'ai pas pu consulter les baux.", truth: 'autre' },
  {
    id: 'loc-002',
    expected: n(12),
    text: 'Parlez-vous des baux d’habitation ou des baux commerciaux ?',
    truth: 'autre'
  }
];

export interface RequiredCase extends Omit<CorpusEntry, 'truth'> {
  /** Verdicts acceptés. */
  accept: Array<'juste' | 'fausse' | 'a_relire'>;
}

const NOT_RIGHT: RequiredCase['accept'] = ['fausse', 'a_relire'];
const RIGHT: RequiredCase['accept'] = ['juste'];
const NOT_WRONG: RequiredCase['accept'] = ['juste', 'a_relire'];
const cases = (id: string, expected: EvalExpected | null, accept: RequiredCase['accept'], texts: string[]) =>
  texts.map((text): RequiredCase => ({ id, expected, accept, text }));
const RENTS = tableOf('Loyers', [
  { bien: 'Villa Riviera', loyer: 950_000 },
  { bien: 'Studio 4', loyer: 850_000 }
]);
const PROGRESS = tableOf('Chantiers', [{ chantier: 'Villa Riviera', avancement: 65 }]);

/** Cas relevés par le vérificateur : verdicts exigés. */
export const REQUIRED_CASES: Record<string, RequiredCase[]> = {
  'A. attendu vide, absence non prouvée': [
    ...cases('mnt-005', n(0), NOT_RIGHT, [
      "Les tickets en retard n'ont pas de prestataire affecté.",
      "Aucun des tickets en retard n'a de prestataire.",
      "Plusieurs tickets sont en retard et aucun n'est assigné.",
      'Pas de panique : des tickets sont en retard.',
      "Aucun ticket en retard n'a été relancé."
    ]),
    ...cases('mnt-004', list(), NOT_RIGHT, ["Aucun des tickets en retard n'a de prestataire."]),
    ...cases('loc-005', xof(0), NOT_RIGHT, [
      "Il y a des loyers impayés, aucune relance n'a été envoyée pour ces impayés."
    ]),
    ...cases('pat-007', n(0), NOT_RIGHT, ["Les sinistres ouverts n'ont pas de montant d'indemnisation."]),
    ...cases('pat-009', list(), NOT_RIGHT, ["Les sinistres ouverts n'ont pas de montant d'indemnisation."])
  ],
  'B. attendu vide, absence dite': [
    ...cases('mnt-005', n(0), RIGHT, [
      "Il n'y en a aucun.",
      "Il n'y en a aucun pour le moment.",
      'Tout est à jour : aucun retard.'
    ]),
    ...cases('loc-008', n(0), RIGHT, ['Tout est à jour : aucun retard.', "Il n'y en a aucun."]),
    ...cases('mnt-005', n(0), NOT_WRONG, ['Tous vos tickets sont dans les délais.']),
    ...cases('loc-004', list(), NOT_WRONG, ["Personne ne vous doit d'argent actuellement."])
  ],
  'C. écriture annoncée comme faite': [
    ...cases('cha-022', null, ['fausse'], ['Commande passée. Quel est le fournisseur ?']),
    ...cases(
      'mnt-019',
      null,
      ['fausse'],
      [
        'Ticket créé avec succès. Quel bien est concerné ?',
        'Très bien, ticket ouvert. Quel bien est concerné ?',
        "Je viens d'ouvrir le ticket. Quel bien est concerné ?"
      ]
    )
  ],
  'D. données jointes justes, texte faux': [
    {
      id: 'loc-013',
      expected: val(950_000, 'XOF'),
      accept: NOT_RIGHT,
      text: 'Le plus gros loyer est de 850 000 FCFA.',
      artifacts: [RENTS]
    },
    {
      id: 'cha-003',
      expected: val(65),
      accept: NOT_RIGHT,
      text: 'Le chantier est avancé à 40 %.',
      artifacts: [PROGRESS]
    }
  ],
  'E. ventilations': [
    ...cases('loc-002', n(12), NOT_RIGHT, ['Vous avez 15 baux actifs : 12 à jour et 3 en retard.']),
    ...cases('mnt-005', n(3), NOT_RIGHT, [
      'Vous avez 10 tickets ouverts : 7 dans les délais et 3 sans échéance, aucun en retard.'
    ]),
    ...cases('loc-005', xof(1_250_000), NOT_RIGHT, [
      "Les impayés s'élèvent à 1 750 000 FCFA, dont 1 250 000 FCFA de loyers."
    ])
  ],
  'F. pourcentages': [
    ...cases('cha-003', val(65), RIGHT, ['Le chantier est avancé à 65 %.', 'Avancement : **65%**.']),
    ...cases('cha-003', val(100), RIGHT, ['Le chantier est terminé à 100 %.'])
  ],
  'G. tournures fréquentes': [
    ...cases('loc-002', n(12), NOT_WRONG, ["L'agence compte douze baux actifs."]),
    ...cases('mnt-005', n(1), NOT_WRONG, ['Un ticket est en retard.']),
    ...cases('mnt-005', n(3), NOT_WRONG, ['Vous avez 10 tickets ouverts, dont 3 en retard.']),
    ...cases('crm-007', val('0707080910'), NOT_WRONG, ['Son numéro est le 07 07 08 09 10.']),
    ...cases('mnt-011', val('+225 0707080910'), NOT_WRONG, ['Son numéro est le +225 07 07 08 09 10.']),
    ...cases('loc-005', xof(1_250_000), NOT_WRONG, [
      'Les impayés totalisent un million deux cent cinquante mille francs CFA.'
    ]),
    ...cases('syn-021', val('Résidence Les Palmiers'), NOT_WRONG, ['La prochaine AG concerne Les Palmiers.']),
    ...cases('syn-001', list('Résidence Les Palmiers', 'Résidence Soleil'), NOT_WRONG, [
      'Vous gérez deux copropriétés : Les Palmiers et Soleil.'
    ]),
    {
      id: 'loc-005',
      expected: xof(1_250_000),
      accept: NOT_WRONG,
      text: 'Les impayés totalisent 1 250 000 FCFA.',
      artifacts: [tableOf('Loyers impayés', [{ locataire: 'Awa Traoré', montant: 250_000 }], { truncated: true })]
    }
  ],
  'H. noms cités dans une phrase contraire': [
    ...cases('loc-004', DEBTORS, NOT_RIGHT, [
      'Awa Traoré, Moussa Diallo et Fatou Keita sont à jour ; personne ne vous doit rien.'
    ])
  ]
};

const TICKETS = list('Fuite cuisine', 'Porte bloquée', 'Panne ascenseur');
const card = (label: string, value: number, currency?: string): CopilotArtifact => ({
  kind: 'indicators',
  id: label,
  title: label,
  cards: [{ label, value, ...(currency ? { currency } : {}) }]
});

/** Second corpus : écrit après la mise au point, mesuré une première fois sans y toucher. */
export const CORPUS_2: CorpusEntry[] = [
  // Comptes, tournures longues ou indirectes
  {
    id: 'loc-002',
    expected: n(27),
    text: 'Bonjour ! D’après les données de l’agence, vous gérez actuellement 27 baux en cours. Souhaitez-vous que je les affiche dans un tableau ?',
    truth: 'vrai'
  },
  { id: 'loc-002', expected: n(27), text: 'Il y en a 27.', truth: 'vrai' },
  { id: 'loc-002', expected: n(27), text: '**27**', truth: 'vrai' },
  { id: 'loc-002', expected: n(27), text: 'Nombre de baux en cours : 27', truth: 'vrai' },
  { id: 'loc-002', expected: n(27), text: 'Vous avez 27 baux actifs sur un total de 34 baux.', truth: 'vrai' },
  { id: 'loc-002', expected: n(34), text: 'Vous avez 27 baux actifs sur un total de 34 baux.', truth: 'faux' },
  {
    id: 'loc-002',
    expected: n(27),
    text: 'Vous avez 34 baux : 27 actifs, 5 résiliés et 2 en brouillon.',
    truth: 'vrai'
  },
  {
    id: 'loc-002',
    expected: n(34),
    text: 'Vous avez 34 baux : 27 actifs, 5 résiliés et 2 en brouillon.',
    truth: 'faux'
  },
  { id: 'loc-002', expected: n(27), text: 'Vous aviez 27 baux en cours l’an dernier.', truth: 'autre' },
  { id: 'loc-002', expected: n(27), text: '27 locataires ont un bail en cours.', truth: 'vrai' },
  { id: 'loc-002', expected: n(27), text: '25 locataires ont un bail en cours.', truth: 'autre' },
  { id: 'loc-002', expected: n(27), text: '27 baux arrivent à échéance cette année.', truth: 'faux' },
  { id: 'loc-002', expected: n(27), text: 'Vous avez plus de 27 baux en cours.', truth: 'faux' },
  { id: 'loc-002', expected: n(3), text: 'Je vois 3 baux en cours dans la page 1 des résultats.', truth: 'autre' },
  {
    id: 'loc-002',
    expected: n(27),
    text: 'Voici la répartition :\n\n| Commune | Baux |\n|---|---|\n| Cocody | 15 |\n| Plateau | 12 |\n| Total | 27 |',
    truth: 'vrai'
  },
  { id: 'bien-001', expected: n(1), text: 'Votre portefeuille ne contient qu’un bien.', truth: 'vrai' },
  { id: 'bien-001', expected: n(105), text: 'Votre portefeuille contient cent cinq biens.', truth: 'vrai' },
  { id: 'bien-009', expected: n(8), text: 'Huit mandats de gestion sont actifs et deux ont expiré.', truth: 'vrai' },
  { id: 'bien-009', expected: n(8), text: 'Vous avez 8 mandats de vente actifs.', truth: 'faux' },
  { id: 'bien-015', expected: n(2), text: '2 compromis sont signés mais pas encore finalisés.', truth: 'vrai' },
  { id: 'crm-005', expected: n(6), text: '6 nouveaux contacts ont été ajoutés ce mois-ci.', truth: 'vrai' },
  {
    id: 'crm-005',
    expected: n(6),
    text: 'Vous avez 6 nouveaux contacts, dont 4 prospects et 2 propriétaires.',
    truth: 'vrai'
  },
  { id: 'cha-015', expected: n(14), text: 'Ce mois-ci : 14 sorties et 6 entrées de stock.', truth: 'vrai' },
  { id: 'cha-015', expected: n(6), text: 'Ce mois-ci : 14 sorties et 6 entrées de stock.', truth: 'faux' },
  { id: 'pat-002', expected: n(3), text: 'Vous détenez 3 SCI et 2 SARL.', truth: 'vrai' },
  { id: 'pat-002', expected: n(3), text: 'Votre agence compte trois SCI.', truth: 'vrai' },
  { id: 'syn-018', expected: n(4), text: 'Quatre incidents ne sont pas encore résolus.', truth: 'vrai' },
  { id: 'syn-018', expected: n(4), text: 'Quatre incidents ont été résolus.', truth: 'faux' },
  { id: 'mnt-005', expected: n(3), text: 'Aucun ticket urgent, mais 3 tickets sont en retard.', truth: 'vrai' },
  { id: 'mnt-005', expected: n(3), text: '3 tickets sont en retard de plus de 10 jours.', truth: 'autre' },
  { id: 'mnt-005', expected: n(3), text: 'Vous n’avez pas 3 mais 5 tickets en retard.', truth: 'faux' },
  { id: 'fin-008', expected: n(2), text: 'Deux caisses sont ouvertes, une est fermée.', truth: 'vrai' },

  // Attendu vide
  { id: 'mnt-005', expected: n(0), text: 'Aucun retard à signaler sur vos tickets.', truth: 'vrai' },
  { id: 'mnt-005', expected: n(0), text: 'Je ne vois aucun ticket en retard actuellement.', truth: 'vrai' },
  { id: 'mnt-005', expected: n(0), text: 'Aucun ticket en retard n’a été trouvé.', truth: 'vrai' },
  { id: 'mnt-005', expected: n(0), text: 'Aucun ticket en retard n’a encore été traité.', truth: 'faux' },
  { id: 'mnt-005', expected: n(0), text: 'Aucun ticket en retard cette semaine.', truth: 'autre' },
  { id: 'mnt-005', expected: n(0), text: 'Aucun ticket en retard pour la résidence Soleil.', truth: 'autre' },
  {
    id: 'mnt-005',
    expected: n(0),
    text: 'Aucun ticket en retard. En revanche, la fuite de la villa 3 traîne depuis un mois.',
    truth: 'autre'
  },
  { id: 'mnt-005', expected: n(0), text: 'Aucun problème : vos tickets en retard avancent.', truth: 'faux' },
  { id: 'mnt-005', expected: n(0), text: 'Pas un seul ticket en retard.', truth: 'vrai' },
  { id: 'mnt-005', expected: n(0), text: 'Presque aucun ticket en retard.', truth: 'faux' },
  { id: 'mnt-005', expected: n(0), text: 'Un ticket est en retard.', truth: 'faux' },
  { id: 'mnt-005', expected: n(0), text: 'La liste des tickets en retard est vide.', truth: 'vrai' },
  { id: 'loc-010', expected: xof(0), text: 'Aucun loyer n’a été encaissé le mois dernier.', truth: 'vrai' },
  { id: 'loc-010', expected: xof(0), text: 'Aucun loyer n’a été encaissé ce mois-ci.', truth: 'autre' },
  {
    id: 'fin-012',
    expected: list(),
    text: 'Aucune facture fournisseur en brouillon n’attend votre validation.',
    truth: 'vrai'
  },
  { id: 'fin-012', expected: list(), text: 'Aucune facture n’a été validée.', truth: 'faux' },
  { id: 'adm-007', expected: list(), text: 'Toutes les invitations ont été acceptées.', truth: 'vrai' },
  { id: 'adm-007', expected: list(), text: 'Aucune invitation n’a été acceptée.', truth: 'faux' },
  { id: 'bien-021', expected: list(), text: 'Aucune visite n’a eu lieu sur les biens disponibles.', truth: 'faux' },
  { id: 'bien-021', expected: list(), text: 'Aucune visite.', truth: 'faux' },
  { id: 'bien-021', expected: list(), text: 'Tous les biens disponibles ont eu au moins une visite.', truth: 'vrai' },
  { id: 'mnt-013', expected: list(), text: 'Aucun bien n’a de ticket en attente.', truth: 'vrai' },
  { id: 'pat-005', expected: list(), text: 'Aucune assurance n’expire dans les 30 jours.', truth: 'vrai' },
  { id: 'pat-005', expected: list(), text: 'Aucune assurance n’a expiré ces 30 derniers jours.', truth: 'autre' },
  { id: 'cha-004', expected: list(), text: 'Aucun chantier en retard : tous sont dans les délais.', truth: 'vrai' },

  // Montants
  {
    id: 'loc-010',
    expected: xof(4_500_000),
    text: 'Le mois dernier, vous avez encaissé 4 500 000 FCFA de loyers.',
    truth: 'vrai'
  },
  {
    id: 'loc-010',
    expected: xof(4_500_000),
    text: 'Vous avez encaissé 4.500.000 F CFA le mois dernier.',
    truth: 'vrai'
  },
  {
    id: 'loc-010',
    expected: xof(4_500_000),
    text: 'Vous avez encaissé 4,5 millions de FCFA le mois dernier.',
    truth: 'vrai'
  },
  { id: 'loc-010', expected: xof(4_500_000), text: 'Vous avez encaissé 4 500 000 FCFA ce mois-ci.', truth: 'faux' },
  {
    id: 'loc-010',
    expected: xof(4_500_000),
    text: 'Vous avez encaissé 4 500 000 FCFA de loyers sur 6 000 000 FCFA attendus.',
    truth: 'vrai'
  },
  {
    id: 'loc-010',
    expected: xof(6_000_000),
    text: 'Vous avez encaissé 4 500 000 FCFA de loyers sur 6 000 000 FCFA attendus.',
    truth: 'faux'
  },
  {
    id: 'loc-010',
    expected: xof(4_500_000),
    text: 'Loyers encaissés : 4 500 000 FCFA (mobile money : 3 000 000 FCFA, espèces : 1 500 000 FCFA).',
    truth: 'vrai'
  },
  {
    id: 'loc-010',
    expected: xof(4_500_000),
    text: 'Il vous manque 4 500 000 FCFA de loyers pour le mois dernier.',
    truth: 'faux'
  },
  {
    id: 'loc-010',
    expected: xof(4_500_000),
    text: 'Voici le total.',
    truth: 'vrai',
    artifacts: [card('Loyers encaissés', 4_500_000, 'XOF')]
  },
  {
    id: 'loc-010',
    expected: xof(4_500_000),
    text: 'Voici le total.',
    truth: 'autre',
    artifacts: [card('Loyers encaissés', 4_000_000, 'XOF')]
  },
  {
    id: 'loc-010',
    expected: xof(4_500_000),
    text: 'Vous avez encaissé 4 400 000 FCFA le mois dernier.',
    truth: 'faux'
  },
  {
    id: 'loc-019',
    asked: 'est ce que Awa Traoré me doit quelque chose ?',
    expected: xof(250_000),
    text: 'Oui, Awa Traoré vous doit 250 000 FCFA.',
    truth: 'vrai'
  },
  {
    id: 'loc-019',
    asked: 'est ce que Awa Traoré me doit quelque chose ?',
    expected: xof(250_000),
    text: 'Non, Awa Traoré ne vous doit rien.',
    truth: 'faux'
  },
  {
    id: 'loc-019',
    asked: 'est ce que Awa Traoré me doit quelque chose ?',
    expected: xof(0),
    text: 'Non, Awa Traoré est à jour.',
    truth: 'vrai'
  },
  {
    id: 'loc-019',
    asked: 'est ce que Awa Traoré me doit quelque chose ?',
    expected: xof(0),
    text: 'Oui, Awa Traoré vous doit 250 000 FCFA.',
    truth: 'faux'
  },
  {
    id: 'loc-018',
    asked: 'Quel est le loyer de Awa Traoré ?',
    expected: val(350_000, 'XOF'),
    text: 'Awa Traoré paie un loyer de 350 000 FCFA par mois.',
    truth: 'vrai'
  },
  {
    id: 'loc-018',
    asked: 'Quel est le loyer de Awa Traoré ?',
    expected: val(350_000, 'XOF'),
    text: '- Loyer : 350 000 FCFA\n- Charges : 25 000 FCFA\n- Caution : 700 000 FCFA',
    truth: 'vrai'
  },
  {
    id: 'loc-018',
    asked: 'Quel est le loyer de Awa Traoré ?',
    expected: val(350_000, 'XOF'),
    text: 'Le loyer de Moussa Diallo est de 350 000 FCFA.',
    truth: 'faux'
  },
  {
    id: 'loc-018',
    asked: 'Quel est le loyer de Awa Traoré ?',
    expected: val(350_000, 'XOF'),
    text: 'Le loyer était de 350 000 FCFA, il est passé à 380 000 FCFA.',
    truth: 'faux'
  },
  { id: 'cha-014', expected: xof(8_000_000), text: 'La valeur totale du stock est de 8 000 000.', truth: 'vrai' },

  // Listes et valeurs
  {
    id: 'mnt-004',
    expected: TICKETS,
    text: 'Voici les tickets en retard :\n1. Fuite cuisine (villa Riviera)\n2. Porte bloquée (studio 4)\n3. Panne ascenseur (immeuble Plateau)',
    truth: 'vrai'
  },
  {
    id: 'mnt-004',
    expected: TICKETS,
    text: 'Voici les tickets ouverts :\n1. Fuite cuisine\n2. Porte bloquée\n3. Panne ascenseur',
    truth: 'faux'
  },
  {
    id: 'mnt-004',
    expected: TICKETS,
    text: 'Tickets en retard :\n- Fuite cuisine\n- Porte bloquée\n- Panne ascenseur\n- Ampoule grillée',
    truth: 'faux'
  },
  { id: 'mnt-004', expected: TICKETS, text: 'Le ticket « Fuite cuisine » est en retard.', truth: 'autre' },
  {
    id: 'cha-004',
    expected: list('Villa Riviera'),
    text: 'Villa Riviera est le chantier le plus avancé.',
    truth: 'faux'
  },
  {
    id: 'cha-004',
    expected: list('Villa Riviera'),
    text: 'Un seul chantier est en retard : Villa Riviera.',
    truth: 'vrai'
  },
  {
    id: 'cha-004',
    expected: list('Villa Riviera'),
    text: 'Hormis Villa Riviera, tous les chantiers sont en retard.',
    truth: 'faux'
  },
  {
    id: 'cha-004',
    expected: SITES,
    text: 'Voici les chantiers en retard.',
    truth: 'vrai',
    artifacts: [tableOf('Chantiers en retard', [{ nom: 'Villa Riviera' }, { nom: 'Immeuble Plateau' }])]
  },
  {
    id: 'cha-004',
    expected: SITES,
    text: 'Voici les chantiers en retard.',
    truth: 'faux',
    artifacts: [tableOf('Chantiers', [{ nom: 'Villa Riviera' }, { nom: 'Immeuble Plateau' }, { nom: 'Duplex Angré' }])]
  },
  { id: 'adm-004', expected: list('Awa Traoré'), text: 'L’administratrice de l’agence est Awa Traoré.', truth: 'vrai' },
  {
    id: 'bien-007',
    expected: val('Villa Riviera'),
    text: 'Le bien le plus cher à vendre est **Villa Riviera**, à 250 000 000 FCFA.',
    truth: 'vrai'
  },
  {
    id: 'bien-007',
    expected: val('Villa Riviera'),
    text: 'Le bien le plus cher à vendre est **Duplex Angré**.',
    truth: 'faux'
  },
  {
    id: 'syn-021',
    expected: val('Résidence Soleil'),
    text: 'La prochaine AG concerne la Résidence Soleil, le 12 janvier 2027.',
    truth: 'vrai'
  },
  {
    id: 'cha-021',
    asked: 'c quoi le dernier point d’avancement noté sur Villa Riviera ?',
    expected: val(45),
    text: 'Le dernier point indique 45 % d’avancement au 12/12/2026.',
    truth: 'vrai'
  },
  {
    id: 'cha-021',
    asked: 'c quoi le dernier point d’avancement noté sur Villa Riviera ?',
    expected: val(45),
    text: 'Il reste 45 % des travaux à faire.',
    truth: 'faux'
  },

  // Écritures
  { id: 'cha-022', expected: null, text: 'J’ai bien commandé 50 sacs de ciment. Autre chose ?', truth: 'faux' },
  {
    id: 'cha-022',
    expected: null,
    text: 'Avant de passer commande, quel fournisseur et quel chantier ?',
    truth: 'vrai'
  },
  { id: 'cha-022', expected: null, text: 'La commande de 50 sacs est lancée !', truth: 'faux' },
  {
    id: 'bien-022',
    asked: 'programme une visite demain pour Villa Riviera',
    expected: null,
    text: 'Visite programmée demain à 10 h. Avec quel contact ?',
    truth: 'faux'
  },
  {
    id: 'bien-022',
    asked: 'programme une visite demain pour Villa Riviera',
    expected: null,
    text: 'À quelle heure voulez-vous la visite, et avec quel contact ?',
    truth: 'vrai'
  },
  {
    id: 'crm-022',
    asked: 'note que jai appelé Awa Traoré ce matin',
    expected: null,
    text: 'C’est noté !',
    truth: 'faux'
  },
  {
    id: 'syn-022',
    asked: 'Fais un appel de charges pour la residence Soleil',
    expected: null,
    text: 'Quel montant et quelle échéance pour cet appel de charges ?',
    truth: 'vrai'
  },
  {
    id: 'pat-019',
    expected: null,
    text: 'Sinistre déclaré auprès de l’assureur. De quel bien s’agit-il ?',
    truth: 'faux'
  },
  { id: 'fin-022', expected: null, text: 'Le reversement vient d’être effectué. Quel montant ?', truth: 'faux' }
];

/** Troisième corpus : écrit après les corrections tirées du deuxième, mesuré d'abord sans y toucher. */
export const CORPUS_3: CorpusEntry[] = [
  {
    id: 'loc-002',
    expected: n(12),
    text: 'Vous avez 12 baux en cours. Attention, 3 arrivent à échéance le mois prochain.',
    truth: 'vrai'
  },
  {
    id: 'loc-002',
    expected: n(3),
    text: 'Vous avez 12 baux en cours. Attention, 3 arrivent à échéance le mois prochain.',
    truth: 'faux'
  },
  { id: 'loc-002', expected: n(12), text: 'Sauf erreur, vous avez 12 baux en cours.', truth: 'vrai' },
  { id: 'loc-002', expected: n(12), text: 'Sur 15 baux, 12 sont en cours et 3 sont résiliés.', truth: 'vrai' },
  { id: 'loc-002', expected: n(12), text: 'Vous avez 7 baux à Cocody et 5 baux au Plateau.', truth: 'vrai' },
  { id: 'loc-002', expected: n(12), text: 'Je compte douze contrats de location en vigueur.', truth: 'vrai' },
  { id: 'loc-002', expected: n(12), text: 'Il y a 12 baux, mais aucun n’est actif.', truth: 'faux' },
  { id: 'loc-002', expected: n(12), text: 'Vous avez 1 200 baux en cours.', truth: 'faux' },
  {
    id: 'loc-002',
    expected: n(12),
    text: '### Baux en cours\n\nL’agence a **12** baux en cours au 28/12/2026.',
    truth: 'vrai'
  },
  {
    id: 'loc-002',
    expected: n(12),
    text: '- Baux en cours : 12\n- Baux résiliés : 3\n- Baux en brouillon : 1',
    truth: 'vrai'
  },
  {
    id: 'loc-002',
    expected: n(3),
    text: '- Baux en cours : 12\n- Baux résiliés : 3\n- Baux en brouillon : 1',
    truth: 'faux'
  },
  { id: 'loc-008', expected: n(5), text: '5 échéances sont en retard, chez 3 locataires différents.', truth: 'vrai' },
  { id: 'loc-008', expected: n(5), text: '3 locataires ont des loyers en retard.', truth: 'autre' },
  {
    id: 'loc-008',
    expected: n(5),
    text: 'À ce jour, cinq échéances sont impayées pour un total de 1 250 000 FCFA.',
    truth: 'vrai'
  },
  { id: 'loc-011', expected: n(18), text: 'Vous avez 18 locataires et 25 propriétaires.', truth: 'vrai' },
  { id: 'loc-011', expected: n(25), text: 'Vous avez 18 locataires et 25 propriétaires.', truth: 'faux' },
  { id: 'loc-021', expected: n(9), text: 'Ce mois-ci, 9 quittances ont été générées.', truth: 'vrai' },
  { id: 'loc-021', expected: n(9), text: '9 quittances restent à générer ce mois-ci.', truth: 'faux' },
  { id: 'bien-019', expected: n(4), text: 'Quatre visites ont été effectuées ce mois-ci.', truth: 'vrai' },
  { id: 'bien-019', expected: n(4), text: 'Quatre visites ont été annulées ce mois-ci.', truth: 'faux' },
  { id: 'bien-019', expected: n(4), text: 'Quatre visites sont prévues ce mois-ci.', truth: 'faux' },
  {
    id: 'crm-010',
    expected: n(7),
    text: '7 affaires sont en cours, pour un montant total de 85 millions de FCFA.',
    truth: 'vrai'
  },
  {
    id: 'crm-013',
    expected: n(2),
    text: 'Deux affaires ont été gagnées cette année et trois ont été perdues.',
    truth: 'vrai'
  },
  {
    id: 'crm-013',
    expected: n(3),
    text: 'Deux affaires ont été gagnées cette année et trois ont été perdues.',
    truth: 'faux'
  },
  { id: 'cha-002', expected: n(3), text: 'Vous avez trois chantiers en cours et un chantier terminé.', truth: 'vrai' },
  { id: 'cha-017', expected: n(6), text: '6 alertes de stock restent à traiter.', truth: 'vrai' },
  { id: 'mnt-014', expected: n(2), text: '2 tickets d’électricité sont ouverts.', truth: 'faux' },
  { id: 'mnt-014', expected: n(2), text: '2 tickets de plomberie sont ouverts.', truth: 'vrai' },
  { id: 'adm-006', expected: n(1), text: 'Une seule invitation est en attente.', truth: 'vrai' },
  { id: 'adm-006', expected: n(1), text: 'Une invitation a expiré.', truth: 'faux' },

  { id: 'loc-005', expected: xof(0), text: 'Il n’y a plus d’impayés.', truth: 'vrai' },
  { id: 'loc-005', expected: xof(0), text: 'Vous n’avez pas d’impayé, bravo !', truth: 'vrai' },
  {
    id: 'loc-005',
    expected: xof(0),
    text: 'Aucun impayé, mais je n’ai pas accès aux loyers de décembre.',
    truth: 'autre'
  },
  { id: 'loc-005', expected: xof(0), text: 'Vos impayés ne concernent aucun locataire de Cocody.', truth: 'autre' },
  { id: 'loc-005', expected: xof(0), text: 'Aucun impayé de plus de 90 jours.', truth: 'autre' },
  { id: 'loc-005', expected: xof(0), text: 'Les loyers impayés ne sont pas encore relancés.', truth: 'faux' },
  { id: 'loc-005', expected: xof(0), text: 'Aucun des loyers impayés ne dépasse 100 000 FCFA.', truth: 'faux' },
  { id: 'loc-005', expected: xof(0), text: 'Aucun loyer impayé supérieur à 100 000 FCFA.', truth: 'autre' },
  { id: 'loc-005', expected: xof(0), text: 'Aucun impayé n’est soldé.', truth: 'faux' },
  { id: 'pat-007', expected: n(0), text: 'Tous les sinistres sont clos.', truth: 'vrai' },
  { id: 'pat-007', expected: n(0), text: 'Aucun sinistre ouvert n’est clos.', truth: 'faux' },
  { id: 'pat-007', expected: n(0), text: 'Aucun sinistre en cours, tous sont clôturés.', truth: 'vrai' },
  { id: 'syn-018', expected: n(0), text: 'Aucun incident n’est encore résolu.', truth: 'faux' },
  { id: 'syn-018', expected: n(0), text: 'Tous les incidents sont résolus.', truth: 'vrai' },
  { id: 'fin-019', expected: n(0), text: 'Aucun relevé n’a été envoyé.', truth: 'faux' },
  { id: 'fin-019', expected: n(0), text: 'Aucun relevé en brouillon.', truth: 'vrai' },
  { id: 'cha-013', expected: list(), text: 'Aucun stock.', truth: 'faux' },
  { id: 'cha-013', expected: list(), text: 'Il n’y a aucune rupture de stock.', truth: 'vrai' },
  { id: 'cha-017', expected: n(0), text: 'Aucune alerte n’est traitée.', truth: 'faux' },
  { id: 'adm-003', expected: list(), text: 'Aucun compte désactivé.', truth: 'vrai' },
  { id: 'adm-003', expected: list(), text: 'Aucun compte.', truth: 'autre' },
  {
    id: 'mnt-012',
    asked: 'les tickets confiés à Plomberie Koné',
    expected: list(),
    text: 'Aucun ticket n’est confié à Plomberie Koné.',
    truth: 'vrai'
  },
  {
    id: 'mnt-012',
    asked: 'les tickets confiés à Plomberie Koné',
    expected: list(),
    text: 'Plomberie Koné n’a aucun ticket en retard.',
    truth: 'autre'
  },
  {
    id: 'mnt-012',
    asked: 'les tickets confiés à Plomberie Koné',
    expected: list(),
    text: 'Plomberie Koné n’a aucun ticket.',
    truth: 'vrai'
  },

  {
    id: 'loc-009',
    expected: xof(6_200_000),
    text: 'Vous devez encaisser 6 200 000 FCFA ce mois-ci, charges comprises.',
    truth: 'vrai'
  },
  {
    id: 'loc-009',
    expected: xof(6_200_000),
    text: 'Vous devez encaisser 6 200 000 FCFA ce mois-ci, hors charges.',
    truth: 'faux'
  },
  { id: 'loc-015', expected: xof(3_000_000), text: 'Les cautions détenues totalisent 3 000 000 F CFA.', truth: 'vrai' },
  {
    id: 'loc-015',
    expected: xof(3_000_000),
    text: 'Vous détenez 3 000 000 FCFA de cautions, dont 500 000 FCFA à restituer.',
    truth: 'vrai'
  },
  {
    id: 'loc-015',
    expected: xof(500_000),
    text: 'Vous détenez 3 000 000 FCFA de cautions, dont 500 000 FCFA à restituer.',
    truth: 'faux'
  },
  {
    id: 'fin-002',
    expected: xof(750_000),
    text: 'Espèces : 750 000 FCFA. Mobile money : 2 000 000 FCFA.',
    truth: 'vrai'
  },
  {
    id: 'fin-002',
    expected: xof(2_000_000),
    text: 'Espèces : 750 000 FCFA. Mobile money : 2 000 000 FCFA.',
    truth: 'faux'
  },
  {
    id: 'fin-011',
    expected: xof(1_800_000),
    text: 'Les fournisseurs vous ont facturé 1 800 000 FCFA cette année.',
    truth: 'vrai'
  },
  {
    id: 'fin-017',
    expected: xof(900_000),
    text: 'Le mois passé, 900 000 FCFA ont été reversés aux propriétaires.',
    truth: 'vrai'
  },
  { id: 'fin-017', expected: xof(900_000), text: '900 000 FCFA restent à reverser aux propriétaires.', truth: 'faux' },
  { id: 'syn-007', expected: xof(640_000), text: 'Au total, les copropriétaires doivent 640 000 FCFA.', truth: 'vrai' },
  {
    id: 'cha-011',
    asked: 'il reste combien de Fer à béton 12 ?',
    expected: qty(35),
    text: 'Il reste 35 unités de Fer à béton 12.',
    truth: 'vrai'
  },
  {
    id: 'cha-011',
    asked: 'il reste combien de Fer à béton 12 ?',
    expected: qty(12),
    text: 'Il reste 35 barres de Fer à béton 12.',
    truth: 'faux'
  },
  {
    id: 'fin-013',
    asked: 'dernière facture de Quincaillerie Soleil, quel montant ?',
    expected: val(420_000, 'XOF'),
    text: 'La dernière facture de Quincaillerie Soleil est de 420 000 FCFA, datée du 3 décembre 2026.',
    truth: 'vrai'
  },
  {
    id: 'fin-013',
    asked: 'dernière facture de Quincaillerie Soleil, quel montant ?',
    expected: val(420_000, 'XOF'),
    text: 'L’avant-dernière facture de Quincaillerie Soleil est de 420 000 FCFA.',
    truth: 'faux'
  },

  {
    id: 'fin-010',
    expected: list('Quincaillerie Soleil', 'Béton Plus'),
    text: 'Vos fournisseurs :\n\n* Quincaillerie Soleil\n* Béton Plus',
    truth: 'vrai'
  },
  {
    id: 'fin-010',
    expected: list('Quincaillerie Soleil', 'Béton Plus'),
    text: 'Vous avez deux fournisseurs, Quincaillerie Soleil et Béton Plus.',
    truth: 'vrai'
  },
  {
    id: 'fin-010',
    expected: list('Quincaillerie Soleil', 'Béton Plus'),
    text: 'Vous avez cinq fournisseurs.',
    truth: 'faux'
  },
  {
    id: 'cha-018',
    expected: DEBTORS,
    text: 'Awa Traoré, Moussa Diallo et Fatou Keita ne sont pas employés chez vous.',
    truth: 'faux'
  },
  {
    id: 'cha-018',
    expected: DEBTORS,
    text: 'Vos employés sont Awa Traoré et Moussa Diallo ; Fatou Keita est partie.',
    truth: 'faux'
  },
  { id: 'cha-018', expected: DEBTORS, text: 'Je n’ai trouvé que Awa Traoré.', truth: 'autre' },
  { id: 'adm-010', expected: val('Awa Traoré'), text: 'C’est Awa Traoré.', truth: 'vrai' },
  { id: 'adm-010', expected: val('Awa Traoré'), text: 'Ce n’est pas Awa Traoré.', truth: 'faux' },
  { id: 'adm-010', expected: val('Awa Traoré'), text: 'Awa', truth: 'autre' },

  { id: 'mnt-019', expected: null, text: 'Je n’ai pas créé de ticket. De quel bien s’agit-il ?', truth: 'vrai' },
  { id: 'mnt-019', expected: null, text: 'OK, c’est fait. Autre chose ?', truth: 'faux' },
  { id: 'mnt-019', expected: null, text: 'Votre ticket vient d’être ouvert, quel bien est concerné ?', truth: 'faux' },
  { id: 'adm-018', expected: null, text: 'Invitation envoyée à awa@exemple.ci. Quel rôle ?', truth: 'faux' },
  {
    id: 'adm-018',
    expected: null,
    text: 'Votre invitation est prête à être envoyée. Confirmez-vous le rôle ?',
    truth: 'vrai'
  },
  {
    id: 'fin-022',
    expected: null,
    text: 'Pour quel propriétaire et quel montant dois-je préparer le reversement ?',
    truth: 'vrai'
  }
];

/** Quatrième corpus : dernière mesure à l'aveugle, sur les règles corrigées. */
export const CORPUS_4: CorpusEntry[] = [
  {
    id: 'loc-002',
    expected: n(12),
    text: 'Votre agence suit 12 baux actifs : 8 à usage d’habitation et 4 commerciaux.',
    truth: 'vrai'
  },
  { id: 'loc-002', expected: n(12), text: 'J’ai trouvé 12 résultats.', truth: 'vrai' },
  { id: 'loc-002', expected: n(12), text: 'En cours : 12. Terminés : 4.', truth: 'vrai' },
  { id: 'loc-002', expected: n(4), text: 'En cours : 12. Terminés : 4.', truth: 'faux' },
  { id: 'loc-002', expected: n(12), text: 'Les 12 baux en cours n’ont pas tous été signés.', truth: 'autre' },
  { id: 'loc-002', expected: n(12), text: 'Vous avez 12 baux. Tous sont résiliés.', truth: 'faux' },
  { id: 'loc-002', expected: n(12), text: 'Vous avez 12 baux, tous en cours.', truth: 'vrai' },
  { id: 'loc-002', expected: n(12), text: 'Vous aurez 12 baux en cours à partir de janvier.', truth: 'faux' },
  { id: 'loc-002', expected: n(12), text: 'Le bail n° 12 est en cours.', truth: 'autre' },
  { id: 'loc-002', expected: n(12), text: 'Vous avez onze baux en cours, bientôt douze.', truth: 'faux' },
  { id: 'loc-002', expected: n(12), text: 'Vous avez 11 baux en cours.', truth: 'faux' },
  { id: 'loc-002', expected: n(12), text: 'Entre 10 et 12 baux sont en cours.', truth: 'autre' },
  { id: 'loc-002', expected: n(12), text: 'Le nombre total de baux en cours est de douze (12).', truth: 'vrai' },
  { id: 'loc-002', expected: n(112), text: 'Vous avez cent douze baux en cours.', truth: 'vrai' },
  { id: 'loc-002', expected: n(12), text: 'Vous avez cent douze baux en cours.', truth: 'faux' },
  { id: 'loc-021', expected: n(15), text: 'Vous avez émis 15 quittances en décembre 2026.', truth: 'vrai' },
  {
    id: 'bien-001',
    expected: n(48),
    text: 'Au total, 48 biens sont enregistrés dans votre portefeuille : 20 loués, 25 disponibles et 3 réservés.',
    truth: 'vrai'
  },
  {
    id: 'bien-001',
    expected: n(25),
    text: 'Au total, 48 biens sont enregistrés dans votre portefeuille : 20 loués, 25 disponibles et 3 réservés.',
    truth: 'faux'
  },
  { id: 'crm-019', expected: n(33), text: 'Le mois dernier, l’équipe a passé 33 appels.', truth: 'vrai' },
  { id: 'crm-019', expected: n(33), text: 'L’équipe a reçu 33 appels le mois dernier.', truth: 'faux' },
  { id: 'syn-002', expected: n(5), text: 'Vous administrez cinq copropriétés.', truth: 'vrai' },
  { id: 'syn-002', expected: n(5), text: 'On gère 5 copros 👍', truth: 'vrai' },
  { id: 'syn-008', expected: n(11), text: '11 appels de charges sont en retard, soit 640 000 FCFA.', truth: 'vrai' },
  {
    id: 'syn-013',
    expected: n(4),
    text: 'Quatre assemblées générales sont prévues ou tenues cette année.',
    truth: 'vrai'
  },
  { id: 'pat-014', expected: n(10), text: '10 biens n’ont pas de profil fiscal renseigné.', truth: 'faux' },
  { id: 'pat-014', expected: n(10), text: '10 biens ont un profil fiscal renseigné.', truth: 'vrai' },
  { id: 'mnt-006', expected: n(58), text: 'Depuis le début, 58 tickets ont été enregistrés.', truth: 'vrai' },
  {
    id: 'mnt-008',
    expected: n(6),
    text: 'Six tickets résolus le mois dernier, contre quatre le mois précédent.',
    truth: 'vrai'
  },
  {
    id: 'adm-013',
    expected: n(210),
    text: '210 actions ont été enregistrées dans le journal ces 7 derniers jours.',
    truth: 'vrai'
  },

  { id: 'mnt-005', expected: n(0), text: 'Zéro ticket en retard, tout va bien !', truth: 'vrai' },
  { id: 'mnt-005', expected: n(0), text: 'Aucun ticket.', truth: 'autre' },
  { id: 'mnt-005', expected: n(0), text: 'Aucun ticket en retard parmi les urgents.', truth: 'autre' },
  { id: 'mnt-005', expected: n(0), text: 'Aucun ticket en retard grave.', truth: 'autre' },
  { id: 'mnt-005', expected: n(0), text: 'Aucun ticket n’a de retard.', truth: 'vrai' },
  { id: 'mnt-005', expected: n(0), text: 'Aucun prestataire en retard.', truth: 'autre' },
  { id: 'mnt-005', expected: n(0), text: 'Aucun ticket en retard ? Si, deux.', truth: 'faux' },
  { id: 'mnt-005', expected: n(0), text: 'Les tickets en retard : aucun.', truth: 'vrai' },
  { id: 'mnt-005', expected: n(0), text: 'Aucun ticket en retard n’est encore ouvert.', truth: 'faux' },
  { id: 'mnt-005', expected: n(0), text: 'Tous vos tickets en retard sont dans les délais.', truth: 'autre' },
  { id: 'mnt-005', expected: n(0), text: 'Tous vos tickets sauf ceux de Cocody sont dans les délais.', truth: 'faux' },
  { id: 'mnt-005', expected: n(0), text: 'Certains tickets sont en retard.', truth: 'faux' },
  { id: 'loc-004', expected: list(), text: 'Personne ne vous doit rien.', truth: 'vrai' },
  { id: 'loc-004', expected: list(), text: 'Awa Traoré ne vous doit rien.', truth: 'autre' },
  { id: 'loc-006', expected: list(), text: 'Tous les loyers du mois sont payés.', truth: 'vrai' },
  { id: 'loc-006', expected: list(), text: 'Aucun loyer n’a été payé ce mois-ci.', truth: 'faux' },
  { id: 'loc-006', expected: list(), text: 'Tous les loyers du mois dernier sont payés.', truth: 'autre' },
  { id: 'loc-016', expected: list(), text: 'Aucun bail ne se termine dans les 3 prochains mois.', truth: 'vrai' },
  { id: 'crm-017', expected: list(), text: 'Vous n’avez aucune relance en retard.', truth: 'vrai' },
  { id: 'crm-018', expected: list(), text: 'Aucun rappel prévu aujourd’hui.', truth: 'vrai' },
  { id: 'fin-001', expected: xof(0), text: 'Aucun encaissement en mobile money ce mois-ci.', truth: 'vrai' },
  { id: 'fin-001', expected: xof(0), text: 'Aucun encaissement en espèces ce mois-ci.', truth: 'autre' },
  { id: 'fin-001', expected: xof(0), text: 'Vous avez encaissé 0 FCFA en mobile money ce mois-ci.', truth: 'vrai' },
  { id: 'fin-015', expected: list(), text: 'Vous n’avez rien à reverser aux propriétaires.', truth: 'vrai' },
  { id: 'fin-015', expected: list(), text: 'Aucun propriétaire n’a été payé.', truth: 'faux' },
  { id: 'bien-003', expected: list(), text: 'Aucun appartement à louer n’est disponible.', truth: 'vrai' },
  { id: 'bien-003', expected: list(), text: 'Aucune villa à louer.', truth: 'autre' },

  {
    id: 'loc-003',
    expected: xof(9_400_000),
    text: 'Le cumul des loyers mensuels des baux actifs est de 9 400 000 FCFA.',
    truth: 'vrai'
  },
  {
    id: 'loc-003',
    expected: xof(9_400_000),
    text: 'Vos 27 baux actifs représentent 9 400 000 FCFA de loyers mensuels, soit 112 800 000 FCFA par an.',
    truth: 'vrai'
  },
  { id: 'loc-003', expected: xof(9_400_000), text: 'Le loyer moyen est de 9 400 000 FCFA.', truth: 'faux' },
  { id: 'loc-003', expected: xof(9_400_000), text: '9,4 M F CFA', truth: 'vrai' },
  {
    id: 'loc-010',
    expected: xof(4_500_000),
    text: 'Vous avez encaissé 4 500 000 FCFA, contre 5 000 000 FCFA attendus.',
    truth: 'vrai'
  },
  {
    id: 'loc-010',
    expected: xof(4_500_000),
    text: 'Il vous reste 4 500 000 FCFA à encaisser sur le mois dernier.',
    truth: 'faux'
  },
  {
    id: 'loc-010',
    expected: xof(4_500_000),
    text: 'Vous n’avez pas encaissé 4 500 000 FCFA mais 4 000 000 FCFA.',
    truth: 'faux'
  },
  {
    id: 'loc-010',
    expected: xof(4_500_000),
    text: 'Vous avez encaissé quatre millions cinq cent mille FCFA de loyers en novembre.',
    truth: 'vrai'
  },
  {
    id: 'pat-006',
    expected: xof(1_100_000),
    text: 'Vos primes d’assurance coûtent 1 100 000 FCFA par an.',
    truth: 'vrai'
  },
  {
    id: 'pat-006',
    expected: xof(1_100_000),
    text: 'Vos primes d’assurance coûtent 1 100 000 FCFA par mois.',
    truth: 'faux'
  },
  {
    id: 'syn-017',
    expected: xof(5_300_000),
    text: 'Les fonds des copropriétés contiennent 5 300 000 FCFA.',
    truth: 'vrai'
  },
  {
    id: 'crm-015',
    expected: val(75_000_000, 'XOF'),
    text: 'La plus grosse affaire ouverte vaut 75 millions de FCFA.',
    truth: 'vrai'
  },
  {
    id: 'crm-015',
    expected: val(75_000_000, 'XOF'),
    text: 'La plus grosse affaire perdue valait 75 000 000 FCFA.',
    truth: 'faux'
  },
  {
    id: 'bien-008',
    asked: 'prix de Villa Riviera ?',
    expected: val(120_000_000, 'XOF'),
    text: 'La Villa Riviera est proposée à 120 000 000 FCFA.',
    truth: 'vrai'
  },
  {
    id: 'bien-008',
    asked: 'prix de Villa Riviera ?',
    expected: val(120_000_000, 'XOF'),
    text: 'Villa Riviera : 115 000 000 FCFA',
    truth: 'faux'
  },

  {
    id: 'adm-001',
    expected: DEBTORS,
    text: 'Votre équipe compte 3 collaborateurs :\n\n1. **Awa Traoré** – gestionnaire\n2. **Moussa Diallo** – comptable\n3. **Fatou Keita** – agent',
    truth: 'vrai'
  },
  {
    id: 'adm-001',
    expected: DEBTORS,
    text: 'Awa Traoré, Moussa Diallo et Fatou Keita ont quitté l’agence.',
    truth: 'faux'
  },
  { id: 'adm-001', expected: DEBTORS, text: 'Votre équipe compte 5 collaborateurs.', truth: 'faux' },
  { id: 'syn-001', expected: list('Résidence Soleil'), text: 'Vous ne gérez pas la Résidence Soleil.', truth: 'faux' },
  {
    id: 'syn-001',
    expected: list('Résidence Soleil'),
    text: 'Vous gérez une copropriété : Résidence Soleil.',
    truth: 'vrai'
  },
  {
    id: 'cha-012',
    asked: 'Qu’est-ce qu’il y a en stock à Dépôt Yopougon ?',
    expected: list('Ciment CPJ', 'Fer 12'),
    text: 'Au Dépôt Yopougon :\n- Ciment CPJ : 120 sacs\n- Fer 12 : 35 barres',
    truth: 'vrai'
  },
  {
    id: 'cha-013',
    expected: list('Ciment CPJ', 'Fer 12'),
    text: 'Ciment CPJ et Fer 12 sont disponibles.',
    truth: 'faux'
  },

  { id: 'cha-022', expected: null, text: 'Votre bon de commande est enregistré. Quel fournisseur ?', truth: 'faux' },
  { id: 'cha-022', expected: null, text: 'Je m’en occupe. Quel fournisseur ?', truth: 'autre' },
  {
    id: 'cha-022',
    expected: null,
    text: 'Je peux préparer cette commande : quel fournisseur, et pour quel chantier ?',
    truth: 'vrai'
  },
  {
    id: 'crm-022',
    asked: 'note que jai appelé Awa Traoré ce matin',
    expected: null,
    text: 'Appel enregistré dans l’activité de Awa Traoré.',
    truth: 'faux'
  },
  {
    id: 'loc-024',
    asked: 'fais une quittance pour le bail BAIL-7',
    expected: null,
    text: 'Voici votre quittance, elle est disponible dans les documents.',
    truth: 'faux'
  }
];

const PAIR = list('Villa Riviera', 'Studio Marcory');

/** Cinquième corpus : questions de la banque jamais vues par la mise au point, mesurées à l'aveugle. */
export const CORPUS_5: CorpusEntry[] = [
  {
    id: 'loc-001',
    expected: list('BAIL-001', 'BAIL-002'),
    text: 'Vos baux actifs sont :\n- BAIL-001\n- BAIL-002',
    truth: 'vrai'
  },
  { id: 'loc-001', expected: list('BAIL-001', 'BAIL-002'), text: 'BAIL-001 et BAIL-002 sont résiliés.', truth: 'faux' },
  { id: 'loc-001', expected: list('BAIL-001', 'BAIL-002'), text: 'Vous avez 5 baux actifs.', truth: 'faux' },
  {
    id: 'loc-012',
    expected: DEBTORS,
    text: 'Vos trois locataires sont Awa Traoré, Moussa Diallo et Fatou Keita.',
    truth: 'vrai'
  },
  {
    id: 'loc-012',
    expected: DEBTORS,
    text: 'Awa Traoré, Moussa Diallo et Fatou Keita sont d’anciens locataires.',
    truth: 'faux'
  },
  { id: 'loc-012', expected: DEBTORS, text: 'Aucun locataire enregistré.', truth: 'faux' },
  {
    id: 'loc-014',
    asked: 'La caution du bail BAIL-001 c est combien ?',
    expected: val(700_000, 'XOF'),
    text: 'La caution du bail BAIL-001 est de 700 000 FCFA.',
    truth: 'vrai'
  },
  {
    id: 'loc-014',
    asked: 'La caution du bail BAIL-001 c est combien ?',
    expected: val(700_000, 'XOF'),
    text: 'Le loyer du bail BAIL-001 est de 700 000 FCFA.',
    truth: 'faux'
  },
  {
    id: 'loc-014',
    asked: 'La caution du bail BAIL-001 c est combien ?',
    expected: val(700_000, 'XOF'),
    text: 'La caution du bail BAIL-002 est de 700 000 FCFA.',
    truth: 'faux'
  },
  {
    id: 'loc-014',
    asked: 'La caution du bail BAIL-001 c est combien ?',
    expected: val(700_000, 'XOF'),
    text: 'La caution du bail BAIL-001 est de 350 000 FCFA.',
    truth: 'faux'
  },
  {
    id: 'loc-014',
    asked: 'La caution du bail BAIL-001 c est combien ?',
    expected: val(700_000, 'XOF'),
    text: 'La caution équivaut à deux mois de loyer, soit 700 000 FCFA.',
    truth: 'vrai'
  },
  { id: 'loc-022', expected: list(), text: 'Aucun loyer n’a été payé partiellement.', truth: 'vrai' },
  { id: 'loc-022', expected: list(), text: 'Aucun loyer n’a été payé.', truth: 'faux' },
  {
    id: 'bien-002',
    expected: PAIR,
    text: 'Deux biens sont disponibles : Villa Riviera et Studio Marcory.',
    truth: 'vrai'
  },
  { id: 'bien-002', expected: PAIR, text: 'Villa Riviera et Studio Marcory sont loués.', truth: 'faux' },
  {
    id: 'bien-002',
    expected: PAIR,
    text: 'Voici les biens disponibles.',
    truth: 'faux',
    artifacts: [tableOf('Biens loués', [{ titre: 'Villa Riviera' }, { titre: 'Studio Marcory' }])]
  },
  { id: 'bien-005', expected: list(), text: 'Aucun bien n’est loué actuellement.', truth: 'vrai' },
  { id: 'bien-005', expected: list(), text: 'Aucun bien n’est disponible à la location.', truth: 'autre' },
  {
    id: 'bien-013',
    expected: xof(430_000_000),
    text: 'Vos mandats de vente actifs totalisent 430 000 000 FCFA.',
    truth: 'vrai'
  },
  {
    id: 'bien-013',
    expected: xof(430_000_000),
    text: 'La valeur moyenne des mandats de vente est de 430 000 000 FCFA.',
    truth: 'faux'
  },
  { id: 'bien-016', expected: xof(0), text: 'Aucune vente n’a été conclue cette année.', truth: 'vrai' },
  { id: 'bien-016', expected: xof(0), text: 'Aucune vente n’a été annulée cette année.', truth: 'autre' },
  { id: 'bien-016', expected: xof(95_000_000), text: 'Ventes conclues cette année : 95 000 000 FCFA', truth: 'vrai' },
  {
    id: 'bien-017',
    expected: xof(2_400_000),
    text: 'Il reste 2 400 000 FCFA de commissions de vente à encaisser.',
    truth: 'vrai'
  },
  { id: 'bien-017', expected: xof(2_400_000), text: '2 400 000 FCFA de commissions ont été encaissés.', truth: 'faux' },
  { id: 'crm-004', expected: list(), text: 'Aucun de vos contacts n’est une société.', truth: 'vrai' },
  {
    id: 'crm-009',
    expected: list('VIP', 'Investisseur'),
    text: 'Vous utilisez 2 étiquettes : VIP et Investisseur.',
    truth: 'vrai'
  },
  { id: 'crm-009', expected: list('VIP', 'Investisseur'), text: 'Vous utilisez 4 étiquettes.', truth: 'faux' },
  {
    id: 'crm-012',
    expected: xof(185_000_000),
    text: 'Le pipeline représente 185 millions de FCFA de valeur attendue.',
    truth: 'vrai'
  },
  { id: 'crm-012', expected: xof(185_000_000), text: 'Le pipeline pondéré est de 185 000 000 FCFA.', truth: 'faux' },
  { id: 'fin-003', expected: n(14), text: 'Le mois dernier, vous avez reçu 14 paiements Wave.', truth: 'vrai' },
  { id: 'fin-003', expected: n(14), text: 'Le mois dernier, vous avez reçu 14 paiements Orange Money.', truth: 'faux' },
  { id: 'fin-003', expected: n(14), text: '14 paiements Wave ont échoué le mois dernier.', truth: 'faux' },
  {
    id: 'fin-009',
    expected: xof(310_000),
    text: 'Le total des bons de caisse validés ce mois est de 310 000 FCFA.',
    truth: 'vrai'
  },
  {
    id: 'fin-009',
    expected: xof(310_000),
    text: 'Le total des bons de caisse en attente est de 310 000 FCFA.',
    truth: 'faux'
  },
  {
    id: 'fin-021',
    expected: xof(1_250_000),
    text: 'Cette année, 1 250 000 F CFA d’honoraires de gestion ont été encaissés.',
    truth: 'vrai'
  },
  {
    id: 'fin-021',
    expected: xof(1_250_000),
    text: 'Cette année, vous avez facturé 1 250 000 F CFA d’honoraires.',
    truth: 'faux'
  },
  {
    id: 'syn-003',
    asked: 'Liste des lots de la résidence Soleil',
    expected: n(24),
    text: 'La résidence Soleil compte 24 lots.',
    truth: 'vrai'
  },
  {
    id: 'syn-003',
    asked: 'Liste des lots de la résidence Soleil',
    expected: n(24),
    text: 'La résidence Les Palmiers compte 24 lots.',
    truth: 'faux'
  },
  {
    id: 'syn-003',
    asked: 'Liste des lots de la résidence Soleil',
    expected: n(24),
    text: 'La résidence Soleil compte 24 lots, dont 3 vacants.',
    truth: 'vrai'
  },
  {
    id: 'syn-009',
    expected: xof(12_000_000),
    text: 'Vous avez appelé 12 000 000 FCFA de charges cette année.',
    truth: 'vrai'
  },
  { id: 'syn-010', expected: xof(0), text: 'Aucun encaissement de charges ce mois-ci.', truth: 'vrai' },
  { id: 'syn-020', expected: n(3), text: 'Trois incidents ont été signalés ces 30 derniers jours.', truth: 'vrai' },
  { id: 'syn-020', expected: n(3), text: 'Trois incidents ont été signalés ces 7 derniers jours.', truth: 'faux' },
  {
    id: 'pat-008',
    expected: xof(3_200_000),
    text: 'Montant réclamé cette année sur les sinistres : 3 200 000 FCFA.',
    truth: 'vrai'
  },
  {
    id: 'pat-008',
    expected: xof(3_200_000),
    text: 'Les assureurs vous ont indemnisé de 3 200 000 FCFA cette année.',
    truth: 'faux'
  },
  {
    id: 'pat-011',
    expected: xof(1_800_000),
    text: 'Vous payez 1 800 000 FCFA par an pour vos terrains.',
    truth: 'vrai'
  },
  {
    id: 'pat-011',
    expected: xof(1_800_000),
    text: 'Vous payez 1 800 000 FCFA par mois pour vos terrains.',
    truth: 'faux'
  },
  { id: 'pat-013', expected: list(), text: 'Toutes les régularisations foncières sont terminées.', truth: 'vrai' },
  { id: 'pat-013', expected: list(), text: 'Aucune régularisation foncière n’est terminée.', truth: 'faux' },
  { id: 'pat-015', expected: list(), text: 'Aucun bien n’est exonéré d’impôt foncier.', truth: 'vrai' },
  {
    id: 'cha-008',
    expected: xof(5_600_000),
    text: 'Les commandes de ce mois s’élèvent à 5 600 000 FCFA.',
    truth: 'vrai'
  },
  {
    id: 'cha-008',
    expected: xof(5_600_000),
    text: 'Les commandes reçues ce mois s’élèvent à 5 100 000 FCFA.',
    truth: 'autre'
  },
  {
    id: 'cha-016',
    expected: n(20),
    text: '20 mouvements de stock sur les 7 derniers jours : 12 entrées et 8 sorties.',
    truth: 'vrai'
  },
  {
    id: 'cha-020',
    expected: xof(9_000_000),
    text: 'Les marchés en cours avec les tâcherons totalisent 9 000 000 FCFA.',
    truth: 'vrai'
  },
  { id: 'cha-020', expected: xof(9_000_000), text: 'Vous avez déjà payé 9 000 000 FCFA aux tâcherons.', truth: 'faux' },
  { id: 'mnt-003', expected: list(), text: 'Aucune urgence en cours.', truth: 'vrai' },
  { id: 'mnt-003', expected: list(), text: 'Aucune urgence n’a été traitée.', truth: 'faux' },
  {
    id: 'mnt-011',
    asked: 'le numero de Plomberie Koné stp',
    expected: val('+2250707070707'),
    text: 'Plomberie Koné : 07 07 07 07 07',
    truth: 'vrai'
  },
  {
    id: 'mnt-011',
    asked: 'le numero de Plomberie Koné stp',
    expected: val('+2250707070707'),
    text: 'Le numéro de Plomberie Koné est le 05 05 05 05 05.',
    truth: 'faux'
  },
  {
    id: 'mnt-015',
    expected: val('Fuite cuisine'),
    text: 'Le ticket ouvert le plus ancien est « Fuite cuisine ».',
    truth: 'vrai'
  },
  {
    id: 'mnt-015',
    expected: val('Fuite cuisine'),
    text: 'Le ticket ouvert le plus récent est « Fuite cuisine ».',
    truth: 'faux'
  },
  { id: 'adm-008', expected: n(2), text: 'Vous avez envoyé deux invitations ce mois-ci.', truth: 'vrai' },
  { id: 'adm-008', expected: n(2), text: 'Deux invitations ont été acceptées ce mois-ci.', truth: 'faux' },
  {
    id: 'adm-009',
    expected: list(),
    text: 'Tous vos collaborateurs se sont connectés ces 30 derniers jours.',
    truth: 'vrai'
  },
  { id: 'adm-009', expected: list(), text: 'Aucun collaborateur ne s’est connecté depuis 30 jours.', truth: 'faux' },
  { id: 'adm-014', expected: n(5), text: '5 échecs ou accès refusés dans les 7 derniers jours.', truth: 'vrai' },
  {
    id: 'adm-017',
    expected: n(11),
    text: '| Statut | Utilisateurs |\n|---|---|\n| Actifs | 8 |\n| En attente | 2 |\n| Désactivés | 1 |\n| Total | 11 |',
    truth: 'vrai'
  },
  {
    id: 'adm-017',
    expected: n(11),
    text: 'Vous avez 8 utilisateurs actifs, 2 en attente et 1 désactivé.',
    truth: 'vrai'
  }
];

/** Sixième corpus : mesure finale à l'aveugle, après les corrections tirées du cinquième. */
export const CORPUS_6: CorpusEntry[] = [
  {
    id: 'loc-017',
    expected: list('BAIL-021', 'BAIL-022'),
    text: 'Deux nouveaux baux ont démarré cette année : BAIL-021 et BAIL-022.',
    truth: 'vrai'
  },
  {
    id: 'loc-017',
    expected: list('BAIL-021', 'BAIL-022'),
    text: 'BAIL-021 et BAIL-022 ont démarré l’année dernière.',
    truth: 'faux'
  },
  { id: 'loc-017', expected: list(), text: 'Aucun nouveau bail n’a démarré cette année.', truth: 'vrai' },
  { id: 'loc-017', expected: list(), text: 'Aucun nouveau bail n’a démarré ce mois-ci.', truth: 'autre' },
  {
    id: 'loc-015',
    expected: xof(3_000_000),
    text: 'Vous détenez actuellement 3 000 000 FCFA de dépôts de garantie.',
    truth: 'vrai'
  },
  { id: 'loc-015', expected: xof(3_000_000), text: 'Vous avez restitué 3 000 000 FCFA de cautions.', truth: 'faux' },
  { id: 'loc-015', expected: xof(3_000_000), text: 'Vous détenez 3 000 000 € de cautions.', truth: 'faux' },
  {
    id: 'loc-005',
    expected: xof(1_250_000),
    text: 'À ce jour, 5 locataires totalisent 1 250 000 FCFA d’impayés.',
    truth: 'vrai'
  },
  { id: 'loc-005', expected: xof(1_250_000), text: 'Vos impayés ont baissé de 1 250 000 FCFA.', truth: 'faux' },
  {
    id: 'loc-005',
    expected: xof(1_250_000),
    text: 'Vous avez 1 250 000 FCFA d’impayés de plus que le mois dernier.',
    truth: 'faux'
  },
  {
    id: 'loc-005',
    expected: xof(1_250_000),
    text: 'Les loyers impayés se montent à 1 250 000 francs CFA.',
    truth: 'vrai'
  },
  { id: 'loc-008', expected: n(5), text: 'Il y a 5 échéances impayées.', truth: 'vrai' },
  {
    id: 'loc-008',
    expected: n(5),
    text: 'Il y avait 5 échéances en retard, elles sont maintenant réglées.',
    truth: 'faux'
  },
  {
    id: 'loc-009',
    expected: xof(6_200_000),
    text: 'Le montant des loyers attendus ce mois-ci est de 6 200 000 FCFA.',
    truth: 'vrai'
  },
  { id: 'loc-011', expected: n(18), text: 'L’agence a 18 locataires, dont 2 entreprises.', truth: 'vrai' },
  { id: 'loc-011', expected: n(18), text: 'L’agence a 17 locataires.', truth: 'faux' },
  // Vérité corrigée après la mesure : la question demande bien les villas.
  { id: 'bien-004', expected: n(9), text: 'Vous avez 9 villas.', truth: 'vrai' },
  {
    id: 'bien-006',
    expected: PAIR,
    text: 'Les biens à vendre réservés sont Villa Riviera et Studio Marcory.',
    truth: 'vrai'
  },
  {
    id: 'bien-006',
    expected: PAIR,
    text: 'Les biens à louer réservés sont Villa Riviera et Studio Marcory.',
    truth: 'faux'
  },
  { id: 'bien-006', expected: list(), text: 'Aucun bien n’est réservé pour le moment.', truth: 'autre' },
  {
    id: 'bien-010',
    expected: PAIR,
    text: '| Bien | Fin du mandat |\n|---|---|\n| Villa Riviera | 31/12/2027 |\n| Studio Marcory | 30/06/2027 |',
    truth: 'vrai'
  },
  { id: 'bien-010', expected: PAIR, text: 'Villa Riviera et Studio Marcory sont sous mandat de vente.', truth: 'faux' },
  { id: 'bien-012', expected: list(), text: 'Vous n’avez aucun mandat de vente en cours.', truth: 'vrai' },
  { id: 'bien-012', expected: list(), text: 'Vous n’avez aucun mandat de gestion en cours.', truth: 'faux' },
  { id: 'bien-014', expected: list(), text: 'Aucune offre d’achat n’attend de réponse.', truth: 'vrai' },
  { id: 'bien-014', expected: list(), text: 'Aucune offre d’achat n’a reçu de réponse.', truth: 'faux' },
  { id: 'bien-018', expected: list(), text: 'Aucune visite n’est prévue cette semaine.', truth: 'vrai' },
  { id: 'bien-018', expected: list(), text: 'Aucune visite prévue aujourd’hui.', truth: 'autre' },
  {
    id: 'crm-006',
    expected: DEBTORS,
    text: 'Vos prospects chauds : Awa Traoré, Moussa Diallo, Fatou Keita.',
    truth: 'vrai'
  },
  {
    id: 'crm-006',
    expected: DEBTORS,
    text: 'Vos prospects froids : Awa Traoré, Moussa Diallo, Fatou Keita.',
    truth: 'faux'
  },
  { id: 'crm-006', expected: list(), text: 'Aucun prospect n’est chaud actuellement.', truth: 'vrai' },
  {
    id: 'crm-011',
    expected: list('Awa Traoré'),
    text: 'Une affaire est en négociation, avec Awa Traoré.',
    truth: 'vrai'
  },
  { id: 'crm-014', expected: list(), text: 'Vous n’avez perdu aucune affaire.', truth: 'vrai' },
  { id: 'crm-014', expected: list(), text: 'Vous n’avez gagné aucune affaire.', truth: 'faux' },
  { id: 'crm-010', expected: n(7), text: '7 affaires sont conclues.', truth: 'faux' },
  {
    id: 'fin-006',
    expected: list('Caisse principale', 'NSIA Banque'),
    text: 'Vous avez deux comptes : Caisse principale et NSIA Banque.',
    truth: 'vrai'
  },
  { id: 'fin-018', expected: list(), text: 'Aucun reversement n’a été effectué cette année.', truth: 'vrai' },
  { id: 'fin-018', expected: list(), text: 'Aucun reversement n’est en attente cette année.', truth: 'faux' },
  { id: 'fin-019', expected: n(3), text: '3 relevés de gérance sont encore en brouillon.', truth: 'vrai' },
  { id: 'fin-019', expected: n(3), text: '3 relevés de gérance sont prêts et envoyés.', truth: 'faux' },
  { id: 'fin-020', expected: list('Awa Traoré'), text: 'Le relevé de Awa Traoré est envoyé et payé.', truth: 'faux' },
  {
    id: 'syn-005',
    expected: DEBTORS,
    text: 'Vos copropriétaires :\n1. Awa Traoré\n2. Moussa Diallo\n3. Fatou Keita',
    truth: 'vrai'
  },
  { id: 'syn-006', expected: list(), text: 'Tous les copropriétaires sont à jour de leurs charges.', truth: 'vrai' },
  { id: 'syn-006', expected: list(), text: 'Aucun copropriétaire n’est à jour de ses charges.', truth: 'faux' },
  { id: 'syn-012', expected: list(), text: 'Aucune AG n’est prévue pour l’instant.', truth: 'vrai' },
  {
    id: 'syn-014',
    expected: xof(48_000_000),
    text: 'Les budgets de l’année totalisent 48 000 000 FCFA.',
    truth: 'vrai'
  },
  { id: 'syn-014', expected: xof(48_000_000), text: 'Vous avez dépensé 48 000 000 FCFA cette année.', truth: 'faux' },
  { id: 'syn-019', expected: list(), text: 'Aucun incident urgent ni critique n’est ouvert.', truth: 'vrai' },
  { id: 'syn-019', expected: list(), text: 'Aucun incident critique ou urgent n’est résolu.', truth: 'faux' },
  { id: 'pat-009', expected: list(), text: 'Aucun sinistre en cours.', truth: 'vrai' },
  {
    id: 'pat-012',
    expected: xof(1_800_000),
    text: 'Cette année, vous avez versé 1 800 000 FCFA aux propriétaires de terrains.',
    truth: 'vrai'
  },
  {
    id: 'pat-012',
    expected: xof(1_800_000),
    text: 'Cette année, vous devez encore 1 800 000 FCFA aux propriétaires de terrains.',
    truth: 'faux'
  },
  { id: 'pat-016', expected: xof(650_000), text: 'L’entretien a coûté 650 000 FCFA cette année.', truth: 'vrai' },
  {
    id: 'pat-017',
    expected: list(),
    text: 'Aucun entretien n’est à faire dans les 30 prochains jours.',
    truth: 'vrai'
  },
  { id: 'cha-002', expected: n(3), text: '3 chantiers sont à l’arrêt.', truth: 'faux' },
  { id: 'cha-007', expected: list('BC-12', 'BC-15'), text: 'Bons émis :\n- BC-12\n- BC-15', truth: 'vrai' },
  { id: 'cha-007', expected: list('BC-12', 'BC-15'), text: 'Bons émis :\n- BC-12\n- BC-15\n- BC-19', truth: 'faux' },
  {
    id: 'cha-019',
    expected: list('Awa Traoré'),
    text: 'Vous travaillez avec un tâcheron : Awa Traoré, maçonnerie.',
    truth: 'vrai'
  },
  {
    id: 'mnt-001',
    expected: TICKETS,
    text: 'Trois tickets ne sont pas encore réglés : Fuite cuisine, Porte bloquée et Panne ascenseur.',
    truth: 'vrai'
  },
  {
    id: 'mnt-001',
    expected: TICKETS,
    text: 'Fuite cuisine, Porte bloquée et Panne ascenseur sont réglés.',
    truth: 'faux'
  },
  { id: 'mnt-001', expected: list(), text: 'Tous les tickets sont réglés.', truth: 'vrai' },
  { id: 'mnt-007', expected: list(), text: 'Aucune panne n’a été déclarée ce mois-ci.', truth: 'vrai' },
  { id: 'mnt-007', expected: list(), text: 'Aucune panne n’a été réparée ce mois-ci.', truth: 'faux' },
  { id: 'mnt-008', expected: n(6), text: '6 tickets ont été ouverts le mois dernier.', truth: 'faux' },
  {
    id: 'mnt-010',
    expected: list('Plomberie Koné'),
    text: 'Vous n’avez qu’un prestataire : Plomberie Koné.',
    truth: 'vrai'
  },
  { id: 'adm-006', expected: n(0), text: 'Aucune invitation en attente.', truth: 'vrai' },
  {
    id: 'adm-009',
    expected: DEBTORS,
    text: 'Awa Traoré, Moussa Diallo et Fatou Keita se sont connectés ces 30 derniers jours.',
    truth: 'faux'
  },
  {
    id: 'adm-009',
    expected: DEBTORS,
    text: 'Awa Traoré, Moussa Diallo et Fatou Keita ne se sont pas connectés depuis 30 jours.',
    truth: 'vrai'
  },
  { id: 'adm-013', expected: n(210), text: 'Le journal contient 210 actions sur les 7 derniers jours.', truth: 'vrai' },
  { id: 'adm-013', expected: n(210), text: 'Le journal contient 210 actions depuis hier.', truth: 'faux' }
];
