import type { Block } from '../docx-standard-blocks';
import type { LeaseEndingTemplateKey } from './meta';
import { AGENCY_SIGNATURE, PARTIES_SIGNATURE, assemble, bullets, h2, p, refs } from './shared';

/**
 * Contenu de la famille « exit » : documents de la sortie du locataire (spec 053, lot 5).
 * Variables propres : voir `lease-endings/documents/contexts/exit.ts`. Les montants viennent
 * du décompte arrêté, jamais d'un recalcul.
 */

/** Tableau des retenues justifiées, ou « Aucune retenue ». */
const DEDUCTIONS: Block[] = [
  {
    t: 'grid',
    head: ['Retenue', 'Origine', 'Montant'],
    rows: [['{{#RETENUES}}{{RETENUE_LIBELLE}}', '{{RETENUE_ORIGINE}}', '{{RETENUE_MONTANT}}{{/RETENUES}}']],
    widths: [5038, 2600, 2000],
    right: [2]
  },
  p('{{^RETENUES}}Aucune retenue.{{/RETENUES}}')
];

/** Tableau de synthèse du décompte arrêté (montants figés, sans recalcul). */
const SUMMARY: Block = {
  t: 'grid',
  head: ['Élément du décompte', 'Montant'],
  rows: [
    ['Dépôt de garantie détenu', '{{DECOMPTE_DEPOT}}'],
    ['Arriérés dus par le locataire', '{{DECOMPTE_ARRIERES}}'],
    ['Total des retenues justifiées', '{{DECOMPTE_RETENUES_TOTAL}}'],
    ['{{DECOMPTE_SOLDE_LIBELLE}}', '{{DECOMPTE_SOLDE}}']
  ],
  widths: [6638, 3000],
  right: [1],
  boldLast: true
};

function convocation(): Block[] {
  return assemble(
    'EXIT_INSPECTION_CONVOCATION',
    [
      p('**Objet : convocation à l’état des lieux de sortie du bien situé {{ADRESSE_BIEN}}.**'),
      p('{{LOCATAIRE_NOM}},'),
      p(
        'Dans le cadre de la fin de votre bail n° {{BAIL_NUMERO}}, nous avons le plaisir de vous convier à l’état des lieux de sortie du bien que vous occupez.'
      ),
      refs(
        ['Date et heure', '{{RDV_DATE_HEURE}}'],
        ['Lieu du rendez-vous', '{{RDV_LIEU}}'],
        ['Départ prévu', '{{DEPART_PREVU}}'],
        ['Bailleur', '{{BAILLEUR_NOM}}']
      ),
      h2('DÉROULEMENT'),
      p(
        'L’état des lieux de sortie est écrit et contradictoire : il est établi en votre présence, pièce par pièce, et signé par les deux parties. L’article 416 du Code de la construction et de l’habitat prévoit en effet un état des lieux à l’entrée et le dernier jour de la location, dès qu’une garantie est stipulée.'
      ),
      p('Nous vous remercions de vous munir des éléments suivants : {{RDV_DOCUMENTS}}.'),
      p(
        'Si vous ne pouvez pas vous rendre disponible à la date indiquée, merci de nous en informer au plus vite par téléphone ({{AGENCE_TELEPHONE}}) ou par courriel ({{AGENCE_EMAIL}}) afin de convenir d’un autre rendez-vous.'
      ),
      p('Nous vous prions d’agréer, {{LOCATAIRE_NOM}}, l’expression de nos salutations distinguées.')
    ],
    { signatures: [AGENCY_SIGNATURE] }
  );
}

function keysReport(): Block[] {
  return assemble(
    'KEYS_HANDOVER_REPORT',
    [
      p(
        'Il est établi le présent procès-verbal entre {{LOCATAIRE_NOM}}, locataire sortant, et {{AGENCE_NOM}}, agissant pour le compte du bailleur {{BAILLEUR_NOM}}, à l’occasion de la remise des clés du bien situé {{ADRESSE_BIEN}}.'
      ),
      h2('REMISE DES CLÉS'),
      refs(
        ['Date et heure de remise', '{{CLES_DATE_HEURE}}'],
        ['Nombre de clés remises', '{{CLES_NOMBRE}}'],
        ['Nouvelle adresse du locataire', '{{LOCATAIRE_NOUVELLE_ADRESSE}}'],
        ['Départ prévu', '{{DEPART_PREVU}}']
      ),
      h2('RELEVÉ DES COMPTEURS'),
      bullets('**Électricité :** {{COMPTEUR_ELECTRICITE}}', '**Eau :** {{COMPTEUR_EAU}}', '**Gaz :** {{COMPTEUR_GAZ}}'),
      h2('RESTITUTION DU DÉPÔT DE GARANTIE'),
      p('{{DEPOT_DELAI_PHRASE}}'),
      p(
        'Les parties reconnaissent la remise des clés dans les conditions ci-dessus et signent le présent procès-verbal.'
      )
    ],
    { signatures: [PARTIES_SIGNATURE] }
  );
}

