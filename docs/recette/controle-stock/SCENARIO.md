# Scénario de recette - Contrôle de stock (spec 040)

Exécuté le 16/12/2026 sur http://localhost:3330 / API http://localhost:8830, base jetable `immotopia_recette_modules`.
Agence principale : Pack Promoteur 6 mois (86288ba9-e650-4ce6-8172-332da473fa2f), admin promoteur@, magasinier-promoteur@, comptable-promoteur@, chef-promoteur@.
Agence tierce (isolation) : Pack Opérateur intégré 6 mois (77137b28-...), admin integre@.
Méthode : API (curl, cookie jar propre) pour tout le métier ; UI par un Chrome headless à contexte isolé (Playwright, profil vierge) car le navigateur intégré et chrome-devtools partagent le cookie des autres lots.
Données préfixées RECETTE-STOCK. Légende : PASS / FAIL (-> anomalie) / NT (non testé, raison).

## 1. Préconditions et jeu de données

| #   | Étape                                                               | Attendu             | Résultat             |
| --- | ------------------------------------------------------------------- | ------------------- | -------------------- |
| 1.1 | Créer chantier RECETTE-STOCK Chantier A (POST /finance/sites)       | 201, PLANNED        | PASS                 |
| 1.2 | Basculer le chantier au stock (POST sites/:id/stock/enable)         | 200, lieu SITE créé | PASS (lieu 9ce5d383) |
| 1.3 | Créer magasin central (POST stock/locations WAREHOUSE)              | 201                 | PASS                 |
| 1.4 | Fournisseur + facture 800 000 (2 lignes quantité/prix) + validation | 201 puis VALIDATED  | PASS                 |

## 2. Référentiel (articles, lieux, preneurs)

| #    | Étape                                                                                   | Attendu                                          | Résultat                                                                                  |
| ---- | --------------------------------------------------------------------------------------- | ------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| 2.1  | Créer article RS-CIM-001 / RS-SAB-001                                                   | 201                                              | PASS                                                                                      |
| 2.2  | Doublon de référence exact                                                              | 409                                              | PASS ("Un article porte déjà cette référence")                                            |
| 2.3  | Doublon de référence en casse différente (rs-cim-001)                                   | refus ou toléré (décision)                       | PASS avec réserve : accepté (201), unicité sensible à la casse -> hypothèse H1            |
| 2.4  | Référence vide / espaces                                                                | 400                                              | PASS                                                                                      |
| 2.5  | Libellé 5 000 caractères, référence 300 caractères                                      | 400 (borne)                                      | FAIL puis corrigé : acceptés en 201 -> STK-01 ; après correctif 400 avec message de borne |
| 2.6  | Caractères spéciaux, arabe, guillemets, `=HYPERLINK(...)`, `<b>` dans le libellé        | stocké tel quel, affiché échappé, CSV neutralisé | PASS (UI affiche littéralement ; CSV : protection prévue par lib/csv)                     |
| 2.7  | Désactiver un article puis réceptionner                                                 | 409 STOCK_ITEM_INACTIVE                          | PASS                                                                                      |
| 2.8  | Corriger l'unité d'un article ; modifier la référence                                   | unité OK ; référence refusée (champ inconnu)     | PASS                                                                                      |
| 2.9  | Recherche (cim / gros / lave sans accent / arabe), filtre famille, isActive, onlyActive | résultats justes                                 | PASS                                                                                      |
| 2.10 | Pagination limit=2&page=2, limit=101, page=0                                            | page 2 OK ; 400 ; 400                            | PASS                                                                                      |
| 2.11 | Lieu : libellé doublon, SITE sans siteId, libellé avec accents/`&`/`<i>`, désactivation | 409 / 400 / 201 / 200                            | PASS                                                                                      |
| 2.12 | Preneur : création, doublon actif même nom+équipe, schéma strict                        | 201 / 409 STOCK_TAKER_DUPLICATE / 400            | PASS                                                                                      |

