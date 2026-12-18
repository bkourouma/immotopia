# Abonnements des agences par packs

Rédigé le 25 septembre 2026 (vague 1). Référence des agents des vagues 2 et 3.
La seule source de prix est la grille du site
(`ImmoTopiaWebsite2Version2/site/src/lib/pricing.ts`), recopiée dans
`packages/api/src/lib/subscription/catalog.ts` (`DEFAULT_CATALOG`).
« Agence » désigne le `Tenant`, jamais un locataire.

## 1. Ce qui change

| Avant                                                              | Maintenant                                                                                                                          |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `Subscription.planKey` BASIC/PRO/ELITE, une étiquette sans contenu | `planKey` facultatif et **déprécié** ; l'abonnement est la somme de ses `SubscriptionItem`                                          |
| `TenantModule` activés un par un                                   | Modules **déduits des packs** (`source = PACK`) ; un basculement manuel du super-admin devient une dérogation (`source = OVERRIDE`) |
| Aucune capacité                                                    | Réserve de lots, de copropriétés et de chantiers, mesurée et plafonnée                                                              |
| `Invoice` sans lignes                                              | `InvoiceLine`, HT/TVA séparés, `kind` PLATFORM ou RENTAL                                                                            |

## 2. Catalogue (global, éditable, D12)

