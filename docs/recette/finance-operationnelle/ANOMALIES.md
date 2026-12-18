# Anomalies — recette Finance opérationnelle (spec 016), 16/12/2026

Agence « Test - Pack Agence 3 ans ». Numérotation FIN-xx, propre à ce module. Les causes sont données au fichier près ;
les lignes sont celles du code après correction.

| Id     | Gravité            | Statut                                                   |
| ------ | ------------------ | -------------------------------------------------------- |
| FIN-01 | moyenne            | corrigée (catalogues EN/AR à compléter par le lot final) |
| FIN-02 | critique           | corrigée                                                 |
| FIN-03 | moyenne            | corrigée                                                 |
| FIN-04 | moyenne            | corrigée                                                 |
| FIN-05 | faible             | corrigée                                                 |
| FIN-06 | importante         | corrigée                                                 |
| FIN-07 | moyenne            | corrigée                                                 |
| FIN-08 | importante         | corrigée                                                 |
| FIN-09 | faible             | corrigée                                                 |
| FIN-10 | faible             | corrigée                                                 |
| FIN-11 | faible             | corrigée                                                 |
| FIN-12 | faible (ergonomie) | corrigée                                                 |
| FIN-13 | faible             | corrigée                                                 |
| FIN-14 | moyenne            | restante (hors territoire)                               |
| FIN-15 | faible             | restante (observation)                                   |
| FIN-16 | à évaluer          | restante (hors territoire, non joué)                     |
| FIN-17 | faible             | restante (question métier)                               |
| FIN-18 | moyenne            | corrigée                                                 |

## FIN-01 — Le message « Solde insuffisant » (et d'autres messages à valeurs) n'est jamais traduit en EN/AR

- **Reproduction** : virement depuis un compte vide avec `Accept-Language: en` puis `ar`.
- **Attendu** : message dans la langue de la requête.
- **Observé** : français dans les trois langues. Le gestionnaire d'erreurs traduit par la clé = texte français exact ;
  un message construit par gabarit JS (`Solde insuffisant sur « ${label} » : …`) n'a pas de clé de catalogue possible.
  Même défaut : « Un compte de trésorerie porte déjà le numéro … », « Le numéro de compte doit commencer par … »,
  « Le versement (… FCFA) dépasse le montant dû … », « Valeur de billetage inconnue : … », « Expliquez l'écart de caisse (… FCFA) ».
- **Cause** : `packages/api/src/lib/treasury/balance.ts:62`, `lib/treasury/service.ts` (création de compte, versement DGI),
  `lib/cash-sessions/service.ts:58` et écart de caisse.
- **Correction** : `t('… {{compte}} … {{solde}} …', { … })` à la levée (la langue vient de la requête). Il reste à ajouter les
  clés aux catalogues `en.json` / `ar.json` (interdit à cet exécutant) : voir la liste des nouveaux textes du rapport.
- **Statut** : corrigée côté code ; la traduction effective dépend des catalogues.

## FIN-02 — Annuler un virement rend le compte destinataire négatif

- **Reproduction** : alimenter un compte vide de 100 000 par virement ; en sortir 90 000 ; annuler le virement d'alimentation.
- **Attendu** : refus (règle « aucun compte négatif » du 29/09/2026), puisque la contre-passation reprend l'argent au compte destinataire.
- **Observé** : annulation acceptée, solde du compte -90 000.
- **Cause** : `lib/treasury/service.ts` (`voidTransfer`) ne passait pas par `assertTreasuryCanPayTx`.
- **Correction** : contrôle du solde du compte destinataire, sous verrou, dans la transaction d'annulation (`service.ts:586`).
  Rejoué : 400 « Solde insuffisant sur « Recette F1 Banque bis » : 10 000 FCFA disponibles, 100 000 FCFA demandés », solde inchangé.

## FIN-03 — Un compte désactivé peut rester « par défaut » de sa nature

- **Reproduction** : `PATCH /treasury/accounts/<Banque principale> {"isActive":false}` ; ou `{"isActive":false,"isDefault":true}`.
- **Attendu** : un seul compte par défaut par nature, et actif.
- **Observé** : le compte inactif garde `isDefault: true` ; aucun autre compte n'est promu ; l'état « inactif et défaut » est acceptable en entrée.
- **Cause** : `lib/treasury/service.ts` (`patchAccount`).
- **Correction** : désactiver un défaut retire son statut et promeut le plus ancien autre compte actif du même groupe (nature, et opérateur
  pour le Mobile Money) ; `isDefault:true` sur un compte inactif est refusé (400). Rejoué OK.

## FIN-04 — Date de virement / de versement DGI : 31 février reporté, an 1900 et 2099 acceptés

- **Reproduction** : `POST /treasury/transfers` avec `transferredAt` = `2026-02-31`, `1900-01-01`, `2099-12-31` (idem `paidAt` DGI).
- **Attendu** : 400 ; mêmes garde-fous que la date d'un reversement propriétaire (jamais dans le futur).
- **Observé** : acceptés (le 31/02 devient le 03/03) ; la pièce de 2099 et celle de 1900 ont créé des journaux opérationnels 1900 et 2099
  (années de l'écran Comptabilité jusqu'en 2099).
