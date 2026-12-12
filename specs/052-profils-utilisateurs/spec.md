# Spec 052 — Profils d'utilisateurs créés par l'agence

Date : 2026-12-12
Statut : en cours

## But

Une agence compose elle-même ses profils d'utilisateurs : un nom et des droits cochés dans la
liste de ceux que la plateforme met à sa disposition. Elle les attribue ensuite à ses
collaborateurs et à ses invitations, comme elle le fait déjà avec les profils standards
(administrateur, gestionnaire, agent, comptable, chef de chantier, magasinier).

Exemple : un profil « Assistante de direction » qui voit les contacts et les biens sans toucher
à la comptabilité.

## Vocabulaire

- **Profil standard** : rôle de la plateforme (`roles.tenant_id` NULL), commun à toutes les
  agences : `TENANT_ADMIN`, `TENANT_MANAGER`, `TENANT_AGENT`, `TENANT_ACCOUNTANT`,
  `TENANT_SITE_MANAGER`, `TENANT_STOREKEEPER`. Une agence ne le modifie ni ne le supprime jamais.
- **Profil personnalisé** : rôle créé par une agence (`roles.tenant_id` = l'identifiant de
  l'agence, scope `TENANT`). Visible, attribuable et modifiable dans cette agence seulement.
  Dans l'interface : « Profil personnalisé ».
- **Libellé de l'écran et du menu** : « Profils d'utilisateurs ».

## Décisions

- **Gestion réservée aux administrateurs de l'agence** (H1). La gestion des profils n'est pas un
  droit qu'on peut cocher dans un profil.
- **Option de pack** (H2) : les profils personnalisés sont compris dans les packs Agence,
  Syndic, Promoteur et Opérateur intégré. Ils ne le sont pas dans Patrimoine Essentiel,
  Patrimoine Pro ni Particulier. Aucune extension payante ne les vend.
- **Plafond technique** : 50 profils personnalisés par agence.
- **Un profil pris est un profil protégé** (H3) : la suppression est refusée tant qu'un
  collaborateur ou une invitation en attente le porte.
- **Notifications** (H4) : celles adressées « au comptable » ou « à l'administrateur » sont
  adressées par profil standard et restent inchangées. Un profil personnalisé ne les reçoit pas.
- **Agence qui perd l'option** (H5) : ses profils restent actifs et attribuables, mais figés.
  Lecture et suppression restent permises ; création et modification sont refusées.
- **Écran visible hors pack** (H6) : le menu reste visible pour tout administrateur d'agence.
  Les profils standards se consultent ; la création est remplacée par un encart qui nomme les
  packs concernés.
- **Un profil ne dépasse jamais le plafond des droits de l'administrateur** : voir « Règles de
  sécurité ».

### Hypothèses métier

| Id  | Question                                                                                                                   | Réponse appliquée                                                                                                                                       | Statut                                       |
| --- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| H1  | Qui gère les profils ?                                                                                                     | Les administrateurs de l'agence seulement ; la gestion des profils n'est pas attribuable.                                                               | Validé le 2026-12-12                         |
| H2  | Dans quels packs ?                                                                                                         | Agence, Syndic, Promoteur, Opérateur intégré ; ni Patrimoine ni Particulier ; aucune extension ; plafond technique de 50.                               | Décidé le 2026-12-12                         |
| H3  | Supprimer un profil encore attribué ?                                                                                      | Refusé tant qu'un collaborateur ou une invitation en attente le porte.                                                                                  | Validé le 2026-12-12                         |
| H4  | Notifications adressées par profil standard                                                                                | Inchangées ; un profil personnalisé ne les reçoit pas (limite connue).                                                                                  | Validé le 2026-12-12                         |
| H5  | Agence qui perd l'option (changement de pack)                                                                              | Profils conservés actifs et attribuables mais figés : lecture et suppression permises, création et modification refusées.                               | Validé le 2026-12-12                         |
| H6  | Écran d'une agence hors pack                                                                                               | Menu visible, profils standards consultables, encart qui nomme les packs à la place du bouton de création.                                              | Validé le 2026-12-12                         |
| H7  | Un profil personnalisé peut-il donner le droit de gérer les collaborateurs (inviter, modifier leurs profils, désactiver) ? | Non : `USERS_CREATE`, `USERS_EDIT`, `USERS_DISABLE` ne sont pas attribuables ; ces droits restent aux profils standards Administrateur et Gestionnaire. | Hypothèse appliquée le 2026-12-12, à valider |

## Modèle de données

Pas de table nouvelle : le modèle `Role` gagne un champ (voir
[DATA_MODELS.md](../../docs/architecture/DATA_MODELS.md), « `Role` — profils standards et
profils d'agence »).

| Champ Prisma | Colonne     | Rôle                                                                                        |
| ------------ | ----------- | ------------------------------------------------------------------------------------------- |
| `tenantId`   | `tenant_id` | Agence propriétaire ; NULL pour un profil standard. Relation `Tenant`, `onDelete: Cascade`. |

- Index sur `tenant_id` (`@@index([tenantId])`).
- `Role.key` reste `@unique` sur toute la plateforme. La clé d'un profil personnalisé est
  générée par le serveur, jamais saisie ni affichée : `TENANT_CUSTOM_<32 hex>` (uuid sans
  tirets, en majuscules). Le préfixe `TENANT_` est voulu : le catalogue des menus range tout
  rôle `TENANT_*` dans la persona « collaborateur ».
- Le nom est unique par agence, sans tenir compte de la casse ni des espaces de bord, et
  différent de celui d'un profil standard. Le contrôle est fait dans le service (comparaison au
  nom stocké et au libellé français affiché : Administrateur, Gestionnaire, Agent, Comptable,
  Chef de chantier, Magasinier).
- Nom : 2 à 60 caractères après suppression des espaces de bord, sans virgule, `<`, `>` ni
  caractère de contrôle. Les suites d'espaces sont ramenées à un seul espace ; les caractères
  invisibles et de direction sont refusés (sauf les liaisons U+200C et U+200D de l'écriture arabe
  et persane), de même que les blancs invisibles U+115F, U+1160, U+3164, U+FFA0 et U+2800 ; les
  sélecteurs de variation ne sont pas refusés (un émoji en porte). L'unicité se compare sur un
  squelette : sans casse, sans accents ni marques (NFKD, `\p{M}` retiré), sans caractères
  invisibles, espaces réduits. « Gérant » et « Gerant » sont donc le même nom ; le nom stocké garde
  ses accents. Limite connue : les homoglyphes d'une autre écriture (« А » cyrillique, « ı » sans
  point) ne sont pas ramenés ; la pastille « Personnalisé » les distingue à l'écran. Description :
  500 caractères au plus.
