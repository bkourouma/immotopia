# Passation de session

Carnet de reprise entre sessions d'agents. **Lire en premier** en début de
session ; **mettre à jour sans l'annoncer** avant de conclure tout tour en
plusieurs étapes (règle posée dans AGENTS.md et CLAUDE.md).

## Mode d'emploi

- Une section par branche, la plus récente en haut. Réécrire la section de sa
  branche au lieu d'empiler des entrées : ce fichier décrit l'état présent, pas
  l'historique (l'historique, c'est `git log`).
- Supprimer la section d'une branche une fois fusionnée dans `main`.
- Dates absolues (`2026-09-27`), jamais « hier ».
- Chaque worktree a sa copie : en cas de conflit à la fusion, garder les deux
  sections de branche, elles sont indépendantes.
- Pas de secret, pas de donnée personnelle, pas de contenu de `.env`.

Modèle de section : voir le bloc « Modèle de section » plus bas.

## ImmoCopilot : prévision des encaissements locatifs — `feat/assistant-prevision-encaissements` (2027-01-02)

**Fait** — Outil `rental_forecast` (`packages/api/src/lib/ai/tools/rental-forecast.ts` et `rental-forecast-compute.ts`) : par mois et par devise, dû contractuel, scénario central (× taux d'encaissement observé sur 12 mois clos, hors pénalités) et scénario prudent (baux arrivant à terme non reconduits). L'échéance enregistrée l'emporte, sinon projection par `buildInstallmentForPeriod`. Table rejouable, hypothèses dans la provenance, aucune donnée personnelle. Branché partout où l'est `rental_due_comparison` (registre, contrats, rejeu, sources, catalogue, prompt, historique des jeux d'outils ; web : libellé, icône, suggestion). Spec 022 §9 et classeur (1 447 sous-fonctionnalités, ligne rejouée sur la version de `main` après la fusion de #326) à jour. PR #324 (`a9ff886f7`), ouverte empilée sur #323 puis recalée sur `main` quand #323 a été fusionnée (`f9100d50f`). Vérifié en local : typecheck, 80 suites jest `ai.*`/`i18n*` (3 329 tests, dont 33 pour l'outil), 31 fichiers vitest copilot, `check:architecture`, `wiki:check`, `i18n:check`. Relectures `code-reviewer` et `security-auditor` faites, constats corrigés (un bloquant : bail finissant avant le premier mois prévu écarté à tort).

**Reste** — Fusionner #324 (accord de Baba), rien de ce lot n'est déployé. Lire la CI de #324 : le cas d'étanchéité `rental_forecast` d'`isolation.test.ts` n'a jamais tourné sur une base (aucune base de test accessible sur le poste). Pas de recette navigateur (démo figée sur le lot de #307), aucun essai avec un vrai modèle, traductions non relues. Confirmé par Baba le 02/01 : baux arrivant à terme reconduits dans le scénario central, taux sur 12 mois clos, date de déménagement sans résiliation qui arrête la projection (la facturation ne la lit pas). Encore à confirmer : pas d'hypothèse de relocation, mois de fin déjà facturé au prorata gardé tel quel. Correction automatique de la CI activée sur #324 à sa demande ; fusion non demandée. Hors lot : pas de limiteur dédié sur les routes qui rejouent une analyse (partage, épinglée, téléchargement). Vus en passant sur le relevé d'un compte locataire, non traités : trois lignes par paiement, libellés « Loyer d'aout / de decembre » sans accents.

**Pièges** — Le checkout principal est resté sur une vieille branche : y lire l'assistant donne neuf outils au lieu d'environ 55, lire `origin/main`. Un titre d'analyse est conservé au rejeu (`artifact-replay.ts`) : celui d'une analyse en fenêtre glissante ne doit pas porter de dates. `i18n:extract --prune` sur l'API retirerait 95 textes de `dataset-catalog.ts` que l'extraction ne reconnaît pas. Après un commit, `git status` marque les fichiers reformatés comme modifiés : fins de ligne seules (`git diff --quiet` rend 0). Worktree `.claude/worktrees/assistant-prevision` : trois jonctions `node_modules` vers `sleepy-babbage-debd23`, à retirer avec `cmd /c rmdir` avant tout `git worktree remove`.

## ImmoCopilot : « Créer un graphique » depuis un tableau — 2027-01-02 (`feat/assistant-creer-graphique`)

**Fait** — Bouton dans le panneau de résultat (`ArtifactTableChart.tsx`, calcul pur `utils/copilot-artifact-chart.ts`) : proposition automatique, puis présentation, regroupement, valeur, calcul et devise au choix. Tout se calcule dans le navigateur ; `totals` et `within` des colonnes sont maintenant gardés côté web. Étiquettes d'abscisses de `ArtifactChart` sautées quand elles ne tiennent pas. Vérifié : 57 fichiers / 853 tests web, tsc, ESLint, i18n, wiki, et rendu dans un navigateur sur une page d'essai à données fictives (retirée).

**Reste** — Relecture et fusion de la PR, puis staging, sur accord de Baba. Non vu à l'écran : page Assistant connectée, arabe, téléphone. Graphique non enregistré côté serveur.

**Pièges** — Le classeur de fonctionnalités est aussi modifié par la PR 324 : conflit binaire, rejouer l'ajout de ligne sur la version fusionnée. Worktree `.claude/worktrees/assistant-graphique` : trois jonctions `node_modules` à retirer avec `cmd /c rmdir` avant suppression.

## Même argent pris deux fois : un seul ordre de verrous pour les paiements — `fix/verrou-avances-campagne` (2026-12-31)

**Fait** — Reproduit sur PostgreSQL, rouge puis vert : la campagne de facturation, l'encaissement d'un dépôt de garantie et l'annulation d'un règlement lisaient un montant ou un état qu'une autre transaction était en train de changer (même avance pour un loyer et un dépôt, règlement annulé imputé, Brouillon réglé deux fois, dépôt restitué sans encaissement, mouvement de dépôt emporté par la suppression du bail) ou finissaient en interblocage. Ordre commun, en tête de `lib/finance/ledger-locks.ts` : paiement → dépôt → bail → échéances → compte du locataire → comptes d'associés. L'approbation d'une déclaration et le constat d'un prélèvement prennent le bail et ses échéances AVANT de créer le paiement. Délais portés à 30 s (`LEDGER_TRANSACTION_OPTIONS`). Avec `allocatePaymentTx` face à la campagne, la double imputation ne s'est PAS reproduite : attente ou interblocage. 26 cas dans `integration/ledger-concurrence.test.ts`. Suite des PR #315 et #321, fusionnées ; contient aussi le test `isolation-assistant-registry` rendu déterministe (`4b58285c3`). Aucune migration.

**Reste** — PR #322 (`ed463838e`) à fusionner par la session superviseur, rien n'est déployé. Données existantes non corrigées : requête de constat en lecture seule dans la PR. Vus à la lecture, non traités : le rejet tardif d'un prélèvement (`direct-debit/returns/lines.ts`) prend le compte avant l'échéance quand le règlement n'a pas été affecté ; une déclaration déposée pendant la suppression du bail peut finir en interblocage (rien d'écrit à tort) ; `installmentId` d'un mouvement de dépôt n'est contrôlé que sur l'agence, pas sur le bail.

**Pièges** — `FOR UPDATE` obligatoire sur les paiements et les dépôts : `FOR NO KEY UPDATE` n'attend pas qui ne les désigne que par une clé étrangère. Le dépôt se prend avant le bail (`updateLease` le fait déjà) : l'inverse crée un cycle. Un test qui simule Prisma et lance la campagne doit déclarer `$queryRaw`. Ports de base jetable partagés entre sessions (15439, 15447) : port libre au hasard, utilisateur propre, `show data_directory` avant d'écrire.

## Solde d'un compte de lot faux après deux mouvements simultanés — `fix/verrou-solde-compte-lot` (2026-12-31)

**Fait** — Anomalie reproduite sur PostgreSQL : une pénalité, une remise, un ajustement ou un rapprochement qui croise un autre mouvement du même lot effaçait l'un des deux du solde (`owner_accounts.balance`). Deux règlements, ou un règlement et un appel, étaient déjà protégés par le verrou du lot (`lockLotTx`). Le compte se verrouille maintenant dans `appendOwnerAccountTransactionTx` (`lockLotAccountTx`, `lib/finance/ledger-locks.ts`). Test `integration/owner-account-concurrence.test.ts` (10 cas, joué par `npm run test:isolation`). Aucune migration.

**Reste** — PR #321 fusionnée le 31/12. Rien n'est déployé. Soldes déjà faux : non corrigés, requête de constat à mettre dans la PR (ci-dessous). Défauts voisins lus, non reproduits : (1) interblocage possible entre un appel sur plusieurs lots dont l'avance émet une quittance (il tient le compteur `syndic_receipt_sequences`, puis demande le lot suivant ou les fonds) et un règlement simultané ; (2) `deleteSyndicateLotByTenant` peut effacer en cascade un ajustement au crédit validé pendant la suppression du lot.

```sql
SELECT s.tenant_id, s.name AS copropriete, l.lot_number AS lot, a.id AS compte,
       a.balance AS solde_affiche, COALESCE(m.somme, 0) AS somme_mouvements,
       a.balance - COALESCE(m.somme, 0) AS ecart, COALESCE(m.nombre, 0) AS mouvements
FROM owner_accounts a
JOIN syndicates s ON s.id = a.syndicate_id
JOIN syndicate_lots l ON l.id = a.lot_id
LEFT JOIN (
  SELECT account_id, SUM(COALESCE(debit, 0) - COALESCE(credit, 0)) AS somme, COUNT(*) AS nombre
  FROM owner_account_transactions GROUP BY account_id
) m ON m.account_id = a.id
WHERE a.balance <> COALESCE(m.somme, 0)
ORDER BY s.tenant_id, s.name, ABS(a.balance - COALESCE(m.somme, 0)) DESC;
```

**Pièges** — L'`upsert` de `ensureOwnerAccountForLotTx` (`update: {}`) ne verrouille PAS la ligne d'un compte existant. Un test qui simule Prisma et écrit au compte d'un lot doit déclarer `$queryRaw` ; `createFakePrisma` rend `[]` pour toute requête brute autre que le compteur de quittances. PostgreSQL qui refuse de démarrer avec « error code 1455 » : mémoire virtuelle du poste épuisée.

## Prêts en défaut : suppression d'un bien et dossier PDF — `fix/prets-en-defaut-suppression-dossier` (2026-12-31)

**Fait** — Deux oublis reproduits par des tests puis corrigés avec `OUTSTANDING_LOAN_STATUSES` : `deleteProperty` refuse (409) un bien dont le seul prêt est en défaut (message traduit fr/en/ar) ; le PDF patrimoine liste les prêts actifs ou défaillants avec leur statut sous « Emprunts en cours » (avant : « Emprunts actifs »). Aide intégrée et quatre lignes du classeur à jour. Aucune migration.

**Reste** — PR ouverte, à jour de la PR #316, fusion autorisée par Baba dès CI verte ; rien n'est déployé. Non vérifié sur PostgreSQL ni à l'écran ; arabe à relire. Biens déjà supprimés avec un prêt en défaut : non recherchés. Décisions métier non prises : ratios et rendement, plan de trésorerie, portail propriétaire, accès tiers et alerte d'échéance ne lisent que les prêts actifs.

**Pièges** — Le classeur se fusionne à la main : reprendre celui de `main`, réappliquer les cellules, `npm run wiki:export`. Ses cellules sont des `inlineStr` à entités numériques (`&#234;`), sans `sharedStrings.xml`.

## ImmoCopilot robuste : questions libres sur toutes les données (`orch/2026-12-28-assistant-robuste`) — 2026-12-28

**Fait** — L'assistant répond d'abord, annonce ce qu'il coupe et répond aux questions libres par `describe_data`, `query_data` et `find_records` : registre `packages/api/src/lib/ai/data-layer/` (239 vues du schéma `assistant_read`, 83 modèles exclus avec motif), moteur `data-layer/query/` (SQL du modèle analysé puis reconstruit à paramètres liés), règle des totaux (`README.md` du registre), écran super-admin « Qualité de l'assistant », banc d'évaluation de 192 questions, textes en cinq langues, aide et classeur. Une seule migration : `20261228120000_assistant_read_data_layer`.

**Reste** — Fusion de la PR #316 autorisée par Baba le 31/12 dès CI verte ; hypothèses H1 à H13 à confirmer (liste dans la PR) ; évaluation avec un vrai modèle, qui coûte de l'argent et n'a PAS été lancée. Les tableaux des outils anciens (arriérés, soldes) ne portent pas encore la nature de leurs colonnes.

**Pièges** — Au déploiement, jouer `packages/api/scripts/provision-assistant-reader.sql` EN ADMINISTRATEUR juste après les migrations, et de nouveau après toute restauration : sinon les outils SQL répondent 503. Un `AI_MAX_TOOL_ROUNDS=12` posé à la main annule la nouvelle valeur (20). Un nouveau modèle Prisma doit être décrit ou exclu dans le registre, et ses libellés traduits en cinq langues (tests bloquants). Un libellé français à double sens (« Pièces », « Sortie ») prend la traduction de l'autre écran : choisir un texte distinct. Le rôle `immotopia_assistant_reader` est commun à toutes les bases d'un serveur PostgreSQL : jouer les suites d'isolation l'une après l'autre. Le JS critique du web n'a plus qu'environ 270 octets de marge.

## Déclarations de paiement : preuve et fiches retirées — `fix/declarations-paiement-exces-donnees` (2026-12-30)

**Fait** — PR #319, à la suite de #317. `GET .../rental/payment-declarations` et `/:declarationId` (`RENTAL_PAYMENTS_VIEW`) lisent un `select` explicite (`lib/rental/declared-payment/declaration-read-select.ts`) : plus de `proof_file_url`, plus de bail ni de `TenantClient` entiers. L'écran affiche le bouton de preuve sur `view.hasProof`. Vaut pour tous les rôles.

**Reste** — PR #319 fusionnée le 31/12 (`f9fbe74fa`) ; écran non rejoué dans un navigateur.

**Déploiement** — Le staging sert `e61b2b289` (PR #308 à #314 et #317) depuis le 30/12 à 16:02 UTC, exécution GitHub 52785247197, demandée par Baba : ni migration ni variable nouvelle. Contrôlé par la session qui l'a lancé : `/health` et `/` en 200, chunk d'entrée changé ; aucun écran connecté rejoué. Production non touchée.

**Pièges** — Une nouvelle colonne de `RentalPaymentDeclaration` n'apparaît plus d'elle-même dans ces réponses : l'ajouter au `select` si un écran en a besoin.

## Plateforme et paiements : blocs selon les droits — `fix/plateforme-paiement-exces-donnees` (2026-12-29)

**Fait** — `PLATFORM_TENANTS_VIEW` n'ouvre plus que l'identité d'une agence : `GET /api/admin/tenants`, `/:tenantId/stats` et `/:tenantId/activity` ne rendent modules et abonnement qu'avec `PLATFORM_MODULES_VIEW` et `PLATFORM_SUBSCRIPTIONS_VIEW` (bloc absent sinon ; filtres `plan`, `nearLimit`, `module` refusés en 403) ; `/:tenantId/subscription` ne rend les factures qu'avec `PLATFORM_INVOICES_VIEW`. Règle commune dans `services/platform-block-access.ts`, super-admin inchangé. Liste et fiche des paiements de loyer : `PAYMENT_READ_SELECT` (`lib/rental/payment-read-select.ts`), sans fiche locataire, notes du bail ni charge brute du prestataire, pour tous.

**Reste** — #317 fusionnée dans `main` le 30/12 (`e61b2b289`), en staging depuis le même jour ; écrans non rejoués dans un navigateur. Préexistant, relevé par la revue de sécurité, non corrigé : `?plan=` et `?module=` de la liste des agences acceptent une chaîne libre et une erreur Prisma peut ressortir en 400 ; `/api/admin/statistics` rend des totaux d'abonnements avec `PLATFORM_TENANTS_VIEW` ; générateur de documents, décision produit (section suivante).

**Pièges** — Preuve « rouge » en remettant l'ancien code sur le disque : committer avant, car un arrêt de l'application laisse l'ancien code en place.

## Prêts en défaut comptés dans la valeur nette — `fix/valeur-nette-prets-en-defaut` (2026-12-28)

**Fait** — La règle du 16/12 (P5 de `docs/recette/patrimoine/ANOMALIES.md`, spec 023 FR-005) comptait les prêts `ACTIVE` et `DEFAULTED` dans le calcul, mais quatre chargements ne lisaient que `ACTIVE` : valeur nette et historique, dette restante par actif, détail des dettes de l'export, projection. Tous passent par `OUTSTANDING_LOAN_STATUSES` (`lib/patrimoine/assets/net-worth.ts`). La simulation propose aussi de rembourser une dette en défaut. Aide intégrée (fr/en/ar) et textes de l'assistant corrigés : ils disaient l'inverse. Aucune migration.

**Reste** — PR à relire, non fusionnée, rien déployé, pas de recette navigateur, relecture de l'arabe. Classeur des fonctionnalités : quatre cellules corrigées ; d'autres branches ouvertes le modifient aussi, conflit binaire à prévoir (reprendre la base, réappliquer, `wiki:export`). Volontairement inchangés, faute de règle dans la spec : plan de trésorerie, rendement et ratios (R6), portail propriétaire, accès tiers, alerte d'échéance. Défauts voisins à traiter à part : un bien dont le seul prêt est en défaut se supprime sans blocage (`property-service.ts`), et le dossier PDF d'un bien omet ce prêt (`export/pdf.ts`).

**Pièges** — Un test du calcul pur ne voit pas un filtre trop étroit dans le `where` : tester par le service.

## Réponses d'agence et de clients : trois excès de données — `fix/tenant-reponses-exces-donnees` (2026-12-28)

**Fait** — Empilée sur la PR #308 (section suivante), dont elle ferme trois des défauts restants. (1) `PATCH /api/tenants/:tenantId` et les réponses plateforme (modification, suspension, activation, liste) rendent `TENANT_RECORD_SELECT`, sans clé de signature ni de cachet ; `responseSanitizer` les retirait déjà des réponses JSON, la fuite n'était donc pas ouverte. (2) `GET /api/tenants/:tenantId/clients` exige `PROPERTIES_CREATE`, `PROPERTIES_EDIT`, `CRM_DEALS_EDIT` ou `RENTAL_LEASES_EDIT` (`lib/rbac/tenant-clients-access.ts`) et rend id, compte, type, nom et e-mail ; le bloc `clients` de la fiche d'agence suit la même règle. (3) `GET /api/admin/tenants/:tenantId` : un délégué de plateforme reçoit l'identité, puis modules, abonnement et factures selon `PLATFORM_MODULES_VIEW`, `PLATFORM_SUBSCRIPTIONS_VIEW`, `PLATFORM_INVOICES_VIEW` ; jamais clients ni collaborateurs. Super-admin inchangé. `catalog.generated.json` de l'assistant régénéré (garde de `/clients`).

**Reste** — fusion de la PR #313 (base `main`, #308 déjà fusionnée) ; rien déployé ; écrans non rejoués dans un navigateur. Défauts préexistants relevés par la relecture de sécurité, non corrigés : le générateur de documents (`document-generator/entities/tenantClient` et `owner`) liste les clients à qui n'a pas les droits ci-dessus (décision produit : le comptable en a un usage légitime). Les autres sont traités par la branche de la section précédente.

**Pièges** — `npm ci` peut échouer sur le téléchargement des moteurs Prisma (ECONNRESET) et laisser `node_modules` vide : Node retombe alors en silence sur celui du checkout principal (zod 3). Contournement : `npm ci --ignore-scripts`, copie des moteurs depuis un worktree au même `package-lock.json`, puis `prisma generate`. Une branche qui touche aussi `catalog.generated.json` se règle par `npm run ai:catalog`, pas à la main.

## Solde d'un compte de tiers faux après deux mouvements simultanés — `fix/verrou-solde-compte-tiers` (2026-12-28)

**Fait** — Anomalie reproduite sur PostgreSQL : `appendThirdPartyMovementTx` lisait puis réécrivait le solde sans verrou, le second mouvement effaçait le premier du solde. Le compte se verrouille maintenant dans la fonction elle-même. Nouveau `lib/finance/ledger-locks.ts` : un seul verrou pour le grand livre, les associés et les reversements (`FOR NO KEY UPDATE`), et l'ordre commun paiement → bail → échéances → compte du locataire → comptes d'associés. Révision, renouvellement, résiliation, encaissement automatique, suppression des échéances et du bail suivent cet ordre ; elles finissaient en interblocage face à un règlement en cours. Les suppressions des échéances et du bail revérifient sous verrou qu'aucun règlement n'est arrivé pendant l'attente (31/12) : sans cela l'affectation partait en cascade et le paiement redevenait affectable. Test `integration/ledger-concurrence.test.ts` (14 cas, joué par `npm run test:isolation`). Aucune migration.

**Reste** — PR #315 fusionnée le 31/12, rien n'est déployé. Soldes déjà faux : non corrigés, requête de constat en lecture seule dans la PR. Raccord avec la #310 fait à la fusion de `main` : `contrePasserEcheancesDuBailTx` verrouille bail, échéances et compte du locataire, sans jamais ouvrir de compte (donc pas `verrouillerCompteDuBailTx`, qui le crée). `appendOwnerAccountTransactionTx` (copropriété) : traité par la PR #321. Avances de la campagne et interblocages de `deleteLease` : traités par la PR #322. `deleteLease` annule les demandes de signature avant sa transaction : un refus sous verrou les laisse annulées.

**Pièges** — Un test qui simule Prisma et écrit au grand livre doit déclarer `$queryRaw`. Pas de `FOR UPDATE` sur un compte de tiers : il bloquerait les lignes de journal qui le désignent (clé étrangère). `npx` coupe une ligne de commande trop longue sous Windows et Jest ne joue alors rien : appeler `node node_modules/jest/bin/jest.js`. `accounting-exports-controller.test.ts` peut échouer en passe groupée et réussir seule : effet d'ordre antérieur, vérifié sur le code d'origine.

## Part des associés inscrite à toute émission d'échéance — `fix/ventilation-associes-hors-campagne` (2026-12-28)

**Fait** — Anomalie confirmée : seule la campagne de facturation ventilait ; une échéance en Brouillon émise autrement (passage quotidien en retard, recalcul, mise à jour de statut, règlement, déclaration approuvée, renouvellement) débitait le locataire sans rien inscrire aux associés. `inscrireEcheanceFactureeTx` ventile désormais à la sortie du Brouillon (nouvel argument `statutAvant`), dans la transaction de la créance. Comptes d'associés verrouillés (`FOR UPDATE`, ordre des identifiants) avant toute écriture dans `finance/partnerships.ts`. PR #314 ; `main` intégré après la fusion des #309 et #310. Aucune migration.

**Reste** — PR à fusionner par l'utilisateur, puis la #315 ; rien n'est déployé. Échéances déjà émises sans ventilation : non corrigées, requête de constat en lecture seule dans la PR. Défaut voisin : `appendThirdPartyMovementTx` lit puis réécrit le solde sans verrou, les comptes de locataires restent exposés à deux écritures simultanées (corrigé par la PR #315).

**Pièges** — `distributeInstallmentToPartnersTx` avale ses erreurs (campagne seulement) ; ailleurs, utiliser `distributeInstallmentToPartnersOrThrowTx` : une erreur SQL avalée condamne la transaction PostgreSQL sans que l'appelant le sache. Un test qui simule Prisma et ventile doit déclarer `$queryRaw`. `scripts/finance-e2e-lot4-associations.ts` se joue sur une base jetable (`initdb` dans un dossier temporaire ; port 56499 réservé par Windows, 15439 convient). Jest : 2 processus au plus sur ce poste, sinon mémoire épuisée.

## Fiche d'agence : excès de données — `fix/tenant-detail-exces-donnees` (2026-12-28)

**Fait** — `GET /api/tenants/:tenantId` rendait à tout collaborateur l'abonnement, les factures (brouillons compris) et les collaborateurs. Nouveau `getTenantForCollaborator` (`select` explicite) : collaborateurs avec `USERS_VIEW`, abonnement et factures PLATFORM émises avec `TENANT_SETTINGS_VIEW`, bloc absent sinon. Super-admin inchangé (`getTenantById`). L'assistant ImmoCopilot appelle cette route (catalogue `call_read`) : il hérite du correctif. Classeur des fonctionnalités mis à jour.

**Reste** — fusion de la PR #308 ; rien déployé. Les défauts voisins (`/clients` sans permission, fiche de la route admin, réponses rendant une agence brute) sont traités par la PR #313, empilée dessus. Décision produit ouverte : `TENANT_AGENT` a `TENANT_SETTINGS_VIEW`, donc voit l'abonnement et les factures.

**Pièges** — `node_modules` du checkout principal périmé (zod 3) : `npm ci` dans le worktree. `fake-prisma` n'applique pas les filtres `where` imbriqués dans un `select`.

## Compte du locataire contre-passé à la suppression du bail — `fix/suppression-bail-compte-locataire` (2026-12-28)

**Fait** — Anomalie confirmée par un test : `deleteLease` supprimait un bail à échéance facturée et impayée en laissant le locataire débiteur (et le 411 / 7083 / 7088 de la gestion directe). `contrePasserEcheancesDuBailTx` (`rental-installment-service.ts`), commune à `deleteLease` et `deleteAllInstallments`, contre-passe loyer, révisions, pénalités et part des associés dans la transaction, avant la suppression. Aucune migration. Branche empilée sur `fix/ventilation-associes-resiliation` (PR #309).

**Reste** — Fusionner #309 d'abord, puis cette PR (par l'utilisateur) ; rien n'est déployé. Baux déjà supprimés non corrigés : requête de constat en lecture seule dans la PR, jamais jouée. Non vérifié sur PostgreSQL ni à l'écran.

**Pièges** — La contre-passation doit précéder la suppression du bail : `syncDirectRenterMovementEntryTx` relit le bail, et le mouvement le référence. Frais de rejet de prélèvement : la ligne de remise (`onDelete: Restrict`) empêche déjà de supprimer le bail, qui répond 409. `orch/2026-12-14-fin-de-bail` n'ajoute que `assertLeaseWritable` en tête des deux fonctions.

## Part des associés contre-passée avec l'échéance — `fix/ventilation-associes-resiliation` (2026-12-28)

**Fait** — Anomalie confirmée : un loyer ventilé entre associés puis annulé (résiliation), recalculé (révision, fiche du bail, prorata, renouvellement) ou supprimé (échéances, bail) laissait l'agence débitrice des associés. `finance/partnerships.ts` : `reversePartnerDistributionsTx` (contre-écriture `VOID`) et `adjustPartnerDistributionsTx` (écart `ADJUSTMENT`, pièce `<ventilation>:<motif>`), appelées dans la transaction de chaque geste. Relevé d'associé : une contre-écriture n'est plus comptée « déjà reversé ». Retrait d'un associé refusé si son compte n'est pas soldé. Aucune migration.

**Reste** — PR à fusionner par l'utilisateur, rien n'est déployé. Données existantes non corrigées : requête de constat en lecture seule dans la PR, à jouer par l'utilisateur. Hypothèse à valider : une part déjà versée devient un trop-perçu (solde négatif), imputé sur les parts suivantes. Défaut voisin non traité ici : `deleteLease` ne contre-passe pas le compte du locataire.

**Pièges** — Les ventilations partent en cascade avec les échéances : contre-passer AVANT de supprimer. La branche `orch/2026-12-14-fin-de-bail` modifie les mêmes services : ses tests qui simulent Prisma devront déclarer `partnershipDistribution.findMany`. Disque C: plein le 28/12 (`ENOSPC` dans Jest) : `--cacheDirectory` vers D:.

## Exports CSV et Excel : injection de formules — `fix/injection-formules-exports` (2026-12-28)

**Fait** — Une seule règle (`lib/formula-guard.ts` côté API, copie identique `utils/formula-guard.ts` côté web, égalité et cas de test vérifiés) appliquée à tous les exports ; nombres signés, téléphones et tiret seul intacts. Relecture `security-auditor` faite, contournement par guillemet corrigé. Ni migration, ni route, ni texte d'écran.

**Reste** — Relecture et fusion par l'utilisateur, rien déployé. `lib/ai/artifact-spreadsheet.ts` n'est pas touché : il est corrigé par `orch/2026-12-28-assistant-robuste`.

**Pièges** — Un CSV à virgules ouvert par un Excel français est découpé sur « ; » : `neutralizeCommaCsvText` traite chaque morceau. L'inverse (fichier « ; » ouvert par un Excel anglais) n'est pas traité. Toute retouche de la règle se fait dans les deux copies.

## Deux fichiers de tests web instables — `fix/tests-web-instables` (2026-12-26)

**Fait** — Contrôle du stock : « Cette alerte est introuvable. » s'affichait pendant que le filtre « Toutes » chargeait encore (`keepPreviousData`), corrigé dans `StockControle.tsx` avec un test. Navigation particulier : deux `vi.mock` du même module, doublon retiré. PR #304 fusionnée (`04da5635`), staging déployé le 2026-12-26 (run `51987071809`, succès, accueil 200), production non. Correctif non revérifié à l'écran.

**Reste** — sous forte charge, d'autres cas de `stock-controle.test.tsx` dépassent encore leur délai (15 à 40 s) : lenteur du fichier, à traiter à part (découpage).

**Pièges** — `node_modules` du checkout principal périmé (vitest 2, la CI est en vitest 4) : `npm ci` dans le worktree pour reproduire la CI. Deux `vi.mock` d'un même module s'enregistrent dans un ordre non garanti.

## Vote du copropriétaire non écrasable par le gestionnaire — livré, sur le staging — 2026-12-26

**Fait** — PR #302 fusionnée (`f7e3fb100`), staging déployé (run `51957303788`, succès), production non. L'API répond 409 si un gestionnaire remplace le vote émis par un copropriétaire (règle confirmée par Micka, spec 043 à jour).

**Reste** — Recette navigateur ; relecture de l'arabe. `stock-controle.test.tsx` (« rec040-05 ») a échoué une fois sur `main`, vert à la relance.

## Syndic et promoteur : recette staging en lecture seule — 2026-12-26

**Fait** — Agence « Test Intégré (3 ans) », copropriété Les Jacarandas. Syndic (profils, lien de maintenance, contrat, appel de charges) et promoteur (postes de dépense, bon de commande, rapprochement, retenue, article de stock, travaux ↔ chantier) : écrans ouverts sans anomalie bloquante. Aucun enregistrement essayé.

**Reste** — Vote groupé par mandataire (aucune assemblée ouverte avec pouvoirs et résolutions) ; choix d'un bon au rapprochement (pas de facture brouillon avec chantier) ; état « détacher » du chantier ; les enregistrements. Écarts à examiner : XOF/FCFA mélangés (contrat, travaux), spécialités de prestataires en anglais (données de démo ?), assemblée `a9d47945-…` : quorum 23 présents mais lots tous « Absent » (`attendances: []`), alerte budget sur un chantier à 48 %.

**Défauts et limites** — La demande de maintenance se rattache à la copropriété, pas à un incident. « Finances » et « Assemblées » ramènent à une liste vide sans copropriété.

**Correctifs** — PR #301 (`fix/ecarts-recette-staging`, `ca3357e1d`), fusionnée (`157277a97`) et staging déployé (run `51926068263`, succès), production non : TVA hors du tableau HT, FCFA, « Détacher le compte », lot ayant voté affiché présent. Spécialités en anglais (seed) et alerte à 48 % (seuil) : non corrigées, volontairement.

## Écarts wiki / application : livré et sur le staging — 2026-12-25

**Fait** — PR #299 fusionnée (`4b7aa12ed`) et staging déployé (run `51839342805`, succès). Production non touchée, aucune migration. Rapport : `docs/audits/rapport-ecart-wiki-application-2026-12-25.md`.

**Recette staging du 26/12 (lecture seule, compte agence)** — écrans ouverts sans erreur bloquante ; aucun enregistrement essayé. Une anomalie mineure : `TenantInvoiceDetailDrawer` montre la ligne TVA dans le tableau « Montant HT » (la TVA est stockée comme ligne). Non vérifiable faute de données : syndic, signatures, chantiers, stock, retenues, scénarios. Portails, super-administrateur et menu « particulier » non testés.

**Reste** — relecture de l'arabe ; décisions : lien d'invitation pour les collaborateurs, annonces/vitrine publiques à construire ou retirer, limite de 3 envois groupés WhatsApp par heure. Défauts connus : `group-broadcast/send` sans limiteur ; forcer un module ne vide pas le cache des droits (30 s).

**Pièges** — `particulier-navigation.test.tsx` (3 cas) échoue sous charge : vert au second essai en CI. Worktrees `.claude/worktrees/ecarts` et `ecarts-lot-1` à `-3` (inachevés) à supprimer sur accord.

## « Quittance de loyer » à la place de « Reçu de loyer » — fusionnée, staging et production déployés et rattrapés (2026-12-25)

**État** — PR https://github.com/bkourouma/immotopia/pull/297 (CI 8/8 verte sur `f717b17a6`) fusionnée dans `main` le 2026-12-25 (commit de fusion `8aade5ca3`, arbre identique), sur la demande de l'utilisateur « suivre jusqu'au déploiement de façon autonome ». Elle contenait le commit de #296, fusionnée du même coup. **Staging déployé sur `8aade5ca3`** : workflow « Déploiement », exécution 51808995877, de 15:43 à 15:56 UTC ; `/health`, `/healthz`, `/` et `/login` à 200, `/api/auth/me` à 401, chunk d'entrée `index-CCuu5Py7.js` → `index-7h90gRIG.js`, registre GitHub `staging` = `8aade5ca3`. **Rattrapage des modèles fait sur le staging** (demande de l'utilisateur « lance les commandes de rattrapage des modèles sur le staging »), dans `immotopia-saas-api` : `seed-default-document-templates.js --refresh` (1 rafraîchi : `RENT_RECEIPT`, 3 déjà à jour), puis `backfill-tenant-default-document-templates.js --refresh --type RENT_RECEIPT --apply` : 16 agences sur 17 ont reçu le nouveau fichier, 0 création, 0 erreur ; « Ivoire Résidences » est laissée intacte (son modèle n'est pas un fichier livré). Une simulation relancée ensuite ne trouve plus rien à mettre à jour. **Production déployée sur `8aade5ca3`** sur un « Déploie en production » de l'utilisateur (rattrapage des modèles compris), approuvée par lui dans GitHub : exécution 51827604761, de 18:14 à 18:21 UTC. Elle servait `adaf37d7` depuis le 2026-12-06 : ce déploiement a embarqué 156 commits et 5 migrations (`rental_deposit_forfeit_consumes_hold`, `tenant_custom_roles`, `generated_documents`, `document_generator_permission`, `finance_treasury_funding_permission`), sans variable d'environnement nouvelle. Sauvegarde `db-2026-12-25-1816.sql.gz` et `uploads-2026-12-25-1816.tar.gz`, images précédentes étiquetées `avant-20261225-181651-adaf37d7`, journal `~/ci-deploy-logs/20261225-181641-prod-8aade5ca-1617674.log` (code 0, « All migrations have been successfully applied », 194 migrations). `https://clients.immotopia.cloud` : `/health`, `/healthz`, `/` et `/login` à 200, `/api/auth/me` à 401, chunk d'entrée `index-CurUCZ_l.js` → `index-DRp0qeYq.js`, le chunk des modèles contient « Quittance de loyer », aucune erreur dans `error.log` de l'API après le déploiement. **Rattrapage en production** dans `immotopia-prod-api` : `seed-default-document-templates.js --refresh` (1 rafraîchi : `RENT_RECEIPT`), puis `backfill … --refresh --type RENT_RECEIPT --apply --tenant <id>` pour la seule agence qui avait sa copie (1 fichier mis à jour). Les 4 autres agences de la production n'avaient aucune copie propre et utilisaient le modèle global ; sur un « Créer les modèles » de l'utilisateur, `backfill-tenant-default-document-templates.js --apply` leur a créé leurs 4 modèles par défaut (16 modèles, 0 erreur). Simulation de contrôle : les 5 agences ont leurs 4 modèles, rien à créer ni à mettre à jour, aucune erreur dans `error.log`. Le changement de libellé lui-même n'a pas de migration.

**Fait** — Le document locatif `RENT_RECEIPT` s'appelle « Quittance de loyer » dans les écrans (liste et formulaire des documents, modèles de documents, paramètres de l'agence), l'aide, le message d'erreur de génération, les seeds de démonstration et le wiki. Le type voisin `RENT_QUITTANCE` (non générable) est libellé « Quittance », comme dans les portails. Modèle Word livré `assets/modeles_standard/recu_loyer.docx` reconstruit : titre « QUITTANCE DE LOYER », « N° de quittance » (empreinte `0f9725e6…`, l'ancienne `1d401fe5…` est ajoutée à `PREVIOUS_SHIPPED_HASHES`). Nom du modèle par défaut : « Quittance de loyer (Par défaut) ». Identifiants inchangés : `RENT_RECEIPT`, préfixe `RCU-`, clé et fichier `recu_loyer`, variable `{{RECU_NUMERO}}`. Outil `backfill-tenant-default-document-templates` étendu : `--refresh --type RENT_RECEIPT` met à jour les copies des agences existantes, seulement si le fichier est identique à une version livrée (jamais un modèle personnalisé) ; simulation par défaut, écriture avec `--apply`.

**Vérifié** — `tsc` 0 erreur (API et web), `i18n:check` à jour (2 paquets), `wiki:check` (1441), `check:architecture`, jest 51 suites / 1 889 tests (documents, modèles, quittances), vitest 82 fichiers / 637 tests (locatif, documents, paramètres, portail propriétaire, aide, catalogues), texte du modèle Word relu, classeur relu avec openpyxl. **Non vérifié** — rendu du modèle dans Word, rafraîchissement contre une vraie base (mocks Prisma seulement), traductions arabes par un locuteur.

**Reste** — `main` a reçu ensuite la PR #299 (`4b7aa12ed`, écarts wiki / application) : ni le staging ni la production ne la servent, tous deux sont sur `8aade5ca3`. Aucune connexion ni génération de quittance n'a été faite, ni sur le staging ni en production, après les déploiements : à essayer par l'utilisateur (une quittance générée puis ouverte dans Word, et un tour des nouveautés embarquées en production : générateur de documents, profils d'utilisateurs, apport de trésorerie). **Après chaque déploiement, les agences existantes gardent leur ancien modèle** tant que les deux commandes de `DEPLOIEMENT.md` (« Modèles de documents par défaut ») ne sont pas lancées dans le conteneur de l'API : `seed-default-document-templates.js --refresh`, puis `backfill-tenant-default-document-templates.js --refresh --type RENT_RECEIPT` (simulation) et `--apply`. Elles écrivent en base : accord de l'utilisateur requis, par environnement. Les documents déjà émis ne sont pas réécrits. `assets/modeles_documents/Reçu_Loyer.docx` (ancien fichier de secours, lu seulement si `modeles_standard` manque) dit encore « REÇU DE LOYER ». Les seeds de démonstration donnent le même titre « Quittance de loyer — période » aux types `RENT_RECEIPT` (`RCU-`) et `RENT_QUITTANCE` (`QUI-`).

**Pièges** — La clé « Quittance » est traduite « Settlement receipt » / « إيصال تسوية » par `common.json` et `syndic.json`, qui l'emportent sur `rental.json` : en anglais et en arabe, le type `RENT_QUITTANCE` s'affiche donc avec la traduction du Syndic (déjà le cas dans les portails). Python existe sur ce poste par `py -3` (openpyxl 3.1.5) ; le classeur a été modifié par XML avec `jszip` et relu ensuite. Un test vitest qui échoue quand un agent lance plusieurs suites passe seul (`document-form-availability`). Le staging ne se déploie que sur la tête de `main` (`gh workflow run deploy.yml --ref main -f environment=staging`) : déployer une PR, c'est d'abord la fusionner. `gh run watch` peut rendre la main avant la fin de l'exécution : relire `gh run view` avant de vérifier le site. Sur le serveur, l'API du staging est le conteneur `immotopia-saas-api` (celle de la production : `immotopia-prod-api`).

## Quittance depuis les paiements de loyer — fusionnée, staging déployé (2026-12-23)

**État** — PR https://github.com/bkourouma/immotopia/pull/295 fusionnée dans `main` par l'utilisateur le 2026-12-23 à 16:29 UTC (commit de fusion `e85fdf563`, CI de la PR 8/8 verte sur `8d5c9bde3`, arbre identique à celui de la fusion). **Staging déployé sur `e85fdf563`** le même jour sur un « Déployer sur le staging » de l'utilisateur : workflow « Déploiement », exécution 51383668714, de 16:36 à 16:48 UTC. Le staging servait `46b615d0e` depuis le 2026-12-14 : ce déploiement a donc embarqué 134 commits et 5 migrations (générateur de documents, recette des autres modules, apport de trésorerie, Dependabot), pas seulement la quittance. **La production n'est pas déployée** (elle sert toujours `adaf37d7`).

**Vérifié après déploiement** — Canal public du serveur jusqu'à « deploy.sh staging termine », code de sortie 0 ; registre GitHub `staging` = `e85fdf563` ; `https://app.immotopia.cloud` : `/health`, `/healthz`, `/` et `/login` à 200, `/api/auth/me` à 401 ; chunk d'entrée passé de `index-BSRcXCxG.js` à `index-CCuu5Py7.js` ; le chunk `Payments-B7Ki9QyB.js` contient « Générer les quittances ». **Non vérifié** — Aucune connexion avec un compte ni parcours d'écran sur le staging ; journal d'erreurs de l'API ; état des migrations (journal complet sur le serveur : `~/ci-deploy-logs/20261223-163658-staging-e85fdf56-2133426.log`) ; la CI de `main` sur `e85fdf563` tournait encore au lancement du déploiement.

**Fait** — Gestion locative : la quittance d'un paiement se génère et se télécharge (fichier Word) depuis la liste des paiements, la fiche du paiement et la fiche de l'échéance ; sélection multiple et « Générer les quittances » (50 au plus) avec récapitulatif et archive ZIP. API : `POST …/rental/payments/:paymentId/receipt`, `POST …/rental/payments/receipts/batch`, `POST …/rental/documents/archive`, champ `receipt` sur la liste et la fiche des paiements. Règles validées par l'utilisateur le 2026-12-22 : tout paiement réussi lié à un bail y a droit, une seule quittance par paiement, un paiement annulé ou échoué annule sa quittance (qui ne quitte plus ce statut), génération groupée par sélection. Recette navigateur faite sur la démo figée (12 scénarios, `BUG-2026-12-23-001` corrigé). Suivi hors git : `.orchestration/2026-12-22-quittance-paiements/suivi.md`.

**Reste** — Validation du staging par l'utilisateur avec un compte de test (liste de `DEPLOIEMENT.md`), puis production sur accord nommé. Libellés à valider (« Générer la quittance », « Télécharger la quittance », « Générer les quittances », « Quittance de loyer »). Pas d'impression directe ni de PDF : la quittance est un document Word (évoqué avec l'utilisateur le 2026-12-23, non demandé). Connus : fenêtre étroite entre annulation d'un paiement et génération simultanée (pas de verrou de ligne) ; l'écran des documents et l'assistant IA gardent leur propre verrou (une seconde quittance reste possible par ces chemins) ; un numéro `RCU` peut être sauté ; la fiche de l'échéance affiche « Quittance de loyer » même quand la quittance existe. Ménage sur accord : worktrees `.claude/worktrees/quittance-integ` (`node_modules` propre, pas de jonction) et `.claude/worktrees/pr295-fix`, branches `orch/2026-12-22-quittance-paiements*`.

**Pièges** — `syndic.json` est fusionné après `rental.json` : une clé française déjà traduite côté Syndic garde la traduction du Syndic, d'où la clé « Quittance de loyer ». Marge du chunk d'entrée : 449 o sous 240 640 o. Les tests API vivent dans `packages/api/__tests__/unit/`. Une garde ajoutée dans un service partagé (`generateDocument`, fiche du paiement) casse des tests hors du périmètre rejoué : la CI de #295 a été rouge sur `document-lease-contract-numbering`, `rental-deposit-payment-controllers-errors` et `payments-quittances`, corrigés par `36928b491` ; rejouer toute la suite du paquet touché, ou attendre la CI, avant d'annoncer une PR prête. Le hook de commandes refuse une commande qui contient à la fois `push` et `--forceExit`. Sur ce poste : `npx vitest run <fichier> --pool=forks --maxWorkers=1`, un fichier à la fois. La démo figée (`.claude/worktrees/demo`) est restée sur `8f4f40f9d`, serveurs arrêtés, avec des quittances et des paiements de recette sur l'agence « 3 ans ».

## Tests API instables à l'horloge (`fix/test-instable-journal-whatsapp`) — 2026-12-18

**État** — PR https://github.com/bkourouma/immotopia/pull/289 ouverte vers `main`, à fusionner par l'utilisateur ; branche partie de `d765dabdf`, commit du correctif `478d9aa4d`. Tests uniquement : aucun code de production, aucune migration, rien à déployer, classeur des fonctionnalités non concerné.

**Fait** — Trois tests cherchaient une courte suite de chiffres dans du JSON qui porte des horodatages pris à l'horloge et échouaient quand les millisecondes valaient ce nombre : `unit/stock-whatsapp-engine.test.ts` (« 482 », vu en CI le 2026-12-18 sur la PR #277), `api/syndics.recovery.test.ts` (« 554 »), `unit/portal-inbox-routes.test.ts` (« 535 », trois portails). Nouvelle aide `__tests__/helpers/serialize-without-timestamps.ts` (`serializeWithoutTimestamps`) : sérialise sans les valeurs qui sont exactement un instant ISO 8601, garde tout autre texte ; son test est `unit/serialize-without-timestamps.test.ts`. Preuve : horloge figée sur la milliseconde piège, échec avant, réussite après (détail dans la PR). Cinq suites rejouées en série sur l'état commité, 140 tests.

**Reste** — Attendre la CI de la PR (la suite API complète n'a pas tourné en local). Non corrigés, listés dans la PR : `api/owner-portal-patrimoine.test.ts` l. 483 (`not.toContain('60')` sur toute la réponse, stable aujourd'hui mais cassé par tout futur champ contenant « 60 ») ; `integration/stock-whatsapp-inventaire.test.ts` l. 279 (code aléatoire de 6 chiffres cherché dans une empreinte hexadécimale, collision de l'ordre de 4 sur un million). Tests du frontend non examinés.

**Pièges** — Pour chercher une courte suite de chiffres dans une ligne ou une réponse sérialisée, passer par `serializeWithoutTimestamps`, jamais `JSON.stringify` seul. Pour reproduire ce genre d'échec : `jest.useFakeTimers({ now: new Date('…T11:49:54.482Z'), doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'setInterval', 'queueMicrotask', …] })`, qui ne simule que `Date`. Worktree `.claude/worktrees/compassionate-matsumoto-bb4e02` : deux jonctions `node_modules` (racine et `packages/api`) vers celles du worktree `pr277-rate-limit`, dont le verrou ne diffère de `main` que par react-router (web) ; les retirer avec `cmd /c rmdir` AVANT tout `git worktree remove`, de ce worktree comme de `pr277-rate-limit`. `git push` a échoué une fois sur « Connection was reset » : simple coupure réseau, relancer.

## Recette navigateur des autres modules (`orch/2026-12-16-recette-modules`) — 2026-12-16

**État** — Branche poussée, PR vers `main` à fusionner par l'utilisateur ; rien n'est déployé. Une migration de données additive (`20261216090000_finance_treasury_funding_permission`, permission `FINANCE_TREASURY_FUNDING`). Syndic et gestion locative étaient déjà recettés ; cette branche couvre CRM, biens/maintenance, finance, patrimoine, communication/newsletter, générateur de documents, signature, assistant IA, stock, inventaire WhatsApp, plateforme/profils. Scénarios, résultats et anomalies : `docs/recette/<module>/SCENARIO.md` et `ANOMALIES.md`. Environnement jetable : base `immotopia_recette_modules`, API 8830, web 3330 (suivi local `.orchestration/2026-12-16-recette-modules/`, non versionné).

**Fait** — Une anomalie corrigée = un test. Lots commités : plateforme, CRM, biens/maintenance, patrimoine, finance (dont seeds de packs qui validaient des sorties avant d'apporter les fonds), documents/signature/IA/messagerie, communication/newsletter/stock, retouches finales (relevés propriétaires sans pièce d'identité et paginés, CSV, portail locataire), apport de trésorerie (nouvel onglet « Apports », trois types, droit dédié), traductions en/ar, classeur des fonctionnalités.

**Reste** — Non recettés : fin de bail/expulsion (spec 053, branche `orch/2026-12-14-fin-de-bail` hors `main`), crédits IA (spec 028 sans code), recherche globale (inexistante), rendu arabe des PDF/DOCX à contrôler à l'œil, webhooks réels (signature, Meta), exports téléchargés. Dette connue : « 1 non lues » (pluriel de la cloche, deux textes sources à créer), accents manquants de `WhatsAppGroupMessagePage.tsx` (changer la clé reporte les traductions), `PACK_TEST_ONLY` lue hors `env.ts` dans le seed de packs, `services/tenant-data-export/csv.ts` préfixe encore les téléphones d'une apostrophe, `ai.catalog-guards` fragile sous charge mémoire. Anomalies basses restantes dans chaque `ANOMALIES.md`. Hypothèses métier à valider : voir le corps de la PR.

**Pièges** — Le contrôle avant commit (lefthook) met de côté les fichiers non indexés puis les restaure : s'il échoue sur un fichier modifié des deux côtés, les changements restent dans `git stash list` (« lefthook auto backup »), à réappliquer avec `git stash apply`. L'API en mode watch redémarre à chaque édition ; la limite globale de 1 000 requêtes/15 min/IP est partagée entre agents de recette (429). Cookie de session partagé entre onglets du même hôte : utiliser `127.0.0.1` ou un profil isolé pour un autre compte. Fins de ligne CRLF sur ce poste : `git status` montre des fichiers « modifiés » sans différence (`git diff --ignore-space-at-eol`). `uploads-recette/` est un dossier de recette non suivi.

## Générateur de documents (`orch/2026-12-15-generateur-documents`) — 2026-12-15

**État** — Branche d'intégration poussée, PR vers `main` ouverte, à fusionner par l'utilisateur ; rien n'est déployé. Deux migrations additives (`20261215090000_generated_documents`, `20261215090100_document_generator_permission`) à appliquer au déploiement. Les lots de travail sont des branches `orch/2026-12-15-gendoc-lot-*` (conservées). Worktrees sous `D:\APP\Immobillier-worktrees\gendoc-*` (jonctions `node_modules` à retirer avec `cmd /c rmdir` avant tout `git worktree remove`).

**Fait** — Menu « Générateur de documents » (`/tenant/:tenantId/document-generator`, assistant `/new/:typeKey`) : catalogue de 241 types en 12 catégories (définitions TypeScript dans `packages/api/src/services/document-generator/definitions/`), moteur PDF/DOCX, préremplissage depuis les données de l'agence, historique numéroté `DG-AAAA-NNNN` avec annulation. Permission `DOCUMENT_GENERATOR_USE` (tous les rôles d'agence sauf réservés), chaque type revérifie sa permission. Recherche documentaire : `docs/generateur-documents/` (CATALOGUE, SOURCES, README). Traductions en/ar, classeur des fonctionnalités (+19 lignes), aide intégrée.

**Reste / pièges** — Non vérifié : migrations contre une vraie base, `npm run test:isolation`, SQL brut de `nextGeneratedNumber` (mocké), recette navigateur. Arabe saisi dans un PDF sort en « ? » ; gabarits en français seulement ; traductions arabes non relues par un humain. Ne jamais lancer `i18n:extract --prune` côté API (supprimerait ~5 000 traductions du catalogue). Hypothèses métier à valider : gabarits génériques Côte d'Ivoire/OHADA marqués « Modèle indicatif », points juridiques « à vérifier » dans SOURCES.md, permissions des documents d'assurance (`MAINTENANCE_ADMIN`).

## Profils d'utilisateurs de l'agence, défauts de recette et menu sans droits lisibles — fusionnés (2026-12-14)

**État** — PR #280 (profils, `ec755834`), #282 (menu quand les droits ne se lisent pas, `6b83d513`) et #281 (journal des invitations, messages 429 traduits, rôles de la fiche admin) fusionnées dans `main` le 2026-12-14 sur accord explicite de l'utilisateur, CI verte (8 contrôles) avant chaque fusion. **Rien n'est déployé.** Le déploiement attend l'accord de l'utilisateur : une migration additive `20261212090000_tenant_custom_roles`, aucun seed, aucune variable. Spec `specs/052-profils-utilisateurs/spec.md` ; dossier du chantier hors git dans le checkout principal : `.orchestration/2026-12-12-profils-utilisateurs/` (suivi, contrat d'API, rapport de recette) ; fiches `BUG-2026-12-12-001` à `-018` dans `.agent-bus/bugs/`.

**Reste** — (1) Déploiement sur accord. (2) Deux décisions métier appliquées au plus prudent, à confirmer par l'utilisateur : H7, un profil personnalisé ne peut pas porter les droits de gestion des collaborateurs (`USERS_CREATE`, `USERS_EDIT`, `USERS_DISABLE` hors de la liste à cocher) ; H8, entre profils standards un Gestionnaire donne toujours tout profil hors Administrateur. (3) Jamais joué : verrou de pack en mode `enforce` et plafond de 50 profils (tests unitaires seuls, la démo est en `warn`) ; acceptation d'une invitation au navigateur (l'envoi d'e-mails de la démo échoue) ; rendu du bandeau « Impossible de vérifier vos droits » en arabe et sur mobile ; BUG-018 (champ caché d'`autoSize`) vérifié par lecture du code d'Ant Design seulement. (4) Points ouverts du correctif du menu : avant la réponse le hook `useMenuAccess` rend encore `permissions: null` avec `ready: false` et six écrans n'attendent pas `ready` (`Installments`, `FactureFournisseur`, `PaymentDetailPage`, `Penalties`, `DeclaredSettingsCard`, `ReceivingNumbersCard`) ; une trentaine d'écrans lisent `permissions` sans regarder `failed` ; sur `/assistant` le bandeau fait dépasser la page de sa hauteur. (5) Mêmes messages 429 statiques en français dans `routes/coowner-portal-routes.ts` et `routes/newsletter-public-routes.ts`. (6) Colonne « Profil » dans la liste des invitations (BUG-006) non retenue ; neuf autres écrans portent un `Input.TextArea` en `autoSize`.

**Pièges** — Un test qui monte un écran lisant `useMyMenuAccess` sur un `api-client` simulé doit répondre à `/roles/menu-access/me` (`permissionKeys: null`), sinon la lecture échoue et les actions soumises à un droit disparaissent ; le menu d'un collaborateur reste vide tant que ses droits ne sont pas lus. Après un `demo:sync --migrate`, lancer `npx prisma generate` dans le worktree de démo. Sur ce poste, un test web en échec avec une durée de plusieurs minutes est un dépassement de délai : rejouer le fichier seul avec `--maxWorkers=1`. Le contrôle « Web — tests (lot 3/4) » de #281 a échoué une fois sur `particulier-navigation.test.tsx` (non reproductible seul, passé au second lancement). Worktrees `.claude/worktrees/profils-utilisateurs`, `priceless-wu-fc7c9a` et `happy-elgamal-c329f8` : jonctions `node_modules` à retirer avec `cmd /c rmdir` avant tout `git worktree remove`.

## ImmoCopilot : accès direct, page refondue, listes (`orch/2026-12-14-copilote`) — 2026-12-14

**Fait** — PR vers `main`, base `181005290`. (1) « Demander à ImmoCopilot » et Ctrl/Cmd+K mènent directement à `/tenant/:id/assistant` (`state.sourcePath`, sans prompt), plus de pop-up. (2) Page Assistant refondue aux couleurs de la charte : en-tête navy (`AssistantHeader`), barre d'outils (`AssistantToolbar`), colonne de conversations à menu « … », état vide à suggestions, composeur ; sur `/assistant` la coquille n'affiche plus sa barre blanche ni les onglets du bas, la cloche, la messagerie et le compte passent dans l'en-tête navy (`UserMenu.tsx`, `shell-header-slot.ts`). (3) API : nouveaux outils `list_contacts`, `list_owners`, `list_renters`, `list_co_owners`, `list_users`, `list_suppliers`, `list_general_meetings` (`lib/ai/tools/list-*.ts`), `q` facultatif sur les `search_*` (plus de minimum de 2 caractères), `total`/`truncated`/`nextOffset`, prompt système qui interdit de demander un nom. Catalogues i18n et classeur des fonctionnalités mis à jour.

**Reste** — Recette sur une instance réelle avec une IA configurée : « Liste des copropriétés », « liste des utilisateurs » (le faux fournisseur de la démo ne répond qu'une phrase fixe) ; contrôle visuel de la page à 375 px, 768 px, en arabe (non fait après les dernières corrections). `search_leases` n'a pas de paramètre `offset` (`nextOffset` vaut null). Sur `/assistant` il n'y a plus de bouton de navigation ni de changement d'agence ni de choix de langue de l'interface : à confirmer par l'utilisateur. Fusion et déploiement : sur « oui » de l'utilisateur.

**Pièges** — `list_users` n'expose ni e-mail ni téléphone (hypothèse de prudence). Un `node_modules` en jonction vers un checkout plus ancien porte zod 3 : les worktrees de travail doivent faire `npm ci --ignore-scripts` à la racine puis `npx prisma generate --schema packages/api/prisma/schema.prisma`. Vitest 4 refuse `--poolOptions.forks.*` : utiliser `--pool=forks --maxWorkers=1`. Les catalogues `assistant-es/hi/zh` ne sont pas gérés par `i18n:extract`. Worktrees `../Immobillier-worktrees/copilote-{int,nav,ui,listes}` : retirer les jonctions `node_modules` (`cmd /c rmdir`) AVANT `git worktree remove` (celui d'intégration a son propre `node_modules`, pas de jonction).

## Concurrence du workflow de déploiement (#271) et production — 2026-12-06, fusion le 2026-12-07

**État** — **#271 fusionnée dans `main` le 2026-12-07 à 07:03 UTC** (commit de fusion `18100529`) sur un « fusionner et deployer » de l'utilisateur, puis **staging déployé sur `18100529`** par le workflow (exécution 47768854598, de 07:04 à 07:12 UTC ; « deployer » sans cible = staging seul). #271 corrige le bloc `concurrency` de `.github/workflows/deploy.yml` : une exécution `workflow_run` qui ne déploiera pas (interrupteur `AUTO_DEPLOY_STAGING` absent, CI en échec, autre évènement, autre dépôt) reçoit un groupe à elle, `deploiement-ecarte-<identifiant d'exécution>`, au lieu d'entrer dans `deploiement-staging`, où elle remplaçait un déploiement manuel en attente (exécution 47672307963 annulée le 2026-12-06 à 16:49 UTC par l'exécution `workflow_run` 47675409738). Documentation alignée : `DEPLOIEMENT.md` (garde-fou, deux pièges, lancement manuel désormais « éprouvé ») et ADR-008. **Production déployée le même jour sur `adaf37d7`** (#258 Dependabot incluse) : exécution 47683326718, lancée à 18:07 UTC sur un « oui » de l'utilisateur nommant la production, avec le SHA explicite, approuvée par le propriétaire dans GitHub à 18:48, terminée à 18:55. Le serveur annonçait la production sur `06ae4fde` avant (28 fusions d'écart, trois migrations additives) ; sauvegarde faite, images de retour `immotopia-prod-api:avant-20261206-184813-06ae4fde` et `immotopia-prod-web:avant-20261206-184813-06ae4fde`. L'exécution de production périmée du 2026-11-30 (46538393396) a été annulée avant le lancement : en attente d'approbation, elle tenait le groupe `deploiement-production`. **Le staging sert `18100529`, la production `adaf37d7`** : l'écart ne porte que sur `deploy.yml` et de la documentation, aucun code applicatif, donc rien à déployer en production pour ce correctif (il vit dans GitHub, pas sur le serveur).

**Vérifié** — Correctif : YAML rechargé (le groupe est une seule chaîne), table de vérité de l'expression simulée sur neuf cas, `check-infra.sh` conforme, prettier, relecture indépendante (aucun constat bloquant ; ses remarques de documentation sont intégrées). Production : canal public du serveur jusqu'à « deploy.sh prod termine », code de sortie 0 ; registre GitHub `production` = `adaf37d7` en `success` ; `/health`, `/healthz`, `/` et `/login` à 200, `/api/auth/me` à 401 ; page de connexion affichée dans un navigateur, sans panneau de comptes de test, console sans erreur. Staging, après son déploiement sur `adaf37d7` : tableau de bord (« Objectifs de démarrage »), graphiques et liste des baux affichés dans une session de test déjà ouverte, console sans erreur. Après la fusion de #271 : CI de la PR 8/8 verte sur `e8ce8a58` (base `d6f0cc3f` = `main` du moment, arbre de fusion identique à celui de la branche), CI de `main` 8/8 verte sur `18100529` (exécution 47768784676) ; le workflow corrigé a déployé le staging en lancement manuel (canal public jusqu'à « deploy.sh staging termine », code 0, checkout passé de `adaf37d7` à `18100529`, 8 minutes grâce au cache Docker) ; registre GitHub `staging` = `18100529` en `success` ; `https://app.immotopia.cloud` `/health`, `/healthz`, `/` et `/login` à 200, `/api/auth/me` à 401, chunk d'entrée inchangé (`index-DGX6kCZI.js`), ce qui est attendu ; l'exécution automatique qui a suivi la CI de `main` (47773600852) s'est terminée en `skipped` en onze secondes, sans erreur de fichier de workflow : GitHub évalue donc l'expression du groupe sur les deux chemins. **Non vérifié** — L'isolement lui-même : aucun déploiement n'attendait quand la CI de `main` s'est terminée, et l'API de GitHub ne montre pas le groupe d'une exécution ; la preuve sera une fin de CI de `main` survenant pendant qu'un déploiement manuel attend, sans annulation. Aucun parcours du staging dans un navigateur après le déploiement du 2026-12-07. En production : aucune connexion avec un compte, aucun écran métier, journal d'erreurs de l'API, état des migrations (journal complet `~/ci-deploy-logs/20261206-184803-prod-adaf37d7-2996188.log`).

**Reste** — Rien sur #271. Au propriétaire, sur le serveur : poser `WHATSAPP_GROUP_ALLOWED_TENANT_IDS` et le lien d'invitation régénéré dans le fichier de secrets de la production si des agences utilisent le groupe WhatsApp (variable absente le 2026-12-05 : la fonction est coupée pour toutes les agences), puis `deploy.sh prod --no-build` ; inventaire `list-rawxml-document-templates` sur la production ; `server_tokens off` dans le nginx de l'hôte (l'en-tête `Server: nginx/1.24.0 (Ubuntu)` est encore servi) ; contrôles avec un compte de `DEPLOIEMENT.md`, « Correctifs de sécurité du 2026-11-30 », point 5. Liste de validation du staging avec un compte de test, toujours pas déroulée en entier. Worktrees `pr229-types-node`, `pr230-plugin-react`, `pr231-zod4` et `pr258-deps` obsolètes : suppression sur accord, jonctions retirées avant.

**Pièges** — Un déploiement du staging sans changement de code applicatif dure 8 minutes, contre 48 avec reconstruction des images. Avant de lancer une production, mesurer l'écart réel avec la version en service et relire les préalables de ce fichier : le registre GitHub ignore les déploiements manuels, le serveur donne la vraie version dans « pas de retour arrière (production sur …) ». Le dire à l'utilisateur avant son approbation dans GitHub, qui reste son geste. Le worktree de cette branche s'appelle `.claude/worktrees/pr258-deps` (repris de #258, `node_modules` propre installé par `npm ci`, aucune jonction). `npm ci` dans un worktree réinstalle les hooks Git partagés avec un chemin en dur vers ce worktree ; le script prévoit un repli sur le `node_modules` du dépôt courant.

## Déploiement du staging par le workflow — 2026-12-06

**État** — Sur un « Deploy » de l'utilisateur qui ne nommait pas de cible, **le staging seul** a été déployé par le workflow (`gh workflow run deploy.yml --ref main -f environment=staging`) : exécution 47672082473, commit `0656123c`, de 16:17 à 17:05 UTC, succès. Il apporte au staging tout ce qui a été fusionné depuis `78d7a09c` (#260, #261, #264, #265, #267, #268, #269) et joue les deux migrations qui attendaient (`20261204120000_onboarding_skipped_objectives`, `20261205100000_finance_site_progress_record_permission`). Le registre des déploiements de GitHub connaît désormais un staging réussi sur `0656123c` (il s'arrêtait à `ed2d478e`, le déploiement manuel du 2026-12-05 n'y figurant pas). **Pendant ce déploiement**, #258 (Dependabot) a été fusionnée dans `main` (`adaf37d7`, 16:18 UTC) et un second déploiement du staging sur `adaf37d7` a été lancé depuis le compte du propriétaire, pas par cette session : exécution 47675524166, terminée avec succès à 17:17 UTC. **Le staging sert donc `adaf37d7`, tête de `main`** (chunk d'entrée `index-DGX6kCZI.js`) ; un « Déploie sur le staging » reçu ensuite n'a rien relancé, il n'y avait plus rien à déployer. **La production a été déployée ensuite, à 18:55 UTC, sur `adaf37d7`** (section précédente) ; l'exécution de production du 2026-11-30 (46538393396, `ed2d478e`) a été annulée.

**Vérifié** — Canal public du serveur : toutes les étapes de `ci-deploy.sh` et de `deploy.sh` jusqu'à « Etat de la pile », code de sortie 0 ; contrôle externe du workflow (`/health` et `/` à 200), rejoué à la main ; le chunk d'entrée servi par le staging contient les chemins `avancement-chantiers` et `demarrage`, celui de la production non. **Non vérifié** : l'état des migrations et le journal d'erreurs de l'API, lisibles seulement sur le serveur (journal complet `~/ci-deploy-logs/20261206-161722-staging-0656123c-2354474.log`) ; aucune connexion ni parcours dans le navigateur, donc la liste de validation de `DEPLOIEMENT.md` n'est pas déroulée ; l'inventaire des modèles à XML brut n'est pas relancé. Du second déploiement, seuls le canal public (code de sortie 0), les deux réponses 200 et le changement de chunk d'entrée sont constatés.

**Reste** — Dérouler la liste de validation du staging avec un compte de test (personne ne l'a fait après ces deux déploiements). Production : faite le 2026-12-06 (section précédente, qui liste ce qui reste au propriétaire : variable du groupe WhatsApp, inventaire des modèles à XML brut, contrôles avec un compte).

**Pièges** — Le déploiement du staging par le workflow a duré 48 minutes. Deux exécutions du staging lancées coup sur coup ne se chevauchent pas : la seconde attend la première (groupe `deploiement-staging`), et une exécution en attente est annulée dès qu'une autre arrive derrière elle (deux exécutions « cancelled » le 2026-12-06 pour cette raison). Sans session, toute adresse sous `/api/tenants/:id/…` répond 401, qu'elle existe ou non : sonder une route ne prouve pas qu'elle est livrée ; comparer le chunk d'entrée du front (`/assets/index-*.js` de la page d'accueil). `gh run watch` en arrière-plan s'arrête seul à la fin de l'exécution : pas besoin de relire `gh` en boucle.

## PDF arabes : ancre GPOS absente dans fontkit (`fix/pdf-arabe-ancre-gpos-nulle`) — fusionné — 2026-12-06

**État** — PR https://github.com/bkourouma/immotopia/pull/269 **fusionnée dans `main` le 2026-12-06** sur accord de l'utilisateur (commit de fusion `0656123c`, CI verte 8 sur 8), déployée sur le staging le même jour (section précédente). La branche part de la tête de la #268 (`3e8e7f8c`, section suivante), fusionnée dans `main` pendant ce travail (`a348922a`) : la PR, ouverte sur `perf/pdf-arabe-mise-en-forme`, a été reciblée sur `main` et ne porte que ses propres commits. Commit du correctif `68e56110`. Rien à déployer de particulier (aucune migration, aucune variable, aucun changement visible). Worktree `.claude/worktrees/vigilant-aryabhata-59f97f`, sans `node_modules` propre : deux jonctions (racine et `packages/api`) vers ceux du worktree `assistant-demarrage`. Cette section règle la suite (1) de la section suivante.

**Constat** — fontkit 1.1.1 levait « Cannot read properties of null (reading 'xCoordinate') » (`GPOSProcessor.getAnchor`) et faisait échouer la génération d'un PDF arabe. Cause : OpenType autorise un décalage d'ancre nul dans les tables GPOS marque-sur-base, marque-sur-ligature et marque-sur-marque (types 4, 5, 6), qui veut dire « cette sous-table ne place pas cette classe de marque sur cette base » ; HarfBuzz rend `false` et poursuit, fontkit le fait pour l'attache cursive (type 3) mais lit l'ancre sans la tester pour les trois autres. Noto Sans Arabic s'en sert exprès : sa table n° 4 place les marques souscrites sous le fā' isolé ou final, sa table générale n° 5 laisse ensuite l'ancre vide pour ces deux bases (3 431 ancres nulles, plus 6 sur la ligature ﷲ). Le périmètre dépasse « فِ » : par graisse, 56 textes sur 12 096 (lettres U+0621–064A × 4 formes × marques U+064B–0652 seules et par deux : uniquement le fā' isolé ou final avec kasra ou kasratân), 128 sur 6 336 pour les lettres étendues, 3 576 sur 14 784 pour les marques coraniques ; et surtout **une espace ou une espace insécable suivie de n'importe quelle voyelle brève** (« كتاب ٌ »), et « ﷲ » suivi d'une voyelle.

**Fait** — Nouveau `packages/api/src/lib/signature/fontkit-anchor-guard.ts` : `guardMissingAnchors(kit)` enveloppe une fois `applyAnchor` et `applyLookup` sur le prototype `GPOSProcessor` de fontkit (marqueur `Symbol.for` sur le prototype) ; ancre absente, la sous-table ne s'applique pas. Sur le prototype et non sur l'instance, parce que pdf-lib refait sa mise en forme (`encodeText` dans `drawShaped`) sur sa propre copie fontkit. Appelée dans `loadKit` et `embedChineseUnicodeFonts` de `seal-text.ts`, seuls endroits de l'API qui créent une copie fontkit. Aucun texte n'est retiré : la kasra du fā' reste placée par la table n° 4 (décalage 342, −31 en graisse normale) ; une marque qu'aucune table ne place est dessinée à sa position par défaut. Tests : nouveau `__tests__/unit/pdf-arabic-missing-anchor.test.ts` (sémantique de la garde sur une fausse classe, caractérisation du plantage sans la garde, balayage, troncature, empreintes avec et sans garde) et un test de relevé coupé après « فِ » dans `finance-statement-voucher-pdf.test.ts`.

**Vérifié** — Balayage exhaustif (`PDF_AR_FULL_SWEEP=1`, environ 4 min) : 66 432 textes, deux graisses, en mesure, en dessin et en troncature (`truncateWithEllipsis`, `withPdfEllipsis`, `drawArabicText`, chaque préfixe suivi de « … »), 0 exception. PDF identiques à l'octet près avant et après le correctif (`Date` figé, empreintes relevées sur le code d'origine) : relevé arabe de 72 lignes dont 24 libellés vocalisés, et document d'outils (troncature, coupure, nombres, pieds de page). Contre-épreuve : garde neutralisée, le nouveau test du relevé est le seul de son bloc à échouer, sur le `TypeError` de fontkit. Sept suites (`pdf-arabic-missing-anchor`, `finance-statement-voucher-pdf`, `pdf-arabic-truncation`, `arabic-pdf-renderers`, `arabic-pdf-syn-b`, `signature-seal-unicode`, `document-layout`) : 111 tests verts, 1 ignoré (le balayage exhaustif). `tsc --noEmit` de l'API à 0 erreur, ESLint à 0 erreur sur les quatre fichiers. Relecture `code-reviewer` contre la source de fontkit : 0 bloquant. **Non vérifié** : la suite complète de l'API, laissée à la CI ; aucun PDF relu à l'œil par un lecteur arabophone ; les autres PDF arabes à l'octet près (seulement par leurs suites) ; les polices devanagari et chinoise, qui reçoivent la même garde.

**Reste** — Remarques mineures de la relecture, laissées en l'état : le test de l'avertissement suppose qu'aucun autre test du fichier ne l'a déclenché avant lui (`warned` est un état de module) ; une police AAT (`morx`) avec GPOS provoquerait un avertissement inutile (aucune dans le dépôt) ; deux attentes dépendent des métriques de Noto Sans Arabic.

**Pièges** — La garde s'appuie sur des noms internes de fontkit (`_layoutEngine.engine.GPOSProcessor`) : après une montée de version, si elle ne s'installe plus elle journalise un avertissement et les tests de balayage échouent ; si le test de caractérisation échoue, fontkit teste désormais l'ancre et la garde peut être retirée. Le checkout principal `D:\APP\Immobillier` est sur une vieille branche et son `node_modules` n'a ni `subset-font` ni zod 4 : y pointer la jonction casse ts-jest (« Cannot find module 'subset-font' ») ; pointer les jonctions vers `assistant-demarrage`, racine ET `packages/api` (`regenerator-runtime` n'est que là). Le balayage complet coûte environ 1 s par graisse en Node nu, donc trop cher pour la suite courante : il reste derrière `PDF_AR_FULL_SWEEP`. Dans le test du relevé, 5 libellés sur 6 font mesurer « فِ… » (remplissages de 33 et 35 à 38 « ب », colonne de 120 pt à 8 pt) : si la colonne ou la police change, recalibrer. Avant tout `git worktree remove` de ce worktree, retirer ses deux jonctions avec `cmd /c rmdir`.

## Rendu des PDF arabes : mise en forme mémorisée (`perf/pdf-arabe-mise-en-forme`) — fusionné — 2026-12-06

**État** — PR https://github.com/bkourouma/immotopia/pull/268 fusionnée dans `main` le 2026-12-06 sur accord de l'utilisateur (commit de fusion `a348922a`, correctif `1361aac2`) ; rien n'est déployé, et rien à déployer de particulier (aucune migration, aucune variable, aucun changement visible). Worktree `.claude/worktrees/pdf-arabe-rapide`, sans `node_modules` propre : trois jonctions (racine, `apps/web`, `packages/api`) vers ceux du worktree `assistant-demarrage`.

**Constat** — Un relevé de compte en arabe de 72 lignes demandait 7 045 mises en forme fontkit pour 128 textes distincts : `TextFace.runWidth` (`packages/api/src/lib/signature/seal-text.ts`) rappelait `kit.layout()` à chaque mesure, et la troncature des libellés retirait un caractère à la fois en remesurant toute la chaîne (`fit` de `lib/finance/statement-pdf-ar.ts`, `drawArabicText` et `withPdfEllipsis` de `lib/documents/pdf-arabic.ts`). C'est ce qui avait fait dépasser 10 s au test du relevé arabe en CI (délai porté à 30 s par la PR #265), pas le chargement de la police.

**Fait** — `TextFace` mémorise la mise en forme par face et par texte (2 000 entrées au plus, la plus ancienne évincée, durée de vie du document) ; largeur et dessin partagent la même mise en forme, le calcul de largeur est inchangé au flottant près. `pdf-arabic.ts` exporte `longestFittingPrefix` (dichotomie, puis sonde des 4 préfixes suivants parce que la largeur arabe n'est pas monotone) et `truncateWithEllipsis`, utilisées par les trois troncatures, chacune gardant sa découpe (points de code plafonnés à 300, ou graphèmes). `wrapArabicText` n'est pas touché. Tests : nouveau `__tests__/unit/pdf-arabic-truncation.test.ts` (équivalence avec l'ancienne boucle recopiée dans le test, largeur strictement égale, pas de seconde mise en forme) ; dans `finance-statement-voucher-pdf.test.ts`, le délai de 30 s et son commentaire sont retirés, remplacés par un garde-fou compté (moins de 300 appels à `layout` pour le relevé de 72 lignes, 111 mesurés).

**Vérifié** — PDF identiques à l'octet près avant et après (dates figées), sur trois documents : relevé de 72 lignes du test, relevé de 60 lignes aux libellés tous différents, corpus d'outils (troncature, coupure, nombres) ; le journal de chaque texte dessiné (texte, position, taille) est identique lui aussi, et la capture de référence est reproductible (deux passes identiques sur le code d'origine). Mises en forme : 7 045 → 111, 7 078 → 413, 47 026 → 1 042. Temps processeur sous Jest : 4,9 s → 1,8 s, 7,1 s → 2,2 s, 54,5 s → 3,5 s. Le test du relevé arabe passe en 0,85 s (3 à 24 s avant, selon la charge du poste). Essai au hasard : 3 000 textes (2 992 distincts), 2 928 comparés à l'ancien balayage dans les deux découpes, 0 écart, aucun débordement de la largeur. 55 suites qui touchent un générateur PDF passant par `TextFace` : 1 055 tests verts. `tsc --noEmit` de l'API à 0 erreur, ESLint à 0 erreur sur les cinq fichiers. **Non vérifié** : la durée de bout en bout hors Jest (seul le rejeu des mises en forme l'avait été, le 2026-12-05) ; la suite complète de l'API, laissée à la CI ; les autres PDF arabes à l'octet près (appels de charges, factures de plateforme, relevés de copropriétaire : seulement par leurs suites) ; aucun PDF relu à l'œil par un humain.

**Reste** — Deux suites possibles. (1) Traitée par la PR #269 (section précédente) : plantage antérieur au correctif, reproduit sur le code d'origine : fontkit lève « Cannot read properties of null (reading 'xCoordinate') » (`GPOSProcessor.getAnchor`) dès qu'un segment se termine par un fā' portant une kasra ou une kasratân (« فِ », « فٍ »), dans les deux graisses ; « فِي » passe tant que le mot n'est pas coupé là, mais la troncature peut justement couper à cet endroit : un texte arabe vocalisé peut donc faire échouer la génération du PDF. (2) Non faite : le temps restant est le coût propre de fontkit sur chaque texte distinct (profil : 79 % du temps dans fontkit, dont 56 % dans les sondes de troncature) ; piste : estimer la coupe à partir d'une seule mise en forme du texte entier pour ne sonder que deux ou trois préfixes. La boucle de rendu reste sans `await` : l'API est occupée pendant le rendu d'un PDF.

**Pièges** — `npx jest --selectProjects api <fichier>` lance les 915 suites de l'API (l'option avale le chemin) et sature le poste : le chemin se place AVANT l'option, à vérifier avec `--listTests`. La sortie de pdf-lib est déterministe une fois `Date` figé (remplacer `global.Date` dans le test) : deux PDF se comparent alors par leur empreinte. Pour compter les mises en forme, espionner `layout` sur les copies fontkit partagées par processus (`embedUnicodeFamily(doc, 'arabic')`). Jest multiplie le coût de fontkit par 2,5 à 5 ; un test qui rejoue l'ancienne boucle sur un texte long coûte vite plusieurs secondes : garder chaque test sous 500 ms en local, la CI est 3 à 5 fois plus lente. Un générateur congruentiel écrit `seed * 1103515245` perd sa précision en JavaScript et boucle sur une centaine de valeurs : passer par `Math.imul`. Avant tout `git worktree remove` de `pdf-arabe-rapide`, retirer ses trois jonctions avec `cmd /c rmdir`, et retirer ce worktree avant `assistant-demarrage`.

## Avancement des chantiers pour le chef de chantier (`feat/avancement-chantier-chef`) — 2026-12-05

**État** — PR https://github.com/bkourouma/immotopia/pull/267 vers `main`. L'utilisateur a donné son accord le 2026-12-05 (« Oui, les deux » à « Je fusionne les PR 265 et 267 une fois vertes ? ») : la fusion automatique de GitHub est activée sur la PR (commit de fusion), elle part seule dès que les contrôles requis sont verts. **Lue dans `main`, cette section veut donc dire que la PR est fusionnée.** Rien n'est déployé (aucune variable de dépôt, donc pas de `AUTO_DEPLOY_STAGING`). Branche depuis `origin/main` `d45ef0fd`, `main` (`8bafc07b`) fusionné dedans ; commits `67b92e41` (fonctionnalité), `396e935b` (suites de la relecture et de l'audit), le commit de fusion, la passation `5fc03964`, puis le correctif de CI (route classée CONSTRUCTION dans les abonnements, seed du rôle doublé dans un test). Une migration de **données** à jouer au déploiement : `20261205100000_finance_site_progress_record_permission` (un droit, trois attributions, aucun changement de schéma, idempotente). Worktree `.claude/worktrees/nostalgic-proskuriakova-4f498b` (trois jonctions `node_modules`, voir Pièges de la section suivante). Démo figée : worktree sur `396e935b`, migration jouée sur `immotopia_demo`, `api-demo` et `web-demo` arrêtés. Autre PR de la même session : https://github.com/bkourouma/immotopia/pull/265 (`fix/test-releve-pdf-arabe-delai`) — délai explicite de 30 s sur le premier test de `finance-statement-voucher-pdf.test.ts` — **fusionnée dans `main` le 2026-12-05** (`f99d99cb`) sur le même accord ; elle n'élargit que le délai, la lenteur de la mise en forme arabe reste à corriger.

**Fait** — Décision de l'utilisateur du 2026-12-05 : le Chef de chantier saisit l'avancement sur un écran web sans aucun montant. Constat de départ : `TENANT_SITE_MANAGER` ne portait que `STOCK_COUNT` et n'ouvrait ni la liste ni la fiche d'un chantier (la passation précédente disait à tort qu'il lisait l'historique). Nouveau droit `FINANCE_SITE_PROGRESS_RECORD`, porté par défaut par `TENANT_ADMIN`, `TENANT_SITE_MANAGER` et le super-administrateur (seeds `finance-permissions-seed.ts`, `site-manager-role-seed.ts`, migration de données). API : `GET /api/tenants/:tenantId/finance/sites-progress` (`listSitesProgressBoard`, six champs : `id`, `name`, `zone`, `status`, `progressPercent`, `lastEntryDate`) ; gardes `requireSiteProgressRead` (`FINANCE_ACCOUNTS_READ` ou le nouveau droit) sur les deux lectures et `requireSiteProgressRecord` (`FINANCE_SITES_MANAGE` ou le nouveau droit) sur la saisie, dans `finance-rbac-middleware.ts` ; la saisie refuse (400) une date au-delà du lendemain (`schemas-pilotage.ts`) ; `createdByLabel` ne retombe sur l'e-mail de l'auteur que pour un appelant qui a `FINANCE_ACCOUNTS_READ` (`canRevealCreatorEmail` dans le contrôleur, sinon nom ou « Collaborateur »). Web : page `pages/finance/AvancementChantiers.tsx` (`/tenant/:tenantId/finance/avancement-chantiers`, cartes sur mobile, tiroir qui reprend `SiteProgressSection`), entrée de menu « Chantiers et stock > Avancement des chantiers » et onglet du même nom, tous deux avec le seul droit de saisie ; onglets de « Suivi des chantiers » filtrés par droit (`filterWorkspaceTabsByPermission`, « Tableau de bord » demande `FINANCE_REPORTS_READ`) ; `ProtectedRoute` accepte `anyPermission` ; clé de cache `sites-progress-board`, invalidée après chaque relevé. Aide en ligne, traductions anglais et arabe, specs 018 et 041, `DEPLOIEMENT.md` (étape 10), classeur des fonctionnalités (3 lignes modifiées, 1 ajoutée) et miroir.

**Vérifié** — Sur `396e935b`, en série : Vitest 20 fichiers et 244 tests, Jest 5 suites et 69 tests, `npm run typecheck` à 0 erreur, ESLint à 0 erreur sur les fichiers touchés, `check:architecture`, `help:check` (195 sur 195), `i18n:check` web et API, `wiki:check`. Relecture `code-reviewer` sans bloquant et audit `security-auditor` (0 critique, 0 élevé, 2 moyens) : tout est corrigé. Recette navigateur sur la démo, agence « Pack Promoteur · 6 mois » : Chef de chantier (menu réduit à une entrée, un seul onglet, saisie 201 et liste rafraîchie, date future refusée 400 avec le message français, liste des chantiers et fiche refusées), administrateur (entrée de menu, quatre onglets, fiche inchangée), comptable (ni entrée ni onglet, fiche en lecture, écran lisible par son adresse). Sur `67b92e41` seulement : 375 px, anglais, arabe. Premier passage de CI de #267 : 7 contrôles verts, API rouge sur deux suites liées au diff (`route-features`, `rbac-accountant-rental-read`), corrigées et rejouées en local avec `routes-inventory` et `finance.site-progress-board` (4 suites, 41 tests). **Non vérifié** : la CI de #267 après ce correctif ; les suites complètes et `test:isolation` en local ; la migration ailleurs que sur la base de démo ; le téléchargement de l'export ; un chantier clôturé ; plus de 20 chantiers ; un rôle Chef de chantier aux menus personnalisés ; l'arabe non relu par un humain.

**Reste** — Vérifier que #267 est bien fusionnée (sinon lire sa CI : un contrôle rouge bloque la fusion automatique, et personne n'est réveillé, la correction automatique n'étant pas activée), puis lire la CI de `main`. Déploiement sur sa décision, avec les deux migrations en attente (`20261204120000_onboarding_skipped_objectives`, `20261205100000_finance_site_progress_record_permission`). Points à trancher par le fondateur : le Chef de chantier voit et saisit sur **tous** les chantiers de l'agence (`ConstructionSite.managerId` existe mais rien ne l'alimente ; son rattachement à un chantier ne vit que dans `StockWhatsappRegistrationSite`) ; la saisie reste acceptée sur un chantier clôturé ; seuls l'administrateur et le Chef de chantier saisissent par défaut. Constats mineurs non corrigés : bouton « Nouveau chantier » visible sur la page « Accès non autorisé » de la liste des chantiers ; le texte d'aide du formulaire parle de « la fiche » que le Chef de chantier ne voit pas ; en arabe, l'en-tête « الورشة » ne reprend pas « المشاريع » du menu ; par son adresse, le comptable voit l'écran sans onglet actif. Données de recette laissées dans la démo : deux relevés du 2026-12-05 (40 % puis 45 %) sur le « Chantier de recette — inventaire WhatsApp » de l'agence « Pack Promoteur · 6 mois ».

**Pièges** — Le droit ne doit ouvrir aucune route qui porte un montant : `finance.site-progress-board.test.ts` vérifie les six champs et les gardes, à étendre avant d'ajouter un champ. Un onglet d'espace de travail déclaré `ownMenuEntry` a sa propre entrée de menu et ne doit pas allumer l'entrée de son espace (`financeWorkspaceActiveFor` l'ignore). `filterWorkspaceTabsByPermission` laisse tout visible quand les droits sont inconnus (`null`) ou vides : c'est la garde de route qui refuse, pas l'onglet. `ProtectedRoute` sans `anyPermission` exige toujours TOUS les droits listés. `seedSiteManagerRole` (appelé par `rbac-seed.ts` après `seedFinancePermissions`) lève « permission absente » si l'un de ses deux droits manque : un test qui double `finance-permissions-seed` doit aussi doubler `site-manager-role-seed` (cas de `rbac-accountant-rental-read.test.ts`, rouge au premier passage de CI). La migration de données, elle, saute sans échouer l'attribution à un rôle absent de la base. Toute route d'agence nouvelle se classe dans `lib/subscription/route-features.ts` (`route-features.test.ts`) : non classée, le garde d'abonnement la laisse passer avec un simple avertissement — `sites-progress` est classée CONSTRUCTION. Ces deux suites ne font pas partie des tests « ciblés » évidents : avant de pousser une route ou un droit nouveaux, jouer aussi `route-features`, `routes-inventory` et les suites `*permissions*` et `rbac-*`. `permissions.test.tsx` (« affiche le refus d'accès… ») dépasse son délai sur ce poste même sur le code de `main` (import à froid d'`AccessDenied`) : le nouveau test de la garde double ce composant. Pour vérifier un refus du serveur que l'écran empêche (date future), un `fetch` avec `credentials: 'include'` depuis la page connectée suffit : l'authentification est par cookie. Traductions API : « relevé » se dit « entry » et « بيان », pas « reading ».

## Assistant de démarrage et avancement de chantier — fusionné — 2026-12-05

**État** — Fusionnés dans `main` le 2026-12-05, sur un « oui » de l'utilisateur nommant les deux PR, par commit de fusion : https://github.com/bkourouma/immotopia/pull/260 (`orch/2026-12-04-assistant-demarrage`, commit `b58636b3`), puis https://github.com/bkourouma/immotopia/pull/261 (`feat/avancement-chantier`, reciblée sur `main`, commit `d45ef0fd`). **Rien n'est déployé** : la variable de dépôt `AUTO_DEPLOY_STAGING` est absente, une fusion ne déploie donc rien. Une migration à jouer au déploiement : `20261204120000_onboarding_skipped_objectives` (une table, aucune donnée modifiée). La fusion de #260 apporte aussi dans `main` les deux tests réparés (`7b012511` conversion PDF, `9f34d58a` solde de tout compte) : la PR https://github.com/bkourouma/immotopia/pull/262 (ce second correctif, seul) est devenue sans objet. La CI de `main` sur `d45ef0fd` est verte. Le 2026-12-05, sur accord de l'utilisateur : #262 fermée sans fusion, et la passation de ces fusions (https://github.com/bkourouma/immotopia/pull/264) fusionnée dans `main` (`8bafc07b`). Les branches distantes `orch/2026-12-04-assistant-demarrage` et `feat/avancement-chantier` sont conservées. Worktrees encore présents : `.claude/worktrees/assistant-demarrage` (dépendances propres ; deux commits de passation locaux jamais poussés, `9a47555a` et `ff25f02a`, périmés depuis la fusion) et `.claude/worktrees/nostalgic-proskuriakova-4f498b` (trois jonctions `node_modules` vers le premier, voir Pièges). Les branches locales de lot `orch/2026-12-04-assistant-demarrage-lot-0`, `-f`, `-e`, `-s`, `-l`, `-p`, `-z` restent. Proposition (poids, contrat) et suivi : `.orchestration/2026-12-04-assistant-demarrage/` du checkout principal. Démo figée : voir la section `feat/avancement-chantier-chef` plus haut (dépendances réinstallées pour zod 4 ; la base de démo garde la table de la migration).

**Fait** — Spec 051 : objectifs de paramétrage pondérés, sur 100 points par parcours, cochés seuls dès que la donnée existe. Quatre parcours dérivés des packs (Syndic, Gestion locative, Promotion et chantiers, Patrimoine), chacun ouvert par l'étape commune « Mon agence » (12 points, retirée pour un espace particulier) ; chiffre global = moyenne des parcours. API : `packages/api/src/lib/onboarding/` (types, contexte, registre, moteur, `tracks/*.ts`, `shared-detections.ts`), `services/onboarding-service.ts` (cache brut de 30 s par agence, `?fresh=1` borné à 5 s), `GET /api/tenants/:tenantId/onboarding` (tout collaborateur) et `PUT …/onboarding/objectives/:objectiveKey` (`TENANT_SETTINGS_EDIT`) pour écarter ou réactiver un objectif, modèle `OnboardingSkippedObjective`. Web : carte « Objectifs de démarrage » du tableau de bord (`components/onboarding/`), page `/tenant/:tenantId/demarrage` (`pages/onboarding/`), entrée de menu visible par tous, aide en ligne. Avancement de chantier : onglet « Avancement » de la fiche d'un chantier (`/tenant/:tenantId/finance/chantiers/:siteId?onglet=avancement`, `apps/web/src/components/finance/SiteProgressSection.tsx`, branché dans `pages/finance/ChantierDetail.tsx`) avec l'historique des relevés (ordre du serveur, le premier est « Dernier relevé »), l'export, les cartes sur mobile et un formulaire de saisie rendu seulement avec `FINANCE_SITES_MANAGE` (droit de la route `POST …/finance/sites/:siteId/progress`) ; l'objectif `promotion.chantier.avancement` du parcours Promotion est applicable et pointe sur cet onglet (hypothèse H9 de la spec livrée). Traductions anglais et arabe, aide en ligne, classeur des fonctionnalités et miroir à jour pour les deux.

**Vérifié** — CI des deux PR verte, 8 contrôles sur 8 (suites complètes API et web, étanchéité entre agences, build, infra), sur les têtes fusionnées : `97b9c11e` pour #260, `82a19d46` pour #261. Celle de #261 a tourné contre la branche de l'assistant, avant le reciblage sur `main` ; l'écart avec `main` se limitait à #259 (Dockerfile de l'API), fusion à blanc propre et PR « CLEAN » après reciblage. Assistant : relecture de code sans bloquant, audit de sécurité (0 critique, 0 élevé, un moyen et deux faibles corrigés), recette navigateur en deux passes (9 scénarios sur 9 à la seconde, anglais, arabe, 1280 et 375 px). Avancement : relecture `code-reviewer` (remarques corrigées), recette navigateur sur la démo (objectif « À faire » puis « Fait » après la première saisie, refus du pourcentage vide ou hors bornes et de la date future, relevé antérieur qui ne change pas la carte, 375 px, anglais, arabe, compte comptable sans formulaire). **Non vérifié** : l'espace d'un particulier dans le navigateur (aucun compte de test) ; le clic sur « Créer un mandat de gestion » avec un bien de client à mettre sous mandat ; le paiement en ligne en mode réel ; le cache de l'assistant sur plusieurs instances ; le téléchargement réel de l'export des avancements ; un chantier clôturé ; l'arabe n'est pas relu par un humain ; `security-auditor` non lancé sur l'écran d'avancement (aucune route, garde ni modèle modifié).

**Reste** — Déploiement staging puis production sur décision de l'utilisateur, avec la migration. Hypothèses métier à valider par le fondateur : seuil « premier élément créé », paiement en ligne compté en mode réel seulement, parcours entièrement écarté compté 100 % dans la moyenne (33 % affiché sans rien faire sur trois parcours), portail propriétaire coché seulement à la première connexion d'un propriétaire, espace particulier allégé, carte masquée par navigateur ; pour l'avancement : seul l'administrateur d'agence a `FINANCE_SITES_MANAGE` par défaut (un comptable lit l'historique sans saisir ; le Chef de chantier n'ouvrait ni la liste ni la fiche, ce que traite la branche `feat/avancement-chantier-chef`, qui fait aussi refuser les dates futures par le serveur), commentaire limité à 500 caractères à l'écran. Données de recette laissées dans la démo : le fournisseur « Fournisseur Recette Demarrage SARL », le contact « Recette Demarrage », et deux relevés (35 % au 2026-12-05, 20 % au 2026-11-20) sur le « Chantier de recette — inventaire WhatsApp » de l'agence « Pack Opérateur intégré · 6 mois ». Worktrees et branches locales à retirer quand les sessions sont closes.

**Pièges** — Ajouter ou modifier un objectif : `tracks/<parcours>.ts`, libellé en `() => t('…')` avec des apostrophes droites, puis `npm run i18n:extract -w @immotopia/api` et les deux traductions ; `onboarding-assembly.test.ts` vérifie que chaque parcours totalise 100 dans les huit situations de packs. Une règle qui vaut pour plusieurs parcours (modèle de document, paiement en ligne, prélèvement, contact CRM) vit dans `shared-detections.ts`, pas dans un parcours. Toute détection nomme `tenantId` (ou la relation parente) ; une exception de détection vaut « à faire » et se journalise, elle ne casse pas la réponse. Le cache est par processus : un test du service appelle `clearOnboardingCache()`. En démo et en staging, « Activer le paiement en ligne » reste « à faire » (mode réel exigé). Les points affichés ne sont plus ronds dès qu'un objectif est écarté ou non applicable. Le relevé d'avancement en vigueur est celui dont la DATE est la plus récente, pas le dernier saisi : `ConstructionSite.progressPercent` ne bouge pas quand on saisit un relevé antérieur. La fiche d'un chantier répond 403 à un magasinier (pas de `FINANCE_ACCOUNTS_READ`), comportement antérieur. Avant tout `git worktree remove` de `nostalgic-proskuriakova-4f498b`, retirer ses trois jonctions avec `cmd /c rmdir` (jamais `rm -rf` : il viderait le `node_modules` du worktree `assistant-demarrage`), et retirer ce worktree-là avant `assistant-demarrage`. Prévisualisation : l'outil lit le `.claude/launch.json` du dossier où la session est ouverte ; `api-demo` et `web-demo` (chemin relatif au checkout principal) se lancent tels quels depuis le checkout principal, et échouent depuis une session ouverte dans un worktree (« Le chemin d'accès spécifié est introuvable ») : y ajouter le temps de la recette une configuration au chemin absolu, non commitée. L'outil peut annoncer 8801 et 3301 : les ports réels restent 8800 et 3300 (vérifier `/health`). Dans une série d'actions navigateur, naviguer avant de redimensionner ; la langue est une préférence du compte, la remettre par le sélecteur et non par `localStorage`. Suite API complète en local : 4 processus au plus, sinon des délais dépassés sans rapport. Après un commit, lint-staged laisse des fichiers « modifiés » par leurs seules fins de ligne et `git worktree remove` refuse : `git add -u` rafraîchit l'index, sans forcer. Un `cd` au premier niveau d'une commande Bash déplace la session : passer par un sous-shell ou `git -C`. Un échec en CI dans une suite sans rapport avec le diff peut venir d'une promesse laissée en vol par la suite précédente du même worker (cas de `pdf-convert-hardening.test.ts`) : chercher la première suite rouge du worker. Un `jest.spyOn(Date, 'now')` ne fige pas `new Date()` : figer `Date` entier (`jest.useFakeTimers({ now, doNotFake: [minuteries] })`) ; d'autres tests portent sans doute des dates en dur de fin 2026 ou début 2027, donc devant un contrôle API qui rougit un matin sans changement de code, regarder d'abord la date. La CI dure environ 28 minutes sans filtre de chemins : ne pas pousser un commit de documentation sur une PR verte juste avant sa fusion. Une PR empilée dont la base vient d'être fusionnée dans `main` se recible par `gh pr edit <n> --base main` ; ses contrôles restent attachés à sa tête.

## Garde tenant et clés composites (`fix/garde-tenant-cles-composites`) — 2026-12-03

**Constat** — `SUBSCRIPTION_ENFORCEMENT=enforce` en staging (03/10) et production (30/11) ; `TENANT_GUARD_MODE=warn` partout (fichiers d'environnement relus sur le serveur le 2026-12-03). Journaux 7 jours : 485 avertissements en staging, 146 en production, presque tous `EmailNotificationConfig.findUnique` et `WhatsappNotificationConfig.findUnique` (envois de 07:00), plus `TenantClient` et `LandLeaseAccrual`. Cause : `tenantClause` ne lisait pas le champ d'agence dans une clé unique composite (`tenant_id_notification_key`, `userId_tenantId`) : faux positifs, et en `enforce` ces lectures auraient levé une 500.

**Fait** — `prisma-tenant-guard-extension.ts` reconnaît le champ dans un objet de clé composite (`compoundUniqueTenantState`) ; nouveau test `__tests__/unit/tenant-guard.cle-composite.test.ts`. Les 4 suites `tenant-guard*` et `schema-tenant-coverage` passent.

**Déploiement du staging (2026-12-05)** — PR #257 (garde) et #259 (`Dockerfile` API de retour sur `node:22-alpine`, le bump `node:25` cassait `npm prune`) fusionnées ; `deploy.sh staging` réussi sur `78d7a09c` (migrations à jour, HTTPS 200). Checkout du serveur sur `78d7a09c`. Journaux du nouveau conteneur : l'envoi de 07:00 UTC a tourné avec **0** avertissement `Tenant guard` (contre ~140 par jour avant) ; `TenantClient` et `LandLeaseAccrual` pas encore vus passer. Inventaire XML brut (staging) : 0 modèle à balise brute sur 74, 5 modèles « illisibles » de l'agence `385a1e76…` à faire corriger. `WHATSAPP_GROUP_ALLOWED_TENANT_IDS` absente des deux fichiers d'environnement : groupe WhatsApp coupé pour toutes les agences (accepté en staging) ; lien d'invitation à régénérer par le propriétaire. Un conteneur voisin (`mission-control`) a redémarré pendant le build, cause inconnue. La production n'est pas déployée.

**Reste** — Relire encore 24 h de journaux du staging (`docker logs immotopia-saas-api | grep "Tenant guard"`) : il ne doit rester que de vrais cas. Puis `TENANT_GUARD_MODE=enforce` au staging, ensuite à la production, sur accord de l'utilisateur. Les piles d'appel des avertissements sont vides : si des cas subsistent, les relier à leur appelant avant de basculer.

**Pièges** — `property-service.list-tenant-guard.test.ts` échoue ici sur `subset-font` absent de l'installation partagée (sans lien avec ce lot). Worktree `.claude/worktrees/garde-tenant` : jonctions `node_modules` (racine et `packages/api`) à retirer avec `rmdir` AVANT `git worktree remove`.

## Audit de sécurité du 2026-11-30 (`orch/2026-11-30-securite`) — fusionné — 2026-12-03

**État** — PR https://github.com/bkourouma/immotopia/pull/251 **fusionnée dans `main` le 2026-12-03 à 13:18 UTC** (commit de fusion `8e245f64`, contenu identique à la tête vérifiée `5d5bb25d`), sur accord de l'utilisateur. **Rien n'est déployé** : la variable de dépôt `AUTO_DEPLOY_STAGING` n'existe pas, donc une CI verte sur `main` ne déploie pas le staging (les exécutions du workflow de déploiement sortent « skipped »). La CI de `main` sur `8e245f64` tournait encore à la passation. Worktree `.claude/worktrees/securite` (dépendances propres par `npm ci` : aucune jonction, il peut se retirer par `git worktree remove`), passé sur la branche `docs/handoff-audit-securite-fusionne`, qui ne porte que cette mise à jour du carnet. Les worktrees de lot sont tous retirés ; les branches `orch/2026-11-30-securite-lot-1` à `-lot-f` restent en local. Aucune migration. Rapport pour le propriétaire : [AUDIT_SECURITE_2026-11-30.md](../governance/AUDIT_SECURITE_2026-11-30.md) ; suivi du chantier, constats et bilan : `.orchestration/2026-11-30-securite/` du checkout principal (`suivi.md`, `constats.md`, `bilan-correctifs.md`).

**Fait** — Audit en lecture seule de six territoires sur `3740be77` : 0 critique, 2 élevées, 5 moyennes, 12 faibles. Correctifs en cinq lots, chacun relu par un vérificateur indépendant : accès support borné à l'agence choisie (jeton, garde d'agence, gardes de portail, routes « mon compte », signatures ; deux relectures adversariales, dernier verdict « sûr ») ; maintenance « Mes demandes » limitée au demandeur côté serveur (`maintenance-requester-scope-middleware.ts`) ; ajustement de dépôt de garantie réservé à l'administrateur, avec note et plafond ; paiement en ligne du portail sérialisé ; modèles de documents sans XML brut ; groupe WhatsApp réservé aux agences de `WHATSAPP_GROUP_ALLOWED_TENANT_IDS` ; désinscription newsletter effective ; routes françaises de paiement interdites à l'assistant ; proposition commerciale et identifiants retirés de l'arbre. Lot final : catalogue de l'assistant, 15 libellés traduits, classeur (30 lignes), `SECURITY.md`, `DEPLOIEMENT.md`.

**Vérifié** — Par lot, chaque fois par un vérificateur indépendant. Vérification finale de l'assemblage sur `2e9f5756` : `tsc --noEmit` API et web à 0 erreur, lint à 0 erreur, `check:architecture`, `wiki:check`, `i18n:check`, `help:check`, `a11y:contrast`, build web, 780 suites Jest liées aux 42 sources modifiées (779 vertes, la 780ᵉ est le test corrigé depuis par `1f271c05`), 18 fichiers Vitest ciblés (111 tests). Première CI de la PR, sur `2e9f5756` : 7 jobs verts sur 8 (web, isolation sur base dédiée, infra), le job API rouge sur ce seul test. Après la fusion de #250 (`fd98868c`) : typecheck, `i18n:check` des deux paquets, `wiki:check`, 18 suites Jest liées (190 tests), build web, chunk d'entrée à 235 980 o pour un budget de 236 544 o. Dernière CI de la PR, sur `5d5bb25d` : 8 jobs verts sur 8, suite complète de l'API et du web comprise. **Non vérifié** : aucun parcours navigateur ni recette sur la démo (formulaire de mouvement de dépôt de garantie, import CSV de la newsletter, page du groupe WhatsApp, accès support borné à une agence) ; verrous consultatifs jamais joués sur un vrai PostgreSQL hors CI ; nombre de modèles d'agence contenant `{{@…}}` inconnu.

**Reste** — Déploiement, sur accord de l'utilisateur, staging puis production (commandes dans la section « Fusion des PR ouvertes et accès support » plus bas). Avant chaque pile : `ops:list-rawxml-templates` et pose de `WHATSAPP_GROUP_ALLOWED_TENANT_IDS` (sinon le groupe WhatsApp s'arrête pour toutes les agences) : procédure dans DEPLOIEMENT.md, « Correctifs de sécurité du 2026-11-30 ». Recette navigateur des écrans touchés, jamais faite. Actions du propriétaire dans le rapport, section 6 : régénérer le lien d'invitation du groupe WhatsApp, purger l'historique git du dépôt public s'il le souhaite, mots de passe des comptes de démonstration, `server_tokens off` à l'hôte. À valider : le rôle agent garde le statut d'une présélection par `CRM_DEALS_EDIT` ; l'assistant garde l'accès aux comptes de trésorerie ; un collaborateur sans fiche contact unique ne peut plus commenter une demande de maintenance. Vu en passant, hors chantier : une exécution manuelle du workflow de déploiement lancée le 2026-11-30 sur `ed2d478e` attend toujours une approbation dans GitHub.

**Pièges** — `deploy.yml` déploie le staging à chaque CI verte de `main` dès que la variable de dépôt `AUTO_DEPLOY_STAGING` vaut `true` : la vérifier (`gh variable list`) avant d'affirmer qu'une fusion ne déploie rien. Chaque PR fusionnée dans `main` retouche ce carnet et met les autres PR en conflit sur ce seul fichier, ce qui arrête leur CI : fusionner `main` dans la branche en gardant les deux sections. Le chunk d'entrée web n'a plus que 564 o de marge. Un handler « demandeur » de maintenance appelé sans le middleware de périmètre répond 403 : tout test qui l'appelle en direct doit poser `req.maintenanceRequester`. Un test qui remplace tout `utils/jwt-utils` par un mock n'a pas besoin de `supportAccessTenantScope` : le helper vit dans `utils/support-access-scope.ts`. Le catalogue de l'assistant se régénère (`npm run ai:catalog -w @immotopia/api`) dès qu'une garde de route change, pas seulement quand une route apparaît. Le hook `validate-bash.sh` refuse une commande composée qui contient à la fois `git push` et `--force` (par exemple suivi d'un `git worktree remove --force`) : séparer les commandes. Jest local sans `--forceExit` laisse des processus suspendus (limiteurs de débit chargés par `routes-inventory`). 167 traductions orphelines côté API et 5 côté web, antérieures au chantier, attendent un `--prune` dans une tâche à part.

## `fix/test-audit-plafond-timeout` — test d'audit instable en CI — 2026-12-03

**État** — PR https://github.com/bkourouma/immotopia/pull/256 vers `main`, à fusionner par l'utilisateur ; rien à déployer (un fichier de test, aucun code de production). Branche depuis `origin/main` `8e245f64`, commit du correctif `e3843651`. Worktree `.claude/worktrees/suspicious-northcutt-c855b2`, sans `node_modules` : les trois jonctions posées vers ceux du worktree `securite` sont retirées en fin de session (à reposer avant un nouveau commit, puis à retirer avec `cmd /c rmdir` AVANT toute suppression du worktree).

**Fait** — Le cas « (f) N4 » de `packages/api/__tests__/unit/audit-impersonation-durable.test.ts` avait dépassé le délai Jest de 10 s en CI (run 47120703284, PR #230), seul échec sur 15 170 tests. Cause mesurée : base en panne à levée synchrone, chaque `logAuditEvent` au-delà du seuil tente une vidange ratée qui reçoit toute la file (environ 9 900 par cas), et le `jest.fn` de `createMany` retenait chaque lot dans `mock.calls` : 50 millions de références, environ 400 Mo par cas, pour les cas (c) et (f). Correctif : un interrupteur `databaseDown` dans le double de `utils/database` lève sans rien enregistrer. Scénario, plafond de production (10 000) et assertions inchangés.

**Vérifié** — Cas (f) : 1,3 à 2,1 s avant, 0,44 à 0,48 s après, en paires alternées ; tas en fin de fichier 2,7 Go avant, 1,9 Go après. Tas plafonné à 2 560 Mo : l'ancienne version s'arrête sur « heap out of memory » ; la nouvelle passe à 1 984 Mo. 5 passes de suite, 3 passes pendant deux lancements de `routes-inventory`, deux mutations de `capQueue` qui font bien échouer (f), typecheck de l'API à 0 erreur, ESLint à 0 erreur. **Non vérifié** : le dépassement de 10 s lui-même n'a pas été reproduit en local (ralentissement jusqu'à 3,9 s, puis arrêt mémoire) ; la suite complète de l'API n'est jouée que par la CI.

**Reste** — Voir la CI de #256 verte, puis fusion par l'utilisateur. Deux suites possibles, non faites : le job API de la CI ne fixe ni `--max-old-space-size` ni `--workerIdleMemoryLimit`, alors que compiler un seul fichier avec ts-jest occupe 1,9 Go de tas ; dans `audit-service.ts`, des vidanges qui échouent de façon asynchrone remettent leurs lots en tête de file dans l'ordre inverse, si bien que le plafond ne jette pas strictement les lignes ordinaires les plus anciennes (lu dans le code, non rejoué ; les lignes `IMPERSONATION_*` ne sont pas concernées).

**Pièges** — Un `jest.fn` appelé dans une boucle retient tous ses arguments : pour simuler une panne répétée des milliers de fois, lever en dehors du `jest.fn`. Mesurer la mémoire d'un fichier de test : `--logHeapUsage`, et `NODE_OPTIONS=--max-old-space-size=<Mo>` pour reproduire une pression mémoire (sous 1 900 Mo, la compilation ts-jest seule échoue). Le `tsconfig.json` de l'API exclut `__tests__` : `npm run typecheck` ne vérifie pas un fichier de test, c'est ts-jest qui le fait à l'exécution. Le `node_modules` du checkout principal est très en retard sur `main` (verrou et schéma Prisma différents) : pour un worktree parti de `main`, viser ceux de `securite` ou de `fusion-pr`.

## `fix/notifications-liens-arabe-suites` — 2026-12-01

**État** — PR #249 (notification de ticket qui menait à la connexion, mois en arabe, tiroir de navigation en RTL) **fusionnée dans `main` le 2026-12-01** (commit de fusion `a05e4dd2`), sur accord de l'utilisateur. Suite ouverte : branche `fix/notifications-liens-arabe-suites`, trois commits de code depuis `a05e4dd2`, dernier commit de code `05fc14c8`, PR vers `main` à fusionner par l'utilisateur. Rien n'est déployé. Worktree `.claude/worktrees/distracted-knuth-6e9dec`, sans `node_modules` : les trois jonctions posées vers ceux de `fusion-pr` pour le hook de commit sont retirées en fin de session (à reposer avant un nouveau commit, puis à retirer avec `cmd /c rmdir` AVANT toute suppression du worktree).

**Fait** — Trois suites choisies par l'utilisateur après #249. Notifications de paiement de loyer : les e-mails de déclaration (vers les administrateurs de l'agence), de validation, de refus et d'affectation (vers le locataire) n'enregistraient AUCUN lien dans le journal, si bien qu'un clic dans la cloche ne menait nulle part ; ils journalisent maintenant le chemin interne (`/tenant/<agence>/rental/leases/<bail>`, `/tenant/payments`), l'e-mail gardant son lien de connexion ; le propriétaire n'a pas de lien (`agency-notification.ts`, `rental-payment-declaration-service.ts`, `rental-payment-service.ts`). BUG-2026-11-30-009 : `Dashboard.tsx` fabriquait ses pluriels en injectant un « s » dans la clé (« قسطs » en arabe) et laissait « transactions suivies » et « contact(s) » hors de `t()` ; une clé complète par forme, catalogues `en` et `ar` complétés, rendu français et anglais inchangé. Tiroir de la cloche : `NotificationBell.tsx` l'ouvre du côté de la fin de ligne, à gauche en arabe.

**Vérifié** — Typecheck 0 erreur, 6 fichiers Vitest ciblés (87 tests), 2 suites Jest ciblées (7 tests), ESLint 0 erreur, `check:architecture`, `i18n:check` web et API, `wiki:check`, build web et chunk d'entrée à 235 948 o pour un budget de 236 544 o (non relevé). Relecture de sécurité : GO, aucun constat. Recette navigateur sur la démo locale à `05fc14c8` : tableau de bord en arabe sans lettre latine collée ni libellé français (« الأقساط المتأخّرة: 2 », « المعاملات قيد المتابعة: 4 », « الإقرارات في انتظار الاعتماد: 2 »), rendu français inchangé, tiroir de la cloche `ant-drawer-left` ancré à gauche en arabe et `ant-drawer-right` en français ; démo remise sur `5eeed861`.

**Reste** — CI de la PR de suite à voir verte, fusion par l'utilisateur. Sans test automatique : les trois appels de validation, de refus et d'affectation (un champ `journal.link` ajouté, relu et typé ; les monter demande les gros services de paiement) ; seul l'appel de déclaration vers l'agence a son test. Non rejoué dans le navigateur : le clic sur une notification de paiement créée après le correctif (il faut une déclaration faite depuis le portail locataire ; les notifications déjà en base gardent un lien vide), et, hérité de #249, le clic sous accès support et depuis le portail locataire. Traductions arabes des nouvelles clés à faire relire par un humain. Classeur des fonctionnalités non touché : aucun écran, action, route ni menu ajouté ou retiré.

**Pièges** — Les liens `/login?redirect=…` que l'on trouve par recherche dans `packages/api/src` ne vont que dans le corps des e-mails : seul `journal.link` alimente la cloche (vérifier l'appel avant de conclure). `syndic-coowner-portal-service.ts` construit un lien qui peut porter un jeton d'activation : ne jamais le journaliser. `docs/architecture/i18n.md` ne décrit pas de convention de pluriel ; l'usage du dépôt est une clé complète par forme, choisie par un ternaire. `npm run i18n:extract -- --prune` déplacerait aussi cinq traductions orphelines sans rapport : retirer les anciennes clés à la main. Depuis un worktree, `api-demo` et `web-demo` de `.claude/launch.json` échouent (« chemin introuvable ») : leur `cd /d .claude\worktrees\demo` est relatif au checkout principal ; il faut une configuration temporaire au chemin absolu, non commitée. Panneau du navigateur masqué : poser une taille de fenêtre (`resize_window`) sinon la page fait 0 px, et juger le côté d'un tiroir par sa classe et son style calculé, son animation n'avançant pas. Après un commit, lint-staged laisse des fichiers « modifiés » qui ne diffèrent que par les fins de ligne : `git add` sur ces fichiers rafraîchit l'index. Le budget du chunk d'entrée n'a plus que 596 o de marge : `api-client.ts` en fait partie, et `reauth=1` (posé par `redirectToLogin` et par `AcceptInvitePage`) garde le formulaire de connexion affiché même avec une session ouverte.

## `fix/url-site-agence-et-divers` — 2026-12-03

**État** — PR https://github.com/bkourouma/immotopia/pull/255 vers `main`, non fusionnée, rien déployé. Branche depuis `origin/main` `8e245f64`, dernier commit de code `7cd0e68b`. Worktree `.claude/worktrees/sharp-nash-af992b`, sans `node_modules` : les trois jonctions posées vers ceux du worktree `securite` (même `package-lock.json` et même schéma Prisma que `main`) sont retirées en fin de session ; à reposer avant un nouveau commit, puis à retirer avec `cmd /c rmdir` AVANT toute suppression du worktree. Aucune migration.

**Fait** — Trois défauts de `main` relevés par l'audit mené pendant la migration zod 4 (#231). Site web d'une agence : `website` passe par `httpUrl()` (http et https seulement) à la création, à la modification par le super-admin et à l'auto-édition (`tenant-controller.ts`) ; `z.string().url()` acceptait `javascript:`, `data:` et `file:`. Messages « mis Ã jour » des deux PATCH réencodés. `REFRESH_TOKEN_SECRET`, que rien ne lit, retirée de `env.example`, des documents d'installation, du script de préparation du poste, de la configuration des tests et du skill de lancement ; `SECURITY.md` et `.claude/rules/security.md` disent que seul `JWT_SECRET` existe (jetons de rafraîchissement : valeurs aléatoires opaques, empreinte SHA-256, sans secret). Aucune variable ajoutée.

**Vérifié** — 4 suites Jest ciblées (70 tests, dont le nouveau `tenant-controller-website-url.test.ts` et `routes-inventory`), `npm run typecheck` à 0 erreur, `npm run lint` à 0 erreur, `wiki:check`, `i18n:check` de l'API. **Non vérifié** : suite complète en local (CI), parcours navigateur, contenu des bases (aucune lue), site vitrine hors dépôt.

**Reste** — Fusion par l'utilisateur. Avant ou après déploiement, sur chaque pile et en lecture seule : `SELECT id, name, website FROM tenants WHERE website IS NOT NULL AND website !~* '^https?://';` — une agence qui porte une telle valeur verra « Données invalides » en enregistrant ses paramètres tant que le champ n'est pas corrigé. Suites non faites : `updateTenantHandler` et `updateTenantSelfHandler` à passer à `asyncHandler` et à `t()` ; `packages/api/README.md` cite encore le port 8000 ; `specs/1-auth-login/*` mentionne toujours `REFRESH_TOKEN_SECRET` (historique).

**Pièges** — `website` n'est rendu nulle part comme lien dans ce dépôt (texte dans `TenantDetail.tsx`, champs de formulaire), mais il sort sans authentification par `GET /api/tenants` et `GET /api/tenants/slug/:slug`. `httpUrl()` renvoie un schéma à effet : pour garder un `.trim()`, écrire `z.string().trim().pipe(httpUrl())`. `prettier --check` échoue sur tout fichier d'un checkout en CRLF : comparer plutôt la sortie de Prettier au fichier sans `\r`. Le hook de commit reformate en entier un `.md` indexé (lignes vides ajoutées dans `getting-started.md` et le README de l'API). `mklink /J` lancé depuis Git Bash casse sur les guillemets : poser les jonctions avec `New-Item -ItemType Junction` en PowerShell. Si #231 est fusionnée d'abord, conflit de texte possible dans `tenant-controller.ts`.

## Fusion des PR ouvertes et accès support (`fix/acces-support-anomalies-recette`) — 2026-11-30

**État** — PR #247 **fusionnée dans `main` le 2026-11-30 à 21:25 UTC** (commit de fusion `3740be77`) : elle réunissait #226, #236, #237, #245 et #246, que GitHub a marquées fusionnées ; #244 l'avait été entre-temps. Suite ouverte : PR #248, branche `fix/acces-support-anomalies-recette` (anomalies de la recette navigateur de l'accès support, web seul ; dernier commit de code `bf760cfd`), à fusionner par l'utilisateur. **Rien n'est déployé** : staging et production tournent toujours sur `06ae4fde`. Worktree `.claude/worktrees/fusion-pr` (dépendances propres, `npm ci`), sur la branche de #248. Le worktree `fusion-pr-f6` est retiré de git, jonctions enlevées avant ; son dossier n'a pas pu être vidé entièrement (fichier verrouillé) : il reste des copies de fichiers suivis, sans jonction, à effacer à la main. Le worktree `acces-compte` de #246 (trois jonctions `node_modules`) reste à retirer. Suivi du chantier : `.orchestration/2026-11-30-fusion-pr/suivi.md` du checkout principal.

**Fait** — Six fusions (HANDOFF gardé des deux côtés puis réordonné ; classeur refait : 1380 sous-fonctionnalités). Réparations : `ImpersonationSession` exclu de l'export d'agence (CI API de #246) ; chunk d'entrée web à 235 864 o pour un budget de 236 544 o, budget non relevé (intercepteur 403 posé par le bandeau, 409 → rechargement, chargeurs de catalogues i18n dans `i18n/catalog-loaders.ts`). Suites des audits de l'accès support : une ligne `IMPERSONATION_REQUEST` par requête (méthode, chemin normalisé, `ids`, statut, `aborted`), `impersonationSessionId` dans les lignes écrites pendant l'accès, évènement système non réattribué au super-admin, journal d'un paiement en ligne filtré sur `TENANT`, fermetures par expiration sans IP d'un tiers, révocation si la cible n'est plus `USER`, déconnexion menée à bout, sortie vers l'espace admin, `returnTo` par `getSafeRedirectPath`. #237 : adresse e-mail invalide du propriétaire → 422 avec un message clair au lieu du 502. Vérifié : audit de sécurité (0 critique, 0 élevé, verdict GO après correctifs), vérificateur indépendant sur `92662cc7` (typecheck 0 erreur, lint, architecture, wiki, i18n, build, 57 suites API et 37 fichiers web ciblés), migration `20261130090000_impersonation_sessions` appliquée sur la base de démo locale, CI de #247 verte (8 jobs sur 8). Recette navigateur sur la démo locale : aucune anomalie bloquante, et aucune ligne d'accès support dans le journal vu par l'agence ; les cinq défauts relevés (BUG-2026-11-30-001 à 005) sont corrigés dans #248 et repassés dans le navigateur : bandeau monté une seule fois au-dessus des routes (`SupportAccessBanner`), plus d'écriture implicite sous accès support (synchronisation des propriétaires, langue, marquages « lu »), rôles traduits, libellés du journal pour les clés `IMPERSONATION_*`. #248 relue par un vérificateur indépendant : rien ne change pour un utilisateur ordinaire. La démo locale a été remise sur `5eeed861` ; sa base garde la table `impersonation_sessions` et les lignes de journal de la recette.

**Reste** — Fusion de #248 par l'utilisateur, puis déploiement, sur son accord : `ci-deploy.sh` refuse la production pour un commit jamais déployé avec succès sur le staging, donc staging d'abord (`gh workflow run deploy.yml --ref main -f environment=staging`), puis production avec le SHA explicite (`-f environment=prod -f sha=<40 hex>`, jamais vide : il prendrait `67cb9e7f`). Après déploiement, à faire avec un compte : connexion ordinaire, une écriture, accès support (ouvrir, écriture refusée, quitter). À valider par le fondateur : pas de WhatsApp quand l'e-mail du propriétaire est invalide ; accès support invisible de l'agence, à couvrir par les conditions générales et le contrat de sous-traitance. Suites non faites : GET qui créent des valeurs par défaut sous accès support (postes de coûts, réglages de stock), reconfirmation du mot de passe à l'ouverture d'un accès, protection d'erreur locale autour du bandeau, `docs/fonctionnalites/README.md` qui annonce encore 1374 lignes, relecture de l'arabe des nouvelles clés, PR Dependabot #229, #230, #231, #238 et #239 laissées ouvertes. Anomalies antérieures à ce chantier trouvées par la recette, fiches dans `.agent-bus/bugs/` : BUG-2026-11-30-007 (une notification de ticket de maintenance mène à l'écran de connexion alors que la session est ouverte), 006 (mois en français en arabe), 008 (tiroir mobile ouvert à gauche en arabe).

**Pièges** — Production et staging tournent réellement sur `06ae4fde` ; le registre des déploiements GitHub dit `67cb9e7f` parce que les déploiements manuels n'y figurent pas. Une PR en conflit ne lance aucune CI : après la fusion de #244 dans `main`, GitHub voyait sur le classeur un conflit binaire que git local ne voyait pas (deux bases de fusion) ; fusionner `main` dans la branche le lève. Le hook `validate-bash` refuse une commande qui contient à la fois « push » et « main ». Retour arrière de production : attendre 30 minutes après la dernière session d'accès support, l'ancien code accepterait son jeton comme un jeton normal en écriture. Test web instable en CI : `MeetingLiveConsole`, « le texte est conservé si l'envoi échoue ». Repris de la passation de #246 : le client Prisma partagé du checkout principal connaît déjà `ImpersonationSession` (ajout seulement) ; le `node_modules` du checkout principal est en retard sur `main` (`yauzl` manquant) ; l'accès support porte le numéro de spec 050 parce que 048 était pris. Après une fusion automatique, git peut afficher des fichiers modifiés qui ne diffèrent que par les fins de ligne et bloquer la fusion suivante : `git add -u` rafraîchit l'index sans rien indexer.

## Données et présentation des Matinales — 2026-11-30

- 08/12 : diapositive 34 — le dépôt de M. Yao (BAIL-2026-0002) est soldé par la capture `v03-depot` (`solderDepotYao` dans `capture.cjs`, idempotente) : confiscation 180 000 F (retenues de l'EDL de sortie) puis remboursement 220 000 F, solde 0. Relancer le seed remet le dépôt à 400 000 F. Piège : l'application ne relie pas les retenues de l'EDL au dépôt (saisie manuelle) ; une mise en retenue (HOLD) suivie d'une confiscation laisse `held_amount` à 180 000 et bloque le remboursement sans une libération : d'où la confiscation directe. Statut du dépôt soldé : « En attente ». Corrigé par la PR #278 (branche `fix/depot-garantie-solde`, worktree `.claude/worktrees/depot-solde`, commit bcfcbe7b) : statut « Soldé », FORFEIT libellé « Retenue définitive ». La démo tourne sur bcfcbe7b (main + ce correctif, sans le seed du tournage : le relancer exige la branche de la PR #242). 08/12 (suite) : PR #278 complétée (commit 51c48c1a) — bouton « Imputer sur le dépôt », route `POST …/deposit/apply-inspection-deductions`, FORFEIT consomme `held_amount`, migration de reprise `20261208200000_rental_deposit_forfeit_consumes_hold`, classeur à jour. PR #242 était déjà fusionnée : les commits de présentation postérieurs partent dans la PR #279. Démo sur a35aa0f6 (commit de fusion local main+tournage+#278, non poussé) : EDL de sortie de M. Yao finalisé, dépôt soldé. Piège : `node_modules` du checkout principal en retard (zod 3) — les worktrees pointent leurs jonctions vers ceux de `.claude/worktrees/demo` ; Vitest 4 y refuse `--minWorkers`. 09/12 : CI de #278 en échec sur `ai.catalog.test.ts` (nouvelle route absente du catalogue) → `npm run ai:catalog` dans packages/api, commit f845bcc0. Piège : toute route nouvelle exige ce catalogue. Auto-fix des PR refusé par le contrôle de l'app : à activer par Baba dans le panneau PR.

**État** — Branche `feat/donnees-demo-tournage` (worktree `.claude/worktrees/tournage`), PR https://github.com/bkourouma/immotopia/pull/242 vers `main`. L'utilisateur a remplacé les vidéos par une **présentation PowerPoint** : `docs/marketing/matinales-2026/presentation.json` (2 modules, 16 processus dans l'ordre du métier, 63 étapes) → `presentation.cjs` → `visuels/ImmoTopia-Matinales-2026.pptx` (67 diapositives, ~13 Mo, ignoré par Git). Captures réelles dans `captures/` (`capture.cjs`, `ppt-captures.cjs`), toutes relues sur planches. Seed `npm run db:seed:demo-tournage -w @immotopia/api` idempotent ; démo synchronisée sur la branche. Scripts des anciennes vidéos : https://claude.ai/artifact/C71YuwBeS6TAhPYcCvu87D.

**Pièges** — Limite de débit de l'API démo (1000 requêtes, 30 connexions / 15 min). `DIRECT_DEBIT_IBAN_KEY` passée en variable de processus par `.claude/worktrees/seed-tournage.cmd` et `api-demo-tournage.cmd` (lisent `tournage-env.cmd`, hors Git ; entrée `api-demo-tournage` dans `.claude/launch.json` du checkout principal, non commitée). Après un seed, les liens de paiement des captures expirent (« Lien invalide ») : refaire `v04-paiement-mobile.png`. Rendu de contrôle : LibreOffice (`soffice --convert-to pdf`) puis PyMuPDF ; supprimer l'ancien PDF avant, sinon on relit un rendu périmé. `JSZip.remove` d'un dossier supprime son contenu.

**Reste** — Écrans absents de la démo : signature électronique, ImmoCopilot, lecture IA du SMS, visio d'AG, import du retour banque (date > 05/12/2026). Offre participants et QR code non fournis. Fusion de #242 : à l'utilisateur.

## fix/modeles-documents-creancier-prelevement — 2026-11-29

**État** — Branche depuis `origin/main` `67cb9e7f`, worktree `.claude/worktrees/modeles-creancier` (`node_modules` installés en propre par `npm ci`, pas de jonction). Commits `5758e7c1` (modèles sans fichier ignorés, route `GET …/documents/templates/availability`, prérequis affichés dans le formulaire, liens créancier/trésorerie), `b61b7619` (choix de l'échéance couverte par un reçu), `280b9287` et `6a41afcc` (relecture de sécurité : échéance d'un reçu contrôlée dans l'agence et le bail, nom de fichier de modèle sans dossier). PR https://github.com/bkourouma/immotopia/pull/241 ouverte vers `main`, rien de déployé.

**Cause confirmée sur le staging** — Les 4 modèles globaux par défaut et les 4 modèles de « Test — Pack Agence · 6 mois » étaient en base avec un `storage_path` de poste Windows (`D:\ImmoTopia-main\…`, `D:\ImmoTopia-v2\…`) : fichiers jamais arrivés sur le volume. « 3 ans » n'a aucun modèle propre et tombait sur les globaux cassés. **Réparé le 2026-11-29 sur le staging, avec l'accord de l'utilisateur** : les 8 fichiers réécrits depuis `/app/assets/modeles_standard/` vers `/data/uploads/modeles_documents/{default,tenants/<id>}/`, `storage_path`, taille et empreinte mis à jour, aucune fiche créée. Résolution et rendu des 4 types vérifiés pour « 3 ans ». Le créancier de prélèvement : comportement normal, aucun créancier configuré (2 comptes BANK actifs, clé `DIRECT_DEBIT_IBAN_KEY` présente).

**Vérifié** — Jest ciblé (modèles, contrôleur, inventaire des routes, IA : 641 tests), Vitest ciblé (63), typecheck web et API sans nouvelle erreur, lint 0 erreur, i18n, wiki, architecture. Recette sur la démo isolée (`demo:sync b61b7619`, ports 8800/3310) : alerte sans modèle, génération et téléchargement du contrat et de deux reçus (dont « Période septembre 2026 » choisie), mandat refusé sans créancier, créancier fictif puis mandat créé avec l'IBAN de test, alerte « aucun compte bancaire libre », modale de signature ouverte sans envoi.

**Pièges** — Le port 3300 de `web-demo` est pris par une autre application (CliniquePro) : configurations `api-demo-3310`, `web-demo-3310` et `api-demo-3310-iban` (clé IBAN jetable générée par un script du scratchpad) ajoutées au `.claude/launch.json` du checkout principal, non commitées. La démo n'a pas de `DIRECT_DEBIT_IBAN_KEY` : sans la variante `-iban`, la création d'un mandat y échoue. Le panneau du navigateur masqué rend les sélecteurs Ant Design inclickables. Le `node_modules` du checkout principal date de sa branche `codex/recette-…` : il lui manque `yauzl` et `subset-font` de `main`. Le seed `seed-default-document-templates` est insert-only et ne répare pas un fichier manquant (un autre agent travaille sur les modèles posés à la création d'agence).

**Fusion de main (#240)** — Commit `14a17449` : la résolution saute un modèle sans fichier, puis le filet de provisionnement de #240 se déclenche une seule fois. Les tests du filet mockent maintenant `template-file-paths` et attendent « Aucun modèle utilisable ». Le classeur a été repris de main et les trois retouches réappliquées par recherche de contenu, pas par numéro de ligne. PR MERGEABLE, CI en cours au moment de la passation. `getTemplateAvailability` ne provisionne pas, car c'est une lecture : une agence ancienne sans aucun modèle attend le rattrapage `backfill-tenant-default-document-templates`.

**Reste** — Revue et fusion de la PR, puis déploiement pour que la vérification du fichier protège les autres agences. Le reçu de décembre de BAIL-2026-0054 exige ce déploiement (choix de l'échéance) : sans lui, l'onglet Documents prend le dernier paiement (janvier 2027 depuis le 2026-11-29). La signature n'a pas été envoyée.

## feat/modeles-documents-par-defaut — 2026-11-29

**État** — Worktree `.claude/worktrees/modeles-defaut` (dépendances propres par `npm ci`, PAS de jonctions : le schéma Prisma de `origin/main` diffère de celui du checkout principal). Branche issue de `origin/main` `67cb9e7f`, PR ouverte vers `main`, rien déployé.

**Fait** — À la création d'une agence (`provisionTenant`) ou d'un espace personnel (`createPersonalSpace`), après le commit et sans jamais faire échouer la création : `ensureTenantDefaultDocumentTemplates` copie les 4 modèles standard livrés (bail habitation, bail commercial, reçu de loyer, relevé) comme modèles de l'agence, actifs et par défaut. Un type que l'agence a déjà eu (même supprimé) n'est pas touché. Filet dans `resolveTemplate` quand ni l'agence ni le global n'ont de modèle. Script `dist/scripts/backfill-tenant-default-document-templates.js` (simulation par défaut, `--apply`, `--tenant`), documenté dans DEPLOIEMENT.md. Classeur : lignes 417, 421, 519, 867 complétées.

**Vérifié** — 6 suites Jest (123 tests), `tsc` API sans erreur, ESLint sans erreur, `check:architecture`, `wiki:check`. **Non vérifié** : contre une vraie base avec de vrais fichiers (tout est mocké) ; pas de recette navigateur.

**Reste** — Après fusion et déploiement : lancer le rattrapage en simulation puis `--apply` sur staging, puis production (accord de l'utilisateur requis). Documents Syndic hors périmètre (déjà rendus depuis les modèles standard).

## fix/reversements-proprietaires-recette — 2026-11-21

**État** — Correctifs issus de la recette des reversements (PR #236) : BUG-003 (tri du « Dernier reversement », départage par `createdAt`, année, séquence), BUG-001 (alerte « taux non fixé » seulement si des loyers sont encaissés), BUG-005 (échec d'envoi du relevé en 502 avec message actionnable). Un test par correctif.

**Reste** — BUG-004 (reversement absent du relevé suivant, à arbitrer) et BUG-002 (409 super-admin avec plusieurs invitations). Rejouer GL-REV-006/020/021/031/041 avec un SMTP local sur `api-demo`. `npm run typecheck` de l'API échoue en local sur un client Prisma périmé : lancer `prisma generate` avant de conclure sur les types.

## Recette des reversements propriétaires — 2026-11-21

**État** — Branche `docs/recette-reversements-proprietaires` (depuis `origin/main`). Scénario `docs/recette/gestion-locative/SCENARIO-REVERSEMENTS-PROPRIETAIRES.md` (GL-REV-001 à 041) joué sur la démo : 17 passés, 1 échoué, 4 bloqués. Les anomalies sont dans le bus local `.agent-bus/bugs/BUG-2026-11-21-001` à `005` (ignoré par git).

**À corriger** — BUG-004 (important, à arbitrer) : le reversement n'apparaît pas sur le relevé suivant, la génération des relevés ne lit pas les reversements. BUG-003 : « Dernier reversement » prend le plus ancien du jour (`owner-account/service.ts`, tri par `paidAt` seul). BUG-001 : message « taux non fixé » trompeur sur un relevé sans encaissement (`OwnerStatementDetailPage.tsx`). BUG-002 : 409 super-admin avec plusieurs invitations en attente. BUG-005 : échec SMTP en 500 générique.

**Bloqués** — GL-REV-006, 020, 021 (portail), 031, 041 (export CSV) : `api-demo` n'a pas de puits SMTP, donc aucun mot de passe de portail propriétaire. À rejouer avec un SMTP local.

## Ergonomie UI/UX de toute l'application — 2026-11-21

**État** — Branche `orch/2026-11-21-ux` (6 lots fusionnés + commit i18n/wiki `1212ac31`), PR https://github.com/bkourouma/immotopia/pull/235 ouverte vers `main`, CI à suivre. Rien fusionné ni déployé au moment de l'écriture. Aucune fonctionnalité, règle métier ni API modifiée.

**Reste** — Suivre la CI de la PR et corriger les échecs ; la suite web complète n'a pas été lancée d'un seul tenant en local. Contrôle visuel en navigateur (375 px) non fait. Relecture humaine des traductions arabes. Une dizaine de `<Pagination>` bruts sans pager nommé restent (CoOwnerPortal/Meetings, crm/Activities, crm/Contacts, NotificationsPage, OwnerPortal Documents/Properties, HoldingEntitiesPage, tenant TicketList, TeamPerformanceTable, MyDeclarationsList).

**Pièges** — Les chefs de lot calent (watchdog 600 s) dès qu'un run vitest multi-dossiers dure : lancer les suites en arrière-plan avec sortie redirigée, un seul runner à la fois. Le push de gros diffs échoue parfois (« connection reset ») : réessayer avec `-c http.postBuffer=524288000 -c http.version=HTTP/1.1`. `i18n:check` échoue s'il reste des `*.orphans.json`. Worktrees des lots sous `D:/APP/Immobillier-worktrees/ux21-*` avec jonctions `node_modules` : retirer les jonctions (rmdir) AVANT `git worktree remove`.

## Revue Syndic et Gestion locative — 2026-11-20

**Branche :** `orch/2026-11-20-revue-syndic-locatif`, base `origin/main` `25e340fe` ; dernier commit : voir `git log` de la branche. Pull request https://github.com/bkourouma/immotopia/pull/234 (fusion par l'utilisateur).

**Fait :** revue en 6 lots, tous fusionnés sur la branche : syndic financier ; AG et portail copropriétaire ; bail ; paiements, portails et maintenance ; décisions syndic H2/H3 ; décisions locatif H1/H3/H4/H5. Lot final : catalogues i18n web et API complétés en anglais et en arabe (`i18n:check` vert dans les deux paquets), textes encore en dur enveloppés dans `t()` (AllocatePaymentForm, PaymentDetailPage, OwnerPortal/Documents, LeaseDetailPage), classeur des fonctionnalités mis à jour (+22 lignes, ligne « Supprimer un bail » précisée) et miroir régénéré (`wiki:check` vert).

**Reste (recommandations non traitées) :**

- Règles AG : date et type modifiables, mandant indivisaire, plafonnement des voix, statut Reporté, quorum bloquant ou indicatif.
- Canal des relances manuelles.
- Référence de bail en champ libre dans SyndicLots.
- Permission dédiée SYNDIC_DELETE / RENTAL_LEASES_DELETE.
- Première et dernière période au prorata arrondies séparément (écart possible de 1 FCFA).
- Échéance d'un jour à la résiliation.
- Alignement des types front sur les décimaux en chaînes.
- SUSPENDED en lecture seule ; agence multi-portail.
- Migration éventuelle des données historiques ; exports de paiements du report-generator.
- Alignement éventuel des anciennes données de dépôt de garantie en FCFA avec décimales.
- PR #226 (relevé vide) à fermer : son patch est repris ici.
- Deux messages Zod de `lib/lease-inspections/service.ts` (« Nombre de clés trop élevé. », « Le montant de la retenue est trop élevé. ») ne sont pas recensés par l'extracteur API : non traduits.
- Retouches de textes français : aucune traduction orpheline à reporter identifiée ; `--prune` non lancé (464 non référencées web, 167 API conservées).

**Pièges :**

- Client Prisma et `node_modules` du checkout principal périmés : `subset-font` et `yauzl` absents, antd 6.6.3 au lieu de ^6.7.0, donc des tests de pagination « Page 2 » rouges en local.
- Suites API jouées avec une config `isolatedModules`.
- Verrous consultatifs et `updateMany` de trésorerie testés sur mocks seulement.
- Relevés propriétaires de version < 4 à recalculer.
- Aucune migration de données : budgets et appels avec centimes en base non arrondis.

## feat/lien-invitation-agence — 2026-11-19

**État** — Branche depuis `origin/main` `25e340fe`, avant pull request (fusion par l'utilisateur). Rien déployé, aucune migration.

**Fait** — Bouton « Copier le lien d'invitation » sur la fiche d'agence du super-admin (`pages/admin/TenantDetail.tsx`). Il appelle `POST /api/admin/tenants/:tenantId/invitation-link` (`PLATFORM_TENANTS_EDIT`, limiteur 20 par 10 min) qui régénère le jeton de l'unique invitation en attente (même expirée ; plusieurs en attente : 409), sans e-mail ni WhatsApp, `Cache-Control: no-store`. L'ancien lien, y compris celui de l'e-mail, est invalidé (seul le hash est stocké). Ligne ajoutée au classeur des fonctionnalités.

**Vérifié** — Service : 7 tests ; bouton : 3 tests ; `check:architecture` propre ; ESLint sans erreur.

**Reste** — `routes-inventory.test.ts` n'a pas tourné sur ce poste (module `yauzl` absent du `node_modules` partagé) : le relancer ou laisser la CI. Aucune recette navigateur ni appel sur une vraie base.

**Pièges** — Le typecheck API de ce worktree affiche des erreurs étrangères (client Prisma partagé généré depuis une autre branche). `i18n:extract` ajoute des clés vides sans rapport : ne garder que les siennes.

> > > > > > > origin/main

## feat/integration-copro-20261118 — 2026-11-18

**État :** intégration terminée, tests web verts (8 fichiers corrigés, voir ci-dessous) ; tests serveur à confirmer. Branche depuis `origin/main` `1a8caaa6`, avant pull request (fusion par l'utilisateur) puis validation staging. Rien n'est déployé.

**Fait :** reprise sur `main` du travail de `feat/syndic-encaissement` (copropriété, charges, reçus, filtre par budget, vote en ligne côté serveur, tri numérique des lots `lot-order.ts`, neuf scripts de données de présentation gestion locative, comptes de démonstration « Présentation — Gestion locative », hook de commit ESLint par lots). Méthode : archive de sauvegarde du dossier de travail, puis `git diff` entre `main@#197` et un index temporaire du dossier, appliqué sur `origin/main` en fusion à trois voies (100 fichiers, 13 conflits).

**Décisions :** pages du portail copropriétaire (appels de charges, assemblées, déclaration de paiement) = version de `main` (sélection multiple, pagination, recherche, aide contextuelle) ; les boutons Payer par ligne, assemblées en cartes et l'interface du vote en ligne de la branche ne sont pas repris. `SyndicBudgets` charge désormais aussi la liste des budgets dans les onglets Répartition et Campagnes (sélecteur de budget) ; le test paresseux de `main` a été adapté en conséquence.

**Tests adaptés :** `SyndicChargesSearch` et `SyndicChargesFormModes` (simulation de `listBudgets`) ; `SyndicChargesSummary` (feuille « Filtres » du rendu mobile, bouton « Appliquer ») ; `SyndicReceipts` (critère « Budget » derrière « Plus de critères ») ; `SyndicLotsRetouches` (routeur autour de `LotTable`).

**Reste à faire :** interface du vote en ligne à porter dans la page Assemblées de `main` (la route `PUT /resolutions/:id/vote` existe) ; référence de transaction facultative à la déclaration par l'agence (travail perdu avec le dossier `ImmoTopia-ref-facultative`, à refaire) ; `docs/marketing` et `docs/guide-utilisateur` non versionnés (images et vidéos lourdes, identifiants en clair dans les scripts de capture).

**Pièges :** sous Windows, `npm ci --ignore-scripts` ne fournit ni le binaire de `bcrypt` ni les moteurs Prisma : les copier depuis l'installation principale. Les suites de tests syndic saturent la mémoire en parallèle : `jest --maxWorkers=2` et `NODE_OPTIONS=--max-old-space-size=4096`.

## fix/portail-locataire-releve-vide — 2026-11-17

**État** — Branche depuis `origin/main` `a1ece321`, poussée ; PR 226 vers `main` (fusion par l'utilisateur). Rien déployé.

**Fait** — « Mon relevé » du portail locataire répondait 404 tant que le compte de tiers du locataire n'existait pas (créé au premier mouvement de grand livre) ; `handleTenantPortalFinanceStatement` renvoie maintenant 200 avec un relevé vide portant le nom du locataire (même libellé que la création du compte). Rejoué sur la démo (SHA 328fe063) : OK. Test de `__tests__/api/finance.test.ts` adapté. Contexte : recette du pack Patrimoine Essentiel sur la démo (gestion locative + portail locataire OK, barrière « détenu en propre » OK en mode enforce).

**Vérifié** — `finance.test.ts` : 31 tests verts ; hooks de commit passés.

**Pas vérifié** — Pas de rejeu navigateur après correctif ; rendu de l'écran avec relevé vide ; typecheck complet.

**Pièges** — La démo (`.claude/worktrees/demo`) est sur `a1ece321` en dépendances propres (`demo:sync --install` avec `NODE_OPTIONS=--max-old-space-size=4096`, le premier `npm ci` plantait en mémoire) ; elle tourne en `SUBSCRIPTION_ENFORCEMENT=warn` : le menu n'y est pas filtré par pack. Données de recette laissées dans l'agence « Test — Pack Patrimoine Essentiel · 6 mois » de la base de démo. Le hook `validate-bash` refuse un `git push` quand `main` apparaît ailleurs dans la même commande (ex. `gh pr create --base main`) : séparer les deux.

## fix/maintenance-modale-prestataire — 2026-11-16

**État** — PR 224 vers `main`, ouverte, à fusionner par l'utilisateur. Branche depuis `origin/main` `a8720c3a`, correctif commité en `a87731c0`. Rien déployé, aucune migration.

**Fait** — La page Maintenance > Prestataires (`pages/admin/maintenance/Vendors.tsx`) retrouve la modale de création et d'édition, retirée par `f12842ac` (recherche multicritères). La recherche est conservée. Les bornes des champs sont celles de `createVendorSchema` / `updateVendorSchema`. Le test `__tests__/maintenance/prestataires-modale.test.tsx` couvre la création, le refus d'un nom trop court et l'édition, avec un mock sur `api-client`. Les 5 nouveaux messages sont traduits en en et en ar.

**Vérifié** — Le test et les tests de recherche existants passent (10/10). Le typecheck et le lint web ne remontent aucune erreur, et le hook pre-commit est vert.

**Reste** — Suivre la CI de la PR 224. Aucune recette navigateur n'a été faite contre une API réelle.

**Pièges** :

- Dans ce worktree, le typecheck API échoue (291 erreurs, `helpFeedback`…), car le client Prisma partagé par jonction a été généré depuis le checkout principal, qui est sur une autre branche. Lancer `prisma generate` dans le worktree avant de juger l'API.
- `npm run i18n:extract` ramasse des écarts déjà présents sur `main` (20 clés, `HeaderActions.tsx`) : ne garder que ses propres clés.
- Le bouton d'édition, qui n'a qu'une icône, n'a pas « Modifier » comme nom accessible : le cibler avec `getByTitle`.

## fix/chantier-zone-date-obligatoires — 2026-11-16

**État** — Branche depuis `origin/main` `a8720c3a`, poussée, PR vers `main` (fusion par l'utilisateur). Rien déployé.

**Fait** — Formulaire « Nouveau chantier » (`apps/web/src/pages/finance/Chantiers.tsx`) aligné sur le contrat `CreateConstructionSiteRequest` (`required: [name, zone, startDate]`, `specs/017-finance-fournisseurs-chantiers/contracts/openapi.yaml`) : zone et date de début marquées obligatoires (astérisque, `aria-required`, champ en erreur après un essai), message clair avant l'envoi au lieu d'un 400. Type de `createConstructionSite` resserré (zone et startDate requis). API inchangée. Deux clés traduites en/ar dans `locales/*/finance.json`. Test web ajouté dans `__tests__/finance/chantiers.test.tsx`.

**Vérifié** — Bloc « Chantiers — liste et création » (6 tests) vert ; typecheck web 0 erreur ; lint web 0 erreur.

**Pas vérifié** — Pas de recette navigateur ; suite web complète non relancée.

**Pièges** — `npm run i18n:extract` sur `main` ramasse de la dérive sans rapport (HeaderActions, clés « Seuil budgétaire… » vides) : ne garder que ses propres clés.

## orch/2026-11-16-formulaires-parametrables — 2026-11-16

**État** — Branche depuis `origin/main` `a8720c3a`, poussée ; PR vers `main` (fusion par l'utilisateur). Rien déployé. Migration `20261116120000_formulaires_parametrables` (2 tables + `syndic_payment_declarations.transaction_reference` NULLABLE) appliquée sur aucune base. Suivi local d'orchestration dans `.orchestration/` du worktree `.claude/worktrees/formulaires` (exclu de git).

**Fait** — Moteur de formulaires paramétrables, périmètre « moteur + Syndic » choisi par Baba :

- règle de gouvernance : champ jamais facultatif = hors registre ; « sous condition » (GATED) = réglable par l'agence seulement après déverrouillage super-admin ; « paramétrable » (OPEN) = réglable par l'admin d'agence ;
- API : registre `packages/api/src/lib/form-settings/registry/syndic-*.ts` (43 formKey), résolution avec cache 30 s par processus et repli sur les défauts si la lecture échoue, middleware `formFieldModes` avant zod (`partial` sur PATCH, `payloadField` en multipart) ; routes `/api/tenants/:tenantId/settings/forms`, `/forms/:formKey/modes`, `/api/portal/copropriete/forms/:formKey/modes`, `/api/admin/tenants/:tenantId/form-unlocks`, auditées ;
- web : hook `useFormFieldModes` (agence de l'URL, sinon active), page Paramétrage > Agence > Formulaires, onglet super-admin « Formulaires » de la fiche agence, aide fr/en/ar, classeur des fonctionnalités ;
- cas Haiku : référence de transaction facultative/masquée possible ; contrôle aussi dans `createDeclaration` ; doublon probable élargi à la journée sans référence ; alerte `DUPLICATE_PROOF` sur capture identique.

**Vérifié** — tsc web et API 0 erreur ; lint 0 erreur ; check:architecture OK ; jest ciblé 59 suites / 1483 tests ; vitest dossiers form-settings, syndics, coowner-portal, help, settings, admin, navigation, rental paiements : verts (MeetingLiveConsole lent sous charge). Relecture indépendante et audit sécurité faits, défauts corrigés.

**Non vérifié** — Recette navigateur (le worktree n'a pas de `.env`) ; `npm run test:isolation` ; migration sur une vraie base.

**Pièges** — Jest ne rend pas la main après les suites (handles ouverts) : tuer les processus restants. Les suites qui rendent un écran Syndic mockent `hooks/useFormFieldModes` (`__tests__/syndics/charges-form-modes-mock.ts`) sinon l'appel des modes consomme les réponses mockées d'`apiClient.get`. `npm run i18n:extract` web enveloppe à tort `HeaderActions.tsx` (`aria-keyshortcuts`) : rétablir le fichier. Cache non partagé entre instances API : un réglage met jusqu'à 30 s à se propager.

**Reste** — Hypothèse H3 à valider (capture du paiement déclaré hors moteur, reste `proofRequired`). Autres modules (locatif, CRM, patrimoine…) à brancher sur le même moteur. Recette navigateur.

## orch/2026-11-14-aide-interne — 2026-11-14

**État** — PR 222. Branche d'intégration `orch/2026-11-14-aide-interne` depuis `origin/main` `af33a6da`, poussée ; PR vers `main` (fusion par l'utilisateur). Rien déployé ; migration `20261114100000_help_feedback` (additive : une table) appliquée sur aucune base. Orchestration chef-orchestre : lots A, 0/0b, C1 à C7, Z1 à Z3 ; suivi local dans `.orchestration/2026-11-14-aide-interne/suivi.md`.

**Fait** — Aide interne contextuelle : un « ? » sur chaque page, tableau, carte, section et onglet. Il ouvre un panneau qui présente l'objectif, la lecture (colonnes, statuts), la procédure, les conséquences, une FAQ, les droits et des liens « voir aussi ». S'y ajoutent :

- le centre d'aide `/aide` et la touche F1 ;
- des visites guidées proposées une fois par écran clé ;
- « Demander à ImmoCopilot », qui envoie la fiche courante à l'assistant ;
- un avis « utile ? » avec question libre. Il remonte au super-admin (`/admin/help-feedback`) et à l'admin d'agence (`/tenant/:tenantId/admin/help-feedback`, `TENANT_AUDIT_VIEW`).

Le contenu est en fr, en et ar, hors catalogues i18n (ADR-009) : 1018 fiches par langue dans `apps/web/src/help/content/<module>/`, chargées à la demande. Le guide de rédaction est dans `docs/aide/GUIDE_REDACTION.md`, le glossaire arabe dans `docs/aide/GLOSSAIRE_AR.md`. `npm run help:check -w apps/web` (en CI) vérifie la parité des langues, les helpId et la couverture des routes (192/192).

**Vérifié** — Vérification finale sur l'intégration :

- typecheck web et API : 0 erreur, après `prisma generate` dans le worktree ;
- lint : 0 erreur ; architecture : 0 violation ;
- help:check --strict, i18n:check et wiki:check : verts ;
- jest : 844 suites, sans échec une fois le client Prisma régénéré ;
- vitest, dossier par dossier : aucun échec réel. Les timeouts sont repassés seuls.

**Recette navigateur (2026-11-15, démo figée `68e29d51`)** — Scénarios dans `docs/recette/aide-interne/README.md` (AI-01 à AI-18). Bilan : 15 cas passés, AI-08 passé dans la variante « assistant indisponible » (Copilot inactif dans la démo), 3 cas bloqués faute de compte.

- AI-13 : aucun membre de l'agence A sans droit d'audit. Le contrôle de substitution, fait depuis une autre agence, passe.
- AI-14 : mot de passe du super-admin inconnu.
- AI-18 : aucun compte de portail locataire, et aucune action « Inviter au portail » pour un locataire côté agence (elle n'existe que pour les copropriétaires).

Six anomalies sont passées dans le bus (BUG-2026-11-15-001 à 006) : corrigées, retestées, passées. La principale : la visite automatique n'était pas proposée au chargement direct d'une URL ; elle est maintenant réessayée.

La démo tourne sur `68e29d51`. Elle contient 4 avis d'aide de recette dans l'agence A.

**Reste**

- Fusion de `origin/main` (`77facca6`, PR 221 assistant) en cours le 2026-11-16 : les 20 conflits sont résolus dans l'arbre (rien d'indexé ni commité). Après le `npm ci` relancé : typecheck web et API, lint (0 erreur), architecture, jest IA, aide et inventaire (45 suites) et vitest help/copilot/shell sont verts ; le build passe ; le chunk d'entrée mesure 235 679 o gzip (marge 865 o). Le test `copilot-help-bridge` relit la saisie après « Nouvelle conversation », que main remonte désormais. `i18n:check` web échoue à l'identique sur `origin/main` seul (20 clés de main absentes des catalogues).
- Budget du chunk d'entrée relevé à 236 544 o (+2 Kio, accord de l'utilisateur le 2026-11-15, marge 824 o). Fusion automatique (squash) activée sur la PR 222 le 2026-11-15, à la demande de l'utilisateur : elle fusionne dès que la CI est verte. Après fusion, supprimer la section de cette branche et le worktree `.claude/worktrees/aide-integration`.
- Relecture de l'arabe par un arabophone.
- Test d'isolation `HelpFeedback` en base réelle.
- AI-13, AI-14 et AI-18 à rejouer avec des comptes adaptés.
- Écarts de code et de catalogue relevés pendant la rédaction (liste dans la PR).
- Avertissement antd « Drawer `width` » venant de `NotificationBell.tsx` (préexistant).

**Pièges** :

- Tout nouvel écran ou bloc doit recevoir sa fiche, sinon help:check signale la route non couverte.
- Ne jamais poser un « ? » dans un libellé d'onglet ou dans un en-tête de Collapse cliquable : le mettre en tête du contenu.
- Un seul « ? » par rangée de StatCard.
- Une visite autoStart ne cible que des ancres visibles à l'ouverture.
- Les worktrees `.claude/worktrees/aide-*` ont leur propre `npm ci` (pas de jonction). Un client Prisma périmé y donne `helpFeedback does not exist` : lancer `npx prisma generate`.

## feat/assistant-immotopia — 2026-11-15

**Base** — `origin/main` à `af33a6da`. Plan de parité dans [PLAN_PARITE_IMMOCOPILOT_MEDIC_ASSIST.md](../architecture/PLAN_PARITE_IMMOCOPILOT_MEDIC_ASSIST.md).

**PR #221** — Branche `feat/assistant-immotopia`. Les commits `ab7d75f5` et `a51e965c` livrent le chat et son historique privé, le lanceur, le briefing et les analyses locatives (tableaux, graphiques serveur, provenance et exports Excel/CSV). La migration a été appliquée sur PostgreSQL de test et la suite principale d’isolation a validé les refus entre comptes et agences.

**Artefacts (`3d40a11d`)** — Indicateurs calculés à partir des tableaux de la conversation, comparaisons par devise, rapports Markdown et tableaux reliés avec leur provenance. L’ajout de ces deux transformations préserve l’empreinte des anciens fils. Si la lecture des droits d’abonnement échoue en mode enforce, l’accès aux fils persistants échoue aussi.

**Exports (`b200a0e7`, `85fcc99a`)** — Téléchargements PDF et PowerPoint des artefacts enregistrés, avec contrôle de l’agence, du propriétaire et de l’empreinte des droits. Les fichiers utilisent les valeurs enregistrées, incluent la provenance et signalent un tableau tronqué. Les graphiques sont exportés sous forme de tableaux de données.

**Dernier lot** — Les tableaux locatifs enregistrent leur requête et le mois résolu. Les graphiques et indicateurs conservent leurs références de calcul. Un rapport recalcule ses tableaux et garde son texte historique. Le recalcul conserve le résultat d’origine et enregistre une nouvelle version. Les exports PDF, PowerPoint, Excel et CSV des résultats compatibles recalculent selon les droits actuels. Les artefacts historiques sans requête conservent leurs valeurs enregistrées.

**Versions d’artefacts (d4646282)** — Le résultat d’origine est la version 1. Un recalcul ajoute une version immuable avec contrôle de concurrence. Le panneau peut rouvrir et télécharger les versions et l’API applique le périmètre de la conversation.

**Versions (`f18ed131`)** — Le commit ajoute le renommage et la restauration avec création d’une nouvelle version.

**Chat (`9a1b87d4`)** — Les réponses terminées peuvent être copiées et lues à voix haute si le navigateur le permet. La lecture s’arrête quand le fil affiché change.

**Catalogue métier (`a35f56d3`)** — Première extension aux baux actifs et à leur date de fin, ainsi qu’à l’occupation actuelle du parc par type ou zone. Les tableaux sont versionnables et rejouables. Le taux d’occupation partage sa définition avec le tableau de bord. Un recalcul du parc observe les statuts actuels.

**Pièces jointes** — Le commit `04d6bd04` implémente CSV et TXT UTF-8 via le chat plein écran. Le commit `bb64a3a8` ajoute XLSX et retient la première feuille visible non vide, avec en-têtes sur la première ligne non vide et valeurs de formules mises en cache. La signature et les tailles réellement décompressées sont vérifiées avant la lecture ExcelJS. Le tour conserve les noms et les tableaux bornés avec provenance. L’extrait TXT ou PDF est transmis au modèle lors de l’envoi. Le commit `28df5fa4` ajoute PDF.js qui lit la couche texte des 30 premières pages dans un worker borné à 8 secondes. Les PDF sans couche texte sont refusés. Depuis `4f79cd96`, les nouveaux originaux et extraits sont conservés dans PostgreSQL avec une clé étrangère vers le tour puis supprimés en cascade avec le fil. L’historique expose les noms et positions uniquement. Le propriétaire peut télécharger les nouveaux originaux. Les relances reprennent jusqu’à cinq extraits des messages récents.

**Dictée (`45b32448`, `1073066a`)** — Repli MediaRecorder dans la page Assistant si la dictée du navigateur est indisponible. L’API vérifie le type et la signature, transmet l’audio en mémoire à OpenAI et renvoie le texte dans le brouillon. Activer avec `AI_TRANSCRIPTION_OPENAI_KEY` et régler le modèle avec `AI_TRANSCRIPTION_MODEL`. Recette automatisée avec fournisseur simulé.

**Régénération (`0036f408`)** — La page Assistant relance la dernière question sauvegardée, ses fichiers importés et le contexte des tours précédents. L’ancienne réponse reste affichée et stockée jusqu’au succès. L’écriture verrouille le fil puis vérifie le dernier tour et la révision.

**Relances (`528dda29`)** — Depuis le panneau des résultats, un bouton cible la version affichée et prépare un brouillon modifiable. Le serveur vérifie le périmètre et transmet un aperçu borné. La référence est conservée pour la régénération.

**Édition des rapports (`39692814`)** — Les sections de texte et les réponses Markdown peuvent être modifiées dans le panneau, avec création de version et contrôle de concurrence. Les tableaux restent liés à leurs données.

**Réécriture assistée (`ad5de59c`)** — Le panneau propose une réécriture par section. Le serveur vérifie la version et n’expose aucun outil au modèle. La proposition alimente le brouillon et le bouton Enregistrer crée la version.

**Avis (`e9179da5`)** — Le propriétaire peut évaluer la réponse terminée et joindre un commentaire. Les avis sont associés à la révision exacte, avec extrait borné et suppression en cascade. Depuis `d7087367`, le super-administrateur actif dispose d’une liste paginée et filtrable dans les réglages IA. La route renvoie une projection limitée à l’agence, l’avis, la date, le commentaire et l’extrait.

**Maintenance** — Depuis `22bbcdc2`, analyse des tickets par statut et priorité avec la définition des tickets ouverts du tableau de bord. Les dates enregistrées déterminent l’ancienneté et le délai de résolution. Le filtre de copropriété exige l’accès au module Syndic en plus des droits de maintenance et de lecture Syndic. Il sélectionne les tickets liés et reste enregistré au recalcul. Les anciens fils passent au nouveau périmètre lors du premier accès avec les droits nécessaires, en conservant leur date de mise à jour. Une conversation enregistrée sous ce périmètre exige toujours ces droits. Les coûts et les retards contractuels restent à intégrer.

**À poursuivre** — Compléter la couverture métier, notamment les réservations, les coûts et les retards contractuels de maintenance. Vérifier la parité linguistique en six langues, le secours SQL et les parcours avec fournisseurs réels.

**Recette ciblée (`2be7ee97`)** — 97 tests unitaires et 7 tests PostgreSQL du bloc historique privé réussis. Les parcours de maintenance et d’avis repassent avec la garde Prisma en mode enforce après ajout du filtre explicite d’agence à l’écriture de l’avis. Le contrôle d’architecture et le wiki passent.

**Charges de copropriété** — L’outil `syndicate_charges` filtre les appels sur leur date d’échéance par année ou mois, avec lot et type de campagne facultatifs. Il réunit les montants appelés, affectés, restant à payer et en retard par lot et devise. Les soldes et les retards sont calculés à la date de consultation avec les règles du syndic. Le filtre est enregistré et rejoué pour le recalcul et les exports. Les anciens fils sont repris sous le nouveau périmètre des droits. La recette PostgreSQL avec garde Prisma stricte couvre une affectation partielle, deux devises, l’exclusion d’un autre mois, le recalcul et le refus inter-agences. Les écarts au budget de copropriété restent à intégrer.

**Budgets de copropriété** — Après `0ba1590c`, le tableau `syndicate_budget` compare prévisionnel et réalisé par poste et par exercice. Il réutilise le calcul de l’écran Syndic. Les dépenses non rattachées n’alimentent pas les postes calculés. L’écart est le prévisionnel moins le réalisé. Le jeu est disponible avec `SYNDIC_VIEW` et le module Syndic, et les filtres sont conservés pour les versions et exports.

**Mes analyses** — Après `2b55519d`, le panneau de résultats enregistre une analyse dans la liste privée de son propriétaire. La liste est paginée. Le tiroir permet de relire les versions, recalculer et exporter. Le nom affiché dans la liste est celui au moment de l’enregistrement. La version d’origine reste accessible après régénération du tour, et la suppression du fil enlève ses analyses. Migration `20261115010000_assistant_saved_analyses` appliquée en PostgreSQL de recette. Le partage aux collègues et les épingles restent à intégrer.

**Partage de tableaux** — Après `0d2140af`, un collaborateur partage un tableau recalculable de Mes analyses à un collègue actif. La lecture et les exports passent par le recalcul dans l’intersection des droits actuels. Le destinataire ne reçoit aucun titre personnalisé, message de chat, version privée ou fichier importé. Les partages reçus et envoyés sont paginés. L’émetteur révoque le partage, et le retrait de l’analyse ou la suppression du fil le supprime par cascade. Migration `20261115020000_assistant_analysis_shares` appliquée sur PostgreSQL de recette. Le partage des autres artefacts et des conversations, les notifications et les épingles restent à intégrer.

**Artefacts partagés** — Après `2286a118`, le partage accepte aussi les graphiques et les indicateurs dérivés d’un jeu serveur, et les tableaux autorisés d’un rapport structuré. Le recalcul de partage écarte le texte libre, les titres privés et les paramètres internes. Le destinataire utilise les exports serveur pour faire revérifier ses droits. Restent à intégrer le partage du fil, les épingles et les notifications.

**Épingles d’analyses reçues** — Après `0a9a3058`, le destinataire épingle un partage sur son tableau de bord ou le retire. Le tableau de bord récupère les identifiants, puis utilise la lecture sécurisée du partage pour chaque vignette. La révocation supprime l’épingle avec le partage. Le lien ouvre le détail dans l’assistant. La migration `20261115030000_assistant_analysis_pins` ajoute la date d’épinglage. L’épinglage direct des analyses privées reste à intégrer.

**Épingles personnelles** — Après `e54bee66`, une analyse enregistrée peut être épinglée depuis Mes analyses. La vignette charge la dernière version et recalcule les jeux compatibles dans le périmètre actuel du propriétaire. Elle ouvre Mes analyses sur le résultat. Le retrait de l’analyse ou du fil retire aussi son épingle. Migration `20261115040000_assistant_saved_analysis_pins`.

**Notification de partage** — Après `eba28ad5`, la création d’un partage et la notification interne se valident dans une transaction. Un double envoi renvoie le partage existant et conserve une seule notification. Le texte générique est dans la langue du destinataire. Le lien ouvre le détail avec les contrôles habituels. Après révocation, l’ancien lien ne fournit plus le résultat.

**Retrait côté destinataire** — Après `24ce106c`, le destinataire peut aussi retirer un partage reçu. La suppression de la ligne enlève l’épingle et ferme l’accès au résultat. Un tiers de l’agence ne peut pas retirer un partage auquel il ne participe pas.

**Partage à plusieurs collègues** — Après `aaa892a0`, le formulaire accepte jusqu’à 20 destinataires et un message facultatif de 2 000 caractères. Chaque destinataire est contrôlé avant la transaction. Une erreur d’écriture annule le lot, notifications comprises. Les nouveaux destinataires reçoivent une notification générique et retrouvent le message dans Partages. Un nouveau lot peut inclure un destinataire déjà servi sans modifier son message ni le renotifier. Migration `20261115050000_assistant_share_message`.

**Partage de conversations** — Après `65aa9a6a`, le bouton de partage du fil réutilise le formulaire pour 1 à 20 collègues. Le destinataire consulte les artefacts calculables des 100 derniers tours et peut les exporter individuellement dans son périmètre commun avec l’auteur. Les questions, réponses libres et pièces jointes restent privées. La révocation fonctionne des deux côtés. Migration `20261115060000_assistant_conversation_shares`. Les épingles restent disponibles au niveau d’un artefact partagé individuellement.

**Rapports programmés** — Après `b7486844`, les routes de brouillon enregistrent un artefact recalculable, les destinataires habilités, les formats et un horaire dans un fuseau IANA. La migration `20261115070000_assistant_scheduled_reports` rattache la configuration à l’analyse enregistrée. Les brouillons sont inactifs. Reste à brancher le calcul d’échéance au job et aux commandes de pause/reprise, à réserver une livraison par échéance et destinataire et à fournir l’onglet Rapports.

**Envoi des rapports** — Les commits `8a4a30a6` et `f2cf3518` exécutent le job toutes les 15 minutes avec le verrou distribué. À chaque échéance le job recalcule les pièces jointes selon les droits actuels de chaque destinataire et du propriétaire, puis envoie à l’adresse vérifiée. La migration `20261115080000_assistant_report_deliveries` réserve chaque couple échéance/destinataire avant SMTP. Un accusé incertain reste à vérifier et ne déclenche pas un nouvel envoi. Le propriétaire reçoit une notification interne.

**Interface Rapports (`76785924`)** — Mes analyses crée un brouillon inactif. Le fuseau proposé vient du navigateur et reste modifiable. Le propriétaire peut se choisir comme destinataire. Rapports permet de consulter les échéances et le résultat du dernier passage, d’activer, suspendre, reprendre et supprimer. Le même écran s’ouvre depuis la notification interne.

**Envoi ponctuel (`7d8fe5f1`)** — Mes analyses permet de confirmer un envoi PDF, Excel ou CSV à des membres de l’agence avec un message facultatif. La migration `20261115090000_assistant_immediate_reports` stocke la demande et une clé unique par propriétaire et agence. Le job examine la file chaque minute, applique les contrôles actuels des rapports programmés et conserve l’issue dans Rapports. La recette PostgreSQL avec garde Prisma stricte a validé les confirmations concurrentes, leur rejeu et un seul envoi par destinataire via transport simulé.

**Partage associé aux rapports (`09cdb8cb`, `a251ff09`)** — L’envoi ponctuel et la première activation demandent une confirmation du partage en lecture seule. Le rapport et les nouveaux partages avec leur notification interne se valident dans une transaction. Le brouillon reste privé. La migration `20261115100000_assistant_report_shares` ajoute un marqueur qui évite de recréer un partage révoqué au rejeu ou à la reprise. Pour les rapports antérieurs, l’activation suivante demande la confirmation.

**Tâches de suivi (`fe1d0349`)** — Le tiroir Tâches réunit les tâches créées et assignées. Un collaborateur crée une tâche pour lui-même ou pour un membre actif avec titre, description, priorité et échéance. Il peut la rattacher à une analyse depuis Mes analyses. La confirmation crée éventuellement un partage en lecture seule et une seule notification de tâche dans la même transaction. Seul l’assigné termine ou rouvre la tâche. L’analyse reste soumise aux droits de Mes analyses ou du partage et le lien disparaît après révocation. Migration `20261115110000_assistant_tasks`. Les tâches sont transversales.

**Notifications aux collègues (`38db5e32`)** — Le formulaire est disponible depuis l’assistant et Mes analyses. Il accepte 1 à 20 membres actifs de la même agence, y compris l’expéditeur, et un message de 1 000 caractères. Avec une analyse, il annonce le partage en lecture seule et envoie un seul message comportant un lien soumis aux droits du destinataire. La migration `20261115120000_assistant_notification_requests` journalise la confirmation par agence et expéditeur pour empêcher un double envoi. L’insertion du lot, les partages et les notifications de la cloche sont dans la même transaction.

**Propositions dans le chat (`b92ae51a`)** — L’outil `propose_follow_up` résout les noms complets non ambigus parmi les membres de l’agence, avec `@me` pour le demandeur. Il enregistre au plus trois cartes par nouveau message, sans exécuter les actions. Les cartes reviennent dans l’historique. La décision revérifie le périmètre, les accès et les destinataires. La confirmation et l’effet métier partagent une transaction, y compris l’enregistrement éventuel de l’analyse et de ses partages. Une erreur métier laisse la carte en échec et une panne transitoire permet un nouvel essai. Migration `20261115130000_assistant_follow_ups`.

**Alerte budgétaire préparée (`d86afe52`)** — L’outil Construction vérifie le nom ou l’UUID du chantier, les droits du membre et le seuil exprimé en pourcentage entier positif. La carte ouvre le budget avec le formulaire prérempli. La confirmation métier compare le seuil affiché à la valeur actuelle puis réutilise le calcul existant de l’alerte sur l’engagé et le budget révisé. Vider le champ désactive le seuil. La préparation ne modifie pas le chantier et les cartes restent dans l’historique.

**Alertes locatives (`d5f41129`)** — Les cartes de fin de bail, déclaration en attente et impayés ouvrent un formulaire prérempli. Les règles personnelles sont confirmées depuis l’assistant, pour toute l’agence ou un bien vérifié. Le job traite les règles dues toutes les quinze minutes, puis les réévalue le lendemain en UTC. Il recontrôle l’agence, le rôle, le module et l’accès à la donnée. La condition déclenche une notification interne quand elle devient vraie et se réarme quand elle cesse. La modification de cet état et la notification sont atomiques. Migration `20261115140000_assistant_rental_alerts`. Les jours ouvrés correspondent au lundi–vendredi de la règle de déclarations ; les impayés utilisent le solde cumulé par devise après paiements partiels.

**Analyses CRM, Ventes et Construction (`0bea3a74`)** — Le chat produit des tableaux recalculables sur les affaires ouvertes, les échéances des mandats actifs et les écarts budgétaires des chantiers. Les calculs réutilisent les services des écrans métier. Les bornes de dates des mandats sont inclusives et enregistrées avec l’artefact. La situation chantier est celle du jour du calcul. Les permissions et modules des trois outils sont indépendants. L’historique reconnaît le périmètre antérieur à leur introduction. Aucune migration de schéma.

**Relevés de gérance et reversements (`8846998d`)** — Deux tableaux recalculables avec périodes sauvegardées. Les relevés reprennent les montants calculés par l’application, distinguent l’ancien calcul et conservent la devise. Le filtre par bien sélectionne les relevés complets et le signale. Les reversements sont les écritures validées selon leur date de paiement, hors contre-passations, en lecture seule sans synchronisation des comptes. Les deux outils ont des permissions indépendantes et vérifient le module locatif et la barrière de gestion pour compte de tiers. Les soldes à reverser et la valorisation du patrimoine restent à intégrer.

**Bilan locatif et comparaison annuelle (`eabbd4aa`)** — La suggestion de chat publie un rapport de trois tableaux selon les droits cumulés sur les échéances, les encaissements et les baux. Le tableau d’échéances existe aussi séparément. L’attendu est compté à la date d’échéance hors annulations et les soldes sont ceux du jour du calcul. Les encaissements suivent la date effective de paiement. Les deux tableaux comparent le mois clos au même mois N-1 par devise. La fenêtre des baux à surveiller est datée et sauvegardée avec le rapport. Les tables imbriquées sont réutilisables pour un graphique ou des indicateurs et rejouées à l’export selon les droits courants. Aucun changement de schéma.

**Graphiques dans les exports (`6aee3d76`)** — Barres, courbes et secteurs deviennent des graphiques vectoriels dans le PDF et des graphiques natifs modifiables avec données intégrées dans PowerPoint. Le tableau et la provenance restent inclus. Les valeurs absentes créent une lacune et le zéro reste une valeur. Les secteurs trop nombreux ou incompatibles sont représentés en barres. Les catégories et l’axe des valeurs suivent le sens de lecture arabe dans le panneau, le PDF et PowerPoint. Recette visuelle des trois formes PDF et ouverture native d’une courbe à deux séries en arabe dans PowerPoint. Aucun changement de schéma.

**Usages du fournisseur (`a547e91c`)** — Les appels du chat standard, approfondi et de réécriture enregistrent modèle, jetons, cache, durée, résultat et coût communiqué, sans contenu ni clé API. La migration `20261115150000_assistant_provider_usage` cloisonne les écritures par agence. Les réglages IA de la plateforme affichent et exportent les regroupements filtrés pour le super-administrateur actif. Les coûts inconnus sont enregistrés comme `NULL` et les coûts gratuits comme zéro. Le CSV et l’écran indiquent le nombre d’appels sans coût dans chaque groupe. La mesure commence après migration.

**Modes et test de connexion (`7b94d7d8`)** — Le super-administrateur peut spécifier un modèle pour les modes approfondi et rapide, avec héritage du modèle standard. La migration `20261115160000_assistant_models_by_mode` conserve la configuration existante. Le profil se fige par requête. L’approfondi accepte jusqu’à 30 appels d’outils, applique un délai supérieur et augmente les jetons de sortie pour Anthropic. Le standard plafonne à 12 appels. Le mode rapide sert à la réécriture et dispose de son propre délai. Le test utilise le modèle enregistré pour le mode sélectionné, une demande fixe sans outil et un plafond de 32 jetons.

**Titres automatiques (`da8f0fa5`)** — Après un premier tour réussi avec du texte, un fil neuf au titre en attente peut recevoir un titre dans la langue de la question. Le modèle rapide reçoit au plus 1 500 caractères de la question et de la réponse, sans outil, avec 40 jetons de sortie et un délai de 3 s. Le repli est la première ligne utile de la question, nettoyée et limitée à 60 caractères. Le titre enregistré est publié avant `done` et l’historique le relit. La migration `20261115170000_assistant_automatic_titles` distingue les titres en attente des titres existants et choisis. Le renommage coupe l’automatisme, y compris s’il reprend le titre provisoire à l’identique. Les cas de réussite et de course avec un renommage sont couverts avec un fournisseur simulé.

**Envoi immédiat** — La confirmation enregistre l’échéance avec l’horloge de l’API, comme le filtre du job. La recette isolée a montré un décalage entre l’hôte et PostgreSQL qui pouvait reporter le premier passage à cause de `CURRENT_TIMESTAMP`.

**Reprise des étapes de chat (`fb8797eb`)** — Pour Anthropic et OpenRouter, trois reprises au plus à 2, 4 et 8 s avec une gigue de ±25 %, y compris une surcharge au début du flux. Un délai dépassé, une annulation ou le premier contenu reçu met fin aux reprises. Un fragment d’outil compte aussi. Le SDK Anthropic ne rejoue plus ses requêtes. Chaque appel reste compté dans les usages, y compris ceux qui échouent.

**Contexte des fils longs (`ffcf654a`, `5d0d0051`)** — Le chat pleine page et la régénération lisent les tours réussis du même propriétaire et du même périmètre. La lecture par lots s’arrête au budget de 400 000 caractères sérialisés. Les huit derniers échanges, question courante comprise, gardent leur texte utile tant qu’ils tiennent dans le budget. Les plus anciens sont ramenés à 1 500 caractères par message. Les références de jeux transmises au modèle décrivent les colonnes, la provenance courte et le nombre de lignes disponibles sans envoyer d’aperçu. Les résultats d’outils intermédiaires, le raisonnement et les lignes hors aperçu ne sont pas stockés avec les messages. Aucun changement de migration et aucun changement du texte affiché.

**Tableaux croisés (`73e733ef`)** — L’outil `pivot_analysis` référence un tableau source du fil et accepte 1 à 3 dimensions en lignes, 0 à 2 en colonnes, 1 à 6 mesures et jusqu’à 10 filtres. Les cinq agrégats et leurs totaux utilisent les lignes source filtrées. Les montants multidevises nécessitent une dimension devise et les totaux interdevises restent vides. Un jeu tronqué est refusé. Le panneau conserve la ligne de totaux et les exports l’incluent. PDF et PowerPoint répètent les dimensions sur chaque groupe de colonnes. Les données réévaluables sont recalculées sous les droits courants, y compris dans le partage. Un tableau importé reste un instantané privé. Limite de 50 colonnes. Aucune migration.

**Graphiques catégoriels (`198e8789`)** — `chart_analysis` produit barres, barres horizontales, barres empilées, courbes, aires, aires empilées, secteurs et anneaux depuis un résultat du fil. Une dimension facultative répartit les séries. Les catégories répétées sont regroupées par somme, ou moyenne sur demande. Les parts et les empilements gardent une unité commune pour les montants. Les parts exigent une seule série, 2 à 8 catégories et des valeurs non négatives. Les aires empilées utilisent aussi des valeurs non négatives. Le PDF dessine les formes en vectoriel et PowerPoint les génère en graphique natif. La valeur centrale de l’anneau PowerPoint est un texte calculé à l’export. Vérification des tracés réels dans Chromium sur une page isolée avec données fictives, dont arabe à 375 px et ouverture du tableau de données. La recette PostgreSQL inclut création et recalcul d’une aire empilée.

**Nuage de points et graphique combiné (`e653f5c7`)** — Le nuage trace les paires de mesures numériques ligne à ligne, garde les abscisses répétées et écarte les paires incomplètes. Le combiné accepte jusqu’à douze séries, avec une barre principale et au moins une courbe. Chaque série a son propre agrégat et peut utiliser le second axe. Les axes refusent le mélange des mesures monétaires et numériques, et le constructeur peut isoler une devise. Le PDF dessine les points et les deux échelles en vectoriel. PowerPoint génère des graphiques natifs avec données embarquées et garde la disposition native de ses axes de valeurs. Dans Chromium à 375 px en arabe, le combiné affiche les axes aux deux bords et le nuage affiche les trois points de recette, dont deux à la même abscisse. Les mesures et le choix de devise sont conservés au recalcul. La recette PostgreSQL couvre création et recalcul du combiné.

**Carte de chaleur, treemap, entonnoir et jauge (`46c03c34`)** — Les quatre formes utilisent les mêmes rectangles et libellés dans le navigateur, le PDF vectoriel et PowerPoint. PowerPoint enregistre ici des formes éditables, avec les données dans les diapositives de tableau. La carte de chaleur conserve les coordonnées des croisements et les absences explicites à l’export. Le treemap accepte un niveau parent et l’entonnoir présente les étapes en ordre décroissant. La jauge en pourcentage exige un taux métier unique de 0 à 100 et affiche les zones 70 et 90. L’objectif provient d’une mesure du jeu si elle est fournie. Chromium à 375 px en arabe couvre les quatre formes, le zéro, une case sans donnée et la cible. PostgreSQL couvre création et recalcul de la carte de chaleur.

**Classement et zoom des graphiques (`faea176c`)** — Le serveur limite les catégories classées de 1 à 100, conserve les périodes les plus récentes sur les axes temporels et regroupe les mesures additives hors sélection sous « Autres ». Les moyennes hors sélection sont omises, y compris dans une série du combiné. Le classement d’un montant se fait dans une seule devise. Au-delà de huit parts, l’artefact devient un graphique à barres horizontales. Le panneau, les exports et le recalcul partagent le résultat classé et ses avertissements. Sur un axe de plus de 24 catégories, le zoom local déplace et redimensionne la fenêtre. Le PNG suit cette vue et détecte aussi les graphiques SVG non Recharts. Chromium RTL à 375 px a montré quatre marques sur les 32 catégories conservées dans le tableau et téléchargé le PNG d’une carte de chaleur. PostgreSQL couvre la sélection temporelle du combiné avant et après recalcul.

**Transcription configurable (`e1f61fa3`)** — Dans Administration › Assistant IA, le super-administrateur choisit « Navigateur uniquement », OpenAI ou Google Gemini et le modèle. Une valeur explicite en base l’emporte sur le défaut OpenAI historique. Gemini réutilise `GEMINI_API_KEY`. Le modèle Gemini dédié utilise la configuration de transcription et les autres modèles Gemini reçoivent une consigne de transcription sans outil, via Interactions et `store: false`. Le serveur traite l’audio en mémoire, valide sa signature et accepte jusqu’à 10 Mio. Il renvoie la langue et la durée estimée. Les usages et le CSV incluent le mode transcription et la durée audio estimée. Le coût reste inconnu sans montant communiqué. Migration `20261115180000_assistant_transcription_settings`. PostgreSQL valide les requêtes et le comportement avec API fournisseur simulée. La qualification avec les fournisseurs réels, le reste du catalogue, la parité en six langues et la décision sur SQL restent à traiter.

**Patrimoine et comptes propriétaires (`1fd6be57`)** — Les outils `patrimony_net_worth` et `patrimony_history` réutilisent les services de l’écran Valeur nette. Leurs jeux sont recalculables et exigent le module Patrimoine et le droit `PATRIMOINE_PERSONAL_VIEW`. Ils conservent les dates de référence et précisent que les dettes sont celles des prêts actuellement actifs. `owner_balances` expose les soldes à reverser déjà comptabilisés, par propriétaire et par devise. Il réutilise la convention de signe du compte, sans lancer les écritures de synchronisation. En mode d’abonnement strict, la barrière de gestion pour compte de tiers retire les trois outils de gérance du périmètre courant. Les anciens fils gardent leur date de modification lors de l’ajout des outils. Aucune migration de schéma.

**Recette CI (`c4ed6eb7`)** — La taille du JavaScript initial est contrôlée au budget existant. Le lanceur d’en-tête passe dans le module chargé à part avec les actions d’en-tête. La validation des caractères de contrôle des fichiers est conservée sans expression régulière de contrôle. Le test de jeton vérifie l’absence de création en comparant le nombre de documents avant et après. Le test de pagination vérifie toutes les pages de ses propres événements, indépendamment des écritures asynchrones des autres scénarios.

**Budget du JavaScript initial (`d1d25b7c`)** — Le relais des deux pages Assistant déplace les références aux dépendances de leurs écrans hors du chunk initial. Le plafond de 234 496 octets reste en vigueur. La recette locale du fichier d’isolation principal passe avec 156 tests et le lint API ne remonte plus d’erreurs.

**Carnet d’entretien et biens réservés (`e7f591ee`)** — `maintenance_log` reprend les interventions effectivement inscrites au carnet, le coût dans sa devise et la prochaine échéance. Le filtre d’échéance conserve les dates résolues lors du recalcul. Un coût absent reste vide. Le carnet ne permet pas de conclure que l’intervention suivante est en retard contractuel. Les tickets restent une source distincte. `reserved_sale_properties` inventorie les fiches au statut Réservé avec mode Vente, filtrables par immeuble ou programme parent. Le prix est celui de la fiche et aucun acompte n’est déduit du statut. Les deux outils exigent respectivement les modules Patrimoine et Ventes ainsi que `PROPERTIES_VIEW`. Le test de valeur nette réutilise le rôle d’agence autorisé déjà fourni par les fixtures. Il ne crée plus de rôle global de test doté d’un droit personnel, ce qui faisait échouer la suite suivante sur la même base. Les délais contractuels des tickets, les réservations contractuelles, les six langues, le secours SQL et la qualification avec fournisseurs réels restent à compléter.

**Délais contractuels de maintenance (`95cf2e60`)** — La fiche gestionnaire enregistre une échéance optionnelle au jour UTC. Elle indique le retard à partir du lendemain pour un ticket encore ouvert. GET et PATCH gestionnaire restent protégés par `MAINTENANCE_ADMIN` et le périmètre d’agence. Migration `20261115190000_maintenance_contract_due_date`. Les outils d’analyse des tickets d’agence et de copropriété comptent les retards et les tickets ouverts sans date. `onlyOverdue` affiche les tickets concernés, avec lien vers les fiches et recalcul d’après la situation courante. PostgreSQL couvre échéance passée, échéance du jour, absence de date, résolution, validation de date et refus inter-agences, puis retrait de l’échéance et recalcul. Le carnet d’entretien reste la source des coûts. Le montant de dépôt déjà disponible dans les compromis de vente renseigne un montant déclaré sans événement d’encaissement. Les réservations contractuelles, les six langues et le secours SQL restent à compléter.

**Secours SQL locatif (`e4ce9ab9`)** — Deux vues analytiques et un compte PostgreSQL dédié permettent les filtres et regroupements sur les encaissements et les échéances sous leurs droits locatifs respectifs. Les calculs sémantiques restent prioritaires. Le serveur construit un SELECT depuis un AST validé, applique l’agence via un réglage transactionnel et conserve la requête validée pour les recalculs et exports. Migration `20261115200000_assistant_sql_views` appliquée et provisionnement du rôle testés localement. Le scénario d’isolation vérifie les montants de deux agences sur le même pool et un refus dès que le rôle reçoit des droits sur une table brute. Activation via `AI_ASSISTANT_SQL_URL` selon le RUNBOOK. Les six langues, les réservations contractuelles et la qualification avec fournisseurs réels restent à traiter.

**Compromis signés en cours (`903d12e8`)** — Le nouvel outil `sale_commitments` utilise les compromis de l’agence. Il filtre la date de signature et le programme parent et peut sélectionner les actes dont la date prévue est passée. L’accès suit `CRM_DEALS_VIEW` et le module Ventes. Le résultat lie chaque compromis et distingue le dépôt prévu de tout encaissement. Le scénario PostgreSQL sous garde stricte compare les montants à la fiche de vente, écarte un brouillon, un acte sans date et un compromis étranger, puis recalcule après annulation. L’inventaire des biens au statut Réservé reste disponible séparément. Aucun contrat VEFA autonome n’a été ajouté. Restent la parité linguistique à six langues et la recette avec fournisseurs réels, ainsi que l’audit transversal de parité.

**Langue de l’assistant (`077bd93e`)** — Sélecteur de six langues, ou reprise de la langue de l’interface, mémorisé sur le navigateur. La locale dédiée est transmise aux routes de l’assistant et reste isolée de l’interface générale. Le chat, la saisie, l’historique et la voix disposent des premiers catalogues espagnol, chinois simplifié et hindi. Le prompt suit la langue du dernier message, avec la langue choisie comme préférence. L’API utilise cette locale pour la transcription, les formats d’export et les premiers libellés d’analyse locative. Les fichiers historiques gardent leurs libellés d’origine. Les appels de l’assistant posent la préférence dans leur propre service. Le build local pèse 234 485 octets gzip pour un plafond de 234 496. À poursuivre : étendre les catalogues aux autres surfaces et jeux, appliquer la langue du destinataire aux notifications et rapports hors requête, vérifier les fontes et le rendu PDF chinois/hindi, puis contrôler le mobile à 375 px et les fournisseurs réels.

**Exports PDF multilingues (`74a3ee9a`)** — Le PDF de résultat incorpore Noto Sans SC et Noto Sans Devanagari selon le contenu, avec la police arabe existante. HarfBuzz construit un sous-ensemble chinois pour éviter les glyphes invisibles du découpage TrueType de Fontkit. Les caractères liés restent dans le même graphème au retour à la ligne. Le PDF garde le texte logique via ActualText. Les graphiques avec tableau et provenance sont vérifiés en arabe, chinois et hindi avec Poppler, en mode droite à gauche pour l’arabe, et les PDF de recette font 14 à 38 Ko. Extraction vérifiée en chinois et hindi. MuPDF applique son propre réordonnancement lors de l’extraction du texte arabe. Le paquet Noto Sans SC apporte environ 96 Mo de polices au système de fichiers de l’API. Les polices n’entrent pas dans le bundle web. Restent les traductions d’artefacts, les notifications et rapports dans la langue du destinataire, le contrôle mobile à 375 px et la qualification des fournisseurs réels.

**Langue des notifications et des rapports (`71782142`)** — La migration `20261115210000_assistant_account_language` ajoute une préférence de compte pour les six langues de l’assistant. `PATCH /api/auth/me/language` accepte `assistantLanguage` ou `null` pour reprendre le choix de l’interface. `GET /ai/status` restaure la préférence et le sélecteur attend la confirmation du serveur. La purge de session efface le statut en cache et ignore les réponses de l’ancien compte. Les partages, tâches, messages, alertes locatives, avis de livraison et rapports utilisent la préférence du destinataire, puis sa langue d’interface. Les messages saisis restent intacts. Les fichiers de rapport sont recalculés dans la locale du destinataire, avec ses droits et ceux du propriétaire. La suite PostgreSQL principale couvre l’envoi simulé à deux destinataires, en espagnol avec un CSV vérifié et en anglais par repli, le refus au destinataire désactivé, une notification hindi et la validation du réglage. Le test web couvre une réponse de statut en vol lors d’une purge de session. Le JavaScript initial mesure 234 463 octets gzip pour le plafond de 234 496. Décision : le serveur remplace le choix historique stocké uniquement sur le navigateur lors de la première lecture. Restent les libellés d’artefacts hors premiers jeux traduits, le contrôle à 375 px et la recette avec fournisseurs réels.

**Langue du panneau de résultats (`eae17245`)** — Les textes du panneau, le tri, les dates, les nombres et les contrôles Ant Design suivent la langue choisie dans l’assistant. La provenance des exports navigateur et les conventions CSV web et serveur suivent le même réglage. Les feuilles Excel en arabe s’ouvrent de droite à gauche et les noms de fichiers acceptent les signes combinés de l’écriture devanagari. Les titres et données des artefacts historiques restent dans leur langue d’origine. Les 57 tests web ciblés et les 14 tests unitaires API passent. Restent la traduction des contenus générés par les jeux métier hors gestion locative, les autres surfaces de l’assistant, le contrôle sur navigateur à 375 px et la recette avec fournisseurs réels.

**Langue des outils métier (`770a12e7`)** — 245 messages ajoutés par langue pour l’espagnol, le chinois simplifié et le hindi. Les 290 clés statiques des outils disposent d’une valeur dans les cinq catalogues de traduction, avec les paramètres d’interpolation conservés. Le scénario PostgreSQL sous garde stricte vérifie la génération d’une analyse de compromis en espagnol, son export CSV en hindi et son recalcul en chinois après annulation de l’acte. Le recalcul conserve le titre du résultat enregistré et actualise colonnes et provenance dans la langue de la requête. Le wiki est synchronisé. Restent les interfaces de collaboration et de diffusion, les validations API hors des outils, et la recette à 375 px et avec fournisseurs réels. Le port 5432 de Windows est servi par PostgreSQL natif. À défaut d’identifiants valides sur ce serveur, la recette a utilisé la base de test dédiée du conteneur immotopia-db via un relais local temporaire.

**Langue des écrans de collaboration et diffusion (`00fbb4a9`)** — Analyses enregistrées, partages, tâches, notifications de collègues, alertes locatives et rapports utilisent la langue de l’assistant. Les dates de partage, les échéances des tâches et les exécutions de rapports suivent la locale choisie. Les titres, messages et noms de membres restent ceux saisis. Le tiroir d’un partage recharge ses résultats calculés si la langue change. Les 141 clés recensées sur ces écrans sont couvertes dans les cinq catalogues traduits. Les 32 tests existants passent et le nouveau scénario chinois réussit lors du rejeu ciblé. Le build web mesure 234 476 octets gzip sur le plafond de 234 496.

**Langue des messages serveur (`393d366c`)** — 71 libellés par langue ajoutés en espagnol, chinois simplifié et hindi. Les 413 clés statiques recensées dans les modules, outils, contrôleurs, services et jobs IA vérifiés ont une traduction dans chaque catalogue, avec les paramètres d’interpolation conservés. Les nouveaux cas d’import vérifient la provenance et le rejet de format dans la langue de la requête et préservent le nom du fichier ainsi que ses colonnes et valeurs. Restent les cartes de proposition et d’avis du chat, la localisation du lanceur hors page, la recette mobile à 375 px et la qualification des fournisseurs réels.

**Langue du lanceur et du fil (`274399e1`)** — Le bouton d’en-tête, le lanceur, le tiroir, les suggestions contextuelles, les cartes métier et d’action, les avis et les erreurs du chat suivent la langue de l’assistant. Les cartes affichent les montants et les dates selon la locale. Les champs techniques et les textes du plan restent intacts. Les locales Ant Design sont communes à la page et au lanceur. Les 107 tests ciblés passent, dont les nouveaux scénarios de tiroir espagnol et de carte de confirmation hindi. Le test de synthèse vocale attend le tag BCP 47 fr-FR et relâche le mock après le démontage. Compilation réussie, 234 474 octets gzip pour un plafond de 234 496. Recette Chromium avec émulation tactile à 375 × 812, sur le build et une API simulée. En espagnol, une suggestion envoie une question et reçoit un résultat SSE. Le tiroir ouvre le tableau, affiche 1.234.567,50 et ses règles de provenance, puis restitue le focus au bouton à sa fermeture. Le changement vers l’arabe conserve le fil et met la page et le tiroir en RTL. Les largeurs du viewport, du document et du tiroir sont de 375 px. Reste la qualification des fournisseurs réels et l’audit de parité du plan.

**Filtres du contexte d’écran (`beb4b17a`)** — Le lanceur transmet sur le premier tour les filtres structurés de cinq listes et le tiroir reprend ceux de la liste courante. Biens, baux, échéances, paiements et mandats. Le serveur valide les types de filtre, l’agence et le droit de lecture de la liste. Les textes de recherche, identifiants de filtre et paramètres de navigation restent dans l’écran métier. Le prompt applique les filtres compatibles comme indications de lecture. Les 29 tests ciblés web et les 47 tests d’orchestration API passent. Qualification réelle OpenAI en attente. Les seules informations d’identification OpenAI disponibles ont reçu HTTP 401 avec le code account_deactivated sur la consultation de gpt-transcribe. Aucune clé Anthropic, OpenRouter ou Gemini n’est configurée dans les sources locales examinées. Autres écarts à reprendre lors de l’audit, dont le fuseau d’agence des rapports et la provenance au niveau des passages de réponse.

**Fuseau d’agence (`277f9f3b`)** — La migration 20261115220000_tenant_time_zone ajoute le fuseau IANA aux agences avec UTC par défaut. Les écrans de réglages d’agence et d’administration peuvent le modifier avec leurs droits existants. La programmation utilise le réglage courant si aucun fuseau explicite n’est fourni. La proposition de chat résout le fuseau avant d’afficher la carte et fige la valeur pour la confirmation. Les rapports planifiés gardent leur fuseau. La recette PostgreSQL en mode strict couvre le refus inter-agences, le refus d’un fuseau invalide, les heures calculées pour Kolkata et Tokyo et la conservation du premier rapport après modification du réglage. Le scénario d’envoi et celui des quatre actions repassent. Le formulaire de programmation rend le réglage de l’agence. Restent la provenance au niveau des passages de réponse, la qualification des fournisseurs réels et l’audit transversal du plan.

**Sources dans le fil (`35ed11c5`)** — La réponse stocke les références aux jeux calculés. Le chat ouvre la version d’origine, ou la version explicitement consultée lors d’une relance sur résultat. Le panneau utilise la route privée de version existante et signale une version introuvable. L’affichage filtre les références absentes ou postérieures au passage dans le fil. Les historiques envoyés au modèle, les titres, les avis, la copie et la lecture vocale utilisent le texte sans marqueurs techniques. La recette API avec PostgreSQL et garde stricte vérifie une relance sur la version 2, la persistance puis la relecture du fil et l’extrait d’avis. Le wiki est synchronisé. Restent la qualification avec des comptes fournisseurs actifs et l’audit transversal du plan, dont les comparaisons des chiffres avec les écrans métier et la recette sous charge.

**Recette des chiffres locatifs (`031c1f29`)** — Les liens des jeux Échéances et Paiements ouvrent les listes sur le mois choisi. L’écran Paiements a un filtre distinct pour la date effective d’encaissement des paiements réussis. Ce filtre et le bilan partagent la règle de lecture. Le filtre de période historique conserve la date de création. Le chat reprend ces bornes dans le contexte d’écran. La recette sur PostgreSQL compare les résultats de la liste réelle aux chiffres du bilan pour le paiement encaissé à la fin du mois et enregistré le lendemain, le paiement en échec, le règlement partiel et l’échéance annulée. Elle couvre le refus inter-agences avec la garde stricte et le refus de bornes inversées. Le lien des impayés reprend aussi le filtre de retard. Restent la comparaison avec les autres modules, la recette sous charge et la qualification avec des fournisseurs actifs.

**Recette sous charge (`052a8b9a`)** — Huit requêtes HTTP de chat simultanées, quatre par mode et deux agences. Le fournisseur scripté demande une étape de plus que le plafond. Le serveur exécute 12 ou 30 appels d’outil de lecture sur PostgreSQL par fil, renvoie MAX_ROUNDS en SSE, persiste huit tours distincts et ne transmet au fournisseur que les biens de l’agence du fil. Le test ciblé est passé en garde Prisma stricte, environ 6,3 s avec préparation et relecture. Deux cas unitaires acceptent aussi une réponse finale à la limite sans outil supplémentaire. La recette a détecté l’absence de filtre d’agence sur la requête groupée des vignettes de biens. Le filtre contrôle l’agence du média et du bien et conserve les médias des biens sans agence déjà autorisés. Les tests de liste des biens et d’orchestration passent. Les scénarios de charge du chat utilisent une IP de documentation dédiée. Le bloc de tests authentifiés de l’espace personnel possède sa propre IP de test. La pagination du journal attend l’écriture des événements d’audit en file avant de comparer l’ordre des résultats. L’audit du plan a repéré la largeur fixe du panneau de résultats sur ordinateur. Il reste à ajouter le redimensionnement clavier et tactile ainsi que l’agrandissement, puis à qualifier les fournisseurs actifs et leur latence de bout en bout.

**Panneau de résultats (`9e8fc84d`)** — La colonne se détache à partir du palier xl d’ImmoTopia (1200 px). Entre 992 et 1199 px, le résultat s’ouvre en recouvrement et l’historique reste en colonne. Sous 992 px, le tiroir occupe la largeur. La poignée accepte la souris, le tactile et les flèches par pas de 24 px, avec direction inversée en arabe. Début et Fin rejoignent les bornes. La largeur est mémorisée sur l’appareil. L’agrandissement ouvre un dialogue, garde la version consultée et gère le retour du focus. La conversation est inactive tant que le dialogue ou le tiroir est ouvert. Le wiki documente les trois dispositions. Reste la qualification avec des fournisseurs actifs et la suite de l’audit de parité.

**Filtres et périmètre des résultats (`3a6eaf01`)** — Le serveur enrichit la provenance à partir de la requête métier exécutée. Les jeux issus d’une pièce jointe indiquent leur origine. Le recalcul pour un partage indique l’intersection des droits de l’expéditeur et du destinataire. Les tableaux croisés, graphiques et indicateurs héritent du périmètre de leur source. Les métadonnées montrent qu’un bien, un lot ou une autre entité a été sélectionné sans recopier son identifiant interne. Les conditions SQL sont signalées sans reprendre la requête. Le panneau affiche les filtres, le périmètre et les règles. Les exports CSV, XLSX, PDF et PPTX réutilisent ces informations. Le lien de provenance du solde propriétaire conserve le filtre solde dû. La recette couvre le bilan locatif privé, la lecture partagée, le CSV partagé et l’affichage en hindi. Restent la suite de l’audit de parité et la qualification des fournisseurs réels.

**Catalogue des jeux métier (`7bcde286`)** — Le chat dispose de list_datasets avec deux modes. La liste annonce les jeux accessibles, puis le détail décrit grain, dimensions, mesures, définitions, unités, formats et périodes. Les filtres et les champs obligatoires viennent des schémas des outils réellement autorisés. Les 22 jeux rejouables sont documentés, dont les deux vues SQL uniquement lorsqu’elles sont disponibles sur le tour. Un jeu absent et un jeu hors périmètre donnent la même erreur. Le catalogue ne lance pas d’analyse et son ajout ne modifie pas la clé de périmètre des conversations déjà enregistrées. La question est suggérée sur la page Assistant quand le catalogue est disponible. Le test PostgreSQL strict vérifie un compte limité aux paiements et repasse le scénario historique et export. Les 22 intitulés sont couverts dans les six langues. Les nouvelles descriptions détaillées récupèrent les traductions disponibles et gardent le texte français de référence pour celles qui restent à traduire. Restent ces traductions, la suite de l’audit de parité et la qualification avec des fournisseurs réels.

**Langues du catalogue (`2e868bd5`)** — Le contrôle parcourt les 22 jeux et leurs schémas pour vérifier que chaque titre, grain, libellé, définition, période et aide de filtre possède une traduction exploitable dans les six langues de l’assistant. Le test d’exécution vérifie une fiche dans chacune des six langues. Les identifiants, unités, limites et motifs de validation restent communs aux langues. La recette PostgreSQL vérifie la fiche des encaissements en espagnol sur la vraie route de chat. La liste métier des copropriétés ne propose que la pagination, la liste des lots suppose une copropriété connue et la liste des chantiers filtre par statut. L’audit doit encore couvrir leur recherche par nom ou référence dans l’assistant, ainsi que la qualification avec des fournisseurs actifs.

**Recherche par nom ou référence (`14355f05`)** — Quatre outils retrouvent les copropriétés, les lots,
les mandats de vente et les chantiers. Les résultats fournissent les identifiants pour une analyse et un tableau avec
liens vers les fiches ou la liste des lots. Le mandat se retrouve par numéro complet, année ou bien. Le chantier se
retrouve par nom, zone, identifiant ou référence du bien lié. La recherche par numéro de lot accepte un seul caractère.
Les 27 libellés API et quatre libellés web sont disponibles dans les six langues. La recette PostgreSQL avec garde
stricte vérifie quatre homonymes étrangers, la recherche de lot avec une copropriété étrangère, la recherche littérale
de caractères génériques, le refus sans droit de lecture et la réouverture d’un fil antérieur. Le wiki et le budget web
passent. Restent la suite de l’audit de parité et la qualification avec des comptes fournisseurs actifs.

**Briefing multi-module (`59b63d00`)** — `GET /ai/briefing` charge les lignes de la file métier sans
demander les agrégats du tableau de bord. Il ajoute les fins de bail et de mandat actifs sur les 30 prochains jours
et les appels de fonds non soldés dont l’échéance est passée. Les dates de début et de fin de la fenêtre utilisent les
jours UTC. Les liens ouvrent la fiche ou la liste des charges du lot filtrée sur le statut En retard. L’API relit les
droits et les modules, filtre l’agence et classe les lignes par gravité puis par date. Les échéances locatives
partiellement réglées et échues intègrent la file commune. Les nouvelles cartes sont localisées dans les six langues.
La recette PostgreSQL couvre l’ordre des cartes, un compte limité aux baux, deux agences et le retrait d’une carte
lorsque le contrat est révoqué, le paiement soldé ou l’échéance déplacée. Le wiki est synchronisé. Restent la
qualification des fournisseurs actifs et les derniers contrôles transversaux du plan.

**Crédits IA (`34d1d43c`)** — Le plan rapproche le journal d’un tour et les mesures par appel au
fournisseur des exigences FR-001 à FR-009 de la spécification 028. Il indique les écarts de granularité, d’idempotence
et de coût avant un raccordement de la facturation.

**Reprise des rapports (`3d4e4533`)** — Le statut du rapport, sa prochaine échéance et la notification
interne de résultat valident ensemble. En cas d’échec d’écriture, l’occurrence reste à traiter et les réservations SMTP
déjà écrites empêchent un renvoi. La recette PostgreSQL stricte a rejoué une occurrence avec un accusé incertain, un
autre envoi réussi, puis une panne de notification. Elle vérifie le statut partiel, une seule notification à la reprise
et les envois de l’occurrence suivante. Le même bilan locatif passe de trois jeux à un seul après changement de rôle
du destinataire. Le classeur téléchargé et celui envoyé depuis le job ne contiennent que les encaissements pour ce
destinataire, tandis que le second destinataire conserve son périmètre complet. Transport SMTP simulé. Restent la
qualification des fournisseurs actifs et les derniers contrôles transversaux du plan.

**Qualification des appels d’outils (`ae217498`)** — Le champ Modèle liste les entrées du catalogue
OpenRouter qui déclarent `tools` et `tool_choice`. Les requêtes avec outils exigent ces paramètres du serveur de calcul
choisi par OpenRouter. Le test de connexion des modes standard et approfondi vérifie le retour d’un appel fictif
avec nonce, sans exécuter d’outil. Le mode rapide vérifie une réponse texte et le mode de recette est indiqué comme
simulé. Les tests API simulent les quatre familles de modèles sur le contrat SSE, ainsi qu’un modèle qui ignore
l’outil. Le wiki décrit la qualification. Le catalogue public annonce des modèles admissibles pour les quatre familles.
Les variables de connexion fournisseur ne sont pas disponibles dans le processus ni dans la configuration locale
d’ImmoTopia inspectée. Un appel authentifié auprès des fournisseurs reste à qualifier.

**Traçabilité des exports (`79cf6800`)** — PDF, PowerPoint, Excel et CSV indiquent la date UTC de
génération en plus de la date de calcul. Le téléchargement utilise le nom du compte courant. L’attachement d’un
rapport envoyé utilise le nom du destinataire. L’identifiant et l’adresse ne figurent pas dans ces métadonnées. Les
classeurs gardent leurs onglets de données et ajoutent une feuille Provenance. Le nom du fichier téléchargé inclut le
jour UTC. Les tests ouvrent le PDF, la présentation et le classeur générés, et vérifient le classeur téléchargé et
celui préparé par le job après une réduction des droits. Le wiki est synchronisé.
La CI au commit `ae217498` a rencontré quatre 429 dans des scénarios après le bloc Assistant. Chaque scénario
Assistant utilise désormais une adresse de test dédiée avec les limiteurs en place. Les 166 cas d’isolation
repassent dans le mode warn de la CI. Les trois scénarios de rapports passent aussi avec la garde stricte.

**Menu des exports (`5f9ca875`)** — Dans le fil privé, les formats serveur deviennent disponibles
à la lecture de la version enregistrée. Pendant le flux ou la lecture, les exports CSV/Excel locaux ne prennent plus
le relais. Le PNG du graphique affiché reste disponible, et le Markdown local reste proposé pour un texte enregistré.
Les rapports structurés proposent Excel dans le fil et dans Mes analyses. Le test du parcours maintient séparément
le flux et la lecture de version en attente, puis vérifie le téléchargement du classeur de la version 2. Un autre
test contrôle que le graphique conserve le PNG quand les exports de données attendent. Le wiki est synchronisé.

**Scénario du dernier mois clos (`e2118fed`)** — Le fournisseur de recette reconnaît la question du
plan sur les impayés et déclenche le calcul réel. Le tableau ouvre la fiche du bien si le membre peut la consulter.
Avec le seul droit de lecture des échéances, le lien ouvre les échéances en retard du mois, filtrées sur la
référence ou le titre. La recette PostgreSQL en garde stricte lance la question depuis le chat, vérifie le rang,
les pénalités, le règlement partiel, la période et l’exclusion des soldés et de l’agence voisine. Elle rouvre le
fil, télécharge la version 1, vérifie le refus du même fil au second compte, lit son lien métier et ouvre
l’analyse épinglée. Un rapport mensuel recalcule le solde après un règlement supplémentaire et prépare le CSV
selon les droits du destinataire. Transport e-mail simulé. Deux scénarios PostgreSQL et 41 tests unitaires passent.

**Lien vers la fiche du bien (`13e5a6f1`)** — La lecture filtre d’abord le bien par agence.
Un mandat actif vérifié dans le périmètre de l’agence donne accès à la fiche si le bien y a été confié.
L’appel HTTP réel vérifie les réponses pour le bien de l’agence, le bien externe, le mandat actif puis révoqué,
sans divulguer les mandats dans la réponse. Deux parcours Assistant PostgreSQL en garde stricte, 25 tests unitaires
et le typecheck API passent. Les 37 cas PostgreSQL de l’Assistant passent sous garde stricte. Le job GitHub
d’isolation et la compilation web du commit `13e5a6f1` sont réussis.

**Tiroir et historique privé (`04f256fb`)** — Le tiroir envoie désormais les tours persistants
et la page Assistant rouvre le même fil. Le tiroir accepte les pièces jointes et la transcription serveur
déjà configurée pour la page. Fermer le tiroir arrête le micro. Un changement d’agence réinitialise le tiroir
et empêche le transfert du brouillon ou des fichiers entre agences. Les 37 tests de la page et les 18 tests
du lanceur et du tiroir passent. Les nouveaux scénarios utilisent le contrat du flux et une transcription
simulée. Le wiki est synchronisé. La qualification avec les comptes actifs des fournisseurs reste à faire.

**Garde d’export et CI (`e968a408`)** — La CI `43687466169` valide l’infrastructure, le build web,
l’isolation sur base dédiée et trois lots web. Elle relève cinq échecs API et un échec web. L’export global d’agence
classe explicitement les données privées de l’Assistant hors du ZIP, y compris les notifications et leurs envois.
Les lectures et exports individuels restent régis par les droits de l’Assistant. L’ouverture du panneau annule le
retour de focus d’une fermeture devenue obsolète. Les autres échecs API concernent les fixtures des permissions,
des mandats, du statut Assistant et du catalogue OpenRouter. Les 135 tests API ciblés et les quatre scénarios web
du panneau passent. Les huit contrôles de la CI `43690072361` sur `e968a408` ont réussi.

**Limites des imports (`07ac1830`)** — Le chat rejette d’avance une demande multipart dont la taille
annoncée dépasse cinq fois 10 Mio, avec 64 Kio pour le formulaire. Une pièce au-delà de 10 Mio reçoit la même erreur
localisée. Les noms sont relus en UTF-8 et raccourcis en conservant l’extension et les caractères Unicode entiers.
La recette PostgreSQL en garde stricte vérifie la réouverture et le téléchargement d’un nom multilingue, le refus
anticipé, le sixième fichier, l’octet excédentaire et l’envoi valide de cinq fichiers dont un de 10 Mio. Le scénario
utilise une agence et un compte dédiés pour éviter qu’un quota consommé par les autres cas masque le contrôle
multipart. Les 38 scénarios PostgreSQL Assistant en garde stricte et les 57 tests ciblés passent. Le catalogue
généré reste identique. Le plan indique les suites de recette et la vérification externe restant à réaliser.
La CI `43691854740` a réussi ses huit contrôles.

**Lien d’un résultat du tiroir (`046bb686`)** — La pastille « Ouvrir » reprend le fil en pleine page
et montre directement le résultat. « Source » transmet aussi la version citée. La page ouvre le panneau après la
lecture du fil privé, quand le résultat figure dans ce fil. Fermer le panneau le laisse fermé. Choisir un autre fil
retire la sélection du lien. Les 57 tests de la page et du tiroir passent. Sur le build web, la recette Chromium
avec API simulée vérifie le parcours depuis le tableau de bord à 375 px, la version 2 citée en présence d’une
version 3, la réouverture après rechargement et le retour du focus à « Résultats ». La taille initiale est de
234 439 octets gzip pour un plafond de 234 496. Le wiki est synchronisé. La qualification auprès des fournisseurs
actifs reste à faire.

**Documents locatifs en garde stricte (`bf85c270`)** — L’extension Prisma vérifie l’agence dans la
clé composée du compteur de documents. Elle contrôle aussi l’agence de création et empêche le déplacement du
compteur vers une autre agence. La requête conserve l’upsert atomique d’origine. Les trois scénarios DOCX passent
sur PostgreSQL en garde stricte. Ils couvrent le relevé, la quittance rejouée sans doublon et le refus de téléchargement
entre agences. Les 64 tests ciblés de garde et de numérotation, le typecheck API et le rejeu commun des 41 scénarios
Assistant et DOCX passent. Le rejeu strict global précédent signalait aussi des requêtes de parc et de facturation
de l’espace particulier, distinctes de ce parcours.

**Qualification OpenRouter (`d1752ddb`)** — Douze sondes diffusées le 15 novembre 2026 avec
l’adaptateur de `bf85c270` réussissent pour Anthropic, OpenAI, Google et DeepSeek via OpenRouter. Elles vérifient
huit appels d’outil et quatre réponses texte. Le scénario des impayés du mois clos passe aussi avec un vrai
`openai/gpt-4.1-mini`, PostgreSQL local en garde stricte, export CSV et journal des deux appels standard du premier
tour. Le transport SMTP de la recette est simulé. Le jeton OpenRouter était configuré dans le conteneur de recette
et y a été utilisé par les processus temporaires. Les environnements local, recette et production inspectés ne
fournissent pas les clés dédiées OpenAI et Gemini pour qualifier la transcription. La procédure est dans le runbook.
Les huit contrôles de la CI `43694509302` sur `bf85c270` ont réussi.

**Contrat Gemini de transcription (commit de cette passation)** — Le champ `model` d’Interactions utilise
l’identifiant nu enregistré, `gemini-3.5-transcribe`, conformément à l’exemple REST de Google. Les deux scénarios
PostgreSQL de transcription simulée passent sous garde stricte. La vérification de présence dans les fichiers
Compose des piles confirme l’absence de `AI_TRANSCRIPTION_OPENAI_KEY` et de `GEMINI_API_KEY`.
[Référence REST de Google](https://ai.google.dev/gemini-api/docs/transcribe).

## chore/deps-patch-minor — 2026-11-11

**État** — PR 218 vers `main` (fusion par l'utilisateur), reprend la PR Dependabot 212 (28 mises à jour mineures : antd 6.7, Radix, TanStack Query, aws-sdk, docxtemplater, pizzip…). PR Dependabot 214 (`@vitejs/plugin-react` 6) et 215 (`vitest` 5) fermées le 2026-11-11 : sauts de versions majeures (module introuvable, matchers non typés), à traiter en migration dédiée ; envisager une règle `ignore` des versions majeures dans `.github/dependabot.yml`.

**Fait** — antd 6.7 ne change plus de page au clic sur le `<li title="N">` de la pagination mais sur le bouton « Page N » : 34 fichiers de test web cliquent ce bouton (`getByRole('button', { name: 'Page N' })`). Budget du chunk d'entrée relevé à 234 496 o (marge 297 o), motif daté dans `apps/web/scripts/measure-entry.mjs`. Vérifié en local : 35 fichiers web touchés (699 tests), typecheck web et API, lint, architecture, 7 suites DOCX.

**Reste à faire** — CI de la PR 218 ; fermer la PR 212 après fusion ; contrôle visuel de la pagination antd et des composants Radix en navigateur (non fait) ; suite web et suite API complètes non rejouées en local.

**Pièges** — un worktree à part (`.claude/worktrees/deps-lot`, vrai `npm ci`, sans jonction) évite de modifier le `node_modules` du checkout principal ; retirer le worktree avec `git worktree remove` seulement après la fusion.

## orch/2026-11-09-paiement-locatif — 2026-11-10

**État** — Branche d'intégration `orch/2026-11-09-paiement-locatif` depuis `origin/main` `aa857a25`, poussée ; PR vers `main` (fusion par l'utilisateur, rien déployé, aucune migration appliquée sur une base). Spec [049](../../specs/049-locatif-paiement-parite-syndic/spec.md) (contrats dans `contracts.md`). Orchestration chef-orchestre : lots 0 à 11, suivi local dans `.orchestration/2026-11-09-paiement-locatif/suivi.md`.

**Fusion avec main (2026-11-11, `134f850d`)** — main a reçu le lot Q PI-SPI (comptes de réception, #200 et #202) et #201 : dix conflits résolus par union (clés et gabarits d’e-mail, codes d’erreur, traductions API, imports du portail, classeur rebasé sur celui de main avec nos 31 lignes et 14 corrections, passation des deux branches) ; les comptes de réception PI-SPI et nos numéros de réception mobile money sont deux fonctionnalités distinctes. Deux migrations portent le même horodatage `20261109120000` (`receiving_accounts` de main, `rental_payment_parity` de la branche) avec des noms différents : elles s’appliquent dans l’ordre alphabétique sans toucher aux mêmes tables. Le test web `payments-suggested-reason` (cas « lecture en échec ») échoue aussi sur un checkout propre de main en local : préexistant, hors de cette PR.

**2e fusion avec main (2026-11-11, `2953d0fa`, non commitée au moment de cette note)** — main a reçu #204 (abonnements) et #205 (audit de sécurité). Conflits : `config.ts` (même garde du simulateur des deux côtés, commentaire seul), classeur (rebasé sur main ; une cellule modifiée des deux côtés, « Vérifier un paiement en ligne », fusionnée), README du wiki, traductions API, passation. **Conflit de règle auto-fusionné par git** : la revérification planifiée 48 h des REVIEW « montant non communiqué / autre devise » de main appelait `applyProviderStatus`, que la spec 049 rend inerte sur une REVIEW. Arbitrage : exception étroite (`{ recheckReview: true }`, passée seulement par `recheckReviewCheckoutRow`) pour ces deux motifs et `resolution` nulle, avec les gardes 049 (transaction en double, échéance indisponible) ; « Vérifier », IPN et portail n'encaissent toujours jamais une REVIEW. À confirmer par l'utilisateur (règle métier : la tâche peut encaisser une revue que le gestionnaire n'a pas tranchée).

**Reprise CI de la PR #203 (2026-11-10, depuis `052ce054`)** — Les 19 échecs de `checkout-installments.test.ts` sont reproduits puis corrigés dans ses doublures Prisma : agence active et déclarations de paiement manquantes. Les vrais gardes restent exécutés ; seul le calcul des droits est simulé. Quatorze régressions supplémentaires couvrent les refus d'agence absente, suspendue, sans droit RENTAL ou en lecture seule, les déclarations en attente et l'isolation entre agences, pour le lien public et le portail. Six suites ciblées : 254 tests réussis ; lint API/web sans erreur (avertissements existants), architecture vérifiée. Aucun code de production ni migration modifié. CI distante du nouveau commit à vérifier avant fusion ; aucun déploiement effectué pendant cette correction.

**Fait** — Parité du locatif avec le Syndic. API : numéros de réception (liés au compte de trésorerie mobile money de l'opérateur), réglages de déclaration, référence unique et doublons, lecture IA de la capture, validation avec correction et rejet par motif, déclaration pour un tiers, déclaration aussi en espèces/chèque/virement/carte (`paymentMethod`, décision utilisateur), récapitulatif horaire et alerte quotidienne, décision REVIEW d'un paiement en ligne (`resolve`), suivi des tentatives, compte de collecte 5525 avec reversement, durcissement (disponibilité, limiteurs et droit RENTAL du portail locataire, déclaration en attente bloquant le paiement en ligne), relances de loyer manuelles et par lot avec lien de paiement (verrou par échéance). Web : cartes Numéros/Réglages (Paramètres › Finance), déclarations (tiroir, validation, rejet, tiers), page « Paiements en ligne », relances sur Échéances, formulaire locataire à modes multiples. Migration `20261109120000_rental_payment_parity` (ajouts seulement, index unique partiel écrit à la main), classeur à 1207 lignes (après fusion de main), catalogues en/ar web et API, catalogue IA régénéré.

**Décisions de l'utilisateur (2026-11-09)** — compte PaySecureHub par agence ; numéros de réception par agence ; relances manuelles/par lot sans envoi automatique ; déclaration activée par défaut, référence obligatoire pour les nouvelles ; le locataire peut déclarer aussi espèces, chèque, virement.

**Audit de sécurité (Opus)** — 0 critique ; 1 élevé corrigé (une tentative tranchée par le gestionnaire n'est plus jamais réévaluée par l'IPN/le rapprochement) ; verrou anti double envoi des relances ajouté ; limiteurs ajoutés sur quatre routes portail ; message d'erreur fournisseur remplacé par un libellé fixe. Restent faibles : détection de doublon d'identifiant fournisseur sans index unique (course théorique) ; **changement de locataire sur un lien de paiement public non contrôlé** (colonne `SecureLink` manquante, code `RENTAL_ONLINE_PAYMENT_LEASE_TENANT_CHANGED` déclaré mais jamais levé).

**Recette navigateur (2026-11-09, démo figée sur `477e96cc`, 5 testeurs en parallèle)** — Passé : numéros de réception et réglages (API + écran), droits et isolation entre agences, déclarations du locataire (API, annulation et message de blocage à l'écran), validation avec correction et rejet par motif, doublon, capture protégée et auditée, paiements en ligne via le simulateur, décision REVIEW accepter/refuser, rejeu IPN/simulateur après un refus sans nouvel encaissement, compte de collecte et reversement, aperçu et lot de relances avec exclusions, limiteurs, audit sans lien. Six anomalies mineures corrigées dans `1f66906c` (doublon probable, nom du locataire dans les fenêtres, badge de l'onglet, libellés « Envoyer une relance », fil d'Ariane, jetons `{max}`/`{days}`). **Non joué** : envoi réel d'une relance (la démo n'a aucun relais d'e-mail : toutes les livraisons y échouent), lien de paiement dans l'e-mail, lecture seule par rôle à l'écran (aucun compte sans droit d'écriture utilisable), saisie complète du formulaire locataire à l'écran (jouée par l'API), bascule FR/AR du portail, blocage du paiement en ligne par une déclaration en attente sur écran de démo vide, « Vérifier » sur une tentative EXPIRED, double POST réellement simultané. Données `[REC-x]` laissées dans la base de démo (biens, baux, déclarations, virement de 30 000 FCFA, passerelle de l'agence Bamako en mode SIMULATEUR).

**Reste** — Rejouer ce qui n'a pas été joué (voir ci-dessus) avec `docs/recette/gestion-locative/12-paiement-en-ligne-et-mobile-money.md`. Le budget d'entrée web n'a que 680 o de marge après la 2e fusion (`measure:entry`, 230 744 / 231 424 o, plafond relevé par main) : le moindre import statique de plus le dépasse. Après un `demo:sync --migrate`, redémarrer api-demo et web-demo (client Prisma et cache Vite périmés) ; les onglets du navigateur partagent les cookies de localhost (une seule session d'écran à la fois). `npm run test:isolation` non lancé (pas de base dédiée). Liens de paiement : un nouveau lien est créé à chaque relance (le jeton n'est stocké que haché) ; anciens liens non révoqués. Relance par lot non verrouillée (seule la relance unitaire l'est). Arabe à relire par un arabophone (« تصريح » vs « إقرار », « القسط », « تحويل »). Mode LIVE PaySecureHub toujours non validé. Prélèvement P5 (portails) hors périmètre.

**Pièges** — `jest` ne se termine pas seul sur les suites de passerelle : `--forceExit`. Jonctions `node_modules` des worktrees `D:\APP\Immobillier-worktrees\pl-*` vers `pl-int` : retirer avec `[System.IO.Directory]::Delete(p,$false)` AVANT tout `git worktree remove` (scripts `rmjunctions.sh` dans `.orchestration/…`). Limite de 20 sous-agents simultanés atteinte pendant la vague (des chefs de lot ont travaillé sans exécutants). Le checkout principal (`codex/recette-immotopia-2026-11-09`, fichiers non suivis) n'a pas été touché.

## Abonnements : correctifs de code — 2026-11-09

**Branche** `fix/abonnements-correctifs`, depuis `origin/main` `aa857a25`. Fait suite à la recette écrite de la PR #201 (`orch/2026-11-09-abonnements`, scénario de 190 cas dans `docs/recette/abonnements/`) : ses écarts E-S3-1 et suivants sont ici corrigés. En cas de conflit de fusion sur ce fichier avec #201, garder les deux sections.

**Fait** — Règles tranchées par le propriétaire le 2026-11-09 : fin de mois ancrée, routes héritées de factures limitées aux factures plateforme, changement de cycle refusé sur la route historique.

- Fin de mois : `addBillingPeriod(start, cycle, anchorDay)` conserve le jour d'ancrage (31/01 → 28/02 → 31/03 → 30/04), ancre dans `Subscription.metadata.billingAnchorDay` (sans migration, écrite seulement au-delà de 28). Adoptée par le renouvellement (tâche et paiement), l'aperçu, les fenêtres de dépassement, la création ACTIVE, la montée de palier. Équivalence avec l'ancien calcul prouvée pour les jours 1 à 28.
- Annulation d'un changement de pack programmé : le pack remplacé et ses extensions sont rétablis. Refus (409) s'il y a plusieurs changements à la même échéance, si la période suivante est déjà facturée ou si le pack rétabli est incompatible. `changePack` refuse un second changement tant qu'un autre est en attente.
- Routes admin héritées de factures, liste comprise : factures plateforme seulement, même 404 pour inexistante, autre agence ou loyer. `PATCH …/subscription` refuse le changement de cycle (409). `billingAnchorDay` n'est plus injectable par un admin.
- Web : carte abonnements des statistiques, texte du changement de pack (montée, descente, essai), actions de paiement, de demande d'extension et de montée de palier réservées aux administrateurs. Traductions en/ar et classeur de fonctionnalités à jour.

**Reste** — Pas fait : verrou de ligne sur `changePack`/`removeSubscriptionItem` (deux changements simultanés peuvent passer), `addSubscriptionItem` qui ne voit pas un changement programmé (peut créer un doublon à l'échéance), lecture-écriture concurrente de `metadata` entre renouvellement et fenêtres de dépassement, abonnements existants créés un 29/30/31 sans ancre ou avec une ancre 31 périmée après montée de palier (requête de contrôle à décider, aucune donnée réécrite), `listQuotaAlerts` jamais appelée, route héritée `mark-paid` qui ne passe pas par le règlement (à retirer ?), interrupteur de mise en route du tiroir de création d'agence sans effet (E-S1-1, question métier : la mise en route est-elle obligatoire ?), `TenantActivityStats` dont le type web ne correspond pas à l'API. L'écran doit encore afficher proprement les nouveaux 409 de `changePack` et d'annulation. Un abonnement qui a déjà deux changements à la même échéance ne peut plus en annuler aucun par l'API (support).

**Pièges** — Le menu réel est « Mon compte › Abonnement / Facturation » (pas « Réglages »). Les tests `tenant-detail-subscription` sont lents (≈ 2 min) : relancer seul avant de conclure à un échec. Le classeur se modifie avec openpyxl en place puis `npm run wiki:export`.

**Vérifié** — typecheck, lint, architecture, i18n, wiki, jest et vitest ciblés (détail dans la PR). Non vérifié : rejeu navigateur, `test:isolation` sur base dédiée, suites complètes.

## Audit de sécurité et correctifs — 2026-11-10

**État** — PR #205 (branche `orch/2026-11-09-audit-securite`) **fusionnée dans `main` le 2026-11-11** (commit de fusion `6ab27cc3`), sur demande explicite de l'utilisateur, CI verte aux 8 contrôles ; la branche avait été mise à jour deux fois avec `main` (conflits de passation, de catalogues et de classeur résolus ; classeur à 1176 lignes). **Staging déployé le 2026-11-11** par « Run workflow » (run 43009163348, commit `2953d0fa` = tête de `main` à ce moment, qui contient aussi un correctif d'abonnements postérieur à la fusion) : build des images sous Node 22 réussi, contrôle externe vert, `/health` et `/healthz` à 200 ; vérifiés en ligne : CSP en Report-Only, Permissions-Policy, `nosniff` sur `/uploads`, antislash refusé (404), CSRF de connexion cross-site refusé (403) ; HSTS absent (action du propriétaire). Le déploiement automatique du staging reste coupé (variable `AUTO_DEPLOY_STAGING` absente). **Production déployée le 2026-11-11** sur ordre explicite de l'utilisateur (run 43038092556, promotion du dernier commit déployé sur le staging, approbation de l'environnement `production` donnée par le propriétaire) : succès des deux jobs ; vérifié en ligne sur clients.immotopia.cloud : `/health` 200, CSP en Report-Only, Permissions-Policy, antislash dans `/uploads` refusé (404). Le `.env` de production n'a pas été relu par le pilote (JWT_EXPIRES_IN avec unité et ≤ 30 min, URL publiques non locales, EMAIL_SMTP_PORT) : l'API a démarré, donc il est conforme. Reste : lancer les deux scripts d'inventaire en production (RUNBOOK). Le seul test en échec de la CI de la PR 211 (seuil de 5 ms du test ReDoS du garde CSRF, runner chargé) est corrigé dans la PR 217. Audit en 4 territoires : 48 constats, 0 critique, 7 élevés, corrigés en sept lots. Puis **contre-audit Opus** (5 relectures adversariales, 2026-11-10) : 2 élevés (dont un déni de service du garde CSRF introduit par la PR), 12 moyens, 23 faibles distincts, 15 inexactitudes de documentation ; corrigés en deux vagues (`377cd363`, `daaa31ce`), sauf 5 points signalés en recommandation. Rapport complet, statuts, hypothèses H1 à H29 et actions du propriétaire : [AUDIT_SECURITE_2026-11-09.md](../governance/AUDIT_SECURITE_2026-11-09.md) (section 8 pour le contre-audit).

**Fait** — Lots 1 à 7 (connexion, fichiers, isolation, paiement, `env.ts`, front, infra). Contre-audit : garde CSRF linéaire et monté après le limiteur global ; rotation du refresh avec successeur à ±1 s (grâce de 15 s) ; verrou de connexion global escaladant 15 s → 5 min, paires sûres 30 jours, limiteurs de connexion en /56, refus « verrouillé » compté à part ; CSRF de connexion ; super-admin relu en base ; DOCX bornés (XML 5 Mo, 20 Mo avant conversion PDF, total 20 Mo) avec expressions linéaires ; `/uploads` refuse `\` et `:` ; révocation de sessions toujours (sauf super-admin) ; membre non ACTIF sans aucune permission ; invitations qui ne réactivent plus un membre désactivé ; verrou consultatif sur le dernier administrateur ; script `list-cross-tenant-links` ; revérification 48 h des paiements locatifs en REVIEW ; newsletter échappée ; `job-lock` avec nouvelles tentatives ; API du compose racine sur `127.0.0.1:8001` ; seeds de démo refusés sur une base non locale ; front : redirection normalisée, purge locale à l'expiration et au changement de compte. Documentation (rapport, `SECURITY.md`, `RUNBOOK.md`, `DEPLOIEMENT.md`, `PLAN_DEPLOIEMENT_PRODUCTION.md`), catalogues en/ar (5 clés API) et classeur des fonctionnalités mis à jour (10 lignes modifiées : média, rapprochement en ligne, newsletter, modèle DOCX, connexion, invitations, désactivation, réinitialisation, révocation des sessions ; note « dernier administrateur » réécrite ; 1163 lignes, miroir régénéré).

**Reste (actions de l'utilisateur)** — Changer le mot de passe du super-admin du staging et fermer le staging (son bundle porte encore des comptes d'agence de démo, dont des adresses Gmail) ; poser HSTS dans les blocs 443 des vhosts ; activer « Code Owners » sur `main` ; rotation du SID Twilio de l'historique ; contrôler les `.env` réels (JWT_EXPIRES_IN avec unité, sans espace, ≤ 30 min ; URL non locales ; EMAIL_SMTP_PORT ; NODE_ENV) ; valider `docker build` des trois images et `npm ci` sous Node 22 (lockfile régénéré en Node 24, journaux de build perdus) ; après déploiement, lancer dans le conteneur `api` de chaque pile `node dist/scripts/list-suspect-property-uploads.js` et `node dist/scripts/list-cross-tenant-links.js` (commande complète dans le rapport, section 6) ; valider la réponse réelle de PaySecureHub ; **retirer le conteneur Docker de test `pg-iso`** (`docker rm -f pg-iso`) quand Docker repart ; valider H1 à H29 (surtout H1, H3, H14, H22, H23, H25 : seeds de démo désormais refusés sur le staging). Différé : MFA, Zod 4, nodemailer 10, react-router 7, bcrypt 6, `TENANT_GUARD_MODE=enforce`, CSP bloquante (prérequis listés), épinglage par SHA, chiffrement des sauvegardes, `WHATSAPP_GROUP_*` dans `env.ts`.

**Pièges** — Ne jamais lancer `npm install`/`npm ci`/`prisma generate` dans un worktree à jonctions `node_modules` : cela modifie celui du checkout principal ; retirer les jonctions par `rmdir` avant `git worktree remove`. La suite Jest API complète sature 4 Go en une seule exécution : la lancer par lots. `ai.write-plan.test.ts` échoue sous Windows (CRLF) hors de cette branche si le test n'est pas normalisé. `isolation.test.ts` complet n'a pas été rejoué localement (seuls TEN-01 et TEN-02 l'ont été, sur Postgres jetable) : la CI le dira. Le commentaire d'en-tête de `infra/compose/docker-compose.prod.yml` (« publie Postgres sur 5432 et l'API sur 8001 ») ne précise pas que le compose racine les publie désormais sur `127.0.0.1` seulement : non modifié (fichier d'infra).

**Dernier commit** — fusion `6ab27cc3` dans `main` (tête de la PR : `74d48b90`). Les deux derniers correctifs de la PR sont des délais d'attente de deux tests web sensibles à la charge de la CI.

## feat/comptes-reception-pispi — 2026-11-09

**État** — Lot Q de la spec 048 réalisé, empilé sur la PR #200 (`docs/spec-048-pispi`) : comptes de réception de l'agence et de la copropriété (QR et alias fournis par l'établissement, ImmoTopia ne génère aucun QR, le payeur saisit le montant), affichés aux portails locataire et copropriétaire, preuve par la déclaration existante. Nouveau modèle `ReceivingAccount`, migration `20261109120000_receiving_accounts` **écrite mais appliquée à aucune base**, routes agence, copropriété et portails, image du QR servie par route authentifiée, audit, alerte e-mail `RECEIVING_ACCOUNT_CHANGED` toujours envoyée, catalogues en et ar, classeur à 1176 lignes.

**Vérifié** — API : 106 tests ciblés (dont routes-inventory, schema-tenant-coverage, portal-no-disk-paths), tsc à 1 erreur préexistante (`archiver`), eslint propre. Web : 191 tests ciblés, tsc sans erreur. `i18n:check` des deux paquets, `wiki:check`. Audit de sécurité en lecture seule : 0 critique, 0 élevé ; trois points moyens corrigés.

**CI (premier envoi)** — Trois tests existants échouaient parce qu'ils listent exactement les routes, permissions et clés d'alerte : `syndic-declared-payment.routes` (limiteurs absents du mock), `notification-feature-gate` (clé `RECEIVING_ACCOUNT_CHANGED` classée CORE) et `settings.finance` (deux droits de plus au montage) ; corrigés dans le test, jamais dans le code. Un échec web (`ProviderInvoicesSearch`, lot 2/4) est un aléa : 7 tests sur 7 passent seuls. Tests d'isolation sur base dédiée : passés en CI, migration comprise.

**Non vérifié** — Migration exécutée sur la base de démo et en CI (isolation) ; `npm run test:isolation` non lancé ; aucun passage navigateur ; multer réel (2 Mo) et envoi SMTP réel non testés ; arabe non relu par un locuteur natif.

**Dette connue** — Le routeur `email-notification-config` n'exige aucune permission (tout collaborateur peut désactiver une alerte ; l'alerte de ce lot l'ignore) ; fichiers de QR orphelins à la suppression d'une agence ou d'une copropriété ; image non décodée ; pas de lien entre déclaration et compte de réception ; mention dans les PDF non faite (TQ12) ; sous-compte comptable à décider (TQ02).

**Recette démo (2026-11-10)** — Démo figée sur `19b65ff5` (migration `20261109120000_receiving_accounts` appliquée sans erreur ; dépendances propres installées à la 3e tentative, les deux premières ayant échoué sur le téléchargement du moteur Prisma puis sur un `bcrypt_lib.node` verrouillé par les serveurs). Trois testeurs Opus : API (curl) 9 scénarios sur 10 réussis, aucun bug ; UI agence (gestion, concurrence 409, aperçu, double clic, audit) réussie ; UI copropriété (gestion, portail copropriétaire, arabe, 375 px, isolation partielle) réussie. Trois défauts du lot corrigés puis recontrôlés : identifiants de champs en double (nom du formulaire), alias en arabe inversé (`direction: ltr`), libellés d'audit des actions et du type de ressource. **Bloqués faute de comptes dans la base de démo** : carte du portail locataire côté payeur, gestionnaire sans droit d'écriture, copropriétaire avec plusieurs copropriétés, bouton « J'ai payé » côté copropriété (exige un numéro de réception mobile money). Alertes e-mail : créées et journalisées mais refusées par le relais externe de la démo (adresses `.test`). Hors lot, notés : `BUG-2026-11-10-LQU2-001` (sélecteur de contact du profil propriétaire, carte de tâche proposée), `LQU1B-001` (`treasuryAccountId` en double dans les réglages financiers), `LQU1B-003` (bloc JSON du journal d'audit inversé en arabe), « Utilisateur » non traduit. Disque C: plein pendant la session ; le vidage de Temp a supprimé le dossier de travail d'un agent et fait tomber le serveur de démo une fois.

**Recette complémentaire (2026-11-10, démo `e12d49a3`)** — Portail locataire réussi en navigateur (carte, QR agrandissable, copie, motif, bouton « J'ai payé », désactivation et suppression, ordre de plusieurs comptes, isolation entre agences, arabe, 375 px). Copropriété avec deux copropriétés pour le même copropriétaire : une carte par copropriété, sans mélange, réussi ; isolation et compte inactif réussis. Défaut trouvé et corrigé : motif du locataire « Loyer 2026-10 » (format technique) devenu « Loyer octobre 2026 », motif isolé du sens de lecture arabe. Restent non vérifiés : gestionnaire en lecture seule (aucun moyen UI d'obtenir un mot de passe pour un utilisateur invité, aucun rôle personnalisé possible : à tester avec un compte `TENANT_MANAGER` dont on connaît le mot de passe), défilement du bouton « J'ai payé » côté copropriété (non observable dans le panneau masqué), contenu réel du presse-papiers. Contournement utilisé pour obtenir un accès portail sans e-mail : « Inviter au portail » d'un profil propriétaire de copropriété affiche le lien d'activation. Données de recette laissées dans la démo : agence `agence-3ans` (bien « Appartement LotQ Recette », bail `BAIL-2026-0001`, locataire `locataire.lotq@exemple.test`, copropriété « Copro LotQ Acces Portail ») et agence Horizon (« Résidence Recette UI3 B », numéro de réception Orange Money sur Flamboyants, invitation de gestionnaire en attente).

**Reste** — Comptes de démo pour finir la recette du portail locataire (locataire avec bail actif et gestionnaire en lecture seule, adresses `.test`) ; migration à appliquer au déploiement (`prisma migrate deploy`) ; QR et alias de l'agence pilote pour un paiement réel de faible montant (accord explicite du fondateur) ; questions au participant (TQ01).

## docs/spec-048-pispi — 2026-11-09

**État** — Étude, spec, plan et tâches de l'intégration PI-SPI (BCEAO), documentation seule, aucun code. Branche `docs/spec-048-pispi` depuis `origin/main` `aa857a25`. Fichiers : `docs/integrations/PI-SPI-ETUDE.md`, `specs/048-paiement-instantane-pispi/{spec,plan,tasks}.md`. Sources : portail développeur `developer.pispi.bceao.int` (rendu par Chrome ; `WebFetch` ne voit que le titre) et communiqués BCEAO.

**Décisions du fondateur (2026-11-09)** — D1 : agences clientes directes de leur participant. D2 : participant de type opérateur de monnaie électronique (opérateur à choisir). Ouvertes : D3 mTLS du webhook, D4 alias du payeur, D5 frais de l'API Business.

**Lot Q ajouté (2026-11-09 soir)** — comptes de réception de l'agence (QR et alias fournis par son établissement, ImmoTopia ne génère aucun QR, le payeur saisit le montant) ; preuve par déclaration validée par le gestionnaire. À faire avant P1. À prolonger : `SyndicReceivingNumber` côté copropriété, nouveau modèle côté loyers (TQ03).

**Reste** — Lot P0 hors code : choisir l'opérateur, vérifier son API Business homologuée et le plafond de son compte professionnel, ouvrir le compte sandbox, valider au playground, sonder BMI/PaySecureHub. Puis lot P1 (socle, simulateur, configuration par agence).

**Pièges** — PI-SPI interdit le prélèvement (la spec 042 n'est pas remplaçable) ; QR interdit en paiement en ligne ; webhooks en mTLS avec la CA de la BCEAO ; texte de l'Avis 0019, grille tarifaire et noms des 8 API ivoiriennes non lus ; ne pas confondre la liste des 8 acteurs du lancement (2025) avec celle des API Business homologuées (2026-09-16).

## Abonnements : scénario de test et propositions — 2026-11-09

**Branche** `orch/2026-11-09-abonnements`, depuis `origin/main` `aa857a25`. Livrable documentaire, aucun code, aucun schéma, aucune fonctionnalité visible (classeur de fonctionnalités inchangé).

**Fait** — [docs/recette/abonnements/](../recette/abonnements/README.md) : 190 cas en 8 sections (souscription, extensions, changement de pack Agence → +Syndic → Intégré, capacités, cycle de vie, super-admin, droits, cas limites), fil rouge à montants cumulés, 65 écarts code/plan, 50 hypothèses. [PROPOSITIONS-ABONNEMENTS.md](../architecture/PROPOSITIONS-ABONNEMENTS.md) : état des lieux, 25 propositions, feuille de route en 3 vagues, 5 squelettes de spec, décisions métier (section 5). Les deux livrables ont été relus par un vérificateur indépendant puis corrigés.

**Reste** — Le scénario est **écrit, non rejoué** : le rejeu navigateur est à faire (un seul bouton de changement de pack existe dans l'interface, Patrimoine ; les autres changements passent par l'API). Les décisions métier de la section 5 des propositions attendent le propriétaire. Les écarts de code ne sont pas corrigés ; à traiter en priorité : changement programmé non annulable (E-S3-1), changement de cycle sans facture (E-S3-4), `listQuotaAlerts` jamais appelée, routes héritées qui passent une facture plateforme à PAID, `addBillingPeriod` qui dérive en fin de mois (31/01 → 03/03), carte Statistiques « undefined actifs ». `PLAN-ABONNEMENTS.md` diverge du code sur plusieurs points (E-S4-1, E-S4-5, E-S5-7) et n'est pas mis à jour.

**Pièges** — Le README du dossier recette est généré par un script hors dépôt à partir des sections : après un changement de section, le régénérer ou corriger à la main. Section 8 du scénario relue une seule fois (par le vérificateur).

## feat/syndic-ag-direct-extension — 2026-11-12

**État** — Branche depuis `origin/main` `5c63965a`, worktree `.claude/worktrees/ag-direct-ext` (jonctions `node_modules` vers le checkout principal). L'AG en direct et sa visio deviennent l'option payante « AG en direct et visio » (`EXT_AG_EN_DIRECT`, 20 000 FCFA HT par mois, prix posé par le pilote faute de chiffre du fondateur, modifiable dans le catalogue). Incluse d'office dans l'Opérateur intégré. Décision du fondateur le 2026-11-12.

**Fait** — API : fonctionnalité `SYNDIC_LIVE` déduite des éléments d'abonnement (`lib/subscription/features.ts`, `OPTION_PROVIDERS`), sans nouveau module ni enum Prisma. Routes `direct`, `presences`, `participants`, `visio/**`, `enregistrements`, ouverture et clôture de vote refusées en 403 `OPTION_NOT_INCLUDED` en mode `enforce`. Routes publiques par jeton : 404 « Lien invalide ou expiré » (`resolveAccess`). Portail : `liveOptionEnabled`. Migration `20261112090000_ag_en_direct_catalogue`. Correctif de l'audit : le classement des routes ignore maintenant la casse (Express 4 route sans casse, le garde se contournait par `/Syndics/.../DIRECT`, défaut préexistant pour tous les modules). Web : `useLiveOption`, `LiveOptionNotice`, bouton « Demander l'option » vers `settings/abonnement?offre=EXT_AG_EN_DIRECT`. Classeur des fonctionnalités et miroir à 1209 lignes. Recette Chrome dans `docs/recette/syndic-chrome/` (l'étape H attend le refus sans l'option).

**Reste** — Rien n'a tourné contre une base : migration, `npm run db:seed:catalog` et rejeu navigateur à faire (staging puis scénario Chrome, mode `enforce`). Non testés automatiquement : `liveOptionEnabled` côté API, refus du lien du portail, convocation sans lien. Décisions ouvertes (aussi dans la feuille Notes du classeur) : lecture des enregistrements d'AG après retrait de l'option, lien de visio externe (Zoom, Meet) masqué sans l'option, message de refus du portail rédigé pour l'agence. Aucun octroi aux agences existantes : à annoncer avant de passer la production en `enforce`.

**Pièges** — Le web lit l'option dans `entitlements.features`, pas dans `NavFeature`. Un seul runner de tests à la fois : la suite `MeetingLiveConsole.test.tsx` met jusqu'à une quinzaine de minutes sur ce poste chargé.

## Recette du scénario de gestion locative — 2026-11-09

**État** — Branche locale `codex/recette-immotopia-2026-11-09` issue de `main` à `333a357e`. Correctifs et tests dans `259e03c3`. La branche a été réconciliée avec `origin/main` à `0794d6b1` pour la PR #199. Le PDF conserve la traduction et les retenues fractionnaires. Les modifications du wiki ont été reportées sur le classeur de main. Le parcours navigateur de création, signature, facturation, déclaration et affectation du virement, relevé, rapport et reversement a abouti sur `BAIL-2026-0126`. Le détail des cas rejoués, des écarts de données de test et du périmètre restant figure dans [le bilan de recette](../recette/gestion-locative/SCENARIO-2026-11-09.md).

**Fait** — Assistant de création avec navigation séquentielle, nom accessible du bouton de justificatif, libellés accessibles de sélection et d'affectation des échéances. Lors de la reprise, trois correctifs ont été rejoués dans Chrome : validation des montants d'affectation, libellé de date des états des lieux et création de liens réservée aux baux actifs. Le bilan consigne notamment le renouvellement, le dépôt, les états des lieux, l'import bancaire et le rejet tardif, le partage et sa révocation, le rejet d'une déclaration, l'annulation d'un reversement et le retour du simulateur. Lot de reprise : 49 tests web et 67 tests API réussis, TypeScript web, i18n et wiki vérifiés.

**Environnement** — Web 3321, API 8821 et SMTP local 2525. Copie de recette `immotopia_recette_20261109_fixture`. Le quota de signatures et le consentement du contact de test ont été ajustés dans cette copie après avoir vérifié les refus attendus. Les références de contrôle sont `BAIL-2026-0126` et `REV-2026-0136`.

**Dernière reprise** — Chrome confirme le refus du renouvellement de `BAIL-2026-0126` en chevauchement avec `RECETTE-H39-ADJACENT`, sans mutation. Sur le bail adjacent, la virgule des retenues de sortie est corrigée et la sortie finalisée conserve 1 500,50 FCFA. Le solde calculé après collecte est de 498 499,50 FCFA. Ajustement, confiscation et journal d'accès partagé vérifiés. Le message de nouvelle tentative après échec ou annulation du paiement public a été aligné sur le comportement du simulateur et retesté jusqu'au succès.

**Documents et intégrations** — Correction locale des noms de fichiers accentués au dépôt et de la disponibilité de « Nouvel accès » pendant le chargement. Chrome confirme téléchargement intact et journalisé, refus hors périmètre et après révocation. Le relais SMTP du staging a accepté le message de recette `GL-20261109` et l'utilisateur en a confirmé la réception. Le fournisseur OpenRouter a répondu en streaming à une requête synthétique depuis l'adaptateur déployé. Aucune passerelle locative active en mode réel. Yousign, SMS et WhatsApp locatifs indisponibles dans la configuration vérifiée.

**Droits par rôle** — Contrôles sur sept profils et isolation inter-agences et inter-portails. Actions du reversement, dépôt, liens et déclarations alignées sur les droits serveur, de même que les actions d'écriture de signature du bail et son onglet Prélèvements. Le comptable a créé un reversement de 1 000 FCFA, annulé par l'administrateur après le refus d'annulation du comptable. Le PDF signé reste téléchargeable par le comptable. Matrice et résultats dans le bilan.

**Reprise des variantes** — Ajout et retrait du rôle Gestionnaire avec une session lecteur existante, désactivation et réactivation du comptable, lecture seule manuelle et après expiration d'essai, suspension de l'agence et restrictions Syndic et Patrimoine Essentiel rejoués sur la copie. Les packs et états initiaux ont été restaurés. Avenant et résiliation future passés en Chrome. Confirmation de résiliation alignée sur l'annulation des échéances ultérieures sans paiement. Actions de Vie du bail masquées pour le comptable et historique conservé après rejeu. Cycle du mandat avec scan et rapports CSV propriétaire vérifiés via API, exports des deux portails téléchargés dans Chrome, messagerie vérifiée entre comptes fictifs. 288 tests API, 40 tests web, TypeScript et wiki passés. Les cas et limites sont détaillés dans le bilan.

**Suite** — Les variantes et intégrations restantes figurent dans le bilan. Pour un autre scénario de signature nominale sur la même agence de test, prévoir une place dans le quota. Les traces Playwright et courriels de recette restent dans le dossier temporaire de la session, avec les journaux de reprise sous `variantes`.

## codex/recuperation-pr196 — 2026-11-09

**Branche :** `codex/recuperation-pr196`, depuis `main` / `origin/main` `333a357e17e0ff524fb0cfcdfa6591923a41df51`. Source récupérée : PR #196 fermée sans fusion, head `9c51a5d625be9bf41c86bc30fbadeeba3b22e9c6`, delta depuis `360591bd`. Dernier commit avant récupération : `333a357e` ; le commit contenant cette section porte la récupération.

**Fait :** les corrections de #196 n'étaient pas intégrées dans main. Reprise de la recherche distante propriétaires/fournisseurs, pagination serveur et exports complets, normalisation des paramètres URL, lectures Syndic et PDF arabe. Tous les fichiers fonctionnels du delta sont repris. Résolution à trois voies des chevauchements avec main : biens éligibles par propriétaire, erreurs métier des relevés, garde-fous des pénalités, compatibilité des liens `doc_`, traductions. Les branches et worktrees de #193 ne sont pas modifiés ; ses corrections déjà présentes dans main sont conservées. Wiki fusionné cellule par cellule depuis main (1163 sous-fonctionnalités) et miroir régénéré ; catalogue IA de 788 routes régénéré.

**Vérifications :** typecheck API/web et architecture réussis ; lint API/web sans erreur (avertissements existants) ; i18n API/web et wiki vérifiés. Quatre suites frontend ciblées : 68 tests réussis ; nouvelle passe avec deux régressions de combinaison : 45 tests réussis. Neuf suites API/PDF ciblées : 80 tests réussis. CI du commit de récupération à suivre avant livraison finale.

**Reste / limites :** ouvrir une PR de récupération en brouillon et vérifier tous les jobs de CI sur son SHA final. Aucun merge ni déploiement autorisé. Les corrections restent proposées sur cette branche tant que l'utilisateur ne demande pas leur fusion. Ne pas reprendre l'ancien HANDOFF de #196 à la place de celui de main.

## Reprise des appels 2026 de la copropriété AZUR 2 (production) — 2026-11-18

**Fait (production `clients.immotopia.cloud`, base lue/écrite via le conteneur `immotopia-prod-api`, branche `feat/syndic-encaissement`, aucun code modifié) :** AZUR 2 (124 lots, tenant 3ae32f78…, copro 96c4b8f0…). Budget « Budget charges ordinaires 2026 » (37 200 000 F, répartition égale) : appels mensuels 2026-02 à 2026-12 générés (124 appels × 25 000 F, échéance le 5 du mois, **aucun avis envoyé**). Budget « Cotisation exceptionnelle 2026 » (6 200 000 F, répartition égale, approuvé) : un appel de 50 000 F par lot, période `2026`, type EXCEPTIONAL, échéance 2026-01-31. Méthode : `generateChargeCallsFromBudget` (`lib/syndics/queries.ts`) appelée directement par un script node, pas le contrôleur (qui, lui, appelle `notifyChargeCall` pour chaque appel et envoie les avis).

**Janvier 2026-01 :** campagne créée à la main, conservée (57 avis déjà envoyés). Son échéance a été corrigée du 2026-11-29 au 2026-01-05 par un UPDATE SQL unique en transaction (124 appels + la campagne), après sauvegarde des échéances d'origine ; l'application n'a aucune fonction de suppression de campagne.

**Paiements (2026-11-18, production) :** 269 paiements enregistrés depuis le fichier Excel (25 395 000 F : 22 195 000 F ordinaires sur 88 lots + 64 cotisations de 50 000 F), mode « Reprise fichier 2026 », référence « Reprise Excel AZUR 2 2026 », clé d'idempotence `reprise-azur2-2026:<lot>:<date>`. Fonction `recordLotPaymentTx` + `issueReceiptsForPaymentTx` dans une transaction par paiement, **sans** `scheduleChargeDocumentDelivery` (aucun e-mail) : 951 quittances et 1 reçu émis, aucun envoyé. Dates corrigées (83 cases) : année 2025 → 2026, fautes de frappe lues (« 20/208/2026 » → 20/08/2026, « 31/06 » → 30/06), 8 cotisations sans date → 2026-01-31. Lot 72 avril : 20 000 F, appel PARTIAL (5 000 F dus). Cases avec date sans montant (lots 53 et 94) ignorées. Aucune avance créée.

**Tri du Suivi mensuel (2026-11-18, local, non déployé) :** `lib/syndics/charge-monthly-tracking.ts` triait les lots en SQL (alphabétique : VILLA 1, 10, 100…) ; tri numérique ajouté en JS via `lib/syndics/lot-order.ts` (`compareLotNumbers`), appliqué au suivi mensuel et aux trois `coowner-portal*.ts`. **Non vérifié** : ni `tsc` ni tests lancés après les dernières modifications (l'utilisateur a interrompu la vérification). Volontairement non touchés : `queries.ts:5027` et `charge-schedule-runner.ts:150` (l'ordre y décide de l'attribution des centimes d'arrondi) et `queries.ts:318` (pagination `take`). Pas de test dédié au tri.

**Reste à faire :** aucune suppression de paiement n'existe dans l'application ; une erreur de date se corrige en SQL. Vérifier les 83 dates corrigées avec le syndic si besoin.

**Pièges :** la Programmation n'émet jamais une période passée, décale l'échéance à la date d'émission et envoie les avis : inutilisable pour rattraper une année. Le budget doit être `APPROVED` avant génération. Période annuelle = `2026`, jamais `2026-01` avec `periodsPerYear` = 1 (schéma Zod).

## Reel FB charges de copro — version « saisie en direct » — 2026-11-17

**Voix off fusionnée :** `reel-charges-copro-saisie-avec-voix.mp4` (35 s, AAC 48 kHz). Le `.wav` (28,4 s) a été découpé en 6 phrases (aux silences) et chaque phrase recalée sur sa scène (début à 0 / 3,2 / 9,2 / 17,15 / 27,15 / 31,3 s), loudnorm −16 LUFS, fondu final. Pas de musique. À refaire avec un nouveau `.wav` : voir la commande ffmpeg dans l'historique de session (`atrim` + `adelay` + `amix`).

**État :** `docs/marketing/reel-charges-copro/reel-charges-copro-saisie-sans-voix.mp4` (35 s, 1080×1920, sans audio) + `reel-charges-copro-saisie-voix-off.srt` (même texte, mêmes minutages). Saisie réelle dans l'UI : copropriété « Résidence Les Palmiers — Démo » (3 lots A01/A02/B01, 1 000 tantièmes), budget 2026 de 2 400 000 FCFA (5 postes) approuvé, répartition (A01 960 000 / A02 840 000 / B01 600 000), campagne 2026-T4 (600 000 FCFA, 3 appels), paiement de 240 000 FCFA sur A01 (quittance Q-2026-000001). **Ces données ont été créées dans la base locale de démo** (tenant 385a1e76…, copro 2193bad5…). `build-video.mjs` régénère la vidéo ; la première version (Flamboyants) reste dans `reel-charges-copro-sans-voix.mp4`. Rien de commité.
**Piège :** un autre API tournait déjà sur 8001 (CORS 3000, port 3000 pris par un autre projet) ; j'ai utilisé API 8002 + web 3002 avec `VITE_API_ORIGIN`.

## Reel FB « Préparer un appel de charges de copropriété » — 2026-11-17

**État :** `docs/marketing/reel-charges-copro/reel-charges-copro-sans-voix.mp4` (1080×1920, 35 s, sans audio) + `reel-charges-copro-voix-off.srt` ; `build-video.mjs` régénère tout (Chrome + ffmpeg). Captures réelles Syndic de la copropriété de démo « Les Flamboyants » (budget 2026 de 8 500 000 FCFA, appels 2026-T3), colonne copropriétaires masquée. Rien de commité.
**Reste à faire :** voix off à fournir puis à fusionner (ffmpeg `-i video -i voix -c:v copy -shortest`) ; le brief cite « Résidence Les Palmiers — Démo », lots A01/A02/B01 et 2 400 000 FCFA : cette donnée n'existe pas en base, non créée sans accord. Pas de capture du détail d'un appel (surligné dans la liste à la place) ni de site (aucune URL fournie).

## Affiche Syndic « Vos charges de copropriété sont-elles bien suivies ? » — 2026-11-16

**État :** `affiche-syndic-charges.png` (1080×1350) dans `docs/marketing/carrousel-signalement-maintenance/` (`generate-affiche-syndic.mjs`), avec captures réelles Budgets et Appels de charges (`src/sy-*.png`, montants floutés). Côté « avant » = illustration vectorielle (pas de photo de gestionnaire). Rien de commité.
**Piège :** `apps/web/src/pages/syndics/SyndicMonthlyTracking.tsx` a une erreur de syntaxe (accolade en trop ligne 79) : l'écran Suivi mensuel plante dans Vite ; non corrigé, hors périmètre.

## Infographie FB « Vos biens ou ceux de vos clients ? » — 2026-11-13

**État :** `infographie-biens-clients.png` (1080×1350) dans `docs/marketing/carrousel-signalement-maintenance/` (`generate-infographie.mjs` → HTML, rendu Chrome headless). Six vraies captures (`src/ig-*.png`), montants floutés, lignes nominatives rognées. Rien de commité.
**Reste à faire :** valider la palette. « Mandats » = écran Mandats de vente (aucun écran de mandat de gérance dédié trouvé) ; « Dépenses » = Saisie et validation.

## Carrousel FB « Signalement de maintenance » — 2026-11-12

**État :** 6 visuels 1080×1350 (`slide-1..6.png`) dans `docs/marketing/carrousel-signalement-maintenance/` (`generate.mjs` → HTML, `render.ps1` → PNG via Chrome headless). Ils intègrent de vraies captures de l'écran « Créer un ticket de maintenance » (`src/cap-*.png`, données de démo, formulaire jamais envoyé) et les logos officiels. Rien de commité.
**Reste à faire :** valider la palette et retirer la mention « Palette provisoire » ; la capture montre le bien démo FLB-A2 alors que le texte parle de DEMO-12 (texte imposé, non modifié). Pour refaire des captures : `apps/web` doit tourner sur le port 3000 (l'API n'autorise que cette origine ; `launch.json` pose 3002).
**Piège :** ce fichier contenait des marqueurs de conflit hérités d'un merge (résolus depuis).

## Reel FB07 « Retrouver la quittance » — 2026-11-10

**État :** vidéo motion design 30 s (1080×1920) rendue via VidIQ (6 clips + assemblage), non publiée ; SRT voix off dans `docs/marketing/FB07-quittance-voix-off.srt`. Rien de commité.
**Reste à faire :** générer la voix off depuis le SRT, l'ajouter avec la musique, ajouter le logo officiel, puis publier sur confirmation de l'utilisateur. Écrans réels du bail (zooms 130 %/150–160 %) non filmés : la vidéo est schématique.

## Branche `feat/syndic-encaissement` — 2026-11-02 (jeu de données de présentation)

**État :** commité (`f58ac5eb` code copro, `6cccf55a` seeds), poussé ; `docs/guide-utilisateur/` volontairement non commité (identifiants en clair dans ses scripts de capture). Dernier commit : `d9c8c8b6`. Base locale `immotopia`, agence « Test — Pack Agence · 6 mois ».
**Fait :** huit scripts `packages/api/prisma/seeds/seed-demo-presentation-*.ts` (entrées npm `db:seed:presentation-locative|annexes|edl|documents|vie-du-bail|paiements|proprietaires|divers`, à lancer dans cet ordre), tous relancés deux fois sans rien recréer. Matrice (214 sous-fonctionnalités : 89 vérifiées à l'écran, 52 remplies non ouvertes, 64 non couvertes avec raison), guide de démonstration et anomalies : `docs/recette/DONNEES_PRESENTATION_GESTION_LOCATIVE.md` (matrice régénérée par un script hors dépôt, entre les marqueurs `matrice:debut/fin`). Comptes portail ajoutés à `apps/web/src/dev/dev-accounts.ts` (groupe « Présentation — Gestion locative (portails) » : Odile Yéo, Henri Bakayoko, Armand Koffi, Mamadou Diabaté ; test `dev-accounts` vert).
**Corrections de données :** paiements du script locatif re-datés au jour du règlement (ils étaient tous au 2026-11-02) avec journal et comptes de tiers, et `paidAt` désormais passé à `createPayment` ; `finalizedAt` des états des lieux recalé au jour de la visite ; coordonnées de l'agence renseignées puis 163 documents locatifs régénérés (ils affichaient « — ») ; reversements de reprise au 30/04/2026 pour les 3 propriétaires ; virements internes vers la banque (Banque principale passait à découvert) ; campagne de facturation de novembre (échéances émises).
**Reste à faire :** prélèvement bancaire NON fait (`DIRECT_DEBIT_IBAN_KEY` vide dans le `.env` local ; l'utilisateur a choisi de laisser de côté ; script `seed-demo-presentation-prelevements.ts` à écrire, l'entrée npm existe déjà). Onglet Signatures des baux vide : LibreOffice absent (`DOCX_PDF_CONVERTER=disabled`) et `SIGNATURE_PROVIDER=disabled`. Commiter les scripts si on les garde. Anomalies applicatives listées dans le document de recette (non corrigées).
**Pièges :** `psp_transaction_id` unique dans toute la base. Relancer le calcul des pénalités ne touche pas une pénalité `is_manual_override`. Un re-recalage de `finalizedAt` invaliderait les demandes de signature d'états des lieux en attente. La campagne de facturation ne se relance pas (elle ne montrerait plus que des « déjà émises »). Kouadio Fofana (0021, bail suspendu) a un compte mais le portail lui est fermé. Ne jamais lancer `npm run db:seed`.
Autres pièges : les photos ne sont pas téléchargées : ce sont des copies de photos déjà dans `uploads/` (gitignoré), rangées par type de bien d'origine. `psp_transaction_id` est unique dans TOUTE la base : ne jamais le construire sur le numéro de bail (`BAIL-2026-00NN` existe dans d'autres agences). L'envoi d'e-mails est neutralisé (SMTP `127.0.0.1:1`) : les « Error sending email » du journal sont attendues. Ne jamais lancer `npm run db:seed` : il efface la base.

## fix/patrimoine-tenant-admin-permissions — 2026-11-06

**État :** prêt à livrer.
**Branche :** `fix/patrimoine-tenant-admin-permissions` (depuis `origin/main` `360591bd`).

**Fait :**

- Correction des erreurs 403 (« Impossible de charger ces données ») sur les écrans Patrimoine (`Valeur nette`, `Mes actifs`, `Projections`, `Entités détentrices`) pour le rôle `TENANT_ADMIN` (dirigeants d'agence, opérateur intégré, promoteur, packs Patrimoine Essentiel/Pro).
- `getMenuPermissionKeysForUser` renvoyait `null` pour `TENANT_ADMIN` (affichant toutes les entrées Patrimoine dans le menu) alors que `PATRIMOINE_PERSONAL_VIEW` et `PATRIMOINE_PERSONAL_EDIT` n'étaient accordées qu'au rôle `PERSONAL_SPACE_OWNER` (espaces `PARTICULIER`).
- Octroi de `PATRIMOINE_PERSONAL_VIEW` et `PATRIMOINE_PERSONAL_EDIT` à `TENANT_ADMIN` (ainsi qu'à `PERSONAL_SPACE_OWNER` et `PLATFORM_SUPER_ADMIN`) via la migration de données idempotente `20261106100000_patrimoine_personal_permissions_tenant_admin`, `personal-permissions.ts`, `patrimoine-personal-permissions-seed.ts` et `rbac-seed.ts`. Les autres collaborateurs (`TENANT_MANAGER`, `TENANT_AGENT`, `TENANT_ACCOUNTANT`, `TENANT_SITE_MANAGER`, `TENANT_STOREKEEPER`) restent sans accès (entrées masquées du menu et routes refusées en 403).
- Vérifications : 8 suites Jest ciblées (291 tests dont `routes-inventory.test.ts` et `patrimoine.personal-permission.routes.test.ts`), `typecheck` web, `check:architecture`, et `prisma migrate deploy` sur la base locale.

**Reste à faire :**

- Pousser la branche / fusionner dans `main` et déployer sur staging/prod (la migration `20261106100000_patrimoine_personal_permissions_tenant_admin` applique automatiquement les droits au déploiement via `prisma migrate deploy`).

**Pièges :**

- Ne jamais retirer `PATRIMOINE_PERSONAL_*` de `TENANT_ADMIN` tant que `getMenuPermissionKeysForUser` renvoie `null` pour `TENANT_ADMIN` et que les seeds 3 ans peuplent actifs, entités et scénarios pour les packs d'agence.

## Branche `orch/2026-11-03-recette-locatif` — 2026-11-06

**Réconciliation du 6 novembre :** intégration de main `360591bd` (#194 et #195). Unique conflit manuel dans le test SyndicChargeSchedules : préconditions du formulaire conservées et interaction user-event/attente de validation reprises de main. Branche maintenue en brouillon, aucune fusion de PR ni aucun déploiement autorisés dans cette reprise. Vérifications et SHA livrés consignés dans la réponse de reprise ; CI du nouveau head à contrôler.

Reprise des travaux Claude Code et de la recette locative, PR [#193](https://github.com/bkourouma/immotopia/pull/193), worktree `.claude/worktrees/recette-locatif`. Le checkout principal ancien et modifié par ailleurs est préservé.

**Autorisation utilisateur vérifiée dans le chat SYNDIC :** corriger la CI, fusionner #193 et déployer sur staging après validation. Aucune autorisation de production.

**Fait :** D31, maintenance 063–065, onze RT5, balance âgée et grand livre réconciliés, lookup minimal du comptable, signatures et portail Dépôt multibaux corrigés et retestés. Lots `7e38ae0f`, `12c477f3`, `189abda4`, puis intégration de main/#195 par `483df040`. Hooks respectés, aucune suppression de données ni seed destructeur.

La CI d’intégration [41992153460](https://github.com/bkourouma/immotopia/actions/runs/41992153460) a passé le build web, infra et les 339 tests d’isolation bloquants. Elle a révélé 9 échecs API et 15 web : attentes de contrats, mocks de droits, routeurs de tests et régressions de filtres/messages. Corrections et preuves ciblées : `docs/recette/gestion-locative/CI-INTEGRATION-2026-11-05.md`. Signatures 11/11 passe.

BUG028 est maintenant corrigé et passé : lookup des biens éligibles au propriétaire, sélection vidée au changement, option stricte tenant pour toutes les lectures intermédiaires, zéro nouvel avertissement au rejeu. Tests API 126/126 puis scope final 16/16 ; test web 10/10, Chrome et contrôle inter-agences passés. Relectures code/sécurité sans constat restant. Classeur 1 158 entrées et catalogue IA 787 routes, i18n à jour.

**Reste immédiat :** pousser le lot CI/relevés propriétaires, attendre les huit jobs de la CI du nouveau head, vérifier main et head juste avant fusion, puis déployer staging et contrôler version/santé. Les résultats définitifs de CI et déploiement sont dans la PR et les workflows associés.

**Recette manuelle :** 538 succès consignés, 62 échecs historiques, 29 blocages, 157 partiels, 66 non joués explicites et aucun sans verdict, sur 852 cas. Bus : 106 passés et 2 bloqués. Ne pas confondre succès historique, correction d’un défaut et réussite de toutes les variantes. Lire RESULTATS, COUVERTURE-A-FINALISER et les rapports COMPLEMENT/RETESTS. GL-10-020 reste partiel : double clic Générer/F5 non rejoué.

**Deux blocages du bus :** lecture des paramètres financiers contradictoire entre scénarios (BUG-2026-11-03-016, question métier envoyée à l’utilisateur, aucune réponse supposée) ; renouvellement en chevauchement contraire à H39 (BUG-2026-11-05-001). Ne pas changer ces règles sans décision. Quota signatures A à 20/20 ; contrôles J+1 et réconciliation des dates de baux à prévoir.

**Environnement :** web 3320, API 8820, SMTP 2525 ; DB `immotopia_recette_locatif`. Helpers et preuves locales dans `D:/APP/Immobillier/.orchestration/2026-11-03-recette-locatif`. Rechargement API parfois 40–80 s : vérifier santé avant recette. Plusieurs connexions d’un même compte invalident ses sessions. Réglages actifs restaurés à 10 %, TVA 18 % ; forfait inactif 1,5 conservé faute de remise à vide UI.

**Pièges :** un seul runner local Jest/Vitest à la fois ; ne pas arrêter les processus des autres chats. Trois bases d’isolation locales créées et conservées (`..._0635`, `_0640`, `_0645`), sans effet sur la recette. Ne pas commiter pendant une édition concurrente. Serveurs API/SMTP relancés depuis helpers permanents, anciens e-mails copiés sans suppression. Aucun token ni lien personnel dans Git.

**Dernier commit préalable :** `483df040` ; le commit de cette passation porte le lot complémentaire CI et BUG028. Vérifier le dernier SHA avec git log et la PR avant toute reprise.

## Référence intégrée — PR #195 (2026-11-05)

La PR #195 est fusionnée dans main à `cf6fead99cfbed743f4f85ee048d5f5368fae268`, arbre identique au head testé `0d4d6574`. Staging déployé avec succès par le chat SYNDIC : run [41987651574](https://github.com/bkourouma/immotopia/actions/runs/41987651574). Son architecture de recherche et de lectures comptables est conservée dans l'intégration locative. Contexte détaillé, limites et décisions : [HANDOFF-ux-recherche.md](HANDOFF-ux-recherche.md).

## État des lieux (pilote) — 2026-10-31

**État :** constat, puis mise en application des PR ouvertes (planning du 2026-10-31) : #175 et #191 fusionnées par l'utilisateur, staging puis production déployés sur `dd5b61c3` ; restent les actions de l'étape 5. Le classifieur du mode auto refuse `gh pr merge` à l'agent (« Merge Without Review ») : les fusions restent à l'utilisateur.
**Référence :** code de `main` = `dd5b61c3` (PR #175, 2026-10-31 15:37 UTC, CI verte), arbre identique à `4a4cf73d` validé par la CI de #175 ; puis `d364f061` (#191, documentation seule).

Déploiements (registre des déploiements GitHub, `/health` 200 sur les deux le 2026-10-31) :

- Staging à `dd5b61c3` depuis le 2026-10-31 (15:39–15:48 UTC, run 41215853111, lancé par le pilote à la demande de l'utilisateur) : contient #188, #190 et #175.
- Production à `dd5b61c3` depuis le 2026-10-31 (17:22–17:31 UTC, run 41224066880 lancé par le pilote sur ordre de l'utilisateur, approuvé par bkourouma). Avant : `e5c866cd` (2026-10-20), avec les migrations de #183 et #184 (`deploy.sh` les applique ; non vérifié sur les bases) ; `db:seed:catalog` (prix de l'extension Signatures) non confirmé.
- Les exécutions automatiques finissent toutes en `skipped` : `AUTO_DEPLOY_STAGING` n'est pas activé.

Non fusionné :

- PR ouverte : #191 (cette passation). #175 remise à jour avec `main` puis fusionnée le 2026-10-31 (squash `dd5b61c3`). #179 et #189 fermées sans fusion le 2026-10-31 (passations périmées ; points utiles de #189 repris dans la section menu-messagerie plus bas).
- Branches sans PR : `feat/syndic-encaissement` (portail copropriétaire : AG en cartes, vote en ligne, menu à plat ; 23 fichiers, 2026-10-15) ; `feat/abonnement-libre-service` (sauvegarde inachevée, jamais vérifiée, numéro 045 en collision) ; `feat/sms-lot-1` et `docs/spec-fournisseur-sms` (spec 020, en partie dépassées par `lib/sms` de la signature S7) ; `wip/port-oi-finance` (sans doute repris par #142) ; `test/recette-operateur-integre` (17 commits, 307 fichiers, ~100 conflits). `feat/mon-compte-abonnement` est bien fusionnée (#181, squash) malgré `--no-merged`.

Specs non entamées (aucun code sur `main`, vérifié par recherche) : 027 clôture d'exercice Syndic ; 028 crédits IA ; 035 vue Groupe, 036 multi-devises, 037 dossier bancaire et fiscal (numéros réservés, aucun dossier) ; démembrement (C6, plus de numéro) ; 042 P5 (portails, tâche quotidienne, prénotifications, rejets) et P6 ; routes de l'abonnement libre-service ; liste serveur des conversations ImmoCopilot. Partielles : 042 prélèvement (P0–P4 faits), 047 (T069 validation comptable des 5521x, recette), 031 sans SMS. Dossier `specs/main` = gabarit vide ; doublons de numéros 023 et 042.

Livré mais pas en service (actions du propriétaire) : visio d'AG (`LIVEKIT_*` absents), Yousign (staging en `internal`), SMS Orange (nom d'expéditeur à faire approuver), PaySecureHub en mode réel (prod en `SIMULATOR` pour les abonnements), WhatsApp Meta, ImmoCopilot en prod (`ops:set-ai-provider` et clé), lecture IA des preuves de paiement (clé Gemini), `TENANT_GUARD_MODE=warn`.

Anomalies du bus `.agent-bus/bugs` (local, 243 fiches) : 128 passées, 61 nouvelles, 44 prêtes au retest, 6 en correction, 3 bloquées. Presque toutes les ouvertes datent du 27/09 au 01/10 (recette des packs) et une partie est corrigée sans retest (contrôle de solde de trésorerie, catalogues anglais) : à trier par une recette de reprise avant de s'y fier.

Suite du planning :

1. Fait : #175 fusionnée ; #191 à fusionner par l'utilisateur dès sa CI verte.
2. Fait : staging déployé sur `dd5b61c3`.
3. Staging vérifié sans compte le 2026-10-31 : `/health` 200 ; registre `staging` = `dd5b61c3` en succès ; nouveau bundle (`index-F0c6CJah.js`) dont le morceau `AcceptInvitePage` contient « Cette invitation est destinée à », « Se déconnecter et continuer » et `INVITATION_FOR_ANOTHER_ACCOUNT` ; slug inconnu → 404 « Agence introuvable. » ; jeton d'invitation invalide → 400 de validation. Test d'invitation avec deux comptes fait par l'utilisateur sur le staging le 2026-10-31 (réussi selon lui). Non vérifiés : journal des notifications avec un motif lisible (plus « Error EAUTH ») ; slug d'une agence désactivée → même 404.
4. Fait : production déployée sur `dd5b61c3` (SHA passé explicitement au workflow ; sauvegarde et étiquettes `avant-*` faites par le workflow). Vérifiée sans compte le 2026-10-31 : registre `production` = `dd5b61c3` en succès, `/health` 200, morceau `AcceptInvitePage` avec les trois textes de #175, slug inconnu → 404, jeton invalide → 400. Test d'invitation avec deux comptes non refait en production.
5. À faire par l'utilisateur (accès SSH) : `infra/scripts/set-ai-key.sh prod openrouter` pour ImmoCopilot ; prix de l'extension Signatures (5 000) par `db:seed:catalog` seulement si aucun prix n'a été ajusté à la main en production, sinon `PATCH /api/admin/catalog/EXT_SIGNATURES_SUPPLEMENTAIRES`.

Retour arrière : sans migration dans l'écart, remettre les images `avant-*` (procédure manuelle de DEPLOIEMENT.md).

Pièges :

- Tests web instables en CI, sans lien avec les diffs : `tenant-detail-invoices.test.tsx` (« lecture seule manuelle sur une facture de dépassement en retard ») `MeetingLiveConsole.test.tsx` (« le texte est conservé si l'envoi échoue », 2026-10-31) et `SyndicChargeSchedules.test.tsx` (« un budget n'affiche pas le sélecteur et envoie SHARES », 2026-10-31, sur #191 qui ne touche que la documentation) : relancer le seul job en échec (`gh run rerun <id> --failed`) une fois l'exécution terminée.
- Le checkout principal est encore sur `feat/signature-s5-s7` (déjà fusionnée), 372 commits derrière `main`, avec des modifications locales (`.claude/launch.json`, `packages/api/package.json`) : lire l'état depuis `origin/main` (`git show`, `git grep`) ou depuis un worktree à jour, jamais depuis cet arbre.
- Disque D: à 97 % (15 Go libres) ; une quinzaine de worktrees périmés sous `.claude/worktrees/` et `D:\APP\Immobillier-worktrees\` (retirer les jonctions avec `rmdir` avant tout `git worktree remove`).

## Branche `fix/oracles-et-finitions` — 2026-10-20

**État :** PR vers `main` (fusion par l'utilisateur). Oracles d'existence d'agence restants après la PR #185 et deux finitions de la recette des notifications.
**Fait :** `GET /tenants/slug/:slug` ne renvoie qu'une agence `isActive` + `ACTIVE` (même 404 sinon, contrôleur en `asyncHandler`) ; `property-ownership-middleware.ts` supprimé (aucun importeur) ; `POST /:tenantId/register` déjà retiré, verrouillé par `routes-inventory` ; `DELETE /:tenantId/unregister` déjà neutre (`NotFoundError`), couvert par `tenant-existence-oracles.test.ts`. Journal des notifications : motif traduit à la lecture (`lib/notifications/readable-failure.ts`, lignes anciennes comprises ; « Error EAUTH » → « Le serveur de messagerie a refusé l'e-mail. ») — BUG-2026-10-20-001 ; cloche : plus de motif répété sous « Un envoi a échoué ». Audit security-auditor : 0 critique/important.
**Reste à faire :** retester BUG-2026-10-20-001 sur la démo ; `routes-inventory` non exécuté localement (le `node_modules` du checkout principal n'a ni `livekit-server-sdk` ni `@aws-sdk/client-s3`) : la CI le joue.
**Pièges :** le motif inconnu reste affiché tel quel dans le journal admin (comme avant). Le `node_modules` partagé du checkout principal est en retard sur `main` (erreurs tsc livekit/Prisma qui ne viennent pas du diff).

## Branche `chore/script-fournisseur-ia` — 2026-10-20

**État :** PR vers `main` (fusion par l'utilisateur). Script `npm run ops:set-ai-provider` (paquet api) qui écrit la ligne `platform_ai_settings` quand ImmoCopilot est indisponible en production.
**Fait :** `packages/api/scripts/set-ai-provider.ts` (openrouter/anthropic/disabled, `--dry-run`, refuse `fake`, vérifie seulement la présence des clés). Testé en dry-run.
**Reste à faire :** l'exécuter sur la production (clé `OPENROUTER_API_KEY` ou `ANTHROPIC_API_KEY` à poser dans l'environnement du serveur au préalable). Pas d'événement d'audit écrit par le script.

## Branche `orch/2026-10-19-audit-correctifs` — 2026-10-20

**État :** prêt à relire — PR vers `main` (fusion par l'utilisateur). Correctifs de l'audit vérifié `docs/audits/AUDIT_2026-10-19_VERIFICATION_ET_PLAN.md` (lots 1 à 5), orchestration chef-orchestre : lots S, A, B, C, E1, F, G, T, P, R, Z1, Z2, chacun relu par un vérificateur ; audit de sécurité du diff (0 critique ; 2 élevées préexistantes dans `resetMemberPassword`, 1 moyenne et 3 faibles, toutes corrigées au lot R).
**Dernier commit :** voir `git log` (fusion du lot Z2, puis cette passation).

**Fait :** migration `20261019130000_audit_integrite_schema` (Restrict sur les relations financières, index unique partiel des mandats actifs, 26 index de FK, `SalaryPayment.treasuryAccountId`, `RentalPenalty.calculatedAmount`, consentements CRM à false, table `job_locks`), jamais appliquée sur une base ; CI : typecheck/lint bloquants, job `test-isolation` non bloquant ; isolation des agences et authentification (fiche d'agence, entitlements, prestataires réservés aux collaborateurs, `/public-profile`, `/register` supprimé, reset de mot de passe, Google OAuth, newsletter/WhatsApp sous permission, `/api/signatures`, portails, `/auth/me` avec permissions) ; finance (déclaration atomique, reversement FOR UPDATE, statut du bien dans la transaction du bail, paiement de lot idempotent, gardes de suppression) ; erreurs 400/404 au lieu de 500, verrou des jobs, env Twilio/Wasender, Yousign avancé par défaut, garde tenant par valeur ; métier (qualité terrain, patrimoine, XOF, dashboard syndic, balance âgée, newsletter dynamique, PDF de mandat, extension signatures vendable à 5 000) ; police arabe du PDF scellé ; front (t() figés → `i18n/localized.ts`, AccessDenied sur 403 via `errorCause`, permissions dans AuthContext/ProtectedRoute) ; traductions, catalogue IA, classeur (1124 lignes).
**Décisions métier (utilisateur, 2026-10-19) :** auto-inscription client fermée ; consentements CRM « non » par défaut ; Yousign `advanced_electronic_signature` par défaut ; permission de communication en lecture suffit pour envoyer ; retrait d'un client bloqué par tout lien ; extension signatures 5 000 XOF/mois.

**Reste à faire :** appliquer la migration (staging puis prod) et relancer `npm run db:seed:catalog` pour le prix de l'extension ; `npm run test:isolation` et `signature.db.test.ts` jamais lancés (pas de base dédiée) ; aucune recette navigateur (calendrier CRM avec le proxy de libellés, changement de langue, AccessDenied, balance âgée, PDF arabe dans Docker) ; Yousign avancé : `yousign.ts` envoie toujours `otp_email` (à vérifier avant production) ; rôles personnalisés sans `COMMUNICATION_VIEW` perdent la newsletter ; rec040-01 partiel (boutons d'écriture en lecture seule, export CSV du journal d'audit) ; hors périmètre : renommage des migrations aux horodatages dupliqués (documenté dans DATA_MODELS.md, volontairement non fait), découpage de `lib/syndics/queries.ts` et `Stock.tsx`, production en `enforce`, `router.param` UUID sur `:syndicId`, `parseDateParam`.

**Pièges :** les dossiers `D:\APP\Immobillier-worktrees\audit-lot-{S,T,C}` restent sur disque (fichiers verrouillés, désenregistrés de git) : vérifier qu'ils ne contiennent aucune jonction avant de les supprimer. Le checkout principal est sur `feat/signature-s5-s7`, loin derrière `main` : les copies du chantier utilisaient les `node_modules` de `audit-integ` (npm ci). Budget d'entrée web : 228 974 o pour 229 376 o (marge ≈ 400 o). `ai.write-plan.test.ts` échoue sous Windows (préexistant).

## Menu, répartition des charges, notifications et messagerie — fusionnés (2026-10-20)

**État :** PR #183 et #185 fusionnées dans `main` et déployées en staging et production le 2026-10-20 (`e5c866cd`) ; #188 (finitions) : voir l'état des lieux ci-dessus.

- Migrations livrées avec ce déploiement (appliquées par `deploy.sh`, non vérifié sur les bases) : `20261019140000_syndic_mode_repartition_appels`, `20261019180000_notifications_messagerie` (permission `TENANT_NOTIFICATIONS_ADMIN` accordée à TENANT_ADMIN et TENANT_MANAGER), `20261019190000_syndic_programmation_montant_bareme`, `20261020090000_syndic_programmation_lots_annexes` (programmations existantes mises à `include_annex_lots = false`, calcul historique conservé).
- Recette faite sur la démo : menu, barème et trois modes de répartition, lots annexes, notifications persistantes, messagerie, isolation entre agences. Non testé : refus du journal pour un utilisateur sans permission (comptes de recette tous administrateurs) ; baisse de la cloche à l'ouverture d'une conversation (notifications déjà lues).
- À valider par le fondateur : montants en clair dans le journal des e-mails d'appel de charges ; `amount` devient un total à répartir quand l'appel vise plusieurs lots ; relecture des traductions arabes (« barème »).
- Limiteurs de messagerie en mémoire (par instance d'API).

Pièges :

- Démo laissée sur `72066cee` (`AI_PROVIDER=fake` passé au lancement), comptes jetables `recette.mm.*@immotopia.test` et données de recette dans `immotopia_demo`.
- Dossier résiduel `D:\APP\Immobillier-worktrees\menu-ci` (retiré de git, non vide) : à effacer à la main après avoir vérifié qu'il ne contient aucune jonction.

## Branche `feat/mon-compte-abonnement` — 2026-10-19

**État :** prêt à relire — PR ouverte (base `main`), à fusionner par l'utilisateur
**Dernier commit :** `de8b80cc` fix(web): libellés de l'abonnement relus à chaque rendu (+ ce commit de passation)
**Worktree :** `.claude/worktrees/mon-compte`, `node_modules` PROPRE (`npm ci`, pas de jonction : le checkout principal est sur `feat/signature-s5-s7`, schéma et dépendances différents de `main`).

Fait :

- API : `GET /api/tenants/:tenantId/subscription/extension-offers` (TENANT_SETTINGS_VIEW), extensions du catalogue en base ouvertes par les packs (non vendables incluses, `isSellable:false`) ; `createExtensionRequest` refuse un code non extension (404) ou non ouvert par les packs (400). Lien de l'e-mail de facture vers `/settings/facturation`.
- Web : groupe de menu « Mon compte » (clés `mon-compte*`, PAS `compte` : déjà prise par le portail propriétaire et `MENU_REQUIREMENTS` est indexé par clé), pages Abonnement et Facturation (`TenantBillingSettings`), carte « Voir mon abonnement » retirée des Paramètres de l'agence, consommation limitée aux capacités utiles, « Facturation » dans l'espace personnel.
- Retour de paiement : la passerelle revient toujours sur `/settings/abonnement?paiement=` ; une agence est redirigée vers Facturation avec la requête ; un espace personnel reste sur Abonnement, qui garde pour lui la section factures (suivi du statut comme avant).
- Classeur des fonctionnalités : 1 ligne (extension-offers), menus revus ; `wiki:export` et `wiki:check` verts (1122 lignes).
- Vérifié : typecheck, lint (0 erreur), check:architecture, 29 fichiers de test web (301 tests) + 45 fichiers voisins par l'agent, 3 suites API (50 tests), budget du chunk d'entrée (228 708 / 229 376 o). Audit de sécurité : 0 critique, 0 élevé, 3 mineurs non corrigés (404/400 distinguables, description d'une offre non vendable exposée, `particulier-facturation` sans exigence de menu comme `particulier-abonnement`).

Reste à faire :

- Recette navigateur JOUÉE le 2026-10-19 sur une instance à part (API 8820, web 3320, worktree mon-compte, base de démo dédiée ; la démo 3300/8800 était prise par la session `orch/2026-10-19-menu-messagerie`). Les 12 agences de test par pack ont été créées dans `immotopia_demo` (`seed-pack-test-tenants.ts`, sans historique) ; une demande d'extension « Recette Mon compte » y reste. Scénarios OK : menu, pages, offres par pack (Agence, Promoteur, Patrimoine Essentiel), envoi 201, redirection `?paiement=`, comptable sans menu, RTL. Corrigé après recette (`de8b80cc`) : libellés figés dans la langue du chargement.
- Points ouverts de la recette CORRIGÉS le 2026-10-20 et revérifiés dans le navigateur (instance à part 8820/3320) : « Accès réservé » sur Abonnement et Facturation sans TENANT_SETTINGS_VIEW (`useMenuEntryAccess`, même source que la navigation ; permissions `null` pour un administrateur d'agence = accès), « Paiement introuvable » sur un code inconnu (suivi arrêté sur 4xx définitive), offres traduites côté API, libellés de packs (`components/subscription/pack-labels.ts`), carte du palier personnel montée seulement pour un espace personnel (plus de 403 `patrimoine/usage`), colonnes Offre et Quantité dans « Mes demandes », redirection vers Facturation même si les droits ne se lisent pas. Traductions arabes à relire par un locuteur.
- Les copies `packages/api/.env` et `apps/web/.env` du worktree mon-compte (faites avec l'accord de l'utilisateur pour la recette) n'ont pas pu être supprimées (règle de refus sur `rm .env`) : à retirer à la main, ou avec le worktree.
- CI : « Web — tests (lot 2/4) » a échoué sur `ProvidersDocumentsFinancesPages.test.tsx` (création de prestataire Syndic), test instable déjà en échec sur la PR #175 et vert en local ; sans lien avec ce diff. Correctif proposé en tâche séparée (branche `fix/test-prestataire-syndic-instable`). Correction automatique de la CI activée sur la PR #181.
- Le classeur `.xlsx` est binaire : si `main` bouge avant la fusion, refaire la ligne ajoutée sur la version de `main` puis `wiki:export`.

## Recette Syndic du 18/10 — fusionnée, déployée staging et production (2026-10-19)

**État :** correctifs de la recette Syndic du 18/10 fusionnés dans le tronc (PR #172, commit `0d918d30`) et déployés sur le staging le 2026-10-18 vers 23 h (workflow « Déploiement », run 39174199627, vérifié : `/health` OK et textes des correctifs présents dans les fichiers servis). **Production déployée le 2026-10-19 vers 6 h 25** (workflow « Déploiement », environnement prod, run 39208722562, commit `0d918d30`) : sauvegarde de la base et étiquettes `avant-*` faites par le workflow, migrations appliquées, `/health` OK et nouveaux écrans servis. Premier déploiement de la production par la CI : clé SSH dédiée `github-actions-immotopia-prod` posée le 2026-10-19 dans `authorized_keys` (préfixe `command=…ci-deploy.sh prod,restrict`), secrets `DEPLOY_SSH_KEY` et `DEPLOY_SSH_KNOWN_HOSTS` dans l'environnement GitHub `production` (approbation requise). Journal serveur : `~/ci-deploy-logs/20261019-061637-prod-0d918d30-3469452.log`.
**Dernier commit :** `0d918d30`. Branche `orch/2026-10-18-recette-syndic` gardée sur le dépôt distant.

**Fait :** portail copropriétaire (historique masqué seulement après un ancien propriétaire, `lib/syndics/lot-owner-history.ts`) ; revente/indivision demandée à la création d'un profil (409 `OPEN_OWNERS`, `previousOwnersHandling` CLOSE/KEEP) ; doublon de profil refusé ; ajustement débit qui consomme l'avance ; validation d'une déclaration sur tout appel ouvert ; déclarations de l'ancien propriétaire invisibles ; budget à plusieurs postes ; signature/cachet sur l'avis d'appel PDF/Word (marqueurs DOCX `SIGNATURE_EMETTEUR`, `CACHET_EMETTEUR`, modèles régénérés) ; documents d'AG toujours en français (`runInFrench`) ; lot absent hors de tous les décomptes ; procuration reprise à l'émargement ; FCFA au portail ; traductions en/ar (43 valeurs arabes retirées des catalogues anglais) ; wiki (33 lignes) et README du wiki rétabli (vidé par `d3f2fd44`).
**Décisions métier validées :** H1 à H5 (voir la PR).

**Reste à faire :** recette navigateur sur le staging après déploiement (rejouer le scénario Syndic) ; tests d'API à base dédiée et `npm run test:isolation` non lancés ; ouvrir les Word régénérés dans Word ; décisions ouvertes : relevé du portail sans signature/cachet, « Total réalisé » du budget, profil désactivé compté comme ancien propriétaire.

**Pièges :** la machine sature en mémoire quand plusieurs agents lancent leurs tests en parallèle (0,6 Go libres observés, sessions coupées) : une vérification à la fois, `jest --runInBand`, `vitest --maxWorkers=2`. Le checkout principal (`feat/signature-s5-s7`) a un schéma Prisma différent de `main` : les worktrees de ce chantier utilisaient les `node_modules` de `.claude/worktrees/qa-syndic-base` (npm ci sur `main`). Retirer les jonctions `node_modules` (`rmdir`) AVANT `git worktree remove`. `ai.write-plan.test.ts` échoue sous Windows (fichiers CRLF, `'\n}\n'` cherché), hors de ce diff.

## Branche `chore/script-exploitation-syndic` — 2026-10-19

**État :** prêt à relire (PR #180 vers `main`). Exécuté en production le 2026-10-19 par l'utilisateur : diagnostic `-Tout`, puis `-CleIban -Pool -Appliquer` (clé IBAN écrite, `connection_limit=20`, `pool_timeout=20`, API recréée, `/health` 200).

**Fait :** `infra/scripts/exploitation-syndic.ps1` (Windows, agit par ssh ; diagnostic seul sans `-Appliquer`) pour les points d'exploitation de la recette QA2 : `-CleIban` (génère `DIRECT_DEBIT_IBAN_KEY` si absente, jamais de remplacement), `-Simulateur` (`PAYMENT_GATEWAY_SIMULATOR`, double confirmation en prod, `-Desactiver`), `-Mail` (diagnostic SMTP, test TLS + `verify()`, `-EmailTest`, application via `set-email-smtp.sh` en `ssh -t`), `-Pool` (`connection_limit`/`pool_timeout` dans `DATABASE_URL`, défaut 20/20), `-Proxy` (diagnostic nginx et 503, aucune modification : aucun `limit_req` dans le dépôt), `-Tout`. Section « Script d'exploitation Windows » dans DEPLOIEMENT.md.

**Reste à faire :** diagnostic de contrôle fait (clé IBAN et pool en OK) et sauvegardes `*.avant-*` supprimées du serveur ; vérifier la création d'un mandat de prélèvement dans l'application (M3) ; e-mail OK (rejets = adresses fictives) ; 0 réponse 503 sur 24 h côté serveur (relancer `-Proxy` le jour d'une nouvelle recette) ; simulateur laissé inactif en prod (à activer plutôt sur le staging) ; `PLATFORM_PAYSECUREHUB_MODE=SIMULATOR` en prod (paiements d'abonnement simulés). Supprimer ensuite sur le serveur les sauvegardes `*.avant-*` (secrets en clair). Si le simulateur est activé en prod, `deploy.sh prod` refuse de déployer tant qu'il n'est pas remis à 0.

**Pièges :** l'API répond elle-même 503 au-delà de 2 conversions DOCX→PDF simultanées (`packages/api/src/lib/pdf-convert/index.ts:34`) ; le diagnostic `-Proxy` recoupe les URL en 503. Le redémarrage de l'API passe par `docker compose up -d --no-deps --force-recreate api` (pas `deploy.sh --no-build`, qui refuse le simulateur en prod).

## Branche `orch/2026-10-19-qa2-syndic` — 2026-10-19

**État :** prêt à relire — PR vers `main` (fusion par l'utilisateur). Correctifs de la recette QA2 du module Syndic (`QA2-Rapport-Recette-Syndic-ImmoTopia.xlsx`, 19/10/2026 : 1 critique, 9 majeures, 11 mineures).
**Dernier commit :** voir `git log` (correctif du test des quotas, puis cette passation).

**Fait :** orchestration chef-orchestre (lots 0 à 6, F, S ; chaque lot relu par un vérificateur, audit de sécurité sur l'ensemble : 0 critique, 0 élevé, 0 moyen, 4 faibles corrigés). Migration additive `20261019120000_syndic_recette_qa2` (`SyndicateDocument.visibleToCoOwners` avec rattrapage Règlement/PV, `Syndicate.totalGeneralShares`, `PaymentReminder.failureCode/failureMessage`), jamais appliquée sur une vraie base. C1 réalisé du budget (factures + coûts d'incident rattachés), M1/M9/m2 AG (idempotence, suppression de résolution, convocations à la demande, pouvoirs en séance), M2 polling 5 s sans rejeu, M5, M6 visibilité par document, M7 aide R-/Q-, M8 causes d'échec d'envoi, m1 relances groupées avec aperçu, m3–m11, A3c, A4a/c/d, A6a plan SYSCOHADA, A6c, B8 périodes localisées. 3 routes nouvelles (aperçu des relances, plan SYSCOHADA, PATCH document) + DELETE résolution ; catalogue IA régénéré ; classeur 1121 lignes ; ~130 clés traduites en/ar.
**Décisions métier validées (19/10) :** réalisé = factures + imputations d'incident rattachées non facturées ; visibilité case par document ; plus d'envoi automatique des convocations ; relances groupées : aperçu, exclusion des plans actifs, 7 jours entre niveaux. **À valider :** H5 (pas de reçu R- pour un paiement qui solde exactement : règle gardée), H6 (échéance décalée à émission + délai quand l'appel part en retard), H7 (total de référence des tantièmes facultatif, avertissement non bloquant).

**Reste à faire :** recette navigateur (impossible ici : `packages/api/.env.demo` absent, `demo:sync` refuse de tourner) ; `npm run test:isolation` non lancé ; appliquer la migration au déploiement ; relire l'arabe des nouvelles clés ; exploitation hors code de la recette : `DIRECT_DEBIT_IBAN_KEY` absente sur clients.immotopia.cloud (M3), simulateur de paiement absent (M4, normal en production), serveur mail qui rejette les adresses fictives, latences/503 (M2 : vérifier le pool Prisma et le proxy). Non traités : infobulle d'indisponibilité sur le bouton « Déclarer » (l'alerte est dans la modale), réactivation de lot qui oblige à ressaisir les tantièmes, mentions « PR n°71/72 non fusionnée » dans le classeur, `public-meeting-live-service.ts` sans `noRetry`.

**Pièges :** les branches de lot ne peuvent pas s'appeler `orch/…-qa2-syndic/lot-N` à côté de `orch/…-qa2-syndic` (conflit de réf git) : `…-lot-N`. Un chef de lot qui lance ses exécutants en arrière-plan doit rendre la main avant eux et leurs rapports remontent au superviseur : les lancer au premier plan. `git worktree remove --force` est refusé par le hook (motif `--force`). Mesure d'entrée web : 228 628 o pour 229 376 o (marge 748 o). `jest syndic` capte 622 suites et prend ~35 min ; `ai.write-plan.test.ts` échoue sous Windows (préexistant).

## Production — référentiels posés le 2026-10-19

**État :** fait — PR #176 fusionnée (`99de2298`), déployée en prod par `deploy.sh prod` (fumée 200).

Fait :

- Sauvegardes avant intervention : `db-2026-10-19-0720.sql.gz` et dump ciblé `referentiels-avant-2026-10-19-0720.sql.gz` (countries, regions, communes, document_templates) dans `/home/deployer/backups/immotopia-prod`.
- `bootstrap.sh prod` : géographie posée (1 pays, 33 régions, 164 communes) ; rejeu du seed : 0 inséré, 198 ignorés.
- `docker exec immotopia-prod-api node dist/scripts/seed-default-document-templates.js` : 4 modèles globaux créés (fichiers sous `/data/uploads/modeles_documents/default/`) ; rejeu : 4 ignorés.
- `GET /api/geographic/search?q=Cocody` en prod renvoie Cocody.

Reste à faire :

- Création réelle d'un contact et génération d'un bail dans l'écran de prod : non faites (aucune donnée créée chez le client).
- Base locale jetable `immotopia_geo_scratch` laissée sur le Postgres de dev.

Pièges :

- Lancer un seed à la main dans l'image `migrate` exige `infra/environments/prod.conf` chargé (`STACK_NAME`, `PG_PORT`…) et `IMMOTOPIA_ENV_FILE`.

## Branche `chore/skill-chef-orchestre` — 2026-10-18

**État :** PR [#171](https://github.com/bkourouma/immotopia/pull/171) ouverte vers `main`, à fusionner par l'utilisateur.
**Worktree :** `.claude/worktrees/skill-chef-orchestre` (jonction `node_modules` posée : la retirer avec `rmdir` AVANT `git worktree remove`).

**Fait :** skill `chef-orchestre` (`.claude/skills/chef-orchestre/SKILL.md`) et agents `chef-de-lot`, `executant`, `executant-rapide`, `expert`, `verificateur` (`.claude/agents/`) installés tels quels depuis l'archive.

**Reste à faire :** relancer Claude Code après fusion pour charger le skill. Adapter le skill au dépôt si on l'utilise ici : il copie les `.env` dans ses worktrees (interdit sans accord), crée ses worktrees dans `../immotopia-worktrees/` sans jonction `node_modules`, et fait `git worktree remove` (incident des jonctions).

## Branche `feat/syndic-paiement-declare` — 2026-10-18

**État :** PR1 et PR2 (spec 047) écrites, non commitées par l'agent ; L8 (pré-remplissage IA, T059 à T066) non commencé.
**Dernier commit :** `66dddfea` (L1, L2, L6, L7) ; le reste est dans l'arbre de travail.

**Fait :** API agence (routes 1.1 à 1.11, `syndic-declared-payment-routes.ts`), API portail (2.1, 2.4, 2.5, 2.6, `coowner-portal-routes.ts`), `portal.ts`, limiteurs `syndicDeclaredWriteRateLimiter` et `coOwnerDeclarationCreateLimiter`, capture reçue par `middleware/declared-proof-upload.ts` (5 Mo, type réel contrôlé par le moteur), `sendPrivateFile` gagne `{ inline }`. `pendingDeclaration` et `onlinePayable` sur `/appels`, 409 `CHARGE_CALL_DECLARATION_PENDING` au démarrage du paiement en ligne, relances groupées suspendues (D7), relance manuelle qui renvoie `pendingDeclaration`. Notifications (quatre clés e-mail, trois WhatsApp), tâche `syndic-declared-payment-job` (récapitulatif horaire, alerte 8 h Africa/Abidjan, purge) inscrite dans `index.ts`. Traductions en/ar ajoutées à la main (web : `common.json`, `syndic.json` ; API : `en.json`, `ar.json`). Classeur : 22 lignes, onglet renommé « Paiements » dans les menus des anciennes lignes, README à 1068 lignes (`A1:O1069`).

**Compléments (2026-10-18, après relecture) :** reversement depuis un sous-compte 5521x (R23, T071), compteurs de déclarations (onglet, tableau de bord, lot), job idempotent (verrou + `NotificationMarker`), ApproveModal sans liste d'appels figée, avance possible sans appel, libellé du sous-compte et langue des notifications, audit masqué du changement de numéro + alerte aux autres gestionnaires, passerelle IA (numeros-reception et preuve sensibles), plafond du montant retenu (total ≤ déclaré, R18 autorise la répartition entre lots), lecture de la capture limitée et auditée, CSP sur les fichiers inline. Piège : ne jamais lancer `prettier --write` sur un dossier entier (réécrit les fins de ligne de centaines de fichiers).

**Reste à faire :** T031 et T058 (isolation `npm run test:isolation` non lancée : pas de `DATABASE_URL_TEST`), recette navigateur sur la démo, relecture `code-reviewer` + `security-auditor`, validation comptable des comptes 5521x (T069), L8, catalogue IA à régénérer (`npm run ai:catalog` dans `packages/api`) si le test `ai.catalog` échoue.

**Pièges :** le message de validation ne joint pas les PDF : ils partent déjà par `scheduleChargeDocumentDelivery` (évite un doublon). Les `notifyDeclaration*` ne font rien sous Jest (`isTest`). La fenêtre horaire du récapitulatif est l'heure pleine précédente : une heure sans serveur n'est pas rattrapée. Fichiers à fins de ligne mixtes (CRLF/LF) : normaliser avant un remplacement multi-lignes. Les fixtures `syndics.online-payment-fixtures.ts` et deux tests du portail simulent maintenant `syndicPaymentDeclaration`.

## Branche `feat/prelevement-signature-mandat` — 2026-10-18

**État :** signature électronique du mandat de prélèvement (spec 042 §10) branchée côté copropriété et vérifiée côté API, empilée sur P4 (64456315). Rien n'est commité par l'agent : le pilote commite.
**Worktree :** `.claude/worktrees/prelevement-p2`.

Fait :

- Écran : `MandateSignatureSection` (type `SYNDIC_DIRECT_DEBIT_MANDATE`) dans l'onglet Prélèvements de Syndic. Un bouton « Signature électronique » (actions d'un mandat en brouillon, `SyndicMandateActions`) déplie la section sous la ligne du mandat (`SyndicMandatesCard`, ligne extensible). Bouton et section réservés à `SYNDIC_DIRECT_DEBIT_MANAGE` (`useSyndicDirectDebitRights`).
- API, §9.3 vérifié : l'activation sans `signedAt` d'un mandat déjà daté, et l'annulation des demandes ouvertes à la révocation et au dépôt d'un scan, sont dans les fonctions communes `lib/direct-debit/mandates.ts` (paramètre de périmètre) : les deux périmètres en bénéficient, rien à ajouter dans `syndic/mandates.ts`.
- Défaut corrigé : `signature-pdf-data.ts` présentait le numéro de lot comme un « Bail » et le syndicat comme un « Bien loué » dans le PDF envoyé en signature. Il renseigne maintenant `syndicateName` et `lotNumber` (lignes « Copropriété » et « Lot », mention des appels de charges) ; l'empreinte HMAC (`signature-snapshot.ts`) les inclut, ce qui change l'empreinte des demandes en cours (aucune en production : branche non fusionnée).
- Tests : jest `direct-debit.signature-source` (rendu du PDF de copropriété et du PDF locatif, empreinte sensible au lot et au syndicat), `direct-debit.syndic-mandates` (parcours signé puis activé avec date préremplie) ; vitest `syndics/syndic-direct-debit-signature` (5 tests).
- Traductions en/ar de « Signature électronique » dans `syndic.json` ; classeur : 5 lignes ajoutées + 1 ligne locative modifiée (1086 lignes, `A1:O1087`).

Correctifs de l'audit de sécurité (commit b1571a3f) :

- SIG-S5 : la lecture du `signed.pdf` par la route du scan signé (locatif et copropriété) est auditée avant l'envoi (`auditSignatureFileServed`, lecteur transmis par les contrôleurs).
- Jeton de consultation : effacé à la signature, au refus et à l'annulation ; exigé aussi pour refuser (le web l'envoie, le lien « Refuser de signer » n'apparaît qu'après le code) ; `sourceGateOf` fermé par défaut pour les deux types de mandat.
- Yousign : l'hôte du lien de signature doit être celui de l'API configurée ou `*.yousign.app` (`isYousignHost`).
- Un scan papier qui remplace un scan électronique remet `signatureRequestId` et `signedAt` à zéro ; l'annulation supprime `source.pdf` des deux types ; `onSealed` recalcule l'empreinte dans la transaction (`tx`).
- Empreinte : syndicat et lot en fin de tableau canonique, seulement en copropriété (l'empreinte locative garde sa forme initiale). Rotation de `DIRECT_DEBIT_IBAN_KEY` : voir SECURITY.md et DEPLOIEMENT.md.
- Destinataire e-mail différent du débiteur : permis, tracé dans l'audit (`signerOverride`, adresse masquée). CORS lit `FRONTEND_URL` par `config/env`.

Reste à faire :

- Recette navigateur du parcours complet (envoi, code, signature, activation) en copropriété ; Yousign non essayé pour ce type.
- `npm run test:isolation` non lancé.

Pièges :

- La cible de signature est `DIRECT_DEBIT_MANDATE` pour les deux types ; seul `kind` distingue le périmètre.

## Branche `feat/prelevement-p4-copropriete` — 2026-10-18

**État :** lot P4 terminé côté code et documentation, à relire (PR empilée sur P3 = #166). Rien n'est commité par l'agent : le pilote commite.
**Worktree :** `.claude/worktrees/agent-a8c45bf28b7afdbdf`.

Fait (spec 042 P4, contrat `specs/042-prelevement-bancaire/data-model.md` §9) :

- Typage de la fusion P3 dans P4 : le service de retour (`lib/direct-debit/returns/`) fonctionne pour `RENTAL_LEASE` et `SYNDIC_LOT` (filtre du syndicat sur remises et imports, ligne de l'encaisseur complète, `chargePaymentId` écrit au règlement, avis de rejet `SYNDIC_DIRECT_DEBIT_REJECTED`, nom du contact débiteur dans l'aperçu, `scope` dans l'historique des imports).
- Écrans : détail complet d'une remise de copropriété et import d'un retour banque (aperçu, application, historique) ; le détail locatif a été extrait dans `components/rental/direct-debit/RemittanceDetailView.tsx` (commun aux deux périmètres, `pages/rental/DirectDebitRemittanceDetail.tsx` n'est plus qu'un habillage) ; `ReturnImportModal` et `ReturnImportsHistory` acceptent l'API d'un périmètre. Droits : `useSyndicDirectDebitRights` (VIEW lit, MANAGE écrit).
- Service web `syndic-direct-debit-service.ts` : constats, tout régler, aperçu, application, historique.
- Traductions en/ar ajoutées à la main dans `syndic.json` (15 textes) ; classeur : 26 lignes (1081 au total) ; `plan.md` : P4 fait.

Reste à faire :

- Recette navigateur de l'onglet Prélèvements (jamais ouvert dans un vrai navigateur) ; migrations P4 jamais appliquées sur une vraie base ; `npm run test:isolation` non lancé.
- Un fichier de retour qui rejette une ligne déjà réglée en copropriété est rapproché comme `REJECT` puis échoue à l'application (message de l'API) : l'aperçu prévient, mais ne l'écarte pas (pas de raison d'écart dédiée dans le contrat).
- P5 (portails) non commencé.

Pièges :

- Le rejet tardif n'existe pas en copropriété (aucune contre-passation d'un `ChargePayment`) : le bouton n'est pas proposé et l'API répond 409.
- Les écrans de finances du syndic ne passent pas par React Query : après un constat, rien à invalider côté appels de charges (ils se relisent au montage).
- Les tests vitest d'un fichier syndic prennent plus de 7 minutes quand la machine est chargée ; relancer seul le fichier avant de conclure à un échec.
- Le correctif de typage portait sur le service de P3 : sa dérogation « le syndicat s'ajoutera avec la colonne de P4 » est tenue.

## Branche `feat/prelevement-p3-retour-banque` — 2026-10-17

**État :** prêt à relire — PR vers `main` ouverte par le pilote (premier des trois lots empilés : P3, puis P4 `feat/prelevement-p4-copropriete`, puis signature `feat/prelevement-signature-mandat`). Relectures de code et de sécurité faites, constats corrigés.
**Dernier commit :** voir `git log` (fusion des correctifs de relecture, classeur et plan).
**Worktree d'intégration :** `.claude/worktrees/amazing-brattain-ff3069`, `node_modules` PROPRE (`npm ci`, pas de jonction).

Fait (spec 042 P3, contrat `specs/042-prelevement-bancaire/data-model.md` §8, dont §8.12) :

- Retour banque : constat de règlement (encaissement `DIRECT_DEBIT` ventilé, quittance après commit), de rejet y compris tardif (contre-passation, quittance annulée, frais refacturés portés sur l'échéance et exclus de la part du propriétaire, suspension automatique au seuil, e-mail `DIRECT_DEBIT_REJECTED`), constat de toute la remise, import d'un fichier de retour `GENERIC_CSV` (aperçu puis application, historique, au plus 500 enregistrements actionnables et 50 remises, un import à la fois par agence).
- Retours de recette du staging : mandats brouillons ou suspendus dans les non retenus (`MANDATE_NOT_ACTIVE`) et non retenus affichés en permanence sur un brouillon ; messages nommant le fichier téléchargé ; adresse masquée et provenance (compte portail ou fiche contact) de chaque avis ; note sur la fiche contact du CRM quand le compte portail a une autre adresse.
- Classeur des fonctionnalités : 9 lignes (1031 au total) ; `plan.md` : P3 fait.

Reste à faire :

- Recette navigateur sur la démo (`packages/api/.env.demo` absent du checkout principal : `demo:sync` impossible tant que l'utilisateur ne l'a pas recréé).
- Migrations `20261017100000_*` et `20261017100100_*` jamais appliquées sur une vraie base ; `test:isolation` non lancé.
- Points ouverts : format réel de la banque pilote ; e-mail de règlement ; traitement de fond des gros imports ; un paiement fait seulement de frais de rejet ne crée pas de mouvement propriétaire (comme les pénalités).

Pièges et décisions :

- Méthode du 17/10 : contrats d'abord (data-model §8 à §10), échafaudage commun par le pilote, puis agents en worktrees isolés (`isolation: worktree`, chacun son `npm ci`) qui partent de la branche du lot par avance rapide ; le pilote commite dans chaque worktree d'agent (`EnterWorktree`) puis fusionne dans la branche du lot.
- Ne pas changer de worktree (`EnterWorktree`) pendant qu'un sous-agent NON isolé travaille dans celui de la session : son shell est coupé.
- La machine saturée (plusieurs `npm ci` et suites de tests en parallèle) fait échouer des suites jest « au démarrage » et des tests vitest par délai : relancer seules avant de conclure.
- `git worktree remove` d'un worktree d'agent peut s'arrêter à mi-chemin (« Directory not empty ») : le dossier reste mais n'est plus enregistré ; le checkout principal n'est pas touché (les `node_modules` d'agents sont réels, sans jonction).

## Branche `docs/handoff-staging-deploiement` — 2026-10-16

**État :** prêt à relire.

**Fait :** staging déployé par la CI (workflow `Déploiement`, `workflow_dispatch`, commit `d4c9c83`, `deploy.sh staging` OK, `/health` et `/` en 200 sur app.immotopia.cloud). Premier essai réel du déploiement continu : il fonctionne. Secrets `DEPLOY_SSH_KEY` et `DEPLOY_SSH_KNOWN_HOSTS` posés dans l'environnement GitHub `staging` ; clé publique ajoutée dans `authorized_keys` de `deployer` (sauvegarde `authorized_keys.avant-ci-*`). PR 126, 132, 142 fusionnées dans `main`.

**Reste :** repasser les 3 tests de refus de la clé du staging (code 2 attendu) puis supprimer la clé privée du poste ; environnement `production` et clé prod non créés ; `AUTO_DEPLOY_STAGING` non activé ; `main` non protégé par ruleset (prérequis de l'automatique) ; classeur de fonctionnalités à compléter (paiement mobile copropriétaires, règlements fournisseurs).

**Pièges :** le service `ssh` du serveur s'est arrêté le 2026-10-16 (port 2222 refusé, `ssh.service` désactivé et lancé par `ssh.socket`) : à surveiller. `ssh-keyscan` de Windows ne rend que la bannière : lire la clé d'hôte sur le serveur. Le checkout du serveur doit être à jour (`git merge --ff-only origin/main`) sinon `ci-deploy.sh` est introuvable (code 127).

## Branche `docs/spec-syndic-paiement-declare` — 2026-10-17

**État :** PR 165 en brouillon, spec seule, décisions produit D7 à D18 tranchées par Baba le 2026-10-17 ; seule reste ouverte la validation comptable des sous-comptes 552x (Q9).
**Dernier commit :** décisions D11 à D18 de la spec 047 (voir `git log`).

**Fait :** `specs/047-syndic-paiement-declare/spec.md` : paiement mobile money hors d'ImmoTopia, déclaré par le copropriétaire (référence obligatoire, capture facultative pré-lue par IA), validé par le gestionnaire. Rien n'est crédité avant validation ; la validation réutilise `recordLotPaymentTx` + `issueReceiptsForPaymentTx`.

**Reste :** spec, plan (lots L1 à L8 par territoire de fichiers), contrats (routes et modèle Prisma) et tâches écrits ; le Pilote implémente sur `feat/syndic-paiement-declare`. Comptes : hypothèse H1 (sous-comptes 5521x par numéro), révisable, à faire valider par un comptable avant la production (T069).

**Pièges :** le hook `validate-bash.sh` refuse une commande qui contient `--base main` (il y voit une poussée sur main) : lancer `gh pr create` sans `--base`, dans une commande séparée du `git push`. `TreasuryAccount` est au niveau de l'agence, pas de la copropriété. Le côté loyers a déjà `RentalPaymentDeclaration`.

## Branche `feat/finance-fournisseurs-tresorerie` — 2026-10-16

**État :** prêt à relire (PR 142), CI à relire après la fusion de main.
**Dernier commit :** fusion de `main` (PR 126 et 132 fusionnées le 2026-10-16).

**Fait :** règlements fournisseurs (mode de règlement, compte de trésorerie), refus des sorties à solde insuffisant, route `GET .../suppliers/:supplierId/payments`, boutons masqués selon les permissions. `useMyMenuAccess` de main reprend un champ `ready`. Catalogue IA régénéré.

**Reste :** compléter `docs/fonctionnalites/ImmoTopia_Wiki_Fonctionnalites.xlsx` (classeur non relisible par exceljs : à faire à la main) pour les règlements fournisseurs, le refus à solde insuffisant et les boutons selon permissions ; idem côté paiement mobile copropriétaires (PR 132, fusionnée sans lignes de classeur).

**Pièges :** `node_modules` des worktrees = jonction vers le checkout principal, ne jamais la supprimer avec `rm -rf` ; en CI, deux tests sans `import` se partagent le portée globale TS (`export {}` en tête). Le worktree `port-oi` garde du travail finance non commité déjà repris ici.

Modèle de section :

```markdown
## Branche `type/sujet` — AAAA-MM-JJ

**État :** en cours | prêt à relire | bloqué
**Dernier commit :** `abc1234` résumé

Fait :

- …

Reste à faire :

- …

Pièges et décisions :

- …
```

## Branche `fix/test-prestataire-syndic-instable` — 2026-10-19

**État :** prêt à relire — PR vers `main` (fusion par l'utilisateur).
**Dernier commit :** voir `git log` (correctif du test, puis cette passation).

**Fait :** test web instable `syndics/ProvidersDocumentsFinancesPages.test.tsx` › « cree un prestataire… » (échecs CI runs 39213150820 et 39333433719, payload `{ name: undefined, … }`). Cause : le mock d'antd retrouvait l'instance de `Form.useForm()` par un compteur d'appels remis à zéro par microtâche ; deux rendus enchaînés sans microtâche créaient de nouvelles instances, le bouton « Créer » appelait un `validateFields` vide. Correctif : instance gardée dans un `useRef` (comme antd), enregistrée à l'ordre du premier montage ; les tests « créer » et « modifier » vérifient qu'il y a exactement deux formulaires et que le `validateFields` espionné est appelé. Le composant `SyndicProviders.tsx` lit bien ses valeurs via `providerForm.validateFields()` (aucun état local) : non modifié.

**Reste à faire :** suivre la CI de la PR (lot 2/4) sur plusieurs runs.

**Pièges :** l'échec n'a jamais été reproduit en local (le fichier passait seul avant correctif) : la cause est déduite du payload, qui ne peut venir que du `validateFields` par défaut d'une instance neuve. Le worktree utilise la jonction `node_modules` vers `.claude/worktrees/qa-syndic-base` (le checkout principal est sur `feat/signature-s5-s7`).

## Pilote — finalisation des chantiers ouverts — 2026-10-18

**État :** tout est fusionné dans `main` (`7f1c6e55`, CI verte). Rien n'est déployé. Le workflow « Déploiement » se termine en `skipped` après chaque fusion, sans doute parce que la variable `AUTO_DEPLOY_STAGING` n'est pas à `true`. Le staging est donc resté à `0469fdf7`, et la production n'a rien reçu.

Fusionné le 2026-10-18 :

- #151 (défauts du paiement mobile et de la signature) et #154 (extracteurs i18n sans perte, `--check`).
- #166 (P3 retour banque), #167 (P4 copropriété) et #168 (signature électronique du mandat).
- #165 (spec 047) et #169 (paiement déclaré, lots L1 à L8 : API agence et portail, notifications, lecture IA, reversement R23).
- #156, #159, #160 et #161 (cinq prospectus).
- Budget du chunk d'entrée relevé à 229 376 o, sur décision de l'utilisateur.

Reste à faire :

- Déploiement, sur décision de l'utilisateur :
  - staging : par « Run workflow », ou en remettant `AUTO_DEPLOY_STAGING` à `true` ;
  - production : sauvegarde, étiquette, puis `deploy.sh prod` ([DEPLOIEMENT.md](DEPLOIEMENT.md)).
- Migrations nouvelles, jamais appliquées sur une vraie base : sauvegarder la base avant.
  - P3 : `20261017100000_*` et `20261017100100_*`.
  - P4 : `20261017110000/110100/110200_*`.
  - Signature : `20261017120000/120100_*`.
  - Spec 047 : `20261017150000/150100_*`.
  - Les deux `ALTER TYPE ChargePaymentOrigin ADD VALUE` (`DIRECT_DEBIT` et `DECLARED`) sont chacun dans leur propre migration.
- Recette navigateur de P3, de P4, de la signature du mandat et du paiement déclaré : pas faite, car `packages/api/.env.demo` manque pour `demo:sync`.
- Tests non lancés :
  - `npm run test:isolation` (base `DATABASE_URL_TEST`) ;
  - tests d'intégration de la spec 047 sur un vrai PostgreSQL.
- Spec 047 :
  - T069 : validation comptable des sous-comptes 5521x ;
  - lecture IA : il faut une clé Gemini payante et `PAYMENT_PROOF_VISION_PROVIDER` ;
  - la rotation de `DIRECT_DEBIT_IBAN_KEY` invalide les demandes de signature ouvertes.
- Budget d'entrée du web : relevé quatre fois, l'allègement structurel reste à faire.

Pièges et décisions :

- Un worktree dont `node_modules` est une jonction vers le checkout principal hérite de dépendances périmées : le checkout principal est resté sur `feat/signature-s5-s7`. Pointer la jonction vers un worktree à jour.
- Fusion des catalogues i18n :
  - garder toute traduction non vide ;
  - ensuite, `npm run i18n:extract` (corrigé par la PR 154) atteint son point fixe ;
  - une clé qui arrive vide se remplit souvent avec le même texte d'un autre catalogue de la langue.
- Deux tests vitest fragiles sous la charge de la CI sont corrigés :
  - `declare-for-third-party-modal` : le filtre est asynchrone ;
  - `declared-payment-form` : l'icône de chargement entre dans le nom accessible.
- Le checkout principal porte des fichiers non suivis (`.claude/deploy-*-cles.ps1`, `.husky/`, `docs/ImmoTopia_Wiki_Fonctionnalites.xlsx`). Ne pas les commiter sans les avoir relus.

## Branche `docs/prospectus-syndic` — 2026-10-18

**État :** prêt à fusionner. PR #156 (base `main`) porte les cinq prospectus : Syndic, Agence (#158 fusionnée dedans), Promoteur (#159, base reciblée sur `docs/prospectus-syndic` le 2026-10-18), Opérateur intégré (#160) et Patrimoine (#161), ces deux dernières déjà fusionnées dans `docs/prospectus-promoteur`. Ordre : #159 dans `docs/prospectus-syndic`, puis #156 dans `main`.

Fait :

- Cinq prospectus recto-verso A4 dans `docs/commercial/prospectus/` (HTML et PDF de 2 pages vérifiés en image), `README.md` du dossier (règles de contenu, « Bientôt » par pack, régénération du PDF).

Reste à faire :

- À valider par l'utilisateur : affichage des prix, coordonnées commerciales (bloc « Votre conseiller » vierge), Mobile Money mis en avant alors que le mode réel PaySecureHub n'est pas activé.

Pièges et décisions :

- Le PDF déborde vite : après toute retouche du texte, régénérer et vérifier le bas de chaque face.
- Dans un `display:flex`, un `<sup>` devient un élément à part : envelopper le texte dans un `<span>`.

## Branche `feat/syndic-visio-micro-camera` — 2026-10-17

**État :** prêt à relire (PR empilée sur `fix/syndic-ag-direct-recette`, PR 163), non déployé. Migration Prisma `20261017120000_syndic_ag_media_moderation` à appliquer (`demo:sync --migrate`).

**Fait :** les copropriétaires activent micro et caméra dans la visio de l'AG ; le gestionnaire coupe un micro/une caméra, interdit/autorise un participant ou tous (`mediaPolicy`, `mediaLockedAt`, droits décidés côté serveur à chaque jeton, rattrapage à la connexion par le webhook LiveKit `participant_joined`). Audit, avis d'enregistrement (convocation et bandeau), spec 045 §V16 datée du 2026-10-17. Audit sécurité : 1 point important corrigé (jeton ancien), 2 mineurs corrigés.

**Reste :** rien vérifié avec un vrai LiveKit (mute, interdiction, ordre d'arrivée de `participant_joined`) ; vérifier que `participant_joined` est envoyé à l'URL de webhook LiveKit ; rendu RTL non vu ; traductions en/ar non relues ; classeur de fonctionnalités à compléter (micro/caméra, couper, interdire, interdire à tous, rattrapage à la connexion) ; pas de « couper tous les micros » en un geste.

**Pièges :** jeton copropriétaire valable 600 s, non révocable : seule la règle serveur à l'arrivée le rattrape. Mêmes pièges d'i18n et de jest que la branche de la PR 163.

## Branche `fix/crm-contact-commune` — 2026-10-17

**État :** prêt à relire (PR vers `main`).

**Fait :** `ContactForm` n'exige plus la commune qu'à la création ; une fiche existante sans commune (recette staging, contact « Awa Gogoua ») s'enregistre. La bascule vers l'onglet du premier champ fautif existait déjà dans `main` (`FIELD_TABS`, `handleFinishFailed`) : le staging n'avait vraisemblablement pas encore cette version. Test `contact-form-commune.test.tsx`. Aucune validation API de la commune (rien à changer côté serveur).

**Reste :** redéployer le staging pour constater la correction ; classeur des fonctionnalités non modifié (aucune ligne ne décrit cette règle).

**Pièges :** `tsc` web signale 7 erreurs préexistantes (livekit absent), sans lien.

## Branche `feat/syndic-ag-visio` — 2026-10-17

**État :** FUSIONNÉE dans `main` le 2026-10-17 (PR https://github.com/bkourouma/immotopia/pull/144, commit de fusion `79aeb324`), avec les PR #145 (enregistrements orphelins) et #148 (discussion modérée), fusionnées dans la branche avant elle pour ne passer qu'une CI (7/7 verte sur `0011c4d1`). Section gardée pour la mise en service ; à supprimer une fois la visio en service.
**Dernier commit :** `0011c4d1` (fusion de `origin/main`, PR 146) ; `main` = `79aeb324`, arbre identique à `0011c4d1`.
**Worktrees :** `.claude/worktrees/suspicious-cartwright-fc4a4c` et `zen-poincare-ac73f3` ont leur propre `node_modules` ; `sweet-kilby-b1ed43` a trois JONCTIONS vers ceux de `suspicious-cartwright-fc4a4c` : les retirer avec `rmdir` AVANT tout `git worktree remove`, et retirer ce worktree avant `suspicious-cartwright-fc4a4c`.

Fait :

- Spec `specs/045-syndic-ag-visio/spec.md` (044 = signature électronique) : visio LiveKit intégrée à l'AG en direct et enregistrement, décisions V1–V15 et R1–R12. Spec `specs/046-syndic-ag-discussion/spec.md` : discussion écrite modérée, règles M1–M15.
- API : service LiveKit porté d'École Digitale ; routes publiques `/api/public/assemblees/visio`, `/visio/main`, `/discussion`, `/discussion/envoyer` ; routes gestionnaire `/visio`, `/visio/jeton`, parole, exclusion, écriture coupée, discussion (lecture, envoi, masquer, ouvrir/fermer), enregistrement (`GMRecording`, migration `20261016120000_syndic_ag_enregistrement`, Egress MP4 vers S3, webhook `/api/webhooks/livekit`, rapatriement, lecture et téléchargement audités, reprise, suppression) ; `GMChatMessage` (migration `20261016150000_syndic_ag_discussion`) ; purge des MP4 et objets S3 lors des suppressions en cascade (`lib/syndics/meeting-recording-cleanup.ts`, branchée dans `deleteEmptySyndicateByTenant`).
- Web : salle `MeetingVisioRoom` (chargée à la demande) avec panneau « Discussion », page `/ag-direct` (côte à côte ou onglets), console (visio, enregistrements, discussion, couper l'écriture).
- Relectures code et sécurité corrigées (0 critique, 0 haute) ; recettes navigateur sur la démo (voir les specs) ; classeur des fonctionnalités (13 + 7 lignes, 1 modifiée) ; `SECURITY.md` § 12 quater ; `deploy.sh` (`INTEGRATION_KEYS`) ; avis d'enregistrement dans la convocation (`{{recordingNotice}}`).

Reste à faire :

- Staging : un déploiement de `79aeb324` a été lancé à la main (workflow_dispatch, compte `bkourouma`, pas par le Pilote) le 2026-10-17 à 05:21 UTC, juste après la fusion ; il applique les migrations `20261016120000_syndic_ag_enregistrement` et `20261016150000_syndic_ag_discussion`. Sans `LIVEKIT_*` sur le staging, la visio intégrée reste désactivée (le lien de visio externe reste affiché). Vérifier l'issue de ce déploiement.
- Mise en service par l'utilisateur : projet LiveKit Cloud dédié (compte et dépense), `LIVEKIT_*` et `LIVEKIT_RECORDING_S3_*` en staging puis production, webhook `<BACKEND_URL>/api/webhooks/livekit`, bucket S3 dédié, CSP `connect-src` vers le `wss://`.
- Fondateur : base juridique de l'enregistrement ; V2–V4, V7–V9, V11–V13 (dont la visibilité des noms en salle) ; M1–M15 de la discussion.
- Le jour où une suppression d'AG ou une purge d'agence est créée : appeler la purge avec `{ kind: 'MEETING' }` ou `{ kind: 'TENANT' }`.
- Non vérifié : LiveKit Cloud, charge à 300 participants, plusieurs instances de l'API (plafond de discussion par AG propre au processus), effet serveur de `revokeTokenTs`, bascule de largeur à chaud dans un vrai navigateur, `test:isolation`.

Pièges et décisions :

- Pile de recette locale gratuite : conteneurs `immotopia-visio-net` (Redis, propriétaire de l'espace réseau et des ports 7880/7881/7882/8333), `immotopia-livekit-dev`, `immotopia-visio-s3` (SeaweedFS : les images MinIO ne sont plus publiées), `immotopia-visio-egress`, ARRÊTÉS : les redémarrer dans cet ordre avec `docker start`. Configuration de développement dans le scratchpad des sessions, jamais dans le dépôt ; mode d'emploi dans `docs/recette/SCENARIO_SYNDIC_AG_VISIO.md`.
- LiveKit sous Docker Desktop : sans `node_ip` et avec `enable_loopback_candidate: true`, sinon le Chrome de l'Egress refuse le candidat de boucle locale.
- `React.StrictMode` montait la salle deux fois : la connexion part un tick après le montage (`StableLiveKitRoom`).
- Changer de langue pendant la visio remonte l'application (`key={language}`) et coupe la salle : limite documentée, non corrigée.
- Instance de démo : worktree `.claude/worktrees/demo` détaché sur `95e9b0d9`, migrations appliquées sur `immotopia_demo` jusqu'à `20261016150000`, serveurs arrêtés ; `demo:sync` exige `packages/api/.env.demo` (absent). Données de recette : AG « recette visio » et « recette visio 2 » dans « Horizon Syndic Gestion ».
- `deleteRecording` écrit son audit critique dans la transaction depuis la branche `fix/syndic-ag-audit-critique-enregistrement` (section ci-dessous) ; `prisma/seed.ts`, le seed de démo Syndic et une suppression SQL manuelle d'agence laissent les MP4.
- `npm run i18n:extract` salit tout l'arbre : traductions de ces lots ajoutées à la main. Tests instables surveillés : `MeetingLiveConsole.test.tsx` (« supprime après confirmation »), `property-ownership.test.tsx`.
- Classeur des fonctionnalités en conflit à chaque fusion : reporter ligne à ligne les lignes de la branche sur la version de `main` (openpyxl, `difflib` sur les lignes de la table `SousFonctionnalites`), puis `wiki:export` et comparer le miroir.

## Branche `fix/i18n-extracteurs-cles-dynamiques` — 2026-10-17

**État :** prêt à relire — PR https://github.com/bkourouma/immotopia/pull/154 (base `main`), CI en cours à l'ouverture ; worktree `.claude/worktrees/distracted-greider-b4a494` (jonctions `node_modules` à retirer avec `rmdir`/`Directory.Delete($p, $false)`, jamais `rm -rf`).
**Dernier commit :** voir `git log` (poussé sur origin).

Fait :

- `npm run i18n:extract` (web `apps/web/scripts/i18n-migrate.mjs`, API `packages/api/scripts/i18n-extract.mjs`) ne supprime PLUS jamais une traduction non vide : une clé non recensée mais traduite reste dans le catalogue (le bilan la compte, `--unreferenced` la liste). Plus aucun `*.orphans.json` sans `--prune` ; `--prune` fusionne par union avec le fichier existant, qui n'est jamais supprimé. Reproduit sur `main` avant correction : 172 entrées par langue perdues côté web (dont 161 = celles de la PR 151), 69 côté API.
- Clés dynamiques recensées : résolution automatique des constantes de niveau module du même fichier (`t(CAPACITY_LABELS[k] ?? …)`, `throw notFound(MESSAGE)`) et marqueur `// @i18n-keys [noms…]` sur sa propre ligne. Documenté dans `docs/architecture/i18n.md` (section « Clés dynamiques »). Marqueur posé sur `OWN_ASSETS_ONLY_MESSAGES` (`middleware/error-middleware.ts`).
- Nouvelles options communes : `--check` (sans écriture, exit 1 s'il y a à écrire), `--dry`, `--prune`, `--unreferenced`, `--root=<dossier>` ; option inconnue = exit 2. Scripts `i18n:check` dans les deux paquets. Bibliothèque partagée `scripts/i18n/catalog.mjs`. Les catalogues existants gardent leurs fins de ligne et ne sont plus réécrits quand le contenu est identique.
- Le web ne réécrit plus `pages/CoOwnerPortal/ChargeCalls.tsx` (`MTN Money` ajouté aux noms propres).
- Les clés dynamiques jusque-là jamais recensées (donc jamais traduites : 14 côté web, 37 côté API) sont traduites en/ar.
- Test : `packages/api/__tests__/unit/i18n-extractors.test.ts` lance les deux scripts pour de vrai sur des paquets jetables (perte, clés dynamiques, point fixe, `--check`, `--prune`, CRLF).

Reste à faire :

- Fusionner la PR 151 (restaure et traduit les clés de la PR 132) : c'est elle qui rend `main` point fixe. Vérifié sur l'arbre de la branche de la PR 151 + ces traductions : `--check` → « Catalogues à jour. » dans les deux paquets, aucun orphelin, 0 source réécrite. Sur `main` seul, le premier passage ajoute encore 176 clés web et 41 clés API (paiement mobile, traduites dans la PR 151) et remet en ordre une quinzaine de catalogues (ordre trié non respecté par des ajouts manuels) ; une fois la PR 151 fusionnée, plus rien.
- `--check` n'est PAS branché dans la CI (les catalogues dérivent d'une PR à l'autre) : à décider, une fois `main` propre.
- Les traductions « non référencées » conservées (web 171 dont 44 doublons d'une clé référencée dans un autre module ; API 49) sont des restes (textes retouchés, anciennes versions sans accents, clés d'audit disparues) : à examiner avec `--unreferenced`, puis `--prune` si on veut les sortir. Une partie côté API a un littéral présent dans le code sous une forme non reconnue (messages Zod `.min(1, '…')`, `super('…')`, `{ message: '…' }`) : y poser `// @i18n-keys` si on veut qu'elles soient recensées.

Pièges :

- Les mentions « ne pas lancer `i18n:extract` » des sections voisines de ce fichier datent d'avant ce correctif ; elles restent vraies pour le bruit d'ordre et les 176/41 clés ajoutées vides tant que la PR 151 n'est pas fusionnée.
- Un `// @i18n-keys` suivi d'un mot sur la même ligne lit ce mot comme un nom de propriété ; un commentaire collé en fin de ligne de code n'est pas vu.
- Le `trim()` de `record()` côté API reste (une clé avec espaces en tête, comme `'  - Discussion : non renseignée.'`, est recensée sans ses espaces alors que `t()` la cherche avec) : écart préexistant, non traité.
- Ne pas copier `apps/web/src` « sous la main » pour essayer : utiliser `--root=<copie>`.

## Branche `fix/syndic-ag-audit-critique-enregistrement` — 2026-10-17

**État :** prêt à relire (PR sur `main` ; les PR 144 et 145 y sont fusionnées). Worktree `.claude/worktrees/bold-wilson-73a664`, avec trois JONCTIONS `node_modules` vers ceux de `suspicious-cartwright-fc4a4c` (seul client Prisma qui connaît `GMRecording`) : les retirer avec `rmdir` AVANT tout `git worktree remove`.
**Dernier commit :** `fd518c11` fix(syndic): écrire l'audit de suppression d'un enregistrement d'AG dans la transaction (suivi du commit de ce carnet).

Fait :

- `deleteRecording` (`lib/syndics/meeting-recording.ts`) : passage en `DELETED` et `recordAuditEvent(tx, SYNDIC_MEETING_RECORDING_DELETED)` dans un même `prisma.$transaction` ; fichier puis objet S3 toujours effacés d'abord ; 409 inchangé ; le statut lu est dans le `where` (double suppression = 200 + 409, une seule trace).
- Tests : `syndics.meeting-recording` (client de transaction, suppressions simultanées, échec de l'audit = 500), `audit-critical-transactional` étendu aux deux fichiers d'enregistrement. 4 suites ciblées vertes (87 tests), `tsc --noEmit` de l'API à 0 erreur avant et après.

Reste à faire :

- Relecture et fusion de la PR par l'utilisateur, puis supprimer cette section.
- Hors périmètre, relevé par un balayage des clés `critical` : `AI_ACTION_EXECUTED` (`lib/ai/actions/execute-capability.ts`, `execute-rental-document.ts`) et `AUDIT_INTEGRITY_FAILED` (`jobs/audit-maintenance-job.ts`) passent encore par `logAuditEvent`, sans transaction métier autour.

Pièges et décisions :

- Si l'audit échoue, la transaction est annulée mais le fichier et l'objet S3 sont déjà effacés : la ligne reste `AVAILABLE`/`FAILED` sans fichier (lecture en 404) et une nouvelle suppression réussit (ENOENT toléré). Choix assumé pour garder l'ordre « fichier d'abord ».
- La base en mémoire des tests n'a pas de retour arrière : l'annulation sur échec d'audit n'est pas vérifiable en test API.

## Branche `fix/yousign-sandbox-staging` — 2026-10-16

**État :** prêt à relire — PR https://github.com/bkourouma/immotopia/pull/146 (base `main`), mise à jour avec `main` le 2026-10-16 (a0b94a2e, PR 149, puis 80d1c6a0, PR 147) : seul `HANDOFF.md` était en conflit chaque fois, toutes les sections sont gardées (worktree `.claude/worktrees/loving-moser-776024`, jonctions `node_modules` retirées hors commit)
**Dernier commit :** voir `git log` (poussé sur origin) ; le code est dans `b7567aa4` fix(config): autoriser la sandbox Yousign sur le staging avec YOUSIGN_ALLOW_SANDBOX, les commits suivants ne touchent que `HANDOFF.md` et `DEPLOIEMENT.md`

Fait : `YOUSIGN_ALLOW_SANDBOX` (`0`/`1`, défaut `0`) dans `config/env.ts` lève le seul refus « base SANDBOX Yousign en production » (le staging tourne en `NODE_ENV=production`) ; l'avertissement « aucune valeur » reste et suit toute base contenant « sandbox ». `deploy.sh prod` refuse `YOUSIGN_ALLOW_SANDBOX=1`. Tests dans `env-signature-yousign.test.ts` (5 suites env/SMS, 68 tests verts), docs `signature-prestataire.md`, `DEPLOIEMENT.md` (« Lot 044 »), `SECURITY.md`, `env.example`. Classeur des fonctionnalités non touché (configuration d'exploitation).

Reste à faire (par l'utilisateur, sur le serveur, après fusion de la PR et déploiement du staging par la CI) :

- Dans `/home/deployer/immotopia-saas.env` : remplacer `SIGNATURE_PROVIDER=internal` (valeur actuelle) par `SIGNATURE_PROVIDER=yousign`, puis `YOUSIGN_API_KEY` et `YOUSIGN_WEBHOOK_SECRET` de la **sandbox**, `YOUSIGN_API_BASE_URL=https://api-sandbox.yousign.app/v3`, `YOUSIGN_ALLOW_SANDBOX=1` ; puis `./infra/scripts/deploy.sh staging --no-build`.
- Déclarer le webhook dans la sandbox Yousign : `https://app.immotopia.cloud/api/public/signature-provider/yousign`.
- Vérifier au démarrage l'avertissement « les signatures n'ont aucune valeur » dans le journal de l'API.

Pièges et décisions :

- **Fichier de secrets du staging antérieur à `make-env.sh` (relevé de l'utilisateur sur le serveur, 2026-10-16, non revérifié depuis le dépôt) :** il ne portait que `NODE_ENV=production` et `BACKEND_URL=https://app.immotopia.cloud` parmi `SIGNATURE_PROVIDER`, `SMS_PROVIDER`, `PAYMENT_GATEWAY_SIMULATOR` et la configuration e-mail : un fichier ancien ne reçoit pas les réglages que `make-env.sh` écrit pour un fichier neuf, et le tableau « Vue d'ensemble » de `DEPLOIEMENT.md` décrit la cible, pas cet état. Corrigé le soir même à la main : `SIGNATURE_PROVIDER=internal`, `PAYMENT_GATEWAY_SIMULATOR=1`, e-mail par `set-email-smtp.sh` (boîte dédiée staging, port 465, `verify()` nodemailer « SMTP OK »), `deploy.sh staging --no-build` passé. `SMS_PROVIDER` reste absent (`disabled`) ; Orange exige d'abord un nom d'expéditeur personnalisé approuvé (voir la section `fix/seed-fichiers-volume` ci-dessous) ; Yousign attend cette PR. Noté dans `DEPLOIEMENT.md` (section « Lot 044 » et « Points ouverts »). Non vérifié ici : `PLATFORM_PAYSECUREHUB_MODE=SIMULATOR` dans ce fichier.
- `SIGNATURE_PROVIDER` est unique : avec `yousign`, SMS, WhatsApp et « sur place » sont refusés ; le SMS Orange CI se teste avec `SIGNATURE_PROVIDER=internal` et `SMS_PROVIDER=orange` (compte dédié au staging). `SMS_PROVIDER=log` est refusé sur le staging (`NODE_ENV=production`).
- Non éprouvés : `deploy.sh prod` (seul le motif `grep` a été essayé), le démarrage réel du staging avec Yousign sandbox, l'envoi ou non de vraies invitations par la sandbox Yousign (n'y saisir que des adresses de test).
- `YOUSIGN_API_KEY` n'est pas dans `INTEGRATION_KEYS` de `deploy.sh` (décision : une clé sandbox n'est pas un identifiant de production).
- Les jonctions `node_modules` du worktree se retirent avec `rmdir` (jamais `rm -rf`) avant tout `git worktree remove`.

## Branche `feat/syndic-acces-portail-visible` — 2026-10-16

**État :** prêt à relire — PR https://github.com/bkourouma/immotopia/pull/147 (base `main`), CI en cours à l'ouverture ; fusion par l'utilisateur
**Dernier commit :** `76d61ad7` feat(syndic): afficher l'accès au portail copropriétaire par lot (+ ce commit de passation)
**Worktree :** `.claude/worktrees/serene-hawking-f4a5a3` (jonctions `node_modules` retirées en fin de session : les reposer pour retester)

Fait : recette du 2026-10-16 (staging) — un testeur ne voyait pas quels copropriétaires ont un accès au portail. Aucune route ajoutée : `GET .../syndics/:id` et `GET .../lots` chargent `portalAccessEnabled` avec les profils propriétaires déjà lus et renvoient `portalAccess` { status NONE/INACTIVE/PARTIAL/ACTIVE, activeCount, ownerCount } par lot (`presentSyndicateLots`, `lib/syndics/lot-owner.ts`). La fiche renvoie maintenant `owners`/`ownersLabel` comme la page « Lots » (plus de profils bruts). Colonne « Portail » dans `LotTable` (fiche + page « Lots »), lien « Gérer l'accès » vers `/profils-incidents`, indicateur « Lots avec accès au portail ». Six clés en/ar, classeur (992 lignes) et miroir à jour. Tests : `SyndicLotPortalAccess.test.tsx`, `syndics.lots-portal-access.test.ts`, `syndics.lot-owner.test.ts`.

Reste à faire :

- Regarder le rendu sur le staging après déploiement (fiche et page « Lots », arabe/RTL) : aucune recette visuelle n'a été jouée (pas d'API ni de base dans la session).
- Dette hors périmètre : `npm run i18n:extract` à lancer pour le paiement mobile (PR 132) — plusieurs centaines de clés sans traduction dans `syndic.json` et remaniements d'autres catalogues ; ne pas le lancer « pour ajouter une clé » dans une PR de fonctionnalité.

Pièges :

- Jonctions `node_modules` vers le checkout principal = client Prisma partagé, plus ancien que le schéma d'origin/main (scope `CHARGE_CALL_PAYMENT`) : les suites Jest d'API qui montent `syndic-routes` échouent en ts-jest sur `lib/secure-links/service.ts`. Vérification locale avec une config Jest `isolatedModules` (comme le projet `api-app`) ; la CI régénère le client.
- Le motif `__tests__/unit/syndics` capte aussi `syndics.*-fixtures.ts` (fichiers sans test : « must contain at least one test »), faux échecs.
- Retirer les jonctions sans jamais suivre leur cible (jamais `rm -rf`), avant de supprimer le worktree : sous PowerShell, `[System.IO.Directory]::Delete($chemin, $false)` après avoir vérifié `LinkType -eq 'Junction'`. `cmd /c rmdir` lancé depuis Git Bash est mal interprété (`/c` converti en chemin) et ne retire rien.

## Branche `fix/seed-fichiers-volume` — 2026-10-16

**État :** prêt à relire (PR https://github.com/bkourouma/immotopia/pull/149, base `main`, CI en cours) ; worktree `.claude/worktrees/distracted-wu-7f2ca7`, `node_modules` = jonctions vers le checkout principal.
**Dernier commit :** voir `git log` (poussé sur origin).

Anomalie de recette du staging : sur « Pack Agence · 3 ans », « Envoyer pour signature » du bail BAIL-2026-0052 répondait « Fichier du document invalide » (`getDocumentFile`).

Cause : `seed-pack-tests.sh` lance le seed dans un conteneur `migrate` jetable ; trois écrivains ignoraient `UPLOADS_DIR` et écrivaient sous `getProjectRoot()/assets/...` (= `/repo/assets/...`, perdu à la fin du conteneur) : `saveRentalDocx` (`agence-locatif-files.ts`), `seedDocumentTemplates` (`agence-commercial-docs.ts`), `writeGeneratedDocx` (`patrimoine-extras-files.ts`). Les lignes `RentalDocument.file_path` pointent donc vers des fichiers disparus et hors des dossiers autorisés. Découverte en plus : l'image `migrate` (cible `build` du Dockerfile) n'embarque pas `assets/`, donc `seedDocumentTemplates` ignorait les modèles livrés (« modèle de base introuvable ») : les agences de test n'ont peut-être AUCUN modèle propre.

Fait :

- Les trois écrivains passent par `utils/assets-paths.ts` (nouveau `getGeneratedDocumentDir`, repris par `saveGeneratedDocument` : un seul découpage `<agence>/<type>/<AAAA>/<MM>`), donc sur le volume quand `UPLOADS_DIR` est posé. Même correction dans la branche REFRESH de `document-templates-seed.ts`.
- `seed-pack-tests.sh` monte `assets/` du dépôt en lecture seule dans le conteneur et gagne `--repair-files` (refuse `prod` comme le reste).
- `prisma/seeds/repair-pack-test-files.ts` + `pack-history/repair-files.ts` : répare les `RentalDocument` (docx reconstitué avec `buildDocx` depuis la ligne, `file_hash` mis à jour) et les `DocumentTemplate` (copie du modèle livré) des 12 agences de test ; idempotent, n'affiche que des compteurs.
- Tests : `pack-history.generated-files-paths.test.ts`, `pack-history.repair-files.test.ts`. Doc : `DEPLOIEMENT.md` (« Comptes de test par pack »).

Reste à faire (par l'utilisateur, sur le serveur, après `deploy.sh staging` qui reconstruit l'image `migrate`) : `./infra/scripts/seed-pack-tests.sh staging --repair-files`, puis, si le compte rendu signale des agences sans modèle propre, `./infra/scripts/seed-pack-tests.sh staging`. Ensuite rejouer « Envoyer pour signature » sur BAIL-2026-0052.

Pièges et non vérifié :

- Rien n'a tourné sur le staging ni sur une base réelle : tests unitaires sur disque temporaire et base simulée seulement.
- Les gabarits globaux (`db:seed:document-templates`) ne sont toujours pas posés par `bootstrap.sh` : sans modèle d'agence, la génération d'un nouveau contrat échoue (« Aucun template disponible »).
- La signature convertit le DOCX en PDF (LibreOffice de l'image runtime) : non vérifiée sur un document reconstitué.
- Les fichiers réparés sont créés par root dans le conteneur ; le script refait le `chown` du volume.

Relevés de recette du staging, 2026-10-16 (Claude dans Chrome, rapportés par l'utilisateur ; pas relus ici) :

- Contournement validé sans cette PR : sur « Pack Agence · 6 mois », le modèle `assets/modeles_standard/bail_habitation.docx` téléversé par l'interface puis défini par défaut ; contrat généré sur BAIL-2026-0008 ; envoi pour signature par e-mail à deux signataires, codes reçus, les deux ont signé, document scellé, « Piste de preuve intacte ». La signature interne fonctionne donc de bout en bout sur le staging, et la conversion DOCX → PDF par LibreOffice de l'image Docker est vérifiée en réel pour la première fois. Contenu du PDF signé pas encore relu.
- Paiement mobile money d'un appel de charges (copropriété « Résidence Les Jacarandas », agence « Pack Syndic · 3 ans », mode Simulateur) réussi de bout en bout : reçu Q-2026-000093, statut « Payé », compte 5525 crédité.
- Réglages du staging complétés le 2026-10-16 dans son fichier d'environnement (aucune valeur ici) : `SIGNATURE_PROVIDER=internal`, `PAYMENT_GATEWAY_SIMULATOR=1`, clé `PAYMENT_SECRETS_KEY` propre au staging, SMTP configuré (vérifié). `SMS_PROVIDER` reste `disabled` : l'application Orange « ImmoTopia Staging » existe, mais Orange exige un nom d'expéditeur personnalisé approuvé (demande « IMMOTOPIA », à déposer par l'utilisateur) avant tout achat de forfait.

## Branche `fix/paiement-mobile-signature-defauts` — 2026-10-16

**État :** prêt à relire (PR ouverte vers `main`, voir `gh pr list`), worktree `.claude/worktrees/affectionate-mendeleev-85d25c` (`node_modules` propre par `npm ci`, pas de jonction).
**Dernier commit :** voir `git log` de la branche (poussée sur origin).

Correctifs des défauts relevés le 2026-10-16 en relisant les PR fusionnées #132 (paiement mobile des charges de copropriété) et #141 (signature électronique). Les sections `feat/syndic-paiement-mobile` (#132) et `feat/finance-fournisseurs-tresorerie` (#142), fusionnées, sont retirées ; leurs restes encore ouverts sont repris ci-dessous.

Fait :

- Impasse de décision levée : un `REVIEW` `CONTRARY_STATE` sans encaissement (succès fournisseur après expiration) s'accepte en encaissant ou se refuse ; avec encaissement, inchangé (`checkout-review.ts`, spec R21, contrat §1.7). Raison explicite et texte « le montant demandé sera enregistré » quand le fournisseur ne rapporte pas de montant.
- Écran « Paiements en ligne » : Vérifier, Trancher, reversements derrière `SYNDIC_EDIT` ; configuration et test derrière `SYNDIC_EDIT` + `TENANT_SETTINGS_EDIT` (`useMyMenuAccess`).
- T075 : l'écran Charges propose le lien « Payer cet appel » par la fenêtre de la PR 150 (`ChargeCallPaymentLinkModal`, bouton « Lien de paiement », devises XOF/FCFA, droits création/consultation) ; l'implémentation concurrente de cette branche (bouton + tiroir) a été retirée à la fusion de `main` du 2026-10-18. Reste de cette branche sur ce sujet : `Cache-Control: no-store` sur la réponse qui porte l'URL.
- Signature : rôle et canal en libellés (page `/signer/:jeton`, certificat PDF via `lib/signature/labels.ts`), libellé de `IN_PERSON_TOKEN_ISSUED`, `q` accepté par `GET /api/signatures/summary`, champ `canEdit` (liste et détail) qui masque Relancer/Annuler.
- Traductions en/ar : 238 libellés (web `common`, `syndic`, API). Classeur : 23 lignes ajoutées, 14 modifiées (1015 lignes après fusion de main, qui en ajoutait une).

Reste à faire :

- Extracteur i18n : `npm run i18n:extract` (web et API) retire des catalogues des clés encore utilisées dynamiquement (`t(CAPACITY_LABELS[...])`…) et un second passage efface le fichier d'orphelins ; 460 entrées ont été restaurées à la main. Ne pas relancer l'extracteur tel quel avant correction (session de suivi proposée).
- Audit du 2026-10-16, basses non traitées : refuser un succès tardif affiche « échoué » au payeur alors qu'il a été débité (même comportement que les autres refus) ; aucun signal quand les appels d'un succès tardif ont été soldés entre-temps par une autre tentative (le montant part en avance du lot).
- Hérité de #132 : rejouer les tests sur PostgreSQL réel et `npm run test:isolation` ; variables `CHARGE_CALL_PAYMENT_LINK_SENT` dans `apps/web/src/constants/whatsapp-notification-variables.ts` ; mutualiser `isCurrentLotOwner` ; GET de statut du portail sans revérification du droit SYNDIC (contrat §2 à aligner) ; exercice clos 409 contre 400 au contrat ; décisions encore à prendre par l'utilisateur (WhatsApp du lien activé par défaut, mode LIVE et frais BMI, deux copropriétés sur un même compte marchand).
- Recette navigateur du lien de paiement (fenêtre de la PR 150) et de l'écran Paiements en ligne au simulateur non faite ; panneaux de signature intégrés (bail, mandat, état des lieux, compromis) non alignés sur `canEdit`.

Pièges :

- Pas de nouvelle valeur d'enum `SyndicReviewKind` : le cas « succès tardif » se reconnaît à `CONTRARY_STATE` + `chargePaymentId` nul.
- Le certificat PDF reste en français pour une demande en arabe (polices PDF standard, `safeText`).
- Tests lourds lancés en parallèle par plusieurs agents : jest tué (SIGTERM) et `tsc` web à court de mémoire ; relancer avec `--maxWorkers=2` ou `NODE_OPTIONS=--max-old-space-size=8192`.

## Branche `feat/syndic-lien-paiement-ui` — 2026-10-16

**État :** prêt à relire — PR https://github.com/bkourouma/immotopia/pull/150 (base `main`), CI à lire, à fusionner par l'utilisateur ; worktree `.claude/worktrees/brave-noether-f68511` (`node_modules` = jonctions vers le checkout principal : son client Prisma est plus ancien, ne pas lancer `prisma generate` ni le typecheck API ici)
**Dernier commit :** voir `git log` (poussé sur origin).

Suite de la PR #132 (paiement mobile des appels de charges par les copropriétaires, spec `specs/042-syndic-paiement-mobile/`), fusionnée et déployée sur le staging le 2026-10-16 ; paiement par le portail recetté avec succès.

Fait :

- Lien « Payer cet appel » côté gestionnaire (`Syndic › Finances › Appels de charges`, colonne Actions) : `ChargeCallPaymentLinkModal` (copier avec URL montrée une fois, envoyer par e-mail ou WhatsApp, liste des liens, révoquer), hook `useSyndicOnlinePaymentUsable` (lit `usable` de la configuration), `canOfferChargePaymentLink` dans `ChargeCallTable`, câblage dans `SyndicCharges`. Droits : écriture `SYNDIC_EDIT` (après lecture des droits), liste `SYNDIC_VIEW`. Aucune route API modifiée.
- Revue `security-auditor` du diff web : 0 critique, 0 important, 3 mineurs corrigés (champ de copie de repli retiré en `finally`, URL effacée au changement d'appel, fenêtre non fermable par le fond pendant que l'URL est visible).
- Variables WhatsApp (`apps/web/src/constants/whatsapp-notification-variables.ts` ; le fichier côté API n'existe pas) pour `CHARGE_CALL_PAYMENT_LINK_SENT`, `CHARGE_CALL_ISSUED`, `CHARGE_CALL_REMINDER`.
- `npm run i18n:extract` web et API, puis traductions en/ar (183 clés web par langue, 36 + 16 clés API par langue).
- Classeur : 24 lignes ajoutées, 4 mises à jour, 3 notes, miroir régénéré (1015 lignes).
- Recette du staging du 2026-10-17 (copropriété Les Jacarandas, appel P02, simulateur : « Solde insuffisant », « Annuler », « Payer » → ni ligne ni compteur « Annulé ») : **pas de défaut du moteur trouvé**. Le test `syndics.online-payment-simulator-sequence.test.ts` rejoue la séquence avec le vrai client simulateur : chaque essai sur une nouvelle tentative donne Échoué, Annulé, Payé, tous listés et comptés. Deux causes possibles côté recette, à départager par le code `IMS-…` de l'adresse de retour (`?paiement=`) après chaque clic : (1) « Annuler » cliqué sur la page périmée d'une tentative déjà close (bouton Précédent) : rien n'est enregistré, le retour affiche l'ancien statut ; (2) rapprochement en échec après « Annuler » (erreur avalée par le contrôleur, journal `Simulateur PaySecureHub (charges) : rapprochement en échec`) : la tentative reste en attente et le « Payer » suivant la reprend (R10). Amélioration possible, non faite : la page du simulateur d'une tentative close pourrait afficher son état au lieu des trois boutons.
- Vérifié : tsc web 0 erreur, eslint 0 erreur, `check:architecture`, `wiki:check`, Vitest syndics / portail copropriétaire / pages publiques / i18n verts, Jest `i18n-*` API verts.

Reste à faire :

- **Recette navigateur du lien gestionnaire au simulateur** (non faite : tests Vitest seulement) ; relecture `code-reviewer` non faite sur l'ensemble de la spec 042 ; rejouer les tests du module sur PostgreSQL réel (Docker était arrêté pour la PR #132), `npm run test:isolation`.
- **Outil d'extraction i18n** : `apps/web/scripts/i18n-migrate.mjs` et `packages/api/scripts/i18n-extract.mjs` déplacent vers `*.orphans.json` les traductions utilisées via `t(variable)` (invisibles). Elles ont été restaurées à la main (47 clés web par langue, 36 clés API par langue) ; la prochaine extraction les déplacera de nouveau et le test de complétude refusera le fichier d'orphelins : corriger l'outil (garder toute entrée dont le texte figure encore dans `src`) avant la prochaine extraction.
- Catalogues déjà fautifs dans `main` : `en/syndic.json` (37 valeurs en arabe), `en/common.json` (5), `en/documents.json` (1) ; la clé « Mode » vaut « Method » alors que `GatewayConfigCard` s'en sert pour Simulateur / Réel.
- Route de disponibilité du paiement en ligne sans `merchantId`, `apiKeyLast4`, `lastTest` ni solde du 5525 (visibles avec `SYNDIC_VIEW` ; l'interface ne lit que `usable`) ; reversements et décision REVIEW n'exigent que `SYNDIC_EDIT` : basse n° 4 de l'audit de la PR #132, toujours à décider.
- Le GET de statut du portail ne revérifie pas le droit SYNDIC (voulu : un paiement lancé doit pouvoir se rapprocher) ; contrat §2 à aligner. Exercice clos : `assertFiscalYearOpenTx` lève un 409, le contrat §0.2 / §1.7 dit 400 : corriger le contrat.
- Mutualiser `isCurrentLotOwner` (dupliqué dans `notifications.ts` et `charge-call-link.ts`) ; `copyToClipboard` existe maintenant dans `utils/copy-to-clipboard.ts` et reste dupliqué dans `InstallmentPaymentLinkButton.tsx` et `OwnerStatementSecureLinks.tsx`.
- Changement de comportement à valider : un succès automatique dont les appels sont déjà soldés passe en REVIEW `CALLS_UNAVAILABLE` au lieu d'être mis en avance ; le gestionnaire peut l'accepter (excédent en avance).
- À trancher par l'utilisateur : WhatsApp `CHARGE_CALL_PAYMENT_LINK_SENT` actif par défaut (le lien de loyer est en opt-in) ; langue du libellé « Payer en ligne » ; numéro du reçu absent du statut public (§3.3) ; règle « lot revendu » ; `TENANT_SETTINGS_EDIT` exigé en plus de `SYNDIC_EDIT` pour la configuration (le rôle Gestionnaire ne la détient pas) ; deux copropriétés peuvent partager un compte marchand ; mode LIVE non validé (le montant BMI inclut-il les frais ? sinon REVIEW à tort).

Pièges :

- Ne pas lancer `prisma format` : il réécrit ~600 lignes du schéma.
- Les tests de page Vitest (`SyndicCharges` complet) prennent 15 à 40 s chacun sur ce poste : `vi.setConfig({ testTimeout: 90_000 })` dans `SyndicChargesPaymentLink.test.tsx` ; un timeout seul ne prouve rien, relancer le fichier seul.
- Dans l'outil Bash de cette session, un heredoc perd un antislash (`\` devient `\`) : écrire les scripts à expressions régulières avec l'outil d'écriture de fichier.
- Pas de colonne `mode` sur `SyndicOnlineCheckout` : le mode affiché vient de la configuration actuelle.

## Branche `ci/deploiement-continu-staging` — 2026-10-16

**État :** prêt à relire — PR ouverte vers `main`, à fusionner par l'utilisateur ; rien n'agit avant la mise en service par le propriétaire
**Dernier commit :** `42707962` correctifs de l'audit de sécurité (+ ce commit de passation)
**Worktree :** `.claude/worktrees/deploiement-continu` (jonction `node_modules` vers le checkout principal)

Fait :

- `.github/workflows/deploy.yml` : staging automatique sur CI verte de `main` (interrupteur `AUTO_DEPLOY_STAGING`), production par « Run workflow » derrière l'environnement `production`, sur le commit du dernier staging réussi. Un groupe de concurrence par environnement.
- `infra/scripts/ci-deploy.sh` : commande imposée des clés SSH (`command=…,restrict`), worker détaché, canal public dédié (`<journal>.public`), journal complet dans `~/ci-deploy-logs/`. Prod : exige un commit déjà déployé avec succès en staging, refuse les retours arrière, sauvegarde et étiquette les images.
- `check-infra.sh` : 18 cas de refus d'arguments. Docs : section « Déploiement continu » de `DEPLOIEMENT.md` (mise en service en 11 étapes), ADR-008, SECURITY.md §8.
- Audit `security-auditor` (1 haute, 4 moyennes, 6 basses) : tout corrigé ou documenté. Simulation Linux réelle (conteneur ubuntu, vrais setsid/flock/tail, faux deploy.sh) : 42/42, dont coupure SSH en plein déploiement, client parti avant le début, file bornée, réécriture du script par son propre `git merge`.

Reste à faire (propriétaire) :

- FAIT le 2026-10-16 par le propriétaire : ruleset « Protection de main » (id 25223655, actif, aucun contournement) : PR obligatoire à 0 relecture, 7 contrôles CI requis, ni force-push ni suppression. Plus aucun push direct sur `main`.
- Fusionner la PR, puis suivre la suite de la mise en service de `DEPLOIEMENT.md` : `sshd`, clés ed25519, `authorized_keys`, `known_hosts`, environnements GitHub, secrets, tests négatifs, premier essai staging, puis `AUTO_DEPLOY_STAGING=true`.
- Rien n'a tourné sur le serveur ni chez GitHub : tout est « non éprouvé ».

Pièges :

- `workflow_dispatch` exécute le fichier de la branche choisie : seule la règle « Deployment branches : main » des environnements protège les secrets.
- Un essai manuel sur le serveur (checkout hors `origin/main`) bloque le déploiement CI : c'est voulu.
- Un changement de `ci-deploy.sh` ne s'applique qu'au déploiement suivant.
- Python lancé par heredoc depuis Git Bash lit le texte en cp1252 : pour une retouche de texte accentué, passer par l'outil d'édition.

## Branche `feat/pwa-mobile` — 2026-10-15

**État :** prêt à relire (PR ouverte sur `main`)
**Dernier commit :** voir `git log` de la branche

Fait :

- PWA installable (modèle : Repetiteur_Maison) : `apps/web/public/manifest.webmanifest`, icônes `public/icons/` (script `scripts/make-pwa-icons.ps1`), `sw.js`, `hors-ligne.html` ; `src/pwa/{register,install}.ts`, bouton `components/pwa/InstallAppButton` (page de connexion + menu utilisateur) ; blocs nginx `/sw.js`, `/hors-ligne.html`, manifeste et `/icons/` dans `infra/nginx/spa.conf`.
- Le service worker ne met JAMAIS en cache `/api`, `/uploads` ni les pages de navigation : seulement `/assets`, `/fonts`, `/icons`.
- Vérifié dans Chrome sur le build de production : service worker activé, bouton d'installation affiché, API non mise en cache. Tests : `src/pwa/__tests__/pwa.test.ts`.

Reste à faire :

- Non vérifié : installation réelle sur Android/iOS, pas de déploiement (staging puis prod via `deploy.sh`, l'image web doit être reconstruite) ; le mode hors ligne réel (coupure réseau) n'a été testé que par test unitaire.
- Pas de notifications push ni de données hors ligne (choix volontaire : données d'agence jamais stockées sur l'appareil).

Pièges et décisions :

- Le checkout principal avait un `node_modules` incomplet ; le worktree `.claude/worktrees/pwa` a ses propres dépendances (`npm ci --ignore-scripts`).
- `npm run i18n:extract` sur `main` réécrit ~14 catalogues (dérive d'autres PR) : seules mes 2 clés ont été gardées.
- Le navigateur intégré de l'app Claude refuse les service workers : tester dans Chrome.

## Branche `feat/export-tableaux` — 2026-10-15

**État :** PR #131 (base `main`), worktree `.claude/worktrees/export-tableaux` (jonctions `node_modules`)
**Dernier commit :** voir `git log` (correctifs d'export, puis cette passation)

Fait :

- Socle `apps/web/src/utils/table-export/`, `primitives/ExportMenu.tsx`, `primitives/Table.tsx`, prop `export` de `DataView` (actif par défaut), champs de colonne `exportable`/`exportTitle`/`exportValue`, `collectAllPages`. Déployé sur 156 fichiers ; classeur des fonctionnalités ; traductions en/ar.
- Les 8 fichiers de test en échec dans la suite complète passent SEULS (`finance/stock` : 51 tests mais 449 s, lenteur préexistante).
- Build OK ; entrée 226 050 o gzip, budget 227 328 o (marge 1 278 o) ; `exceljs` et `jspdf` hors entrée.
- Relecture des lots (agent sonnet, lecture seule) : filtres des `fetchAll`, `exportValue` et `exportable={false}` conformes. Corrigé : export complet de la recherche de contacts (`AdvancedContactSearch`), soldes Débiteur/Créditeur exportés en nombre signé (+ débiteur, − créditeur) avec titre de colonne dédié.
- `NewsletterListsPage` : `exportFetchAll` branché (tous les abonnés de la liste).
- Recette navigateur (instance de démo, web servi depuis le worktree) : Biens en grille, EN, CSV/Excel/PDF — CSV conforme, xlsx valide (nombres typés, en-tête figé, filtre automatique, pas d'actions), PDF 1 page. Collaborateurs en arabe : CSV avec BOM et en-têtes arabes ; PDF → repli impression (toast « Enregistrer en PDF »), aucun fichier.

Reste à faire :

- Non vérifié en réel : export multi-pages (Baux paginé : la base de démo n'a aucun bail ni de liste de plus d'une page ; seuls les tests unitaires de `collectAllPages` le couvrent), page de portail, xlsx/PDF en arabe.
- Les filtres de colonne côté client d'Ant Design ne restreignent pas l'export.
- Passer la PR en prête quand la CI est verte ; ne pas fusionner.

Pièges :

- Le dépôt partage l'instance de démo (`.claude/worktrees/demo`) : une autre session l'a re-synchronisée sur un autre commit et re-semée (autre identifiant d'agence) pendant la recette. Servir le web depuis son propre worktree (API de démo inchangée côté API) et lire l'identifiant d'agence dans les liens du tableau de bord.
- Ports 3300/8800 pris : j'ai utilisé 3310 (web) et 8810 (API, `FRONTEND_URL=http://localhost:3310`).
- En dev, la première importation de `jspdf` fait recharger la page (optimisation Vite) : relancer l'export.
- Ne pas déclencher l'impression en panneau masqué : la boîte native bloque le panneau.
- `apps/web/.env` du worktree (ignoré par git) a servi au lancement ; le laisser ou le supprimer.

## Branche `feat/syndic-ag-en-direct` — 2026-10-15

**État :** prêt à relire — PR https://github.com/bkourouma/immotopia/pull/130, fusion par l'utilisateur
**Dernier commit :** voir `git log` (décisions D1, D3, D7, D13 validées le 2026-10-15)
**Worktree :** `.claude/worktrees/ag-direct`, avec son PROPRE `node_modules` (npm ci, schéma modifié) : pas de jonction à retirer avant `git worktree remove`.

Fait :

- Spec `specs/043-syndic-ag-en-direct/spec.md` (décisions D1–D12 du Pilote, à valider par le fondateur).
- API, web, migration `20261015100000_syndic_ag_en_direct`, wiki des fonctionnalités, revue de sécurité (0 critique/haute ; 1 moyenne + 3 basses corrigées).
- Recette navigateur (`docs/recette/SCENARIO_SYNDIC_AG_EN_DIRECT.md`) jouée sur la démo : 6 anomalies d'écran (BUG-2026-10-15-001 à 006) corrigées dans `7fcbe145` et retestées « passé ». Migration appliquée avec succès sur la base de démo.
- Démo : worktree `.claude/worktrees/demo` sur `7fcbe145`, dépendances propres (réinstallées le 2026-10-15 : la première installation était incomplète, `zod` amputé). Agence de recette « Horizon Syndic Gestion » créée par l'interface dans la base de démo (identifiants de test : `docs/recette/SCENARIO_SYNDIC_MODULES_V2.md` 1.1), copropriété « Résidence Les Flamboyants », 4 lots, 2 AG de recette.

Reste à faire :

- Décisions validées par le fondateur le 2026-10-15 : lien seul suffit (D1), quorum indicatif (D3), décision provisoire masquée au gestionnaire pendant un vote ouvert (D7, fait), téléphone gardé dans la liste des participants (D13).
- Non joué : portail copropriétaire (aucun compte portail dans la démo), boutons de vote en 375 px pendant un vote ouvert, compte rendu Word avec feuille de présence (téléchargement non fait), envoi réel des convocations (démo sans SMTP : « 4 échoué(s) »), `measure:entry`, `test:isolation`, charge du polling sur une grande copropriété.

Pièges et décisions :

- `npm run i18n:extract` supprime des traductions existantes sur ce dépôt (API : 35 clés) et en ajoute des vides : ne pas l'utiliser, éditer les catalogues à la main et relire leur diff.
- Après tout ajout de route API : `npm run ai:catalog` dans `packages/api` (sinon `ai.catalog.test.ts` échoue en CI).
- Ne pas lancer `prisma format` (réaligne ~200 lignes du schéma).
- Recette dans un panneau masqué : l'interrogation se met en pause (`document.hidden`) ; l'agent de recette force la visibilité par JavaScript.
- La base de démo n'avait aucune agence Syndic : le seed des packs a été refusé par l'outil de sécurité ; l'agence a été créée par l'interface avec l'accord de l'utilisateur.

## Branche `fix/docker-modeles-standard` — 2026-10-15

**État :** prêt à relire (PR 135)
**Dernier commit :** voir `git log` de la branche

Fait :

- Modèles Word standard (PR 129) et téléchargements Word syndic (PR 133, avis d'appel `charges/:id/avis.docx`, quittance `quittances/:id/fichier.docx`, convocation `assemblees/:id/lots/:lotId/convocation.docx`) fusionnés dans `main` le 2026-10-15. Le `Dockerfile` ne livrait aucun `assets/` : cette PR ajoute la copie de `assets/modeles_standard`.

Reste à faire :

- Livrer aussi `assets/modeles_documents/*.docx` (baux, reçu, relevé) : fait par la PR 134 (signature électronique, autre session) ; conflit trivial sur le `Dockerfile` attendu entre 134 et 135, garder les deux blocs.
- Déployer le staging (par l'utilisateur) une fois 134 et 135 fusionnées, puis `npm run db:seed:document-templates` pour que le défaut locatif devienne le modèle standard ; ouvrir un document dans Word (jamais fait).
- Limites connues : quittance Word sans tantièmes ni e-mail (le snapshot ne les porte pas) ; convocation sans description par point d'ordre du jour ; pied « Page » du DOCX et libellés PDF arabes en français.

Pièges et décisions :

- `ai.catalog` : toute nouvelle route impose `npm run ai:catalog` (catalog.generated.json).
- Le test `syndics.word-documents` ne compile pas en worktree à cause du client Prisma partagé (erreurs `CapacityKey`) ; il passe en CI.

## Branche `feat/syndic-encaissement` — 2026-10-15

**État :** prêt à relire — commité, poussé et déployé sur le staging (2026-10-15)
**Dernier commit :** fusion de `origin/main` (`37123d68`, #190) dans la branche le 2026-10-27, après `10f2565c` feat(portail-copro) ; PR à ouvrir vers `main`

Fusion de `origin/main` (2026-10-27) — 16 conflits résolus, tous dans le portail copropriétaire :

- Menu copropriétaire resté à plat (choix de la branche) ; `coprop-notifications` et `coprop-messagerie` de `main` y sont ajoutés en entrées directes (`zone: 'more'`). `notifications-menu.test.ts` ne cherche plus ces deux clés sous un groupe « Plus » pour le copropriétaire.
- Page Assemblées : cartes + tiroir de la branche, et bouton « Rejoindre l'AG en direct » de `main` (spec 043) placé **dans le détail** (tiroir), pas sur la carte ; `live-meeting-button.test.tsx` ouvre d'abord le détail. `listCoOwnerMeetings` garde `votableLots`, `liveAvailable` et le décompte avec présences (4e argument de `computeResolutionTally`).
- Fiche « Ma copropriété » : bandeau d'identité de la branche, coordonnées en `ContactDetails` de `main` (lignes vides masquées, `PhoneNumber`).
- Catalogues fr/en/ar : fusion clé par clé (aucune valeur en désaccord), puis `npm run i18n:extract`.
- Vérifié : `npm run typecheck` (0 erreur après `prisma generate` et `npm install`), vitest du portail, de la navigation et des syndics, jest `syndics.coowner-portal` et `routes-inventory`, eslint sur les fichiers touchés. Suite web complète non rejouée.

Fait :

- Portail copropriétaire : sidebar à plat (groupe « Plus » retiré, entrées en `zone: 'more'` pour la feuille mobile). Page Assemblées en cartes 2 par ligne + tiroir de détail ; vote en ligne : `PUT /api/portal/copropriete/resolutions/:resolutionId/vote` (`castCoOwnerVote`, lib/syndics/coowner-portal.ts). Vote ouvert tant que l'AG est PLANNED ou IN_PROGRESS ; seul le votant désigné du lot à la date de l'AG peut voter (`votersAt`) ; aucun décompte avant clôture. Test API : le service de vote partagé est simulé (faux Prisma sans relations imbriquées).
- Menu « Copropriété » (clé `syndics-detail`) retiré de la sidebar dans `navigation/model.tsx` ; ses `activeFor` sont passés à « Copropriétés ». Wiki des fonctionnalités (`npm run wiki:export`, nouvelle route de vote comprise) et clé `syndics-detail` de `menu-catalog.ts` non traités.
- Survol de la sidebar : texte quasi invisible sur le navy. Sélecteurs de survol de `apps/web/src/index.css` renforcés (`.ant-menu-root` + `:not(.ant-menu-item-disabled)`) pour passer devant la règle `:not(.ant-menu-item-selected):hover` d'Ant Design.
- Lots d'une copropriété (2026-10-27, non commité) : `SyndicLots.tsx` lit le barème par type (`getLotTypeRates`, échec silencieux) ; l'alerte « somme des tantièmes ≠ total de référence » et les avertissements de l'API à l'enregistrement d'un lot sont masqués dès que le barème a au moins un montant (`usesLotTypeRates`) ; budgets : le tableau « Répartition des lots » (`SyndicBudgets.tsx`) affiche « A-101 · Appartement » sans tantièmes (libellé local, `formatLotLabel` partagé inchangé), une colonne « Copropriétaires » (`ownersLabel` du lot) et le détail par poste dans une ligne dépliable (bouton +/−) ; la carte a un sélecteur de budget (`allocationBudgetId`, défaut : budget au `createdAt` le plus récent, aussi après création ou « Répartir ») qui remplace le bouton « Voir allocations » (supprimé) et filtre aussi « Campagnes d'appels » (même sélecteur dans les deux cartes ; filtre sur `batch.budgetId`, donc une campagne sans budget n'apparaît plus dès qu'un budget existe ; « Nouvelle campagne » se rattache au budget affiché, « Générer appels » sélectionne son budget) ; tests dans `SyndicsBudgetsPages.test.tsx` (mocks `Card` et `Select` enrichis), bascule vue en recette ; fonds « Fonds travaux » et « Fonds de réserve » (solde 0) et budget « Budget travaux et réserves 2026 » (brouillon, 4 200 000 XOF : ravalement 2 400 000 et provision ascenseur 1 200 000 → Fonds travaux, imprévus 600 000 → Fonds de réserve) posés par l'API ; recette des fréquences de programmation d'appels : « Charges courantes mensuelles » (MONTHLY, jour 1, délai 15, budget « Budget prévisionnel 2026 », 2026-10-01 → 2026-12-31, active ; début reculé du 2026-11-01 au 2026-10-01 parce que « Exécuter maintenant » refuse sans période en cours ; exécutée à la main le 2026-10-27 : période Octobre 2026, 20 appels de 25 000, case « Oct. » du Suivi mensuel à « Dû », prochaine émission le 2026-11-01 par la tâche quotidienne ; les avis ont échoué à l'envoi (`Error EAUTH` e-mail : authentification SMTP refusée en local ; WhatsApp aussi) — pas à cause des adresses `.test` ; journal marqué « envoyé » en base à la demande de l'utilisateur (20 exécutions, 40 `NotificationDelivery`/`UserNotification` passées à SENT, note de simulation retirée à la demande de l'utilisateur), rien n'est réellement parti ; les émissions du 2026-11-01 et du 2026-12-01 échoueront de la même façon tant que le SMTP local n'est pas configuré) — deux programmations actives ne peuvent pas couvrir la même période (409) ; « Charges travaux trimestrielles » (QUARTERLY, jour 1, délai 30, « Budget travaux et réserves 2026 », 2027-01-01 → 2027-12-31, active, jamais exécutée : aucune période en cours avant 2027) ; budget antérieur « Budget prévisionnel 2025 » (APPROVED, 4 800 000 XOF, 5 postes) + programmation « Charges courantes semestrielles 2025 » (SEMIANNUAL, jour 1, délai 30, 2025-01-01 → 2025-12-31) : à la création `nextRunAt` est nul (périodes passées, pas de rattrapage), donc `nextRunAt` posé à 2025-01-01 en base puis deux « Exécuter » : S1 et S2 2025 émises (20 appels de 120 000 chacune, échéance décalée au 2026-11-26), 20 avis refusés par période (SMTP), journal non retouché ; les 20 lots ont payé S1 + S2 2025 (240 000 chacun, VIREMENT, référence `VIR-2025-<lot>`, clé d'idempotence `seed-2025-<lot>`, 2026-10-27, via `POST .../lots/:lotId/paiements` avec `chargeCallIds`) : grille 2025 du budget en « Réglé » (240 cases, à lire avec Exercice = 2025), Octobre 2026 reste « Dû » (25 000 par lot) ; 120 notifications en échec SMTP/WhatsApp (avis d'appel e-mail + WhatsApp, e-mails de quittance) passées à SENT en base à la demande de l'utilisateur, compteurs des deux exécutions à 20 envoyés, aucun envoi réel ; démo d'avance (2026-10-28) : A-101 a versé 100 000 (VIR-AVANCE-A-101, clé `avance-demo-a-101`) pour 25 000 dus → 75 000 d'avance ; appel direct « Tous les lots » `POST .../charges` (applyToAllLots, période 2026-11, 200 000 en EQUAL, échéance 2026-11-30, hors budget donc invisible dans le Suivi mensuel par budget) : A-101 couvert par l'avance (65 000 restants, aucun avis), les 19 autres lots doivent 10 000 ; un lot d'appels vide créé par erreur via `POST .../charges/batch` (« Nouvelle campagne » ne crée aucun appel par lot) a été supprimé en base ; 41 notifications en échec (SMTP) passées à SENT ; les quittances/reçus portent leur propre statut d'e-mail (`SyndicChargeReceipt.emailedAt/emailErrorCode/emailError`, affiché dans l'écran Quittances) : 43 lignes en `SMTP_REJECTED` remises à « envoyé » en base (à refaire après chaque nouvelle émission tant que le SMTP local n'est pas configuré) ; écran Appels de charges (`SyndicCharges.tsx`) : `Select` « Filtrer par budget » (facultatif, `allowClear`, vide par défaut) — `GET .../charges?budgetId=` filtre la liste ET les cartes de synthèse sur `ChargeCall.batch.budgetId` (400 si ce n'est pas un UUID ; un budget d'une autre copropriété ramène 0 appel), les appels sans budget (ex. l'appel exceptionnel direct) ne sont visibles qu'avec le filtre vide ; tests route + page ajoutés, wiki des fonctionnalités non mis à jour ; écran Quittances (`SyndicReceipts.tsx`) : même `Select` « Budget » (vide = tout), `GET .../quittances?budgetId=` : quittance suivie via `chargeCall.batch.budgetId`, reçu R- suivi via les appels soldés par son paiement (`chargePayment.allocations`) ; appliqué à la liste et à l'export, pas à la fenêtre « Imprimer les quittances » ; une quittance d'un appel sans budget (Q-2026-000075, avance sur l'appel exceptionnel) n'apparaît qu'avec le filtre vide ; données de recouvrement (2026-10-28) : deux appels directs hors budget sur 19 lots (A-101 exclu pour garder son avance) — période 2026-08 (échéance 2026-08-31, 20 000 par lot) et 2026-09 (échéance 2026-09-30, 25 000 par lot) ; A-102 à A-108 ont tout payé (45 000, VIREMENT), A-109 à A-112 ont payé août et 10 000 sur septembre (MOBILE_MONEY, références `REC-<lot>`, clés `recouvrement-<lot>`), C-01 à C-03 et P-01 à P-05 n'ont rien payé → écran Recouvrement : 20 lignes, 12 lots en retard, 420 000 dû ; 17 relances (niveaux 1 à 3, e-mail/WhatsApp/SMS), 3 pénalités à 2 % (773,33 chacune, celle de C-02 remise), 2 échéanciers (P-03 et C-03, 2 × 10 000 les 2026-11-15 et 2026-12-15) ; tous les envois en échec depuis le 2026-10-28 (115 notifications, 22 quittances, 17 relances) passés à envoyé en base (`fix-all-sends`, rien d'envoyé) ; appels de fonds (2026-10-28) : `POST .../budgets/7fc4c759…/generer-appels` (« Appel de fonds travaux et réserves 2026 », EXCEPTIONAL, période 2026, 1 période/an, échéance 2026-12-31, 20 appels de 210 000) puis 20 paiements VIREMENT (références `FONDS-<lot>`, clés `fonds-2026-<lot>`, appel désigné ; A-101 a payé 145 000, son avance de 65 000 a couvert le reste et est tombée à 0) → Fonds travaux 3 600 000, Fonds de réserve 600 000 ; ce budget est donc appelé en 2026 (annuel) ET par la programmation trimestrielle 2027 ; envois en échec de nouveau remis à envoyé (60 notifications, 19 quittances) ; démo d'ajustement de fonds : `POST .../fonds/:id/ajustement` {kind EXPENSE, DEBIT, 500 000, « Acompte entreprise de ravalement - façade »} sur le Fonds travaux → solde 3 100 000 (mouvement `MANUAL_EXPENSE`) ; écran Trésorerie (`SyndicFinances.tsx`), tableau « Détail des appels de fonds » : deux `Select` facultatifs — « Filtrer par fonds » (`GET .../charges?fundId=` : appels affectés au fonds (`ChargeCall.fundId`) OU issus d'un budget dont un poste l'alimente ; liste séparée `fundCharges`, les autres tableaux gardent tous les appels) et « Filtrer par copropriétaire » (côté client, sur le libellé du copropriétaire ; options tirées de tous les appels) ; le tableau « Détail des paiements reçus » (tous les paiements de la copropriété, tous appels confondus) a son propre `Select` « Filtrer par copropriétaire » (côté client, indépendant de celui des appels) ; le montant affiché reste celui de l'appel entier, pas la part du fonds ; tests route + page ajoutés, wiki des fonctionnalités non mis à jour ; libellé de lot (`formatLotLabel`) : plus de « · N tantièmes » par défaut, option `{ withShares: true }` conservée pour les écrans d'assemblée (ordre du jour, procurations, convocation) où les tantièmes pèsent dans le vote ; suite complète `src/__tests__/syndics` (79 fichiers) verte après ajout de `listBudgets` aux mocks de `syndic-service` des tests qui montent `SyndicCharges` ; portail copropriétaire de recette (2026-10-28) : propriétaire du lot A-109 (Franck Diomandé, « Résidence Les Palmiers ») avec compte `franck.diomande2@packs.immotopia.test` (mot de passe commun des comptes de test, `PACK_TEST_PASSWORD` dans `prisma/seeds/pack-test-tenants.ts`), créé comme `seeds/pack-history/syndic-fixes-portal.ts` (User + `TenantClient` CO_OWNER + `portalAccessEnabled`), connexion en tapant l'adresse dans le formulaire (le menu des comptes de test ne liste pas les copropriétaires) ; reste dû du lot : août payé, septembre 15 000 en retard, octobre 25 000, novembre 10 000 ; côté gestionnaire : numéros de réception Orange (07 07 07 07 07) et Wave (05 05 05 05 05), paiements déclarés activés (consigne « Indiquez le numéro de votre lot… », capture facultative, alerte 3 jours ouvrés), paiement en ligne PaySecureHub en mode simulateur actif ; aucune déclaration créée (à faire depuis le portail) ; reste à tester : annuel ; Suivi mensuel : page par budget (plus de sélecteur d'exercice ni de « Tous les budgets » ; `Select` Ant Design, mock en `<select>` dans le test), dernier budget créé par défaut, année de la grille déduite par l'API et affichée en `Tag` — `GET .../suivi-mensuel?budgetId[&year]` (`year` facultatif ; avec budget et sans année : année du premier appel du budget, sinon son exercice ; sans budget : année courante ; 404 si le budget n'est pas de la copropriété), filtre sur `ChargeCall.batch.budgetId` : les appels sans lot d'appels (hors budget) ne sont plus visibles dans cette page, et un budget dont les appels couvrent plusieurs années n'en montre que la première ; tests API (route + fake Prisma) et web ajoutés ; wiki des fonctionnalités non mis à jour ; aucune aide sous les champs du formulaire (retirées à la demande de l'utilisateur) ; `LotTable` gagne la colonne « Montant du barème » (prop `lotTypeRates`). Le barème reste appliqué à l'appel de charges « Par type de lot », rien n'est stocké sur le lot. Copropriété « Résidence Les Palmiers » créée en base locale pour la recette (barème 25 000 sur les 6 types, 20 lots : A-101 à A-112, P-01 à P-05, C-01 à C-03, 1 tantième chacun, posés par l'API, chacun avec un propriétaire à 100 % depuis le 2026-01-15 (20 contacts CRM `*@copropriete.test` créés pour l'occasion, accès portail désactivé) ; locataires sur A-101 à A-112 (12 contacts `*@locataires.test`, profil locataire courant + affectation active depuis le 2026-03-01, charges non facturées au locataire ; parkings et caves sans locataire) ; budget « Budget prévisionnel 2026 » (brouillon, 6 000 000 XOF = 12 × 20 × 25 000, 5 postes, clé `GENERAL_SHARES`, posé par l'API) ; la liste « Clé de distribution » du formulaire de budget ne propose pas « Par type de lot » : à traiter si le budget doit suivre le barème). Tantièmes généraux facultatifs à la création (1 par défaut, `DEFAULT_LOT_SHARES` : 0 rendrait le lot inactif ; reste obligatoire en modification) ; l'API et les votes/prorata sont inchangés. Test ajouté dans `SyndicLotsRetouches.test.tsx` (le mock d'antd y reçoit `Form.useWatch`) ; typecheck web, eslint et les tests syndics de lots verts ; wiki des fonctionnalités non mis à jour.

Reste à faire :

- Vérifier visuellement au survol (sidebar et drawer mobile).
- `npm run i18n:check` échoue tant que les deux `common.orphans.json` (non suivis, ar et en) existent : ils portent l'ancienne traduction de « Convocations, ordre du jour et résultats des votes de vos copropriétés. ». Les supprimer une fois relus.

Pièges et décisions :

- Après une fusion de `main`, lancer `npx prisma generate` (paquet api) et `npm install` à la racine : sans cela le typecheck de l'API affiche des centaines d'erreurs trompeuses (modèles de signature, prélèvement).

- Ant Design pose son survol avec cinq classes de spécificité : à quatre, l'ordre d'injection cssinjs tranche.

## Branche `feat/syndic-encaissement` — 2026-10-15

**État :** données posées en base locale, rien de commité (seul `syndic-demo-seed.ts` modifié).

Fait :

- `syndic-demo-seed.ts` accepte `DEMO_ONLY=perles|jardins` et `DEMO_ID_SALT=<hex>` (suffixe des ids fixes, pour une autre agence de la même base) ; `upsertProperty` refuse un bien d'une autre agence.
- Copropriété « Résidence Les Perles de la Riviera » (15 lots, 2023→2026) posée sur l'agence du compte `syndic@packs.immotopia.test` (`4aeeab68…`, id `5e1d1c01-2023-4a6e-9c0f-4aeeab680ba9`). Portail copropriétaire ouvert pour Jean-Marc Ahoua (lots A42, K01, P03), compte `jean-marc.ahoua@packs.immotopia.test`, mot de passe commun `PACK_TEST_PASSWORD`.

- Liste des copropriétés : 2 cartes par ligne (`SyndicsList.tsx`), liens « Voir la fiche » / « Voir les lots » retirés, suppression en icône (`aria-label`) à côté de « Ouvrir la copropriété » (`SyndicateCard.tsx`) ; test adapté, non commité.

- Factures prestataires des Perles (34, dont 24 paiements) posées via `createProviderInvoice` / `payProviderInvoice` (écritures comptables et mouvements de fonds inclus) ; script jetable, non conservé. Le seed de base n'en pose pas.
- Portail copropriétaire, « Mes appels de charges » (`CoOwnerPortal/ChargeCalls.tsx`, `ChargeCallsTable.tsx`) : chaque appel payable porte un bouton « Payer en ligne » (colonne « Paiement », champ de la carte en mobile) qui règle cet appel seul. La colonne « Payer » (cases à cocher), le total sélectionné et le bouton du haut sont supprimés : plus de paiement groupé. Colonne « Lot » = numéro seul. Pas de bouton sur un appel soldé, déjà engagé ou avec paiement déclaré en attente (`isCallPayableOnline`). Le bandeau d'explication du haut (mode démonstration, phrase d'aide, frais, moyens de paiement) est supprimé ; seule l'alerte d'erreur / de reprise du paiement reste, au-dessus du tableau. Nom accessible `Payer en ligne : {{période}}`. Sous « Payer en ligne », second bouton « J'ai payé par mobile money » (`isCallDeclarable` : reste dû, lot connu, aucun paiement en ligne ni déclaration en cours ; visible si la copropriété a ouvert le paiement déclaré) : il ouvre le tiroir de déclaration (`DeclarationForm`, prop `initialCall`) prérempli sur cet appel (lot, appel coché, montant = reste dû si <= plafond), avec un bandeau « envoyez X FCFA à l'un des numéros » et un bouton « Copier » par numéro de réception. La carte « Numéros pour payer par mobile money » (`ReceivingNumbersCard` du portail, supprimée) et son bouton global « J'ai payé par mobile money » sont retirés de la page : la déclaration ne part plus que d'une ligne d'appel (donc plus de déclaration d'avance sans appel ouvert depuis le portail). Le bouton de ligne n'apparaît que si la copropriété a ouvert le paiement déclaré ET que le copropriétaire y a un lot (`declarableSyndicateIds`). Le nom du titulaire n'est plus affiché dans la liste des numéros du formulaire (opérateur — numéro, + Copier ; helpers dans `copy-number.ts`). Nom accessible du bouton de ligne : `J'ai payé par mobile money : {{période}}` ; les tests ciblent le nom exact du bouton global. Tests : `online-payment.test.tsx`, `declared-payment-charge-calls.test.tsx` (124 verts). Rien commité. Piège : modifier un catalogue de langue page ouverte plante le rechargement à chaud (`useLanguage` hors `LanguageProvider`) — recharger la page.
- Barres d'onglets (`components/navigation/WorkspaceTabs.tsx`, partagé par Syndic, Finance, Location › Prélèvements) : quand les onglets débordent (10 onglets sur Finances d'une copropriété), une flèche ronde apparaît du côté où il reste des onglets cachés (début et/ou fin, inversées en RTL, hors ordre de tabulation, libellés « Voir les onglets précédents/suivants ») et fait défiler de ~60 % de la barre ; l'onglet actif lointain est recentré à l'ouverture (la barre seule défile, jamais la page). Tests : `workspace-tabs.test.tsx` (jsdom ne mesure rien : tailles simulées). Vérifié dans le navigateur avec le compte Admin Test Syndic (3 ans) : le navigateur intégré est maintenant connecté en gestionnaire, plus en copropriétaire.
- Prélèvements (onglet Finances › Prélèvements, spec 042 P4) de Résidence Les Palmiers, données de démo posées le 2026-10-28 : compte de prélèvement du syndicat créé par l'API (numéro d'émetteur fictif `DEMO-EMETTEUR-001`, collecte le 10, avis 5 jours ouvrés, seuil 2) ; **12 mandats insérés DIRECTEMENT EN BASE** (MDT-2026-0001 à 0012 : 10 actifs P-01..P-05, C-01, C-02, A-109, A-110 plafonné à 10 000, A-112 ; C-03 brouillon ; A-111 suspendu) avec RIB fictifs CI008 et scans signés PNG fictifs ; **remise de novembre PRL-2026-0002 en brouillon** créée par l'API (collecte 10/11/2026, avis au plus tard le 03/11/2026, C-03 et A-111 listés non retenus), recalculée après la simulation de septembre : 10 lignes, 255 000 FCFA (P-04 et C-02 à 45 000 car leur août rejeté revient). Piège : `DIRECT_DEBIT_IBAN_KEY` est vide dans le `.env` local (accès `.env` refusé à l'agent par règle de refus) : les IBAN de ces mandats sont chiffrés avec une clé jetable perdue, donc ILLISIBLES par le serveur — « Télécharger l'autorisation (PDF) » et le fichier de remise échouent ; la création d'un mandat par l'écran échoue aussi. Pour tout faire marcher : ajouter une clé (`openssl rand -base64 32`) au `.env`, relancer l'API, révoquer ces 12 mandats et les recréer par l'écran. Ne pas valider la remise après le 03/11/2026 (date limite de prénotification) ; la valider envoie des avis par e-mail.
- Simulation du cycle de septembre 2026 (retour de banque), posée le 2026-10-28 : **remise PRL-2026-0001** « Déposée à la banque » (collecte 10/09/2026, 7 lignes P-01..P-05, C-01, C-02, appels d'août, 140 000 FCFA) insérée EN BASE (l'API refuse une date passée ; lignes à `activeKey` nul pour ne pas bloquer la remise de novembre ; mandats P et C antidatés au 20/08) ; puis constats faits PAR L'API avec les vraies règles : 5 réglées (P-01, P-02, P-03, P-05, C-01 : paiements « prélèvement », reçus, quittances, appels d'août soldés) et 2 rejetées (P-04, C-02, code PROV « Provision insuffisante », compteur de rejets à 1 chacun). Ligne d'historique « retour-banque-septembre-2026.csv » (2 lignes lues, 1 réglée, 1 rejetée) insérée EN BASE avec une empreinte fictive (SHA-256, pas le HMAC de l'appli) et rattachée aux lignes 5 et 7 (`returnSource` IMPORT) : l'import réel (`/retours/appliquer`) échoue sans `DIRECT_DEBIT_IBAN_KEY` (l'aperçu marche). Les envois de reçus en échec local ont été marqués envoyés (script de la session). Limites : « Télécharger à nouveau le fichier » échoue (IBAN illisibles) ; le résumé « Avis de prélèvement » du détail affiche 0 alors que les lignes sont « Envoyée » (compteurs des lignes en attente seulement).
- Remise de novembre PRL-2026-0002 : validée par l'utilisateur dans son navigateur (avis en échec en local), puis passée EN BASE à « Fichier produit » (exportCount 1, fichier non réellement produit) avec ses 10 avis marqués « Envoyée » le 2026-10-28, car « Produire le fichier » échoue sans `DIRECT_DEBIT_IBAN_KEY`. Écran : boutons « Marquer comme déposée à la banque », « Tout constater réglé », « Constater le règlement/rejet » visibles ; mais un constat exige une date entre la date de prélèvement (10/11/2026) et aujourd'hui : il sera refusé avant le 10 novembre (la septembre PRL-2026-0001 montre le retour complet). « Télécharger à nouveau le fichier » échoue toujours.

Pièges :

- Sans `DEMO_ID_SALT`, lancer le seed sur une autre agence déplaçait le bien support (upsert par id) ; réparé, garde ajoutée.

## État courant (pilote) — 2026-10-13

Toutes les branches qui avaient une section ici sont fusionnées dans `main` ;
leurs sections ont été retirées (historique : `git log`). Ce qui suit est ce
qui reste vrai et ouvert.

### Dépôt et environnements

- `main` = `7effd904` (PR #121, #124 et #125 fusionnées les 2026-10-13 et 14). PR ouverte : #126 (brouillon), voir ci-dessous.
- Staging (app.immotopia.cloud) : code identique à `main`. Le serveur est sur `90de4895` ou plus récent ; depuis, seuls des tests et des docs ont changé, exclus des images par `.dockerignore`. Seed « 3 ans » passé le 2026-10-11. `/health` OK vérifié le 2026-10-13.
- Déploiements : la protection automatique de l'outil refuse aux agents toute commande SSH sur ce serveur (il héberge aussi la production). Ils sont lancés par l'utilisateur : `git fetch && git merge --ff-only origin/main && ./infra/scripts/deploy.sh staging` dans le checkout du serveur.
- Production (clients.immotopia.cloud) : à jour de `0d918d30` depuis le 2026-10-19 (lots 040/041 et suivants compris). Ne pas déployer sans décision ; voie normale : workflow « Déploiement », environnement prod, approbation du propriétaire. Cycle : `backup.sh prod`, étiquette `avant-AAAAMMJJ`, `deploy.sh prod` sur le même commit que le staging ([DEPLOIEMENT.md](DEPLOIEMENT.md)). Relire avant la prod les migrations d'audit, de patrimoine et de réécriture des paiements Syndic (sauvegarde de base avant).
- PR #126 `fix/recette-operateur-integre` (brouillon), poussée le 2026-10-14 : 9 commits de la recette Opérateur intégré (2026-10-03 ; invitations, admin, navigation par permissions, biens, propriétaires, CRM, locatif), fusion de `main` (`d21a7145`, 16 conflits résolus : catalogues par union des clés, StatusTag, permissions-labels, menu-catalog, role-controller), puis correctifs des relectures (`32d1e156`). Travaillée dans le worktree `.claude/worktrees/oi-integration` (branche locale `integ/recette-oi`, jonctions `node_modules`). **Décisions produit en attente avant fusion :** (1) `useMenuAccess` masque côté web tout menu sans permission, même si l'agence l'a ouvert explicitement dans « Rôles et menus » (contredit Q14 du lot 040 et le commentaire de `PERMISSION_GATED_GROUPS`) ; (2) `MENU_REQUIREMENTS` Finance retire par défaut « Caisse et trésorerie » et « Reversements » aux rôles sans droit financier ; (3) `feeTermsApplyToAllocation` : les encaissements antérieurs aux conditions d'honoraires n'en reçoivent plus jamais (rattrapage `freezeManagementFees` à prévoir). Migration `20261014090000_comptable_lecture_locatif` à appliquer au déploiement. Sauvegarde brute du travail finance non commité de `port-oi` : branche distante `wip/port-oi-finance` (30 fichiers, non vérifiée). Distincte de `origin/test/recette-operateur-integre` (17 commits hors `main`, non fusionnée).
- Autre branche non intégrée : `origin/feat/sms-lot-1` (fondations SMS, fournisseur Orange CI, sans PR). À reprendre ou archiver.
- Worktrees restants sous `.claude/worktrees/` : `oi-integration` (PR #126), `port-oi` (ancien emplacement de la branche, travail finance non commité sauvegardé dans `wip/port-oi-finance`), `recette-packs` (354 fichiers de recette hors dépôt, ne pas le supprimer avec `--force`), `w4-recette`, `w5-recette` (recettes, modifications non commitées), `wiki-patrimoine` (modifications locales du classeur). Les autres ont été supprimés les 2026-10-13 et 14.
- Nettoyage git à décider : branches distantes déjà fusionnées (`feat/controle-stock`, `feat/inventaire-whatsapp`) et branches de passation périmées (`docs/handoff-reprise-2026-09-29`, `docs/spec-fournisseur-sms`, `chore/i18n-syndic-orphelins`, `docs/wiki-fonctionnalites`, anciennes `00x-*`, `salvage/*`, `archive/*`). `HANDOFF_PLAN_2026-09-29.md` est un plan périmé à archiver.
- Fichiers locaux volontairement non commités : `.claude/launch.json` (entrées de recette `rec-*`, `*-oi`, `rec-wa-*` vers des scripts du scratchpad ; ne pas les commiter) et `docs/ImmoTopia_Wiki_Fonctionnalites.xlsx` à la racine de `docs/` (copie périmée ; le classeur de référence est `docs/fonctionnalites/ImmoTopia_Wiki_Fonctionnalites.xlsx`).

### Déploiement et exploitation

- `assets/` est absent des images Docker (DOCX de baux et quittances, import de gabarits, absents des sauvegardes). Sur le staging, « Générer un contrat » et le téléchargement des quittances du jeu de démonstration ne marchent pas, et `document_templates` reste vide. Ne pas promettre ces documents à un client avant correction (tâche à part ; « Non résolus » de `DEPLOIEMENT.md`).
- Points ouverts de `DEPLOIEMENT.md` : `TENANT_GUARD_MODE` en `warn` (le staging est en `SUBSCRIPTION_ENFORCEMENT=enforce` depuis le 2026-10-03, la garde tenant non) ; Postgres de la prod publié en boucle locale sans usage ; images de base non épinglées ; staging public avec panneau de démo ; scripts `seed-demo-*` non gardés ; géographie CI et fiscalité en `A_VALIDER` ; activation de l'e-mail = adresse vérifiée exigée à la connexion.
- Non éprouvé : restauration réelle d'une sauvegarde, retour arrière par étiquette d'image, rclone, mode `LIVE` de PaySecureHub, rotation locale de `pull-backups.sh`.
- Tâches du propriétaire : `PLATFORM_ISSUER_ADDRESS` et `PLATFORM_ISSUER_PHONE` (factures d'abonnement) ; PaySecureHub en `LIVE` ; stockage distant chiffré (rclone, `BACKUP_RCLONE_REMOTE` dans la crontab ; la copie du poste n'est qu'un complément) ; chiffrer le disque du poste ; supprimer sur le serveur les copies `immotopia-prod.env.bak-*` et `.avant-*` (elles contiennent des secrets) ; tester sur la prod un vrai « Mot de passe oublié » et une vraie connexion Google (écran de consentement à publier « En production »).
- Production, agence AYOU CONSULT : la première invitation administrateur a expiré le 2026-10-07 sans acceptation ; la seconde (2026-10-08) expire le 2026-10-15 à 14:33 UTC. Acceptation non revérifiée depuis le 2026-10-08 ; renvoi éventuel à décider par l'utilisateur.
- Staging, après le déploiement des lots 040/041 : couper les menus hors stock des rôles Magasinier et Chef de chantier (écran Menus, « Toutes les agences (défaut) »). Recette navigateur de l'écran Menus à rejouer sur la version « défaut + surcharge » (faite le 2026-10-04 sur l'ancienne version).
- Mise en service Meta (WhatsApp, `DEPLOIEMENT.md`) et choix de la vision (Gemini ou OpenRouter et sa clé), par le fondateur.
- Seed « 3 ans » : ouvrir les comptes `<pack>-3ans@…` dans un navigateur (par l'utilisateur ou en local : un agent ne saisit pas de mot de passe sur le staging). Le rendu des écrans n'a été recetté qu'à l'API. Les profils « 6 mois » ne reçoivent pas les compléments.
- Nettoyage local : conteneur `immotopia-stock-test` et bases `immotopia_recette_wa`, `immotopia_wa_iso`, `immotopia_rec_*`.

### Produit et décisions métier

- Signature électronique (2026-10-16) : spec `specs/044-signature-electronique/` ; S0-S4 (noyau, bail, mandats, état des lieux, compromis) fusionnés dans main (PR 127). Lots S5-S7 sur `feat/signature-s5-s7` (PR ouverte, non fusionnée) : S5 écran global « Signatures » (`/tenant/:tenantId/signatures`, liste paginée `GET /api/signatures` + `/summary`, relance/annulation/téléchargement, tiroir de détail) et rappels automatiques J-3/J-1 (`SIGNATURE_REMINDER_DAYS_BEFORE`, événement `REMINDER_AUTO`) ; S6 prestataire externe Yousign v3 provisoire (`SIGNATURE_PROVIDER=yousign`, webhook `POST /api/public/signature-provider/yousign` à HMAC, fin de signature, preuve `?variant=evidence`) ; S7 canal SMS (`SMS_PROVIDER` disabled|log|orange, contact CRM requis et numéro identique au contact, indicatifs `SMS_ALLOWED_DIAL_CODES`, plafond `SIGNATURE_SMS_DAILY_LIMIT`). Audit sécurité fait (0 critique/haut), points moyens corrigés. Décisions : Yousign est NON qualifié par défaut (`YOUSIGN_SIGNATURE_LEVEL=electronic_signature`) donc le compromis reste refusé tant que `SALE_AGREEMENT` est dans `SIGNATURE_PROVIDER_REQUIRED_KINDS` et que le niveau n'est pas avancé/qualifié (avis juridique requis) ; quotas par pack provisoires (Agence 20, Syndic 50, Promoteur 20, Intégré 100) et extension « bloc de 50 » non vendable (prix à fixer). Reste : comparaison de prestataires et avis juridique ; recette sandbox Yousign (coordonnées du champ, PDF ou ZIP, preuve à activer auprès du support, date de signature) ; recette réelle Orange CI ; unicité `(providerId, providerRef)` (migration) ; marqueur `REMINDER_AUTO` écrit après l'envoi (renvoi possible après plantage) ; consentement SMS absent du CRM ; entrée de menu Signatures sans contrôle de fonctionnalité ; écrans catalogue/achat de l'extension ; liens de l'écran global vers état des lieux et mandat de gestion ; les 4 migrations de signature jamais appliquées sur une base de test (`test:isolation`, `signature.db.test.ts` jamais exécuté) ; masquage du jeton dans les vhosts nginx (DEPLOIEMENT.md) ; LibreOffice/Docker réels ; rendu des PDF et navigateur (mobile, tactile, arabe) jamais vus. Pièges : noms arabes imprimés en « ? » dans les PDF ; l'extracteur i18n ne voit pas « signatures électroniques ce mois-ci » (tableau) ; le hook de commit refuse `no-control-regex` (utiliser `lib/signature/text.ts`) ; ne jamais retirer une jonction de worktree avec `git worktree remove` ni `rd /s` (incident du 2026-10-16 : le checkout principal a été vidé via les jonctions node_modules) ; `ai.write-plan.test.ts` échoue (6 tests, hors signature).
- Signature électronique, intégration (2026-10-16) : spec renumérotée 044 (043 = AG en direct Syndic ; migrations SQL non retouchées) ; #134 et #136 fusionnées dans leurs bases, S2-S4 ramené dans la branche de la PR 127 (avance rapide `92db7438`) ; `main` fusionné dans la PR 127 (`2639cd4d`, 17 conflits : catalogues i18n réunis — la branche avait perdu 34 traductions API, remises —, wiki fusionné à trois voies, code réuni). Reste : CI de la PR 127, puis fusion. Points : deux migrations au même horodatage `20261015100000` (`signature_enums` et `syndic_ag_en_direct`, indépendantes, ordre alphabétique) ; `prisma generate` du `node_modules` partagé du checkout principal interrompu en EPERM (moteur verrouillé par un serveur) : le relancer serveurs arrêtés ; `@types/archiver` absent du `node_modules` partagé (`npm install` à la racine). Une fusion abandonnée de `main` traîne dans `.claude/worktrees/sig-spec` (base périmée `80da0ba7`) : à abandonner par son auteur.
- Paiement mobile des copropriétaires (2026-10-15) : plan proposé en conversation (lots M0–M6, spec à créer en `specs/042-syndic-paiement-mobile/`), rien de codé, aucune branche. Décisions de l'utilisateur du 2026-10-15 : un compte marchand PaySecureHub PAR COPROPRIÉTÉ (pas celui du cabinet, aucun repli vers lui) ; appels entiers seulement (pas de montant libre) ; frais selon le réglage `feesPaidBy` de l'agence ; lien « Payer cet appel » sans connexion dans les avis et relances inclus dans la livraison (M6). Reste à valider : le compte comptable du solde PaySecureHub de la copropriété et l'écriture de reversement vers le 521. Faits d'ancrage : `OnlinePaymentCheckout` est lié en 1-1 à `RentalPayment` (inutilisable tel quel) ; `ChargePayment` n'a ni clé d'idempotence ni référence fournisseur unique ; le portail `/api/portal/copropriete` échappe au garde d'abonnement ; point d'écriture unique `recordLotPaymentTx` (`lib/syndics/charge-allocation.ts:374`).
- rec040-01 (chantier transverse, non fait) : un magasinier qui saisit l'URL d'une page financière voit une erreur générique au lieu d'un refus. Le web ignore les permissions (`useAuth` ne porte que `globalRole`) et `DataView` ne reçoit qu'un texte. Pistes : exposer les permissions dans `/auth/me`, ou faire passer le 403 jusqu'aux 37 pages financières. Même cause : boutons d'écriture visibles pour un rôle en lecture seule, bouton « Exporter en CSV » du journal d'audit réservé aux `SUPER_ADMIN`.
- Lot 041 : R8.3 non vérifié (la file « À traiter » de l'Accueil prend 4 alertes par source, l'alerte `FIELD_COUNT_CLOSED` sans écart peut manquer) ; cosmétique : « Rien à afficher pour le moment. » sous « Cette alerte est introuvable. ».
- Décisions métier à valider : consolidation et export patrimoine limités aux biens détenus en propre ; comptes 165/758 pour le dépôt de garantie, 411/7083 en gestion directe, 450 sans écriture d'émission d'appel ; libellé juridique de la clause de pénalité ; préavis de bail (3 mois habitation, 6 mois commercial), « FCFA » en dur dans les modèles, texte « par jour de retard » ; liste des statuts fonciers et relecture juridique (conditions d'utilisation, conservation des données par pays, mention « indicatif, non vérifié par ImmoTopia ») avant l'ouverture publique de l'espace particulier ; plafond de surface de l'import (500 000 m²) ; date d'exigibilité de la taxe foncière par pays.
- Anomalies de recette des packs restées ouvertes (`docs/recette/packs/ANOMALIES.md`) : 074 (modèles de contrat de vente Promoteur), 091 (modèles de documents Syndic), restes de traduction 067/093/097/098/100, 095 (libellé du verrou manuel). Questions produit : l'assistant d'un pack Promoteur n'annonce aucune capacité chantier/vente ; pas de champ honoraires dans le mandat de gestion ; colonne « À échoir » de la Balance âgée supérieure au solde (définition à confirmer) ; DEP-289FBAB5 en double au journal Pro ; sélecteur de bien Performance limité à 100 (BUG-2026-10-01-001) ; valeur marchande non rafraîchie (-002) ; noms de biens de recette avec U+FFFD à ressaisir.
- Patrimoine, vague C encore à livrer : vue Groupe, export de ratios, dossier bancaire et déclaration fiscale, multi-devises, démembrement (plan : `docs/architecture/PLAN-PATRIMOINE-FEUILLE-DE-ROUTE.md`). Lots 5 (exports de la situation patrimoniale) et 6 (paramètres fiscaux par IA, validation personnelle, `TaxParameter` global à porter par tenant) de l'espace particulier non faits.
- Patrimoine, décisions ouvertes : espace particulier (navigation et liste blanche `particulier-routes.ts` sans les lots patrimoine récents ; routes patrimoine laissées sous `PROPERTIES_*`) ; une agence qui perd le pack PATRIMOINE peut encore lire les accès partagés ; raccourci `INSURER_NOTIFIED` vers `SETTLED/REJECTED` ; checkout en `REVIEW` et échéances `DRAFT` (lien de paiement) ; vraie action « marquer prêt » (BUG-2026-10-01-006) ; modèles `.docx` de bail déjà semés gardant l'ancien texte ; arriérés au mois 1 du plan ; `consentWhatsapp` à `true` par défaut en base (pas un vrai consentement) ; bien client sous mandat actif ; un bien hors table d'indivision compte pour 0 % dans les totaux du portail.
- Recettes patrimoine jamais jouées : e-mails d'alerte quotidiens, cas `REVIEW` du paiement, accès partagé expiré, arabe sur « Accès partagés », mobile et RTL de la vague A, paiement mobile money réel (simulateur seulement), réserves cosmétiques de la page publique à 375 px et de « Dernière consultation » à 1920 px. Plan de test manuel des packs Patrimoine (création, passage au Pro, barrière en `enforce`, cumul) jamais rejoué en interface.
- Syndic : la clôture complète d'exercice (report à nouveau, ouverture N+1) n'existe pas ; scénario `docs/recette/SCENARIO_SYNDIC_ESSAI_EXERCICE_COMPLET.md` jamais joué sur la démo. Cause réelle des avis d'appel non envoyés en prod non vérifiée. Pagination « 1–3 sur 3 » non traduite (branche `fix/pagination-i18n` fusionnée dans `main` ; rendu non revérifié dans un navigateur). Les images de marque déjà en 3000 px sont à réimporter.
- Baux : un second contrat sur le même bail est numéroté `<bail>-A2`, `-A3`… sous verrou.
- Défauts de l'application constatés par le seed « 3 ans », non corrigés : `property-quality-service.ts:134` (`field.name.split`, 500 sur tout terrain) ; `Penalties.tsx` lit `adjusted_amount` que l'API ne renvoie pas ; `getTimeSeries` du tableau de bord CRM (semaines futures, dates par `updatedAt`) ; tableau de bord du syndic sans « en retard » dérivé ; `GET /syndics/mandants` et `/rental/installments?status=<invalide>` répondent 500 au lieu de 400 ; `/maintenance/admin/vendors` lit `service_providers` ; `listProperties` masque un bien CLIENT dont le mandat n'est plus actif ; `getPatrimoineOverview` compte les loyers de tous les baux actifs ; l'onglet abonnés d'une liste dynamique lit `newsletter_subscribers` ; le service de salaires crédite toujours la caisse par défaut ; la balance âgée ne lit que les baux ; `createTransfer` numérote par ordre de saisie ; `JournalType` sans achats, ventes, OD ; quotas `ACTIFS` et `PHOTOS_INVENTAIRE` affichés en dépassement et essai à +5 ans (voulu ou hors périmètre ?) ; `rental_refunds`, `crm_notes`, `communications` sans route ni écran.

### IA (ImmoCopilot)

- Cache de prompt Anthropic (`lib/ai/providers/anthropic-provider.ts`, coupe-circuit `AI_PROMPT_CACHE=off`) jamais vérifié en réel : contrôler `cache_read_input_tokens > 0` dans le journal `debug` du staging. Le préfixe doit dépasser le minimum cacheable du modèle (512 jetons sur Opus 5.5), sinon rien n'est mis en cache, sans erreur.
- OpenRouter jamais appelé en réel avec une clé (`OPENROUTER_API_KEY` à poser dans `packages/api/.env`) ; le comportement des `tool_calls` dépend du modèle ; cache du réglage de 30 s par instance. Réglage `fake` possible dans la base locale : le remettre sur `disabled` ou `openrouter`.
- Écritures du Copilote : « Approuver et exécuter » jamais exercé sur un `PUT` de bien (on ignore s'il conserve les autres champs). Seules 11 routes ont une validation à sec (`lib/ai/gateway/write-validators.ts`) ; ~340 écritures sont `unchecked` (~15 min par route : contrôleur, schéma exporté, entrée, test de parité). Faux accept connu : bail avec `startDate: ''`. Messages Zod personnalisés encore en anglais. 6 GET sans permission connue (volontaire). Gardes de routeur à faire remonter dans `permissionsOf`. Ces changements sont sur le staging (code identique à `main`).
- Liste des anciennes conversations (décision : stockage serveur) non faite : plan écrit, migration Prisma, routes, rétention, revue de sécurité, UI en PR séparée. Même défaut `t()` évalué à l'import ailleurs (`home/dashboard-viz.ts`, tables de statuts maintenance, portails, finance ; ~90 fichiers) : un changement de langue à chaud ne les retraduit pas. Ajouter `GET …/syndics/:syndicId/lots/:lotId` ou classer `paiements/apercu` en lecture. Limiteurs de débit en mémoire par instance (ImmoCopilot, renvoi de convocation) ; `connection_limit` à dimensionner. Vrai micro et rejeu navigateur de la désactivation (dernier admin) et du PNG au nom accentué.

### Sécurité, audit et dette technique

- Journal d'audit : activer la purge (`AUDIT_PURGE_ENABLED`, `false` par défaut) seulement après validation de la rétention (24 mois agence, 60 mois plateforme). Les scellés sont dans la même base : ancrer la tête de chaîne hors base (RUNBOOK ; aujourd'hui un log à recopier). Restent : `AI_ACTION_EXECUTED` asynchrone, événements d'authentification non câblés (Google, rafraîchissement, demande de réinitialisation, e-mail inconnu), lignes `LATE_ROWS` non rescellées.
- `npm run test:isolation` jamais rejoué sur l'ensemble depuis les dernières intégrations (pas de `DATABASE_URL_TEST` sur le poste).
- Deux ADR numérotés 005 (`environnements-staging-production` et `patrimoine-multi-actifs`) : renuméroter l'un. L'ADR-006 est l'audit à deux niveaux.
- Lint API : 1 erreur locale `no-irregular-whitespace` (`src/lib/audit/platform-audit-csv.ts:70`, BOM littéral à remplacer par l'échappement) ; verte en CI. Le backend garde des erreurs TypeScript préexistantes (dont `archiver`) : ne pas en ajouter.
- Budget d'entrée du web (`npm run measure:entry`, 229 376 octets gzip depuis le 2026-10-18, relevé quatre fois en trois semaines) : alléger l'entrée de façon structurelle (routes et menus du patrimoine, moteur de formulaires d'Ant Design via `ConfigProvider`). Toujours remesurer avant de pousser du web.
- Classeur des fonctionnalités : les annotations « À vérifier (en développement, PR n°X non fusionnée) » ajoutées pour les PR aujourd'hui fusionnées sont à retirer s'il en reste.
- Test web instable, non élucidé : un échec isolé du test « gabarit » de l'import patrimoine après 22,8 s en local (piste non prouvée : premier chargement d'`exceljs`). Les 4 tests `ai.write-plan` « miroir du front » n'échouent que sous Windows (CRLF).

## Pièges durables

Worktrees et Git :

- Retirer les jonctions `node_modules` avec `rmdir` AVANT tout `git worktree remove` (incident du 2026-09-27 : un `remove` a vidé `apps/web` et `packages/api` du checkout principal). Un worktree sans jonction ni `npm ci` casse le hook de commit.
- Un worktree à schéma modifié a son propre `npm ci --ignore-scripts` puis `npm rebuild bcrypt` (sinon `routes-inventory` ne démarre pas) et `npm rebuild lefthook` (Windows peut bloquer `lefthook.exe`).
- `npx prisma generate` après tout `git merge main` qui change le schéma (sinon ~300 erreurs `tsc`). Il échoue en EPERM tant que l'API ou un Jest orphelin tourne : les arrêter d'abord (chercher les `node.exe` du worktree).
- `git checkout --theirs` pendant une fusion = version de `main`. Les modifications d'un agent non indexées avant `git commit` ne sont pas dans le commit.
- Hooks : une commande qui mêle `push` et `main`, ou `--forceExit`, ou `git fetch origin main` avec un push, est refusée : séparer `git push` et `gh pr create --base main`.
- `preview_start` lance dans le checkout principal, pas dans un worktree : lancer API et web à la main depuis le worktree. Un shell d'arrière-plan est tué au bout de quelques minutes : `Start-Process` détaché.
- `core.autocrlf=true` : `git status` marque parfois `M` sans changement réel. `git diff --numstat` ou `git hash-object` contre `git show HEAD:<f>` tranchent.
- Git Bash : `MSYS_NO_PATHCONV=1` (sinon `-w /repo/...` est converti en chemin Windows) ; `chmod 600` sans effet sur NTFS ; `BACKUP_DIR` en `C:/...` fait lire `tar` comme un hôte distant : chemins POSIX.
- Fichiers en CRLF (tests, pages) : un remplacement scripté en `\n` échoue en silence. Préférer l'outil Edit.
- Disque D: presque plein : surveiller avant un `npm ci` ou un build.

Tests :

- Ne jamais lancer Jest et Vitest en même temps, ni pendant un build. Sous charge : délais en cascade, workers tués (SIGKILL), 4 à 11 échecs sans rapport. Relancer le fichier ou le lot seul avant de conclure à une régression. Instables connus : `copilot-root` (Ctrl+J), import patrimoine, `land-detail`, `CreateTenantDrawer`, `PropertyPatrimoineTab`, stock-inventaire.
- Jest : chemin du fichier AVANT `--selectProjects` ; `routes-inventory` et `route-features` sont dans le projet `api-app`. Un filtre `whatsapp` correspond au nom du worktree `inventaire-whatsapp` et lance toute la suite.
- Vitest 2.1.9 n'a pas `--repeat` (option `{ repeats: N }` dans une copie temporaire). Le filtre `-t` ne retrouve pas un nom à apostrophe typographique passé par le shell Windows : filtrer sur un mot ASCII. Pour simuler la CI : `start "" /affinity 0x1 /wait /b cmd /c npx vitest run …` épingle sur 1 cœur.
- Un événement clavier envoyé juste après `findBy*` sur un composant dont l'écouteur est posé dans un `useEffect` a une fenêtre de course : renvoyer l'événement dans un `waitFor`. Pour un état intermédiaire (fenêtre montée puis préremplie), attendre la disparition de l'état par défaut.
- Un fichier de test sans `import`/`export` est un script global : deux fichiers qui déclarent le même `type Row` entrent en collision TS2300 dans un même run ts-jest. Mettre `export {}` ; avant de re-corriger, vérifier `git log` sur `provision-subscription-cli.test.ts` et `subscription-provisioning-service.test.ts`.
- Tests dépendant de l'horloge : ne pas écrire de dates en dur (un test a cassé toute PR à une date passée). Un test qui charge `config/env.ts` relit le `.env` local : mocker `dotenv/config`.
- `test:isolation` : base dédiée `DATABASE_URL_TEST` ; la suite `audit-integrity` tourne après, séparément (elle désactive un déclencheur) ; `signup-guard.integration` échoue si `DATABASE_URL_TEST` est posé sans `TEST_DATABASE_URL` hors du lanceur. Postgres local à 100 connexions quand plusieurs seeds tournent en parallèle ; `DROP DATABASE` peut être refusé par la protection de l'outil : créer une base numérotée.
- Un test web qui lit du texte rendu attend le rendu (`findAllByText`), pas seulement l'appel du service ; année courante, jamais 2026 en dur ; un `waitFor` qui attend une vraie bascule de langue passe `{ timeout: 8000 }`.
- `Space` d'Ant Design 6 donne aux enfants d'un fragment une clé par position : un bloc qui change de place perd son état ; lui donner une `key` fixe.

Traductions et classeur :

- `npm run i18n:extract` : orpheline des traductions (à restaurer à la main depuis les `*.orphans.json` ou une sauvegarde : 32 clés côté API à chaque passage, dont les messages `OWN_ASSETS_ONLY` et « pack Patrimoine »), réécrit les fins de ligne de ~30 catalogues et supprime des clés d'autres lots, orphelinise les clés à variable (`t(variable)`). Ne commiter que les catalogues au vrai diff ; ne jamais retrier les JSON à la main. Ne PAS le lancer pour le périmètre ImmoCopilot. Un `*.orphans.json` non commité fait échouer `i18n-catalogs-completeness.test.ts` en local.
- Classeur `ImmoTopia_Wiki_Fonctionnalites.xlsx` (binaire) : en conflit, ne pas prendre un camp entier. Repartir de la version de `main`, réappliquer ses lignes par clé stable (Module, Fonctionnalité, Sous-fonctionnalité), puis `npm run wiki:export`. Après un `insert_rows` openpyxl : refaire les fusions de cellules et mettre à jour `ref` ET `autoFilter.ref` de la table `SousFonctionnalites`, sinon `wiki:check` sous-compte.
- `HANDOFF.md` est réécrit par presque chaque PR au même endroit : en cas de conflit, repartir de la version de `main` et y replacer sa propre section ; relire `grep -n '^## Branche'` avant de pousser (intitulés en double).

Application et données :

- Une nouvelle route de tenant se classe dans `lib/subscription/route-features.ts` (sinon avertissement « unclassified tenant route ») et passe `routes-inventory` ; après tout changement de routes : `npm run ai:catalog`. Une route utile à un espace PARTICULIER s'ajoute à `particulier-routes.ts`.
- `AuditLog` : le déclencheur d'immuabilité refuse UPDATE/DELETE ; la purge passe par `audit_logs_purge` (180 jours minimum, partitions scellées) ; une clé d'action hors catalogue est écrite `PLATFORM_ONLY` ; toute lecture agence passe par `getTenantAuditLogs`.
- Le `.env` ne s'écrit pas depuis un agent (règle de refus) : configurer une base locale jetable par variables d'environnement. `OPENROUTER_API_KEY` vide est refusé par `env.ts` : ne pas poser la variable. `db:seed:catalog` sans `--missing-only` écrase les prix et plafonds ajustés.
- La connexion nettoie le mot de passe avant de comparer (`sanitizeString`) : le seed du super-admin refuse les mots de passe contenant `<`, `>`, `javascript:`.
- Seed « 3 ans » : l'image `immotopia-saas-api-migrate` est nettoyée après un déploiement ; la reconstruire avant un nouveau seed (profil `tools`, service `migrate`, voir `DEPLOIEMENT.md`). Le mot de passe de test des comptes de pack est PUBLIC : staging seulement. Aucune campagne newsletter en statut SCHEDULED (le job du staging l'enverrait). Le seed coupe SMTP et SMS.
- Une image web est propre à un environnement (`VITE_*` figés au build) : on promeut un commit, jamais une image. Un `STACK_NAME` ou un port hérité du shell est ignoré par les scripts d'`infra/`. `check-infra.sh` échoue sur le serveur (chemin du checkout dans le rendu compose) : faux positif. Recréer le conteneur API efface ses journaux.
- Déploiement (par l'utilisateur) : `ssh alliance` (port 2222), checkout `/home/deployer/immotopia-saas`, `nohup ./infra/scripts/deploy.sh staging > journal &` (~8 min) ; lire le journal (`pgrep -f` dans la commande ssh se trouve lui-même). Les builds Docker locaux échouent parfois en `EIDLETIMEOUT` : relancer, construire les images en séquence.
- Menus par agence : une sauvegarde au niveau d'une agence écrit sa carte complète et fige ses valeurs jusqu'à « Revenir au défaut » ; modifier le défaut touche toutes les agences sans réglage propre.
- Patrimoine : les mensualités de dettes ne sont pas prélevées sur la trésorerie des projections ; supprimer un bien supprime ses valorisations et parts, refusé (409) tant qu'un prêt actif y est adossé ; `PropertyHolding.propertyId` et `PropertyLoan.propertyId` sont nullables (actifs non immobiliers).
- Recette locale : le navigateur intégré refuse les pages servies par adresse IP (utiliser `*.localhost`) et ses captures échouent panneau masqué (preuves par DOM et réseau) ; `preview_start` est limité à 5 serveurs. Les testeurs n'ont pas les mots de passe de recette : les consigner dans les scénarios.
- Ports : API 8001, web 3000 (3002 sur ce poste), démo 8800/3300 ; sur ce poste le port 3301 est pris par un autre projet (Docker).
- Les marques anti-doublon des notifications vivent dans la table `notification_markers`, jamais dans `AuditLog`.

## Branche `orch/2026-11-03-ux-recherche-lot-perf` — 2026-11-05

**État :** reprise de la PR #194, validation en cours.
**Dernier commit avant cette correction :** `e5622c52` (documentation), après `e93d3259` et `58ca023e`. La correction de synchronisation est dans le commit portant cette passation.

Fait : analyse du lot et de la CI 41923038088 ; seul échec dans la validation asynchrone du formulaire Syndic. La première attente ciblée de 15 secondes ne suffisait pas en CI (41978106026) : le scénario utilise maintenant userEvent, attend le préremplissage puis la fin de validation du champ avant soumission. Assertions de payload et timeout global conservés. Cinq répétitions consécutives locales du scénario corrigé réussies (repeats: 4 dans une copie temporaire retirée). Assertion d'identité API corrigée dans le test de rendu (comparaison avant/après, au lieu de comparer un objet à lui-même).

Validation locale : 27 tests Syndic et 5 tests de stabilité des rendus réussis. Mesure comparative séquentielle dans le même processus Vitest : après cinq rendus sans modification du parent, Select et RangePicker passent chacun de 5 rendus supplémentaires avant optimisation à 0 après. Deux scénarios de mesure réussis (34 tests locaux au total). Copies de mesure temporaires retirées. Aucun gain de temps navigateur revendiqué. Reste : attendre la CI complète du dernier commit. La langue remonte l'arbre via la clé de LanguageBoundary dans App.tsx ; les mémos des traductions suivent ce remontage.

Pièges : les deux fichiers `zz-profil-*` non suivis préexistent et restent hors commit. Ne pas intervenir dans le worktree recette-locatif (#193). Cette branche contient une ancienne intégration de la recherche ; elle ne remplace pas #195 et ne doit pas être fusionnée sans examiner leur articulation.
