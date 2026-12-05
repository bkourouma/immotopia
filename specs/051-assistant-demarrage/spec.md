# Spec 051 — Assistant de démarrage (objectifs par pack)

Date : 2026-12-04
Statut : en cours

## But

À la connexion, le client voit sur son tableau de bord une carte « Objectifs de démarrage » :
un pourcentage, par exemple 40 %, et les prochaines étapes à faire. Une page dédiée liste tous
les objectifs, leur poids, leur état et un bouton « Faire maintenant ».

Les objectifs se cochent d'eux-mêmes : dès qu'une donnée existe dans l'agence, l'objectif
passe à « Fait ». Personne ne coche rien à la main. Seule exception : un administrateur peut
écarter un objectif qui ne concerne pas l'agence.

## Décisions

- **Un parcours par métier du pack**, chacun noté sur 100 (correspondance ci-dessous).
- **Plusieurs packs** : l'agence voit un parcours par pack. Le chiffre affiché est la
  **moyenne des parcours**, avec le détail par parcours (H3).
- **Détection automatique** : un objectif est « Fait » dès que la donnée existe (H4).
- **Bloc commun « Mon agence »** (12 points) : il ouvre chaque parcours. Une agence qui a deux
  packs le voit dans les deux parcours ; il est acquis des deux côtés en même temps.
- **Décimales** : un poids accepte une décimale (0,5 point pour un petit réglage).
- **Arrondi** : l'API garde une décimale (`percent`). L'affichage arrondit à l'entier
  inférieur : 100 % n'apparaît que lorsque tout est fait.
