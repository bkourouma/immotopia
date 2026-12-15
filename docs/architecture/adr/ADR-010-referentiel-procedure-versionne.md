# ADR-010 : Référentiel de procédure d'expulsion versionné, dans le code

## Statut

Accepté

## Date

2026-12-15

## Contexte

La spec [053](../../../specs/053-fin-de-bail-expulsion/spec.md) ajoute à la gestion locative un dossier
contentieux : impayé, maintien dans les lieux, autre manquement ou abandon des lieux, jusqu'à l'expulsion. Une
procédure d'expulsion suit une suite d'étapes qui dépend du type de bail (habitation, professionnel, abandon),
avec des délais (signification, commandement de libérer, délai de grâce, conservation des biens laissés), des
références d'articles de loi et une date du texte appliqué. La spec pose le principe : « Le référentiel de
procédure est une donnée versionnée [...]. Une réforme se traduit par une nouvelle version, les dossiers
ouverts gardent la leur. »

Contraintes qui pèsent sur la décision :

- le droit change (le cadre applicable est celui du CCH, de l'AUDCG et de la loi n° 2025-221 du 28 mars 2025) et
  un dossier ouvert depuis des mois doit continuer à suivre la procédure sous laquelle il a été ouvert, sans que
  ses échéances bougent à la parution d'un texte ;
- les étapes portent des données saisies (date de signification, mois de grâce, créanciers inscrits) dont la
  forme dépend de l'étape ; un délai se calcule à partir de ces données ou de la date de réalisation d'une étape
  précédente ;
- l'application est trilingue (fr, en, ar) et le français est la clé de traduction
  ([i18n.md](../i18n.md)) ;
- la synthèse juridique de [research.md](../../../specs/053-fin-de-bail-expulsion/research.md) n'est **pas un
  avis juridique** : elle doit être relue par un commissaire de justice ou un avocat ivoirien avant la mise en
  service du référentiel ;
- garde-fou métier : aucune étape ne propose de couper l'eau, l'électricité ou de changer une serrure ;
  l'expulsion est une décision de justice exécutée par un commissaire de justice.

## Décision

1. **Le référentiel est une constante TypeScript versionnée**, pas une table. Elle vit dans
   `packages/api/src/lib/lease-endings/procedure-reference.ts` : `PROCEDURE_REFERENCE_VERSIONS`, un dictionnaire
   `version -> { version, textDate, tracks }`, et `CURRENT_PROCEDURE_VERSION`. La version livrée est
   `CI-2026-12-14` (date du texte `2026-12-14`).
2. **Trois trames**, une par `LegalCaseTrack` : `HABITATION`, `PROFESSIONAL` (art. 133 AUDCG, créanciers
   inscrits, choix de la voie selon la clause résolutoire) et `ABANDONMENT` (constat d'abandon, ordonnance
   d'ouverture des portes, inventaire, vente publique facultative). La trame se choisit à l'ouverture : motif
   `ABANDONMENT` donne la trame abandon, un bail `PROFESSIONAL` la trame professionnelle, tout le reste (y
   compris le type de bail `OTHER`, option prudente) la trame habitation.
3. **Chaque étape est une définition complète** (`ProcedureStepDefinition`) : `code` stable en
   MAJUSCULES_SNAKE, `label` français, `phase` (`AMICABLE` à `CLOSING`), `position`, `optional`, `legalRef`
   (toujours renseigné : texte de loi, ou « Pratique de l'agence (aucun texte) »), `deadline`
   (`{ from, days | months, kind: min | max | exact }`), `constraints` (plafond de valeur, écart de dates,
   délai tiré d'un réglage d'agence ou d'une donnée saisie, rappel avant audience), `dataSchema` (schéma zod
   strict des données de l'étape), `documents` (types de documents proposés, ceux de la spec partie G) et
   `requiresOwnerConsent` (première étape judiciaire, bloquée sans accord du propriétaire).
4. **Le dossier fige sa version.** `LegalCase.procedureVersion` (`procedure_version VARCHAR(40) NOT NULL`) reçoit
   `CURRENT_PROCEDURE_VERSION` à l'ouverture (`openLegalCase` dans
   `services/legal-cases-service.ts`) et n'est jamais réécrit. L'ouverture crée **toutes les étapes** de la trame
   (`stepsOf(CURRENT_PROCEDURE_VERSION, track)`) en `TODO`, avec leur `code`, leur `phase` et leur `position`, et
   écrit la version dans le journal du dossier (`CASE_OPENED`). Toute lecture ultérieure (libellés, délais,
   validation des données) passe par `getStepDefinition(procedureVersion, track, code)` : le dossier reste régi
   par la version qui l'a ouvert, même quand une version plus récente existe.
5. **Les étapes sont stockées par code texte**, pas par un enum Prisma : `LegalCaseStep.code VARCHAR(60)`, unique
   par dossier `(legal_case_id, code)`. Une réforme ajoute une version au fichier, sans migration de schéma ni
   reprise de données. `LeaseNotice.referenceVersion` applique le même motif au référentiel des délais de congé
   (`lease-term-reference.ts`, version `2026-12-14`), hors périmètre de cette décision.
6. **Les délais se calculent par une fonction pure**, `lib/lease-endings/legal-deadlines.ts` :
   `computeStepDueDate` (échéance d'une étape à partir d'une date saisie ou de la réalisation d'une étape
   précédente, mois calendaires ramenés au dernier jour du mois, jours en UTC), `assertStepData` (valide les
   données par le schéma zod de l'étape et applique les contraintes, erreur 400 en français) et `nextDeadlineOf`
   (prochaine date utile d'un dossier, pour le tri et les rappels). Le résultat est stocké sur
   `LegalCaseStep.dueDate` et `LegalCase.nextDeadline` ; la règle, elle, reste dans le code.
7. **Les textes sont localisés à la lecture.** Le référentiel contient du français brut ; l'API traduit
   `label` et `legalRef` par `t()` au moment de répondre (`legal-cases-service.ts`,
   `legal-cases-controller.ts`). Il est exposé tel quel par `GET .../legal-procedure-reference` (garde
   `RENTAL_LITIGATION_VIEW`, version courante par défaut, paramètre `version` pour une version antérieure ; une
   version inconnue répond 400). Les schémas zod ne sortent jamais dans la réponse.
8. **Un test protège le référentiel.** `__tests__/unit/lease-endings.procedure-reference.test.ts` vérifie, pour
   **chaque version et chaque trame** présentes dans le dictionnaire : complétude, positions croissantes sans
   doublon, codes uniques, `legalRef` non vide, phases sans retour en arrière, schémas stricts (clé inconnue
   refusée), une seule étape qui exige l'accord du propriétaire (la première `JUDICIAL`), forme valide des
   délais et **aucun libellé qui encourage une voie de fait** (eau, électricité, serrure, cadenas). Il fige aussi
   la liste des étapes et les délais clés des trames habitation et professionnelle, et le comportement sur
   version ou code inconnu. `lease-endings.legal-deadlines.test.ts` couvre le calcul (signification + 8 jours,
   délai de grâce de 3 mois au plus, fin de mois).

## Conséquences positives

- **Revue de code.** Une modification d'un délai, d'une référence d'article ou d'une étape passe par une pull
  request relue, visible dans l'historique Git, avec la date du texte dans le même fichier.
- **Test.** Les invariants du référentiel s'exécutent sur toutes les versions : une version ajoutée est contrôlée
  sans écrire un test de plus ; un libellé qui suggère une coupure d'eau ou un changement de serrure fait
  échouer la CI.
- **Pas de migration de données.** Une réforme ajoute une entrée à `PROCEDURE_REFERENCE_VERSIONS` et change
  `CURRENT_PROCEDURE_VERSION` : aucune migration de schéma, aucune réécriture de ligne, aucun enum Prisma à
  étendre.
- **Cohérence avec les dossiers ouverts.** Chaque dossier garde `procedureVersion` : ses échéances et ses
  validations ne bougent pas quand le texte évolue, et le journal dit sous quelle version il a été conduit.
- **Typage.** Les schémas de données des étapes (zod) et les types de documents proposés sont vérifiés à la
  compilation, au même endroit que la définition de l'étape.
- **Dégradation sûre.** Si une version disparaissait du fichier, le dossier se lit encore : l'étape s'affiche
  par son code (`stepDefOf`) au lieu de faire échouer la page.

## Conséquences négatives

- **Un déploiement pour modifier un délai.** Corriger une erreur ou suivre une réforme exige un changement de
  code, une revue et une mise en production ; aucun administrateur ne peut le faire depuis un écran.
- **Pas de réglage par agence.** Toutes les agences suivent la même trame et les mêmes délais. Seules des
  valeurs précises sont paramétrables : le délai de la mise en demeure d'habitation vient de
  `RentalLeaseEndingSettings.formalNoticeDays` (contrainte `DAYS_FROM_SETTING`), et le délai de grâce se saisit
  par dossier dans la limite de 3 mois.
- **Risque d'obsolescence du texte légal.** Le référentiel reflète le droit à la date `2026-12-14`. Rien ne
  prévient qu'un texte a changé ; c'est un travail de veille à confier à quelqu'un, avec la date du texte
  affichée pour que l'utilisateur sache de quel état du droit il s'agit.
- **Relecture juridique requise avant mise en service.** Le cadre légal a été rédigé à partir de
  [research.md](../../../specs/053-fin-de-bail-expulsion/research.md), qui n'est pas un avis juridique : il
  doit être relu par un commissaire de justice ou un avocat ivoirien avant d'être proposé aux agences. Deux
  points sont signalés « à faire valider » dans le code (le choix de la voie selon la clause résolutoire et la
  juridiction compétente en bail professionnel). L'application ne remplace ni un avocat ni un commissaire de justice et ne rédige pas leurs actes.
- **L'immutabilité d'une version n'est pas verrouillée par un test.** Rien n'empêche de modifier une version déjà
  livrée au lieu d'en ajouter une : le principe « une réforme, une nouvelle version » repose sur la discipline de
  revue. Une version retirée du fichier dégrade l'affichage des dossiers qui la portent (étapes affichées par
  code, libellés perdus).
- **Libellés hors catalogue pour l'instant.** `label` et `legalRef` sont passés à `t()` comme valeurs dynamiques :
  `npm run i18n:extract` ne les voit pas, et les catalogues `en` et `ar` de l'API ne les contiennent pas à la date
  de cette décision. Tant qu'ils n'y sont pas, l'anglais et l'arabe retombent sur le français. Les ajouter au
  catalogue (à la main, ou par une liste de clés extraite du référentiel) est à faire ; modifier un libellé
  français casse sa traduction, comme partout.

## Alternatives écartées

- **Table en base éditable par la plateforme.** Elle permettrait de corriger un délai sans déploiement, mais
  elle exige un modèle versionné, une migration, une interface d'édition, des droits et une piste d'audit, et
  elle perd la revue de code, le typage des schémas de données et les tests d'invariants. Une modification
  erronée en base touche tous les dossiers sans passer par une relecture. Écartée pour une donnée qui change
  rarement et dont l'erreur coûte cher.
- **Réglage par agence.** Chaque agence ajusterait ses étapes et ses délais. Écartée : un délai légal n'est pas
  une préférence, le risque de procédure nulle est porté par l'agence sans que personne ne le contrôle, le
  support et les tests se multiplient, et la relecture juridique ne porterait plus sur un texte unique. Les
  réglages d'agence restent limités à ce que la loi laisse libre (alertes, délai de mise en demeure, durée de
  conservation).
- **Code non versionné.** Mettre les étapes et délais en dur dans les services, sans notion de version, est plus
  simple mais fait bouger les échéances de tous les dossiers ouverts à chaque réforme, et disperse les règles
  dans des fichiers sans relecture d'ensemble. Écartée : la spec exige que les dossiers ouverts gardent leur
  version.
- **Enum Prisma des étapes.** Il aurait donné un typage de base de données, mais obligerait à migrer à chaque
  réforme et à gérer des valeurs d'enum obsolètes qu'un dossier ancien porte encore. Écartée au profit d'un code
  texte contrôlé par le référentiel de la version du dossier.

## Liens

- Référentiel : `packages/api/src/lib/lease-endings/procedure-reference.ts` ; calcul des délais :
  `packages/api/src/lib/lease-endings/legal-deadlines.ts` ; ouverture du dossier et création des étapes :
  `packages/api/src/services/legal-cases-service.ts` ; route : `packages/api/src/routes/legal-cases-routes.ts`
  (`legal-procedure-reference`).
- Schéma : `LegalCase.procedureVersion` et `LegalCaseStep.code` dans `packages/api/prisma/schema.prisma`,
  décrits dans [DATA_MODELS.md](../DATA_MODELS.md), section « Fin de bail, congés, sortie, contentieux,
  archivage (spec 053) ».
- Tests : `packages/api/__tests__/unit/lease-endings.procedure-reference.test.ts`,
  `packages/api/__tests__/unit/lease-endings.legal-deadlines.test.ts`,
  `packages/api/__tests__/unit/legal-cases.service.test.ts`.
- Spécification : [spec.md](../../../specs/053-fin-de-bail-expulsion/spec.md),
  [research.md](../../../specs/053-fin-de-bail-expulsion/research.md),
  [data-model.md](../../../specs/053-fin-de-bail-expulsion/data-model.md).
- Textes cités par le référentiel : CCH (loi n° 2019-576 du 26 juin 2019), AUDCG (OHADA), loi n° 2025-221 du
  28 mars 2025.
- Conventions de traduction : [i18n.md](../i18n.md) ; ADR voisin : [ADR-009](ADR-009-contenu-aide-interne-hors-catalogues-i18n.md).