| Code               | Nature                           |                                                                               HT/mois |   Mise en route | Modules                          | Capacité incluse                      |
| ------------------ | -------------------------------- | ------------------------------------------------------------------------------------: | --------------: | -------------------------------- | ------------------------------------- |
| `AGENCE`           | PACK                             |                                                                                29 900 |         100 000 | AGENCY                           | 100 lots                              |
| `SYNDIC`           | PACK                             |                                                                                49 900 |         150 000 | SYNDIC                           | 2 copropriétés, 100 lots              |
| `PROMOTEUR`        | PACK                             |                                                                               149 900 |         450 000 | PROMOTER                         | 2 chantiers, 150 lots                 |
| `INTEGRE`          | PACK, `exclusiveGroup = INTEGRE` |                                                                               249 900 |         650 000 | les trois                        | 3 chantiers, 3 copropriétés, 300 lots |
| `EXT_LOTS_10`      | EXTENSION                        | 1 500 (1 000 avec Promoteur ou Intégré ; 750 pour l'Agence seule au-delà du 300e lot) |               — | —                                | 10 lots                               |
| `EXT_COPRO`        | EXTENSION (Syndic ou Intégré)    |                                                                                10 000 |               — | —                                | 1 copropriété                         |
| `EXT_CHANTIER`     | EXTENSION (Promoteur ou Intégré) |                                                        40 000 (35 000 avec l'Intégré) |               — | —                                | 1 chantier                            |
| `EXT_AG_EN_DIRECT` | EXTENSION (Syndic)               |                                                                                20 000 |               — | — (fonctionnalité `SYNDIC_LIVE`) | —                                     |
| `SETUP_<PACK>`     | SETUP, facturé une fois          |                                                                                     0 | montant du pack | —                                | —                                     |

**Option « AG en direct et visio » (décision du fondateur, 12/11/2026).**
`EXT_AG_EN_DIRECT` (EXTENSION, **20 000 FCFA HT/mois**, mise en route 0, aucune
capacité, `requiresAnyOf: [SYNDIC]`) ouvre la fonctionnalité d'**option**
`SYNDIC_LIVE`. L'Opérateur intégré l'inclut d'office (il ne la voit donc pas en
offre) ; sans l'option, l'AG classique (convocation, résolutions, vote saisi par le
syndic, pouvoirs, procès-verbal) reste incluse au pack Syndic et seule la couche
« en direct » est refusée. Choix de conception : **pas de module** (pas de valeur
`ModuleKey`, pas de `TenantModule`, aucun octroi aux agences existantes) mais une
fonctionnalité déduite des éléments en vigueur (`OPTION_PROVIDERS`,
`withOptionFeatures` dans `features.ts`), à condition que la fonctionnalité de
base `SYNDIC` soit ouverte. Amorcée par la migration
`20261112090000_ag_en_direct_catalogue` (idempotente) et par
`npm run db:seed:catalog`. Gardes : routes d'agence en direct, visio et
enregistrements (`route-features.ts`, classées `SYNDIC_LIVE`), routes publiques par
jeton (`lib/subscription/option-access.ts`, même 404 « lien invalide » qu'un jeton
inconnu), portail copropriétaire (`liveOptionEnabled`, accès refusé en `enforce`),
lien de convocation (absent sans l'option).

**Option « Profils d'utilisateurs » (décision du 12/12/2026, spec 052).**
La fonctionnalité d'**option** `CUSTOM_ROLES` (`OPTION_PROVIDERS.CUSTOM_ROLES = {
requires: 'CORE', packs: [AGENCE, SYNDIC, PROMOTEUR, INTEGRE], extensions: [] }`,
`lib/subscription/features.ts`) ouvre la création et la modification des profils
d'utilisateurs propres à l'agence. Elle est comprise dans les packs Agence,
Syndic, Promoteur et Opérateur intégré, **pas** dans Patrimoine Essentiel,
Patrimoine Pro ni Particulier, et **aucune extension payante** ne la vend : pas de
ligne de catalogue, pas de migration de catalogue, même mécanique que
`SYNDIC_LIVE` mais sans élément à souscrire. Garde posée dans le service des
profils (`isTenantOptionAvailable(tenantId, 'CUSTOM_ROLES')`, qui respecte les modes
`off` / `warn` / `enforce`) et non dans `route-features.ts`, qui classe `/roles`
en `CORE` parce que la liste des profils sert aux listes de choix de tous les
packs. Une agence qui perd l'option (changement de pack) garde ses profils
actifs et attribuables, figés : lecture et suppression permises, création et
modification refusées. Détail :
[specs/052-profils-utilisateurs/spec.md](../../specs/052-profils-utilisateurs/spec.md).

**Packs Particulier (lot 4A, spec 026).** `PARTICULIER_GRATUIT` (0 FCFA, mise en
route 0, 10 actifs) et `PARTICULIER_PLUS` (**2 900 FCFA HT/mois, provisoire**,
mise en route 0, 100 actifs) ouvrent le module Patrimoine (fonctionnalités
`CORE`, `RENTAL`, `PATRIMOINE`) et portent `rules.tierGroup = PARTICULIER` : ils ne
se cumulent pas. Leur capacité est `ACTIFS` (actifs `Asset` non archivés, plus les biens non archivés sans actif lié : un actif lié à un bien compte une fois), sans
extension ni dépassement facturé : le plafond est une garde (lot 4B), pas un
tarif. Prix et plafonds se modifient dans le catalogue (`updateCatalogItem`),
sans migration. Un abonnement dont tous les éléments vivants sont des packs
Particulier à prix (mensuel et de mise en route) nul (`isFreeSubscription` ; une
agence à prix nul reste facturée comme avant) n'émet **aucune**
facture périodique ni de dépassement, se renouvelle d'office à l'échéance sans
facture, n'a pas de rappel de fin d'essai, et ses alertes de seuil ne partent
qu'à l'utilisateur (jamais au super-administrateur pour un tenant `PARTICULIER`).
Les packs Particulier n'ont pas de ligne `SETUP_*`. Un espace `PARTICULIER` n'atteint
que la liste blanche `lib/subscription/particulier-routes.ts` (403
`PERSONAL_SPACE_ROUTE_FORBIDDEN` ailleurs), quel que soit `SUBSCRIPTION_ENFORCEMENT`.

Les variantes de prix vivent dans `catalog_items.rules` (`CatalogRules` :
`byHeldPacks`, `lotTiers`, `requiresAnyOf`). Le catalogue est amorcé par la
migration et réaligné par `npm run db:seed:catalog` (`--missing-only` pour ne
pas écraser une modification du super-admin). **Sans `--missing-only`, le seed
ÉCRASE les prix et plafonds ajustés** (packs Particulier compris) : après un
ajustement produit, ne lancer que `--missing-only`. La migration
`20261004220100`, déjà appliquée, n'est pas modifiable : elle amorce des
valeurs provisoires que seul le catalogue en base fait évoluer. **Le prix est figé** dans
`SubscriptionItem.unitMonthlyPrice` à la souscription : modifier le catalogue
ne change aucun abonnement en cours.

## 3. Modèle (migration `20260928090000_abonnements_packs`, additive)

- `CatalogItem` + `CatalogCapacity` : **globaux** (listés dans `GLOBAL_MODELS`).
- `SubscriptionItem` (tenantId) : `quantity`, `unitMonthlyPrice`,
  `unitSetupPrice`, `discountPercent`, `status` SCHEDULED/ACTIVE/ENDED,
  `startsAt`, `endsAt` (ACTIVE avec `endsAt` futur = retrait à l'échéance),
  `endReason`, `replacesItemId`, `billedThrough` (vague 3), `parentItemId`
  (migration `20260928100000_abonnements_extensions_pack`, vague 2 : pack
  auquel une extension est liee).
- `CapacityOverride` (tenantId) : `capacityKey`, `delta`, `reason`, `startsAt`,
  `expiresAt`, `revokedAt`.
- `LotActivation` (tenantId) : registre des lots comptés. Index unique
  **partiel** `lot_activations_open_unit_key (tenant_id, unit_key) WHERE
deactivated_at IS NULL` et contrôle `unit_key ~ '^(P|SL|PL):.+$'`. Pas de clé
  étrangère vers les biens et lots : l'historique survit à leur suppression.
- `InvoiceLine` (tenantId) : `invoiceId` **nul = ligne en attente** (prorata,
  avoir) que la prochaine facture reprendra.
- `UsageSnapshot` (un relevé par agence, capacité et jour, pic de la journée)
  et `QuotaAlert` (unique par agence, capacité, seuil, période) : écrites par
  la tâche `jobs/subscription-usage-job.ts` (vague 2, §6 bis).
- `Subscription` : + `trialEndsAt`, `pastDueAt`, `graceDays` (7),
  `quotaPolicy` (BILL_OVERAGE), `comboDiscountPercent` (10), `nextBillingAt`,
  `items`. Les essais existants ont reçu `trialEndsAt = currentPeriodEnd`.
- `TenantModule` : + `source` (PACK|OVERRIDE), `expiresAt` (fin d'un OVERRIDE),
  `disabledAt` (module retiré, donc en lecture seule).
- `Invoice` : + `kind` (PLATFORM par défaut ; RENTAL pour les factures déjà
  reliées à `RentalInstallment.invoice_id` / `RentalPayment.invoice_id`, lien
  conservé tel quel), `periodStart/End`, `amountExclTax`, `taxAmount`,
  `taxRate`, `lines`. `amountTotal` reste le TTC.

## 4. Ce qui compte comme un lot

Réserve **unique** (D3) : les capacités LOTS de tous les packs et extensions
s'additionnent, quelle que soit la nature du lot. Même règle pour les
copropriétés et les chantiers.

| Nature                              | Compte quand                                                                                                                                                                                                                                                                                     | Clé d'unité                                                       |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| Logement `RENTAL_UNIT` (D1)         | bien de l'agence **ou** bien CLIENT (`tenantId` nul) rattaché par un mandat actif ou un bail de l'agence, qui a (statut ≠ DRAFT, SOLD, ARCHIVED **et** mode RENTAL ou SHORT_TERM) **ou** un bail ACTIVE. Un immeuble découpé (a des `containerChildren`) ne compte jamais ; ses unités comptent. | `P:<propertyId>`                                                  |
| Lot de copropriété `COPRO_LOT` (D2) | lot APARTMENT, OFFICE ou COMMERCIAL d'une copropriété ACTIVE ou IN_DISPUTE (D14)                                                                                                                                                                                                                 | `P:<propertyId>` si le lot a un bien, sinon `SL:<syndicateLotId>` |
| Lot de programme `PROGRAM_LOT`      | `SiteLot` d'un chantier PLANNED, IN_PROGRESS ou SUSPENDED (D14)                                                                                                                                                                                                                                  | `P:<propertyId>` après bascule, sinon `PL:<siteLotId>`            |

Une unité qui qualifie à plusieurs titres n'est comptée qu'une fois (priorité
logement > copropriété > programme). À la bascule au patrimoine, `PL:` est
fermé et `P:` ouvert dans la même transaction (solde nul) ; le bien reste
compté tant que son chantier est ouvert. Copropriétés et chantiers actifs sont
comptés directement dans leurs tables (D14).

## 5. Règles de prix (`lib/subscription/pricing.ts`, montants FCFA HT entiers)

- **Mensuel** = Σ (quantité × prix figé × (1 − remise de l'élément)).
- **Remise de combinaison** (D6) : `comboDiscountPercent` % du prix de **base**
  du pack le moins cher, dès 2 packs ; extensions exclues. L'Intégré ne se
  cumule avec aucun autre pack (`exclusiveGroup`).
- **Annuel** = 11 mensualités (`cycleMultiplier('ANNUAL') = 11`).
- **Blocs de lots** : chaque bloc est pricé au rang de son premier lot, un
  `SubscriptionItem` par palier (`planExtensionUnits`).
- **Dépassement** (D4/D5) : prix d'un bloc / 10 par lot au rang du lot ;
  copropriété et chantier au prix de l'extension. Chiffré seulement en
  `BILL_OVERAGE`.
- **Prorata** (D7) : jours restants de la période, jour d'ajout compris,
  arrondi à l'unité (`prorateAmount`).
- **TVA** (D9) : 18 % en ligne `TAX` séparée, sur le total HT. Émetteur :
  Alliance Consultants.

Exemples vérifiés par `__tests__/unit/subscription.pricing.test.ts` :
Agence 180 logements → 41 900 · Syndic 2 copropriétés / 140 lots → 55 900 ·
Agence + Syndic 320 lots → 94 810 · Promoteur 3 chantiers / 120 lots → 189 900
· Intégré → 249 900 (2 748 900 par an) · +3 blocs le 16 d'un mois de 30 jours
→ 2 250. L'Agence seule reproduit `agencePrice` du site de 0 à 600 logements.

## 6. Cycle de vie (D7, D8, D11, D13)

- **Ajout** : immédiat ; hors essai, ligne PRORATA en attente (et variation
  prorata de la remise de combinaison quand c'est un pack).
- **Retrait** : à l'échéance (`endsAt = currentPeriodEnd`), sans
  remboursement ; immédiat pendant l'essai ou sur demande du super-admin avec
  raison. Retrait partiel d'extension : le reste repart au même prix figé.
- **Changement de pack** : montée (nouveau prix > anciens) immédiate avec
  avoirs CREDIT au prorata ; descente programmée (SCHEDULED) à l'échéance.
- **Phase** : essai de 30 jours (`trialEndsAt`, prolongeable) → fin d'essai
  non convertie ou PAST_DUE → `graceDays` jours de grâce → lecture seule. Une
  période ACTIVE échue sans renouvellement suit la même grâce. Portails et
  paiements des locataires **jamais** bloqués.
- **Module retiré** : ligne `TenantModule` gardée (`enabled = false`,
  `disabledAt`) → `READ_ONLY` : lecture et export, pas d'écriture.
- **Reprise** : agence déjà au-delà de sa capacité → `CapacityOverride`
  « Reprise » de 3 mois, arrondi à la dizaine pour les lots.
- **Extensions liées** (Baba, 25/09) : une extension est liée
  (`parentItemId`) au plus ancien pack en vigueur qui l'autorise (Syndic ou
  Intégré pour une copropriété, Promoteur ou Intégré pour un chantier, tout
  pack pour des lots). Retirer le pack retire ses extensions **à la même
  échéance** (immédiatement si le retrait est immédiat), `endReason =
PACK_REMOVED`. Un changement de pack rattache l'extension au nouveau pack
  s'il l'autorise, sinon elle part à la date du changement.
  `applyDueItemTransitionsTx` termine aussi, par sécurité, toute extension
  dont le pack est déjà terminé.

### 6 bis. Tâche planifiée (`jobs/subscription-usage-job.ts`, démarrée par `index.ts`)

Passage complet chaque jour à 02:30 UTC, alertes seules chaque heure à :15.

1. **Échéance** : `applyDueItemTransitionsTx` (retraits programmés, extensions
   liées), puis, à la fin de l'essai ou de la période : facture PLATFORM
   **PAYÉE** couvrant la période suivante → période avancée ; sinon
   `PAST_DUE` (`pastDueAt` = échéance). La lecture seule tombe après
   `graceDays` jours (calculée par `resolveSubscriptionPhase`) et n'est
   annoncée qu'une fois (`metadata.readOnlyNotifiedFor`). **La vague 3** émet
   les factures et repasse l'abonnement ACTIVE au paiement.
2. **Relevé** `UsageSnapshot` par capacité et par jour (pic de la journée).
3. **Alertes** 80 % et 100 % (capacité nulle entamée = 100 %), une fois par
   capacité, seuil et période ; période = période de facturation, ou fenêtre
   **mensuelle** de dépassement en annuel. La ligne `QuotaAlert` est l'alerte
   in-app (`listQuotaAlerts`) ; e-mail aux administrateurs de l'agence
   (TENANT_ADMIN, sinon e-mail de contact) et aux super-admins.
4. **Fin d'essai** : rappels J-7 et J-1, une fois par date de fin d'essai
   (`metadata.trialReminders`) ; une prolongation les relance.

### 6 ter. Dépassement en abonnement ANNUEL (Baba, 25/09) — règle pour la vague 3

- Le pack et les extensions restent payés **à l'année** (11 mensualités).
- Le dépassement n'entre **jamais** dans la facture annuelle et n'est jamais
  multiplié par 11 : il est facturé **chaque mois**, dans une facture PLATFORM
  à part, pour la fenêtre mensuelle ancrée sur le début de la période annuelle
  (`monthlyOverageWindow` : période du 15/01 → 15/01–15/02, 15/02–15/03…).
- Consommation retenue : le **pic** des relevés `UsageSnapshot` de la
  fenêtre, ou la consommation du jour si elle est plus haute.
- `previewNextInvoice` expose `overageBilling` (`IN_PERIOD_INVOICE` en
  mensuel, `MONTHLY_SEPARATE` en annuel) et `overageInvoice` (annuel : lignes,
  HT, TVA, TTC, fenêtre, consommation retenue). La vague 3 émet cette facture
  à la fin de chaque fenêtre ; en mensuel, rien ne change.

### 6 quater. Facturation automatique (vague 3, lot A — `services/platform-invoice-service.ts`)

- **Migration** `20260928110000_abonnements_facturation` : `InvoiceStatus` +
  `OVERDUE` ; `Invoice.billingNature` (PERIOD | OVERAGE | CREDIT_NOTE),
  `issuedAt`, `sentAt`, `paymentMethod`, `paymentReference`, `canceledAt`,
  `cancelReason`, `creditedInvoiceId` (avoir), `issuerSnapshot`,
  `customerSnapshot` ; index unique partiel `invoices_platform_period_key`
  (agence, nature, début de période, hors CANCELED) et `invoices_credit_note_key`
  (un avoir par facture) ; table globale `platform_invoice_sequences`.
- **Numérotation** `IMT-AAAA-NNNNN`, attribuée à l'**émission** dans la
  transaction (upsert du compteur de l'année = verrou de ligne) : continue,
  sans trou (un rollback rend son numéro), avoirs compris. Un brouillon porte
  `BROUILLON-<uuid>` (exposé `invoiceNumber: null`).
- **Génération** (`generateInvoiceForPeriod` → `buildPlatformInvoiceDraft` à
  partir de `previewNextInvoice` → `generateInvoiceForPeriodTx`, verrou
  consultatif par agence) : idempotente ; lignes en attente **rattachées**
  (jamais recopiées) ; mise en route `SETUP_<PACK>` ajoutée d'office sur la
  **première** facture de période (sauf `metadata.setupWaived`) ; crédits
  supérieurs au dû → facture à zéro + ligne CREDIT reportée. Refus pendant
  l'essai. Échéance : début de période + `graceDays` ; dépassement annuel :
  émission + `PLATFORM_INVOICE_DUE_DAYS` (7).
- **Tâche planifiée** : `runPlatformBillingStep` tourne **avant**
  `processBillingBoundary` — factures de dépassement des fenêtres mensuelles
  closes (annuel, rattrapage 35 jours, `metadata.overageCheckedThrough`),
  facture de la période suivante à l'échéance (émise, envoyée ; à zéro =
  PAYÉE d'office), puis ISSUED échues → OVERDUE. L'échéance renouvelle sur
  facture PAYÉE, sinon PAST_DUE ; le règlement (lot B,
  `settlePlatformInvoiceTx`) repasse ACTIVE.
- **Avoir** : lignes et totaux opposés ; facture annulée → CANCELED (sa période
  peut être refacturée manuellement) ; avoir PAID par `COMPENSATION`, ou
  `REFUND_DUE` si la facture était payée (remboursement hors ligne) — jamais
  payable ; prorata et avoirs repris remis en attente.
- **Émetteur** : `PLATFORM_ISSUER_*` (`config/env.ts`), figé dans la facture.
- **PDF** : `lib/subscription/platform-invoice-pdf.ts` (pdf-lib, texte passé
  par `sanitizeForPdf`), en français. **E-mail** : PDF joint, au nom de la
  plateforme, aux TENANT_ADMIN actifs (sinon e-mail de contact).
- **Tranché** (Baba, 25/09, D15) : une facture de dépassement (nature
  `OVERAGE`) impayée reste `OVERDUE` **sans aucun effet automatique** sur
  l'abonnement — comportement gardé tel quel, jamais `PAST_DUE` pour ce seul
  motif. Le super-admin peut en revanche mettre l'agence en **lecture seule
  manuelle** (§6 quinquies) ; `InvoicesTab.tsx` propose ce raccourci sur une
  facture `OVERDUE` de nature `OVERAGE`.
- **Tranché** (Baba, 25/09, D16) : quand plusieurs périodes sont impayées, un
  paiement n'avance l'abonnement que d'**une seule période** — comportement
  gardé tel quel. `applyPaymentToSubscriptionTx`
  (`services/platform-payment-service.ts`) n'appelle `addBillingPeriod`
  qu'une fois par paiement, quel que soit le nombre de périodes en retard ; un
  paiement supplémentaire (ou la tâche planifiée à la prochaine échéance)
  avance la période suivante.

### 6 sexies. Montée de palier de l'espace particulier (lot 4D, spec 026)

`POST /api/tenants/:tenantId/subscription/upgrade` (`TENANT_SETTINGS_EDIT`, exemptée de la lecture
seule par le préfixe `/subscription`) émet une facture `PLATFORM` du premier mois du pack cible
(`generateUpgradeInvoiceTx`, `platform-invoice-service.ts` : prix du catalogue, TVA 18 %, une seule ligne
PACK marquée `metadata.source = SUBSCRIPTION_UPGRADE` — `InvoiceLine.metadata`, aucune colonne ajoutée),
puis démarre le paiement par `startInvoiceCheckout` (reprise 15 min : `409 PAYMENT_IN_PROGRESS`). Elle ne
change NI la période NI les éléments de l'abonnement gratuit. Le changement n'a lieu qu'au règlement :
`settlePlatformInvoiceTx` appelle `applyUpgradeForInvoiceTx` (`services/subscription-upgrade/`) dans la même
transaction, sous le verrou de la facture puis celui de l'abonnement ; l'élément gratuit passe `ENDED`
(`endReason = UPGRADE`), l'élément payant démarre au prix du catalogue, l'abonnement reste `ACTIVE` en
cycle mensuel avec une période qui repart du paiement (premier mois déjà facturé : `billedThrough`), et les
droits (cache de 30 s) sont invalidés après validation. Rejeu, `FAILED`, `CANCELED`, expiré, `REVIEW` ou
montant divergent : aucun changement de pack. Hors périmètre : prélèvement récurrent, rétrogradation,
prorata, remboursement.

### 6 quinquies. Lecture seule manuelle (vague 3, lot C — Baba, 25/09, D15)

Indépendante de la lecture seule d'impayé (`resolveSubscriptionPhase`,
`readOnly`/`phase`, jamais posée par une facture de dépassement impayée, D15).
Posée et levée **uniquement** par le super-admin, jamais par un paiement ni
par la tâche planifiée.

- **Migration** `20260928130000_abonnements_lecture_seule_manuelle`,
  additive : `Subscription.manualReadOnlyAt` / `manualReadOnlyReason`.
- `lib/subscription/entitlements.ts` : `resolveSubscriptionPhase` renvoie
  `{ phase: 'READ_ONLY', readOnly: true, reason: 'MANUAL' }` dès que
  `manualReadOnlyAt` est posée et passée, **avant** toute autre règle de phase
  (essai, grâce, période échue) et sans jamais accorder de grâce.
  `TenantEntitlements` expose `manualReadOnlyAt` et `manualReadOnlyReason`
  (motif saisi, `null` si la lecture seule en vigueur n'est pas manuelle).
  Bloque les écritures via le même mécanisme que la lecture seule d'impayé
  (`assertSubscriptionWritable`, `SUBSCRIPTION_READ_ONLY`) ; portails,
  paiements et factures restent accessibles (`route-features.ts`, inchangé).
- `services/subscription-v2-service.ts` : `setSubscriptionManualReadOnly(
tenantId, reason, actorUserId)` (motif ≥ 3 caractères) et
  `clearSubscriptionManualReadOnly(tenantId, actorUserId)`, chacune auditée
  (`SUBSCRIPTION_MANUAL_READ_ONLY_SET` / `_CLEARED`) et invalidant le cache
  des droits.
- **Routes** super-admin : `POST` et `DELETE
/api/admin/tenants/:tenantId/subscription/manual-read-only` (permission
  `PLATFORM_SUBSCRIPTIONS_EDIT`).
- **Web** : `SubscriptionTab.tsx` — bouton « Passer en lecture seule » (motif
  obligatoire, confirmation) et badge « Lecture seule (manuelle) » avec le
  motif et un bouton « Lever la lecture seule » ; `InvoicesTab.tsx` — raccourci
  sur une facture `OVERDUE` de nature `OVERAGE` ; `TenantSubscriptionSettings.tsx`
  (agence) — motif affiché quand la lecture seule manuelle est active.

## 7. Décisions (Baba, 25/09)

D1 logement compté (définition §4) · D2 lot de copropriété principal · D3
réserve unique · D4 dépassement facturé par défaut, politique BLOCK /
BILL_OVERAGE / WARN_ONLY par agence · D5 prix du lot selon la grille · D6 remise
10 % sur la base du pack le moins cher, Intégré exclusif · D7 ajout immédiat au
prorata, retrait à l'échéance, montée immédiate avec avoir, descente à
l'échéance · D8 essai 30 j, grâce 7 j, lecture seule · D9 facturation
automatique, TVA 18 %, émetteur Alliance Consultants · D10 paiement
PaySecureHub d'ImmoTopia et constat manuel · D11 module retiré en lecture
seule · D12 catalogue en base, prix figé · D13 dérogation « Reprise » de 3 mois
· D14 copropriété active = ACTIVE, IN_DISPUTE ; chantier actif = PLANNED,
IN_PROGRESS, SUSPENDED · D15 dépassement impayé reste OVERDUE sans effet
automatique, lecture seule manuelle du super-admin en recours (§6 quinquies)
· D16 un paiement n'avance l'abonnement que d'une période, même si plusieurs
sont impayées.

## 8. Vagues

| Vague | Contenu                                                                                                                                                                                                                  | État                                                                                                                                     |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | Schéma, catalogue, bibliothèque pure, service, routes super-admin, provisioning par packs, reprise, `SUBSCRIPTION_ENFORCEMENT`                                                                                           | **livrée**                                                                                                                               |
| 2     | Gardes de modules sur les routes et le menu web ; registre des lots branché dans les services métier, quotas, extensions liées, tâche planifiée (relevés, alertes, fin d'essai, PAST_DUE) ; écrans super-admin et agence | **livrée** (PR #10)                                                                                                                      |
| 3     | Émission automatique des factures (dont le dépassement mensuel en annuel, §6 ter), paiement PaySecureHub et constat manuel, retour ACTIVE au paiement                                                                    | **livrée** (PR #10, correctif #11) ; lecture seule manuelle (§6 quinquies) comprise. Mode réel PaySecureHub non validé faute de clés BMI |

## 9. Contrats exposés

### Bibliothèque pure — `src/lib/subscription` (index.ts)

- `catalog` : `DEFAULT_CATALOG`, `PACK`, `EXTENSION`, `TRIAL_DAYS`,
  `ANNUAL_MONTHS`, `PLATFORM_TAX_RATE_PERCENT`, `PLATFORM_INVOICE_ISSUER`,
  `packsForModules(modules)`.
- `features` : `MODULE_FEATURES`, `featuresForModules(modules)`,
  `modulesForFeature(feature)`, `OPTION_PROVIDERS`, `isOptionFeature`,
  `withOptionFeatures(features, items)`. Fonctionnalités : CORE, CRM, SALES,
  RENTAL, PATRIMOINE, SYNDIC, CONSTRUCTION, l'option SYNDIC_LIVE (aucun
  module : extension `EXT_AG_EN_DIRECT` ou pack INTEGRE) et l'option CUSTOM_ROLES
  (requires CORE ; packs AGENCE, SYNDIC, PROMOTEUR, INTEGRE ; aucune extension).
- `entitlements` : `buildEntitlements(input)` → `TenantEntitlements`,
  `validateExclusivity`, `computeCapacityLimits`, `resolveModuleAccess`,
  `resolveSubscriptionPhase`, `evaluateQuota(capacity, increment, policy,
enforcement)` → ALLOW | WARN | BILL | BLOCK.
- `pricing` : `estimateMonthly`, `computeRecurringLines`, `computeOverageLines`,
  `computeSetupLines`, `planExtensionUnits`, `resolveUnitMonthlyPrice`,
  `prorateAmount`, `scaleLinesForCycle`, `addBillingPeriod`, `finalizeInvoice`.
- `guards` (lisent `SUBSCRIPTION_ENFORCEMENT`) :
  `assertModuleAccess(ent, moduleKey, { write })`,
  `assertSubscriptionWritable(ent)`, `checkQuota(ent, capacityKey, increment)`.
  `off` ne fait rien, `warn` journalise, `enforce` lève.
- `getSubscriptionEnforcement()` : `off | warn | enforce`, défaut `warn`.

```ts
interface TenantEntitlements {
  tenantId;
  subscriptionId;
  status: SubscriptionStatus | "NONE";
  phase: "NONE" | "TRIAL" | "ACTIVE" | "GRACE" | "READ_ONLY";
  readOnly: boolean;
  readOnlyReason;
  trialEndsAt;
  graceEndsAt;
  billingCycle;
  currentPeriodStart;
  currentPeriodEnd;
  packs: string[];
  modules: ModuleKey[]; // modules FULL
  moduleAccess: Record<ModuleKey, "FULL" | "READ_ONLY" | "NONE">;
  features: string[];
  capacities: Record<
    "LOTS" | "COPROPRIETES" | "CHANTIERS",
    { included; extensions; overrides; limit; used; remaining; overBy }
  >;
  quotaPolicy;
  enforcement;
  computedAt;
}
```

### Service — `src/services/subscription-v2-service.ts`

- `getEntitlements(tenantId, { fresh?, now?, db? })` : cache 30 s par agence ;
  `invalidateEntitlements(tenantId)` après toute écriture (fait par le service).
- `registerUsageProvider(capacityKey, (db, tenantId) => Promise<number>)` :
  point d'extension de `used` (défaut : LOTS = activations ouvertes, sinon
  comptage D14) ; `getUsage(tenantId)`.
- `addSubscriptionItem`, `removeSubscriptionItem`, `changePack`,
  `grantCapacityOverride`, `revokeCapacityOverride`,
  `updateSubscriptionSettings`, `clearModuleOverride`, `updateCatalogItem`,
  `listCatalog`, `getSubscriptionOverview`, `previewNextInvoice` (aucune
  émission), `planInitialItems`, `loadCatalogByCodes`.
- `syncTenantModulesTx(tx, tenantId)` : recalcule les TenantModule PACK, laisse
  les OVERRIDE valides, reprend les OVERRIDE expirés.
- `applyDueItemTransitionsTx(tx, tenantId, now)` : ENDED/SCHEDULED dus →
  statut à jour + modules resynchronisés. **À appeler par la vague 3** à chaque
  changement de période.

### Registre des lots — `src/services/lot-registry-service.ts` (vague 2)

- `activateLotTx(tx, tenantId, { kind, propertyId?, syndicateLotId?,
siteLotId? }, actorUserId)` : idempotent, renvoie `{ activationId, created }`.
- `deactivateLotTx(tx, tenantId, unitKey, reason)`,
  `transferProgramLotTx(tx, tenantId, siteLotId, propertyId, actor)`,
  `unitKeyFor(ref)`.
- `computeQualifyingUnits(db, tenantId)`, `reconcileLotActivations(tenantId, {
dryRun })` : contrôle de cohérence.
- **Au fil de l'eau (vague 2)** : `syncLotActivationsTx(tx, tenantId, scope,
{ actorUserId, reason })` recalcule les unités d'un périmètre (`propertyIds`,
  `syndicateIds`, `syndicateLotIds`, `siteIds`, `siteLotIds` ; lots,
  biens liés et immeuble parent dépliés par `resolveLotScope`) dans la
  transaction de l'opération : verrou `pg_advisory_xact_lock(hashtext(
'lot-registry:<tenantId>'))` (`lockTenantLotsTx`), puis `checkQuota` sur
  l'ajout **net** (une bascule `PL:` → `P:` ne consomme rien), fermetures,
  ouvertures. Le registre est **toujours** tenu ; seul le refus dépend de
  `SUBSCRIPTION_ENFORCEMENT` (`enforce` + BLOCK → 409 `QUOTA_EXCEEDED`,
  l'opération est annulée). `assertCapacityTx(tx, tenantId, 'COPROPRIETES' |
'CHANTIERS')` fait de même pour une copropriété ou un chantier qui devient
  actif.
- Points d'appel branchés : `createProperty`, `updateProperty` (statut,
  modes), `deleteProperty`, `updatePropertyStatus`, `setPropertyStatusTx`
  (vente) ; `createLease`, `updateLeaseStatus`, `deleteLease`, `renewLease`
  (bail terminé qui repart), `terminateLease` (fin effective) ;
  `createSyndicateWithDefaults` (capacité), `updateSyndicateByTenant`
  (statut), `archiveSyndicateByTenant`, `createSyndicateLot`,
  `updateSyndicateLotByTenant` (type, bien), `importLotsFromPropertiesBySyndicate`
  (une transaction par ligne ; en BLOCK les lignes au-delà de la place sont
  écartées avec la raison « Quota de lots atteint ») ; `createConstructionSite`
  (capacité), `createSiteLotTx`, `deleteSiteLotTx`, `closeSiteTx`,
  `reopenSiteTx` (capacité puis recomptage), `capitalizeSiteLotTx` (transfert).
  Inventaire vérifié par `__tests__/unit/lot-registry.call-sites.test.ts`.
- Non branchés (rattrapés par `reconcileLotActivations`) : création ou fin
  d'un mandat sur un bien CLIENT, révision de loyer, avenant.

### Erreurs — `middleware/error-middleware.ts`

| Classe                      | HTTP | `code`                   | `data`                                                         |
| --------------------------- | ---- | ------------------------ | -------------------------------------------------------------- |
| `ModuleNotIncludedError`    | 403  | `MODULE_NOT_INCLUDED`    | `{ moduleKey }`                                                |
| `ModuleReadOnlyError`       | 403  | `MODULE_READ_ONLY`       | `{ moduleKey }`                                                |
| `SubscriptionReadOnlyError` | 403  | `SUBSCRIPTION_READ_ONLY` | `{ reason }`                                                   |
| `OptionNotIncludedError`    | 403  | `OPTION_NOT_INCLUDED`    | `{ option: 'SYNDIC_LIVE', extensionCode: 'EXT_AG_EN_DIRECT' }` |
| `QuotaExceededError`        | 409  | `QUOTA_EXCEEDED`         | `{ capacityKey, limit, used, requested }`                      |

### Routes

Super-admin, `/api/admin` (permissions `PLATFORM_SUBSCRIPTIONS_VIEW` / `_EDIT`,
`PLATFORM_MODULES_EDIT`) : `GET /catalog`, `POST /catalog/quote`,
`PATCH /catalog/:code`, `GET /tenants/:id/entitlements`,
`GET /tenants/:id/subscription/overview`,
`POST /tenants/:id/subscription/items`,
`DELETE /tenants/:id/subscription/items/:itemId` (`{ immediate, reason,
quantity }`), `POST /tenants/:id/subscription/change-pack`,
`PATCH /tenants/:id/subscription/settings`,
`GET|POST /tenants/:id/subscription/overrides`,
`DELETE /tenants/:id/subscription/overrides/:overrideId`,
`GET /tenants/:id/subscription/invoice-preview`,
`POST /tenants/:id/subscription/lots/reconcile`,
`DELETE /tenants/:id/modules/:moduleKey/override`.

Agence : `GET /api/tenants/:tenantId/entitlements` (`requireTenantAccess`), à
lire par le menu web.

`POST /api/admin/tenants` accepte `items: [{ code, quantity? }]` ; sans `items`,
l'ancien format `modules`/`planKey` est converti en packs (AGENCY → AGENCE,
OPERATOR → INTEGRE) et garde `planKey` (PRO par défaut). La réponse ajoute
`subscription.items` et `subscription.trialEndsAt` ; `planKey` peut être nul.

## 10. Reprise (`npm run db:migrate:subscriptions-to-packs [-- --dry-run]`)

Idempotente. Résultat sur la base de développement le 25/09 :

| Agence                         | Modules avant | Packs                                                        | Lots comptés                                                | Dérogations                                                                                                                                     |
| ------------------------------ | ------------- | ------------------------------------------------------------ | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Agence Immobilière du Mali     | aucun         | AGENCE, **à revoir**                                         | 9 (9 logements)                                             | —                                                                                                                                               |
| Bamako Immobilier              | aucun         | AGENCE, **à revoir**                                         | 0                                                           | —                                                                                                                                               |
| Ivoire Résidences              | AGENCY        | AGENCE, puis **AGENCE + SYNDIC** (vague 2, décision de Baba) | 128 (72 logements, 56 lots de copropriété) ; 3 copropriétés | vague 1 : LOTS +30, COPROPRIETES +3 ; vague 2 : les deux révoquées, **COPROPRIETES +1** jusqu'au 25/12/2026 (capacité 200 lots, 2 copropriétés) |
| QA2 Agence jetable (suspendue) | aucun         | AGENCE, **à revoir**                                         | 0                                                           | —                                                                                                                                               |

Aucune agence n'avait d'abonnement : un essai de 30 jours a été créé pour
chacune.

## 11. Points à trancher

1. ~~Ivoire Résidences sans Syndic~~ : **tranché** (Baba, 25/09) — AGENCE +
   SYNDIC, dérogation copropriétés ramenée à +1, dérogation lots révoquée.
2. **75 FCFA au-delà du 300e lot** : appliqué quand l'agence ne détient que
   l'Agence (calque de `agencePrice`). Avec Agence + Syndic, tous les lots
   supplémentaires restent à 150 (c'est ce que donne l'exemple à 94 810).
3. **Dépassement** facturé au lot (grille du site), pas par bloc de 10. En
   annuel : **tranché** (Baba, 25/09), facturé chaque mois sur le pic du
   mois (§6 ter).
4. D1 exclut aussi les biens **SOLD** et **ARCHIVED** sans bail actif, en plus
   des brouillons.
5. ~~Extensions d'un pack retiré~~ : **tranché** (Baba, 25/09), retirées à
   la même échéance (§6, extensions liées).
6. Les messages d'erreur à valeur interpolée (codes d'offre) restent en
   français ; les messages fixes sont traduits en anglais et en arabe.
