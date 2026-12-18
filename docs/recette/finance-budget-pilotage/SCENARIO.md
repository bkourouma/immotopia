# Recette FINANCE — Budget et pilotage des chantiers (spec 018)

Exécutée le 16/12/2026 sur l'API locale (8830), agence jetable « ZZ Repro seed PROMOTEUR 3yfix2 » (A), agence « Pack Agence 3 ans » (B, isolation), agence « Promoteur 6 mois » (M, droits). Écrans lus avec la session déjà ouverte (B, listes vides) et par lecture du code.
Légende : OK, ÉCHEC (corrigé : voir ANOMALIES.md), N/A.

## 1. Budgets de chantier

| #    | Étape                                                                                     | Attendu                       | Observé                                               |
| ---- | ----------------------------------------------------------------------------------------- | ----------------------------- | ----------------------------------------------------- |
| 1.1  | POST budget, `lines: []`                                                                  | 400 « au moins une ligne »    | 400 OK                                                |
| 1.2  | Ligne montant 0 / -5                                                                      | 400 « doit être positif »     | 400 OK                                                |
| 1.3  | Ligne montant 1e30                                                                        | 400 « montant trop élevé »    | 500 au départ ÉCHEC (FIN-01), 400 après correction OK |
| 1.4  | Deux lignes sur le même poste                                                             | 400                           | 400 OK                                                |
| 1.5  | Poste inconnu                                                                             | 404                           | 404 OK                                                |
| 1.6  | Libellé vide                                                                              | 400                           | 400 OK                                                |
| 1.7  | `tenantId` dans le corps                                                                  | 400 (clé inconnue)            | 400 OK                                                |
| 1.8  | Montant 10,5                                                                              | arrondi au franc, 11          | 11 OK                                                 |
| 1.9  | Budget A : Matériaux 1 000 000 + Plomberie 500 000 + Gros œuvre 1 000 000 (2,5 × 400 000) | total prévu 2 500 000         | 2 500 000 OK                                          |
| 1.10 | Valider le budget                                                                         | VALIDATED, révisé = 2 500 000 | OK                                                    |
| 1.11 | Revalider                                                                                 | 409                           | 409 OK                                                |
| 1.12 | Valider un 2e budget du même chantier                                                     | 409 « déjà un budget validé » | 409 OK                                                |
| 1.13 | PUT/DELETE sur un budget validé                                                           | immuable : aucune route, 404  | 404 OK                                                |
| 1.14 | GET `/budget` d'un chantier sans budget validé                                            | 404                           | 404 OK                                                |
| 1.15 | `budgetId` non UUID                                                                       | 400                           | 400 OK                                                |

## 2. Avenants

| #    | Étape                                                                                                                                                        | Attendu                                            | Observé                                                               |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------- | --------------------------------------------------------------------- |
| 2.1  | Avenant sur un budget brouillon                                                                                                                              | 409                                                | 409 OK                                                                |
| 2.2  | Motif vide / sans ligne / date invalide / 1e30                                                                                                               | 400                                                | 400 OK (1e30 : 500 avant FIN-01)                                      |
| 2.3  | Ligne à écart 0                                                                                                                                              | 400                                                | acceptée ÉCHEC (FIN-03), 400 après correction                         |
| 2.4  | Écart -5 000 000 sur un poste à 1 000 000                                                                                                                    | refusé                                             | accepté ÉCHEC (FIN-04), 400 après correction (création et validation) |
| 2.5  | Avenant 1 : Gros œuvre +500 000, Matériaux -200 000 (brouillon)                                                                                              | révisé inchangé : 2 500 000                        | 2 500 000 OK                                                          |
| 2.6  | Avenant 2 brouillon : Toiture +999                                                                                                                           | ignoré dans le révisé                              | 2 500 000 OK                                                          |
| 2.7  | Valider l'avenant 1                                                                                                                                          | révisé = 2 500 000 + 500 000 - 200 000 = 2 800 000 | 2 800 000 OK                                                          |
| 2.8  | Revalider l'avenant 1                                                                                                                                        | 409                                                | 409 OK                                                                |
| 2.9  | -800 000 sur Matériaux (1 000 000 - 200 000 = 800 000 restant) / -800 001                                                                                    | accepté / 400                                      | OK / OK                                                               |
| 2.10 | Données seed : Angré 1 584 000 000 + (55 440 000 - 11 090 000 = 44 350 000) = 1 628 350 000 ; Orchidées 648 000 000 + (22 680 000 - 4 535 000) = 666 145 000 | égaux au révisé de l'API                           | 1 628 350 000 et 666 145 000 OK                                       |

## 3. Seuil et alertes de dépassement

| #   | Étape                                                                  | Attendu                                  | Observé                                                                              |
| --- | ---------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------ |
| 3.1 | PATCH seuil 0, -5, 50,5, « abc », sans `expectedThresholdPercent`      | 400                                      | 400 OK                                                                               |
| 3.2 | PATCH seuil 50 avec `expected` erroné                                  | 409                                      | 409 OK                                                                               |
| 3.3 | PATCH seuil 50 (expected null)                                         | 200, seuil 50                            | OK                                                                                   |
| 3.4 | Bon de commande 1 500 000 émis sur le chantier test (révisé 2 800 000) | alerte à 1 500 000 / 2 800 000 = 53,57 % | alerte ouverte, 53,57 % OK                                                           |
| 3.5 | 2e bon de 100 000 émis                                                 | pas de doublon                           | une seule alerte ouverte OK                                                          |
| 3.6 | Accuser réception                                                      | acknowledgedAt rempli                    | OK                                                                                   |
| 3.7 | Ré-accuser / alerte inconnue / id non UUID                             | 409 / 404 / 400                          | OK                                                                                   |
| 3.8 | Budget validé après engagements déjà au-dessus du seuil                | alerte levée à la validation             | n'était pas levée avant (FIN-08), levée après correction (code ; non rejoué en base) |
| 3.9 | Seed Angré : engagé 1 467 203 775 / 1 628 350 000                      | 90,10 % (seuil 90)                       | 90,1 OK                                                                              |

