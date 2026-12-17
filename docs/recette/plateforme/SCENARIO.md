# Scénario de recette — plateforme et transverses (lot 6)

Date : 16/12/2026. Branche `orch/2026-12-16-recette-modules`. Base jetable `immotopia_recette_modules`.

Périmètre : espace super-admin (agences, packs, abonnements, dérogations, quotas, accès support, journal d'audit),
authentification et profils d'utilisateurs (specs 002, 003, 052), assistant de démarrage (051), paramètres d'agence et
formulaires paramétrables, aide, recherche globale, menu par rôle et par pack, responsive et RTL.
Spec 053 (fin de bail et expulsion) : hors périmètre, voir « Hors périmètre ».

## 0. Environnement et méthode

| Élément                   | Valeur                                                                                                                                            |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web du lot                | `http://recette6.localhost:3331` (hôte distinct : cookie de session isolé des autres lots)                                                        |
| API du lot                | `http://localhost:8831` (`SUBSCRIPTION_ENFORCEMENT=enforce`, `FRONTEND_URL=http://recette6.localhost:3331`) ; 8832 : variante « enforce » jetable |
| Second jeu (exécutant UI) | web `http://recette7.localhost:3333`, API `http://localhost:8833` (même base, enforce)                                                            |
| Comptes                   | `docs` ENV.md : super-admin `admin@immobillier.com`, admins de pack `…@packs.immotopia.test` / `PackTest@2026`                                    |
| Lecture des résultats     | statuts HTTP via la table de ressources du navigateur (`responseStatus`), texte de `<main>`, console ; pas de captures sauf mise en page          |

Deux modes d'abonnement sont joués : `warn` (staging, API 8830 des autres lots) et `enforce` (production). Les contrôles de
pack (profils personnalisés, menu) n'ont de sens qu'en `enforce` : en `warn` toutes les options restent ouvertes.

Le jeu de tests API est rejouable : scripts Node `t1…t12` (connexion, RBAC, isolation, profils, accès support, onboarding,
formulaires), résultats reportés ci-dessous. Chaque ligne : identifiant, action, résultat attendu, verdict (OK / KO / N/A).

## 1. Authentification (spec 002)

| Id           | Étape                                                                                           | Attendu                                                                                              | Verdict                 |
| ------------ | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ----------------------- |
| AUTH-01      | Connexion super-admin                                                                           | 200, cookies `accessToken` et `refreshToken` HttpOnly                                                | OK                      |
| AUTH-02      | Mauvais mot de passe                                                                            | 400 « Email ou mot de passe incorrect. » (comportement voulu, pas 401)                               | OK                      |
| AUTH-03      | Utilisateur inconnu                                                                             | même réponse que AUTH-02 (pas d'énumération)                                                         | OK                      |
| AUTH-04      | `GET /auth/me` sans session                                                                     | 401                                                                                                  | OK                      |
| AUTH-05      | Connexion admin d'agence                                                                        | 200, `memberships` avec permissions                                                                  | OK                      |
| AUTH-06      | 4 échecs consécutifs depuis la même IP                                                          | 5e tentative 429 « Trop de tentatives… 15 minutes » ; verrou par IP, y compris pour un compte valide | OK (voir hypothèse H-A) |
| PWD-01       | `forgot-password` compte existant                                                               | 200, message neutre                                                                                  | OK                      |
| PWD-02       | `forgot-password` compte inconnu                                                                | même réponse que PWD-01                                                                              | OK                      |
| PWD-03       | `forgot-password` e-mail invalide                                                               | 422 validation                                                                                       | OK                      |
| PWD-04       | `reset-password` avec jeton invalide                                                            | refus (400/422)                                                                                      | OK                      |
| REG-01       | Inscription mot de passe faible                                                                 | refus                                                                                                | OK                      |
| REG-02       | Inscription valide (avec `confirmPassword`)                                                     | 201, message neutre                                                                                  | OK                      |
| REG-03       | Confirmation différente                                                                         | 422                                                                                                  | OK                      |
| REG-04       | Inscription d'une adresse déjà inscrite                                                         | même réponse 201 neutre (pas d'énumération)                                                          | OK                      |
| INVAC-01..05 | Acceptation d'invitation : jeton inconnu / mal formé / mot de passe faible / valide / réutilisé | 400-404 / 400 / 400 / 200 / refus                                                                    | OK                      |
| INVAC-06     | Connexion du nouvel administrateur                                                              | 200, rôle `TENANT_ADMIN`                                                                             | OK                      |
| UI-AUTH      | Écran `/login` FR puis EN puis AR (RTL), lien « Mot de passe oublié », `/accept-invite`         | libellés traduits, miroir en arabe, pas d'erreur console                                             | voir §9                 |

## 2. Super-admin plateforme (spec 003 et abonnements)

| Id          | Étape                                                                                                                                                   | Attendu                                                                              | Verdict                           |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | --------------------------------- |
| PLAT-RBAC-* | Non super-admin (admin d'agence, agent, comptable, anonyme) sur `/admin/tenants`, `/admin/audit`, `POST /admin/tenants`, `/admin/impersonation/targets` | 401/403 partout                                                                      | OK (16 contrôles)                 |
| TEN-01..03  | Création d'agence : sans administrateur, e-mail invalide, code de catalogue inconnu                                                                     | 400                                                                                  | OK                                |
| TEN-04      | Création d'agence en un clic (pack Agence, coordonnées)                                                                                                 | 201, tenant ACTIVE, abonnement d'essai, lien d'invitation (jamais le jeton ailleurs) | OK                                |
| TEN-05      | Rejeu avec la même `Idempotency-Key`                                                                                                                    | 200, pas de doublon                                                                  | OK                                |
| TEN-06      | Création d'une agence homonyme avec le même administrateur, sans clé                                                                                    | 201, slug `-2` (autorisé : un compte peut administrer plusieurs agences)             | OK                                |
| UI-TEN-01   | Écran `/admin/tenants` : liste, filtres statut / proche de la limite, export, recherche                                                                 | 20 par page, utilisation du pack affichée                                            | OK                                |
| UI-TEN-02   | Tiroir « Nouvelle agence » : récapitulatif de prix, création Syndic, lien d'invitation copiable, bouton « Renvoyer l'invitation »                       | agence créée, lien affiché une seule fois                                            | OK                                |
| UI-TEN-03   | Fiche agence : onglets Vue d'ensemble, Collaborateurs, Abonnement, Factures, Activité, Statistiques, Export, Formulaires, Accès support                 | tous chargent sans 4xx/5xx                                                           | OK (sauf export/stat non ouverts) |
| UI-STAT     | `/admin/statistics`                                                                                                                                     | libellés de module traduits                                                          | KO puis corrigé (P6-01)           |
| UI-ADM      | `/admin/roles-permissions`, `/admin/notifications`, `/admin/ai-settings`, `/admin/help-feedback`, `/admin/audit`                                        | chargent, journal filtrable, bouton d'intégrité                                      | OK                                |
| SUB-*       | Abonnement : voir §3                                                                                                                                    |                                                                                      | voir §3                           |

## 3. Abonnements, packs, quotas, dérogations (reprise ciblée de `docs/recette/abonnements/`)

| Id     | Étape                                                                                                                        | Attendu                      | Verdict |
| ------ | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------- | ------- |
| SUB-01 | Fiche Abonnement d'une agence Agence 3 ans : phase, période, remise, politique, consommation, éléments, dérogations, modules | cohérents avec les données   | voir §9 |
| SUB-02 | Changement de pack, ajout / retrait d'extension, lecture seule manuelle                                                      | 200, audit écrit             | voir §9 |
| SUB-03 | Dérogation de quota (création, expiration, révocation)                                                                       | 200 / 409 sur doublon        | voir §9 |
| SUB-04 | Dépassement de quota en `enforce` selon la politique (facturer / bloquer)                                                    | refus 402/403 ou facturation | voir §9 |

## 4. Accès support (spec 050)

Cible : agence Agence 3 ans, membre Aminata Koné.

| Id         | Étape                                                                                           | Attendu                                                              | Verdict |
| ---------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------- |
| IMP-01     | Liste des cibles                                                                                | 71 comptes (membres + clients de portail), `canImpersonate` + raison | OK      |
| IMP-02..04 | Motif < 10 car., > 500 car., champ inconnu                                                      | 400                                                                  | OK      |
| IMP-05..08 | Cible hors agence, inexistante, soi-même, compte inactif                                        | 404 / 404 / 400-404 / 400                                            | OK      |
| IMP-09     | Démarrage                                                                                       | 200, cookie `accessToken` remplacé                                   | OK      |
| IMP-10     | `GET /auth/me`                                                                                  | `impersonation.readOnly = true`, `user` = cible                      | OK      |
| IMP-11..13 | Lecture / POST / PATCH                                                                          | 200 / 403 `IMPERSONATION_READ_ONLY` / 403                            | OK      |
| IMP-14     | Routes `/admin` sous l'identité de la cible                                                     | 401/403                                                              | OK      |
| IMP-15     | Démarrer un 2e accès support pendant le 1er                                                     | refus                                                                | OK      |
| IMP-16     | `POST /auth/refresh` pendant l'accès                                                            | 409 `IMPERSONATION_ACTIVE`                                           | OK      |
| IMP-17..19 | Arrêt, retour super-admin, accès `/admin` restauré                                              | OK                                                                   | OK      |
| IMP-20     | L'agence ne voit aucune ligne `IMPERSONATION_*` dans son journal                                | aucune                                                               | OK      |
| IMP-21     | Accès support sur un client de portail (locataire)                                              | 200, `/portal/tenant/leases` lisible                                 | OK      |
| IMP-22..23 | Déconnexion pendant l'accès, puis `me`                                                          | 200 puis 401                                                         | OK      |
| IMP-24     | Journal de plateforme : `IMPERSONATION_STARTED`, `_ENDED`, `_DENIED`, `_REQUEST`                | présents, visibilité plateforme                                      | OK      |
| UI-IMP     | Onglet « Accès support » : « Se connecter en tant que », bandeau « lecture seule », « Quitter » | bandeau visible, retour à la fiche                                   | voir §9 |

## 5. Profils d'utilisateurs, RBAC, invitations (specs 003 et 052)

Agence Agence 3 ans (admin `agence-3ans@`), agence Agence 6 mois (isolation), Patrimoine Essentiel (hors pack).

| Id                | Étape                                                                                                                                                          | Attendu                                                                                                                               | Verdict           |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| ROLE-01           | Liste des profils                                                                                                                                              | 6 standards (Tenant Admin, Manager, Agent, Accountant, Site Manager, Storekeeper), `isCustom=false`, `memberCount`, `permissionCount` | OK                |
| ROLE-02..03       | `capabilities`, catalogue des droits (75 clés)                                                                                                                 | `customRolesAvailable`, plafond 50 ; ni `USERS_CREATE/EDIT/DISABLE` ni `TENANT_ROLES_MANAGE`                                          | OK                |
| ROLE-05           | Création « Assistante de direction » avec `CRM_CONTACTS_VIEW` + `PROPERTIES_VIEW`                                                                              | 201                                                                                                                                   | OK                |
| ROLE-06..08       | Nom en double, doublon casse/espaces, nom d'un profil standard                                                                                                 | 409                                                                                                                                   | OK                |
| ROLE-09..13,18,21 | Nom 1 car., 61 car., virgule, chevrons, caractère invisible, description 501 car., 0 droit                                                                     | 400                                                                                                                                   | OK                |
| ROLE-14..17       | Droit non attribuable, droit réservé, droit de plateforme, doublon de droit                                                                                    | 400                                                                                                                                   | OK                |
| ROLE-19..20       | « Gérant » / « Gerant » même nom ; nom arabe                                                                                                                   | 409 ; 201                                                                                                                             | OK                |
| ROLE-22..25       | Détail, PATCH description, PATCH vide (400), PATCH permissions (remplace)                                                                                      | OK                                                                                                                                    | OK                |
| ROLE-26..27       | PATCH / DELETE sur profil standard                                                                                                                             | 403                                                                                                                                   | OK                |
| ROLE-29..34       | Suppression d'un profil porté (409 avec décomptes), `memberCount`, suppression libre 200, relecture 404                                                        | OK                                                                                                                                    | OK                |
| ROLE-37           | 51e profil                                                                                                                                                     | 409 « Nombre maximal de profils atteint. »                                                                                            | OK (50 atteints)  |
| MEM-01..03        | Assigner le profil à un collaborateur ; il lit contacts et biens                                                                                               | 200                                                                                                                                   | OK                |
| MEM-04..09,13     | Même collaborateur : baux, deals, création de contact, gestion des profils, invitation refusés                                                                 | 403                                                                                                                                   | OK                |
| MEM-10            | Assigner le profil d'une autre agence                                                                                                                          | 404                                                                                                                                   | OK                |
| MEM-12b/14        | Retour au profil Agent ou ajout d'un droit au profil : effet immédiat (cache de droits invalidé)                                                               | immédiat                                                                                                                              | OK                |
| INV-01..06        | Invitation avec profil perso, doublon, e-mail invalide, `roleIds` vide, profil d'une autre agence (404), révocation                                            | 201 / 400-409 / 400 / 400 / 404 / 200                                                                                                 | OK                |
| PACK-01..03       | Patrimoine Essentiel en `enforce` : `customRolesAvailable=false`, lecture OK, création refusée ; en `warn` : création tolérée (voulu)                          | OK                                                                                                                                    | OK                |
| ISO-*             | Admin Agence 3 ans sur les profils, collaborateurs, onboarding, formulaires de 4 autres agences ; profil d'une agence lu / modifié / supprimé depuis une autre | 403 / 404                                                                                                                             | OK (28 contrôles) |
| ROLE-AUDIT        | Création, modification, suppression écrivent une ligne d'audit de l'agence                                                                                     | présentes (ex. `TENANT_ROLE_DELETED`)                                                                                                 | OK                |
| UI-ROLE           | `/tenant/:id/roles` : liste, pastille « Personnalisé », création, édition, suppression refusée si porté, encart hors pack (H6)                                 | à jouer                                                                                                                               | voir §9           |

## 6. Assistant de démarrage (spec 051)

| Id         | Étape                                                                                                                 | Attendu                                       | Verdict        |
| ---------- | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | -------------- |
| ONB-01     | Nouvelle agence Syndic : `GET /onboarding`                                                                            | 28 objectifs, piste « Syndic de copropriété » | OK             |
| ONB-02..04 | « Non concerné » puis annulation                                                                                      | total −1 puis retour                          | OK             |
| ONB-05..07 | Objectif inconnu, corps strict, corps vide                                                                            | 404 / 400 / 400                               | OK             |
| ONB-08..09 | Comptable : lecture seule (`canManage=false`), PUT refusé                                                             | 200 / 403                                     | OK             |
| ONB-10     | PUT sur une autre agence                                                                                              | 403/404                                       | OK             |
| UI-ONB     | Encart du tableau de bord (« Objectifs de démarrage », « Voir tous »), page `/demarrage`, bouton « Faire maintenant » | pistes par pack                               | OK (affichage) |

## 7. Paramètres d'agence et formulaires paramétrables

| Id          | Étape                                                                                  | Attendu               | Verdict |
| ----------- | -------------------------------------------------------------------------------------- | --------------------- | ------- |
| FORM-01     | Champ GATED sans déverrouillage                                                        | refus                 | OK      |
| FORM-02..05 | `formKey` inconnu (404), `fieldKey` inconnu, mode invalide, corps strict               | 404 / 400 / 400 / 400 | OK      |
| FORM-06..07 | Déverrouillage par le super-admin ; par l'admin d'agence                               | 200 ; 401/403         | OK      |
| FORM-09..12 | Mode HIDDEN accepté après déverrouillage, lu par `modes`, retour par défaut (null)     | OK                    | OK      |
| FORM-13..14 | Champ OPEN modifiable sans déverrouillage ; mode hors registre refusé                  | OK                    | OK      |
| FORM-15..16 | Re-verrouillage : le mode effectif revient au défaut (la valeur stockée reste en base) | OK                    | OK      |
| FORM-17     | Agent (`TENANT_SETTINGS_VIEW` seulement) ne peut pas modifier                          | 403                   | OK      |
| UI-SET      | `/tenant/:id/settings`, `/settings/formulaires`                                        | à jouer               | voir §9 |

## 8. Aide, recherche globale, menu par rôle et par pack, responsive

| Id           | Étape                                                                      | Attendu                                                            | Verdict |
| ------------ | -------------------------------------------------------------------------- | ------------------------------------------------------------------ | ------- |
| UI-MENU      | Menu de l'administrateur de chacun des 6 packs en `enforce`                | seules les rubriques du pack, « Contacts » seul pour le groupe CRM | voir §9 |
| UI-MENU-ROLE | Menu d'un comptable, d'un agent, d'un collaborateur au profil personnalisé | rubriques limitées aux droits                                      | voir §9 |
| UI-AIDE      | `/aide`, bouton d'aide contextuel, avis sur l'aide                         | contenu FR/EN/AR                                                   | voir §9 |
| UI-SEARCH    | Recherche globale (barre ou raccourci)                                     | résultats limités à l'agence                                       | voir §9 |
| UI-MOBILE    | 375 px : menu repliable, tableaux, tiroirs, formulaires                    | pas de débordement horizontal                                      | voir §9 |
| UI-I18N      | FR / EN / AR et RTL sur les écrans du lot                                  | marges logiques, miroir                                            | voir §9 |

## Hors périmètre

- Spec 053 (fin de bail et expulsion) : la branche `orch/2026-12-14-fin-de-bail` n'est pas dans `origin/main`
  (`git merge-base --is-ancestor` : NON, 35 commits d'avance), aucun fichier `specs/053*` dans `main`. Non joué.
- Envois sortants (e-mail, WhatsApp, IA, paiement) : en mode simulé ; les e-mails d'invitation et de réinitialisation
  ne partent pas (jeton lu dans la réponse de création d'agence ou le lien affiché).

## Hypothèses métier

Voir la section « Hypothèses métier » du rapport de lot et le fichier ANOMALIES.md (lignes `HYPOTHESE`).

- H-A : le verrou de connexion est posé par IP (5 échecs sur 15 min) et bloque aussi les comptes valides depuis cette IP.
  Comportement conservé tel quel (le plus prudent) ; à arbitrer si des agences partagent une même adresse (NAT).

## 9. Résultats (16/12/2026)

API (scripts Node jetables, hors dépôt) : 0 échec sur ~330 contrôles, détail par famille.

| Famille                                                                                                        | Contrôles | Résultat                                                     |
| -------------------------------------------------------------------------------------------------------------- | --------- | ------------------------------------------------------------ |
| PLAT-RBAC (16 routes `/admin/*` refusées aux non super-admins)                                                 | 16        | PASS                                                         |
| ISO (isolation inter-agences : lecture, écriture, id d'une autre agence)                                       | 28        | PASS                                                         |
| AUTH-01..06, PWD-01..04, REG-01..04, INVAC-01..07                                                              | 21        | PASS (400 pour mauvais identifiants, 422 validation : voulu) |
| TEN-01..06 (création d'agence en un clic, idempotence, homonyme)                                               | 6         | PASS                                                         |
| ROLE-01..37, MEM-01..14, INV-01..06, PACK-01..04 (spec 052, plafond 50, suppression 409, cache de droits)      | 61        | PASS                                                         |
| IMP-01..23 (accès support : motifs, lecture seule, expiration, audit PLATFORM_ONLY)                            | 23        | PASS                                                         |
| ONB-01..10, FORM-01..17                                                                                        | 27        | PASS                                                         |
| SUB-10..34 (extensions, dérogations, réglages, lecture seule manuelle, change-pack, module fermé en `enforce`) | 25        | PASS (SUB-04 : voir ci-dessous)                              |
| AUD-01..15 (journal plateforme et d'agence, filtres, export, intégrité, injection)                             | 15        | PASS                                                         |

Précisions §3 : SUB-01..03 OK (fiche cohérente ; 201 sur ajout d'extension ; extension non vendue avec le pack refusée 400 ;
quantité 0 et code inconnu refusés ; dérogation créée, expiration antérieure refusée 400, révocation 200 puis 409 ;
`graceDays` > 90 et politique inconnue refusés ; lecture seule manuelle : écriture refusée, lecture permise, levée OK ;
admin d'agence refusé sur toutes les routes d'abonnement). SUB-04 : en `enforce`, le passage AGENCE vers SYNDIC ferme
immédiatement le module locatif (403 `MODULE_NOT_INCLUDED`) et le retour le rouvre ; le dépassement de capacité facturé ou
bloqué n'a pas été rejoué ici (couvert par `docs/recette/abonnements/04-capacites-depassement.md`).

Interface (navigateur intégré, hôtes `recette6.localhost` et `recette7.localhost`) :

| Id           | Résultat                                                                                                                                                                                                                      |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| UI-AUTH      | PASS : connexion FR, EN, AR (dir=rtl, pas de débordement), mot de passe oublié EN, `/auth/accept-invite` (règles de mot de passe, confirmation, succès). Ligne « Choisir un compte de test » non traduite (outil de recette). |
| UI-IMP       | PASS : modale de motif, bandeau « Accès support … lecture seule, fin dans 29:57 », « Quitter » (retour à la fiche agence, onglet Vue d'ensemble : mineur). Voir P6-07.                                                        |
| UI-ROLE      | PASS avec réserves P6-05, P6-08.                                                                                                                                                                                              |
| UI-SET       | P6-02 corrigé et rejoué (comptable : lecture seule, Alerte, aucun 403, logo chargé). P6-09 corrigé (liste non repliée après « Enregistrer »).                                                                                 |
| UI-MENU      | PASS : Agence sans Chantiers/Syndic ; Syndic sans Baux/Chantiers/Patrimoine/Ventes ; Promoteur avec Chantiers sans Baux/Syndic ; Intégré complet ; Patrimoine Essentiel et Pro sans Syndic/Chantiers/Ventes.                  |
| UI-MENU-ROLE | PASS : comptable, agent, magasinier et comptable promoteur ; collaborateur à profil personnalisé « Lecteur » (Biens, Patrimoine, CRM, Notifications seulement).                                                               |
| UI-AIDE      | PASS (aides contextuelles présentes) ; avis d'aide : `/admin/help-feedback` lisible.                                                                                                                                          |
| UI-SEARCH    | NON APPLICABLE : aucune recherche globale n'existe (Ctrl+K ouvre ImmoCopilot).                                                                                                                                                |
| UI-MOBILE    | 375 px : `scrollWidth` = 375 sur `/dashboard`, `/admin/tenants`, fiche agence, `/admin/audit` (les tableaux défilent dans leur conteneur). P6-04 corrigé.                                                                     |
| UI-I18N      | AR : fiche Abonnement entièrement traduite, miroir correct, sauf noms de packs et motifs saisis (données). Noms des profils standards non traduits (P6-05).                                                                   |