- **Objectif impossible** (option non souscrite, bloc « Mon agence » pour un espace particulier,
  « Saisir un premier avancement » tant qu'aucun écran ne le saisit, H9) : il est retiré et les
  autres poids sont ramenés à 100.
- **« Non concerné »** (H1, décidé le 2026-12-04) : un administrateur de l'agence peut écarter
  tout objectif, et le réactiver ensuite. Un objectif écarté sort du calcul et les autres poids
  sont ramenés à 100. Si la donnée existe malgré tout, l'objectif reste « Fait ».
- **Visibilité** (H2, décidé le 2026-12-04) : tous les collaborateurs voient la carte et la page.
  Seul un administrateur écarte ou réactive un objectif.
- **Parcours entièrement écarté** : son pourcentage vaut 100 côté API ; le web affiche alors la
  pastille « Non concerné » à la place du pourcentage.
- **Parcours sans objectif applicable** : omis de la réponse (ni dans `tracks`, ni dans la moyenne,
  ni dans `completed`).

### Hypothèses métier

| Id  | Question                                       | Réponse appliquée                                                                     | Statut               |
| --- | ---------------------------------------------- | ------------------------------------------------------------------------------------- | -------------------- |
| H1  | Peut-on marquer un objectif « non concerné » ? | Oui : un administrateur écarte tout objectif et le réactive.                          | Décidé le 2026-12-04 |
| H2  | Qui voit l'assistant ?                         | Tous les collaborateurs. Seul un administrateur écarte un objectif.                   | Décidé le 2026-12-04 |
| H3  | Chiffre affiché quand il y a plusieurs packs   | Moyenne des parcours, avec le détail par parcours.                                    | Validé le 2026-12-04 |
| H4  | Seuil d'un objectif                            | Existence : « fait » dès le premier élément créé (une copropriété, un lot, un bail).  | À valider            |
| H5  | Les espaces particuliers                       | Ils ont le parcours Patrimoine, sans le bloc « Mon agence ».                          | À valider            |
| H6  | Poids                                          | Ceux des tableaux ci-dessous, modifiables dans un fichier par parcours.               | Validé le 2026-12-04 |
| H7  | Lien « Faire maintenant »                      | Affiché à tous les collaborateurs ; l'écran cible applique ses propres droits.        | À valider            |
| H8  | Données créées d'office                        | Les règles du bloc commun écartent ce que la plateforme crée seule (voir détections). | À valider            |
| H9  | « Saisir un premier avancement »               | Non applicable : aucun écran web ne saisit d'avancement ; à rétablir avec l'écran.    | À valider            |
| H10 | Paiement en ligne                              | « Fait » seulement avec un compte marchand actif en mode réel ; pas le simulateur.    | À valider            |

## Modèle

Une table nouvelle : `onboarding_skipped_objectives` (modèle Prisma `OnboardingSkippedObjective`).
C'est la seule écriture de l'assistant. Le reste est lu en lecture seule (agence, copropriétés,
baux, comptes, documents…).

| Champ Prisma      | Colonne              | Rôle                                                                             |
| ----------------- | -------------------- | -------------------------------------------------------------------------------- |
| `id`              | `id`                 | Identifiant (uuid).                                                              |
| `tenantId`        | `tenant_id`          | Agence. Relation vers `Tenant`, suppression en cascade.                          |
| `objectiveKey`    | `objective_key`      | Clé stable de l'objectif écarté (ex. `syndic.copropriete.creee`).                |
| `skippedByUserId` | `skipped_by_user_id` | Identifiant de l'administrateur (optionnel). Pas de relation Prisma vers `User`. |
| `createdAt`       | `created_at`         | Date de l'écartement.                                                            |

- Contraintes : unique `(tenant_id, objective_key)` ; index sur `tenant_id`.
- Une ligne = un objectif écarté. Réactiver = supprimer la ligne.
- Migration écrite à la main : `packages/api/prisma/migrations/20261204120000_onboarding_skipped_objectives/migration.sql`.

### Correspondance packs → parcours

| Pack (code)                                                                 | Parcours ouvert                                 |
| --------------------------------------------------------------------------- | ----------------------------------------------- |
| AGENCE                                                                      | Gestion locative                                |
| SYNDIC                                                                      | Syndic de copropriété                           |
| PROMOTEUR                                                                   | Promotion et chantiers                          |
| INTEGRE (Opérateur intégré)                                                 | Les trois : Gestion locative, Syndic, Promotion |
| PATRIMOINE_ESSENTIEL, PATRIMOINE_PRO, PARTICULIER_GRATUIT, PARTICULIER_PLUS | Patrimoine                                      |

- Le module Patrimoine inclus dans un autre pack n'ouvre pas le parcours Patrimoine.
- Sans pack reconnu : parcours déduits des modules ouverts. À défaut : aucun parcours
  (`tracks: []`).

### Bloc commun « Mon agence » — 12 points

| Objectif                                                                | Points |
| ----------------------------------------------------------------------- | -----: |
| Compléter les coordonnées de l'agence (téléphone, e-mail, adresse)      |      3 |
| Ajouter le logo de l'agence                                             |      2 |
| Renseigner la raison sociale                                            |      1 |
| Déposer la signature et le cachet des documents                         |      1 |
| Inviter un premier collaborateur                                        |    2,5 |
| Renseigner les paramètres financiers (honoraires, TVA, n° contribuable) |    1,5 |
| Déclarer un compte bancaire ou une caisse                               |    0,5 |
| Ajouter un compte de réception des paiements (IBAN, mobile money)       |    0,5 |

### Parcours Syndic de copropriété — 100 points

| Étape                              | Objectif                                                           | Points |
| ---------------------------------- | ------------------------------------------------------------------ | -----: |
| Mon agence                         | (bloc commun)                                                      |     12 |
| La copropriété (40)                | Créer la première copropriété                                      |     10 |
|                                    | Ajouter les lots                                                   |     10 |
|                                    | Renseigner les tantièmes                                           |      6 |
|                                    | Rattacher les copropriétaires aux lots                             |     10 |
|                                    | Déposer un document de la copropriété (règlement, PV)              |      2 |
|                                    | Enregistrer un prestataire                                         |      2 |
| Budget et appels de fonds (27)     | Créer le budget de l'exercice                                      |      5 |
|                                    | Faire approuver le budget                                          |      4 |
|                                    | Émettre le premier appel de fonds                                  |     10 |
|                                    | Programmer les appels de fonds automatiques                        |      3 |
|                                    | Créer un fonds (travaux, réserve)                                  |      2 |
|                                    | Enregistrer un premier encaissement                                |      3 |
| Moyens de paiement (5)             | Déclarer le compte bancaire ou moyen de paiement de la copropriété |      2 |
|                                    | Déclarer un numéro de paiement mobile                              |    1,5 |
|                                    | Activer le paiement en ligne (compte marchand)                     |      1 |
|                                    | Configurer le prélèvement bancaire                                 |    0,5 |
| Assemblée générale et portail (16) | Planifier une assemblée générale                                   |      6 |
|                                    | Inscrire les résolutions à l'ordre du jour                         |      3 |
|                                    | Envoyer la convocation                                             |      3 |
|                                    | Ouvrir le portail aux copropriétaires                              |      4 |

### Parcours Gestion locative (pack Agence) — 100 points

| Étape                              | Objectif                                         | Points |
| ---------------------------------- | ------------------------------------------------ | -----: |
| Mon agence                         | (bloc commun)                                    |     12 |
| Le portefeuille (36)               | Enregistrer le premier bien                      |     10 |
|                                    | Enregistrer un propriétaire                      |      8 |
|                                    | Créer un mandat de gestion                       |      8 |
|                                    | Définir les honoraires de gestion                |      4 |
|                                    | Publier un bien                                  |      2 |
|                                    | Ajouter un contact au CRM                        |      4 |
| Les baux (30)                      | Enregistrer un locataire                         |      6 |
|                                    | Créer le premier bail                            |     12 |
|                                    | Activer le bail (signé)                          |      4 |
|                                    | Enregistrer le dépôt de garantie                 |      3 |
|                                    | Réaliser l'état des lieux d'entrée               |      3 |
|                                    | Personnaliser un modèle de document              |      2 |
| Encaissements et reversements (17) | Générer les premières échéances                  |      4 |
|                                    | Enregistrer un premier encaissement              |      6 |
|                                    | Effectuer un premier reversement au propriétaire |      5 |
|                                    | Éditer un relevé de gérance                      |      2 |
| Paiement en ligne et portails (5)  | Activer le paiement en ligne (compte marchand)   |      2 |
|                                    | Ouvrir le portail propriétaire                   |      2 |
|                                    | Configurer le prélèvement bancaire               |    0,5 |
|                                    | Envoyer un document en signature électronique    |    0,5 |

### Parcours Promotion et chantiers (pack Promoteur) — 100 points

| Étape                       | Objectif                                                                 | Points |
| --------------------------- | ------------------------------------------------------------------------ | -----: |
| Mon agence                  | (bloc commun)                                                            |     12 |
| Chantiers et lots (38)      | Créer le premier chantier                                                |     12 |
|                             | Ajouter les lots du programme                                            |     10 |
|                             | Établir le budget du chantier                                            |      6 |
|                             | Valider le budget                                                        |      4 |
|                             | Saisir un premier avancement                                             |      6 |
| Achats et fournisseurs (14) | Enregistrer un fournisseur                                               |      6 |
|                             | Émettre un bon de commande                                               |      8 |
| Stock (18)                  | Activer et paramétrer le stock                                           |      4 |
|                             | Créer un magasin ou un emplacement                                       |      3 |
|                             | Créer les articles                                                       |      5 |
|                             | Réaliser un premier inventaire                                           |      5 |
|                             | Inscrire un compteur à l'inventaire WhatsApp (si l'option est souscrite) |      1 |
| Commercialisation (18)      | Ajouter un prospect au CRM                                               |      4 |
|                             | Publier un bien à la vente                                               |      3 |
|                             | Enregistrer une première vente                                           |      8 |
|                             | Activer le paiement en ligne (compte marchand)                           |    1,5 |
|                             | Personnaliser un modèle de document                                      |    1,5 |

