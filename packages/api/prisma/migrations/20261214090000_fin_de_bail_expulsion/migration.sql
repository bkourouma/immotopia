-- CreateEnum
CREATE TYPE "RentalLeaseType" AS ENUM ('HABITATION', 'PROFESSIONAL', 'OTHER');

-- CreateEnum
CREATE TYPE "LeaseRenewalMode" AS ENUM ('TACIT', 'EXPRESS_AGREEMENT', 'NON_RENEWABLE');

-- CreateEnum
CREATE TYPE "LeaseOwnerInstruction" AS ENUM ('RENEW', 'REPOSSESS', 'AGENCY_DECIDES');

-- CreateEnum
CREATE TYPE "LeaseNoticeKind" AS ENUM ('LANDLORD_NOTICE', 'TENANT_NOTICE', 'RENEWAL_REQUEST', 'RENEWAL_RESPONSE', 'TERMINATION_REQUEST');

-- CreateEnum
CREATE TYPE "LeaseNoticeReason" AS ENUM ('REPOSSESSION_FOR_OCCUPATION', 'TENANT_BREACH', 'SERIOUS_LEGITIMATE_REASON', 'SALE', 'REFUSAL_WITH_EVICTION_INDEMNITY', 'DEMOLITION_RECONSTRUCTION', 'TENANT_DEPARTURE', 'RENEWAL_ACCEPTED', 'RENEWAL_ACCEPTED_NEW_TERMS', 'RENEWAL_REFUSED', 'UNPAID_RENT', 'OTHER');

-- CreateEnum
CREATE TYPE "LeaseNoticeDelivery" AS ENUM ('BAILIFF', 'HAND_DELIVERY_RECEIPT', 'REGISTERED_LETTER', 'ACCEPTED_EMAIL', 'PORTAL');

-- CreateEnum
CREATE TYPE "LeaseNoticeStatus" AS ENUM ('DRAFT', 'NOTIFIED', 'CONTESTED', 'WITHDRAWN', 'EFFECTIVE');

-- CreateEnum
CREATE TYPE "LeaseNoticeOrigin" AS ENUM ('AGENCY', 'TENANT_PORTAL', 'OWNER_PORTAL');

-- CreateEnum
CREATE TYPE "LeaseExitReason" AS ENUM ('LANDLORD_NOTICE', 'TENANT_NOTICE', 'TERMINATION', 'TERM_REACHED', 'EVICTION', 'ABANDONMENT', 'MUTUAL_AGREEMENT');

-- CreateEnum
CREATE TYPE "LeaseExitStatus" AS ENUM ('OPEN', 'COMPLETED', 'CANCELED');

-- CreateEnum
CREATE TYPE "LeaseExitStepCode" AS ENUM ('ANNOUNCEMENT', 'PRE_VISIT', 'RELETTING', 'EXIT_INSPECTION', 'KEYS_HANDOVER', 'FINAL_STATEMENT', 'DEPOSIT_REFUND', 'END_CERTIFICATE', 'CLOSING');

-- CreateEnum
CREATE TYPE "LeaseCaseStepStatus" AS ENUM ('TODO', 'IN_PROGRESS', 'DONE', 'NOT_APPLICABLE');

-- CreateEnum
CREATE TYPE "LegalCaseReason" AS ENUM ('UNPAID_RENT', 'HOLDING_OVER', 'OTHER_BREACH', 'ABANDONMENT');

-- CreateEnum
CREATE TYPE "LegalCaseTrack" AS ENUM ('HABITATION', 'PROFESSIONAL', 'ABANDONMENT');

-- CreateEnum
CREATE TYPE "LegalCaseStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "LegalCasePhase" AS ENUM ('AMICABLE', 'PRELIMINARY', 'JUDICIAL', 'ENFORCEMENT', 'CLOSING');

-- CreateEnum
CREATE TYPE "LegalCaseOutcome" AS ENUM ('SETTLED', 'PLAN_HONORED', 'VOLUNTARY_DEPARTURE', 'EVICTION_EXECUTED', 'CLAIM_REJECTED', 'ABANDONED', 'IRRECOVERABLE');

