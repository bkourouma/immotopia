# Catalogue des balises des modèles DOCX standard

Huit modèles standard sont livrés dans `assets/modeles_standard/`. Ils partagent
la même charte : bandeau d'en-tête (logo de l'émetteur à gauche, identité au
centre, logo et nom de la copropriété à droite), filet, titre, tableau de
références, pied de page « émetteur · RCCM · NCC · Page X / Y ».

| Fichier                                | Document                     | Branché                                                                 |
| -------------------------------------- | ---------------------------- | ----------------------------------------------------------------------- |
| `bail_habitation.docx`                 | Contrat de bail d'habitation | Type `LEASE_HABITATION` (par défaut, voir ci-dessous)                   |
| `bail_commercial.docx`                 | Contrat de bail commercial   | Type `LEASE_COMMERCIAL`                                                 |
| `recu_loyer.docx`                      | Reçu de loyer                | Type `RENT_RECEIPT`                                                     |
| `releve_locatif.docx`                  | Relevé de compte locatif     | Type `RENT_STATEMENT`                                                   |
| `compte_rendu_assemblee_generale.docx` | Compte rendu d'AG            | Oui : `buildMeetingMinutesDocx`, repli quand l'agence n'a pas de modèle |
| `avis_appel_charges.docx`              | Avis d'appel de charges      | Oui : `GET .../charges/:chargeId/avis.docx`                             |
| `quittance_charges.docx`               | Quittance de charges         | Oui : `GET .../quittances/:receiptId/fichier.docx`                      |
| `convocation_assemblee_generale.docx`  | Convocation à l'AG           | Oui : `GET .../assemblees/:meetingId/lots/:lotId/convocation.docx`      |

Syntaxe : `{{BALISE}}` (docxtemplater, délimiteurs `{{ }}`). Une section répétée
s'écrit `{{#LISTE}} … {{/LISTE}}` ; son contraire `{{^LISTE}} … {{/LISTE}}` ne
s'affiche que si la liste est vide. Dans un tableau, l'ouverture va dans la
première cellule de la ligne et la fermeture dans la dernière.

Régénération : `cd packages/api && npx ts-node scripts/build-standard-docx-templates.ts`
(contenu dans `src/lib/documents/docx-standard-content.ts`). La construction est
déterministe.

## Logos

| Balise                   | Signification                                                  | Source                                     |
| ------------------------ | -------------------------------------------------------------- | ------------------------------------------ |
| `{{LOGO_EMETTEUR}}`      | Logo de l'émetteur (mandant, sinon agence), inséré en image    | `resolveDocumentBranding().issuerLogo`     |
| `{{LOGO_COPROPRIETE}}`   | Logo de la copropriété, inséré en image                        | `resolveDocumentBranding().syndicate.logo` |
| `{{SIGNATURE_EMETTEUR}}` | Signature de l'émetteur, insérée en image (retirée sans image) | `resolveDocumentBranding().signature`      |
| `{{CACHET_EMETTEUR}}`    | Cachet de l'émetteur, inséré en image (retiré sans image)      | `resolveDocumentBranding().stamp`          |

Le marqueur est remplacé APRÈS le rendu par un dessin inline (hauteur max 2,5 cm,
largeur max 4 cm, proportions conservées) ; sans image il disparaît. Il peut être
posé dans l'en-tête, le pied ou le corps, y compris dans un modèle personnalisé
d'agence. Aucune dépendance image n'est utilisée (injection via `pizzip`).

## Balises communes (tous les modèles DOCX)

Fournies par `buildCommonDocumentContext` (`src/lib/documents/docx-branding.ts`).
Une valeur absente reste vide dans le document (jamais le nom de la balise).

| Balise                                 | Signification                                               | Source                                                                                                        | Exemple                                    |
| -------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `{{EMETTEUR_NOM}}`                     | Nom de l'émetteur (mandant de la copropriété, sinon agence) | `branding.issuer.name`                                                                                        | Cabinet Horizon                            |
| `{{EMETTEUR_RAISON_SOCIALE}}`          | Raison sociale (sinon le nom)                               | `branding.issuer.legalName`                                                                                   | Horizon Gestion SARL                       |
| `{{EMETTEUR_ADRESSE}}`                 | Adresse                                                     | `branding.issuer.address`                                                                                     | Cocody, Abidjan                            |
| `{{EMETTEUR_TELEPHONE}}`               | Téléphone                                                   | `branding.issuer.phone`                                                                                       | +225 27 00 00 00                           |
| `{{EMETTEUR_EMAIL}}`                   | E-mail                                                      | `branding.issuer.email`                                                                                       | contact@horizon.ci                         |
| `{{EMETTEUR_RCCM}}`                    | N° RCCM                                                     | `branding.issuer.rccm`                                                                                        | CI-ABJ-2020-B-1234                         |
| `{{EMETTEUR_NCC}}`                     | N° de compte contribuable                                   | `branding.issuer.taxId`                                                                                       | 2012345A                                   |
| `{{EMETTEUR_CONTACT}}`                 | « Tél. … · e-mail » (éléments présents seulement)           | Calculée                                                                                                      | Tél. +225 27 00 00 00 · contact@horizon.ci |
| `{{EMETTEUR_MENTIONS_LEGALES}}`        | « RCCM … · NCC … » (éléments présents seulement)            | Calculée                                                                                                      | RCCM CI-ABJ-2020-B-1234 · NCC 2012345A     |
| `{{EMETTEUR_PIED_DE_PAGE}}`            | Nom, RCCM et NCC pour le pied de page                       | Calculée                                                                                                      | Cabinet Horizon · RCCM CI-ABJ-2020-B-1234  |
| `{{COPROPRIETE_NOM}}`                  | Nom de la copropriété (vide hors syndic)                    | `branding.syndicate.name`                                                                                     | Résidence Les Flamboyants                  |
| `{{COPROPRIETE_ADRESSE}}`              | Adresse de la copropriété                                   | `branding.syndicate.address`                                                                                  | Riviera 3, Abidjan                         |
| `{{COPROPRIETE_IMMATRICULATION}}`      | N° d'immatriculation                                        | `branding.syndicate.registrationNo`                                                                           | IMM-2019-0042                              |
| `{{COPROPRIETE_REFERENCE_CADASTRALE}}` | Référence cadastrale                                        | `branding.syndicate.cadastralReference`                                                                       | TF 1234/CI                                 |
| `{{COPROPRIETE_REFERENCES}}`           | « Immatriculation … · Réf. cadastrale … »                   | Calculée                                                                                                      | Immatriculation IMM-2019-0042              |
| `{{DATE_EMISSION_DOCUMENT}}`           | Date d'émission du document                                 | Date du jour (JJ/MM/AAAA)                                                                                     | 30/09/2026                                 |
| `{{REFERENCE_DOCUMENT}}`               | Numéro ou référence du document                             | Bail : `BAIL_NUMERO` ; reçu : `RECU_NUMERO` (numéro définitif) ; relevé : `RELEVE_REFERENCE` ; AG : `AG-<id>` | BAIL-2026-0012                             |

Pour les documents locatifs, l'émetteur est l'agence (aucune copropriété) : les
balises `COPROPRIETE_*` sont vides et `{{LOGO_COPROPRIETE}}` disparaît. De même, `{{SIGNATURE_EMETTEUR}}` et `{{CACHET_EMETTEUR}}` disparaissent quand l'émetteur n'a ni signature ni cachet.

## Contrat de bail d'habitation (`bail_habitation.docx`)

Source : `buildLeaseHabitationContext` (`src/services/document-context-builder.ts`).

| Balise                      | Signification                     | Source                             | Exemple                      |
| --------------------------- | --------------------------------- | ---------------------------------- | ---------------------------- |
| `{{BAILLEUR_NOM}}`          | Nom ou raison sociale du bailleur | Propriétaire du bien, sinon agence | Moussa Traoré                |
| `{{BAILLEUR_ADRESSE}}`      | Adresse du bailleur               | Contact CRM / agence               | Cocody, Abidjan              |
| `{{BAILLEUR_TELEPHONE}}`    | Téléphone du bailleur             | Contact CRM / agence               | +225 07 00 00 00             |
| `{{BAILLEUR_EMAIL}}`        | E-mail du bailleur                | Utilisateur / contact              | bailleur@exemple.ci          |
| `{{LOCATAIRE_NOM}}`         | Nom et prénom du preneur          | Locataire principal du bail        | Awa Koné                     |
| `{{LOCATAIRE_ADRESSE}}`     | Adresse du preneur                | Contact CRM                        | Marcory, Abidjan             |
| `{{LOCATAIRE_TELEPHONE}}`   | Téléphone du preneur              | Contact CRM                        | +225 07 11 22 33             |
| `{{LOCATAIRE_EMAIL}}`       | E-mail du preneur                 | Utilisateur / contact              | awa@exemple.ci               |
| `{{LOCATAIRE_PIECE_ID}}`    | Pièce d'identité du preneur       | Contact CRM                        | CNI n° C0012345678           |
| `{{TYPE_BIEN}}`             | Type de bien                      | Bien du bail                       | Appartement                  |
| `{{ADRESSE_BIEN}}`          | Adresse complète du bien          | Bien du bail                       | 12 rue des Palmiers, Cocody  |
| `{{DESCRIPTION_BIEN}}`      | Description du bien               | Bien du bail                       | Villa 4 pièces               |
| `{{SUPERFICIE}}`            | Superficie (m²)                   | Bien du bail                       | 120                          |
| `{{EQUIPEMENTS}}`           | Équipements et annexes            | Bien du bail                       | Climatisation, parking       |
| `{{DUREE_BAIL}}`            | Durée du bail                     | Dates du bail                      | 12 mois                      |
| `{{DATE_DEBUT_BAIL}}`       | Date d'effet                      | Bail                               | 01/07/2026                   |
| `{{DATE_FIN_BAIL}}`         | Date de fin                       | Bail                               | 30/06/2027                   |
| `{{LOYER_MENSUEL}}`         | Loyer mensuel (sans devise)       | Bail                               | 120 000                      |
| `{{CHARGES_MENSUELLES}}`    | Charges mensuelles (sans devise)  | Bail                               | 15 000                       |
| `{{DEVISE}}`                | Devise                            | Bail                               | FCFA                         |
| `{{JOUR_ECHEANCE}}`         | Jour d'échéance du loyer          | Bail                               | 5                            |
| `{{DEPOT_GARANTIE}}`        | Dépôt de garantie (sans devise)   | Bail                               | 240 000                      |
| `{{DELAI_GRACE}}`           | Délai de grâce (jours)            | Bail                               | 5                            |
| `{{CLAUSE_PENALITE}}`       | Clause de pénalité de retard      | Bail                               | une pénalité de 2 % par mois |
| `{{PREAVIS_PRENEUR}}`       | Préavis du preneur                | Valeur par défaut                  | trois (3) mois               |
| `{{CLAUSES_PARTICULIERES}}` | Clauses particulières             | Notes du bail                      | —                            |
| `{{LIEU_SIGNATURE}}`        | Lieu de signature                 | Ville de l'agence                  | Abidjan                      |
| `{{DATE_SIGNATURE}}`        | Date de signature                 | Création du bail                   | 30/06/2026                   |

