# Scénario de recette — Module BIENS / propriétés

Date : 16/12/2026. Environnement : web http://localhost:3330, API http://localhost:8830, base jetable
`immotopia_recette_modules`. Agence « Test — Pack Agence · 3 ans »
(tenantId `e5c77e8c-2c0b-4704-8725-7e8d22fe3222`, 60 biens), compte admin
`agence-3ans@packs.immotopia.test`. Isolation vérifiée avec l'agence « Agence 6 mois »
(`2a278029-69f0-488a-ada3-521edf86c205`).

Conventions : chaque étape donne l'action, le résultat attendu, et la méthode
(UI = pilotée dans le navigateur ; API = appel `fetch` depuis la page connectée, statut HTTP lu).
Cases à cocher : voir RESULTATS ci-dessous et `ANOMALIES.md`.

## A. Création (assistant en 6 étapes) — UI

| #   | Action                                                                   | Attendu                                                                        |
| --- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| A1  | Ouvrir `/tenant/:id/properties/new`                                      | Assistant 6 étapes, étape 1 active, « Suivant » grisé                          |
| A2  | Choisir « Appartement » sans titre                                       | « Suivant » reste grisé                                                        |
| A3  | Saisir un titre                                                          | « Suivant » actif                                                              |
| A4  | Étape 2 : chercher « Cocody », choisir la commune                        | Commune retenue, « Suivant » actif ; sans commune il reste grisé               |
| A5  | Saisir quartier + adresse                                                | Valeurs conservées en revenant en arrière                                      |
| A6  | Étape 3 : surface = -5                                                   | Refus clair (champ en erreur) — jamais d'enregistrement d'une surface négative |
| A7  | Étape 3 : surface 85, pièces 3                                           | Accepté                                                                        |
| A8  | Étape 4 : opération Location, loyer « abc »                              | Saisie non numérique filtrée                                                   |
| A9  | Étape 4 : loyer 350000                                                   | Accepté                                                                        |
| A10 | Étape 5 : étage 3, balcon, ascenseur                                     | Accepté                                                                        |
| A11 | Étape 6 : « Terminer »                                                   | Redirection vers la fiche ; référence `PROP-AAAAMMJJ-xxxx-nnnn` générée        |
| A12 | Fiche : caractéristiques spécifiques (étage, balcon, ascenseur) visibles | Affichées dans « Caractéristiques »                                            |
| A13 | Abandon : « Annuler » après saisie                                       | Confirmation « Abandonner la saisie ? »                                        |

## B. Création/mise à jour — validation serveur — API

| #   | Action                                        | Attendu                                            |
| --- | --------------------------------------------- | -------------------------------------------------- |
| B1  | POST sans titre / titre d'espaces             | 400 `title`                                        |
| B2  | POST type inconnu                             | 400 `propertyType`                                 |
| B3  | POST prix `"abc"`                             | 400 (type)                                         |
| B4  | POST prix -1, surface -5, chambres -2         | 400 « supérieur ou égal à 0 »                      |
| B5  | POST pièces 2.5                               | 400 (entier attendu)                               |
| B6  | POST latitude 123 / longitude 999             | 400                                                |
| B7  | POST titre de 5000 caractères                 | 400 (max 200)                                      |
| B8  | POST devise `ZZZZZZ`                          | 400 ; `CFA`, `FCFA`, `XOF` acceptées               |
| B9  | POST titre `<script>`                         | 201 ; affiché échappé (jamais interprété)          |
| B10 | POST CLIENT sans propriétaire                 | 404 « Propriétaire introuvable »                   |
| B11 | POST e-mail propriétaire invalide             | 400                                                |
| B12 | POST modes de transaction invalides           | 400                                                |
| B13 | PUT titre vide                                | 400                                                |
| B14 | PUT `ownershipType: CLIENT` sans propriétaire | Refus (400) — pas de bien CLIENT sans propriétaire |
| B15 | PUT modification valide (prix, description)   | 200, version incrémentée                           |

## C. Fiche bien — UI

| #   | Action                                                                                          | Attendu                                                            |
| --- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| C1  | Ouvrir la fiche                                                                                 | En-tête : référence, titre, statut, adresse, prix, surface, pièces |
| C2  | Onglets Aperçu, Médias, Maintenance, Documents, Mandat, Patrimoine, Assurances, Carnet, Visites | Chaque onglet se charge sans erreur ni 4xx/5xx                     |
| C3  | IMMEUBLE : onglet « Lots »                                                                      | Liste des sous-biens                                               |
| C4  | Prix et devise cohérents entre liste et fiche                                                   | Même format de devise partout                                      |
| C5  | Localisation : commune/région affichées                                                         | Visible                                                            |

## D. Statuts, qualité, publication

| #   | Action                                                     | Attendu                                                                   |
| --- | ---------------------------------------------------------- | ------------------------------------------------------------------------- |
| D1  | API : statut inconnu                                       | 400                                                                       |
| D2  | API : AVAILABLE → RENTED                                   | 200, historique alimenté                                                  |
| D3  | API : transition interdite (RENTED → SOLD)                 | 400, message français, forme d'erreur standard (`message`, `code`)        |
| D4  | GET qualité                                                | Score + suggestions ; détail (breakdown) cohérent                         |
| D5  | UI édition : publier sans géolocalisation                  | Message clair, libellés français (pas de codes AVAILABLE…), un seul toast |
| D6  | Compléter géolocalisation + description + statut AVAILABLE | Publication réussie, « Publié le … »                                      |
| D7  | API publique `/public/properties/:id`                      | 200, sans champs sensibles (référence interne, propriétaire, tenant)      |
| D8  | Bien non publié sur l'API publique                         | 404                                                                       |
| D9  | Retirer du portail                                         | `isPublished=false`, 404 public                                           |

