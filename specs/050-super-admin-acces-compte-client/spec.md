# Spec 050 — Accès support du super-admin au compte d'un client

## But

Pour déboguer, le super-administrateur de la plateforme se connecte au compte d'un
utilisateur client et voit l'application exactement comme lui : membres d'agence et
clients des portails (locataire, propriétaire, copropriétaire), qui partagent tous le
modèle `User`.

## Décisions

- **Lecture seule stricte** : toute méthode autre que GET/HEAD/OPTIONS est refusée.
- **Portails inclus** : membres (`Membership` active) et clients de portail (`TenantClient`
  de l'agence : RENTER, OWNER, CO_OWNER, ou compte ouvert au portail copropriétaire via
  `details.syndicCoOwnerContactIds`). Les acheteurs (sans portail) ne sont pas proposés.
- **Journal de plateforme seulement** : visibilité `PLATFORM_ONLY`, aucune notification,
  l'agence ne voit rien.
- **Durée 30 minutes** (`IMPERSONATION_DURATION_MS`), sans renouvellement.
- **Motif obligatoire** : 10 à 500 caractères, conservé dans la session et le journal.

## Modèle

`ImpersonationSession` (table `impersonation_sessions`, niveau plateforme, aucune relation) :
`impersonatorUserId`, `targetUserId`, `originTenantId` (agence d'où l'accès est lancé,
informatif), `reason`, `startedAt`, `expiresAt`, `endedAt`, `endReason`
(`STOPPED | EXPIRED | LOGOUT | REVOKED`), `ipAddress`, `userAgent`.

## API

| Route                                            | Garde                                                          | Rôle                                                                                                                                                             |
| ------------------------------------------------ | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/admin/impersonation/targets?tenantId=` | `PLATFORM_TENANTS_VIEW` + super-admin                          | Comptes proposés : `{ userId, email, fullName, kind, roleLabel, isActive, canImpersonate, reason? }`, `kind` = `MEMBER                                           | TENANT_CLIENT | OWNER | COOWNER` |
| `POST /api/admin/impersonation`                  | `PLATFORM_TENANTS_EDIT` + super-admin + limiteur (10 / 10 min) | Corps strict `{ targetUserId, tenantId, reason }`. Remplace le cookie `accessToken` ; réponse `{ sessionId, expiresAt, target }`                                 |
| `POST /api/auth/impersonation/stop`              | authentifié                                                    | Clôt (`STOPPED`), trace, restaure la session du super-admin via son cookie `refreshToken`. Réponse `{ returnTo }` ; échec de restauration : cookies effacés, 401 |
| `GET /api/auth/me`                               | authentifié                                                    | Ajoute `impersonation: null \| { sessionId, expiresAt, readOnly, tenantId, impersonator }` ; `user` est la cible                                                 |

Refus du démarrage : cible inexistante (404), sans lien avec l'agence (404, même réponse),
inactive (400), compte de plateforme (403), soi-même (400), appelant déjà en accès support (403).
Chaque refus est tracé `IMPERSONATION_DENIED`.

## Règles de sécurité

- Jeton d'accès `{ userId: cible, email, globalRole: cible, impersonatorId,
impersonationSessionId, readOnly: true }`, 30 min. Le cookie `refreshToken` reste celui du
  super-admin ; aucun refresh token n'est créé pour la cible ; `lastLoginAt` de la cible
  n'est pas modifié.
- `authenticate` et `optionalAuthenticate` relisent la session à chaque requête : ouverte,
  non expirée, initiateur toujours `SUPER_ADMIN` actif, cible active et toujours compte
  client (`globalRole` `USER` : une cible promue pendant l'accès le révoque). Sinon 401 et
  clôture (`EXPIRED` ou `REVOKED`).
- Écritures : 403 `IMPERSONATION_READ_ONLY`, sauf `POST /api/auth/impersonation/stop` et
  `POST /api/auth/logout` (qui clôt la session en `LOGOUT` ; une panne de cette clôture
  n'empêche jamais la révocation du refresh token du super-admin). Toute identité passe par
  ces deux middlewares : portails, uploads, routes IA en SSE (POST) sont couverts.
- Audit : `IMPERSONATION_STARTED` (critique, écrit dans la transaction de création),
  `IMPERSONATION_ENDED`, `IMPERSONATION_DENIED`, `IMPERSONATION_REQUEST` ; scope PLATFORM,
  visibilité PLATFORM_ONLY, catégorie SECURITY. Pendant l'accès, l'acteur d'audit est le
  super-admin (`"<email> (accès support : <email cible>)"`), tout événement écrit est forcé
  en `PLATFORM_ONLY` (`audit-entry-builder`), y compris les téléchargements, et sa charge
  utile porte `impersonationSessionId`.
- Navigation : chaque requête authentifiée par un jeton support valide écrit, à la fin de la
  réponse, une ligne `IMPERSONATION_REQUEST` (`entityId` = session ; charge utile : méthode,
  chemin normalisé — identifiants remplacés par `:id`, sans chaîne de requête ni corps — et
  statut HTTP ; `outcome` `DENIED` sur un 401/403, refus de lecture seule compris). File
  asynchrone du journal : jamais d'échec ni d'attente de la requête. Seuls les compteurs de
  badges relus en boucle (`GET …/unread-count`, toutes les 30 s) ne sont pas tracés.
- Les sessions laissées ouvertes sont clôturées `EXPIRED` à chaque nouveau démarrage. Ce
  ménage tourne pendant la requête d'un tiers : sa trace est écrite sans IP, navigateur ni
  requestId.
- `POST /api/auth/refresh` ne remplace jamais un accès support : si le cookie `accessToken`
  est un jeton support valide dont la session est encore ouverte, réponse 409
  `IMPERSONATION_ACTIVE` sans rotation ni écriture de cookie (autre onglet admin, minuteur).
  Si ce jeton est expiré ou illisible mais porte une session, celle-ci est close en
  `EXPIRED` seulement lorsque le refresh token présenté appartient à son initiateur, puis le
  rafraîchissement se déroule normalement. Les sessions échues sont aussi balayées à ce moment
  (sans jamais faire échouer le rafraîchissement, et sans reprendre l'IP, le navigateur ni le
  requestId de l'utilisateur qui rafraîchit). Côté web, le 409 déclenche une relecture de
  `/auth/me` (bandeau « lecture seule ») : ni déconnexion ni boucle ; un 401 sur un flux SSE
  pendant l'accès support quitte l'accès sans rafraîchir.
- `POST /api/auth/impersonation/stop` vérifie, dans `refreshAccessToken` (option
  `expectedUserId`), que le refresh token appartient à l'initiateur AVANT toute rotation : le
  jeton d'un tiers n'est jamais touché (401, cookies effacés).
- Audit : un `actorUserId` passé explicitement (la cible, `req.user.userId`) ne remplace pas
  le super-admin ; acteur, libellé et type restent ceux de l'accès support, la cible est
  conservée dans le payload (`supportTargetUserId`).

## Hors périmètre

Écriture sous l'identité du client, notification de l'agence ou du client, accès support
aux comptes de plateforme, renouvellement, tâche planifiée de clôture, écran de consultation
des sessions. Les GET qui écrivent ne sont pas neutralisés : leurs traces d'audit sont
réservées à la plateforme (les compteurs de consultation sont des routes publiques par
jeton, hors session).
