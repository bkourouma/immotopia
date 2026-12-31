# Plan — rendre l'assistant ImmoCopilot robuste

Proposition du 2026-12-28, à valider. Constats lus dans le code de `main`
(`04a0d8d1b`), dossier `packages/api/src/lib/ai/`. Rien n'est modifié.

## Objectif

L'assistant répond à toute question portant sur une donnée de l'agence
présente en base, sans demander de précision quand il peut répondre, dans la
limite des droits de l'utilisateur connecté. Il reste en lecture seule pour
ces questions ; les écritures gardent leur accord explicite.

## Pourquoi il cale aujourd'hui

| #   | Constat                                                                                                                                                                                                                       | Où                                                        |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| 1   | Une liste rend 10 lignes au plus, puis l'assistant propose de « continuer ».                                                                                                                                                  | `tools/tool-utils.ts` (`MAX_TOOL_ITEMS = 10`)             |
| 2   | 13 collections seulement ont un outil de liste direct. Le schéma compte 290 modèles.                                                                                                                                          | `tools/registry.ts`, `system-prompt.ts`                   |
| 3   | Le reste passe par un catalogue de 342 routes de lecture. 198 exigent un identifiant dans le chemin : l'assistant doit d'abord trouver le parent, sinon il le demande.                                                        | `gateway/catalog.generated.json`                          |
| 4   | Les résumés du catalogue sont le chemin recopié en anglais (« rental / leases / {leaseId} / deposit »). La recherche exige que tous les mots soient présents. Une question en français ne trouve rien.                        | `gateway/catalog.ts`, `gateway/catalog-builder.ts`        |
| 5   | Les filtres acceptés par une route ne sont pas décrits : l'assistant les devine.                                                                                                                                              | `gateway/catalog-builder.ts`                              |
| 6   | Une réponse de route est réduite à 12 000 caractères, 50 éléments au mieux, 2 au pire. Aucun comptage ni total côté serveur : « combien », « total » et « tous » sont faux ou partiels dès que la liste est longue.           | `gateway/sanitize.ts`                                     |
| 7   | La lecture SQL ne connaît que deux vues (encaissements, échéances), 4 à 6 colonnes, sans jointure, et n'existe que si `AI_ASSISTANT_SQL_URL` est posée.                                                                       | `assistant-sql.ts`, `access-scope.ts`                     |
| 8   | Les consignes poussent à questionner : « Si une information manque, demande-la », « Si plusieurs résultats correspondent, demande lequel utiliser ». Plusieurs analyses exigent une copropriété, une année, un bail, un bien. | `system-prompt.ts`, schémas des outils                    |
| 9   | 12 appels d'outils par question, effort « low » par défaut. Au-delà : « Reformulez-la plus simplement ».                                                                                                                      | `orchestrator.ts`, `config/env.ts`                        |
| 10  | Aucune mesure : les tests tournent avec un faux fournisseur, aucune banque de questions n'est jouée avec un vrai modèle. Les pouces et le résultat de chaque tour sont stockés mais pas exploités.                            | `__tests__`, `AssistantTurn`, `AssistantResponseFeedback` |

Non vérifié : les réglages réels de la production (modèle, effort, lecture SQL
active ou non) et les questions réellement en échec chez les clients.

## Principe retenu

Une **couche de données de lecture** qui couvre tout le schéma, plutôt qu'un
outil de plus par question :

- un registre déclaratif par module : entité, colonnes exposées, libellés
  français, relations, permission exigée ;
- une vue par entité dans le schéma `assistant_read`, filtrée sur l'agence par
  la base elle-même (mécanisme déjà en place pour les deux vues actuelles :
  rôle en lecture seule, `security_barrier`, délai de 2 s) ;
- un moteur de requête élargi (jointures entre vues déclarées, comptages,
  sommes, regroupements, dates, recherche de texte) qui recompile toujours la
  requête, sans jamais transmettre le SQL du modèle ;
- un test de couverture : tout modèle rattaché à une agence est soit exposé,
  soit exclu avec un motif écrit.

Les outils métier existants restent prioritaires (leurs règles de calcul sont
validées) ; la couche de données prend le relais dès qu'ils ne couvrent pas la
question ; le catalogue de routes reste le dernier recours.

