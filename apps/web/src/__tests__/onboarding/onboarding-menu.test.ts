import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { getNavigation } from '../../navigation/model';
import { defaultMenuMap, menuKeyFor } from '../../navigation/menu-catalog';
import { particulierNavigation } from '../../navigation/particulier';
import { buildCrumbs } from '../../components/shell/Breadcrumbs';

/** « Objectifs de démarrage » : ouvert à tous les collaborateurs (groupe sans enfants, hors du groupe Agence). */

const ENTRY = menuKeyFor('collaborateur', 'demarrage');
const appSource = readFileSync(resolve(__dirname, '../../App.tsx'), 'utf-8');

describe('menu « Objectifs de démarrage »', () => {
  it('est un groupe sans enfants de la zone more, juste avant « Agence »', () => {
    const tree = getNavigation().collaborateur.tree;
    const index = tree.findIndex(group => group.key === 'demarrage');
    const groupe = tree[index];

    expect(index).toBeGreaterThan(-1);
    expect(tree[index + 1].key).toBe('agence');
    expect(groupe.href).toBe('/tenant/:tenantId/demarrage');
    expect(groupe.label).toBe('Objectifs de démarrage');
    expect(groupe.zone).toBe('more');
    expect(groupe.section).toBe('parametrage');
    expect(groupe.children ?? []).toHaveLength(0);
  });

  it('n’est plus une feuille du groupe Agence', () => {
    const agence = getNavigation().collaborateur.tree.find(group => group.key === 'agence');
    expect(agence?.children?.some(child => child.key === 'agence-onboarding')).toBe(false);
  });

  it('reste visible avec un rôle sans aucune permission d’administration', () => {
    expect(defaultMenuMap('collaborateur', new Set([]))[ENTRY]).toBe(true);
    expect(defaultMenuMap('collaborateur', new Set(['USERS_VIEW']))[ENTRY]).toBe(true);
  });

  it('existe aussi dans l’espace particulier, avant les paramètres', () => {
    const keys = particulierNavigation(getNavigation().collaborateur).tree.map(group => group.key);
    expect(keys.indexOf('demarrage')).toBeGreaterThan(-1);
    expect(keys.indexOf('demarrage')).toBe(keys.indexOf('particulier-parametres') - 1);
  });

  it('a un libellé de fil d’Ariane', () => {
    const crumbs = buildCrumbs('/tenant/87556173-fe8e-465e-a4e4-dc62c486698f/demarrage');
    expect(crumbs[crumbs.length - 1].label).toBe('Objectifs de démarrage');
  });

  it('la route n’exige aucune permission et la page est chargée en lazy', () => {
    expect(appSource).toMatch(/path="\/tenant\/:tenantId\/demarrage"\s+element=\{\s*<OnboardingPage \/>\s*\}/);
    expect(appSource).toMatch(
      /const OnboardingPage = lazy\(\(\) =>\s*import\([^)]*pages\/onboarding\/OnboardingPage'\)\)/
    );
    expect(appSource).not.toMatch(/^import .*OnboardingPage/m);
  });
});