## E. Sites / lots (sous-biens d'un IMMEUBLE)

| #   | Action                                           | Attendu                             |
| --- | ------------------------------------------------ | ----------------------------------- |
| E1  | Créer un lot (APPARTEMENT) dans un IMMEUBLE      | 201, `containerParentId` posé       |
| E2  | Créer un lot dans un bien qui n'est pas IMMEUBLE | 400                                 |
| E3  | Créer un lot dans un lot                         | 400                                 |
| E4  | Créer un IMMEUBLE comme lot d'un IMMEUBLE        | 400 (pas d'imbrication d'immeubles) |
| E5  | Supprimer l'immeuble ayant des lots / affaires   | 409 explicite                       |

## F. Médias

| #   | Action                                                  | Attendu                       |
| --- | ------------------------------------------------------- | ----------------------------- |
| F1  | Envoyer une PNG valide                                  | 201, ordre croissant          |
| F2  | Envoyer un `.html`                                      | 400                           |
| F3  | Envoyer un faux PNG (contenu non image)                 | 400 (vérification du contenu) |
| F4  | Fichier > 50 Mo                                         | 413                           |
| F5  | Définir la photo principale                             | 200, une seule principale     |
| F6  | Réordonner                                              | 200, ordre persistant         |
| F7  | Réordonner avec un id de média inconnu                  | 404 (jamais 200 silencieux)   |
| F8  | Supprimer un média ; supprimer un média d'un autre bien | 200 ; 404                     |

## G. Documents du bien

| #   | Action                                                        | Attendu                                                    |
| --- | ------------------------------------------------------------- | ---------------------------------------------------------- |
| G1  | Envoyer un PDF valide                                         | 201                                                        |
| G2  | Type de document inconnu / date invalide / faux PDF / `.html` | 400                                                        |
| G3  | Télécharger le fichier                                        | 200, `Content-Disposition: attachment`                     |
| G4  | Télécharger via l'agence 6 mois                               | 403                                                        |
| G5  | Accès statique à l'URL du fichier                             | 404 (jamais servi en statique)                             |
| G6  | Supprimer le bien portant des documents                       | 409 explicite puis suppression après retrait des documents |

## H. Visites

| #   | Action                                      | Attendu     |
| --- | ------------------------------------------- | ----------- |
| H1  | Planifier une visite dans le futur          | 200/201     |
| H2  | Dans le passé / date illisible / corps vide | 400         |
| H3  | Confirmer, clôturer avec compte-rendu       | 200         |
| H4  | Rouvrir une visite clôturée                 | Refus (400) |
| H5  | Calendrier de l'agence                      | 200         |

## I. Recherche, filtres, pagination, export

| #   | Action                                           | Attendu                                                         |
| --- | ------------------------------------------------ | --------------------------------------------------------------- |
| I1  | `page=2&limit=5`                                 | 5 éléments, pagination cohérente                                |
| I2  | `page=-1&limit=abc`, `limit=0`, `limit=100000`   | 400                                                             |
| I3  | `q=cocody`, `q=%`, `q='; DROP TABLE--`           | 200, résultats cohérents, aucune injection                      |
| I4  | Filtres type + statut + prix + surface + commune | Résultats conformes aux critères                                |
| I5  | UI : recherche sans résultat                     | « Aucun résultat » + « Effacer les critères », URL synchronisée |
| I6  | UI : filtres Statut/Commune/Prix/Chambres        | Compteur et liste cohérents                                     |
| I7  | UI : menu Exporter                               | Excel, CSV, PDF proposés                                        |
| I8  | Import de biens                                  | Fonction absente de l'application (voir rapport)                |

## J. Isolation entre agences et permissions

| #   | Action                                                                                 | Attendu             |
| --- | -------------------------------------------------------------------------------------- | ------------------- |
| J1  | GET/PUT/DELETE d'un bien de l'agence 3 ans avec le tenantId de l'agence 6 mois         | 403                 |
| J2  | Liste d'une autre agence                                                               | 403                 |
| J3  | Bien inexistant / identifiant non uuid                                                 | 404                 |
| J4  | Rôle agent / lecteur : création, édition, publication selon permissions `PROPERTIES_*` | 403 sans permission |

## K. Langues, RTL, console, réseau

| #   | Action                       | Attendu                                                                           |
| --- | ---------------------------- | --------------------------------------------------------------------------------- |
| K1  | Liste et fiche en EN puis AR | Textes traduits ; en AR la mise en page est inversée (`dir=rtl`), marges logiques |
| K2  | Console navigateur           | Aucune erreur applicative                                                         |
| K3  | Requêtes réseau              | Aucun 4xx/5xx inattendu                                                           |

## Résultats

Voir `ANOMALIES.md` pour le détail et l'état des corrections.
