/**
 * Garde-fous du catalogue d'audit (ADR-006) : aucune action ne peut sortir sans
 * dire de quel niveau elle relève, et la migration de rattrapage dit la même
 * chose que le catalogue.
 */
import * as fs from 'fs';
import * as path from 'path';
import { AuditActionKey } from '../../src/types/audit-types';
import { AUDIT_CATALOG, getAuditCatalogEntry } from '../../src/types/audit-catalog';

const SRC = path.resolve(__dirname, '../../src');
const MIGRATION = path.resolve(__dirname, '../../prisma/migrations/20261007090000_audit_deux_niveaux/migration.sql');

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return full.endsWith('.ts') ? [full] : [];
  });
}

describe('catalogue d’audit', () => {
  it('a une entrée pour chaque AuditActionKey, et aucune en trop', () => {
    const enumKeys = Object.values(AuditActionKey).sort();
    expect(Object.keys(AUDIT_CATALOG).sort()).toEqual(enumKeys);
  });

  it('n’utilise que des catégories connues', () => {
    const categories = ['AUTH', 'DATA', 'ADMIN', 'SECURITY', 'BILLING', 'EXPORT', 'AI', 'SYSTEM'];
    for (const [key, entry] of Object.entries(AUDIT_CATALOG)) {
      expect({ key, ok: categories.includes(entry.category) }).toEqual({ key, ok: true });
    }
  });

  it('couvre toutes les clés écrites en chaîne littérale dans le code', () => {
    // `actionKey: 'XXX'` : une clé libre hors enum serait fermée par défaut
    // (PLATFORM_ONLY) et disparaîtrait du journal de l'agence sans bruit.
    const literal = /actionKey:\s*['"]([A-Z][A-Z0-9_]+)['"]/g;
    // Helper du cycle de vie des baux : `audit(actorUserId, tenantId, leaseId, 'CLE', …)`.
    // Cherché dans ce seul fichier : `audit(` est un nom courant ailleurs.
    const helper = /\baudit\(\s*[^,()]+,\s*[^,()]+,\s*[^,()]+,\s*['"]([A-Z][A-Z0-9_]+)['"]/g;
    const helperFile = path.join(SRC, 'lib/lease-lifecycle/service.ts');
    const missing = new Set<string>();

    for (const file of sourceFiles(SRC)) {
      const text = fs.readFileSync(file, 'utf8');
      for (const re of file === helperFile ? [literal, helper] : [literal]) {
        for (const match of text.matchAll(re)) {
          if (!getAuditCatalogEntry(match[1])) missing.add(`${match[1]} (${path.relative(SRC, file)})`);
        }
      }
    }
    expect([...missing]).toEqual([]);
  });

  it('est repris à l’identique par le rattrapage SQL de la migration', () => {
    const sql = fs.readFileSync(MIGRATION, 'utf8');
    const blocks = [
      ...sql.matchAll(
        /SET "category" = '(\w+)',\s+"visibility" = CASE WHEN "tenant_id" IS NULL THEN 'PLATFORM_ONLY'::"AuditVisibility" ELSE '(\w+)'::"AuditVisibility" END\s+WHERE "action_key" IN \(([^)]*)\)/g
      )
    ];

    const fromSql: Record<string, string> = {};
    for (const [, category, visibility, list] of blocks) {
      for (const key of list.match(/'([A-Z0-9_]+)'/g) ?? []) {
        fromSql[key.replace(/'/g, '')] = `${category}/${visibility}`;
      }
    }

    // Clés créées APRÈS la migration : elles n'existent pas dans l'historique à
    // rattraper, donc pas dans le SQL. Chaque nouvelle clé du catalogue s'ajoute
    // ici, et nulle part ailleurs : la migration est figée.
    const postMigrationKeys = [
      'AUDIT_VIEWED',
      // Formulaires parametrables.
      'TENANT_FORM_FIELD_SETTINGS_UPDATED',
      'PLATFORM_FORM_FIELD_UNLOCK_CHANGED',
      // Lot 049-0 : parité Syndic du paiement locatif.
      'RENTAL_RECEIVING_NUMBER_CREATED',
      'RENTAL_RECEIVING_NUMBER_UPDATED',
      'RENTAL_RECEIVING_NUMBER_DEACTIVATED',
      'RENTAL_DECLARED_PAYMENT_SETTINGS_UPDATED',
      'RENTAL_PAYMENT_DECLARATION_CREATED_FOR_THIRD_PARTY',
      'RENTAL_PAYMENT_DECLARATION_APPROVED_WITH_CORRECTION',
      'RENTAL_PAYMENT_DECLARATION_REJECTED',
      'RENTAL_PAYMENT_DECLARATION_CANCELED',
      'RENTAL_PAYMENT_DECLARATION_PROOF_VIEWED',
      'RENTAL_ONLINE_PAYMENT_REVIEW',
      'RENTAL_ONLINE_PAYMENT_RESOLVED',
      'RENTAL_COLLECTION_PAYOUT_RECORDED',
      'RENTAL_PAYMENT_REMINDER_SENT',
      // Menu lot 3 : relance d'une notification en échec.
      'NOTIFICATION_RESENT',
      // Spec 044 : signature électronique.
      'SIGNATURE_REQUEST_SENT',
      'SIGNATURE_SIGNED',
      'SIGNATURE_DECLINED',
      'SIGNATURE_SEALED',
      'SIGNATURE_OTP_LOCKED',
      'SIGNATURE_CANCELED',
      'SIGNATURE_EXPIRED',
      'SIGNATURE_REMINDER_AUTO',
      'SIGNATURE_QUOTA_REFUSED',
      'SIGNATURE_IN_PERSON_TOKEN_ISSUED',
      'SIGNATURE_CHAIN_BROKEN',
      'SIGNATURE_PROPERTY_STATUS_TO_REVIEW',
      'AUDIT_EXPORTED',
      'AUDIT_SEALED',
      'AUDIT_PURGED',
      'AUDIT_INTEGRITY_FAILED',
      'PATRIMOINE_OWNER_MONTHLY_REPORT_SENT',
      'PATRIMOINE_INSURANCE_CLAIM_DECLARED',
      'PATRIMOINE_INSURANCE_CLAIM_STATUS_CHANGED',
      'LAND_REGULARIZATION_CREATED',
      'LAND_REGULARIZATION_STATUS_CHANGED',
      'LAND_STEP_STATUS_CHANGED',
      'LAND_STEP_UPDATED',
      'SECURE_LINK_CREATED',
      'SECURE_LINK_VIEWED',
      'SECURE_LINK_REVOKED',
      'SECURE_LINK_PAYMENT_STARTED',
      'RENTAL_PAYMENT_LINK_SENT',
      'EXTERNAL_ACCESS_GRANT_CREATED',
      'EXTERNAL_ACCESS_GRANT_UPDATED',
      'EXTERNAL_ACCESS_GRANT_REVOKED',
      'EXTERNAL_ACCESS_GRANT_LINK_SENT',
      'EXTERNAL_ACCESS_GRANT_VIEWED',
      'EXTERNAL_ACCESS_GRANT_DOCUMENT_DOWNLOADED',
      'ACCESS_DENIED',
      'TENANT_ACCESS_DENIED',
      'DOCUMENT_DOWNLOADED',
      'DATA_EXPORTED',
      // Écrites par une variable (`const actionKey = … ? … : …`), donc oubliées au
      // premier catalogue ; rattrapées par la migration 20261007110000.
      'CRM_DEAL_UPDATED',
      'CRM_DEAL_STAGE_CHANGED',
      // Refus d'un plan d'écriture de l'assistant (POST /ai/actions/reject).
      'AI_PROPOSAL_REJECTED',
      // Contrôle du stock de chantier (spec 040, B6-R4).
      // Collecte de dépôt défaite par l'annulation du paiement qui l'a financée.
      'RENTAL_DEPOSIT_MOVEMENT_DELETED',
      // Changement manuel de statut d'un règlement locatif (annulation, réactivation).
      'RENTAL_PAYMENT_STATUS_CHANGED',
      'STOCK_RECEIPT_RECORDED',
      'STOCK_ISSUE_RECORDED',
      'STOCK_TRANSFER_RECORDED',
      'STOCK_SUPPLIER_RETURN_RECORDED',
      'STOCK_SCRAP_RECORDED',
      'STOCK_COUNT_OPENED',
      'STOCK_COUNT_LINE_RECORDED',
      'STOCK_COUNT_LINE_REMOVED',
      'STOCK_COUNT_CLOSED',
      'STOCK_COUNT_LINE_JUSTIFIED',
      'STOCK_COUNT_LINE_SET_ASIDE',
      'STOCK_COUNT_VALIDATED',
      'STOCK_COUNT_SELF_VALIDATED',
      'STOCK_COUNT_CANCELLED',
      'STOCK_BLIND_INSUFFICIENT_REFUSED',
      'STOCK_TAKER_CREATED',
      'STOCK_TAKER_UPDATED',
      'STOCK_ATTACHMENT_ADDED',
      'STOCK_ATTACHMENT_REMOVED',
      'STOCK_ALERT_ACKNOWLEDGED',
      'STOCK_CONTROLS_UPDATED',
      'STOCK_SITE_ENABLED',
      'STOCK_ITEM_CREATED',
      'STOCK_ITEM_UPDATED',
      'STOCK_LOCATION_CREATED',
      'STOCK_LOCATION_UPDATED',
      // Inventaire de chantier par WhatsApp (spec 041).
      'STOCK_WHATSAPP_REGISTRATION_CREATED',
      'STOCK_WHATSAPP_REGISTRATION_UPDATED',
      'STOCK_WHATSAPP_ACTIVATION_CODE_REGENERATED',
      'STOCK_WHATSAPP_REGISTRATION_ACTIVATED',
      'STOCK_WHATSAPP_ACTIVATION_LOCKED',
      'STOCK_WHATSAPP_REGISTRATION_REVOKED',
      'STOCK_WHATSAPP_COUNT_RECORDED',
      'STOCK_WHATSAPP_COUNT_CLOSED',
      'STOCK_WHATSAPP_QUOTA_REACHED',
      'STOCK_WHATSAPP_PHOTO_REMOVED',
      // Paiement mobile des copropriétaires (spec 042).
      'SYNDIC_GATEWAY_CONFIG_UPDATED',
      'SYNDIC_ONLINE_PAYMENT_STARTED',
      'SYNDIC_ONLINE_PAYMENT_CONFIRMED',
      'SYNDIC_ONLINE_PAYMENT_REVIEW',
      'SYNDIC_ONLINE_PAYMENT_RESOLVED',
      'SYNDIC_GATEWAY_PAYOUT_RECORDED',
      'SYNDIC_CHARGE_PAYMENT_LINK_SENT',
      'SECURE_LINK_CHARGE_PAYMENT_STARTED',
      // Paiement mobile money declare (spec 047).
      'SYNDIC_RECEIVING_NUMBER_CREATED',
      'SYNDIC_RECEIVING_NUMBER_UPDATED',
      'SYNDIC_RECEIVING_NUMBER_DEACTIVATED',
      'SYNDIC_DECLARED_PAYMENT_SETTINGS_UPDATED',
      'SYNDIC_PAYMENT_DECLARATION_CREATED',
      'SYNDIC_PAYMENT_DECLARATION_CANCELED',
      'SYNDIC_PAYMENT_DECLARATION_APPROVED',
      'SYNDIC_PAYMENT_DECLARATION_REJECTED',
      'SYNDIC_PAYMENT_PROOF_READ',
      'SYNDIC_PAYMENT_PROOF_VIEWED',
      // Prélèvement bancaire (spec 042, P1).
      'DIRECT_DEBIT_CREDITOR_CREATED',
      'DIRECT_DEBIT_CREDITOR_UPDATED',
      'DIRECT_DEBIT_MANDATE_CREATED',
      'DIRECT_DEBIT_MANDATE_UPDATED',
      'DIRECT_DEBIT_MANDATE_ACTIVATED',
      'DIRECT_DEBIT_MANDATE_SUSPENDED',
      'DIRECT_DEBIT_MANDATE_REACTIVATED',
      'DIRECT_DEBIT_MANDATE_REVOKED',
      'DIRECT_DEBIT_MANDATE_SCAN_UPLOADED',
      'DIRECT_DEBIT_MANDATE_AUTHORIZATION_DOWNLOADED',
      'DIRECT_DEBIT_MANDATE_SIGNED_ELECTRONICALLY',
      // Spec 042, P2 : remises de prélèvements.
      'DIRECT_DEBIT_REMITTANCE_CREATED',
      'DIRECT_DEBIT_REMITTANCE_REFRESHED',
      'DIRECT_DEBIT_REMITTANCE_LINE_CANCELED',
      'DIRECT_DEBIT_REMITTANCE_VALIDATED',
      'DIRECT_DEBIT_REMITTANCE_PRENOTIFIED',
      'DIRECT_DEBIT_REMITTANCE_EXPORTED',
      'DIRECT_DEBIT_REMITTANCE_SUBMITTED',
      'DIRECT_DEBIT_REMITTANCE_CANCELED',
      // Spec 042, P3 : retour banque.
      'DIRECT_DEBIT_LINE_SETTLED',
      'DIRECT_DEBIT_LINE_REJECTED',
      'DIRECT_DEBIT_RETURN_IMPORTED',
      'DIRECT_DEBIT_MANDATE_AUTO_SUSPENDED',
      'SYNDIC_MEETING_JOINED',
      'SYNDIC_MEETING_VOTE_CAST',
      'SYNDIC_MEETING_ATTENDANCE_SET',
      'SYNDIC_MEETING_VOTE_OPENED',
      'SYNDIC_MEETING_VOTE_CLOSED',
      'SYNDIC_MEETING_LINK_ISSUED',
      'SYNDIC_MEETING_LINKS_REVOKED',
      'SYNDIC_MEETING_VISIO_TOKEN_ISSUED',
      'SYNDIC_MEETING_VISIO_SPEAK_GRANTED',
      'SYNDIC_MEETING_VISIO_SPEAK_REVOKED',
      'SYNDIC_MEETING_VISIO_PARTICIPANT_REMOVED',
      'SYNDIC_MEETING_VISIO_PARTICIPANT_MUTED',
      'SYNDIC_MEETING_VISIO_MEDIA_LOCKED',
      'SYNDIC_MEETING_VISIO_MEDIA_UNLOCKED',
      'SYNDIC_MEETING_RECORDING_STARTED',
      'SYNDIC_MEETING_RECORDING_STOPPED',
      'SYNDIC_MEETING_RECORDING_AVAILABLE',
      'SYNDIC_MEETING_RECORDING_DELETED',
      'SYNDIC_MEETING_RECORDING_ACCESSED',
      'SYNDIC_MEETING_CHAT_MESSAGE_HIDDEN',
      'SYNDIC_MEETING_CHAT_MESSAGE_RESTORED',
      'SYNDIC_MEETING_CHAT_PARTICIPANT_MUTED',
      'SYNDIC_MEETING_CHAT_PARTICIPANT_UNMUTED',
      'SYNDIC_MEETING_CHAT_OPENED',
      'SYNDIC_MEETING_CHAT_CLOSED',
      // Spec 048, lot Q : comptes de réception de l'agence.
      'RECEIVING_ACCOUNT_CREATED',
      'RECEIVING_ACCOUNT_UPDATED',
      'RECEIVING_ACCOUNT_DELETED',
      // Spec 050 : accès support du super-admin (jamais visible de l'agence).
      'IMPERSONATION_STARTED',
      'IMPERSONATION_ENDED',
      'IMPERSONATION_DENIED',
      'IMPERSONATION_REQUEST',
      // Profils d'utilisateurs créés par l'agence (lot 1) : ajoutés après la migration.
      'TENANT_ROLE_CREATED',
      'TENANT_ROLE_UPDATED',
      'TENANT_ROLE_DELETED',
      // Fin de bail et sortie du locataire (spec 053).
      'LEASE_EXIT_OPENED',
      'LEASE_EXIT_UPDATED',
      'LEASE_EXIT_STEP_UPDATED',
      'LEASE_EXIT_KEYS_HANDOVER',
      'LEASE_EXIT_FINAL_STATEMENT_LOCKED',
      'LEASE_EXIT_DEPOSIT_REFUND',
      'LEASE_EXIT_COMPLETED',
      'LEASE_EXIT_CANCELED',
      'LEASE_OCCUPANCY_INDEMNITY_ENABLED',
      'LEASE_OCCUPANCY_INDEMNITY_STOPPED',
      'LEASE_OCCUPANCY_INDEMNITY_REACTIVATED',
      'RENTAL_LEASE_ENDING_TERMS_UPDATED',
      'RENTAL_LEASE_ENDING_SETTINGS_UPDATED',
      // Lot R2 (spec 053).
      'RENTAL_LEASE_CLOSED',
      'RENTAL_LEASE_REOPENED',
      'RENTAL_LEASE_ARCHIVED',
      'RENTAL_LEASE_UNARCHIVED',
      'RENTAL_LEASE_DOSSIER_EXPORTED',
      'LEASE_NOTICE_SUBMITTED',
      'OWNER_INSTRUCTION_GIVEN',
      'LEASE_NOTICE_CREATED',
      'LEASE_NOTICE_UPDATED',
      'LEASE_NOTICE_NOTIFIED',
      'LEASE_NOTICE_CONTESTED',
      'LEASE_NOTICE_WITHDRAWN',
      'LEASE_NOTICE_EFFECT_APPLIED',
      'LEGAL_CASE_OPENED',
      'LEGAL_CASE_PHASE_CHANGED',
      'LEGAL_CASE_CLOSED',
      'LEGAL_CASE_OWNER_CONSENT_RECORDED',
      'PAYMENT_PLAN_CREATED',
      'PAYMENT_PLAN_DEFAULTED',
      'PAYMENT_PLAN_COMPLETED',
      'LEGAL_PARTNER_CREATED',
      'LEGAL_PARTNER_UPDATED',
      'LEGAL_PARTNER_DEACTIVATED'
    ];
    const fromCatalog = Object.fromEntries(
      Object.entries(AUDIT_CATALOG)
        .filter(([key]) => !postMigrationKeys.includes(key))
        .map(([key, e]) => [key, `${e.category}/${e.visibility}`])
    );
    // Clés RETIRÉES du catalogue après la migration : des marqueurs techniques
    // sortis du journal par la migration 20261007130000 (`notification_markers`).
    const removedAfterMigration = [
      'PATRIMOINE_LEASE_END_ALERT_SENT',
      'PATRIMOINE_LOAN_MATURITY_ALERT_SENT',
      'PATRIMOINE_WORK_UPCOMING_ALERT_SENT',
      'SYNDIC_MEETING_CONVOCATION_DELIVERY'
    ];
    for (const key of removedAfterMigration) {
      expect(fromSql).toHaveProperty(key);
      expect(AUDIT_CATALOG).not.toHaveProperty(key);
      delete fromSql[key];
    }
    expect(fromSql).toEqual(fromCatalog);
    for (const key of postMigrationKeys) {
      expect(AUDIT_CATALOG).toHaveProperty(key);
      expect(fromSql).not.toHaveProperty(key);
    }
  });
});
