import type { Block } from '../docx-standard-blocks';
import { LEASE_ENDING_TEMPLATE_META, type LeaseEndingTemplateKey } from './meta';
import { assemble, bullets, h2, p, spacer } from './shared';

/**
 * Famille « renewal » : avis d'échéance, demande d'instruction au propriétaire, proposition de
 * renouvellement, avenant de renouvellement et avenant enregistré (spec 053, partie G).
 *
 * Variables propres à la famille (calculées par `contexts/renewal.ts`) :
 * - avis d'échéance : ECHEANCE_TERME_TEXTE, ECHEANCE_DELAI_TEXTE, ECHEANCE_REGIME_TEXTE,
 *   ECHEANCE_PREAVIS_TEXTE ;
 * - demande d'instruction : ECHEANCE_TERME_TEXTE, ECHEANCE_DELAI_TEXTE, INSTRUCTION_ENREGISTREE_TEXTE,
 *   DATE_LIMITE_REPONSE_TEXTE ;
 * - proposition : PROPOSITION_LOYER, PROPOSITION_LOYER_ORIGINE, PROPOSITION_DUREE,
 *   PROPOSITION_DUREE_ORIGINE, PROPOSITION_PERIODE_TEXTE, PROPOSITION_CADRE_TEXTE,
 *   PROPOSITION_REPONSE_TEXTE ;
 * - avenants : AVENANT_DATE_EFFET, AVENANT_OBJET, AVENANT_DUREE_TEXTE, AVENANT_LOYER_TEXTE,
 *   AVENANT_CHARGES_TEXTE, AVENANT_EFFETS_TEXTE.
 */

const SALUTATION = 'Madame, Monsieur,';
const CLOSING_TENANT =
  'Nous restons à votre disposition pour tout renseignement, au {{AGENCE_TELEPHONE}} ou à l’adresse {{AGENCE_EMAIL}}. Veuillez agréer, Madame, Monsieur, l’expression de nos salutations distinguées.';
const CLOSING_OWNER =
  'Nous restons à votre disposition pour en parler, au {{AGENCE_TELEPHONE}} ou à l’adresse {{AGENCE_EMAIL}}. Veuillez agréer, Madame, Monsieur, l’expression de nos salutations distinguées.';

const AGENCY_SIGN: Block = {
  t: 'sign',
  left: ['L’AGENCE', '{{AGENCE_NOM}}', 'Signature et cachet : _____________'],
  right: ['']
};

const BOTH_PARTIES_SIGN: Block = {
  t: 'sign',
  left: ['LE BAILLEUR', '{{BAILLEUR_NOM}}', 'Signature : _____________________'],
  right: ['LE LOCATAIRE', '{{LOCATAIRE_NOM}}', 'Signature : _____________________'],
  keep: true
};

function leaseEndNotice(): Block[] {
  return assemble(
    'LEASE_END_NOTICE',
    [
      p('**Objet : échéance de votre {{BAIL_TYPE_LIBELLE}} n° {{BAIL_NUMERO}}**'),
      p(SALUTATION),
      p(
        'Nous vous informons que votre {{BAIL_TYPE_LIBELLE}} portant sur le bien situé {{ADRESSE_BIEN}}, conclu avec {{BAILLEUR_NOM}}, {{ECHEANCE_TERME_TEXTE}}'
      ),
      p('{{ECHEANCE_DELAI_TEXTE}}'),
      h2('CE QUE PRÉVOIT VOTRE BAIL'),
      p('{{ECHEANCE_REGIME_TEXTE}}'),
      h2('PRÉAVIS'),
      p('{{ECHEANCE_PREAVIS_TEXTE}}'),
      h2('CONDITIONS ACTUELLES'),
      p(
        'Le loyer mensuel en vigueur est de {{BAIL_LOYER_MENSUEL}} et les charges sont de {{BAIL_CHARGES}}. Le présent avis ne modifie ni leur montant ni les autres conditions du bail.'
      ),
      p(CLOSING_TENANT)
    ],
    { signatures: [AGENCY_SIGN] }
  );
}

