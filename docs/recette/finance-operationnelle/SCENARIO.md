# Recette Finance opérationnelle (spec 016) — scénario et résultats

Exécutant F1, lot 3 « recette FINANCE », 16/12/2026.
Agence de test : « Test - Pack Agence 3 ans » (`e5c77e8c-2c0b-4704-8725-7e8d22fe3222`).
Seconde agence pour l'isolation : « Test - Pack Syndic 3 ans » (`84778851-d87c-4d36-9bcf-3ba34f475ceb`).
API `http://localhost:8830/api`, web `http://localhost:3330`.

Comptes utilisés : admin agence (`agence-3ans@`), et trois membres créés pour la recette dans l'agence 3 ans
(rôles TENANT_ACCOUNTANT, TENANT_AGENT, TENANT_ADMIN : `comptable-3ans-f1@`, `agent-3ans-f1@`, `admin2-3ans-f1@`,
`@packs.immotopia.test`, mot de passe commun des packs). Le second admin sert aux règles de séparation des tâches
(un caissier ne valide pas sa propre caisse).

Légende : OK = conforme ; ÉCHEC = anomalie (voir ANOMALIES.md) ; « rejoué OK » = échec corrigé puis rejoué.

## 0. Contrôle de solde (priorité 0) — règle du 29/09/2026 : toute sortie qui rendrait un compte négatif est refusée

| #    | Étape                                                                                                                           | Attendu                                                                    | Résultat                                                                                                                                                                                                  |
| ---- | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0.1  | `POST /treasury/transfers` depuis « Compte d'exploitation — Ecobank » (solde 0), 1 000 FCFA                                     | 400 « Solde insuffisant sur … : 0 FCFA disponibles, 1 000 FCFA demandés. » | OK                                                                                                                                                                                                        |
| 0.2  | Idem avec montant 10^20 depuis la caisse (8 331 250)                                                                            | 400 Solde insuffisant (pas de dépassement numérique)                       | OK                                                                                                                                                                                                        |
| 0.3  | Compte neuf « Recette F1 Banque » (solde 0), alimenté de 100 000 par virement ; 5 virements simultanés de 30 000 vers la caisse | 3 acceptés (90 000), 2 refusés 400 ; solde final 10 000                    | OK (3×201, 2×400, solde 10 000)                                                                                                                                                                           |
| 0.4  | `POST /treasury/tax-remittances` 1 000 FCFA depuis Ecobank (vide)                                                               | 400 Solde insuffisant                                                      | OK                                                                                                                                                                                                        |
| 0.5  | Versement DGI 99 999 999 (> dû 3 306 228)                                                                                       | 409 « dépasse le montant dû » (contrôle du dû avant celui du solde)        | OK                                                                                                                                                                                                        |
| 0.6  | Annuler le virement d'alimentation (100 000) alors que le compte destinataire n'a plus que 10 000                               | refus : la contre-passation rendrait le compte négatif                     | ÉCHEC (accepté, solde -90 000) → FIN-02, rejoué OK (400 Solde insuffisant, solde inchangé)                                                                                                                |
| 0.7  | Reversement propriétaire 1 000 FCFA depuis Ecobank (vide)                                                                       | 400 Solde insuffisant                                                      | ÉCHEC (accepté) → FIN-08, rejoué OK                                                                                                                                                                       |
| 0.8  | Message en EN et AR (`Accept-Language`)                                                                                         | message traduit                                                            | ÉCHEC : sorti en français (texte à valeurs interpolées jamais traduisible) → FIN-01 ; code corrigé (`t()` à la levée) ; la traduction EN/AR attend l'ajout des catalogues (voir « nouveaux textes »)      |
| 0.9  | UI Trésorerie > Virements internes > Nouveau virement : Ecobank → Caisse principale, 5 000                                      | l'erreur est lisible, le formulaire reste ouvert                           | OK (toast « Solde insuffisant sur « Compte d’exploitation — Ecobank » : 0 FCFA disponibles, 5 000 FCFA demandés. … ») ; amélioré : solde du compte de départ affiché sous le champ, toast de 8 s (FIN-12) |
| 0.10 | Annulation d'un virement concurrente ×3                                                                                         | 1 × 200, 2 × 409, une seule contre-passation                               | OK                                                                                                                                                                                                        |

## 1. Comptes de trésorerie