- **Cause** : `z.coerce.date()` seul, `lib/treasury/service.ts` (schémas `createTransferSchema`, `createRemittanceSchema`).
- **Correction** : `operationDate` (vrai jour du calendrier, à partir de 2000, au plus demain). Rejoué OK.
- **Reste** : les deux pièces d'essai ont été annulées ; les journaux 1900 / 2099 restent dans la base jetable.

## FIN-05 — Période comptable « 2026-13-01 » : message trompeur

- **Reproduction** : `GET /finance/accounting/trial-balance?from=2026-13-01`.
- **Attendu** : « La date de début n'existe pas ».
- **Observé** : « La date de début est postérieure à la date de fin » (le mois 13 est reporté à janvier 2027).
- **Cause** : `lib/accounting-exports/service.ts:47` (`parseIsoDate` ne contrôlait que le jour).
- **Correction** : contrôle du mois et du jour, messages statiques traduisibles. Rejoué OK.

## FIN-06 — Ouvertures de caisse simultanées : deux caisses ouvertes pour le même caissier

- **Reproduction** : trois `POST /cash-sessions` en parallèle par le même utilisateur.
- **Attendu** : une seule ouverture, les autres en 409 « Vous avez déjà une caisse ouverte ».
- **Observé** : deux sessions ouvertes (CAI-2026-0018 et 0019) ; la troisième en 409 « Cette ressource existe déjà » (collision de numéro).
- **Cause** : `lib/cash-sessions/service.ts` (`openSession`) lisait « déjà ouverte » et le dernier numéro hors transaction, sans verrou.
- **Correction** : verrou consultatif par agence, contrôle et numérotation dans la transaction ; clôture rendue atomique
  (`updateMany` sur le statut OPEN). Rejoué OK : 1 × 201, 2 × 409 ; 1 clôture, 2 refus.

## FIN-07 — Balance clients / âgée / relevé : dates AAAA-MM-JJ inexistantes reportées

- **Reproduction** : `GET /finance/clients/balance-agee?asOf=2026-02-31` (réponse `asOfDate: "2026-03-03"`), `from=2026-13-01`.
- **Attendu** : 400 « Date invalide ».
- **Cause** : `lib/finance/schemas.ts` (`z.coerce.date()` sur `from`, `to`, `periodStart`, `periodEnd`, `asOf`, `asOfDate`).
- **Correction** : `strictDate` (refuse un jour absent du calendrier). Rejoué OK.

## FIN-08 — Un reversement propriétaire n'est pas soumis au contrôle de solde de trésorerie

- **Reproduction** : `POST /owner-accounts/<propriétaire>/payouts` avec `treasuryAccountId` = compte à 0 et `method` BANK_TRANSFER, 1 000 FCFA.
- **Attendu** : 400 « Solde insuffisant … ».
- **Observé** : 201, le compte bancaire passe en négatif.
- **Cause** : `lib/owner-account/service.ts` (`createOwnerPayout`) n'appelait pas `assertTreasuryCanPayTx`.
- **Correction** : appel dans la transaction, après résolution du compte (`service.ts:492`). Rejoué OK.

## FIN-09 — Reversement : mois 13 reporté, an 1900 accepté

- **Reproduction** : `paidAt` = `2026-13-01` / `1900-01-01`.
- **Cause** : `lib/owner-account/service.ts:368` (`payoutDate`).
- **Correction** : contrôle du mois, plancher à l'an 2000. Rejoué OK ; le reversement de 1900 d'essai a été annulé (REV-1900-0001, annulé).

## FIN-10 — Paramètres financiers : « début de la retenue à la source » = 31 février

- **Reproduction** : `PUT /settings/finance` avec `withholdingStartsOn: "2026-02-31"` : accepté, enregistré au 2026-03-03.
- **Cause** : `lib/settings/finance-settings.ts:136`.
- **Correction** : contrôle de réalité du jour. Rejoué OK (la valeur d'origine 2025-02-01 a été rétablie après l'essai).

## FIN-11 — Compte de trésorerie d'une autre agence : 400 au lieu de la 404 des objets inexistants

- **Reproduction** : virement, versement DGI ou ouverture de caisse citant le compte d'une autre agence.
- **Attendu** (AGENTS.md) : la même `NotFoundError` qu'un objet inexistant. **Observé** : 400 (même message pour inexistant et étranger :
  pas de fuite, mais code différent du reste du module).
- **Cause** : `lib/treasury/service.ts` (virement, versement), `lib/treasury/accounts.ts` (résolution de compte), `lib/cash-sessions/service.ts`.
- **Correction** : `notFound` partout. Rejoué OK (404).

## FIN-12 — Formulaire « Nouveau virement » : l'utilisateur ne voit pas le solde, l'erreur disparaît en 3 s

