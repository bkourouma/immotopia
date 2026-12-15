import type { Block } from '../docx-standard-blocks';
import type { LeaseEndingTemplateKey } from './meta';
import { AGENCY_SIGNATURE, PARTIES_SIGNATURE, assemble, h2, p, refs } from './shared';

/**
 * Famille « litigation » : mise en demeure de payer, protocole d'accord et échéancier,
 * engagement de libérer les lieux, bordereau de transmission, fiche de suivi du dossier.
 * Aucun de ces modèles ne rédige d'acte de commissaire de justice (commandement, signification,
 * procès-verbal d'expulsion). Variables : voir `lease-endings/documents/contexts/litigation.ts`.
 */

/** Tableau de la créance (lignes d'échéances et frais à récupérer), avec section inverse. */
const claimTable = (): Block[] => [
  {
    t: 'grid',
    head: ['Désignation', 'Échéance', 'Montant dû'],
    rows: [['{{#DETTE_LIGNES}}{{DETTE_LIBELLE}}', '{{DETTE_ECHEANCE}}', '{{DETTE_MONTANT}}{{/DETTE_LIGNES}}']],
    widths: [5038, 2400, 2200],
    right: [2]
  },
  p('{{^DETTE_LIGNES}}Aucune somme échue et impayée à ce jour.{{/DETTE_LIGNES}}'),
  p('**Total dû : {{DETTE_TOTAL}}**')
];

function formalNotice(): Block[] {
  return assemble(
    'PAYMENT_FORMAL_NOTICE',
    [
      p('**Objet : mise en demeure de payer les sommes dues au titre du bail {{BAIL_NUMERO}}**'),
      p('{{LOCATAIRE_NOM}}'),
      p('{{LOCATAIRE_ADRESSE}}'),
      p('Madame, Monsieur,'),
      p(
        'Agissant pour le compte du bailleur, {{BAILLEUR_NOM}}, nous constatons qu’à ce jour, malgré nos précédentes relances, les sommes ci-dessous demeurent impayées au titre du bail {{BAIL_NUMERO}} portant sur {{ADRESSE_BIEN}}, dont le loyer mensuel est de {{BAIL_LOYER_MENSUEL}}. Cette situation fait l’objet du dossier {{DOSSIER_REFERENCE}}.'
      ),
      h2('DÉTAIL DE LA DETTE'),
      ...claimTable(),
      h2('MISE EN DEMEURE'),
      p(
        'Nous vous mettons en demeure de régler la somme de {{DETTE_TOTAL}} avant le **{{DATE_LIMITE_PAIEMENT}}**, soit dans un délai de {{DELAI_TEXTE}} à compter de la date de la présente.'
      ),
      p('{{#MENTIONS_REGIME}}'),
      p('- {{MENTION_REGIME_TEXTE}}'),
      p('{{/MENTIONS_REGIME}}'),
      p(
        'À défaut de règlement dans ce délai, nous engagerons la procédure prévue par la loi. Nous vous rappelons qu’une expulsion suppose une décision de justice, exécutée par un commissaire de justice.'
      ),
      p(
        'Si vous rencontrez des difficultés, nous vous invitons à nous contacter sans attendre au {{AGENCE_TELEPHONE}} ou à {{AGENCE_EMAIL}} afin d’examiner avec vous une solution amiable.'
      ),
      p('Veuillez agréer, Madame, Monsieur, l’expression de nos salutations distinguées.')
    ],
    {
      refs: [
        ['Dossier', '{{DOSSIER_REFERENCE}}'],
        ['Date limite de paiement', '{{DATE_LIMITE_PAIEMENT}}']
      ],
      signatures: [AGENCY_SIGNATURE]
    }
  );
}

