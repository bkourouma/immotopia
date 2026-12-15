# Spec 053 — Contrats d'API

Date : 2026-12-14
Statut : conception technique, contrat figé au lot 0
Voir aussi : [data-model.md](data-model.md), [plan.md](plan.md).

Le lot 0 déclare **toutes** les routes ci-dessous (gardes comprises) et écrit les services web
typés à partir de ce document. Un lot qui découvre un écart s'arrête et le signale au Pilote :
il ne modifie ni le fichier de routes ni le service web d'un autre domaine.

## 0. Conventions communes

**Montage.** Chaque fichier de routes 053 est monté par `app.use('/api', router)` et pose ses
gardes **avec le chemin** (motif de `routes/lease-lifecycle-routes.ts`) :
`guard = (p) => [authenticate, requireTenantAccess, requirePermission(p)]`. Jamais de
`router.use` nu sur un routeur monté à `/api`. Préfixe d'agence noté `R` :
`/tenants/:tenantId/rental` (URL complète `/api/tenants/:tenantId/rental/...`).

**Portails.** `/api/portal/tenant/...` (`authenticate`, `requireTenantPortalAccess`,
contexte `req.tenantPortal = { leaseId, tenantClientId, tenantId, readOnly }`) et
`/api/portal/owner/...` (`authenticate`, `requireOwnerPortalAccess`, contexte
`req.ownerPortal = { tenantClientId, tenantId, propertyIds }`). Un portail ne reçoit jamais
d'identifiant d'agence ; tout objet est relu par `tenantId` du contexte **et** rattachement au
bail du locataire ou aux biens du propriétaire. Objet hors périmètre = 404.

**Fonctionnalité de pack.** Toutes les routes d'agence relèvent de `RENTAL` par la règle
`/rental` existante (`lib/subscription/route-features.ts:169`) ; aucune ligne à ajouter. Les
GET sont des lectures, toute autre méthode une écriture (abonnement en lecture seule = refus
existant). Aucun POST de lecture n'est ajouté à `READ_LIKE_POSTS`.

**Réponses.** Succès : `{ "success": true, "data": … }`. Liste paginée :
`{ "success": true, "data": [...], "pagination": { "page", "limit", "total", "totalPages" } }`
(motif de `listLeases`). Erreur : forme `ErrorResponse` de `middleware/error-middleware.ts` :
`{ "success": false, "message", "error", "code", "errors"?: [{ "field", "message" }] }`.

**Validation.** Schéma zod `.strict()` appelé par `.parse()` en tête de contrôleur (un champ
inconnu = 400). Identifiant de chemin mal formé (`z.string().guid()`) = **404**, comme un objet
d'une autre agence. Tout identifiant reçu dans un corps (`partnerId`, `documentId`,
`noticeId`…) passe par `assertBelongsToTenant` avant écriture.

**Types scalaires.**

| Notation   | Forme JSON                                                     |
| ---------- | -------------------------------------------------------------- |
| `Uuid`     | chaîne UUID                                                    |
| `Day`      | `"AAAA-MM-JJ"` (colonnes `@db.Date`, jours UTC)                |
| `Instant`  | ISO 8601 complet, UTC (`"2026-12-14T09:00:00.000Z"`)           |
| `Money`    | chaîne décimale à 2 chiffres (`"150000.00"`), jamais un nombre |
| `Currency` | chaîne (`"FCFA"`)                                              |

**Pagination.** `page` entier ≥ 1 (défaut 1), `limit` entier ≥ 1 (défaut 50, max 1000) par
`parsePagination` (`utils/pagination-helper.ts`) ; dépassement = 400.

**Bail clos.** Toute écriture qui touche un bail dont `closed_at` est posé répond
`409` avec `code: "LEASE_CLOSED"` et le message « Ce bail est clos : il est en lecture seule. »,
sauf `POST R/leases/:leaseId/reopen`.

**Codes d'erreur propres à 053** (`code` de la réponse) :

| Code                       | HTTP | Sens                                                                          |
| -------------------------- | ---- | ----------------------------------------------------------------------------- |
| `LEASE_CLOSED`             | 409  | bail clos, lecture seule                                                      |
| `NOTICE_STATE`             | 409  | transition de congé impossible depuis l'état courant                          |
| `EXIT_ALREADY_OPEN`        | 409  | une sortie est déjà ouverte sur ce bail                                       |
| `EXIT_STEP_ORDER`          | 409  | étape demandée alors qu'une étape préalable obligatoire n'est pas faite       |
| `LEGAL_CONSENT_REQUIRED`   | 409  | passage judiciaire sans accord du propriétaire (H7)                           |
| `LEGAL_CASE_OPEN`          | 409  | un dossier OPEN existe déjà pour ce bail et ce motif                          |
| `LEASE_NOT_CLOSABLE`       | 409  | clôture refusée : sortie non terminée ou solde non nul (détail dans `errors`) |
| `UPLOADED_NOT_REGENERABLE` | 409  | régénération d'une pièce déposée                                              |
| `NOT_IMPLEMENTED`          | 501  | réponse des squelettes du lot 0, jamais livrée en fin de chantier             |

Les autres refus utilisent les codes existants (`BAD_REQUEST`, `NOT_FOUND`, `CONFLICT`,
`FORBIDDEN`).

**Objets partagés.**

```ts
type UserRef = { id: Uuid; fullName: string | null };
type LeaseRef = {
  id: Uuid;
  leaseNumber: string;
  status: "DRAFT" | "ACTIVE" | "SUSPENDED" | "ENDED" | "CANCELED";
  property: {
    id: string;
    title: string;
    internalReference: string | null;
    address: string | null;
  };
  renter: { clientId: string; name: string };
};
type DocumentRef = {
  id: Uuid;
  origin: "GENERATED" | "UPLOADED";
  generatedDocType: DocumentType053 | null;
  category: AttachmentCategory | null;
  title: string | null;
  documentNumber: string | null;
  documentDate: Day | null;
  issuedAt: Instant | null;
  mimeType: string | null;
  sizeBytes: number | null;
  originalFilename: string | null;
  fileHash: string | null;
  visibleToTenant: boolean;
  visibleToOwner: boolean;
  createdBy: UserRef | null;
  createdAt: Instant;
  downloadPath: string; // relatif à /api, jamais un chemin disque
};
type Warning = {
  code: string;
  legalRef: string | null;
  params: Record<string, string | number>;
};
```

`DocumentType053` = les 20 valeurs de data-model.md §3.2 ; `AttachmentCategory` = les valeurs
de `RentalAttachmentCategory`.

---

## 1. Fins de bail (lot 1)

Fichier : `routes/lease-endings-routes.ts`, contrôleur `controllers/lease-endings-controller.ts`.

| Méthode | Chemin                           | Droit                   |
| ------- | -------------------------------- | ----------------------- |
| GET     | `R/lease-endings`                | `RENTAL_LEASES_VIEW`    |
| GET     | `R/lease-endings/counters`       | `RENTAL_LEASES_VIEW`    |
| GET     | `R/leases/:leaseId/ending-terms` | `RENTAL_LEASES_VIEW`    |
| PATCH   | `R/leases/:leaseId/ending-terms` | `RENTAL_LEASES_EDIT`    |
| POST    | `R/leases/ending-terms/bulk`     | `RENTAL_LEASES_EDIT`    |
| GET     | `R/settings/lease-endings`       | `RENTAL_LEASES_VIEW`    |
| PUT     | `R/settings/lease-endings`       | `RENTAL_LEASES_ARCHIVE` |

Route existante **étendue** : `GET R/leases` (`rental-routes.ts:93`).

### 1.1 `GET R/lease-endings`

Paramètres de requête :

| Nom             | Type                                                                                                                                                                                       | Défaut     |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- |
| `period`        | `30d` \| `60d` \| `90d` \| `current_quarter` \| `next_quarter` \| `current_year` \| `custom`                                                                                               | `90d`      |
| `from`, `to`    | `Day` — obligatoires si `period=custom`, `from ≤ to`, écart ≤ 3 ans                                                                                                                        | —          |
| `counter`       | `overdue` \| `actionRequired` \| `tacitRenewalPlanned` \| `noticesInProgress` \| `exitsInProgress` \| `inLitigation`                                                                       | —          |
| `renewalMode`   | liste séparée par des virgules de `TACIT,EXPRESS_AGREEMENT,NON_RENEWABLE,UNSET`                                                                                                            | —          |
| `leaseType`     | liste de `HABITATION,PROFESSIONAL,OTHER`                                                                                                                                                   | —          |
| `situation`     | liste de `LeaseSituation`                                                                                                                                                                  | —          |
| `ownerClientId` | `string`                                                                                                                                                                                   | —          |
| `propertyId`    | `string`                                                                                                                                                                                   | —          |
| `managerUserId` | `Uuid` (`LeaseManagementTerms.agentUserId`)                                                                                                                                                | —          |
| `search`        | texte (même colonnes que `applyLeaseSearch`, `lib/rental/lease-list-filters.ts`)                                                                                                           | —          |
| `sort`          | `priority` \| `endDate` \| `daysRemaining` \| `deadline` \| `leaseNumber` \| `property` \| `renter` \| `owner` \| `leaseType` \| `renewalMode` \| `situation` \| `balanceDue` \| `manager` | `priority` |
| `order`         | `asc` \| `desc`                                                                                                                                                                            | `asc`      |
| `page`, `limit` | pagination commune                                                                                                                                                                         | 1, 50      |

Périmètre : baux `ACTIVE` ou `SUSPENDED` dont le terme tombe dans la période, **plus toujours**
les baux `OVERDUE` (échus non traités) et `HOLDING_OVER`, quelle que soit la période ; baux
archivés exclus. `priority` = `OVERDUE` et `HOLDING_OVER` d'abord, puis date limite croissante,
puis terme croissant. Les filtres s'appliquent après le calcul ; les compteurs sont calculés sur
la période **avant** les filtres `counter`, `situation`, `renewalMode`, `leaseType`.