## 4. Avancement

| #   | Étape                                             | Attendu                                                              | Observé                                                                         |
| --- | ------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| 4.1 | Relevés 05/12 : 10 %, 10/12 : 30 %, 07/12 : 20 %  | chantier à 30 % (dernier par date) ; historique 30, 20, 10           | OK                                                                              |
| 4.2 | Pourcentage -1, 101, 12,5, « abc », absent, 1e400 | 400                                                                  | 400 OK                                                                          |
| 4.3 | Date absente, invalide, 2030                      | 400                                                                  | 400 OK                                                                          |
| 4.4 | Note « espaces », champ inconnu                   | 400                                                                  | 400 OK                                                                          |
| 4.5 | Baisse du pourcentage (30 puis 20 antérieur)      | non interdit : la spec garde l'historique par date, pas de monotonie | accepté (hypothèse)                                                             |
| 4.6 | Relevé sur chantier CLÔTURÉ (50 % sur Orchidées)  | refusé                                                               | accepté, ramenait le chantier clos à 50 % ÉCHEC (FIN-02) ; 409 après correction |
| 4.7 | Tableau `sites-progress`                          | un enregistrement par chantier, sans montant                         | OK                                                                              |

## 5. Tableau de bord

| #   | Étape                                                                                                                                                                                | Attendu (calcul à la main) | Observé                                          |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------- | ------------------------------------------------ |
| 5.1 | Chantier test : initial 2 500 000, révisé 2 800 000, engagé = réel 0 + (1 500 000 + 100 000) = 1 600 000, écart 2 800 000 - 1 600 000 = 1 200 000, % = 1 200 000 / 2 800 000 = 42,86 | idem                       | idem OK                                          |
| 5.2 | Seed Angré : engagé 1 529 717 775 = réel 1 507 912 775 + reste à facturer 21 805 000 (somme max(0, bon - facturé) sur les 31 bons émis)                                              | idem                       | 21 805 000 recalculé depuis la liste des bons OK |
| 5.3 | Angré écart 1 628 350 000 - 1 529 717 775 = 98 632 225 ; 6,06 %                                                                                                                      | idem                       | OK                                               |
| 5.4 | Orchidées écart 666 145 000 - 518 847 524 = 147 297 476 ; 22,11 %                                                                                                                    | idem                       | OK                                               |
| 5.5 | Filtres `status=CLOSED`, `onlyOverBudget=true`, valeurs invalides                                                                                                                    | 2 lignes / 0 / 400         | OK                                               |
| 5.6 | Chantier sans budget                                                                                                                                                                 | budgets et écart nuls      | OK (Vallons)                                     |

## 6. Droits (agence M)

| Route                                              | Comptable | Chef de chantier                | Magasinier |
| -------------------------------------------------- | --------- | ------------------------------- | ---------- |
| GET dashboard, alertes, baux                       | 200       | 403                             | 403        |
| GET sites-progress                                 | 200       | 200                             | 403        |
| POST progress                                      | 403       | 400 (accès accordé, corps vide) | 403        |
| POST budgets, avenants, validations, seuil, accusé | 403       | 403                             | 403        |

Tous conformes aux gardes des fichiers de routes.

## 7. Isolation entre agences

Avec le jar de B sur son propre tenant, identifiants de A (chantier, budget, avenant, alerte, bail) : 19 routes testées, réponse identique à celle d'un identifiant inexistant (404 en écriture et sur les détails ; 200 liste vide sur les listes filtrées par chantier). Avec le jar de B sur le chemin du tenant A : 403. Sans cookie : 401. OK.
Remarque : `GET sites/:siteId/budgets` renvoie 200 et une liste vide pour un chantier inexistant (même réponse pour un chantier étranger : pas de fuite).

## 8. Écrans

- `/finance/chantiers/:siteId/budget`, `/finance/avancement-chantiers`, `/finance/tableau-de-bord-chantiers` : chargés avec la session B ; états vides corrects (« Aucun budget n'est encore posé », « Aucun chantier n'est encore enregistré », « 0 résultat »). Aucune erreur console propre au module (l'avertissement antd Drawer `width` vient d'un composant partagé).
- Écran d'avancement : le formulaire n'est plus proposé pour un chantier clôturé.
- Les calculs affichés viennent de l'API (vérifiés ci-dessus). Non rejoué visuellement : les données de A ne sont pas accessibles depuis la session ouverte.

## 9. Langues

Accept-Language `en` et `ar` : les messages de validation de ce module restent en français (clé de traduction non présente dans les catalogues, hors périmètre de cette recette) ; les messages génériques (« Les données fournies sont invalides ») sont traduits. À traiter dans le lot i18n final.
