import { describe, it, expect } from 'vitest';
import { getCopilotPageContext } from '../../components/copilot/copilot-page-context';
import { getCopilotSuggestions, getCopilotWelcome } from '../../components/copilot/copilot-suggestions';
import type { CopilotToolName } from '../../types/copilot';

const ALL: CopilotToolName[] = [
  'search_properties',
  'search_leases',
  'list_lease_documents',
  'list_property_documents',
  'propose_rental_document'
];

it('propose le catalogue au compte qui peut utiliser les jeux métier', () => {
  const path = '/tenant/t1/assistant';
  expect(getCopilotSuggestions(path, ['list_datasets']).map(item => item.text)).toEqual([
    'Quels jeux de données puis-je analyser ?'
  ]);
  expect(getCopilotSuggestions(path, ['search_properties']).map(item => item.id)).not.toContain('default-datasets');
});

describe('getCopilotPageContext', () => {
  it('transmet les filtres de liste reconnus sans la recherche libre ni la pagination', () => {
    expect(
      getCopilotPageContext(
        '/tenant/t1/rental/installments',
        '?status=PARTIAL&overdue=1&dueFrom=2026-10-01&q=Camille&page=3&token=prive'
      )
    ).toEqual({ currentPath: '/tenant/t1/rental/installments?status=PARTIAL&overdue=1&dueFrom=2026-10-01' });
    expect(
      getCopilotPageContext('/tenant/t1/rental/payments', '?receivedFrom=2026-09-01&receivedTo=2026-09-30')
    ).toEqual({
      currentPath: '/tenant/t1/rental/payments?receivedFrom=2026-09-01&receivedTo=2026-09-30'
    });
    expect(getCopilotPageContext('/tenant/t1/dashboard', '?status=ACTIVE')).toEqual({
      currentPath: '/tenant/t1/dashboard'
    });
  });

  it('reconnaît la fiche bien', () => {
    expect(getCopilotPageContext('/tenant/t1/properties/p1')).toEqual({
      currentPath: '/tenant/t1/properties/p1',
      activeEntityType: 'PROPERTY',
      activeEntityId: 'p1'
    });
  });

  it('reconnaît la fiche bail', () => {
    expect(getCopilotPageContext('/tenant/t1/rental/leases/l9')).toMatchObject({
      activeEntityType: 'LEASE',
      activeEntityId: 'l9'
    });
  });

  it('ne fixe pas d’entité ailleurs ni sur « new »', () => {
    expect(getCopilotPageContext('/tenant/t1/dashboard')).toEqual({ currentPath: '/tenant/t1/dashboard' });
    expect(getCopilotPageContext('/tenant/t1/properties/new').activeEntityType).toBeUndefined();
  });
});

describe('getCopilotSuggestions', () => {
  it('propose le bilan locatif seulement avec l’outil autorisé', () => {
    expect(getCopilotSuggestions('/tenant/t1/assistant', ['rental_monthly_review'])).toEqual([
      expect.objectContaining({ id: 'default-monthly-review', requires: 'rental_monthly_review' })
    ]);
    expect(getCopilotSuggestions('/tenant/t1/rental', ['rental_due_comparison'])).toEqual([]);
  });
  it('propose la prévision des encaissements seulement avec l’outil autorisé', () => {
    for (const [path, id] of [
      ['/tenant/t1/assistant', 'default-forecast'],
      ['/tenant/t1/rental', 'rental-forecast']
    ]) {
      expect(getCopilotSuggestions(path, ['rental_forecast'])).toEqual([
        { id, text: 'Prévision des encaissements locatifs des 12 prochains mois', requires: 'rental_forecast' }
      ]);
      expect(getCopilotSuggestions(path, ['rental_monthly_review']).map(s => s.id)).not.toContain(id);
    }
  });

  it('propose des actions de bail sur la fiche bail', () => {
    const ids = getCopilotSuggestions('/tenant/t1/rental/leases/l1', ALL).map(s => s.id);
    expect(ids).toEqual(['lease-receipt', 'lease-statement', 'lease-documents']);
  });

  it('filtre selon status.tools', () => {
    const list = getCopilotSuggestions('/tenant/t1/rental/leases/l1', ['list_lease_documents']);
    expect(list.map(s => s.id)).toEqual(['lease-documents']);
  });

  it('renvoie une liste vide sans outil', () => {
    expect(getCopilotSuggestions('/tenant/t1/properties/p1', [])).toEqual([]);
  });

  it('propose les suggestions par défaut ailleurs', () => {
    expect(getCopilotSuggestions('/tenant/t1/dashboard', ['search_properties']).map(s => s.id)).toEqual([
      'default-properties'
    ]);
  });
});

describe('suggestions complètes', () => {
  it("n'en propose aucune inachevée (points de suspension)", () => {
    for (const path of [
      '/tenant/t1/rental',
      '/tenant/t1/dashboard',
      '/tenant/t1/properties/p1',
      '/tenant/t1/rental/leases/l1'
    ]) {
      for (const s of getCopilotSuggestions(path, ALL)) expect(s.text).not.toMatch(/…|\.\.\./);
    }
  });
});

describe('getCopilotWelcome', () => {
  it('cite tout avec tous les outils', () => {
    expect(getCopilotWelcome(ALL)).toBe('Posez une question sur vos biens, vos baux ou vos documents.');
  });

  it('ne cite pas les baux sans outil de gestion locative (pack sans RENTAL)', () => {
    const text = getCopilotWelcome(['search_properties', 'list_property_documents']);
    expect(text).toBe('Posez une question sur vos biens ou vos documents.');
    expect(text).not.toMatch(/bail|baux/);
  });

  it('reste neutre sans outil', () => {
    expect(getCopilotWelcome([])).not.toMatch(/bien|bail|baux|document/);
  });
});