| #    | Étape                                                                     | Attendu                                                            | Résultat                                                                        |
| ---- | ------------------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| 1.1  | Liste (admin)                                                             | 12 comptes, un défaut par nature (5711, 5211, 513, 5521–5524)      | OK                                                                              |
| 1.2  | Créer BANK 5290 « Recette F1 Banque »                                     | 201, solde 0                                                       | OK                                                                              |
| 1.3  | Même numéro 5290                                                          | 409                                                                | OK                                                                              |
| 1.4  | BANK avec numéro 5711 (préfixe incompatible)                              | 400                                                                | OK                                                                              |
| 1.5  | Numéro « 57A », libellé vide, libellé 121 car., nature inconnue           | 400 validation                                                     | OK ×4                                                                           |
| 1.6  | Modifier : libellé ; `accountNumber`/`kind` dans le corps                 | libellé changé, numéro et nature ignorés                           | OK                                                                              |
| 1.7  | Marquer 5290 par défaut BANK                                              | l'ancien défaut perd son statut (un seul défaut)                   | OK                                                                              |
| 1.8  | Désactiver le défaut BANK (Banque principale)                             | un autre compte actif devient défaut ; l'inactif n'est plus défaut | ÉCHEC (restait « défaut » inactif) → FIN-03, rejoué OK (Ecobank devient défaut) |
| 1.9  | `isDefault:true` + `isActive:false` ensemble                              | 400                                                                | ÉCHEC (accepté) → FIN-03, rejoué OK                                             |
| 1.10 | Virement vers un compte désactivé                                         | 400 « destination désactivé »                                      | OK                                                                              |
| 1.11 | Désactiver le dernier compte actif d'une nature                           | 400                                                                | OK (garde existante)                                                            |
| 1.12 | PATCH sur un id inexistant                                                | 404                                                                | OK                                                                              |
| 1.13 | PATCH, virement, DGI, session de caisse avec un compte de l'agence Syndic | même réponse qu'un id inexistant                                   | ÉCHEC partiel : 400 au lieu de 404 → FIN-11, rejoué OK (404)                    |
| 1.14 | Désactiver un compte dont le solde est non nul                            | (règle métier non définie)                                         | Constat : accepté — voir « Questions »                                          |

## 2. Virements internes

| #    | Étape                                                                                                                                      | Attendu                                      | Résultat                                                                                                          |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 2.1  | Montant 0, -5                                                                                                                              | 400 « supérieur à 0 »                        | OK                                                                                                                |
| 2.2  | Même compte départ/arrivée                                                                                                                 | 400                                          | OK                                                                                                                |
| 2.3  | Date « 2026-02-31 »                                                                                                                        | 400                                          | ÉCHEC (acceptée, reportée au 3 mars) → FIN-04, rejoué OK                                                          |
| 2.4  | Date 1900-01-01 / 2099-12-31 / 2027-06-01                                                                                                  | 400                                          | ÉCHEC (acceptées ; deux journaux 1900/2099 créés) → FIN-04, rejoué OK (« trop ancienne » / « pas dans le futur ») |
| 2.5  | Date « abc »                                                                                                                               | 400                                          | OK                                                                                                                |
| 2.6  | Numérotation VIR-2026-0059… sans trou ni doublon sous charge (5 simultanés)                                                                | séquentielle                                 | OK                                                                                                                |
| 2.7  | Annuler (motif « a », 1 car.)                                                                                                              | 400                                          | OK                                                                                                                |
| 2.8  | Annuler un virement inexistant                                                                                                             | 404                                          | OK                                                                                                                |
| 2.9  | Annuler deux fois                                                                                                                          | 409 « déjà annulé »                          | OK                                                                                                                |
| 2.10 | Filtres : `minAmount`/`maxAmount`, `status=VOIDED`, `search=%`, `from>to` ; pagination `page=1&limit=3` (total 218), `page=0`, `limit=500` | filtres appliqués ; 400 sur bornes invalides | OK                                                                                                                |

## 3. Retenues à la source et versements DGI