- Nouvelle permission `TENANT_ROLES_MANAGE` (« Gérer les profils d'utilisateurs »), accordée à
  `TENANT_ADMIN` et `PLATFORM_SUPER_ADMIN`.
- Migration écrite à la main, additive et idempotente :
  `packages/api/prisma/migrations/20261212090000_tenant_custom_roles/migration.sql`. Les rôles
  existants gardent `tenant_id` NULL : ils restent des profils standards.
- Brique partagée : `packages/api/src/lib/rbac/tenant-roles.ts` (préfixe et génération de clé,
  plafond de 50, droits non attribuables, `tenantRoleScopeWhere`, `SYSTEM_ROLE_WHERE`,
  `getAssignablePermissionKeys`, `findAssignableRolesOrThrow`).
- Option d'abonnement `CUSTOM_ROLES` (`lib/subscription/features.ts`) : requiert `CORE`, packs
  Agence, Syndic, Promoteur et Opérateur intégré, aucune extension
  ([PLAN-ABONNEMENTS.md](../../docs/architecture/PLAN-ABONNEMENTS.md)).

## API

### Routes d'agence (sous `/api/tenants/:tenantId`, `routes/tenant-routes.ts`)

Chaîne de garde commune : `authenticate`, `requireTenantAccess`, `requireTenantCollaborator`,
puis la permission de la ligne. Enveloppe `{ success: true, data }`. Un profil est décrit par
`id`, `key` (technique, jamais affichée pour un profil personnalisé), `name`, `description`,
`isCustom`, `permissionCount`, `memberCount` (collaborateurs de cette agence qui le portent),
`createdAt` et `updatedAt` ; le détail ajoute `permissionKeys`.

| Méthode | Chemin                | Permission                                                               | Réponse                                                                                                                                                                                    |
| ------- | --------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GET     | `/roles`              | une de `USERS_VIEW`, `USERS_CREATE`, `USERS_EDIT`, `TENANT_ROLES_MANAGE` | Profils standards (administrateur, gestionnaire, agent, comptable, puis les autres par nom), puis personnalisés par nom. Chaque entrée porte `isCustom`, `permissionCount`, `memberCount`. |
| GET     | `/roles/permissions`  | `TENANT_ROLES_MANAGE`                                                    | Catalogue des droits attribuables (clé, description), trié par clé. Déclarée avant `/roles/:roleId`.                                                                                       |
| GET     | `/roles/capabilities` | comme `GET /roles`                                                       | `{ customRolesAvailable, includedInPacks, customRoleCount, maxCustomRoles }`. Déclarée avant `/roles/:roleId`.                                                                             |
| GET     | `/roles/:roleId`      | comme `GET /roles`                                                       | Détail avec `permissionKeys` triées (profil standard, ou personnalisé de l'agence).                                                                                                        |
| POST    | `/roles`              | `TENANT_ROLES_MANAGE`                                                    | 201, détail du profil créé.                                                                                                                                                                |
| PATCH   | `/roles/:roleId`      | `TENANT_ROLES_MANAGE`                                                    | Détail du profil modifié.                                                                                                                                                                  |
| DELETE  | `/roles/:roleId`      | `TENANT_ROLES_MANAGE`                                                    | `{ success: true }`.                                                                                                                                                                       |

- Corps de `POST` : `name` (obligatoire), `description` (facultative, peut être `null`),
  `permissionKeys` (au moins une clé, sans doublon, toutes dans le catalogue attribuable).
- Corps de `PATCH` : les mêmes champs, tous facultatifs, au moins un présent. `permissionKeys`
  **remplace** la liste.
- Refus :
  - profil d'une autre agence, inexistant, réservé ou de plateforme : `NotFoundError`
    (« Profil introuvable. »), jamais 403 ;
  - `PATCH` ou `DELETE` sur un profil standard : `ForbiddenError` (« Les profils standards ne
    sont pas modifiables. ») ;
  - nom déjà pris dans l'agence ou égal à celui d'un profil standard : 409 (« Un profil porte
    déjà ce nom. ») ;
  - clé de droit hors catalogue : 400 ;
  - plus de 50 profils personnalisés : 409 (« Nombre maximal de profils atteint. ») ;
  - `DELETE` d'un profil porté par un membre de l'agence (quel que soit son statut) ou cité par
    une invitation `PENDING` non expirée : 409, avec les deux décomptes dans le message ;
  - création ou modification hors pack (voir ci-dessous) : refus de la même forme que celui du
    garde d'abonnement pour une fonctionnalité non comprise.
- Les écritures se font dans une transaction ; le plafond de 50 et l'unicité du nom y sont
  revérifiés.
- Après une modification des permissions ou une suppression, le cache des droits de chaque
  porteur est invalidé (`invalidatePermissionCache(userId, tenantId)`).
- Chaque création, modification et suppression écrit une ligne d'audit de l'agence (acteur,
  profil, permissions avant et après).

### Verrou de pack

- `route-features.ts` classe `/roles` en `CORE` : elle ne distingue pas les méthodes, et la
  liste des profils sert aux listes de choix de tous les packs. Le verrou est donc posé dans le
  **service**, avec `isTenantOptionAvailable(tenantId, 'CUSTOM_ROLES')`, qui respecte les modes
  `off`, `warn` et `enforce` de l'abonnement.
- Il n'agit qu'en mode `enforce` : en `warn` ou `off`, la création reste possible pour toute
  agence.
- Lecture et suppression ne sont jamais verrouillées (H5).
- `GET /roles/capabilities` dit à l'écran si la création est possible et quels packs la
  comprennent, sans qu'il lise la forme des droits d'abonnement.

### Durcissement des routes et services existants

- `GET /api/roles` ne renvoie plus que les profils standards, pour tout le monde, super-admin
  compris. Les filtres `scope` et les rôles réservés sont inchangés.
- `GET /api/roles/:id` et `PATCH /api/roles/:id/permissions` ne concernent que les profils
  standards : un profil personnalisé répond 404.
- Attribution d'un rôle (`updateMemberRoles`, validation des rôles d'une invitation,
  réattribution à l'acceptation d'une invitation) : passage par
  `findAssignableRolesOrThrow(roleIds, tenantId)`.
- Membres (`listMembers`, `getMemberById`) : chaque rôle renvoyé gagne `isCustom` (booléen) ;
  les champs existants sont inchangés.
- `PUT /api/roles/menu-access/:roleKey` et sa lecture : une clé `TENANT_CUSTOM_*` n'est
  acceptée qu'avec le `tenantId` de son agence.

Les noms de fichiers des services et contrôleurs des profils sont ceux du contrat de la
fonctionnalité ; cette spec n'en cite pas d'autre.

## Règles de sécurité

- **Périmètre d'agence.** Tout identifiant de rôle reçu d'une requête passe par
  `findAssignableRolesOrThrow` ou `tenantRoleScopeWhere` (`lib/rbac/tenant-roles.ts`), jamais par
  un `findMany({ where: { id: { in } } })` direct sur `Role` : ce modèle est exempté de la garde
  tenant de Prisma, le périmètre se pose donc à la main. Un profil d'une autre agence, réservé
  ou de scope plateforme lève la même `NotFoundError` qu'un profil inexistant.
- **Plafond des droits.** Les permissions d'un profil personnalisé sont prises dans celles du
  profil standard `TENANT_ADMIN`, moins les droits jamais attribuables et toute clé `PLATFORM_*`
  (`getAssignablePermissionKeys`).
- **Droits jamais attribuables** (`NON_ASSIGNABLE_PERMISSION_KEYS`) : `TENANT_ROLES_MANAGE` (pas
  d'auto-escalade), `USERS_CREATE`, `USERS_EDIT` et `USERS_DISABLE` (hypothèse métier H7 du
  2026-12-12, à valider : inviter, modifier et désactiver des collaborateurs restent aux profils
  standards Administrateur et Gestionnaire), `PATRIMOINE_PERSONAL_VIEW` et
  `PATRIMOINE_PERSONAL_EDIT` (données personnelles du dirigeant). Toute clé `PLATFORM_*` l'est
  aussi ; `USERS_VIEW` reste attribuable. Le refus a lieu à la création et à la modification
  (400) et à l'exécution : le calcul des permissions ignore ces clés pour un profil
  personnalisé, même posées après coup en base.
- **Non-escalade à l'attribution** d'un profil personnalisé : l'acteur est super-admin, ou
  administrateur ACTIF de l'agence, ou détient lui-même toutes les permissions du profil ; sinon
  `ForbiddenError` (« Vous ne pouvez pas attribuer un profil qui donne plus de droits que les
  vôtres. »). Les profils standards gardent le comportement existant, garde administrateur
  comprise. La règle porte sur les profils ajoutés lors d'une attribution, pas sur ceux que le
  collaborateur porte déjà ni sur ceux qui sont retirés. Elle ne contrôle que les profils
  personnalisés : un gestionnaire standard (`USERS_EDIT`) peut toujours donner à un autre
  collaborateur tout profil standard hors administrateur (écart assumé, comportement antérieur
  conservé).
- **Pas de prise de compte par réinitialisation du mot de passe.** Un collaborateur qui n'est ni
  super-admin ni administrateur actif de l'agence ne peut pas imposer un mot de passe à un membre
  dont les permissions effectives dans l'agence ne sont pas toutes incluses dans les siennes ; il
  peut seulement envoyer le lien de réinitialisation, qui part vers l'adresse du membre. Un
  administrateur reste protégé comme avant ; administrateur actif et super-admin sont inchangés.
- **Revalidation à l'acceptation d'une invitation** : les `roleIds` sont revérifiés dans le
  périmètre de l'agence ; un profil supprimé entre-temps est ignoré, jamais remplacé par
  l'identifiant d'une autre agence.
- **Audit** : création, modification et suppression sont tracées dans le journal de l'agence.
- **Cache des droits** : invalidé pour chaque porteur après modification des permissions ou
  suppression. Il vit dans la mémoire de chaque instance de l'API et dure 5 minutes.
- **Profils standards** : jamais modifiables par une agence ; `GET /api/roles` n'expose qu'eux.
- Les gardes générales (`routes-inventory`, couverture du schéma) sont décrites dans
  [SECURITY.md](../../docs/governance/SECURITY.md), §4.

## Interface

- Routes d'écran : `/tenant/:tenantId/roles` (liste), `/tenant/:tenantId/roles/new`
  (création), `/tenant/:tenantId/roles/:roleId` (éditeur).
- Menu : « Agence > Profils d'utilisateurs » (entrée `agence-roles`, après Collaborateurs et
  Invitations), visible avec la permission `TENANT_ROLES_MANAGE`, donc par les administrateurs de
  l'agence, quel que soit le pack.