### Parcours Patrimoine (packs Patrimoine et Particulier) — 100 points

| Étape                      | Objectif                                               | Points |
| -------------------------- | ------------------------------------------------------ | -----: |
| Mon agence                 | (bloc commun ; retiré pour un espace particulier)      |     12 |
| Mon patrimoine (46)        | Enregistrer le premier bien détenu                     |     14 |
|                            | Ajouter un autre actif (placement, compte, véhicule…)  |      8 |
|                            | Renseigner la valeur d'un actif                        |      8 |
|                            | Déclarer un prêt                                       |      6 |
|                            | Créer une entité détentrice (SCI, holding)             |      4 |
|                            | Déposer un document patrimonial                        |      6 |
| Revenus et protection (22) | Mettre un bien en location                             |      8 |
|                            | Enregistrer un loyer encaissé                          |      4 |
|                            | Déclarer une police d'assurance                        |      6 |
|                            | Renseigner les échéances fiscales (plan de trésorerie) |      4 |
| Pilotage (20)              | Renseigner les hypothèses de rendement                 |      6 |
|                            | Créer un scénario de projection                        |      8 |
|                            | Ouvrir un accès à un tiers de confiance                |      6 |

Dans le parcours Promotion, « Saisir un premier avancement » (`promotion.chantier.avancement`,
6 points bruts) n'est pas applicable (`appliesTo: () => false`, `tracks/promoter.ts`) : la route
`recordSiteProgress` existe mais aucun écran web ne l'appelle, l'objectif serait inatteignable.
Il n'est pas renvoyé, et les autres objectifs du parcours sont ramenés à 100 (H9). À rétablir
quand l'écran de saisie existera : supprimer `appliesTo` et pointer `href` sur cet écran.