| #   | Étape                                                           | Attendu                                               | Résultat                                                  |
| --- | --------------------------------------------------------------- | ----------------------------------------------------- | --------------------------------------------------------- |
| 3.1 | `GET /treasury/withholding`                                     | collecté 31 032 228 − versé 27 726 000 = dû 3 306 228 | OK (calcul recoupé : 31 032 228 − 27 726 000 = 3 306 228) |
| 3.2 | Liste des versements (DGI-2026-0004 …)                          | triée par date décroissante                           | OK                                                        |
| 3.3 | Versement > dû                                                  | 409                                                   | OK                                                        |
| 3.4 | Versement depuis compte vide                                    | 400 Solde insuffisant                                 | OK                                                        |
| 3.5 | Date de versement invalide (31 février, 1900, futur)            | 400                                                   | rejoué OK (même schéma que 2.3/2.4)                       |
| 3.6 | Paramètre `withholdingStartsOn` « 2026-02-31 » / « 2026-13-01 » | 400                                                   | ÉCHEC (accepté, reporté) → FIN-10, rejoué OK              |

## 4. Caisse (sessions, écart)

| #    | Étape                                                                                              | Attendu                                      | Résultat                                                                                                                                                            |
| ---- | -------------------------------------------------------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 4.1  | Ouvrir une 2e caisse alors qu'une est ouverte                                                      | 409                                          | OK                                                                                                                                                                  |
| 4.2  | Fond de caisse négatif                                                                             | 400                                          | OK                                                                                                                                                                  |
| 4.3  | Clôture sans montant ni billetage                                                                  | 400                                          | OK                                                                                                                                                                  |
| 4.4  | Clôture montant négatif                                                                            | 400                                          | OK                                                                                                                                                                  |
| 4.5  | Écart (140 000 compté / 150 000 attendu) sans motif                                                | 400 « Expliquez l'écart (-10 000 FCFA) »     | OK                                                                                                                                                                  |
| 4.6  | Billetage incohérent avec le total saisi / valeur « 7 » / nombre décimal                           | 400 ×3                                       | OK                                                                                                                                                                  |
| 4.7  | Clôture par un autre utilisateur que le caissier                                                   | 403                                          | OK                                                                                                                                                                  |
| 4.8  | Clôture par billetage (14 × 10 000) avec motif                                                     | CLOSED, écart -10 000                        | OK                                                                                                                                                                  |
| 4.9  | Clôturer deux fois                                                                                 | 409                                          | OK                                                                                                                                                                  |
| 4.10 | Validation par le caissier                                                                         | 403 « ne valide pas sa propre caisse »       | OK                                                                                                                                                                  |
| 4.11 | Validation par le comptable (sans FINANCE_DOCUMENTS_VALIDATE)                                      | 403                                          | OK                                                                                                                                                                  |
| 4.12 | Validation par admin2 ×3 simultanées                                                               | 1 × 200, 2 × 409, une seule écriture d'écart | OK                                                                                                                                                                  |
| 4.13 | Écriture d'écart au journal OP-CASH : débit 6588 / crédit 5711, 10 000                             | équilibrée                                   | OK                                                                                                                                                                  |
| 4.14 | Trois ouvertures simultanées par le même caissier                                                  | une seule caisse ouverte                     | ÉCHEC (2 caisses ouvertes CAI-0018 et 0019, 3e en 409 « Cette ressource existe déjà ») → FIN-06, rejoué OK (1 × 201, 2 × 409 « Vous avez déjà une caisse ouverte ») |
| 4.15 | Trois clôtures simultanées                                                                         | 1 × 200, 2 × 409                             | OK (après durcissement atomique)                                                                                                                                    |
| 4.16 | Filtres `status`, `hasDifference`, `from/to`, `page=0`, `status=XX`, date 31/02 ; session inconnue | filtres OK ; 400/404                         | OK                                                                                                                                                                  |

## 5. Comptabilité (journal, grand livre, balance, mandants)