## Contrat de bail commercial (`bail_commercial.docx`)

Mêmes balises que le bail d'habitation, hors `LOCATAIRE_PIECE_ID`, plus :

| Balise                          | Signification                 | Source                        | Exemple                          |
| ------------------------------- | ----------------------------- | ----------------------------- | -------------------------------- |
| `{{BAILLEUR_FORME_JURIDIQUE}}`  | Forme juridique du bailleur   | Contact CRM                   | SARL                             |
| `{{BAILLEUR_REPRESENTANT}}`     | Représentant du bailleur      | Contact CRM                   | M. Diallo (Gérant)               |
| `{{LOCATAIRE_FORME_JURIDIQUE}}` | Forme juridique du preneur    | Contact CRM                   | SARL                             |
| `{{LOCATAIRE_RCCM}}`            | RCCM du preneur               | Contact CRM                   | CI-ABJ-2021-B-5678               |
| `{{LOCATAIRE_REPRESENTANT}}`    | Représentant du preneur       | Contact CRM                   | Mme Koné (Directrice)            |
| `{{ACTIVITE_COMMERCIALE}}`      | Activité exercée              | Secteur d'activité du contact | Restauration                     |
| `{{DETAIL_CHARGES}}`            | Détail des charges            | Bail                          | les charges de service convenues |
| `{{PAS_DE_PORTE}}`              | Droit d'entrée (pas-de-porte) | À compléter à la main         | —                                |

## Reçu de loyer (`recu_loyer.docx`)

Source : `buildRentReceiptContext`.

| Balise                    | Signification          | Source                        | Exemple             |
| ------------------------- | ---------------------- | ----------------------------- | ------------------- |
| `{{RECU_NUMERO}}`         | N° de reçu             | Numéro définitif de quittance | RCU-202606-0007     |
| `{{DATE_EMISSION}}`       | Date du reçu           | Date du jour                  | 08/06/2026          |
| `{{LIEU_EMISSION}}`       | Lieu d'émission        | Ville de l'agence             | Abidjan             |
| `{{LOCATAIRE_NOM}}`       | Locataire              | Paiement / bail               | Awa Koné            |
| `{{LOCATAIRE_TELEPHONE}}` | Téléphone du locataire | Contact                       | +225 07 11 22 33    |
| `{{BAILLEUR_NOM}}`        | Bailleur               | Propriétaire, sinon agence    | Moussa Traoré       |
| `{{BAILLEUR_TELEPHONE}}`  | Téléphone du bailleur  | Contact                       | +225 07 00 00 00    |
| `{{BAILLEUR_EMAIL}}`      | E-mail du bailleur     | Contact                       | bailleur@exemple.ci |
| `{{PERIODE_LOYER}}`       | Période couverte       | Échéances payées              | juin 2026           |
| `{{DEVISE}}`              | Devise                 | Paiement                      | FCFA                |
| `{{MONTANT_LOYER}}`       | Part loyer             | Ventilation du paiement       | 120 000             |
| `{{MONTANT_CHARGES}}`     | Part charges           | Ventilation du paiement       | 15 000              |
| `{{MONTANT_PENALITES}}`   | Part pénalités         | Ventilation du paiement       | 0                   |
| `{{MONTANT_TOTAL}}`       | Total payé             | Paiement                      | 135 000             |
| `{{TYPE_BIEN}}`           | Type de bien           | Bien du bail                  | Maison / Villa      |
| `{{ADRESSE_BIEN}}`        | Adresse du bien        | Bien du bail                  | 12 rue des Palmiers |
| `{{BAIL_REFERENCE}}`      | Référence du bail      | Bail                          | BAIL-2026-001       |
| `{{MODE_PAIEMENT}}`       | Mode de paiement       | Paiement                      | Virement bancaire   |
| `{{REFERENCE_PAIEMENT}}`  | Référence du paiement  | Paiement                      | TRX-889             |
| `{{DATE_PAIEMENT}}`       | Date du paiement       | Paiement                      | 08/06/2026          |

## Relevé de compte locatif (`releve_locatif.docx`)

Source : `buildRentStatementContext`. Balises du bailleur, du locataire, du bien
et du bail : voir le reçu de loyer (`BAILLEUR_*`, `LOCATAIRE_NOM`,
`LOCATAIRE_TELEPHONE`, `TYPE_BIEN`, `ADRESSE_BIEN`, `BAIL_REFERENCE`, `DEVISE`).

| Balise                 | Signification                 | Source                  | Exemple                  |
| ---------------------- | ----------------------------- | ----------------------- | ------------------------ |
| `{{RELEVE_REFERENCE}}` | Référence du relevé           | Bail + mois de début    | RLV-BAIL-2026-001-202604 |
| `{{PERIODE_DEBUT}}`    | Début de la période           | Paramètre de la demande | 01/04/2026               |
| `{{PERIODE_FIN}}`      | Fin de la période             | Paramètre de la demande | 30/06/2026               |
| `{{DATE_EDITION}}`     | Date d'édition                | Date du jour            | 01/07/2026               |
| `{{LIEU_EDITION}}`     | Lieu d'édition                | Ville de l'agence       | Abidjan                  |
| `{{SOLDE_INITIAL}}`    | Solde au début de la période  | Échéances antérieures   | 20 000 FCFA              |
| `{{TOTAL_LOYERS}}`     | Loyers facturés               | Échéances de la période | 360 000 FCFA             |
| `{{TOTAL_CHARGES}}`    | Charges facturées             | Échéances de la période | 45 000 FCFA              |
| `{{TOTAL_PENALITES}}`  | Pénalités                     | Échéances de la période | 0 FCFA                   |
| `{{TOTAL_PAIEMENTS}}`  | Paiements reçus               | Échéances de la période | 370 000 FCFA             |
| `{{SOLDE_FINAL}}`      | Solde en fin de période       | Calculé                 | 55 000 FCFA              |
| `{{OP_DATE_n}}`        | Date de l'opération n (1 à 3) | Échéances regroupées    | Échéance avril 2026      |
| `{{OP_LIBELLE_n}}`     | Libellé de l'opération n      | Idem                    | Loyer + charges          |
| `{{OP_DEBIT_n}}`       | Débit de l'opération n        | Idem                    | 135 000 FCFA             |
| `{{OP_CREDIT_n}}`      | Crédit de l'opération n       | Idem                    | 135 000 FCFA             |
| `{{OP_SOLDE_n}}`       | Solde après l'opération n     | Calculé                 | 20 000 FCFA              |
| `{{OBSERVATIONS}}`     | Observations                  | Calculées               | —                        |

## Compte rendu d'assemblée générale (`compte_rendu_assemblee_generale.docx`)

Source : `buildTemplateContext` (`src/lib/syndics/minutes-generator.ts`). Ordre de
résolution : modèle `compte-rendu-TEMPLATE.docx` de l'agence, sinon ce modèle
standard, sinon (échec) le texte brut de secours.