Somme de contrôle : bloc commun 12 ; chaque parcours 100, bloc « Mon agence » compris (poids
bruts ; la somme des poids applicables est ramenée à 100 par le moteur).

## API

### Lecture

`GET /api/tenants/:tenantId/onboarding` renvoie `{ success: true, data: OnboardingProgress }`.

- Gardes : `authenticate`, `requireTenantAccess`, `requireTenantCollaborator`. Aucune permission
  RBAC : tous les collaborateurs lisent. Les comptes de portail sont exclus.
- Lecture seule. Paramètres acceptés : `:tenantId` et `?fresh=1`.
- Ouverte quel que soit l'état de l'abonnement (essai, grâce, lecture seule) et aux espaces
  particuliers.
- Résultat brut (statuts et liens, sans libellé) mis en cache par agence pendant 30 s ; le rendu
  se refait à chaque requête. Le cache de l'agence est vidé à chaque écriture (`PUT`) : la lecture
  qui la suit recalcule immédiatement. `canManage` se calcule par utilisateur, hors cache.
- `?fresh=1` rejoint un calcul en cours encore valable, et reste sans effet (la valeur en cache est
  servie) si l'entrée a moins de 5 s (`ONBOARDING_FRESH_MIN_INTERVAL_MS`,
  `services/onboarding-service.ts`) : au plus un calcul toutes les 5 s par agence.
- Le cache et son invalidation vivent dans la mémoire d'un seul processus. Avec plusieurs
  instances de l'API, un objectif écarté ou réactivé peut mettre jusqu'à 30 s à apparaître sur
  une autre instance.

### Écriture

`PUT /api/tenants/:tenantId/onboarding/objectives/:objectiveKey`, corps `{ "skipped": boolean }`
(schéma zod strict). Réponse : `{ success: true, data: OnboardingProgress }` recalculé.

