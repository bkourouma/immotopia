# Scénario de recette - Inventaire de chantier par WhatsApp (spec 041)

Exécuté le 16/12/2026. Base jetable `immotopia_recette_modules`.
Agence principale : Pack Promoteur 6 mois (86288ba9-e650-4ce6-8172-332da473fa2f), option EXT_INVENTAIRE_WHATSAPP, comptes admin promoteur@, magasinier-promoteur@, comptable-promoteur@, chef-promoteur@ (SITE_MANAGER).
Agence tierce : Pack Opérateur intégré 6 mois (77137b28-2b12-4c2b-8b66-5cf7242459f6), sans l'option : absence de l'extension et isolation.
Données préfixées RECETTE-WA (articles RW-CIM, RW-FER, RW-PAR ; chantiers « RECETTE-WA Chantier 2/3/4 »).

## Méthode et environnement

- Le serveur partagé (API 8830) tourne en `WHATSAPP_INVENTORY_TRANSPORT=disabled` : le simulateur y répond `404 STOCK_WHATSAPP_SIMULATOR_UNAVAILABLE` (conforme à W13-R1). Pour injecter des messages entrants il faut le transport `log` (aucun envoi réel, la boîte d'envoi est en mémoire). J'ai donc lancé **une instance API de recette à moi, sur le port 8831** (même base, mêmes comptes), avec uniquement `WHATSAPP_INVENTORY_TRANSPORT=log`, `WHATSAPP_INVENTORY_SIMULATOR=1`, `PORT=8831`, `FRONTEND_URL=http://localhost:3331`, plus (ponctuellement) `SUBSCRIPTION_ENFORCEMENT=enforce` et `WHATSAPP_INVENTORY_WARN_QUOTA=3`. Un second front Vite sur 3331 pointe sur 8831. Les ports et serveurs des autres lots n'ont pas été touchés.
- Messages entrants du chef : `POST .../finance/stock/whatsapp/simulator/messages` (texte, réponse de bouton, photo multipart avec légende `fake:...` lue par le faux fournisseur de vision), lecture par `GET .../simulator/conversation`, horloge par `POST .../simulator/sessions/:id/advance`. Le message passe par le même moteur que le webhook Meta.
- Webhook Meta (idempotence, signature) : exige le transport `meta` (jetons Meta, appels Graph) : NON rejoué, voir les tests unitaires.
- Interface : Playwright (Chrome vierge, contexte isolé) sur http://localhost:3331. API : curl avec cookie jar propre.
- Légende : PASS / FAIL (-> anomalie) / NT (non testé, raison).

## 1. Préconditions et jeu de données

| #   | Étape                                                                                       | Attendu                                                            | Résultat                                                  |
| --- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------- |
| 1.1 | Overview en transport `disabled` (8830)                                                     | simulatorAvailable=false, passerelle « Désactivée sur ce serveur » | PASS (`transport:"disabled"`, `simulatorAvailable:false`) |
| 1.2 | Simulateur sur 8830                                                                         | 404 STOCK_WHATSAPP_SIMULATOR_UNAVAILABLE                           | PASS                                                      |
| 1.3 | Webhook Meta GET/POST hors transport `meta` (8830 et 8831)                                  | 404                                                                | PASS                                                      |
| 1.4 | Overview en transport `log` (8831)                                                          | simulatorAvailable=true, quota 500, vision fake                    | PASS                                                      |
| 1.5 | Création de 3 articles RW-CIM/RW-FER/RW-PAR, 3 chantiers RECETTE-WA 2/3/4 basculés au stock | 201                                                                | PASS                                                      |

## 2. Inscription d'un chef (W3) - admin

| #    | Étape                                                                   | Attendu                                                             | Résultat                                                                                                            |
| ---- | ----------------------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| 2.1  | Liste des inscriptions, membres et chantiers éligibles                  | 200                                                                 | PASS                                                                                                                |
| 2.2  | Inscrire un membre déjà inscrit                                         | 409 STOCK_WHATSAPP_MEMBER_ALREADY_REGISTERED                        | PASS                                                                                                                |
| 2.3  | Numéro `abc`, `1234`                                                    | 400 STOCK_WHATSAPP_PHONE_INVALID                                    | PASS                                                                                                                |
| 2.4  | Sans chantier ; chantier en double ; chantier inexistant                | 400 SITES_REQUIRED ; 400 « figure deux fois » ; 404                 | PASS                                                                                                                |
| 2.5  | userId inexistant / admin (pas chef)                                    | 409 MEMBER_NOT_ELIGIBLE (même réponse)                              | PASS                                                                                                                |
| 2.6  | Champ en trop (`tenantId`)                                              | 400 schéma strict                                                   | PASS                                                                                                                |
| 2.7  | Révoquer (motif accentué) puis photo de l'inscription révoquée          | statut REVOKED, bot M06 sans créer de capture                       | PASS                                                                                                                |
| 2.8  | Recréer avec « 07 12 34 56 78 » et 2 chantiers                          | 201, numéro stocké +2250712345678, code à 6 chiffres rendu une fois | PASS                                                                                                                |
| 2.9  | Activation : message sans chiffre                                       | M05                                                                 | PASS                                                                                                                |
| 2.10 | 4 mauvais codes                                                         | M03 avec 4, 3, 2, 1 essais restants                                 | PASS                                                                                                                |
| 2.11 | 5e mauvais code, puis le bon code                                       | M04 puis M04 (inscription reste en attente)                         | PASS                                                                                                                |
| 2.12 | Bon code envoyé depuis un autre numéro                                  | M01 (numéro inconnu)                                                | PASS                                                                                                                |
| 2.13 | Régénérer le code ; ancien code                                         | ancien refusé (M03, 4 essais), compteur remis à zéro                | PASS                                                                                                                |
| 2.14 | « Code 869 031 » (espaces)                                              | ACTIVE, M02 de bienvenue                                            | PASS                                                                                                                |
| 2.15 | Modifier les chantiers à 3 puis 5 chantiers                             | 200 ; bot : boutons à 3, liste à 5                                  | PASS                                                                                                                |
| 2.16 | Chantier clos laissé dans l'inscription                                 | marqué inéligible (CLOSED), barré dans la liste                     | PASS                                                                                                                |
| 2.17 | Enregistrer un chantier clos dans la fenêtre « Modifier les chantiers » | message nommant le chantier                                         | FAIL puis corrigé : affichait l'UUID -> WA-04 ; après correctif « Chantiers non éligibles : RECETTE-WA Chantier 3 » |
| 2.18 | Retrait du rôle Chef à un membre actif (M06 immédiat)                   | M06                                                                 | NT : retirer le rôle casserait les comptes des autres lots ; couvert par `stock-whatsapp-registration.test.ts`      |

## 3. Cycle d'un comptage terrain (W4, W5) - messages simulés

| #    | Étape                                                                               | Attendu                                                                     | Résultat                                                                         |
| ---- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| 3.1  | Photo `fake:item=RW-CIM;total=90` (chef à 1 chantier)                               | M10, M11, proposition 90 avec boutons Valider/Annuler                       | PASS                                                                             |
| 3.2  | Réponse « 84 sacs »                                                                 | ligne à 84, capture CORRECTED, M15                                          | PASS                                                                             |
| 3.3  | Photo fer 120, confiance 0,5                                                        | proposition avec avertissement « pas sûr » ; « 1 » -> ACCEPTED M14          | PASS                                                                             |
| 3.4  | Même article repris (ciment 50)                                                     | M30 (déjà compté 84) ; « 1 » ajoute (134) ; « 2 » remplace ; « 0 » annule   | PASS (134 ; remplacement 0,5 ; annulation)                                       |
| 3.5  | `FIN`                                                                               | inventaire COUNTED, M25 « 2 article(s) », alerte FIELD_COUNT_CLOSED ouverte | PASS (source WHATSAPP, lignes du chef)                                           |
| 3.6  | Photo alors que l'inventaire du lieu est COUNTED                                    | M29, aucune capture, quota inchangé                                         | PASS                                                                             |
| 3.7  | Rapprochement : justifier les 2 écarts (UNRECORDED_RECEIPT) puis valider (admin)    | VALIDATED ; stock théorique 134 et 120                                      | PASS                                                                             |
| 3.8  | Valider par le magasinier                                                           | 403 STOCK_COUNT_VALIDATE (règle du lot 040)                                 | PASS                                                                             |
| 3.9  | Inventaire DRAFT ouvert/complété par le magasinier (2 compteurs) puis `FIN` du chef | reste DRAFT, M25b                                                           | PASS                                                                             |
| 3.10 | Bureau abandonne l'inventaire DRAFT, puis le chef valide une photo                  | M31, capture CANCELLED, session READY                                       | PASS                                                                             |
| 3.11 | Annuler un inventaire COUNTED depuis le bureau                                      | refusé 409 WRONG_STATUS (seul le DRAFT s'annule)                            | PASS (comportement du lot 040)                                                   |
| 3.12 | `CHANTIER` (1 chantier / plusieurs)                                                 | inventaire transmis (M25) puis nouveau choix                                | PASS                                                                             |
| 3.13 | Choix du chantier par bouton avec photo envoyée avant                               | photo gardée puis analysée au choix                                         | PASS                                                                             |
| 3.14 | Chantier clos pendant la session, message suivant                                   | M32 puis nouveau choix                                                      | PASS                                                                             |
| 3.15 | Deux photos à 1 s d'intervalle (M12) / photo pendant AWAITING_ITEM (M12b)           | M12 / M12b, une capture                                                     | PASS (M12b rejoué ; M12 non reproductible à la main, couvert par le test moteur) |

## 4. Entrées invalides

| #    | Étape                                                                        | Attendu                                        | Résultat                                                                                                     |
| ---- | ---------------------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| 4.1  | Réponses « oui », « abc », « -5 », « 12,56789 » (5 décimales), « 1000001 »   | M17, état inchangé                             | PASS                                                                                                         |
| 4.2  | « 0,5 », « 12.5 », « ٨٤ » (chiffres arabes), « 1000000 », « 5 sacs de plus » | quantité corrigée                              | PASS (« 5 sacs de plus » = 5 : l'unité libre n'est pas contrôlée, voir H2)                                   |
| 4.3  | « 0 » / « 00 »                                                               | annulation (CANCELLED)                         | PASS                                                                                                         |
| 4.4  | « 1 000 » (espace milliers)                                                  | M17                                            | PASS                                                                                                         |
| 4.5  | Texte libre en READY                                                         | M33                                            | PASS                                                                                                         |
| 4.6  | AIDE / « aide » / Help                                                       | M26                                            | PASS                                                                                                         |
| 4.7  | Photo sombre / floue / sans matériau (`fake:dark`, `blurry`, `notstock`)     | M18 / M18b                                     | PASS                                                                                                         |
| 4.8  | `fake:fail`, `fake:invalid`, `fake:timeout`                                  | M22, photo conservée                           | PASS                                                                                                         |
| 4.9  | `fake:unknown` puis « zzzz » puis « Parpaing »                               | M19, M21, proposition                          | PASS                                                                                                         |
| 4.10 | `fake:unknown` puis « ciment » (2 articles)                                  | liste M20 puis choix par `item:...`            | PASS                                                                                                         |
| 4.11 | Bouton d'une capture inexistante                                             | M17                                            | PASS                                                                                                         |
| 4.12 | Fichier HTML déclaré PNG                                                     | M18c                                           | PASS                                                                                                         |
| 4.13 | Photo 11 Mo / type `text/plain` / sans fichier / légende 201 car.            | 413 FILE_TOO_LARGE / 400 FILE_TYPE / 400 / 400 | PASS                                                                                                         |
| 4.14 | Corps simulateur : deux cibles, sans contenu, texte vide, 1001 car.          | 400 validation                                 | PASS                                                                                                         |
| 4.15 | Limiteur du simulateur (30/min)                                              | 429 RATE_LIMITED à partir du 31e               | PASS                                                                                                         |
| 4.16 | Message vocal / document non image (M28)                                     | M28                                            | NT : le simulateur ne sait injecter que texte, bouton et image ; couvert par `stock-whatsapp-engine.test.ts` |

## 5. Numéros inconnus

| #   | Étape                                                              | Attendu                                       | Résultat              |
| --- | ------------------------------------------------------------------ | --------------------------------------------- | --------------------- |
| 5.1 | Numéro libre : 3 messages                                          | M01 une seule fois, aucune capture ni session | PASS                  |
| 5.2 | Photo d'un numéro libre                                            | M01 déjà envoyé, aucun média traité           | PASS                  |
| 5.3 | Numéro libre invalide ; numéro déjà inscrit                        | 400 ; 400 (neutre)                            | PASS                  |
| 5.4 | Numéro d'une inscription d'une autre agence comme expéditeur libre | 400 neutre (ne dit pas où)                    | PASS                  |
| 5.5 | Journalisation d'un inconnu                                        | en mémoire seulement (W7), rien en base       | PASS (par conception) |

## 6. Temps : relance et expiration (W4-R5, W10)

| #   | Étape                                          | Attendu                                            | Résultat                                                                                              |
| --- | ---------------------------------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 6.1 | Proposition sans réponse, horloge +10 min      | relance M23 une fois                               | PASS                                                                                                  |
| 6.2 | +10 min une 2e fois                            | pas de 2e relance                                  | PASS                                                                                                  |
| 6.3 | +30 min                                        | session CLOSED, capture EXPIRED, M24, rien d'écrit | PASS                                                                                                  |
| 6.4 | Minutes invalides (15)                         | 400                                                | PASS                                                                                                  |
| 6.5 | Tâche planifiée réelle : session laissée seule | M23 puis M24 par la tâche (sans le simulateur)     | PASS (observé sur l'inscription activée : M23 puis M24 « La dernière photo n'a pas été enregistrée ») |

## 7. Quota et option (W11)

| #   | Étape                                                               | Attendu                                          | Résultat                                                                                                              |
| --- | ------------------------------------------------------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| 7.1 | `warn`, sans option, quota de secours 3 (agence Intégré) : 4e photo | M07                                              | PASS (3 analysées puis M07, compteur 3/3)                                                                             |
| 7.2 | `enforce`, agence sans l'option : photo et texte                    | M06b, aucune capture, accès « OPTION_MISSING »   | PASS                                                                                                                  |
| 7.3 | `enforce`, agence avec l'option                                     | quota 500 (OPTION)                               | PASS                                                                                                                  |
| 7.4 | Écrans de l'agence sans l'option en `enforce`                       | écrans ouverts, quota 0 « Option non souscrite » | PASS avec réserve : routes et menu NE sont PAS refusés (la spec ne l'exige pas : le refus est porté par le bot) -> H1 |
| 7.5 | Quota exact 500 / simultanéité                                      | M07 / une seule passe                            | NT : couvert par `stock-whatsapp-quota.test.ts` et le test d'intégration (base dédiée)                                |

## 8. Permissions par rôle

| Route                                                                                                                                                                                                                                                           | admin | magasinier          | comptable | chef de chantier |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ------------------- | --------- | ---------------- |
| overview, eligible-members, eligible-sites, registrations                                                                                                                                                                                                       | 200   | 403                 | 403       | 403              |
| field-counts, captures                                                                                                                                                                                                                                          | 200   | 200                 | 200       | 403              |
| captures/:id/file                                                                                                                                                                                                                                               | 200   | 200                 | -         | 403              |
| remove-photo                                                                                                                                                                                                                                                    | 200   | 403 (STOCK_DISPOSE) | -         | -                |
| sessions (conversations)                                                                                                                                                                                                                                        | 200   | 403                 | 403       | 403              |
| simulateur                                                                                                                                                                                                                                                      | 200   | 403                 | 403       | 403              |
| sans jeton                                                                                                                                                                                                                                                      | 401   |                     |           |                  |
| Résultat conforme au contrat (FINANCE_SETTINGS_MANAGE / STOCK_VIEW / STOCK_DISPOSE / conversation = settings ou STOCK_COUNT_VALIDATE). PASS.                                                                                                                    |
| Photo : `Content-Disposition: attachment`, `Cache-Control: private, no-store`, `nosniff`, jamais servie par `/uploads` (404). Retrait de photo : motif de 3 caractères minimum, 2e retrait 409 STOCK_WHATSAPP_PHOTO_ALREADY_REMOVED, fichier ensuite 404. PASS. |

## 9. Isolation entre agences

| #   | Étape                                                                                                        | Attendu    | Résultat |
| --- | ------------------------------------------------------------------------------------------------------------ | ---------- | -------- |
| 9.1 | Admin Intégré sur l'URL du tenant Promoteur (overview, registrations, field-counts, captures) et inversement | 403        | PASS     |
| 9.2 | Inscription / capture du Promoteur lues via le tenant Intégré                                                | 404        | PASS     |
| 9.3 | Simulateur Intégré avec l'id d'inscription du Promoteur                                                      | 404        | PASS     |
| 9.4 | Simulateur Intégré avec le numéro du Promoteur en numéro libre                                               | 400 neutre | PASS     |
| 9.5 | Conversation du Promoteur lue via le tenant Intégré                                                          | 404        | PASS     |
| 9.6 | Capture/fichier du Promoteur via le tenant Intégré                                                           | 404        | PASS     |

## 10. Interface (Playwright, FR)

| #     | Étape                                                                                                                                            | Attendu                               | Résultat                                                                                                                                                                                                                       |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 10.1  | /finance/stock/whatsapp : cartes Passerelle, quota, analyse ; onglets Chefs de chantier / Simulateur / Mesures                                   | affichés                              | PASS (réserve cosmétique : texte du badge « Mode recette » coupé, WA-05)                                                                                                                                                       |
| 10.2  | Table des inscriptions : statut, chantiers (barrés si inéligibles), dernier message, menu d'actions (Modifier, Voir les conversations, Révoquer) | affichés                              | PASS                                                                                                                                                                                                                           |
| 10.3  | Fenêtre « Inscrire un chef »                                                                                                                     | champs chef, numéro, chantiers, aide  | PASS                                                                                                                                                                                                                           |
| 10.4  | Simulateur : texte, photo avec légende, bouton Valider, horloge                                                                                  | fonctionnent                          | PASS ; FAIL puis corrigé : le fil ne défilait pas vers le dernier message (réponse du bot invisible) -> WA-01 ; FAIL puis corrigé : ouvert par lien direct `?onglet=simulateur`, expéditeur vide et saisie désactivée -> WA-02 |
| 10.5  | Voir les conversations (tiroir)                                                                                                                  | session et nombre de photos           | PASS                                                                                                                                                                                                                           |
| 10.6  | Mesures                                                                                                                                          | pourcentages sans mesure par personne | PASS                                                                                                                                                                                                                           |
| 10.7  | /finance/stock/comptages-terrain : 8 lignes, valeurs/« Compté par »/source/photo                                                                 | affichés                              | PASS                                                                                                                                                                                                                           |
| 10.8  | « Voir la photo » : tiroir de preuve (empreinte, canal, analyse IA, issue, quantité retenue, inventaire)                                         | affiché                               | PASS                                                                                                                                                                                                                           |
| 10.9  | Console                                                                                                                                          | sans erreur applicative               | PASS : seuls avertissements React Router (v7) et antd (`Drawer width`, `Space direction`, `List` dépréciés, communs à l'application) ; 401 de `/auth/me` avant connexion                                                       |
| 10.10 | Réseau                                                                                                                                           | pas de 4xx/5xx inattendu              | PASS (le 409 de l'étape 2.17 est attendu)                                                                                                                                                                                      |

## 11. FR / EN / AR et RTL

| #    | Étape                                                              | Attendu                                         | Résultat                                                                                                                     |
| ---- | ------------------------------------------------------------------ | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| 11.1 | Arabe : les 4 vues (chefs, simulateur, mesures, comptages terrain) | `dir=rtl`, textes arabes, mise en page inversée | PASS (seules les données saisies restent en français)                                                                        |
| 11.2 | Anglais : les 4 vues                                               | textes anglais                                  | PASS                                                                                                                         |
| 11.3 | Fil d'Ariane en arabe                                              | « واتساب » / « الجرد الميداني »                 | FAIL puis corrigé : segments `whatsapp` et `comptages-terrain` en français -> WA-03 (« المالية / المخزون / واتساب » vérifié) |
| 11.4 | Langue du compte remise en français                                | `lang=fr`                                       | PASS                                                                                                                         |
| 11.5 | Textes du bot (côté API)                                           | en français (langue du chef)                    | PASS (la traduction du bot suit la langue de l'agence/du chef, spec §8.5)                                                    |

## 12. Cas limites et non testés

| #    | Cas                                                                       | Résultat                                                                                                                          |
| ---- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| 12.1 | Webhook : doublon de message (idempotence), signature, 401, 413, statuses | NT sur instance réelle (transport `meta` requis) ; couvert par `whatsapp-cloud-webhook.test.ts` (relancé)                         |
| 12.2 | Chantier sans article                                                     | NT : les candidats de l'IA sont les articles actifs de l'agence, pas ceux du chantier ; une agence sans article donnerait M19/M21 |
| 12.3 | Suspension de l'agence, membre désactivé (W3-R10)                         | NT : modifierait les comptes partagés ; couvert par `stock-whatsapp-registration.test.ts`                                         |