| Balise                                               | Signification                                 | Source                     | Exemple                             |
| ---------------------------------------------------- | --------------------------------------------- | -------------------------- | ----------------------------------- |
| `{{SYNDICATE_NAME}}`                                 | Nom de la copropriété                         | Copropriété de l'assemblée | Résidence Les Flamboyants           |
| `{{SYNDICATE_ADDRESS}}`                              | Adresse de la copropriété                     | Copropriété                | Riviera 3, Abidjan                  |
| `{{MEETING_TYPE}}`                                   | Type d'assemblée (libellé)                    | Assemblée                  | Ordinaire                           |
| `{{MEETING_DATE}}`                                   | Date                                          | Assemblée                  | 10/03/2026                          |
| `{{MEETING_START_TIME}}`                             | Heure de début                                | Assemblée                  | 09:00                               |
| `{{MEETING_END_TIME}}`                               | Heure de fin                                  | Assemblée                  | 11:30                               |
| `{{MEETING_LOCATION}}`                               | Lieu                                          | Assemblée                  | Salle polyvalente                   |
| `{{MEETING_QUORUM}}`                                 | Quorum                                        | Assemblée                  | 60%                                 |
| `{{#AGENDA_ITEMS}}` … `{{/AGENDA_ITEMS}}`            | Boucle des points d'ordre du jour             | Ordre du jour              |                                     |
| `{{AGENDA_INDEX}}`                                   | N° du point (dans la boucle)                  | Ordre du jour              | 1                                   |
| `{{AGENDA_TITLE}}`                                   | Titre du point                                | Ordre du jour              | Approbation des comptes             |
| `{{AGENDA_DISCUSSION}}`                              | Discussions du point                          | Ordre du jour              | 1. Comptes présentés                |
| `{{AGENDA_ITEMS_WITH_DISCUSSIONS}}`                  | Ordre du jour et discussions en un seul texte | Calculée                   |                                     |
| `{{#RESOLUTIONS}}` … `{{/RESOLUTIONS}}`              | Boucle des résolutions                        | Résolutions                |                                     |
| `{{RESOLUTION_INDEX}}`                               | N° de la résolution                           | Résolutions                | 1                                   |
| `{{RESOLUTION_TITLE}}`                               | Titre                                         | Résolutions                | Budget prévisionnel                 |
| `{{RESOLUTION_DESCRIPTION}}`                         | Description                                   | Résolutions                | —                                   |
| `{{RESOLUTION_MAJORITY_RULE}}`                       | Règle de majorité                             | Résolutions                | Article 24 - …                      |
| `{{RESOLUTION_VOTES_FOR}}` / `_AGAINST` / `_ABSTAIN` | Nombre de voix pour / contre / abstention     | Résolutions                | 5 / 0 / 1                           |
| `{{RESOLUTION_TANTIEMES}}`                           | Décompte en tantièmes (vide sans décompte)    | Résolutions                | Tantièmes : pour 750, contre 150, … |
| `{{RESOLUTION_RESULT}}`                              | Résultat                                      | Résolutions                | Approuvée                           |
| `{{RESOLUTIONS_WITH_RESULTS}}`                       | Résolutions et résultats en un seul texte     | Calculée                   |                                     |
| `{{#PROXIES}}` … `{{/PROXIES}}`                      | Boucle des pouvoirs (`{{^PROXIES}}` : aucun)  | Pouvoirs                   |                                     |
| `{{PROXY_GRANTOR}}`                                  | Mandant                                       | Pouvoirs                   | Awa Traoré                          |
| `{{PROXY_REPRESENTATIVE}}`                           | Mandataire                                    | Pouvoirs                   | Jean-Marc Kouadio                   |
| `{{PROXIES_LIST}}`                                   | Pouvoirs en un seul texte                     | Calculée                   |                                     |
| `{{FINAL_SUMMARY}}`                                  | Synthèse finale                               | Texte fixe                 |                                     |

Les balises communes (`EMETTEUR_*`, `COPROPRIETE_*`, `DATE_EMISSION_DOCUMENT`,
`REFERENCE_DOCUMENT`) s'y ajoutent ; `REFERENCE_DOCUMENT` vaut `AG-` suivi des 8
premiers caractères de l'identifiant de l'assemblée.

## Avis d'appel de charges (`avis_appel_charges.docx`) — branché

Route `GET /tenants/:tenantId/syndics/:syndicId/charges/:chargeId/avis.docx` (permission `SYNDIC_VIEW`, même limiteur que l'avis PDF). Contexte : `buildChargeCallContext` (`src/lib/syndics/word-documents.ts`), données de `loadChargeCallNoticeForTenant` (`charge-call-notice.ts`), les mêmes que l'avis PDF. Particularités : `{{DEVISE}}` vaut `FCFA` pour XOF/XAF ; `{{SOLDE_ANTERIEUR}}` porte, en négatif, l'avance imputée et les règlements déjà reçus sur cet appel (« appelé + solde = total à payer ») ; `{{TOTAL_A_PAYER}}` est le reste à payer du PDF ; `{{LIGNES}}` compte une ligne (l'appel, le PDF n'a pas de ventilation par poste) ; `{{REFERENCE_DOCUMENT}}` et `{{APPEL_REFERENCE}}` valent `APL-` + 8 premiers caractères de l'identifiant de l'appel ; `{{LIEU_EMISSION}}` est le dernier élément de l'adresse de l'émetteur.

| Balise                        | Signification                          | Source (prévue)               | Exemple                       |
| ----------------------------- | -------------------------------------- | ----------------------------- | ----------------------------- |
| `{{COPROPRIETAIRE_NOM}}`      | Nom du copropriétaire destinataire     | Propriétaire du lot (contact) | Awa Traoré                    |
| `{{COPROPRIETAIRE_ADRESSE}}`  | Adresse du copropriétaire              | Contact du lot                | Plateau, Abidjan              |
| `{{COPROPRIETAIRE_EMAIL}}`    | E-mail du copropriétaire               | Contact du lot                | awa@exemple.ci                |
| `{{LOT_NUMERO}}`              | N° du lot                              | `ChargeCall.lot.lotNumber`    | A12                           |
| `{{LOT_TYPE}}`                | Type de lot                            | `lotTypeLabel(lot.lotType)`   | Appartement                   |
| `{{LOT_TANTIEMES}}`           | Tantièmes du lot                       | Lot                           | 85                            |
| `{{LOT_TANTIEMES_TOTAL}}`     | Total des tantièmes de la copropriété  | Copropriété                   | 1000                          |
| `{{PERIODE}}`                 | Période appelée                        | `ChargeCall.period`           | 3e trimestre 2026             |
| `{{#LIGNES}}` … `{{/LIGNES}}` | Boucle des lignes du tableau de détail | Postes de charges de l'appel  |                               |
| `{{LIGNE_LIBELLE}}`           | Poste de charge (dans la boucle)       | Poste de l'appel              | Eau commune                   |
| `{{LIGNE_BASE}}`              | Base de répartition du poste           | Clé de répartition            | 85/1000 tantièmes             |
| `{{LIGNE_MONTANT}}`           | Montant du poste                       | Allocation                    | 12 500                        |
| `{{DEVISE}}`                  | Devise                                 | `ChargeCall.currency`         | FCFA                          |
| `{{MONTANT_APPELE}}`          | Montant appelé                         | `ChargeCall.amount`           | 45 000                        |
| `{{MONTANT_APPELE_LETTRES}}`  | Montant appelé en lettres              | `number-to-french-words.ts`   | quarante-cinq mille           |
| `{{SOLDE_ANTERIEUR}}`         | Solde antérieur du compte              | Compte du copropriétaire      | 0                             |
| `{{TOTAL_A_PAYER}}`           | Total à payer                          | Calculé                       | 45 000                        |
| `{{ECHEANCE}}`                | Date d'échéance                        | `ChargeCall.dueDate`          | 15/10/2026                    |
| `{{MODALITES_PAIEMENT}}`      | Modes de règlement acceptés            | `SyndicPaymentMethod` actifs  | Virement : CI000 … ; Wave : … |
| `{{LIEU_EMISSION}}`           | Lieu d'émission                        | Ville de l'émetteur           | Abidjan                       |

## Quittance de charges (`quittance_charges.docx`) — branché

Route `GET /tenants/:tenantId/syndics/:syndicId/quittances/:receiptId/fichier.docx` (permission `SYNDIC_VIEW`). Contexte : `buildReceiptContext`, TOUT depuis le snapshot figé (`charge-receipt-snapshot.ts`), identité et logos par `brandingForSnapshot` ; jamais de relecture du lot ou du contact vivants. Le snapshot ne porte ni les tantièmes ni l'e-mail : `{{LOT_TANTIEMES}}` et `{{LOT_TANTIEMES_TOTAL}}` valent `—`, `{{COPROPRIETAIRE_EMAIL}}` reste vide. Un reçu de paiement (type `RECEIPT`) utilise le même modèle : période(s) et montant appelé viennent des affectations du snapshot, `{{RESTE_DU}}` de `outstandingAfter`.

| Balise                                                                             | Signification                         | Source (prévue)                | Exemple                        |
| ---------------------------------------------------------------------------------- | ------------------------------------- | ------------------------------ | ------------------------------ |
| `{{COPROPRIETAIRE_NOM}}`, `{{COPROPRIETAIRE_ADRESSE}}`, `{{COPROPRIETAIRE_EMAIL}}` | Copropriétaire                        | Voir l'avis d'appel de charges | Awa Traoré                     |
| `{{LOT_NUMERO}}`, `{{LOT_TYPE}}`, `{{LOT_TANTIEMES}}`, `{{LOT_TANTIEMES_TOTAL}}`   | Lot                                   | Voir l'avis d'appel de charges | A12                            |
| `{{REFERENCE_DOCUMENT}}`                                                           | N° de quittance                       | `charge-receipt-numbering.ts`  | QCH-2026-0042                  |
| `{{APPEL_REFERENCE}}`                                                              | Référence de l'appel de charges soldé | Appel de charges               | APL-2026-T3                    |
| `{{PERIODE}}`                                                                      | Période payée                         | Appel de charges               | 3e trimestre 2026              |
| `{{DATE_PAIEMENT}}`                                                                | Date du paiement                      | Paiement                       | 12/10/2026                     |
| `{{DEVISE}}`                                                                       | Devise                                | Appel de charges               | FCFA                           |
| `{{MONTANT_APPELE}}`                                                               | Montant appelé                        | Appel de charges               | 45 000                         |
| `{{MONTANT_PAYE}}`                                                                 | Montant payé                          | Paiement                       | 45 000                         |
| `{{MONTANT_PAYE_LETTRES}}`                                                         | Montant payé en lettres               | `number-to-french-words.ts`    | quarante-cinq mille francs CFA |
| `{{RESTE_DU}}`                                                                     | Reste dû                              | Calculé                        | 0                              |
| `{{MODE_PAIEMENT}}`                                                                | Mode de paiement                      | Paiement                       | Virement bancaire              |
| `{{REFERENCE_PAIEMENT}}`                                                           | Référence du paiement                 | Paiement                       | TRX-889                        |
| `{{LIEU_EMISSION}}`                                                                | Lieu d'émission                       | Ville de l'émetteur            | Abidjan                        |

## Convocation à l'assemblée générale (`convocation_assemblee_generale.docx`) — branché

Route `GET /tenants/:tenantId/syndics/:syndicId/assemblees/:meetingId/lots/:lotId/convocation.docx` (permission `SYNDIC_VIEW`), paramètre optionnel `?dateLimitePouvoir=AAAA-MM-JJ`. Contexte : `buildConvocationContext`. Destinataire : propriétaires actuels du lot (indivision : noms joints par une virgule), à défaut le propriétaire saisi sur le lot. `{{ORDRE_DU_JOUR}}` : points de l'ordre du jour, sinon résolutions proposées (titre + description). `{{MENTION_QUORUM}}` : vide si l'assemblée n'a pas de quorum. `{{DATE_LIMITE_POUVOIR}}` : la date passée en paramètre, sinon le jour de l'assemblée.

| Balise                                                                             | Signification                          | Source (prévue)                | Exemple                 |
| ---------------------------------------------------------------------------------- | -------------------------------------- | ------------------------------ | ----------------------- |
| `{{COPROPRIETAIRE_NOM}}`, `{{COPROPRIETAIRE_ADRESSE}}`, `{{COPROPRIETAIRE_EMAIL}}` | Destinataire                           | Voir l'avis d'appel de charges | Awa Traoré              |
| `{{LOT_NUMERO}}`, `{{LOT_TYPE}}`, `{{LOT_TANTIEMES}}`, `{{LOT_TANTIEMES_TOTAL}}`   | Lot du destinataire                    | Voir l'avis d'appel de charges | A12                     |
| `{{ASSEMBLEE_TYPE}}`                                                               | Type d'assemblée                       | `formatMeetingType`            | ordinaire               |
| `{{ASSEMBLEE_DATE}}`                                                               | Date de la réunion                     | Assemblée                      | 10/03/2027              |
| `{{ASSEMBLEE_HEURE}}`                                                              | Heure                                  | Assemblée                      | 09:00                   |
| `{{ASSEMBLEE_LIEU}}`                                                               | Lieu                                   | Assemblée                      | Salle polyvalente       |
| `{{#ORDRE_DU_JOUR}}` … `{{/ORDRE_DU_JOUR}}`                                        | Boucle des points                      | Ordre du jour                  |                         |
| `{{POINT_NUMERO}}`                                                                 | N° du point                            | Ordre du jour                  | 1                       |
| `{{POINT_TITRE}}`                                                                  | Titre du point                         | Ordre du jour                  | Approbation des comptes |
| `{{POINT_DESCRIPTION}}`                                                            | Description du point                   | Ordre du jour                  | Examen du bilan 2026    |
| `{{DATE_LIMITE_POUVOIR}}`                                                          | Date limite de remise des pouvoirs     | À fixer par le syndic          | 05/03/2027              |
| `{{MENTION_QUORUM}}`                                                               | Mention sur le quorum / 2e convocation | À fixer par le syndic          | À défaut de quorum, …   |
| `{{LIEU_EMISSION}}`                                                                | Lieu d'émission                        | Ville de l'émetteur            | Abidjan                 |

## Brancher les modèles locatifs

Les quatre modèles locatifs d'origine (`assets/modeles_documents/*.docx`) restent
en place : ils servent encore au seed et aux tests de contexte. Les modèles
standard ont les mêmes balises ; pour qu'ils deviennent le défaut des agences
sans modèle personnalisé, le seed `prisma/seeds/document-templates-seed.ts` doit
lire `assets/modeles_standard/<fichier>` à la place du fichier d'origine (voir
`standardTemplateForDocType`), et l'empreinte des anciens fichiers rejoint
`PREVIOUS_SHIPPED_HASHES` (`src/services/document-template-refresh.ts`) pour que
`decideTemplateRefresh` les remplace sans toucher un modèle personnalisé. Aucune
migration Prisma n'est nécessaire.