- Liste : profils standards puis personnalisés, avec le nombre de droits et de collaborateurs.
  Un profil standard se consulte, sans modification possible.
- Éditeur : nom, description, droits présentés par groupe (préfixe de clé, libellés de
  `constants/permissions-labels.ts`) avec « tout cocher » par groupe, recherche et compteur.
  Création possible « à partir d'un profil standard » : elle précoche les droits de ce profil
  qui sont dans le catalogue attribuable.
- Nom affiché d'un rôle partout : le nom saisi pour un profil personnalisé, le libellé français
  du catalogue pour un profil standard.
- Listes de choix de profil (invitation, fiche d'un collaborateur, écrans du super-admin sur
  une agence) : elles lisent `GET /api/tenants/:tenantId/roles` et non plus
  `GET /api/roles?scope=TENANT`.
- **Hors pack** (`customRolesAvailable` faux, mode `enforce`) : profils standards consultables ;
  profils personnalisés existants listés, suppression possible, modification et duplication
  désactivées ; le bouton de création est remplacé par l'encart « La création de profils
  personnalisés est comprise dans les packs … », avec un lien vers l'écran d'abonnement de
  l'agence. L'éditeur ouvert directement par son adresse affiche le même encart.
- Tous les textes passent par `t()` (fr, en, ar) ; marges en propriétés logiques
  ([i18n.md](../../docs/architecture/i18n.md)).

