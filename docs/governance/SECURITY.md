# Modèle de menace — ImmoTopia

En cas de désaccord avec [AGENTS.md](../../AGENTS.md), AGENTS.md prime. Ce
document décrit les mécanismes de sécurité **tels qu'implémentés
aujourd'hui**, avec leur fichier, pas un objectif. L'état détaillé de la
dette de sécurité est dans [AUDIT_CODE.md](../../AUDIT_CODE.md) (section 2) ;
ce document n'en reproduit que ce qui reste vérifiable et pertinent pour
la conduite à tenir.

## 1. Actifs à protéger

- **Données des agences** (tenants) : biens, contacts CRM, baux, données
  financières et comptables, isolées entre agences (`tenantId`).
- **Pièces jointes privées** : baux, preuves de paiement de loyer,
  justificatifs de pénalité, pièces jointes de maintenance, documents
  syndic.
- **Identifiants et secrets** : mots de passe (hashés), jetons de session,
  clés API tierces (paiement, notification), stockés via des variables
  d'environnement validées (`src/config/env.ts`).
- **Paiements** : transactions PaySecureHub (loyers et abonnements
  plateforme), clés API d'agrégateur par agence.
- **Données personnelles** des utilisateurs, clients de portail
  (locataires, propriétaires, copropriétaires) et contacts CRM.

## 2. Acteurs

- **Utilisateur d'agence** : membre authentifié d'un tenant, droits
  déterminés par son rôle (`services/permission-service.ts`).
- **Super-administrateur plateforme** (`globalRole === 'SUPER_ADMIN'`) :
  contourne les contrôles tenant par conception
  (`middleware/tenant-middleware.ts`, `middleware/subscription-feature-middleware.ts`) —
  compte à protéger en priorité absolue.
- **Client de portail** : locataire, propriétaire ou copropriétaire,
  authentifié mais cantonné à ses propres objets via
  `middleware/tenant-portal-access.ts`, `owner-portal-access.ts`,
  `coowner-portal-access.ts`.
- **Anonyme** : accès aux routes publiques volontaires uniquement
  (authentification, pages de simulateur de paiement, IPN de webhook —
  liste blanche explicite dans `__tests__/unit/routes-inventory.test.ts`).
- **Webhooks tiers** : notifications IPN PaySecureHub, webhook WhatsApp —
  non authentifiés par nature, traités comme entièrement non fiables (§6).

## 3. Authentification

JWT (`utils/jwt-utils.ts`), lu depuis un cookie `httpOnly` `accessToken`
en priorité, avec repli sur l'en-tête `Authorization: Bearer` pour les
clients API (`middleware/auth-middleware.ts`). Aucun jeton n'est stocké en
`localStorage` côté client. Les refresh tokens sont conservés hashés
(SHA-256) en base, pas en clair. Ce sont des valeurs aléatoires opaques de
32 octets générées par `generateRefreshToken` : aucun secret ne les signe, il
n'existe pas de `REFRESH_TOKEN_SECRET`, seul `JWT_SECRET` est requis au
démarrage. Le secret JWT est validé au démarrage par
`src/config/env.ts` : longueur minimale de 32 caractères et rejet explicite
des valeurs d'exemple connues (`PLACEHOLDER_SECRETS`) — le process ne
démarre pas sinon.

`revokeTenantSessions` (`middleware/session-invalidation.ts`) révoque en
masse les refresh tokens actifs d'une agence, utilisé à la suspension d'un
tenant.

**Durée du jeton d'accès.** `JWT_EXPIRES_IN` (`config/env.ts`) exige une unité
(`15m`, `900s`, `1800000ms` : un `900` nu est refusé, `jsonwebtoken` le lirait
comme 900 millisecondes), ne peut pas dépasser 30 minutes (`MAX_JWT_LIFETIME_MS`)
et vaut `15m` par défaut ; le process ne démarre pas sinon. Le jeton d'accès
n'est pas révocable avant son expiration, mais `requireTenantAccess` relit en
base `globalRole` et `isActive` d'un compte qui se réclame SUPER_ADMIN
(`middleware/tenant-middleware.ts`). Le cookie `refreshToken` est posé sur le
chemin `/api/auth` (`utils/auth-cookies.ts`) : le navigateur ne l'envoie plus
qu'aux routes d'authentification.

**Rotation du jeton de rafraîchissement.** `refreshAccessToken`
(`services/auth-service.ts`) révoque le jeton présenté et crée son successeur
dans une même transaction, avec le même horodatage (`revokedAt` de l'ancien,
`createdAt` du nouveau) ; la rotation est atomique (`updateMany` sur
`revoked: false`). Un jeton déjà révoqué, présenté moins de 15 s après sa
révocation (`REFRESH_REUSE_GRACE_MS`, deux onglets ou double envoi), reçoit un
accessToken seul (`refreshToken: null`, cookie de la requête gagnante
intact), à condition que le compte soit actif et vérifié et qu'un successeur non
révoqué ait été créé à ±1 s de la révocation (`ROTATION_SUCCESSOR_SKEW_MS`) :
un jeton révoqué par déconnexion, réinitialisation ou révocation de sessions
n'a pas de successeur et reçoit 401, même si une session s'ouvre juste après.
Au-delà des 15 s, toute réutilisation révoque toutes les sessions du compte et
trace `AUTH_TOKEN_REUSE_DETECTED`.

**Verrou de connexion.** `services/login-throttle-service.ts` complète le
limiteur par IP. Verrou dur par paire (e-mail, IP) à partir de 10 échecs dans la
fenêtre de 15 minutes (durée `15 s × 2^(n − 10)`, plafonnée à 15 minutes) ;
l'IP de la paire est normalisée comme à l'inscription (IPv6 regroupée par /64).
Verrou global par e-mail, toutes IP confondues : à chaque tranche de 50 échecs,
un verrou qui escalade d'un engagement à l'autre (15 s, 30 s, 60 s…, 5 minutes
au plus), sans prolongation pendant le verrou. Une paire (e-mail, IP) qui a
réussi une connexion depuis moins de 30 jours échappe au verrou global (pas à
celui de sa paire) : le titulaire n'est pas enfermé par une attaque répartie.
La paire est voulue : un tiers qui martèle un compte depuis sa propre connexion
ne verrouille que sa paire. Une tentative pendant un verrou n'est comptée nulle
part, et sa réponse est identique à un échec ordinaire (le motif interne
`LOGIN_LOCKED` n'est jamais renvoyé). Un succès remet la paire et le compteur
global à zéro ; une réinitialisation de mot de passe efface tout l'état de
l'e-mail. Les clés sont des HMAC de l'e-mail et de l'IP, jamais en clair.
**L'état est en mémoire, par processus** : perdu au redémarrage, non partagé
entre instances (voir §13).

**Limiteurs de la connexion.** `loginRateLimiter` (5 échecs par 15 minutes)
ne compte pas les refus pendant un verrou : ceux-ci ont leur propre seau,
`loginLockedRefusalRateLimiter` (30 par 15 minutes), sinon le titulaire qui
retape le bon mot de passe pendant un verrou bloquerait sa propre IP. Les
limiteurs de connexion, de mot de passe oublié et de réinitialisation
regroupent l'IPv6 par /56 (`authBruteForceIpKey`) ; les autres limiteurs, par
/64 (`clientIpKey`, §9).

**CSRF.** `middleware/csrf-origin-middleware.ts`, monté globalement après CORS
et `globalApiRateLimiter`, avant tout routeur, refuse (403, code
`CSRF_REJECTED`) toute requête POST/PUT/PATCH/DELETE qui porte le cookie
`accessToken` — avec ou sans en-tête `Authorization`, puisque l'authentification
lit le cookie en premier — quand le navigateur indique qu'elle ne vient pas de
l'interface : `Sec-Fetch-Site: cross-site`, ou, pour `same-site` ou sans
`Sec-Fetch-Site`, une origine (`Origin`, à défaut celle du `Referer`) différente
de `FRONTEND_URL`. Un client sans `Origin`, `Referer` ni `Sec-Fetch-Site`
(scripts, tests) et un client sans cookie (`Authorization: Bearer` seul) ne sont
pas visés. Sont exclus : les webhooks signés (WhatsApp Cloud, Twilio/WaSender,
LiveKit, prestataire de signature, IPN PaySecureHub), les routes publiques à
jeton (`/api/public/signatures`, `secure-links`, `external-access`,
`assemblees`), la newsletter publique (`/api/newsletter`, jamais les routes
connectées sous `/api/tenants/:tenantId/newsletter`), le simulateur de paiement
et les routes d'authentification sans session (`login`, `register`,
`forgot-password`, `reset-password`, `resend-verification`, `refresh`).
Connexion et inscription restent protégées contre le **CSRF de connexion**,
cookie présent ou non : `Sec-Fetch-Site: cross-site`, ou une `Origin` différente
de `FRONTEND_URL` hors `same-origin`/`none`, sont refusés. Le chemin est
normalisé par une boucle linéaire, et une écriture portant le cookie sur un
chemin de plus de 2048 caractères est refusée sans autre calcul (l'ancienne
expression régulière était quadratique : déni de service sans authentification,
relevé par le contre-audit du 2026-11-10).

**Journaux et jetons.** `requestLogger` (`middleware/logging-middleware.ts`) et
le garde CSRF passent l'URL par `utils/sensitive-path.ts` : la valeur du
paramètre `token` (vérification d'e-mail, newsletter, tous chemins), de
`hub.verify_token` et `hub.challenge` (webhook Meta) et le jeton de chemin des
signatures publiques sont remplacés par `[masqué]` avant écriture. Côté nginx,
les journaux d'accès (nginx embarqué `infra/nginx/spa.conf` et vhosts
`infra/nginx/*.immotopia.cloud.conf`) masquent de la même façon l'URI et le
`Referer` pour tout paramètre dont le nom finit par `token` (lettres, `_` et `.` :
`hub.verify_token` compris), avec des limites (§13) : au-delà de trois tels
paramètres dans une même URL, les suivants restent en clair, et le journal
d'erreurs (`error_log`) n'est pas masqué.

## 4. Isolation multi-tenant et IDOR

Trois lignes de défense, dans l'ordre où une requête les traverse :

1. **Contexte posé à l'entrée** : `requireTenantAccess`
   (`middleware/tenant-middleware.ts`) résout et pose `req.tenantContext`
   à partir de la session, jamais d'un paramètre fourni par le client sans
   vérification.
2. **Vérification d'appartenance avant écriture** : `assertBelongsToTenant`
   (`utils/tenant-ownership.ts`) pour un identifiant reçu dans le corps
   d'une requête (`siteId`, `contactId`, utilisateur assigné…) ;
   `getPropertyForTenant` (`utils/property-tenant-guard.ts`) et
   `enforcePropertyTenantIsolation`
   (`middleware/tenant-isolation-middleware.ts`) pour les biens et leurs
   enfants, qui ne portent pas `tenantId` en base. Une référence vers une
   autre agence lève `NotFoundError` — la même erreur qu'un objet
   inexistant, pour ne jamais confirmer l'existence d'une ressource
   étrangère.