| #    | Étape                                                                                                                                        | Attendu                                                                                                                  | Résultat                                                                                                           |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| 5.1  | Balance générale 2026 : Σ débit = Σ crédit (ouverture, mouvements, soldes)                                                                   | 401 362 500 / 647 173 608 / 618 677 600 des deux côtés                                                                   | OK, vérifié à la main sur les 37 lignes (recalcul : mêmes totaux ; solde = ouverture + mouvement sur chaque ligne) |
| 5.2  | Journal 2026 (CSV) : débit = crédit global et par pièce                                                                                      | 2 742 lignes, 1 371 pièces, 647 173 608 = 647 173 608, 0 pièce déséquilibrée                                             | OK                                                                                                                 |
| 5.3  | Mouvements du 411 : balance vs journal                                                                                                       | 94 729 450 / 80 183 450                                                                                                  | OK (concordance exacte)                                                                                            |
| 5.4  | Exports CSV/XLSX balance, journal, grand livre (compte 411), balance auxiliaire mandants                                                     | 200, types `text/csv; charset=utf-8` et `…spreadsheetml.sheet`, en-tête `Content-Disposition`, BOM UTF-8, séparateur `;` | OK ; XLSX reconnu « Microsoft Excel 2007+ »                                                                        |
| 5.5  | Filtres : journal `OP-BANK` (754 écritures), compte 411 (263), recherche `%` (269, joker neutralisé), `limit=101`, `page=0`, journal « a b » | filtres corrects ; 400                                                                                                   | OK                                                                                                                 |
| 5.6  | Balance : `class=0`, `class=10`, `format=pdf`, paramètre inconnu                                                                             | 400                                                                                                                      | OK                                                                                                                 |
| 5.7  | Période `from=2026-13-01`                                                                                                                    | 400 clair « n'existe pas »                                                                                               | ÉCHEC (« date de début postérieure à la date de fin », mois 13 reporté) → FIN-05, rejoué OK                        |
| 5.8  | Période inversée, `from=2026-02-31`, compte 9999 (404), mandant inconnu (404), nature « XX » (400)                                           | 400/404                                                                                                                  | OK                                                                                                                 |
| 5.9  | Balance auxiliaire mandants = compte 4731 : 409 445 422                                                                                      | contrôle `difference` 0, `isBalanced` true                                                                               | OK                                                                                                                 |
| 5.10 | UI /finance/comptabilite (journal) : 1 379 résultats, boutons Actualiser / Exporter Excel / CSV                                              | rendu sans erreur                                                                                                        | OK                                                                                                                 |

## 6. Facturation (billing-runs), balance clients, balance âgée, relevé

| #    | Étape                                                                                                                                        | Attendu                                                                 | Résultat                                                                                                        |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 6.1  | Liste des 38 campagnes                                                                                                                       | décembre 2023 → janvier 2027, toutes DONE                               | OK                                                                                                              |
| 6.2  | Création : libellé blanc, mois 13, année 1999                                                                                                | 400                                                                     | OK (libellé blanc : 400 après FIN-13)                                                                           |
| 6.3  | Relancer décembre 2026 ×2 simultanés                                                                                                         | idempotent, aucun doublon d'échéance (motif INSTALLMENT_ALREADY_EXISTS) | OK                                                                                                              |
| 6.4  | Comptable crée une campagne                                                                                                                  | autorisé (FINANCE_DOCUMENTS_CREATE)                                     | OK (201)                                                                                                        |
| 6.5  | Balance clients : 47 locataires, Σ solde 10 209 225, billed − settled = solde sur chaque ligne                                               | cohérent                                                                | OK                                                                                                              |
| 6.6  | Balance âgée : Σ tranches 0-30 = 3 142 850, 30-60 = 636 500, 60-90 = 6 429 875, > 90 = 0 ; recalcul direct sur les échéances impayées        | mêmes montants                                                          | OK                                                                                                              |
| 6.7  | Contrôle manuel Yacouba Bamba : échéance 277 200 impayée à moins de 30 jours + 274 000 à échoir → total âgé 551 200, solde comptable 277 200 | tranches exactes                                                        | OK                                                                                                              |
| 6.8  | Contrôle manuel Plateau Assurances (Cocody Angré) : 4 627 350 en retard de 60 à 90 jours                                                     | idem                                                                    | OK                                                                                                              |
| 6.9  | `asOf=2026-02-31` / `from=2026-13-01` / période inversée                                                                                     | 400                                                                     | ÉCHEC (« asOf » reporté au 03/03) → FIN-07, rejoué OK                                                           |
| 6.10 | Balance âgée à une date passée (`asOf=2026-06-30`)                                                                                           | écart (`gap`) nul                                                       | Constat : écart 2 578 650 (les échéances se jugent sur leur statut actuel) — observation, voir ANOMALIES FIN-15 |
| 6.11 | Relevé de compte tiers : lignes, soldes cumulés, double écriture avance / affectation                                                        | cohérent (net nul)                                                      | OK                                                                                                              |
| 6.12 | UI /finance/balance-agee, /finance/facturation                                                                                               | listes chargées, 38 campagnes                                           | OK                                                                                                              |

