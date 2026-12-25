# Écart entre le wiki et l'application (2026-12-25)

**Référence** : `docs/fonctionnalites/ImmoTopia_Wiki_Fonctionnalites.xlsx` (1 163 sous-fonctionnalités).
**Environnement** : staging `https://app.immotopia.cloud` (version `e85fdf563`), compte « Collaborateur d'agence ».
**Production** : non parcourue avec un compte. Elle est sur une version plus ancienne (`adaf37d7`, constat du 22/12).
**Détail ligne par ligne** : [ecart-wiki-application-2026-12-25.tsv](ecart-wiki-application-2026-12-25.tsv).

## Suite donnée (même jour, branche `orch/2026-12-25-ecarts-wiki`)

Cette section remplace les totaux ci-dessous là où ils diffèrent. Le premier audit avait lu une version du wiki du 9 novembre (1 163 lignes) au lieu de celle de `main` (1 441). Un second passage, sur le code seul, a comparé les 280 lignes manquantes et les portails, le super-admin et les pages publiques.

- **Construit** : les écrans et actions manquants des listes ci-dessous, plus le lien d'invitation (super-admin), le vote groupé par mandataire, les accès aux écrans des portails, le catalogue des offres et les dérogations de modules.
- **Non construit** (le wiki le dit désormais) : annonces publiques, vitrine des agences, profil public et retrait d'agence, régions et communes, pièces jointes d'un ticket côté locataire, abonnements « v1 », réglages SMS.
- **Non essayé dans un navigateur** : aucun des nouveaux écrans.

## Méthode

1. Parcours Playwright en lecture seule : 73 entrées de menu, 124 pages, leurs onglets et une fiche par liste. Aucun bouton d'action cliqué. L'utilisateur s'est connecté lui-même.
2. Comparaison des 933 lignes « agence » du wiki aux écrans, puis au code du front pour ce qui n'a pas été vu (trois agents, puis contre-vérification d'un échantillon d'écarts).

Les 230 autres lignes (portails locataire, propriétaire, copropriétaire, super-admin, pages publiques, tâches serveur) sont hors périmètre.

## Résultat

| Verdict                                              | Lignes | Force de la preuve  |
| ---------------------------------------------------- | -----: | ------------------- |
| Vue à l'écran                                        |    255 | Observée            |
| Derrière un clic non exploré (modale, ligne, statut) |    287 | Code seulement      |
| Écran non atteint                                    |    316 | Code seulement      |
| **Écart**                                            | **47** | Code, parfois écran |
| Sans interface (automatismes)                        |     28 | —                   |

Seules 255 lignes sont prouvées à l'écran. Les 603 lignes « code seulement » ne garantissent pas que la fonction marche.
Le Syndic est le plus mal couvert : le compte n'a aucune copropriété, donc aucune fiche n'a été atteinte.

43 des 47 écarts sont marqués « Disponible » sans réserve dans le wiki.

## Fonctions annoncées sans interface (35)

| Module        | Fonction                                                                                                           | Lignes             |
| ------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------ |
| Biens         | Score de qualité, historique des statuts (composants jamais affichés), liste de tous les mandats de l'agence       | 10, 12, 26         |
| Location      | Co-locataires : ajouter, lister, retirer                                                                           | 74, 75             |
| Location      | Changer le statut d'un document locatif                                                                            | 96                 |
| Patrimoine    | Rattacher un programme de travaux à un chantier, modifier un relevé propriétaire, consulter un scénario enregistré | 65, 124, 860       |
| Patrimoine    | Modifier ou supprimer un sinistre                                                                                  | 764, 765           |
| Signatures    | Dossier de preuve                                                                                                  | 982                |
| Finance       | Rapprocher une facture et un bon de commande                                                                       | 181                |
| Finance       | Créer un poste de dépense, le rattacher à un compte                                                                | 193, 194           |
| Finance       | Détail d'une retenue, d'un article de stock (partiel)                                                              | 187, 233           |
| CRM et ventes | Suggestions de recherche, correspondances d'une affaire, statut d'un bien présélectionné                           | 317, 335, 338      |
| Ventes        | Modifier un mandat de vente, filtrer les compromis (partiel)                                                       | 344, 349           |
| WhatsApp      | Envoi de test, invitation de groupe en masse                                                                       | 397, 398           |
| Syndic        | Modifier un profil propriétaire ou locataire                                                                       | 436, 441           |
| Syndic        | Lier une demande de maintenance à un incident, lier un contrat                                                     | 443, 452           |
| Syndic        | Consulter, modifier, supprimer un contrat ; consulter un appel de charges                                          | 454, 455, 456, 459 |
| Abonnement    | Détail et règlement d'une facture (agence)                                                                         | 599, 604           |
| Communication | Réglages SMS (le wiki les dit « en développement »)                                                                | 876                |

## Chemin de menu faux dans le wiki (12)

La fonction existe, mais pas là où le wiki l'indique.

| Lignes         | Le wiki dit                                     | En réalité                                         |
| -------------- | ----------------------------------------------- | -------------------------------------------------- |
| 316, 318 à 322 | Recherche avancée dans les contacts CRM         | Communication › Newsletter › Listes                |
| 207, 208       | Tableau de bord (avancement physique)           | Avancement des chantiers et fiche chantier         |
| 610, 611, 612  | Paramètres de l'agence (passerelle de paiement) | Paramètres financiers                              |
| 989            | Rattrapage des propriétaires                    | Seulement à l'ouverture de la fenêtre d'indivision |

## Accès difficile (observations)

- **Syndic** : sans copropriété, « Finances » et « Assemblées » ramènent à une liste vide. Le menu « Copropriété » que cite le wiki n'existe plus.
- **Fiche chantier** : budget, avenants, pièces de caisse, clôture, lots et bascule au stock ne sont accessibles que par elle.
- **Factures et règlements fournisseurs** : derrière « Voir ses factures », sans entrée de menu.
- **Publier ou dépublier un bien** : sur la page Modifier, pas sur la fiche.
- **Supprimer un bien ou une entité détentrice** : depuis la liste seulement.
- **Générer un document** : seulement depuis l'onglet Documents d'un bail (la quittance a désormais aussi ses boutons sur les paiements).
- **Onglet « Mandats »** du wiki : il s'appelle « Mandat de gestion ».

## Quittance (PR #295)

Sur le staging, « Générer la quittance » et « Télécharger la quittance » sont visibles sur la liste et la fiche des paiements.

## Non vérifié

- Le fonctionnement réel des actions : aucune n'a été déclenchée.
- Les 603 lignes prouvées par le code seul.
- Les autres rôles et packs, les portails, le super-admin, la production.
- Les pages Notifications et Messagerie, présentes au menu mais absentes du relevé.
- Les paiements et envois réels (WhatsApp, SMS, e-mail).