3. **Filet de sécurité au niveau Prisma** : `utils/prisma-tenant-guard-extension.ts`,
   activée par `TENANT_GUARD_MODE` (`off` / `warn` par défaut / `enforce`).
   Dérive du schéma (`Prisma.dmmf`) la liste des modèles porteurs de
   `tenantId`/`tenant_id` et vérifie, pour chaque requête exécutée dans un
   contexte tenant, que le `where` nomme le tenant et qu'aucune ligne
   renvoyée n'appartient à une autre agence. En mode `warn`, journalise
   sans bloquer ; en `enforce`, lève une erreur générique 500 côté client
   (le détail reste dans les logs). Des modèles enfants sans champ
   `tenantId` propre existent (`SyndicateLot`, `ChargeCall`,
   `GeneralMeeting`, lignes d'écriture comptable…) : cette extension ne
   peut pas les couvrir directement, il faut vérifier le parent d'abord.

Le contrôle des biens passe par `enforcePropertyTenantIsolation` +
`getPropertyForTenant` (l'ancien `property-ownership-middleware.ts`, monté
nulle part et qui répondait 403 ou 404 selon l'existence du bien, a été
supprimé). Les enfants d'un immeuble (`containerChildren`) ne sont lus et comptés
que s'ils appartiennent à l'agence ou relèvent d'un mandat actif de celle-ci
(`childAccessWhere` dans la liste des biens, `services/property-service.ts` ;
même filtre, avec un `select` restreint, dans les copropriétés,
`lib/syndics/queries.ts`) : un lot d'une autre
agence ne fausse plus les compteurs et ne trahit plus son existence.

**Filet en sortie** : `middleware/response-sanitizer-middleware.ts`
retire récursivement `passwordHash`/`password_hash`/`tokenHash`/`token_hash`
de tout corps JSON avant l'envoi, y compris si un `include: { user: true }`
s'était glissé quelque part. C'est un filet, pas une autorisation à
utiliser `include` — la règle reste : toujours un `select` explicite sur
`User`.

**Garde-fous automatisés** : `__tests__/unit/routes-inventory.test.ts`
(toute route doit porter une garde tenant/portail/plateforme, sauf liste
blanche explicite) et `__tests__/unit/schema-tenant-coverage.test.ts`
(tout modèle Prisma doit être classé cloisonné/enfant/global). L'étanchéité
de bout en bout se vérifie avec `npm run test:isolation -w @immotopia/api`
(script du paquet API, absent de la racine), qui utilise une base dédiée
(`DATABASE_URL_TEST`).

### Journal d'audit

Deux niveaux (agence, plateforme) dans une seule table, décrits dans
[ADR-006](../architecture/adr/ADR-006-audit-deux-niveaux.md). Ce qui protège
le journal lui-même :

- l'agence ne lit que ses lignes `visibility = TENANT`, par un lecteur unique
  (`audit-read-service.ts`) qui pose `tenantId` lui-même ; le personnel de la
  plateforme y apparaît sans identité, IP ni navigateur ;
- un déclencheur refuse `UPDATE` et `DELETE` (la purge de rétention passe par
  `audit_logs_purge`, 180 jours minimum, partitions scellées seulement) ;
- des scellés quotidiens chaînés (racines de Merkle) détectent une ligne
  modifiée, supprimée ou une chaîne réécrite : `GET /api/admin/audit/integrity`,
  job quotidien, alerte `AUDIT_INTEGRITY_FAILED` ;
- **limite** : les scellés sont dans la même base ; un compte qui peut tout
  réécrire peut recalculer la chaîne. Ancrer la tête de chaîne hors de la base
  ([RUNBOOK](../workflows/RUNBOOK.md), « Journal d'audit »).

**Droits d'administration dans l'agence.** Attribuer ou retirer le rôle
`TENANT_ADMIN`, ou agir sur le compte d'un administrateur, est réservé à un
administrateur ACTIF de la même agence (appartenance ACTIVE, compte actif) ou à
un SUPER_ADMIN (`services/tenant-admin-guard.ts`, `actorMayTouchAdmin`) : un
gestionnaire (`USERS_EDIT`, `USERS_CREATE`) ne peut pas se promouvoir, et un
administrateur désactivé ne peut pas se réactiver. Agir sur un compte
SUPER_ADMIN est réservé à un SUPER_ADMIN (`assertActorMayTouchSuperAdmin`). Ces
gardes sont appliquées par `services/membership-service.ts` (rôles,
désactivation, réactivation, réinitialisation de mot de passe, révocation des
sessions) et par `services/invitation-service.ts` (invitation avec le rôle
administrateur, ou d'un membre déjà administrateur). Les changements qui
peuvent retirer un administrateur (rôles, désactivation) rejouent la règle
« au moins un administrateur actif » sous un verrou consultatif par agence
(`pg_advisory_xact_lock`).

**Profils d'utilisateurs créés par l'agence (spec 052).** Une agence compose ses
propres rôles (`roles.tenant_id` renseigné, clé générée `TENANT_CUSTOM_<hex>`) en
plus des profils standards (`tenant_id` NULL). Le modèle `Role` est exempté de la
garde Prisma (`EXEMPT_MODELS` de `utils/prisma-tenant-guard-extension.ts`) : le
périmètre d'agence est posé à la main par `lib/rbac/tenant-roles.ts`, et ces règles
ne se contournent pas.

- **Tout identifiant de rôle reçu d'une requête** (corps, chemin, invitation,
  réattribution à l'acceptation) passe par
  `findAssignableRolesOrThrow(roleIds, tenantId)` ou, pour une lecture, par un
  filtre `tenantRoleScopeWhere(tenantId)`.
  Jamais un `findMany({ where: { id: { in } } })` direct sur `Role` : il
  attribuerait, ou révélerait, le profil d'une autre agence. Pour ajouter une
  condition à `tenantRoleScopeWhere`, la composer avec `AND`, ne pas étaler le
  filtre.
- **Même réponse qu'un profil inexistant.** Un profil d'une autre agence, réservé
  ou de scope plateforme lève la même `NotFoundError` (« Profil introuvable. »),
  jamais un 403 : l'existence d'un profil étranger n'est jamais confirmée.
- **Plafond des droits.** Un profil personnalisé ne porte que des permissions du
  profil standard `TENANT_ADMIN` (`getAssignablePermissionKeys`), moins les droits
  jamais attribuables (`NON_ASSIGNABLE_PERMISSION_KEYS` : `TENANT_ROLES_MANAGE`,
  `USERS_CREATE`, `USERS_EDIT`, `USERS_DISABLE`, `PATRIMOINE_PERSONAL_VIEW`,
  `PATRIMOINE_PERSONAL_EDIT`) et toute clé `PLATFORM_*` ; `USERS_VIEW` reste
  attribuable. La gestion des profils reste donc le privilège des administrateurs
  de l'agence : un profil ne peut pas se l'accorder. Le refus a lieu à la
  création et à la modification (400) **et à l'exécution** : le calcul des
  permissions ignore ces clés pour un profil personnalisé, même posées après coup
  en base. L'exclusion de `USERS_CREATE`, `USERS_EDIT` et `USERS_DISABLE` est
  l'hypothèse métier H7 du 12/12/2026, à valider : inviter, modifier et désactiver
  des collaborateurs restent aux profils standards Administrateur et Gestionnaire.
- **Nom d'un profil.** Les caractères invisibles et de direction sont refusés à la saisie
  (U+200B, U+200E/F, U+202A à U+202E, U+2066 à U+2069, U+FEFF, U+115F, U+1160, U+3164, U+FFA0,
  U+2800 ; seules les liaisons U+200C et U+200D de l'écriture arabe et persane sont admises), et les
  suites d'espaces sont ramenées à un seul espace. L'unicité se compare sur un squelette : sans
  casse, sans accents ni marques, sans caractères invisibles (« ADMİNİSTRATEUR » ou
  « Administrateur » suivi de U+034F est le même nom que « Administrateur » ; « Gérant » et
  « Gerant » aussi). Limite connue : les homoglyphes d'une autre écriture (« А » cyrillique,
  « ı » sans point) ne sont pas ramenés ; la pastille « Personnalisé » les distingue à l'écran.
- **Non-escalade à l'attribution.** Attribuer un profil PERSONNALISÉ exige d'être
  super-admin, administrateur ACTIF de l'agence, ou de détenir soi-même toutes les
  permissions du profil ; sinon `ForbiddenError`. Les profils standards gardent le
  comportement existant (garde administrateur ci-dessus) : la règle ne contrôle que
  les profils PERSONNALISÉS, et un gestionnaire standard (`USERS_EDIT`) peut donc
  toujours donner à un AUTRE collaborateur tout profil standard hors
  administrateur (écart assumé, comportement antérieur conservé).
- **Pas de prise de compte par réinitialisation du mot de passe.** Un
  collaborateur qui n'est ni super-admin ni administrateur actif de l'agence ne
  peut pas imposer un mot de passe à un membre dont les permissions effectives
  dans l'agence ne sont pas toutes incluses dans les siennes ; il peut seulement
  envoyer le lien de réinitialisation, qui part vers l'adresse du membre. Un
  administrateur reste protégé comme avant (garde ci-dessus) ; administrateur actif
  et super-admin sont inchangés.
- **Revalidation à l'acceptation d'une invitation.** Les `roleIds` de l'invitation
  sont revérifiés dans le périmètre de l'agence ; un profil supprimé entre-temps est
  ignoré.
- **Profils standards intouchables.** `GET /api/roles`, `GET /api/roles/:id` et
  `PATCH /api/roles/:id/permissions` ne portent que sur les profils standards ; un
  profil personnalisé y répond 404. Une clé `TENANT_CUSTOM_*` n'est acceptée par
  `PUT /api/roles/menu-access/:roleKey` qu'avec le `tenantId` de son agence.
- **Traces et droits en cache.** Chaque création, modification et suppression de
  profil écrit une ligne d'audit de l'agence ; une modification des permissions ou
  une suppression invalide le cache des droits de chaque porteur
  (`invalidatePermissionCache`). Ce cache vit dans la mémoire de chaque instance
  (5 minutes) : avec plusieurs instances d'API, un droit retiré peut mettre
  jusqu'à 5 minutes à s'appliquer sur les autres.
- **Limites connues.** Le canal WhatsApp du stock exige le profil standard Chef de
  chantier (`lib/stock-whatsapp/registrations/access.ts`) : un profil personnalisé
  ne l'ouvre pas. À l'acceptation d'une invitation par un nouveau compte, le compte
  est créé avant la transaction et subsiste sans appartenance si elle est refusée
  (comportement antérieur).

Détail : [specs/052-profils-utilisateurs/spec.md](../../specs/052-profils-utilisateurs/spec.md).

**Statut de l'appartenance.** `fetchPermissionsFromDB`
(`services/permission-service.ts`) ne renvoie aucune permission d'agence tant
que l'appartenance n'est pas ACTIVE (désactivée ou invitation en attente), même
si le compte garde ses lignes `user_roles` ou reste client de l'agence. Les
routes de gestion des membres et des invitations de l'agence
(`/:tenantId/users…`, `/:tenantId/invitations`, `routes/tenant-routes.ts`)
exigent en plus `requireTenantCollaborator`. Une invitation ne réactive jamais une appartenance
désactivée (refus 409 à l'invitation comme à l'acceptation : la réactivation
passe par la liste des membres) ; une invitation dont l'auteur n'est plus actif
dans l'agence n'est plus valable, et la désactivation d'un membre révoque ses
invitations en attente.

**Révocation des sessions.** Désactivation, réinitialisation du mot de passe par
l'agence et révocation explicite révoquent **toujours** les jetons de
rafraîchissement du membre, y compris pour un compte présent dans d'autres
agences (une déconnexion forcée est sans danger pour elles, et un compte qui se
fabriquerait une appartenance ailleurs n'y échappe plus). Exceptions : le
SUPER_ADMIN, dont les sessions sont de portée plateforme (révocation explicite
refusée depuis une agence, sautée ailleurs), et un administrateur visé par un
acteur qui n'est pas administrateur actif (désactivation et révocation
refusées ; à la réinitialisation, seul le lien est envoyé, sans écraser le mot
de passe ni révoquer les sessions). Imposer un mot de passe reste interdit pour un
compte partagé avec une autre agence ou la plateforme
(`isSharedOrPlatformAccount`) : seul un lien de réinitialisation est envoyé.
**Limite** : un gestionnaire (`USERS_EDIT`) peut encore imposer un mot de passe
à un collègue non administrateur dont le compte n'est pas partagé (§13). L'écriture des gabarits d'e-mail de notification exige
`TENANT_SETTINGS_EDIT` (`routes/email-notification-config-routes.ts`) : le
gabarit part tel quel aux clients de l'agence, et son HTML est assaini à
l'écriture (`utils/sanitize-html`) ; la lecture reste ouverte aux
collaborateurs. Un gestionnaire sans ce droit ne peut donc plus modifier ces
gabarits.

**Maintenance, « Mes demandes » (A2-01).** `MAINTENANCE_TENANT` est donnée à tous les rôles
d'agence, alors que seuls l'administrateur et le gestionnaire ont `MAINTENANCE_ADMIN` : le
périmètre « mes tickets » ne peut donc pas venir d'un paramètre du client. Le middleware
`middleware/maintenance-requester-scope-middleware.ts`, posé après `requireTenantAccess` et la
garde de permission, le résout côté serveur (`req.maintenanceRequester`). Avec
`MAINTENANCE_ADMIN`, comportement inchangé ; sans lui, l'appelant n'atteint que les tickets
qu'il a créés et ceux de sa fiche contact, qui est la fiche CRM de **cette** agence portant son
e-mail (insensible à la casse) si elle est unique (zéro ou plusieurs fiches : aucun contact,
option la plus restrictive). Le `tenantContactId` envoyé par le client est ignoré ; le ticket
d'autrui répond 404 pour toutes les opérations, téléchargement de pièce compris ; sans périmètre
résolu, l'écriture est refusée (403, par exemple « Votre fiche contact est introuvable :
impossible de commenter. »). Non vérifié ici : la liste, route par route, des handlers qui lisent
`req.maintenanceRequester` (bilan de chantier : tous les handlers « demandeur »).

## 5. Fichiers privés

`middleware/uploads-access-middleware.ts` s'exécute avant
`express.static` sur le mont `/uploads` et n'autorise qu'une liste blanche
exacte de chemins publics par nature (médias de bien, logos d'agence,
images WhatsApp) ; tout le reste répond 404, avec ou sans session — même
réponse qu'un fichier inexistant, pour ne rien laisser deviner. Chaque
document privé (bail, preuve de paiement, pièce jointe de maintenance,
document syndic) sort par une route authentifiée qui vérifie le droit de
l'appelant sur l'objet précis, jamais par le mont statique.

**Type réel des fichiers déposés.** Le type déclaré par le client (`mimetype`,
nom du fichier) n'est jamais cru seul : `assertUploadMatchesDeclaredType`
(`utils/file-signature.ts`) lit les octets d'en-tête (PDF, DOC, DOCX, PNG, JPEG,
WebP, MP4/MOV, WebM, TIFF, DWG), refuse un contenu qui ne correspond pas au type
déclaré ou qui n'est pas dans la liste de types autorisés de la route, et
**dérive l'extension du fichier enregistré du type détecté**, pas du nom envoyé.
Un type déclaré différent du type réel n'est accepté que si c'est celui d'un
autre type autorisé de la même famille (image ou vidéo : un PNG nommé `.jpg`).
Il est appelé notamment pour les médias et documents de bien, les pièces jointes
de maintenance, le logo d'agence, les pièces de syndic, les images de diffusion
WhatsApp, l'image de configuration WhatsApp et les justificatifs de facturation
plateforme, ainsi que les pièces déposées d'un bail et le préavis du portail
locataire (section 12 sexies). Les modèles DOCX sont bornés avant d'être confiés à PizZip
(`utils/docx-limits.ts`, appelé par `services/document-template-service.ts`,
`services/docx-renderer.ts` et `lib/pdf-convert/sanitize-docx.ts`) : 2000
entrées au plus, 20 Mo décompressés au total, 20 Mo par entrée binaire et 5 Mo
par partie XML (`.xml`, `.rels`, celles que lisent les expressions régulières
et docxtemplater) pour un modèle importé ou rendu — 20 Mo par partie XML pour
un document rendu par l'application avant sa conversion PDF (`sanitizeDocx`,
dont les expressions sont linéaires : un relevé de milliers de lignes dépasse
5 Mo) ; répertoire central relu strictement, nom de chaque
entrée identique dans l'en-tête local et le répertoire central (PizZip lit le
premier), chaque entrée réellement décompressée avec un plafond de sortie (une
taille annoncée mensongère n'alloue donc rien). Les expressions régulières qui
parcourent ces XML (balises, `Relationship`, `instrText`) sont linéaires : une
forme quadratique laissait un DOCX de quelques kilo-octets figer l'API
(contre-audit du 2026-11-10).

**Service de `/uploads`.** En plus de la liste blanche de chemins, le garde
n'accepte que les extensions `jpg, jpeg, png, webp, gif, mp4, webm, mov` : un
`.html`, `.svg`, `.js` ou `.xml` déjà présent sous un dossier public répond 404
au lieu de s'exécuter dans l'origine de l'application. Les réponses statiques
portent `X-Content-Type-Options: nosniff` et une `Content-Security-Policy`
restrictive avec `sandbox` (`applyUploadsResponseHeaders`). Un pourcentage mal
formé dans l'URL répond 404, de même qu'un chemin décodé contenant `\` ou `:`
(sous Windows, `\` est un séparateur pour `express.static` et `:` ouvre un flux
NTFS). L'inventaire des anciens fichiers de bien concernés se fait avec
`npm run ops:list-suspect-uploads` sur un poste, et sur un serveur avec
`node dist/scripts/list-suspect-property-uploads.js` dans le conteneur `api`
(lecture seule ; voir le [RUNBOOK](../workflows/RUNBOOK.md)).

Les téléversements en mémoire sont bornés par multer en taille, en nombre de
fichiers et en champs (portail locataire : 10 fichiers, 10 champs, 100 Ko par
champ). Le dépôt d'une pièce de copropriété vérifie que la copropriété
appartient à l'agence avant toute écriture sur le disque.

Une réponse de portail ne porte jamais de chemin disque ni d'identifiant
de stockage `/uploads/...` d'un fichier privé : les services de portail
utilisent un `select` explicite avec, le cas échéant, un `downloadPath`
relatif à l'API (`lib/files/portal-files.ts`). Garde-fou automatisé :
`__tests__/api/portal-no-disk-paths.test.ts`. Ce point a fait l'objet d'un
correctif récent (commit `fix(portails): aucune réponse de portail ne
porte de chemin disque`), après qu'un `select` implicite avait exposé le
chemin absolu de plusieurs types de documents.

`PropertyDocument.tenantId` peut être `null` sur d'anciennes lignes
(héritage) ; certaines requêtes appliquent donc le motif
`OR: [{ tenantId }, { tenantId: null }]` pour continuer à trouver ces
documents historiques. Ce motif n'est sûr que si `propertyId` a déjà été
vérifié comme appartenant au tenant courant avant la requête (par exemple
via une lecture de `Property` scopée par `tenantId`) : une ligne
`tenantId: null` n'est alors accessible que si elle est rattachée à un bien
déjà confirmé dans l'agence. Sans cette vérification préalable, ce serait
une fuite inter-agence. Suivent ce motif `lib/properties/document-files.ts`
et `lib/patrimoine/owner-portal-view.ts`.

## 6. Webhooks de paiement

Les notifications IPN de PaySecureHub
(`controllers/payment-gateway-public-controller.ts`) sont montées **avant**
les routeurs authentifiés (`app.ts`) et ne sont, par construction, jamais
crues sur parole : le contenu de la requête entrante ne sert qu'à
retrouver la référence du paiement, puis à déclencher une réconciliation
serveur-à-serveur (`reconcileCheckoutPublic`, `reconcilePlatformCheckoutPublic`)
qui redemande le statut réel à l'agrégateur avec la clé de l'agence. Le
handler répond toujours `200`, y compris pour un code inconnu, afin de ne
rien révéler à un tiers qui fabriquerait une fausse notification. Un
`webhookRateLimiter` dédié (120 requêtes/minute,
`middleware/rate-limit-middleware.ts`) s'applique sur ces routes ainsi que
sur le webhook WhatsApp.

**Aucune vérification de signature cryptographique ni de filtrage par
adresse IP source de l'IPN n'est en place** — ce point est documenté comme
non traité dans `docs/integrations/paysecurehub.md` lui-même (§ « Non
couvert », point 3), pas seulement observé ici. Le modèle de réconciliation
serveur-à-serveur limite l'impact d'une IPN forgée (elle ne peut que
déclencher une vérification, jamais imposer un statut), mais n'empêche pas
un tiers de provoquer des appels superflus vers l'agrégateur.

Le **lien de paiement d'une échéance** (spec 039) ne change rien à ce modèle : il crée les
checkouts, l'IPN et la réconciliation les confirment. L'URL de retour du fournisseur pointe sur la
page publique `/payer/statut?paiement=<code>`, qui interroge la route de statut
(`POST /api/public/secure-links/installment-payment/status`) ; cette route réconcilie
serveur à serveur et ne croit jamais l'URL de retour. La création concurrente de checkouts pour une
même échéance est sérialisée par un verrou consultatif PostgreSQL, qui relit le reste dû sous le verrou (voir « 12 bis »). La route de statut a son propre limiteur (90 par minute et par IP) et réserve la réconciliation par une écriture atomique de `lastCheckedAt`.

## 7. Assainissement des entrées

- Validation Zod en entrée de la quasi-totalité des routes récentes
  (`.parse()`/`.strict()` — voir
  [CODING_STANDARDS.md](CODING_STANDARDS.md) §2.6) ; Zod élimine par
  construction les clés non déclarées d'un corps de requête (pas de mass
  assignment).
- `middleware/validation-middleware.ts` sanitize en plus les chaînes du
  corps (`sanitizeString` : retire `<`, `>`, le protocole `javascript:`,
  les attributs `on*=`) pour les routes qui passent par `validate(schema)`
  (`auth-routes.ts`, `crm-routes.ts`). **Conséquence pour la connexion** :
  `validate(loginSchema)` nettoie aussi le champ `password` (et l'e-mail) avant
  la comparaison. Un mot de passe contenant `<`, `>`, `javascript:` ou un motif
  `onxxx=`, ou commençant ou finissant par une espace, ne se compare donc jamais
  tel quel : haché tel que saisi puis comparé sous sa forme nettoyée, le compte
  ne pourrait plus se connecter. Le seed du premier SUPER_ADMIN
  (`prisma/seeds/create-platform-super-admin.ts`, validation dans
  `utils/bootstrap-admin-input.ts`) refuse ces mots de passe, en plus de 12
  caractères minimum, 72 octets au plus (limite de bcrypt) et des règles de
  robustesse de la plateforme, et valide l'e-mail comme la connexion. Sa fonction
  `sanitizeLikeLogin` **reproduit** `sanitizeString` : toute modification de
  celle-ci doit être répercutée, et `__tests__/unit/bootstrap-admin-input.test.ts`
  exécute le vrai middleware de connexion pour échouer si les deux divergent.
- Aucune injection SQL : les rares `$queryRaw` du code sont en template
  tagué (paramétrage automatique par Prisma), jamais en concaténation de
  chaîne.
- Le HTML de newsletter est assaini côté serveur avec DOMPurify
  (`services/newsletter-campaign.service.ts`) avant stockage et envoi.
- Côté web, aucun contenu utilisateur ne passe par
  `dangerouslySetInnerHTML` ; le seul rendu de HTML utilisateur (aperçu de
  newsletter) est isolé dans une `<iframe sandbox>`
  (`pages/newsletter/NewsletterCampaignsPage.tsx`).
- `uploadsAccessGuard` rejette explicitement les tentatives de traversée
  de chemin (`..`, octet nul) avant toute résolution de fichier.

### Modèles de documents : XML brut refusé

Le moteur de modèles (docxtemplater 3.71, `services/docx-renderer.ts`) rend une balise
`{{@VARIABLE}}` en **XML brut, sans échappement** : un modèle importé par une agence pouvait
donc injecter du XML dans le document généré. `renderDocxBuffer` refuse désormais tout modèle
qui en contient (détection `hasRawXmlTag`, nœud `rawxml` des modèles compilés), à la
génération. Les 12 modèles livrés n'en contiennent pas ; un modèle d'agence déjà importé qui en
contiendrait devient inutilisable. Le script en lecture seule
`npm run ops:list-rawxml-templates -w @immotopia/api` (serveur :
`node dist/scripts/list-rawxml-document-templates.js`) les inventorie sans rien afficher du
contenu (identifiant d'agence, identifiant et nom du modèle ; les modèles introuvables, corrompus ou à balise mal placée sont rangés à part, « illisibles ») : à lancer au déploiement
([DEPLOIEMENT.md](../workflows/DEPLOIEMENT.md)). Le `templateId` de la régénération d'un
document est validé en UUID par un schéma strict (un objet de filtre Prisma n'est plus accepté).

### Groupe WhatsApp de la plateforme

La destination (`WHATSAPP_GROUP_BROADCAST_TO`) et le lien d'invitation
(`WHATSAPP_GROUP_INVITE_LINK`) du groupe sont **globaux à la plateforme** : partagés, ils
mélangeraient les contacts de plusieurs agences. Depuis l'audit du 2026-11-30 (A5-01, décision
H2), l'unique point d'entrée est `services/whatsapp-group-access.ts` :

- seules les agences listées dans `WHATSAPP_GROUP_ALLOWED_TENANT_IDS` (identifiants séparés par
  des virgules, `config/env.ts`) peuvent s'en servir ; **liste vide, fonction coupée pour
  toutes** ;
- pour une agence hors liste : pas d'invitation automatique à la création d'un contact, pas de
  diffusion à la publication d'un bien (sauts silencieux, journalisés sans donnée personnelle), et
  403 (`ForbiddenError`) sur l'envoi manuel et l'invitation en masse ;
- **aucun lien par défaut** : le lien codé en dur est supprimé, sans `WHATSAPP_GROUP_INVITE_LINK`
  aucune invitation ne part ; les huit variables `WHATSAPP_GROUP_*` passent par `config/env.ts`
  (optionnelles) ;
- l'identifiant du groupe n'est plus renvoyé dans les réponses ni écrit dans les journaux.

Le lien d'invitation qui était codé en dur reste lisible dans l'historique git du dépôt
public : le régénérer dans WhatsApp (§13).

### Newsletter

- **Désinscription effective.** Pour les listes issues des contacts, propriétaires ou locataires
  (sans abonné dédié), la désinscription par jeton retire réellement le consentement
  (`consentEmail` du contact CRM, `newsletterConsent` du client) par l'e-mail du destinataire,
  **dans son agence**, dans une transaction ; elle ne répond succès que si un consentement a été
  retiré ou l'était déjà (`services/newsletter-subscriber.service.ts`).
- **Réponse neutre à l'inscription.** `POST /api/newsletter/subscribe` répond la même chose que
  l'adresse soit active, en attente ou inconnue (« Si cette adresse est valide, un e-mail de
  confirmation vous a été envoyé. »), sans attendre l'envoi de l'e-mail. Un oracle de temps
  résiduel subsiste (un e-mail ne part que pour une adresse nouvelle), inhérent au double
  opt-in (§13).
- **Envoi d'une campagne.** Bascule atomique du statut vers `SENDING` : un second envoi
  simultané reçoit 409, et le job planifié ignore ce conflit.
- **Import CSV.** Un fichier, 5 000 lignes au plus, 100 erreurs détaillées et un total.

### Dépôt de garantie : ajustement

Un mouvement `ADJUSTMENT` modifie le montant détenu sans paiement ni écriture comptable. Règle
H1 (audit du 2026-11-30, `services/rental-deposit-service.ts`) : réservé à un administrateur
ACTIF de l'agence ou au super-admin (`actorMayTouchAdmin`, 403 sinon), note d'au moins
10 caractères (400 sinon), et plafonné : après ajustement, le montant détenu ne dépasse pas le
montant prévu au bail, contrôlé sous verrou de ligne. Le formulaire web impose la note. Le
scénario « ajustement de 1 000 000 puis remboursement » sur un dépôt à zéro échoue donc.

## 8. Secrets et configuration

Toute variable d'environnement passe par `src/config/env.ts` (schéma Zod,
validé une fois au démarrage, échec rapide si un secret est absent, trop
court ou reprend une valeur d'exemple). `env.example` ne doit contenir que
des valeurs vides ou factices — jamais une valeur réelle, jamais lue par
un agent ou un outil dans ce dépôt.

**`VITE_*` est public par construction** : toute variable ainsi préfixée
est intégrée en clair dans le bundle JavaScript livré au navigateur
(`apps/web/src/config/api.ts`). N'y placer aucun secret.

**Un fichier de secrets par environnement.** Le staging
(`app.immotopia.cloud`) et la production (`clients.immotopia.cloud`) tournent
sur le même serveur, chacun dans sa pile, avec son fichier hors dépôt
(`/home/deployer/immotopia-saas.env`, `/home/deployer/immotopia-prod.env`,
mode 600) et ses propres `JWT_SECRET`, mot de passe Postgres,
`PAYMENT_SECRETS_KEY` (la clé qui chiffre les clés de paiement des agences ; à
sauvegarder hors serveur, sa perte les rend illisibles) et `DIRECT_DEBIT_IBAN_KEY`
(clé **dédiée** aux IBAN des mandats de prélèvement, voir ci-dessous).
`deploy.sh prod` refuse un `JWT_SECRET`, un mot de passe Postgres, une
`PAYMENT_SECRETS_KEY` ou une `DIRECT_DEBIT_IBAN_KEY` identique à celui du staging (comparaison d'empreintes, rien n'est affiché), et refuse de
déployer si le fichier du staging est illisible (l'unicité ne serait pas
prouvée). Il refuse aussi `PAYMENT_GATEWAY_SIMULATOR=1` et `YOUSIGN_ALLOW_SANDBOX=1`
(base sandbox de Yousign, réservée au staging), **quelle que soit leur
écriture** (`export … = "1"` compris), un fichier où une clé critique est
définie plusieurs fois (Compose applique la dernière occurrence : les contrôles
lisent la même, et un doublon ajouté en fin de fichier ne les contourne pas), un
mot de passe Postgres de moins de 24 caractères ou contenant `REMPLACER`, et un
`JWT_SECRET` contenant `REMPLACER`. Les clés d'intégration (e-mail, SMTP, Twilio,
WaSender, Google, Anthropic, OpenRouter, PaySecureHub) identiques à celles du
staging donnent un avertissement, de même qu'une clé renseignée dans le fichier
du staging : celui-ci ne porte aucun identifiant de la production (messagerie,
SMS, WhatsApp, IA, compte de paiement), un essai n'y doit jamais joindre de
vraies personnes. Les scripts purgent les variables héritées du shell
(`STACK_NAME`, `WEB_PORT`, `POSTGRES_PASSWORD`…) : un réglage oublié dans une
session ne peut pas viser la mauvaise pile ; `IMMOTOPIA_ALLOW_OVERRIDE=1`, réservé
aux essais locaux, est refusé pour la production par `deploy.sh` et
`bootstrap.sh`. Décision :
[ADR-005](../architecture/adr/ADR-005-environnements-staging-production.md) ;
procédure : [DEPLOIEMENT.md](../workflows/DEPLOIEMENT.md).

**IBAN des mandats de prélèvement.** Chiffrés en AES-256-GCM avec
`DIRECT_DEBIT_IBAN_KEY`, une clé dédiée (jamais `PAYMENT_SECRETS_KEY` : l'API
refuse de démarrer si elles sont égales, et `deploy.sh` aussi, ainsi qu'une clé
de production présente dans le trousseau du staging). Chaque valeur
(`ddk1:<id de clé>:…`) porte l'identifiant de sa clé, lié au chiffré par les
données associées. Rotation : l'ancienne clé passe dans
`DIRECT_DEBIT_IBAN_PREVIOUS_KEYS` (déchiffrement seul), puis
`reencrypt-direct-debit-ibans.js` rechiffre tout vers la nouvelle ; l'ancienne
n'est retirée qu'après un passage à 0 et une sauvegarde vérifiée. Les valeurs
de l'ancien format `pg1` restent lisibles (repli sur `PAYMENT_SECRETS_KEY`).
Aucun message, journal ou sortie du script ne contient IBAN, chiffré ou clé.

Limite connue : les données associées ne lient le chiffré qu'à l'identifiant de
clé, pas au mandat. Copier la valeur chiffrée d'une ligne vers une autre suppose
un accès en écriture à la base, hors du modèle de menace actuel. Si ce risque
était retenu, un format `ddk2` (données associées incluant l'agence et le mandat)
serait possible.

Où l'IBAN complet sort en clair : le PDF d'autorisation d'un mandat (P1) et le
fichier de remise (P2, `POST …/direct-debit/remittances/:id/export`), tous deux
réservés à `RENTAL_DIRECT_DEBIT_MANAGE`, générés à la demande, jamais stockés,
servis en `Cache-Control: no-store`, et audités dans la base avant l'envoi (un
échec d'audit bloque l'envoi). Le fichier de remise ne garde qu'une empreinte
HMAC-SHA-256 (clé dérivée de `DIRECT_DEBIT_IBAN_KEY`) : un SHA-256 nu d'un
fichier à une seule ligne permettrait de retrouver l'IBAN par force brute. Les
routes `direct-debit` sont marquées sensibles pour la passerelle de l'assistant
IA, qui ne peut ni les lire ni les appeler. Le chemin `prelevements` (copropriété,
P4) l'est aussi, et les permissions `SYNDIC_DIRECT_DEBIT_MANAGE` (copropriété) et
`RENTAL_DIRECT_DEBIT_MANAGE` donnent seules accès à l'IBAN complet.

**Retours de la banque (P3).** Le fichier de retour importé
(`POST …/direct-debit/returns/preview` et `/apply`, et leurs équivalents de
copropriété) est borné avant lecture : 2 Mo et 5 000 lignes au plus, sinon refus.
Il est lu en mémoire par un parseur maison, **jamais stocké** : l'import ne garde
que son nom assaini, des compteurs et une empreinte HMAC-SHA-256 (même clé
dérivée que le fichier de remise). Les erreurs de lecture ne reprennent aucune
valeur du fichier. Chaque constat est audité sans IBAN. L'avis de prénotification
et l'avis de rejet ne gardent du destinataire que l'adresse **masquée**
(`a•••@ex•••.ci`) et sa provenance (compte portail ou fiche contact) ; aucune
réponse d'API ni aucun journal ne contient l'adresse complète. En copropriété, le
rejet d'un paiement déjà réglé est refusé, ce qui évite une contre-passation que
la comptabilité ne sait pas faire.

**Signature électronique d'un mandat de prélèvement.** Le mandat porte l'IBAN
complet, que le débiteur remet à sa banque : le PDF à signer le contient donc.
Six règles (SIG-S1 à SIG-S6, contrat dans
[data-model.md](../../specs/042-prelevement-bancaire/data-model.md) §10.2) :

- _SIG-S1._ Le lien d'invitation ne révèle rien sans le code à usage unique :
  ni le PDF, ni l'IBAN, même masqué. Le code est demandé avant toute consultation ;
  il remet un jeton de consultation de 15 minutes (en-tête
  `X-Signature-View-Token`), seul son SHA-256 est stocké.
- _SIG-S2._ Pas de signature sans code : la signature « sur place » est refusée
  pour ces types.
- _SIG-S3._ Hors du PDF, l'IBAN complet n'apparaît nulle part : titre de la
  demande, e-mails, SMS, WhatsApp, réponses, journaux, audit, preuve ; au plus
  son masque.
- _SIG-S4._ L'empreinte des données du document est un HMAC-SHA-256 à clé dérivée
  de `DIRECT_DEBIT_IBAN_KEY`, jamais un hachage nu d'un contenu qui porte l'IBAN.
- _SIG-S5._ Les PDF source, signé et de preuve ne se lisent qu'avec la permission
  `_MANAGE` du périmètre ; chaque lecture, côté agence comme côté signataire, est
  auditée dans la base avant l'envoi du fichier.
- _SIG-S6._ Avec Yousign, ImmoTopia garde la porte : demande créée sans envoi par
  Yousign (`delivery_mode: 'none'`), invitation et code par ImmoTopia, lien de
  signature Yousign remis seulement après vérification du code (lu en direct,
  jamais stocké ni journalisé), et code Yousign en plus au moment de signer.
  **Risque accepté** : le PDF à IBAN complet est transmis à Yousign, sous-traitant,
  quand ce fournisseur est configuré. Avec le fournisseur interne, rien ne sort
  d'ImmoTopia.

Complément (audit de la branche) :

- **Rétention.** `source.pdf` (IBAN complet) est supprimé à l'annulation de la
  demande. `signed.pdf` est **conservé** tant que le mandat existe : il tient lieu
  de scan signé (preuve de l'autorisation). Il ne se lit que par la route
  authentifiée du mandat ou de la demande, avec `_MANAGE`, et chaque lecture est
  auditée avant l'envoi. Le remplacement par un scan papier remet le lien du
  mandat à zéro mais ne supprime pas ce fichier.
- **Jeton de consultation.** Invalidé à la signature, au refus et à l'annulation ;
  exigé aussi pour refuser. Le lien de signature Yousign n'est accepté que si son
  hôte est celui de l'API configurée ou un sous-domaine de `yousign.app`.
- **Rotation de `DIRECT_DEBIT_IBAN_KEY`.** L'empreinte du document (SIG-S4) est
  recalculée avec la clé courante : une rotation rend les demandes de signature
  ouvertes non valides (annulées au scellement ou à la lecture). Les renvoyer après
  une rotation (voir DEPLOIEMENT.md).
- **Destinataire différent.** Si l'agence envoie l'invitation à une adresse autre
  que celle du débiteur, l'envoi n'est pas bloqué mais l'audit
  (`SIGNATURE_REQUEST_SENT`) porte `signerOverride` et l'adresse masquée.

**Déployer la production.** `deploy.sh prod` prouve l'état git au lieu de le
supposer : git utilisable, version identifiable, arbre propre, `origin/main`
présent et `HEAD` dedans, sinon échec ; `HEAD` et l'arbre sont revérifiés juste
avant la construction des images et juste avant les migrations. Un verrou
(`flock`, `/tmp/immotopia-deploy.lock`) n'autorise qu'un `deploy.sh` à la fois.
Dès que la base est initialisée, un `db-*.sql.gz` de moins de 24 heures doit
exister dans `BACKUP_DIR` avant toute migration (aucune exigence au tout premier
déploiement) ; le contrôle ne porte que sur l'existence d'un fichier récent, pas
sur sa validité (voir §13).

**Clés de déploiement de la CI.** Le déploiement continu
([ADR-008](../architecture/adr/ADR-008-deploiement-continu.md)) se connecte au
serveur avec deux clés ed25519 distinctes, une par environnement, stockées comme
**secrets d'environnement GitHub** (`DEPLOY_SSH_KEY`, `DEPLOY_SSH_KNOWN_HOSTS` dans
`staging` et `production`), jamais comme secrets de dépôt. Côté serveur, chaque clé
est limitée dans `authorized_keys` par `command="…/ci-deploy.sh <env>",restrict` :
ni shell, ni terminal, ni redirection ; elle ne lance que ce script, qui n'accepte
que `deploy <env> <sha>` pour son propre environnement et un commit d'`origin/main` ;
pour la production, le commit doit déjà avoir été déployé avec succès sur le staging
et ne peut pas être un retour arrière. Écrire sur `main` valant exécution de code sur
le serveur partagé, `main` doit être protégée (PR relue, status checks requis, pas de
contournement, CODEOWNERS sur `.github/`, `infra/` et les Dockerfile : prérequis de
la mise en service). `workflow_dispatch` exécute le fichier de la branche choisie ;
la barrière est la règle « Deployment branches : main » des environnements.
Rotation : regénérer la paire, remplacer la ligne `authorized_keys` et le secret
d'environnement, supprimer l'ancienne clé privée ; retirer la ligne coupe l'accès
immédiatement. Le dépôt étant public, les journaux des workflows le sont aussi : le
serveur ne renvoie qu'un canal public dédié (messages de `ci-deploy.sh` et titres
d'étapes de `deploy.sh` ; le journal complet reste dans `~/ci-deploy-logs/`, mode 600), et aucune entrée n'est interpolée dans un script
`run:`. Procédure : [DEPLOIEMENT.md](../workflows/DEPLOIEMENT.md), « Déploiement
continu (GitHub Actions) ».

**Premier compte SUPER_ADMIN.** `infra/scripts/bootstrap.sh` recueille toutes les
saisies (e-mail deux fois, nom, confirmation, mot de passe deux fois sans écho)
**avant** la première écriture : sans terminal ou en cas d'abandon, rien n'est
écrit. Le mot de passe est transmis par un tube à l'entrée standard du seed, ni en
argument, ni dans l'environnement, ni sur disque, ni affiché. Le seed ne fait que
créer : un e-mail déjà présent est refusé, sans promotion ni changement de mot de
passe (règles de validation : §7).

**Seeds de développement.** L'image `migrate` embarque tout
`packages/api/prisma/seeds/`. Les seeds à comptes ou mots de passe connus, ou à
suppressions, refusent `NODE_ENV=production` **et toute `DATABASE_URL` dont
l'hôte n'est pas local** (`localhost`, `127.0.0.1`, `::1`,
`host.docker.internal`, socket Unix ; une URL illisible est refusée) — donc
aussi sur le serveur, où l'hôte de la base est `<pile>-postgres` (`make-env.sh`) — (code
de sortie 1, sans variable de contournement) par la garde
`prisma/seeds/assert-not-production.ts`, appelée avant tout accès à la base :
`create-super-admin.ts`, `seed-quick-login-users.ts`, `seed-comprehensive-data.ts`,
`seed-crm-data.ts`, `seed-tenant-members.ts`, `seed-users.ts`, les
`seed-demo-*.ts`, `syndic-demo-seed.ts`, `fix-amadou-kone.ts`,
`assign-tenant-admin.ts` et `assign-rbac-roles.ts`. `seed-pack-test-tenants.ts` a
sa propre garde, adaptée au staging (drapeau `ALLOW_PACK_TEST_TENANTS=1`, refus
de l'origine de la production), et `scripts/fix-demo-login-account.cjs` refuse
aussi `NODE_ENV=production`. `syndic-demo-fund-movements.ts` n'a pas de garde :
ce sont des fonctions pures, sans accès à la base. Le bundle web hors staging
est, lui, refusé au build (`infra/compose/Dockerfile.web`) s'il contient l'un
des quatre motifs du garde : deux mots de passe de démonstration historiques,
le mot de passe commun des comptes de pack et le domaine
`packs.immotopia.test`. Ce garde ne reprend pas les huit mots de passe de la
liste de refus de `utils/bootstrap-admin-input.ts` : un nouveau compte de
démonstration doit y être ajouté à la main.

**Comptes de démonstration.** Le menu « Choisir un compte de test » du web
(`apps/web/src/dev/dev-accounts.ts`, affiché en développement et quand
`VITE_SHOW_DEMO_ACCOUNTS=true`, donc sur le staging) ne liste plus aucun compte
de la plateforme (`PLATFORM_SUPER_ADMIN`) ; un test le garantit. Il liste encore
les comptes d'agence de démonstration, dont trois adresses Gmail d'apparence
réelle et les agences de pack à mot de passe commun (voir §13). Le seed du premier
SUPER_ADMIN (`utils/bootstrap-admin-input.ts`) refuse, **en production**, les
e-mails et mots de passe de démonstration connus (comparaison insensible à la
casse).

**Runtime et dépendances.** Node 22 est le runtime du projet (`.nvmrc`,
`engines`, images `node:22-alpine` de `packages/api/Dockerfile` et
`infra/compose/Dockerfile.web`, CI). Le lockfile a reçu des montées de
correctifs lors de l'audit du 2026-11-09 ; ce qui reste vulnérable relève de
montées majeures non faites (voir §13 et
[AUDIT_SECURITE_2026-11-09.md](AUDIT_SECURITE_2026-11-09.md)). Un fichier
`.github/dependabot.yml` ouvre des PR hebdomadaires de mise à jour, et
`.github/CODEOWNERS` désigne le propriétaire de `.github/`, `infra/`, des
Dockerfile, de `docs/governance/` et des gardes d'isolation (la revue exigée
dépend d'un réglage GitHub de la branche `main`).

## 9. Réseau

CORS à origine unique : `middleware/cors-middleware.ts` n'autorise que
`FRONTEND_URL`, avec les cookies (`Access-Control-Allow-Credentials`)
seulement pour cette origine ; une requête sans en-tête `Origin` (client
API direct) reçoit un CORS ouvert sans identifiants. Helmet est actif
(`app.ts`). Rate limiting par route sensible (inscription, connexion, mot
de passe oublié/réinitialisé, renvoi de vérification, acceptation
d'invitation, rafraîchissement de session — `middleware/rate-limit-middleware.ts`)
plus un plancher global (`globalApiRateLimiter`) et le limiteur webhook
dédié (§6). Les limiteurs par IP s'appuient sur `clientIpKey` : l'adresse IPv6
est regroupée par /64 (une machine peut disposer de tout un préfixe), l'IPv4
mappée ramenée à son IPv4, comme au garde des inscriptions. La connexion, le mot
de passe oublié et la réinitialisation regroupent l'IPv6 par /56
(`authBruteForceIpKey`, §3). `globalApiRateLimiter` est monté avant le garde
CSRF. Le contrôle CSRF par origine est décrit en §3.

Les deux environnements sont cloisonnés : chaque pile a sa base, ses volumes et
son réseau Docker, ses ports ne sont publiés que sur `127.0.0.1` (le nginx de
l'hôte est la seule porte d'entrée, un vhost et un certificat par
sous-domaine), le service `api` ne publie aucun port (il n'est joignable que par
le réseau interne de la pile, à travers le nginx de l'image web) —
`infra/scripts/check-infra.sh` vérifie ces deux points sur le rendu Compose —, et
les cookies d'authentification sont posés sans attribut `domain`
(`utils/auth-cookies.ts`) : une session ouverte sur un sous-domaine n'existe pas
sur l'autre. Le CORS n'autorise que le `FRONTEND_URL` de la pile.

**En-têtes HTTP du nginx embarqué** (`infra/nginx/spa.conf`, les deux piles) :
`X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN` et
`Referrer-Policy: strict-origin-when-cross-origin`, plus, depuis l'audit du
2026-11-09, `Permissions-Policy` (caméra et micro réservés à l'application ;
géolocalisation, paiement navigateur et USB coupés) et une
`Content-Security-Policy-Report-Only` qui **n'observe que** : aucune ressource
n'est bloquée et aucun `report-uri` n'est configuré (§13).
`Strict-Transport-Security` n'est pas posé par ce fichier (servi en HTTP clair
derrière le nginx de l'hôte) : il se pose à la main dans le bloc TLS (443) de
chaque vhost de l'hôte (consigne en commentaire dans
`infra/nginx/*.immotopia.cloud.conf`). Dans nginx, un `add_header`
défini dans un `location` annule l'héritage de ceux du niveau supérieur : les
cinq lignes (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`,
`Content-Security-Policy-Report-Only`, `Permissions-Policy`) sont répétées dans
chaque `location` qui en définit un, et tout nouveau `location` avec
`add_header` doit faire de même ; `infra/scripts/check-infra.sh` le vérifie pour
le niveau `server` et chaque `location` de `spa.conf` qui porte un `add_header`
(pas les `location` sans `add_header`, qui héritent). Pour `/api/`, `/uploads/`
et `/health`, nginx masque (`proxy_hide_header`) ceux que Helmet pose déjà, pour
n'émettre qu'un jeu. **Éprouvé en local** (image web réelle, faux upstream imitant
Helmet, 2026-09-29, avant l'ajout de la CSP Report-Only et de
`Permissions-Policy`) : `nginx -t` valide, les trois premiers en-têtes sur le
SPA, les assets et les icônes, un seul jeu sur l'API ; `nginx -t` a été rejoué
avec succès le 2026-11-10 sur `spa.conf` et les deux vhosts (image
`nginx:1.27-alpine`). **À confirmer** derrière le nginx de l'hôte, en
HTTPS : la commande de vérification est dans
[DEPLOIEMENT.md](../workflows/DEPLOIEMENT.md).

Le conteneur jetable de `infra/scripts/restore-check.sh` contient une copie
complète de la base et tourne en authentification `trust` : il est lancé sans
aucun réseau (`--network none`, injoignable de l'hôte comme des autres
conteneurs) et supprimé avec son volume anonyme (`docker rm -f -v`), suppression
vérifiée avant d'être annoncée (avertissement avec la commande à lancer sinon).
Éprouvé en local le 2026-09-29 (restauration réussie, conteneur et volume
supprimés, nombre de volumes Docker inchangé) ; à refaire sur le serveur.

## 10. Protection des données personnelles

- Les mots de passe sont hashés (bcrypt).
- `forgot-password` ne révèle jamais si un compte existe pour l'e-mail
  fourni.
- Les jetons de réinitialisation et de vérification sont à usage unique et
  expirent.
- `response-sanitizer-middleware.ts` (§4) empêche qu'un champ sensible
  (`passwordHash`, `tokenHash`) fuite dans une réponse JSON, quelle que
  soit la cause.
- Les catalogues de traduction et les gabarits de document ne portent
  aucune donnée personnelle : ce sont des textes d'interface.

## 11. Conduite à tenir en cas de faille

Aucune procédure formelle d'astreinte ou de notification n'est
documentée dans le dépôt à la date de rédaction (voir « Points ouverts »).
En l'absence de procédure dédiée, appliquer par défaut :

1. Isoler : révoquer les sessions concernées
   (`revokeTenantSessions`, `middleware/session-invalidation.ts`) et, si
   un secret est compromis, le faire tourner (nouveau `JWT_SECRET` invalide
   tous les jetons existants au redémarrage).
2. Qualifier l'ampleur : une agence, plusieurs, ou une donnée plateforme —
   distinguer une fuite intra-tenant (bug applicatif) d'une fuite
   inter-tenant (IDOR, faille de l'extension Prisma).
3. Corriger la cause avant de rouvrir l'accès, avec un test de
   non-régression dans `__tests__/unit` ou `__tests__/api` qui aurait
   détecté la faille (modèle : `__tests__/api/portal-no-disk-paths.test.ts`).
4. Consigner l'incident et sa correction dans le changelog de sécurité du
   projet (à défaut d'outil dédié, un commit `fix(sécurité): ...` explicite
   et daté).

## 12. Assistant IA (ImmoCopilot)

Assistant conversationnel intégré à la coquille d'agence
(`lib/ai/*`, `routes/ai-routes.ts`, `controllers/ai-controller.ts`). Décision et
alternatives : [ADR-004](../architecture/adr/ADR-004-assistant-ia-immocopilot.md).
Plan de réalisation : [PLAN_IMMOCOPILOT.md](../architecture/PLAN_IMMOCOPILOT.md).

**Désactivé par défaut.** `AI_PROVIDER=disabled` : `GET /ai/status` répond
`enabled: false`, le bouton est masqué, `POST /ai/chat` et
`POST /ai/actions/execute` (comme `/reject`) répondent 503 `AI_DISABLED`. Le faux fournisseur
(`fake`) n'est accepté que si la variable **brute** `NODE_ENV` vaut
explicitement `development` ou `test` (`config/env.ts`) : `NODE_ENV` absent,
`production` ou `staging` le refuse au démarrage (un déploiement qui oublie
`NODE_ENV` ne peut pas l'activer) ; quand il est actif, un avertissement est
écrit au démarrage. `anthropic` exige `ANTHROPIC_API_KEY`, `openrouter` exige
`OPENROUTER_API_KEY` et un identifiant de modèle OpenRouter (`AI_MODEL`), sans
valeur par défaut pour les clés.

**Réglage par le super-admin ; clés en environnement.** Fournisseur, modèle,
effort et repli se choisissent dans l'administration de la plateforme
(`/api/platform/ai-settings`, table `platform_ai_settings`, prioritaire sur
`AI_*` qui servent de défauts). Routes gardées par `requirePermission('PLATFORM_TENANTS_*')`
et `requireSuperAdmin` (rôle relu en base). Les clés API (`OPENROUTER_API_KEY`,
`ANTHROPIC_API_KEY`) ne sont **jamais** stockées en base ni renvoyées : la
réponse n'indique que leur présence. Chaque modification est auditée
(`AI_SETTINGS_UPDATED`, sans secret). La règle « `fake` interdit en production »
vaut aussi à l'exécution, et un fournisseur sans clé désactive l'assistant
plutôt que de planter.

**Transfert de données personnelles : décision juridique.** Avec
`AI_PROVIDER=anthropic` ou `openrouter` (qui relaie en plus vers le fournisseur du
modèle choisi, second sous-traitant à couvrir), le texte saisi et les résultats d'outils quittent
l'infrastructure pour le fournisseur du modèle. Ces résultats contiennent des
données personnelles (nom du locataire principal, montant et période d'une
quittance) et des données commerciales (références, adresses, prix). Activer
l'assistant en production est une **décision juridique et contractuelle**
(accord de traitement, information des agences, base légale), à prendre avant
de poser la clé ; ce n'est pas un réglage technique.

**Minimisation des données envoyées au fournisseur.**

- Chaque outil renvoie une **projection** explicite (`select`, jamais l'objet
  du service) : jamais d'e-mail, de téléphone, de chemin de fichier
  (`file_path`), de `mm_phone`, de notes ni de propriétaire. Les biens publics
  d'autres agences, que `listProperties` inclut, sont écartés.
- Sorties plafonnées : 10 éléments et 8 Ko par résultat d'outil (`call_read`, la passerelle
  générique, a son propre plafond de 12 000 caractères : voir plus bas).
- Le jeton de proposition n'est jamais renvoyé au modèle : il ne sort que par
  l'événement d'interface `action_proposal`.
- Le contexte d'écran (page courante) est vérifié côté serveur (entité de
  l'agence, permission de l'outil correspondant) et réduit à une référence
  assainie : jamais le titre ni un texte libre. Un chemin d'une autre agence est
  ignoré.
- **Les conversations sont conservées en base.** Questions, réponses, artefacts
  (versions), fichiers importés (octets compris, `AssistantAttachment.bytes`),
  avis et analyses enregistrées sont persistés (`lib/ai/conversations.ts`,
  modèles `Assistant*` du schéma). Chaque ligne est isolée par agence et par
  utilisateur (`tenantId`, `ownerId` dans toutes les requêtes ; une
  conversation d'un autre utilisateur répond 404). **Aucune purge
  automatique** : seul l'utilisateur supprime une conversation
  (`deleteConversation`, avec ses tours, pièces et versions en cascade), et la
  suppression de l'agence ou du compte emporte ses lignes. Le super-admin lit,
  dans les réglages de la plateforme, les avis donnés aux réponses, toutes
  agences confondues : commentaire (1 000 caractères au plus) et extrait de la
  réponse évaluée (300 caractères au plus) avec le nom de l'agence
  (`controllers/platform-ai-settings-controller.ts`,
  `listAssistantFeedbackHandler`). Ne pas écrire dans l'assistant de donnée que
  l'agence ne veut pas voir conservée. La purge automatique est un **point
  ouvert** : décision du 2026-11-30 (H4) de ne pas en mettre en place (§13).
  Les journaux d'audit, eux, ne contiennent ni le texte des messages ni celui
  des réponses. Rien n'est conservé dans le navigateur.
- Les journaux de `generateDocument` et du contrôleur de génération n'écrivent
  plus de numéro de téléphone ni de `filePath` en clair : des booléens
  (`hasX`) disent seulement si la valeur existe.

**Jamais d'écriture depuis le chat.** L'orchestrateur (`lib/ai/orchestrator.ts`)
n'importe ni le générateur de documents ni l'exécuteur : les outils du registre
sont en lecture, ou préparent une proposition qui n'écrit rien
(`propose_rental_document`, `plan_write`). Cet outil ne signe une proposition que pour un
`leaseId` **vu** dans la même requête : identifiant renvoyé par un résultat
d'outil (`search_leases`, `list_lease_documents`) ou issu du contexte d'écran
vérifié. Sinon il répond `NOT_POSSIBLE` (raison `lease_not_seen`) : un contenu
injecté ne peut pas faire proposer un document pour un bail que l'utilisateur
n'a pas vu. Un outil demandé par le modèle hors du registre
autorisé de l'utilisateur est refusé, non exécuté et audité (`AI_TOOL_DENIED`).
Les résultats d'outils et le contexte d'écran sont déclarés **données, pas
instructions** dans l'invite système, première ligne de défense contre
l'injection ; les gardes serveur (aucun outil d'écriture, jeton, confirmation
humaine, permission par outil) sont la vraie protection.

**Artefacts** (`show_artifact`, événement SSE `artifact`). Données d'affichage
seulement (tableau, Markdown, graphique) : l'outil ne lit ni n'écrit rien, il
re-présente des résultats déjà passés par des outils soumis à leurs permissions.
Schéma Zod strict : `id` généré par le serveur, jamais par le modèle ; HTML et
liens `javascript:` refusés ; limites (500 lignes, 20 colonnes, 20 000 caractères
de Markdown, 200 points, 6 séries) ; au-delà de 500 lignes, troncature avec
`truncated: true`. Le web rend le Markdown par un composant sûr
(`SafeMarkdown`), jamais par `dangerouslySetInnerHTML`.

**Passerelle générique en lecture** (`list_capabilities`, `call_read`,
`lib/ai/gateway/*`, plan V2 étape 3). L'assistant consulte tout ce que l'interface
permet de consulter sans un outil par route.

- **Catalogue généré, sans DELETE.** `catalog.generated.json` est produit par
  `npm run ai:catalog` depuis la pile Express réelle : routes d'agence seulement
  (`requireTenantAccess`, préfixe `/api/tenants/:tenantId`). Exclus par construction :
  `/auth`, `/admin`, `/platform`, `/portal`, l'assistant lui-même, les routes publiques
  et les webhooks, **toute route `DELETE`** et toute écriture destructrice déguisée en
  POST (chemin finissant par `/delete`, `/remove`, `/destroy`, `/purge`). Un test échoue
  si le fichier est périmé, si une telle route y figure ou si une route d'agence n'a pas
  d'entrée. Le catalogue est un INDEX : il n'accorde aucun droit.
- **Loopback sous l'identité de l'utilisateur.** `call_read` n'accepte qu'un id GET du
  catalogue, non sensible, et rejoue la requête vers l'API elle-même
  (`127.0.0.1` et `PORT` de `config/env.ts`, jamais une URL ou un hôte fournis par le
  modèle) avec le **même jeton** que la requête de chat (cookie `accessToken` ou
  `Authorization: Bearer`) : pas de compte de service. Toute la chaîne réelle s'applique
  (authentification, accès à l'agence, permission de la route, abonnement, garde Prisma,
  limiteurs ; `X-Forwarded-For` reprend l'IP de l'appelant pour que limiteurs et audit
  voient l'utilisateur) : c'est elle qui fait autorité. Le jeton n'est porté que par une
  fonction du contexte d'outil (`loopbackHeaders`) : jamais journalisé, jamais renvoyé au
  modèle, jamais dans l'audit. `:tenantId` est imposé depuis le contexte ; les autres
  paramètres de chemin sont un UUID ou un jeton simple (`^[A-Za-z0-9_-]{1,64}$`),
  encodés ; la requête est limitée à 20 clés de valeurs primitives. L'URL de base ne se
  change que par `setLoopbackBaseUrlForTests`, refusé hors `NODE_ENV=test`.
  **Refus de la route réelle** : un 401 ou 403 du loopback (`call_read`, et la lecture de l'état « avant »
  de `plan_write`) est un refus de l'assistant, pas un résultat ordinaire : l'outil lève `ForbiddenError` (message
  fixe, sans détail ni jeton du serveur), l'orchestrateur émet `tool_status: forbidden`, écrit `AI_TOOL_DENIED`
  (`reason: PERMISSION`) et renvoie au modèle un `tool_result` d'erreur ; le chat continue. 404, 5xx et délai
  gardent leur traitement (résultat `ok: false` ou plan refusé).
- **Données sensibles.** Les chemins évoquant un secret (secret, token, credential,
  password, api-key, webhook, jwt, invitation, session de connexion, passerelle de
  paiement, lien sécurisé…) sont marqués `sensitive` : absents de `list_capabilities`,
  refusés par `call_read` (même refus qu'un id inconnu). En plus, toute clé de la
  réponse dont le nom évoque `password`, `secret`, `token`, `apiKey`, `authorization`,
  `hash`, `credential`, `cookie` est remplacée par `[masqué]` à toute profondeur, ainsi
  qu'un JWT ou un `Bearer …` égaré dans une valeur ; `iban` et `rib` restent visibles
  (données métier). C'est un filet : les `select` explicites des services restent la règle.
- **Chemins français de paiement et d'export** (audit du 2026-11-30, A5-02). La liste des
  segments sensibles étant en anglais, les routes françaises de paiement restaient
  proposables à l'assistant en écriture (la confirmation humaine était alors la seule
  barrière). `SENSITIVE_SEGMENT_PAIRS` et `SENSITIVE_EXACT_SEGMENTS`
  (`lib/ai/gateway/path-rules.ts`) interdisent désormais, en lecture comme en écriture :
  `paiement-en-ligne/configuration` (identifiant marchand et clé API du compte de paiement
  d'une copropriété ; couvre `configuration/test`), `paiement-en-ligne/reversements`,
  `paiement-en-ligne/solde` (interroge le prestataire avec la clé de la copropriété),
  `paiements-declares/reglages`, `receiving-accounts` (comptes de réception, agence et
  copropriété, comme `numeros-reception`) et `contacts-search/export` (export CSV de
  contacts en masse : minimisation des données personnelles envoyées au fournisseur).
  `treasury/accounts` **reste accessible** : décision technique du 2026-11-30, parce que
  la référence bancaire qu'il porte n'alimente aucun paiement sortant de l'application.
  Le catalogue (824 entrées) a été régénéré ; des tests dédiés
  (`__tests__/unit/ai.path-rules-*.test.ts`) vérifient ces chemins. Une nouvelle route de
  paiement qui ne reprend aucun de ces mots reste à marquer à la main dans `path-rules.ts`.
- **Plafonds.** Délai 10 s, abandon avec la connexion du chat, redirections non suivies,
  JSON seulement (sinon « contenu non textuel, non affiché »), 2 Mio lus au plus
  (au-delà : 413 renvoyé au modèle, qui doit filtrer ou paginer). Avant retour au
  modèle : tableaux de plus de 50 éléments, chaînes de plus de 500 caractères,
  objets de plus de 100 clés et profondeur au-delà de 6 tronqués ; total d'environ
  12 000 caractères (paliers de plus en plus stricts, `truncated: true`). Erreur HTTP :
  `{ ok: false, status, message }`, sans pile. Le contenu renvoyé est une donnée, jamais
  une instruction (invite système, règle 2 et règle de la passerelle).
- **Permission des outils.** `PROPERTIES_VIEW`, comme `show_artifact` : la plus faible des
  permissions de lecture (socle CORE). Elle n'ouvre rien par elle-même, la route appelée
  vérifie la sienne ; limite connue : un rôle sans `PROPERTIES_VIEW` ne reçoit pas la
  passerelle. `list_capabilities` filtre selon les permissions que le catalogue connaît
  (gardes `requirePermission` et variantes) et laisse passer le reste.
- **Lecture seule.** `call_read` n'appelle que des routes GET ; les écritures du catalogue
  (POST, PUT, PATCH) ne passent que par `plan_write` puis la confirmation humaine (bloc
  « Écritures génériques » plus bas). Limites : le catalogue ne porte ni schéma de requête ni
  schéma de corps ; une route GET à effet de bord éventuel reste exécutée sous les droits de
  l'utilisateur.

**Jeton de proposition** (`lib/ai/proposal-token.ts`).

- Forme `v1.<claims>.<signature>` : HMAC-SHA256, clé dérivée par HKDF de
  `JWT_SECRET` (faire tourner `JWT_SECRET` invalide les propositions en cours),
  comparaison par `timingSafeEqual`.
- Liée à l'utilisateur (`sub`), à l'agence (`tid`), à l'action et aux arguments
  résolus **par le serveur** (`leaseId`, `paymentId`, `installmentId`, ou
  bail et dates du relevé) : le client ne peut rien modifier.
- Durée `AI_PROPOSAL_TTL_SECONDS` (300 s par défaut, 60 à 900) ; `AI_WRITE_PLAN_TTL_SECONDS`
  (900 s par défaut, 300 à 3600) pour un plan d'écriture. Deux actions portées par le même jeton
  et la même clé : `GENERATE_RENTAL_DOCUMENT` et `EXECUTE_CAPABILITY` ; chaque vérificateur
  refuse le jeton de l'autre (`BAD_CLAIMS`). Taille maximale 16 384 caractères (un plan porte le
  corps de la requête, 8 Ko, en base64url).
- **Usage unique, atomique** : table mémoire (double clic simultané dans le
  processus, sans aller-retour base), puis ligne `AuditLog`
  `AI_PROPOSAL_REDEEMED`. Son `findFirst` puis `create` s'exécutent dans une
  transaction qui détient un verrou consultatif PostgreSQL propre au jeton
  (`pg_advisory_xact_lock(hashtext('ai-proposal:<agence>:<jti>'))`,
  `lib/ai/advisory-lock.ts`) : deux instances d'API, ou un redémarrage entre
  deux requêtes, ne peuvent pas toutes deux voir « absent » puis écrire. Le
  verrou est relâché au commit ou au rollback, jamais orphelin ; aucune
  contrainte d'unicité ni migration. Un rejeu répond 409 `PROPOSAL_ALREADY_USED`.
- Signature, utilisateur ou agence incorrects : le même code
  `PROPOSAL_INVALID` (400) côté client ; l'audit distingue le motif.

**Confirmation d'une quittance** (`POST /ai/actions/execute`, `lib/ai/actions/execute-rental-document.ts`).
Porte de génération de documents (la confirmation d'un plan d'écriture a la sienne, plus bas).
Les permissions `RENTAL_DOCUMENTS_GENERATE` et `RENTAL_DOCUMENTS_VIEW` ne sont plus des gardes de
route (elles dépendent de l'action du jeton) : le contrôleur les vérifie pour cette action, comme le
module « location » de l'abonnement en mode `enforce`. Ordre : signature, expiration,
utilisateur et agence, `RENTAL_DOCUMENTS_GENERATE` **et**
`RENTAL_DOCUMENTS_VIEW` (permissions relues : la carte de résultat renvoie vers
le téléchargement, qui exige VIEW), usage unique, **revalidation de
l'appartenance de chaque identifiant** (bail, paiement, échéance, cohérence
`payment.lease_id`), idempotence, puis `generateDocument`. L'idempotence des
quittances est une section critique **par paiement** (`withExclusiveSection`,
clé `ai-receipt:<agence>:<paiement>`) : file d'attente locale au processus,
puis verrou consultatif PostgreSQL tenu par une transaction gardienne (attente
de connexion 10 s, durée maximale 120 s). Deux jetons distincts pour le même
paiement, même sur deux instances, se suivent : le second voit la quittance
FINAL du premier et la renvoie (`alreadyExisted`). Toute erreur non typée
devient « La génération du document a échoué. » (détail journalisé, jamais
renvoyé).

**Écritures génériques** (`plan_write`, `lib/ai/tools/plan-write.ts`,
`lib/ai/actions/execute-capability.ts`, plan V2 étape 4). L'assistant peut proposer toute écriture
d'agence du catalogue (POST, PUT, PATCH) ; il n'écrit jamais : seule la route de confirmation humaine écrit.

- **Aucune suppression, jamais.** Le catalogue n'a ni `DELETE` ni suffixe destructeur
  (`/delete`, `/remove`, `/destroy`, `/purge`). La règle est revérifiée trois fois : à l'émission
  (`findWritableEntry`), à la lecture des claims du jeton (l'id doit être `POST|PUT|PATCH /api/tenants/:tenantId…`,
  donc un jeton `DELETE` forgé, même signé avec la vraie clé, est refusé comme invalide) et à l'exécution
  (catalogue relu, `isDestructive`, `loopbackWrite` n'accepte que POST, PUT, PATCH).
- **Le plan, pas le récit du modèle.** `title` et `steps` (≤ 120 et ≤ 240 caractères, 1 à 8 étapes, texte
  brut, ni HTML ni caractère de contrôle) sont du texte non fiable du modèle. Ce que l'humain
  approuve est CALCULÉ PAR LE SERVEUR : enregistrement visé (lu par un GET loopback), avant/après champ
  par champ (corps aplati en notation pointée, champs inchangés omis), avertissements, sensibilité. Le
  modèle ne peut fournir aucun de ces champs (schéma strict). Si l'état actuel est illisible (403, 404,
  autre erreur, délai), le plan est refusé : l'utilisateur ne pourrait pas écrire.
  Une action sur une ressource (`/x/:id/verbe`) lit la ressource parente pour nommer la cible. Le plan
  rappelle toujours que « le serveur peut modifier d'autres champs » (dates, statuts, montants calculés).
- **Corps borné.** Objet JSON de 8 Ko au plus (sérialisé), 4 niveaux d'imbrication, clés `__proto__`,
  `constructor`, `prototype` refusées (validé sur la valeur d'origine : Zod écarterait `__proto__` en
  silence). Paramètres de chemin et de requête comme `call_read`. `:tenantId` est imposé par le serveur.
- **Ce que l'humain voit de la requête (audit étape 4).** Tout ce qui part à la route est montré, calculé
  par le serveur depuis la requête signée, jamais par le modèle :
  `pathParams` (`{ name, value }[]`, identifiants bruts hors `tenantId`), `query` (`{ key, value }[]`, valeur
  `[masqué]` si la clé évoque un secret) et `stateReadAt` (ISO, instant de la lecture de l'état « avant »,
  pour juger de sa fraîcheur). Une `query` non vide ajoute l'avertissement « Paramètres envoyés à la route : … »
  ET force `requiresTypedConfirmation` (elle ne figure pas dans les changements). `query`, `pathParams` et
  `stateReadAt` sont dans `displayHash`. `requiresTypedConfirmation` reste la SEULE source pour la saisie du mot
  côté interface ; l'exécuteur le recalcule (chemin, corps, query) et le plan signé le complète (voir
  `requireConfirmation` plus bas).
- **Parent visé par une création imbriquée.** `POST /syndics/:syndicId/charges/batch`, ou une action
  (`/x/:id/verbe`) : le serveur lit par GET loopback la ressource qui porte le dernier paramètre de chemin
  (`lastParamAncestorPath`, ou `parentResourcePath` pour une action) et renseigne `target` (libellé lisible).
  Parent illisible (403, 404, autre erreur, délai) : plan refusé, comme pour une mise à jour. Sans route de lecture
  connue pour ce parent (3 routes du catalogue sur 26 créations imbriquées) : plan REFUSÉ (`ValidationError`,
  « Impossible de vérifier la ressource parente visée… »), avant toute lecture, sans jeton ni événement `write_plan` ;
  un test du catalogue échoue si une nouvelle création imbriquée n'a pas de parent lisible et n'est pas déclarée.
- **Liste remplacée.** Le corps remplace un tableau en entier ; comparés par indice, les éléments retirés
  n'apparaîtraient pas. Si un tableau du corps est plus court que celui de l'état, le plan émet un changement de
  niveau liste (`before` « [N éléments] », `after` « [M éléments] »), l'avertissement « Liste remplacée : N éléments
  retirés » et exige le mot. Seul l'état lu à l'émission le sait : le drapeau est donc SIGNÉ
  (`args.requireConfirmation`, inclus dans `planHash` seulement s'il est vrai) et l'exécuteur l'applique ; le retirer
  d'un jeton re-signé rend l'empreinte incohérente.
- **Libellé et avertissement d'accès sur un utilisateur.** Pour `GET /users/:userId` (membership + `user`
  imbriqué), `readableLabel` descend dans `data`, `member`, `membership`, `user` (deux niveaux) : nom complet, sinon
  prénom + nom, sinon e-mail, jamais l'identifiant tant qu'un nom existe. Une écriture non-création dont la route
  contient `users/:param` ajoute, côté serveur, « Cette action modifie l'accès de <libellé>. » (sans doublon).
- **Champ protégé.** Un champ écrit dont le nom évoque un secret : valeur jamais affichée, avertissement
  « Champ protégé : valeur non affichée ».
- **Masquage.** Toute clé évoquant un secret (`password`, `secret`, `token`, `apiKey`, `hash`…) est
  affichée `[masqué]` avant ET après, jamais comparée ; un JWT ou un `Bearer` perdu dans une valeur
  aussi ; les valeurs de plus de 300 caractères sont tronquées à l'AFFICHAGE seulement (avertissement),
  la requête signée reste exacte. `resultPreview` à l'exécution est masqué et réduit comme `call_read`, et les clés `file_path`, `filePath` et `path`
  (chemins disque) en sont retirées à toute profondeur (`stripDiskPaths`).
  Le corps complet voyage dans le jeton, que seul le navigateur de l'utilisateur reçoit : c'est son
  propre contenu, mais ne jamais mettre de secret dans un plan.
- **Plan > 30 changements** : 30 affichés, `changesTruncated`, avertissement, et le mot de confirmation
  devient obligatoire (l'humain ne peut pas lire le reste).
- **Écritures sensibles** (plan en rouge, `sensitive`, `sensitiveReason`, mot `CONFIRMER` à saisir). Test par
  MOT de chemin (segment découpé sur `-`, `_`, majuscules ; singulier ou pluriel ; un paramètre n'est pas
  un mot), liste dans `SENSITIVE_WRITE_WORDS` (`gateway/path-rules.ts`) : paiement (pay, payment, payout,
  refund, transfer, paiement, remboursement, virement, deposit, movement, remise, upgrade, release), envois
  (send, email, mail, sms, whatsapp, notify, notification, remind, relance, campaign, newsletter, envoi,
  convocation, renvoyer, resend), signature (sign, signature), comptabilité (validate, approve, close, cloture,
  lock, verrouiller, invoice, facture, void, annulation, ajustement, billing, issue, ecriture), comptes et droits
  (role, permission, invite, activate, suspend, password, users, disable, enable, revoke), imports et masse (import,
  bulk, batch), changements d'état difficiles à annuler (`lifecycle` : resiliation, termination, terminate, cancel,
  dispose, archive, publish, complete). Suites de mots : `external-access`, `generer-appels`, `generer-manquantes`,
  `billing-runs` ; `status` seulement sur un bail (`/leases/:id/status`). **Sensibilité par le CORPS**
  (`bodySensitivity`) : sur une route `users`, `memberships` ou `collaborators`, une clé `roles`, `role`,
  `permissions`, `isActive`, `status`, `password` ou `email` (à toute profondeur) rend l'écriture sensible même si le
  chemin est banal. `assessWrite` combine chemin, corps et query, à l'identique à l'émission et à l'exécution. Un
  test porte la liste explicite de routes réelles du catalogue (`PATCH /users/:userId`, `…/disable`,
  `…/revoke-sessions`, `external-access`, `deposits/:id/movements`, `billing-runs`, `subscription/upgrade`,
  `…/envoi`, `…/convocation`, `…/verrouiller`, `…/events/termination`, `leases/:id/status`, `…/cancel`, `…/dispose`,
  `…/publish`) et vérifie qu'aucune écriture du catalogue contenant un mot de la liste n'y échappe. **Ce n'est pas
  une liste blanche** : une écriture non classée reste soumise à l'ACCORD SIMPLE (carte, changements calculés par le
  serveur, bouton d'approbation, sans mot à saisir) et la route réelle garde la permission ; un nom de route
  inattendu peut donc passer entre les mailles, d'où la liste large (faux positifs acceptés : un mot de plus à
  saisir). Les chemins évoquant un secret ou un jeton (`reset-password`, passerelle de paiement, liens sécurisés,
  invitations) restent **interdits**, pas seulement renforcés.
- **Jeton `EXECUTE_CAPABILITY`.** Claims `args = { capabilityId, pathParams, query, body, planHash }`,
  liés à `sub`, `tid`, `jti` à usage unique (table mémoire puis `AuditLog` sous verrou consultatif, comme
  les quittances), expiration `AI_WRITE_PLAN_TTL_SECONDS` = 900 s : il faut lire le plan, ses changements et
  saisir un mot (300 s suffisaient pour une carte de quittance, pas pour ceci ; plancher 300 s).
  `planHash` = SHA-256 de la forme canonique de la requête approuvée `{ capabilityId, pathParams, query,
body[, requireConfirmation] }` : les `changes` affichés sont une fonction déterministe de ce corps et de l'état lu, c'est donc
  bien la requête que l'accord autorise. Il est recalculable à partir des seuls arguments : toute
  incohérence (jeton forgé) est refusée avant l'écriture. L'empreinte de ce que l'humain a VU (`displayHash`,
  plan sans jeton) est journalisée à l'émission.
- **Exécution** (`POST /ai/actions/execute`, aiguillée par l'action du jeton lue sans confiance, chaque
  exécuteur revérifie tout). Ordre : signature, expiration, utilisateur, agence → `planHash` recalculé →
  catalogue revérifié (existe, POST/PUT/PATCH, ni destructif ni sensible-interdit) → permissions que le
  catalogue connaît (relues, jeton non consommé si refus) → mot de confirmation si exigé → usage unique →
  **appel loopback** (`127.0.0.1`, `PORT`, méthode, chemin résolu, requête, corps JSON, délai 30 s,
  redirections non suivies, jamais rejoué) avec les **en-têtes d'authentification de la requête de
  confirmation** : l'écriture s'exécute sous l'identité de l'utilisateur QUI CONFIRME et traverse toute la chaîne
  réelle (authentification, accès à l'agence, permission de la route, abonnement, validation du corps,
  garde Prisma, limiteurs, audit propre de la route, `X-Request-Id` repris). Aucun compte de service.
  Mot manquant ou erroné : `CONFIRMATION_REQUIRED` (400) AVANT la réclamation, le jeton n'est PAS consommé
  (l'utilisateur ressaisit dans le délai). Toute autre issue après la réclamation consomme le jeton ; une
  réponse de la route (200, 403, 422…) devient `CapabilityExecutedPayload { ok, status, message, resultPreview }`
  (HTTP 201 si la route a réussi, 200 sinon). Un délai de 30 s répond 504 : l'écriture a pu aboutir, elle n'est
  pas rejouée.
- **Audit.** `AI_PROPOSAL_ISSUED` (`entityType AI_PROPOSAL`) : capabilityId, `planHash`, `displayHash`,
  nature, sensibilité, nombre de changements, `requestId`. `AI_ACTION_EXECUTED` (`entityType AI_CAPABILITY`) :
  qui, agence, capabilityId, `planHash`, statut HTTP, `ok`, `requestId`. `AI_ACTION_REJECTED` : motif
  (`PLAN_HASH_MISMATCH`, `CAPABILITY_NOT_ALLOWED`, `PERMISSION_REVOKED`, `CONFIRMATION_REQUIRED`, `NO_AUTH_HEADERS`,
  motifs du jeton). Jamais le corps brut, ni une valeur, ni un jeton d'accès.
- **Refus d'un plan** (`POST /ai/actions/reject`, `{ proposalToken }`, `rejectActionHandler`). Mêmes middlewares que
  `execute` (authentification, agence, collaborateur, garde de l'assistant, limiteur PROPRE au refus : 30 par minute, compteur séparé de celui des
  confirmations), sans permission de
  génération : refuser n'écrit rien. Vérifie signature, `sub`, `tid`, puis CONSOMME le jeton par le même mécanisme
  d'usage unique (`redeemProposal`) : un plan refusé ne peut plus être confirmé, même volé. Audit
  `AI_PROPOSAL_REJECTED` (action et `capabilityId`, jamais le jeton ni le corps). Idempotent : jeton déjà utilisé ou
  expiré, réponse 200 `{ rejected: false }` sans erreur ; signature, utilisateur ou agence incorrects :
  `PROPOSAL_INVALID` (400), jeton non consommé. La route n'est pas au catalogue (`/ai/` exclu) ; `route-features` la
  classe CORE et lecture-like (`READ_LIKE_POSTS`) : un abonnement en lecture seule ne bloque pas un refus.
- **Abonnement.** `/ai/actions` passe de RENTAL à CORE dans `lib/subscription/route-features.ts` : sinon une
  agence sans module location ne pourrait pas confirmer une écriture générique. Le module RENTAL reste exigé pour
  confirmer une quittance (contrôleur) et la route appelée par loopback porte son propre module.

| Menace                                                                                | Réponse                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Injection de prompt qui déclenche un plan trompeur (titre rassurant, corps différent) | L'humain voit les changements calculés par le serveur sur le corps réellement signé, pas le récit du modèle ; la requête exécutée est celle du jeton (`planHash`) ; données lues = données (invite, règles 2 et 3) ; 3 plans au plus par requête ; plan sensible ou volumineux : mot à saisir |
| Plan à rallonge qui cache des champs                                                  | Plus de 30 changements : mot obligatoire, avertissement « N autres changements ne sont pas affichés »                                                                                                                                                                                         |
| Rejeu d'un plan ou double clic                                                        | Usage unique (mémoire puis `AuditLog` sous verrou consultatif) ; `PROPOSAL_ALREADY_USED` (409) ; jamais de relance automatique                                                                                                                                                                |
| Confusion d'agence ou d'utilisateur                                                   | `sub` et `tid` du jeton comparés à la requête authentifiée ; `:tenantId` imposé dans le chemin ; l'appel loopback vise l'agence de la route et traverse `requireTenantAccess` et la garde Prisma                                                                                              |
| Élévation de permission                                                               | Aucune permission fixe n'est accordée à l'IA : la route réelle vérifie celle de l'écriture sous l'identité du confirmeur ; permissions du catalogue relues avant de consommer le jeton ; un rôle sans `PROPERTIES_VIEW` n'a pas l'outil                                                       |
| Suppression                                                                           | Absente du catalogue, refusée à l'émission, dans les claims et à l'exécution ; test avec jeton forgé signé                                                                                                                                                                                    |
| Effets externes (paiement, envoi, signature, clôture)                                 | Plan sensible, mot `CONFIRMER`, raison affichée ; chemins secrets interdits                                                                                                                                                                                                                   |
| Jeton volé                                                                            | Lié à l'utilisateur et à l'agence, usage unique, 900 s, jamais renvoyé au modèle ni journalisé ; il faut aussi les en-têtes d'authentification de la requête                                                                                                                                  |
| Paramètres de requête cachés à l'humain (ex. `?force=true`)                           | `query` calculé depuis la requête signée et montré (secrets masqués), avertissement serveur, mot de confirmation obligatoire, dans `displayHash`                                                                                                                                              |
| Création ou action dont le parent visé est ignoré de l'humain                         | Parent lu par GET loopback : `target` lisible et `pathParams` bruts affichés ; parent illisible : plan refusé                                                                                                                                                                                 |
| Écriture sensible non reconnue par son chemin                                         | Liste de mots élargie, suites de mots, détection par le corps sur les routes de comptes ; une écriture non classée reste à l'accord simple (documenté, pas de liste blanche)                                                                                                                  |
| Liste remplacée qui efface des éléments sans le montrer                               | Changement de niveau liste, avertissement, mot exigé et signé dans le jeton (`requireConfirmation`)                                                                                                                                                                                           |
| Jeton d'un plan refusé réutilisé (volé, conservé)                                     | `POST /ai/actions/reject` consomme le jeton (usage unique) ; l'exécution répond ensuite 409                                                                                                                                                                                                   |
| Fuite de secret dans un plan ou un résultat                                           | Masquage avant/après et de `resultPreview`, valeurs longues tronquées à l'affichage, audit sans corps                                                                                                                                                                                         |

Limites connues de l'étape 4 : le catalogue ne porte pas le schéma des corps (le modèle devine les champs ; la
route réelle valide et refuse) ; certains POST du catalogue sont des lectures (`…/search`, `…/export`) et passent par
un plan inutilement lourd ; les valeurs « avant » d'une mise à jour supposent que la route GET du même chemin (ou du
parent) renvoie les mêmes noms de champs que ceux du corps, sinon le plan signale les champs absents ; une écriture
« annuler » n'existe pas (pas de défaire automatique) ; l'écriture et son audit de route ne sont pas atomiques avec la
réclamation du jeton (un échec après réclamation consomme le plan) ; les limiteurs restent en mémoire, par instance.

**Contrôle d'accès.** Toutes les routes `/ai/*` passent `authenticate`,
`requireTenantAccess`, `requireTenantCollaborator` (les clients de portail sont
refusés) puis `requireAiAssistantAccess` : **refus du super-admin** en MVP.
`tenantId` et `userId` viennent de `req.tenantContext` et `req.user`, jamais du
corps ni du modèle ; un schéma strict rejette une clé `tenantId` en entrée d'un
outil. Chaque outil vérifie sa permission (`PROPERTIES_VIEW`,
`RENTAL_LEASES_VIEW`, `RENTAL_DOCUMENTS_VIEW`, `RENTAL_DOCUMENTS_GENERATE`) ; la passerelle
de lecture ajoute en plus celle de la route appelée (voir ci-dessus).
`propose_rental_document` et la confirmation d'une quittance exigent
`RENTAL_DOCUMENTS_GENERATE` **et** `RENTAL_DOCUMENTS_VIEW` ; la confirmation d'un plan d'écriture
n'exige aucune permission fixe (la route réellement appelée porte celle de l'écriture) ; en
mode `enforce`, les modules de l'abonnement filtrent aussi les outils
(`/ai` et `/ai/actions` en CORE ; le module RENTAL d'une quittance est vérifié par le contrôleur). Le cache des permissions dure
5 minutes : une révocation peut mettre ce temps à s'appliquer. Le correctif
RBAC des routes de documents (`routes/document-routes.ts`) retire au rôle
`TENANT_AGENT` la génération et le téléchargement, qui n'avaient aucune garde.

**Limites de débit** (en mémoire, par instance d'API :
`middleware/rate-limit-middleware.ts`). Les limites par utilisateur et par
agence sont complétées par un **plafond par agence**, tous collaborateurs
confondus (sinon N collaborateurs consommeraient N fois le quota) ; il est posé
après les limiteurs par utilisateur, pour qu'un utilisateur déjà bloqué ne
consomme pas le budget commun.

| Route                      | Clé                   | Limite                                                    |
| -------------------------- | --------------------- | --------------------------------------------------------- |
| `POST /ai/chat`            | utilisateur et agence | 20 par minute                                             |
| `POST /ai/chat`            | utilisateur et agence | 300 par jour                                              |
| `POST /ai/chat`            | agence seule          | `AI_TENANT_MINUTE_LIMIT` par minute (100 par défaut)      |
| `POST /ai/chat`            | agence seule          | `AI_TENANT_DAILY_LIMIT` par jour (3000 par défaut)        |
| `POST /ai/actions/execute` | utilisateur et agence | 10 par minute (quittances et plans d'écriture)            |
| `POST /ai/actions/reject`  | utilisateur et agence | 30 par minute (compteur propre, jetons invalides compris) |

Une IA qui chaîne des écritures reste bornée : au plus 3 plans d'écriture par requête de chat (donc
au plus 3 cartes d'accord à lire), 12 appels d'outils en mode standard ou 30 en mode approfondi, 20 requêtes de
chat par minute, et chaque plan ne s'exécute que par une confirmation humaine, limitée à 10 par
minute. L'appel loopback de la confirmation traverse en plus les limiteurs de la route appelée
(IP de l'utilisateur transmise par `X-Forwarded-For`).

Autres plafonds : 20 messages de 4 000 caractères et 24 000 au total par
requête. Le mode standard limite les tours à `AI_MAX_TOOL_ROUNDS` (12 par défaut),
et le mode approfondi à 30. `AI_REQUEST_TIMEOUT_MS` fixe le délai par appel standard.

**Audit** (`AuditLog`, clés de `types/audit-types.ts`) : `AI_CHAT_TURN` (sans
texte : fournisseur, issue, nombre de tours et d'outils ; son `entityId` est le
`requestId` **généré par le serveur** : le `conversationId` du client n'est
qu'un écho pour l'interface, jamais une clé d'audit), `AI_TOOL_CALLED`,
`AI_TOOL_DENIED`, `AI_PROPOSAL_ISSUED`, `AI_PROPOSAL_REDEEMED`,
`AI_ACTION_EXECUTED`, `AI_ACTION_REJECTED`, `AI_PROPOSAL_REJECTED` (refus humain d'un plan ; voir « Écritures génériques » pour le contenu des
événements d'un plan). Sauf la réclamation du jeton
(synchrone, sous verrou), l'écriture passe par la file asynchrone `logAuditEvent`.

**Flux SSE.** En-têtes `Cache-Control: no-cache, no-transform` (le middleware
de compression ne doit pas mettre le flux en tampon) et `X-Accel-Buffering: no` ;
la fermeture de la connexion annule l'appel au fournisseur. Côté web : rendu
Markdown maison en éléments React, sans lien, image ni HTML, jamais
`dangerouslySetInnerHTML`.

**Limites connues.** L'usage unique des jetons et l'idempotence des quittances
sont atomiques entre instances (verrous consultatifs PostgreSQL). Les
**limiteurs de débit restent en mémoire, par instance** : avec N instances,
les plafonds effectifs sont multipliés par N (pas de compteur partagé). Le
compteur de numérotation de `generateDocument` n'est pas transactionnel
(défaut existant ; les quittances de l'assistant sont sérialisées par paiement,
pas les autres chemins de génération). Les refus du fournisseur sont
traités (`PROVIDER_REFUSAL`) ; un repli serveur est actif par défaut
(`AI_REFUSAL_FALLBACK=off` le coupe).

## 12 bis. Liens publics à jeton

Un lien public donne accès **sans compte** à un objet précis : celui qui possède l'URL
est, pour le serveur, le destinataire. Le module générique `lib/secure-links` (spec
[031](../../specs/031-patrimoine-canaux-liens-securises/spec.md), modèle `SecureLink` dans
[DATA_MODELS.md](../architecture/DATA_MODELS.md)) en porte trois usages : le rapport
mensuel d'un propriétaire, l'accès en lecture seule des tiers de confiance (lot B3, spec
[034](../../specs/034-patrimoine-acces-tiers-confiance/spec.md), notaire, expert-comptable,
banquier, détaillé en section 12 ter) et le paiement d'une échéance de loyer (spec
[039](../../specs/039-patrimoine-lien-paiement/spec.md), sous-section « Lien de paiement
d'une échéance » ci-dessous). Toute nouvelle route publique à jeton réutilise ce module et ses
mesures ; une route qui accepterait un jeton autrement est refusée en relecture.

**Mécanisme.** Jeton de 32 octets aléatoires (`crypto.randomBytes`), base64url, renvoyé
une seule fois à la création ; seul son SHA-256 est stocké (`SecureLink.tokenHash`,
unique). Expiration 7 jours par défaut (`SECURE_LINK_DEFAULT_TTL_DAYS`), 30 au plus
(`SECURE_LINK_MAX_TTL_DAYS`) ; révocation par `revokedAt`. Portée unique par lien
(`scope`) et objet unique (`objectType` + `objectId`). Le jeton transite dans le **fragment**
de l'URL partagée (`/rapport-proprietaire#<jeton>`, ou `/acces-partage#<jeton>` pour la portée
des tiers de confiance), puis en **corps** d'un `POST` ; il n'est jamais dans le chemin ni dans
la chaîne de requête.

| Menace                                      | Mesure retenue                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fuite du lien (transfert, capture, partage) | Impossible à empêcher : on borne l'impact. Un seul objet, lecture seule, expiration, révocation à tout moment, consultations comptées (`viewCount`, `lastViewedAt`) et journalisées. Aucune donnée de contact dans la réponse publique                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Devinette                                   | 256 bits d'entropie, générateur cryptographique ; limiteur de débit par IP en plus. Pas de jeton court, pas de code à chiffres                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Énumération et mesure de temps              | Refus **uniforme** : inconnu, expiré, révoqué, mauvaise portée, agence inactive, objet disparu donnent la même 404 « Lien invalide ou expiré. » (statut, corps, en-têtes). Recherche par hash : la protection principale est la **préimage** (le serveur ne compare que le SHA-256 d'un jeton de 256 bits, impossible à deviner ni à reconstruire par mesure de temps) ; la comparaison à temps constant (`timingSafeEqual`) n'est qu'une défense en profondeur                                                                                                                                                                                                |
| Rejeu après révocation ou expiration        | `revokedAt`, `expiresAt`, portée et statut de l'agence contrôlés côté serveur à chaque appel ; aucun cache du verdict                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Abus et déni de service                     | Limiteur de débit par IP, 30 requêtes par minute, appliqué avant toute vérification, **un seul budget partagé par toutes les routes publiques à jeton** (en mémoire, par instance : voir « Limites » et 12 ter) ; corps **borné à 1 Ko** par un parseur JSON propre à la route (les parseurs globaux de 10 Mo l'ignorent : `app.ts`), toute erreur de corps (JSON invalide, trop gros, encodage refusé) devient la même 404 uniforme avec les mêmes en-têtes, sans journaliser le message du parseur ; seul `token` est lu ; la 429 du limiteur de la route porte les mêmes en-têtes que les autres réponses (voir « Limites » pour la 429 du plancher global) |
| Journaux d'accès et journaux applicatifs    | Le jeton n'est jamais dans l'URL : le fragment ne part pas au serveur et le `POST` le porte en corps. `requestLogger` journalise l'URL avec la valeur de `token` masquée (§3) : un jeton en URL est masqué dans les journaux de l'API, mais reste interdit par conception                                                                                                                                                                                                                                                                                                                                                                                      |
| Cache, `Referer`, indexation                | `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow` sur **toutes** les réponses publiques, refus compris ; la page n'a aucun lien sortant ; un fragment n'est jamais transmis dans `Referer`                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Accès inter-agences (IDOR)                  | La route publique n'accepte **aucun** identifiant : seul le jeton compte. L'objet est chargé par `id` ET `tenantId` du lien. Côté agence, `linkId` est vérifié contre le relevé et l'agence ; `NotFoundError` uniforme                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Base de données compromise                  | Seul le hash est stocké : il ne permet pas de reconstruire une URL valide. Aucun jeton, ni hash, dans `AuditLog`, journaux ni réponses de liste                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Lien utilisé comme porte vers autre chose   | Aucune session, aucun cookie, aucun jeton d'authentification émis ; une route n'accepte que sa propre portée ; le lien ne désigne qu'un objet                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Agence suspendue ou désactivée              | Agence active (`isActive`) et non `SUSPENDED` exigée à chaque consultation ; sinon refus uniforme, sans révéler la raison                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Envoi à un destinataire non consentant      | Canal choisi seulement avec consentement **et** coordonnée exploitable ; un seul canal par message ; le destinataire vient du contact du propriétaire, jamais d'un paramètre ; l'URL va dans le corps, jamais dans un sujet d'e-mail                                                                                                                                                                                                                                                                                                                                                                                                                           |

**Journal.** Création, consultation réussie et révocation passent par `logAuditEvent`
(`SECURE_LINK_CREATED`, `SECURE_LINK_VIEWED`, `SECURE_LINK_REVOKED`), rattachées à
l'agence du lien. Le payload porte `linkId`, `scope`, `objectType`, `objectId` ; jamais le
jeton, jamais son hash. L'événement de consultation porte aussi l'adresse IP et le
user-agent de l'appelant (colonnes `ipAddress` et `userAgent` du journal), seule trace de
l'accès hors compteur ; il n'est écrit qu'après une lecture réussie. Les refus ne sont pas
journalisés un par un (ils ne portent pas d'agence connue) : le volume est limité par le
limiteur de débit. La portée `EXTERNAL_ACCESS_GRANT` ne passe pas par `recordSecureLinkView` :
ses consultations sont journalisées sous `EXTERNAL_ACCESS_GRANT_VIEWED` et comptées sur
l'accès (section 12 ter).

**Isolation et contexte d'agence.** La recherche par `tokenHash` est la **seule** lecture
sans contexte d'agence du module, confinée à `lib/secure-links` (même statut que la liste des
agences d'un job). Elle est suivie d'un `runWithTenantContext` sur l'agence du lien : le
reste de la requête passe par l'extension Prisma d'isolation (`TENANT_GUARD_MODE`).

**Règles pour une nouvelle portée.**

1. Ajouter une valeur à `SecureLinkScope`, un cas dans `buildSecureLinkUrl` et une fonction de
   lecture de l'objet ; pas de clé étrangère polymorphe.
2. Un lien = un objet. Jamais de portée « tout l'espace d'un client ». Quand l'objet est un
   accès à plusieurs biens (`ExternalAccessGrant`, section 12 ter), son périmètre est
   **explicite** (biens et entités énumérés par l'agence), relu et refiltré par agence à
   chaque appel, et le lien ne vit jamais au-delà de l'échéance de l'accès (`maxExpiresAt`) ;
   la révocation de l'accès révoque tous ses liens (`revokeSecureLinksForObject`).
3. Réponse publique par projection explicite (`select`), sans coordonnées de contact, sans
   chemin de fichier, sans identifiant technique.
4. Lecture seule d'abord. Un lien qui déclenche une écriture (paiement) exige un lot et une
   relecture de sécurité propres : le lot C5 (spec
   [039](../../specs/039-patrimoine-lien-paiement/spec.md), portée `INSTALLMENT_PAYMENT`) est ce
   lot pour le paiement d'une échéance ; ses mesures sont dans la sous-section « Lien de
   paiement d'une échéance ». Toute autre écriture déclenchée par un lien public exige son
   propre lot.
5. Route inscrite à la liste blanche de `routes-inventory.test.ts` avec sa justification,
   limiteur de débit (`secureLinkPublicRateLimiter`, partagé : voir 12 ter), trois en-têtes de
   réponse ci-dessus, refus uniforme testé.

**Export d'agence.** `SecureLink` est exclu de l'export de données de l'agence
(`services/tenant-data-export/model-registry.ts`) : le hash est un secret d'accès, l'archive
ne doit pas le contenir. Les quatre modèles `ExternalAccessGrant*` du lot B3, qui ne portent
aucun secret, sont exportés (section 12 ter).

**Limites connues.**

- Un lien divulgué donne accès en lecture à un seul objet jusqu'à expiration ou révocation
  (pour la portée des tiers de confiance, à tout le périmètre de l'accès : section 12 ter) ;
  aucune vérification d'identité du porteur n'est faite (pas de code complémentaire).
- Le limiteur de débit est en mémoire, par instance (comme les autres, voir « Points
  ouverts ») ; la latence de réponse entre un jeton inconnu et un jeton connu mais refusé
  n'est pas rendue strictement identique : l'entropie du jeton rend l'énumération vaine.
- Le plancher de débit **global** de l'API (1000 requêtes par 15 minutes et par IP,
  appliqué avant toutes les routes) peut répondre 429 sans les en-têtes no-store /
  noindex / no-referrer : il s'exécute avant le routeur public. Cette 429 ne porte
  aucune donnée ; le défaut est documenté, pas corrigé.
- **Libellé libre des dépenses exposé.** Le rapport public reprend le `label` de chaque
  ligne du relevé, donc le libellé libre d'une dépense saisie par l'agence : un
  commentaire interne saisi dans ce libellé serait visible du porteur du lien. À l'agence
  de n'y mettre rien d'interne. **Point ouvert** (filtrage ou libellé public distinct à
  décider).
- **Chaque envoi manuel ou copie de lien crée un nouveau lien actif** sans révoquer les
  précédents : plusieurs liens valides coexistent pour un même relevé jusqu'à expiration
  ou révocation manuelle (la liste de l'écran agence les montre). **Point ouvert**
  (révocation automatique des liens précédents à envisager).
- **Alertes propriétaire par WhatsApp : opt-in par agence.** Les clés WhatsApp
  `OWNER_LEASE_ENDING_SOON`, `OWNER_DOCUMENT_EXPIRY_ALERT` et `OWNER_MONTHLY_REPORT_SENT`
  sont **désactivées sans ligne de configuration** (`defaultWhatsappEnabled`) : le
  consentement WhatsApp vaut `true` par défaut en base, et les activer par défaut aurait
  envoyé des alertes non sollicitées aux propriétaires d'agences qui avaient coupé
  l'alerte e-mail. **Changement de comportement** : les alertes de bail et de document,
  jusque-là e-mail seulement, peuvent désormais partir par WhatsApp (canal préféré du
  contact, ou repli) **dès que l'agence active la clé** ; sans activation, rien ne change.
  L'écran de configuration reflète l'état réel (clé désactivée tant qu'aucune ligne n'existe).
- **Aucune garde logicielle de simulation hors tests.** L'envoi d'e-mail n'est coupé que
  par `NODE_ENV=test` ; le fournisseur WhatsApp n'a pas de simulateur. En développement, la
  protection contre un envoi réel est : job mensuel désactivé par défaut
  (`PATRIMOINE_MONTHLY_REPORT_JOB_ENABLED=false`), WhatsApp opt-in, fournisseurs non
  configurés. Un envoi manuel depuis l'écran agence part réellement si un fournisseur est
  configuré.
- Un relevé `DRAFT`, ou calculé selon une version obsolète du calcul, ne peut ni recevoir
  de lien ni être envoyé (409 `ConflictError`) : même garde que l'envoi du relevé.
- Le message qui porte le lien (WhatsApp, e-mail) est stocké par des tiers (fournisseur,
  boîte du destinataire) ; l'expiration courte est la parade.
- La révocation automatique à la suppression de l'objet n'est pas prévue (spec 031, points
  ouverts). La ré-émission d'un lien expiré n'existe pas pour le rapport mensuel ; pour un
  accès de tiers de confiance, l'agence en émet un nouveau (« Renvoyer un lien », 12 ter).

## 12 ter. Accès des tiers de confiance

Un notaire, un expert-comptable ou un banquier consulte, sans compte, une partie du
patrimoine d'un client de l'agence : le lot B3 (spec
[034](../../specs/034-patrimoine-acces-tiers-confiance/spec.md), modèles `ExternalAccessGrant*`
dans [DATA_MODELS.md](../architecture/DATA_MODELS.md)) est la seconde portée de
`lib/secure-links`, `EXTERNAL_ACCESS_GRANT`. Toutes les mesures de la section 12 bis
s'appliquent telles quelles (jeton de 256 bits haché, fragment puis corps de `POST`, refus
uniforme, en-têtes, limiteur, corps de 1 Ko). Cette section couvre ce que le lot ajoute ou
aggrave : un lien qui ouvre **un périmètre de plusieurs biens et plusieurs rubriques** et non
un seul objet, un accès qui peut être permanent, des documents privés et des données
patrimoniales sensibles.

**Mécanisme.**

- **Un accès nominatif** (`ExternalAccessGrant`) : type de tiers, bénéficiaire (nom et e-mail
  saisis par l'agence), **périmètre explicite** (biens listés et entités détentrices listées,
  développées en biens par `PropertyHolding` à chaque consultation), **rubriques** accordées
  (`VALUATIONS`, `YIELD_RATIOS`, `LOANS`, `EXPENSES`, `RENTS`, `DOCUMENTS`, `TITLES_OWNERSHIP` ;
  jamais une liste vide), documents partageables liés un par un, échéance ou aucune.
- **Périmètre.** Un bien est ouvert s'il appartient à l'agence ou s'il est un bien CLIENT sous
  mandat de gestion **actif** de cette agence, selon la même règle à l'écriture et à chaque
  consultation : un mandat échu referme l'accès sans action de l'agence. Il n'existe pas de
  périmètre « tout ce que possède X ». Un périmètre qui se vide donne la 404 uniforme. Il est plafonné à **100 biens**, entités
  développées comprises : 400 à l'écriture ; à la consultation, si des entités ont grossi, la
  vue est tronquée aux 100 premiers biens par titre et `summary.truncated` vaut `true`.
- **Rubriques.** Seules les rubriques accordées sont **lues et renvoyées** : une rubrique non
  accordée est absente de la réponse, pas masquée. Projection par `select` explicite, jamais
  par sérialisation d'un objet Prisma.
- **Lien.** `SecureLink` de portée `EXTERNAL_ACCESS_GRANT`, `objectType = 'ExternalAccessGrant'`,
  `objectId` = identifiant de l'accès ; URL partagée `<FRONTEND_URL>/acces-partage#<jeton>`
  (jeton dans le fragment, puis dans le corps d'un `POST`). Chaque lien vit au plus
  `SECURE_LINK_MAX_TTL_DAYS` (7 jours par défaut) et **jamais au-delà de l'échéance de
  l'accès** (`maxExpiresAt`). Plusieurs liens peuvent être actifs ensemble ; un renvoi ne
  révoque les précédents que sur demande (`revokePreviousLinks`).
- **Permanent = réémission, pas jeton éternel.** Un accès sans échéance reste valable jusqu'à
  révocation, mais aucun de ses liens ne l'est : à l'expiration d'un lien, l'agence en émet un
  autre (« Renvoyer un lien »).
- **Révocation.** Révoquer l'accès pose `revokedAt` sur lui **et** sur tous ses liens ;
  changer `recipientEmail` révoque aussi les liens actifs. Indépendamment de l'état du lien,
  l'accès lui-même est **relu à chaque appel** (existe, non révoqué, non expiré) : un lien
  encore valide d'un accès révoqué ou expiré répond la 404 uniforme.
- **Routes publiques.** `POST /api/public/external-access/patrimoine` (`{ token }`) et
  `POST /api/public/external-access/documents/download` (`{ token, documentRef }`) : aucun
  identifiant de bien, d'agence, d'entité ou de document ne vient de l'appelant. `documentRef`
  est l'identifiant de la ligne de liaison de CET accès (jamais celui du document ni un chemin),
  revérifié avec la rubrique `DOCUMENTS` et le périmètre courant ; le fichier part en pièce
  jointe (`attachment`, `nosniff`).

| Menace                                  | Mesure retenue                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Énumération (accès, biens, documents)   | Aucun identifiant accepté de l'appelant public : seul le jeton compte, le document se désigne par une `ref` opaque. Refus public **uniforme** : jeton inconnu, expiré ou révoqué, mauvaise portée, agence inactive, accès révoqué, expiré ou supprimé, périmètre vide, `documentRef` invalide, corps malformé donnent la même 404 « Lien invalide ou expiré. ». Côté agence, toute référence inconnue ou étrangère donne la même `NotFoundError`                                                                                                                                                                                                                                            |
| Fuite inter-tenant                      | `tenantId` direct sur les quatre modèles ; lecture sous `runWithTenantContext` de l'agence du lien, `tenantId` du lien dans chaque requête ; entités et mandats filtrés par agence ; extension Prisma active ; propriétaire désigné revérifié dans l'agence ; identifiants reçus côté agence revérifiés avant écriture                                                                                                                                                                                                                                                                                                                                                                      |
| Élévation de portée : rubriques         | Clés d'une rubrique présentes seulement si elle est accordée, rubriques relues à chaque appel ; retirer une rubrique agit à la requête suivante sans réémettre de lien ; liste vide refusée ; défauts minimaux par type (banquier, expert-comptable, notaire)                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Élévation de portée : périmètre         | Périmètre explicite, entités développées à chaque appel et refiltrées (bien de l'agence ou bien CLIENT sous mandat actif) ; un nouveau bien ne rejoint un accès que par une action de l'agence ou par la participation d'une entité listée ; documents vérifiés dans le périmètre à l'écriture, à la consultation et au téléchargement                                                                                                                                                                                                                                                                                                                                                      |
| Jeton volé ou transféré                 | Impossible à empêcher sans identité du porteur : on borne l'impact. Lecture seule ; lien borné par `SECURE_LINK_MAX_TTL_DAYS` et par l'échéance de l'accès ; révocation de l'accès et de tous ses liens à tout moment ; changement d'e-mail révoque les liens **avant** l'écriture du nouvel e-mail (échec fermé) ; consultations comptées et journalisées avec IP et user-agent                                                                                                                                                                                                                                                                                                            |
| Rejeu après révocation ou expiration    | Jeton (révocation, échéance, portée, agence) **et** accès (`revokedAt`, `expiresAt`, périmètre) contrôlés côté serveur à chaque appel, vue comme téléchargement, sans cache du verdict ; la révocation de l'accès révoque aussi ses liens                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Données personnelles de tiers           | Projection explicite : ni e-mail ni téléphone, ni identité de locataire, ni nom de co-indivisaire (pourcentages seuls), ni texte libre interne (libellé ou fournisseur d'une dépense, notes), ni chemin disque, ni identifiant technique de bien, d'agence, d'entité ou de propriétaire. En `TITLES_OWNERSHIP`, seules les personnes **morales** de l'agence **explicitement listées** dans l'accès sont nommées (nom, forme, pays, RCCM, numéro fiscal, quote-part) ; un accès par biens seuls n'en nomme aucune ; toute autre détention est agrégée en `otherHoldersSharePercent`, sans nom ni identifiant. L'e-mail du bénéficiaire n'est jamais dans la vue publique ni dans le journal |
| Déni de service par grand périmètre     | Périmètre plafonné à 100 biens (400 à l'écriture, troncature signalée à la consultation) ; 200 lignes de dépenses par bien ; rendement calculé par lots de 5 biens (environ 6 requêtes par bien) ; limiteur par IP avant toute vérification ; corps de 1 Ko. Coût borné mais non nul : voir limites                                                                                                                                                                                                                                                                                                                                                                                         |
| Téléchargement hors périmètre           | `documentRef` = ligne de liaison de CET accès, bien encore dans le périmètre (mandat compris), rubrique `DOCUMENTS` accordée, accès valide ; sinon 404 uniforme. Document non lié, lié à un autre accès ou dont le bien est sorti du périmètre : 0 octet servi. `attachment` et `nosniff`, jamais de chemin disque                                                                                                                                                                                                                                                                                                                                                                          |
| Journalisation                          | Création, modification, révocation, envoi de lien, consultation et téléchargement journalisés (voir ci-dessous), IP et user-agent en colonnes ; jamais le jeton, son hash, l'URL du lien ni l'e-mail du bénéficiaire ; message du parseur non journalisé                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Accès permanent devenu jeton éternel    | Aucun lien n'est permanent (durée bornée) ; l'accès reste révocable et visible dans la liste, avec son statut (`ACTIVE`, `EXPIRING`, `EXPIRED`, `REVOKED`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Envoi du lien à un mauvais destinataire | Destinataire lu sur l'accès, jamais fourni à l'envoi ; URL dans le corps de l'e-mail, jamais dans le sujet ni un journal ; valeurs échappées dans le HTML ; un seul e-mail par envoi, action explicite de l'agence (le tiers n'a pas de fiche CRM : aucun contrôle de consentement CRM)                                                                                                                                                                                                                                                                                                                                                                                                     |

**Permissions (aucune nouvelle).** Lecture (liste, détail, options, documents d'un bien,
journal) : `PROPERTIES_VIEW` ; création, modification, révocation, renvoi de lien :
`PROPERTIES_EDIT` (`requireAnyPropertyPermission` et `requirePropertyPermission`, comme
`patrimoine-routes.ts`). Le périmètre porte sur des biens et leurs documents : qui peut voir ou
modifier un bien décide déjà de qui le consulte, et une permission dédiée multiplierait les
rôles à reconfigurer pour une fonction que les gestionnaires de biens exercent déjà. Les
routes d'agence sont sous `/tenants/:tenantId/patrimoine`, donc soumises à la fonctionnalité
d'abonnement `PATRIMOINE` (`lib/subscription/route-features.ts`).

**Journal.** Six événements `logAuditEvent`, `entityType = 'ExternalAccessGrant'`, `entityId` =
identifiant de l'accès : `EXTERNAL_ACCESS_GRANT_CREATED` (écrit après l'émission du lien :
jamais pour un accès supprimé par compensation), `_UPDATED` (noms des champs
modifiés, jamais leurs valeurs), `_REVOKED`, `_LINK_SENT` (`linkId`, `emailSent`), `_VIEWED` et
`_DOCUMENT_DOWNLOADED` (`documentRef`, nom du document). Les consultations et téléchargements
publics sont attribués à l'agence de l'accès (`actorUserId` nul) et portent l'adresse IP et le
user-agent (tronqué à 500 caractères, sans saut de ligne) en colonnes ; ils ne sont écrits
qu'après une lecture réussie ; l'événement d'audit est écrit avant le compteur, chacun isolé :
l'échec du compteur ne supprime pas la trace d'audit et aucun des deux ne transforme la lecture
en erreur. Pour cette portée, `recordSecureLinkView` n'est pas appelé : pas de
`SECURE_LINK_VIEWED`, et seuls `viewCount` et `lastViewedAt` **de l'accès** sont mis à jour
(pas ceux du `SecureLink`) ; chaque création et révocation d'un lien produit en revanche
`SECURE_LINK_CREATED` et `SECURE_LINK_REVOKED`. Les refus ne sont pas journalisés un par un. Le
journal d'un accès (`GET …/external-access/:grantId/access-log`, 50 lignes par défaut, 100 au
plus) ne renvoie que des clés connues (`CREATED`, `UPDATED`, `REVOKED`, `LINK_SENT`, `VIEWED`,
`DOCUMENT_DOWNLOADED`) et jamais la charge brute.

**Isolation.** Même schéma qu'en 12 bis : la recherche par `tokenHash` est la seule lecture
sans contexte d'agence ; tout le reste de la requête publique passe sous `runWithTenantContext`
de l'agence du lien. Les lectures de `Property` ne sélectionnent jamais `tenantId` (nul pour un
bien CLIENT sous mandat).

**Export d'agence.** Les quatre modèles `ExternalAccessGrant*` sont **exportés** (ils ne
portent aucun secret : classement `DIRECT` sur `tenantId`, dérivé du schéma) ; l'e-mail du
bénéficiaire y figure comme donnée de l'agence. `SecureLink` reste exclu.

**Limites connues.**

- **Un lien divulgué ouvre tout le périmètre et toutes les rubriques de l'accès**, pas un seul
  objet comme en 12 bis, jusqu'à expiration du lien ou révocation de l'accès. Aucune
  vérification d'identité du porteur (pas de code complémentaire) : la borne d'impact est la
  durée du lien, la révocation et le journal.
- **Limiteur de débit partagé.** Les deux routes publiques utilisent le **même** limiteur que
  le rapport mensuel (`secureLinkPublicRateLimiter`, 30 requêtes par minute et par IP, clé
  commune) : un tiers qui consulte puis télécharge plusieurs documents, ou plusieurs porteurs
  derrière une même adresse, épuisent le budget des autres liens publics de cette adresse. Il
  est en mémoire, par instance (voir 13).
- **`PROPERTIES_EDIT` suffit à ouvrir des documents privés à un tiers** : l'agence choisit les
  documents d'un bien partagés, sans permission distincte. Une permission dédiée serait un
  ajout de la plateforme, hors de ce lot.
- **Messages de validation en français brut.** Les messages des schémas `zod` de l'API d'agence
  (date d'expiration invalide, rubrique vide, e-mail invalide…) sont écrits en français sans
  passer par `t()` : non traduits en anglais ni en arabe.
- **Données exposées par la rubrique `TITLES_OWNERSHIP`** : nom, forme juridique, pays, RCCM
  et numéro fiscal des seules personnes morales de l'agence explicitement listées dans l'accès
  (un accès par biens seuls n'en nomme aucune : pour nommer une société, l'agence l'ajoute à
  l'accès) ; les autres détentions ne sortent que sous forme d'un pourcentage agrégé.
- **Plus-value latente et dépenses capitalisées.** La plus-value de la rubrique `VALUATIONS`
  vient du moteur de rendement, dont le coût de revient inclut les dépenses capitalisées du
  bien : un tiers qui voit valeur et plus-value peut en déduire un ordre de grandeur. Inférence
  acceptée.
- **Coût résiduel d'une consultation.** Borné (100 biens, environ 6 requêtes de rendement par
  bien, par lots de 5) mais non nul, sur une route anonyme ; le limiteur par IP est partagé et
  en mémoire, un porteur de lien valide peut en consommer le budget.
- **Vue publique non conditionnée à l'abonnement `PATRIMOINE`.** Seules les routes d'agence le
  sont : un accès déjà émis reste lisible si l'agence perd `PATRIMOINE` (une agence suspendue
  ou inactive reste refusée). Décision produit à prendre.
- **Pas de limiteur propre à `send-link`** : la route est authentifiée (`PROPERTIES_EDIT`) mais
  chaque appel peut émettre un lien et un e-mail.
- **Un document téléchargé échappe ensuite à tout contrôle** ; le fichier est lu en mémoire
  puis envoyé en une réponse (pas de flux).
- **Un renvoi n'invalide pas les anciens liens** sauf `revokePreviousLinks` ; la durée du lien
  est validée **avant** toute révocation et, à la création, avant celle de l'accès (la
  suppression compensatoire ne couvre que l'échec de `createSecureLink`, jamais un e-mail
  parti).
- **Retirer la rubrique `DOCUMENTS` supprime les documents liés** : repartager un document crée
  une nouvelle `ref`.
- L'envoi de l'e-mail n'est coupé que par `NODE_ENV=test` (voir 12 bis) : en développement,
  un envoi depuis l'écran agence part réellement si un fournisseur est configuré.

### Lien de paiement d'une échéance

Portée `INSTALLMENT_PAYMENT` (lot C5, spec [039](../../specs/039-patrimoine-lien-paiement/spec.md)) :
un `SecureLink` désigne **une** échéance de loyer (`objectType = "RentalInstallment"`) ; son
porteur peut lancer le paiement Mobile Money de cette échéance et en lire le statut, sans compte.
C'est la première portée publique qui **écrit** (un `RentalPayment` `PENDING` et un
`OnlinePaymentCheckout`). Mécanisme, jeton, refus uniforme, limiteur et en-têtes : ceux de ce
paragraphe 12 bis, inchangés. URL partagée `/payer#<jeton>` ; page de statut
`/payer/statut?paiement=<codePaiement>`. Routes publiques : `POST
/api/public/secure-links/installment-payment`, `…/start` (10 par minute et par IP) et
`…/status` (90 par minute et par IP, limiteur distinct ; consultation à 30 par minute), avec le
jeton ou le code **en corps**.

| Menace propre au paiement                     | Mesure retenue                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Montant choisi par l'appelant                 | Le montant n'est ni dans le lien ni dans le corps : seuls `token` et `codePaiement` sont lus. Le reste dû est **recalculé côté serveur** (`resteDuEcheance`, pénalités comprises) à chaque ouverture et à chaque démarrage ; le checkout est créé avec ce montant. Aucun identifiant (agence, bail, échéance, locataire) n'est accepté de l'appelant                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Double paiement, course entre deux ouvertures | **Verrou consultatif** `pg_advisory_xact_lock` (clé dérivée de l'agence et des échéances) dans la transaction de création, **sur le chemin « lien » seulement** ; configuration chargée avant la transaction, toutes les lectures sous verrou passent par `tx`. Ordre sous verrou : checkouts chevauchants, puis échéances et reste dû (relus sous le verrou : pas de TOCTOU côté lien). Un seul checkout actif par échéance : reprise d'un unique `PENDING` exact (moins de 15 minutes, issu d'un lien, même mode, mêmes échéances et montant, URL enregistrée) ; 409 sinon (autres échéances, autre montant, `PENDING` du portail, première requête encore en attente du fournisseur) ; **tout checkout `REVIEW` bloque, sans limite d'âge**, avec un message dédié. Le verrou n'est jamais tenu pendant l'appel réseau au fournisseur |
| Rejeu après paiement, révocation, expiration  | À chaque appel : jeton, portée, agence active, bail `ACTIVE`, échéance non annulée, reste dû > 0. Un paiement confirmé rend le lien inopérant (404 uniforme) sans le révoquer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Redirection ouverte                           | L'URL de paiement est `checkout.checkoutUrl`, fournie par PaySecureHub ou le simulateur : jamais construite depuis une entrée de l'appelant. Le **serveur la normalise et la valide avant de la stocker** (`normalizeProviderCheckoutUrl` : `https` exigé, `http` seulement en `SIMULATOR` vers `localhost`, `127.0.0.1` ou `[::1]`, userinfo et espaces refusés) : une URL refusée n'est jamais stockée (paiement et checkout `FAILED`, 502). Elle est revalidée au démarrage, puis la page refait le contrôle avant de rediriger. L'URL de retour est construite côté serveur (`FRONTEND_URL`)                                                                                                                                                                                                                                         |
| Fuite de données du locataire                 | Réponse publique **minimale**, par projection explicite : agence, période, échéance, montant, moyens de paiement ; ni nom, ni e-mail, ni téléphone, ni identifiant technique                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Statut par code de paiement                   | `/status` ne répond que pour un checkout issu d'un lien (`secureLinkId` non nul) d'une agence non suspendue ; code imprévisible (`IMT-` + 20 alphanumériques aléatoires), format validé avant lecture, **lecture seule** (ni démarrage, ni annulation) ; refus uniforme sinon. Limiteur dédié (90 par minute et par IP) ; réconciliation réservée par écriture atomique de `lastCheckedAt` (un seul appel fournisseur par fenêtre de 10 s). La page efface le code de l'URL, ne le garde qu'en `sessionStorage` de l'onglet (effacé sur réponse terminale) et **ne prend jamais le paramètre d'URL pour une preuve de paiement** : le statut vient du serveur, qui réconcilie auprès de l'agrégateur                                                                                                                                     |
| IPN falsifiée                                 | **Inchangée** (voir §6) : l'IPN ne fait que déclencher une réconciliation serveur à serveur avec la clé de l'agence ; le lot n'ajoute aucune route d'IPN et ne touche ni `reconcileCheckout*` ni le simulateur                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Mode `LIVE` en recette                        | Aucun mode `LIVE` n'est activé ni testé par le lot ; le mode est celui de la configuration de l'agence, jamais choisi par le lien ; la recette passe par `SIMULATOR`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Envoi du lien au mauvais destinataire         | Destinataire lu sur la fiche CRM du locataire du bail (rapprochement déterministe : la plus ancienne en cas de doublon d'e-mail), jamais fourni ; consentement du canal et coordonnée exploitable ; un seul canal par message ; WhatsApp opt-in ; l'URL dans le corps, jamais dans un sujet (un `subjectOverride` d'e-mail ne reçoit aucune variable d'URL) ni un journal ; aucun lien conservé si rien n'est envoyé                                                                                                                                                                                                                                                                                                                                                                                                                     |

**Permission côté agence.** Création, envoi et révocation exigent `RENTAL_PAYMENTS_CREATE`, la
liste `RENTAL_PAYMENTS_VIEW` (aucune permission nouvelle : le lien déclenche la création d'un
paiement locatif). Un lien ou une échéance d'une autre agence lève la même `NotFoundError` qu'un
objet inexistant.

**Journal.** Aux événements `SECURE_LINK_*` s'ajoutent `SECURE_LINK_PAYMENT_STARTED` (démarrage,
créé ou repris) et `RENTAL_PAYMENT_LINK_SENT` (envoi : canal, `linkId`, `installmentId`) ; jamais
le jeton, l'URL du lien ni l'URL de paiement. Un checkout issu d'un lien porte `secureLinkId` ; le
paiement et le checkout portent comme acteur (`created_by_user_id`) l'agent qui a créé le lien : c'est
la traçabilité réelle de l'origine du paiement (l'audit de démarrage n'a pas d'acteur, le locataire
n'ayant pas de compte).

**Limites connues.** Un lien divulgué permet à son porteur de **payer** cette échéance (rien
d'autre) jusqu'à expiration ou révocation. Pas de révocation automatique des liens précédents de
la même échéance (le verrou évite néanmoins plusieurs checkouts actifs). Limiteurs de débit en
mémoire, par instance (30, 10 et 90 par minute), alors que le verrou consultatif est partagé entre
instances. **Le chemin du portail locataire ne prend pas le verrou** : un paiement lancé depuis le
portail et un autre depuis un lien, au même instant, sur la même échéance restent possibles (un
`PENDING` du portail déjà présent donne 409 au lien, sans reprise). Un second lien de la même échéance
qui reprend le checkout du premier affiche « aucun paiement » dans la liste de l'agence (jointure par
`secureLinkId`). **Un checkout `REVIEW` n'est pas repris par la tâche planifiée** : seul le bouton
« Vérifier » de l'agence ou un règlement manuel le résout, et il bloque tous les liens de l'échéance
(le locataire voit « contactez votre agence ») ; **point ouvert** à décider : action « trancher un
`REVIEW` » et borne d'âge. **Pas de liste blanche d'hôtes** pour l'URL du fournisseur ; en simulateur, un
`BACKEND_URL` en `http` sur un hôte non local est refusé (le staging sert le simulateur en `https`).
Pas de paiement partiel ; une échéance par lien. Au-delà de 15 minutes, un nouveau checkout peut être
créé alors que l'ancien reste `PENDING` (48 h) : un double règlement tardif est confirmé par la
réconciliation existante, le surplus restant en avance sur le compte du locataire. Durée de validité
d'un lien `build-away` non utilisé inconnue (point 7 de
[paysecurehub.md](../integrations/paysecurehub.md)). **Mode `LIVE` non validé** et envoi réel non
vérifié.

## 12 quater. Visio et enregistrement des AG (LiveKit, spec 045)

**Surface.** Salle LiveKit par AG (`t_<tenantId>__ag_<meetingId>`), jetons délivrés par
ImmoTopia (`services/livekit-service.ts`) : par lien personnel (`POST /api/public/assemblees/visio`,
même résolution de jeton et même 404 uniforme que la spec 043, limiteur de 20/min par empreinte
de jeton) et par la console (`SYNDIC_EDIT`). Enregistrement Egress vers un stockage S3 dédié,
webhook public signé `POST /api/webhooks/livekit`, fichier MP4 rapatrié dans le stockage privé.

**Droits dans la salle.** Le copropriétaire n'a ni `canPublish`, ni `canPublishData`, ni
`canUpdateOwnMetadata` : il ne peut ni parler, ni envoyer de données, ni changer de nom ; la
main levée et la parole passent par l'API (attribut et permission posés côté serveur). Le
gestionnaire publie micro, caméra et écran mais **n'a pas `roomAdmin`** : toute modération
(parole, exclusion) passe par une route vérifiée, filtrée par agence et par AG, et auditée. Aucun
vote ne passe par la vidéo ; le seul message de données est le signal `ag-refresh` envoyé par le
serveur, que le client n'accepte que sans émetteur participant. Le jeton porte l'identité (id du
`GMParticipant` ou `gestionnaire-<userId>`) et le nom, jamais une coordonnée ; les noms des
présents sont visibles des autres participants de la salle, comme en séance.

**Exclusion.** Retire de la salle ; avec « Révoquer aussi ses liens », les liens sont révoqués
d'abord et le retrait invalide les jetons déjà émis (`revokeTokenTs`). Un identifiant
`gestionnaire-` dont l'utilisateur n'est plus membre actif de l'agence est retiré à la lecture
de la console.

**Webhook.** Corps brut (préfixe exclu des parseurs globaux et du plancher de débit global),
signature LiveKit vérifiée (`WebhookReceiver` : JWT et `sha256` du corps) avant tout traitement,
401 sans détail sinon ; seul `egress_ended` agit ; idempotent par `event.id` (colonne unique) et
par la mise à jour conditionnelle sur le statut ; la clé S3 vient de la base, jamais du corps.
Un webhook manquant est rattrapé par la réconciliation auprès de LiveKit à la lecture de la
liste des enregistrements.

**Fichiers.** Le MP4 n'est jamais servi par `/uploads` (refusé par `uploadsAccessGuard`) ; la
lecture (`Range`) et le téléchargement passent par une route `SYNDIC_VIEW` qui résout le chemin
sous la racine attendue, auditée (`SYNDIC_MEETING_RECORDING_ACCESSED`) ; les réponses ne portent
ni clé S3, ni identifiant d'egress, ni chemin disque. La suppression (`SYNDIC_EDIT`) efface le
fichier et l'objet S3 restant ; la ligne reste en `DELETED`. Une suppression en cascade
(copropriété aujourd'hui ; toute future suppression d'AG ou purge d'agence doit passer par
`lib/syndics/meeting-recording-cleanup.ts`) prend dans la transaction un verrou non bloquant par AG
et refuse (409) si un démarrage ou un enregistrement est en cours ou en traitement, y écrit l'audit
critique `SYNDIC_MEETING_RECORDING_DELETED` (avec la cause), puis, après validation, efface le
fichier (chemin dérivé des identifiants, jamais de `fileUrl`) et l'objet S3 (clé vérifiée contre
l'enregistrement) ; un échec d'effacement est journalisé sans chemin ni clé.

**Configuration.** `LIVEKIT_*` : les trois ou aucune, secret de 32 caractères au moins, `wss://`
hors développement ; `LIVEKIT_RECORDING_S3_*` : tous ou aucun, `https://` hors développement,
taille maximale rapatriée bornée. Projet LiveKit **dédié** à ImmoTopia.

**Limites connues.** Les jetons LiveKit durent 10 minutes et sont renouvelés par LiveKit tant que
la connexion vit. Enregistrer une AG relève d'une base juridique et d'une information préalable
non encore décidées (spec 045, R10) ; aucune purge automatique des enregistrements. Changer de
langue pendant la visio remonte l'application et déconnecte de la salle. Une suppression qui
contourne ce code (agence effacée à la main en SQL, `prisma/seed.ts` et `prisma/seeds/syndic-demo-seed.ts` de
développement, dont son `syndicate.deleteMany`) laisse les MP4 et objets S3 de ses enregistrements.

**Discussion écrite (spec 046).** Personne n'obtient `canPublishData`, ni copropriétaire ni
gestionnaire : un message part à l'API d'ImmoTopia (`POST /api/public/assemblees/discussion/envoyer`
par lien personnel, même 404 uniforme, limiteur de 10 envois/min par empreinte de jeton et plafond
de 120 envois/min par AG ; console en `SYNDIC_EDIT`), est validé (zod, texte brut normalisé, 500
caractères au plus, contrôles bidirectionnels, invisibles et caractères « tag » retirés, texte sans
caractère visible refusé), stocké avec
`tenantId` (`GMChatMessage`), puis diffusé par le serveur (`sendData`, sujet `ag-discussion`). Le
client ignore tout message de ce sujet qui porte un émetteur participant. L'écriture exige l'AG en
cours, le participant ayant rejoint et **présent dans la salle**, la discussion ouverte et son
écriture non coupée. Le texte est **contenu saisi par un tiers** : il n'est jamais rendu en HTML
ni en Markdown (texte React isolé par `<bdi dir="auto">`, pas de `dangerouslySetInnerHTML`), les
adresses web ne sont pas cliquables, la fermeture et la coupure sont relues dans la transaction de
l'écriture, et la route `visio/discussion` est exclue du catalogue de l'assistant IA (injection
d'instructions, et l'IA n'écrit jamais dans une salle en direct). Un message masqué n'est plus
servi aux copropriétaires mais reste en base pour le gestionnaire ; masquer, rétablir, couper
l'écriture, ouvrir ou fermer la discussion sont audités sans le texte. `messageId` ou
`participantId` d'une autre AG ou d'une autre agence : même 404 qu'un objet inexistant. Les
messages sont conservés avec l'AG, sans purge automatique (même régime que R10).

## 12 quinquies. Accès support du super-admin (spec 050)

Menace : un super-admin (ou le vol de sa session) lit des données d'agence sous l'identité
d'un client, ou en écrit. Réponses : session en base relue à chaque requête (ouverte, non
expirée, initiateur super-admin actif, cible active et toujours compte client `USER`), jeton
de 30 minutes en lecture seule (403 `IMPERSONATION_READ_ONLY` sur toute écriture, sauf
`stop` et `logout`), aucun refresh token pour la cible, audit réservé à la plateforme (acteur
forcé sur le super-admin, y compris quand un appelant passe `req.user.userId`). Sont tracés
l'ouverture, la fermeture, les refus de démarrage, les téléchargements, et chaque requête
faite pendant l'accès (`IMPERSONATION_REQUEST`, écrite une seule fois, sur `finish` ou sur
`close` : méthode, chemin passé par `maskSensitivePath` puis normalisé, sans chaîne de requête
ni corps, `ids` — les UUID du chemin, dans l'ordre, cinq au plus —, statut, et
`aborted: true` si la réponse n'est pas allée au bout ; refus de lecture seule compris ;
seuls les compteurs `GET …/unread-count` relus en boucle sont omis). Toute ligne écrite
pendant l'accès porte `impersonationSessionId`, sauf l'évènement système : une ligne écrite
avec `actorUserId: null` explicite (sans type d'acteur, ou `SYSTEM`), par exemple la mise en
vérification d'un paiement en ligne déclenchée par une lecture du portail, reste ce qu'elle
serait hors accès (acteur nul de type `SYSTEM`, sans libellé, IP, navigateur ni identifiant
de session, visibilité normale) : l'agence voit son évènement sans rien apprendre de l'accès.
Tout journal montré à une agence ne lit que les lignes `TENANT` (`audit-read-service`,
journal d'un paiement en ligne). Le ménage des sessions échues, qui tourne
pendant la requête d'un tiers, écrit ses fermetures sans IP, navigateur ni requestId, et une
panne de fermeture n'empêche pas `logout` de révoquer le refresh token. `/auth/refresh` ne
remplace jamais un jeton support valide (409 `IMPERSONATION_ACTIVE`) : sans cela un autre
onglet ferait écrire l'onglet « lecture seule » en super-admin. Un jeton support expiré clôt
sa session au rafraîchissement, et `stop` refuse, avant toute rotation, le refresh token d'un
tiers.

**Borne d'agence (audit du 2026-11-30, A1-01).** Un accès support ouvert sur l'agence X ne
laisse voir que X, même si la cible est membre ou cliente d'une autre agence Y. Mécanisme :

- le jeton porte l'agence de la session (`impersonationTenantId`) ; `checkImpersonationAccess`
  (`services/impersonation-service.ts`) relit `originTenantId` en base à chaque requête et
  exige l'égalité avec la revendication ; `enforceSupportAccess`
  (`middleware/auth-middleware.ts`) pose l'agence relue sur `req.user` ;
- `supportAccessTenantScope` (`utils/support-access-scope.ts`) rend `undefined` hors accès
  support, l'agence de la session, ou `null` si elle manque (tout est alors refusé, échec
  fermé) ;
- `requireTenantAccess` compare l'agence demandée à cette portée **avant** toute lecture
  d'adhésion, y compris avant le raccourci « contexte déjà résolu » ; une autre agence reçoit
  le refus uniforme d'une agence étrangère (aucun oracle d'appartenance) ;
- les trois gardes de portail (locataire, propriétaire, copropriétaire) filtrent les comptes
  de portail sur l'agence de la session avant tout choix : l'agence par défaut, l'en-tête de
  portail et le sélecteur n'en voient aucune autre ;
- les routes « mon compte » sont bornées de la même façon : `GET /api/tenants/my-memberships`
  (`restrictToSupportTenant`) et `GET /api/auth/me` ne renvoient que l'agence de la session,
  `menu-access/me` refuse une agence étrangère et, sans `?tenantId=`, prend celle de la
  session ; la résolution de l'agence d'une signature (`signature-tenant-middleware.ts`)
  retient aussi l'agence de la session ;
- le portail propriétaire n'écrit plus rien pendant un accès support (l'ancien
  `UPDATE tenant_clients SET updated_at` est sauté) : la lecture seule est réelle.

**Une session ouverte par initiateur.** Ouvrir un accès ferme d'abord, dans la même transaction
et sous un verrou consultatif par initiateur (`pg_advisory_xact_lock`), les accès encore
ouverts du même initiateur (`endReason: 'REVOKED'`, avec leur trace `IMPERSONATION_ENDED`) : un
jeton capturé ne survit plus à l'ouverture d'un nouvel accès. Le verrou sérialise aussi deux
ouvertures simultanées. Non éprouvé sur une vraie base PostgreSQL (§13).

**Cibles à rôle plateforme.** Un compte dont le `globalRole` n'est pas `USER`, ou qui porte un
`UserRole` de portée PLATFORM (dont `services/permission-service.ts` accorde les droits
`PLATFORM_*` à un compte `USER`), ne peut pas être pris : refus 403 « Compte de la plateforme »
au démarrage, absence de la liste des cibles d'une agence, et révocation de la session en cours
si le rôle est attribué pendant l'accès.

**Trace durable.** Les événements `IMPERSONATION_*` ne passent plus par la file mémoire « au
mieux » : `logAuditEvent` les écrit directement (`writeDurableRow`, `services/audit-service.ts`),
avec un identifiant fixé d'avance, de sorte que le rejeu depuis la file de repli (`createMany`
avec `skipDuplicates`) n'écrit pas la ligne deux fois. En cas d'échec de l'écriture directe, la
ligne retourne dans la file de repli, et en cas de débordement de celle-ci les lignes ordinaires
sont sacrifiées avant les lignes `IMPERSONATION_*`. **Limite** : l'écriture directe n'est pas
attendue par la requête ; un arrêt brutal du processus pendant une écriture en vol perd cette
ligne. `IMPERSONATION_STARTED` et la fermeture par ouverture d'un nouvel accès restent, eux,
transactionnels.

**Jeton émis avant le déploiement.** Un jeton d'accès support sans revendication d'agence est
refusé (401) **et** sa session est fermée (`REVOKED`) : sans cette fermeture, `/auth/refresh`
(409) bloquerait le super-admin jusqu'à l'échéance de 30 minutes. Il lui suffit de rouvrir un
accès. Éviter d'avoir un accès ouvert pendant un déploiement (DEPLOIEMENT.md).

## 12 sexies. Fin de bail, contentieux et archivage (spec 053)

Menace : un utilisateur d'agence ou un client de portail lit ou écrit hors de son périmètre (une
autre agence, un dossier de contentieux sans le droit, le bail d'un autre locataire) ; un fichier
déposé est servi tel quel ou exécuté ; un bail clos est modifié ; un export de dossier emporte plus
que ce que le droit de l'appelant permet. Les mesures générales des sections 4 (isolation et
IDOR) et 5 (fichiers privés) s'appliquent telles quelles. Cette section couvre ce que la spec
[053](../../specs/053-fin-de-bail-expulsion/spec.md) ajoute : les pièces et documents de fin de
bail (`lib/lease-endings/`), les droits de contentieux et d'archivage, les deux portails, la
clôture et l'export du dossier. Les routes sont posées avec leur chemin et leurs gardes
(`authenticate`, `requireTenantAccess`, `requirePermission` ou `requireAllPermissions`), jamais en
`router.use` nu sur `/api` (`routes/lease-*-routes.ts`, `legal-cases-routes.ts`).

### Droits

| Droit                                                 | Ce qu'il ouvre                                                                                                                                                                                                                    | Détenu par défaut par                                                 |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `RENTAL_LITIGATION_VIEW`                              | Lire dossiers, intervenants, échéanciers, journal d'un dossier, et les pièces et documents rattachés à un dossier ; inclure le contentieux dans l'export du dossier                                                               | `TENANT_ADMIN`, `TENANT_MANAGER`, `TENANT_ACCOUNTANT` (lecture seule) |
| `RENTAL_LITIGATION_MANAGE`                            | Ouvrir et conduire un dossier (frais, audiences, accord du propriétaire, échéanciers, intervenants) ; déposer ou modifier une pièce de dossier ; générer un document de contentieux ; envoyer en signature un document de dossier | `TENANT_ADMIN`, `TENANT_MANAGER`                                      |
| `RENTAL_LEASES_ARCHIVE`                               | Clore, archiver, désarchiver, liste de conservation, réglages de fin de bail de l'agence (`PUT …/settings/lease-endings`)                                                                                                         | `TENANT_ADMIN`, `TENANT_MANAGER`                                      |
| `RENTAL_LEASES_ARCHIVE` **et** `TENANT_SETTINGS_EDIT` | Rouvrir un bail clos (`requireAllPermissions`, `routes/lease-archive-routes.ts`) : le gestionnaire reçoit `TENANT_SETTINGS_VIEW` seulement (`prisma/seeds/rbac-seed.ts`), la réouverture reste donc à l'administrateur            | `TENANT_ADMIN`                                                        |
| `RENTAL_LEASES_VIEW` **et** `RENTAL_DOCUMENTS_VIEW`   | Exporter le dossier d'un bail (ZIP)                                                                                                                                                                                               | selon les rôles de l'agence                                           |

Les trois droits nouveaux sont créés et attribués aux rôles ci-dessus par la migration
`20261214090000_fin_de_bail_expulsion` (section E) ; `ACCOUNTANT_RENTAL_READ_PERMISSION_KEYS`
(`prisma/seeds/rental-permissions-seed.ts`) porte la lecture du contentieux pour le comptable. Un
profil personnalisé ne les reçoit que si l'agence les lui attribue.

Où le droit est vérifié : par la garde de la route (`requirePermission`), puis, pour tout objet de
contentieux atteint par une route qui n'est pas celle du contentieux, par le service avec
`hasPermission(userId, droit, tenantId)` : `lib/lease-endings/attachments.ts` (liste,
téléchargement, dépôt, modification), `lib/lease-endings/documents/generate.ts`
(`assertCanGenerate`, `RENTAL_LITIGATION_MANAGE`, 403), `lib/signature/sources/rental-document.ts`
(`assertLitigationAccess`, 404 sans `RENTAL_LITIGATION_MANAGE`), `services/rental-document-service.ts`
et `controllers/document-generation-controller.ts` (liste et lecture, filtre sur `legal_case_id`),
`lib/lease-endings/archive/dossier-export.ts` (export). Sans le droit, un objet de contentieux
atteint par une route générique répond la même 404 qu'un objet inexistant (aucun oracle
d'existence) ; les routes propres au contentieux répondent 403 par la garde de route.

### Pièces déposées et documents générés

Une pièce reçue (acte signifié, décision, accusé de réception, photo) est un `RentalDocument`
d'origine `UPLOADED` ; un document produit par l'application est d'origine `GENERATED`. Une seule
liste, un seul téléchargement contrôlé (`lib/lease-endings/attachments.ts`,
`controllers/lease-attachments-controller.ts`, `routes/lease-attachments-routes.ts`).

- **Stockage privé.** `uploads/rental/lease-attachments/<agence>/<bail>/<uuid>.<ext>` : segment
  d'agence validé (`[A-Za-z0-9_-]{1,64}`), nom généré (`randomUUID`), écriture exclusive (`wx`),
  extension tirée du **type réel**, jamais du nom envoyé. La base garde l'identifiant de stockage
  `/uploads/...` dans `file_url` ; ce dossier n'est jamais servi en statique (liste blanche de
  `middleware/uploads-access-middleware.ts`, section 5) et le fichier ne sort que par la route de
  téléchargement. La relecture passe par `lib/files/private-files.ts` : `privateUploadPath` n'admet
  que le dossier exact de CE bail de CETTE agence (sans `..`, `/`, `\`), `readPrivateUpload`
  vérifie que le chemin résolu reste sous la racine des téléversements. Un fichier généré est relu
  par son `file_path` seulement s'il se trouve sous le dossier des documents générés **de
  l'agence** (`readGeneratedFile`, `isInsideDir`) ; sinon 404.
- **Type réel, taille, empreinte.** La route enchaîne le filtre multer de `uploadDocument`
  (`middleware/upload-middleware.ts` : type déclaré PDF, DOC, DOCX, JPEG, PNG ou TIFF, **10 Mo**,
  1 fichier, 8 champs, 100 Ko par champ ; dépassement de taille : 413 par `error-middleware`), puis
  `assertUploadMatchesDeclaredType` (`utils/file-signature.ts`) avec `ATTACHMENT_ALLOWED_KINDS`
  (`pdf`, `doc`, `docx`, `jpg`, `png`, `tiff`) : les octets d'en-tête décident, un contenu qui ne
  correspond pas au type déclaré ou à la liste est refusé en 400 avant toute écriture sur le
  disque. Le type MIME enregistré est celui du type réel (`MIME_BY_KIND`), pas celui du client ;
  l'empreinte SHA-256 est calculée sur les octets reçus et enregistrée (`file_hash`) ; le nom
  d'origine est nettoyé (`sanitizeOriginalFilename` : sans dossier, caractère de contrôle ni
  réservé, 255 caractères) et ne sert que de libellé. Si l'écriture en base échoue (bail clos,
  contrainte), le fichier est supprimé : aucun orphelin.
- **Réponses.** Un `DocumentRef` construit champ par champ (`DOCUMENT_REF_SELECT`, `toDocumentRef`),
  avec un `downloadPath` relatif à l'API ; jamais `file_url`, `file_path` ni chemin disque ;
  l'auteur n'est lu que par `select` sur `User` (`id`, `fullName`).
- **Téléchargement.** `RENTAL_DOCUMENTS_VIEW` à la route ; la ligne est lue avec `id`, `tenant_id` et
  `lease_id` (un document d'un autre bail ou d'une autre agence : même 404) ; un document qui porte
  un dossier de contentieux exige `RENTAL_LITIGATION_VIEW`, sinon 404 ; un identifiant mal formé
  répond 404. En-têtes : `Content-Disposition: attachment; filename*=UTF-8''…` (nom assaini par
  `downloadName`, extension du fichier stocké), `Content-Type` dérivé de l'extension du fichier
  stocké (`application/octet-stream` pour un inconnu, jamais `text/html`),
  `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff` (posé par le contrôleur).
- **Dépôt et modification.** `RENTAL_DOCUMENTS_EDIT` à la route ; en plus : une pièce rattachée à
  un congé ou à une sortie exige `RENTAL_LEASES_EDIT` (403), une pièce rattachée à un dossier de
  contentieux exige `RENTAL_LITIGATION_MANAGE` (404 sinon), et une pièce rattachée à un échéancier
  qui relève d'un dossier prend la même protection. Chaque identifiant du corps (congé, sortie,
  étape, dossier, échéancier) est relu dans l'agence **et** dans le bail (`resolveLinks`) ; le
  schéma du champ `payload` est strict. Un document généré ne se modifie pas. L'écriture passe par
  `assertLeaseWritable` dans la transaction (bail clos : 409).
- **Liste.** Les pièces de contentieux sont exclues **dans la requête** pour qui n'a pas
  `RENTAL_LITIGATION_VIEW` : le total n'en tient pas compte non plus. Les documents annulés
  (`VOID`) ou remplacés (`SUPERSEDED`) ne sont pas listés.
- **Visibilité par portail.** Colonnes `RentalDocument.visible_to_tenant` et `visible_to_owner`. Une
  pièce déposée vaut `false` par défaut. Les portails (routes de fin de bail et listes de
  `services/tenant-portal-service.ts` et `services/owner-portal-service.ts`) ne servent que les
  documents `origin = GENERATED`, `status = FINAL` et visibles pour ce portail : **aucune pièce
  déposée par l'agence n'est exposée aux portails**, quelle que soit la valeur de l'indicateur. La
  visibilité d'un document généré est posée à la génération, par type
  (`lib/lease-endings/documents/doc-type-registry.ts`) : par exemple la demande d'instruction
  seulement au propriétaire, la convocation à l'état des lieux seulement au locataire, le
  bordereau de transmission à personne, la fiche de suivi du dossier seulement au propriétaire.
- **Génération.** `RENTAL_DOCUMENTS_GENERATE` à la route ; un type de contentieux ou d'échéancier
  (ou une génération qui désigne un dossier ou un échéancier) exige `RENTAL_LITIGATION_MANAGE`
  (403), contrôlé **avant** toute lecture ou écriture. `RentalDocument.metadata` ne reçoit que les
  métadonnées vérifiées du constructeur de contexte et sept champs saisis déclarés par le type
  (`STORED_EXTRA_FIELDS` : lieu et date de rendez-vous, pièces à apporter, délai, loyer et durée
  proposés, date de libération) ; un identifiant reçu n'est jamais stocké tel quel. Un document de
  dossier ou d'échéancier ne se remplace qu'avec `RENTAL_LITIGATION_MANAGE`. Audit
  `DOCUMENT_GENERATED` (type, numéro, modèle, bail).
- **Signature et scellement.** Seuls les types de `SIGNABLE_DOC_TYPES` partent en signature
  électronique (avenant de renouvellement, procès-verbal de remise des clés, protocole d'accord de
  paiement) et le document doit être `FINAL` ; le protocole d'accord, rattaché à un échéancier de
  dossier, exige `RENTAL_LITIGATION_MANAGE` pour être envoyé, lu ou signé (sinon 404). Une fois la
  demande scellée, `onSealed` pose `metadata.signature` : le document n'est plus remplaçable ni
  signable une seconde fois (409).
- **Limite assumée.** Les fichiers déposés sont conservés et servis tels quels après le contrôle
  du type réel : pas d'analyse antivirale, et l'empreinte enregistrée n'est pas revérifiée au
  téléchargement (§13).

### Portails

Un portail ne reçoit jamais l'identifiant d'agence, de bail ou de bien d'une requête : tout vient
du contexte posé par les middlewares d'accès (`req.tenantPortal`, `req.ownerPortal`), relu en
base à chaque appel. Les services (`lib/lease-endings/portal/`, façade
`services/portal-lease-ending-service.ts`) construisent **chaque réponse champ par champ** (types
de sortie explicites, `select` Prisma explicites) : aucune ligne Prisma n'est étalée, aucune
coordonnée d'intervenant, note interne, journal ni chemin de fichier n'en sort ; les liens de
téléchargement sont des chemins relatifs à `/api` vers les routes authentifiées
(`/portal/tenant/lease-ending/documents/:id/download`, `/portal/owner/...`). Un identifiant hors
périmètre, d'une autre agence ou mal formé répond la même `NotFoundError` qu'un objet inexistant.

- **Locataire** (`routes/tenant-portal-lease-ending-routes.ts`, `requireTenantPortalAccess`). Le
  bail est celui du contexte et est relu dans le périmètre du locataire (principal ou
  colocataire) par `loadTenantScopedLease`. La consultation reste servie sur un bail terminé ou
  clos ; toute écriture sur un bail terminé ou suspendu répond 403 `PORTAL_READ_ONLY` (garde
  centrale du middleware, puis garde du service). La réponse ne porte que les préavis du locataire
  (hors brouillon), un résumé de sortie limité (état, état des lieux, remise des clés, limite de
  restitution du dépôt) et les liens vers l'accusé de réception et l'attestation de fin de bail
  visibles pour lui.
- **Préavis en ligne** (`POST /api/portal/tenant/lease-ending/notice`). Limiteur
  `tenantPortalNoticeLimiter` (`middleware/rate-limit-middleware.ts`) : **5 requêtes par heure et
  par compte** (clé `tenant-portal-notice:<userId>`, repli sur l'adresse du client si aucun
  utilisateur n'est posé), 429 `RATE_LIMITED` ; en mémoire et par processus, comme les autres
  limiteurs (§13), et toute tentative compte, aboutie ou non. Dépôt multipart : champ `payload`
  (JSON, schéma strict, `confirm: true` obligatoire) et un fichier facultatif `file`, multer en
  mémoire limité à **5 Mo**, 1 fichier, 10 champs, 100 Ko par champ (dépassement de taille : 413).
  Ordre : charge utile, périmètre et lecture seule, **type réel de la pièce** (même liste que le
  dépôt d'agence, 400 avant toute écriture), puis création du congé par le service des congés
  (garde bail clos, doublon, délai : un préavis tardif est enregistré avec avertissement, jamais
  perdu). La pièce jointe est enregistrée en catégorie « autre », **non visible** des portails,
  rattachée au congé sans droit d'agence ; un échec d'enregistrement de la pièce ou de l'accusé
  n'annule pas le congé (il est seulement journalisé dans les logs, §13).
- **Propriétaire** (`routes/owner-portal-lease-ending-routes.ts`, `requireOwnerPortalAccess`).
  Toute requête porte `tenant_id` et `property_id in (biens du propriétaire)`. La liste des fins de
  bail couvre une **fenêtre de 12 mois** (terme dans les 12 mois à venir ; un bail terminé n'y
  reste que 12 mois) et exclut les baux clos ; elle n'expose ni identifiant de locataire, ni
  loyer, ni e-mail, ni téléphone, seulement le nom du locataire. L'**instruction** (renouveler,
  reprendre, s'en remettre à l'agence ; note de 1 000 caractères) se donne **une seule fois par
  terme** : écriture conditionnelle (`updateMany` sur le terme lu et l'absence d'instruction pour
  ce terme, anti-course), bail non clos, terme non passé, situation sans procédure en cours ; sinon 409. Elle prévient les gestionnaires du bail.
- **Dossiers de contentieux du propriétaire.** Seulement les dossiers `OPEN` des baux de ses
  biens ; la réponse porte la référence, le bail, le bien, la phase, le libellé de l'étape en
  cours, la prochaine échéance, le **total des seuls frais récupérables sur le locataire**
  (`recoverableFromTenant`), la créance courante, l'état de l'accord et le lien de la fiche de
  suivi ; **jamais** note, donnée libre, juridiction, numéro de rôle, intervenant, journal,
  provision, montant d'un frais, ni identité du locataire. Le détail ajoute les étapes (hors « sans
  objet ») et les audiences.
- **Accord du propriétaire** (`POST …/legal-cases/:caseId/consent`, `decision` `GRANTED` ou
  `REFUSED`, `confirm: true`). Donné par le propriétaire du bien, **une seule fois** : le dossier
  doit être `OPEN`, le bail non clos et l'état d'accord `PENDING`, la mise à jour est conditionnelle
  à cet état (409 sinon). Effet : l'état, la date, la voie (`OWNER_PORTAL`) et la note sont
  enregistrés sur le dossier, une entrée `CONSENT_GRANTED` ou `CONSENT_REFUSED` est écrite dans le
  journal du dossier (voie seulement, sans la note), et les gestionnaires sont prévenus. Le
  passage à la phase judiciaire qui en dépend est tenu par le service du contentieux, hors de cette
  section.
- **Documents.** `getTenantPortalDocumentFile` et `getOwnerPortalDocumentFile`
  (`lib/lease-endings/portal/portal-documents.ts`) ne servent qu'un document `GENERATED`, `FINAL`,
  visible pour ce portail, du bail du locataire ou d'un bien du propriétaire, dans l'agence ;
  envoi en pièce jointe avec `nosniff`. Règle volontaire : pas de blocage dur des documents de
  contentieux dans les portails, la règle est `visible_to_*` (une mise en demeure, visible des deux
  portails, se télécharge par son identifiant et figure dans leurs listes de documents).

Tests : `__tests__/unit/portal-lease-ending.{tenant,owner,owner-legal,documents}.test.ts`,
`portal-documents-visibility.test.ts`, `__tests__/api/portal-no-disk-paths.test.ts`.

### Bail clos : lecture seule

`assertLeaseWritable(client, tenantId, leaseId)` (`lib/lease-endings/lease-guards.ts`) relit
`closed_at` du bail **de l'agence** : bail inconnu ou d'une autre agence = `NotFoundError` (jamais 409) ; bail clos = `AppError` 409 de code `LEASE_CLOSED`. Elle s'appelle en tête de l'écriture,
dans la transaction quand il y en a une. Écritures gardées : dépôt et modification de pièce,
génération de document (`lib/lease-endings/documents/generate.ts`,
`services/document-generation-service.ts`), congés (`services/lease-notices-service.ts`), sorties,
remise des clés et restitution du dépôt (`lib/lease-endings/exit/`,
`services/lease-exit-service.ts`), contentieux, échéanciers et indemnité d'occupation
(`services/legal-cases-service.ts`, `services/payment-plans-service.ts`,
`lib/lease-endings/legal/occupancy-indemnity.ts`), conditions de fin de bail (la modification en
masse refuse un bail clos ligne par ligne, `LEASE_CLOSED` dans `skipped`), cycle de vie
(renouvellement, avenant, résiliation, révision de loyer : `lib/lease-lifecycle/service.ts`),
modification, statut, colocataires et suppression d'un bail (`services/rental-lease-service.ts`),
états des lieux (`lib/lease-inspections/service.ts`), remise en location anticipée, instruction et
accord du portail propriétaire, préavis du portail locataire (par le service des congés).

Exceptions voulues : la **réouverture** n'appelle pas la garde (c'est l'acte qui la lève) ; un
**encaissement** et son affectation restent possibles sur un bail clos (création du paiement, lien
de paiement Mobile Money et sa révocation, affectation) : un paiement reçu doit toujours pouvoir
s'enregistrer. Le test transversal `__tests__/unit/lease-archive.readonly-routes.test.ts` fait deux
choses : un inventaire statique de la pile réelle des routeurs (il échoue si une route d'écriture
n'est pas listée comme gardée, exemptée avec sa raison ou en attente), puis une requête par route
gardée sur un bail clos (409 `LEASE_CLOSED`, aucune écriture ; un bail d'une autre agence reste
404). L'état de ce test et les routes encore sans garde sont en §13.

Clôture, archivage, réouverture (`services/lease-archive-service.ts`) : une transaction par acte,
ligne du bail verrouillée (`SELECT … FOR UPDATE`), contrôle de clôture recalculé **sous le
verrou** (409 `LEASE_NOT_CLOSABLE` avec les motifs de blocage) : la seconde de deux clôtures
simultanées voit `closed_at` et échoue. La réouverture exige un motif de 10 à 1 000 caractères et
conserve qui, quand et pourquoi (`reopened_*`). La conservation est de 10 ans par défaut, réglable
par agence ; **aucune suppression** n'existe : `flagRetentionExpired` et `GET …/leases/retention`
signalent seulement.

### Export du dossier

`GET …/leases/:leaseId/dossier-export` (`controllers/lease-archive-controller.ts`,
`lib/lease-endings/archive/dossier-export.ts`) ; droits `RENTAL_LEASES_VIEW` et
`RENTAL_DOCUMENTS_VIEW`.

- **Flux.** `prepareLeaseDossierExport` fait toutes les validations et lit toutes les métadonnées
  **avant le moindre octet** (bail de l'agence, plafonds, droit de contentieux) ; `pipeTo` écrit
  ensuite l'archive en flux (`archiver`), **un fichier à la fois** en mémoire, sans fichier
  temporaire ni chemin disque dans l'archive. En-têtes : `application/zip`,
  `Content-Disposition: attachment` (nom dérivé du numéro de bail assaini),
  `Cache-Control: private, no-store`, `nosniff`.
- **Plafonds.** 2 000 fichiers et 500 Mo au plus, contrôlés sur les métadonnées avant le flux
  (`size_bytes`) : 413 de code `DOSSIER_TOO_LARGE`. Un garde-fou recompte les octets réellement lus
  pendant le flux ; son dépassement survient après l'envoi des en-têtes, la connexion est alors
  coupée (pas de 413 propre). Journal d'audit : 5 000 lignes au plus (`DOSSIER_MAX_JOURNAL_ROWS`,
  les plus anciennes, sans mention au sommaire). Pas de plafond par fichier propre à l'export (les
  pièces déposées sont bornées à 10 Mo au dépôt).
- **Contentieux.** Sans `RENTAL_LITIGATION_VIEW`, les pièces et documents du contentieux sont
  **filtrés dans la requête** (`nonLitigationDocumentWhere` : ni dossier, ni étape, ni échéancier
  de dossier, ni type propre au contentieux, donc ni le bordereau de transmission ni la fiche de
  suivi) : jamais lus, jamais comptés, jamais nommés au sommaire. Le dossier `08-procedure/`, ses
  tableaux et les lignes du journal d'audit dont le type d'objet ou l'action contient « LEGAL »
  sont absents. Le sommaire n'en dit rien.
- **Noms d'entrées.** Dossiers numérotés fixes (`01-contrat/` à `09-pieces/`) ; le nom d'un fichier
  est dérivé du **type, du numéro et de la date** du document, jamais d'un titre ni d'un nom
  saisi, puis passé par `safeEntryName` : seuls `[A-Za-z0-9._-]` survivent (`/` et `\` deviennent
  `-`), pas de `..`, pas de point ou de tiret en tête ni en queue, jamais vide, longueur bornée,
  préfixe numérique d'unicité, extension prise dans une liste blanche (sinon `.bin`). Aucun nom
  d'entrée ne peut donc contenir un séparateur ni sortir de l'archive (« zip slip »).
- **Contenu.** Les documents annulés (`VOID`) sont exclus (dit au sommaire) ; les photos des états
  des lieux ne sont pas incluses, seul le récapitulatif l'est, avec leur nombre (dit au sommaire) ;
  les fichiers ne sortent que de `getLeaseAttachmentFile` (mêmes contrôles que le téléchargement) ;
  un fichier introuvable est listé « fichier introuvable » au lieu de faire échouer l'export ; le
  sommaire (`00-sommaire.csv` et `.pdf`) est écrit **en dernier** avec l'empreinte SHA-256 de
  chaque entrée, calculée sur les octets réellement écrits. Les tableaux CSV passent par `csvLine`,
  qui neutralise les formules de tableur.
- **Audit.** Une ligne à la fin d'un export abouti (nombre de fichiers, octets, contentieux inclus
  ou non), sans contenu ; un export interrompu n'est pas tracé (§13).

### Ce qui est journalisé

Les actes de la spec écrivent dans le journal d'audit de l'agence (`services/audit-service.ts`) :
dans la transaction de l'écriture quand il y en a une (`recordAuditEvent`), sinon par la file
(`logAuditEvent`). La ligne est construite avec `redactAuditData` (clés sensibles masquées,
`services/audit-entry-builder.ts`) ; les actes faits depuis un portail portent
`actorType: 'PORTAL'`.

| Acte                                                                                                             | Clé et forme dans le code de cette copie                                                                                                                                     |
| ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sortie : ouverture, modification, étape, remise des clés, décompte arrêté, restitution du dépôt, fin, annulation | `LEASE_EXIT_OPENED`, `_UPDATED`, `_STEP_UPDATED`, `_KEYS_HANDOVER`, `_FINAL_STATEMENT_LOCKED` (critique), `_DEPOSIT_REFUND` (critique), `_COMPLETED` (critique), `_CANCELED` |
| Indemnité d'occupation                                                                                           | `LEASE_OCCUPANCY_INDEMNITY_ENABLED`, `_STOPPED`, `_REACTIVATED`                                                                                                              |
| Génération d'un document                                                                                         | `DOCUMENT_GENERATED` (type, numéro, modèle, bail)                                                                                                                            |
| Clôture, archivage, désarchivage, réouverture, export du dossier                                                 | `RENTAL_LEASE_UPDATED`, entité `RENTAL_LEASE`, `payload.kind` : `LEASE_CLOSED`, `LEASE_ARCHIVED`, `LEASE_UNARCHIVED`, `LEASE_REOPENED`, `DOSSIER_EXPORTED`                   |
| Préavis du portail, instruction du propriétaire                                                                  | `RENTAL_LEASE_UPDATED`, `payload.event` : `TENANT_NOTICE_SUBMITTED`, `OWNER_INSTRUCTION`                                                                                     |
| Conditions de fin de bail (une et en masse), réglages de fin de bail, remise en location anticipée               | `RENTAL_LEASE_UPDATED`, `payload.kind` : `ENDING_TERMS`, `ENDING_TERMS_BULK`, `ENDING_SETTINGS`, `LEASE_EARLY_RELISTING_SET` ou `LEASE_EARLY_RELISTING_CLEARED`              |

**Clés dédiées prévues par le lot de raccords R2 (section C de `r2-raccords.md`), ajoutées par ce
lot et absentes de cette copie** : `RENTAL_LEASE_CLOSED` et `RENTAL_LEASE_REOPENED` (critiques),
`RENTAL_LEASE_ARCHIVED`, `RENTAL_LEASE_UNARCHIVED`, `RENTAL_LEASE_DOSSIER_EXPORTED`,
`LEASE_NOTICE_SUBMITTED`, `OWNER_INSTRUCTION_GIVEN`, l'emploi de
`RENTAL_LEASE_ENDING_TERMS_UPDATED` et `RENTAL_LEASE_ENDING_SETTINGS_UPDATED` (déclarées et au
catalogue, mais pas encore écrites : les services écrivent encore `RENTAL_LEASE_UPDATED`), et des
clés pour ce qui n'est pas journalisé aujourd'hui. Tant que ce lot n'est pas fusionné, une
recherche dans le journal par clé ne retrouve ni la clôture ni la réouverture : il faut filtrer
sur `RENTAL_LEASE_UPDATED` et lire `payload.kind`.

**Pas journalisé dans le journal d'audit à la date de rédaction** : les congés (création,
notification, contestation, retrait, effet produit), les dossiers de contentieux (ouverture,
changement de phase, clôture, accord ou refus du propriétaire), les échéanciers, les intervenants.
Le contentieux a son propre journal (`LegalCaseJournalEntry`, lu par
`GET …/legal-cases/:caseId/journal` avec `RENTAL_LITIGATION_VIEW`), où figurent les accords du
propriétaire ; il n'est pas le journal d'audit de l'agence. **Aucune lecture n'est tracée** : ni la
consultation ni le téléchargement d'une pièce ou d'un document (agence ou portail) ; seul l'export
complet l'est.

Charge utile : des identifiants, des dates, des montants et des codes, pas de coordonnées.
Exceptions à connaître : la `note` facultative de clôture (1 000 caractères) et le `reason` de
réouverture sont du texte libre saisi par l'utilisateur et sont écrits dans la charge utile ;
`ENDING_SETTINGS` porte les réglages complets de l'agence ; `ENDING_TERMS_BULK` porte la liste des
identifiants de baux ; `OWNER_INSTRUCTION` porte le numéro de bail et le choix, **pas** la note du
propriétaire. L'export du dossier reprend le libellé de l'acteur de chaque ligne du journal
d'audit exporté (« Plateforme » pour un super-administrateur), sans charge utile ni adresse IP.

### Isolation, concurrence et tâche quotidienne

- **Agence.** `tenantId` (ou `tenant_id`) figure dans chaque `where` des services et des
  portails ; les contrôleurs de pièces, d'archivage et de sortie lisent l'agence dans
  `req.tenantContext` (posé par `requireTenantAccess`), jamais dans `req.params`. Un identifiant du
  corps ou du chemin (bail, congé, sortie, étape, dossier, échéancier, pièce) est relu dans
  l'agence et, pour un enfant, dans le bail : une référence d'une autre agence lève la même
  `NotFoundError` qu'un objet inexistant (`utils/tenant-ownership.ts`, par exemple
  `assertBelongsToTenant` dans la source de signature `rental-document.ts`). Toute lecture d'un
  utilisateur passe par un `select` explicite.
- **Test de bout en bout.** `__tests__/integration/isolation.test.ts`, bloc « Spec 053 : fin de
  bail et expulsion » (`npm run test:isolation`, base dédiée `DATABASE_URL_TEST`) : A contre B sur
  les baux clos (fiche, contrôle, clôture, archivage, réouverture, export), la conservation, les
  congés, sorties, dossiers, intervenants, échéanciers, pièces déposées et documents générés, les
  références croisées, les droits (réouverture sans `TENANT_SETTINGS_EDIT` : 403 ; export sans
  `RENTAL_LITIGATION_VIEW` : pas de `08-procedure/` ; sans `RENTAL_DOCUMENTS_VIEW` : 403) et le
  bail clos qui refuse toute écriture, avec des témoins de A pour prouver que le 404 n'est pas une
  route absente. Les cas des lots 1, 7 et 8 (tableau et calendrier, portails, remise en location)
  sont prévus par R2 (section F) et absents de cette copie.
- **Concurrence.** Les écritures sensibles prennent la ligne du bail en `FOR UPDATE` (clôture,
  archivage, désarchivage, réouverture, ouverture de sortie, remise des clés, restitution du dépôt,
  remise en location anticipée) ; les transitions de congés d'un même bail passent par un verrou
  consultatif transactionnel (`withLeaseNoticeLock`, clé `lease-notice-effect:<agence>:<bail>`) ;
  la référence d'un dossier de contentieux est allouée sous un verrou consultatif par agence
  (`legal-case-ref:<agence>`) ; l'instruction et l'accord du propriétaire sont des écritures
  conditionnelles. Les scénarios simultanés sur une vraie base PostgreSQL sont dans
  `__tests__/integration/lease-endings-concurrency.db.test.ts` (lot R3, fusionné sur la branche
  d'intégration, absent de cette copie) ; leur résultat n'est pas repris ici.
- **Tâche quotidienne** (`jobs/lease-endings-job.ts`, 6 h UTC). Un verrou distribué
  (`withJobLock('lease-endings', 1 h)`, table `job_locks`) évite l'exécution double entre
  instances. Les agences actives dont l'abonnement ouvre la gestion locative (en mode `enforce`)
  sont traitées **une à une**, chacune dans son contexte d'agence (`runWithTenantContext`) ; chaque
  passe est isolée : une erreur est journalisée et comptée, sans arrêter les suivantes ni les
  agences suivantes. Les passes qui écrivent sur un bail appellent la garde de bail clos
  (`process-lease-terms.ts`, `apply-effective-notices.ts`, `occupancy-indemnity.ts`).

## 13. Points ouverts

Ce qui suit n'a pas pu être vérifié comme couvert dans le code au moment
de la rédaction, ou est un point explicitement documenté comme non traité
ailleurs dans le dépôt — à ne pas présenter comme résolu. Les points corrigés
par l'audit du 2026-11-09 sont décrits dans les sections 3, 4, 5, 8 et 9, et leur
bilan dans [AUDIT_SECURITE_2026-11-09.md](AUDIT_SECURITE_2026-11-09.md). Ceux de
l'audit du 2026-11-30 (accès support borné à l'agence, « Mes demandes », groupe
WhatsApp, newsletter, dépôt de garantie, XML brut, chemins de l'assistant) sont
décrits en §7, §12 et §12 quinquies, et leur bilan dans
[AUDIT_SECURITE_2026-11-30.md](AUDIT_SECURITE_2026-11-30.md) ; ce qui reste ouvert
après ce second audit est dans la sous-section « Audit du 2026-11-30 » ci-dessous.

### Authentification et sessions

- **Pas d'authentification multifacteur (MFA/TOTP)**, même pour un SUPER_ADMIN.
  Chantier à part (migration, interface, risque de verrouillage), différé.
- **Pré-détournement de compte (AUTH-09).** `verifyEmail` ne révoque ni mot de
  passe ni session déjà posés avant la vérification : quelqu'un qui s'inscrit avec
  l'adresse d'un tiers avant lui garde son mot de passe sur le compte. Seule
  mitigation en place : la connexion Google d'un compte non vérifié ou jamais
  connecté (`lastLoginAt` nul) efface le `passwordHash` existant
  (`config/passport.ts`). Refonte du flux d'inscription à faire.
- **Verrou de connexion et limiteurs de débit en mémoire, par processus**
  (`services/login-throttle-service.ts`, `middleware/rate-limit-middleware.ts`) :
  remis à zéro à chaque redémarrage, plafonds multipliés par le nombre
  d'instances de l'API. Sans conséquence tant qu'il n'y a qu'une instance par
  pile. Une attaque distribuée sur de très nombreuses IP n'est freinée que par le
  verrou global escaladant (15 s puis doublé à chaque tranche de 50 échecs,
  5 minutes au plus) : c'est un frein, **sans verrou durable**. Les paires sûres
  (30 jours) sont elles aussi en mémoire : après un redémarrage, le titulaire
  redevient soumis au verrou global jusqu'à sa prochaine connexion réussie.
- **Rejeu d'un jeton de rafraîchissement dans le délai de grâce.** Un jeton volé
  rejoué moins de 15 s après la rotation légitime reçoit un accessToken (durée
  `JWT_EXPIRES_IN`), sans jeton de rafraîchissement (§3). Le lien de famille
  entre jetons, qui le fermerait, exige une migration.
- **Usurpation d'un collègue par un gestionnaire.** Un `TENANT_MANAGER`
  (`USERS_EDIT`) peut imposer un mot de passe à un membre non administrateur dont
  le compte n'est pas partagé, s'y connecter, puis lui donner un rôle non
  administrateur. Comportement préexistant ; le réserver aux administrateurs est
  une décision produit.
- **E-mail à partie locale accentuée.** `normalizeEmailForSmtp`
  (`services/email-service.ts`) retire les accents de la partie locale :
  `josé@exemple.ci` part vers `jose@exemple.ci`, qui peut être une autre boîte.
  Refuser une partie locale non ASCII, ou envoyer l'adresse intacte avec
  SMTPUTF8.
- **`express.json` et `express.urlencoded` globaux à 10 Mo** (`app.ts`) : le
  plafond est large pour toutes les routes qui n'ont pas de parseur propre
  (certaines routes publiques ont le leur, de 1 à 4 Ko). La migration vers Zod 4,
  qui corrige un déni de service mémoire de Zod 3, n'est pas faite.
- **Pas de limiteur de débit dédié aux dépôts de fichiers** : seuls le plancher
  global (1000 requêtes par 15 minutes et par IP) et les limites propres de
  multer (taille, nombre de fichiers) s'appliquent aux routes d'upload.
- **Pas de blocage par la CSP.** La `Content-Security-Policy-Report-Only` du nginx
  embarqué ne bloque rien et ne remonte nulle part (ni `report-uri` ni
  `report-to`) : les violations ne se lisent que dans la console du navigateur.
  L'API garde sa propre CSP bloquante (Helmet). Avant de la passer en
  `Content-Security-Policy` (mode bloquant), la politique actuelle bloquerait des
  usages réels ; prérequis relevés par le contre-audit du 2026-11-10 :
  `frame-src blob:` (aperçus PDF de `PublicSigningFlow.tsx` et
  `PrintReceiptsModal.tsx`) ; `connect-src https://photon.komoot.io`
  (`services/photon-service.ts`) et l'hôte LiveKit en `https:` (le client
  LiveKit fait aussi des requêtes HTTPS, `wss:` ne suffit pas) ;
  `img-src https://lh3.googleusercontent.com` (avatar d'un compte Google) ; le
  script en ligne de `public/hors-ligne.html` à sortir dans un fichier (ou à
  autoriser par empreinte) ; `frame-ancestors 'self'` ; une adresse
  `report-uri`/`report-to` pour observer avant de bloquer. Aucun besoin
  d'`unsafe-eval` relevé.
- **HSTS à poser aux vhosts.** `Strict-Transport-Security` n'est posé par aucun
  fichier actif du dépôt (seule la consigne figure en commentaire dans les
  vhosts) : il se pose à la main dans le bloc 443 de chaque vhost de l'hôte (§9),
  faute de quoi il manque.
- **Signature et filtrage IP des IPN PaySecureHub** — non implémentés,
  documenté comme tel dans `docs/integrations/paysecurehub.md` (§6).
- **Mode réel PaySecureHub** — signalé comme non validé en mémoire de
  session de l'équipe ; ce document ne porte que sur le mode simulateur et
  le contrat d'API tel que lu dans le code. Un paiement confirmé par le
  prestataire **sans montant** n'est plus encaissé : il passe en `REVIEW`
  (`lib/payment-gateway/checkout-core.ts`, `services/platform-payment-service.ts`).
  Si le mode réel omet systématiquement le montant, tout paiement partira en revue.
  En location, une tentative en REVIEW pour montant ou devise absents est
  revérifiée automatiquement par la tâche de réconciliation pendant 48 heures
  après sa création (`reconcilePendingCheckouts`, `lib/payment-gateway/checkout.ts`) ;
  au-delà, son motif est marqué et elle reste en vérification manuelle, sans
  bouton de décision côté agence. Un paiement de plateforme en REVIEW sans
  montant (`services/platform-payment-service.ts`) n'est pas concerné par cette
  revérification et peut connaître la même impasse (non vérifié en détail).
- **Mode de la tentative de paiement de copropriété non enregistré.**
  `SyndicOnlineCheckout` ne porte pas le mode (réel ou simulateur) de la
  tentative : la réconciliation interroge le prestataire selon le mode courant de
  la configuration. Sur le staging, où le simulateur est disponible, basculer la
  configuration pourrait faire valider par le simulateur une tentative réelle.
  Corriger exige une migration.

### Isolation multi-tenant

- **`TENANT_GUARD_MODE=warn` et `SUBSCRIPTION_ENFORCEMENT=warn`** —
  `make-env.sh` livre ces valeurs dans les deux environnements : tant qu'on ne
  passe pas à `enforce` (d'abord sur le staging), l'extension Prisma d'isolation
  journalise sans bloquer, et les quotas d'abonnement ne sont pas appliqués.
  `deploy.sh` avertit si `TENANT_GUARD_MODE` n'est pas `enforce`, sans rien
  changer : le passage à `enforce` est une décision de l'opérateur, après revue
  des journaux. L'extension ne couvre de toute façon pas `SyndicateLot`,
  `ChargeCall`, `$queryRaw` ni les `connect`/`include` imbriqués (§4).
- **`lockFundsTx` sans `tenantId`** (`lib/syndics/fund-credits.ts`) :
  `SELECT … FOR UPDATE` sur `syndicate_funds` par identifiant seul, sans filtre
  d'agence. Les appelants reçoivent des identifiants déjà vérifiés ; le verrou
  lui-même n'a pas de filtre. Même constat pour `lib/lease-lifecycle/period-overlap.ts`
  et `lib/signature/events.ts` (`FOR UPDATE` sans agence).
- **Dernier administrateur d'agence.** `disableMember` refuse (409) l'auto-désactivation et la désactivation du
  dernier administrateur actif (`TENANT_ADMIN`, membre ACTIF, compte actif) ; `updateMemberRoles` refuse de lui retirer
  le rôle. La règle est rejouée dans la transaction sous un verrou consultatif par agence (`pg_advisory_xact_lock`) :
  deux changements simultanés ne peuvent plus laisser l'agence sans administrateur. Les autres chemins qui
  suppriment un administrateur (désactivation du compte utilisateur au niveau plateforme, suspension de l'agence)
  ne sont pas couverts par cette règle.
- **Membre désactivé resté client.** `requireTenantAccess` (`middleware/tenant-middleware.ts`) laisse encore
  passer, comme client, un membre DISABLED qui est aussi `TenantClient` de l'agence. Il n'exerce aucune
  permission d'agence (§4, statut de l'appartenance) et n'atteint pas la gestion des membres
  (`requireTenantCollaborator`), mais le refus n'est pas fait à l'entrée.
- **Liaisons croisées antérieures aux correctifs.** Les correctifs empêchent d'écrire un conteneur parent, un
  lot de copropriété ou un propriétaire d'une autre agence ; ceux déjà écrits ne sont pas corrigés. Inventaire
  en lecture seule : `npm run ops:list-cross-tenant-links -w @immotopia/api` sur un poste,
  `node dist/scripts/list-cross-tenant-links.js` dans le conteneur `api` d'un serveur (RUNBOOK).

### Fichiers

- **Nom d'entrée DOCX.** `utils/docx-limits.ts` lit le nom des entrées de l'archive
  en `latin1` ; PizZip peut lire un nom Unicode du champ d'extension `0x7075`.
  Sans effet connu sur la sécurité (les noms utiles sont en ASCII), mais les deux
  lectures ne sont pas identiques.
- **Fichiers antérieurs au correctif.** Un média de bien déposé avant le contrôle
  du type réel peut porter une extension hors liste blanche : il répond 404 sur
  `/uploads` (l'inventaire est dans le RUNBOOK), mais reste sur le disque.
- **Pas de limiteur dédié aux téléversements** : voir « Authentification et
  sessions » ci-dessus.

### Exploitation et infrastructure

- **Sauvegardes de la production** — les scripts existent
  (`infra/scripts/backup.sh`, `restore-check.sh`) mais n'ont jamais tourné sur
  le serveur : copie hors serveur, cron et restauration réelle restent à
  éprouver avant toute donnée réelle. Les sauvegardes sont **en clair** et
  contiennent toutes les données personnelles de la production : les chiffrer hors
  serveur (remote rclone chiffré recommandé) et en restreindre l'accès. Aucune
  alerte n'avertit d'un échec de sauvegarde ; `deploy.sh prod` refuse sans dump de
  moins de 24 heures, mais ne contrôle que l'existence d'un fichier récent, pas
  sa validité. Les copies `rclone` ne connaissent ni rotation (la copie hors
  serveur n'est jamais purgée) ni contrôle du type de remote (rien ne vérifie
  qu'il est de type `crypt`). Voir [DEPLOIEMENT.md](../workflows/DEPLOIEMENT.md).
- **Staging accessible publiquement** avec le panneau de comptes de démonstration
  (comptes d'agence uniquement, sans compte de la plateforme) et le simulateur de
  paiement (`app.immotopia.cloud`). L'en-tête `X-Robots-Tag` évite l'indexation,
  pas l'accès. À envisager : `auth_basic` ou une liste d'adresses IP dans le
  vhost du staging.
- **Secrets visibles de l'intérieur de l'hôte** — le fichier de secrets alimente
  l'environnement des conteneurs : `docker inspect` et `docker exec` les affichent
  à tout membre du groupe `docker` de l'hôte.
- **Postgres de la production publié sur `127.0.0.1:5437` sans usage** : tous les
  scripts passent par `docker exec`, aucun par ce port. Surface locale inutile, à
  retirer par un override Compose propre à la production.
- **Images de base flottantes** (`node:22-alpine`, `nginx:1.27-alpine`,
  `postgres:16-alpine`, `alpine`) : référencées par étiquette, pas par digest ;
  leur contenu peut changer à un `--pull` sans qu'un fichier du dépôt change. Le
  passage à Node 22 n'a pas été éprouvé par un `docker build` complet, et le
  `package-lock.json` a été régénéré sous Node 24 / npm 11 : `npm ci` et
  `docker build` sous Node 22 restent à valider.
- **Dépendances vulnérables restantes.** Le dernier `npm audit` relevé (lot
  « infra et dépendances » du 2026-11-09, recompté par le contre-audit du
  2026-11-10) porte sur 1 critique, 3 élevées et 4 modérées, qui relèvent de
  montées majeures non faites. La critique (`tar`, tiré par `@mapbox/node-pre-gyp`
  via `bcrypt` 5) ne joue qu'à l'installation : bcrypt 6 la retirerait, à
  recompiler et tester sous Alpine. Restent `nodemailer`, `zod`, `exceljs`,
  `uuid`, `react-router`. À relancer avant toute mise en production. Relevé du
  chantier du 2026-11-30 (`npm audit --omit=dev`, d'après son bilan) : 0 critique
  et 4 élevées, toutes en montée majeure déjà différée (nodemailer 10, zod 4) ou
  sur un chemin non emprunté (`pptxgenjs` → `image-size`) ; modérées : react-router 7,
  exceljs/uuid, i18next ; en développement seulement : vitest 2 (critique), vite 6,
  minimatch. Chiffres non rejoués pour cette documentation.
- **Comptes de démonstration d'agence** : `dev-accounts.ts` liste encore les
  comptes d'agence de démonstration, visibles dans le bundle du staging : trois
  adresses Gmail d'apparence réelle (dont un `TENANT_ADMIN`) et douze agences de
  pack à mot de passe commun (un `TENANT_ADMIN` chacune). Fermer le staging les
  protège ; remplacer les adresses Gmail par des adresses
  `@packs.immotopia.test` suppose de changer les comptes réels du staging et les
  seeds, avec accord.
- **Journal d'erreurs nginx non masqué.** Le masque de jeton ne s'applique qu'aux
  journaux d'accès. Quand l'API est injoignable (502, délai), `error_log` écrit la
  ligne de requête complète, jeton compris (constaté le 2026-11-10 sur
  `nginx:1.27-alpine`) : rotation courte et lecture réservée à root. Le masque
  des journaux d'accès lui-même ne couvre pas un nom de paramètre contenant autre
  chose que des lettres, `_` et `.` (`x-token=`, `token[]=`), ni un nom encodé en
  `%`, et laisse en clair les paramètres au-delà du troisième `…token=` d'une URL.
- **Durcissement des conteneurs incomplet.** `no-new-privileges` et `pids_limit`
  (512 pour l'API, qui lance LibreOffice ; 256 pour le web) sont posés dans
  `infra/compose/docker-compose.prod.yml` ; `cap_drop`, limites mémoire/CPU et
  image nginx non privilégiée ne le sont pas.

### Audit du 2026-11-30

Rapport : [AUDIT_SECURITE_2026-11-30.md](AUDIT_SECURITE_2026-11-30.md).

- **Conversations de l'assistant conservées sans durée limite (A5-06).** Questions, réponses,
  artefacts et fichiers importés restent en base tant que l'utilisateur ne supprime pas la
  conversation (§12) ; le super-admin lit des extraits (300 caractères au plus) et les
  commentaires des avis. Décision du 2026-11-30 (H4) : pas de purge automatique. À rouvrir si
  une durée de rétention est fixée (voir aussi « Organisation »).
- **Historique git du dépôt public.** Y restent, malgré leur retrait de l'arbre : une
  proposition commerciale adressée à un prospect, le lien d'invitation du groupe WhatsApp, et
  un hash et un mot de passe de test (ancien `create-tenant-user.sql`, script de la spec 009).
  Purge par réécriture de l'historique et poussée forcée : action du propriétaire. Régénérer le
  lien d'invitation du groupe dans WhatsApp est plus sûr que de compter sur la purge.
- **Comptes de démonstration à mot de passe connu**, rattachés à des adresses d'apparence réelle
  dans des scripts suivis (`apps/web/src/dev/dev-accounts.ts`,
  `packages/api/scripts/fix-demo-login-account.cjs`, `seed-quick-login-users.ts`) : changer
  ces mots de passe sur le staging et la production s'ils y existent (voir aussi « Comptes de
  démonstration d'agence » ci-dessus).
- **Groupe WhatsApp : configuration à poser.** Sans `WHATSAPP_GROUP_ALLOWED_TENANT_IDS`, la
  fonction est coupée pour toutes les agences (§7). Le lien et la destination du groupe restent
  globaux à la plateforme, partagés par les agences listées : ne lister que des agences qui
  acceptent de partager ce groupe.
- **Modèles de documents à XML brut.** Un modèle d'agence qui contiendrait `{{@…}}` est refusé à
  la génération : lancer `ops:list-rawxml-templates` au déploiement (§7).
- **Points à arbitrer par le produit** : alerte de stock marquée traitée avec la seule permission
  de lecture (`finance-stock-pilotage-routes.ts:40-44`) ; signature et cachet des agences
  mandantes lisibles avec `SYNDIC_VIEW` (`document-branding-routes.ts:68-70`) ; accès du
  locataire à ses documents sans limite de durée après la fin du bail.
- **Points à surveiller** : notifications internes relues par la passerelle de l'assistant
  (contenu rédigé par un collègue lu comme donnée ; la confirmation humaine reste la barrière) ;
  webhook WhatsApp non-Twilio sans signature (le handler ne fait que journaliser) ; campagne de
  newsletter restant en `SENDING` si la boucle d'envoi échoue en cours de route (préexistant) ;
  oracle de temps résiduel de l'inscription à la newsletter (inhérent au double opt-in) ;
  détection du XML brut des modèles de documents, qui dépend de la structure interne de
  docxtemplater (nœud `rawxml` du modèle compilé) : la revérifier à chaque montée de version
  (un test balaie les 12 modèles livrés).
- **Trace de l'accès support : une ligne en vol peut se perdre.** Les événements
  `IMPERSONATION_*` sont écrits directement, hors de la file mémoire ; un arrêt brutal du
  processus pendant une écriture en vol perd cette ligne (§12 quinquies).
- **`server_tokens off` à poser dans le nginx de l'hôte** : posé et contrôlé dans le nginx
  embarqué (`spa.conf`, `check-infra.sh`), pas dans les vhosts de l'hôte, hors dépôt.
- **Tests non exécutés** pour ce chantier : `npm run test:isolation` (base réelle), courses sur
  PostgreSQL réel (verrous consultatifs de l'ouverture d'un accès support et du paiement en
  ligne du portail), et tout parcours dans un navigateur (en particulier le parcours à l'écran
  d'une cible d'accès support cliente d'une agence et membre d'une autre).
- **Déjà différés par l'audit du 2026-11-09 et inchangés** : MFA, refonte de l'inscription
  (AUTH-09), CSP bloquante, HSTS à l'hôte, signature des IPN, `TENANT_GUARD_MODE=enforce`.

### Fin de bail, contentieux et archivage (spec 053)

Constaté dans le code de la copie de travail de la spec 053 (lots 0 à 8, avant le lot de raccords
R2) ; détail des mesures en §12 sexies.

- **Bail clos : gardes et test transversal incomplets.** Sans `assertLeaseWritable` :
  `generateDocument` et `updateDocumentStatus` (`services/rental-document-service.ts:74` et `:204`,
  routes `/rental/documents`) et `PUT …/leases/:leaseId/management-terms`
  (`lib/rental-fees/terms-service.ts:187`, route absente du test transversal). Le test
  `__tests__/unit/lease-archive.readonly-routes.test.ts` compte 14 entrées `pending`
  (`test.failing`, dont plusieurs devenues périmées car la garde existe depuis, et donc rouges
  attendues) : tant que R2 ne les passe pas en `guarded`, le filet est partiellement ouvert.
- **Clés d'audit dédiées absentes, contentieux et congés non journalisés.** Voir la liste de R2
  (section C) en §12 sexies : clôture, archivage, réouverture, export, préavis du portail et
  instruction du propriétaire s'écrivent sous la clé générique `RENTAL_LEASE_UPDATED`
  (`services/lease-archive-service.ts:67`, `lib/lease-endings/archive/dossier-export.ts:981`,
  `lib/lease-endings/portal/tenant-lease-ending.ts:383`,
  `lib/lease-endings/portal/owner-lease-endings.ts:159`) ; congés, dossiers de contentieux,
  échéanciers et intervenants n'écrivent rien dans le journal d'audit de l'agence. L'accord du
  propriétaire n'est tracé que dans le journal du dossier.
- **Texte libre dans la charge utile d'audit.** La note de clôture et le motif de réouverture
  (`services/lease-archive-service.ts:154` et `:235`) sont copiés dans le journal d'audit : ils
  peuvent contenir des données personnelles saisies librement.
- **Export du dossier.** (1) Le plafond de 500 Mo n'est contrôlé avant le flux que sur
  `size_bytes` ; un dépassement constaté pendant le flux coupe la connexion après l'envoi des
  en-têtes, sans 413 (`lib/lease-endings/archive/dossier-export.ts:940`). (2) Pas de plafond par
  fichier avant lecture : tout fichier est lu entièrement en mémoire (`:994`).
  (3) Au-delà de 5 000 lignes, le journal garde les plus **anciennes** (`:767`) et le sommaire
  n'en dit rien. (4) Un export interrompu n'est pas tracé, et la trace d'un export abouti est
  écrite après coup, hors transaction. (2) et (3) sont prévus par R2 (section E, point 8).
- **Contrôles de fichiers déposés.** Pas d'analyse antivirale sur les pièces (PDF, DOC, DOCX, images,
  TIFF) ; `file_hash` est enregistré mais n'est pas revérifié au téléchargement ni à l'export
  (`lib/lease-endings/attachments.ts`, `getLeaseAttachmentFile`). L'indicateur `visible_to_tenant` /
  `visible_to_owner` d'une pièce déposée est accepté et enregistré, mais aucun portail ne sert
  encore de pièce déposée : il n'a aucun effet, ce qu'une interface pourrait laisser croire.
- **Filtre « contentieux » des routes génériques plus étroit que celui de l'export.**
  `services/rental-document-service.ts:32` et `controllers/document-generation-controller.ts` ne
  filtrent que `legal_case_id` ; l'export exclut aussi l'étape, l'échéancier de dossier et les
  deux types propres au contentieux (`nonLitigationDocumentWhere`). L'écart ne joue que pour un
  document rattaché à un échéancier de dossier ou à une étape sans `legal_case_id` propre : il reste
  alors lisible avec `RENTAL_DOCUMENTS_VIEW` seulement.
- **Documents de contentieux visibles des portails.** Décision du chantier : la règle est
  `visible_to_*`, sans blocage dur. Une mise en demeure est visible du locataire et du propriétaire
  dès sa génération (`doc-type-registry.ts`) ; à relire avec l'utilisateur avant la mise en
  service. Voisin : `services/tenant-portal-service.ts:588` liste les documents `status != VOID`
  (remplacés compris), là où les autres listes de portail exigent `FINAL`.
- **Préavis en ligne.** Le limiteur (5 par heure et par compte) est en mémoire, par processus
  (voir « Authentification et sessions »). Un échec d'enregistrement de la pièce jointe ou de
  l'accusé de réception est seulement journalisé : le locataire ne l'apprend pas
  (`lib/lease-endings/portal/tenant-lease-ending.ts:323` et `:346`) ; R2 (section D) ajoute un
  champ de réponse.
- **Repli sur `req.params.tenantId`** dans cinq contrôleurs de la spec 053
  (`lease-ending-documents-controller.ts:67`, `lease-notices-controller.ts:33`,
  `legal-cases-controller.ts:57`, `lease-inspection-controller.ts:23`,
  `lease-lifecycle-controller.ts:13`). `requireTenantAccess` pose le contexte avant eux, le repli
  ne joue donc pas aujourd'hui ; R2 (section E, point 5) le retire.
- **Verrous.** Ligne du bail et verrous consultatifs éprouvés avec Prisma simulé ; les scénarios
  simultanés sur vraie base (`lease-endings-concurrency.db.test.ts`, lot R3) sont livrés sur la
  branche d'intégration mais non rejoués ici. Pas de verrou consultatif par bail pour les écritures
  de contentieux, de pièces et de documents : elles se protègent par `assertLeaseWritable` et par
  des écritures conditionnelles seulement.
- **Cadre légal à valider.** Délais, références d'articles et modèles de documents viennent de
  copies non officielles des textes (spec 053, « Limites connues », `research.md` point 6) : une
  relecture juridique est nécessaire avant de présenter un modèle comme un acte. La conservation de
  10 ans d'un bail clos est une hypothèse (H10), réglable par agence, sans suppression automatique ;
  aucune purge n'existe, donc la politique de conservation des données personnelles de la section
  « Organisation » reste ouverte pour ces dossiers.

### Organisation

- **Procédure formelle de réponse à incident** (astreinte, notification
  aux agences, obligations réglementaires locales) — aucun document dédié
  trouvé dans le dépôt ; la section 11 ci-dessus est une conduite par
  défaut, pas une procédure validée.
- **Politique de conservation / suppression des données personnelles**
  (droit à l'oubli, durée de rétention des pièces jointes de portail et des
  conversations de l'assistant, §12) — aucun mécanisme dédié trouvé dans le
  code à la date de rédaction.
