import { describe, it, expect } from 'vitest';
import { copilotToolLabel } from '../../components/copilot/copilot-labels';
import type { CopilotToolName } from '../../types/copilot';

const TOOLS: CopilotToolName[] = [
  'search_properties',
  'search_syndicates',
  'search_syndicate_lots',
  'search_sale_mandates',
  'search_construction_sites',
  'search_leases',
  'rental_forecast',
  'list_lease_documents',
  'list_property_documents',
  'propose_rental_document',
  'show_artifact',
  'list_capabilities',
  'call_read',
  'list_contacts',
  'list_owners',
  'list_renters',
  'list_co_owners',
  'list_users',
  'list_suppliers',
  'list_general_meetings',
  'describe_data',
  'query_data'
];

describe('copilotToolLabel', () => {
  it.each(TOOLS)('%s a un libellé d’état lisible, jamais le nom technique', tool => {
    const label = copilotToolLabel(tool);
    expect(label.length).toBeGreaterThan(3);
    expect(label).not.toContain('_');
  });

  it('nomme la couche de données', () => {
    expect(copilotToolLabel('describe_data')).toBe('Description des données');
    expect(copilotToolLabel('query_data')).toBe('Interrogation des données');
  });

  it('dit que la passerelle consulte seulement', () => {
    expect(copilotToolLabel('call_read')).toBe('Consultation d’une donnée');
    expect(copilotToolLabel('list_capabilities')).toBe('Recherche dans les consultations disponibles');
  });
});
