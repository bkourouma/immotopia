/**
 * ImmoCopilot — lot « listes » : enregistrement des outils de listing, absence
 * de minimum de saisie, droits, modules d'abonnement et règle du prompt système.
 */
const mockPrisma = new Proxy(
  {},
  {
    get: () =>
      new Proxy(
        {},
        {
          get: () => mockPrismaCall
        }
      )
  }
);
const mockPrismaCall = jest.fn();

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/services/property-service', () => ({ listProperties: jest.fn() }));
jest.mock('../../src/services/rental-lease-service', () => ({ listLeases: jest.fn() }));

import { ForbiddenError } from '../../src/middleware/error-middleware';
import type { CopilotToolContext, CopilotToolDefinition } from '../../src/lib/ai/contracts';
import { buildSystemPrompt } from '../../src/lib/ai/system-prompt';
import { ALL_TOOLS, toolsForUser, type ToolFeature } from '../../src/lib/ai/tools/registry';
import { MAX_DISPLAY_ROWS } from '../../src/lib/ai/tools/tool-utils';

const NEW_TOOLS = [
  'list_contacts',
  'list_owners',
  'list_renters',
  'list_co_owners',
  'list_users',
  'list_suppliers',
  'list_general_meetings'
];
const SEARCH_COLLECTIONS = [
  'search_syndicates',
  'search_syndicate_lots',
  'search_sale_mandates',
  'search_construction_sites'
];
const LISTING = [...NEW_TOOLS, ...SEARCH_COLLECTIONS, 'search_properties', 'search_leases'];

const tool = (name: string): CopilotToolDefinition => {
  const found = ALL_TOOLS.find(t => t.name === name);
  if (!found) throw new Error(`outil ${name} absent`);
  return found;
};
const namesFor = (perms: string[], features?: ToolFeature[]) =>
  toolsForUser(perms, features)
    .map(t => t.name as string)
    .filter(name => LISTING.includes(name))
    .sort();

const ctx = (perms: string[]): CopilotToolContext => ({
  tenantId: 'tenant-a',
  userId: 'user-1',
  permissions: new Set(perms),
  requestId: 'req-1',
  conversationId: 'conv-1',
  signal: new AbortController().signal,
  seenLeaseIds: new Set()
});

beforeEach(() => jest.clearAllMocks());

describe('registre des outils de listing', () => {
  it('enregistre les 7 nouveaux outils et les 4 recherches de collection, en lecture, noms uniques', () => {
    const names = ALL_TOOLS.map(t => t.name as string);
    expect(new Set(names).size).toBe(names.length);
    for (const name of [...NEW_TOOLS, ...SEARCH_COLLECTIONS]) {
      expect(names).toContain(name);
      expect(tool(name).kind).toBe('read');
    }
  });

  it.each(LISTING)('%s : aucun minimum de saisie, limit plafonnée', name => {
    const definition = tool(name);
    expect(definition.inputSchema.safeParse({}).success).toBe(true);
    // search_leases n'a pas de q : seul {} est exigé pour lui (ses filtres vides sont acceptés ci-dessous).
    if (name !== 'search_leases') expect(definition.inputSchema.safeParse({ q: '' }).success).toBe(true);
    const json = definition.jsonSchema as {
      required?: string[];
      properties: Record<string, { maximum?: number }>;
    };
    expect(JSON.stringify(json)).not.toContain('minLength');
    expect(json.required ?? []).not.toContain('q');
    expect(json.properties.limit?.maximum).toBe(MAX_DISPLAY_ROWS);
  });

  it.each(LISTING)('%s : description sans minimum de caractères', name => {
    const { description } = tool(name);
    expect(description).toMatch(/SANS q|facultatif/i);
    expect(description).not.toMatch(/au moins 2 caract/i);
  });
});