## 3. Réception, valorisation (coût moyen pondéré)

| #   | Étape                                                                                                                                               | Attendu                                                 | Résultat |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | -------- |
| 3.1 | Réception quantité -5 et 0                                                                                                                          | 400                                                     | PASS     |
| 3.2 | Réception 60 ciment sans prix ni ligne de facture                                                                                                   | entrée à valeur 0, source NONE, alerte RECEIPT_UNVALUED | PASS     |
| 3.3 | Réception 10 sable avec ligne de facture (15 000) puis 10 à 21 000 déclaré                                                                          | coût moyen 18 000, valeur 360 000                       | PASS     |
| 3.4 | Quantité décimale 0,12345                                                                                                                           | arrondie à 4 décimales (0,1235)                         | PASS     |
| 3.5 | Prix négatif ; date future ; date trop ancienne (limite 7 j)                                                                                        | 400                                                     | PASS     |
| 3.6 | Réception sur lieu de chantier avec ligne de facture (6 500)                                                                                        | 201, coût 6 500                                         | PASS     |
| 3.7 | Réception répétée sur la même facture / valeur reçue > facture                                                                                      | succès + alertes RECEIPT_REPEATED, RECEIPT_OVER_INVOICE | PASS     |
| 3.8 | Sortie : coût de sortie = coût moyen courant (17 890,1285) ; valeur arrondie au franc                                                               | cohérent, dérive d'arrondi < 1 FCFA                     | PASS     |
| 3.9 | Chantier basculé : facture datée du jour -> entrée au 311, coût chantier inchangé (P-7) ; facture antérieure à la bascule -> charge (règle de date) | pas de double comptage                                  | PASS     |

## 4. Sorties, transferts, retours, rebuts

| #    | Étape                                                                 | Attendu                                                        | Résultat |
| ---- | --------------------------------------------------------------------- | -------------------------------------------------------------- | -------- |
| 4.1  | Sortie sans preneur ni demandeur                                      | 400 STOCK_REQUESTER_REQUIRED                                   | PASS     |
| 4.2  | Sortie 999 > stock                                                    | 409 STOCK_INSUFFICIENT avec disponible                         | PASS     |
| 4.3  | Sortie valide (bon BS-2026-00001), chantier imputé                    | 201, coût chantier monte                                       | PASS     |
| 4.4  | Réglage requireTaker=true puis sortie en texte libre                  | 400 STOCK_TAKER_REQUIRED ; avec takerId 201                    | PASS     |
| 4.5  | Sortie avec chantier ou article d'une autre agence / inexistant       | 404                                                            | PASS     |
| 4.6  | Transfert magasin -> chantier (4 m3)                                  | 201, 2 mouvements, aucune imputation                           | PASS     |
| 4.7  | Transfert même lieu ; quantité > stock ; lieu d'une autre agence      | 400 ; 409 ; 404                                                | PASS     |
| 4.8  | Rebut avec motif BREAKAGE ; motif interdit (SITE_SUPPLY) ; sans motif | 201 / 400 STOCK_REASON_NOT_ALLOWED / 400 STOCK_REASON_REQUIRED | PASS     |
| 4.9  | Retour fournisseur 2 m3 ; retour > reçu                               | 201 / 409 STOCK_RETURN_EXCEEDS_RECEIVED (reste 118,1235)       | PASS     |
| 4.10 | Idempotence clientRequestId (rebut rejoué)                            | 2e appel 200 sans doublon                                      | PASS     |

## 5. Inventaire / comptages