- Gardes : les mêmes, plus `requirePermission('TENANT_SETTINGS_EDIT')` (vérifié par le lot 0).
  Le seed ne l'accorde qu'à `TENANT_ADMIN` ; le titulaire d'un espace particulier reçoit aussi
  ce rôle à la création de son espace. `canManage` se calcule avec
  `hasPermission(userId, 'TENANT_SETTINGS_EDIT', tenantId)` (`services/permission-service.ts`).
- `objectiveKey` doit être une clé connue d'un parcours ouvert à l'agence, sinon `NotFoundError`.
  Aucun identifiant de base n'est reçu.
- Idempotente : écarter deux fois, ou réactiver un objectif non écarté, répond 200.
- Soumise aux règles d'abonnement habituelles (refusée en lecture seule).

### Réponse

Les types exacts sont dans `packages/api/src/lib/onboarding/types.ts`, recopiés à l'identique
côté web. Résumé :

| Type                      | Champs principaux                                                                                                                                            |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `OnboardingProgress`      | `percent` (moyenne, 1 décimale), `doneCount`, `totalCount` et `completed` (hors écartés), `canManage`, `nextObjectives` (3 au plus), `tracks`, `generatedAt` |
| `OnboardingTrackView`     | `key` (`AGENCY`, `SYNDIC`, `PROMOTER`, `PATRIMOINE`), `label`, `packs`, `percent`, `doneCount`, `totalCount`, `stages`                                       |
| `OnboardingStageView`     | `key`, `label`, `pointsTotal`, `pointsEarned`, `objectives`                                                                                                  |
| `OnboardingObjectiveView` | `key` (stable, `agence.*` pour le bloc commun), `label`, `description`, `points` (0 si écarté), `status`, `href`                                             |
| `OnboardingNextObjective` | `OnboardingObjectiveView` + `trackKey`, `trackLabel`, `stageLabel`                                                                                           |

`status` vaut `DONE`, `TODO` ou `SKIPPED` (écarté, « non concerné »). Le web traite toute valeur
inconnue comme neutre (ni faite ni à faire), sans planter.

### Moteur (`packages/api/src/lib/onboarding/`)

Règles :

- `percent` d'un parcours = somme des poids bruts des objectifs faits ÷ somme des poids bruts
  des objectifs applicables non écartés × 100, arrondi à l'inférieur à une décimale ; 100 si tout
  est fait, sinon 99,9 au plus. Parcours entièrement écarté : 100.
- `percent` global = moyenne des `percent` des parcours, même arrondi ; 100 seulement si tous les
  parcours sont à 100.
- `points` renvoyé = poids brut × 100 ÷ somme des poids applicables, arrondi à 2 décimales.
  Écarté : 0. Dès qu'un objectif n'est pas applicable ou est écarté (extension WhatsApp absente,
  avancement de chantier masqué), les points effectifs ne sont plus ronds (« 12,1 / 38,4 points »
  pour le bloc commun et une étape) : c'est voulu, la règle ci-dessus est gardée.
- Un parcours sans aucun objectif applicable n'est pas renvoyé ; `completed` vaut `true` quand au
  moins un parcours est renvoyé et qu'aucun objectif n'est à faire (donc aussi quand tout est
  écarté, avec `doneCount` à 0).
- Objectif écarté : si sa détection est vraie, il reste `DONE` et compte normalement. Sinon il
  est `SKIPPED`, sort du dénominateur, et n'apparaît pas dans `nextObjectives`.
- Un objectif non applicable (`appliesTo` faux) n'est pas renvoyé. Un objectif écarté l'est,
  pour pouvoir le réactiver.
- Une détection qui échoue (exception) vaut « TODO », se journalise, et ne fait jamais tomber
  la route.
- Toute requête de détection nomme `tenantId` (ou `tenant_id`, ou la relation parente pour un
  modèle enfant) : la garde Prisma ne doit émettre aucun avertissement.
- Les packs incluent les extensions actives : `getEntitlements().packs` ne porte que les packs,
  le moteur y ajoute les extensions (ex. `EXT_INVENTAIRE_WHATSAPP`).
