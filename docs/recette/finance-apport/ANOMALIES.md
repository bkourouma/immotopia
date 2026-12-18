# Anomalies — recette Apport / solde d'ouverture de trésorerie, 16/12/2026

| Id     | Gravité | Statut                     |
| ------ | ------- | -------------------------- |
| APP-01 | faible  | corrigée                   |
| APP-02 | faible  | corrigée                   |
| APP-03 | faible  | corrigée                   |
| APP-04 | faible  | restante (observation)     |
| APP-05 | faible  | restante (observation)     |
| APP-06 | à noter | restante (hors territoire) |

## APP-01 — Liste des apports : ordre instable dans un même jour

- **Observé** : les apports du même jour apparaissaient dans le désordre (tri secondaire sur l'identifiant aléatoire).
- **Cause** : `packages/api/src/lib/treasury/funding.ts` (`listFundings`, `orderBy`).
- **Correction** : tri date décroissante, puis date de création décroissante, puis identifiant. Rejoué OK.

## APP-02 — Montant à décimales : réponse 750 000,4 mais écriture à 750 000

- **Reproduction** : `POST /treasury/fundings` avec `amount: 750000.4` : la réponse portait 750000.4, la liste et le solde 750000 (le grand livre arrondit à l'unité, le franc CFA n'a pas de subdivision).
- **Correction** : arrondi à l'unité (`roundMoneyXof`) à la création ; un montant qui s'arrondit à zéro (0,4) est refusé (« Le montant doit être d'au moins 1 FCFA. »). Test unitaire ajouté.

## APP-03 — Numéro d'apport coupé sur deux lignes dans le tableau

- **Observé** : « APP-2026- / 0001 » et dates sur deux lignes (largeur 1400 px).
- **Cause** : `apps/web/src/components/finance/treasury/TreasuryFundingSection.tsx` (colonnes N° et Date).
- **Correction** : `white-space: nowrap`.

## APP-04 — Message de refus d'annulation parle d'« approvisionner » le compte

- **Observé** : annuler un apport dépensé renvoie « Solde insuffisant … Approvisionnez d'abord ce compte (virement ou encaissement), ou choisissez un autre compte. » Le message est celui du contrôle de solde commun ; pour une annulation, « choisissez un autre compte » n'a pas de sens.
- **Cause** : `lib/treasury/balance.ts` (`assertTreasuryCanPayTx`), commun à tous les décaissements.
- **Statut** : non corrigée, texte partagé (changer ce libellé casse ses traductions) ; l'écran ajoute déjà l'avertissement « l'annulation est refusée si le solde devient négatif ».

## APP-05 — Motif d'annulation trop court : message générique à l'écran

- **Observé** : « ab » affiche « Indiquez le motif de l'annulation. » (l'API exige 3 caractères au moins). Pas de blocage, message légèrement imprécis.

## APP-06 — Écritures d'apport en nature `MANUAL` dans le grand livre

- **Observé** : `JournalEntry.sourceType = MANUAL` (comme les apports du seed d'historique) car la valeur d'enum `TREASURY_FUNDING` n'existe pas dans `SourceType` ; la pièce est identifiable par `documentType = 'TREASURY_FUNDING'`.
- **Pourquoi non corrigée** : ajouter la valeur demande un changement de schéma Prisma (migration d'enum, client à régénérer, redémarrage de l'API partagée). Les écritures naissent verrouillées, donc non modifiables.
- **Proposition** : ajouter `TREASURY_FUNDING` à `SourceType` et à `SOURCE_TYPE_BY_DOCUMENT` (`lib/finance/accounting.ts`) dans un lot qui touche déjà au schéma.

## Constat annexe

- Le catalogue des routes de l'assistant (`catalog.generated.json`) régénéré contient aussi des libellés `summary` CRM raccourcis (« crm / contacts » au lieu de « list contacts (crm / contacts) ») : dérive d'un autre lot, absorbée par la régénération.
