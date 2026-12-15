/**
 * Clés d'audit dédiées de la fin de bail (spec 053) et marque anti-doublon de
 * l'indemnité d'occupation : déclarées dans l'enum ET le catalogue, et plus aucun
 * service de sortie ou d'indemnité ne journalise sous la clé générique du bail.
 */
import * as fs from 'fs';
import * as path from 'path';
import { AuditActionKey } from '../../src/types/audit-types';
import { AUDIT_CATALOG } from '../../src/types/audit-catalog';
import { MARKER_KIND } from '../../src/lib/notification-markers';

const SRC = path.resolve(__dirname, '../../src');

const EXIT_KEYS = [
  'LEASE_EXIT_OPENED',
  'LEASE_EXIT_UPDATED',
  'LEASE_EXIT_STEP_UPDATED',
  'LEASE_EXIT_KEYS_HANDOVER',
  'LEASE_EXIT_FINAL_STATEMENT_LOCKED',
  'LEASE_EXIT_DEPOSIT_REFUND',
  'LEASE_EXIT_COMPLETED',
  'LEASE_EXIT_CANCELED'
];
const INDEMNITY_KEYS = [
  'LEASE_OCCUPANCY_INDEMNITY_ENABLED',
  'LEASE_OCCUPANCY_INDEMNITY_STOPPED',
  'LEASE_OCCUPANCY_INDEMNITY_REACTIVATED'
];

const R2_KEYS = [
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
const R2_CRITICAL = ['RENTAL_LEASE_CLOSED', 'RENTAL_LEASE_REOPENED'];

describe('clés d’audit de la fin de bail', () => {
  it.each([
    ...EXIT_KEYS,
    ...INDEMNITY_KEYS,
    'RENTAL_LEASE_ENDING_TERMS_UPDATED',
    'RENTAL_LEASE_ENDING_SETTINGS_UPDATED'
  ])('%s existe dans l’enum et dans le catalogue', key => {
    expect((AuditActionKey as Record<string, string>)[key]).toBe(key);
    expect(AUDIT_CATALOG).toHaveProperty(key);
  });

  it('classe les deux clés des réglages du lot 1', () => {
    expect(AUDIT_CATALOG[AuditActionKey.RENTAL_LEASE_ENDING_TERMS_UPDATED].category).toBe('DATA');
    expect(AUDIT_CATALOG[AuditActionKey.RENTAL_LEASE_ENDING_SETTINGS_UPDATED].category).toBe('SECURITY');
  });

  it('marque critiques la restitution du dépôt, le décompte verrouillé et la clôture de sortie', () => {
    for (const key of ['LEASE_EXIT_DEPOSIT_REFUND', 'LEASE_EXIT_FINAL_STATEMENT_LOCKED', 'LEASE_EXIT_COMPLETED']) {
      expect(AUDIT_CATALOG[key as AuditActionKey].critical).toBe(true);
    }
  });

  it.each(R2_KEYS)('%s (lot R2) existe dans l’enum et dans le catalogue', key => {
    expect((AuditActionKey as Record<string, string>)[key]).toBe(key);
    expect(AUDIT_CATALOG).toHaveProperty(key);
    expect(AUDIT_CATALOG[key as AuditActionKey].critical === true).toBe(R2_CRITICAL.includes(key));
  });

  it.each([
    'services/lease-exit-service.ts',
    'lib/lease-endings/exit/keys-handover.ts',
    'lib/lease-endings/exit/deposit-refund.ts',
    'lib/lease-endings/legal/occupancy-indemnity.ts'
  ])('%s n’utilise plus RENTAL_LEASE_UPDATED', file => {
    const text = fs.readFileSync(path.join(SRC, file), 'utf8');
    expect(text).not.toContain('RENTAL_LEASE_UPDATED');
  });

  it('déclare la marque du reste du mois de fin non facturable', () => {
    expect(MARKER_KIND.leaseIndemnityEndMonthUnbilled).toBe('LEASE_INDEMNITY_END_MONTH_UNBILLED');
  });
});