## Limites connues

- **Notifications** (H4) : celles adressées par profil standard ne parviennent pas à un profil
  personnalisé. Un collaborateur qui porte un profil « comptable » maison ne reçoit pas les
  alertes du comptable.
- **Droits en cache** : un changement de droits peut mettre jusqu'à 5 minutes à s'appliquer sur
  une autre instance de l'API que celle qui a écrit.
- **Entre profils standards** : un gestionnaire peut toujours donner à un autre collaborateur tout
  profil standard hors administrateur (comportement antérieur : la non-escalade ne porte que sur
  les profils personnalisés).
- **Canal WhatsApp du stock** : il exige le profil standard Chef de chantier
  (`lib/stock-whatsapp/registrations/access.ts`) ; un profil personnalisé ne l'ouvre pas.
- **Acceptation d'une invitation par un nouveau compte** : le compte est créé avant la transaction
  et subsiste sans appartenance si elle est refusée (comportement antérieur).
- **`npm run test:isolation`** (étanchéité de bout en bout, base dédiée `DATABASE_URL_TEST`) n'a
  pas été joué en local, Docker étant éteint sur le poste : il est laissé à la CI.

## Critères d'acceptation

1. Un administrateur d'agence ouvre « Profils d'utilisateurs », crée un profil (nom et au moins
   un droit), le modifie, le duplique depuis un profil standard et le supprime. Les écritures
   apparaissent dans le journal de l'agence.
