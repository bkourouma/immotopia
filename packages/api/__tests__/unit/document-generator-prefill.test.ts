/** Générateur de documents : contexte de préremplissage et valeurs préremplies (lot 0). */
const tenantFindUnique = jest.fn();
const userFindUnique = jest.fn();

jest.mock('../../src/utils/database', () => ({
  prisma: {
    tenant: { findUnique: (...a: any[]) => tenantFindUnique(...a) },
    user: { findUnique: (...a: any[]) => userFindUnique(...a) }
  }
}));

import { BadRequestError } from '../../src/middleware/error-middleware';
import {
  SUPPORTED_PREFILL_PATHS,
  buildGeneratorContext,
  computePrefill,
  getPath
} from '../../src/services/document-generator/prefill';
import type { DocumentDefinition, ResolvedEntities } from '../../src/services/document-generator/types';

const TENANT = 'tenant-a';
const ACTOR = { userId: 'u-1', tenantId: TENANT };

const tenantRow = {
  name: 'Alliance Immo',
  legalName: 'Alliance Immo SARL',
  address: 'Cocody, Rue 12',
  city: 'Abidjan',
  country: 'Côte d’Ivoire',
  contactPhone: '+225 01 02 03 04',
  contactEmail: 'contact@alliance.ci',
  financeSettings: { taxpayerNumber: 'CC-123' }
};

const resolved: ResolvedEntities = {
  property: {
    kind: 'property',
    id: 'p-1',
    record: {
      id: 'p-1',
      title: 'Villa Les Palmiers',
      internalReference: 'PROP-001',
      address: 'Rue des Jardins',
      locationZone: null,
      propertyType: 'MAISON_VILLA',
      surfaceArea: 120.5,
      rooms: 5
    }
  },
  lease: {
    kind: 'lease',
    id: 'l-1',
    record: {
      id: 'l-1',
      lease_number: 'B-2026-001',
      status: 'ACTIVE',
      start_date: new Date('2026-01-01T00:00:00.000Z'),
      end_date: null,
      currency: 'FCFA',
      due_day_of_month: 5,
      rent_amount: { toString: () => '250000.00' }, // façon Decimal
      service_charge_amount: 0,
      security_deposit_amount: '500000',
      property_id: 'p-1',
      primaryRenter: {
        id: 'tc-1',
        details: { crmContactId: 'crm-1' },
        user: { fullName: 'Compte Locataire', email: 'compte@x.ci' }
      },
      ownerClient: null,
      renterCrm: {
        id: 'crm-1',
        firstName: 'Awa',
        lastName: 'Traoré',
        legalName: null,
        email: 'awa@x.ci',
        phonePrimary: '+225 07 00 00 00',
        address: 'Marcory',
        district: null,
        city: 'Abidjan'
      },
      ownerCrm: null
    }
  }
};

beforeEach(() => {
  jest.resetAllMocks();
  tenantFindUnique.mockResolvedValue(tenantRow);
  userFindUnique.mockResolvedValue({ fullName: 'Agent Zéro', email: 'agent@alliance.ci' });
});

describe('getPath', () => {
  const tree = { a: { b: { c: 7 }, list: [{ n: 'x' }], nul: null, empty: '' }, n: 0 };

  it('lit un chemin pointé, y compris dans un tableau et la valeur 0', () => {
    expect(getPath(tree, 'a.b.c')).toBe(7);
    expect(getPath(tree, 'a.list.0.n')).toBe('x');
    expect(getPath(tree, 'n')).toBe(0);
    expect(getPath(tree, 'a.empty')).toBe('');
  });

  it('undefined quand un maillon manque, vaut null ou que le chemin est invalide', () => {
    expect(getPath(tree, 'a.x.y')).toBeUndefined();
    expect(getPath(tree, 'a.nul')).toBeUndefined();
    expect(getPath(tree, 'a.nul.z')).toBeUndefined();
    expect(getPath(tree, '')).toBeUndefined();
    expect(getPath(tree, 'a..b')).toBeUndefined();
    expect(getPath(undefined, 'a')).toBeUndefined();
    expect(getPath('texte', 'length')).toBeUndefined();
  });

  it('ne lit que les propriétés propres (pas de prototype)', () => {
    expect(getPath(tree, '__proto__')).toBeUndefined();
    expect(getPath(tree, 'a.constructor')).toBeUndefined();
    expect(getPath({}, 'toString')).toBeUndefined();
  });
});

