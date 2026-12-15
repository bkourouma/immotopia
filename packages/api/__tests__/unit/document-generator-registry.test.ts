import { NotFoundError } from '../../src/middleware/error-middleware';
import {
  assertValidDefinitions,
  buildCatalog,
  createRegistry,
  getDefinition,
  getDefinitions,
  toPublicDef,
  viewPermissionOf,
  voidPermissionOf
} from '../../src/services/document-generator/registry';
import type { DocumentDefinition, EngineDefinition } from '../../src/services/document-generator/types';

function engineDef(overrides: Partial<EngineDefinition> = {}): EngineDefinition {
  return {
    key: 'avis-test',
    categoryKey: 'locatif',
    label: 'Avis de test',
    description: 'Description',
    keywords: ['avis'],
    requiredPermission: 'TEST_PERMISSION',
    steps: [
      { kind: 'entity', key: 'lease', entity: 'lease', label: 'Bail', required: true },
      { kind: 'entity', key: 'property', entity: 'property', label: 'Bien', required: false, dependsOn: 'lease' },
      {
        kind: 'form',
        key: 'form',
        label: 'Saisie',
        fields: [
          { key: 'mode', label: 'Mode', type: 'select', options: [{ value: 'new', label: 'Nouveau' }] },
          { key: 'note', label: 'Note', type: 'text', showIf: { field: 'mode', equals: 'new' }, prefill: 'lease.note' }
        ]
      }
    ],
    formats: ['pdf'],
    source: 'engine',
    template: { title: 'Titre secret', sections: [] },
    ...overrides
  };
}

function builtinDef(leaseStepKey: string, steps = engineDef().steps): DocumentDefinition {
  return {
    ...engineDef(),
    source: 'builtin-docx-template',
    builtin: { docType: 'LEASE_CONTRACT', leaseStepKey },
    template: undefined,
    steps
  } as unknown as DocumentDefinition;
}

