# Scénario de recette — Module MAINTENANCE / INCIDENTS

Date : 16/12/2026. Environnement : web http://localhost:3330, API http://localhost:8830.
Agence « Test — Pack Agence · 3 ans » (`e5c77e8c-2c0b-4704-8725-7e8d22fe3222`, 49 tickets,
8 prestataires), compte admin `agence-3ans@packs.immotopia.test`. Isolation :
agence 6 mois (`2a278029-69f0-488a-ada3-521edf86c205`).

Méthodes : UI (navigateur) ou API (fetch depuis la page connectée, statut HTTP lu).
Base des routes : `/api/tenants/:id/maintenance` (`/tenant/tickets` demandeur, `/admin/...` gestionnaire).

## A. Déclaration d'un ticket

| #   | Action                                                                 | Attendu                                             |
| --- | ---------------------------------------------------------------------- | --------------------------------------------------- |
| A1  | Créer un ticket valide (titre, catégorie, priorité, description, bien) | 201, statut Déclaré                                 |
| A2  | Titre vide / < 3 caractères                                            | 400, message clair                                  |
| A3  | Catégorie ou priorité inconnue                                         | 400, message lisible (libellés, pas de codes bruts) |
| A4  | Description < 10 ou > 5000 caractères                                  | 400                                                 |
| A5  | Bien absent / inexistant / d'une autre agence                          | 400 / 404                                           |
| A6  | Titre de 3000 caractères                                               | 400 (max 200)                                       |
| A7  | Titre contenant du HTML                                                | Stocké, affiché échappé (jamais interprété)         |
| A8  | UI : formulaire `/maintenance/new`, pièce jointe, soumission           | Ticket visible dans « Mes demandes »                |

## B. Cycle de vie et statuts (gestionnaire)

| #   | Action                                                    | Attendu                                |
| --- | --------------------------------------------------------- | -------------------------------------- |
| B1  | Déclaré → Résolu directement                              | 400 avec l'étape suivante possible     |
| B2  | Statut inconnu                                            | 400, message français                  |
| B3  | Déclaré → En cours                                        | 200, historique alimenté               |
| B4  | En cours → Assigné sans prestataire / prestataire inconnu | 400 / 404                              |
| B5  | Assigné avec prestataire actif                            | 200, prestataire visible               |
| B6  | Changer la priorité                                       | 200                                    |
| B7  | Résoudre avec notes ; notes > 1000 caractères             | 200 ; 400                              |
| B8  | Résolu → autre statut                                     | 400 « arrivé au bout de son parcours » |
| B9  | Échéance contractuelle : date valide / invalide           | 200 / 400                              |
| B10 | Historique des statuts                                    | Chronologique, sans trou               |

## C. Commentaires et pièces jointes

| #   | Action                               | Attendu             |
| --- | ------------------------------------ | ------------------- |
| C1  | Commentaire gestionnaire (`content`) | 201, auteur MANAGER |
| C2  | Commentaire vide / > 5000 caractères | 400                 |
| C3  | Commentaire HTML                     | Affiché échappé     |
| C4  | Pièce jointe PNG / PDF               | 201                 |
| C5  | `.html`, faux PNG, > 10 Mo           | 400 / 400 / 413     |
| C6  | Téléchargement via `/files/:id`      | 200, `attachment`   |
| C7  | Téléchargement avec l'agence 6 mois  | 403                 |

## D. Côté demandeur

| #   | Action                       | Attendu                                                          |
| --- | ---------------------------- | ---------------------------------------------------------------- |
| D1  | Modifier un ticket Déclaré   | 200                                                              |
| D2  | Modifier un ticket En cours  | 400 explicite                                                    |
| D3  | Supprimer un ticket En cours | 400 ; Annulé/Déclaré : 200                                       |
| D4  | Supprimer puis relire        | 404                                                              |
| D5  | Liste « Mes demandes »       | Seulement ses tickets (un non-admin ne voit pas ceux des autres) |

## E. Prestataires

| #   | Action                                                           | Attendu                           |
| --- | ---------------------------------------------------------------- | --------------------------------- |
| E1  | Créer (nom, téléphone, e-mail, spécialités)                      | 201                               |
| E2  | Nom en double                                                    | 409                               |
| E3  | Nom vide / e-mail invalide / téléphone non conforme              | 400                               |
| E4  | Modifier, consulter, rechercher, désactiver                      | 200 ; absent de `/vendors/active` |
| E5  | Désactiver ou supprimer un prestataire assigné à un ticket actif | 400 explicite                     |
| E6  | Suppression définitive d'un prestataire libre, puis relecture    | 200 puis 404                      |
| E7  | Assigner un prestataire inactif                                  | Refus                             |

## F. Liste, filtres, pagination, suivi

| #   | Action                                                    | Attendu                   |
| --- | --------------------------------------------------------- | ------------------------- |
| F1  | `page`, `limit`, `page=0`, `limit=100000`                 | 200 / 400                 |
| F2  | Filtres statut + priorité, statut inconnu                 | Résultats conformes / 400 |
| F3  | Recherche texte, dates, bien                              | Résultats conformes       |
| F4  | UI : filtres, « Effacer », « Plus de critères », compteur | Cohérents                 |
| F5  | UI : détail d'un ticket, historique, assignation          | Complets, sans erreur     |
| F6  | UI : page Prestataires (création, édition, désactivation) | Fonctionnelle             |
| F7  | Historique de maintenance d'un bien (onglet de la fiche)  | Chargé sans erreur        |

## G. Permissions et isolation

| #   | Action                                                           | Attendu  |
| --- | ---------------------------------------------------------------- | -------- |
| G1  | Routes `/admin/*` avec l'agence 6 mois                           | 403      |
| G2  | Ticket d'une autre agence                                        | 403/404  |
| G3  | Rôle sans `MAINTENANCE_ADMIN` sur `/admin/*`                     | 403      |
| G4  | Portails locataire / propriétaire : tickets limités au périmètre | Conforme |

## H. Langues, RTL, console, réseau

| #   | Action                      | Attendu                      |
| --- | --------------------------- | ---------------------------- |
| H1  | Liste et détail en EN et AR | Traduits, `dir=rtl` en arabe |
| H2  | Console                     | Aucune erreur applicative    |
| H3  | Réseau                      | Aucun 4xx/5xx inattendu      |

Résultats et anomalies : `ANOMALIES.md`.
