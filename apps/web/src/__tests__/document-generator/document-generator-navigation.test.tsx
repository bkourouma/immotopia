import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import { getNavigation } from '../../navigation/model';
import type { NavGroup } from '../../navigation/model';
import { menuKeyFor, requirementsFor } from '../../navigation/menu-catalog';
import { featureForAgencyPath } from '../../navigation/route-features';
import { labelForSegment } from '../../navigation/route-labels';
import { buildCrumbs } from '../../components/shell/Breadcrumbs';
import { useFilteredNavigation } from '../../hooks/useMenuAccess';

/** Générateur de documents : entrée de menu, droit, fil d'Ariane et routes. */

const TENANT = '87556173-fe8e-465e-a4e4-dc62c486698f';
const nav = getNavigation().collaborateur;

function visible(permissions: string[], enabled: string[] = []): NavGroup[] {
  const { result } = renderHook(() =>
    useFilteredNavigation(nav, new Set<string>(), null, false, new Set(permissions), new Set(enabled))
  );
  return result.current!.tree;
}

describe('Générateur de documents — menu', () => {
  const entry = nav.tree.find(group => group.key === 'document-generator');

  it('est une entrée de premier niveau du collaborateur, zone « Plus », section Paramétrage', () => {
    expect(entry).toBeDefined();
    expect(entry).toMatchObject({
      label: 'Générateur de documents',
      zone: 'more',
      section: 'parametrage',
      href: '/tenant/:tenantId/document-generator'
    });
    expect(entry?.children).toBeUndefined();
  });

  it('précède « Documents » sans casser la contiguïté de la section Paramétrage', () => {
    const keys = nav.tree.map(group => group.key);
    expect(keys.indexOf('document-generator')).toBe(keys.indexOf('documents') - 1);
    const sections = nav.tree.map(group => group.section);
    const first = sections.indexOf('parametrage');
    const last = sections.lastIndexOf('parametrage');
    expect(sections.slice(first, last + 1).every(section => section === 'parametrage')).toBe(true);
  });

  it('l’entrée « Documents » > « Modèles de documents » reste intacte', () => {
    const documents = nav.tree.find(group => group.key === 'documents');
    expect(documents?.children?.map(leaf => leaf.key)).toEqual(['documents-templates']);
    expect(documents?.href).toBe('/tenant/:tenantId/documents/templates');
  });

  it('exige DOCUMENT_GENERATOR_USE par défaut', () => {
    expect(requirementsFor('document-generator')).toEqual(['DOCUMENT_GENERATOR_USE']);
  });

  it('est visible avec le droit, masquée sans', () => {
    expect(visible(['DOCUMENT_GENERATOR_USE']).map(g => g.key)).toContain('document-generator');
    expect(visible(['PROPERTIES_VIEW']).map(g => g.key)).not.toContain('document-generator');
  });

  it('une ouverture explicite du menu la rend visible sans le droit', () => {
    const key = menuKeyFor('collaborateur', 'document-generator');
    expect(visible(['PROPERTIES_VIEW'], [key]).map(g => g.key)).toContain('document-generator');
  });

  it('relève du socle : aucune fonctionnalité d’abonnement requise', () => {
    expect(entry?.feature).toBeUndefined();
    expect(featureForAgencyPath(`/tenant/${TENANT}/document-generator`)).toBeNull();
    expect(featureForAgencyPath(`/tenant/${TENANT}/document-generator/new/lease-habitation`)).toBeNull();
  });
});

describe('Générateur de documents — fil d’Ariane', () => {
  it('libellé du segment', () => {
    expect(labelForSegment('document-generator')).toBe('Générateur de documents');
    expect(labelForSegment('new', 'document-generator')).toBe('Nouveau document');
    expect(labelForSegment('new', 'properties')).toBe('Nouveau');
  });

  it('page du catalogue : un seul niveau', () => {
    expect(buildCrumbs(`/tenant/${TENANT}/document-generator`)).toEqual([
      { label: 'Générateur de documents', to: undefined }
    ]);
  });

  it('assistant : « Générateur de documents » (lien) › « Nouveau document » (page courante), clé de type absorbée', () => {
    expect(buildCrumbs(`/tenant/${TENANT}/document-generator/new/lease-habitation`)).toEqual([
      { label: 'Générateur de documents', to: `/tenant/${TENANT}/document-generator` },
      { label: 'Nouveau document', to: undefined }
    ]);
  });

  it('ne change pas les autres « new »', () => {
    expect(buildCrumbs(`/tenant/${TENANT}/properties/new`)).toEqual([
      { label: 'Propriétés', to: `/tenant/${TENANT}/properties` },
      { label: 'Nouveau', to: undefined }
    ]);
  });
});

describe('Générateur de documents — routes', () => {
  const app = readFileSync(resolve(__dirname, '../../App.tsx'), 'utf-8');

  it('déclare les deux routes lazy', () => {
    expect(app).toContain('path="/tenant/:tenantId/document-generator"');
    expect(app).toContain('path="/tenant/:tenantId/document-generator/new/:typeKey"');
    expect(app).toContain("'./pages/documents/generator/DocumentGeneratorPage'");
    expect(app).toContain("'./pages/documents/generator/DocumentGeneratorWizardPage'");
  });
});