## Modèles de fin de bail, de sortie et de contentieux (spec 053)

Source : `packages/api/src/lib/lease-endings/documents/doc-type-registry.ts` (identifiant
et visibilité dans les portails), `packages/api/src/lib/documents/lease-ending-content/meta.ts`
(libellé, fichier, article, relecture) et les contextes de
`packages/api/src/lib/lease-endings/documents/contexts/` (`renewal.ts`, `notices.ts`,
`exit.ts`, `litigation.ts`). Le contexte commun vient de `context.ts` et
`context-helpers.ts`, complété par `generate.ts`. Les vingt types du registre ont chacun
un constructeur de contexte : aucun n'en est dépourvu.

Le registre ne porte pas de destinataire, seulement la visibilité dans les portails. La
colonne « Destinataire » reprend donc la spec 053, partie G ; les deux types hors de cette
liste reprennent la visibilité du registre.

Règles de rendu, communes à tous les modèles de fin de bail :

- Une valeur vide est remplacée par un tiret cadratin (U+2014) : le moteur n'affiche jamais
  de balise brute. Les balises `EMETTEUR_*`, `COPROPRIETE_*`, `LOGO_*`, `SIGNATURE_EMETTEUR`,
  `CACHET_EMETTEUR`, `DATE_EMISSION_DOCUMENT` et `REFERENCE_DOCUMENT` ne sont pas concernées.
- `REFERENCE_DOCUMENT` reçoit le numéro attribué à la génération, qui remplace la valeur
  de repli (le numéro du bail).
- Quatre balises sont critiques pour le moteur (`AGENCE_NOM`, `LOCATAIRE_NOM`, `BAIL_NUMERO`,
  `BAIL_LOYER_MENSUEL`) ; elles sont présentes dans tout contexte.
- Une section `{{#LISTE}} … {{/LISTE}}` se répète par élément, et `{{^LISTE}} … {{/LISTE}}`
  ne s'affiche que si la liste est vide. Les balises d'une boucle ne valent qu'à l'intérieur.
- Facultative : « Oui » quand la donnée n'est pas toujours consignée au dossier. La balise
  prend alors le tiret cadratin ou le texte de repli indiqué.

Les modèles n° 5, 6, 14, 15, 16 et 17 sont des aides à la rédaction : ils portent la mention
« Modèle à faire relire par un juriste avant diffusion » et doivent être relus par un juriste
avant toute diffusion.

### Types de documents

| N° (spec G) | Identifiant (`DocumentType`)    | Libellé                                                                     | Modèle (fichier)                         | Destinataire                        | Contexte d'origine                              |
| ----------- | ------------------------------- | --------------------------------------------------------------------------- | ---------------------------------------- | ----------------------------------- | ----------------------------------------------- |
| 1           | `LEASE_END_NOTICE`              | Avis d'échéance du bail                                                     | `avis_echeance_bail.docx`                | Locataire                           | Bail                                            |
| 2           | `OWNER_END_INSTRUCTION_REQUEST` | Information du propriétaire sur l'échéance du bail et demande d'instruction | `demande_instruction_proprietaire.docx`  | Propriétaire                        | Bail                                            |
| 3           | `RENEWAL_PROPOSAL`              | Proposition de renouvellement du bail                                       | `proposition_renouvellement.docx`        | Locataire                           | Bail                                            |
| 4           | `RENEWAL_ADDENDUM`              | Avenant de renouvellement du bail                                           | `avenant_renouvellement.docx`            | Les deux parties                    | Bail (événement de renouvellement)              |
| 5           | `LANDLORD_REPOSSESSION_NOTICE`  | Congé du bailleur pour reprise                                              | `conge_bailleur_reprise.docx`            | Locataire                           | Congé                                           |
| 6           | `NON_RENEWAL_NOTICE`            | Notification de non-renouvellement motivée                                  | `notification_non_renouvellement.docx`   | Locataire                           | Congé                                           |
| 7           | `TENANT_NOTICE_ACKNOWLEDGMENT`  | Accusé de réception du préavis du locataire                                 | `accuse_reception_preavis.docx`          | Locataire                           | Congé                                           |
| 8           | `RENEWAL_REQUEST_RESPONSE`      | Réponse à la demande de renouvellement                                      | `reponse_demande_renouvellement.docx`    | Preneur                             | Congé (demande de renouvellement ou sa réponse) |
| 9           | `EXIT_INSPECTION_CONVOCATION`   | Convocation à l'état des lieux de sortie                                    | `convocation_etat_des_lieux_sortie.docx` | Locataire                           | Sortie                                          |
| 10          | `KEYS_HANDOVER_REPORT`          | Procès-verbal de remise des clés                                            | `proces_verbal_remise_cles.docx`         | Les deux parties                    | Sortie                                          |
| 11          | `EXIT_FINAL_STATEMENT`          | Décompte de sortie                                                          | `decompte_sortie.docx`                   | Locataire et propriétaire           | Sortie                                          |
| 12          | `DEPOSIT_REFUND_LETTER`         | Lettre de restitution du dépôt de garantie                                  | `lettre_restitution_depot.docx`          | Locataire                           | Sortie                                          |
| 13          | `LEASE_END_CERTIFICATE`         | Attestation de fin de bail                                                  | `attestation_fin_bail.docx`              | Locataire                           | Sortie                                          |
| 14          | `PAYMENT_FORMAL_NOTICE`         | Mise en demeure de payer                                                    | `mise_en_demeure_payer.docx`             | Locataire                           | Contentieux (dossier)                           |
| 15          | `TERMINATION_REQUEST_LETTER`    | Lettre de demande de résiliation                                            | `lettre_demande_resiliation.docx`        | Locataire                           | Contentieux (dossier), ou congé                 |
| 16          | `PAYMENT_PLAN_AGREEMENT`        | Protocole d'accord et échéancier de règlement                               | `protocole_accord_echeancier.docx`       | Locataire                           | Contentieux (échéancier du dossier)             |
| 17          | `VACATE_COMMITMENT`             | Engagement de libérer les lieux                                             | `engagement_liberer_lieux.docx`          | Locataire                           | Sortie, ou contentieux                          |
| 18          | `LEGAL_TRANSMITTAL_SLIP`        | Bordereau de transmission au commissaire de justice ou à l'avocat           | `bordereau_transmission_juridique.docx`  | Intervenant (commissaire ou avocat) | Contentieux (dossier)                           |
| Fiche       | `LEGAL_CASE_FOLLOWUP_SHEET`     | Fiche de suivi du dossier contentieux                                       | `fiche_suivi_contentieux.docx`           | Propriétaire                        | Contentieux (dossier)                           |
| Hors spec G | `LEASE_AMENDMENT`               | Avenant enregistré                                                          | `avenant_enregistre.docx`                | Les deux parties (registre)         | Bail (événement de modification)                |

