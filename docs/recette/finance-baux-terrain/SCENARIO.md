# Recette FINANCE — Baux de terrain (spec 019)

Exécutée le 16/12/2026 sur l'API locale (8830), agence jetable A « ZZ Repro seed PROMOTEUR 3yfix2 », isolation avec l'agence B (« Pack Agence 3 ans ») et l'agence M (« Promoteur 6 mois », qui porte un bail réel).

## 1. Création d'un bail

| #   | Étape                                                       | Attendu               | Observé                                                |
| --- | ----------------------------------------------------------- | --------------------- | ------------------------------------------------------ |
| 1.1 | Bailleur vide / libellé terrain vide / bailleur « espaces » | 400                   | 400 OK                                                 |
| 1.2 | Montant annuel 0, -10                                       | 400                   | 400 OK                                                 |
| 1.3 | Montant annuel 1e30                                         | 400                   | 500 au départ ÉCHEC (FIN-05) ; 400 après correction OK |
| 1.4 | Date de début invalide                                      | 400                   | 400 OK                                                 |
| 1.5 | Date de fin avant le début, ou égale                        | 400                   | 400 OK                                                 |
| 1.6 | Poste de dépense inconnu                                    | 404                   | 404 OK                                                 |
| 1.7 | Bail 1 200 000 / an, début 01/01/2026                       | mensuel 100 000       | `monthlyAmount` 100 000 OK                             |
| 1.8 | Liste `onlyActive=true`                                     | bail test + bail seed | 2 OK                                                   |

## 2. Lien chantier / bail (`PUT sites/:siteId/land-lease`)

| #   | Étape                                          | Attendu                                                                                          | Observé                                                               |
| --- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| 2.1 | Rattacher le chantier test à son bail          | 200, bail liste le chantier                                                                      | OK                                                                    |
| 2.2 | `landLeaseId` non UUID / absent                | 400                                                                                              | 400 OK                                                                |
| 2.3 | Bail inconnu                                   | 404                                                                                              | 404 OK                                                                |
| 2.4 | Bail d'une autre agence (M)                    | 404 identique à l'inexistant                                                                     | 404 OK                                                                |
| 2.5 | Bail déjà rattaché à un autre chantier (Angré) | par conception un bail peut porter plusieurs chantiers (loyer réparti, `splitAmountAcrossSites`) | 200, les deux chantiers listés (remis dans l'état initial ensuite) OK |
| 2.6 | `landLeaseId: null`                            | détache                                                                                          | non rejoué (code relu)                                                |

## 3. Échéancier (constatations mensuelles)

| #   | Étape                                                                          | Attendu (calcul)                                      | Observé                                                              |
| --- | ------------------------------------------------------------------------------ | ----------------------------------------------------- | -------------------------------------------------------------------- |
| 3.1 | Constater 01/2026                                                              | 1 200 000 / 12 = 100 000, imputé au chantier rattaché | 100 000, 1 imputation OK                                             |
| 3.2 | Rejouer 01/2026                                                                | idempotent, pas de seconde écriture                   | même identifiant OK                                                  |
| 3.3 | Mois 12 avant le début (12/2025), mois 13, mois 0, année décimale, année texte | 400                                                   | 400 OK                                                               |
| 3.4 | Constater 02/2026 puis 05/2030                                                 | mensualités 100 000                                   | acceptées ; 05/2030 (futur) ÉCHEC (FIN-06) ; 400 après correction OK |
| 3.5 | Solde du compte bailleur après 3 constatations                                 | 3 × 100 000 = 300 000                                 | 300 000 OK                                                           |
| 3.6 | Coût réel du chantier test                                                     | 300 000                                               | 300 000 OK                                                           |
| 3.7 | 12e mois du bail : montant = 1 200 000 - 11 × 100 000                          | 100 000                                               | code relu (`computeAccrualAmount`) OK                                |

Remarque : la constatation de 05/2030 faite avant la correction reste dans les données de test (aucune annulation n'existe).

## 4. Paiement annuel et trésorerie

Caisse principale de A avant les essais : 1 640 000.

| #   | Étape                                                                                     | Attendu                                                                                                                              | Observé                                                                                              |
| --- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| 4.1 | Paiement montant 0, -5, 1e30, date invalide, fin de période avant début, champ `tenantId` | 400                                                                                                                                  | 400 OK (1e30 : 500 avant FIN-05)                                                                     |
| 4.2 | Paiement brouillon 2 000 000 puis validation                                              | 400 « Solde insuffisant sur « Caisse principale » : 1 640 000 disponibles, 2 000 000 demandés » ; caisse et solde bailleur inchangés | validation acceptée avant correction, caisse négative ÉCHEC (FIN-07) ; refus 400 après correction OK |
| 4.3 | Paiement 1 000 000 validé                                                                 | caisse 1 640 000 - 1 000 000 = 640 000 ; solde bailleur 300 000 - 1 000 000 = -700 000                                               | 640 000 et -700 000 OK                                                                               |
| 4.4 | Revalider                                                                                 | 409                                                                                                                                  | 409 OK                                                                                               |
| 4.5 | 2e paiement 1 000 000 (caisse 640 000)                                                    | 400 solde insuffisant                                                                                                                | 400 OK                                                                                               |
| 4.6 | Valider un paiement inconnu                                                               | 404                                                                                                                                  | 404 OK                                                                                               |
| 4.7 | Annulation d'un paiement ou d'un bail                                                     | non prévue par le contrat (aucune route)                                                                                             | N/A                                                                                                  |

## 5. Droits (agence M)

Comptable : lecture des baux 200 ; création de bail, rattachement : 403. Chef de chantier et magasinier : 403 sur tout le module baux. Conformes aux gardes de `finance-land-leases-routes.ts` (non rejoué : saisie/validation d'un paiement et constatation par les trois rôles, la route répondait 000 pendant un redémarrage de l'API).

## 6. Isolation entre agences

Jar de B, identifiants de A : bail (détail, paiements, constatations, création de paiement, constatation) et rattachement d'un chantier : 404 identique à l'identifiant inexistant. Jar de B sur le chemin de A : 403. Bail de M rattaché à un chantier de A : 404.

## 7. Écrans

`/finance/baux-terrain` chargé avec la session B : en-tête, bouton « Nouveau bail », filtre « Statut », liste vide sans erreur console propre au module. L'écran détail (`BailDeTerrain.tsx`) n'a pas de bail accessible depuis la session ouverte : vérifié par lecture du code et par les requêtes API ci-dessus.
