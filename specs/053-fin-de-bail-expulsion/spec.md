# Spec 053 — Fin de bail, congés, sortie du locataire et expulsion (« déguerpissement »)

Date : 2026-12-14
Statut : Réalisée, en attente de validation (périmètre complet validé le 2026-12-14 ; hypothèses
H21 à H36 à valider)

## But

Donner au gestionnaire une vue fiable des baux qui prennent fin, lui dire quoi faire et avant
quelle date, puis l'accompagner jusqu'au bout : reconduction, congé, sortie du locataire,
restitution du dépôt, et, quand le locataire ne paie plus ou ne part pas, procédure d'expulsion
menée par un commissaire de justice (l'ancien huissier). Chaque étape produit ses documents et
laisse un dossier complet, archivé et exportable.

Exemple : le 1er mars, le gestionnaire ouvre « Fins de bail », choisit « 90 prochains jours » et
voit 14 baux. Onze seront reconduits tacitement. Trois ne le sont pas : pour l'un, la date
limite pour notifier le congé tombe dans 6 jours, et l'écran le dit en rouge.

## Constat : ce que fait l'application aujourd'hui

Inventaire du code de `main` au 2026-12-14 (`6b83d513`).

| Sujet                | Ce qui existe                                                                        | Ce qui manque ou ne marche pas                                                                                                                               |
| -------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Données du bail      | Dates de début et de fin, statut (Brouillon, Actif, Suspendu, Terminé, Annulé)       | Aucun type de bail, aucune durée, aucune notion de reconduction ni de préavis                                                                                |
| Liste des baux       | Filtres par statut, locataire, bien, recherche                                       | Aucun filtre ni tri par date de fin, aucune colonne « jours restants », aucune vue des fins de bail                                                          |
| Échéance dépassée    | Rien ne se passe                                                                     | Le bail reste « Actif », plus aucun loyer n'est généré, et il **sort de toutes les alertes** : il disparaît des radars au moment où il faudrait s'en occuper |
| Alertes              | Un e-mail ou WhatsApp au propriétaire 30 jours avant la fin ; un bloc de l'assistant | Rien pour le gestionnaire ; texte du message écrit comme s'il parlait au locataire                                                                           |
| Vie du bail          | Révision, renouvellement, avenant, résiliation, solde de tout compte estimé          | Une résiliation à date future ne passe jamais le bail en « Terminé » ; un bail terminé à la main n'a ni événement, ni solde de tout compte                   |
| Sortie               | État des lieux de sortie, mouvements de dépôt                                        | Aucun parcours de sortie ; le solde de tout compte n'est relié à aucun mouvement de dépôt (PR bkourouma/immotopia#278 ouverte sur ce point)                  |
| Impayés              | Pénalités, relances de niveau 1 à 3 envoyées à la main                               | Aucune mise en demeure, aucun dossier contentieux, aucun intervenant juridique, aucun suivi de procédure                                                     |
| Modèles de documents | Bail d'habitation, bail commercial, reçu, relevé                                     | Aucun courrier de fin de bail ni de contentieux ; l'avenant enregistré ne produit aucun document                                                             |
| Pièces et archivage  | Documents générés par l'application, rattachés au bail                               | Impossible de déposer une pièce reçue (acte, décision de justice) ; pas de dossier clos, pas d'archive, pas d'export du dossier                              |

## Cadre légal retenu

Résumé de [research.md](research.md), qui donne les articles, les sources et le niveau de
confiance de chaque règle. **Ce cadre doit être relu par un commissaire de justice ou un avocat
ivoirien avant la mise en service.**

- **Bail d'habitation** (Code de la construction et de l'habitat, loi n° 2019-576) :
  - la reconduction tacite est la règle légale, au profit du locataire de bonne foi (art. 439) ;
  - le bailleur ne peut refuser que pour reprendre le logement (lui-même ou un proche), pour un
    manquement du locataire ou pour un motif grave et légitime ; la vente n'en est pas un ;
  - congé du bailleur : 3 mois avant, par commissaire de justice ou remise contre décharge ;
  - préavis du locataire : 3 mois, par écrit ;
  - dépôt de garantie restitué dans le mois qui suit la remise des clés.
- **Expulsion** (loi n° 2025-221 du 28 mars 2025, à confirmer) : lettre de demande de
  résiliation, juge des référés, commandement d'avoir à libérer les locaux signifié par
  commissaire de justice avec 8 jours au moins, délai de grâce de 3 mois au plus, procès-verbal
  d'expulsion, biens laissés gardés 2 mois.
- **Bail professionnel** (Acte uniforme OHADA, art. 101 à 134) :
  - le preneur demande le renouvellement au plus tard 3 mois avant l'expiration, sinon il perd
    son droit ; le bailleur répond au plus tard 1 mois avant, sinon il est réputé d'accord ;
  - bail à durée indéterminée : congé de 6 mois ;
  - résiliation : mise en demeure préalable d'un mois, à peine de nullité ;
  - maintien dans les lieux après l'expiration : indemnité d'occupation égale au loyer.

Conséquence pour la demande d'origine : « non tacitement reconductible » n'a pas le même sens
selon le bail. En habitation, la loi reconduit le bail même si le contrat dit le contraire : ce
qui compte, c'est de notifier un congé motivé à temps. En professionnel, c'est au preneur de
demander le renouvellement. Le tableau des fins de bail doit donc montrer, pour chaque bail,
**l'action attendue et sa date limite**, pas seulement une étiquette.

## Vocabulaire

- **Terme** : date de fin prévue au bail.
- **Reconduction** : poursuite du bail après son terme. Trois modes dans l'application :
  **Tacite**, **Sur accord exprès**, **Non renouvelable**. Tant qu'un bail n'est pas qualifié :
  **À préciser**.
- **Congé** : notification par laquelle le bailleur met fin au bail. **Préavis** : la même
  démarche venant du locataire, et le délai qui la précède.