Les variables ci-dessous sont regroupées par famille de contexte. La colonne « Types »
renvoie aux numéros de ce tableau.

### Variables communes à tous les types

Fournies par le contexte du bail (`buildLeaseHabitationContext`, ou `buildLeaseCommercialContext`
pour un bail professionnel) et par `context.ts`. Les balises `EMETTEUR_*` et `COPROPRIETE_*`
sont décrites dans « Balises communes ».

| Balise                       | Signification                         | Source et format                                  | Exemple                     | Facultative |
| ---------------------------- | ------------------------------------- | ------------------------------------------------- | --------------------------- | ----------- |
| `{{AGENCE_NOM}}`             | Nom de l'agence                       | Agence                                            | Cabinet Horizon             | Non         |
| `{{AGENCE_ADRESSE}}`         | Adresse de l'agence                   | Agence                                            | Cocody, Abidjan             | Oui         |
| `{{AGENCE_TELEPHONE}}`       | Téléphone de l'agence                 | Agence                                            | +225 27 00 00 00            | Oui         |
| `{{AGENCE_EMAIL}}`           | E-mail de l'agence                    | Agence                                            | contact@horizon.ci          | Oui         |
| `{{LOCATAIRE_NOM}}`          | Nom du locataire principal            | Bail (`primary_renter_client_id`)                 | Awa Koné                    | Non         |
| `{{LOCATAIRE_ADRESSE}}`      | Adresse du locataire                  | Contact du locataire                              | Marcory, Abidjan            | Oui         |
| `{{LOCATAIRE_TELEPHONE}}`    | Téléphone du locataire                | Contact du locataire                              | +225 07 11 22 33            | Oui         |
| `{{LOCATAIRE_EMAIL}}`        | E-mail du locataire                   | Contact du locataire                              | awa@exemple.ci              | Oui         |
| `{{BAILLEUR_NOM}}`           | Bailleur (propriétaire, sinon agence) | Propriétaire du bail                              | Moussa Traoré               | Non         |
| `{{BAILLEUR_ADRESSE}}`       | Adresse du bailleur                   | Contact du bailleur                               | Cocody, Abidjan             | Oui         |
| `{{ADRESSE_BIEN}}`           | Adresse du bien loué                  | Bien du bail                                      | 12 rue des Palmiers, Cocody | Non         |
| `{{TYPE_BIEN}}`              | Type de bien                          | Bien du bail                                      | Appartement                 | Oui         |
| `{{BAIL_NUMERO}}`            | Numéro du bail                        | Bail (`lease_number`)                             | BAIL-2026-0012              | Non         |
| `{{BAIL_TYPE_LIBELLE}}`      | Type de bail en toutes lettres        | `context.ts` : habitation, professionnel ou autre | bail à usage d'habitation   | Non         |
| `{{BAIL_DATE_DEBUT}}`        | Date d'effet du bail                  | Bail, JJ/MM/AAAA                                  | 01/07/2026                  | Non         |
| `{{BAIL_DATE_FIN}}`          | Date de fin du bail                   | Bail, JJ/MM/AAAA (vide sans terme)                | 30/06/2027                  | Oui         |
| `{{DUREE_BAIL}}`             | Durée du bail                         | Dates du bail                                     | 12 mois                     | Oui         |
| `{{BAIL_LOYER_MENSUEL}}`     | Loyer mensuel avec devise             | Bail, montant et devise                           | 120 000 FCFA                | Non         |
| `{{LOYER_MENSUEL}}`          | Loyer mensuel sans devise             | Bail                                              | 120 000                     | Non         |
| `{{BAIL_CHARGES}}`           | Charges mensuelles avec devise        | Bail                                              | 15 000 FCFA                 | Oui         |
| `{{BAIL_DEPOT_GARANTIE}}`    | Dépôt de garantie avec devise         | Bail                                              | 240 000 FCFA                | Oui         |
| `{{DEVISE}}`                 | Devise                                | Bail, libellé lisible (XOF, XAF, CFA : FCFA)      | FCFA                        | Non         |
| `{{JOUR_ECHEANCE}}`          | Jour d'échéance du loyer              | Bail                                              | 5                           | Oui         |
| `{{BAIL_PREAVIS_BAILLEUR}}`  | Préavis du bailleur                   | Bail, ou réglage d'agence                         | 3 mois                      | Non         |
| `{{BAIL_PREAVIS_LOCATAIRE}}` | Préavis du locataire                  | Bail, ou réglage d'agence                         | 3 mois                      | Non         |
| `{{LIEU_SIGNATURE}}`         | Lieu de signature                     | Ville de l'agence                                 | Abidjan                     | Oui         |
| `{{DATE_EMISSION_DOCUMENT}}` | Date d'émission                       | Date de la génération, JJ/MM/AAAA                 | 15/12/2026                  | Non         |
| `{{REFERENCE_DOCUMENT}}`     | Numéro du document                    | Numéro attribué à la génération                   | (numéro attribué)           | Non         |

Non utilisées par les vingt corps standard (disponibles pour un modèle personnalisé) :
`AGENCE_ADRESSE`, `TYPE_BIEN`, `BAIL_DATE_DEBUT`, `LOYER_MENSUEL`, `DEVISE`, `JOUR_ECHEANCE`
et `BAIL_PREAVIS_LOCATAIRE`.

### Avis, instruction, proposition et avenants (types 1, 2, 3, 4 et avenant enregistré)

Constructeur : `buildRenewalContext`.

