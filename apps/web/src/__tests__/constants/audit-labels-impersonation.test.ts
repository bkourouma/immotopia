import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { AUDIT_ACTION_LABELS_FR, getAuditActionLabelFr } from '../../constants/audit-labels';

/**
 * Journal de la plateforme : chaque clé d'audit de l'accès support déclarée
 * par l'API (`IMPERSONATION_*` du catalogue) a un libellé français, au lieu de
 * la clé brute.
 */

const CATALOG = readFileSync(resolve(__dirname, '../../../../../packages/api/src/types/audit-catalog.ts'), 'utf8');
const IMPERSONATION_KEYS = [
  ...new Set([...CATALOG.matchAll(/AuditActionKey\.(IMPERSONATION_[A-Z_]+)/g)].map(m => m[1]))
];

describe('Libellés d’audit de l’accès support', () => {
  it('le catalogue de l’API déclare bien des clés IMPERSONATION_*', () => {
    expect(IMPERSONATION_KEYS).toEqual(
      expect.arrayContaining([
        'IMPERSONATION_STARTED',
        'IMPERSONATION_ENDED',
        'IMPERSONATION_DENIED',
        'IMPERSONATION_REQUEST'
      ])
    );
  });

  it.each(IMPERSONATION_KEYS)('%s a un libellé français', key => {
    expect(AUDIT_ACTION_LABELS_FR[key]).toBeTruthy();
    expect(getAuditActionLabelFr(key)).not.toBe(key);
    expect(getAuditActionLabelFr(key)).toMatch(/accès support/);
  });
});
