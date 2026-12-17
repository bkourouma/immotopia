# Anomalies — Finance budget et pilotage (spec 018), recette du 16/12/2026

| Id     | Gravité | Statut                     |
| ------ | ------- | -------------------------- |
| FIN-01 | Moyenne | corrigée                   |
| FIN-02 | Haute   | corrigée                   |
| FIN-03 | Basse   | corrigée                   |
| FIN-04 | Haute   | corrigée                   |
| FIN-08 | Moyenne | corrigée                   |
| FIN-10 | Basse   | restante (décision métier) |

## FIN-01 — Montant énorme : 500 au lieu de 400

- Reproduction : `POST /finance/sites/:siteId/budgets` avec `amountForecast: 1e30` (idem avenant `amountDelta`, quantité, prix unitaire).
- Attendu : 400 « Le montant est trop élevé. » Observé : 500 (dépassement de la colonne `Decimal(14,2)`).
- Cause : `packages/api/src/lib/finance/schemas-budgets.ts:17-45` (aucun plafond).
- Correction : plafonds 999 999 999 999 (montants, prix) et 99 999 999 999 (quantité) dans `schemas-budgets.ts`. Rejoué : 400.

## FIN-02 — Relevé d'avancement accepté sur un chantier clôturé

- Reproduction : `POST /finance/sites/<chantier CLOSED>/progress {"entryDate":"2026-12-12","percent":50}`.
- Attendu : refus. Observé : 201 ; le chantier clos passait de 100 % à 50 % (le relevé le plus récent par date gagne). Aucune route ne permet de le défaire.
- Cause : `packages/api/src/lib/finance/site-progress.ts:80-90` (aucun contrôle du statut).
- Correction : 409 « Le chantier est clôturé : son avancement ne peut plus être modifié. » ; l'écran `AvancementChantiers.tsx` n'affiche plus le formulaire pour un chantier clos (prop `verrouille` de `SiteProgressSection.tsx`). Donnée de test restaurée (relevé 100 % du 13/12 sur « Résidence Les Orchidées »). Rejoué : 409.

## FIN-03 — Ligne d'avenant à écart nul

- Reproduction : avenant avec `amountDelta: 0`. Attendu : 400. Observé : 201 (ligne sans effet).
- Cause : `schemas-budgets.ts` (`amountDelta`). Correction : refus des écarts nuls. Rejoué : 400.

## FIN-04 — Un avenant peut rendre négative l'enveloppe d'un poste

- Reproduction : poste Matériaux à 1 000 000, avenant `-5 000 000` : créé en 201 (puis validable, budget révisé aberrant).
- Attendu : refus. Cause : `packages/api/src/lib/finance/budgets.ts` (`createBudgetAmendmentTx`, `validateBudgetAmendmentTx`).
- Correction : contrôle par poste (prévu + avenants validés + écart ≥ 0) à la saisie ET à la validation (400). Limite exacte vérifiée : -800 000 accepté, -800 001 refusé quand il reste 800 000. Rejoué.

## FIN-08 — Alerte non levée à la validation d'un budget ou d'un avenant

- Reproduction : chantier avec seuil configuré et bons déjà émis, puis validation du budget (ou avenant réduisant l'enveloppe) : aucune alerte avant le prochain engagement.
- Cause : `budgets.ts` n'appelait jamais `raiseBudgetAlertIfNeededTx`.
- Correction : appel dans la même transaction après `validateSiteBudgetTx` et `validateBudgetAmendmentTx`. Couvert par lecture de code et tests unitaires (évaluation neutralisée dans le test des budgets) ; non rejoué de bout en bout en base.

## FIN-10 — `GET /sites/:siteId/budgets` renvoie 200 et liste vide pour un chantier inexistant

- Même réponse pour un chantier d'une autre agence (aucune fuite), mais l'écran budget propose « Créer le budget » pour un chantier qui n'existe pas (la création renvoie alors 404).
- Statut : restante, non corrigée (comportement du contrat, `listSiteBudgets`) ; correctif possible : 404 si le chantier est absent.

## Observations sans correction

- Le pourcentage d'avancement n'est pas monotone (la consigne parlait de « monotone ») : la spec 018 §3 garde l'historique par date et fait de la dernière saisie par date la valeur en vigueur ; une baisse est donc acceptée. Hypothèse métier retenue.
- Messages de validation du module non traduits en en/ar (catalogues hors périmètre).