function ownerInstructionRequest(): Block[] {
  return assemble(
    'OWNER_END_INSTRUCTION_REQUEST',
    [
      p('**Objet : échéance du bail n° {{BAIL_NUMERO}} et demande d’instruction**'),
      p('À l’attention de {{BAILLEUR_NOM}},'),
      p(SALUTATION),
      p(
        'En qualité de gestionnaire du bien situé {{ADRESSE_BIEN}}, nous vous informons que le {{BAIL_TYPE_LIBELLE}} conclu avec {{LOCATAIRE_NOM}}, {{ECHEANCE_TERME_TEXTE}}'
      ),
      p('{{ECHEANCE_DELAI_TEXTE}}'),
      p(
        'Le loyer mensuel actuel est de {{BAIL_LOYER_MENSUEL}}. Le préavis du bailleur est de {{BAIL_PREAVIS_BAILLEUR}}.'
      ),
      h2('VOTRE INSTRUCTION'),
      p(
        'Afin de préparer cette échéance, nous vous demandons de nous indiquer la suite que vous souhaitez lui donner :'
      ),
      bullets(
        '**Renouveler le bail** : nous préparons une proposition de renouvellement à soumettre au locataire ;',
        '**Reprendre le bien** : la reprise suppose un congé motivé, notifié dans les formes et délais prévus par la loi ;',
        '**Laisser l’agence décider** : nous agissons au mieux de vos intérêts, dans le cadre de notre mandat de gestion.'
      ),
      p('{{INSTRUCTION_ENREGISTREE_TEXTE}}'),
      p('{{DATE_LIMITE_REPONSE_TEXTE}}'),
      p(CLOSING_OWNER)
    ],
    { signatures: [AGENCY_SIGN] }
  );
}

function renewalProposal(): Block[] {
  return assemble(
    'RENEWAL_PROPOSAL',
    [
      p('**Objet : proposition de renouvellement de votre {{BAIL_TYPE_LIBELLE}} n° {{BAIL_NUMERO}}**'),
      p(SALUTATION),
      p(
        'Votre {{BAIL_TYPE_LIBELLE}} portant sur le bien situé {{ADRESSE_BIEN}}, conclu avec {{BAILLEUR_NOM}}, arrive prochainement à son terme (échéance : {{BAIL_DATE_FIN}}). Au nom du bailleur, nous vous proposons de le renouveler {{PROPOSITION_PERIODE_TEXTE}}'
      ),
      h2('CONDITIONS PROPOSÉES'),
      {
        t: 'grid',
        head: ['Condition', 'Bail actuel', 'Proposition', 'Origine'],
        rows: [
          ['Loyer mensuel', '{{BAIL_LOYER_MENSUEL}}', '{{PROPOSITION_LOYER}}', '{{PROPOSITION_LOYER_ORIGINE}}'],
          ['Durée', '{{DUREE_BAIL}}', '{{PROPOSITION_DUREE}}', '{{PROPOSITION_DUREE_ORIGINE}}'],
          ['Charges', '{{BAIL_CHARGES}}', '{{BAIL_CHARGES}}', 'Reprises du bail'],
          ['Dépôt de garantie', '{{BAIL_DEPOT_GARANTIE}}', '{{BAIL_DEPOT_GARANTIE}}', 'Repris du bail']
        ],
        widths: [2100, 2350, 2350, 2838]
      },
      spacer,
      p('Les autres clauses du bail demeurent inchangées.'),
      h2('CADRE LÉGAL'),
      p('{{PROPOSITION_CADRE_TEXTE}}'),
      h2('VOTRE RÉPONSE'),
      p('{{PROPOSITION_REPONSE_TEXTE}}'),
      p(CLOSING_TENANT)
    ],
    { signatures: [AGENCY_SIGN] }
  );
}