- **Date limite de congé** : dernier jour pour notifier sans que le bail soit reconduit
  (terme moins le délai de préavis).
- **Bail échu** : terme dépassé, aucune décision enregistrée.
- **Maintien dans les lieux** : le bail a pris fin, la remise des clés n'est pas constatée.
- **Dossier de sortie** : parcours de départ du locataire, de l'annonce à la clôture.
- **Dossier contentieux** : suivi d'un impayé ou d'un maintien dans les lieux, de l'amiable à
  l'expulsion.
- **Commissaire de justice** : nom actuel de l'huissier de justice. À l'écran :
  « Commissaire de justice (huissier) ».
- **Expulsion** : terme des textes. « **Déguerpissement** » est le mot d'usage ; l'écran l'admet
  comme sous-titre et comme mot de recherche, les documents emploient « expulsion ».

## Décisions proposées

- **Rien ne s'arrête en silence.** Aucun bail ne passe à « Terminé » ni ne libère un bien sans
  qu'un fait soit enregistré : congé, préavis, résiliation, remise des clés, décision de justice.
- **Rien n'est inventé à la migration.** Les baux existants reçoivent un type déduit du bien et
  une reconduction « À préciser ».
- **Les délais légaux sont des valeurs par défaut, par type de bail.** L'agence peut les
  allonger. Une valeur sous le minimum légal déclenche un avertissement qui cite l'article, sans
  bloquer la saisie d'un contrat ancien.
- **L'application ne rédige pas les actes du commissaire de justice** (assignation,
  commandement, procès-verbal). Elle prépare le dossier à lui transmettre, calcule les dates,
  suit les étapes et archive les actes reçus.
- **L'application n'encourage aucune voie de fait.** Aucune étape ne propose de couper l'eau,
  l'électricité ou de changer une serrure avant le procès-verbal ; l'écran du dossier rappelle
  qu'une expulsion suppose une décision de justice exécutée par un commissaire de justice.
- **Le référentiel de procédure est une donnée versionnée**, pas du code éparpillé : étapes,
  délais et références d'articles par type de bail, avec la date du texte. Une réforme se
  traduit par une nouvelle version, les dossiers ouverts gardent la leur.

### Hypothèses métier

Réponses de l'utilisateur du 2026-12-14. H5 et H13 n'ont pas été posées : la réponse la plus prudente est
appliquée et reste à valider.