- Sans pack reconnu : parcours déduits des modules ouverts ; à défaut `tracks: []`.

Règles de détection partagées (`shared-detections.ts`) : un même objectif suit une seule règle
dans tous les parcours qui le portent, pour qu'il ne soit jamais « fait » dans l'un et « à
faire » dans l'autre. Les clés, libellés et poids restent dans chaque parcours.

- **Modèle de document personnalisé** : un modèle actif de l'agence, dont l'auteur est membre de
  l'agence ET dont le nom ne finit pas par « (Par défaut) ». Les modèles livrés, copiés d'office
  dans l'agence, ne comptent jamais (H8).
- **Paiement en ligne** : compte marchand actif, en mode réel (`LIVE`), avec identifiant marchand
  et clé enregistrés. Pour l'agence (Gestion locative, Promotion) : `PaymentGatewayConfig` ; pour
  la copropriété (Syndic) : `SyndicPaymentGatewayConfig`, table propre à la copropriété. Un compte
  en mode simulateur ne crédite pas l'objectif (H10).
- **Prélèvement bancaire** : créancier actif de la portée (loyers `RENTAL_LEASE`, charges
  `SYNDIC_LOT`), ou à défaut un premier mandat de cette portée (H4).
- **Contact CRM** : un contact quelconque de l'agence, partagé entre Gestion locative et Promotion.
- Restent distincts : les encaissements (loyer ou charges) et la publication (tout bien en
  Gestion locative, bien à la vente en Promotion).

Organisation du code :

| Fichier                 | Rôle                                                                                                                                |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `types.ts`              | Types partagés des vues et des définitions, dont `skippedKeys` dans le contexte                                                     |
| `context.ts`            | `createOnboardingContext` (mémoïsation et `skippedKeys`), `exists`, `atLeastOne`, `isFilled`, `tenantHref`, `hasPack`, `hasFeature` |
| `skipped-objectives.ts` | `loadSkippedKeys` (lecture), `skipObjective`, `unskipObjective` (écritures)                                                         |
| `shared-detections.ts`  | Règles de détection partagées entre parcours (voir ci-dessus)                                                                       |
| `registry.ts`           | `tracksForTenant` : choisit les parcours selon les packs et les modules                                                             |
| `track-validation.ts`   | `validateTrack` : contrôle qu'un parcours totalise 100 et que les clés sont uniques                                                 |
| `tracks/common.ts`      | `agencyCommonStage` : bloc « Mon agence »                                                                                           |
| `tracks/agency.ts`      | `agencyTrack` : Gestion locative                                                                                                    |
| `tracks/syndic.ts`      | `syndicTrack` : Syndic de copropriété                                                                                               |
| `tracks/promoter.ts`    | `promoterTrack` : Promotion et chantiers                                                                                            |
| `tracks/patrimoine.ts`  | `patrimoineTrack` : Patrimoine                                                                                                      |

Traduction : chaque libellé est `() => t('Texte français')`, jamais `t()` au niveau du module
ni un argument non littéral. `npm run i18n:extract -w @immotopia/api` recense les textes, et
`t()` est appelé à chaque requête dans la langue demandée. Préfixes des clés d'objectif :
`agence.`, `locatif.`, `syndic.`, `promotion.`, `patrimoine.`.

## Web

- Services : `getOnboardingProgress(tenantId)` et `setOnboardingObjectiveSkipped(tenantId,
objectiveKey, skipped)`, ce dernier sur le `PUT`, qui renvoie l'avancement recalculé. Fichier
  `apps/web/src/services/onboarding-service.ts`.
- Carte `apps/web/src/components/onboarding/OnboardingCard.tsx`, chargée en `React.lazy` en haut de
  `pages/Dashboard.tsx` (avant `PinnedAnalyses`). Elle affiche l'anneau avec le pourcentage,
  « n objectifs sur m », trois prochaines étapes avec « Faire maintenant », le lien « Voir tous
  les objectifs » et « Masquer » (mémorisé dans le navigateur, par agence et par utilisateur).
  À 100 % : message de félicitations, puis la carte ne revient plus une fois masquée.