function paymentPlan(): Block[] {
  return assemble(
    'PAYMENT_PLAN_AGREEMENT',
    [
      h2('ENTRE LES SOUSSIGNÉS'),
      p('**{{BAILLEUR_NOM}}**, bailleur, représenté par l’agence {{AGENCE_NOM}}, d’une part,'),
      p('et **{{LOCATAIRE_NOM}}**, locataire, demeurant {{LOCATAIRE_ADRESSE}}, d’autre part.'),
      h2('RECONNAISSANCE DE DETTE'),
      p(
        'Le locataire reconnaît devoir au bailleur la somme de **{{PLAN_DETTE_RECONNUE}}** au titre du bail {{BAIL_NUMERO}} portant sur {{ADRESSE_BIEN}}. Le présent protocole est conclu {{PLAN_CADRE}}.'
      ),
      h2('ÉCHÉANCIER DE RÈGLEMENT'),
      p(
        'Le locataire s’engage à régler cette somme en {{PLAN_NOMBRE_ECHEANCES}} échéance(s), à compter du {{PLAN_DATE_DEBUT}}, selon le calendrier suivant :'
      ),
      {
        t: 'grid',
        head: ['N°', 'Date d’échéance', 'Montant'],
        rows: [['{{#PLAN_LIGNES}}{{ECHEANCE_NUMERO}}', '{{ECHEANCE_DATE}}', '{{ECHEANCE_MONTANT}}{{/PLAN_LIGNES}}']],
        widths: [1200, 4038, 4400],
        right: [2]
      },
      p(
        'Le règlement des loyers et charges courants du bail se poursuit aux échéances habituelles, en plus des sommes ci-dessus.'
      ),
      h2('TOLÉRANCE ET DÉFAUT DE PAIEMENT'),
      p('Une tolérance de {{PLAN_TOLERANCE}} est accordée pour le règlement de chaque échéance.'),
      p(
        'Faute de paiement d’une échéance à l’issue de ce délai, le solde restant dû devient immédiatement exigible et la procédure reprend son cours.'
      ),
      p(
        'Le présent protocole ne vaut pas renonciation du bailleur à ses droits. Une expulsion suppose une décision de justice, exécutée par un commissaire de justice.'
      )
    ],
    {
      refs: [
        ['Dette reconnue', '{{PLAN_DETTE_RECONNUE}}'],
        ['Début des échéances', '{{PLAN_DATE_DEBUT}}']
      ],
      signatures: [PARTIES_SIGNATURE]
    }
  );
}

function vacateCommitment(): Block[] {
  return assemble(
    'VACATE_COMMITMENT',
    [
      p(
        'Je soussigné(e) **{{LOCATAIRE_NOM}}**, locataire de {{ADRESSE_BIEN}} au titre du bail {{BAIL_NUMERO}} conclu avec {{BAILLEUR_NOM}}, déclare ce qui suit.'
      ),
      h2('ENGAGEMENT'),
      p(
        'Je m’engage à libérer les lieux et à remettre les clés à l’agence {{AGENCE_NOM}} au plus tard le **{{DEPART_DATE}}**. Cet engagement est pris {{ENGAGEMENT_CADRE}}.'
      ),
      p(
        'Les lieux seront rendus libres de tout occupant et de tous biens. Un état des lieux de sortie sera établi contradictoirement à la remise des clés.'
      ),
      h2('DÉPÔT DE GARANTIE'),
      p('{{DEPOT_PHRASE}}'),
      p(
        'Il sera traité dans le décompte de sortie : il est restitué dans le mois de la remise des clés, déduction faite des sommes dues et dûment justifiées.'
      ),
      h2('SOMMES DUES ET DROITS DU BAILLEUR'),
      p(
        'Cet engagement ne vaut pas renonciation du bailleur aux sommes dues au titre du bail, ni à ses droits. Il ne dispense pas du paiement des loyers et charges jusqu’à la remise des clés.'
      ),
      p(
        'À défaut de départ à la date convenue, une expulsion ne pourrait résulter que d’une décision de justice, exécutée par un commissaire de justice.'
      )
    ],
    { refs: [['Date de départ', '{{DEPART_DATE}}']], signatures: [PARTIES_SIGNATURE] }
  );
}

function transmittalSlip(): Block[] {
  return assemble(
    'LEGAL_TRANSMITTAL_SLIP',
    [
      p('**Destinataire : {{DESTINATAIRE_TYPE}} — {{DESTINATAIRE_NOM}}**'),
      refs(
        ['Contact', '{{DESTINATAIRE_CONTACT}}'],
        ['Téléphone', '{{DESTINATAIRE_TELEPHONE}}'],
        ['E-mail', '{{DESTINATAIRE_EMAIL}}'],
        ['Adresse', '{{DESTINATAIRE_ADRESSE}}']
      ),
      p(
        'Nous vous transmettons le dossier {{DOSSIER_REFERENCE}} ({{DOSSIER_MOTIF}}) concernant le bail {{BAIL_NUMERO}}. Le présent bordereau transmet un dossier : il ne tient lieu d’aucun acte.'
      ),
      h2('PARTIES ET BIEN'),
      refs(
        ['Locataire', '{{LOCATAIRE_NOM}}'],
        ['Téléphone', '{{LOCATAIRE_TELEPHONE}}'],
        ['Adresse', '{{LOCATAIRE_ADRESSE}}'],
        ['E-mail', '{{LOCATAIRE_EMAIL}}'],
        ['Bailleur', '{{BAILLEUR_NOM}}'],
        ['Adresse du bailleur', '{{BAILLEUR_ADRESSE}}'],
        ['Bien', '{{ADRESSE_BIEN}}'],
        ['Agence', '{{AGENCE_TELEPHONE}} / {{AGENCE_EMAIL}}']
      ),
      h2('PIÈCES JOINTES ({{PIECES_NOMBRE}})'),
      {
        t: 'grid',
        head: ['N°', 'Pièce', 'Nature', 'Date'],
        rows: [['{{#PIECES}}{{PIECE_NUMERO}}', '{{PIECE_TITRE}}', '{{PIECE_CATEGORIE}}', '{{PIECE_DATE}}{{/PIECES}}']],
        widths: [800, 4438, 2600, 1800]
      },
      p('{{^PIECES}}Aucune pièce jointe.{{/PIECES}}'),
      h2('DÉCOMPTE DE LA CRÉANCE'),
      ...claimTable(),
      p(
        'Nous restons à votre disposition pour tout complément d’information. Veuillez agréer l’expression de nos salutations distinguées.'
      )
    ],
    {
      refs: [
        ['Dossier', '{{DOSSIER_REFERENCE}}'],
        ['Destinataire', '{{DESTINATAIRE_NOM}}']
      ],
      signatures: [AGENCY_SIGNATURE]
    }
  );
}

