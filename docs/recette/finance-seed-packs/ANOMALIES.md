# Anomalies — seed des agences de test (bloc finance), recette du 16/12/2026

Symptôme signalé : le seed des packs (`ALLOW_PACK_TEST_TENANTS=1 npx ts-node -T prisma/seeds/seed-pack-test-tenants.ts`)
échoue sur le bloc finance avec « Solde insuffisant sur <compte> » pour Agence 3 ans, Promoteur 6 mois / 3 ans, Intégré 6 mois / 3 ans.

## Verdict : défaut du SEED, pas de l'application (la règle est voulue)

- La règle vient de la recette du 29/09/2026 (BUG-2026-09-29-003, `packages/api/src/lib/treasury/balance.ts`,
  `assertTreasuryCanPayTx`) : une sortie qui rendrait un compte de trésorerie négatif est refusée en 400. Le contrôle lit le solde GLOBAL
  du compte (somme débit − crédit de toutes ses lignes, écritures datées dans le futur comprises), sous verrou, dans la transaction d'écriture.
- Les générateurs d'historique (`packages/api/prisma/seeds/pack-history/`) ont été écrits avant cette règle. Ils écrivent l'histoire dans le
  désordre (règlements de chantier et paie validés d'abord sur la caisse, rangés ensuite sur la banque ; apports et virements mensuels
  passés après) : le premier règlement d'une agence neuve se heurte à un compte à 0, et les virements du premier mois se heurtent à une banque
  globalement négative (les décaissements des 36 mois suivants sont déjà écrits).
- Reproduction (agence neuve « ZZ Repro seed PROMOTEUR 6m », seeders du pack sans correctif) :
  `Solde insuffisant sur « Banque principale » : 0 FCFA disponibles, 3 010 000 FCFA demandés.` puis, après correction, des échecs en cascade au fil
  des règles étendues par la recette (annulation de virement, règlements de tâcheron / salaire / pièces de caisse / loyer de terrain).
  Le premier échec laissait l'historique à moitié écrit (3 chantiers sans règlements) et l'idempotence par bloc empêchait toute reprise :
  c'est pourquoi les agences Promoteur restaient « vides ».

## Corrections (seed uniquement, aucune modification de la règle applicative)

| Fichier                                                                                                                                                           | Correction                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `prisma/seeds/pack-history/treasury-funding.ts` (nouveau)                                                                                                         | `fundPaymentTx` (règlement fournisseur, même résolveur de compte que le moteur), `fundCashOutflowTx` / `fundCashOutflowForTx` (tâcheron, salaire, loyer de terrain, pièce de caisse), `ensureSourceFunded` (virement, versement DGI, annulation de virement), `moveCashFundingTx` : un apport « compte courant d'associé » (4621) ou « appels de fonds » (4191) comble exactement l'écart, daté juste avant la sortie ; l'apport suit le règlement quand le seed le range ensuite sur la banque. |
| `promoteur.ts`, `promoteur-extras-sites.ts`, `promoteur-extras-finance.ts`, `finance-transverse-ops.ts`, `finance-gaps-pieces.ts`, `equipe-plateforme-payroll.ts` | appel de l'approvisionnement dans la transaction, juste avant chaque validation.                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `finance-transverse-treasury.ts`, `finance-gaps-treasury.ts`                                                                                                      | idem avant chaque virement, versement DGI et annulation de virement ; l'apport est ajouté à la chronologie du seed.                                                                                                                                                                                                                                                                                                                                                                              |
| `finance-transverse-ops.ts` (`repointPaymentEntry`), `finance-gaps-treasury.ts` (`repointSalaryPayments`)                                                         | l'apport rattaché à un règlement suit le règlement sur la banque / le Mobile Money (la caisse ne reste pas créditée de centaines de millions).                                                                                                                                                                                                                                                                                                                                                   |
| `promoteur-extras-finance.ts:494`                                                                                                                                 | `getRevisedBudgetTotals(prisma, [budget.id])` n'avait pas suivi la nouvelle signature `(client, tenantId, budgetIds)` : `TypeError: reading 'length'` au seed 3 ans des Promoteur (dérive du seed : `prisma/` n'est pas dans `tsconfig`, donc jamais typé).                                                                                                                                                                                                                                      |
| `seed-pack-test-tenants.ts`                                                                                                                                       | variable `PACK_TEST_ONLY="Pack Promoteur · 6"` : ne traite que les agences dont le nom contient ce texte (reprise ciblée).                                                                                                                                                                                                                                                                                                                                                                       |

## Restes connus du seed (hors finance)

- `Un relevé passe en « Payé » par un reversement, pas par une modification` : relevés propriétaires 2025 « ignorés » par le seed Agence/Intégré 3 ans
  (autre dérive du seed, sans lien avec la trésorerie).
- Les agences Promoteur / Intégré **déjà peuplées à moitié** ne se réparent pas en relançant le seed (idempotence par bloc : « 3 chantier(s) déjà
  présent(s), rien à faire »). Il faut repartir d'une base neuve, ou d'une agence neuve (c'est ce que fait le script de reproduction de cette recette).

## Constat applicatif important (question au superviseur, non corrigé)

Aucune fonction de l'application ne permet d'ALIMENTER la trésorerie d'une agence neuve : pas d'apport en capital, pas de solde d'ouverture, pas
d'encaissement client hors loyers de la gestion locative (la session de caisse `openingFloat` est indicative, sans écriture). Les seules entrées
d'argent sont les loyers encaissés, les dépôts propriétaires et les virements entre comptes. Depuis la règle du 29/09/2026, un Promoteur « pur »
(sans gestion locative) ne peut donc plus valider un seul règlement, ni fournisseur, ni tâcheron, ni salaire, ni pièce de caisse : le seed s'en
sortait en postant directement une écriture `AGENCY_CAPITAL`. Options (décision métier) : (A) pièce « Apport de trésorerie » (nouveau modèle, route,
écran, migration) ; (B) découvert autorisé paramétrable par agence (le commentaire de `balance.ts` l'envisage) ; (C) règle limitée à la caisse
et au Mobile Money. Hypothèse retenue : la règle reste inchangée, aucun apport n'est créé dans ce lot.

## Rejeu en agence Promoteur (UI et API, agence « Pack Promoteur · 3 ans », tenant 3676c7f1…)

Agence aux données partielles (1 chantier hérité du seed en échec). Rejoué à la main :

| Étape                                                                                                            | Résultat                                                                                                   |
| ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Création d'un chantier par l'écran (modale, dates, validation des champs)                                        | OK, redirection vers la fiche, 0 FCFA, « Planifié »                                                        |
| Budget : ligne « Gros œuvre » 12 000 000, création en brouillon puis validation (confirmation irréversible)      | OK                                                                                                         |
| Fournisseur : validation des champs obligatoires (raison sociale, nature), création                              | OK                                                                                                         |
| Facture fournisseur 2 500 000 imputée au chantier, validation                                                    | OK ; coût réel du chantier 2 500 000, solde fournisseur 2 500 000                                          |
| Règlement 1 000 000 par virement, validation sur compte à 0                                                      | refusé en 400 « Solde insuffisant sur « Banque principale » : 0 FCFA disponibles… » (message clair, voulu) |
| Idem après apport de 1 000 000 posé par fixture (`AGENCY_CAPITAL`, script temporaire, aucune route ne le permet) | OK ; solde fournisseur 1 500 000                                                                           |

L'étape d'alimentation de la trésorerie ne peut pas se faire par l'écran : voir « Constat applicatif important » ci-dessus.