-- CreateEnum
CREATE TYPE "LegalOwnerConsentStatus" AS ENUM ('NOT_REQUIRED', 'PENDING', 'GRANTED', 'REFUSED');

-- CreateEnum
CREATE TYPE "LegalConsentChannel" AS ENUM ('AGENCY', 'OWNER_PORTAL');

-- CreateEnum
CREATE TYPE "LegalHearingResult" AS ENUM ('PENDING', 'POSTPONED', 'DECIDED', 'STRUCK_OFF');

-- CreateEnum
CREATE TYPE "LegalCaseCostNature" AS ENUM ('BAILIFF_FEES', 'LAWYER_FEES', 'COURT_FEES', 'STORAGE_FEES', 'OTHER');

-- CreateEnum
CREATE TYPE "LegalCaseCostPayer" AS ENUM ('AGENCY', 'OWNER');

-- CreateEnum
CREATE TYPE "LegalPartnerKind" AS ENUM ('BAILIFF', 'LAWYER', 'OTHER');

-- CreateEnum
CREATE TYPE "RentalPaymentPlanStatus" AS ENUM ('ACTIVE', 'COMPLETED', 'BROKEN', 'CANCELED');

-- CreateEnum
CREATE TYPE "RentalPaymentPlanLineStatus" AS ENUM ('PENDING', 'PAID', 'PARTIAL', 'LATE');

-- CreateEnum
CREATE TYPE "RentalDocumentOrigin" AS ENUM ('GENERATED', 'UPLOADED');

-- CreateEnum
CREATE TYPE "RentalAttachmentCategory" AS ENUM ('SERVED_ACT', 'COURT_DECISION', 'ACKNOWLEDGMENT_OF_RECEIPT', 'PROOF_OF_DELIVERY', 'INCOMING_LETTER', 'PHOTO', 'OWNER_CONSENT', 'COST_RECEIPT', 'SIGNED_COPY', 'OTHER');

-- CreateEnum
CREATE TYPE "RentalInstallmentKind" AS ENUM ('RENT', 'OCCUPANCY_INDEMNITY');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "DocumentType" ADD VALUE 'LEASE_END_NOTICE';
ALTER TYPE "DocumentType" ADD VALUE 'OWNER_END_INSTRUCTION_REQUEST';
ALTER TYPE "DocumentType" ADD VALUE 'RENEWAL_PROPOSAL';
ALTER TYPE "DocumentType" ADD VALUE 'RENEWAL_ADDENDUM';
ALTER TYPE "DocumentType" ADD VALUE 'LANDLORD_REPOSSESSION_NOTICE';
ALTER TYPE "DocumentType" ADD VALUE 'NON_RENEWAL_NOTICE';
ALTER TYPE "DocumentType" ADD VALUE 'TENANT_NOTICE_ACKNOWLEDGMENT';
ALTER TYPE "DocumentType" ADD VALUE 'RENEWAL_REQUEST_RESPONSE';
ALTER TYPE "DocumentType" ADD VALUE 'EXIT_INSPECTION_CONVOCATION';
ALTER TYPE "DocumentType" ADD VALUE 'KEYS_HANDOVER_REPORT';
ALTER TYPE "DocumentType" ADD VALUE 'EXIT_FINAL_STATEMENT';
ALTER TYPE "DocumentType" ADD VALUE 'DEPOSIT_REFUND_LETTER';
ALTER TYPE "DocumentType" ADD VALUE 'LEASE_END_CERTIFICATE';
ALTER TYPE "DocumentType" ADD VALUE 'PAYMENT_FORMAL_NOTICE';
ALTER TYPE "DocumentType" ADD VALUE 'TERMINATION_REQUEST_LETTER';
ALTER TYPE "DocumentType" ADD VALUE 'PAYMENT_PLAN_AGREEMENT';
ALTER TYPE "DocumentType" ADD VALUE 'VACATE_COMMITMENT';
ALTER TYPE "DocumentType" ADD VALUE 'LEGAL_TRANSMITTAL_SLIP';
ALTER TYPE "DocumentType" ADD VALUE 'LEGAL_CASE_FOLLOWUP_SHEET';
ALTER TYPE "DocumentType" ADD VALUE 'LEASE_AMENDMENT';