describe('assertValidDefinitions', () => {
  it('refuse une viewPermission ou une voidPermission vide', () => {
    expect(() => assertValidDefinitions([engineDef({ viewPermission: ' ' })])).toThrow(/viewPermission vide/);
    expect(() => assertValidDefinitions([engineDef({ voidPermission: '' })])).toThrow(/voidPermission vide/);
    expect(() => assertValidDefinitions([engineDef({ viewPermission: 'A', voidPermission: 'B' })])).not.toThrow();
  });

  it('accepte une définition valide et une liste vide', () => {
    expect(() => assertValidDefinitions([engineDef()])).not.toThrow();
    expect(() => assertValidDefinitions([])).not.toThrow();
  });

  it('refuse une clé dupliquée', () => {
    expect(() => assertValidDefinitions([engineDef(), engineDef()])).toThrow(/dupliquée/);
  });

  it.each(['Avis_Test', 'avis test', '-avis', 'avis--x', ''])('refuse la clé non kebab-case « %s »', key => {
    expect(() => assertValidDefinitions([engineDef({ key })])).toThrow(/kebab-case/);
  });

  it.each([
    ['requiredPermission', /requiredPermission/],
    ['label', /label vide/],
    ['categoryKey', /categoryKey/]
  ])('refuse %s vide', (prop, pattern) => {
    expect(() => assertValidDefinitions([engineDef({ [prop]: ' ' })])).toThrow(pattern);
  });

  it('refuse formats vide', () => {
    expect(() => assertValidDefinitions([engineDef({ formats: [] })])).toThrow(/formats vide/);
  });

  it('refuse deux étapes de même clé', () => {
    const def = engineDef();
    def.steps = [...def.steps, { kind: 'form', key: 'lease', label: 'X', fields: [] }];
    expect(() => assertValidDefinitions([def])).toThrow(/étape « lease » dupliquée/);
  });

  it('refuse une clé de champ dupliquée', () => {
    const def = engineDef();
    def.steps = [
      ...def.steps,
      { kind: 'form', key: 'f2', label: 'F2', fields: [{ key: 'note', label: 'Note', type: 'text' }] }
    ];
    expect(() => assertValidDefinitions([def])).toThrow(/champ « note » dupliqué/);
  });

  it('refuse un dependsOn qui ne pointe pas une étape précédente', () => {
    const def = engineDef();
    def.steps = [
      { kind: 'entity', key: 'a', entity: 'property', label: 'A', required: true, dependsOn: 'b' },
      { kind: 'entity', key: 'b', entity: 'lease', label: 'B', required: true }
    ];
    expect(() => assertValidDefinitions([def])).toThrow(/dépend de « b »/);
  });

  it('refuse un showIf vers un champ inconnu', () => {
    const def = engineDef();
    def.steps = [
      {
        kind: 'form',
        key: 'f',
        label: 'F',
        fields: [{ key: 'a', label: 'A', type: 'text', showIf: { field: 'zz', equals: 'x' } }]
      }
    ];
    expect(() => assertValidDefinitions([def])).toThrow(/showIf\.field « zz »/);
  });

  it("refuse source 'engine' sans template", () => {
    expect(() => assertValidDefinitions([engineDef({ template: undefined as never })])).toThrow(/sans template/);
  });

  it('refuse un builtin absent ou dont leaseStepKey ne vise pas une étape lease', () => {
    const noBuiltin = { ...builtinDef('lease'), builtin: undefined } as unknown as DocumentDefinition;
    expect(() => assertValidDefinitions([noBuiltin])).toThrow(/sans builtin/);
    expect(() => assertValidDefinitions([builtinDef('absente')])).toThrow(/leaseStepKey/);
    expect(() => assertValidDefinitions([builtinDef('property')])).toThrow(/leaseStepKey/);
    expect(() => assertValidDefinitions([builtinDef('lease')])).not.toThrow();
  });

  it.each(['select', 'multiselect'] as const)('refuse un champ %s sans options ni allowOther', type => {
    const def = engineDef();
    def.steps = [{ kind: 'form', key: 'f', label: 'F', fields: [{ key: 'a', label: 'A', type }] }];
    expect(() => assertValidDefinitions([def])).toThrow(/sans options/);
    def.steps = [{ kind: 'form', key: 'f', label: 'F', fields: [{ key: 'a', label: 'A', type, allowOther: true }] }];
    expect(() => assertValidDefinitions([def])).not.toThrow();
  });

  it.each(['lease', '.a.b', 'lease.', 'lease rent.x'])('refuse le prefill mal formé « %s »', prefill => {
    const def = engineDef();
    def.steps = [{ kind: 'form', key: 'f', label: 'F', fields: [{ key: 'a', label: 'A', type: 'text', prefill }] }];
    expect(() => assertValidDefinitions([def])).toThrow(/prefill/);
  });

  it('accepte prefill today et les chemins pointés', () => {
    const def = engineDef();
    def.steps = [
      {
        kind: 'form',
        key: 'f',
        label: 'F',
        fields: [
          { key: 'a', label: 'A', type: 'date', prefill: 'today' },
          { key: 'b', label: 'B', type: 'money', prefill: 'lease.rentAmount' }
        ]
      }
    ];
    expect(() => assertValidDefinitions([def])).not.toThrow();
  });

  it('rapporte tous les problèmes en une seule erreur', () => {
    expect(() => assertValidDefinitions([engineDef({ formats: [], label: '' })])).toThrow(
      /formats vide[\s\S]*|label vide/
    );
  });
});

describe('registre', () => {
  it('createRegistry expose et retrouve les définitions, NotFoundError sinon', () => {
    const registry = createRegistry([engineDef()]);
    expect(registry.getDefinitions()).toHaveLength(1);
    expect(registry.getDefinition('avis-test').key).toBe('avis-test');
    expect(() => registry.getDefinition('inconnu')).toThrow(NotFoundError);
    expect(() => registry.getDefinition('inconnu')).toThrow('Type de document introuvable.');
  });

  it('createRegistry refuse un catalogue invalide', () => {
    expect(() => createRegistry([engineDef(), engineDef()])).toThrow(/dupliquée/);
  });

  it('getDefinitions / getDefinition lisent le catalogue réel et le mémorisent', () => {
    expect(getDefinitions()).toBe(getDefinitions());
    expect(() => getDefinition('type-qui-n-existe-pas')).toThrow(NotFoundError);
  });
});

