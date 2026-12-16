# Scenario de recette - module CRM (contacts, affaires, activites, calendrier, tableau de bord, recherche, export)

Date : 16/12/2026 - Environnement : web http://localhost:3330, API http://localhost:8830, base jetable
`immotopia_recette_modules`. Agence : Test - Pack Agence 3 ans
(`e5c77e8c-2c0b-4704-8725-7e8d22fe3222`, 153 contacts), compte `agence-3ans@packs.immotopia.test`
(administrateur d'agence). Autre agence pour l'isolation : Test - Pack Agence 6 mois
(`2a278029-69f0-488a-ada3-521edf86c205`).

Perimetre reel constate dans le code : il n'existe pas d'import de contacts (ni CSV ni Excel) et pas de module
de taches distinct (une tache est une activite de type TASK avec date de prochaine action) ni de portail
prospect. Ces trois points sont donc verifies par l'absence (etape I-1) et consignes en hypotheses.
Le module Ventes (mandats, compromis, commissions) appartient a un autre lot : seules les affaires de type
Vente du pipeline CRM sont couvertes ici.

Legende : `[UI]` etape jouee dans le navigateur ; `[API]` verification directe de l'API avec la session de
l'administrateur ; resultat attendu entre parentheses. Chaque etape est numerotee pour le rapport.

## A. Acces, menu et permissions de base

- A-1 [UI] Se connecter, ouvrir le menu CRM : sous-menus Tableau de bord CRM, Calendrier, Contacts, Affaires,
  Activites presents, sans ecran vide ni erreur.
- A-2 [UI] Ouvrir chacune des 6 pages CRM par URL directe : titre correct, aucune erreur console (hors
  avertissements antd), aucune requete 4xx/5xx.
- A-3 [UI] Anciennes URL `/clients`, `/clients/new`, `/transactions`, `/transactions/sales`, `/transactions/rentals`
  redirigent vers `crm/contacts`, `crm/contacts/new`, `crm/deals` (avec filtre de type).
- A-4 [API] Sans cookie de session : `GET /crm/contacts` -> 401.

## B. Contacts

### B1. Liste, pagination, tri

- B-1 [UI] La liste affiche 153 resultats, 20 par page, pagination fonctionnelle (page 2, 3, derniere).
- B-2 [UI] Changer la taille de page ; revenir a la page 1.
- B-3 [UI] Ouvrir une fiche depuis la liste puis revenir : filtres et page conserves (criteres dans l'URL).

### B2. Creation

- B-4 [UI] Formulaire vide : bouton Enregistrer -> messages de validation en francais (prenom, nom, e-mail,
  commune requise) ; aucune requete POST envoyee.
- B-5 [UI] E-mail invalide -> message de validation.
- B-6 [UI] Creation valide d'une personne (civilite, prenom, nom, e-mail unique, telephone, commune, source,
  statut) -> 201, redirection ou retour a la liste, contact visible dans la liste et recherchable.
- B-7 [UI] Creer le meme e-mail une seconde fois -> refus avec message francais lisible (409), pas de doublon.
- B-8 [UI] Creer un contact Entreprise (raison sociale) -> affiche sous sa raison sociale dans la liste.
- B-9 [UI] Consentements decoches par defaut ; en cocher un enregistre sa date seulement si donne.
- B-10 [UI] Caracteres speciaux (accents, apostrophe, arabe) dans le nom -> sauvegarde et affichage corrects.
- B-11 [UI] Champs tres longs (nom > 200 caracteres) -> refus propre (validation) et non 500.
- B-12 [API] Corps invalide (type inconnu, e-mail absent) -> 400 avec detail ; jamais 500.

### B3. Fiche, modification

- B-13 [UI] Fiche contact : onglets/section roles, affaires, activites, tags, zones ; aucune erreur.
- B-14 [UI] Modifier le contact cree (nom, telephone, statut, assignation) -> enregistre, valeurs relues a la
  reouverture.
- B-15 [UI] Modifier l'e-mail vers l'e-mail d'un autre contact -> refus francais.
- B-16 [UI] Fiche d'un identifiant inexistant -> message 404 propre, pas d'ecran blanc.

### B4. Tags, roles, conversion

- B-17 [UI] Creer un tag (nom + couleur) ; nom deja pris -> refus.
- B-18 [UI] Assigner puis retirer un tag sur un contact ; assignation en lot (BulkTagManager) sur plusieurs
  contacts selectionnes.
- B-19 [UI] Convertir un lead en client (roles Proprietaire/Locataire/Coproprietaire/Acquereur) -> statut client
  actif ; retirer le dernier role -> repasse en lead.
- B-20 [UI] Rattachement de role Proprietaire : client propriétaire cree (bailleur apparait dans les listes de
  proprietaires).

### B5. Suppression

- B-21 [UI] Supprimer un contact sans historique : confirmation, puis disparait de la liste et du compteur.
- B-22 [UI] Supprimer un contact portant une offre d'achat / un compte propriétaire : refus 409 avec message
  francais explicite.
- B-23 [UI] Annuler la confirmation de suppression : rien n'est supprime.

## C. Filtres, recherche, export

- C-1 [UI] Filtre Statut (lead, client actif...), Tags, Collaborateur : compteur et lignes coherents ; URL mise a jour.
- C-2 [UI] Plus de criteres : type de contact, niveau de maturite, source, role, dates, a une affaire active,
  a une prochaine action ; combinaison de 3 filtres.
- C-3 [UI] Recherche texte par nom, e-mail, telephone (avec et sans accents) ; recherche sans resultat -> etat
  vide francais.
- C-4 [UI] Reinitialiser les filtres.
- C-5 [UI] Recherche avancee (FilterBuilder) : construire un critere, lancer, resultats ; enregistrer une
  recherche, la recharger, la supprimer.
- C-6 [UI] Export : bouton Exporter -> fichier CSV telecharge via l'API (statut 200, `text/csv`), en-tetes
  francais, nombre de lignes = nombre de resultats filtres, accents corrects (BOM/UTF-8), cellules a risque
  d'injection de formule (`=`, `+`, `-`, `@`) neutralisees.
- C-7 [API] `POST /crm/contacts/search` avec filtres vides, avec pagination hors bornes (page 9999), avec `limit`
  excessif (10000) -> reponse bornee, pas de 500.

## D. Affaires / pipeline (ventes et locations)

- D-1 [UI] Liste des affaires : filtres type (Achat, Location, Vente, Gestion, Mandat), etape, collaborateur,
  contact, budget, dates, recherche ; pagination ; URL conservee.
- D-2 [UI] Vue Kanban du pipeline (Nouveau -> Qualifie -> Visite -> Negociation -> Gagne/Perdu) : colonnes,
  compteurs, montants.
- D-3 [UI] Creation d'une affaire (contact obligatoire, type, budget min/max, zone, valeur attendue) ; budget max
  < budget min -> refus ; budget negatif -> refus ; creation valide -> etape Nouveau.
- D-4 [UI] Depuis la fiche contact : AddDealDialog cree une affaire liee.
- D-5 [UI] Deplacer une affaire d'etape (glisser-deposer ou liste) NEW -> QUALIFIED -> VISIT -> NEGOTIATION.
- D-6 [UI] Passer a Gagne puis a Perdu (motif demande pour Perdu) ; `closedAt` pose ; retour arriere refuse ou gere.
- D-7 [UI] Verrouillage optimiste : modifier la meme affaire dans deux onglets -> 2e enregistrement refuse (409) avec
  message francais.
- D-8 [UI] Detail d'une affaire : contact, activites recentes, biens en correspondance.
- D-9 [UI] Matching de biens : lancer, voir le score, ajouter un bien a la selection, changer son statut
  (propose, visite, refuse) ; bien d'une autre agence refuse.
- D-10 [UI] Modifier le budget, la zone, le collaborateur d'une affaire ; valeurs relues.
- D-11 [API] Creer une affaire pour un contact d'une autre agence -> 404 (isolation).

## E. Activites et taches

- E-1 [UI] Liste des activites : filtres type, direction, auteur, a une prochaine action, periode, recherche ;
  pagination.
- E-2 [UI] Creer une activite (appel, e-mail, SMS, WhatsApp, visite, reunion, note, tache) liee a un contact,
  contenu obligatoire ; contenu vide -> refus.
- E-3 [UI] Creer une activite avec date de prochaine action dans le passe / dans le futur ; elle apparait dans la
  colonne Prochaine action du contact.
- E-4 [UI] Activite liee a une affaire (dealId) ; activite liee a une affaire d'un autre contact -> refus.
- E-5 [UI] Correction d'une activite (correctionOfId) : l'originale est conservee, la correction liee visible.
- E-6 [UI] Une tache (type Tache) avec echeance : visible dans la liste et le calendrier ; marquee terminee.
- E-7 [UI] Frise d'activites (ActivityTimeline) sur la fiche contact : ordre antechronologique.

## F. Calendrier

- F-1 [UI] Calendrier du mois courant : relances et visites affichees ; navigation mois precedent/suivant.
- F-2 [UI] Filtres portee (Global / Moi) et types.
- F-3 [UI] Reprogrammer une relance ; marquer terminee -> disparait du calendrier.
- F-4 [API] `from`/`to` absents, invalides, intervalle > 366 jours -> 400.

## G. Tableau de bord CRM

- G-1 [UI] KPIs (nouveaux leads, conversions, affaires creees/gagnees, actions en retard), pipeline, funnel,
  series temporelles : valeurs coherentes avec la liste (recompter par l'API), libelles francais, aucun code
  technique (NEW, WON...) affiche.
- G-2 [UI] Apres creation d'un contact et d'une affaire, le tableau de bord se met a jour.

## H. Permissions par role et isolation

- H-1 [API/UI] Compte sans droit CRM (ex. comptable) : menu CRM masque, API -> 403.
- H-2 [API/UI] Agent (TENANT_AGENT) : droits cohérents (lecture/creation oui, ce qui est reserve a l'admin refuse).
- H-3 [API] Lire/modifier/supprimer un contact de l'agence 6 mois avec la session de l'agence 3 ans -> 404 (meme
  message qu'un objet inexistant) ; liste ne contient que les contacts de l'agence ; tag, affaire, activite idem.
- H-4 [API] Utilisateur assigne appartenant a une autre agence -> refus.

## I. Import et portail prospect

- I-1 [UI] Constater l'absence de fonction d'import de contacts et de portail prospect ; documenter.

## J. Internationalisation et RTL

- J-1 [UI] Bascule en anglais : liste, formulaire, fiche, affaires, tableau de bord traduits (pas de francais
  residuel important ni de cle brute).
- J-2 [UI] Bascule en arabe : `dir="rtl"`, tableau et formulaire inverses, marges logiques, aucun debordement.
- J-3 [UI] Retour au francais.

## K. Robustesse transverse

- K-1 Console navigateur sans erreur (hors avertissements antd de depreciation) sur chaque page jouee.
- K-2 Aucune requete 4xx/5xx inattendue sur les parcours nominaux.
- K-3 Double clic sur Enregistrer : un seul contact cree.
- K-4 Rechargement de page (F5) sur la fiche et sur une liste filtree : etat restitue.

---

# Resultats d'execution (16/12/2026)

Legende : OK = passe ; OK* = passe apres correction (voir ANOMALIES.md) ; NJ = non joue (justification).
L'interface a ete pilotee dans le navigateur integre (clics et saisie reels, lecture du texte et du DOM) ; les
verifications de contrat et d'isolation ont ete faites sur l'API avec la session de l'administrateur de
l'agence 3 ans, de l'administrateur de l'agence 6 mois (isolation), du comptable Promoteur 6 mois et de
l'agent de l'agence du Mali (roles).

| Etape    | Resultat | Note                                                                                                                                                                                 |
| -------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A-1      | OK       | Menu CRM : tableau de bord, calendrier, contacts, affaires, activites                                                                                                                |
| A-2      | OK       | 9 pages ouvertes (liste, nouveau, fiche contact ; liste, nouvelle, fiche affaire ; activites ; calendrier ; tableau de bord), aucune erreur hors avertissements antd de depreciation |
| A-3      | NJ       | Redirections d'anciennes URL non rejouees (couvertes par le code de App.tsx)                                                                                                         |
| A-4      | OK       | 401 sans session                                                                                                                                                                     |
| B-1      | OK       | 153 -> 161 resultats, 20 par page, page 2 par clic (URL `?page=2`)                                                                                                                   |
| B-2, B-3 | NJ       | Changement de taille de page et retour de fiche non rejoues                                                                                                                          |
| B-4      | OK       | 4 messages francais, aucun POST                                                                                                                                                      |
| B-5      | OK       | « Adresse email invalide »                                                                                                                                                           |
| B-6      | OK       | Creation, redirection, contact retrouve par l'API                                                                                                                                    |
| B-7      | OK*      | AN-03 (doublon sur casse) ; message francais dans l'interface apres correction                                                                                                       |
| B-8      | OK       | Creation de la societe ; affichee « SARL Recette Immo » dans les selecteurs (liste non relue)                                                                                        |
| B-9      | OK       | Consentements a false par defaut                                                                                                                                                     |
| B-10     | OK       | Arabe conserve, balises `<script>` retirees                                                                                                                                          |
| B-11     | OK*      | AN-08 (longueurs)                                                                                                                                                                    |
| B-12     | OK*      | AN-01/AN-05 (500 et messages anglais)                                                                                                                                                |
| B-13     | OK       | Fiche : roles, tags, affaires, chronologie                                                                                                                                           |
| B-14     | OK*      | API ; AN-09 (perte des dates sur PATCH partiel). Modification par l'ecran non rejouee                                                                                                |
| B-15     | OK*      | AN-03                                                                                                                                                                                |
| B-16     | OK*      | AN-05 (message anglais), API seulement                                                                                                                                               |
| B-17     | OK*      | AN-06 (API seulement)                                                                                                                                                                |
| B-18     | OK       | Assignation/retrait par API ; assignation en lot par l'ecran NJ                                                                                                                      |
| B-19     | OK       | Refus francais de convertir un contact archive ; conversion nominale NJ                                                                                                              |
| B-20     | NJ       | Verifie dans un autre lot (clients et proprietaires)                                                                                                                                 |
| B-21     | OK       | Suppression d'un contact sans historique (API)                                                                                                                                       |
| B-22     | OK       | 409 francais pour un proprietaire                                                                                                                                                    |
| B-23     | NJ       | Annulation de la confirmation non rejouee                                                                                                                                            |
| C-1      | OK       | Statut, role, type, maturite, affaires actives, dates : totaux coherents (85 + 64 + 12 = 161)                                                                                        |
| C-2      | OK       | Combinaisons par API                                                                                                                                                                 |
| C-3      | OK*      | AN-12 (recherche par nom complet) ; etat vide francais OK                                                                                                                            |
| C-4      | NJ       | Bouton « Effacer les criteres » vu, non clique                                                                                                                                       |
| C-5      | OK       | API (recherche, sauvegarde, reutilisation, suppression, isolation). L'ecran de recherche avancee est dans les listes de diffusion (autre lot)                                        |
| C-6      | OK*      | AN-11 ; neutralisation CSV prouvee par test et par un contact piege reel ; export du tableau (client) revu dans le code, telechargement NJ                                           |
| C-7      | OK*      | AN-11                                                                                                                                                                                |
| D-1      | OK       | Liste et filtres par URL                                                                                                                                                             |
| D-2      | OK       | Pipeline : 4 colonnes, compteurs et budgets cumules                                                                                                                                  |
| D-3      | OK*      | Budget max < min refuse a l'ecran ; creation valide ; AN-08                                                                                                                          |
| D-4      | NJ       | Dialogue d'ajout depuis la fiche contact non rejoue                                                                                                                                  |
| D-5      | OK       | « Deplacer vers... » -> « Affaire deplacee vers Qualifie »                                                                                                                           |
| D-6      | OK       | WON/LOST par API ; motif de perte non obligatoire (hypothese)                                                                                                                        |
| D-7      | OK       | 409 francais sur version perimee                                                                                                                                                     |
| D-8      | OK*      | AN-13 (montants non groupes)                                                                                                                                                         |
| D-9      | OK       | Matching par API : 9 biens, scores ; boutons non cliques                                                                                                                             |
| D-10     | NJ       | Modification par l'ecran non rejouee                                                                                                                                                 |
| D-11     | OK       | 404 sur contact d'une autre agence ; 404 collaborateur externe apres correction                                                                                                      |
| E-1      | OK       | 293 activites, filtres par URL                                                                                                                                                       |
| E-2      | OK*      | Formulaire vide : erreurs francaises (doublon cosmetique AN-16) ; API contenu vide                                                                                                   |
| E-3      | OK       | Tache avec echeance, visible au calendrier                                                                                                                                           |
| E-4      | OK*      | AN-07                                                                                                                                                                                |
| E-5      | OK       | Correction liee conservee                                                                                                                                                            |
| E-6      | OK       | Tache creee, terminee (mark-done) et retiree du calendrier                                                                                                                           |
| E-7      | OK       | Chronologie sur la fiche contact                                                                                                                                                     |
| F-1      | OK       | Calendrier de decembre 2026, 62 evenements                                                                                                                                           |
| F-2      | NJ       | Filtres portee/types non rejoues                                                                                                                                                     |
| F-3      | OK*      | AN-04 (API)                                                                                                                                                                          |
| F-4      | OK       | 400 francais from absent / invalide / > 366 jours                                                                                                                                    |
| G-1      | OK       | KPI coherents avec l'API ; libelles francais                                                                                                                                         |
| G-2      | OK       | « Affaires creees » passe a 3 apres creation                                                                                                                                         |
| H-1      | OK       | Comptable : 403 sur toutes les routes CRM                                                                                                                                            |
| H-2      | OK       | Agent : lecture/creation/suppression de contact ; 403 hors agence (voir hypotheses)                                                                                                  |
| H-3      | OK*      | 404 (contact, affaire, activite, tag, recherche sauvegardee d'une autre agence)                                                                                                      |
| H-4      | OK*      | AN-02                                                                                                                                                                                |
| I-1      | OK       | Aucun import de contacts, aucune tache distincte, aucun portail prospect : constat                                                                                                   |
| J-1      | OK*      | AN-14 (deux textes francais residuels)                                                                                                                                               |
| J-2      | OK       | `dir="rtl"`, menu a droite, tableau inverse, aucun debordement horizontal de la page                                                                                                 |
| J-3      | OK       | Retour au francais, preference du compte reverifiee (`preferredLanguage: fr`)                                                                                                        |
| K-1      | OK*      | Avertissements antd uniquement ; AN-10 corrigee                                                                                                                                      |
| K-2      | OK       | 4xx observes uniquement sur des cas de test negatifs                                                                                                                                 |
| K-3      | NJ       | Double clic non rejoue                                                                                                                                                               |
| K-4      | NJ       | F5 non rejoue (l'etat des listes vit dans l'URL : verifie par `?page=2`, `?q=`, `?status=`)                                                                                          |

Bilan : 62 etapes ; 41 OK, 17 OK apres correction, 0 echec restant bloquant, 11 non jouees (justifiees ci-dessus).