| Id  | Question                                                                                          | Réponse proposée                                                                                                                                                                                                                                                                                                 | Statut                                                     |
| --- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| H1  | Un bail à reconduction tacite arrive à son terme sans congé : que fait le système ?               | Il le reconduit seul pour la même durée, au même loyer, crée l'événement « Reconduction tacite », génère les échéances et prévient le gestionnaire. Un réglage d'agence peut le désactiver.                                                                                                                      | Validé le 2026-12-14                                       |
| H2  | Quelle reconduction pour les baux déjà saisis ?                                                   | « À préciser ». Un écran permet de les qualifier en masse. Les nouveaux baux sont préremplis : Tacite en habitation, Sur accord exprès en professionnel.                                                                                                                                                         | Validé le 2026-12-14                                       |
| H3  | Un bail non tacitement reconductible dépasse son terme sans décision                              | Il reste « Actif », marqué « Échu, à régulariser », en tête du tableau, avec alertes répétées. Aucun loyer nouveau n'est généré. Il n'est jamais clos d'office.                                                                                                                                                  | Validé le 2026-12-14                                       |
| H4  | La date d'effet d'un congé, d'un préavis ou d'une résiliation est atteinte                        | Le bail passe à « Terminé » ce jour-là. Le bien ne redevient « Disponible » qu'à la remise des clés ; d'ici là, le bail est marqué « Maintien dans les lieux ».                                                                                                                                                  | Validé le 2026-12-14                                       |
| H5  | Délais sous le minimum légal                                                                      | Avertissement qui cite l'article, sans blocage.                                                                                                                                                                                                                                                                  | Validé le 2026-12-14                                       |
| H6  | Mot employé à l'écran                                                                             | Menu « Contentieux et expulsions », sous-titre « déguerpissement » ; « Commissaire de justice (huissier) ».                                                                                                                                                                                                      | Validé le 2026-12-14                                       |
| H7  | Qui décide d'ouvrir une procédure ?                                                               | Le gestionnaire ouvre le dossier ; pour un bien sous mandat, le passage à la phase judiciaire demande l'accord du propriétaire, enregistré avec sa pièce.                                                                                                                                                        | Validé le 2026-12-14                                       |
| H8  | Frais de procédure (commissaire de justice, avocat, greffe, garde des biens)                      | Suivis par dossier, avec qui les a avancés et s'ils sont à récupérer sur le locataire. Aucune écriture comptable automatique en première version.                                                                                                                                                                | Validé le 2026-12-14                                       |
| H9  | Locataire qui reste après la fin du bail : que facture-t-on ?                                     | Une **indemnité d'occupation**, du montant du dernier loyer, libellée comme telle sur les avis et les reçus, et seulement quand le gestionnaire l'active sur le bail.                                                                                                                                            | Validé le 2026-12-14                                       |
| H10 | Durée de conservation d'un dossier de bail clos                                                   | 10 ans après la clôture, réglable par agence. Aucune suppression automatique : le dossier est seulement signalé « conservation échue ».                                                                                                                                                                          | Validé le 2026-12-14                                       |
| H11 | Dans quels packs, et pour quels profils ?                                                         | Tous les packs qui ont la gestion locative, sans option payante. Contentieux : Administrateur et Gestionnaire, plus un droit attribuable aux profils personnalisés ; Comptable en lecture.                                                                                                                       | Validé le 2026-12-14                                       |
| H12 | Qui reçoit les alertes de fin de bail ?                                                           | Les gestionnaires (notification interne et récapitulatif hebdomadaire par e-mail), le propriétaire et **le locataire**, qui reçoit automatiquement un avis d'échéance par e-mail ou WhatsApp, dans le respect de ses consentements. Le texte dépend de la situation : reconduction prévue, ou démarche attendue. | Décidé le 2026-12-14 (réponse modifiée : locataire inclus) |
| H13 | Paliers d'alerte                                                                                  | 120, 90, 60, 30 et 7 jours avant le terme, le jour même, puis chaque semaine tant que le bail est échu. Alerte propre 15 jours avant la date limite de congé. Réglable par agence.                                                                                                                               | Validé le 2026-12-14                                       |
| H14 | Portails propriétaire et locataire                                                                | Propriétaire : suivi de ses fins de bail et de ses dossiers, instruction en ligne (renouveler, reprendre, laisser l'agence décider). Locataire : dépôt du préavis en ligne. Compris dans ce chantier.                                                                                                            | Décidé le 2026-12-14 (périmètre complet)                   |
| H15 | Qui peut modifier les réglages de fin de bail (reconduction automatique, paliers, conservation) ? | Les profils qui ont le droit de clôturer et d'archiver un bail ; la réouverture d'un bail clos reste à l'administrateur.                                                                                                                                                                                         | Validé le 2026-12-14                                       |
| H16 | Baux déjà terminés avant cette version                                                            | Leurs clés sont réputées rendues à la date de sortie connue, pour qu'ils n'apparaissent pas tous en « maintien dans les lieux ».                                                                                                                                                                                 | Validé le 2026-12-14                                       |
| H17 | Honoraires et reversement sur une indemnité d'occupation                                          | Traitée comme un loyer : mêmes honoraires de gestion, même reversement au propriétaire.                                                                                                                                                                                                                          | Validé le 2026-12-14                                       |
| H18 | Préavis par défaut d'un bail de type « Autre »                                                    | 3 mois pour chaque partie, faute de texte.                                                                                                                                                                                                                                                                       | Validé le 2026-12-14                                       |
| H19 | Un congé notifié arrive à sa date d'effet                                                         | S'il n'est ni tardif ni contesté, la tâche quotidienne l'applique seule (bail « Terminé », sortie ouverte). Un congé contesté attend une décision du gestionnaire.                                                                                                                                               | Validé le 2026-12-14                                       |
| H20 | Alerte actuelle au propriétaire, 30 jours avant la fin                                            | Remplacée par les nouveaux paliers pour les agences qui ont la gestion locative, pour éviter un double envoi.                                                                                                                                                                                                    | Validé le 2026-12-14                                       |

### Hypothèses appliquées pendant la réalisation (à valider)

Règles prudentes prises par les lots quand le texte ne tranchait pas (option la plus prudente et
la plus réversible). Elles ne sont ni validées ni refusées : chacune se corrige par une retouche
du code indiqué. H1 à H20 ci-dessus restent inchangées.

| Id  | Question                                                                      | Règle appliquée                                                                                                                                                                                                              | Où                                                                            |
| --- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| H21 | Montant par défaut de l'indemnité d'occupation                                | Le loyer hors charges à la fin du bail ; le gestionnaire peut le modifier à l'activation.                                                                                                                                    | `lib/lease-endings/legal/occupancy-indemnity.ts`                              |
| H22 | Facturation du premier et du dernier mois de l'indemnité                      | Un mois entamé est dû dès son premier jour ; le jour de la remise des clés n'est pas facturé.                                                                                                                                | `lib/lease-endings/legal/occupancy-indemnity.ts`                              |
| H23 | Ventilation d'un règlement partiel dans la créance d'un dossier               | Le règlement s'impute d'abord sur le loyer, puis sur les charges, puis sur les pénalités.                                                                                                                                    | `lib/lease-endings/legal/claim.ts`                                            |
| H24 | Accord du propriétaire pour les étapes d'exécution                            | L'accord est exigé aussi avant les étapes d'exécution (commandement, libération), pas seulement avant la phase judiciaire.                                                                                                   | `lib/lease-endings/procedure-reference.ts`, `services/legal-cases-service.ts` |
| H25 | Procédure d'un bail de type « Autre »                                         | Il suit la procédure du bail d'habitation.                                                                                                                                                                                   | `lib/lease-endings/procedure-reference.ts`                                    |
| H26 | Encaissement sur un bail clos                                                 | Un encaissement et son affectation restent possibles sur un bail clos ; les autres écritures sont refusées.                                                                                                                  | `lib/lease-endings/lease-guards.ts` (`assertLeaseWritable`)                   |
| H27 | Étapes obligatoires pour terminer un dossier de sortie                        | Obligatoires : état des lieux, remise des clés, décompte, restitution du dépôt, attestation. Facultatives : annonce du départ, visite préalable, remise en location.                                                         | `lib/lease-endings/exit/exit-schemas.ts` (`MANDATORY_EXIT_STEPS`)             |
| H28 | Génération de documents sur un bail clos                                      | Refusée pour tous les types, attestation de fin de bail comprise (elle est obligatoire avant la clôture et reste téléchargeable). La version initiale « seule l'attestation reste générable » a été abandonnée.              | `lib/lease-endings/documents/generate.ts`                                     |
| H29 | Mise en demeure de payer d'un bail professionnel                              | Un délai de paiement de moins de 30 jours (un mois, art. 133 de l'Acte uniforme OHADA) est refusé ; une mise en demeure est aussi refusée si la créance est nulle.                                                           | `lib/lease-endings/documents/contexts/litigation.ts`                          |
| H30 | Retenue sur le dépôt de garantie                                              | La retenue ne peut pas dépasser ce que le décompte arrêté met à la charge du locataire ; au-delà, le décompte est à arrêter de nouveau avec la retenue et son motif.                                                         | `lib/lease-endings/exit/deposit-refund.ts`                                    |
| H31 | Réactivation d'une indemnité d'occupation désactivée                          | Elle reprend à partir du jour de la réactivation, sans rattrapage de la période désactivée ; un mois non facturé est signalé une fois.                                                                                       | `lib/lease-endings/legal/occupancy-indemnity.ts`                              |
| H32 | Attestation de fin de bail : que veut dire « solde nul » ?                    | Le locataire ne doit plus rien : décompte arrêté, solde supérieur ou égal à zéro et, si un solde est à restituer, restitution du dépôt faite. Remplace « strictement nul » (qui l'aurait interdite à qui on rembourse).      | `lib/lease-endings/documents/contexts/exit.ts`                                |
| H33 | Un congé qui a déjà produit son effet peut-il être contesté ?                 | Non, comme pour le retrait : un congé effectif ne se conteste plus.                                                                                                                                                          | `services/lease-notices-service.ts`                                           |
| H34 | Congé en attente de décision et reconduction tacite                           | Tout congé résiliant en attente, tardif ou non, suspend la reconduction automatique jusqu'à décision du gestionnaire (les avis « reconduit tacitement » déjà partis ne se rattrapent pas). Retirer le congé lève le blocage. | `lib/lease-endings/terms/process-lease-terms.ts` (`hasBlockingNotice`)        |
| H35 | Clôture d'un bail terminé avant cette version                                 | **Question métier ouverte.** Appliqué : contrat strict, un bail sans dossier de sortie ne peut pas être clos (blocage `EXIT_NOT_COMPLETED`). À trancher : permettre la clôture sans sortie pour ces baux.                    | `lib/lease-endings/archive/closure-check.ts`                                  |
| H36 | Visibilité de la situation « contentieux en cours » sans droit de contentieux | La situation d'un bail, le compteur « En contentieux » et l'indicateur d'un dossier ouvert restent visibles avec `RENTAL_LEASES_VIEW` (contrats §1) ; le contenu d'un dossier exige `RENTAL_LITIGATION_VIEW`.                | `lib/lease-endings/situation.ts`, `services/lease-endings-service.ts`         |

Autres règles prudentes signalées par les lots, sans numéro dans le suivi :

- **Lot 1** : une fin posée à la main prend la date du jour, d'un commun accord ; un bail terminé
  ne se renouvelle plus (correction 3) ; l'alerte hebdomadaire d'un bail échu va au seul
  gestionnaire ; les avis envoyés à l'extérieur sont en français ; le solde dû compte les
  échéances dues, partielles ou en retard.
- **Lot 2** : un préavis du locataire trop court est marqué tardif et attend la décision du
  gestionnaire ; une résiliation déjà enregistrée à une autre date fait refuser l'application du
  congé (409).
- **Lot 5** : un congé pour reprise cite « trois mois » d'après l'art. 440 ; une proposition de
  renouvellement sans saisie reprend le loyer et la durée du bail.
- **Lot 6** : la conservation d'un bail clos un 29 février court jusqu'au 1er mars ; les documents
  annulés sont exclus de l'export (mention au sommaire) ; le bordereau de transmission et la
  fiche de suivi sont traités comme du contentieux ; un bail est archivé à la clôture par défaut ;
  les photos d'états des lieux ne sont pas dans l'export (leur nombre est indiqué).
- **Lot 7** : le propriétaire ne voit que les frais récupérables et les dossiers ouverts, sur une
  fenêtre de 12 mois ; l'instruction n'est possible qu'une fois par terme, avant le terme ; les
  pièces déposées par l'agence ne sont jamais exposées aux portails.
- **Lot 8** : les loyers « à risque » sont ceux des baux à terme sous 90 jours sans reconduction
  acquise ; la devise est la plus fréquente, sans conversion ; la vacance prévue est bornée à
  90 jours ; le taux de renouvellement porte sur 12 mois ; un congé n'est éligible à l'annonce
  anticipée que s'il est notifié et non tardif.
- **Raccords** : la créance des documents suit la règle du contentieux (échéances exigibles
  jusqu'à la fin du jour) ; le créateur d'un échéancier n'est notifié que s'il est encore membre
  actif ; l'alerte « bien non remis en disponibilité » ne survit pas au rechargement de l'onglet.

## Périmètre fonctionnel

Priorité 1 : le cœur de la demande. Priorité 2 : propositions qui s'appuient sur le cœur.

### A. Données du bail (priorité 1)

Le formulaire et la fiche du bail gagnent un bloc « Durée et fin du bail » :

- **Type de bail** : Habitation, Professionnel, Autre. Il choisit les délais par défaut, les
  textes cités et le référentiel de procédure.
- **Durée** en mois, calculée depuis les dates et modifiable ; « durée indéterminée » quand il
  n'y a pas de date de fin.
- **Reconduction** : Tacite, Sur accord exprès, Non renouvelable, À préciser.
- **Durée de chaque reconduction** : par défaut la durée initiale ; avertissement en
  professionnel si elle est inférieure à 3 ans.
- **Préavis du bailleur** et **préavis du locataire**, en mois.
- En professionnel : **clause résolutoire de plein droit** (oui ou non), qui oriente la voie de
  procédure, et date de début d'exploitation (droit au renouvellement après 2 ans).

Le serveur calcule, sans les stocker : jours restants, date limite de congé, date limite de
demande de renouvellement et de réponse du bailleur (professionnel), nombre de reconductions
déjà faites.

### B. Tableau « Fins de bail » (priorité 1)

Nouvel écran du menu Location, à côté de « Baux ».

- **Période** : 30, 60, 90 jours, trimestre en cours, trimestre suivant, année, ou dates libres.
  Les baux échus non traités s'affichent toujours, quelle que soit la période.
- **Compteurs en tête**, cliquables : Échus à régulariser · Action requise avant le terme ·
  Reconduction tacite prévue · Congés et préavis en cours · Sorties en cours · En contentieux.
- **Colonnes** : bail et bien, locataire, propriétaire, type, terme, jours restants (ou jours
  de retard), reconduction, **action attendue**, **date limite**, situation, solde dû,
  gestionnaire.
- **Action attendue**, calculée :
  - « Notifier le congé avant le … » ou « Décider : renouveler ou donner congé » ;
  - « Sera reconduit le … » ;
  - « Demande de renouvellement attendue du preneur avant le … » ;
  - « Répondre à la demande avant le … » ;
  - « Organiser la sortie » ; « Régulariser » ; « Reconduction à préciser ».
- **Filtres** : reconduction, type, situation, propriétaire, bien, gestionnaire. Tri sur toutes
  les colonnes. Export du tableau (mécanisme d'export existant).
- **Actions par ligne** : Renouveler, Enregistrer un congé, Enregistrer un préavis reçu, Ouvrir
  le dossier de sortie, Ouvrir un dossier contentieux, Générer le courrier.
- **Actions groupées** : qualifier la reconduction de plusieurs baux ; générer les avis
  d'échéance de la sélection.
- **Tableau de bord** : bloc « Fins de bail » avec les mêmes compteurs et un lien vers l'écran.
- **Liste des baux** : colonne « Terme » triable et filtre par période de fin.

### C. Traitement de l'échéance (priorité 1)

Une tâche quotidienne applique les règles H1, H3 et H4 :

- reconduit les baux à reconduction tacite arrivés à terme, sauf si un congé, un préavis ou une
  résiliation est en cours, et sauf chevauchement avec un autre bail du même bien (dans ce cas :
  « Échu, à régulariser ») ;
- marque « Échu, à régulariser » les autres baux arrivés à terme ;
- passe à « Terminé » les baux dont la date d'effet de fin est atteinte, et signale le maintien
  dans les lieux si les clés ne sont pas rendues ;
- envoie les alertes aux paliers réglés (H12, H13), une seule fois par palier et par terme.

Le gestionnaire qui renouvelle un bail « Sur accord exprès » passe par le renouvellement
existant, complété : nouveau loyer proposé, génération de l'avenant de renouvellement, envoi en
signature électronique.

### D. Congés et préavis (priorité 1)

Un registre par bail, visible aussi en liste pour toute l'agence.

- **Nature** : congé du bailleur, préavis du locataire, demande de renouvellement du preneur,
  réponse du bailleur, lettre de demande de résiliation.
- **Motif**, dans une liste propre au type de bail : reprise pour occupation (avec le nom et le
  lien du bénéficiaire), manquement du locataire, motif grave et légitime ; en professionnel,
  refus avec indemnité d'éviction, démolition et reconstruction. Un motif « vente » en
  habitation affiche l'avertissement de l'article 439.
- **Remise** : commissaire de justice, remise contre décharge, lettre recommandée, courriel
  accepté ; date d'envoi, **date de réception**, pièce de preuve déposée.
- **Date d'effet** demandée, et contrôle du délai : un congé hors délai est signalé
  « tardif : le bail sera reconduit », sans être refusé.
- **Suites calculées** : fin du délai de contestation (30 jours en habitation, date d'effet en
  professionnel), obligation d'occuper dans les 3 mois après une reprise.
- **États** : brouillon, notifié, contesté, retiré, effectif. Devenu effectif, il déclenche la
  résiliation existante (échéances annulées, prorata) et ouvre le dossier de sortie.

### E. Dossier de sortie (priorité 1)

Un parcours guidé par bail, ouvert par un congé, un préavis, une résiliation, le terme ou une
expulsion.

| Étape                             | Ce que fait l'application                                                                                                |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 1. Annonce du départ              | Reprend le congé ou le préavis ; génère l'accusé de réception                                                            |
| 2. Visite préalable (facultative) | Liste des remises en état demandées au locataire avant l'état des lieux                                                  |
| 3. Remise en location             | Le bien passe « Bientôt disponible » avec sa date ; lien vers l'annonce et les visites                                   |
| 4. État des lieux de sortie       | État des lieux existant ; convocation générée ; signature électronique                                                   |
| 5. Remise des clés                | Date, nombre de clés, relevés des compteurs d'eau et d'électricité, nouvelle adresse du locataire ; procès-verbal généré |
| 6. Décompte de sortie             | Le solde de tout compte devient un document arrêté : dépôt détenu, arriérés, retenues justifiées, solde                  |
| 7. Restitution du dépôt           | Mouvements de dépôt préremplis depuis le décompte ; **compte à rebours d'un mois** après la remise des clés, avec alerte |
| 8. Attestation de fin de bail     | Générée quand le solde est nul ; sinon reconnaissance de dette ou ouverture d'un dossier contentieux                     |
| 9. Clôture                        | Bail clos, bien « Disponible », dossier archivé                                                                          |

Chaque étape porte un état (à faire, faite, sans objet), une date, son auteur, une note et ses
pièces.

### F. Contentieux et expulsion (priorité 1)

Nouvel écran « Contentieux et expulsions » : liste des dossiers par étape, prochaine échéance,
montant en jeu. Un dossier s'ouvre depuis un bail, une échéance impayée ou le tableau des fins
de bail.

**Le dossier**

- Référence, bail, motif : loyers impayés, maintien dans les lieux après la fin du bail, autre
  manquement, abandon des lieux.
- Créance : loyers, charges, pénalités, indemnités d'occupation, frais ; arrêtée à l'ouverture,
  puis suivie en temps réel.
- Intervenants : commissaire de justice, avocat, pris dans un **annuaire des intervenants
  juridiques** de l'agence (étude, ressort, coordonnées).
- Accord du propriétaire (H7), provision demandée et reçue.
- Juridiction, numéro de rôle, audiences avec renvois et résultat.
- Journal daté de tout ce qui est fait, pièces à chaque étape.

**Les étapes, bail d'habitation**

| Phase      | Étape                                                                                            | Délai calculé et rappel                                      |
| ---------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------ |
| Amiable    | Relances (reprises de l'existant)                                                                |                                                              |
| Amiable    | Mise en demeure de payer                                                                         | Délai fixé par l'agence (8 jours par défaut)                 |
| Amiable    | Protocole d'accord et échéancier de règlement (facultatif)                                       | Suivi de chaque échéance ; rupture signalée                  |
| Préalable  | Accord du propriétaire et provision                                                              |                                                              |
| Préalable  | Lettre de demande de résiliation motivée, avec preuve de remise                                  | Fin du délai de contestation : réception + 30 jours          |
| Préalable  | Transmission du dossier au commissaire de justice ou à l'avocat (bordereau et pièces)            |                                                              |
| Judiciaire | Saisine du juge des référés, audiences                                                           | Rappel 3 jours avant chaque audience                         |
| Judiciaire | Décision : expulsion ordonnée, délai accordé, rejet ; appel éventuel                             |                                                              |
| Judiciaire | Délai de grâce (facultatif)                                                                      | 3 mois au plus ; rappel à son terme                          |
| Exécution  | Signification et commandement d'avoir à libérer les locaux                                       | Date de libération : 8 jours au moins après la signification |
| Exécution  | Libération : départ volontaire (procès-verbal de reprise des lieux) ou expulsion (procès-verbal) | Contestation des opérations : 8 jours                        |
| Exécution  | Biens laissés : inventaire, lieu de garde, sommation de les retirer                              | 2 mois, non renouvelables                                    |
| Clôture    | Reprise du bien, décompte final, créance restante, archivage                                     |                                                              |

**Bail professionnel** : même trame, avec la mise en demeure de l'article 133 (mentions
obligatoires préremplies, délai d'un mois à compter de la réception), la notification aux
créanciers inscrits (pas de décision avant un mois) et le choix de la voie selon la clause
résolutoire.

**Abandon des lieux** : trame courte, constat par commissaire de justice, ordonnance
d'ouverture des portes, inventaire, vente.

**Issues d'un dossier** : régularisé, protocole respecté, départ volontaire, expulsion
exécutée, demande rejetée, procédure abandonnée, créance irrécouvrable. La clôture met à jour
le bail, ouvre ou termine le dossier de sortie et archive.

**Frais** (H8) : par dossier, nature, montant, date, justificatif, qui a avancé, à récupérer
sur le locataire ou non ; total engagé et total récupéré.

**Indemnité d'occupation** (H9) : sur un bail terminé dont le locataire est resté, échéances
mensuelles libellées « Indemnité d'occupation », jusqu'à la libération.

### G. Modèles de documents (priorité 1)

Dix-huit modèles par défaut, fournis comme les modèles actuels (DOCX à variables, remplaçables
par l'agence), générés depuis le bail, le congé, le dossier de sortie ou le dossier
contentieux, et classés dans les documents du bail.

| N°  | Modèle                                                            | Destinataire            | Points propres                                                            |
| --- | ----------------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------- |
| 1   | Avis d'échéance du bail                                           | Locataire               | Terme, reconduction prévue ou démarche attendue                           |
| 2   | Information du propriétaire sur l'échéance, demande d'instruction | Propriétaire            | Options : renouveler, reprendre, laisser l'agence décider                 |
| 3   | Proposition de renouvellement                                     | Locataire               | Nouvelle durée, nouveau loyer                                             |
| 4   | Avenant de renouvellement                                         | Les deux parties        | Signature électronique                                                    |
| 5   | Congé du bailleur pour reprise (habitation)                       | Locataire               | Motif, bénéficiaire et lien, date de reprise, préavis de 3 mois, art. 440 |
| 6   | Notification de non-renouvellement motivée                        | Locataire               | Motif de l'art. 439 ; en professionnel, art. 126 ou 127                   |
| 7   | Accusé de réception du préavis du locataire                       | Locataire               | Date de réception, date de départ retenue                                 |
| 8   | Réponse à la demande de renouvellement (professionnel)            | Preneur                 | Délai d'un mois avant l'expiration, art. 124                              |
| 9   | Convocation à l'état des lieux de sortie                          | Locataire               | Date, lieu, pièces à apporter                                             |
| 10  | Procès-verbal de remise des clés                                  | Les deux parties        | Nombre de clés, relevés de compteurs, nouvelle adresse                    |
| 11  | Décompte de sortie                                                | Locataire, propriétaire | Dépôt, arriérés, retenues justifiées, solde                               |
| 12  | Lettre de restitution du dépôt de garantie                        | Locataire               | Montant restitué, retenues, délai d'un mois                               |
| 13  | Attestation de fin de bail                                        | Locataire               | Période d'occupation, solde nul                                           |
| 14  | Mise en demeure de payer                                          | Locataire               | Détail de la dette, délai ; en professionnel, mentions de l'art. 133      |
| 15  | Lettre de demande de résiliation                                  | Locataire               | Motifs, pièces, art. 443 et délai de contestation de 30 jours             |
| 16  | Protocole d'accord et échéancier de règlement                     | Locataire               | Dette reconnue, échéances, effet d'un défaut                              |
| 17  | Engagement de libérer les lieux                                   | Locataire               | Date de départ, sort du dépôt                                             |
| 18  | Bordereau de transmission au commissaire de justice ou à l'avocat | Intervenant             | Liste des pièces jointes, décompte de la créance, coordonnées des parties |

S'y ajoute une **fiche de suivi du dossier contentieux** pour le propriétaire (étape en cours,
prochaine date, frais engagés).

Chaque modèle porte la mention de l'article qu'il applique. Les modèles n° 5, 6, 14, 15, 16
et 17 sont à faire relire par un juriste avant diffusion (voir research.md, point 6).

### H. Pièces, clôture et archivage (priorité 1)

- **Dépôt de pièces** sur un bail, un congé, une étape de sortie ou de contentieux : acte
  signifié, décision de justice, accusé de réception, photo, courrier reçu. Catégorie, date du
  document, empreinte du fichier, auteur du dépôt. Fichiers privés, servis sous contrôle de
  droits, jamais en statique.
- **Clôture du bail** : possible quand le dossier de sortie est terminé et que le solde est nul
  ou passé en créance irrécouvrable. Le bail clos est en lecture seule.
- **Archivage** : un bail clos quitte les listes par défaut (filtre « Archivés ») ; il reste
  consultable et se retrouve par la recherche.
- **Réouverture** : par un administrateur, avec un motif, tracée au journal d'audit.
- **Conservation** (H10) : date de fin de conservation affichée ; signalement à l'échéance ;
  aucune purge automatique ; un bail lié à un dossier contentieux ouvert n'est jamais purgeable.
- **Export du dossier du bail** : archive ZIP avec un sommaire (contrat, avenants, événements,
  états des lieux, décomptes, courriers, congés, pièces de procédure, journal), utilisable pour
  un propriétaire, un avocat ou un contrôle.
- **Registre** : liste des congés, préavis et procédures de l'agence, exportable.

### I. Portails (priorité 2, H14)

- **Propriétaire** : fins de bail de ses biens, instruction en ligne, suivi de ses dossiers
  contentieux (étape, prochaine date, frais), accord pour agir donné en ligne.
- **Locataire** : dépôt du préavis en ligne avec accusé de réception, suivi de sa sortie (date
  de l'état des lieux, remise des clés, date limite de restitution du dépôt), téléchargement de
  l'attestation de fin de bail.

### J. Propositions complémentaires (priorité 2)

1. **Calendrier des échéances** : termes, dates limites de congé, audiences, fins de délai, en
   vue calendrier, avec export vers un agenda.
2. **Indicateurs** : loyers à risque à 90 jours, taux de renouvellement, vacance prévue, délai
   moyen de restitution des dépôts, dossiers par étape, créance en contentieux, durée et coût
   moyens d'une procédure.
3. **Remise en location anticipée** : dès le préavis, le bien est proposé avec sa date de
   disponibilité, pour réduire la vacance.
4. **Assistant** : « quels baux finissent ce trimestre sans reconduction tacite ? », « où en
   est le dossier de la villa 12 ? », rédaction d'un courrier à partir du dossier.
5. **Signature électronique** des documents de sortie et des protocoles (spec 044).
6. **Vente d'un bien loué** : parcours du droit de préemption du locataire (offre, 7 jours,
   1 mois).
7. **Révision du loyer au renouvellement** : proposition chiffrée et courrier, une fois la
   règle de plafonnement confirmée par un juriste.

## Modèle de données (esquisse)

Une seule migration, additive. Tout modèle nouveau porte `tenant_id` et entre dans le test de
couverture des modèles.

| Modèle                                               | Rôle                                                                                                                                                                                                  |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RentalLease` (champs ajoutés)                       | `lease_type`, `renewal_mode` (nullable = à préciser), `renewal_term_months`, préavis bailleur et locataire, clause résolutoire, début d'exploitation, `closed_at`, `archived_at`, fin de conservation |
| `LeaseNotice`                                        | Congés, préavis, demandes et réponses de renouvellement, lettres de résiliation : nature, motif, remise, dates, état, pièces                                                                          |
| `LeaseExit` et ses étapes                            | Dossier de sortie : motif, étapes, remise des clés, compteurs, nouvelle adresse, décompte arrêté, clôture                                                                                             |
| `LegalCase`                                          | Dossier contentieux : motif, version du référentiel, état, issue, créance, juridiction, accord du propriétaire                                                                                        |
| `LegalCaseStep`, `LegalCaseHearing`, `LegalCaseCost` | Étapes datées, audiences et renvois, frais                                                                                                                                                            |
| `PaymentPlan` et ses échéances                       | Échéancier amiable et son suivi                                                                                                                                                                       |
| `LegalPartner`                                       | Annuaire des commissaires de justice et avocats de l'agence                                                                                                                                           |
| `RentalDocument` (étendu)                            | Origine (généré ou déposé), catégorie, rattachement à un congé, une sortie ou un dossier                                                                                                              |
| `DocumentType` (étendu)                              | Les modèles de la partie G                                                                                                                                                                            |
| Réglages d'agence                                    | Reconduction automatique, paliers d'alerte, durée de conservation                                                                                                                                     |

La « situation » d'un bail (à venir, congé en cours, échu, maintien dans les lieux, sortie en
cours, en contentieux, clos) est **calculée** à partir de ces données ; le statut existant du
bail ne reçoit aucune valeur nouvelle.

## API (esquisse)

Routes d'agence sous `/tenants/:tenantId/rental`, gardées par les droits locatifs, déclarées
dans la table des fonctionnalités par route et couvertes par le test d'inventaire des routes.

- `GET lease-endings` (période, filtres, tri, pagination, compteurs) et son export.
- `PATCH leases/:id/ending-terms` ; `POST leases/ending-terms/bulk`.
- `leases/:id/notices` : lister, créer, modifier, notifier, retirer.
- `leases/:id/exit` : ouvrir, mettre à jour une étape, remise des clés, arrêter le décompte,
  clore.
- `legal-cases` : lister, ouvrir depuis un bail, lire, avancer une étape, audiences, frais,
  échéancier, clore ; `legal-partners` : annuaire.
- `leases/:id/attachments` : déposer, lire, télécharger.
- `leases/:id/archive`, `leases/:id/reopen`, `leases/:id/dossier-export`.
- Tâche quotidienne « échéances des baux » avec verrou, à côté des tâches existantes.

Tout identifiant reçu (bail, intervenant, document, utilisateur) est vérifié comme appartenant
à l'agence avant écriture.

## Droits et packs

- Tableau des fins de bail et registre : `RENTAL_LEASES_VIEW`. Décisions, congés, dossier de
  sortie : `RENTAL_LEASES_EDIT`.
- Nouveaux droits : `RENTAL_LITIGATION_VIEW`, `RENTAL_LITIGATION_MANAGE`,
  `RENTAL_LEASES_ARCHIVE` (clôture, archivage, réouverture).
- Packs (H11) : fonctionnalité locative existante, aucune option nouvelle.

## Corrections du parcours actuel comprises dans le chantier

1. Résiliation à date future : le bail passe à « Terminé » à la date d'effet.
2. Bail terminé à la main : même traitement qu'une résiliation (événement, échéances, solde de
   tout compte visible).
3. Renouvellement d'un bail terminé : règle unique, quelle que soit la façon dont il a été
   terminé.
4. Alerte de fin de bail au propriétaire : texte réécrit pour son destinataire, horaire aligné
   avec la documentation.
5. Solde de tout compte relié aux mouvements de dépôt, en s'appuyant sur la
   PR bkourouma/immotopia#278 une fois fusionnée.
6. Avenant enregistré : son document se génère.

Reste hors chantier, faute de décision : le renouvellement d'un bail terminé quand le bien a un
bail adjacent (anomalie de recette BUG-2026-11-05-001).

## Découpage proposé pour la réalisation

Remplacé par [plan.md](plan.md) : dix lots (0 à 9) à propriété de fichiers exclusive, serveur
et écrans d'un même domaine dans le même lot. Le schéma exact est dans
[data-model.md](data-model.md), les routes dans [contracts.md](contracts.md). Le tableau
ci-dessous est la proposition initiale, gardée pour mémoire.

| Lot | Contenu                                                                                             | Dépend de |
| --- | --------------------------------------------------------------------------------------------------- | --------- |
| 0   | Fondations : schéma, migration, droits, table des fonctionnalités, référentiel de procédure         |           |
| 1   | Fins de bail, serveur : champs du bail, liste par période, tâche d'échéance, alertes, corrections   | 0         |
| 2   | Fins de bail, écrans : tableau, bloc du tableau de bord, formulaire du bail, liste des baux         | 1         |
| 3   | Congés et préavis : serveur et écrans                                                               | 0         |
| 4   | Dossier de sortie : serveur et écrans                                                               | 3         |
| 5   | Contentieux, serveur : dossiers, étapes, audiences, frais, échéancier, intervenants                 | 0         |
| 6   | Contentieux, écrans                                                                                 | 5         |
| 7   | Modèles de documents et génération                                                                  | 3, 4, 5   |
| 8   | Pièces déposées, clôture, archivage, export du dossier                                              | 4, 5      |
| 9   | Portails propriétaire et locataire, calendrier, indicateurs (priorité 2)                            | 2, 4, 6   |
| 10  | Traductions (fr, en, ar), catalogue de l'assistant, classeur des fonctionnalités, aide contextuelle | tous      |

Suivent une relecture de code, un audit de sécurité (routes nouvelles, fichiers déposés,
portails) et une recette au navigateur sur l'instance de démonstration.

## Critères d'acceptation

1. Un bail créé avec une date de fin dans 45 jours apparaît dans « Fins de bail » sur la période
   « 60 jours », avec son nombre de jours restants, sa reconduction et sa date limite de congé.
2. Le filtre « Reconduction : Sur accord exprès ou Non renouvelable » ne montre que ces baux ;
   l'export contient les mêmes lignes.
3. Un bail à reconduction tacite dont le terme passe sans congé est reconduit le lendemain : un
   événement apparaît dans la vie du bail, de nouvelles échéances existent, le gestionnaire est
   notifié.
4. Un bail « Sur accord exprès » dont le terme passe reste actif, apparaît « Échu, à
   régulariser » en tête du tableau quelle que soit la période, et ne reçoit aucune échéance
   nouvelle.
5. Un congé du bailleur saisi 2 mois avant le terme d'un bail d'habitation est accepté et marqué
   « tardif », avec le rappel de l'article.
6. Une résiliation à date future passe le bail à « Terminé » le jour dit ; le bien ne devient
   « Disponible » qu'à l'enregistrement de la remise des clés.
7. La remise des clés fixe la date limite de restitution du dépôt à un mois ; une alerte part
   avant cette date si le dépôt n'est pas soldé.
8. Un dossier contentieux ouvert sur un bail d'habitation affiche les étapes du référentiel ;
   saisir la date de signification du commandement calcule une date de libération à 8 jours au
   moins ; saisir un délai de grâce de plus de 3 mois est refusé.
9. Chaque modèle de la partie G se génère depuis son écran, avec les données du bail, et se
   retrouve dans les documents du bail.
10. Une pièce déposée sur un dossier n'est téléchargeable ni par une autre agence, ni sans le
    droit correspondant.
11. Un bail clos est en lecture seule, absent de la liste par défaut, présent sous « Archivés » ;
    son export contient le sommaire et toutes ses pièces.
12. Une agence ne voit ni les baux, ni les congés, ni les dossiers, ni les intervenants d'une
    autre agence (tests d'isolation).
13. Tous les libellés nouveaux existent en français, anglais et arabe ; les écrans tiennent en
    affichage de droite à gauche.

## Limites connues

- Le cadre légal vient de copies non officielles des textes ; il est à faire valider
  (research.md, point 6). Les modèles sont des aides à la rédaction, pas des actes.
- Aucun barème des frais de commissaire de justice n'a été trouvé : les frais se saisissent à la
  main.
- Les délais de procédure affichés sont ceux des textes ; les délais réels des juridictions ne
  sont pas connus.
- Les baux existants devront être qualifiés par chaque agence (H2) avant que le tableau soit
  pleinement utile.

## Hors périmètre

- Rédaction des actes du commissaire de justice et dépôt électronique auprès des juridictions.
- Recouvrement après expulsion (saisies), au-delà du suivi du montant restant dû.
- Écritures comptables automatiques des frais de procédure et refacturation au propriétaire.
- Baux de terrain du module finance (spec 019) et copropriété.
- Assurance loyers impayés.
