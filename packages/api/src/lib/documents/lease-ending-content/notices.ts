import type { Block } from '../docx-standard-blocks';
import type { LeaseEndingTemplateKey } from './meta';
import { AGENCY_SIGNATURE, assemble, h2, lines, p } from './shared';

/**
 * Famille « notices » (spec 053, partie G) : congé pour reprise, notification de non-renouvellement,
 * accusé de réception du préavis, réponse à la demande de renouvellement, lettre de demande de résiliation.
 *
 * Les phrases qui dépendent du régime (habitation / professionnel), du mode de notification ou du
 * motif sont calculées par `contexts/notices.ts` : le modèle ne porte que des balises simples et
 * une liste (`RES_LIGNES`). Aucun article n'est cité hors de research.md.
 */

const SALUTATION = 'Madame, Monsieur,';
const CLOSING = 'Nous vous prions d’agréer, Madame, Monsieur, l’expression de nos salutations distinguées.';
const NO_EVICTION =
  'Le présent document ne vaut pas expulsion : toute expulsion suppose une décision de justice exécutée par un commissaire de justice.';

/** Modèle 5 : congé du bailleur pour reprise (habitation). */
function landlordRepossessionNotice(): Block[] {
  return assemble(
    'LANDLORD_REPOSSESSION_NOTICE',
    [
      p('**Objet : congé pour reprise du logement, bail n° {{BAIL_NUMERO}}**'),
      p('À l’attention de {{LOCATAIRE_NOM}}.'),
      p(SALUTATION),
      p(
        'Le bailleur, {{BAILLEUR_NOM}}, vous notifie par la présente son congé pour reprise du logement que vous occupez à l’adresse {{ADRESSE_BIEN}}, loué en vertu du bail n° {{BAIL_NUMERO}} ({{BAIL_TYPE_LIBELLE}}).'
      ),
      h2('MOTIF ET DATE DE LA REPRISE'),
      p('{{CONGE_MOTIF_PHRASE}}'),
      lines(
        '**Bénéficiaire de la reprise :** {{CONGE_BENEFICIAIRE}}',
        '**Lien avec le bailleur :** {{CONGE_LIEN}}',
        '**Date de reprise des lieux :** {{CONGE_DATE_EFFET}}',
        '**Date de la notification :** {{CONGE_DATE_NOTIFICATION}}'
      ),
      p(
        'Conformément à l’article 440 du Code de la construction et de l’habitat, ce congé est donné avec un préavis de trois mois au moins avant la date de reprise. Le logement devra être libéré et les clés remises à l’agence au plus tard à cette date.'
      ),
      h2('FORME DE LA NOTIFICATION'),
      p('{{CONGE_MODE_PHRASE}}'),
      p('{{CONGE_FORME_PRECISION}}'),
      h2('OBLIGATION D’OCCUPATION'),
      p(
        'Le bénéficiaire doit occuper le logement {{CONGE_OCCUPATION_DELAI}}, puis l’occuper pendant un an au moins. À défaut, le locataire peut demander sa réintégration ou des dommages-intérêts (articles 440 à 452 du Code de la construction et de l’habitat).'
      ),
      h2('SORTIE DU LOGEMENT'),
      p(
        'Un état des lieux de sortie contradictoire sera organisé. Le dépôt de garantie sera restitué dans le mois qui suit la remise des clés, déduction faite des sommes dues dûment justifiées (article 416).'
      ),
      p(NO_EVICTION),
      p(CLOSING),
      p('{{CONGE_DECHARGE}}')
    ],
    { signatures: [AGENCY_SIGNATURE] }
  );
}

/** Modèle 6 : notification de non-renouvellement motivée. */
function nonRenewalNotice(): Block[] {
  return assemble(
    'NON_RENEWAL_NOTICE',
    [
      p('**Objet : notification de non-renouvellement du bail n° {{BAIL_NUMERO}}**'),
      p('À l’attention de {{LOCATAIRE_NOM}}.'),
      p(SALUTATION),
      p(
        'Le bailleur, {{BAILLEUR_NOM}}, vous notifie par la présente qu’il ne souhaite pas le renouvellement du bail n° {{BAIL_NUMERO}} ({{BAIL_TYPE_LIBELLE}}) portant sur le bien situé {{ADRESSE_BIEN}}.'
      ),
      h2('MOTIF DU NON-RENOUVELLEMENT'),
      p('**Motif invoqué :** {{NR_MOTIF}}'),
      p('{{NR_PRECISIONS}}'),
      p('{{NR_FONDEMENT}}'),
      h2('DATE D’EFFET ET PRÉAVIS'),
      lines(
        '**Date d’effet :** {{NR_DATE_EFFET}}',
        '**Préavis applicable :** {{BAIL_PREAVIS_BAILLEUR}}',
        '**Date de la notification :** {{NR_DATE_NOTIFICATION}}',
        '**Échéance du bail :** {{BAIL_DATE_FIN}}'
      ),
      h2('FORME DE LA NOTIFICATION'),
      p('{{NR_MODE_PHRASE}}'),
      p('{{NR_RECEPTION}}'),
      p(NO_EVICTION),
      p(CLOSING)
    ],
    { signatures: [AGENCY_SIGNATURE] }
  );
}