describe('buildGeneratorContext', () => {
  it('construit today, agency, actor et une racine par entité, valeurs prêtes à afficher', async () => {
    const ctx = await buildGeneratorContext(TENANT, resolved, ACTOR);

    expect(ctx.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(ctx.agency).toEqual({
      name: 'Alliance Immo',
      legalName: 'Alliance Immo SARL',
      address: 'Cocody, Rue 12, Abidjan, Côte d’Ivoire',
      city: 'Abidjan',
      phone: '+225 01 02 03 04',
      email: 'contact@alliance.ci',
      taxId: 'CC-123'
    });
    expect(ctx.actor).toEqual({ fullName: 'Agent Zéro', email: 'agent@alliance.ci' });

    expect(ctx.property).toEqual({
      id: 'p-1',
      title: 'Villa Les Palmiers',
      reference: 'PROP-001',
      address: 'Rue des Jardins',
      type: 'Maison / Villa',
      surface: 120.5,
      rooms: 5
    });
    expect(ctx.lease).toEqual({
      id: 'l-1',
      number: 'B-2026-001',
      status: 'Actif',
      startDate: '2026-01-01',
      rentAmount: 250000,
      serviceChargeAmount: 0,
      securityDepositAmount: 500000,
      currency: 'FCFA',
      dueDay: 5,
      renterName: 'Awa Traoré',
      renterPhone: '+225 07 00 00 00',
      renterEmail: 'awa@x.ci',
      renterAddress: 'Marcory, Abidjan'
    });
  });

  it('champ vide = clé absente (jamais null/undefined/chaîne vide) et racine non résolue = absente', async () => {
    const ctx = await buildGeneratorContext(TENANT, resolved, ACTOR);
    expect(Object.keys(ctx.property as object)).not.toContain('zone');
    expect(Object.keys(ctx.lease as object)).not.toContain('endDate');
    expect(Object.keys(ctx.lease as object)).not.toContain('ownerName');
    expect(ctx).not.toHaveProperty('contact');
    expect(getPath(ctx, 'lease.endDate')).toBeUndefined();
    const flat = JSON.stringify(ctx);
    expect(flat).not.toMatch(/null|undefined|"—"/);
  });

  it('aucun objet Prisma brut : pas de passwordHash, pas de Date, pas de Decimal', async () => {
    const withUser: ResolvedEntities = {
      ...resolved,
      user: {
        kind: 'user',
        id: 'u-2',
        record: { id: 'u-2', fullName: 'Désigné', email: 'd@x.ci', passwordHash: 'SECRET' }
      }
    };
    const ctx = await buildGeneratorContext(TENANT, withUser, ACTOR);
    expect(ctx.user).toEqual({ id: 'u-2', fullName: 'Désigné', email: 'd@x.ci' });
    const json = JSON.stringify(ctx);
    expect(json).not.toMatch(/passwordHash|SECRET/);
    expect(userFindUnique.mock.calls[0][0].select).toEqual({ fullName: true, email: true });
    const walk = (value: unknown) => {
      if (value instanceof Date) throw new Error('Date brute dans le contexte');
      if (value && typeof value === 'object') Object.values(value).forEach(walk);
    };
    walk(ctx);
  });

  it('client sans fiche CRM : nom et e-mail de l’utilisateur, coordonnées de details', async () => {
    const ctx = await buildGeneratorContext(
      TENANT,
      {
        owner: {
          kind: 'owner',
          id: 'o-1',
          record: {
            id: 'o-1',
            details: { phone: '+225 05', address: 'Plateau' },
            user: { fullName: 'Kofi', email: 'k@x.ci' },
            crm: null
          }
        }
      },
      ACTOR
    );
    expect(ctx.owner).toEqual({ id: 'o-1', fullName: 'Kofi', phone: '+225 05', email: 'k@x.ci', address: 'Plateau' });
  });

  it('copropriétaire : lotLabel liste les lots avec leur copropriété', async () => {
    const ctx = await buildGeneratorContext(
      TENANT,
      {
        coOwner: {
          kind: 'coOwner',
          id: 'co-1',
          record: {
            id: 'co-1',
            firstName: 'Ama',
            lastName: 'Koné',
            email: 'ama@x.ci',
            lots: [
              { lotNumber: 'A12', syndicateId: 's', syndicate: { name: 'Résidence Soleil' } },
              { lotNumber: 'P3', syndicateId: 's', syndicate: { name: 'Résidence Soleil' } }
            ]
          }
        }
      },
      ACTOR
    );
    expect((ctx.coOwner as any).lotLabel).toBe('Lot A12 (Résidence Soleil), Lot P3 (Résidence Soleil)');
    expect((ctx.coOwner as any).fullName).toBe('Ama Koné');
  });

  it("refuse un acteur d'une autre agence que celle demandée", async () => {
    await expect(buildGeneratorContext(TENANT, resolved, { userId: 'u', tenantId: 'autre' })).rejects.toBeInstanceOf(
      BadRequestError
    );
    expect(tenantFindUnique).not.toHaveBeenCalled();
  });

  it("lit l'agence demandée uniquement", async () => {
    await buildGeneratorContext(TENANT, {}, ACTOR);
    expect(tenantFindUnique.mock.calls[0][0].where).toEqual({ id: TENANT });
  });
});

describe('computePrefill', () => {
  const def = {
    key: 'k',
    categoryKey: 'locatif',
    label: 'Préavis',
    description: '',
    keywords: [],
    requiredPermission: 'P',
    formats: ['pdf'],
    source: 'engine',
    template: { title: 't', sections: [] },
    steps: [
      { kind: 'entity', key: 'property', entity: 'property', label: 'Bien', required: true },
      { kind: 'entity', key: 'lease', entity: 'lease', label: 'Bail', required: true },
      { kind: 'entity', key: 'vendor', entity: 'vendor', label: 'Prestataire', required: false },
      {
        kind: 'form',
        key: 'form',
        label: 'Saisie',
        fields: [
          { key: 'rent', label: 'Loyer', type: 'money', prefill: 'lease.rentAmount' },
          { key: 'rentAsText', label: 'Loyer texte', type: 'text', prefill: 'lease.rentAmount' },
          { key: 'start', label: 'Début', type: 'date', prefill: 'lease.startDate' },
          { key: 'end', label: 'Fin', type: 'date', prefill: 'lease.endDate' },
          { key: 'endDefault', label: 'Fin (défaut)', type: 'text', prefill: 'lease.endDate', default: 'à définir' },
          { key: 'renter', label: 'Locataire', type: 'text', prefill: 'lease.renterName' },
          { key: 'rooms', label: 'Pièces', type: 'number', prefill: 'property.rooms' },
          { key: 'due', label: 'Jour', type: 'text', prefill: 'lease.dueDay' },
          { key: 'bad', label: 'Mauvais', type: 'number', prefill: 'lease.renterName' },
          { key: 'zone', label: 'Zone', type: 'text', prefill: 'property.zone' },
          { key: 'free', label: 'Libre', type: 'text' },
          {
            key: 'status',
            label: 'Statut',
            type: 'select',
            prefill: 'lease.status',
            options: [{ value: 'Actif', label: 'Bail actif' }]
          },
          {
            key: 'statusKo',
            label: 'Statut 2',
            type: 'select',
            prefill: 'lease.renterName',
            options: [{ value: 'Actif', label: 'x' }]
          }
        ]
      }
    ]
  } as unknown as DocumentDefinition;

  it('convertit selon le type du champ, omet les clés sans donnée, applique le défaut', async () => {
    const ctx = await buildGeneratorContext(TENANT, resolved, ACTOR);
    const { values } = computePrefill(def, ctx);

    expect(values).toEqual({
      rent: 250000,
      rentAsText: '250000',
      start: '2026-01-01',
      endDefault: 'à définir',
      renter: 'Awa Traoré',
      rooms: 5,
      due: '5',
      status: 'Actif'
    });
    for (const absent of ['end', 'bad', 'zone', 'free', 'statusKo']) expect(values).not.toHaveProperty(absent);
    expect(typeof values.rent).toBe('number');
  });

  it('résumé : une ligne par étape entité renseignée (pas pour les étapes vides), puis les valeurs formatées', async () => {
    const ctx = await buildGeneratorContext(TENANT, resolved, ACTOR);
    const { summary } = computePrefill(def, ctx);

    expect(summary.slice(0, 2)).toEqual([
      { label: 'Bien', value: 'Villa Les Palmiers' },
      { label: 'Bail', value: 'B-2026-001 — Awa Traoré' }
    ]);
    expect(summary.find(line => line.label === 'Prestataire')).toBeUndefined();
    expect(summary).toContainEqual({ label: 'Loyer', value: '250 000 FCFA' });
    expect(summary).toContainEqual({ label: 'Début', value: '01/01/2026' });
    expect(summary).toContainEqual({ label: 'Statut', value: 'Bail actif' });
  });

  it('sans aucune entité : valeurs vides hors défauts, résumé vide', () => {
    const { values, summary } = computePrefill(def, { today: '2026-12-15' });
    expect(values).toEqual({ endDefault: 'à définir' });
    expect(summary).toEqual([{ label: 'Fin (défaut)', value: 'à définir' }]);
  });
});

describe('SUPPORTED_PREFILL_PATHS', () => {
  it('contient les chemins exigés par les définitions, sans doublon', () => {
    const required = [
      'today',
      'agency.name',
      'agency.rccm',
      'agency.taxId',
      'property.surface',
      'lease.renterAddress',
      'lease.ownerName',
      'lease.dueDay',
      'contact.fullName',
      'owner.address',
      'tenantClient.email',
      'vendor.specialty',
      'vendor.contactName',
      'maintenanceTicket.priority',
      'user.fullName',
      'actor.email',
      'syndicate.address',
      'coOwner.lotLabel'
    ];
    for (const path of required) expect(SUPPORTED_PREFILL_PATHS).toContain(path);
    expect(new Set(SUPPORTED_PREFILL_PATHS).size).toBe(SUPPORTED_PREFILL_PATHS.length);
  });
});