-- AlterEnum
ALTER TYPE "SignatureDocumentKind" ADD VALUE 'RENTAL_DOCUMENT';

-- AlterTable
ALTER TABLE "rental_leases" ADD COLUMN     "archived_at" TIMESTAMP(3),
ADD COLUMN     "archived_by_user_id" TEXT,
ADD COLUMN     "auto_renewal_blocked_at" TIMESTAMP(3),
ADD COLUMN     "auto_renewal_blocked_reason" VARCHAR(40),
ADD COLUMN     "close_note" VARCHAR(1000),
ADD COLUMN     "closed_at" TIMESTAMP(3),
ADD COLUMN     "closed_by_user_id" TEXT,
ADD COLUMN     "duration_months" INTEGER,
ADD COLUMN     "keys_returned_at" TIMESTAMP(3),
ADD COLUMN     "landlord_notice_months" INTEGER,
ADD COLUMN     "lease_type" "RentalLeaseType" NOT NULL DEFAULT 'HABITATION',
ADD COLUMN     "occupancy_indemnity_amount" DECIMAL(12,2),
ADD COLUMN     "occupancy_indemnity_enabled_at" TIMESTAMP(3),
ADD COLUMN     "occupancy_indemnity_enabled_by" TEXT,
ADD COLUMN     "occupancy_indemnity_stopped_at" DATE,
ADD COLUMN     "operation_start_date" DATE,
ADD COLUMN     "owner_instruction" "LeaseOwnerInstruction",
ADD COLUMN     "owner_instruction_at" TIMESTAMP(3),
ADD COLUMN     "owner_instruction_end_date" DATE,
ADD COLUMN     "owner_instruction_note" VARCHAR(1000),
ADD COLUMN     "relisting_available_from" DATE,
ADD COLUMN     "renewal_mode" "LeaseRenewalMode",
ADD COLUMN     "renewal_term_months" INTEGER,
ADD COLUMN     "reopen_reason" VARCHAR(1000),
ADD COLUMN     "reopened_at" TIMESTAMP(3),
ADD COLUMN     "reopened_by_user_id" TEXT,
ADD COLUMN     "retention_until" DATE,
ADD COLUMN     "tenant_notice_months" INTEGER,
ADD COLUMN     "termination_clause" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "rental_installments" ADD COLUMN     "kind" "RentalInstallmentKind" NOT NULL DEFAULT 'RENT';