- Page `apps/web/src/pages/onboarding/OnboardingPage.tsx`, route `/tenant/:tenantId/demarrage`,
  entrée de menu « Objectifs de démarrage » : groupe-feuille `demarrage` (`navigation/model.tsx`),
  zone « Plus », section paramétrage, conservée dans le menu réduit d'un espace particulier
  (`navigation/particulier.tsx`).
- La carte, la page et l'entrée de menu sont visibles par tous les collaborateurs (aucune
  permission exigée, aucune exigence dans `MENU_REQUIREMENTS`). Un 403 de l'API masque la carte
  sans message d'erreur.
- Affichage : le pourcentage est arrondi à l'entier inférieur (99,96 reste « 99 % ») ; 100 %
  n'apparaît que lorsque tout est fait (`completed`).
- Parcours entièrement écarté (`totalCount` à 0) : pastille « Non concerné » à la place du
  pourcentage, sur la carte et sur la page.
- Félicitations seulement si `completed` et `doneCount > 0`. Quand tout est écarté, l'API renvoie
  `completed: true` avec `doneCount: 0` : la carte affiche « Aucun objectif à atteindre pour le
  moment. », sans félicitations ni mémorisation « terminé ».
- « Faire maintenant » n'apparaît que pour un chemin interne (filtre `internalHref`, sur la carte
  et sur la page) et jamais sur un objectif écarté (H7).
- Actions, si `canManage` : « Non concerné » sur chaque objectif à faire, avec une confirmation
  courte ; « Réactiver » sur chaque objectif écarté. Un objectif écarté s'affiche atténué, avec
  l'étiquette « Non concerné », sans points ni « Faire maintenant ». Sans `canManage`, aucune de
  ces actions n'apparaît.
- Pour un espace particulier (pas de tableau de bord), la même carte est posée en haut de
  l'écran d'arrivée du patrimoine.

## Règles de sécurité

- Une seule écriture en base : la table `onboarding_skipped_objectives`, par la route `PUT`.
  Aucune notification.
- L'écriture ne reçoit aucun identifiant de base. Seule la clé `objectiveKey` est acceptée, et
  elle doit appartenir à un parcours ouvert à l'agence.
- Chaque lecture et chaque écriture nomme `tenantId` : `findMany({ where: { tenantId } })`,
  `createMany({ data, skipDuplicates: true })`, `deleteMany({ where: { tenantId, objectiveKey } })`.
  Pas de `findUnique` ni d'`upsert` sur la clé composite : la garde tenant de `main` ne la
  reconnaît pas encore.
- Chaque requête de détection est filtrée par l'agence : `tenantId`, `tenant_id`, ou la relation
  parente pour un modèle enfant ; `id` pour le modèle `Tenant`.
- Jamais d'`include` sur `User` : toujours un `select` explicite. `skippedByUserId` est un simple
  identifiant, sans relation vers `User`.
- Une détection en échec vaut « à faire » et ne fait pas tomber la route.
- Permissions : lecture sans RBAC (tous les collaborateurs, hors portails) ; écriture
  `TENANT_SETTINGS_EDIT`.
- Le contrôleur lit l'agence uniquement dans le contexte posé par `requireTenantAccess` (403
  sinon), jamais dans le chemin.
- À noter, sans correction : les liens `href` portent des identifiants d'objets de la même agence
  (bail, bien, copropriété, chantier), visibles par tout collaborateur (H7). `skipped_by_user_id`
  n'a pas de clé étrangère et n'est jamais renvoyé par l'API.

## Hors périmètre

- Seuils autres que l'existence (H4), par exemple un nombre minimal de lots.
- Écriture en base autre que la table `onboarding_skipped_objectives`, et notifications.