Le calcul se fait en mémoire sur l'ensemble candidat (le tri porte sur des colonnes
calculées). Au-delà de 5 000 candidats : 400 « Réduisez la période ou ajoutez un filtre. »

Réponse `200` :

```ts
{
  success: true;
  data: LeaseEndingRow[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
  counters: LeaseEndingCounters;
  period: { from: Day; to: Day };
}

type LeaseSituation =
  | 'UPCOMING' | 'TACIT_RENEWAL_PLANNED' | 'NOTICE_IN_PROGRESS' | 'OVERDUE'
  | 'ENDED' | 'HOLDING_OVER' | 'EXIT_IN_PROGRESS' | 'IN_LITIGATION' | 'CLOSED' | 'OPEN_ENDED';

type ExpectedActionCode =
  | 'NOTIFY_NOTICE_BEFORE'        // « Notifier le congé avant le … »
  | 'DECIDE_RENEW_OR_NOTICE'      // « Décider : renouveler ou donner congé »
  | 'WILL_BE_RENEWED_ON'          // « Sera reconduit le … »
  | 'AWAIT_RENEWAL_REQUEST'       // « Demande de renouvellement attendue du preneur avant le … »
  | 'ANSWER_RENEWAL_REQUEST'      // « Répondre à la demande avant le … »
  | 'ORGANIZE_EXIT'               // « Organiser la sortie »
  | 'REGULARIZE'                  // « Régulariser »
  | 'QUALIFY_RENEWAL'             // « Reconduction à préciser »
  | 'NONE';

type LeaseEndingRow = {
  lease: LeaseRef;
  owner: { clientId: string; name: string } | null;
  manager: UserRef | null;
  leaseType: 'HABITATION' | 'PROFESSIONAL' | 'OTHER';
  renewalMode: 'TACIT' | 'EXPRESS_AGREEMENT' | 'NON_RENEWABLE' | null;
  startDate: Day;
  endDate: Day | null;
  daysRemaining: number | null;          // négatif = jours de retard
  noticeDeadline: Day | null;
  renewalRequestDeadline: Day | null;    // professionnel
  landlordResponseDeadline: Day | null;  // professionnel
  renewalsCount: number;
  situation: LeaseSituation;
  expectedAction: { code: ExpectedActionCode; deadline: Day | null; overdue: boolean };
  balanceDue: Money;                     // échéances non soldées, non annulées
  currency: Currency;
  autoRenewalBlockedReason: 'OVERLAP' | 'AUTO_RENEWAL_DISABLED' | 'PENDING_NOTICE' | null;
  openNoticeId: Uuid | null;
  openExitId: Uuid | null;
  openLegalCaseId: Uuid | null;
  ownerInstruction: 'RENEW' | 'REPOSSESS' | 'AGENCY_DECIDES' | null;
};

type LeaseEndingCounters = {
  overdue: number;
  actionRequired: number;
  tacitRenewalPlanned: number;
  noticesInProgress: number;
  exitsInProgress: number;
  inLitigation: number;
};
```

Erreurs : 400 (paramètre invalide, période custom incomplète, trop de candidats).

**Export.** Mécanisme existant, côté navigateur : `DataView` + `collectAllPages` appellent
cette route page par page avec les mêmes filtres (critère 2 : mêmes lignes). Aucune route
d'export serveur.

### 1.2 `GET R/lease-endings/counters`

Paramètres : `period`, `from`, `to`. Réponse :
`{ success: true, data: { counters: LeaseEndingCounters, period: { from: Day, to: Day } } }`.
Utilisée par le bloc du tableau de bord.

### 1.3 `GET R/leases/:leaseId/ending-terms`

Réponse `200` :

```ts
{
  success: true;
  data: {
    leaseId: Uuid;
    leaseType: 'HABITATION' | 'PROFESSIONAL' | 'OTHER';
    durationMonths: number | null;
    openEnded: boolean;
    renewalMode: 'TACIT' | 'EXPRESS_AGREEMENT' | 'NON_RENEWABLE' | null;
    renewalTermMonths: number | null;
    landlordNoticeMonths: number | null;       // saisi sur le bail
    tenantNoticeMonths: number | null;
    effectiveLandlordNoticeMonths: number;     // bail, sinon réglage d'agence
    effectiveTenantNoticeMonths: number;
    terminationClause: boolean;
    operationStartDate: Day | null;
    computed: {
      daysRemaining: number | null;
      noticeDeadline: Day | null;
      renewalRequestDeadline: Day | null;
      landlordResponseDeadline: Day | null;
      renewalsCount: number;
      situation: LeaseSituation;
      expectedAction: { code: ExpectedActionCode; deadline: Day | null; overdue: boolean };
      keysReturnedAt: Instant | null;
      holdingOver: boolean;
    };
    ownerInstruction: { value: 'RENEW' | 'REPOSSESS' | 'AGENCY_DECIDES'; forEndDate: Day; at: Instant; note: string | null } | null;
    warnings: Warning[];                       // H5 : délai sous le minimum légal, etc.
    referenceVersion: string;
  };
}
```

Erreurs : 404.

### 1.4 `PATCH R/leases/:leaseId/ending-terms`

Corps (tous facultatifs, au moins un) :

```ts
{
  leaseType?: 'HABITATION' | 'PROFESSIONAL' | 'OTHER';
  durationMonths?: number | null;        // entier 1..1200 ; null = indéterminée
  renewalMode?: 'TACIT' | 'EXPRESS_AGREEMENT' | 'NON_RENEWABLE' | null;
  renewalTermMonths?: number | null;     // 1..1200
  landlordNoticeMonths?: number | null;  // 0..60
  tenantNoticeMonths?: number | null;    // 0..60
  terminationClause?: boolean;
  operationStartDate?: Day | null;
  ownerInstruction?: { value: 'RENEW' | 'REPOSSESS' | 'AGENCY_DECIDES'; note?: string | null } | null;
}
```

`durationMonths` ne déplace pas `end_date` : les dates du bail se modifient par le formulaire du
bail (règle H39 existante, `rental-lease-service.ts:992`). Réponse `200` : même `data` que
§1.3. Un délai sous le minimum légal est **accepté** et renvoyé dans `warnings` (H5).
Erreurs : 400, 404, 409 `LEASE_CLOSED`.

### 1.5 `POST R/leases/ending-terms/bulk`

Corps : `{ leaseIds: Uuid[] (1..500, sans doublon); renewalMode: 'TACIT' | 'EXPRESS_AGREEMENT' | 'NON_RENEWABLE'; renewalTermMonths?: number | null }`.

Réponse `200` :
`{ success: true, data: { updated: number; skipped: Array<{ leaseId: Uuid; reason: 'NOT_FOUND' | 'LEASE_CLOSED' | 'NOT_ACTIVE' }> } }`.
Un identifiant d'une autre agence est rangé en `NOT_FOUND`, sans distinction. Erreurs : 400.

### 1.6 `GET` / `PUT R/settings/lease-endings`

```ts
type LeaseEndingSettings = {
  autoTacitRenewal: boolean;
  alertDaysBefore: number[]; // 1..10 valeurs distinctes, chacune 0..365, triées décroissant
  weeklyOverdueAlert: boolean;
  noticeDeadlineAlertDays: number; // 0..120
  alertTenant: boolean;
  alertOwner: boolean;
  weeklyDigestEnabled: boolean;
  weeklyDigestWeekday: number; // 1..7
  retentionYears: number; // 1..50
  formalNoticeDays: number; // 1..90
  depositRefundAlertDays: number; // 0..30
  noticeMonths: {
    HABITATION: { landlord: number; tenant: number }; // 0..60
    PROFESSIONAL: { landlord: number; tenant: number };
    OTHER: { landlord: number; tenant: number };
  };
};
```

GET : `{ success: true, data: { settings: LeaseEndingSettings; isDefault: boolean; warnings: Warning[]; updatedAt: Instant | null } }`.
PUT : corps = `LeaseEndingSettings` complet, réponse identique au GET. Erreurs : 400.

### 1.7 Extension de `GET R/leases`

Paramètres ajoutés à `listLeasesHandler` (`controllers/rental-controller.ts:104`) :

| Nom                | Type                             | Effet                                                                      |
| ------------------ | -------------------------------- | -------------------------------------------------------------------------- |
| `endFrom`, `endTo` | `Day`                            | `end_date` dans l'intervalle (jours inclus)                                |
| `archived`         | `exclude` \| `only` \| `include` | défaut `exclude` : un bail archivé quitte la liste par défaut (critère 11) |
| `sort`             | `leaseNumber` \| `endDate`       | défaut `leaseNumber` (tri actuel)                                          |
| `order`            | `asc` \| `desc`                  | défaut `desc`                                                              |