2. Le profil créé est proposé dans l'invitation et sur la fiche d'un collaborateur. Le
   collaborateur qui le porte n'accède qu'aux menus et aux routes des droits cochés (au plus
   5 minutes après l'attribution).
3. Avec l'identifiant d'un profil d'une autre agence, `GET`, `PATCH`, `DELETE` et
   l'attribution répondent comme pour un profil inexistant : 404 « Profil introuvable. ».
4. Un profil ne peut contenir ni `TENANT_ROLES_MANAGE`, ni `PATRIMOINE_PERSONAL_VIEW` ou
   `PATRIMOINE_PERSONAL_EDIT`, ni une clé `PLATFORM_*`, ni un droit absent du profil
   administrateur (400). Un collaborateur non administrateur qui ne détient pas tous les droits
   d'un profil personnalisé ne peut pas l'attribuer (403).
5. Les six profils standards sont inchangés : `PATCH` ou `DELETE` répond « Les profils
   standards ne sont pas modifiables. » ; `GET /api/roles` ne renvoie qu'eux.
6. Suppression : refusée (409, deux décomptes) tant qu'un membre ou une invitation en attente
   porte le profil ; acceptée ensuite.
7. Hors pack, en mode `enforce` : création et modification refusées, lecture et suppression
   permises, encart visible ; en `warn` ou `off`, la création reste possible.
8. Types, lint, architecture (`npm run check:architecture`), tests ciblés API et web, i18n,
   classeur des fonctionnalités (`npm run wiki:check`) et catalogue IA au vert.

## Hors périmètre

- Modèle de profil partagé entre agences, ou profil attribué par la plateforme.
- Gestion des profils par un collaborateur non administrateur, ou droit « gérer les profils »
  attribuable.
- Profils pour les packs Patrimoine et Particulier, et extension payante pour les obtenir.
- Notifications adressées à un profil personnalisé (H4).
- Profils des portails (locataire, propriétaire, copropriétaire) et rôles de plateforme.
- Droits propres à un profil au-delà du catalogue du profil administrateur.