- **Observé** : l'erreur de solde (190 caractères) restait 3 secondes ; le solde du compte de départ n'était nulle part dans le formulaire.
- **Cause** : `apps/web/src/pages/finance/Tresorerie.tsx` (`soumettreVirement`, champ « Compte de départ »).
- **Correction** : texte d'aide « Solde disponible : X. Un virement supérieur au solde est refusé. », erreurs de virement, d'annulation et de
  versement affichées 8 secondes.

## FIN-13 — Libellé d'une campagne de facturation : non rogné, sans longueur maximale

- **Cause** : `lib/finance/schemas.ts` (`createBillingRunSchema.label`). **Correction** : `trim()` et 200 caractères au plus.

## FIN-14 — Un agent commercial lit les paramètres financiers et les taux de commission de ses collègues

- **Reproduction** : connecté en TENANT_AGENT, `GET /tenants/<id>/settings/finance` et `/settings/finance/agents` : 200.
- **Attendu** : lecture réservée à ceux qui gèrent la finance de l'agence (le comptable, lui, reçoit 403).
- **Observé** : taux de TVA, numéro de contribuable, honoraires, comptes comptables, part de commission de chaque agent visibles.
- **Cause** : `packages/api/src/routes/agency-settings-routes.ts:46` et `routes/management-fee-routes.ts:52` ne demandent que
  `TENANT_SETTINGS_VIEW`, accordée au rôle agent. **Hors territoire** (routes non attribuées, et décision de droits à trancher).
- **Correctif proposé** : exiger `FINANCE_SETTINGS_MANAGE` (ou `FINANCE_ACCOUNTS_READ`) pour la lecture des taux par agent,
  ou ne renvoyer à un agent que sa propre ligne.
- **Statut** : restante.

## FIN-15 — Balance âgée à une date passée : écart non nul

- **Reproduction** : `balance-agee?asOf=2026-06-30` : `gap` = 2 578 650 (0 à la date du jour).
- **Cause** : les tranches se calculent sur le statut ACTUEL des échéances, le solde comptable sur le grand livre à la date voulue. Un
  règlement postérieur au 30/06 apparaît donc dans le solde comptable mais plus dans les tranches. L'écran affiche l'écart (`gap`), mais
  la balance âgée « au 30/06 » n'est pas une vraie photographie du 30/06.
- **Statut** : restante, à décider (reconstituer les échéances à la date, ou avertir sur l'écran).

## FIN-16 — Annulation d'un encaissement : contrôle de solde non vérifié

- **Constat** : `assertTreasuryCanPayTx` n'est appelé que par les virements, les versements DGI, les règlements fournisseurs et (désormais)
  les reversements. L'annulation d'un encaissement de loyer reprend de l'argent au compte de trésorerie par la même voie que FIN-02 ; elle
  n'a pas été jouée (gestion locative, autre lot). À contrôler : `lib/finance/rental-direct-ledger.ts` et les annulations de règlement.
- **Statut** : restante (hors territoire, non reproduite).

## FIN-17 — Deux « Solde » différents pour le même locataire

- **Constat** : Lassina Koné : Balance clients = 0, Balance âgée = 230 000 (colonne « Solde » = total des tranches, loyers à échoir inclus).
  Le total de la balance âgée est la somme des tranches (échéances impayées, y compris à échoir) et non le solde comptable ;
  le solde comptable existe dans l'API (`ledgerBalance`) mais pas à l'écran. Voulu par le code, mais deux chiffres de même libellé.
- **Question** : renommer la colonne (« Créances ouvertes ») ou afficher le solde comptable à côté ?
- **Statut** : restante, décision métier.

## FIN-18 — Importation : montant obligatoire à 0 et date « 2026-02-31 » acceptés à l'aperçu

- **Reproduction** : fichier dont une ligne porte un montant 0, ou la date 2026-02-31 (test `importation-recette.test.ts`).
- **Attendu** : ligne en erreur dès l'aperçu, avec le motif.
- **Observé** : montant 0 jugé valide (l'API refuserait ensuite la pièce, ligne par ligne, à l'import) ; la date est reportée au 3 mars en
  silence (`dayjs` indulgent dans le dernier recours de `versDateISO`).
- **Cause** : `apps/web/src/lib/importation/rapprochement.ts:167` (champ montant sans contrôle du zéro), `valeurs.ts:210`.
- **Correction** : « Montant » obligatoire doit être supérieur à 0 ; le jour écrit doit exister. Test de non-régression ajouté.

## Observations sans anomalie ouverte

- Message de JSON mal formé en anglais brut (« Expected ',' or '}' … », middleware global, hors territoire).
- Textes sans accent dans des messages d'erreur existants (« Periode invalide », « Releve introuvable », « Proprietaire introuvable ») :
  conservés, car leur traduction EN/AR est rattachée à ces clés exactes.
- Avertissements console antd « deprecated » (Drawer `width`, Space `direction`, Alert `message`, Modal `destroyOnClose`) : hors périmètre.
- Désactiver un compte de trésorerie dont le solde est non nul est autorisé (voir questions du rapport).