/** Modèle 7 : accusé de réception du préavis du locataire. */
function tenantNoticeAcknowledgment(): Block[] {
  return assemble(
    'TENANT_NOTICE_ACKNOWLEDGMENT',
    [
      p('**Objet : accusé de réception de votre préavis de départ, bail n° {{BAIL_NUMERO}}**'),
      p('À l’attention de {{LOCATAIRE_NOM}}.'),
      p(SALUTATION),
      p(
        'Nous accusons réception du préavis par lequel vous nous faites part de votre intention de quitter le logement situé {{ADRESSE_BIEN}}, loué en vertu du bail n° {{BAIL_NUMERO}}.'
      ),
      lines(
        '**Date de réception du préavis :** {{AR_DATE_RECEPTION}}',
        '**Date de départ retenue :** {{AR_DATE_DEPART}}',
        '**Préavis applicable :** {{AR_PREAVIS}}'
      ),
      p('{{AR_MOTIF}}'),
      p('{{AR_FIN_PREAVIS}}'),
      h2('CE QUI SUIT'),
      p(
        'Un état des lieux de sortie sera organisé avec vous, puis vous remettrez les clés à l’agence. Le dépôt de garantie ({{BAIL_DEPOT_GARANTIE}}) fait l’objet de la règle suivante.'
      ),
      p('{{AR_RESTITUTION}}'),
      p(CLOSING)
    ],
    { signatures: [AGENCY_SIGNATURE] }
  );
}

/** Modèle 8 : réponse du bailleur à la demande de renouvellement du preneur. */
function renewalRequestResponse(): Block[] {
  return assemble(
    'RENEWAL_REQUEST_RESPONSE',
    [
      p('**Objet : réponse à votre demande de renouvellement du bail n° {{BAIL_NUMERO}}**'),
      p('À l’attention de {{LOCATAIRE_NOM}}.'),
      p(SALUTATION),
      p('{{RR_DEMANDE_PHRASE}}'),
      h2('DÉCISION DU BAILLEUR'),
      p('**{{RR_DECISION}}**'),
      p('{{RR_PRECISIONS}}'),
      lines(
        '**Échéance du bail :** {{BAIL_DATE_FIN}}',
        '**Date de la réponse :** {{RR_DATE_REPONSE}}',
        '**Loyer mensuel actuel :** {{BAIL_LOYER_MENSUEL}}'
      ),
      p('{{RR_RAPPEL_LEGAL}}'),
      p('{{RR_MODE_PHRASE}}'),
      p(CLOSING)
    ],
    { signatures: [AGENCY_SIGNATURE] }
  );
}

/** Modèle 15 : lettre de demande de résiliation, motivée. */
function terminationRequestLetter(): Block[] {
  return assemble(
    'TERMINATION_REQUEST_LETTER',
    [
      p('**Objet : demande de résiliation du bail n° {{BAIL_NUMERO}}**'),
      p('À l’attention de {{LOCATAIRE_NOM}}.'),
      p(SALUTATION),
      p(
        'Le bailleur, {{BAILLEUR_NOM}}, vous demande par la présente la résiliation du bail n° {{BAIL_NUMERO}} portant sur le bien situé {{ADRESSE_BIEN}}.'
      ),
      p('{{RES_REGIME}}'),
      h2('MOTIFS DE LA DEMANDE'),
      p('**Motif :** {{RES_MOTIF}}'),
      p('{{RES_DETAIL}}'),
      p('Les pièces justifiant ces motifs peuvent être consultées auprès de l’agence.'),
      h2('SOMMES DUES'),
      p('{{RES_SOMMES_INTRO}}'),
      p('{{#RES_LIGNES}}'),
      p('- {{RES_LIGNE_LIBELLE}} (échéance {{RES_LIGNE_ECHEANCE}}) : {{RES_LIGNE_MONTANT}}'),
      p('{{/RES_LIGNES}}'),
      p('{{RES_TOTAL_PHRASE}}'),
      h2('NOTIFICATION ET CONTESTATION'),
      p('{{RES_MODE_PHRASE}}'),
      p('{{RES_DELAI_CONTESTATION}}'),
      p(
        'Le bailleur peut saisir le juge sans attendre l’expiration de ce délai de trente jours (article 445 du Code de la construction et de l’habitat).'
      ),
      h2('PORTÉE DE LA PRÉSENTE LETTRE'),
      p(
        'La présente lettre demande la résiliation du bail ; elle n’emporte pas, à elle seule, l’expulsion du locataire. Une expulsion suppose une décision de justice exécutée par un commissaire de justice.'
      ),
      p(CLOSING),
      p('{{RES_DECHARGE}}')
    ],
    { signatures: [AGENCY_SIGNATURE] }
  );
}

/** Contenu de la famille « notices » : cinq modèles (5, 6, 7, 8, 15). */
export const NOTICES_CONTENT: Partial<Record<LeaseEndingTemplateKey, () => Block[]>> = {
  conge_bailleur_reprise: landlordRepossessionNotice,
  notification_non_renouvellement: nonRenewalNotice,
  accuse_reception_preavis: tenantNoticeAcknowledgment,
  reponse_demande_renouvellement: renewalRequestResponse,
  lettre_demande_resiliation: terminationRequestLetter
};
