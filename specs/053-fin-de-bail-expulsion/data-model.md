# Spec 053 — Modèle de données

Date : 2026-12-14
Statut : conception technique, prête pour le lot 0
Sources : [spec.md](spec.md) (H1 à H14, parties A à J), [research.md](research.md), code de
`main` à `3681340d`.

Ce document fixe **le schéma exact** que le lot 0 recopie dans
`packages/api/prisma/schema.prisma`, la migration unique qui l'accompagne et la reprise des
données. Les routes sont dans [contracts.md](contracts.md), le découpage dans [plan.md](plan.md).

## 1. Principes

1. **Une seule migration, additive** : `prisma/migrations/20261214090000_fin_de_bail_expulsion/`.
   Avant de créer le dossier, vérifier que le préfixe est libre :
   `ls packages/api/prisma/migrations | cut -c1-14 | sort | uniq -d` doit rester vide
   (DATA_MODELS.md, « Horodatages dupliqués »). Aucune colonne supprimée, aucun type de colonne
   changé, aucune contrainte existante retirée.
2. **Tout modèle nouveau porte `tenantId` (`@map("tenant_id")`)** et une relation obligatoire
   vers `Tenant` avec `onDelete: Cascade`, comme `LeaseEvent` et `LeaseInspection`. Le test de
   couverture le classe donc seul en « cloisonné » ; un `it` dédié le verrouille (§9).
3. **Convention de nommage des modèles nouveaux** : champs en camelCase avec `@map` snake_case,
   comme `LeaseEvent` (le bloc locatif de la vie du bail). Les champs **ajoutés** à un modèle
   ancien (`RentalLease`, `RentalDocument`, `RentalInstallment`) suivent la convention de ce
   modèle (snake_case).
4. **Identifiants d'utilisateur sans relation Prisma** (`createdByUserId String?`), comme
   `LeaseEvent.createdByUserId` : aucune relation inverse à ajouter sur `User`, aucun risque de
   `include: { user: true }`. Les noms affichés se lisent par un `select` explicite sur `User`.