function followupSheet(): Block[] {
  return assemble(
    'LEGAL_CASE_FOLLOWUP_SHEET',
    [
      p(
        'Fiche d’information du propriétaire, {{BAILLEUR_NOM}}, sur l’état du dossier contentieux relatif au bien {{ADRESSE_BIEN}}.'
      ),
      h2('LE DOSSIER'),
      refs(
        ['Référence', '{{DOSSIER_REFERENCE}}'],
        ['Motif', '{{DOSSIER_MOTIF}}'],
        ['Statut', '{{DOSSIER_STATUT}}'],
        ['Ouvert le', '{{DOSSIER_OUVERTURE}}'],
        ['Phase', '{{DOSSIER_PHASE}}'],
        ['Étape en cours', '{{DOSSIER_ETAPE}}'],
        ['Prochaine date', '{{DOSSIER_PROCHAINE_DATE}}'],
        ['Juridiction', '{{DOSSIER_JURIDICTION}}'],
        ['N° de rôle', '{{DOSSIER_NUMERO_ROLE}}']
      ),
      h2('AUDIENCES À VENIR'),
      p('{{^AUDIENCES}}Aucune audience à venir.{{/AUDIENCES}}'),
      p('{{#AUDIENCES}}'),
      p('- {{AUDIENCE_DATE}} — {{AUDIENCE_LIEU}} — {{AUDIENCE_OBJET}}'),
      p('{{/AUDIENCES}}'),
      h2('FRAIS ENGAGÉS'),
      {
        t: 'grid',
        head: ['Date', 'Frais', 'Nature', 'Avancé par', 'Montant'],
        rows: [
          [
            '{{#FRAIS}}{{FRAIS_DATE}}',
            '{{FRAIS_LIBELLE}}',
            '{{FRAIS_NATURE}}',
            '{{FRAIS_AVANCE_PAR}}',
            '{{FRAIS_MONTANT}}{{/FRAIS}}'
          ]
        ],
        widths: [1300, 2600, 2400, 1700, 1638],
        right: [4]
      },
      p('{{^FRAIS}}Aucun frais engagé à ce jour.{{/FRAIS}}'),
      p('**Total des frais engagés : {{FRAIS_TOTAL}}**'),
      h2('CRÉANCE COURANTE'),
      ...claimTable(),
      p('{{#VENTILATION}}'),
      p('- {{VENTILATION_LIBELLE}} : {{VENTILATION_MONTANT}}'),
      p('{{/VENTILATION}}'),
      h2('INTERVENANTS'),
      refs(['Commissaire de justice', '{{INTERVENANT_COMMISSAIRE}}'], ['Avocat', '{{INTERVENANT_AVOCAT}}']),
      p(
        'Le bail concerné est le bail {{BAIL_NUMERO}}, conclu avec {{LOCATAIRE_NOM}} ; loyer mensuel : {{BAIL_LOYER_MENSUEL}}. Agence : {{AGENCE_NOM}}.'
      )
    ],
    {
      refs: [
        ['Dossier', '{{DOSSIER_REFERENCE}}'],
        ['Étape en cours', '{{DOSSIER_ETAPE}}']
      ]
    }
  );
}

/** Contenu de la famille « litigation » (modèles 14, 16, 17, 18 et 19). */
export const LITIGATION_CONTENT: Partial<Record<LeaseEndingTemplateKey, () => Block[]>> = {
  mise_en_demeure_payer: formalNotice,
  protocole_accord_echeancier: paymentPlan,
  engagement_liberer_lieux: vacateCommitment,
  bordereau_transmission_juridique: transmittalSlip,
  fiche_suivi_contentieux: followupSheet
};