| #    | Étape                                                                                                           | Attendu                                                                                | Résultat                                 |
| ---- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ---------------------------------------- |
| 5.1  | Ouvrir un inventaire ; second sur le même lieu                                                                  | 201 ; 409 STOCK_COUNT_ALREADY_OPEN                                                     | PASS                                     |
| 5.2  | Ligne quantité négative                                                                                         | 400                                                                                    | PASS                                     |
| 5.3  | Compter (ciment 58 vs 60 ; sable 10 vs 11,1235), clore                                                          | COUNTED, écarts calculés                                                               | PASS                                     |
| 5.4  | Valider sans justification                                                                                      | 409 STOCK_COUNT_UNJUSTIFIED_VARIANCE (liste des articles)                              | PASS                                     |
| 5.5  | Justifier (motif + précision), valider seul puis avec dérogation courte/valide                                  | 400 SELF_VALIDATION_REASON_REQUIRED x2 puis 200 ; mouvements ADJUSTMENT PVI-2026-00001 | PASS                                     |
| 5.6  | Inventaire d'ouverture sur un magasin                                                                           | 400 STOCK_OPENING_COUNT_NOT_ALLOWED                                                    | PASS                                     |
| 5.7  | Comptage à l'aveugle par le magasinier : quantités attendues masquées ; validation 403 ; validation par l'admin | masqué / 403 / 200                                                                     | PASS                                     |
| 5.8  | Écarter une ligne (motif 2 caractères puis valide) ; ligne à recompter dans la liste des lieux                  | 400 / 200 ; toRecount renseigné                                                        | PASS                                     |
| 5.9  | Annuler un brouillon (motif court puis valide) ; annuler 2 fois ; compter sur inventaire annulé                 | 400 / 200 / 409 STOCK_COUNT_WRONG_STATUS x2                                            | PASS                                     |
| 5.10 | Filtres liste (status, kind, withLines, status invalide)                                                        | 200 / 400                                                                              | PASS                                     |
| 5.11 | PDF d'un bon de réception, d'un PV d'inventaire, rapport d'inventaire                                           | 200 application/pdf, %PDF-                                                             | PASS                                     |
| 5.12 | Pièce jointe PNG sur bon ; contenu non image avec en-tête GIF ; liste                                           | 201 / 400 STOCK_ATTACHMENT_TYPE / liste                                                | PASS (contrôle par contenu, pas par nom) |

## 6. Contrôle (alertes, seuils, indicateurs)

| #   | Étape                                                                                  | Attendu                                     | Résultat                                                                                |
| --- | -------------------------------------------------------------------------------------- | ------------------------------------------- | --------------------------------------------------------------------------------------- |
| 6.1 | Sortie 792 328 > seuil 500 000                                                         | alerte LARGE_ISSUE                          | PASS                                                                                    |
| 6.2 | Marquer l'alerte traitée avec note ; filtres OPEN / ACKNOWLEDGED                       | disparaît de OPEN, présente en ACKNOWLEDGED | PASS                                                                                    |
| 6.3 | Seuils : valeur négative 400 ; backdating 400 jours 400 ; update valide 200            | OK                                          | PASS                                                                                    |
| 6.4 | Indicateurs mois valides ; mois 2026-13 ; période inversée                             | 200 / 400 / 400                             | PASS                                                                                    |
| 6.5 | Écart d'inventaire déclenché par le seuil en pourcentage seul : message                | cite le seuil en %                          | FAIL puis corrigé : citait le seuil en FCFA (13 000 FCFA, seuil 100 000 FCFA) -> STK-02 |
| 6.6 | Vision STOCK_VISION_PROVIDER=fake / comptages terrain WhatsApp                         | hors tâche (autre exécutant)                | NT                                                                                      |
| 6.7 | Journal : filtres type, search, siteId, from, type invalide, export CSV (BOM, ;, CRLF) | 200 / 400 ; CSV conforme                    | PASS ; `page` n'existe pas (pagination par curseur nextCursor)                          |

## 7. Permissions par rôle (matrice 200/201 = autorisé, 403 = refusé)