5. **Montants** en `@db.Decimal(12, 2)`, créance d'un dossier en `@db.Decimal(14, 2)`. **Dates
   métier sans heure** (terme, date d'effet, échéance) en `@db.Date`, comparées en jours UTC
   comme le reste du module (`lib/lease-lifecycle`).
6. **`RentalLeaseStatus` ne reçoit aucune valeur.** La « situation » d'un bail est calculée par
   une fonction pure (`lib/lease-endings/situation.ts`, §8).
7. **PostgreSQL 16** (`docker-compose.yml`) : `ALTER TYPE … ADD VALUE` passe dans la transaction
   de migration, mais **une valeur ajoutée ne peut pas servir dans la même migration** (ni en
   `DEFAULT`, ni dans un `UPDATE`). Aucun défaut ni aucune reprise ci-dessous n'utilise une
   valeur ajoutée par `ADD VALUE` ; les énumérations **créées** (`CREATE TYPE`) peuvent, elles,
   servir de défaut.

## 2. Décisions tranchées

| Sujet                             | Décision                                                                                                                                                                                                                 | Pourquoi                                                                                                                                                                                                                                                                                                  |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Types des 18 modèles              | **Étendre `DocumentType`** de 20 valeurs (18 modèles, fiche de suivi, avenant de la correction 6)                                                                                                                        | `DocumentTemplate.doc_type`, `DocumentCounter.doc_type`, `resolveTemplate`, le remplacement par l'agence, le seed des modèles par défaut et l'écran « Modèles de documents » reposent tous sur cet enum. Un mécanisme générique (clé texte) changerait le type de deux colonnes : migration non additive. |
| Pièces déposées                   | **`RentalDocument` étendu** (`origin = UPLOADED`), pas de modèle à part                                                                                                                                                  | Une seule liste des documents du bail, un seul téléchargement contrôlé, un export du dossier qui lit une seule table. Le modèle porte déjà `file_path`, `file_hash`, `mime_type`, `created_by_user_id`.                                                                                                   |
| Type locatif d'un document 053    | `RentalDocumentType` **inchangé** : avenants en `LEASE_ADDENDUM`, le reste en `OTHER` ; le détail est dans `generated_doc_type` (généré) ou `category` (déposé)                                                          | Aucune valeur nouvelle à libeller dans les écrans existants qui filtrent par `type`.                                                                                                                                                                                                                      |
| Visibilité dans les portails      | Deux booléens `visible_to_tenant` / `visible_to_owner` sur `RentalDocument`, **défaut `true`**                                                                                                                           | Le défaut garde le comportement actuel des générateurs existants (bail, reçu, relevé). Le code 053 pose toujours les deux valeurs explicitement (table §6). Les portails filtrent sur ces booléens dès le lot 0 : sans ce filtre, toute pièce de procédure FINAL partirait au locataire.                  |
| Réglages d'agence                 | **Nouveau modèle `RentalLeaseEndingSettings`**, une ligne par agence, sur le modèle de `RentalDeclaredPaymentSettings` (`tenantId @unique`)                                                                              | Le module locatif a déjà ce motif ; une ligne absente vaut les défauts (aucune reprise).                                                                                                                                                                                                                  |
| Indemnité d'occupation (H9)       | **`RentalInstallment` réutilisé**, colonne `kind` (`RENT` ou `OCCUPANCY_INDEMNITY`) ; ligne `RentalInstallmentItem` en `charge_type = RENT`, libellé « Indemnité d'occupation »                                          | Paiements, affectations, relances, pénalités, prélèvements et relevés propriétaire fonctionnent sans changement. `charge_type = RENT` garde le calcul des honoraires et du reversement (question métier Q4 de plan.md).                                                                                   |
| Référentiel de procédure          | **Constante TypeScript versionnée** (`lib/lease-endings/procedure-reference.ts`), la version est stockée sur chaque dossier (`LegalCase.procedureVersion`) et chaque congé ; les étapes sont stockées par **code texte** | Une réforme = une version de plus dans le fichier, sans migration ; un dossier ouvert garde sa version. Un enum Prisma des étapes obligerait à migrer à chaque réforme.                                                                                                                                   |
| « Maintien dans les lieux » (H4)  | Nouvelle colonne `RentalLease.keys_returned_at`, reprise sur les baux déjà terminés                                                                                                                                      | Calcul simple et sûr : `status = ENDED` et `keys_returned_at IS NULL`. Sans la reprise, tous les baux terminés avant 053 apparaîtraient « en maintien dans les lieux ».                                                                                                                                   |
| Une seule sortie ouverte par bail | Index unique **partiel** écrit à la main dans la migration (`WHERE status = 'OPEN'`)                                                                                                                                     | Même motif que l'index partiel de `DocumentTemplate` (migration `20260922100000`). Prisma ne sait pas le déclarer.                                                                                                                                                                                        |
| Gestionnaire d'un bail            | Pas de champ nouveau : `LeaseManagementTerms.agentUserId`                                                                                                                                                                | Le module « Gestionnaires et commissions » le porte déjà.                                                                                                                                                                                                                                                 |
| Signature électronique            | Une valeur `RENTAL_DOCUMENT` ajoutée à `SignatureDocumentKind`                                                                                                                                                           | Avenant de renouvellement (partie C) et documents de sortie (J5) passent par le noyau de la spec 044 au lieu d'un parcours à part.                                                                                                                                                                        |

## 3. Énumérations

### 3.1 Énumérations créées (`CREATE TYPE`)

```prisma
// =============================================================
// GESTION LOCATIVE — Spec 053, fin de bail, congés, sortie, contentieux
// =============================================================

/// Type de bail (spec 053, partie A). Choisit les délais par défaut, les textes
/// cités et le référentiel de procédure.
enum RentalLeaseType {
  HABITATION
  PROFESSIONAL
  OTHER
}

/// Reconduction du bail. `null` sur le bail = « À préciser » (H2).
enum LeaseRenewalMode {
  TACIT
  EXPRESS_AGREEMENT
  NON_RENEWABLE
}

/// Instruction du propriétaire sur l'échéance (modèle n° 2, portail H14).
enum LeaseOwnerInstruction {
  RENEW
  REPOSSESS
  AGENCY_DECIDES
}

/// Nature d'un congé (partie D).
enum LeaseNoticeKind {
  LANDLORD_NOTICE
  TENANT_NOTICE
  RENEWAL_REQUEST
  RENEWAL_RESPONSE
  TERMINATION_REQUEST
}

/// Motif d'un congé ; la liste permise dépend du type de bail
/// (`lib/lease-endings/lease-term-reference.ts`).
enum LeaseNoticeReason {
  REPOSSESSION_FOR_OCCUPATION
  TENANT_BREACH
  SERIOUS_LEGITIMATE_REASON
  SALE
  REFUSAL_WITH_EVICTION_INDEMNITY
  DEMOLITION_RECONSTRUCTION
  TENANT_DEPARTURE
  RENEWAL_ACCEPTED
  RENEWAL_ACCEPTED_NEW_TERMS
  RENEWAL_REFUSED
  UNPAID_RENT
  OTHER
}

enum LeaseNoticeDelivery {
  BAILIFF
  HAND_DELIVERY_RECEIPT
  REGISTERED_LETTER
  ACCEPTED_EMAIL
  PORTAL
}

enum LeaseNoticeStatus {
  DRAFT
  NOTIFIED
  CONTESTED
  WITHDRAWN
  EFFECTIVE
}

/// Qui a saisi le congé : l'agence, ou le locataire et le propriétaire depuis leur portail.
enum LeaseNoticeOrigin {
  AGENCY
  TENANT_PORTAL
  OWNER_PORTAL
}

enum LeaseExitReason {
  LANDLORD_NOTICE
  TENANT_NOTICE
  TERMINATION
  TERM_REACHED
  EVICTION
  ABANDONMENT
  MUTUAL_AGREEMENT
}

enum LeaseExitStatus {
  OPEN
  COMPLETED
  CANCELED
}

/// Les neuf étapes du dossier de sortie (partie E), dans l'ordre.
enum LeaseExitStepCode {
  ANNOUNCEMENT
  PRE_VISIT
  RELETTING
  EXIT_INSPECTION
  KEYS_HANDOVER
  FINAL_STATEMENT
  DEPOSIT_REFUND
  END_CERTIFICATE
  CLOSING
}

/// État d'une étape de sortie ou de contentieux.
enum LeaseCaseStepStatus {
  TODO
  IN_PROGRESS
  DONE
  NOT_APPLICABLE
}

enum LegalCaseReason {
  UNPAID_RENT
  HOLDING_OVER
  OTHER_BREACH
  ABANDONMENT
}

/// Trame de procédure suivie : habitation, professionnel (art. 133 AUDCG) ou abandon des lieux.
enum LegalCaseTrack {
  HABITATION
  PROFESSIONAL
  ABANDONMENT
}

enum LegalCaseStatus {
  OPEN
  CLOSED
}

enum LegalCasePhase {
  AMICABLE
  PRELIMINARY
  JUDICIAL
  ENFORCEMENT
  CLOSING
}

enum LegalCaseOutcome {
  SETTLED
  PLAN_HONORED
  VOLUNTARY_DEPARTURE
  EVICTION_EXECUTED
  CLAIM_REJECTED
  ABANDONED
  IRRECOVERABLE
}

/// Accord du propriétaire au passage judiciaire (H7).
enum LegalOwnerConsentStatus {
  NOT_REQUIRED
  PENDING
  GRANTED
  REFUSED
}

enum LegalConsentChannel {
  AGENCY
  OWNER_PORTAL
}

enum LegalHearingResult {
  PENDING
  POSTPONED
  DECIDED
  STRUCK_OFF
}

enum LegalCaseCostNature {
  BAILIFF_FEES
  LAWYER_FEES
  COURT_FEES
  STORAGE_FEES
  OTHER
}

/// Qui a avancé un frais (H8).
enum LegalCaseCostPayer {
  AGENCY
  OWNER
}

enum LegalPartnerKind {
  BAILIFF
  LAWYER
  OTHER
}

enum RentalPaymentPlanStatus {
  ACTIVE
  COMPLETED
  BROKEN
  CANCELED
}

enum RentalPaymentPlanLineStatus {
  PENDING
  PAID
  PARTIAL
  LATE
}

/// Origine d'un document du bail : généré par l'application, ou déposé (pièce reçue).
enum RentalDocumentOrigin {
  GENERATED
  UPLOADED
}

/// Catégorie d'une pièce déposée (partie H).
enum RentalAttachmentCategory {
  SERVED_ACT
  COURT_DECISION
  ACKNOWLEDGMENT_OF_RECEIPT
  PROOF_OF_DELIVERY
  INCOMING_LETTER
  PHOTO
  OWNER_CONSENT
  COST_RECEIPT
  SIGNED_COPY
  OTHER
}

/// Nature d'une échéance : loyer, ou indemnité d'occupation après la fin du bail (H9).
enum RentalInstallmentKind {
  RENT
  OCCUPANCY_INDEMNITY
}
```

### 3.2 Valeurs ajoutées à des énumérations existantes (`ALTER TYPE … ADD VALUE`)

```prisma
enum DocumentType {
  LEASE_HABITATION
  LEASE_COMMERCIAL
  RENT_RECEIPT
  RENT_STATEMENT
  // Spec 053 — partie G (n° du tableau entre parenthèses)
  LEASE_END_NOTICE                // (1) Avis d'échéance du bail
  OWNER_END_INSTRUCTION_REQUEST   // (2) Information du propriétaire, demande d'instruction
  RENEWAL_PROPOSAL                // (3) Proposition de renouvellement
  RENEWAL_ADDENDUM                // (4) Avenant de renouvellement
  LANDLORD_REPOSSESSION_NOTICE    // (5) Congé du bailleur pour reprise
  NON_RENEWAL_NOTICE              // (6) Notification de non-renouvellement motivée
  TENANT_NOTICE_ACKNOWLEDGMENT    // (7) Accusé de réception du préavis
  RENEWAL_REQUEST_RESPONSE        // (8) Réponse à la demande de renouvellement
  EXIT_INSPECTION_CONVOCATION     // (9) Convocation à l'état des lieux de sortie
  KEYS_HANDOVER_REPORT            // (10) Procès-verbal de remise des clés
  EXIT_FINAL_STATEMENT            // (11) Décompte de sortie
  DEPOSIT_REFUND_LETTER           // (12) Lettre de restitution du dépôt
  LEASE_END_CERTIFICATE           // (13) Attestation de fin de bail
  PAYMENT_FORMAL_NOTICE           // (14) Mise en demeure de payer
  TERMINATION_REQUEST_LETTER      // (15) Lettre de demande de résiliation
  PAYMENT_PLAN_AGREEMENT          // (16) Protocole d'accord et échéancier
  VACATE_COMMITMENT               // (17) Engagement de libérer les lieux
  LEGAL_TRANSMITTAL_SLIP          // (18) Bordereau de transmission
  LEGAL_CASE_FOLLOWUP_SHEET       // Fiche de suivi du dossier pour le propriétaire
  LEASE_AMENDMENT                 // Correction 6 : avenant enregistré
}

enum SignatureDocumentKind {
  // … valeurs existantes inchangées
  /// Spec 053 : un RentalDocument généré (avenant de renouvellement, documents de sortie, protocole).
  RENTAL_DOCUMENT
}
```

`RentalLeaseStatus`, `RentalDocumentType`, `RentalChargeType` et `LeaseEventType` **ne changent
pas**. La reconduction tacite est un `LeaseEvent` de type `RENEWAL` avec
`details.mode = 'TACIT'` (le renouvellement exprès porte `details.mode = 'EXPRESS'`) : le nombre
de reconductions, la règle de renouvellement d'un bail terminé (correction 3) et la lecture de
l'historique restent uniformes.

## 4. Champs ajoutés aux modèles existants

### 4.1 `RentalLease`

```prisma
model RentalLease {
  // … champs existants inchangés …

  // --- Spec 053, partie A : durée et fin du bail ---------------------------
  /// Déduit du bien à la migration (même règle que `resolveLeaseDocumentType`).
  lease_type                    RentalLeaseType        @default(HABITATION) @map("lease_type")
  /// Durée en mois ; null = durée indéterminée (pas de `end_date`).
  duration_months               Int?                   @map("duration_months")
  /// null = « À préciser » (H2). Jamais deviné à la migration.
  renewal_mode                  LeaseRenewalMode?      @map("renewal_mode")
  /// Durée de chaque reconduction ; null = la durée initiale.
  renewal_term_months           Int?                   @map("renewal_term_months")
  /// Préavis en mois ; null = valeur par défaut des réglages d'agence pour ce type de bail.
  landlord_notice_months        Int?                   @map("landlord_notice_months")
  tenant_notice_months          Int?                   @map("tenant_notice_months")
  /// Professionnel : clause résolutoire de plein droit (oriente la voie de procédure).
  termination_clause            Boolean                @default(false) @map("termination_clause")
  /// Professionnel : début d'exploitation (droit au renouvellement après 2 ans).
  operation_start_date          DateTime?              @map("operation_start_date") @db.Date
  /// Instruction du propriétaire pour le terme `owner_instruction_end_date` (portail ou agence).
  owner_instruction             LeaseOwnerInstruction? @map("owner_instruction")
  owner_instruction_end_date    DateTime?              @map("owner_instruction_end_date") @db.Date
  owner_instruction_at          DateTime?              @map("owner_instruction_at")
  owner_instruction_note        String?                @map("owner_instruction_note") @db.VarChar(1000)
  /// Reconduction tacite non appliquée par la tâche quotidienne (H1, H3) :
  /// 'OVERLAP' (autre bail du bien), 'AUTO_RENEWAL_DISABLED' (réglage d'agence),
  /// 'PENDING_NOTICE' (congé ou préavis en cours). Remis à null à la reconduction.
  auto_renewal_blocked_reason   String?                @map("auto_renewal_blocked_reason") @db.VarChar(40)
  auto_renewal_blocked_at       DateTime?              @map("auto_renewal_blocked_at")
  /// Remise des clés constatée (H4). Le bien ne redevient « Disponible » qu'à cette date.
  keys_returned_at              DateTime?              @map("keys_returned_at")
  /// Remise en location : date de disponibilité annoncée, posée dès le préavis (J3) ou à
  /// l'étape 3 de la sortie ; le bien passe alors `availability = SOON_AVAILABLE`.
  relisting_available_from      DateTime?              @map("relisting_available_from") @db.Date
  /// Indemnité d'occupation (H9), activée par le gestionnaire sur un bail terminé.
  occupancy_indemnity_enabled_at DateTime?             @map("occupancy_indemnity_enabled_at")
  occupancy_indemnity_amount    Decimal?               @map("occupancy_indemnity_amount") @db.Decimal(12, 2)
  occupancy_indemnity_enabled_by String?               @map("occupancy_indemnity_enabled_by")
  occupancy_indemnity_stopped_at DateTime?             @map("occupancy_indemnity_stopped_at") @db.Date

  // --- Spec 053, partie H : clôture, archivage, conservation ---------------
  closed_at                     DateTime?              @map("closed_at")
  closed_by_user_id             String?                @map("closed_by_user_id")
  close_note                    String?                @map("close_note") @db.VarChar(1000)
  archived_at                   DateTime?              @map("archived_at")
  archived_by_user_id           String?                @map("archived_by_user_id")
  /// Fin de conservation (H10) = clôture + `retention_years` des réglages, figée à la clôture.
  retention_until               DateTime?              @map("retention_until") @db.Date
  reopened_at                   DateTime?              @map("reopened_at")
  reopened_by_user_id           String?                @map("reopened_by_user_id")
  reopen_reason                 String?                @map("reopen_reason") @db.VarChar(1000)

  // --- relations inverses ajoutées ------------------------------------------
  notices                       LeaseNotice[]
  exits                         LeaseExit[]
  legalCases                    LegalCase[]
  paymentPlans                  RentalPaymentPlan[]

  // --- index ajoutés --------------------------------------------------------
  @@index([tenant_id, status, end_date])
  @@index([tenant_id, archived_at])
  @@index([tenant_id, renewal_mode])
}
```

### 4.2 `RentalDocument`

```prisma
model RentalDocument {
  // … champs existants inchangés …

  /// GENERATED pour tout ce qui existe déjà et tout ce que l'application produit.
  origin              RentalDocumentOrigin      @default(GENERATED)
  /// Modèle de la partie G qui a produit ce document (null pour un document antérieur à 053 ou déposé).
  generated_doc_type  DocumentType?             @map("generated_doc_type")
  /// Pièce déposée seulement.
  category            RentalAttachmentCategory?
  /// Date portée par la pièce (date de l'acte, de la décision…), distincte du dépôt.
  document_date       DateTime?                 @map("document_date") @db.Date
  original_filename   String?                   @map("original_filename") @db.VarChar(255)
  size_bytes          Int?                      @map("size_bytes")
  /// Visibilité dans les portails. Défaut true = comportement antérieur à 053.
  visible_to_tenant   Boolean                   @default(true) @map("visible_to_tenant")
  visible_to_owner    Boolean                   @default(true) @map("visible_to_owner")
  /// Rattachements 053 (tous facultatifs, tous dans la même agence que le document).
  notice_id           String?                   @map("notice_id") @db.Uuid
  exit_id             String?                   @map("exit_id") @db.Uuid
  exit_step_id        String?                   @map("exit_step_id") @db.Uuid
  legal_case_id       String?                   @map("legal_case_id") @db.Uuid
  legal_case_step_id  String?                   @map("legal_case_step_id") @db.Uuid
  payment_plan_id     String?                   @map("payment_plan_id") @db.Uuid

  notice          LeaseNotice?       @relation(fields: [notice_id], references: [id], onDelete: SetNull)
  exit            LeaseExit?         @relation(fields: [exit_id], references: [id], onDelete: SetNull)
  exitStep        LeaseExitStep?     @relation(fields: [exit_step_id], references: [id], onDelete: SetNull)
  legalCase       LegalCase?         @relation(fields: [legal_case_id], references: [id], onDelete: SetNull)
  legalCaseStep   LegalCaseStep?     @relation(fields: [legal_case_step_id], references: [id], onDelete: SetNull)
  paymentPlan     RentalPaymentPlan? @relation(fields: [payment_plan_id], references: [id], onDelete: SetNull)

  @@index([lease_id, origin])
  @@index([notice_id])
  @@index([exit_id])
  @@index([legal_case_id])
  @@index([tenant_id, generated_doc_type])
}
```

Règles d'usage :

- une pièce déposée a `origin = UPLOADED`, `type = OTHER`, `status = FINAL`,
  `document_number = null` (l'index unique `(tenant_id, document_number)` tolère plusieurs
  `null`), `file_hash` = SHA-256 du contenu, `mime_type` = type **détecté**
  (`assertUploadMatchesDeclaredType`), `visible_to_tenant = false`, `visible_to_owner = false`
  sauf choix explicite au dépôt ;
- **toute** pièce rattachée à un dossier contentieux (`legal_case_id` non nul) n'est lisible
  qu'avec `RENTAL_LITIGATION_VIEW`, y compris par la liste générique
  `GET /rental/documents` (filtre ajouté au lot 0, `rental-document-service.ts`) ;
- `regenerateDocument` refuse `origin = UPLOADED` (409).

### 4.3 `RentalInstallment`

```prisma
model RentalInstallment {
  // … champs existants inchangés …

  /// RENT pour toute échéance existante ; OCCUPANCY_INDEMNITY après la fin du bail (H9).
  kind  RentalInstallmentKind  @default(RENT)

  @@index([lease_id, kind])
}
```

Une échéance d'indemnité porte une seule ligne `RentalInstallmentItem` :
`charge_type = RENT`, `label = 'Indemnité d'occupation'` (traduit au rendu),
`metadata = { "kind": "OCCUPANCY_INDEMNITY", "periodFrom": "AAAA-MM-JJ", "periodTo": "AAAA-MM-JJ" }`.

**Contrainte `(lease_id, period_year, period_month)`.** La résiliation annule les échéances non
réglées après la fin, mais les lignes `CANCELED` restent. Règle retenue (lot 3,
`lib/lease-endings/occupancy-indemnity.ts`) :

- l'indemnité court du lendemain de `end_date` jusqu'à `keys_returned_at` (ou
  `occupancy_indemnity_stopped_at`) ;
- le reste du mois de fin est ajouté comme **ligne supplémentaire** de l'échéance au prorata de
  ce mois (qui reste `kind = RENT`) ;
- pour un mois suivant, si une échéance `CANCELED` existe avec `amount_paid = 0`, elle est
  **réactivée** (`kind = OCCUPANCY_INDEMNITY`, montants et lignes remplacés, statut recalculé) et
  l'ancien état est écrit au journal d'audit ; sinon une échéance est créée. Une échéance non
  annulée sur ce mois (cas impossible après une résiliation) fait sauter le mois avec un
  avertissement de journal.

## 5. Modèles nouveaux

### 5.1 Réglages d'agence

```prisma
/// Réglages de fin de bail d'une agence (spec 053). Une ligne par agence ;
/// absente = les valeurs par défaut ci-dessous.
model RentalLeaseEndingSettings {
  id                              String   @id @default(uuid()) @db.Uuid
  tenantId                        String   @unique @map("tenant_id")
  /// H1 : reconduction tacite appliquée par la tâche quotidienne.
  autoTacitRenewal                Boolean  @default(true) @map("auto_tacit_renewal")
  /// H13 : paliers d'alerte, en jours avant le terme (0 = le jour même).
  alertDaysBefore                 Int[]    @default([120, 90, 60, 30, 7, 0]) @map("alert_days_before")
  /// H13 : alerte hebdomadaire tant que le bail est échu.
  weeklyOverdueAlert              Boolean  @default(true) @map("weekly_overdue_alert")
  /// H13 : alerte propre avant la date limite de congé.
  noticeDeadlineAlertDays         Int      @default(15) @map("notice_deadline_alert_days")
  /// H12 : destinataires externes.
  alertTenant                     Boolean  @default(true) @map("alert_tenant")
  alertOwner                      Boolean  @default(true) @map("alert_owner")
  /// H12 : récapitulatif hebdomadaire par e-mail aux gestionnaires (1 = lundi, ISO 8601).
  weeklyDigestEnabled             Boolean  @default(true) @map("weekly_digest_enabled")
  weeklyDigestWeekday             Int      @default(1) @map("weekly_digest_weekday")
  /// H10 : durée de conservation après clôture.
  retentionYears                  Int      @default(10) @map("retention_years")
  /// Mise en demeure de payer, bail d'habitation (spec F : 8 jours par défaut).
  formalNoticeDays                Int      @default(8) @map("formal_notice_days")
  /// Alerte avant la date limite de restitution du dépôt (critère 7).
  depositRefundAlertDays          Int      @default(7) @map("deposit_refund_alert_days")
  /// Délais par défaut par type de bail, en mois (H5 : sous le minimum légal = avertissement).
  habitationLandlordNoticeMonths  Int      @default(3) @map("habitation_landlord_notice_months")
  habitationTenantNoticeMonths    Int      @default(3) @map("habitation_tenant_notice_months")
  professionalLandlordNoticeMonths Int     @default(6) @map("professional_landlord_notice_months")
  professionalTenantNoticeMonths  Int      @default(6) @map("professional_tenant_notice_months")
  otherLandlordNoticeMonths       Int      @default(3) @map("other_landlord_notice_months")
  otherTenantNoticeMonths         Int      @default(3) @map("other_tenant_notice_months")
  updatedByUserId                 String?  @map("updated_by_user_id")
  createdAt                       DateTime @default(now()) @map("created_at")
  updatedAt                       DateTime @updatedAt @map("updated_at")

  tenant Tenant @relation(fields: [tenantId], references: [id], onDelete: Cascade)

  @@map("rental_lease_ending_settings")
}
```

### 5.2 Congés et préavis

```prisma
/// Congé, préavis, demande ou réponse de renouvellement, lettre de demande de
/// résiliation (spec 053, partie D). Devenu EFFECTIVE, il a déclenché la
/// résiliation existante (`terminationEventId`) et ouvert la sortie (`exitId`).
model LeaseNotice {
  id                      String               @id @default(uuid()) @db.Uuid
  tenantId                String               @map("tenant_id")
  leaseId                 String               @map("lease_id") @db.Uuid
  kind                    LeaseNoticeKind
  reason                  LeaseNoticeReason?
  reasonDetails           String?              @map("reason_details") @db.Text
  /// Reprise pour occupation : bénéficiaire et lien avec le bailleur.
  beneficiaryName         String?              @map("beneficiary_name") @db.VarChar(200)
  beneficiaryRelationship String?              @map("beneficiary_relationship") @db.VarChar(120)
  deliveryMethod          LeaseNoticeDelivery? @map("delivery_method")
  sentAt                  DateTime?            @map("sent_at") @db.Date
  receivedAt              DateTime?            @map("received_at") @db.Date
  requestedEffectiveDate  DateTime             @map("requested_effective_date") @db.Date
  /// Calculé à la notification : la date d'effet retenue (null si le congé est tardif
  /// et que le bail sera reconduit).
  effectiveDate           DateTime?            @map("effective_date") @db.Date
  /// Congé hors délai : accepté, signalé « tardif : le bail sera reconduit ».
  isLate                  Boolean              @default(false) @map("is_late")
  /// Fin du délai de contestation (30 jours en habitation, date d'effet en professionnel).
  contestationDeadline    DateTime?            @map("contestation_deadline") @db.Date
  /// Reprise pour occupation : occupation à prouver avant cette date (3 mois).
  occupyByDate            DateTime?            @map("occupy_by_date") @db.Date
  /// Réponse de renouvellement avec conditions nouvelles.
  proposedRent            Decimal?             @map("proposed_rent") @db.Decimal(12, 2)
  proposedTermMonths      Int?                 @map("proposed_term_months")
  /// Une réponse pointe la demande à laquelle elle répond.
  respondsToNoticeId      String?              @map("responds_to_notice_id") @db.Uuid
  status                  LeaseNoticeStatus    @default(DRAFT)
  notifiedAt              DateTime?            @map("notified_at")
  contestedAt             DateTime?            @map("contested_at")
  contestNote             String?              @map("contest_note") @db.Text
  withdrawnAt             DateTime?            @map("withdrawn_at")
  withdrawnReason         String?              @map("withdrawn_reason") @db.VarChar(1000)
  effectiveAt             DateTime?            @map("effective_at")
  terminationEventId      String?              @map("termination_event_id") @db.Uuid
  exitId                  String?              @map("exit_id") @db.Uuid
  /// Avertissements calculés : `[{ code, legalRef, params }]` (H5, art. 439…).
  warnings                Json                 @default("[]")
  /// Version du référentiel de délais utilisée pour les contrôles.
  referenceVersion        String               @map("reference_version") @db.VarChar(40)
  origin                  LeaseNoticeOrigin    @default(AGENCY)
  createdByUserId         String?              @map("created_by_user_id")
  updatedByUserId         String?              @map("updated_by_user_id")
  createdAt               DateTime             @default(now()) @map("created_at")
  updatedAt               DateTime             @updatedAt @map("updated_at")

  tenant      Tenant           @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  lease       RentalLease      @relation(fields: [leaseId], references: [id], onDelete: Cascade)
  respondsTo  LeaseNotice?     @relation("LeaseNoticeResponse", fields: [respondsToNoticeId], references: [id], onDelete: SetNull)
  responses   LeaseNotice[]    @relation("LeaseNoticeResponse")
  exit        LeaseExit?       @relation("LeaseExitFromNotice", fields: [exitId], references: [id], onDelete: SetNull)
  documents   RentalDocument[]

  @@index([tenantId, status])
  @@index([tenantId, kind, createdAt])
  @@index([leaseId, status])
  @@map("lease_notices")
}
```

### 5.3 Dossier de sortie

```prisma
/// Dossier de sortie d'un bail (spec 053, partie E). Un seul OPEN par bail
/// (index unique partiel `lease_exits_one_open_per_lease`, écrit à la main).
model LeaseExit {
  id                    String          @id @default(uuid()) @db.Uuid
  tenantId              String          @map("tenant_id")
  leaseId               String          @map("lease_id") @db.Uuid
  reason                LeaseExitReason
  status                LeaseExitStatus @default(OPEN)
  legalCaseId           String?         @map("legal_case_id") @db.Uuid
  plannedDepartureDate  DateTime?       @map("planned_departure_date") @db.Date
  /// Étape 3 : la date de disponibilité vit sur `RentalLease.relisting_available_from`
  /// (une seule source, partagée avec la remise en location anticipée J3).
  /// Étape 5 : remise des clés.
  keysReturnedAt        DateTime?       @map("keys_returned_at")
  keysCount             Int?            @map("keys_count")
  /// `{ electricity?, water?, gas? }` en texte, comme `LeaseInspection.meters`.
  meters                Json?
  tenantNewAddress      String?         @map("tenant_new_address") @db.VarChar(1000)
  keysReceivedByUserId  String?         @map("keys_received_by_user_id")
  /// keysReturnedAt + 1 mois (CCH) : date limite de restitution du dépôt (critère 7).
  depositRefundDeadline DateTime?       @map("deposit_refund_deadline") @db.Date
  /// Étape 6 : décompte arrêté (copie figée de `getFinalSettlement`, voir contracts.md §5).
  finalStatement        Json?           @map("final_statement")
  finalBalance          Decimal?        @map("final_balance") @db.Decimal(12, 2)
  finalStatementLockedAt DateTime?      @map("final_statement_locked_at")
  finalStatementLockedBy String?        @map("final_statement_locked_by")
  openedAt              DateTime        @default(now()) @map("opened_at")
  openedByUserId        String?         @map("opened_by_user_id")
  completedAt           DateTime?       @map("completed_at")
  completedByUserId     String?         @map("completed_by_user_id")
  canceledAt            DateTime?       @map("canceled_at")
  cancelReason          String?         @map("cancel_reason") @db.VarChar(1000)
  createdAt             DateTime        @default(now()) @map("created_at")
  updatedAt             DateTime        @updatedAt @map("updated_at")

  tenant     Tenant           @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  lease      RentalLease      @relation(fields: [leaseId], references: [id], onDelete: Cascade)
  legalCase  LegalCase?       @relation("LeaseExitLegalCase", fields: [legalCaseId], references: [id], onDelete: SetNull)
  steps      LeaseExitStep[]
  notices    LeaseNotice[]    @relation("LeaseExitFromNotice")
  documents  RentalDocument[]

  @@index([tenantId, status])
  @@index([leaseId])
  @@index([tenantId, depositRefundDeadline])
  @@map("lease_exits")
}

/// Étape d'un dossier de sortie : état, date, auteur, note, données propres et pièces.
model LeaseExitStep {
  id           String              @id @default(uuid()) @db.Uuid
  tenantId     String              @map("tenant_id")
  exitId       String              @map("exit_id") @db.Uuid
  code         LeaseExitStepCode
  position     Int
  status       LeaseCaseStepStatus @default(TODO)
  doneAt       DateTime?           @map("done_at")
  doneByUserId String?             @map("done_by_user_id")
  note         String?             @db.Text
  /// Données propres à l'étape (ex. PRE_VISIT : `{ repairs: [{ label, done }] }`).
  data         Json?
  createdAt    DateTime            @default(now()) @map("created_at")
  updatedAt    DateTime            @updatedAt @map("updated_at")

  tenant    Tenant           @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  exit      LeaseExit        @relation(fields: [exitId], references: [id], onDelete: Cascade)
  documents RentalDocument[]

  @@unique([exitId, code])
  @@index([tenantId])
  @@map("lease_exit_steps")
}
```

### 5.4 Contentieux

```prisma
/// Dossier contentieux (spec 053, partie F). `procedureVersion` fige la version du
/// référentiel ; les étapes sont des codes texte de cette version.
model LegalCase {
  id                       String                  @id @default(uuid()) @db.Uuid
  tenantId                 String                  @map("tenant_id")
  leaseId                  String                  @map("lease_id") @db.Uuid
  /// CTX-AAAA-NNNN, unique par agence.
  reference                String                  @db.VarChar(30)
  reason                   LegalCaseReason
  track                    LegalCaseTrack
  procedureVersion         String                  @map("procedure_version") @db.VarChar(40)
  status                   LegalCaseStatus         @default(OPEN)
  phase                    LegalCasePhase          @default(AMICABLE)
  currentStepCode          String?                 @map("current_step_code") @db.VarChar(60)
  /// Prochaine date utile (échéance d'étape, audience, délai) : tri de la liste, rappels.
  nextDeadline             DateTime?               @map("next_deadline") @db.Date
  outcome                  LegalCaseOutcome?
  /// Échéance impayée d'origine, quand le dossier s'ouvre depuis une échéance.
  sourceInstallmentId      String?                 @map("source_installment_id") @db.Uuid
  /// Créance arrêtée à l'ouverture ; la créance courante est recalculée à la lecture.
  claimAtOpening           Decimal                 @default(0) @map("claim_at_opening") @db.Decimal(14, 2)
  /// `{ rent, charges, penalties, occupancyIndemnities, costs }` à l'ouverture, en chaînes décimales.
  claimBreakdownAtOpening  Json                    @map("claim_breakdown_at_opening")
  bailiffPartnerId         String?                 @map("bailiff_partner_id") @db.Uuid
  lawyerPartnerId          String?                 @map("lawyer_partner_id") @db.Uuid
  /// H7 : bien sous mandat (bail avec `owner_client_id`) → accord requis avant la phase judiciaire.
  ownerConsentStatus       LegalOwnerConsentStatus @default(NOT_REQUIRED) @map("owner_consent_status")
  ownerConsentAt           DateTime?               @map("owner_consent_at")
  ownerConsentVia          LegalConsentChannel?    @map("owner_consent_via")
  ownerConsentDocumentId   String?                 @map("owner_consent_document_id") @db.Uuid
  ownerConsentNote         String?                 @map("owner_consent_note") @db.VarChar(1000)
  provisionRequestedAmount Decimal?                @map("provision_requested_amount") @db.Decimal(12, 2)
  provisionRequestedAt     DateTime?               @map("provision_requested_at") @db.Date
  provisionReceivedAmount  Decimal?                @map("provision_received_amount") @db.Decimal(12, 2)
  provisionReceivedAt      DateTime?               @map("provision_received_at") @db.Date
  court                    String?                 @db.VarChar(200)
  docketNumber             String?                 @map("docket_number") @db.VarChar(80)
  openedAt                 DateTime                @default(now()) @map("opened_at")
  openedByUserId           String?                 @map("opened_by_user_id")
  closedAt                 DateTime?               @map("closed_at")
  closedByUserId           String?                 @map("closed_by_user_id")
  closingNote              String?                 @map("closing_note") @db.Text
  createdAt                DateTime                @default(now()) @map("created_at")
  updatedAt                DateTime                @updatedAt @map("updated_at")

  tenant    Tenant              @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  lease     RentalLease         @relation(fields: [leaseId], references: [id], onDelete: Cascade)
  bailiff   LegalPartner?       @relation("LegalCaseBailiff", fields: [bailiffPartnerId], references: [id], onDelete: SetNull)
  lawyer    LegalPartner?       @relation("LegalCaseLawyer", fields: [lawyerPartnerId], references: [id], onDelete: SetNull)
  steps     LegalCaseStep[]
  hearings  LegalCaseHearing[]
  costs     LegalCaseCost[]
  journal   LegalCaseJournalEntry[]
  plans     RentalPaymentPlan[]
  exits     LeaseExit[]         @relation("LeaseExitLegalCase")
  documents RentalDocument[]

  @@unique([tenantId, reference])
  @@index([tenantId, status, phase])
  @@index([tenantId, nextDeadline])
  @@index([leaseId, status])
  @@map("legal_cases")
}

/// Étape d'un dossier. `code` appartient à `procedureVersion` du dossier
/// (`PROCEDURE_REFERENCE_VERSIONS[version].tracks[track].steps`).
model LegalCaseStep {
  id           String              @id @default(uuid()) @db.Uuid
  tenantId     String              @map("tenant_id")
  legalCaseId  String              @map("legal_case_id") @db.Uuid
  code         String              @db.VarChar(60)
  phase        LegalCasePhase
  position     Int
  status       LeaseCaseStepStatus @default(TODO)
  /// Délai calculé par le référentiel (ex. libération ≥ signification + 8 jours).
  dueDate      DateTime?           @map("due_date") @db.Date
  doneAt       DateTime?           @map("done_at")
  doneByUserId String?             @map("done_by_user_id")
  note         String?             @db.Text
  /// Données propres à l'étape, validées par le schéma zod du référentiel
  /// (ex. COMMAND_TO_VACATE : `{ servedOn, vacateBy }`, GRACE_PERIOD : `{ months, until }`).
  data         Json?
  createdAt    DateTime            @default(now()) @map("created_at")
  updatedAt    DateTime            @updatedAt @map("updated_at")

  tenant    Tenant           @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  legalCase LegalCase        @relation(fields: [legalCaseId], references: [id], onDelete: Cascade)
  documents RentalDocument[]

  @@unique([legalCaseId, code])
  @@index([tenantId])
  @@map("legal_case_steps")
}

/// Audience, avec renvois (un renvoi crée l'audience suivante et pointe celle d'avant).
model LegalCaseHearing {
  id                  String             @id @default(uuid()) @db.Uuid
  tenantId            String             @map("tenant_id")
  legalCaseId         String             @map("legal_case_id") @db.Uuid
  scheduledAt         DateTime           @map("scheduled_at")
  court               String?            @db.VarChar(200)
  chamber             String?            @db.VarChar(120)
  purpose             String?            @db.VarChar(500)
  result              LegalHearingResult @default(PENDING)
  resultNote          String?            @map("result_note") @db.Text
  postponedFromId     String?            @map("postponed_from_id") @db.Uuid
  reminderSentAt      DateTime?          @map("reminder_sent_at")
  createdByUserId     String?            @map("created_by_user_id")
  createdAt           DateTime           @default(now()) @map("created_at")
  updatedAt           DateTime           @updatedAt @map("updated_at")

  tenant        Tenant             @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  legalCase     LegalCase          @relation(fields: [legalCaseId], references: [id], onDelete: Cascade)
  postponedFrom LegalCaseHearing?  @relation("HearingPostponement", fields: [postponedFromId], references: [id], onDelete: SetNull)
  postponements LegalCaseHearing[] @relation("HearingPostponement")

  @@index([tenantId, scheduledAt])
  @@index([legalCaseId])
  @@map("legal_case_hearings")
}

/// Frais de procédure (H8) : aucune écriture comptable automatique.
model LegalCaseCost {
  id                    String              @id @default(uuid()) @db.Uuid
  tenantId              String              @map("tenant_id")
  legalCaseId           String              @map("legal_case_id") @db.Uuid
  nature                LegalCaseCostNature
  label                 String              @db.VarChar(200)
  amount                Decimal             @db.Decimal(12, 2)
  currency              String              @default("FCFA") @db.VarChar(10)
  incurredOn            DateTime            @map("incurred_on") @db.Date
  advancedBy            LegalCaseCostPayer  @map("advanced_by")
  recoverableFromTenant Boolean             @default(true) @map("recoverable_from_tenant")
  recoveredAmount       Decimal             @default(0) @map("recovered_amount") @db.Decimal(12, 2)
  /// Justificatif : un RentalDocument déposé du même dossier.
  receiptDocumentId     String?             @map("receipt_document_id") @db.Uuid
  createdByUserId       String?             @map("created_by_user_id")
  createdAt             DateTime            @default(now()) @map("created_at")
  updatedAt             DateTime            @updatedAt @map("updated_at")

  tenant    Tenant    @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  legalCase LegalCase @relation(fields: [legalCaseId], references: [id], onDelete: Cascade)

  @@index([tenantId])
  @@index([legalCaseId])
  @@map("legal_case_costs")
}

/// Journal daté d'un dossier : tout ce qui est fait, par qui. Jamais modifié.
model LegalCaseJournalEntry {
  id          String   @id @default(uuid()) @db.Uuid
  tenantId    String   @map("tenant_id")
  legalCaseId String   @map("legal_case_id") @db.Uuid
  occurredAt  DateTime @default(now()) @map("occurred_at")
  /// Code stable : CASE_OPENED, STEP_DONE, HEARING_ADDED, COST_ADDED, CONSENT_GRANTED…
  kind        String   @db.VarChar(60)
  /// Données de l'entrée (codes et identifiants, jamais de texte traduit).
  data        Json?
  userId      String?  @map("user_id")

  tenant    Tenant    @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  legalCase LegalCase @relation(fields: [legalCaseId], references: [id], onDelete: Cascade)

  @@index([legalCaseId, occurredAt])
  @@index([tenantId])
  @@map("legal_case_journal_entries")
}

/// Annuaire des intervenants juridiques de l'agence.
model LegalPartner {
  id           String           @id @default(uuid()) @db.Uuid
  tenantId     String           @map("tenant_id")
  kind         LegalPartnerKind
  /// Étude ou cabinet.
  name         String           @db.VarChar(200)
  contactName  String?          @map("contact_name") @db.VarChar(200)
  /// Ressort (juridiction de compétence).
  jurisdiction String?          @db.VarChar(200)
  phone        String?          @db.VarChar(40)
  email        String?          @db.VarChar(254)
  address      String?          @db.VarChar(500)
  notes        String?          @db.Text
  isActive     Boolean          @default(true) @map("is_active")
  createdAt    DateTime         @default(now()) @map("created_at")
  updatedAt    DateTime         @updatedAt @map("updated_at")

  tenant         Tenant      @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  bailiffOfCases LegalCase[] @relation("LegalCaseBailiff")
  lawyerOfCases  LegalCase[] @relation("LegalCaseLawyer")

  @@index([tenantId, kind, isActive])
  @@map("legal_partners")
}
```

### 5.5 Échéancier amiable

```prisma
/// Protocole d'accord et échéancier de règlement (spec 053, partie F, étape amiable).
/// Le suivi compare les paiements du bail reçus depuis `startDate` au cumul dû.
model RentalPaymentPlan {
  id              String                  @id @default(uuid()) @db.Uuid
  tenantId        String                  @map("tenant_id")
  leaseId         String                  @map("lease_id") @db.Uuid
  legalCaseId     String?                 @map("legal_case_id") @db.Uuid
  status          RentalPaymentPlanStatus @default(ACTIVE)
  totalAmount     Decimal                 @map("total_amount") @db.Decimal(14, 2)
  currency        String                  @default("FCFA") @db.VarChar(10)
  startDate       DateTime                @map("start_date") @db.Date
  /// Tolérance avant de déclarer une ligne en retard.
  graceDays       Int                     @default(5) @map("grace_days")
  signedAt        DateTime?               @map("signed_at") @db.Date
  brokenAt        DateTime?               @map("broken_at")
  notes           String?                 @db.Text
  createdByUserId String?                 @map("created_by_user_id")
  createdAt       DateTime                @default(now()) @map("created_at")
  updatedAt       DateTime                @updatedAt @map("updated_at")

  tenant    Tenant                  @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  lease     RentalLease             @relation(fields: [leaseId], references: [id], onDelete: Cascade)
  legalCase LegalCase?              @relation(fields: [legalCaseId], references: [id], onDelete: SetNull)
  lines     RentalPaymentPlanLine[]
  documents RentalDocument[]

  @@index([tenantId, status])
  @@index([leaseId])
  @@map("rental_payment_plans")
}

model RentalPaymentPlanLine {
  id         String                      @id @default(uuid()) @db.Uuid
  tenantId   String                      @map("tenant_id")
  planId     String                      @map("plan_id") @db.Uuid
  sequence   Int
  dueDate    DateTime                    @map("due_date") @db.Date
  amount     Decimal                     @db.Decimal(12, 2)
  /// Part imputée par le suivi (cumul des paiements reçus, dans l'ordre des lignes).
  paidAmount Decimal                     @default(0) @map("paid_amount") @db.Decimal(12, 2)
  status     RentalPaymentPlanLineStatus @default(PENDING)
  createdAt  DateTime                    @default(now()) @map("created_at")
  updatedAt  DateTime                    @updatedAt @map("updated_at")

  tenant Tenant            @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  plan   RentalPaymentPlan @relation(fields: [planId], references: [id], onDelete: Cascade)

  @@unique([planId, sequence])
  @@index([tenantId])
  @@map("rental_payment_plan_lines")
}
```

### 5.6 Relations inverses à ajouter sur `Tenant`

```prisma
model Tenant {
  // … existant …
  rentalLeaseEndingSettings RentalLeaseEndingSettings?
  leaseNotices              LeaseNotice[]
  leaseExits                LeaseExit[]
  leaseExitSteps            LeaseExitStep[]
  legalCases                LegalCase[]
  legalCaseSteps            LegalCaseStep[]
  legalCaseHearings         LegalCaseHearing[]
  legalCaseCosts            LegalCaseCost[]
  legalCaseJournalEntries   LegalCaseJournalEntry[]
  legalPartners             LegalPartner[]
  rentalPaymentPlans        RentalPaymentPlan[]
  rentalPaymentPlanLines    RentalPaymentPlanLine[]
}
```

`User`, `Property` et `TenantClient` ne reçoivent **aucune** relation.

## 6. Documents générés : numérotation, source, visibilité

`generateDocumentNumber` (`document-generation-service.ts:19`) reçoit un cas pour ces types :
format `<PRÉFIXE>-AAAA-NNNN`, compteur annuel (`getPeriodKey` renvoie l'année, son `default`
actuel). `RentalDocument.type` : `LEASE_ADDENDUM` pour les deux avenants, `OTHER` sinon.

| `DocumentType`                  | Préfixe | Source (`sourceKey`) | `visible_to_tenant` | `visible_to_owner` |
| ------------------------------- | ------- | -------------------- | ------------------- | ------------------ |
| `LEASE_END_NOTICE`              | AEB     | bail                 | oui                 | oui                |
| `OWNER_END_INSTRUCTION_REQUEST` | DIP     | bail                 | non                 | oui                |
| `RENEWAL_PROPOSAL`              | PRN     | bail                 | oui                 | oui                |
| `RENEWAL_ADDENDUM`              | AVR     | événement RENEWAL    | oui                 | oui                |
| `LANDLORD_REPOSSESSION_NOTICE`  | CGR     | congé                | oui                 | oui                |
| `NON_RENEWAL_NOTICE`            | NRN     | congé                | oui                 | oui                |
| `TENANT_NOTICE_ACKNOWLEDGMENT`  | ARP     | congé                | oui                 | oui                |
| `RENEWAL_REQUEST_RESPONSE`      | RDR     | congé (réponse)      | oui                 | oui                |
| `EXIT_INSPECTION_CONVOCATION`   | CES     | sortie               | oui                 | non                |
| `KEYS_HANDOVER_REPORT`          | PVC     | sortie               | oui                 | oui                |
| `EXIT_FINAL_STATEMENT`          | DSO     | sortie               | oui                 | oui                |
| `DEPOSIT_REFUND_LETTER`         | RDG     | sortie               | oui                 | oui                |
| `LEASE_END_CERTIFICATE`         | AFB     | sortie               | oui                 | oui                |
| `PAYMENT_FORMAL_NOTICE`         | MED     | dossier contentieux  | oui                 | oui                |
| `TERMINATION_REQUEST_LETTER`    | LDR     | dossier ou congé     | oui                 | oui                |
| `PAYMENT_PLAN_AGREEMENT`        | PAE     | échéancier           | oui                 | oui                |
| `VACATE_COMMITMENT`             | ELL     | sortie ou dossier    | oui                 | oui                |
| `LEGAL_TRANSMITTAL_SLIP`        | BTJ     | dossier contentieux  | non                 | non                |
| `LEGAL_CASE_FOLLOWUP_SHEET`     | FSD     | dossier contentieux  | non                 | oui                |
| `LEASE_AMENDMENT`               | AVN     | événement AMENDMENT  | oui                 | oui                |

Un document généré depuis un dossier contentieux porte `legal_case_id` : il reste invisible à
qui n'a pas `RENTAL_LITIGATION_VIEW` côté agence, même si `visible_to_owner = true` côté
portail (le portail ne passe pas par les droits d'agence, seulement par les booléens).

## 7. Migration `20261214090000_fin_de_bail_expulsion`

Générée par `prisma migrate dev --create-only`, puis **complétée à la main** dans cet ordre, à
la fin du fichier :

```sql
-- A. Une seule sortie ouverte par bail (index partiel, hors schéma Prisma).
CREATE UNIQUE INDEX "lease_exits_one_open_per_lease"
  ON "lease_exits" ("lease_id") WHERE "status" = 'OPEN';

-- B. Reprise : type de bail déduit du bien, même règle que
--    document-generation-service.ts:141 (COMMERCIAL_PROPERTY_TYPES).
UPDATE "rental_leases" rl
SET "lease_type" = 'PROFESSIONAL'
FROM "properties" p
WHERE p."id" = rl."property_id"
  AND p."property_type" IN ('BUREAU', 'BOUTIQUE_COMMERCIAL', 'ENTREPOT_INDUSTRIEL');
-- Les autres gardent le défaut HABITATION. `renewal_mode` reste NULL (« À préciser », H2).

-- C. Durée déduite des dates (rien d'inventé : un calcul).
UPDATE "rental_leases"
SET "duration_months" =
  (EXTRACT(YEAR FROM age("end_date" + INTERVAL '1 day', "start_date")) * 12
   + EXTRACT(MONTH FROM age("end_date" + INTERVAL '1 day', "start_date")))::int
WHERE "end_date" IS NOT NULL AND "end_date" > "start_date";

-- D. Baux déjà terminés ou annulés : le bien a déjà été libéré par le code
--    antérieur ; la remise des clés est réputée faite à la sortie connue.
--    Sans cette reprise, ils apparaîtraient tous « en maintien dans les lieux ».
UPDATE "rental_leases"
SET "keys_returned_at" = COALESCE("move_out_date", "end_date", "updated_at")
WHERE "status" IN ('ENDED', 'CANCELED');

-- E. Droits (même motif que 20261015090100_prelevement_bancaire_permissions).
INSERT INTO "permissions" ("id", "key", "description", "created_at", "updated_at")
VALUES
  (gen_random_uuid()::text, 'RENTAL_LITIGATION_VIEW', 'Consulter les dossiers contentieux, les intervenants juridiques et leurs pieces', NOW(), NOW()),
  (gen_random_uuid()::text, 'RENTAL_LITIGATION_MANAGE', 'Ouvrir et conduire les dossiers contentieux : etapes, audiences, frais, echeancier, cloture', NOW(), NOW()),
  (gen_random_uuid()::text, 'RENTAL_LEASES_ARCHIVE', 'Clore, archiver et rouvrir un bail ; regler la fin de bail de l''agence', NOW(), NOW())
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "role_permissions" ("id", "role_id", "permission_id", "created_at")
SELECT gen_random_uuid()::text, r."id", p."id", NOW()
FROM "roles" r
JOIN "permissions" p ON p."key" IN ('RENTAL_LITIGATION_VIEW', 'RENTAL_LITIGATION_MANAGE', 'RENTAL_LEASES_ARCHIVE')
WHERE r."key" IN ('TENANT_ADMIN', 'TENANT_MANAGER')
ON CONFLICT ("role_id", "permission_id") DO NOTHING;

-- Comptable : lecture seule du contentieux (H11).
INSERT INTO "role_permissions" ("id", "role_id", "permission_id", "created_at")
SELECT gen_random_uuid()::text, r."id", p."id", NOW()
FROM "roles" r
JOIN "permissions" p ON p."key" = 'RENTAL_LITIGATION_VIEW'
WHERE r."key" = 'TENANT_ACCOUNTANT'
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
```

Notes :

- les profils personnalisés (`TENANT_CUSTOM_*`, spec 052) ne reçoivent rien d'office : le droit
  s'attribue par l'écran des profils (H11) ;
- vérifier sur la base de démonstration, avant de figer la reprise D, le nombre de baux `ENDED`
  sans `move_out_date` ni `end_date` (attendu : 0) ;
- aucune ligne n'est créée dans `rental_lease_ending_settings` : la lecture renvoie les défauts.

## 8. Calculs (jamais stockés) et référentiels

Fichiers créés et achevés au lot 0, testés unitairement ; purs (aucun accès base) sauf mention :

| Fichier (`packages/api/src/lib/lease-endings/`) | Contenu                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lease-term-reference.ts`                       | `LEASE_TERM_REFERENCE_VERSIONS` : par type de bail, préavis légaux minimaux (habitation 3 mois bailleur et locataire ; professionnel : demande de renouvellement ≥ 3 mois avant le terme, réponse du bailleur ≥ 1 mois avant, congé de 6 mois en durée indéterminée), contestation (30 jours en habitation), délai d'occupation après reprise (3 mois), motifs permis par type et nature, avertissements (`SALE` en habitation → art. 439), avec `legalRef` et `textDate`. `CURRENT_LEASE_TERM_REFERENCE = '2026-12-14'`. |
| `procedure-reference.ts`                        | `PROCEDURE_REFERENCE_VERSIONS['CI-2026-12-14']` : trames `HABITATION`, `PROFESSIONAL`, `ABANDONMENT` ; pour chaque étape : `code`, `phase`, `optional`, `legalRef`, `deadline` (`{ from: 'stepData.servedOn', days: 8, kind: 'min' }`…), `constraints` (délai de grâce ≤ 3 mois → 400), `dataSchema` (zod), `documents` (types de la partie G proposés), `requiresOwnerConsent` (premier pas judiciaire). `CURRENT_PROCEDURE_VERSION`.                                                                                    |
| `term-dates.ts`                                 | `computeTermDates(lease, settings, today)` → `{ daysRemaining, noticeDeadline, renewalRequestDeadline, landlordResponseDeadline, renewalsCount, effectiveNoticeMonths }` ; `computeTacitRenewal(lease)` → `{ newStart, newEnd }`.                                                                                                                                                                                                                                                                                         |
| `notice-checks.ts`                              | `checkNotice(input, lease, reference)` → `{ isLate, effectiveDate, contestationDeadline, occupyByDate, warnings[] }`.                                                                                                                                                                                                                                                                                                                                                                                                     |
| `situation.ts`                                  | `computeLeaseSituation(facts, today)` → `LeaseSituation` et `computeExpectedAction(facts, today)` → `{ code, deadline, overdue }` (codes en contracts.md §1.3).                                                                                                                                                                                                                                                                                                                                                           |
| `legal-deadlines.ts`                            | `computeStepDueDate(stepDef, caseFacts)`, `assertStepData(stepDef, data)` (grâce > 3 mois → `BadRequestError`), `nextDeadlineOf(case)`.                                                                                                                                                                                                                                                                                                                                                                                   |
| `relisting.ts` (accès base, transactionnel)     | `setRelistingAvailability(tx, tenantId, leaseId, availableFrom \| null)` : seule écriture de `relisting_available_from` et de `Property.availability` pour 053 (lots 4 et 8).                                                                                                                                                                                                                                                                                                                                             |
| `exit-open.ts` (accès base, transactionnel)     | `openLeaseExitTx(tx, { tenantId, leaseId, reason, noticeId?, legalCaseId?, actorUserId })` : crée la sortie OPEN et ses neuf étapes (ANNOUNCEMENT `DONE` si `noticeId`), ou renvoie la sortie déjà ouverte ; appelée par les lots 2, 3 et 4.                                                                                                                                                                                                                                                                              |
| `settings.ts` (lecture base)                    | `getLeaseEndingSettings(tenantId)` : la ligne de l'agence ou les défauts du §5.1.                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `lease-guards.ts`                               | `assertLeaseWritable(client, tenantId, leaseId)` : lève `AppError('Ce bail est clos : il est en lecture seule.', 409, 'LEASE_CLOSED')` si `closed_at` est posé. Seule exception : la réouverture.                                                                                                                                                                                                                                                                                                                         |

Situations (`LeaseSituation`) et ordre de priorité de calcul : `CLOSED` > `IN_LITIGATION`
(dossier OPEN) > `EXIT_IN_PROGRESS` (sortie OPEN et clés rendues) > `HOLDING_OVER` (ENDED sans
`keys_returned_at`) > `ENDED` > `NOTICE_IN_PROGRESS` (congé NOTIFIED, CONTESTED ou résiliation
future) > `OVERDUE` (ACTIVE, terme dépassé, aucune décision) > `TACIT_RENEWAL_PLANNED` >
`UPCOMING` > `OPEN_ENDED` (sans terme).

## 9. Tests de garde à compléter (lot 0)

| Test                                                                     | Ajout                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/api/__tests__/unit/schema-tenant-coverage.test.ts`             | `it('les modèles de fin de bail et de contentieux (spec 053) portent un tenantId (CLOISONNÉS)')` sur les 12 modèles : `RentalLeaseEndingSettings`, `LeaseNotice`, `LeaseExit`, `LeaseExitStep`, `LegalCase`, `LegalCaseStep`, `LegalCaseHearing`, `LegalCaseCost`, `LegalCaseJournalEntry`, `LegalPartner`, `RentalPaymentPlan`, `RentalPaymentPlanLine`. Le test générique les classe déjà seul. |
| `packages/api/__tests__/unit/routes-inventory.test.ts`                   | Rien à écrire : il échoue si une route nouvelle n'a pas sa garde. Le lancer.                                                                                                                                                                                                                                                                                                                      |
| `packages/api/__tests__/unit/route-features.test.ts`                     | Rien à écrire : la règle `/rental` (`lib/subscription/route-features.ts:169`) couvre toutes les routes d'agence ; les portails ne passent pas par la table. Le lancer.                                                                                                                                                                                                                            |
| `packages/api/__tests__/unit/rbac-accountant-rental-read.test.ts`        | `RENTAL_LITIGATION_VIEW` attendu pour le Comptable, `RENTAL_LITIGATION_MANAGE` et `RENTAL_LEASES_ARCHIVE` refusés.                                                                                                                                                                                                                                                                                |
| `packages/api/__tests__/unit/role-menu-permission-keys.test.ts`          | Les clés de menu nouvelles (`rental-lease-endings`, `rental-notices`, `rental-legal-cases`, `rental-legal-partners`, `rental-lease-calendar`, `rental-lease-indicators`) pointent des droits existants.                                                                                                                                                                                           |
| `apps/web/src/__tests__/constants/permissions-labels-assignable.test.ts` | Les trois clés dans `ASSIGNABLE_KEYS`.                                                                                                                                                                                                                                                                                                                                                            |
| `packages/api/__tests__/unit/env-signature-kinds.test.ts`                | `RENTAL_DOCUMENT` aligné entre l'enum et `SIGNATURE_DOCUMENT_KINDS`.                                                                                                                                                                                                                                                                                                                              |
| `packages/api/__tests__/api/portal-no-disk-paths.test.ts`                | Les réponses de portail nouvelles (lot 7) n'exposent ni `file_path` ni `/uploads/`.                                                                                                                                                                                                                                                                                                               |
| `packages/api/__tests__/integration/isolation.test.ts`                   | Lot 6 : une agence B ne lit ni n'écrit les congés, sorties, dossiers, intervenants, pièces de l'agence A (critère 12), via `npm run test:isolation`.                                                                                                                                                                                                                                              |

## 10. Ce que le modèle ne fait pas

- Aucun statut de bail nouveau, aucune suppression automatique (H10 : signalement seulement).
- Aucune écriture comptable pour les frais (H8).
- `Property` ne reçoit pas de date de disponibilité : elle vit sur
  `RentalLease.relisting_available_from` ; le bien passe `availability = SOON_AVAILABLE`, lu par
  `getPropertyForTenant` puis mis à jour dans l'agence.
- La correction 5 (solde de tout compte relié aux mouvements de dépôt) ne change pas ce schéma :
  elle attend la PR #278 (voir plan.md, lot 4).
