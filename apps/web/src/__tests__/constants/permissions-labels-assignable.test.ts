import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { getPermissionGroupLabelFr, getPermissionLabelFr } from '../../constants/permissions-labels';
import { permissionPrefix } from '../../components/tenant/RolePermissionPicker';

/**
 * Droits qu'une agence peut cocher dans un profil : ceux du profil standard
 * TENANT_ADMIN (seeds `packages/api/prisma/seeds/*-permissions-seed.ts` et
 * migrations qui ajoutent des permissions), moins `NON_ASSIGNABLE_PERMISSION_KEYS`
 * et toute clé `PLATFORM_*` (voir `packages/api/src/lib/rbac/tenant-roles.ts`).
 */
const ASSIGNABLE_KEYS = [
  'TENANT_SETTINGS_VIEW',
  'TENANT_SETTINGS_EDIT',
  'TENANT_AUDIT_VIEW',
  'TENANT_NOTIFICATIONS_ADMIN',
  'USERS_VIEW',
  'BILLING_VIEW',
  'CRM_CONTACTS_VIEW',
  'CRM_CONTACTS_CREATE',
  'CRM_CONTACTS_EDIT',
  'CRM_CONTACTS_ARCHIVE',
  'CRM_DEALS_VIEW',
  'CRM_DEALS_CREATE',
  'CRM_DEALS_EDIT',
  'CRM_DEALS_STAGE_CHANGE',
  'CRM_ACTIVITIES_VIEW',
  'CRM_ACTIVITIES_CREATE',
  'CRM_APPOINTMENTS_VIEW',
  'CRM_APPOINTMENTS_CREATE',
  'CRM_APPOINTMENTS_EDIT',
  'CRM_MATCHING_RUN',
  'CRM_MATCHING_VIEW',
  'PROPERTIES_VIEW',
  'PROPERTIES_CREATE',
  'PROPERTIES_EDIT',
  'PROPERTIES_DELETE',
  'PROPERTIES_PUBLISH',
  'PROPERTIES_MATCH',
  'PROPERTIES_VISITS_SCHEDULE',
  'RENTAL_LEASES_VIEW',
  'RENTAL_LEASES_CREATE',
  'RENTAL_LEASES_EDIT',
  'RENTAL_LEASES_ARCHIVE',
  'RENTAL_LITIGATION_VIEW',
  'RENTAL_LITIGATION_MANAGE',
  'RENTAL_INSTALLMENTS_VIEW',
  'RENTAL_INSTALLMENTS_GENERATE',
  'RENTAL_PAYMENTS_VIEW',
  'RENTAL_PAYMENTS_CREATE',
  'RENTAL_PAYMENTS_ALLOCATE',
  'RENTAL_DIRECT_DEBIT_VIEW',
  'RENTAL_DIRECT_DEBIT_MANAGE',
  'RENTAL_PENALTIES_VIEW',
  'RENTAL_PENALTIES_CALCULATE',
  'RENTAL_PENALTIES_EDIT',
  'RENTAL_DEPOSITS_VIEW',
  'RENTAL_DEPOSITS_CREATE',
  'RENTAL_DEPOSITS_EDIT',
  'RENTAL_DOCUMENTS_VIEW',
  'RENTAL_DOCUMENTS_GENERATE',
  'RENTAL_DOCUMENTS_EDIT',
  'MAINTENANCE_TENANT',
  'MAINTENANCE_ADMIN',
  'COMMUNICATION_VIEW',
  'FINANCE_ACCOUNTS_READ',
  'FINANCE_REPORTS_READ',
  'FINANCE_DOCUMENTS_CREATE',
  'FINANCE_DOCUMENTS_VALIDATE',
  'FINANCE_SITES_MANAGE',
  'FINANCE_SITE_PROGRESS_RECORD',
  'FINANCE_SETTINGS_MANAGE',
  'STOCK_VIEW',
  'STOCK_VALUES_VIEW',
  'STOCK_RECEIVE',
  'STOCK_ISSUE',
  'STOCK_TRANSFER',
  'STOCK_COUNT',
  'STOCK_TAKERS_MANAGE',
  'STOCK_COUNT_VALIDATE',
  'STOCK_DISPOSE',
  'STOCK_ALERTS_VIEW',
  'SYNDIC_VIEW',
  'SYNDIC_CREATE',
  'SYNDIC_EDIT',
  'SYNDIC_DIRECT_DEBIT_VIEW',
  'SYNDIC_DIRECT_DEBIT_MANAGE',
  'OWNER_STATEMENTS_VIEW',
  'OWNER_STATEMENTS_EDIT'
] as const;

const LOCALES_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'i18n', 'locales');

function loadCatalog(language: 'en' | 'ar'): Record<string, string> {
  const dir = path.join(LOCALES_DIR, language);
  const merged: Record<string, string> = {};
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith('.json') || file.endsWith('.orphans.json')) continue;
    const content = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) as Record<string, string>;
    for (const [key, value] of Object.entries(content)) {
      if (typeof value === 'string' && value.trim() !== '') merged[key] = value;
    }
  }
  return merged;
}

/** Mots français identiques en anglais : seule exception tolérée à « traduction différente ». */
const SAME_IN_ENGLISH = new Set(['Finance', 'Communication', 'Maintenance']);

describe('droits attribuables à un profil : libellés, descriptions et groupes', () => {
  it('contrôle des clés uniques', () => {
    expect(new Set(ASSIGNABLE_KEYS).size).toBe(ASSIGNABLE_KEYS.length);
  });

  it.each(ASSIGNABLE_KEYS)('%s : libellé, description et groupe lisibles', key => {
    const { label, description } = getPermissionLabelFr(key, null);
    expect(label).not.toBe(key);
    expect(label.trim()).not.toBe('');
    expect(description.trim()).not.toBe('');
    expect(description).not.toBe('Aucune description.');

    const prefix = permissionPrefix(key);
    const group = getPermissionGroupLabelFr(prefix);
    expect(group).not.toBe(prefix);
    expect(group).not.toMatch(/^[A-Z0-9_]+$/);
  });

  it('le libellé du web prime sur la description stockée côté serveur', () => {
    const { description } = getPermissionLabelFr('SYNDIC_VIEW', 'Consulter le module Syndic (coproprietes)');
    expect(description).toBe('Consulter les copropriétés, lots, appels de charges, finances et assemblées générales.');
  });

  for (const language of ['en', 'ar'] as const) {
    it(`${language} : chaque texte affiché a une traduction`, () => {
      const catalog = loadCatalog(language);
      const texts = new Set<string>();
      for (const key of ASSIGNABLE_KEYS) {
        const { label, description } = getPermissionLabelFr(key, null);
        texts.add(label);
        texts.add(description);
        texts.add(getPermissionGroupLabelFr(permissionPrefix(key)));
      }
      const missing = [...texts].filter(text => !catalog[text]);
      expect(missing).toEqual([]);
      const untranslated = [...texts].filter(
        text => catalog[text] === text && !(language === 'en' && SAME_IN_ENGLISH.has(text))
      );
      expect(untranslated).toEqual([]);
    });
  }
});
