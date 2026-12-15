# Modèle de données — ImmoTopia

Ce document décrit le schéma Prisma tel qu'il est aujourd'hui, sans recopier
la liste des champs. Pour les colonnes exactes, ouvrir
`packages/api/prisma/schema.prisma`.

`docs/architecture/database-schema.md` est **partiel et daté**
(2025-01-27, écrit pour 38 des 269 modèles actuels d'après
[docs/README.md](../README.md)). Ne pas s'y fier pour un travail en cours :
`schema.prisma` est la seule référence à jour.

## Compte exact (2026-12-15)

Compté avec :

```bash
grep -c "^model " packages/api/prisma/schema.prisma   # 301
grep -c "^enum "  packages/api/prisma/schema.prisma   # 284
wc -l packages/api/prisma/schema.prisma               # 12712 lignes
```

- **301 modèles**
- **284 enums**

Les comptages de la section « Scoping par tenant » (110 et 23 modèles) datent encore du
2026-09-27 et n'ont pas été recomptés.

## Modèles par domaine

Regroupement fonctionnel (un modèle n'apparaît qu'une fois, dans son domaine
principal ; certains domaines se recoupent — par exemple `Property` sert à la
fois au CRM et à la gestion locative).

| Domaine                              | Modèles principaux                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Rôle                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plateforme / agences                 | `Tenant`, `TenantModule`, `Invitation`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | L'agence elle-même, ses modules activés, ses invitations.                                                                                                                                                                                                                                                                                                                                                                                                              |
| Abonnements & facturation par packs  | `Subscription`, `SubscriptionItem`, `Invoice`, `InvoiceLine`, `PlatformInvoiceSequence`, `PlatformInvoicePayment`, `PlatformPaymentCheckout`, `CatalogItem`, `CatalogCapacity`, `CapacityOverride`, `LotActivation`, `UsageSnapshot`, `QuotaAlert`, `SubscriptionExtensionRequest`                                                                                                                                                                                                                                                                                                                                   | Packs commerciaux, réserve de lots, dépassements facturés, factures émises par la plateforme (voir [PLAN-ABONNEMENTS.md](PLAN-ABONNEMENTS.md)).                                                                                                                                                                                                                                                                                                                        |
| Utilisateurs / RBAC                  | `User`, `RefreshToken`, `PasswordResetToken`, `EmailVerificationToken`, `Membership`, `Role`, `Permission`, `RolePermission`, `UserRole`, `RoleMenuAccess`                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Comptes, sessions, rattachement à une ou plusieurs agences (`Membership`), permissions, profils d'utilisateurs (standards, ou propres à une agence par `Role.tenantId`).                                                                                                                                                                                                                                                                                               |
| CRM                                  | `CrmContact`, `CrmContactRole`, `CrmDeal`, `CrmActivity`, `CrmDealProperty`, `CrmTag`, `CrmContactTag`, `CrmContactTargetZone`, `CrmNote`                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Contacts, opportunités, activités commerciales.                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Biens                                | `Property`, `PropertyTypeTemplate`, `PropertyMedia`, `PropertyDocument`, `PropertyStatusHistory`, `PropertyVisit`, `PropertyVisitCollaborator`, `PropertyMandate`, `PropertyQualityScore`, `PropertyOwnershipShare`                                                                                                                                                                                                                                                                                                                                                                                                  | Fiches de biens, médias, mandats, visites, indivision.                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Géographie                           | `Country`, `Region`, `Commune`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Référentiel hiérarchique public, partagé entre agences.                                                                                                                                                                                                                                                                                                                                                                                                                |
| Gestion locative                     | `TenantClient`, `RentalLease`, `RentalLeaseCoRenter`, `RentalInstallment`, `RentalInstallmentItem`, `RentalPayment`, `RentalPaymentAllocation`, `RentalRefund`, `RentalPenaltyRule`, `RentalPenalty`, `RentalSecurityDeposit`, `RentalDepositMovement`, `RentalDocument`, `DocumentTemplate`, `DocumentCounter`, `RentalPaymentDeclaration`, `RentalReceivingNumber`, `RentalDeclaredPaymentSettings`, `RentalPaymentProofRead`, `RentalPaymentReminder`, `LeaseEvent`, `LeaseInspection`, `LeaseInspectionPhoto`, `LeaseManagementTerms`, `RentBillingRun`                                                          | Cycle de vie du bail : échéances, paiements, pénalités, caution, états des lieux.                                                                                                                                                                                                                                                                                                                                                                                      |
| Paiement en ligne                    | `PaymentGatewayConfig`, `OnlinePaymentCheckout`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Configuration et sessions de paiement PaySecureHub par agence (lot 7). `secureLinkId` rattache un checkout au lien de paiement qui l'a créé (lot C5) ; la spec 049 y ajoute le motif de `REVIEW` et la décision du gestionnaire.                                                                                                                                                                                                                                       |
| Finance / comptabilité générale      | `ChartOfAccount`, `AccountingJournal`, `JournalEntry`, `JournalEntryLine`, `OwnerAccount`, `OwnerAccountTransaction`, `AgencyFinanceSettings`, `ThirdPartyAccount`, `ThirdPartyMovement`, `VoidDocument`                                                                                                                                                                                                                                                                                                                                                                                                             | Plan comptable, écritures, comptes tiers/propriétaires, annulation de documents.                                                                                                                                                                                                                                                                                                                                                                                       |
| Propriétaires & honoraires           | `OwnerManagementTerms`, `ManagementFee`, `AgentCommissionRate`, `OwnerStatement`, `OwnerStatementItem`, `OwnerPayout`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Conditions de gestion, honoraires, relevés et reversements aux propriétaires.                                                                                                                                                                                                                                                                                                                                                                                          |
| Patrimoine                           | `Asset`, `AssetValuation`, `PropertyLoan`, `PropertyExpense`, `WorkProgram`, `PatrimonyDocument`, `PatrimonyCashPlanSettings`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Valorisation d'actifs, emprunts, travaux liés à un bien détenu ; plan de trésorerie prévisionnel : `PropertyExpense.recurrence` / `recurrenceEndDate` (enum `ExpenseRecurrence`) et date d'exigibilité de la taxe foncière par agence (`PatrimonyCashPlanSettings`, un enregistrement par agence, deux champs nuls = non renseignée, contrainte CHECK : les deux nuls ou les deux renseignés) ; `Asset` est la racine multi-classes (ADR-005 patrimoine multi-actifs). |
| Trésorerie & caisse                  | `CashSession`, `TreasuryAccount`, `TreasuryTransfer`, `RentWithholding`, `TaxRemittance`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Sessions de caisse d'agence, comptes de trésorerie, retenues et reversements fiscaux.                                                                                                                                                                                                                                                                                                                                                                                  |
| Syndic / copropriété                 | `Syndicate`, `SyndicateLot`, `LotTenantAssignment`, `LotOwnerProfile`, `LotTenantProfile`, `SyndicateMaintenanceLink`, `SyndicateContractLink`, `ChargeCall`, `ChargeCallBatch`, `ChargePayment`, `GeneralMeeting`, `GMAgendaItem`, `GMResolution`, `GMVote`, `GMProxy`, `ServiceProvider`, `MaintenanceContract`, `CommonAreaAsset`, `SyndicateDocument`, `SyndicateFund`, `SyndicPaymentMethod`, `PaymentReminder`, `LatePaymentPenalty`, `PaymentSchedule`, `PaymentScheduleInstalment`, `ReminderConfig`, `SyndicateBudget`, `BudgetLineItem`, `BudgetAllocation`, `SyndicateIncident`, `IncidentCostImputation` | Assemblées générales, appels de charges, budgets, incidents de copropriété.                                                                                                                                                                                                                                                                                                                                                                                            |
| Chantiers (promotion / construction) | `ConstructionSite`, `CostCategory`, `CostAllocation`, `CashVoucher`, `SiteBudget`, `SiteBudgetLine`, `SiteBudgetAlert`, `BudgetAmendment`, `BudgetAmendmentLine`, `PurchaseOrder`, `PurchaseOrderLine`, `SiteProgressEntry`, `SiteLot`, `LandLease`, `LandLeasePayment`, `LandLeaseAccrual`, `Partnership`, `PartnershipShare`, `PartnershipDistribution`, `Employee`, `SalaryNote`, `SalaryPayment`, `Contractor`, `ContractorContract`, `ProgressStatement`, `ContractorPayment`, `RetentionGuarantee`                                                                                                             | Suivi financier d'un chantier : budgets, avenants, bons de commande, associations, salaires, tâcherons.                                                                                                                                                                                                                                                                                                                                                                |
| Fournisseurs                         | `Supplier`, `SupplierInvoice`, `SupplierInvoiceLine`, `SupplierPayment`, `SupplierPaymentAllocation`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Achats et règlements fournisseurs.                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Stock                                | `StockSettings`, `StockItem`, `StockLocation`, `StockBalance`, `StockMovement`, `StockCount`, `StockCountLine`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Articles, entrepôts, mouvements et inventaires.                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Maintenance                          | `MaintenanceTicket`, `MaintenanceTicketAttachment`, `MaintenanceTicketComment`, `MaintenanceTicketStatusHistory`, `MaintenanceVendor`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Tickets d'incident locatif et prestataires.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Ventes immobilières                  | `SaleMandate`, `SaleOffer`, `SaleAgreement`, `SaleAgreementCondition`, `SalePaymentMilestone`, `SaleCommission`, `SaleCommissionPayment`                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Mandats de vente, offres, compromis, commissions.                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Communication                        | `Communication`, `CommunicationPreference`, `EmailNotificationConfig`, `WhatsappNotificationConfig`, `WhatsappGroupInviteLog`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Historique et configuration des canaux e-mail/WhatsApp.                                                                                                                                                                                                                                                                                                                                                                                                                |
| Newsletter                           | `NewsletterList`, `NewsletterSubscriber`, `NewsletterCampaign`, `NewsletterCampaignRecipient`, `NewsletterTemplate`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Listes de diffusion et campagnes.                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Documents & audit                    | `AuditLog`, `SavedContactSearch`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Piste d'audit plateforme, recherches sauvegardées.                                                                                                                                                                                                                                                                                                                                                                                                                     |

**Patrimoine — hypothèses de projection.** `PropertyYieldAssumption` (table `property_yield_assumptions`, spec 029) enregistre les hypothèses de projection d'un bien : `years`, `valueGrowthRate`, `rentGrowthRate`, `expenseGrowthRate`, `vacancyRate` (Decimal(7,4), servis en `number`), `tenantId` direct, `updatedByUserId`. Clé unique `propertyId` : une ligne par bien, écrite par upsert, supprimée en cascade avec le bien ou l'agence.

## Patrimoine multi-actifs (lot 1, ADR-005)

Migration `20261004160000_patrimoine_multi_actifs`. Détail :
[specs/023-patrimoine-multi-actifs/data-model.md](../../specs/023-patrimoine-multi-actifs/data-model.md).

- Enums : `AssetClass` (10 classes), `AssetStatus` (`ACTIVE`, `DISPOSED`, `ARCHIVED`),
  `ValuationReliability` (`HIGH`, `MEDIUM`, `LOW`).
- `Asset` (table `assets`, porte `tenantId`) : racine du patrimoine. `propertyId`
  unique et facultatif (FK `Property`, `Restrict`), réservé à `REAL_ESTATE`
  (CHECK `assets_property_only_real_estate_chk`). `details` JSON + `detailsVersion`.
- `AssetValuation`, `PropertyLoan`, `PropertyHolding` : `propertyId` devient
  facultatif, `assetId` facultatif s'ajoute. CHECK SQL : valorisation et part
  détenue = exactement un de (`property_id`, `asset_id`) ; prêt = au plus un
  (aucun = dette personnelle). `PropertyHolding` : unicité `(assetId, entityId)` en
  plus de `(propertyId, entityId)`. Suppression d'un actif : cascade sur ses
  valorisations et parts, `Restrict` sur ses prêts (une dette ne disparaît pas en
  silence). `AssetValuation` gagne `source` et `reliability` (lot 2).
- Lot 2 (spec 024), migration `20261004180000_valorisation_par_classe` :
  `ValuationMethod` passe de 3 à 11 valeurs (`DEPRECIATION_LINEAR`,
  `DEPRECIATION_DECLINING`, `EQUITY_SHARE`, `UNIT_COST`, `BALANCE`,
  `ACCRUED_SAVINGS`, `DISCOUNTED_CLAIM`, `UNIT_VALUE`) et `AssetValuation` gagne
  `reliabilityReasons` (`text[] NOT NULL DEFAULT '{}'`, clés de raison stables ; écrit à la saisie, la lecture
  recalcule la fiabilité effective).
- Lot 3 (spec 025), migration `20261004190000_patrimoine_scenarios` : enum
  `ProjectionScenarioKey` (`PRUDENT`, `CENTRAL`, `OPTIMISTIC`) et `PatrimonyScenario`
  (table `patrimony_scenarios`, porte `tenantId`, FK `Tenant` en `Cascade`) : hypothèses
  (`assumptions`) et opérations de simulation (`operations`) en JSON versionné
  (`schemaVersion`), jamais de résultat de calcul. Unicité `(tenantId, name)`, index
  `(tenantId, updatedAt)` ; CHECK SQL `horizon_years BETWEEN 1 AND 30` et
  `char_length(name) BETWEEN 1 AND 120`.
- `PatrimonyDocument` : `assetId` facultatif (`SetNull`).
- `PropertyExpense`, `WorkProgram`, `OwnerStatement*` : inchangés, rattachés au bien.
- Lot 4A (spec 026), migrations `20261004220000_particulier_enums` (valeurs d'enum, seules dans leur
  transaction) et `20261004220100_particulier_catalogue` (lignes de catalogue) : `TenantType.PARTICULIER`
  (espace personnel), `CapacityKey.ACTIFS` (actifs `Asset` non archivés du tenant) et les packs
  `PARTICULIER_GRATUIT` (0 FCFA, 10 actifs) et `PARTICULIER_PLUS` (2 900 FCFA HT/mois, 100 actifs ; prix et
  plafonds provisoires, modifiables via `updateCatalogItem` sans migration), `tierGroup = PARTICULIER`. Aucune
  table ni colonne nouvelle.
- Lot 4B (spec 026), aucune table : l'unicité « un espace personnel par utilisateur » et le plafond d'actifs du
  palier gratuit tiennent sous concurrence par verrou consultatif de transaction
  (`pg_advisory_xact_lock(hashtext(userId))` à la création d'espace, `hashtext(tenantId)` à la création d'actif),
  pas par contrainte d'unicité.
- Données : un `Asset` `REAL_ESTATE` est créé par bien portant des données
  patrimoniales ou détenu en propre (activation `HELD_PROPERTY` ouverte) ; les
  biens sans tenant sont ignorés ; aucune ligne existante n'est réécrite.