describe('exposition selon permissions et abonnement', () => {
  it('sans permission : aucun outil de listing', () => {
    expect(namesFor([])).toEqual([]);
  });

  it('SYNDIC_VIEW seul', () => {
    expect(namesFor(['SYNDIC_VIEW'])).toEqual(
      ['search_syndicates', 'search_syndicate_lots', 'list_co_owners', 'list_general_meetings'].sort()
    );
  });

  it('CRM_CONTACTS_VIEW', () => {
    expect(namesFor(['CRM_CONTACTS_VIEW'])).toEqual(['list_contacts', 'list_owners', 'list_renters']);
  });

  it('USERS_VIEW', () => {
    expect(namesFor(['USERS_VIEW'])).toEqual(['list_users']);
  });

  it('FINANCE_ACCOUNTS_READ', () => {
    expect(namesFor(['FINANCE_ACCOUNTS_READ'])).toEqual(['list_suppliers', 'search_construction_sites']);
  });

  it('CRM_DEALS_VIEW', () => {
    expect(namesFor(['CRM_DEALS_VIEW'])).toEqual(['search_sale_mandates']);
  });

  it('le module SYNDIC conditionne ses outils', () => {
    const perms = ['SYNDIC_VIEW', 'CRM_CONTACTS_VIEW'];
    expect(namesFor(perms, ['CORE', 'RENTAL'])).toEqual(['list_contacts', 'list_owners', 'list_renters']);
    expect(namesFor(perms, ['CORE', 'SYNDIC'])).toContain('list_co_owners');
    expect(namesFor(perms, ['CORE', 'SYNDIC'])).toContain('list_general_meetings');
  });
});

describe('prompt système', () => {
  const names = (list: string[]) => list.map(name => ({ name }));
  const prompt = (list: string[]) => buildSystemPrompt('fr', names(list) as never);

  it('contient la règle de listage quand un outil de listing est exposé', () => {
    for (const name of ['list_contacts', 'search_syndicates', 'search_properties', 'search_leases']) {
      const text = prompt([name]);
      expect(text).toContain('SANS q');
      expect(text).toContain('JAMAIS');
    }
  });

  it('ne contient pas la règle quand aucun outil de collection n’est exposé', () => {
    const text = prompt(['rental_arrears', 'show_artifact']);
    expect(text).not.toContain('SANS q');
    expect(text).not.toContain('JAMAIS');
  });

  it('cite les capacités des nouveaux outils exposés, et seulement elles', () => {
    const text = prompt(NEW_TOOLS);
    for (const label of [
      'des contacts',
      'des propriétaires',
      'des locataires',
      'des copropriétaires',
      'des collaborateurs de l’agence',
      'des fournisseurs',
      'des assemblées générales'
    ]) {
      expect(text.replace(/'/g, '’')).toContain(label);
    }
    expect(prompt(['list_contacts'])).not.toContain('des fournisseurs');
  });

  it('ne cite que les collections exposées dans la règle de listage', () => {
    const text = prompt(['list_contacts']);
    expect(text).toContain('(contacts…)');
    expect(text).not.toMatch(/baux|fournisseurs/);
  });

  it('reste stable : même texte pour le même jeu d’outils', () => {
    expect(prompt(LISTING)).toBe(prompt(LISTING));
  });
});

describe('permission contrôlée avant tout accès base', () => {
  it.each(LISTING.filter(name => name !== 'search_properties' && name !== 'search_leases'))(
    '%s sans sa permission lève ForbiddenError sans appeler prisma',
    async name => {
      await expect(tool(name).execute({}, ctx([]))).rejects.toBeInstanceOf(ForbiddenError);
      expect(mockPrismaCall).not.toHaveBeenCalled();
    }
  );
});

describe('biens et baux : filtres vides acceptés', () => {
  it('search_properties accepte q, city vides et une page', () => {
    expect(tool('search_properties').inputSchema.safeParse({ q: '', city: '', page: 2 }).success).toBe(true);
  });

  it('search_leases accepte leaseNumber et renterName vides', () => {
    expect(tool('search_leases').inputSchema.safeParse({ leaseNumber: '', renterName: '' }).success).toBe(true);
  });
});