function renewalAddendum(): Block[] {
  return assemble(
    'RENEWAL_ADDENDUM',
    [
      p(
        '**Entre les soussignés** : {{BAILLEUR_NOM}}, bailleur, d’une part ; et {{LOCATAIRE_NOM}}, locataire, d’autre part.'
      ),
      p(
        'Il est rappelé que les parties sont liées par le {{BAIL_TYPE_LIBELLE}} n° {{BAIL_NUMERO}} portant sur le bien situé {{ADRESSE_BIEN}}. Elles conviennent de ce qui suit.'
      ),
      h2('ARTICLE 1 – RENOUVELLEMENT ET DURÉE'),
      p('{{AVENANT_DUREE_TEXTE}}'),
      h2('ARTICLE 2 – LOYER ET CHARGES'),
      p('{{AVENANT_LOYER_TEXTE}}'),
      p('{{AVENANT_CHARGES_TEXTE}}'),
      h2('ARTICLE 3 – DATE D’EFFET'),
      p('Le présent avenant prend effet le {{AVENANT_DATE_EFFET}}.'),
      h2('ARTICLE 4 – AUTRES CONDITIONS'),
      p(
        'Toutes les autres clauses et conditions du bail demeurent inchangées. Le présent avenant en fait partie intégrante et sera enregistré avec lui. Objet constaté : {{AVENANT_OBJET}}'
      ),
      p('Fait en deux exemplaires originaux, dont un remis à chaque partie. Lu et approuvé.')
    ],
    { signatures: [BOTH_PARTIES_SIGN] }
  );
}

function recordedAmendment(): Block[] {
  return assemble(
    'LEASE_AMENDMENT',
    [
      p(
        '**Entre les soussignés** : {{BAILLEUR_NOM}}, bailleur, d’une part ; et {{LOCATAIRE_NOM}}, locataire, d’autre part.'
      ),
      p(
        'Il est rappelé que les parties sont liées par le {{BAIL_TYPE_LIBELLE}} n° {{BAIL_NUMERO}} portant sur le bien situé {{ADRESSE_BIEN}}. Le présent avenant constate la modification suivante.'
      ),
      h2('ARTICLE 1 – OBJET DE L’AVENANT'),
      p('{{AVENANT_OBJET}}'),
      h2('ARTICLE 2 – DATE D’EFFET'),
      p('La modification prend effet le {{AVENANT_DATE_EFFET}}.'),
      h2('ARTICLE 3 – INCIDENCE SUR LE LOYER, LES CHARGES ET LA DURÉE'),
      p('{{AVENANT_EFFETS_TEXTE}}'),
      h2('ARTICLE 4 – AUTRES CONDITIONS'),
      p(
        'Toutes les autres clauses et conditions du bail demeurent inchangées. Le présent avenant en fait partie intégrante et sera enregistré avec lui.'
      ),
      p('Fait en deux exemplaires originaux, dont un remis à chaque partie. Lu et approuvé.')
    ],
    { signatures: [BOTH_PARTIES_SIGN] }
  );
}

/** Contenu de la famille « renewal ». Les clés viennent des métadonnées figées. */
export const RENEWAL_CONTENT: Partial<Record<LeaseEndingTemplateKey, () => Block[]>> = {
  [LEASE_ENDING_TEMPLATE_META.LEASE_END_NOTICE.key]: leaseEndNotice,
  [LEASE_ENDING_TEMPLATE_META.OWNER_END_INSTRUCTION_REQUEST.key]: ownerInstructionRequest,
  [LEASE_ENDING_TEMPLATE_META.RENEWAL_PROPOSAL.key]: renewalProposal,
  [LEASE_ENDING_TEMPLATE_META.RENEWAL_ADDENDUM.key]: renewalAddendum,
  [LEASE_ENDING_TEMPLATE_META.LEASE_AMENDMENT.key]: recordedAmendment
};
