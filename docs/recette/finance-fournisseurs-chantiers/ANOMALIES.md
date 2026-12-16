# Anomalies — Finance fournisseurs et chantiers (recette F2, 16/12/2026)

Chemins relatifs à `packages/api/src/`. Numéros de ligne relevés après correction.

## Corrigées

### FIN-01 — Montant énorme : erreur 500 au lieu de 400 — gravité haute

- Reproduction : POST `suppliers/:id/invoices` `{"amount":1e15,…}` ; POST `suppliers/:id/payments` `{"amount":99999999999999,…}`. Même défaut sur bon de caisse, BC, marché, situation, règlement de tâcheron, note et règlement de salaire.
- Attendu : 400 de validation. Observé : 500 `INTERNAL` (la colonne est un Decimal(14,2)).
- Cause : aucun plafond sur les montants dans `lib/finance/schemas-suppliers.ts:7` (`MAX_MONEY_AMOUNT`), `schemas-sites.ts`, `schemas-purchase-orders.ts`, `schemas-contractors.ts`, `schemas-salaries.ts`.
- Correction : plafond 999 999 999 999 sur chaque montant saisi, message « Le montant est trop élevé. ». Statut : corrigée.

### FIN-02 — Mode de règlement fournisseur : chaîne libre — gravité moyenne

- Reproduction : POST `suppliers/:id/payments` avec `method` = `FOO`, ou `CASH@<id d'un compte>`.
- Attendu : 400. Observé : 201 ; la valeur est stockée dans la colonne `method`, qui code déjà `MODE@compte`, donc une valeur avec `@` détourne le décodage.
- Cause : `lib/finance/schemas-suppliers.ts` (`createSupplierPaymentSchema.method`), `z.string().min(1)`.
- Correction : énumération CASH, BANK_TRANSFER, CHECK, MOBILE_MONEY, CARD, DIRECT_DEBIT, OTHER (les valeurs de l'écran). Statut : corrigée.

### FIN-03 — Affectation supérieure au reste à payer d'une facture — gravité haute (calcul)

- Reproduction : facture 125 000 ; règlement A 50 000 affecté, validé ; règlement B 80 000 affecté (reste 75 000), validé.
- Attendu : 409 à la validation de B. Observé : B validé, facture surpayée de 5 000, balance fournisseur faussée. L'écran plafonne la saisie, pas le serveur.
- Cause : `lib/finance/suppliers.ts` `validateSupplierPaymentTx` ne comparait pas l'affectation au reste dû.
- Correction : `resolveInvoiceRemainingTx` (règlements validés non annulés et retenues détenues déduits, même règle que la liste), verrou consultatif par facture contre la concurrence ; refus 409 « L'affectation de … dépasse le reste à payer de la facture … ». Statut : corrigée.

### FIN-04 — Fin prévue d'un chantier antérieure au début — gravité basse

- Reproduction : POST `sites` `startDate` 2026-12-10, `plannedEndDate` 2026-01-01 : 201.
- Cause : `lib/finance/schemas-sites.ts` `createConstructionSiteSchema`. Correction : contrôle croisé des dates, 400 « La date de fin prévue ne peut pas précéder la date de début. ». Statut : corrigée.

### FIN-05 — Règlement de tâcheron, règlement de salaire et bon de caisse : sortie à découvert — gravité haute

- Reproduction (agence PROMO, Caisse principale 1 813 500) : règlement de tâcheron 5 000 000 validé : la caisse passe à -3 186 500. Bon de caisse et règlement de salaire : même défaut (code lu, non reproduit avant correctif).
- Attendu : même règle que le règlement fournisseur (400 « Solde insuffisant… »). Observé : accepté.
- Cause : `lib/finance/contractors.ts` (validation du règlement), `lib/finance/salaries.ts` (idem, compte désigné ou caisse), `lib/finance/cash.ts` (validation du bon) n'appelaient pas `assertTreasuryCanPayTx`.
- Correction : appel du contrôle dans la transaction d'écriture (compte débité réel, libellé dans le message). Statut : corrigée. Voir hypothèse H1 : décision métier étendue, réversible en retirant un appel par fichier.

### FIN-06 — Lot modifiable sur un chantier clôturé — gravité moyenne (calcul)

- Reproduction : chantier clos, `PATCH …/lots/:lotId {"surfaceArea":300}` : 200, part du lot 50 % → 75 %, prix de revient 5 611 250 → 8 416 874 ; la somme des prix de revient ne vaut plus le coût figé. Suppression d'un lot et changement de clé de répartition : même défaut. L'ajout d'un lot était déjà refusé.
- Cause : `lib/finance/site-closing.ts` `updateSiteLotTx`, `deleteSiteLotTx`, `setLotAllocationMethodTx` ne testaient que « déjà basculé au patrimoine ».
- Correction : refus 409 « Ce chantier est clôturé… Rouvrez-le d'abord. » (`assertSiteNotClosedForLotsTx`). Statut : corrigée. Hypothèse H2.

## Restantes

### FIN-07 — Messages d'erreur non traduits en anglais et en arabe — gravité moyenne

- Reproduction : valider un règlement sur compte vide avec `Accept-Language: en` ou `ar`. Attendu : message traduit. Observé : français. Idem pour tout `errors[].message` de validation (« Le nom du fournisseur est obligatoire. ») et les erreurs de domaine à texte accentué ou interpolé (« Une facture portant la référence … existe déjà… »).
- Cause : clé « Solde insuffisant sur « {{compte}} » … » absente de `i18n/locales/en.json` et `ar.json` (interdits de modification ici) ; le gestionnaire d'erreurs ne traduit pas les `errors[].message` de Zod ; plusieurs messages de domaine sont écrits sans accents (« Reglement introuvable », « est deja valide »), donc ne retrouvent pas leur clé accentuée.
- Correctif proposé : `npm run i18n:extract` dans le lot final (catalogues), puis traduire ; faire passer `errors[].message` par `t()` dans `middleware/error-middleware.ts` (hors territoire). Statut : restante.

### FIN-08 — Doublons de fournisseur acceptés — gravité basse (décision métier)

- Reproduction : deux POST `suppliers` de nom identique, puis ` f2 quincaillerie test` : trois fournisseurs 201, nom non rogné. Cause : `lib/finance/suppliers.ts` `createSupplierTx` ne contrôle ni unicité ni rognage. Non corrigée : la règle (nom unique par agence ?) est une décision métier ; la référence de facture, elle, est bien unique par fournisseur. Statut : restante, à trancher.

### FIN-09 — Fonctions annoncées absentes de l'API — gravité moyenne

- Pas de modification ni de désactivation d'un fournisseur (`isActive` n'est jamais modifiable), pas de modification de chantier ni de changement de statut, pas de réception de marchandises d'un bon de commande, pas d'annulation d'une note ou d'un règlement de salaire, pas de session de caisse de chantier (la caisse est unique par agence, spec « Décision actée : la caisse »). Aucune route correspondante dans `routes/finance-*.ts`. Statut : restante, à confirmer avec le périmètre voulu (ajouts de routes = nouvelles permissions, routes-inventory, wiki).

