import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { getNavigation } from '../../navigation/model';
import type { NavGroup } from '../../navigation/model';
import { requirementsFor } from '../../navigation/menu-catalog';
import { useFilteredNavigation } from '../../hooks/useMenuAccess';

/**
 * Spec 053 (fin de bail, congés, sortie, expulsion) : le groupe « Baux » du menu
 * collaborateur, ses exigences de droits et ses routes déclarées dans App.tsx.
 */
const nav = getNavigation().collaborateur;
const baux = nav.tree.find(group => group.key === 'baux') as NavGroup;
const leafKeys = (tree: NavGroup[]) => (tree.find(g => g.key === 'baux')?.children ?? []).map(leaf => leaf.key);

const NEW_KEYS = [
  'rental-lease-endings',
  'rental-notices',
  'rental-exits',
  'rental-legal-cases',
  'rental-legal-partners',
  'rental-lease-calendar',
  'rental-lease-indicators',
  'rental-lease-retention'
] as const;
const LITIGATION_KEYS = ['rental-legal-cases', 'rental-legal-partners'];

function visible(permissions: string[]): NavGroup[] {
  const { result } = renderHook(() =>
    useFilteredNavigation(nav, new Set<string>(), null, false, new Set(permissions), new Set<string>())
  );
  return result.current?.tree ?? [];
}

describe('menu Baux : fin de bail et contentieux', () => {
  it('« baux » est un groupe qui garde « Tous les baux » vers la liste existante', () => {
    expect(baux.children?.length).toBeGreaterThan(1);
    expect(baux.href).toBe('/tenant/:tenantId/rental/leases');
    expect(baux.children?.[0].href).toBe('/tenant/:tenantId/rental/leases');
  });

  it.each(NEW_KEYS)('%s : présente dans le groupe Baux', key => {
    expect(baux.children?.map(leaf => leaf.key)).toContain(key);
  });

  it.each(NEW_KEYS)('%s : exigence de droit déclarée', key => {
    const expected = LITIGATION_KEYS.includes(key)
      ? ['RENTAL_LITIGATION_VIEW']
      : key === 'rental-lease-retention'
        ? ['RENTAL_LEASES_ARCHIVE']
        : ['RENTAL_LEASES_VIEW'];
    expect(requirementsFor(key)).toEqual(expected);
  });

  it('chaque feuille du groupe a une exigence', () => {
    for (const leaf of baux.children ?? []) expect(requirementsFor(leaf.key).length).toBeGreaterThan(0);
  });

  it('conservation des baux : entrée de menu vers la page gardée par RENTAL_LEASES_ARCHIVE', () => {
    const leaf = (baux.children ?? []).find(l => l.key === 'rental-lease-retention');
    expect(leaf?.href).toBe('/tenant/:tenantId/rental/lease-retention');
  });

  it('conservation des baux : visible avec RENTAL_LEASES_ARCHIVE seul, cachée sans', () => {
    expect(leafKeys(visible(['RENTAL_LEASES_ARCHIVE']))).toContain('rental-lease-retention');
    expect(leafKeys(visible(['RENTAL_LEASES_VIEW']))).not.toContain('rental-lease-retention');
  });

  it('sans droit contentieux : les entrées contentieux sont cachées, les autres visibles', () => {
    const keys = leafKeys(visible(['RENTAL_LEASES_VIEW']));
    for (const key of LITIGATION_KEYS) expect(keys).not.toContain(key);
    expect(keys).toEqual(expect.arrayContaining(['rental-lease-endings', 'rental-notices', 'rental-exits']));
  });

  it('avec RENTAL_LITIGATION_VIEW : contentieux et intervenants visibles', () => {
    const keys = leafKeys(visible(['RENTAL_LEASES_VIEW', 'RENTAL_LITIGATION_VIEW']));
    expect(keys).toEqual(expect.arrayContaining(LITIGATION_KEYS));
  });

  it('sans aucun droit locatif : le groupe disparaît', () => {
    expect(visible(['PROPERTIES_VIEW']).map(g => g.key)).not.toContain('baux');
  });

  it('l’entrée de réglages « Fin de bail » existe et exige le droit de clôture', () => {
    const agence = nav.tree.flatMap(g => g.children ?? []).find(leaf => leaf.key === 'agence-lease-ending-settings');
    expect(agence?.href).toBe('/tenant/:tenantId/settings/fin-de-bail');
    expect(requirementsFor('agence-lease-ending-settings')).toEqual(['RENTAL_LEASES_ARCHIVE']);
  });
});

describe('menus des portails', () => {
  const all = getNavigation();
  const leaves = (id: 'proprietaire' | 'locataire') => all[id].tree.flatMap(g => [g, ...(g.children ?? [])]);

  it('propriétaire : Fins de bail et Procédures', () => {
    const hrefs = leaves('proprietaire').map(l => l.href);
    expect(hrefs).toContain('/owner/lease-endings');
    expect(hrefs).toContain('/owner/legal-cases');
  });

  it('locataire : Mon départ', () => {
    expect(leaves('locataire').map(l => l.href)).toContain('/tenant/lease-ending');
  });
});

describe('routes déclarées dans App.tsx', () => {
  const source = fs.readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'App.tsx'),
    'utf8'
  );

  const hrefs = [
    ...(baux.children ?? []).map(leaf => leaf.href),
    '/tenant/:tenantId/rental/lease-retention',
    '/tenant/:tenantId/rental/legal-cases/:caseId',
    '/tenant/:tenantId/settings/fin-de-bail'
  ];

  it.each(hrefs)('%s : route déclarée', href => {
    expect(source).toContain(`path="${href}"`);
  });

  it.each(['/tenant/lease-ending', '/owner/lease-endings', '/owner/legal-cases'])(
    '%s : route de portail déclarée',
    href => {
      const relative = href.replace(/^\/(tenant|owner)\//, '');
      expect(source).toContain(`path="${relative}"`);
    }
  );

  it('le calendrier et les indicateurs sont déclarés avant les routes à paramètre', () => {
    expect(source.indexOf('rental/lease-endings/calendar"')).toBeGreaterThan(-1);
    expect(source.indexOf('rental/lease-endings/calendar"')).toBeLessThan(
      source.indexOf('rental/legal-cases/:caseId"')
    );
  });
});