-- AlterTable
ALTER TABLE "rental_documents" ADD COLUMN     "category" "RentalAttachmentCategory",
ADD COLUMN     "document_date" DATE,
ADD COLUMN     "exit_id" UUID,
ADD COLUMN     "exit_step_id" UUID,
ADD COLUMN     "generated_doc_type" "DocumentType",
ADD COLUMN     "legal_case_id" UUID,
ADD COLUMN     "legal_case_step_id" UUID,
ADD COLUMN     "notice_id" UUID,
ADD COLUMN     "origin" "RentalDocumentOrigin" NOT NULL DEFAULT 'GENERATED',
ADD COLUMN     "original_filename" VARCHAR(255),
ADD COLUMN     "payment_plan_id" UUID,
ADD COLUMN     "size_bytes" INTEGER,
ADD COLUMN     "visible_to_owner" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "visible_to_tenant" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "rental_lease_ending_settings" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "auto_tacit_renewal" BOOLEAN NOT NULL DEFAULT true,
    "alert_days_before" INTEGER[] DEFAULT ARRAY[120, 90, 60, 30, 7, 0]::INTEGER[],
    "weekly_overdue_alert" BOOLEAN NOT NULL DEFAULT true,
    "notice_deadline_alert_days" INTEGER NOT NULL DEFAULT 15,
    "alert_tenant" BOOLEAN NOT NULL DEFAULT true,
    "alert_owner" BOOLEAN NOT NULL DEFAULT true,
    "weekly_digest_enabled" BOOLEAN NOT NULL DEFAULT true,
    "weekly_digest_weekday" INTEGER NOT NULL DEFAULT 1,
    "retention_years" INTEGER NOT NULL DEFAULT 10,
    "formal_notice_days" INTEGER NOT NULL DEFAULT 8,
    "deposit_refund_alert_days" INTEGER NOT NULL DEFAULT 7,
    "habitation_landlord_notice_months" INTEGER NOT NULL DEFAULT 3,
    "habitation_tenant_notice_months" INTEGER NOT NULL DEFAULT 3,
    "professional_landlord_notice_months" INTEGER NOT NULL DEFAULT 6,
    "professional_tenant_notice_months" INTEGER NOT NULL DEFAULT 6,
    "other_landlord_notice_months" INTEGER NOT NULL DEFAULT 3,
    "other_tenant_notice_months" INTEGER NOT NULL DEFAULT 3,
    "updated_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rental_lease_ending_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lease_notices" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "lease_id" UUID NOT NULL,
    "kind" "LeaseNoticeKind" NOT NULL,
    "reason" "LeaseNoticeReason",
    "reason_details" TEXT,
    "beneficiary_name" VARCHAR(200),
    "beneficiary_relationship" VARCHAR(120),
    "delivery_method" "LeaseNoticeDelivery",
    "sent_at" DATE,
    "received_at" DATE,
    "requested_effective_date" DATE NOT NULL,
    "effective_date" DATE,
    "is_late" BOOLEAN NOT NULL DEFAULT false,
    "contestation_deadline" DATE,
    "occupy_by_date" DATE,
    "proposed_rent" DECIMAL(12,2),
    "proposed_term_months" INTEGER,
    "responds_to_notice_id" UUID,
    "status" "LeaseNoticeStatus" NOT NULL DEFAULT 'DRAFT',
    "notified_at" TIMESTAMP(3),
    "contested_at" TIMESTAMP(3),
    "contest_note" TEXT,
    "withdrawn_at" TIMESTAMP(3),
    "withdrawn_reason" VARCHAR(1000),
    "effective_at" TIMESTAMP(3),
    "termination_event_id" UUID,
    "exit_id" UUID,
    "warnings" JSONB NOT NULL DEFAULT '[]',
    "reference_version" VARCHAR(40) NOT NULL,
    "origin" "LeaseNoticeOrigin" NOT NULL DEFAULT 'AGENCY',
    "created_by_user_id" TEXT,
    "updated_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lease_notices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lease_exits" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "lease_id" UUID NOT NULL,
    "reason" "LeaseExitReason" NOT NULL,
    "status" "LeaseExitStatus" NOT NULL DEFAULT 'OPEN',
    "legal_case_id" UUID,
    "planned_departure_date" DATE,
    "keys_returned_at" TIMESTAMP(3),
    "keys_count" INTEGER,
    "meters" JSONB,
    "tenant_new_address" VARCHAR(1000),
    "keys_received_by_user_id" TEXT,
    "deposit_refund_deadline" DATE,
    "final_statement" JSONB,
    "final_balance" DECIMAL(12,2),
    "final_statement_locked_at" TIMESTAMP(3),
    "final_statement_locked_by" TEXT,
    "opened_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "opened_by_user_id" TEXT,
    "completed_at" TIMESTAMP(3),
    "completed_by_user_id" TEXT,
    "canceled_at" TIMESTAMP(3),
    "cancel_reason" VARCHAR(1000),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lease_exits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lease_exit_steps" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "exit_id" UUID NOT NULL,
    "code" "LeaseExitStepCode" NOT NULL,
    "position" INTEGER NOT NULL,
    "status" "LeaseCaseStepStatus" NOT NULL DEFAULT 'TODO',
    "done_at" TIMESTAMP(3),
    "done_by_user_id" TEXT,
    "note" TEXT,
    "data" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lease_exit_steps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "legal_cases" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "lease_id" UUID NOT NULL,
    "reference" VARCHAR(30) NOT NULL,
    "reason" "LegalCaseReason" NOT NULL,
    "track" "LegalCaseTrack" NOT NULL,
    "procedure_version" VARCHAR(40) NOT NULL,
    "status" "LegalCaseStatus" NOT NULL DEFAULT 'OPEN',
    "phase" "LegalCasePhase" NOT NULL DEFAULT 'AMICABLE',
    "current_step_code" VARCHAR(60),
    "next_deadline" DATE,
    "outcome" "LegalCaseOutcome",
    "source_installment_id" UUID,
    "claim_at_opening" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "claim_breakdown_at_opening" JSONB NOT NULL,
    "bailiff_partner_id" UUID,
    "lawyer_partner_id" UUID,
    "owner_consent_status" "LegalOwnerConsentStatus" NOT NULL DEFAULT 'NOT_REQUIRED',
    "owner_consent_at" TIMESTAMP(3),
    "owner_consent_via" "LegalConsentChannel",
    "owner_consent_document_id" UUID,
    "owner_consent_note" VARCHAR(1000),
    "provision_requested_amount" DECIMAL(12,2),
    "provision_requested_at" DATE,
    "provision_received_amount" DECIMAL(12,2),
    "provision_received_at" DATE,
    "court" VARCHAR(200),
    "docket_number" VARCHAR(80),
    "opened_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "opened_by_user_id" TEXT,
    "closed_at" TIMESTAMP(3),
    "closed_by_user_id" TEXT,
    "closing_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "legal_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "legal_case_steps" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "legal_case_id" UUID NOT NULL,
    "code" VARCHAR(60) NOT NULL,
    "phase" "LegalCasePhase" NOT NULL,
    "position" INTEGER NOT NULL,
    "status" "LeaseCaseStepStatus" NOT NULL DEFAULT 'TODO',
    "due_date" DATE,
    "done_at" TIMESTAMP(3),
    "done_by_user_id" TEXT,
    "note" TEXT,
    "data" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "legal_case_steps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "legal_case_hearings" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "legal_case_id" UUID NOT NULL,
    "scheduled_at" TIMESTAMP(3) NOT NULL,
    "court" VARCHAR(200),
    "chamber" VARCHAR(120),
    "purpose" VARCHAR(500),
    "result" "LegalHearingResult" NOT NULL DEFAULT 'PENDING',
    "result_note" TEXT,
    "postponed_from_id" UUID,
    "reminder_sent_at" TIMESTAMP(3),
    "created_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "legal_case_hearings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "legal_case_costs" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "legal_case_id" UUID NOT NULL,
    "nature" "LegalCaseCostNature" NOT NULL,
    "label" VARCHAR(200) NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" VARCHAR(10) NOT NULL DEFAULT 'FCFA',
    "incurred_on" DATE NOT NULL,
    "advanced_by" "LegalCaseCostPayer" NOT NULL,
    "recoverable_from_tenant" BOOLEAN NOT NULL DEFAULT true,
    "recovered_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "receipt_document_id" UUID,
    "created_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "legal_case_costs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "legal_case_journal_entries" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "legal_case_id" UUID NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "kind" VARCHAR(60) NOT NULL,
    "data" JSONB,
    "user_id" TEXT,

    CONSTRAINT "legal_case_journal_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "legal_partners" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "kind" "LegalPartnerKind" NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "contact_name" VARCHAR(200),
    "jurisdiction" VARCHAR(200),
    "phone" VARCHAR(40),
    "email" VARCHAR(254),
    "address" VARCHAR(500),
    "notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "legal_partners_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rental_payment_plans" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "lease_id" UUID NOT NULL,
    "legal_case_id" UUID,
    "status" "RentalPaymentPlanStatus" NOT NULL DEFAULT 'ACTIVE',
    "total_amount" DECIMAL(14,2) NOT NULL,
    "currency" VARCHAR(10) NOT NULL DEFAULT 'FCFA',
    "start_date" DATE NOT NULL,
    "grace_days" INTEGER NOT NULL DEFAULT 5,
    "signed_at" DATE,
    "broken_at" TIMESTAMP(3),
    "notes" TEXT,
    "created_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rental_payment_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rental_payment_plan_lines" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "plan_id" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "due_date" DATE NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "paid_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "status" "RentalPaymentPlanLineStatus" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rental_payment_plan_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "rental_lease_ending_settings_tenant_id_key" ON "rental_lease_ending_settings"("tenant_id");