describe('toPublicDef', () => {
  it("n'expose ni template ni builtin, et ne touche pas à l'original", () => {
    const engine = toPublicDef(engineDef());
    expect(engine).not.toHaveProperty('template');
    expect(JSON.stringify(engine)).not.toContain('Titre secret');

    const builtin = toPublicDef(builtinDef('lease'));
    expect(builtin).not.toHaveProperty('builtin');
    expect(builtin).not.toHaveProperty('template');
  });

  it("n'expose ni viewPermission ni voidPermission (champs internes)", () => {
    const pub = toPublicDef(engineDef({ viewPermission: 'VIEW_SECRET', voidPermission: 'VOID_SECRET' }));
    expect(pub).not.toHaveProperty('viewPermission');
    expect(pub).not.toHaveProperty('voidPermission');
    expect(JSON.stringify(pub)).not.toMatch(/VIEW_SECRET|VOID_SECRET/);
    for (const def of getDefinitions()) {
      const json = toPublicDef(def) as unknown as Record<string, unknown>;
      expect(json).not.toHaveProperty('viewPermission');
      expect(json).not.toHaveProperty('voidPermission');
    }
  });

  it('viewPermissionOf / voidPermissionOf : défaut = requiredPermission', () => {
    expect(viewPermissionOf(engineDef())).toBe('TEST_PERMISSION');
    expect(voidPermissionOf(engineDef())).toBe('TEST_PERMISSION');
    expect(viewPermissionOf(engineDef({ viewPermission: 'V' }))).toBe('V');
    expect(voidPermissionOf(engineDef({ voidPermission: 'X' }))).toBe('X');
  });

  it('conserve les clés techniques et copie en profondeur', () => {
    const source = engineDef();
    const pub = toPublicDef(source);
    expect(pub.key).toBe('avis-test');
    expect(pub.requiredPermission).toBe('TEST_PERMISSION');
    expect(pub.steps).toHaveLength(3);
    expect(pub.steps).not.toBe(source.steps);
    const form = pub.steps[2];
    if (form.kind !== 'form') throw new Error('étape formulaire attendue');
    expect(form.fields[0].options).toEqual([{ value: 'new', label: 'Nouveau' }]);
    expect(form.fields[0].options).not.toBe((source.steps[2] as { fields: { options: unknown }[] }).fields[0].options);
    expect(form.fields[1].showIf).toEqual({ field: 'mode', equals: 'new' });
    expect(form.fields[1].prefill).toBe('lease.note');
    pub.formats.push('docx');
    expect(source.formats).toEqual(['pdf']);
  });
});

describe('buildCatalog', () => {
  const defs = [
    engineDef({ key: 'a-locatif', categoryKey: 'locatif', requiredPermission: 'P_LOC' }),
    engineDef({ key: 'b-locatif', categoryKey: 'locatif', requiredPermission: 'P_LOC' }),
    engineDef({ key: 'c-syndic', categoryKey: 'syndic', requiredPermission: 'P_SYN' }),
    engineDef({ key: 'd-zeta', categoryKey: 'zeta', requiredPermission: 'P_LOC' }),
    engineDef({ key: 'e-alpha', categoryKey: 'alpha', requiredPermission: 'P_LOC' }),
    engineDef({ key: 'f-vente', categoryKey: 'vente', requiredPermission: 'P_VENTE' })
  ];

  it('filtre par permission, compte et omet les catégories vides', () => {
    const catalog = buildCatalog(defs, permission => permission === 'P_LOC');
    expect(catalog.types.map(type => type.key)).toEqual(['a-locatif', 'b-locatif', 'd-zeta', 'e-alpha']);
    expect(catalog.categories.find(category => category.key === 'locatif')).toEqual({
      key: 'locatif',
      label: 'Location',
      count: 2
    });
    expect(catalog.categories.map(category => category.key)).not.toContain('syndic');
    expect(catalog.categories.map(category => category.key)).not.toContain('vente');
  });

  it('ordonne selon CATEGORY_ORDER puis les clés inconnues par ordre alphabétique, libellé de repli', () => {
    const catalog = buildCatalog(defs, () => true);
    expect(catalog.categories.map(category => category.key)).toEqual(['locatif', 'vente', 'syndic', 'alpha', 'zeta']);
    expect(catalog.categories.find(category => category.key === 'alpha')?.label).toBe('Alpha');
  });

  it('rend un catalogue vide sans permission', () => {
    expect(buildCatalog(defs, () => false)).toEqual({ categories: [], types: [] });
  });

  it('les types servis sont publics', () => {
    const catalog = buildCatalog(defs, () => true);
    for (const type of catalog.types) expect(type).not.toHaveProperty('template');
  });
});
