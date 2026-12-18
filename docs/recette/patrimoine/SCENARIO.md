# Recette du module Patrimoine (lot 4) — scénario de bout en bout

Date : 16/12/2026. Environnement : web http://localhost:3330, API http://localhost:8830 (base jetable
`immotopia_recette_modules`, envois sortants factices, `SUBSCRIPTION_ENFORCEMENT=warn`).
Agences : Patrimoine Pro 3 ans (`fa3d9e12-5e98-4432-b80d-6c43eea776a3`, 27 biens, riche), Patrimoine Essentiel 3 ans
(`f527c680-28a1-4be7-9556-7f3a0dffccf9`), agence Agence 3 ans (`e5c77e8c-…`, rôle d'attaquant pour l'isolation).
Comptes : `patrimoine-pro-3ans@` / `patrimoine-essentiel-3ans@` (`@packs.immotopia.test`, `PackTest@2026`) ; espace
particulier créé par la recette (voir bloc D).

Le scénario est joué en deux couches complémentaires :

- **Couche API** (curl, statuts HTTP, calculs refaits à la main) : quatre blocs détaillés, un fichier par bloc
  (près de 450 étapes numérotées) :
  - [SCENARIO-A-actifs.md](SCENARIO-A-actifs.md) — specs 015, 023, 024 : actifs de chaque classe, valorisations, dettes,
    valeur nette (total, parts, fiabilité), entités détentrices, détentions, fiscalité CI 2026, exports, isolation.
  - [SCENARIO-B-projections.md](SCENARIO-B-projections.md) — specs 025, 029, 030, 038 : projections et scénarios, rendements
    et ratios bancaires, plan de trésorerie, appels d'import en masse, permissions.
  - [SCENARIO-C-liens-acces.md](SCENARIO-C-liens-acces.md) — specs 031, 034, 039 : accès tiers, relevés et liens
    sécurisés, lien de paiement (simulateur), isolation.
  - [SCENARIO-D-assurances-foncier-particuliers.md](SCENARIO-D-assurances-foncier-particuliers.md) — specs 032, 033, 026 :
    polices, sinistres (machine à états), journal d'entretien, régularisation foncière, espace particulier libre-service.
- **Couche navigateur** (Chrome piloté par DevTools, lecture du texte et des statuts réseau plutôt que de captures) :
  étapes N1 à N14 ci-dessous.

## Couche navigateur

| N   | Étape                                                                                                                                                                                                               | Attendu                                                            | Résultat                                                                                                     |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| N1  | Connexion Patrimoine Pro 3 ans, menu Patrimoine (13 entrées)                                                                                                                                                        | toutes les entrées ouvrent leur écran                              | PASS (menu complet : un tenant AGENCY garde le menu d'agence, comportement voulu par la spec 026 FR-008)     |
| N2  | Parcours des 13 écrans (vue consolidée, valeur nette, actifs, projections, performance, travaux, trésorerie, importation, sinistres, relevés, entités, paramètres fiscaux, accès partagés, régularisation foncière) | aucun 4xx/5xx, texte attendu                                       | PASS (aucune réponse ≥ 400 relevée sur le parcours ; coupures 0 = redémarrages de l'API par les autres lots) |
| N3  | Valeur nette : totaux, répartition par classe, historique, dettes                                                                                                                                                   | totaux = API ; parts affichées                                     | PASS (total des actifs − dettes cohérent ; 0,71 % de valeur peu fiable)                                      |
| N4  | Mes actifs → Ajouter un actif vide                                                                                                                                                                                  | erreurs « Le nom de l'actif est requis », « Champ obligatoire »    | PASS                                                                                                         |
| N5  | Ajouter un actif avec coût `-5` et valeur `abc`                                                                                                                                                                     | saisies numériques filtrées, pas de valeur négative                | PASS (champs numériques refusent `-` et lettres ; actif créé sans coût)                                      |
| N6  | Fiche actif → Ajouter une valeur datée 2030                                                                                                                                                                         | enregistrée, non retenue comme valeur courante                     | PASS (affiché « Sans valeur »)                                                                               |
| N7  | Projections : horizon 10 ans, scénario central, tableau annuel                                                                                                                                                      | année 0 = valeur nette actuelle                                    | PASS ; anomalie U3 (avertissement répété 8 fois) corrigée                                                    |
| N8  | Performance d'un bien (Villa Bingerville)                                                                                                                                                                           | rendements, ratios DSCR/LTV/cash-on-cash/TRI                       | PASS (brut 7,61 %, net 6,39 %, LTV 59,10 %…)                                                                 |
| N9  | Importation Biens : gabarit CSV 6 lignes (1 type inconnu, 1 surface 9 999 999 m², 1 doublon interne)                                                                                                                | 3 prêtes, 2 en erreur, 1 doublon ; garde « quitter la page »       | PASS ; import de 3 biens, rapport « 3 ligne(s) importée(s) »                                                 |
| N10 | Entités détentrices : nom vide, puis création                                                                                                                                                                       | « Le nom de l'entité est requis », puis toast + liste à jour       | FAIL puis PASS après correction (U1)                                                                         |
| N11 | Accès partagé : lien public `/acces-partage#jeton`                                                                                                                                                                  | rubriques accordées seulement, jeton retiré de l'URL               | PASS                                                                                                         |
| N12 | Anglais puis arabe sur les 13 écrans                                                                                                                                                                                | `dir=rtl`, aucune chaîne française/anglaise résiduelle             | PASS (libellés de référentiel fiscal stockés en français en base, voir ANOMALIES R3)                         |
| N13 | Espace particulier (inscription libre-service) : valeur nette, limite 10/10 du palier gratuit, routes d'agence                                                                                                      | menu réduit, invitation au palier payant, routes d'agence refusées | PASS ; 403 en console sur cloche/messagerie corrigés (U2)                                                    |
| N14 | Déconnexion/reconnexion et bascule de compte                                                                                                                                                                        | session propre                                                     | PASS                                                                                                         |

## Calculs vérifiés à la main (extraits)

- Valeur nette : total des actifs − total des dettes, parts par classe (somme = 100 %), part à faible fiabilité : concorde
  au franc près avec `/net-worth` (Pro et Essentiel).
- Projection d'épargne mensuelle (rendement 0 puis 5 %), achat, emprunt, vente ; ratios DSCR, LTV, cash-on-cash, TRI
  d'une villa ; trois mois du plan de trésorerie et les totaux agence : identiques aux sorties de l'API.
- Impôts fonciers CI 2026 (Koumassi 316 800, SCI à 40 % 158 400, SARL 10 072 500) : justes.
- Statuts de police : expirée (−1 j), expire dans 30 j (EXPIRING_SOON), dans 31 j (ACTIVE).

## Permissions et isolation

Sans cookie : 401. Autre agence : 404 (objets), 403 (tenantId d'un autre). Jetons d'accès tiers : réponse uniforme 404,
aucun jeton en clair dans listes ni journaux. Essentiel et Pro ont les mêmes fonctions (seule la capacité en biens diffère ;
non vérifiable en mode `warn`).

## Non couvert

Envois e-mail/WhatsApp réels (canaux factices : `SEND_FAILED`), PDF du relevé propriétaire (aucune route), alertes
d'échéance (job cron coupé), portail propriétaire `/owner/patrimoine` (lot gestion locative), rôle à droits restreints (aucun
compte fourni), quota réel d'abonnement (non appliqué en `warn`).