## 7. Comptes propriétaires, reversements

| #   | Étape                                                | Attendu               | Résultat                                                                       |
| --- | ---------------------------------------------------- | --------------------- | ------------------------------------------------------------------------------ |
| 7.1 | Liste des propriétaires (solde, dernier reversement) | OK                    | OK                                                                             |
| 7.2 | Reversement 0 / -1 / 3 décimales / 99 999 999 999    | 400                   | OK                                                                             |
| 7.3 | Reversement > solde dû                               | 409                   | OK                                                                             |
| 7.4 | Date 2026-02-31 / futur / « abc »                    | 400                   | OK                                                                             |
| 7.5 | Date 2026-13-01 / 1900 / 1999                        | 400                   | ÉCHEC (1900 accepté, REV-1900-0001 créé ; mois 13 reporté) → FIN-09, rejoué OK |
| 7.6 | Propriétaire inconnu                                 | 404                   | OK                                                                             |
| 7.7 | Annuler deux fois                                    | 409                   | OK                                                                             |
| 7.8 | Reversement depuis compte vide                       | 400 Solde insuffisant | voir 0.7                                                                       |

## 8. Associations (partnerships) et commissions des agents

| #    | Étape                                                                        | Attendu                             | Résultat                                                                   |
| ---- | ---------------------------------------------------------------------------- | ----------------------------------- | -------------------------------------------------------------------------- |
| 8.1  | Création, libellé blanc                                                      | 400                                 | OK                                                                         |
| 8.2  | Quote-part 60 puis 0 / -5 / 101 / « abc »                                    | 400 sauf 60                         | OK                                                                         |
| 8.3  | 33,3333                                                                      | arrondi à 33,33, total 93,33 %      | OK                                                                         |
| 8.4  | Somme > 100 % (5 ajouts simultanés de 20 % sur 60 %)                         | 2 acceptés, 3 refusés ; total 100 % | OK                                                                         |
| 8.5  | Retrait d'un associé sans ventilation                                        | 200                                 | OK                                                                         |
| 8.6  | Part de l'agence = 100 % − Σ quotes-parts                                    | 0 % à 100 % de parts                | OK                                                                         |
| 8.7  | Commissions de décembre 2026 : Rodrigue Aké 40 % × (1 434 + 24 000) = 10 174 | 574 + 9 600 = 10 174                | OK (calcul à la main : 1 434 × 40 % = 573,6 → 574 ; 24 000 × 40 % = 9 600) |
| 8.8  | Période absente / 2026-13 / « abc » / 2026-1                                 | 400                                 | OK                                                                         |
| 8.9  | Taux agent 101 / -1 / « abc »                                                | 400                                 | OK                                                                         |
| 8.10 | Taux d'un collaborateur d'une autre agence                                   | 404                                 | OK                                                                         |

## 9. Paramètres financiers de l'agence

| #   | Étape                                                                                   | Attendu                                                  | Résultat |
| --- | --------------------------------------------------------------------------------------- | -------------------------------------------------------- | -------- |
| 9.1 | Lecture                                                                                 | taux TVA 18, honoraires 10 % loyer seul, retenue 12/15 % | OK       |
| 9.2 | TVA 101 / -1, compte « 47A1 », pénalités agence sans compte, forfait FIXED sans montant | 400                                                      | OK       |
| 9.3 | Écriture par le comptable                                                               | 403 TENANT_SETTINGS_EDIT                                 | OK       |
| 9.4 | `withholdingStartsOn` inexistant                                                        | 400                                                      | voir 3.6 |
| 9.5 | UI /settings/finance                                                                    | formulaire chargé                                        | OK       |

## 10. Importation (rapprochement colonnes ↔ champs, fichier invalide, doublons)

Joué par test unitaire `apps/web/src/__tests__/finance/importation-recette.test.ts` (pas d'envoi de fichier dans
l'onglet : le navigateur partagé n'accepte pas de dépôt de fichier) et par l'écran (étape 1 chargée).