| Balise                              | Signification                                               | Source et format                                                                                       | Exemple                                                                                          | Facultative | Types                 |
| ----------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ | ----------- | --------------------- |
| `{{ECHEANCE_TERME_TEXTE}}`          | Phrase sur le terme du bail                                 | Date de fin du bail, ou durée indéterminée                                                             | arrive à échéance le 30/06/2027.                                                                 | Non         | 1, 2                  |
| `{{ECHEANCE_DELAI_TEXTE}}`          | Jours restant avant le terme                                | Calcul à la date du jour                                                                               | Il reste 45 jours avant ce terme.                                                                | Non         | 1, 2                  |
| `{{ECHEANCE_REGIME_TEXTE}}`         | Ce que prévoit le bail (reconduction)                       | Mode de reconduction et type de bail (habitation ou professionnel)                                     | Votre bail prévoit sa reconduction tacite...                                                     | Non         | 1                     |
| `{{ECHEANCE_PREAVIS_TEXTE}}`        | Préavis et date limite de notification                      | Préavis du bailleur et du locataire, date limite du préavis locataire                                  | Le préavis est de 3 mois pour le bailleur et de 3 mois pour le locataire. ...                    | Non         | 1                     |
| `{{INSTRUCTION_ENREGISTREE_TEXTE}}` | Instruction déjà enregistrée, ou constat qu'il n'y en a pas | Instruction du propriétaire (renouveler, reprendre, laisser l'agence décider) et sa remarque           | Aucune instruction de votre part n'est enregistrée à ce jour.                                    | Non         | 2                     |
| `{{DATE_LIMITE_REPONSE_TEXTE}}`     | Date limite de réponse du propriétaire                      | Terme moins le préavis du bailleur, ou formule « dès que possible »                                    | Nous vous remercions de nous répondre au plus tard le 30/12/2026...                              | Non         | 2                     |
| `{{PROPOSITION_LOYER}}`             | Loyer proposé                                               | Loyer saisi, sinon loyer actuel du bail, avec devise                                                   | 135 000 FCFA                                                                                     | Non         | 3                     |
| `{{PROPOSITION_LOYER_ORIGINE}}`     | Origine du loyer proposé                                    | Libellé : loyer proposé par le bailleur, identique au loyer actuel, ou repris du bail                  | Loyer proposé par le bailleur                                                                    | Non         | 3                     |
| `{{PROPOSITION_DUREE}}`             | Durée proposée                                              | Durée saisie, sinon durée de reconduction du bail                                                      | 24 mois                                                                                          | Non         | 3                     |
| `{{PROPOSITION_DUREE_ORIGINE}}`     | Origine de la durée                                         | Durée proposée par le bailleur, reprise du bail, ou non précisée                                       | Durée proposée par le bailleur                                                                   | Non         | 3                     |
| `{{PROPOSITION_PERIODE_TEXTE}}`     | Phrase sur la période                                       | Durée et date de début (lendemain du terme), ou date convenue                                          | pour une durée de 24 mois à compter du 01/07/2027...                                             | Non         | 3                     |
| `{{PROPOSITION_CADRE_TEXTE}}`       | Cadre légal de la proposition                               | Article 439 du CCH (habitation) ou article 123 de l'AUDCG (professionnel, avec la règle des trois ans) | Conformément à l'article 439 du Code de la construction...                                       | Non         | 3                     |
| `{{PROPOSITION_REPONSE_TEXTE}}`     | Modalités de réponse                                        | Réponse avant le terme si celui-ci n'est pas dépassé                                                   | Nous vous remercions de nous faire connaître votre réponse par écrit avant l'échéance du bail... | Non         | 3                     |
| `{{AVENANT_DATE_EFFET}}`            | Date d'effet de l'événement                                 | Date d'effet de l'événement de bail, JJ/MM/AAAA                                                        | 01/07/2027                                                                                       | Non         | 4, avenant enregistré |
| `{{AVENANT_OBJET}}`                 | Objet de l'avenant                                          | Résumé saisi sur l'événement, sinon formule par défaut                                                 | Renouvellement du bail.                                                                          | Oui         | 4, avenant enregistré |
| `{{AVENANT_DUREE_TEXTE}}`           | Phrase sur la durée du renouvellement                       | Date de début et date de fin de l'événement                                                            | Les parties conviennent de renouveler le bail à compter du 01/07/2027, jusqu'au 30/06/2029.      | Non         | 4                     |
| `{{AVENANT_LOYER_TEXTE}}`           | Phrase sur le loyer mensuel                                 | Ancien et nouveau loyer de l'événement                                                                 | Le loyer mensuel est porté de 120 000 FCFA à 126 000 FCFA.                                       | Non         | 4                     |
| `{{AVENANT_CHARGES_TEXTE}}`         | Phrase sur les charges                                      | Anciennes et nouvelles charges de l'événement                                                          | Le montant des charges est maintenu à 15 000 FCFA.                                               | Non         | 4                     |
| `{{AVENANT_EFFETS_TEXTE}}`          | Effets de l'avenant sur le loyer, les charges et la durée   | Phrases sur les montants et la date de fin, ou mention d'absence d'effet                               | Cet avenant ne modifie ni le loyer, ni les charges, ni la durée du bail.                         | Non         | avenant enregistré    |

### Congés et réponses (types 5, 6, 7, 8 et 15)

Constructeur : `buildNoticesContext`. Les sources sont un congé (`LeaseNotice`) ou, pour la
lettre de résiliation, un dossier contentieux. Les variables `RES_*` ne valent que pour le type 15.

| Balise                        | Signification                                    | Source et format                                                                  | Exemple                                                                               | Facultative | Types |
| ----------------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ----------- | ----- |
| `{{CONGE_MOTIF_PHRASE}}`      | Motif de la reprise, avec les précisions saisies | Phrase fixe, complétée par le détail du congé                                     | Le bailleur reprend le logement pour l'occuper...                                     | Non         | 5     |
| `{{CONGE_BENEFICIAIRE}}`      | Bénéficiaire de la reprise                       | Nom du bénéficiaire du congé                                                      | Adjoua Kouamé                                                                         | Oui         | 5     |
| `{{CONGE_LIEN}}`              | Lien du bénéficiaire avec le bailleur            | Lien saisi sur le congé                                                           | fils                                                                                  | Oui         | 5     |
| `{{CONGE_DATE_EFFET}}`        | Date de reprise                                  | Date d'effet retenue, sinon demandée, JJ/MM/AAAA                                  | 30/06/2027                                                                            | Oui         | 5     |
| `{{CONGE_DATE_NOTIFICATION}}` | Date de notification                             | Date d'envoi, sinon de réception, JJ/MM/AAAA                                      | 15/12/2026                                                                            | Oui         | 5     |
| `{{CONGE_MODE_PHRASE}}`       | Mode de notification                             | Libellé du mode de remise                                                         | Le présent congé vous est notifié par acte de commissaire de justice.                 | Non         | 5     |
| `{{CONGE_FORME_PRECISION}}`   | Conformité de la forme (article 442)             | Texte selon le mode de remise                                                     | Cette forme est conforme à l'article 442...                                           | Non         | 5     |
| `{{CONGE_OCCUPATION_DELAI}}`  | Délai d'occupation par le bénéficiaire           | Trois mois après la reprise, avec la date limite si elle est saisie               | dans les trois mois de la reprise, soit au plus tard le 30/09/2027                    | Non         | 5     |
| `{{CONGE_DECHARGE}}`          | Décharge ou date de réception                    | Décharge pour une remise en main propre, sinon date de réception                  | Date de réception consignée au dossier : 16/12/2026.                                  | Non         | 5     |
| `{{NR_MOTIF}}`                | Motif du refus de renouvellement                 | Libellé selon le régime (article 439, ou articles 126 et 127 AUDCG)               | reprise du logement par le bailleur pour lui-même...                                  | Non         | 6     |
| `{{NR_PRECISIONS}}`           | Précisions sur le motif                          | Détail du congé, sinon phrase d'absence                                           | Précisions : ...                                                                      | Non         | 6     |
| `{{NR_FONDEMENT}}`            | Fondement juridique du motif                     | Texte selon le motif et le régime                                                 | Ce motif figure parmi les cas où l'article 439 permet...                              | Non         | 6     |
| `{{NR_DATE_EFFET}}`           | Date d'effet du non-renouvellement               | Date d'effet retenue, sinon demandée, JJ/MM/AAAA                                  | 30/06/2027                                                                            | Oui         | 6     |
| `{{NR_DATE_NOTIFICATION}}`    | Date de notification                             | Date d'envoi, sinon de réception, JJ/MM/AAAA                                      | 15/12/2026                                                                            | Oui         | 6     |
| `{{NR_MODE_PHRASE}}`          | Mode de notification                             | Libellé du mode de remise                                                         | La présente notification vous est faite par lettre recommandée...                     | Non         | 6     |
| `{{NR_RECEPTION}}`            | Décharge ou date de réception                    | Décharge, date de réception consignée, ou renvoi à l'accusé de réception          | Date de réception consignée au dossier : 16/12/2026.                                  | Non         | 6     |
| `{{AR_DATE_RECEPTION}}`       | Date de réception du préavis                     | Date de réception, sinon d'envoi, JJ/MM/AAAA                                      | 10/12/2026                                                                            | Oui         | 7     |
| `{{AR_DATE_DEPART}}`          | Date de départ retenue                           | Date d'effet retenue, sinon demandée, JJ/MM/AAAA                                  | 10/03/2027                                                                            | Oui         | 7     |
| `{{AR_PREAVIS}}`              | Durée du préavis du locataire                    | Réglage du bail ou de l'agence                                                    | 3 mois                                                                                | Non         | 7     |
| `{{AR_MOTIF}}`                | Motif du départ indiqué par le locataire         | Détail du congé, sinon phrase d'absence                                           | Motif indiqué : mutation professionnelle.                                             | Non         | 7     |
| `{{AR_FIN_PREAVIS}}`          | Fin du préavis calculée depuis la réception      | Réception plus la durée du préavis, avec le respect de la date de départ          | Calculé à compter de la réception, le préavis de 3 mois s'achève le 10/03/2027.       | Non         | 7     |
| `{{AR_RESTITUTION}}`          | Rappel sur la restitution du dépôt               | Article 416 du CCH (habitation), ou stipulations du bail (professionnel)          | Il est restitué dans le mois qui suit la remise des clés...                           | Non         | 7     |
| `{{RR_DEMANDE_PHRASE}}`       | Rappel de la demande de renouvellement           | Date de réception de la demande, sinon phrase générique                           | Par votre demande reçue le 01/12/2026, vous avez sollicité le renouvellement du bail. | Non         | 8     |
| `{{RR_DECISION}}`             | Décision du bailleur                             | Acceptation, acceptation à de nouvelles conditions, ou refus                      | Le bailleur accepte le renouvellement du bail aux conditions actuelles.               | Non         | 8     |
| `{{RR_PRECISIONS}}`           | Précisions sur la décision                       | Conditions proposées, motif du refus, ou précisions saisies                       | Conditions proposées : un loyer mensuel de 126 000 FCFA.                              | Non         | 8     |
| `{{RR_DATE_REPONSE}}`         | Date de la réponse                               | Date d'envoi, sinon de notification, JJ/MM/AAAA                                   | 10/12/2026                                                                            | Oui         | 8     |
| `{{RR_RAPPEL_LEGAL}}`         | Rappel légal                                     | Article 124 AUDCG (professionnel) ou article 439 CCH (habitation)                 | Pour un bail d'habitation, le renouvellement résulte de la reconduction tacite...     | Non         | 8     |
| `{{RR_MODE_PHRASE}}`          | Mode de notification de la réponse               | Libellé du mode de remise                                                         | La présente réponse vous est notifiée par courriel...                                 | Non         | 8     |
| `{{RES_REGIME}}`              | Régime du bail                                   | Habitation (CCH), ou professionnel (mise en demeure préalable, article 133 AUDCG) | Le bail est un bail à usage d'habitation...                                           | Non         | 15    |
| `{{RES_MOTIF}}`               | Motif de la demande de résiliation               | Libellé du motif du congé, ou de la cause du dossier                              | loyers impayés                                                                        | Non         | 15    |
| `{{RES_DETAIL}}`              | Faits à l'origine de la demande                  | Précisions du congé, ou renvoi au dossier contentieux                             | Les faits sont ceux consignés au dossier contentieux n° ...                           | Non         | 15    |
| `{{RES_MODE_PHRASE}}`         | Modes de notification                            | Mode retenu, et rappel des modes admis par l'article 443                          | La présente lettre vous est notifiée par lettre recommandée...                        | Non         | 15    |
| `{{RES_DELAI_CONTESTATION}}`  | Délai de contestation de trente jours            | Article 444, avec la date limite si le congé la donne                             | Vous disposez de trente jours calendaires à compter de la réception...                | Non         | 15    |
| `{{RES_DECHARGE}}`            | Décharge ou date de réception                    | Décharge, date de réception consignée, ou renvoi à l'accusé de réception          | Date de réception consignée au dossier : 16/12/2026.                                  | Non         | 15    |
| `{{RES_SOMMES_INTRO}}`        | Introduction du décompte des sommes              | Phrase selon la présence d'un décompte                                            | Le détail des sommes dues à la date de la présente lettre est le suivant :            | Non         | 15    |
| `{{RES_LIGNES}}`              | Boucle des lignes de sommes dues                 | Échéances non soldées et frais de procédure (vide sans décompte)                  | (voir les sous-balises)                                                               | Oui         | 15    |
| `{{RES_LIGNE_LIBELLE}}`       | Libellé de la ligne (dans la boucle)             | Libellé de l'échéance, ou « Frais de procédure : ... »                            | Loyer et charges de septembre 2026                                                    | Non         | 15    |
| `{{RES_LIGNE_ECHEANCE}}`      | Échéance de la ligne (dans la boucle)            | JJ/MM/AAAA, ou « frais engagés » pour un frais                                    | 01/09/2026                                                                            | Non         | 15    |
| `{{RES_LIGNE_MONTANT}}`       | Restant dû de la ligne (dans la boucle)          | Montant avec devise                                                               | 150 000 FCFA                                                                          | Non         | 15    |
| `{{RES_TOTAL_PHRASE}}`        | Total dû à ce jour, ou absence de décompte       | Total de la créance avec devise                                                   | Total dû à ce jour : 150 000 FCFA.                                                    | Non         | 15    |

### Sortie (types 9, 10, 11, 12 et 13)

Constructeur : `buildExitContext`. Source : le dossier de sortie. Les montants du décompte
sont ceux de la copie figée et arrêtée, jamais un recalcul. Le décompte doit être arrêté,
sinon la génération est refusée (409).

| Balise                            | Signification                                   | Source et format                                                                   | Exemple                                                                       | Facultative | Types      |
| --------------------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ----------- | ---------- |
| `{{RDV_DATE_HEURE}}`              | Date et heure du rendez-vous                    | Date saisie, JJ/MM/AAAA à HHhMM                                                    | 12/01/2027 à 09h30                                                            | Non         | 9          |
| `{{RDV_LIEU}}`                    | Lieu du rendez-vous                             | Lieu saisi, sinon adresse du bien                                                  | 12 rue des Palmiers, Cocody                                                   | Non         | 9          |
| `{{RDV_DOCUMENTS}}`               | Pièces à apporter                               | Liste saisie, sinon les clés et les pièces utiles                                  | Les clés du bien et toute pièce utile à l'état des lieux                      | Non         | 9          |
| `{{DEPART_PREVU}}`                | Date de départ prévue                           | Date prévue au dossier, JJ/MM/AAAA, ou « non communiqué »                          | 31/01/2027                                                                    | Oui         | 9, 10      |
| `{{CLES_DATE_HEURE}}`             | Date et heure de remise des clés                | Date de remise, JJ/MM/AAAA à HHhMM                                                 | 31/01/2027 à 10h00                                                            | Non         | 10         |
| `{{CLES_NOMBRE}}`                 | Nombre de clés                                  | Nombre saisi, ou « non renseigné »                                                 | 3                                                                             | Oui         | 10         |
| `{{COMPTEUR_ELECTRICITE}}`        | Relevé du compteur d'électricité                | Relevé saisi, ou « non relevé »                                                    | 00482                                                                         | Oui         | 10         |
| `{{COMPTEUR_EAU}}`                | Relevé du compteur d'eau                        | Relevé saisi, ou « non relevé »                                                    | 00127                                                                         | Oui         | 10         |
| `{{COMPTEUR_GAZ}}`                | Relevé du compteur de gaz                       | Relevé saisi, ou « non relevé »                                                    | non relevé                                                                    | Oui         | 10         |
| `{{LOCATAIRE_NOUVELLE_ADRESSE}}`  | Nouvelle adresse du locataire                   | Adresse saisie, ou « non communiquée »                                             | Plateau, Abidjan                                                              | Oui         | 10         |
| `{{DEPOT_DELAI_PHRASE}}`          | Délai de restitution du dépôt                   | Date limite de restitution, ou délai d'un mois après la remise des clés            | Le dépôt de garantie sera restitué au plus tard le 28/02/2027...              | Non         | 10, 12     |
| `{{DECOMPTE_DEPOT}}`              | Dépôt de garantie détenu                        | Montant figé du décompte, avec devise                                              | 240 000 FCFA                                                                  | Non         | 11, 12, 13 |
| `{{DECOMPTE_ARRIERES}}`           | Arriérés                                        | Montant figé du décompte, avec devise                                              | 0 FCFA                                                                        | Non         | 11, 12, 13 |
| `{{DECOMPTE_RETENUES_TOTAL}}`     | Total des retenues                              | Montant figé du décompte, avec devise                                              | 35 000 FCFA                                                                   | Non         | 11, 12, 13 |
| `{{DECOMPTE_SOLDE}}`              | Solde, en valeur absolue                        | Solde arrondi, avec devise                                                         | 205 000 FCFA                                                                  | Non         | 11, 12, 13 |
| `{{DECOMPTE_SOLDE_LIBELLE}}`      | Nature du solde                                 | « Solde à restituer au locataire », « Solde dû par le locataire » ou « Solde nul » | Solde à restituer au locataire                                                | Non         | 11, 12, 13 |
| `{{DECOMPTE_SOLDE_PHRASE}}`       | Phrase sur le solde                             | Phrase selon le signe du solde                                                     | Le solde de 205 000 FCFA est à restituer au locataire.                        | Non         | 11, 12, 13 |
| `{{DECOMPTE_DATE}}`               | Date d'arrêté du décompte                       | JJ/MM/AAAA                                                                         | 31/01/2027                                                                    | Non         | 11, 12, 13 |
| `{{#RETENUES}}` … `{{/RETENUES}}` | Boucle des retenues (vide : `{{^RETENUES}}`)    | Retenues du décompte figé                                                          | (voir les sous-balises)                                                       | Oui         | 11, 12, 13 |
| `{{RETENUE_LIBELLE}}`             | Libellé de la retenue (dans la boucle)          | Libellé saisi                                                                      | Remise en peinture                                                            | Non         | 11, 12, 13 |
| `{{RETENUE_ORIGINE}}`             | Origine de la retenue (dans la boucle)          | « État des lieux de sortie », « Saisie manuelle », ou origine brute                | État des lieux de sortie                                                      | Non         | 11, 12, 13 |
| `{{RETENUE_MONTANT}}`             | Montant de la retenue (dans la boucle)          | Montant avec devise                                                                | 35 000 FCFA                                                                   | Non         | 11, 12, 13 |
| `{{RESTITUTION_PHRASE}}`          | Somme à restituer, ou reste dû par le locataire | Phrase selon le signe du solde                                                     | Le montant à vous restituer s'élève à 205 000 FCFA, somme du décompte arrêté. | Non         | 12         |
| `{{ATTESTATION_SOLDE_PHRASE}}`    | Solde figé de l'attestation                     | Solde nul, ou solde restitué après la restitution du dépôt                         | Le décompte de sortie, arrêté, présente un solde nul.                         | Non         | 13         |
| `{{OCCUPATION_PHRASE}}`           | Période d'occupation                            | Du début du bail à la remise des clés, ou au départ prévu                          | du 01/07/2026 au 31/01/2027                                                   | Non         | 13         |

### Contentieux (types 14, 16, 17, 18 et fiche de suivi)

Constructeur : `buildLitigationContext`. Aucun montant n'est inventé : la créance vient du
calcul juridique du dossier (`loadDocumentClaim`), l'échéancier et les frais du dossier.

| Balise                                  | Signification                                                         | Source et format                                                                                                                                                                 | Exemple                                                       | Facultative | Types         |
| --------------------------------------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ----------- | ------------- |
| `{{DOSSIER_REFERENCE}}`                 | Référence du dossier contentieux                                      | Référence attribuée à l'ouverture du dossier                                                                                                                                     | (référence du dossier)                                        | Non         | 14, 18, fiche |
| `{{DOSSIER_MOTIF}}`                     | Motif du dossier                                                      | Loyers impayés, Maintien dans les lieux après la fin du bail, Manquement aux obligations du bail, Abandon des lieux                                                              | Loyers impayés                                                | Non         | 18, fiche     |
| `{{DETTE_LIGNES}}`                      | Boucle des échéances impayées et des frais à récupérer                | Échéances échues non soldées, puis frais de procédure non récupérés                                                                                                              | (voir les sous-balises)                                       | Oui         | 14, 18, fiche |
| `{{DETTE_LIBELLE}}`                     | Libellé de la ligne de dette (dans la boucle)                         | « Loyer et charges de septembre 2026 », « Indemnité d'occupation de ... », ou frais                                                                                              | Loyer et charges de septembre 2026                            | Non         | 14, 18, fiche |
| `{{DETTE_ECHEANCE}}`                    | Échéance de la ligne (dans la boucle)                                 | JJ/MM/AAAA, ou « Frais de procédure »                                                                                                                                            | 01/09/2026                                                    | Non         | 14, 18, fiche |
| `{{DETTE_MONTANT}}`                     | Restant dû de la ligne (dans la boucle)                               | Montant avec devise                                                                                                                                                              | 150 000 FCFA                                                  | Non         | 14, 18, fiche |
| `{{DETTE_TOTAL}}`                       | Total de la créance                                                   | Montant avec devise                                                                                                                                                              | 450 000 FCFA                                                  | Non         | 14, 18, fiche |
| `{{DELAI_JOURS}}`                       | Délai de paiement en jours (disponible, absent du corps standard)     | Saisi (1 à 365), sinon un mois pour un bail professionnel, ou réglage d'agence                                                                                                   | 30                                                            | Non         | 14            |
| `{{DELAI_TEXTE}}`                       | Délai de paiement avec unité                                          | Nombre de jours, au singulier ou au pluriel                                                                                                                                      | 30 jours                                                      | Non         | 14            |
| `{{DATE_LIMITE_PAIEMENT}}`              | Date limite de paiement                                               | Date du jour plus le délai, JJ/MM/AAAA                                                                                                                                           | 14/01/2027                                                    | Non         | 14            |
| `{{MENTIONS_REGIME}}`                   | Boucle des mentions du régime                                         | Une mention en habitation, trois en professionnel                                                                                                                                | (voir la sous-balise)                                         | Non         | 14            |
| `{{MENTION_REGIME_TEXTE}}`              | Texte de la mention (dans la boucle)                                  | Mention fixe selon le régime                                                                                                                                                     | La présente mise en demeure rappelle formellement...          | Non         | 14            |
| `{{PLAN_DETTE_RECONNUE}}`               | Dette reconnue par le protocole                                       | Montant total de l'échéancier, avec devise                                                                                                                                       | 450 000 FCFA                                                  | Non         | 16            |
| `{{PLAN_DATE_DEBUT}}`                   | Date de début de l'échéancier                                         | JJ/MM/AAAA                                                                                                                                                                       | 15/01/2027                                                    | Non         | 16            |
| `{{PLAN_TOLERANCE}}`                    | Tolérance de paiement                                                 | Jours de grâce de l'échéancier, ou « aucun jour »                                                                                                                                | 5 jours                                                       | Non         | 16            |
| `{{PLAN_NOMBRE_ECHEANCES}}`             | Nombre d'échéances                                                    | Nombre de lignes de l'échéancier                                                                                                                                                 | 6                                                             | Non         | 16            |
| `{{PLAN_CADRE}}`                        | Cadre de l'accord                                                     | « dans le cadre du dossier contentieux ... » ou « à titre amiable »                                                                                                              | dans le cadre du dossier contentieux DOS-...                  | Non         | 16            |
| `{{PLAN_LIGNES}}`                       | Boucle des échéances de l'accord (au moins une ligne)                 | Échéancier, par ordre de rang                                                                                                                                                    | (voir les sous-balises)                                       | Non         | 16            |
| `{{ECHEANCE_NUMERO}}`                   | Rang de l'échéance (dans la boucle)                                   | Rang dans l'échéancier                                                                                                                                                           | 1                                                             | Non         | 16            |
| `{{ECHEANCE_DATE}}`                     | Date de l'échéance (dans la boucle)                                   | JJ/MM/AAAA                                                                                                                                                                       | 15/01/2027                                                    | Non         | 16            |
| `{{ECHEANCE_MONTANT}}`                  | Montant de l'échéance (dans la boucle)                                | Montant avec devise                                                                                                                                                              | 75 000 FCFA                                                   | Non         | 16            |
| `{{DEPART_DATE}}`                       | Date de départ engagée                                                | Date saisie (AAAA-MM-JJ), affichée JJ/MM/AAAA                                                                                                                                    | 31/01/2027                                                    | Non         | 17            |
| `{{ENGAGEMENT_CADRE}}`                  | Cadre de l'engagement                                                 | « dans le cadre de la sortie du bail » ou « dans le cadre du dossier contentieux ... »                                                                                           | dans le cadre de la sortie du bail                            | Non         | 17            |
| `{{DEPOT_PHRASE}}`                      | Dépôt de garantie détenu à ce jour                                    | Versé moins restitué moins retenu, jamais négatif                                                                                                                                | Le dépôt de garantie détenu à ce jour s'élève à 240 000 FCFA. | Non         | 17            |
| `{{DESTINATAIRE_TYPE}}`                 | Type du destinataire                                                  | Commissaire de justice, Avocat ou Intervenant                                                                                                                                    | Commissaire de justice                                        | Non         | 18            |
| `{{DESTINATAIRE_NOM}}`                  | Nom du destinataire                                                   | Intervenant choisi, sinon commissaire ou avocat du dossier                                                                                                                       | Étude Kouassi                                                 | Non         | 18            |
| `{{DESTINATAIRE_CONTACT}}`              | Personne de contact                                                   | Contact de l'intervenant                                                                                                                                                         | Me Kouassi                                                    | Oui         | 18            |
| `{{DESTINATAIRE_ADRESSE}}`              | Adresse du destinataire                                               | Adresse de l'intervenant                                                                                                                                                         | Plateau, Abidjan                                              | Oui         | 18            |
| `{{DESTINATAIRE_TELEPHONE}}`            | Téléphone du destinataire                                             | Téléphone de l'intervenant                                                                                                                                                       | +225 27 00 00 01                                              | Oui         | 18            |
| `{{DESTINATAIRE_EMAIL}}`                | E-mail du destinataire                                                | E-mail de l'intervenant                                                                                                                                                          | etude@exemple.ci                                              | Oui         | 18            |
| `{{PIECES_NOMBRE}}`                     | Nombre de pièces jointes                                              | Nombre de pièces choisies                                                                                                                                                        | 3                                                             | Non         | 18            |
| `{{#PIECES}}` … `{{/PIECES}}`           | Boucle des pièces jointes, dans l'ordre choisi (vide : `{{^PIECES}}`) | Pièces du dossier de l'agence et du bail                                                                                                                                         | (voir les sous-balises)                                       | Oui         | 18            |
| `{{PIECE_NUMERO}}`                      | Rang de la pièce (dans la boucle)                                     | Rang dans le bordereau                                                                                                                                                           | 1                                                             | Non         | 18            |
| `{{PIECE_TITRE}}`                       | Titre de la pièce (dans la boucle)                                    | Titre saisi sur la pièce                                                                                                                                                         | Mise en demeure signifiée                                     | Oui         | 18            |
| `{{PIECE_CATEGORIE}}`                   | Catégorie de la pièce (dans la boucle)                                | Acte signifié, Décision de justice, Accusé de réception, Preuve de remise, Courrier reçu, Photographie, Accord du propriétaire, Justificatif de frais, Copie signée, Autre pièce | Acte signifié                                                 | Non         | 18            |
| `{{PIECE_DATE}}`                        | Date du document (dans la boucle)                                     | JJ/MM/AAAA                                                                                                                                                                       | 05/12/2026                                                    | Non         | 18            |
| `{{DOSSIER_STATUT}}`                    | Statut du dossier                                                     | Dossier ouvert ou dossier clos                                                                                                                                                   | Dossier ouvert                                                | Non         | fiche         |
| `{{DOSSIER_ETAPE}}`                     | Étape en cours                                                        | Libellé de l'étape du référentiel de la version du dossier, ou « Aucune étape en cours »                                                                                         | Mise en demeure envoyée                                       | Non         | fiche         |
| `{{DOSSIER_PHASE}}`                     | Phase du dossier                                                      | Phase amiable, préalable, judiciaire, exécution ou clôture                                                                                                                       | Phase préalable                                               | Non         | fiche         |
| `{{DOSSIER_PROCHAINE_DATE}}`            | Prochaine échéance du dossier                                         | JJ/MM/AAAA                                                                                                                                                                       | 14/01/2027                                                    | Oui         | fiche         |
| `{{DOSSIER_OUVERTURE}}`                 | Date d'ouverture du dossier                                           | JJ/MM/AAAA                                                                                                                                                                       | 01/12/2026                                                    | Non         | fiche         |
| `{{DOSSIER_JURIDICTION}}`               | Juridiction saisie                                                    | Tribunal saisi, si renseigné                                                                                                                                                     | Tribunal de première instance d'Abidjan                       | Oui         | fiche         |
| `{{DOSSIER_NUMERO_ROLE}}`               | Numéro au rôle                                                        | Numéro d'enregistrement de l'affaire, si renseigné                                                                                                                               | 2026/0123                                                     | Oui         | fiche         |
| `{{#AUDIENCES}}` … `{{/AUDIENCES}}`     | Boucle des audiences à venir (résultat en attente)                    | Audiences du dossier, de la plus proche à la plus lointaine                                                                                                                      | (voir les sous-balises)                                       | Oui         | fiche         |
| `{{AUDIENCE_DATE}}`                     | Date et heure de l'audience (dans la boucle)                          | JJ/MM/AAAA à HHhMM                                                                                                                                                               | 20/02/2027 à 09h00                                            | Non         | fiche         |
| `{{AUDIENCE_LIEU}}`                     | Juridiction et chambre (dans la boucle)                               | Tribunal et chambre, si renseignés                                                                                                                                               | Tribunal de première instance, chambre civile                 | Oui         | fiche         |
| `{{AUDIENCE_OBJET}}`                    | Objet de l'audience (dans la boucle)                                  | Objet saisi                                                                                                                                                                      | Audience de référé                                            | Oui         | fiche         |
| `{{#FRAIS}}` … `{{/FRAIS}}`             | Boucle des frais engagés, du plus ancien au plus récent               | Frais du dossier, récupérables ou non                                                                                                                                            | (voir les sous-balises)                                       | Oui         | fiche         |
| `{{FRAIS_DATE}}`                        | Date du frais (dans la boucle)                                        | JJ/MM/AAAA                                                                                                                                                                       | 10/12/2026                                                    | Non         | fiche         |
| `{{FRAIS_LIBELLE}}`                     | Libellé du frais (dans la boucle)                                     | Libellé saisi                                                                                                                                                                    | Signification de la mise en demeure                           | Oui         | fiche         |
| `{{FRAIS_NATURE}}`                      | Nature du frais (dans la boucle)                                      | Frais du commissaire de justice, Honoraires d'avocat, Frais de justice, Frais de garde-meuble ou Autres frais                                                                    | Frais du commissaire de justice                               | Non         | fiche         |
| `{{FRAIS_MONTANT}}`                     | Montant du frais (dans la boucle)                                     | Montant avec devise                                                                                                                                                              | 85 000 FCFA                                                   | Non         | fiche         |
| `{{FRAIS_AVANCE_PAR}}`                  | Personne ayant avancé le frais (dans la boucle)                       | L'agence ou le propriétaire, sinon tiret cadratin                                                                                                                                | L'agence                                                      | Oui         | fiche         |
| `{{FRAIS_TOTAL}}`                       | Total des frais engagés                                               | Somme de tous les frais du dossier, avec devise                                                                                                                                  | 85 000 FCFA                                                   | Non         | fiche         |
| `{{#VENTILATION}}` … `{{/VENTILATION}}` | Boucle de la ventilation de la créance (postes non nuls)              | Loyers, charges, pénalités, indemnités d'occupation, frais à récupérer                                                                                                           | (voir les sous-balises)                                       | Oui         | fiche         |
| `{{VENTILATION_LIBELLE}}`               | Poste de la ventilation (dans la boucle)                              | Loyers, Charges, Pénalités, Indemnités d'occupation, Frais de procédure à récupérer                                                                                              | Loyers                                                        | Non         | fiche         |
| `{{VENTILATION_MONTANT}}`               | Montant du poste (dans la boucle)                                     | Montant avec devise                                                                                                                                                              | 300 000 FCFA                                                  | Non         | fiche         |
| `{{INTERVENANT_COMMISSAIRE}}`           | Commissaire de justice désigné                                        | Étude, contact, téléphone et e-mail, ou « Non désigné »                                                                                                                          | Étude Kouassi, Me Kouassi, tél. ...                           | Oui         | fiche         |
| `{{INTERVENANT_AVOCAT}}`                | Avocat désigné                                                        | Étude, contact, téléphone et e-mail, ou « Non désigné »                                                                                                                          | Non désigné                                                   | Oui         | fiche         |

Les variables `DOSSIER_REFERENCE`, `DETTE_*` et `DOSSIER_MOTIF` figurent aussi pour le type 18 ;
celles du type 17 sont données par le dossier de sortie ou le dossier contentieux.