-- CreateIndex
CREATE INDEX "lease_notices_tenant_id_status_idx" ON "lease_notices"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "lease_notices_tenant_id_kind_created_at_idx" ON "lease_notices"("tenant_id", "kind", "created_at");

-- CreateIndex
CREATE INDEX "lease_notices_lease_id_status_idx" ON "lease_notices"("lease_id", "status");

-- CreateIndex
CREATE INDEX "lease_exits_tenant_id_status_idx" ON "lease_exits"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "lease_exits_lease_id_idx" ON "lease_exits"("lease_id");

-- CreateIndex
CREATE INDEX "lease_exits_tenant_id_deposit_refund_deadline_idx" ON "lease_exits"("tenant_id", "deposit_refund_deadline");

-- CreateIndex
CREATE INDEX "lease_exit_steps_tenant_id_idx" ON "lease_exit_steps"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "lease_exit_steps_exit_id_code_key" ON "lease_exit_steps"("exit_id", "code");

-- CreateIndex
CREATE INDEX "legal_cases_tenant_id_status_phase_idx" ON "legal_cases"("tenant_id", "status", "phase");

-- CreateIndex
CREATE INDEX "legal_cases_tenant_id_next_deadline_idx" ON "legal_cases"("tenant_id", "next_deadline");

-- CreateIndex
CREATE INDEX "legal_cases_lease_id_status_idx" ON "legal_cases"("lease_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "legal_cases_tenant_id_reference_key" ON "legal_cases"("tenant_id", "reference");

-- CreateIndex
CREATE INDEX "legal_case_steps_tenant_id_idx" ON "legal_case_steps"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "legal_case_steps_legal_case_id_code_key" ON "legal_case_steps"("legal_case_id", "code");

-- CreateIndex
CREATE INDEX "legal_case_hearings_tenant_id_scheduled_at_idx" ON "legal_case_hearings"("tenant_id", "scheduled_at");

-- CreateIndex
CREATE INDEX "legal_case_hearings_legal_case_id_idx" ON "legal_case_hearings"("legal_case_id");

-- CreateIndex
CREATE INDEX "legal_case_costs_tenant_id_idx" ON "legal_case_costs"("tenant_id");

-- CreateIndex
CREATE INDEX "legal_case_costs_legal_case_id_idx" ON "legal_case_costs"("legal_case_id");

-- CreateIndex
CREATE INDEX "legal_case_journal_entries_legal_case_id_occurred_at_idx" ON "legal_case_journal_entries"("legal_case_id", "occurred_at");

-- CreateIndex
CREATE INDEX "legal_case_journal_entries_tenant_id_idx" ON "legal_case_journal_entries"("tenant_id");

-- CreateIndex
CREATE INDEX "legal_partners_tenant_id_kind_is_active_idx" ON "legal_partners"("tenant_id", "kind", "is_active");

-- CreateIndex
CREATE INDEX "rental_payment_plans_tenant_id_status_idx" ON "rental_payment_plans"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "rental_payment_plans_lease_id_idx" ON "rental_payment_plans"("lease_id");

-- CreateIndex
CREATE INDEX "rental_payment_plan_lines_tenant_id_idx" ON "rental_payment_plan_lines"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "rental_payment_plan_lines_plan_id_sequence_key" ON "rental_payment_plan_lines"("plan_id", "sequence");

-- CreateIndex
CREATE INDEX "rental_leases_tenant_id_status_end_date_idx" ON "rental_leases"("tenant_id", "status", "end_date");

-- CreateIndex
CREATE INDEX "rental_leases_tenant_id_archived_at_idx" ON "rental_leases"("tenant_id", "archived_at");

-- CreateIndex
CREATE INDEX "rental_leases_tenant_id_renewal_mode_idx" ON "rental_leases"("tenant_id", "renewal_mode");

-- CreateIndex
CREATE INDEX "rental_installments_lease_id_kind_idx" ON "rental_installments"("lease_id", "kind");

-- CreateIndex
CREATE INDEX "rental_documents_lease_id_origin_idx" ON "rental_documents"("lease_id", "origin");

-- CreateIndex
CREATE INDEX "rental_documents_notice_id_idx" ON "rental_documents"("notice_id");

-- CreateIndex
CREATE INDEX "rental_documents_exit_id_idx" ON "rental_documents"("exit_id");

-- CreateIndex
CREATE INDEX "rental_documents_legal_case_id_idx" ON "rental_documents"("legal_case_id");

-- CreateIndex
CREATE INDEX "rental_documents_tenant_id_generated_doc_type_idx" ON "rental_documents"("tenant_id", "generated_doc_type");

-- AddForeignKey
ALTER TABLE "rental_documents" ADD CONSTRAINT "rental_documents_notice_id_fkey" FOREIGN KEY ("notice_id") REFERENCES "lease_notices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_documents" ADD CONSTRAINT "rental_documents_exit_id_fkey" FOREIGN KEY ("exit_id") REFERENCES "lease_exits"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_documents" ADD CONSTRAINT "rental_documents_exit_step_id_fkey" FOREIGN KEY ("exit_step_id") REFERENCES "lease_exit_steps"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_documents" ADD CONSTRAINT "rental_documents_legal_case_id_fkey" FOREIGN KEY ("legal_case_id") REFERENCES "legal_cases"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_documents" ADD CONSTRAINT "rental_documents_legal_case_step_id_fkey" FOREIGN KEY ("legal_case_step_id") REFERENCES "legal_case_steps"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_documents" ADD CONSTRAINT "rental_documents_payment_plan_id_fkey" FOREIGN KEY ("payment_plan_id") REFERENCES "rental_payment_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_lease_ending_settings" ADD CONSTRAINT "rental_lease_ending_settings_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lease_notices" ADD CONSTRAINT "lease_notices_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lease_notices" ADD CONSTRAINT "lease_notices_lease_id_fkey" FOREIGN KEY ("lease_id") REFERENCES "rental_leases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lease_notices" ADD CONSTRAINT "lease_notices_responds_to_notice_id_fkey" FOREIGN KEY ("responds_to_notice_id") REFERENCES "lease_notices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lease_notices" ADD CONSTRAINT "lease_notices_exit_id_fkey" FOREIGN KEY ("exit_id") REFERENCES "lease_exits"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lease_exits" ADD CONSTRAINT "lease_exits_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lease_exits" ADD CONSTRAINT "lease_exits_lease_id_fkey" FOREIGN KEY ("lease_id") REFERENCES "rental_leases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lease_exits" ADD CONSTRAINT "lease_exits_legal_case_id_fkey" FOREIGN KEY ("legal_case_id") REFERENCES "legal_cases"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lease_exit_steps" ADD CONSTRAINT "lease_exit_steps_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lease_exit_steps" ADD CONSTRAINT "lease_exit_steps_exit_id_fkey" FOREIGN KEY ("exit_id") REFERENCES "lease_exits"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_cases" ADD CONSTRAINT "legal_cases_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_cases" ADD CONSTRAINT "legal_cases_lease_id_fkey" FOREIGN KEY ("lease_id") REFERENCES "rental_leases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_cases" ADD CONSTRAINT "legal_cases_bailiff_partner_id_fkey" FOREIGN KEY ("bailiff_partner_id") REFERENCES "legal_partners"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_cases" ADD CONSTRAINT "legal_cases_lawyer_partner_id_fkey" FOREIGN KEY ("lawyer_partner_id") REFERENCES "legal_partners"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_case_steps" ADD CONSTRAINT "legal_case_steps_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_case_steps" ADD CONSTRAINT "legal_case_steps_legal_case_id_fkey" FOREIGN KEY ("legal_case_id") REFERENCES "legal_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_case_hearings" ADD CONSTRAINT "legal_case_hearings_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_case_hearings" ADD CONSTRAINT "legal_case_hearings_legal_case_id_fkey" FOREIGN KEY ("legal_case_id") REFERENCES "legal_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_case_hearings" ADD CONSTRAINT "legal_case_hearings_postponed_from_id_fkey" FOREIGN KEY ("postponed_from_id") REFERENCES "legal_case_hearings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_case_costs" ADD CONSTRAINT "legal_case_costs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_case_costs" ADD CONSTRAINT "legal_case_costs_legal_case_id_fkey" FOREIGN KEY ("legal_case_id") REFERENCES "legal_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_case_journal_entries" ADD CONSTRAINT "legal_case_journal_entries_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_case_journal_entries" ADD CONSTRAINT "legal_case_journal_entries_legal_case_id_fkey" FOREIGN KEY ("legal_case_id") REFERENCES "legal_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_partners" ADD CONSTRAINT "legal_partners_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_payment_plans" ADD CONSTRAINT "rental_payment_plans_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_payment_plans" ADD CONSTRAINT "rental_payment_plans_lease_id_fkey" FOREIGN KEY ("lease_id") REFERENCES "rental_leases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_payment_plans" ADD CONSTRAINT "rental_payment_plans_legal_case_id_fkey" FOREIGN KEY ("legal_case_id") REFERENCES "legal_cases"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_payment_plan_lines" ADD CONSTRAINT "rental_payment_plan_lines_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_payment_plan_lines" ADD CONSTRAINT "rental_payment_plan_lines_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "rental_payment_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- =============================================================
-- Spec 053 : parties manuelles (hors schema Prisma) et reprise des donnees
-- Additif : aucune colonne supprimee, aucun type change.
-- Les valeurs ajoutees par ADD VALUE ne servent pas dans cette migration.
-- =============================================================

-- A. Une seule sortie ouverte par bail (index partiel, hors schema Prisma).
CREATE UNIQUE INDEX "lease_exits_one_open_per_lease"
  ON "lease_exits" ("lease_id") WHERE "status" = 'OPEN';

-- B. Reprise : type de bail deduit du bien, meme regle que
--    document-generation-service.ts (COMMERCIAL_PROPERTY_TYPES).
UPDATE "rental_leases" rl
SET "lease_type" = 'PROFESSIONAL'
FROM "properties" p
WHERE p."id" = rl."property_id"
  AND p."property_type" IN ('BUREAU', 'BOUTIQUE_COMMERCIAL', 'ENTREPOT_INDUSTRIEL');
-- Les autres gardent le defaut HABITATION. `renewal_mode` reste NULL (« A preciser », H2).

-- C. Duree deduite des dates (rien d'invente : un calcul).
UPDATE "rental_leases"
SET "duration_months" =
  (EXTRACT(YEAR FROM age("end_date" + INTERVAL '1 day', "start_date")) * 12
   + EXTRACT(MONTH FROM age("end_date" + INTERVAL '1 day', "start_date")))::int
WHERE "end_date" IS NOT NULL AND "end_date" > "start_date";

-- D. Baux deja termines ou annules : le bien a deja ete libere par le code
--    anterieur ; la remise des cles est reputee faite a la sortie connue.
--    Sans cette reprise, ils apparaitraient tous « en maintien dans les lieux ».
UPDATE "rental_leases"
SET "keys_returned_at" = COALESCE("move_out_date", "end_date", "updated_at")
WHERE "status" IN ('ENDED', 'CANCELED');

-- E. Droits (meme motif que 20261015090100_prelevement_bancaire_permissions).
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