| #    | Étape                                                                         | Attendu                                      | Résultat                                                    |
| ---- | ----------------------------------------------------------------------------- | -------------------------------------------- | ----------------------------------------------------------- |
| 10.1 | En-têtes « Prestataire / N° facture / Date / Libellé / Total / Total »        | champs proposés, une seule colonne par champ | OK                                                          |
| 10.2 | Colonne inconnue                                                              | aucun champ                                  | OK                                                          |
| 10.3 | Ligne complète                                                                | valide                                       | OK                                                          |
| 10.4 | Montant -500, 0, « abc » ; date 31/02 ; référence manquante ; chantier absent | erreurs de ligne                             | ÉCHEC sur le montant 0 et la date 31/02 → FIN-18, rejoué OK |
| 10.5 | Ligne recopiée deux fois                                                      | 2e marquée doublon, reste cochée             | OK                                                          |
| 10.6 | Ligne déjà en base                                                            | doublon signalé                              | OK                                                          |
| 10.7 | Fichier vide, .pdf, .xlsm, faux .xlsx                                         | erreurs de fichier typées                    | OK                                                          |
| 10.8 | CSV à point-virgule                                                           | séparateur détecté                           | OK                                                          |

## 11. File de validation

| #    | Étape                                           | Attendu                                    | Résultat |
| ---- | ----------------------------------------------- | ------------------------------------------ | -------- |
| 11.1 | `GET /finance/validation-queue` (admin)         | pièces en attente (factures fournisseurs…) | OK       |
| 11.2 | Filtre `documentType=XX`, `createdByUserId=abc` | 400                                        | OK       |
| 11.3 | Comptable et agent                              | 403 FINANCE_DOCUMENTS_VALIDATE             | OK       |

## 12. Permissions par rôle (statuts HTTP)

| Endpoint                                                                                                      | admin | comptable | agent   | admin2 |
| ------------------------------------------------------------------------------------------------------------- | ----- | --------- | ------- | ------ |
| lectures trésorerie, caisse, journal, balances, facturation, associations, comptes propriétaires, commissions | 200   | 200       | 403     | 200    |
| écriture compte de trésorerie (FINANCE_SETTINGS_MANAGE)                                                       | 201   | 403       | 403     | 201    |
| validation d'une caisse (FINANCE_DOCUMENTS_VALIDATE)                                                          | 200   | 403       | 403     | 200    |
| `/settings/finance` (lecture)                                                                                 | 200   | 403       | **200** | 200    |
| `/settings/finance/agents` (lecture)                                                                          | 200   | 403       | **200** | 200    |
| `/finance/validation-queue`                                                                                   | 200   | 403       | 403     | 200    |

Constat : un TENANT_AGENT lit les paramètres financiers de l'agence et le taux de commission de chaque collègue
(permission `TENANT_SETTINGS_VIEW`) — voir FIN-14.

## 13. Isolation entre agences

| #    | Étape                                                                                       | Attendu                          | Résultat                                                   |
| ---- | ------------------------------------------------------------------------------------------- | -------------------------------- | ---------------------------------------------------------- |
| 13.1 | Admin A lit `/tenants/<B>/…`                                                                | refus de l'accès au tenant       | OK (403)                                                   |
| 13.2 | Admin A, sur son tenant, cite un compte, un virement, un compte tiers, un propriétaire de B | même réponse qu'un id inexistant | OK (404 ; 404 pour les comptes de trésorerie après FIN-11) |
| 13.3 | Aucun `tenantId` accepté en paramètre                                                       | ignoré                           | OK                                                         |

## 14. Console, FR/EN/AR, RTL

| #    | Étape                                                                                                                                                                    | Résultat                                                                                                                                                                                |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 14.1 | Console navigateur sur Trésorerie, Caisse, Comptabilité, Facturation, Balance âgée, Associations, Comptes propriétaires, Commissions, Importation, Paramètres financiers | aucune erreur applicative ; seulement les avertissements antd « deprecated » (Drawer `width`, Space `direction`, Alert `message`, Modal `destroyOnClose`) — non traités, hors périmètre |
| 14.2 | Messages d'erreur API EN/AR (en-tête `Accept-Language`)                                                                                                                  | messages statiques traduits (ex. « The data supplied is invalid. ») ; messages dynamiques non traduits tant que les catalogues n'ont pas les nouvelles clés (voir FIN-01)               |
| 14.3 | RTL                                                                                                                                                                      | non joué dans le navigateur : changer la langue de l'interface modifie le compte partagé avec les autres lots                                                                           |