- Le comptage de cette section (192 modèles) date du 2026-09-27 ; il a été recompté au
  2026-11-09 (269 modèles, `Asset` inclus).

## Motifs transverses

### Scoping par tenant

Le schéma ne porte **pas** un champ `tenantId` uniforme : deux conventions
coexistent, vérifiées par comptage direct sur `schema.prisma` :

- **110 modèles** portent un champ `tenantId` (camelCase, convention
  actuelle).
- **23 modèles plus anciens** portent le champ non mappé `tenant_id`
  (snake_case, nom de champ Prisma identique au nom de colonne).

`utils/tenant-ownership.ts` (`assertBelongsToTenant`) accepte les deux via
son option `tenantField`. `utils/prisma-tenant-guard-extension.ts` dérive la
liste des modèles gardés directement de `Prisma.dmmf` en cherchant l'un ou
l'autre champ — rien à maintenir à la main pour un modèle qui en porte un.

Les modèles qui ne portent ni l'un ni l'autre relèvent de deux catégories,
vérifiées automatiquement par
`packages/api/__tests__/unit/schema-tenant-coverage.test.ts` :

- **ENFANT** : pas de champ d'agence propre, mais un chemin de relation
  obligatoire déclaré dans `CHILD_MODELS` vers un ancêtre cloisonné (exemples
  vérifiés dans le test : `CrmContactTag` → `contact`, `PropertyQualityScore`
  → `property`, `ChargePayment` → `chargeCall` → `syndicate`).
- **GLOBAL** : plateforme, sans notion d'agence, listé et commenté un par un
  dans `GLOBAL_MODELS` — par exemple `User` (un compte peut appartenir à
  plusieurs agences via `Membership`), `Tenant` lui-même, `Permission`
  (catalogue), `Country`/`Region`/`Commune` (référentiel
  géographique public), `PropertyTypeTemplate` et `CatalogItem`/
  `CatalogCapacity` (catalogues partagés entre agences).

`Role` n'est plus GLOBAL : il porte un `tenantId` facultatif (NULL = profil standard
de la plateforme). Il n'est donc ni dans `GLOBAL_MODELS` ni cloisonné par la garde
Prisma : il figure dans `EXEMPT_MODELS` de `utils/prisma-tenant-guard-extension.ts`, et
son périmètre d'agence est posé par `lib/rbac/tenant-roles.ts` (voir
[`Role`](#role--profils-standards-et-profils-dagence)).

Un nouveau modèle qui n'entre dans aucune des trois catégories fait échouer
ce test avec un message qui indique quoi faire — c'est le test à faire
passer pour tout nouveau modèle (voir AGENTS.md).

Pour les biens et leurs enfants spécifiquement (médias, documents,
historique de statut — non cloisonnés directement), le chemin obligatoire
passe par `utils/property-tenant-guard.ts`
(`getPropertyForTenant(propertyId, tenantId)`), qui lève `NotFoundError` si
le bien n'existe pas ou appartient à une autre agence — la même erreur dans
les deux cas, pour ne jamais confirmer l'existence d'un bien d'une agence
tierce.

### `Role` — profils standards et profils d'agence

Table `roles`. Le modèle n'est plus purement global : depuis la migration
`20261212090000_tenant_custom_roles`, une agence peut créer ses propres
profils d'utilisateurs ([spec 052](../../specs/052-profils-utilisateurs/spec.md)).

| Champ                              | Sens                                                                                                                                                                                                     |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tenantId` (nullable, FK `Tenant`) | `onDelete: Cascade`, index. **NULL** : profil standard de la plateforme (`TENANT_ADMIN`, `TENANT_AGENT`…, rôles `PLATFORM`). **Agence** : profil personnalisé de cette agence seule, supprimé avec elle. |
| `key` (`@unique`)                  | Unique sur toute la plateforme. Pour un profil personnalisé : clé générée par le serveur, `TENANT_CUSTOM_` + 32 caractères hexadécimaux (uuid sans tirets, majuscules), jamais saisie ni affichée.       |
| `scope`                            | `TENANT` pour un profil personnalisé.                                                                                                                                                                    |

Règles :

- Les lignes existantes gardent `tenant_id` NULL : elles restent des profils
  standards, sans changement de comportement.
- `Role` est exempté de la garde tenant Prisma (`EXEMPT_MODELS` de
  `prisma-tenant-guard-extension.ts`) : `tenantId` est nullable par conception.
  Le périmètre d'agence est posé par `packages/api/src/lib/rbac/tenant-roles.ts`
  (`tenantRoleScopeWhere`, `findAssignableRolesOrThrow`, `SYSTEM_ROLE_WHERE`).
  Tout code qui lit ou attribue un rôle pour une agence passe par cette brique
  (règle : [SECURITY.md](../governance/SECURITY.md) §4).
- Le nom d'un profil personnalisé est unique dans l'agence (sans casse ni
  espaces de bord) et distinct de celui d'un profil standard. Ce contrôle vit
  dans le service, pas dans une contrainte SQL : seul `key` est `@unique`.
- Plafond : 50 profils personnalisés par agence (`MAX_CUSTOM_ROLES_PER_TENANT`).
- La permission `TENANT_ROLES_MANAGE` (gestion des profils), créée par la même
  migration, est accordée à `TENANT_ADMIN` et `PLATFORM_SUPER_ADMIN` ; elle n'est
  jamais attribuable à un profil personnalisé.
- `UserRole` est inchangé ; le calcul des permissions ignore un profil rattaché à une autre
  agence que celle du contexte ; les invitations revalident leurs profils à l'acceptation (un
  profil disparu ou d'une autre agence est ignoré). Un profil personnalisé se porte comme
  n'importe quel rôle.
- Migration additive et idempotente : colonne, index, clé étrangère, permission.

### `RoleMenuAccess` — menus coupés : défaut + surcharge par agence

Table `role_menu_access`. Les clés de rôle (`Role.key`) sont uniques sur toute la
plateforme, y compris celles des profils d'agence (`TENANT_CUSTOM_<hex>`). Une
décision de menu est soit un **défaut** valable pour toutes les agences, soit une
**surcharge** propre à une agence.

| Champ                              | Sens                                                                                                                                                                                            |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tenantId` (nullable, FK `Tenant`) | `onDelete: Cascade`. **null** : défaut de toutes les agences pour un rôle `TENANT` ou de portail, périmètre plateforme pour un rôle `PLATFORM`. **Agence** : surcharge pour cette agence seule. |
| `roleKey`                          | Clé de rôle ou pseudo-rôle de portail (`PORTAL_OWNER`, `PORTAL_RENTER`), sans FK.                                                                                                               |
| `menuKey`, `enabled`               | Clé de menu opaque (catalogue côté web) ; seul `enabled = false` masque.                                                                                                                        |

Règles :

- **Résolution par (rôle, menu)** : la ligne de l'agence l'emporte ; à défaut,
  la ligne null ; à défaut, rien (= autorisé). Le cumul de rôles s'applique
  ensuite aux valeurs effectives : un menu n'est coupé que si un rôle le coupe
  et qu'aucun ne l'autorise. Sans agence, seules les lignes null comptent.
- Une agence créée hérite du défaut. Les lots qui coupent des menus pour un
  rôle (ex. Magasinier, Chef de chantier) le font une fois, en ligne null, pour
  toutes les agences.
- Une sauvegarde d'agence (`PUT /api/roles/menu-access/:roleKey?tenantId=`)
  écrit la carte **complète** du rôle : elle fige donc ses valeurs, même
  identiques au défaut, et ne suit plus les changements ultérieurs du défaut.
  « Revenir au défaut » envoie `{}` : la surcharge est effacée et l'agence
  retombe sur le défaut.
- Écriture : sans `tenantId`, un rôle `TENANT` ou de portail écrit le défaut ;
  un rôle `PLATFORM` l'interdit avec `tenantId` (400). Agence ou rôle inconnu : 404.
- Unicité : `@@unique([tenantId, roleKey, menuKey])`, plus un index unique
  partiel SQL `ON role_menu_access(role_key, menu_key) WHERE tenant_id IS NULL`
  (Postgres tient les NULL pour distincts). Prisma ne sait pas exprimer ce
  second index : il vit dans la migration `..._role_menu_access_par_agence`.
- `tenantId` est nullable par conception : le modèle est dans `EXEMPT_MODELS`
  de `prisma-tenant-guard-extension.ts`, comme `UserRole` ; les requêtes
  nomment toujours explicitement le périmètre.
- Migration : colonne, FK et index uniquement ; les lignes existantes
  deviennent le défaut de toutes les agences (comportement inchangé).

### Précision monétaire

Tous les montants sont typés `Decimal` avec une échelle explicite —
**203 déclarations `Decimal` dans le schéma** (compté par `grep -c Decimal`).
Convention observée : `@db.Decimal(12, 2)` ou `@db.Decimal(14, 2)` pour les
montants (loyers, échéances, paiements, factures), `@db.Decimal(5, 2)` pour
les taux/pourcentages, `@db.Decimal(12, 4)` pour certains taux de pénalité.
Jamais de `Float` pour un montant.

### Dates

`DateTime` partout (`created_at`/`createdAt`, `updated_at`/`updatedAt` avec
`@updatedAt`), cohérent avec les deux conventions de nommage de champs
décrites ci-dessus. Les dates métier (échéance, début/fin de bail...)
suivent la même convention que le reste du modèle auquel elles appartiennent.

### Migrations : horodatages dupliqués

**Horodatages dupliqués actuels** (préfixe de 14 chiffres partagé par plusieurs dossiers de migration) :

- `20260928120000` : `abonnements_paiement`, `charge_call_notice_sent_at`
- `20261007090000` : `audit_deux_niveaux`, `patrimoine_hypotheses_projection`
- `20261007100000` : `audit_tenant_permission`, `patrimoine_plan_tresorerie`
- `20261007110000` : `audit_backfill_crm_deal_keys`, `secure_links`
- `20261007120000` : `audit_platform_permissions`, `patrimoine_assurances_sinistres`
- `20261007130000` : `notification_markers`, `patrimoine_regularisation_fonciere`
- `20261007140000` : `audit_seals`, `patrimoine_acces_tiers`
- `20261015100000` : `signature_enums`, `syndic_ag_en_direct`
- `20261015120000` : `signatures_incluses_packs`, `syndic_paiement_mobile`
- `20261017120000` : `signature_prelevement_types`, `syndic_ag_media_moderation`

**Pourquoi ne pas les renommer :** Ces migrations ont déjà été appliquées en staging et en production. La table `_prisma_migrations` les indexe par nom de dossier ; renommer un dossier ferait rejouer `migrate deploy` sur ces migrations, ce qui causerait une duplication des changements ou des erreurs. Aucun renommage n'est acceptable après un déploiement.

**Règle pour l'avenir :** Tout nouvel horodatage doit être unique au moment de la création. Avant de créer un dossier de migration, vérifier l'unicité du préfixe (14 chiffres) avec :

```bash
ls packages/api/prisma/migrations | cut -c1-14 | sort | uniq -d
```

Le résultat doit être vide pour le nouveau préfixe.

**Localisation des scripts** : Les fichiers `.ts` ou `.js` n'habitent jamais dans `migrations/`. Les scripts seed vivent dans `seeds/` (ex. `seed_syndic_v2_migration.ts`), pas dans `migrations/`.

### Suppression logique

**Aucun champ `deletedAt` dans le schéma** (0 occurrence, vérifié par
`grep -c deletedAt`). Il n'y a donc pas de motif de suppression logique
généralisé : l'archivage/l'annulation passent par un enum de statut dédié
sur chaque modèle concerné (`PropertyStatus.ARCHIVED`,
`RentalLeaseStatus.CANCELED`, `RentalDocumentStatus.VOID`,
`SubscriptionStatus.CANCELED`, etc.), pas par un champ générique. 36 modèles
portent en revanche un booléen `isActive` (référentiels géographiques,
rôles, prestataires...) pour un statut actif/inactif simple.

### Enums d'état importants

- `RentalLeaseStatus` : `DRAFT → ACTIVE → SUSPENDED → ENDED/CANCELED`.
- `RentalInstallmentStatus` : `DRAFT → DUE → PARTIAL → PAID/OVERDUE/CANCELED`.
- `RentalPaymentStatus` : `PENDING → SUCCESS/FAILED/CANCELED/REFUNDED/PARTIALLY_REFUNDED`.
- `ExpenseRecurrence` : `ONE_OFF` (défaut, dépense ponctuelle) / `MONTHLY` / `QUARTERLY` / `ANNUAL` ; `PropertyExpense.paidAt` est la date de la dépense ponctuelle ou la date d'ancrage de la récurrence (occurrences à `paidAt + k × pas`, jusqu'à `recurrenceEndDate`).
- `PropertyStatus` : `DRAFT → UNDER_REVIEW → AVAILABLE → RESERVED/UNDER_OFFER → RENTED/SOLD → ARCHIVED`.
- `SubscriptionStatus` : `TRIALING → ACTIVE → PAST_DUE → CANCELED/SUSPENDED`.
- `LandRegularizationStatus` : `EN_COURS → TERMINEE/ABANDONNEE` (réouverture possible avec motif) ;
  `LandStepStatus` : `A_FAIRE ↔ EN_COURS ↔ BLOQUEE`, `→ TERMINEE` (voir la section
  « LandRegularization »).
- `InvoiceStatus` : `DRAFT → ISSUED → PAID/FAILED/CANCELED/REFUNDED`.
- `TenantStatus` : `PENDING → ACTIVE → SUSPENDED`.
- `MembershipStatus` : `PENDING_INVITE → ACTIVE → DISABLED`.
- `SyndicateStatus`, `MeetingStatus`, `ResolutionResult` : cycle de vie
  d'une assemblée générale de copropriété (voir `docs/README.md` §
  « PR empilées Syndic » pour le contexte récent).

## SecureLink — liens publics à jeton (lot A3, spec 031)

Modèle générique des liens partageables sans compte, ajouté par la spec
[031](../../specs/031-patrimoine-canaux-liens-securises/spec.md) ; le premier usage est
le rapport mensuel d'un propriétaire, le second l'accès des tiers de confiance (lot B3, spec
[034](../../specs/034-patrimoine-acces-tiers-confiance/spec.md), section suivante). Il relève
du domaine « Documents & audit » ; les comptes ci-dessus ne le comptent pas tant que la
migration n'est pas fusionnée. Modèle de menace : [SECURITY.md](../governance/SECURITY.md),
sections « 12 bis. Liens publics à jeton » et « 12 ter. Accès des tiers de confiance ».

