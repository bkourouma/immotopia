import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  AUDIT_ACTION_LABELS_FR,
  AUDIT_ENTITY_TYPE_LABELS_FR,
  getAuditActionLabelFr,
  getAuditEntityTypeLabelFr
} from '../../constants/audit-labels';

/**
 * Journal d'activité : chaque action et chaque type d'entité de la fin de bail
 * (spec 053) a un libellé français, au lieu de la clé brute.
 */

const AUDIT_TYPES = readFileSync(resolve(__dirname, '../../../../../packages/api/src/types/audit-types.ts'), 'utf8');

const FIN_DE_BAIL_ACTION_KEYS = [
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

const FIN_DE_BAIL_ENTITY_TYPES = [
  'LEASE_EXIT',
  'LEASE_NOTICE',
  'LEGAL_CASE',
  'RENTAL_PAYMENT_PLAN',
  'LEGAL_PARTNER',
  'RENTAL_LEASE_ENDING_TERMS_BULK',
  'RENTAL_LEASE_ENDING_SETTINGS'
];

describe('Libellés d’audit de la fin de bail', () => {
  it.each(FIN_DE_BAIL_ACTION_KEYS)('%s est bien déclarée par l’API', key => {
    expect(AUDIT_TYPES).toContain(`${key} = '${key}'`);
  });

  it.each(FIN_DE_BAIL_ACTION_KEYS)('%s a un libellé français', key => {
    expect(AUDIT_ACTION_LABELS_FR[key]).toBeTruthy();
    expect(getAuditActionLabelFr(key)).not.toBe(key);
  });

  it.each(FIN_DE_BAIL_ENTITY_TYPES)('le type d’entité %s a un libellé français', type => {
    expect(AUDIT_ENTITY_TYPE_LABELS_FR[type]).toBeTruthy();
    expect(getAuditEntityTypeLabelFr(type)).not.toBe(type);
  });
});
