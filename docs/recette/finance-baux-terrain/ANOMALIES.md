# Anomalies — Finance baux de terrain (spec 019), recette du 16/12/2026

| Id     | Gravité  | Statut   |
| ------ | -------- | -------- |
| FIN-05 | Moyenne  | corrigée |
| FIN-06 | Haute    | corrigée |
| FIN-07 | Critique | corrigée |

## FIN-07 — Le règlement d'un loyer de terrain ne contrôlait pas le solde de trésorerie

- Reproduction : caisse principale à 1 640 000 ; créer un paiement de bail de 2 000 000 puis `POST /finance/land-lease-payments/:id/validate`.
- Attendu : 400 « Solde insuffisant sur « Caisse principale » … » (règle du 29/09/2026). Observé : validation acceptée, caisse négative.
- Cause : `packages/api/src/lib/finance/land-leases.ts` (`validateLandLeasePaymentTx`) créditait la caisse sans `assertTreasuryCanPayTx`.
- Correction : appel de `assertTreasuryCanPayTx` (`lib/treasury/balance.ts`, non modifié) dans la même transaction, avant l'écriture, sur le compte de caisse résolu (`cashAccountId` + libellé ajouté à `OperationalAccounts`). Même contrôle que `validateSupplierPaymentTx`. Rejoué : 400 ; caisse et solde du bailleur inchangés ; paiement de 1 000 000 accepté (caisse 640 000), suivant refusé.
- Limite : le paiement de bail n'a pas de choix de compte (toujours la caisse par défaut) ; permettre banque/mobile money serait une évolution.

## FIN-06 — Constatation manuelle d'un mois à venir

- Reproduction : `POST /finance/land-leases/:id/accruals {"periodYear":2030,"periodMonth":5}`.
- Attendu : refus. Observé : 201, écriture comptable datée 2030, coût imputé au chantier, solde du bailleur modifié, sans annulation possible.
- Cause : `land-leases.ts` (`recordLandLeaseAccrualTx`, aucun contrôle de période).
- Correction : 400 « La période demandée est postérieure au mois en cours » pour la constatation manuelle ; le travail programmé (mois échu) n'est pas concerné. Rejoué : 400, mois courant accepté.

## FIN-05 — Montant énorme : 500 au lieu de 400

- Reproduction : création de bail `annualAmount: 1e30` ou paiement `amount: 1e30`.
- Cause : `packages/api/src/lib/finance/schemas-land-leases.ts` (aucun plafond, colonnes `Decimal(14,2)`).
- Correction : plafond 999 999 999 999. Rejoué : 400.

## Observations sans correction

- Aucune annulation de paiement, de constatation ni de bail n'existe dans le contrat (l'étape « annulation » de la consigne est sans objet).
- Un bail peut être rattaché à plusieurs chantiers (voulu : loyer réparti à parts égales entre chantiers actifs). Si la règle métier est « un seul chantier par bail », il faut un contrôle dans `attachSiteToLandLeaseTx` : décision laissée au chef de lot.
- Une constatation sans chantier rattaché ne produit aucune imputation (loyer comptabilisé mais absent des coûts de chantier) : comportement documenté dans le fichier.