## Lots

### Lot 0 — Mesurer (fondations)

- Banque de 150 à 200 questions en français, par module, dont les demandes de
  liste et de total qui échouent aujourd'hui, avec la réponse attendue sur la
  base de démonstration.
- Banc d'évaluation : joue la banque avec un vrai modèle, classe chaque
  réponse (juste, partielle, question posée en retour, fausse, erreur).
- Résultat de chaque tour enrichi d'une catégorie (précision demandée, outil
  en échec, trop d'étapes), sans contenu de conversation.
- Livré : le score de départ, qui sert de référence aux lots suivants.

### Lot 1 — Répondre d'abord (sans toucher au schéma)

- Consignes réécrites : répondre avec une hypothèse annoncée (toutes les
  copropriétés, l'année en cours, tous les statuts) ; ne questionner que pour
  une écriture ou quand deux lectures donnent des résultats contradictoires.
- Nom ambigu : répondre pour tous les résultats trouvés, ou afficher les
  candidats avec la réponse du plus probable.
- Listes : 100 lignes par page dans le tableau affiché, total toujours
  annoncé, suite chargée sans nouvelle question.
- Paramètres obligatoires des analyses (copropriété, année, bien, bail)
  rendus facultatifs avec un défaut « tout ».
- Budget d'étapes relevé de 12 à 20, message de dépassement qui rend ce qui a
  été trouvé.

### Lot 2 — Catalogue lisible

- Résumés français rédigés, synonymes métier (quittance, loyer, impayé,
  syndic…), filtres de chaque route décrits à partir de ses schémas.
- Recherche tolérante : un mot suffit, classement par pertinence, français et
  anglais.
- Outil de recherche universelle par nom ou référence, qui rend
  l'identifiant : plus aucun identifiant demandé à l'utilisateur.

### Lot 3 — Couche de données : registre et vues (fondations, migration)

- Registre déclaratif, générateur de vues, migration, rôle de lecture étendu.
- Exclusions par construction : mots de passe, jetons, secrets, messagerie
  privée, sessions.
- Test de couverture du schéma.

### Lot 4 — Moteur de requête

- Jointures entre vues sur les clés déclarées, `COUNT DISTINCT`, `MIN`, `MAX`,
  `HAVING`, `IN`, `BETWEEN`, `IS NULL`, recherche de texte, découpage par
  mois et par année, pagination.
- Permission vérifiée pour chaque vue citée.
- Outil de description des données (tables, colonnes, libellés, valeurs
  possibles).
- Jusqu'à 1 000 lignes dans le tableau affiché et l'export ; le modèle n'en
  lit qu'un résumé.
- Relecture de sécurité dédiée avant fusion.

### Lot 5 — Couverture par module (lots parallèles)

Gestion locative ; biens, mandats et CRM ; finance et trésorerie ; syndic ;
patrimoine ; chantiers et stock ; maintenance ; administration (utilisateurs,
rôles, journal). Chaque lot livre ses vues, ses libellés et 20 questions de la
banque qui passent.

### Lot 6 — Filets et recette

- Réponse partielle toujours signalée, avec l'export complet proposé.
- Écran super-admin des questions restées sans réponse, par thème.
- Recette dans le navigateur sur la démo, traductions, classeur des
  fonctionnalités.

## Ordre

Lot 0, puis lots 1 et 2 en parallèle (gain visible tout de suite), puis lot 3,
lot 4, lots 5 en parallèle, lot 6. Les lots 3 et 4 portent le risque de
sécurité : isolation entre agences et colonnes sensibles.

## Décisions attendues

| Id  | Question                                                                | Option prudente proposée                                                         |
| --- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| D1  | L'assistant voit-il toute l'agence ou seulement ce que le rôle permet ? | Ce que le rôle de l'utilisateur permet.                                          |
| D2  | Données exclues en plus des secrets                                     | Messagerie privée et pièces d'identité exclues ; IBAN visible comme aujourd'hui. |
| D3  | Évaluation avec un vrai modèle et effort « medium » par défaut          | Dépense à autoriser ; rien n'est lancé sans accord.                              |
| D4  | Portails (propriétaire, locataire, copropriétaire) et super-admin       | Hors périmètre de ce chantier.                                                   |
