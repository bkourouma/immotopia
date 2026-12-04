import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildCrumbs } from '../../components/shell/Breadcrumbs';

/**
 * Chaque lien du fil d'Ariane doit mener à un écran routé.
 *
 * Le fil est dérivé de l'adresse, segment par segment : un segment
 * intermédiaire sans route (`/tenant/<id>/rental`) donnait un lien vers
 * « Cette page n'existe pas ». On confronte ici les liens produits pour
 * chaque route d'agence déclarée dans `App.tsx` à la liste de ces routes.
 */
const appSource = readFileSync(resolve(__dirname, '../../App.tsx'), 'utf-8');
const routes = Array.from(appSource.matchAll(/path="(\/tenant\/:tenantId\/[^"]*)"/g), m => m[1]);

const TENANT_ID = '87556173-fe8e-465e-a4e4-dc62c486698f';
const SAMPLE_ID = 'ac984b51-bd75-40c3-b3b2-c528e79b992f';

function toRegex(route: string): RegExp {
  // React Router : `section/*` sert aussi `section` lui-même.
  const splat = route.endsWith('/*');
  const body = (splat ? route.slice(0, -2) : route)
    .split('/')
    .map(s => (s.startsWith(':') ? '[^/]+' : s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    .join('/');
  return new RegExp(`^${body}${splat ? '(/.*)?' : ''}$`);
}
const routeRegexes = routes.map(toRegex);

function concrete(route: string): string {
  return route
    .replace(':tenantId', TENANT_ID)
    .replace(/:[A-Za-z]+/g, SAMPLE_ID)
    .replace(/\/\*$/, '');
}

describe("Fil d'Ariane — chaque lien mène à un écran routé", () => {
  it('la liste des routes est lue', () => {
    expect(routes.length).toBeGreaterThan(50);
  });

  it.each(routes.filter(r => !r.endsWith('/*')))('%s', route => {
    const broken = buildCrumbs(concrete(route))
      .map(c => c.to)
      .filter((to): to is string => typeof to === 'string' && to.startsWith(`/tenant/${TENANT_ID}`))
      .filter(to => !routeRegexes.some(re => re.test(to)));
    expect(broken).toEqual([]);
  });

  it('fiche de bail : « Gestion locative » mène à la liste des baux', () => {
    const crumbs = buildCrumbs(`/tenant/${TENANT_ID}/rental/leases/${SAMPLE_ID}`);
    expect(crumbs[0]).toEqual({ label: 'Gestion locative', to: `/tenant/${TENANT_ID}/rental/leases` });
  });

  it('objectifs de démarrage : un seul élément « Objectifs de démarrage », sans lien', () => {
    expect(buildCrumbs(`/tenant/${TENANT_ID}/demarrage`)).toEqual([{ label: 'Objectifs de démarrage', to: undefined }]);
  });

  it('section sans écran naturel : le libellé reste, sans lien', () => {
    const crumbs = buildCrumbs(`/tenant/${TENANT_ID}/finance/salaires`);
    expect(crumbs[0].to).toBeUndefined();
  });
});