| Champ             | Type              | Règle                                                                                                                                                                                      |
| ----------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`              | `String` (UUID)   | clé primaire (colonne texte, `@default(uuid())`) ; table `secure_links`                                                                                                                    |
| `tenantId`        | `String`          | agence propriétaire du lien, obligatoire ; relation `Tenant`, `onDelete: Cascade`                                                                                                          |
| `scope`           | `SecureLinkScope` | portée du lien ; trois valeurs : `OWNER_MONTHLY_REPORT`, `INSTALLMENT_PAYMENT` (spec 039) et `EXTERNAL_ACCESS_GRANT` (lot B3) ; une route n'accepte que sa propre portée                   |
| `objectType`      | `String`          | nom du modèle visé (`"OwnerStatement"` ; `"ExternalAccessGrant"` pour l'accès d'un tiers de confiance ; `"RentalInstallment"` pour le paiement d'une échéance)                             |
| `objectId`        | `String`          | identifiant de l'objet visé                                                                                                                                                                |
| `tokenHash`       | `String` (unique) | SHA-256 du jeton ; **jamais le jeton**                                                                                                                                                     |
| `expiresAt`       | `DateTime`        | 7 jours par défaut (`SECURE_LINK_DEFAULT_TTL_DAYS`), 30 au plus (`SECURE_LINK_MAX_TTL_DAYS`) ; pour un accès tiers, jamais au-delà de l'échéance de l'accès (`maxExpiresAt` à la création) |
| `revokedAt`       | `DateTime?`       | posé à la révocation ; la ligne est conservée                                                                                                                                              |
| `createdByUserId` | `String?`         | utilisateur créateur ; nul pour un lien créé par le job mensuel ; relation `User` `onDelete: SetNull` ; jamais `include: user`                                                             |
| `viewCount`       | `Int` (défaut 0)  | consultations réussies, incrémenté atomiquement ; **non incrémenté** pour la portée `EXTERNAL_ACCESS_GRANT` (le compteur est sur l'accès)                                                  |
| `lastViewedAt`    | `DateTime?`       | dernière consultation réussie                                                                                                                                                              |
| `createdAt`       | `DateTime`        | création                                                                                                                                                                                   |
| `updatedAt`       | `DateTime`        | `@updatedAt`                                                                                                                                                                               |

**Index** : unique sur `tokenHash` (retrouve la ligne depuis le jeton reçu) ; index sur
`tenantId` ; index sur `(tenantId, objectType, objectId)` (liste des liens d'un relevé) ;
index sur `expiresAt`. Les colonnes sont en snake_case (`tenant_id`, `token_hash`…) ; le champ
Prisma reste en camelCase.

**Règles** :

- **Jeton** : 32 octets aléatoires, base64url, renvoyé **une seule fois** à la création ;
  seul son SHA-256 est stocké. Aucune colonne, aucun journal ni `AuditLog` ne contient le
  clair (ni le hash). Un jeton oublié ne se relit pas : on en crée un autre.
- **Pas de clé étrangère polymorphe** : `objectType` + `objectId` sont des chaînes, sans
  `@relation` vers l'objet visé. Le lien survit donc à l'objet sans contrainte ; la
  vérification relit l'objet par `id` **et** `tenantId` du lien, et refuse (404 uniforme) si
  l'objet a disparu. Ajouter une portée = ajouter une valeur à l'enum et une fonction de
  lecture de l'objet, sans toucher au schéma des modèles visés. La valeur
  `EXTERNAL_ACCESS_GRANT` a été ajoutée par une migration **séparée** de celle des tables du
  lot B3 (`20261007140100_secure_link_scope_external_access`, `ALTER TYPE … ADD VALUE`) :
  PostgreSQL interdit d'employer une valeur d'enum dans la transaction qui l'ajoute.
- **Isolation** : `tenantId` direct, donc gardé automatiquement par l'extension Prisma et
  vérifié par `schema-tenant-coverage.test.ts`. La recherche par `tokenHash` est la seule
  lecture faite avant que le contexte d'agence existe ; elle est confinée à
  `lib/secure-links` (voir SECURITY.md).
- **Cycle de vie** : actif tant que `revokedAt` est nul et `expiresAt` est futur. Pas de
  statut stocké : l'état se calcule. Pas de suppression logique générique : `revokedAt`
  sert d'historique.
- **Aucune réponse n'expose `tokenHash`** ; les listes d'agence renvoient l'identifiant, la
  portée, l'objet visé, les dates, `viewCount`, `lastViewedAt` et un état calculé
  (`ACTIVE`, `EXPIRED`, `REVOKED`).
- **Hors export d'agence** : `SecureLink` est exclu de l'export de données de l'agence
  (`services/tenant-data-export/model-registry.ts`, `EXCLUDED_MODELS`), car le hash est un
  secret d'accès ; les consultations restent dans `AuditLog`. Les quatre modèles
  `ExternalAccessGrant*` du lot B3, eux, sont exportés (section suivante).

## ExternalAccessGrant — accès des tiers de confiance (lot B3, spec 034)

Accès nominatif en lecture seule qu'une agence ouvre à un notaire, un expert-comptable ou un
banquier sur un périmètre **explicite** de biens (spec
[034](../../specs/034-patrimoine-acces-tiers-confiance/spec.md)). Le lien d'accès est un
`SecureLink` de portée `EXTERNAL_ACCESS_GRANT` ; le grant ne porte **jamais** de jeton ni
d'empreinte : le secret reste dans `SecureLink`. Quatre modèles et deux enums, migration
additive `20261007140000_patrimoine_acces_tiers`. Rattachés au domaine « Patrimoine » ; les
comptes de modèles et d'enums ci-dessus ne les comptent pas tant que la migration n'est pas
fusionnée. Modèle de menace : [SECURITY.md](../governance/SECURITY.md), section « 12 ter.
Accès des tiers de confiance ».

**Enums.**

| Enum                    | Valeurs                                                                                              |
| ----------------------- | ---------------------------------------------------------------------------------------------------- |
| `ExternalAccessType`    | `NOTARY`, `ACCOUNTANT`, `BANKER`                                                                     |
| `ExternalAccessSection` | `VALUATIONS`, `YIELD_RATIOS`, `LOANS`, `EXPENSES`, `RENTS`, `DOCUMENTS`, `TITLES_OWNERSHIP`          |
| `SecureLinkScope`       | valeur ajoutée : `EXTERNAL_ACCESS_GRANT` (à côté de `OWNER_MONTHLY_REPORT`, voir section précédente) |

**`ExternalAccessGrant`** (table `external_access_grants`).

| Champ             | Type                      | Règle                                                                                                                                                                                                                                                                                     |
| ----------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`              | `String` (UUID)           | clé primaire (colonne texte, `@default(uuid())`)                                                                                                                                                                                                                                          |
| `tenantId`        | `String`                  | agence propriétaire, obligatoire ; relation `Tenant`, `onDelete: Cascade`                                                                                                                                                                                                                 |
| `type`            | `ExternalAccessType`      | nature du tiers ; fixe les rubriques proposées par défaut                                                                                                                                                                                                                                 |
| `recipientName`   | `String`                  | nom du bénéficiaire (saisi par l'agence)                                                                                                                                                                                                                                                  |
| `recipientEmail`  | `String`                  | e-mail du bénéficiaire, en minuscules ; donnée de l'agence, jamais renvoyée par l'API publique ni écrite dans `AuditLog`                                                                                                                                                                  |
| `ownerClientId`   | `String?`                 | propriétaire pour le compte duquel l'accès est donné (nom et quote-part affichés, totaux de la synthèse pondérés) ; relation `TenantClient`, `onDelete: SetNull` ; doit être un client propriétaire éligible de l'agence (même filtre que les options du formulaire) ; fixé à la création |
| `sections`        | `ExternalAccessSection[]` | rubriques accordées (tableau PostgreSQL, sans table de jointure) ; jamais vide (contrôle applicatif), dédoublonné, ordre canonique                                                                                                                                                        |
| `expiresAt`       | `DateTime?`               | échéance de l'accès ; **nul = accès permanent** (les liens, eux, expirent toujours)                                                                                                                                                                                                       |
| `revokedAt`       | `DateTime?`               | posé à la révocation ; la ligne est conservée                                                                                                                                                                                                                                             |
| `createdByUserId` | `String?`                 | utilisateur créateur ; relation `User` (`ExternalAccessGrantCreatedBy`), `onDelete: SetNull` ; jamais `include: user`                                                                                                                                                                     |
| `viewCount`       | `Int` (défaut 0)          | consultations réussies de la vue (un téléchargement ne l'incrémente pas)                                                                                                                                                                                                                  |
| `lastViewedAt`    | `DateTime?`               | dernière consultation réussie                                                                                                                                                                                                                                                             |
| `lastLinkSentAt`  | `DateTime?`               | dernière émission d'un lien (création ou renvoi), que l'e-mail soit parti ou non                                                                                                                                                                                                          |
| `createdAt`       | `DateTime`                | création                                                                                                                                                                                                                                                                                  |
| `updatedAt`       | `DateTime`                | `@updatedAt`                                                                                                                                                                                                                                                                              |

**Index** : `tenantId` ; `(tenantId, revokedAt)`. Relations portées : `properties`,
`entities`, `documents` (les trois tables de liaison ci-dessous).

**Tables de liaison** (le périmètre explicite et les documents partagés). Chacune porte un
`tenantId` direct (relation `Tenant`, `onDelete: Cascade`), une relation `grant` vers
`ExternalAccessGrant` en `onDelete: Cascade`, une unicité et des index sur `tenantId` et
`grantId`. Les colonnes sont en snake_case (`grant_id`, `property_id`…).

| Modèle (table)                                                     | Champs propres                                                                                                                                           | Unicité                 |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| `ExternalAccessGrantProperty` (`external_access_grant_properties`) | `propertyId` vers `Property`, `onDelete: Cascade`                                                                                                        | `(grantId, propertyId)` |
| `ExternalAccessGrantEntity` (`external_access_grant_entities`)     | `entityId` (`@db.Uuid`) vers `HoldingEntity`, `onDelete: Cascade`                                                                                        | `(grantId, entityId)`   |
| `ExternalAccessGrantDocument` (`external_access_grant_documents`)  | `propertyId` vers `Property`, `documentId` vers `PropertyDocument`, tous deux `onDelete: Cascade` ; **l'`id` de la ligne est la `documentRef` publique** | `(grantId, documentId)` |

**Règles** :

- **Jamais de jeton ; le secret reste dans `SecureLink`.** Aucune colonne de ces quatre
  modèles ne contient de jeton, de hash ou d'URL de lien. Le grant se relie à ses liens
  **sans clé étrangère** : chaque lien est un `SecureLink` de portée
  `EXTERNAL_ACCESS_GRANT`, `objectType = 'ExternalAccessGrant'`, `objectId` = `id` du grant.
  Un grant peut avoir plusieurs liens actifs en même temps. Supprimer un grant (annulation
  d'une création dont le lien est refusé, ou cascade depuis l'agence) ne supprime pas ses
  `SecureLink` : ils répondent la 404 uniforme faute de grant. L'application ne supprime
  jamais un grant d'elle-même, hors cette annulation : elle le révoque.
- **Périmètre explicite, jamais dynamique.** Un accès ouvre des biens listés
  (`ExternalAccessGrantProperty`) et des entités détentrices listées
  (`ExternalAccessGrantEntity`), développées en biens par `PropertyHolding` **à chaque
  consultation**, puis refiltrées : un bien est dans le périmètre s'il appartient à l'agence,
  ou s'il est un bien CLIENT sans agence (`tenantId` nul) sous mandat de gestion actif de cette
  agence. Les lectures de `Property` ne sélectionnent jamais `tenantId` (nul pour un bien
  CLIENT : l'extension de garde y verrait une fuite à tort). Aucun modèle ne représente
  « tout ce que possède X ». Plafond : 100 biens par accès, entités développées
  comprises (400 à l'écriture ; troncature à la consultation).
- **Documents un par un.** Un document n'est partageable que s'il a sa ligne
  `ExternalAccessGrantDocument` et appartient à un bien du périmètre ; la ligne répète
  `propertyId`, recoupé avec celui du document à chaque lecture. L'API publique ne voit que
  l'`id` de la ligne, jamais celui du `PropertyDocument` ni un chemin. Retirer la rubrique `DOCUMENTS` supprime ces
  lignes (repartager crée une nouvelle `ref`).
- **Cycle de vie calculé.** Pas de statut stocké : `REVOKED` si `revokedAt`, sinon `EXPIRED`
  si `expiresAt` est passé, sinon `EXPIRING` si l'échéance tombe dans les 7 jours, sinon
  `ACTIVE` (un accès permanent est `ACTIVE`). La consultation relit le grant à chaque appel.
- **Révocation.** `revokedAt` sur le grant **et** `revokedAt` sur tous ses `SecureLink`
  (`revokeSecureLinksForObject`) ; un changement de `recipientEmail` révoque aussi les liens
  actifs. Un grant révoqué ne se modifie plus (409).
- **Isolation.** `tenantId` direct sur les quatre modèles : gardés par l'extension Prisma et
  vérifiés par `schema-tenant-coverage.test.ts`. Les identifiants reçus (biens, entités,
  propriétaire, documents, grant) sont revérifiés par agence avant écriture.
- **Compteurs.** À la consultation de la vue, seuls `viewCount` et `lastViewedAt` **du grant**
  sont écrits, avec l'événement d'audit `EXTERNAL_ACCESS_GRANT_VIEWED` ; `recordSecureLinkView`
  n'est pas appelé (compteurs de `SecureLink` et `SECURE_LINK_VIEWED` inchangés pour cette
  portée).
- **Journal.** Événements `EXTERNAL_ACCESS_GRANT_CREATED`, `_UPDATED`, `_REVOKED`, `_LINK_SENT`,
  `_VIEWED` et `_DOCUMENT_DOWNLOADED` dans `AuditLog`, `entityType = 'ExternalAccessGrant'`,
  `entityId` = `id` du grant ; jamais l'e-mail du bénéficiaire (voir SECURITY.md, § 12 ter).
- **Export d'agence.** Les quatre modèles sont **exportés** : classés `DIRECT` sur `tenantId`
  par la dérivation automatique du schéma (`services/tenant-data-export/model-registry.ts`,
  aucune entrée à y ajouter) ; `recipientEmail` y figure comme donnée de l'agence, comme les
  contacts du CRM. `SecureLink` reste **exclu** (`EXCLUDED_MODELS`) : le hash est le secret
  d'accès. Le test `tenant-data-export.registry.test.ts` vérifie ce classement et l'absence de
  champ sensible dans les quatre modèles.

### Portée `INSTALLMENT_PAYMENT` et `OnlinePaymentCheckout.secureLinkId` (lot C5, spec 039)

Le lien de paiement d'une échéance de loyer
([spec 039](../../specs/039-patrimoine-lien-paiement/spec.md)) ajoute une valeur d'enum et une
colonne, sans nouveau modèle. Modèle de menace : [SECURITY.md](../governance/SECURITY.md),
sous-section « Lien de paiement d'une échéance ».

- **`SecureLinkScope.INSTALLMENT_PAYMENT`** : `objectType = "RentalInstallment"`, `objectId` =
  identifiant de l'échéance (`rental_installments.id`). Un lien désigne **une** échéance. Pas de clé
  étrangère polymorphe : le lien survit à l'échéance, et la vérification relit l'échéance par `id` et
  `tenantId` du lien (404 uniforme si elle a disparu, est annulée ou soldée). Le montant n'est
  jamais stocké dans le lien : il est recalculé à chaque ouverture. L'URL partagée est
  `${FRONTEND_URL}/payer#<jeton>`.
- **`OnlinePaymentCheckout.secureLinkId`** (`String?`, colonne `secure_link_id`) : identifiant du
  `SecureLink` à l'origine du checkout ; nul pour un paiement lancé depuis le portail locataire.
  Champ simple, **sans relation Prisma** (comme `leaseId`) : jamais un jeton ni un hash. Il sert à
  la route publique de statut (seuls les checkouts issus d'un lien y répondent) et à la liste des
  liens de l'agence (état du paiement associé). **Index** `(tenantId, secureLinkId)` ;
  `tenantId` direct, donc déjà gardé par l'extension d'isolation et couvert par
  `schema-tenant-coverage.test.ts`. Un checkout issu d'un lien porte aussi
  `createdByUserId` = `SecureLink.createdByUserId` (l'agent qui a créé le lien ; le paiement
  `RentalPayment` porte la même valeur dans `created_by_user_id`).

**Migrations** (additives, aucune donnée existante touchée, aucune migration existante éditée) :

| Migration                                              | Contenu                                                                                                 |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| `20261007150000_patrimoine_lien_paiement`              | colonne `online_payment_checkouts.secure_link_id` (nullable) et son index `(tenant_id, secure_link_id)` |
| `20261007150100_secure_link_scope_installment_payment` | `ALTER TYPE "SecureLinkScope" ADD VALUE 'INSTALLMENT_PAYMENT'`                                          |

**Pourquoi deux migrations.** PostgreSQL ne permet pas d'utiliser une valeur d'enum dans la
transaction qui l'ajoute (`ALTER TYPE … ADD VALUE`), et Prisma exécute un fichier de migration
d'une traite, donc dans une seule transaction : la valeur est donc ajoutée seule, dans sa propre migration, jamais utilisée dans le
même fichier (ni `UPDATE`, ni index partiel, ni valeur par défaut). Elle est ordonnée **après**
la migration de la colonne. Une autre branche qui ajoute sa propre valeur à `SecureLinkScope`
prend un horodatage et un nom distincts.

## Paiement mobile des charges de copropriété (spec 042)

Les copropriétaires règlent leurs appels de charges par mobile money (PaySecureHub) depuis le
portail ou un lien sécurisé. Spec : [specs/042-syndic-paiement-mobile](../../specs/042-syndic-paiement-mobile/spec.md),
contrats : [contracts.md](../../specs/042-syndic-paiement-mobile/contracts.md). Le compte
fournisseur est celui **de la copropriété**, jamais celui du cabinet : aucun repli sur
`PaymentGatewayConfig`.

### `SyndicPaymentGatewayConfig` (table `syndic_payment_gateway_configs`)

Une ligne par copropriété (`syndicate_id` unique), `tenantId` posé côté serveur. Reprend les
champs de `PaymentGatewayConfig` : `provider`, `mode` (`SIMULATOR`/`LIVE`), `isActive`,
`merchantId`, `apiKeyEncrypted` (AES-256-GCM, `PAYMENT_SECRETS_KEY`, **jamais renvoyée** par
l'API), `apiKeyLast4`, `lastTestAt/Ok/Message`, `updatedByUserId`. Sans ligne, l'API répond
les valeurs par défaut (simulateur, inactif) sans rien écrire. Index `tenantId` ; couverte par
`schema-tenant-coverage.test.ts`.

### `SyndicOnlineCheckout` (table `syndic_online_checkouts`)

Une tentative de paiement en ligne d'un ou plusieurs appels d'un **lot**. Rattachée à la
copropriété, au lot et à la configuration utilisée (`configId`, `onDelete: Restrict`).

| Champ                                                   | Rôle                                                                                                                             |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `origin`, `tenantClientId`, `secureLinkId`, `contactId` | Point d'entrée (portail ou lien) et payeur ; champs simples, sans relation, jamais un jeton                                      |
| `codePaiement`                                          | Unique, préfixe `IMS-` ; clé d'idempotence du `ChargePayment` créé                                                               |
| `amount`, `receivedAmount`, `currency`                  | Montant demandé et montant rapporté par le fournisseur                                                                           |
| `chargeCallIds`                                         | Appels visés, figés au lancement (`ChargeCall.id`, champ simple)                                                                 |
| `status` (`OnlineCheckoutStatus`)                       | `PENDING`, `SUCCESS`, `FAILED`, `CANCELED`, `EXPIRED`, `REVIEW`                                                                  |
| `reviewKind`, `reviewReason`                            | Motif de mise en revue (`AMOUNT_MISMATCH`, `FISCAL_YEAR_CLOSED`, `CALLS_UNAVAILABLE`, `DUPLICATE_TRANSACTION`, `CONTRARY_STATE`) |
| `resolution`, `resolutionNote`, `resolvedAt/ByUserId`   | Décision du gestionnaire (`ACCEPTED`/`REJECTED`), note obligatoire                                                               |
| `chargePaymentId` (unique)                              | Encaissement enregistré ; nul tant que le fournisseur n'a pas confirmé                                                           |

Index `(tenantId, status)`, `(syndicateId, status)`, `(syndicateId, createdAt)`, `lotId`,
`(tenantId, secureLinkId)`. `tenantId` direct : gardé par l'extension d'isolation.

### Champs ajoutés à `ChargePayment`

- `origin` (`ChargePaymentOrigin` : `MANUAL` par défaut, `ONLINE`) ;
- `idempotencyKey` (unique, nullable) : `codePaiement` du checkout pour un paiement en ligne ;
- `providerTransactionId` (unique, nullable) : un même paiement opérateur ne s'enregistre
  qu'une fois (le doublon met le checkout en `REVIEW` / `DUPLICATE_TRANSACTION`) ;
- relation inverse `onlineCheckout`.

### Autres ajouts

- `SecureLinkScope.CHARGE_CALL_PAYMENT` : `objectType = "ChargeCall"`, un lien = un appel ;
  URL `${FRONTEND_URL}/payer-charges#<jeton>`.
- Compte comptable **5525** « PaySecureHub (mobile money) » de la copropriété (classe 5, actif),
  créé à la première utilisation ; encaissement en ligne = débit 5525 / crédit copropriétaire ;
  reversement enregistré par le gestionnaire = débit 521 / crédit 5525 (`documentType`
  `SYNDIC_GATEWAY_PAYOUT`).

**Migrations** (non commitées au moment de la rédaction, additives) :
`20261015115900_secure_link_scope_charge_call_payment` (valeur d'enum, seule dans sa
migration) puis `20261015120000_syndic_paiement_mobile` (deux tables, enums, colonnes de
`charge_payments`).

## Paiement mobile money déclaré (spec 047)

Le copropriétaire règle par mobile money **hors ImmoTopia**, vers un numéro de réception de la
copropriété, puis déclare ce paiement ; le gestionnaire le valide ou le rejette. Rien n'est
crédité avant `APPROVED`. Spec : [specs/047-syndic-paiement-declare](../../specs/047-syndic-paiement-declare/spec.md),
contrats : [contracts.md](../../specs/047-syndic-paiement-declare/contracts.md) (§4). Les cinq
modèles portent `tenantId` direct (cloisonnés, gardés par l'extension d'isolation et couverts par
`schema-tenant-coverage.test.ts`).

### Enums

- `SyndicDeclarationStatus` : `PENDING`, `APPROVED`, `REJECTED`, `CANCELED`.
- `SyndicDeclarationRejectReason` : `NOT_FOUND`, `AMOUNT_MISMATCH`, `REFERENCE_USED`,
  `WRONG_NUMBER`, `OTHER`.
- `ChargePaymentOrigin` gagne la valeur **`DECLARED`** (après `MANUAL`, `ONLINE`), ajoutée par une
  migration séparée (`ALTER TYPE … ADD VALUE`, seule dans son fichier).

### `SyndicReceivingNumber` (table `syndic_receiving_numbers`)

Numéro mobile money sur lequel une copropriété reçoit les charges : `operator`
(`MobileMoneyOperator`), `phoneNumber` (E.164), `holderName`, `label`, `isActive`, `sortOrder`,
`treasuryAccountNumber` (sous-compte de trésorerie 5521x du plan de la copropriété, hypothèse
comptable H1). Unique `(syndicateId, operator, phoneNumber)` ; index `(tenantId, phoneNumber)`
(un même numéro peut servir plusieurs copropriétés de l'agence). Une déclaration le référence en
`onDelete: Restrict` : un numéro qui porte des déclarations se désactive, il ne se supprime pas.

### `SyndicDeclaredPaymentSettings` (table `syndic_declared_payment_settings`)

Une ligne par copropriété (`syndicateId` unique) ; sans ligne, l'API répond les valeurs par
défaut sans rien écrire : `enabled` faux, `reviewAlertBusinessDays` 3, `proofRequired` faux,
`payerInstructions` nul (500 caractères au plus), `aiPrefillEnabled` faux, plus `updatedById`
(champ simple). Index `tenantId`.

### `SyndicPaymentDeclaration` (table `syndic_payment_declarations`)

| Champ                                                               | Rôle                                                                                          |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `receivingNumberId`                                                 | Numéro choisi (`Restrict`)                                                                    |
| `receivingOperator`, `receivingPhone`, `receivingHolderName`        | Instantané du numéro au moment de la déclaration : il survit à une désactivation              |
| `declaredByContactId`, `declaredByUserId`                           | Déclarant : copropriétaire ou gestionnaire ; champs simples, sans relation                    |
| `payerPhone`, `amount`, `paidAt`, `transactionReference`, `comment` | Données déclarées ; la référence est stockée normalisée (majuscules, sans espaces)            |
| `proofFileUrl`, `proofSha256`, `proofReadId` (unique)               | Capture facultative (fichier privé, jamais servi en statique) ; lecture IA dont elle provient |
| `aiPrefill`, `aiEditedFields`                                       | Proposition de l'IA et champs retouchés par le déclarant                                      |
| `status`                                                            | `SyndicDeclarationStatus`, `PENDING` par défaut                                               |
| `acceptedAmount`, `acceptedPaidAt`                                  | Valeurs retenues si le gestionnaire corrige                                                   |
| `rejectReason`, `reviewNote`, `reviewedByUserId`, `reviewedAt`      | Décision du gestionnaire ; `canceledAt` pour l'annulation par le déclarant                    |

Index `(tenantId, syndicateId, status, createdAt)` et `(receivingNumberId, transactionReference)`.

### `SyndicPaymentDeclarationLine` (table `syndic_payment_declaration_lines`)

Part d'une déclaration affectée à un lot : `lotId` (`Restrict`), `amount`, `acceptedAmount`,
`chargeCallIds` (appels visés, `ChargeCall.id` en champ simple), `chargePaymentId` (unique,
nullable : l'encaissement créé à la validation, un par ligne). Unique `(declarationId, lotId)` ;
index `lotId` et `tenantId`. Supprimée en cascade avec la déclaration.

### `SyndicPaymentProofRead` (table `syndic_payment_proof_reads`)

Lecture IA d'une capture ; sert aussi au quota mensuel de l'agence. Créée dès le premier lot
mais alimentée seulement par la lecture IA (PR3). `contactId`, `tempFileUrl` (capture gardée
24 h), `sha256`, `provider`, `model`, `outcome` (`OK`, `UNREADABLE`, `NOT_A_PAYMENT`, `FAILED`,
`DISABLED`), `result` (JSON), `latencyMs`, `consumedAt`, `expiresAt` (création + 24 h). Index
`(tenantId, createdAt)`, `(contactId, createdAt)` et `expiresAt`. L'audit ne reprend jamais la
capture ni les valeurs lues.

### Index unique partiel

`syndic_payment_declarations_ref_active_uq` sur `(tenant_id, receiving_phone,
transaction_reference)` `WHERE status IN ('PENDING', 'APPROVED')` : une même référence ne peut
être déclarée qu'une fois, par agence et numéro de réception, tant que la déclaration est
active (un rejet ou une annulation libère la référence). **Prisma ne sait pas l'exprimer** : il
est écrit à la main dans le SQL de la migration et n'apparaît pas dans `schema.prisma`. Un
`prisma migrate dev` ultérieur ne doit pas le supprimer ; la violation (`P2002`) est
convertie en `DECLARATION_REFERENCE_USED` (409).

### Relations inverses et comptabilité

Relations inverses ajoutées à `Tenant` (cinq listes), `Syndicate` (`receivingNumbers`,
`declaredPaymentSettings`, `paymentDeclarations`, `paymentProofReads`), `SyndicateLot`
(`paymentDeclarationLines`) et `ChargePayment` (`declarationLine`). Un encaissement validé est
un `ChargePayment` `method = MOBILE_MONEY`, `origin = DECLARED`, `idempotencyKey = DECL-<lineId>`,
`providerTransactionId` nul, comptabilisé débit 5521x / crédit 450.

## Paiement locatif : parité avec le Syndic (spec 049)

La gestion locative reprend le paiement mobile money déclaré (spec 047), la décision sur les paiements
en ligne en `REVIEW`, le compte de collecte et les relances. Spec :
[specs/049-locatif-paiement-parite-syndic](../../specs/049-locatif-paiement-parite-syndic/spec.md),
contrats : [contracts.md](../../specs/049-locatif-paiement-parite-syndic/contracts.md). Une seule migration,
additive : `20261109120000_rental_payment_parity`. Les quatre nouveaux modèles portent `tenant_id` direct
(champ non mappé, comme les modèles locatifs plus anciens), donc cloisonnés par l'extension d'isolation
et couverts par `schema-tenant-coverage.test.ts`. Différence avec le Syndic : tout est rattaché à
**l'agence**, jamais à un bien, à un bail ou à une copropriété.

### Enums

- `RentalPaymentRejectReason` : `NOT_FOUND`, `AMOUNT_MISMATCH`, `REFERENCE_USED`, `WRONG_NUMBER`, `OTHER`.
- `RentalOnlineReviewKind` : `AMOUNT_MISMATCH`, `CONTRARY_STATE`, `DUPLICATE_TRANSACTION`,
  `INSTALLMENT_UNAVAILABLE`.
- `RentalOnlineReviewResolution` : `ACCEPT`, `REJECT`.

`PaymentDeclarationStatus` contenait déjà `CANCELED` ; elle sert à l'annulation par le locataire.

### `RentalReceivingNumber` (table `rental_receiving_numbers`)

Numéro mobile money sur lequel l'agence reçoit les loyers : `operator` (`MobileMoneyOperator`), `phone`
(normalisé E.164), `label`, `is_active`, `sort_order`, `treasury_account_number`. Le numéro est **rattaché
à l'agence et non au bien**. `treasury_account_number` est un instantané du compte de trésorerie **dérivé de
l'opérateur** (5521 à 5524, 5529 pour `OTHER`) : il n'est jamais saisi. Unique
`(tenant_id, operator, phone)`, index `(tenant_id, phone)`. Une déclaration le référence en
`onDelete: SetNull` ; côté contrat, un numéro qui porte des déclarations se désactive au lieu de se
supprimer.

### `RentalDeclaredPaymentSettings` (table `rental_declared_payment_settings`)

Une ligne par agence (`tenant_id` unique) ; sans ligne, l'API répond les défauts sans rien écrire :
`enabled` vrai, `proof_required` faux, `ai_prefill_enabled` faux, `review_alert_business_days` 3 (1 à 15),
`payer_instructions` nul (500 caractères au plus), plus `updated_by_id` (champ simple). Le défaut de
`enabled` est **vrai** ici (faux au Syndic).

### `RentalPaymentProofRead` (table `rental_payment_proof_reads`)

Lecture IA d'une capture de paiement : `renter_client_id` (champ simple), `temp_file_url`, `sha256`,
`provider`, `model`, `outcome` (`OK`, `UNREADABLE`, `NOT_A_PAYMENT`, `FAILED`, `DISABLED`), `result`
(JSON), `latency_ms`, `consumed_at`, `expires_at`. Elle est **conservée 24 h** (`expires_at` = création

- 24 h) et **sert au quota mensuel** de l'agence. Index `(tenant_id, created_at)`,
  `(renter_client_id, created_at)`, `expires_at`. La déclaration la relie par `proof_read_id` (unique,
  `SetNull`) : une lecture ne sert qu'une fois.

### `RentalPaymentReminder` (table `rental_payment_reminders`)

Une relance d'échéance envoyée à un locataire : `installment_id` (`Cascade`), `lease_id` (relation
par défaut, sans suppression en cascade), `level` (1 à 3), `channel` (`ReminderChannel` ; `EMAIL` ou
`WHATSAPP` seulement selon le contrat), `status` (`ReminderStatus` ; `SENT` ou `FAILED` écrits), `sent_by`,
`sent_at`, `payment_link_id` (`SecureLink.id`, jamais le jeton), `failure_code`, `failure_message`. Index
`tenant_id`, `(installment_id, level)`, `lease_id`. Relations inverses `paymentReminders` sur
`RentalLease` et `RentalInstallment`. **Aucun job planifié** : les relances sont manuelles ou par lot,
après aperçu ; le niveau suivant se déduit des lignes `SENT`, jamais d'un compteur stocké.

### Champs ajoutés à `RentalPaymentDeclaration`

Tous nullables ou avec défaut, aucune ligne existante réécrite.

| Champ                                | Rôle                                                                                               |
| ------------------------------------ | -------------------------------------------------------------------------------------------------- |
| `receiving_number_id`                | Numéro de réception choisi (`SetNull`), indexé                                                     |
| `receiving_phone`                    | Instantané normalisé du numéro ; il alimente l'index unique partiel                                |
| `reference_normalized`               | Référence de transaction normalisée (majuscules, sans espaces)                                     |
| `reject_reason`                      | `RentalPaymentRejectReason`                                                                        |
| `declared_by_user_id`                | Gestionnaire qui a déclaré pour un tiers (champ simple) ; `declared_by` reste le locataire du bail |
| `accepted_amount`, `correction_note` | Montant retenu et note quand le gestionnaire corrige                                               |
| `proof_read_id` (unique)             | Lecture IA dont provient la capture                                                                |
| `ai_prefilled`, `ai_edited_fields`   | Proposition de l'IA et champs retouchés par le déclarant                                           |
| `canceled_at`, `review_alerted_at`   | Annulation par le locataire ; alerte de retard de revue envoyée au gestionnaire                    |

Nouveaux index : `receiving_number_id` et `(tenant_id, status, created_at)`.

### Index unique partiel (manuel)

`rental_payment_declarations_pending_approved_ref_key` sur `(tenant_id, receiving_phone,
reference_normalized)` `WHERE status IN ('PENDING','APPROVED') AND reference_normalized IS NOT NULL` :
une même référence ne se déclare qu'une fois par agence et par numéro tant que la déclaration est active
(un rejet ou une annulation libère la référence ; les anciennes lignes à référence nulle sont hors
index). **Prisma ne sait pas l'exprimer** : il est écrit à la main dans la migration
`20261109120000_rental_payment_parity` et n'apparaît pas dans `schema.prisma` (seul un commentaire
d'avertissement le signale). **Ne pas le supprimer lors d'un futur `migrate diff` ou `migrate dev`** :
relire le SQL généré et retirer tout `DROP INDEX` qui le vise. La violation (`P2002`) se convertit en
`RENTAL_DECLARATION_DUPLICATE_REFERENCE` (409).

### Champs ajoutés à `OnlinePaymentCheckout`

Tous nullables, pour trancher un paiement en ligne mis en `REVIEW` :

- `review_kind` (`RentalOnlineReviewKind`) : motif de la mise en revue ; `reviewReason` (existant) reste le
  texte affiché ;
- `received_amount` (`Decimal(12,2)`) : montant rapporté par PaySecureHub ;
- `resolution` (`RentalOnlineReviewResolution`), `resolved_by_user_id` (champ simple), `resolved_at`,
  `resolution_note` : décision du gestionnaire ; la note est obligatoire pour `REJECT`.

La décision se prend par un claim atomique sur `status = 'REVIEW'`. Aucun nouveau modèle de reversement.

### Règles qui structurent les données

- **Numéro rattaché à l'agence.** Un numéro de réception sert tous les baux et tous les biens de
  l'agence ; l'unicité est par `tenant_id`.
- **Compte de trésorerie dérivé.** `treasury_account_number` vient de l'opérateur (5521 à 5524) et n'est
  jamais saisi ; le compte est créé à la demande s'il manque.
- **Référence unique par numéro.** Unicité de la référence normalisée par (agence, numéro) pour les
  déclarations `PENDING` ou `APPROVED` seulement (index partiel ci-dessus).
- **Lecture IA : 24 h et quota.** Une `RentalPaymentProofRead` expire après 24 h ; ses lignes comptent pour
  le quota mensuel de l'agence ; la capture n'est jamais servie au locataire.
- **Compte de collecte = compte de trésorerie 5525.** Le compte PaySecureHub est le compte de trésorerie
  `5525` créé par `ensureCollectionAccountTx` ; le reversement est un virement de trésorerie existant
  (`VIR-AAAA-NNNN`), **sans nouveau modèle**. Enregistrement comptable seulement.
- **Relances sans job.** Pas de planification : chaque envoi crée une ligne `RentalPaymentReminder`.

## LandRegularization — régularisation foncière (lot B2, spec 033)

Suivi d'avancement de la régularisation foncière d'un bien (attestation villageoise, ACD,
titre foncier…), ajouté par la spec
[033](../../specs/033-patrimoine-regularisation-fonciere/spec.md) ; migration additive
`20261007130000_patrimoine_regularisation_fonciere`. Il relève du domaine « Patrimoine » ; les
comptes ci-dessus ne les comptent pas tant que la migration n'est pas fusionnée. Les filières
(`CI_ACD`, `PERSONNALISEE`) sont des **constantes de code** (`lib/patrimoine/land/tracks.ts`), pas
des tables : seul le suivi d'un bien est stocké.

**Enums** : `LandTrackKey` (`CI_ACD`, `PERSONNALISEE`) ; `LandRegularizationStatus`
(`EN_COURS`, `TERMINEE`, `ABANDONNEE`) ; `LandStepStatus` (`A_FAIRE`, `EN_COURS`, `TERMINEE`,
`BLOQUEE`).

### `LandRegularization` (table `land_regularizations`)

Un dossier de régularisation d'un bien. Un bien peut en avoir plusieurs dans le temps, **un seul
`EN_COURS`** à la fois.

| Champ             | Type                       | Règle                                                                                                   |
| ----------------- | -------------------------- | ------------------------------------------------------------------------------------------------------- |
| `id`              | `String` (UUID)            | clé primaire (colonne texte, `@default(uuid())`)                                                        |
| `tenantId`        | `String`                   | agence, obligatoire ; relation `Tenant`, `onDelete: Cascade`                                            |
| `propertyId`      | `String`                   | bien concerné, obligatoire ; relation `Property`, `onDelete: Cascade`                                   |
| `track`           | `LandTrackKey`             | filière suivie ; fixée à la création                                                                    |
| `status`          | `LandRegularizationStatus` | défaut `EN_COURS`                                                                                       |
| `startDate`       | `DateTime`                 | début du dossier, défaut maintenant                                                                     |
| `endedAt`         | `DateTime?`                | renseigné à la clôture (terminé ou abandonné)                                                           |
| `notes`           | `String?`                  | texte libre de l'agence                                                                                 |
| `createdByUserId` | `String?`                  | créateur ; relation `User` (`LandRegularizationCreatedBy`) `onDelete: SetNull` ; jamais `include: user` |
| `createdAt`       | `DateTime`                 | création                                                                                                |
| `updatedAt`       | `DateTime`                 | `@updatedAt`                                                                                            |

**Index** : `tenantId` ; `propertyId` ; `(tenantId, status)` ; et l'**index unique partiel**
`land_regularizations_one_active_per_property_key` sur `property_id` `WHERE "status" = 'EN_COURS'`.
Ce dernier n'est écrit **que dans la migration SQL** : Prisma ne sait pas exprimer un index
partiel, il n'apparaît donc pas comme `@@unique` dans `schema.prisma` (un commentaire le signale).
Ne jamais accepter qu'une migration générée le supprime.

### `LandRegularizationStep` (table `land_regularization_steps`)

Une étape d'un dossier. Les étapes d'une filière constante sont **copiées** à la création : le
dossier ne dépend plus de la constante ensuite.

| Champ              | Type             | Règle                                                                                                        |
| ------------------ | ---------------- | ------------------------------------------------------------------------------------------------------------ |
| `id`               | `String` (UUID)  | clé primaire                                                                                                 |
| `tenantId`         | `String`         | agence, **direct** (comme le dossier), obligatoire ; relation `Tenant`, `onDelete: Cascade`                  |
| `regularizationId` | `String`         | dossier ; relation `LandRegularization`, `onDelete: Cascade`                                                 |
| `stepKey`          | `String`         | clé de l'étape : clé du catalogue (`acd`, `titre_foncier`…) ou `custom_<n>`                                  |
| `sortOrder`        | `Int`            | rang de l'étape (colonne `sort_order`) ; unique par dossier                                                  |
| `label`            | `String`         | texte **français** (clé de traduction) pour une étape du catalogue, texte saisi pour une étape personnalisée |
| `required`         | `Boolean`        | défaut `true` ; toutes les étapes de `CI_ACD` sont obligatoires                                              |
| `status`           | `LandStepStatus` | défaut `A_FAIRE`                                                                                             |
| `startedAt`        | `DateTime?`      | posé au premier passage à `EN_COURS` ou `TERMINEE`, jamais effacé                                            |
| `completedAt`      | `DateTime?`      | posé à `TERMINEE`, remis à vide à la réouverture                                                             |
| `dueDate`          | `DateTime?`      | échéance ; sert au retard et à la relance                                                                    |
| `costXof`          | `Decimal(14,2)`  | frais engagés en XOF, défaut 0, jamais négatif (contrôlé par l'API)                                          |
| `notes`            | `String?`        | texte libre                                                                                                  |
| `documentId`       | `String?`        | pièce rattachée ; relation `PropertyDocument`, `onDelete: SetNull`                                           |
| `createdAt`        | `DateTime`       | création                                                                                                     |
| `updatedAt`        | `DateTime`       | `@updatedAt`                                                                                                 |

**Index** : unique `(regularizationId, sortOrder)` ; `tenantId` ; `regularizationId` ;
`(tenantId, status, dueDate)` (sélection des étapes en retard par l'alerte) ; `documentId`.
Colonnes en snake_case (`tenant_id`, `regularization_id`, `cost_xof`…) ; les champs Prisma restent
en camelCase.

### Règles d'intégrité

- **Un seul dossier `EN_COURS` par bien** : deux défenses, le contrôle du service (erreur 409
  claire) et l'index unique partiel en base ; la violation de l'index lors d'une création
  concurrente est convertie en la même erreur 409. La réouverture d'un dossier clos est refusée
  si un autre dossier est déjà `EN_COURS` sur le bien.
- **Isolation** : `tenantId` direct sur **les deux** modèles, donc gardés par l'extension Prisma
  et vérifiés par `schema-tenant-coverage.test.ts`. Tout identifiant reçu (bien, dossier, étape,
  document) est vérifié par agence ; `stepId` doit appartenir au dossier de l'URL.
- **Pièce du même bien** : `documentId` doit désigner un `PropertyDocument` de la même agence
  **et** du même bien que le dossier (la base ne le garantit pas : contrôle de service, test
  dédié). Les types de document sont les types existants (`TITLE_DEED`, `LAND_CONCESSION`, `PLAN`,
  `TAX_DOCUMENT`, `OTHER`) ; l'étape ne fournit qu'un type **suggéré**, aucun type n'est ajouté.
- **Suppressions** : supprimer le bien supprime ses dossiers et leurs étapes (cascade) ;
  supprimer un document rattaché vide `documentId` sans supprimer l'étape ; supprimer
  l'utilisateur créateur vide `createdByUserId`.
- **Transitions** : portées par une fonction pure (`lib/patrimoine/land/transitions.ts`), pas par
  la base : aucune contrainte `CHECK` sur l'ordre des statuts. Terminer une étape exige les
  obligatoires précédentes ; rouvrir exige un motif ; un dossier clos n'accepte plus de
  modification.
- **Aucun export vers le coût de revient** : `costXof` n'alimente ni `PropertyExpense`, ni
  `AssetValuation`, ni le rendement, ni la consolidation, ni les exports ; la somme des frais
  (`feesXof`) est calculée à la lecture et affichée à part sous le nom « frais de
  régularisation ». Leur intégration est un lot ultérieur.
- **Progression et retard calculés, jamais stockés** : pourcentage, étape courante, prochaine
  échéance et étapes en retard se dérivent des étapes à chaque lecture.
- **Audit** : `LAND_REGULARIZATION_CREATED`, `LAND_REGULARIZATION_STATUS_CHANGED`,
  `LAND_STEP_STATUS_CHANGED` (avec `reopened: true` à une réouverture), `LAND_STEP_UPDATED` et
  la marque anti-doublon `PATRIMOINE_LAND_STEP_OVERDUE_ALERT_SENT` (`entityId` =
  `<stepId>::<AAAA-MM-JJ de l'échéance>`) sont écrits dans `AuditLog`.
- **Export d'agence** : les deux modèles sont exportés avec le reste (l'export est dérivé du
  schéma, aucun secret n'y figure).

## Assurances, sinistres et carnet d'entretien (lot B1, spec 032)

Cinq modèles du domaine patrimoine, tous avec `tenantId` direct (donc cloisonnés par l'extension
Prisma et couverts par `schema-tenant-coverage.test.ts`) et un `propertyId` vers `Property`
(`onDelete: Cascade`). Migration `20261007120000_patrimoine_assurances_sinistres`. Règles métier :
spec [032](../../specs/032-patrimoine-assurances-sinistres/spec.md) ; code : `lib/patrimoine/insurance/`.

| Modèle (table)                                                   | Rôle et règles                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `InsurancePolicy` (`insurance_policies`)                         | Police d'un bien : assureur, n° de police, `coverageType`, `startDate`/`endDate`, `annualPremium` `Decimal(14,2)?`, `currency` (défaut `XOF`), `documentId?` (`PropertyDocument`, `SetNull`). **Le statut n'est pas stocké** : il se dérive des dates (`policy-status.ts`).                                                                                                                                                                                      |
| `InsuranceClaim` (`insurance_claims`)                            | Sinistre rattaché à une police (`onDelete: NoAction` : le 409 est applicatif, voir spec 032), `ticketId?` et `expenseId?` (simples liens, `SetNull` ; aucune dépense n'est créée), `status`, `claimedAmount`, `indemnifiedAmount?`, `deductible?`, `rejectionReason?`, horodatages `insurerNotifiedAt`/`expertiseAt`/`settledAt`/`rejectedAt`/`closedAt`. **Le reste à charge n'est jamais stocké** : `max(0, réclamé - indemnisé)`, exposé à partir de SETTLED. |
| `InsuranceClaimDocument` (`insurance_claim_documents`)           | Liaison sinistre / `PropertyDocument` (`Cascade`) avec sa nature `kind` ; unique `(claimId, documentId)`. Retirer la liaison ne supprime pas le document.                                                                                                                                                                                                                                                                                                        |
| `InsuranceClaimStatusHistory` (`insurance_claim_status_history`) | Une ligne par changement de statut (`fromStatus` nul à la déclaration, `toStatus`, `note`, `changedByUserId`, `changedAt`), écrite dans la même transaction que le changement.                                                                                                                                                                                                                                                                                   |
| `MaintenanceLogEntry` (`maintenance_log_entries`)                | Une intervention d'entretien : `category`, `performedAt`, `vendorId?` (`MaintenanceVendor`, `SetNull`), `cost?`, `description`, `nextDueDate?`, `warrantyEndDate?`, `documentId?`.                                                                                                                                                                                                                                                                               |

**Enums** : `InsuranceCoverageType` (`MULTIRISK_HOME`, `MULTIRISK_BUILDING`, `OWNER_LIABILITY`,
`OTHER`) ; `InsuranceClaimCause` (`WATER_DAMAGE`, `FIRE`, `THEFT`, `STRUCTURAL`, `STORM`, `OTHER`) ;
`InsuranceClaimStatus` (`DECLARED`, `INSURER_NOTIFIED`, `EXPERTISE`, `SETTLED`, `REJECTED`, `CLOSED`) ;
`InsuranceClaimDocumentKind` (`PHOTO_BEFORE`, `PHOTO_AFTER`, `QUOTE`, `EXPERT_REPORT`,
`INSURER_LETTER`, `INVOICE`) ; `MaintenanceLogCategory` (`PLUMBING`, `ELECTRICAL`,
`AIR_CONDITIONING`, `GENERATOR`, `ROOF_WATERPROOFING`, `PAINTING`, `OTHER`).

**Index** : `tenantId` sur chaque table ; `(tenantId, propertyId)` ; `(tenantId, endDate)` sur les
polices ; `(tenantId, status)` et `policyId` sur les sinistres ; `(claimId, changedAt)` sur
l'historique ; `(tenantId, propertyId, performedAt)`, `(tenantId, nextDueDate)` et
`(tenantId, warrantyEndDate)` sur le carnet.

**Règles** :

- **Transitions** (table unique `claim-status.ts`) : DECLARED -> INSURER_NOTIFIED ;
  INSURER_NOTIFIED -> EXPERTISE | SETTLED | REJECTED ; EXPERTISE -> SETTLED | REJECTED ;
  SETTLED | REJECTED -> CLOSED. Toute autre transition répond 409. Chaque changement se fait
  dans une `$transaction` avec mise à jour conditionnelle sur le statut courant.
- **SETTLED** exige `indemnifiedAmount` (entre 0 et `claimedAmount`) ; **REJECTED** exige
  `rejectionReason` et force `indemnifiedAmount` à 0. `indemnifiedAmount` ne change que par
  cette transition.
- **Références** : bien, police, ticket, dépense et document sont vérifiés pour l'agence (et le
  même bien) avant écriture ; une référence étrangère lève la même `NotFoundError` qu'un objet
  inexistant. `PropertyDocument.tenantId` étant nullable, l'appartenance d'un document passe par
  son bien.
- **Suppression** : une police portant des sinistres (409) ; un sinistre hors statut DECLARED (409).

## Fin de bail, congés, sortie, contentieux, archivage (spec 053)

La gestion locative suit la fin d'un bail de bout en bout : type et reconduction, congés et préavis,
dossier de sortie, contentieux d'expulsion, échéancier amiable, clôture et archivage. Spec :
[specs/053-fin-de-bail-expulsion](../../specs/053-fin-de-bail-expulsion/spec.md), modèle détaillé :
[data-model.md](../../specs/053-fin-de-bail-expulsion/data-model.md), choix du référentiel de procédure :
[ADR-010](adr/ADR-010-referentiel-procedure-versionne.md). Une seule migration, additive :
`20261214090000_fin_de_bail_expulsion` (aucune colonne supprimée, aucun type changé). **Le schéma
(`schema.prisma`) et ce fichier SQL font foi**, pas `data-model.md`.

### Règle d'isolation d'agence

Les **12 modèles nouveaux** portent un `tenantId` propre (colonne `tenant_id`, relation obligatoire vers
`Tenant`, `onDelete: Cascade`), y compris les enfants (étapes, audiences, frais, journal, lignes
d'échéancier) : il n'y a **aucun modèle enfant sans agence**, donc aucune entrée `CHILD_MODELS`. Ils sont
cloisonnés par l'extension Prisma (`prisma-tenant-guard-extension.ts`, `TENANT_GUARD_MODE`) et classés
par `schema-tenant-coverage.test.ts`, qui verrouille en plus les douze noms dans un `it` dédié. Côté
services, chaque `where` porte `tenantId` ; tout identifiant reçu est vérifié pour l'agence avant
écriture (`assertBelongsToTenant` ou `findFirst({ id, tenantId, … })`), et une référence d'une autre
agence lève la même `NotFoundError` qu'un objet inexistant. Les identifiants d'utilisateur
(`*_by_user_id`, `user_id`) sont de simples colonnes **sans relation Prisma** : aucune relation
inverse sur `User`, donc aucun risque de `include: { user: true }`.

### Énumérations créées

| Énumération                   | Valeurs                                                                                                                                                                                                                                                              |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RentalLeaseType`             | `HABITATION`, `PROFESSIONAL`, `OTHER`                                                                                                                                                                                                                                |
| `LeaseRenewalMode`            | `TACIT`, `EXPRESS_AGREEMENT`, `NON_RENEWABLE`                                                                                                                                                                                                                        |
| `LeaseOwnerInstruction`       | `RENEW`, `REPOSSESS`, `AGENCY_DECIDES`                                                                                                                                                                                                                               |
| `LeaseNoticeKind`             | `LANDLORD_NOTICE`, `TENANT_NOTICE`, `RENEWAL_REQUEST`, `RENEWAL_RESPONSE`, `TERMINATION_REQUEST`                                                                                                                                                                     |
| `LeaseNoticeReason`           | `REPOSSESSION_FOR_OCCUPATION`, `TENANT_BREACH`, `SERIOUS_LEGITIMATE_REASON`, `SALE`, `REFUSAL_WITH_EVICTION_INDEMNITY`, `DEMOLITION_RECONSTRUCTION`, `TENANT_DEPARTURE`, `RENEWAL_ACCEPTED`, `RENEWAL_ACCEPTED_NEW_TERMS`, `RENEWAL_REFUSED`, `UNPAID_RENT`, `OTHER` |
| `LeaseNoticeDelivery`         | `BAILIFF`, `HAND_DELIVERY_RECEIPT`, `REGISTERED_LETTER`, `ACCEPTED_EMAIL`, `PORTAL`                                                                                                                                                                                  |
| `LeaseNoticeStatus`           | `DRAFT`, `NOTIFIED`, `CONTESTED`, `WITHDRAWN`, `EFFECTIVE`                                                                                                                                                                                                           |
| `LeaseNoticeOrigin`           | `AGENCY`, `TENANT_PORTAL`, `OWNER_PORTAL`                                                                                                                                                                                                                            |
| `LeaseExitReason`             | `LANDLORD_NOTICE`, `TENANT_NOTICE`, `TERMINATION`, `TERM_REACHED`, `EVICTION`, `ABANDONMENT`, `MUTUAL_AGREEMENT`                                                                                                                                                     |
| `LeaseExitStatus`             | `OPEN`, `COMPLETED`, `CANCELED`                                                                                                                                                                                                                                      |
| `LeaseExitStepCode`           | `ANNOUNCEMENT`, `PRE_VISIT`, `RELETTING`, `EXIT_INSPECTION`, `KEYS_HANDOVER`, `FINAL_STATEMENT`, `DEPOSIT_REFUND`, `END_CERTIFICATE`, `CLOSING` (les neuf étapes, dans l'ordre)                                                                                      |
| `LeaseCaseStepStatus`         | `TODO`, `IN_PROGRESS`, `DONE`, `NOT_APPLICABLE` (étapes de sortie **et** de contentieux)                                                                                                                                                                             |
| `LegalCaseReason`             | `UNPAID_RENT`, `HOLDING_OVER`, `OTHER_BREACH`, `ABANDONMENT`                                                                                                                                                                                                         |
| `LegalCaseTrack`              | `HABITATION`, `PROFESSIONAL`, `ABANDONMENT` (trame de procédure suivie)                                                                                                                                                                                              |
| `LegalCaseStatus`             | `OPEN`, `CLOSED`                                                                                                                                                                                                                                                     |
| `LegalCasePhase`              | `AMICABLE`, `PRELIMINARY`, `JUDICIAL`, `ENFORCEMENT`, `CLOSING`                                                                                                                                                                                                      |
| `LegalCaseOutcome`            | `SETTLED`, `PLAN_HONORED`, `VOLUNTARY_DEPARTURE`, `EVICTION_EXECUTED`, `CLAIM_REJECTED`, `ABANDONED`, `IRRECOVERABLE`                                                                                                                                                |
| `LegalOwnerConsentStatus`     | `NOT_REQUIRED`, `PENDING`, `GRANTED`, `REFUSED`                                                                                                                                                                                                                      |
| `LegalConsentChannel`         | `AGENCY`, `OWNER_PORTAL`                                                                                                                                                                                                                                             |
| `LegalHearingResult`          | `PENDING`, `POSTPONED`, `DECIDED`, `STRUCK_OFF`                                                                                                                                                                                                                      |
| `LegalCaseCostNature`         | `BAILIFF_FEES`, `LAWYER_FEES`, `COURT_FEES`, `STORAGE_FEES`, `OTHER`                                                                                                                                                                                                 |
| `LegalCaseCostPayer`          | `AGENCY`, `OWNER`                                                                                                                                                                                                                                                    |
| `LegalPartnerKind`            | `BAILIFF`, `LAWYER`, `OTHER`                                                                                                                                                                                                                                         |
| `RentalPaymentPlanStatus`     | `ACTIVE`, `COMPLETED`, `BROKEN`, `CANCELED`                                                                                                                                                                                                                          |
| `RentalPaymentPlanLineStatus` | `PENDING`, `PAID`, `PARTIAL`, `LATE`                                                                                                                                                                                                                                 |
| `RentalDocumentOrigin`        | `GENERATED`, `UPLOADED`                                                                                                                                                                                                                                              |
| `RentalAttachmentCategory`    | `SERVED_ACT`, `COURT_DECISION`, `ACKNOWLEDGMENT_OF_RECEIPT`, `PROOF_OF_DELIVERY`, `INCOMING_LETTER`, `PHOTO`, `OWNER_CONSENT`, `COST_RECEIPT`, `SIGNED_COPY`, `OTHER`                                                                                                |
| `RentalInstallmentKind`       | `RENT`, `OCCUPANCY_INDEMNITY`                                                                                                                                                                                                                                        |

### Valeurs ajoutées à des énumérations existantes

- `DocumentType` : **20 valeurs** (`ALTER TYPE … ADD VALUE`) : `LEASE_END_NOTICE`,
  `OWNER_END_INSTRUCTION_REQUEST`, `RENEWAL_PROPOSAL`, `RENEWAL_ADDENDUM`, `LANDLORD_REPOSSESSION_NOTICE`,
  `NON_RENEWAL_NOTICE`, `TENANT_NOTICE_ACKNOWLEDGMENT`, `RENEWAL_REQUEST_RESPONSE`,
  `EXIT_INSPECTION_CONVOCATION`, `KEYS_HANDOVER_REPORT`, `EXIT_FINAL_STATEMENT`, `DEPOSIT_REFUND_LETTER`,
  `LEASE_END_CERTIFICATE`, `PAYMENT_FORMAL_NOTICE`, `TERMINATION_REQUEST_LETTER`, `PAYMENT_PLAN_AGREEMENT`,
  `VACATE_COMMITMENT`, `LEGAL_TRANSMITTAL_SLIP`, `LEGAL_CASE_FOLLOWUP_SHEET`, `LEASE_AMENDMENT`.
- `SignatureDocumentKind` : `RENTAL_DOCUMENT` (avenant de renouvellement, documents de sortie, protocole :
  ils passent par le noyau de signature de la spec 044).
- **Inchangées** : `RentalLeaseStatus` (la « situation » d'un bail est calculée par
  `lib/lease-endings/situation.ts`, jamais stockée), `RentalDocumentType` (avenants en `LEASE_ADDENDUM`, le
  reste en `OTHER` ; le détail est dans `generated_doc_type` ou `category`), `RentalChargeType`,
  `LeaseEventType`.

### Colonnes ajoutées à `RentalLease` (table `rental_leases`)

Colonnes en snake_case sans `@map` (convention du modèle). Toutes nullables ou avec défaut : aucune ligne
existante n'est réécrite, hors la reprise décrite plus bas.

| Colonne                                                                                             | Type et défaut                                                    | Signification                                                                                                                                                                                                         |
| --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lease_type`                                                                                        | `RentalLeaseType`, défaut `HABITATION`                            | Choisit les délais par défaut, les textes cités et la trame de procédure ; déduit du bien à la migration                                                                                                              |
| `duration_months`                                                                                   | `Int?`                                                            | Durée en mois ; nul = durée indéterminée (pas de `end_date`)                                                                                                                                                          |
| `renewal_mode`                                                                                      | `LeaseRenewalMode?`                                               | Reconduction ; **nul = « À préciser »**, jamais deviné à la migration                                                                                                                                                 |
| `renewal_term_months`                                                                               | `Int?`                                                            | Durée de chaque reconduction ; nul = la durée initiale                                                                                                                                                                |
| `landlord_notice_months`, `tenant_notice_months`                                                    | `Int?`                                                            | Préavis en mois ; nul = défaut des réglages d'agence pour ce type de bail                                                                                                                                             |
| `termination_clause`                                                                                | `Boolean`, défaut `false`                                         | Professionnel : clause résolutoire de plein droit (oriente la voie de procédure)                                                                                                                                      |
| `operation_start_date`                                                                              | `Date?`                                                           | Professionnel : début d'exploitation (droit au renouvellement après 2 ans)                                                                                                                                            |
| `owner_instruction`, `owner_instruction_end_date`, `owner_instruction_at`, `owner_instruction_note` | `LeaseOwnerInstruction?`, `Date?`, `Timestamp?`, `VarChar(1000)?` | Instruction du propriétaire pour le terme `owner_instruction_end_date` (portail ou agence)                                                                                                                            |
| `auto_renewal_blocked_reason`, `auto_renewal_blocked_at`                                            | `VarChar(40)?`, `Timestamp?`                                      | Reconduction tacite non appliquée par la tâche quotidienne : `OVERLAP` (autre bail du bien), `AUTO_RENEWAL_DISABLED` (réglage d'agence), `PENDING_NOTICE` (congé ou préavis en cours) ; remis à nul à la reconduction |
| `keys_returned_at`                                                                                  | `Timestamp?`                                                      | Remise des clés constatée ; le bien ne redevient « Disponible » qu'à cette date. Un bail `ENDED` sans cette date est « en maintien dans les lieux »                                                                   |
| `relisting_available_from`                                                                          | `Date?`                                                           | Remise en location : date de disponibilité annoncée (préavis ou étape 3 de la sortie) ; le bien passe alors `SOON_AVAILABLE`. Source unique : `Property` ne reçoit rien                                               |
| `occupancy_indemnity_enabled_at`, `occupancy_indemnity_enabled_by`                                  | `Timestamp?`, `String?`                                           | Indemnité d'occupation activée par le gestionnaire sur un bail terminé                                                                                                                                                |
| `occupancy_indemnity_amount`                                                                        | `Decimal(12,2)?`                                                  | Montant de l'indemnité d'occupation                                                                                                                                                                                   |
| `occupancy_indemnity_stopped_at`                                                                    | `Date?`                                                           | Date d'arrêt de l'indemnité                                                                                                                                                                                           |
| `closed_at`, `closed_by_user_id`, `close_note`                                                      | `Timestamp?`, `String?`, `VarChar(1000)?`                         | Clôture ; un bail clos est en lecture seule (`assertLeaseWritable`, 409 `LEASE_CLOSED`) sauf réouverture                                                                                                              |
| `archived_at`, `archived_by_user_id`                                                                | `Timestamp?`, `String?`                                           | Archivage                                                                                                                                                                                                             |
| `retention_until`                                                                                   | `Date?`                                                           | Fin de conservation : clôture + `retention_years` des réglages, **figée à la clôture** (signalement seulement, aucune suppression automatique)                                                                        |
| `reopened_at`, `reopened_by_user_id`, `reopen_reason`                                               | `Timestamp?`, `String?`, `VarChar(1000)?`                         | Dernière réouverture et son motif                                                                                                                                                                                     |

Relations inverses ajoutées : `notices`, `exits`, `legalCases`, `paymentPlans`. Nouveaux index :
`(tenant_id, status, end_date)`, `(tenant_id, archived_at)`, `(tenant_id, renewal_mode)`.

**Reprise des données dans la migration** : `lease_type = 'PROFESSIONAL'` pour les baux dont le bien est de
type `BUREAU`, `BOUTIQUE_COMMERCIAL` ou `ENTREPOT_INDUSTRIEL` (les autres gardent `HABITATION`) ;
`duration_months` calculé depuis `start_date` et `end_date` ; `keys_returned_at` posé sur les baux
`ENDED` ou `CANCELED` (`COALESCE(move_out_date, end_date, updated_at)`), faute de quoi tous les baux
terminés avant la spec apparaîtraient « en maintien dans les lieux ». `renewal_mode` reste nul.

### Colonnes ajoutées à `RentalDocument` et `RentalInstallment`

`RentalDocument` (table `rental_documents`) accueille à la fois les documents générés et les pièces déposées
(pas de modèle à part).

| Colonne                                                                                          | Type et défaut                             | Signification                                                                                              |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `origin`                                                                                         | `RentalDocumentOrigin`, défaut `GENERATED` | `GENERATED` pour tout l'existant et tout ce que l'application produit ; `UPLOADED` pour une pièce déposée  |
| `generated_doc_type`                                                                             | `DocumentType?`                            | Modèle de la partie G qui a produit le document (nul : document antérieur ou pièce déposée)                |
| `category`                                                                                       | `RentalAttachmentCategory?`                | Catégorie, pour une pièce déposée seulement                                                                |
| `document_date`                                                                                  | `Date?`                                    | Date portée par la pièce (acte, décision), distincte du dépôt                                              |
| `original_filename`, `size_bytes`                                                                | `VarChar(255)?`, `Int?`                    | Nom d'origine et taille de la pièce déposée                                                                |
| `visible_to_tenant`, `visible_to_owner`                                                          | `Boolean`, défaut `true`                   | Visibilité dans les portails (le défaut conserve le comportement antérieur) ; les portails filtrent dessus |
| `notice_id`, `exit_id`, `exit_step_id`, `legal_case_id`, `legal_case_step_id`, `payment_plan_id` | `UUID?`, FK `SetNull`                      | Rattachements facultatifs, tous dans la même agence que le document                                        |

Index ajoutés : `(lease_id, origin)`, `notice_id`, `exit_id`, `legal_case_id`,
`(tenant_id, generated_doc_type)` (aucun sur `exit_step_id`, `legal_case_step_id`, `payment_plan_id`).
Un document généré depuis un dossier contentieux porte `legal_case_id` ; l'accès côté agence suit
`RENTAL_LITIGATION_VIEW`, l'accès côté portail ne suit que les deux booléens. **Isolation** : le document garde
son `tenant_id` ; chaque rattachement est résolu par `{ id, tenantId, leaseId }` (`lib/lease-endings/attachments.ts`).

`RentalInstallment` (table `rental_installments`) reçoit `kind` (`RentalInstallmentKind`, défaut `RENT`) et
l'index `(lease_id, kind)`. `OCCUPANCY_INDEMNITY` désigne l'indemnité d'occupation après la fin du bail :
paiements, affectations, relances et pénalités fonctionnent sans changement.

### Modèles

Convention : champs en camelCase avec `@map` snake_case (comme `LeaseEvent`). Montants en `Decimal(12,2)`,
créance d'un dossier en `Decimal(14,2)`, dates métier sans heure en `Date`. Toutes les clés primaires sont
des `UUID`.

#### `RentalLeaseEndingSettings` (table `rental_lease_ending_settings`)

Réglages de fin de bail de l'agence. **Isolation** : `tenantId` propre et **unique** (une ligne par agence) ;
sans ligne, `settings.ts` renvoie les défauts sans rien écrire. Aucune référence reçue de l'extérieur.

| Colonne                                                                                                                                                                                                          | Défaut                         | Rôle                                                                              |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | --------------------------------------------------------------------------------- |
| `auto_tacit_renewal`                                                                                                                                                                                             | `true`                         | Reconduction tacite appliquée par la tâche quotidienne                            |
| `alert_days_before`                                                                                                                                                                                              | `{120,90,60,30,7,0}` (`Int[]`) | Paliers d'alerte, en jours avant le terme (0 = le jour même)                      |
| `weekly_overdue_alert`                                                                                                                                                                                           | `true`                         | Alerte hebdomadaire tant que le bail est échu                                     |
| `notice_deadline_alert_days`                                                                                                                                                                                     | 15                             | Alerte avant la date limite de congé                                              |
| `alert_tenant`, `alert_owner`                                                                                                                                                                                    | `true`                         | Alertes aux destinataires externes                                                |
| `weekly_digest_enabled`, `weekly_digest_weekday`                                                                                                                                                                 | `true`, 1                      | Récapitulatif hebdomadaire aux gestionnaires (1 = lundi, ISO 8601)                |
| `retention_years`                                                                                                                                                                                                | 10                             | Durée de conservation après clôture                                               |
| `formal_notice_days`                                                                                                                                                                                             | 8                              | Délai de la mise en demeure de payer (habitation)                                 |
| `deposit_refund_alert_days`                                                                                                                                                                                      | 7                              | Alerte avant la date limite de restitution du dépôt                               |
| `habitation_landlord_notice_months`, `habitation_tenant_notice_months`, `professional_landlord_notice_months`, `professional_tenant_notice_months`, `other_landlord_notice_months`, `other_tenant_notice_months` | 3, 3, 6, 6, 3, 3               | Préavis par défaut par type de bail ; en dessous du minimum légal : avertissement |

Plus `updated_by_user_id`, `created_at`, `updated_at`. Relation inverse sur `Tenant` : `rentalLeaseEndingSettings` (un à un).

#### `LeaseNotice` (table `lease_notices`)

Congé, préavis, demande ou réponse de renouvellement, lettre de demande de résiliation. Devenu `EFFECTIVE`, il a
déclenché la résiliation existante (`termination_event_id`) et ouvert la sortie (`exit_id`).
**Isolation** : `tenantId` propre. Le bail est lu avec `tenant_id` ; ouvrir une sortie depuis un congé contrôle
`noticeId` par `assertBelongsToTenant`, puis `{ id, tenantId, leaseId }`.

| Colonne (SQL)                                                                                     | Type                                             | Rôle                                                                                      |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `kind`, `reason`, `reason_details`                                                                | `LeaseNoticeKind`, `LeaseNoticeReason?`, `Text?` | Nature et motif ; les motifs permis dépendent du type de bail (`lease-term-reference.ts`) |
| `beneficiary_name`, `beneficiary_relationship`                                                    | `VarChar(200)?`, `VarChar(120)?`                 | Reprise pour occupation : bénéficiaire et lien avec le bailleur                           |
| `delivery_method`, `sent_at`, `received_at`                                                       | `LeaseNoticeDelivery?`, `Date?`, `Date?`         | Remise du congé                                                                           |
| `requested_effective_date`                                                                        | `Date` (obligatoire)                             | Date d'effet demandée                                                                     |
| `effective_date`                                                                                  | `Date?`                                          | Calculée à la notification ; nulle si le congé est tardif et que le bail sera reconduit   |
| `is_late`                                                                                         | `Boolean`, défaut `false`                        | Congé hors délai : accepté, signalé                                                       |
| `contestation_deadline`, `occupy_by_date`                                                         | `Date?`                                          | Fin du délai de contestation ; reprise : occupation à prouver avant cette date            |
| `proposed_rent`, `proposed_term_months`                                                           | `Decimal(12,2)?`, `Int?`                         | Réponse de renouvellement avec conditions nouvelles                                       |
| `responds_to_notice_id`                                                                           | `UUID?`, FK `SetNull` (auto-référence)           | Une réponse pointe la demande à laquelle elle répond                                      |
| `status`                                                                                          | `LeaseNoticeStatus`, défaut `DRAFT`              | Cycle du congé                                                                            |
| `notified_at`, `contested_at`, `contest_note`, `withdrawn_at`, `withdrawn_reason`, `effective_at` | horodatages, `Text?`, `VarChar(1000)?`           | Jalons du cycle                                                                           |
| `termination_event_id`                                                                            | `UUID?`, **sans FK**                             | `LeaseEvent` de résiliation déclenché                                                     |
| `exit_id`                                                                                         | `UUID?`, FK `SetNull`                            | Sortie ouverte par ce congé                                                               |
| `warnings`                                                                                        | `Json`, défaut `[]`                              | Avertissements calculés `[{ code, legalRef, params }]`                                    |
| `reference_version`                                                                               | `VarChar(40)` (obligatoire)                      | Version du référentiel de délais utilisée (`LEASE_TERM_REFERENCE_VERSIONS`)               |
| `origin`                                                                                          | `LeaseNoticeOrigin`, défaut `AGENCY`             | Saisi par l'agence, le locataire ou le propriétaire (portails)                            |

Plus `created_by_user_id`, `updated_by_user_id`, `created_at`, `updated_at`. Relations : `lease` (`Cascade`),
`respondsTo` / `responses`, `exit`, `documents`. Index : `(tenant_id, status)`, `(tenant_id, kind, created_at)`,
`(lease_id, status)`.

#### `LeaseExit` (table `lease_exits`)

Dossier de sortie d'un bail. **Isolation** : `tenantId` propre ; le bail est lu avec `tenant_id`, sous verrou de
ligne (`FOR UPDATE`) à l'ouverture (`lib/lease-endings/exit-open.ts`) ; `noticeId` contrôlé comme ci-dessus.

| Colonne (SQL)                                                                                            | Type                                                 | Rôle                                                           |
| -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------- |
| `reason`, `status`                                                                                       | `LeaseExitReason`, `LeaseExitStatus` (défaut `OPEN`) | Cause de la sortie, état                                       |
| `legal_case_id`                                                                                          | `UUID?`, FK `SetNull`                                | Dossier contentieux d'origine (expulsion)                      |
| `planned_departure_date`                                                                                 | `Date?`                                              | Départ prévu                                                   |
| `keys_returned_at`, `keys_count`, `keys_received_by_user_id`                                             | `Timestamp?`, `Int?`, `String?`                      | Étape 5 : remise des clés                                      |
| `meters`                                                                                                 | `Json?`                                              | Relevés `{ electricity?, water?, gas? }` en texte              |
| `tenant_new_address`                                                                                     | `VarChar(1000)?`                                     | Nouvelle adresse du locataire                                  |
| `deposit_refund_deadline`                                                                                | `Date?`                                              | Remise des clés + 1 mois : date limite de restitution du dépôt |
| `final_statement`, `final_balance`, `final_statement_locked_at`, `final_statement_locked_by`             | `Json?`, `Decimal(12,2)?`, `Timestamp?`, `String?`   | Étape 6 : décompte arrêté, copie figée du solde de tout compte |
| `opened_at`, `opened_by_user_id`, `completed_at`, `completed_by_user_id`, `canceled_at`, `cancel_reason` | horodatages, `String?`, `VarChar(1000)?`             | Jalons (`opened_at` vaut maintenant par défaut)                |

La date de disponibilité de remise en location vit sur `rental_leases.relisting_available_from`, pas ici.
Index : `(tenant_id, status)`, `lease_id`, `(tenant_id, deposit_refund_deadline)`.

**Index unique partiel écrit à la main** : `lease_exits_one_open_per_lease` sur `(lease_id)` `WHERE status = 'OPEN'`,
donc une seule sortie ouverte par bail. Prisma ne sait pas l'exprimer : il vit dans la migration et n'apparaît pas dans
`schema.prisma` (seul un commentaire du modèle le signale). **Ne pas le supprimer lors d'un futur `migrate diff` ou
`migrate dev`** : relire le SQL généré et retirer tout `DROP INDEX` qui le vise. Le service vérifie aussi la sortie
déjà ouverte (409 `EXIT_ALREADY_OPEN`).

#### `LeaseExitStep` (table `lease_exit_steps`)

Une des neuf étapes d'une sortie. **Isolation** : `tenantId` **propre** (copie de celui de la sortie, posée à la
création), lecture par `{ tenantId, exitId }`. Colonnes : `exit_id` (`Cascade`), `code` (`LeaseExitStepCode`),
`position`, `status` (`LeaseCaseStepStatus`, défaut `TODO`), `done_at`, `done_by_user_id`, `note`, `data` (`Json?`,
propre à l'étape, par exemple `PRE_VISIT : { repairs: [{ label, done }] }`). Unique `(exit_id, code)`, index
`tenant_id`.

#### `LegalCase` (table `legal_cases`)

Dossier contentieux. **Isolation** : `tenantId` propre ; le bail est lu avec `tenant_id` ; chaque référence reçue est
vérifiée avant écriture : `sourceInstallmentId` par `assertBelongsToTenant` puis même bail, intervenants par
`assertPartner` (`{ id, tenantId, kind, isActive: true }`), pièces par `assertCaseDocument`
(`{ id, tenant_id, legal_case_id }`).

| Colonne (SQL)                                                                                                      | Type                                                                                                                    | Rôle                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `reference`                                                                                                        | `VarChar(30)`                                                                                                           | `CTX-AAAA-NNNN`, **unique par agence** ; allouée sous verrou consultatif PostgreSQL propre à l'agence                                                         |
| `reason`, `track`                                                                                                  | `LegalCaseReason`, `LegalCaseTrack`                                                                                     | Motif et trame de procédure suivie                                                                                                                            |
| `procedure_version`                                                                                                | `VarChar(40)` (obligatoire)                                                                                             | **Version du référentiel de procédure**, posée à l'ouverture et jamais changée ([ADR-010](adr/ADR-010-referentiel-procedure-versionne.md))                    |
| `status`, `phase`                                                                                                  | `LegalCaseStatus` (`OPEN`), `LegalCasePhase` (`AMICABLE`)                                                               | État et phase courante                                                                                                                                        |
| `current_step_code`                                                                                                | `VarChar(60)?`                                                                                                          | Code texte de l'étape courante (appartient à `procedure_version`)                                                                                             |
| `next_deadline`                                                                                                    | `Date?`                                                                                                                 | Prochaine date utile (échéance d'étape, audience) : tri de la liste, rappels                                                                                  |
| `outcome`                                                                                                          | `LegalCaseOutcome?`                                                                                                     | Issue, à la clôture                                                                                                                                           |
| `source_installment_id`                                                                                            | `UUID?`, **sans FK**                                                                                                    | Échéance impayée d'origine                                                                                                                                    |
| `claim_at_opening`, `claim_breakdown_at_opening`                                                                   | `Decimal(14,2)` défaut 0, `Json`                                                                                        | Créance arrêtée à l'ouverture et sa ventilation `{ rent, charges, penalties, occupancyIndemnities, costs }` ; la créance courante est recalculée à la lecture |
| `bailiff_partner_id`, `lawyer_partner_id`                                                                          | `UUID?`, FK `SetNull` vers `LegalPartner`                                                                               | Commissaire de justice et avocat                                                                                                                              |
| `owner_consent_status`, `owner_consent_at`, `owner_consent_via`, `owner_consent_document_id`, `owner_consent_note` | `LegalOwnerConsentStatus` (`NOT_REQUIRED`), `Timestamp?`, `LegalConsentChannel?`, `UUID?` **sans FK**, `VarChar(1000)?` | Accord du propriétaire avant la phase judiciaire : `PENDING` à l'ouverture si le bail a un `owner_client_id`                                                  |
| `provision_requested_amount`, `provision_requested_at`, `provision_received_amount`, `provision_received_at`       | `Decimal(12,2)?`, `Date?`                                                                                               | Provision pour frais demandée et reçue                                                                                                                        |
| `court`, `docket_number`                                                                                           | `VarChar(200)?`, `VarChar(80)?`                                                                                         | Juridiction, numéro de rôle                                                                                                                                   |
| `opened_at`, `opened_by_user_id`, `closed_at`, `closed_by_user_id`, `closing_note`                                 | horodatages, `String?`, `Text?`                                                                                         | Ouverture et clôture                                                                                                                                          |

Contraintes : unique `(tenant_id, reference)` ; index `(tenant_id, status, phase)`, `(tenant_id, next_deadline)`,
`(lease_id, status)`. Un seul dossier `OPEN` par bail et par motif : règle **applicative** (409 `LEGAL_CASE_OPEN`),
sans contrainte SQL. Relations : `steps`, `hearings`, `costs`, `journal`, `plans`, `exits`, `documents`.

#### `LegalCaseStep` (table `legal_case_steps`)

Étape d'un dossier ; les lignes sont créées à l'ouverture, une par étape de la trame
(`PROCEDURE_REFERENCE_VERSIONS[version].tracks[track].steps`). **Isolation** : `tenantId` propre, posé à la création,
lecture par `{ tenantId, legalCaseId }`. Colonnes : `legal_case_id` (`Cascade`), `code` (`VarChar(60)`, **texte, pas
un enum** : une réforme ne demande aucune migration), `phase`, `position`, `status` (`LeaseCaseStepStatus`, défaut
`TODO`), `due_date` (`Date?`, délai calculé par le référentiel), `done_at`, `done_by_user_id`, `note`, `data`
(`Json?`, validé par le schéma zod de l'étape). Unique `(legal_case_id, code)`, index `tenant_id`.

#### `LegalCaseHearing` (table `legal_case_hearings`)

Audience, avec renvois : un renvoi crée l'audience suivante et pointe celle d'avant. **Isolation** : `tenantId`
propre, posé à la création, lecture par `{ tenantId, legalCaseId }`. Colonnes : `legal_case_id` (`Cascade`),
`scheduled_at` (`Timestamp`), `court`, `chamber`, `purpose`, `result` (`LegalHearingResult`, défaut `PENDING`),
`result_note`, `postponed_from_id` (`UUID?`, auto-référence `SetNull`), `reminder_sent_at`, `created_by_user_id`.
Index `(tenant_id, scheduled_at)`, `legal_case_id`.

#### `LegalCaseCost` (table `legal_case_costs`)

Frais de procédure, **sans écriture comptable automatique**. **Isolation** : `tenantId` propre ;
`receipt_document_id` (`UUID?`, **sans FK**) désigne un `RentalDocument` déposé du même dossier, vérifié par
`assertCaseDocument`. Colonnes : `legal_case_id` (`Cascade`), `nature` (`LegalCaseCostNature`), `label`
(`VarChar(200)`), `amount` (`Decimal(12,2)`), `currency` (`VarChar(10)`, défaut `FCFA`), `incurred_on` (`Date`),
`advanced_by` (`LegalCaseCostPayer`), `recoverable_from_tenant` (défaut `true`), `recovered_amount` (défaut 0),
`created_by_user_id`. Index `tenant_id`, `legal_case_id`.

#### `LegalCaseJournalEntry` (table `legal_case_journal_entries`)

Journal daté d'un dossier, **jamais modifié** (pas de `updated_at`). **Isolation** : `tenantId` propre, posé à la
création. Colonnes : `legal_case_id` (`Cascade`), `occurred_at` (défaut maintenant), `kind` (`VarChar(60)`, code
stable comme `CASE_OPENED`, `STEP_DONE`, `HEARING_ADDED`), `data` (`Json?` : codes et identifiants, jamais de texte
traduit), `user_id`. Index `(legal_case_id, occurred_at)`, `tenant_id`.

#### `LegalPartner` (table `legal_partners`)

Annuaire des intervenants juridiques de l'agence. **Isolation** : `tenantId` propre ; un `LegalCase` ne référence
qu'un intervenant actif de la même agence et du bon `kind`. Colonnes : `kind` (`LegalPartnerKind`), `name`
(`VarChar(200)`, étude ou cabinet), `contact_name`, `jurisdiction` (ressort), `phone` (`VarChar(40)`), `email`
(`VarChar(254)`), `address` (`VarChar(500)`), `notes`, `is_active` (défaut `true`). Index
`(tenant_id, kind, is_active)`. Relations inverses `bailiffOfCases`, `lawyerOfCases`.

#### `RentalPaymentPlan` (table `rental_payment_plans`)

Protocole d'accord et échéancier de règlement (étape amiable). Le suivi compare les paiements du bail reçus depuis
`start_date` au cumul dû. **Isolation** : `tenantId` propre ; le bail est lu avec `tenant_id` et, s'il est donné,
`legal_case_id` par `{ id, tenantId, leaseId }`. Colonnes : `lease_id` (`Cascade`), `legal_case_id` (`UUID?`,
`SetNull`), `status` (`RentalPaymentPlanStatus`, défaut `ACTIVE`), `total_amount` (`Decimal(14,2)`), `currency`
(défaut `FCFA`), `start_date` (`Date`), `grace_days` (défaut 5 : tolérance avant de déclarer une ligne en retard),
`signed_at` (`Date?`), `broken_at`, `notes`, `created_by_user_id`. Index `(tenant_id, status)`, `lease_id`.

#### `RentalPaymentPlanLine` (table `rental_payment_plan_lines`)

Ligne d'échéancier. **Isolation** : `tenantId` propre, posé à la création. Colonnes : `plan_id` (`Cascade`),
`sequence`, `due_date` (`Date`), `amount` (`Decimal(12,2)`), `paid_amount` (défaut 0 : part imputée par le suivi,
dans l'ordre des lignes), `status` (`RentalPaymentPlanLineStatus`, défaut `PENDING`). Unique `(plan_id, sequence)`,
index `tenant_id`.

### Droits ajoutés par la migration

Trois clés dans `permissions`, attribuées par `ON CONFLICT DO NOTHING` : `RENTAL_LITIGATION_VIEW` (consulter les
dossiers, intervenants et pièces ; `TENANT_ADMIN`, `TENANT_MANAGER` et, en lecture seule, `TENANT_ACCOUNTANT`),
`RENTAL_LITIGATION_MANAGE` (conduire les dossiers) et `RENTAL_LEASES_ARCHIVE` (clore, archiver, rouvrir un bail,
régler la fin de bail de l'agence), ces deux dernières pour `TENANT_ADMIN` et `TENANT_MANAGER`. Les profils
personnalisés (spec 052) ne reçoivent rien d'office.

### Règles qui structurent les données

- **Tout est additif.** Aucune colonne ni valeur supprimée ; les valeurs d'énumération ajoutées par `ADD VALUE` ne
  servent pas dans la migration (limite PostgreSQL).
- **Référentiel en code, étapes en texte.** `LegalCase.procedure_version` et `LeaseNotice.reference_version`
  désignent une version de référentiel TypeScript ; les étapes de contentieux sont stockées par code texte
  (ADR-010).
- **Calculs jamais stockés.** La situation d'un bail (`CLOSED`, `IN_LITIGATION`, `EXIT_IN_PROGRESS`,
  `HOLDING_OVER`, `ENDED`, `NOTICE_IN_PROGRESS`, `OVERDUE`, `TACIT_RENEWAL_PLANNED`, `UPCOMING`, `OPEN_ENDED`) est
  une fonction pure ; la créance courante d'un dossier est recalculée à la lecture, seule la créance **à
  l'ouverture** est figée.
- **Pas d'écriture comptable pour les frais** de procédure, ni de suppression automatique à la fin de la
  conservation (signalement seulement).
- **Index partiel manuel** `lease_exits_one_open_per_lease` : hors schéma Prisma, à préserver.

## Relations clés (cœur du système)

Diagramme limité aux modèles centraux, noms réels du schéma. Les
multiplicités reflètent les `@relation` effectivement déclarées (par
exemple `RentalLease` a un `primaryRenter` et un `ownerClient` optionnel,
tous deux des `TenantClient`).

```mermaid
erDiagram
    Tenant ||--o{ Membership : "a des membres"
    User ||--o{ Membership : "appartient à"
    Tenant ||--o{ TenantClient : "gère"
    Tenant ||--o{ Property : "possède"
    Tenant ||--o{ RentalLease : "porte"
    Property ||--o{ RentalLease : "loué par"
    TenantClient ||--o{ RentalLease : "locataire principal"
    RentalLease ||--o{ RentalLeaseCoRenter : "co-locataires"
    RentalLease ||--o{ RentalInstallment : "échéances"
    RentalLease ||--o| RentalSecurityDeposit : "caution"
    RentalInstallment ||--o{ RentalInstallmentItem : "détail des charges"
    RentalInstallment ||--o{ RentalPaymentAllocation : "allocations"
    RentalPayment ||--o{ RentalPaymentAllocation : "alloue"
    RentalLease ||--o{ RentalPayment : "encaisse"
    RentalInstallment ||--o{ RentalPenalty : "pénalités"
    RentalSecurityDeposit ||--o{ RentalDepositMovement : "mouvements"
    RentalLease ||--o{ RentalDocument : "documents"
```

## Pour aller plus loin

- Vue d'ensemble de l'architecture : [SYSTEM_DESIGN.md](SYSTEM_DESIGN.md).
- Schéma partiel et daté (à ne pas utiliser comme référence) :
  [database-schema.md](database-schema.md).
- Abonnements par packs (modèles `Subscription*`, `CatalogItem`,
  `LotActivation`) : [PLAN-ABONNEMENTS.md](PLAN-ABONNEMENTS.md).
- Isolation multi-tenant, règles impératives : voir la section correspondante
  d'[AGENTS.md](../../AGENTS.md).