Chaque bail de la réponse gagne : `lease_type`, `renewal_mode`, `closed_at`, `archived_at`,
`retention_until`, `keys_returned_at` (noms en snake_case, comme le reste de l'objet bail).
La recherche `search` trouve aussi un bail archivé quand `archived=include` ou `only` ; l'écran
passe `include` dès qu'une recherche est saisie.

### 1.8 Renouvellement existant, complété

`POST /api/tenants/:tenantId/rental/leases/:leaseId/events/renewal`
(`lease-lifecycle-routes.ts:27`, `RENTAL_LEASES_EDIT`) accepte deux champs facultatifs de plus :

```ts
{ /* champs existants */ generateAddendum?: boolean; sendForSignature?: boolean }
```

`generateAddendum` produit `RENEWAL_ADDENDUM` (source : l'événement créé) ;
`sendForSignature` (exige `generateAddendum`) crée une demande de signature de type
`RENTAL_DOCUMENT` sur ce document. La réponse existante gagne
`addendumDocumentId: Uuid | null` et `signatureRequestId: Uuid | null`. La résiliation
(`events/termination`) accepte `keysReturnedAt?: Instant` : renseigné, il libère le bien comme
aujourd'hui (H4) ; absent, le bien reste occupé jusqu'à la remise des clés.

---

## 2. Congés et préavis, registre (lot 2)

Fichier : `routes/lease-notices-routes.ts`.

| Méthode | Chemin                               | Droit                |
| ------- | ------------------------------------ | -------------------- |
| GET     | `R/leases/:leaseId/notices`          | `RENTAL_LEASES_VIEW` |
| POST    | `R/leases/:leaseId/notices`          | `RENTAL_LEASES_EDIT` |
| POST    | `R/leases/:leaseId/notices/check`    | `RENTAL_LEASES_VIEW` |
| GET     | `R/notices/:noticeId`                | `RENTAL_LEASES_VIEW` |
| PATCH   | `R/notices/:noticeId`                | `RENTAL_LEASES_EDIT` |
| POST    | `R/notices/:noticeId/notify`         | `RENTAL_LEASES_EDIT` |
| POST    | `R/notices/:noticeId/contest`        | `RENTAL_LEASES_EDIT` |
| POST    | `R/notices/:noticeId/withdraw`       | `RENTAL_LEASES_EDIT` |
| POST    | `R/notices/:noticeId/make-effective` | `RENTAL_LEASES_EDIT` |
| GET     | `R/notices`                          | `RENTAL_LEASES_VIEW` |

`POST …/notices/check` ne modifie rien mais reste un POST : elle **n'est pas** ajoutée à
`READ_LIKE_POSTS` ; en abonnement en lecture seule, l'écran saute le contrôle préalable et
affiche les avertissements après l'enregistrement.

```ts
type NoticeKind =
  | "LANDLORD_NOTICE"
  | "TENANT_NOTICE"
  | "RENEWAL_REQUEST"
  | "RENEWAL_RESPONSE"
  | "TERMINATION_REQUEST";
type NoticeReason =
  | "REPOSSESSION_FOR_OCCUPATION"
  | "TENANT_BREACH"
  | "SERIOUS_LEGITIMATE_REASON"
  | "SALE"
  | "REFUSAL_WITH_EVICTION_INDEMNITY"
  | "DEMOLITION_RECONSTRUCTION"
  | "TENANT_DEPARTURE"
  | "RENEWAL_ACCEPTED"
  | "RENEWAL_ACCEPTED_NEW_TERMS"
  | "RENEWAL_REFUSED"
  | "UNPAID_RENT"
  | "OTHER";
type NoticeDelivery =
  | "BAILIFF"
  | "HAND_DELIVERY_RECEIPT"
  | "REGISTERED_LETTER"
  | "ACCEPTED_EMAIL"
  | "PORTAL";
type NoticeStatus =
  "DRAFT" | "NOTIFIED" | "CONTESTED" | "WITHDRAWN" | "EFFECTIVE";

type NoticeInput = {
  kind: NoticeKind;
  reason?: NoticeReason | null; // liste permise selon type de bail et nature (400 sinon)
  reasonDetails?: string | null; // ≤ 5000
  beneficiaryName?: string | null; // requis si reason = REPOSSESSION_FOR_OCCUPATION
  beneficiaryRelationship?: string | null;
  deliveryMethod?: NoticeDelivery | null;
  sentAt?: Day | null;
  receivedAt?: Day | null;
  requestedEffectiveDate: Day;
  proposedRent?: Money | null; // RENEWAL_RESPONSE + RENEWAL_ACCEPTED_NEW_TERMS
  proposedTermMonths?: number | null;
  respondsToNoticeId?: Uuid | null; // RENEWAL_RESPONSE : une RENEWAL_REQUEST du même bail
};

type Notice = NoticeInput & {
  id: Uuid;
  leaseId: Uuid;
  lease: LeaseRef;
  status: NoticeStatus;
  origin: "AGENCY" | "TENANT_PORTAL" | "OWNER_PORTAL";
  effectiveDate: Day | null;
  isLate: boolean;
  contestationDeadline: Day | null;
  occupyByDate: Day | null;
  warnings: Warning[];
  referenceVersion: string;
  notifiedAt: Instant | null;
  contestedAt: Instant | null;
  contestNote: string | null;
  withdrawnAt: Instant | null;
  withdrawnReason: string | null;
  effectiveAt: Instant | null;
  terminationEventId: Uuid | null;
  exitId: Uuid | null;
  documents: DocumentRef[];
  createdBy: UserRef | null;
  createdAt: Instant;
  updatedAt: Instant;
};
```

- **Créer** : corps `NoticeInput`, réponse `201 { success, data: Notice }` (état `DRAFT`).
  Erreurs : 400 (motif non permis, bénéficiaire manquant, réponse sans demande), 404, 409
  `LEASE_CLOSED`, 409 `NOTICE_STATE` si un congé `NOTIFIED` de même nature existe déjà.
- **Contrôler** (`/check`) : corps `NoticeInput`, réponse
  `{ success, data: { isLate, effectiveDate, contestationDeadline, occupyByDate, warnings } }`.
- **Modifier** : corps `Partial<NoticeInput>` sans `kind` ; seulement en `DRAFT` (409
  `NOTICE_STATE` sinon).
- **Notifier** : corps `{ deliveryMethod: NoticeDelivery; sentAt: Day; receivedAt?: Day | null }`.
  Recalcule `isLate` (un congé tardif est accepté, critère 5) et les suites ; `DRAFT → NOTIFIED`.
- **Contester** : corps `{ contestedAt: Day; note: string }` (1..5000) ; `NOTIFIED → CONTESTED`.
- **Retirer** : corps `{ reason: string }` (1..1000) ; `DRAFT | NOTIFIED | CONTESTED → WITHDRAWN`.
- **Rendre effectif** : corps `{ effectiveDate?: Day; openExit?: boolean (défaut true); keysReturnedAt?: Instant }`.
  Pour `LANDLORD_NOTICE`, `TENANT_NOTICE`, `TERMINATION_REQUEST` : appelle la résiliation
  existante (`terminateLease`, échéances annulées, prorata ; le bail passe `ENDED` à la date
  d'effet, par la tâche si elle est future, correction 1), ouvre la sortie
  (`openLeaseExitTx`) si `openExit`. Pour `RENEWAL_RESPONSE` acceptée : appelle
  `renewLease` avec `proposedRent` et `proposedTermMonths`. `NOTIFIED | CONTESTED → EFFECTIVE`.
  Réponse : `{ success, data: { notice: Notice; terminationEventId: Uuid | null; renewalEventId: Uuid | null; exitId: Uuid | null } }`.
  Erreurs : 409 `NOTICE_STATE`, 409 `LEASE_CLOSED`, 409 (chevauchement remonté par
  `assertNoLeaseOverlapTx`).

**Registre** `GET R/notices` : paramètres `kind` (liste), `status` (liste), `leaseId`,
`propertyId`, `ownerClientId`, `from`, `to` (sur `createdAt` jours inclus), `search`,
`sort` (`createdAt` \| `requestedEffectiveDate` \| `receivedAt`), `order`, `page`, `limit`.
Réponse paginée de `Notice` (sans `documents`, avec `documentsCount: number`). Export par
`collectAllPages` côté navigateur (registre exportable).

Le registre des **procédures** est la liste des dossiers (§4.1).

---

## 3. Dossier de sortie (lot 4)

Fichier : `routes/lease-exit-routes.ts`.

| Méthode | Chemin                                 | Droit                                                                   |
| ------- | -------------------------------------- | ----------------------------------------------------------------------- |
| GET     | `R/leases/:leaseId/exit`               | `RENTAL_LEASES_VIEW`                                                    |
| POST    | `R/leases/:leaseId/exit`               | `RENTAL_LEASES_EDIT`                                                    |
| GET     | `R/exits`                              | `RENTAL_LEASES_VIEW`                                                    |
| PATCH   | `R/exits/:exitId`                      | `RENTAL_LEASES_EDIT`                                                    |
| PATCH   | `R/exits/:exitId/steps/:stepCode`      | `RENTAL_LEASES_EDIT`                                                    |
| POST    | `R/exits/:exitId/keys-handover`        | `RENTAL_LEASES_EDIT`                                                    |
| POST    | `R/exits/:exitId/final-statement/lock` | `RENTAL_LEASES_EDIT`                                                    |
| POST    | `R/exits/:exitId/deposit-refund`       | `RENTAL_LEASES_EDIT` + `RENTAL_DEPOSITS_EDIT` (`requireAllPermissions`) |
| POST    | `R/exits/:exitId/complete`             | `RENTAL_LEASES_EDIT`                                                    |
| POST    | `R/exits/:exitId/cancel`               | `RENTAL_LEASES_EDIT`                                                    |

```ts
type ExitStepCode =
  | "ANNOUNCEMENT"
  | "PRE_VISIT"
  | "RELETTING"
  | "EXIT_INSPECTION"
  | "KEYS_HANDOVER"
  | "FINAL_STATEMENT"
  | "DEPOSIT_REFUND"
  | "END_CERTIFICATE"
  | "CLOSING";
type StepStatus = "TODO" | "IN_PROGRESS" | "DONE" | "NOT_APPLICABLE";

type FinalStatement = {
  depositHeld: Money;
  arrears: Money;
  deductions: Array<{
    label: string;
    amount: Money;
    source: "INSPECTION" | "MANUAL";
  }>;
  deductionsTotal: Money;
  balance: Money; // > 0 : à restituer ; < 0 : dû par le locataire
  currency: Currency;
  computedAt: Instant;
};

type LeaseExit = {
  id: Uuid;
  lease: LeaseRef;
  reason:
    | "LANDLORD_NOTICE"
    | "TENANT_NOTICE"
    | "TERMINATION"
    | "TERM_REACHED"
    | "EVICTION"
    | "ABANDONMENT"
    | "MUTUAL_AGREEMENT";
  status: "OPEN" | "COMPLETED" | "CANCELED";
  noticeId: Uuid | null;
  legalCaseId: Uuid | null;
  plannedDepartureDate: Day | null;
  availableFrom: Day | null;
  keysReturnedAt: Instant | null;
  keysCount: number | null;
  meters: { electricity?: string; water?: string; gas?: string } | null;
  tenantNewAddress: string | null;
  depositRefundDeadline: Day | null;
  depositRefundDaysLeft: number | null; // négatif = dépassé
  finalStatement: FinalStatement | null; // arrêté
  provisionalStatement: FinalStatement; // calcul courant (getFinalSettlement)
  finalStatementLockedAt: Instant | null;
  exitInspectionId: Uuid | null;
  steps: Array<{
    id: Uuid;
    code: ExitStepCode;
    position: number;
    status: StepStatus;
    doneAt: Instant | null;
    doneBy: UserRef | null;
    note: string | null;
    data: Record<string, unknown> | null;
    documents: DocumentRef[];
  }>;
  openedAt: Instant;
  openedBy: UserRef | null;
  completedAt: Instant | null;
  canceledAt: Instant | null;
  cancelReason: string | null;
};
```

- **GET du bail** : `{ success, data: LeaseExit | null }` (la sortie ouverte, sinon la plus récente).
- **Ouvrir** : corps `{ reason: LeaseExit['reason']; plannedDepartureDate?: Day | null; noticeId?: Uuid | null }`.
  Réponse `201 { success, data: LeaseExit }`. Erreurs : 404, 409 `EXIT_ALREADY_OPEN`, 409 `LEASE_CLOSED`.
- **Liste** `GET R/exits` : `status` (liste), `step` (`ExitStepCode` courant), `depositOverdue`
  (`true`), `search`, `page`, `limit` ; réponse paginée de `LeaseExit` sans `steps[].documents`
  ni `provisionalStatement`.
- **Modifier** : corps `{ plannedDepartureDate?: Day | null; availableFrom?: Day | null }`.
  `availableFrom` renseigné passe le bien `availability = SOON_AVAILABLE` (étape 3, J3).
- **Étape** : corps `{ status: StepStatus; note?: string | null; data?: Record<string, unknown> | null }`.
  `KEYS_HANDOVER`, `FINAL_STATEMENT`, `DEPOSIT_REFUND`, `CLOSING` ne passent pas par cette
  route (400) : elles ont leur route. `EXIT_INSPECTION` à `DONE` exige l'état des lieux de
  sortie `FINALIZED` (409 `EXIT_STEP_ORDER`).
- **Remise des clés** : corps
  `{ keysReturnedAt: Instant; keysCount: number (0..100); meters?: { electricity?: string; water?: string; gas?: string }; tenantNewAddress?: string | null }`.
  Effets dans une transaction : `LeaseExit` et `RentalLease.keys_returned_at` posés, étape 5
  `DONE`, `depositRefundDeadline = keysReturnedAt + 1 mois`, arrêt de l'indemnité
  d'occupation ; **puis** (après commit) le bien repasse `AVAILABLE` si aucun autre bail actif
  ne l'occupe (H4, critère 6). Réponse `{ success, data: LeaseExit }`.
- **Arrêter le décompte** : corps `{ deductions?: Array<{ label: string; amount: Money }> }`
  (retenues manuelles ajoutées à celles de l'état des lieux). Fige `finalStatement`,
  `finalBalance`, étape 6 `DONE`. 409 `EXIT_STEP_ORDER` si les clés ne sont pas rendues.
- **Restitution du dépôt** : corps `{ refundAmount: Money; forfeitAmount: Money; paidAt: Day; method: string; reference?: string | null }`.
  Crée les mouvements `REFUND` et `FORFEIT` par le service de dépôt existant, préremplis
  depuis le décompte ; 400 si `refundAmount + forfeitAmount` dépasse le dépôt détenu. Étape 7
  `DONE`. 409 `EXIT_STEP_ORDER` si le décompte n'est pas arrêté.
- **Terminer** : corps `{ note?: string | null }`. Exige les étapes obligatoires `DONE` ou
  `NOT_APPLICABLE` (409 `EXIT_STEP_ORDER` avec `errors` par étape). Étape 9 `DONE`, sortie
  `COMPLETED`. Ne clôt pas le bail (voir §7).
- **Annuler** : corps `{ reason: string }` ; refusé après la remise des clés (409).

---

## 4. Contentieux, intervenants, échéancier, indemnité (lot 3)

Fichier : `routes/legal-cases-routes.ts`.

| Méthode | Chemin                                      | Droit                                                                           |
| ------- | ------------------------------------------- | ------------------------------------------------------------------------------- |
| GET     | `R/legal-cases`                             | `RENTAL_LITIGATION_VIEW`                                                        |
| POST    | `R/leases/:leaseId/legal-cases`             | `RENTAL_LITIGATION_MANAGE`                                                      |
| GET     | `R/legal-cases/:caseId`                     | `RENTAL_LITIGATION_VIEW`                                                        |
| PATCH   | `R/legal-cases/:caseId`                     | `RENTAL_LITIGATION_MANAGE`                                                      |
| PATCH   | `R/legal-cases/:caseId/steps/:stepCode`     | `RENTAL_LITIGATION_MANAGE`                                                      |
| POST    | `R/legal-cases/:caseId/owner-consent`       | `RENTAL_LITIGATION_MANAGE`                                                      |
| POST    | `R/legal-cases/:caseId/hearings`            | `RENTAL_LITIGATION_MANAGE`                                                      |
| PATCH   | `R/legal-cases/:caseId/hearings/:hearingId` | `RENTAL_LITIGATION_MANAGE`                                                      |
| POST    | `R/legal-cases/:caseId/costs`               | `RENTAL_LITIGATION_MANAGE`                                                      |
| PATCH   | `R/legal-cases/:caseId/costs/:costId`       | `RENTAL_LITIGATION_MANAGE`                                                      |
| DELETE  | `R/legal-cases/:caseId/costs/:costId`       | `RENTAL_LITIGATION_MANAGE`                                                      |
| POST    | `R/legal-cases/:caseId/close`               | `RENTAL_LITIGATION_MANAGE`                                                      |
| GET     | `R/legal-cases/:caseId/journal`             | `RENTAL_LITIGATION_VIEW`                                                        |
| GET     | `R/legal-procedure-reference`               | `RENTAL_LITIGATION_VIEW`                                                        |
| POST    | `R/leases/:leaseId/payment-plans`           | `RENTAL_LITIGATION_MANAGE`                                                      |
| GET     | `R/leases/:leaseId/payment-plans`           | `RENTAL_LITIGATION_VIEW`                                                        |
| PATCH   | `R/payment-plans/:planId`                   | `RENTAL_LITIGATION_MANAGE`                                                      |
| GET     | `R/legal-partners`                          | `RENTAL_LITIGATION_VIEW`                                                        |
| POST    | `R/legal-partners`                          | `RENTAL_LITIGATION_MANAGE`                                                      |
| PATCH   | `R/legal-partners/:partnerId`               | `RENTAL_LITIGATION_MANAGE`                                                      |
| POST    | `R/leases/:leaseId/occupancy-indemnity`     | `RENTAL_LEASES_EDIT` + `RENTAL_INSTALLMENTS_GENERATE` (`requireAllPermissions`) |
| DELETE  | `R/leases/:leaseId/occupancy-indemnity`     | `RENTAL_LEASES_EDIT` + `RENTAL_INSTALLMENTS_GENERATE`                           |

Aucun `DELETE` de dossier, d'étape, d'audience ni d'intervenant (un intervenant se désactive,
`isActive = false`) : le journal doit rester complet.

```ts
type LegalCaseReason =
  "UNPAID_RENT" | "HOLDING_OVER" | "OTHER_BREACH" | "ABANDONMENT";
type LegalCaseTrack = "HABITATION" | "PROFESSIONAL" | "ABANDONMENT";
type LegalPhase =
  "AMICABLE" | "PRELIMINARY" | "JUDICIAL" | "ENFORCEMENT" | "CLOSING";
type LegalOutcome =
  | "SETTLED"
  | "PLAN_HONORED"
  | "VOLUNTARY_DEPARTURE"
  | "EVICTION_EXECUTED"
  | "CLAIM_REJECTED"
  | "ABANDONED"
  | "IRRECOVERABLE";
type ClaimBreakdown = {
  rent: Money;
  charges: Money;
  penalties: Money;
  occupancyIndemnities: Money;
  costs: Money;
  total: Money;
};
type LegalPartner = {
  id: Uuid;
  kind: "BAILIFF" | "LAWYER" | "OTHER";
  name: string;
  contactName: string | null;
  jurisdiction: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  isActive: boolean;
  openCasesCount: number;
};

type LegalCaseSummary = {
  id: Uuid;
  reference: string;
  lease: LeaseRef;
  reason: LegalCaseReason;
  track: LegalCaseTrack;
  status: "OPEN" | "CLOSED";
  phase: LegalPhase;
  currentStepCode: string | null;
  currentStepLabel: string | null; // libellé français du référentiel, traduit par l'API
  nextDeadline: Day | null;
  outcome: LegalOutcome | null;
  claimAtOpening: Money;
  currentClaim: Money;
  costsTotal: Money;
  currency: Currency;
  ownerConsentStatus: "NOT_REQUIRED" | "PENDING" | "GRANTED" | "REFUSED";
  bailiff: Pick<LegalPartner, "id" | "name"> | null;
  lawyer: Pick<LegalPartner, "id" | "name"> | null;
  openedAt: Instant;
  closedAt: Instant | null;
};

type LegalCaseDetail = LegalCaseSummary & {
  procedureVersion: string;
  claimBreakdownAtOpening: ClaimBreakdown;
  currentClaimBreakdown: ClaimBreakdown;
  sourceInstallmentId: Uuid | null;
  ownerConsent: {
    status: LegalCaseSummary["ownerConsentStatus"];
    at: Instant | null;
    via: "AGENCY" | "OWNER_PORTAL" | null;
    documentId: Uuid | null;
    note: string | null;
  };
  provision: {
    requestedAmount: Money | null;
    requestedAt: Day | null;
    receivedAmount: Money | null;
    receivedAt: Day | null;
  };
  court: string | null;
  docketNumber: string | null;
  steps: Array<{
    id: Uuid;
    code: string;
    label: string;
    phase: LegalPhase;
    position: number;
    optional: boolean;
    status: StepStatus;
    dueDate: Day | null;
    doneAt: Instant | null;
    doneBy: UserRef | null;
    note: string | null;
    data: Record<string, unknown> | null;
    legalRef: string | null;
    suggestedDocTypes: DocumentType053[];
    documents: DocumentRef[];
  }>;
  hearings: Array<{
    id: Uuid;
    scheduledAt: Instant;
    court: string | null;
    chamber: string | null;
    purpose: string | null;
    result: "PENDING" | "POSTPONED" | "DECIDED" | "STRUCK_OFF";
    resultNote: string | null;
    postponedFromId: Uuid | null;
  }>;
  costs: Array<{
    id: Uuid;
    nature:
      "BAILIFF_FEES" | "LAWYER_FEES" | "COURT_FEES" | "STORAGE_FEES" | "OTHER";
    label: string;
    amount: Money;
    currency: Currency;
    incurredOn: Day;
    advancedBy: "AGENCY" | "OWNER";
    recoverableFromTenant: boolean;
    recoveredAmount: Money;
    receiptDocumentId: Uuid | null;
  }>;
  costsTotals: { engaged: Money; recoverable: Money; recovered: Money };
  paymentPlans: PaymentPlan[];
  exitId: Uuid | null;
  noViolenceNotice: true; // l'écran affiche le rappel (pas de voie de fait)
  closingNote: string | null;
};
```

- **Liste** `GET R/legal-cases` : `status` (liste, défaut `OPEN`), `phase` (liste), `reason`
  (liste), `leaseId`, `propertyId`, `ownerClientId`, `partnerId`, `search` (référence, bail,
  bien, locataire, et le mot « déguerpissement » qui ne filtre rien), `sort` (`nextDeadline` \|
  `openedAt` \| `currentClaim` \| `reference`), `order`, `page`, `limit`. Réponse paginée de
  `LegalCaseSummary` plus `totals: { openCases: number; claimInLitigation: Money }`.
- **Ouvrir** : corps
  `{ reason: LegalCaseReason; track?: LegalCaseTrack; sourceInstallmentId?: Uuid | null; bailiffPartnerId?: Uuid | null; lawyerPartnerId?: Uuid | null; note?: string | null }`.
  `track` par défaut : `ABANDONMENT` si `reason = ABANDONMENT`, sinon `PROFESSIONAL` pour un
  bail professionnel, `HABITATION` sinon. Crée les étapes du référentiel courant, arrête la
  créance, pose `ownerConsentStatus = PENDING` si le bail a un `owner_client_id`. Réponse
  `201 { success, data: LegalCaseDetail }`. Erreurs : 400, 404 (bail, intervenant, échéance
  hors agence), 409 `LEGAL_CASE_OPEN`, 409 `LEASE_CLOSED`.
- **Modifier** : corps
  `{ bailiffPartnerId?, lawyerPartnerId?, court?, docketNumber?, provisionRequestedAmount?, provisionRequestedAt?, provisionReceivedAmount?, provisionReceivedAt? }`
  (chacun nullable).
- **Étape** : corps `{ status: StepStatus; note?: string | null; data?: Record<string, unknown> | null; doneAt?: Instant }`.
  `data` validé par le `dataSchema` de l'étape (version du dossier). Exemples : commandement
  `{ servedOn: Day }` → `dueDate = vacateBy ≥ servedOn + 8 jours` ; délai de grâce
  `{ months: number }` avec `months > 3` → **400** (critère 8). Première étape de phase
  `JUDICIAL` sans accord `GRANTED` quand il est requis → 409 `LEGAL_CONSENT_REQUIRED`.
  Recalcule `phase`, `currentStepCode`, `nextDeadline`, écrit le journal. Réponse :
  `LegalCaseDetail`.
- **Accord du propriétaire** : corps
  `{ status: 'GRANTED' | 'REFUSED'; at: Day; documentId?: Uuid | null; note?: string | null }`
  (`documentId` : une pièce déposée du dossier, catégorie `OWNER_CONSENT`).
- **Audiences** : créer `{ scheduledAt: Instant; court?: string | null; chamber?: string | null; purpose?: string | null }` ;
  modifier `{ result?: …; resultNote?: string | null; scheduledAt?: Instant; postponeTo?: Instant }`
  (`postponeTo` passe l'audience `POSTPONED` et crée la suivante avec `postponedFromId`).
- **Frais** : créer et modifier
  `{ nature; label (1..200); amount: Money (> 0); incurredOn: Day; advancedBy: 'AGENCY' | 'OWNER'; recoverableFromTenant?: boolean; recoveredAmount?: Money; receiptDocumentId?: Uuid | null }`.
  `DELETE` répond `204` ; il écrit le journal.
- **Clore** : corps
  `{ outcome: LegalOutcome; closingNote?: string | null; exitAction: 'OPEN_EXIT' | 'COMPLETE_EXIT' | 'NONE' }`.
  `EVICTION_EXECUTED` et `VOLUNTARY_DEPARTURE` exigent `exitAction ≠ NONE` (400). Réponse
  `{ success, data: { legalCase: LegalCaseDetail; exitId: Uuid | null } }`.
- **Journal** : paginé, `data: Array<{ id; occurredAt: Instant; kind: string; label: string; data: Record<string, unknown> | null; user: UserRef | null }>`.
- **Référentiel** `GET R/legal-procedure-reference?version=` (défaut : courant) :
  `{ success, data: { version: string; textDate: Day; tracks: Record<LegalCaseTrack, Array<{ code; label; phase; optional; legalRef; deadline: { from: string; days?: number; months?: number; kind: 'min' | 'max' | 'exact' } | null; suggestedDocTypes: DocumentType053[] }>> } }`.

**Échéancier amiable.**

```ts
type PaymentPlan = {
  id: Uuid;
  leaseId: Uuid;
  legalCaseId: Uuid | null;
  status: "ACTIVE" | "COMPLETED" | "BROKEN" | "CANCELED";
  totalAmount: Money;
  currency: Currency;
  startDate: Day;
  graceDays: number;
  signedAt: Day | null;
  brokenAt: Instant | null;
  notes: string | null;
  paidTotal: Money;
  remaining: Money;
  lines: Array<{
    sequence: number;
    dueDate: Day;
    amount: Money;
    paidAmount: Money;
    status: "PENDING" | "PAID" | "PARTIAL" | "LATE";
  }>;
};
```

Créer : `{ legalCaseId?: Uuid | null; startDate: Day; graceDays?: number (0..60); notes?: string | null; lines: Array<{ dueDate: Day; amount: Money }> (1..60, dates croissantes) }` ;
`totalAmount` = somme des lignes. Modifier : `{ status?: 'CANCELED'; signedAt?: Day | null; notes?: string | null }`.
Le suivi (paiements reçus du bail depuis `startDate`, imputés dans l'ordre) est recalculé par
la tâche quotidienne ; une ligne `LATE` au-delà de `graceDays` passe le plan `BROKEN` et notifie
le gestionnaire (« rupture signalée »).

**Intervenants.** `GET` : `kind`, `active` (`true` \| `false` \| `all`, défaut `true`),
`search`, `page`, `limit` ; paginé de `LegalPartner`. `POST` / `PATCH` : `{ kind; name (1..200); contactName?; jurisdiction?; phone?; email? (e-mail valide); address?; notes?; isActive? }`.

**Indemnité d'occupation (H9).** `POST` corps `{ amount?: Money; from?: Day }` (défaut : dernier
loyer mensuel du bail, lendemain de `end_date`). Exige `status = ENDED` et
`keys_returned_at IS NULL` (409 sinon). Génère immédiatement les échéances dues à ce jour ; la
tâche quotidienne génère les suivantes. `DELETE` arrête la génération (`occupancy_indemnity_stopped_at`)
sans supprimer les échéances émises. Réponse :
`{ success, data: { enabledAt: Instant | null; amount: Money | null; stoppedAt: Day | null; generatedInstallmentIds: Uuid[] } }`.

---

## 5. Pièces déposées et génération des documents

### 5.1 Pièces déposées (lot 0, complet)

Fichier : `routes/lease-attachments-routes.ts`, service `lib/lease-endings/attachments.ts`.

| Méthode | Chemin                                               | Droit                   |
| ------- | ---------------------------------------------------- | ----------------------- |
| GET     | `R/leases/:leaseId/attachments`                      | `RENTAL_DOCUMENTS_VIEW` |
| POST    | `R/leases/:leaseId/attachments`                      | `RENTAL_DOCUMENTS_EDIT` |
| GET     | `R/leases/:leaseId/attachments/:documentId/download` | `RENTAL_DOCUMENTS_VIEW` |
| PATCH   | `R/leases/:leaseId/attachments/:documentId`          | `RENTAL_DOCUMENTS_EDIT` |

Contrôle supplémentaire dans le service, pour les trois : une pièce avec `legal_case_id`
(ou un dépôt qui en porte un) exige en plus `RENTAL_LITIGATION_VIEW` (lecture) ou
`RENTAL_LITIGATION_MANAGE` (dépôt, modification), vérifiés par `hasPermission`
(`permission-service.ts:146`) ; absent = **404** (critère 10). Un dépôt sur un congé ou une
sortie exige `RENTAL_LEASES_EDIT`.

**Dépôt** : `multipart/form-data`, multer `uploadDocument.single('file')`
(`middleware/upload-middleware.ts`, 10 Mo, PDF, DOC, DOCX, JPEG, PNG, TIFF), puis
`assertUploadMatchesDeclaredType`. Champ `payload` (JSON) :

```ts
{
  category: AttachmentCategory;
  title: string;                       // 1..200
  documentDate?: Day | null;
  description?: string | null;         // ≤ 2000
  noticeId?: Uuid | null;
  exitId?: Uuid | null;
  exitStepCode?: ExitStepCode | null;  // exige exitId
  legalCaseId?: Uuid | null;
  legalCaseStepCode?: string | null;   // exige legalCaseId
  paymentPlanId?: Uuid | null;
  visibleToTenant?: boolean;           // défaut false
  visibleToOwner?: boolean;            // défaut false
}
```

Tous les rattachements doivent appartenir **au même bail et à la même agence** (404 sinon).
Fichier écrit sous `uploads/rental/lease-attachments/<tenantId>/<leaseId>/<uuid>.<ext détectée>`
(jamais servi en statique : `/uploads/rental/...` répond 404). Réponse `201 { success, data: DocumentRef }`.
Erreurs : 400 (fichier absent, type refusé ou contenu différent du type déclaré), 404, 409 `LEASE_CLOSED`.

**Liste** : paramètres `origin` (`GENERATED` \| `UPLOADED` \| `ALL`, défaut `ALL`), `noticeId`,
`exitId`, `legalCaseId`, `category`, `page`, `limit`. Les pièces de contentieux n'apparaissent
qu'avec `RENTAL_LITIGATION_VIEW`. Réponse paginée de `DocumentRef`.

**Téléchargement** : `sendPrivateFile` (`lib/files/private-files.ts`), `Content-Disposition:
attachment`, `X-Content-Type-Options: nosniff`. Fonctionne aussi pour un document **généré** du
bail (même contrôle de droits), ce qui sert l'export.

**Modifier** : `{ title?; category?; documentDate?; description?; visibleToTenant?; visibleToOwner? }`
(pièce déposée seulement : viser un document généré répond 400 « Un document généré ne se
modifie pas. »). Aucune suppression : une pièce erronée passe `status = VOID` par la
route existante `PATCH R/documents/:documentId` (`RENTAL_DOCUMENTS_EDIT`), tracée.

### 5.2 Génération (lot 5)

Fichier : `routes/lease-ending-documents-routes.ts`.

| Méthode | Chemin                           | Droit                                                                                                                       |
| ------- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| POST    | `R/lease-ending-documents`       | `RENTAL_DOCUMENTS_GENERATE` (+ `RENTAL_LITIGATION_MANAGE` si la source est un dossier ou un échéancier, vérifié au service) |
| POST    | `R/lease-ending-documents/bulk`  | `RENTAL_DOCUMENTS_GENERATE`                                                                                                 |
| GET     | `R/lease-ending-documents/types` | `RENTAL_DOCUMENTS_VIEW`                                                                                                     |

**Générer un document** :

```ts
// corps
{
  docType: DocumentType053;
  leaseId: Uuid;
  noticeId?: Uuid | null;
  exitId?: Uuid | null;
  legalCaseId?: Uuid | null;
  paymentPlanId?: Uuid | null;
  leaseEventId?: Uuid | null;          // RENEWAL_ADDENDUM, LEASE_AMENDMENT
  templateId?: Uuid | null;            // modèle de l'agence, sinon défaut
  extra?: {                            // champs saisis à la génération
    meetingAt?: Instant;               // EXIT_INSPECTION_CONVOCATION
    meetingPlace?: string;             // ≤ 500
    documentsToBring?: string;         // ≤ 2000
    paymentDeadlineDays?: number;      // PAYMENT_FORMAL_NOTICE (défaut : réglage)
    attachmentIds?: Uuid[];            // LEGAL_TRANSMITTAL_SLIP : pièces listées (≤ 100)
    recipientPartnerId?: Uuid;         // LEGAL_TRANSMITTAL_SLIP
    proposedRent?: Money;              // RENEWAL_PROPOSAL
    proposedTermMonths?: number;
    vacateBy?: Day;                    // VACATE_COMMITMENT
  };
  sendForSignature?: boolean;          // RENEWAL_ADDENDUM, PAYMENT_PLAN_AGREEMENT, KEYS_HANDOVER_REPORT
}
```

La source requise dépend du type (table de data-model.md §6) : source absente ou d'un autre
bail = 400 ; hors agence = 404. `LEASE_END_CERTIFICATE` exige un décompte arrêté de solde nul
(409 sinon, critère « générée quand le solde est nul »). Réponse
`201 { success, data: { document: DocumentRef; signatureRequestId: Uuid | null } }`. Le
document est rattaché au bail et à sa source, donc visible dans les documents du bail
(critère 9).

**Étape de procédure (précision constatée à la réalisation, lot de raccords R2)** : le corps
accepte aussi `legalCaseStepId?: Uuid | null`. L'étape est vérifiée comme appartenant au
dossier (`legalCaseId`) ET à l'agence ; une étape d'un autre dossier ou d'une autre agence
répond la même 404 qu'une étape inexistante. Le document est alors rattaché à l'étape
(colonne `legal_case_step_id` de `rental_documents`).

**En lot** : `{ docType: 'LEASE_END_NOTICE' | 'OWNER_END_INSTRUCTION_REQUEST'; leaseIds: Uuid[] (1..200) }`.
Traitement séquentiel, réponse
`{ success, data: { generated: Array<{ leaseId: Uuid; documentId: Uuid }>; failed: Array<{ leaseId: Uuid; message: string }> } }`.

**Types** : `{ success, data: Array<{ docType: DocumentType053; label: string; source: 'LEASE' | 'NOTICE' | 'EXIT' | 'LEGAL_CASE' | 'PAYMENT_PLAN' | 'LEASE_EVENT'; legalRef: string | null; reviewRequired: boolean; extraFields: string[] }> }`
(`reviewRequired` = modèles 5, 6, 14, 15, 16, 17 à faire relire par un juriste).

**Routes existantes touchées** (lot 0) : `POST /api/v1/documents/generate` et les routes de
modèles acceptent les nouvelles valeurs de `DocumentType` dans leurs enums zod
(`document-generation-controller.ts:19`, `document-template-controller.ts:48` et `:249`) ;
`POST /api/v1/documents/generate` refuse les types 053 (400 « Utilisez la génération de fin de
bail. ») pour garder une seule entrée ; `regenerate` d'un document 053 passe par le générateur
053 ; `regenerate` d'une pièce déposée = 409 `UPLOADED_NOT_REGENERABLE`.

---

## 6. Avis d'échéance et alertes (lot 1)

Aucune route : tâche quotidienne `jobs/lease-endings-job.ts` (§9). Clés de notification
ajoutées aux registres au lot 0 :

| Clé                            | Canal                                                                                                                                            | Destinataire                                | Déclencheur                                                                                                                                                        |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `LEASE_ENDING_MANAGER_ALERT`   | IN_APP                                                                                                                                           | gestionnaire du bail, sinon administrateurs | palier atteint, bail échu (hebdo), reconduction faite, blocage de reconduction                                                                                     |
| `LEASE_ENDING_WEEKLY_DIGEST`   | EMAIL                                                                                                                                            | gestionnaires                               | récapitulatif hebdomadaire                                                                                                                                         |
| `LEASE_ENDING_SOON`            | EMAIL, WHATSAPP (`OWNER_LEASE_ENDING_SOON`)                                                                                                      | propriétaire                                | palier atteint (texte réécrit pour le propriétaire, correction 4)                                                                                                  |
| `LEASE_ENDING_TENANT_NOTICE`   | EMAIL ; WHATSAPP par la clé existante `LEASE_ENDING_SOON` (`whatsapp-notification-keys.ts:16`, destinataire locataire, jamais envoyée à ce jour) | locataire                                   | palier atteint ; texte selon situation : reconduction prévue ou démarche attendue (H12). Le gabarit WhatsApp existant est réécrit avec une variable `{{nextStep}}` |
| `LEASE_NOTICE_DEADLINE_ALERT`  | IN_APP, EMAIL                                                                                                                                    | gestionnaire                                | `noticeDeadlineAlertDays` avant la date limite de congé                                                                                                            |
| `LEASE_DEPOSIT_REFUND_DUE`     | IN_APP, EMAIL                                                                                                                                    | gestionnaire                                | `depositRefundAlertDays` avant `depositRefundDeadline`, dépôt non soldé (critère 7)                                                                                |
| `LEGAL_CASE_DEADLINE_REMINDER` | IN_APP, EMAIL                                                                                                                                    | gestionnaire                                | audience à J-3, fin de délai de grâce, date de libération, fin de garde des biens                                                                                  |
| `LEGAL_PAYMENT_PLAN_BROKEN`    | IN_APP                                                                                                                                           | gestionnaire                                | rupture d'échéancier                                                                                                                                               |
| `TENANT_NOTICE_RECEIVED`       | IN_APP                                                                                                                                           | gestionnaire                                | préavis déposé au portail                                                                                                                                          |
| `OWNER_INSTRUCTION_RECEIVED`   | IN_APP                                                                                                                                           | gestionnaire                                | instruction ou accord donné au portail                                                                                                                             |

Les destinataires externes passent par `deliverOnBestChannel` / `planChannels`
(`lib/patrimoine/notification-channels.ts`) avec le consentement du contact CRM
(`TenantClient.details.crmContactId`, `consentEmail` / `consentWhatsapp`) : sans consentement,
rien ne part et la marque n'est pas posée (H12). Anti-doublon : `NotificationMarker`, clé
`entityId = "<leaseId>::<endDate>::<palier>"` (une fois par palier et par terme, critère C).

---

## 7. Clôture, archivage, réouverture, export (lot 6)

Fichier : `routes/lease-archive-routes.ts`.

| Méthode | Chemin                             | Droit                                                                      |
| ------- | ---------------------------------- | -------------------------------------------------------------------------- |
| GET     | `R/leases/:leaseId/closure-check`  | `RENTAL_LEASES_VIEW`                                                       |
| POST    | `R/leases/:leaseId/close`          | `RENTAL_LEASES_ARCHIVE`                                                    |
| POST    | `R/leases/:leaseId/archive`        | `RENTAL_LEASES_ARCHIVE`                                                    |
| POST    | `R/leases/:leaseId/unarchive`      | `RENTAL_LEASES_ARCHIVE`                                                    |
| POST    | `R/leases/:leaseId/reopen`         | `RENTAL_LEASES_ARCHIVE` + `TENANT_SETTINGS_EDIT` (`requireAllPermissions`) |
| GET     | `R/leases/:leaseId/dossier-export` | `RENTAL_LEASES_VIEW` + `RENTAL_DOCUMENTS_VIEW` (`requireAllPermissions`)   |
| GET     | `R/leases/retention`               | `RENTAL_LEASES_ARCHIVE`                                                    |

- **Contrôle de clôture** :
  `{ success, data: { closable: boolean; blockers: Array<{ code: 'EXIT_NOT_COMPLETED' | 'BALANCE_NOT_ZERO' | 'LEGAL_CASE_OPEN' | 'NOT_ENDED' | 'ALREADY_CLOSED'; message: string }>; balance: Money; irrecoverable: boolean } }`.
  Closable = bail `ENDED`, sortie `COMPLETED`, aucun dossier `OPEN`, et solde nul **ou**
  dernier dossier clos en `IRRECOVERABLE`.
- **Clore** : corps `{ note?: string | null; archive?: boolean (défaut true) }`. Pose
  `closed_at`, `retention_until = clôture + retentionYears`, `archived_at` si `archive`, journal
  d'audit `RENTAL_LEASE_CLOSED`. 409 `LEASE_NOT_CLOSABLE` (blocages dans `errors`).
- **Archiver / désarchiver** : sans corps ; archiver exige `closed_at` (409 sinon).
- **Rouvrir** : corps `{ reason: string }` (10..1000). Efface `closed_at` et `archived_at`,
  garde `retention_until` à null, pose `reopened_*`, journal d'audit `RENTAL_LEASE_REOPENED`
  avec le motif (H, « tracée »).
- **Export du dossier** : `application/zip`, nom `dossier-bail-<leaseNumber>-<AAAAMMJJ>.zip`,
  construit en flux par `archiver` (modèle `services/tenant-data-export/archive-builder.ts`).
  Contenu : `00-sommaire.pdf` (et `00-sommaire.csv`) ; `01-contrat/`, `02-avenants/`,
  `03-evenements.csv`, `04-etats-des-lieux/`, `05-decomptes/`, `06-courriers/`,
  `07-conges/`, `08-procedure/` (seulement avec `RENTAL_LITIGATION_VIEW`), `09-pieces/`,
  `10-journal.csv`. Chaque fichier listé au sommaire avec son empreinte SHA-256. Limite :
  500 Mo cumulés (413 au-delà, message clair). Journal d'audit `RENTAL_LEASE_DOSSIER_EXPORTED`.
  Erreurs : 404.
- **Précisions constatées à la réalisation.**
  - **413 `DOSSIER_TOO_LARGE`** : l'export répond `413` avec ce code quand le dossier compte plus
    de 2 000 fichiers ou dépasse 500 Mo (somme des tailles enregistrées, vérifiée avant le
    premier octet). Un dépassement de la taille réelle constaté pendant l'envoi lève la même
    erreur ; les en-têtes étant alors partis, la connexion est interrompue.
  - **Forme de la réponse de clôture, d'archivage, de désarchivage et de réouverture** :
    `{ success, data: { leaseId: Uuid; closedAt: Instant | null; archivedAt: Instant | null; retentionUntil: Day | null } }`.
    Après une clôture : les trois dates posées (`archivedAt` nul si `archive` vaut `false`) ;
    après un archivage ou un désarchivage : `closedAt` et `retentionUntil` inchangés, `archivedAt`
    posé ou nul ; après une réouverture : les trois valeurs sont `null`.
  - Le journal est limité à 5 000 lignes dans l'export ; plafond par fichier et mention au
    sommaire : prévus par le lot de raccords R2 (§E, point 8).
- **Conservation** `GET R/leases/retention` : `status` (`expired` \| `upcoming` \| `all`,
  défaut `expired`), `page`, `limit` ; paginé de
  `{ lease: LeaseRef; closedAt: Instant; retentionUntil: Day; purgeable: boolean }` où
  `purgeable = false` si un dossier contentieux est encore `OPEN` (H10 : aucune purge).

---

## 8. Calendrier, indicateurs (lot 8)

Fichier : `routes/lease-endings-insights-routes.ts`.

| Méthode | Chemin                              | Droit                                                              |
| ------- | ----------------------------------- | ------------------------------------------------------------------ |
| GET     | `R/lease-endings/calendar`          | `RENTAL_LEASES_VIEW`                                               |
| GET     | `R/lease-endings/calendar.ics`      | `RENTAL_LEASES_VIEW`                                               |
| GET     | `R/lease-endings/indicators`        | `RENTAL_LEASES_VIEW`                                               |
| POST    | `R/leases/:leaseId/early-relisting` | `RENTAL_LEASES_EDIT` + `PROPERTIES_EDIT` (`requireAllPermissions`) |
| DELETE  | `R/leases/:leaseId/early-relisting` | `RENTAL_LEASES_EDIT` + `PROPERTIES_EDIT`                           |

- **Remise en location anticipée (J3)** : `POST` corps `{ availableFrom: Day }`. Exige un
  congé ou préavis `NOTIFIED` non tardif, ou une sortie `OPEN`, sur ce bail (409 sinon) ;
  `availableFrom` doit être postérieure ou égale à la date d'effet retenue (400 sinon). Pose
  `relisting_available_from` et passe le bien `availability = SOON_AVAILABLE`. `DELETE` remet
  `relisting_available_from` à null et le bien à `UNAVAILABLE` tant que le bail l'occupe.
  Réponse : `{ success, data: { leaseId: Uuid; propertyId: string; availableFrom: Day | null; availability: 'AVAILABLE' | 'UNAVAILABLE' | 'SOON_AVAILABLE' } }`.
  La route `PATCH R/exits/:exitId` (`availableFrom`) écrit la même colonne.

- **Calendrier** : `from`, `to` (`Day`, écart ≤ 366 jours, obligatoires), `types` (liste de
  `TERM`, `NOTICE_DEADLINE`, `RENEWAL_REQUEST_DEADLINE`, `HEARING`, `LEGAL_DEADLINE`,
  `DEPOSIT_REFUND_DEADLINE`, `EXIT_INSPECTION`). Réponse
  `{ success, data: Array<{ id: string; type; date: Day; at: Instant | null; title: string; leaseId: Uuid; legalCaseId: Uuid | null; link: string }> }`.
  Audiences et échéances de procédure seulement avec `RENTAL_LITIGATION_VIEW`.
- **ICS** : mêmes paramètres, `text/calendar; charset=utf-8`, pièce jointe `fins-de-bail.ics`,
  aucun nom de locataire dans l'ICS (référence du bail et du bien seulement).
- **Indicateurs** : `{ success, data: { rentAtRisk90d: Money; renewalRate12m: number | null; plannedVacancyDays90d: number; avgDepositRefundDays: number | null; casesByPhase: Record<LegalPhase, number>; claimInLitigation: Money; avgCaseDurationDays: number | null; avgCaseCost: Money | null; currency: Currency } }`.
  Les trois dernières valeurs sont `null` (et `casesByPhase` vide) sans `RENTAL_LITIGATION_VIEW`.
  **Précision constatée à la réalisation** : `renewalRate12m` est un **pourcentage de 0 à 100**
  (une décimale, 72.5 pour 72,5 %), non une fraction de 0 à 1 : renouvelés ÷ (renouvelés +
  partis) × 100 sur les 12 derniers mois, `null` si le dénominateur est nul.

Assistant (J4, lot 8) : deux outils de lecture ajoutés au registre (`lease_endings`,
`legal_case_status`), feature `RENTAL`, permissions `RENTAL_LEASES_VIEW` et
`RENTAL_LITIGATION_VIEW` ; aucune route HTTP nouvelle.

---

## 9. Tâche quotidienne

`jobs/lease-endings-job.ts`, `startLeaseEndingsJob()` appelé depuis `src/index.ts` à côté de
`startDocumentExpiryAlertJob` (`index.ts:72`). Cron `0 6 * * *` UTC (avant les alertes
patrimoine de 7 h), `withJobLock('lease-endings')`, une agence à la fois dans
`runWithTenantContext`, seulement pour les agences dont l'abonnement ouvre `RENTAL` quand le contrôle des abonnements est en mode `enforce` ; en mode `warn` ou `off`, toutes les agences actives sont traitées (le mode `warn` ne bloque rien). Ordre des
passes, chacune dans son module, chacune tolérante (un échec est journalisé, la passe suivante
continue) :

1. `applyEffectiveNotices` (lot 2) : un congé, un préavis ou une lettre de résiliation
   `NOTIFIED`, **non tardif**, dont la date d'effet est atteinte, est rendu effectif comme par
   la route §2 (résiliation existante, sortie ouverte) et le gestionnaire est notifié : c'est
   un fait enregistré (H4). Un congé `CONTESTED` n'a aucun effet automatique : rappel au
   gestionnaire seulement. Un congé tardif ne bloque pas la reconduction ;
2. `processLeaseTerms` (lot 1) : H1 (reconduction tacite, sauf congé non tardif en cours →
   `PENDING_NOTICE`, sauf chevauchement → `OVERLAP`), H3 (échu, à régulariser), H4 et
   correction 1 (bail résilié dont `end_date` est atteinte → `ENDED`, sans libérer le bien) ;
3. `generateDueOccupancyIndemnities` et `trackPaymentPlans` (lot 3) ;
4. `remindLegalDeadlines` (lot 3) ;
5. `alertDepositRefundDeadlines` (lot 4) ;
6. `sendLeaseEndingAlerts` (lot 1) : paliers H13, locataire et propriétaire H12 ;
7. `flagRetentionExpired` (lot 6) : signalement seulement ;
8. le lundi (`weeklyDigestWeekday`) : `sendWeeklyDigest` (lot 1).

Retour : `{ tenants: number; renewed: number; ended: number; blocked: number; alerts: number; indemnities: number; reminders: number; errors: number }`, journalisé.

---

## 10. Portails (lot 7)

### 10.1 Portail locataire — `routes/tenant-portal-lease-ending-routes.ts`

Monté `app.use('/api/portal/tenant', router)` avec `router.use(authenticate)` et
`router.use(requireTenantPortalAccess)` (motif de `tenant-portal-routes.ts`). Le bail est
toujours `req.tenantPortal.leaseId`.

| Méthode | Chemin                                         | Effet                                                                                        |
| ------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------- |
| GET     | `/lease-ending`                                | terme, reconduction, date limite de préavis, préavis déposés, sortie en cours                |
| POST    | `/lease-ending/notice`                         | dépôt du préavis en ligne (multipart facultatif `file`)                                      |
| GET     | `/lease-ending/documents/:documentId/download` | téléchargement d'un document `visible_to_tenant = true` du bail (attestation de fin de bail) |

GET :

```ts
{
  success: true;
  data: {
    endDate: Day | null;
    renewalMode: 'TACIT' | 'EXPRESS_AGREEMENT' | 'NON_RENEWABLE' | null;
    tenantNoticeMonths: number;
    latestNoticeDateForEnd: Day | null;     // dépôt au plus tard pour partir au terme
    notices: Array<{ id: Uuid; kind: 'TENANT_NOTICE'; status: NoticeStatus; requestedEffectiveDate: Day; effectiveDate: Day | null; isLate: boolean; receivedAt: Day | null; acknowledgment: { documentId: Uuid; downloadPath: string } | null }>;
    exit: {
      status: 'OPEN' | 'COMPLETED';
      exitInspectionAt: Instant | null;
      keysReturnedAt: Instant | null;
      depositRefundDeadline: Day | null;
      endCertificate: { documentId: Uuid; downloadPath: string } | null;
    } | null;
    canSubmitNotice: boolean;               // false en lecture seule ou si un préavis est en cours
  };
}
```

POST : `multipart/form-data` (multer mémoire du portail, 5 Mo, 1 fichier, puis
`assertUploadMatchesDeclaredType`), champ `payload` :
`{ requestedEffectiveDate: Day; reasonDetails?: string | null (≤ 2000); confirm: true }`.
Crée un `LeaseNotice` `TENANT_NOTICE`, `origin = TENANT_PORTAL`, `deliveryMethod = PORTAL`,
`receivedAt = aujourd'hui`, état `NOTIFIED`, contrôle de délai ; génère l'accusé de réception
(`TENANT_NOTICE_ACKNOWLEDGMENT`) ; notifie le gestionnaire. Réponse `201` : l'objet `notices[i]`.
Erreurs : 400, 403 (portail en lecture seule, garde centrale existante), 409 (préavis déjà en
cours). Limiteur de débit dédié (5 dépôts par heure et par compte).

**Précisions constatées à la réalisation (lot de raccords R2, section D)** :

- **Congés retirés.** Un préavis retiré par le gestionnaire reste listé au locataire dans
  `notices` avec son état. Seules les tentatives de dépôt non abouties, retirées par le
  système lui-même (échec technique du dépôt), ne sont pas listées.
- **`readOnly`.** La réponse du `GET /lease-ending` porte `readOnly: boolean`, vrai quand le
  portail du locataire est en lecture seule ; `canSubmitNotice` vaut alors `false`.
- **`attachmentSaved`.** La réponse du `POST /lease-ending/notice` porte
  `attachmentSaved: boolean` : `false` quand un fichier a été joint mais que son
  enregistrement a échoué. Le préavis, lui, est déposé, et l'écran le dit au locataire.
- **Aperçu et date limite.** `latestNoticeDateForEnd` et l'aperçu côté écran appliquent le
  minimum légal comme le contrôle du serveur (`notice-checks.ts`).

### 10.2 Portail propriétaire — `routes/owner-portal-lease-ending-routes.ts`

Monté `app.use('/api/portal/owner', router)` avec `authenticate`, `requireOwnerPortalAccess`.
Périmètre : baux dont `property_id ∈ req.ownerPortal.propertyIds`.

| Méthode | Chemin                                         | Effet                                                         |
| ------- | ---------------------------------------------- | ------------------------------------------------------------- |
| GET     | `/lease-endings`                               | fins de bail de ses biens (période 12 mois + échus)           |
| POST    | `/leases/:leaseId/instruction`                 | instruction : renouveler, reprendre, laisser l'agence décider |
| GET     | `/legal-cases`                                 | ses dossiers : étape, prochaine date, frais                   |
| GET     | `/legal-cases/:caseId`                         | détail limité (sans journal interne ni pièces non visibles)   |
| POST    | `/legal-cases/:caseId/consent`                 | accord pour agir (H7)                                         |
| GET     | `/lease-ending/documents/:documentId/download` | document `visible_to_owner = true` d'un de ses baux           |

```ts
type OwnerLeaseEnding = {
  leaseId: Uuid;
  leaseNumber: string;
  propertyTitle: string;
  renterName: string;
  endDate: Day | null;
  daysRemaining: number | null;
  renewalMode: "TACIT" | "EXPRESS_AGREEMENT" | "NON_RENEWABLE" | null;
  situation: LeaseSituation;
  noticeDeadline: Day | null;
  instruction: {
    value: "RENEW" | "REPOSSESS" | "AGENCY_DECIDES";
    at: Instant;
    note: string | null;
  } | null;
  canInstruct: boolean; // terme à venir, aucune instruction pour ce terme
};
type OwnerLegalCase = {
  id: Uuid;
  reference: string;
  leaseNumber: string;
  propertyTitle: string;
  phase: LegalPhase;
  currentStepLabel: string | null;
  nextDeadline: Day | null;
  costsTotal: Money;
  currentClaim: Money;
  currency: Currency;
  ownerConsentStatus: "NOT_REQUIRED" | "PENDING" | "GRANTED" | "REFUSED";
  followupSheet: { documentId: Uuid; downloadPath: string } | null;
};
```

- Instruction : corps `{ value: 'RENEW' | 'REPOSSESS' | 'AGENCY_DECIDES'; note?: string | null (≤ 1000) }`.
  Pose `owner_instruction*` pour le terme courant, notifie le gestionnaire. 409 si une
  instruction existe déjà pour ce terme. Réponse : `OwnerLeaseEnding`.
- Accord : corps `{ decision: 'GRANTED' | 'REFUSED'; note?: string | null; confirm: true }`.
  Exige `ownerConsentStatus = PENDING` (409 sinon). Pose `ownerConsentVia = OWNER_PORTAL`, écrit
  le journal, notifie. Réponse : `OwnerLegalCase`.
- Le détail d'un dossier (`/legal-cases/:caseId`) renvoie `OwnerLegalCase` plus
  `steps: Array<{ label: string; phase: LegalPhase; status: StepStatus; dueDate: Day | null; doneAt: Instant | null }>`
  et `hearings: Array<{ scheduledAt: Instant; result: string }>` ; jamais `note`, `data`,
  coordonnées d'intervenant ni journal.

Toutes les réponses de portail passent `portal-no-disk-paths.test.ts` : `downloadPath` relatif
à `/api`, jamais `file_path`.

---

## 11. Écarts constatés à la réalisation

Lot 0 (2026-12-14) — le code fait foi, ces points complètent les sections ci-dessus :

- **Ordre de montage.** Les huit routeurs d'agence 053 sont montés avant `rentalRoutes`, sinon
  `GET R/leases/retention` serait capté par `R/leases/:leaseId`. Les deux routeurs de portail
  sont montés avant les routeurs de portail existants.
- **Pièces déposées.** L'adresse du fichier est stockée dans `file_url`, `file_path` reste
  vide : les routes génériques de documents et les portails ne peuvent pas servir une pièce
  déposée. Les portails excluent `origin = UPLOADED` jusqu'au lot 7.
- **Garde de lecture seule.** `assertLeaseWritable` ne bloque pas les encaissements ni leurs
  affectations (un paiement doit toujours pouvoir s'enregistrer), ni la génération d'un reçu
  ou d'un relevé d'un bail clos ; elle bloque les contrats de bail, les écritures du bail, du
  dépôt, des états des lieux et des pénalités.
- **Référentiel de procédure.** `getProcedureReference` expose en plus `requiresOwnerConsent`.
- **Action attendue.** `deadline` de `computeExpectedAction` est un `Day` (AAAA-MM-JJ) ; les
  faits `autoRenewalBlocked` et `renewalRequestReceived` s'ajoutent à l'entrée.
- **Situation calculée.** Un bail suspendu est traité comme un bail actif ; un bail brouillon
  ou annulé n'est jamais « échu » ; une sortie ouverte sans clés rendues ne vaut pas décision ;
  une reconduction bloquée, ou une instruction de reprise du propriétaire, retire la mention
  « reconduction planifiée » ; un dossier contentieux ouvert ne produit pas d'action attendue
  (le dossier porte sa propre échéance).
- **Durée en mois.** Mois entiers entre le début et le lendemain de la fin (un bail du
  1er janvier au 31 décembre compte 12 mois).
- **Notifications.** La clé WhatsApp `LEASE_ENDING_SOON` (locataire) est activée par choix de
  l'agence ; les clés affichées dans l'application seulement (alerte du gestionnaire, plan
  rompu, préavis reçu, instruction du propriétaire) n'ont pas de gabarit e-mail ni WhatsApp.
  Limite du préavis en ligne : 5 par heure et par compte.
- **Menu.** Le modèle de navigation n'a pas de sous-titre : l'entrée s'appelle « Contentieux
  et expulsions », le mot « déguerpissement » figure en sous-titre de la page (lot 3).
- **Client web.** Les actions de clôture, d'archivage et de réouverture sont typées au lot 6.