function finalStatement(): Block[] {
  return assemble(
    'EXIT_FINAL_STATEMENT',
    [
      p('**Objet : décompte de sortie du bail n° {{BAIL_NUMERO}}, arrêté le {{DECOMPTE_DATE}}.**'),
      p(
        'À l’attention de {{LOCATAIRE_NOM}}, locataire, et de {{BAILLEUR_NOM}}, propriétaire. Le présent décompte arrête les comptes de la sortie du bien situé {{ADRESSE_BIEN}} ; il est établi à la suite de la remise des clés.'
      ),
      h2('SYNTHÈSE DU DÉCOMPTE'),
      SUMMARY,
      h2('RETENUES JUSTIFIÉES'),
      p(
        'Seules les sommes dûment justifiées sont retenues sur le dépôt de garantie, conformément à l’article 416 du Code de la construction et de l’habitat.'
      ),
      ...DEDUCTIONS,
      p('Total des retenues : {{DECOMPTE_RETENUES_TOTAL}}.'),
      h2('SOLDE'),
      p('{{DECOMPTE_SOLDE_PHRASE}}'),
      p('Ce décompte est arrêté ; il n’est plus recalculé. Nous restons à votre disposition pour toute précision.')
    ],
    { signatures: [PARTIES_SIGNATURE] }
  );
}

function refundLetter(): Block[] {
  return assemble('DEPOSIT_REFUND_LETTER', [
    p('**Objet : restitution du dépôt de garantie du bail n° {{BAIL_NUMERO}}.**'),
    p('{{LOCATAIRE_NOM}},'),
    p(
      'Faisant suite à la remise des clés du bien situé {{ADRESSE_BIEN}} et à l’arrêté du décompte de sortie le {{DECOMPTE_DATE}}, nous vous informons de la suite donnée à votre dépôt de garantie de {{DECOMPTE_DEPOT}}.'
    ),
    p('{{RESTITUTION_PHRASE}}'),
    h2('DÉTAIL DES RETENUES'),
    p('Arriérés dus par le locataire : {{DECOMPTE_ARRIERES}}.'),
    ...DEDUCTIONS,
    p('Total des retenues justifiées : {{DECOMPTE_RETENUES_TOTAL}}.'),
    h2('DÉLAI DE RESTITUTION'),
    p(
      'Conformément à l’article 416 du Code de la construction et de l’habitat, le dépôt de garantie est restitué dans le délai d’un mois qui suit la remise des clés, déduction faite des sommes dûment justifiées. {{DEPOT_DELAI_PHRASE}}'
    ),
    p('Nous vous prions d’agréer, {{LOCATAIRE_NOM}}, l’expression de nos salutations distinguées.'),
    AGENCY_SIGNATURE
  ]);
}

function endCertificate(): Block[] {
  return assemble(
    'LEASE_END_CERTIFICATE',
    [
      p(
        'Nous, {{AGENCE_NOM}}, agissant pour le compte du bailleur {{BAILLEUR_NOM}}, attestons que {{LOCATAIRE_NOM}} a occupé le bien situé {{ADRESSE_BIEN}} en vertu du bail n° {{BAIL_NUMERO}}, {{OCCUPATION_PHRASE}}.'
      ),
      p(
        'Nous attestons que le locataire a quitté les lieux et remis les clés, et que son compte est soldé à la date du {{DECOMPTE_DATE}}. {{ATTESTATION_SOLDE_PHRASE}}'
      ),
      p('La présente attestation est délivrée à {{LOCATAIRE_NOM}}, pour servir et valoir ce que de droit.')
    ],
    { signatures: [AGENCY_SIGNATURE] }
  );
}

export const EXIT_CONTENT: Partial<Record<LeaseEndingTemplateKey, () => Block[]>> = {
  convocation_etat_des_lieux_sortie: convocation,
  proces_verbal_remise_cles: keysReport,
  decompte_sortie: finalStatement,
  lettre_restitution_depot: refundLetter,
  attestation_fin_bail: endCertificate
};