### FIN-10 — Chantier clos « Résidence Les Cocotiers » : coût figé ≠ coût réel — gravité basse (données)

- `finalCost` 904 868 000 (somme des lots 904 868 000) contre 900 493 000 de coût réel (204 imputations, aucune postérieure à la clôture). Écart 4 375 000. Cause probable : seed (`prisma/seeds`, hors territoire). À vérifier par le chef de lot ; le code de clôture fige bien `sumSiteActualCost` (`lib/finance/site-closing.ts:~939`). Statut : restante.

### FIN-11 — Annuler un brouillon : message trompeur — gravité basse

- POST `supplier-payments/:id/void` (ou `supplier-invoices/:id/void`) sur un brouillon : 404 « Aucune écriture n'est rattachée à cette pièce pour cette agence ». Cause : `lib/finance/accounting.ts` `voidDocumentTx` (hors territoire). Proposé : 409 « Une pièce en brouillon ne s'annule pas ». Statut : restante.

### FIN-12 — Brouillon de bon de caisse créable sur un chantier clos — gravité basse

- Le refus n'arrive qu'à la validation. Statut : restante (comportement acceptable, signalé).

### FIN-13 — Chef de chantier sans lecture financière — gravité à confirmer

- `chef-promoteur@` (SITE_MANAGER) reçoit 403 sur GET sites, BC, etc. (`middleware/finance-rbac-middleware.ts`, droits RBAC par rôle, hors territoire). Peut être voulu (le chef passe par WhatsApp/stock). Statut : restante, à confirmer.

## Observations sans anomalie

- Quantité × prix unitaire n'est pas contrôlé contre le montant d'une ligne de facture ou de BC (le montant fait foi).
- Une situation de tâcheron dépassant le marché est acceptée et signalée par `isOverrun`.