| Route                                                                                                                                                                                                          | admin   | magasinier         | comptable          | chef de chantier   |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ------------------ | ------------------ | ------------------ |
| lire articles/soldes/journal                                                                                                                                                                                   | 200     | 200                | 200                | 403                |
| alertes                                                                                                                                                                                                        | 200     | 403                | 403                | 403                |
| indicateurs, réglages (GET)                                                                                                                                                                                    | 200     | 403                | 200                | 403                |
| créer article, PATCH réglages                                                                                                                                                                                  | 201/200 | 403                | 403                | 403                |
| sortie                                                                                                                                                                                                         | 201     | 201                | 201                | 403                |
| rebut                                                                                                                                                                                                          | 201     | 403                | 403                | 403                |
| ouvrir un inventaire                                                                                                                                                                                           | 201     | passe (409 ouvert) | passe (409 ouvert) | passe (409 ouvert) |
| créer un preneur                                                                                                                                                                                               | 201     | passe              | passe              | 403                |
| valider un inventaire                                                                                                                                                                                          | 200     | 403                | non joué           | non joué           |
| onglet WhatsApp (overview)                                                                                                                                                                                     | 200     | 403                | 403                | 403                |
| Résultat : conforme à la table B1-R1 de la spec. Chef de chantier : seul STOCK_COUNT (seed site-manager-role-seed.ts), donc comptages terrain sans lecture du stock par l'API classique : PASS, voir H3. PASS. |

## 8. Isolation entre agences

| #   | Étape                                                                | Attendu       | Résultat |
| --- | -------------------------------------------------------------------- | ------------- | -------- |
| 8.1 | Admin Intégré sur l'URL du tenant Promoteur (GET/POST items)         | 403           | PASS     |
| 8.2 | Admin Promoteur : GET/PATCH article de l'Intégré                     | 404           | PASS     |
| 8.3 | Inventaire / réception / transfert avec lieu ou article de l'Intégré | 404 NOT_FOUND | PASS     |
| 8.4 | Intégré lit inventaire, bon, acquitte alerte du Promoteur            | 404 x3        | PASS     |
| 8.5 | UUID mal formé / inexistant                                          | 400 / 404     | PASS     |

## 9. Interface (Playwright headless, contexte isolé, compte promoteur@)

| #   | Étape                                                                                              | Attendu                                           | Résultat                                                                                                                                                |
| --- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 9.1 | Ouvrir /stock, /stock/magasin, /inventaire, /preneurs, /controle, /parametrage, /comptages-terrain | rendu, données, aucune erreur réseau 4xx/5xx      | PASS (7 écrans, 0 requête en erreur)                                                                                                                    |
| 9.2 | Console                                                                                            | pas d'erreur applicative                          | PASS avec réserve : warnings antd (Drawer width, Space direction, Alert message, InputNumber addonAfter) et React Router future flags, globaux au front |
| 9.3 | EN                                                                                                 | libellés traduits                                 | PASS avec réserves de traduction (voir ANOMALIES STK-03, cosmétique)                                                                                    |
| 9.4 | AR                                                                                                 | dir=rtl, lang=ar, mise en page retournée          | PASS (capture contrôle : onglets, tableau, fil d'Ariane inversés)                                                                                       |
| 9.5 | Modale Nouvel article                                                                              | champs, maxLength, bouton désactivé tant que vide | PASS après STK-01 (maxLength ajoutés)                                                                                                                   |
| 9.6 | Menu du magasinier / comptable / chef côté UI                                                      | entrées selon droits                              | NT (parcours par API ; risque de partage de session évité)                                                                                              |
| 9.7 | Exports UI (Exporter) / clics de formulaire réception, sortie                                      | NT : couverts par API (3.x, 4.x, 6.7)             |

## 10. Suppression / archivage

Aucune suppression de matière par conception : désactivation (articles, lieux, preneurs) et annulation (inventaire brouillon) vérifiées en 2.7, 2.11, 2.12, 5.9. PASS.
