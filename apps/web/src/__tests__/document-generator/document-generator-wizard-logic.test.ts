import { describe, it, expect } from 'vitest';
import {
  buildInitialValues,
  dependentStepKeys,
  entityFilterParams,
  entityStepsOf,
  formatFieldValue,
  formStepsOf,
  isEntityStepReady,
  isFieldVisible,
  mergePrefill,
  pruneHiddenValues,
  validateFields,
  visibleFields
} from '../../components/document-generator/wizard-logic';
import type { DocumentTypeDef, EntityStepDef, FieldDef, StepDef } from '../../types/document-generator';

const bien: EntityStepDef = { kind: 'entity', key: 'bien', entity: 'property', label: 'Bien', required: true };
const bail: EntityStepDef = {
  kind: 'entity',
  key: 'bail',
  entity: 'lease',
  label: 'Bail',
  required: false,
  dependsOn: 'bien',
  filter: { status: 'ACTIVE' }
};
const locataire: EntityStepDef = {
  kind: 'entity',
  key: 'locataire',
  entity: 'tenantClient',
  label: 'Locataire',
  required: false,
  dependsOn: 'bail'
};
const proprio: EntityStepDef = {
  kind: 'entity',
  key: 'proprio',
  entity: 'owner',
  label: 'Propriétaire',
  required: false,
  dependsOn: 'bien'
};

const champs: FieldDef[] = [
  {
    key: 'mode',
    label: 'Mode',
    type: 'select',
    options: [
      { value: 'new', label: 'Nouveau' },
      { value: 'old', label: 'Ancien' }
    ],
    default: 'old'
  },
  { key: 'detail', label: 'Détail', type: 'text', required: true, showIf: { field: 'mode', equals: 'new' } },
  { key: 'urgent', label: 'Urgent', type: 'checkbox' },
  { key: 'motif', label: 'Motif', type: 'text', showIf: { field: 'urgent', equals: true } },
  { key: 'problemes', label: 'Problèmes', type: 'multiselect' },
  { key: 'montant', label: 'Montant', type: 'money' }
];

function makeType(steps: StepDef[]): DocumentTypeDef {
  return {
    key: 't',
    categoryKey: 'locatif',
    label: 'T',
    description: '',
    keywords: [],
    requiredPermission: 'X',
    steps,
    formats: ['pdf'],
    source: 'engine'
  };
}

const type = makeType([bien, bail, locataire, proprio, { kind: 'form', key: 'f', label: 'Saisie', fields: champs }]);

describe('étapes', () => {
  it('sépare les étapes d’entité et de formulaire', () => {
    expect(entityStepsOf(type).map(s => s.key)).toEqual(['bien', 'bail', 'locataire', 'proprio']);
    expect(formStepsOf(type).map(s => s.key)).toEqual(['f']);
  });
});

describe('showIf', () => {
  it('masque un champ tant que la condition chaîne n’est pas remplie', () => {
    expect(isFieldVisible(champs[1], { mode: 'old' })).toBe(false);
    expect(isFieldVisible(champs[1], { mode: 'new' })).toBe(true);
    expect(isFieldVisible(champs[0], {})).toBe(true);
  });

  it('traite une case non cochée comme false', () => {
    expect(isFieldVisible(champs[3], {})).toBe(false);
    expect(isFieldVisible(champs[3], { urgent: false })).toBe(false);
    expect(isFieldVisible(champs[3], { urgent: true })).toBe(true);
    const sinon: FieldDef = { key: 'x', label: 'X', type: 'text', showIf: { field: 'urgent', equals: false } };
    expect(isFieldVisible(sinon, {})).toBe(true);
  });

  it('visibleFields filtre la liste', () => {
    expect(visibleFields(champs, { mode: 'old' }).map(f => f.key)).toEqual(['mode', 'urgent', 'problemes', 'montant']);
  });
});

describe('buildInitialValues', () => {
  it('reprend default, checkbox=false et multiselect=[]', () => {
    expect(buildInitialValues(type)).toEqual({ mode: 'old', urgent: false, problemes: [] });
  });

  it('copie les tableaux par défaut', () => {
    const def: FieldDef = { key: 'm', label: 'M', type: 'multiselect', default: ['a'] };
    const t2 = makeType([{ kind: 'form', key: 'f', label: 'F', fields: [def] }]);
    const values = buildInitialValues(t2);
    expect(values.m).toEqual(['a']);
    expect(values.m).not.toBe(def.default);
  });
});

describe('mergePrefill', () => {
  it('écrase sauf les clés touchées', () => {
    const merged = mergePrefill({ a: 'x', b: 'y' }, { a: 'P', b: 'Q', c: 'R' }, new Set(['b']));
    expect(merged).toEqual({ a: 'P', b: 'y', c: 'R' });
  });

  it('une valeur vide n’écrase pas, mais 0 et false oui', () => {
    const merged = mergePrefill(
      { a: 'x', b: 'y', c: 'z', d: 'w', e: 1 },
      { a: null, b: undefined, c: '', d: false, e: 0 },
      new Set()
    );
    expect(merged).toEqual({ a: 'x', b: 'y', c: 'z', d: false, e: 0 });
  });

  it('ne modifie pas l’objet courant', () => {
    const current = { a: 'x' };
    mergePrefill(current, { a: 'y' }, new Set());
    expect(current).toEqual({ a: 'x' });
  });
});

describe('validateFields', () => {
  const f = (type: FieldDef['type'], extra: Partial<FieldDef> = {}): FieldDef => ({
    key: 'k',
    label: 'K',
    type,
    ...extra
  });

  it('required : vide, blanc, tableau vide, null et case décochée', () => {
    expect(validateFields([f('text', { required: true })], {}).k).toBeTruthy();
    expect(validateFields([f('text', { required: true })], { k: '   ' }).k).toBeTruthy();
    expect(validateFields([f('multiselect', { required: true })], { k: [] }).k).toBeTruthy();
    expect(validateFields([f('text', { required: true })], { k: null }).k).toBeTruthy();
    expect(validateFields([f('checkbox', { required: true })], { k: false }).k).toBeTruthy();
    expect(validateFields([f('checkbox', { required: true })], { k: true })).toEqual({});
    expect(validateFields([f('number', { required: true })], { k: 0 })).toEqual({});
  });

  it('un champ optionnel vide n’est pas contrôlé', () => {
    expect(validateFields([f('email')], { k: '' })).toEqual({});
  });

  it('ignore les champs requis masqués', () => {
    expect(validateFields(champs, { mode: 'old' })).toEqual({});
    expect(validateFields(champs, { mode: 'new' }).detail).toBeTruthy();
  });

  it('email', () => {
    expect(validateFields([f('email')], { k: 'a@b.ci' })).toEqual({});
    expect(validateFields([f('email')], { k: 'a@b' }).k).toBeTruthy();
  });

  it('téléphone : 8 chiffres minimum, caractères tolérés', () => {
    expect(validateFields([f('phone')], { k: '+225 07 01-02.03 (04)' })).toEqual({});
    expect(validateFields([f('phone')], { k: '0701' }).k).toBeTruthy();
    expect(validateFields([f('phone')], { k: '0701020304ab' }).k).toBeTruthy();
  });

  it('number et money', () => {
    expect(validateFields([f('number')], { k: -5 })).toEqual({});
    expect(validateFields([f('number')], { k: Number.NaN }).k).toBeTruthy();
    expect(validateFields([f('number')], { k: 'abc' }).k).toBeTruthy();
    expect(validateFields([f('money')], { k: 150000 })).toEqual({});
    expect(validateFields([f('money')], { k: -1 }).k).toBeTruthy();
    expect(validateFields([f('money')], { k: Infinity }).k).toBeTruthy();
  });

  it('date ISO réelle', () => {
    expect(validateFields([f('date')], { k: '2026-12-15' })).toEqual({});
    expect(validateFields([f('date')], { k: '2026-02-31' }).k).toBeTruthy();
    expect(validateFields([f('date')], { k: 'pas une date' }).k).toBeTruthy();
  });

  it('select : valeur parmi les options sauf allowOther', () => {
    const options = [{ value: 'a', label: 'A' }];
    expect(validateFields([f('select', { options })], { k: 'a' })).toEqual({});
    expect(validateFields([f('select', { options })], { k: 'z' }).k).toBeTruthy();
    expect(validateFields([f('select', { options, allowOther: true })], { k: 'libre' })).toEqual({});
  });

  it('multiselect', () => {
    const options = [
      { value: 'a', label: 'A' },
      { value: 'b', label: 'B' }
    ];
    expect(validateFields([f('multiselect', { options })], { k: ['a', 'b'] })).toEqual({});
    expect(validateFields([f('multiselect', { options })], { k: ['a', 'z'] }).k).toBeTruthy();
    expect(validateFields([f('multiselect', { options, allowOther: true })], { k: ['a', 'z'] })).toEqual({});
  });
});

describe('pruneHiddenValues', () => {
  it('retire les valeurs masquées et les clés inconnues', () => {
    const pruned = pruneHiddenValues(type, {
      mode: 'old',
      detail: 'x',
      urgent: false,
      motif: 'm',
      inconnu: 1,
      montant: 5
    });
    expect(pruned).toEqual({ mode: 'old', urgent: false, montant: 5 });
  });

  it('un champ masqué n’entretient pas ses dépendants', () => {
    const chain: FieldDef[] = [
      { key: 'a', label: 'A', type: 'checkbox' },
      { key: 'b', label: 'B', type: 'checkbox', showIf: { field: 'a', equals: true } },
      { key: 'c', label: 'C', type: 'text', showIf: { field: 'b', equals: true } }
    ];
    const t2 = makeType([{ kind: 'form', key: 'f', label: 'F', fields: chain }]);
    expect(pruneHiddenValues(t2, { a: false, b: true, c: 'x' })).toEqual({ a: false });
  });
});

describe('entités', () => {
  it('property -> propertyId, puis filter fusionné', () => {
    expect(entityFilterParams(bail, type, { bien: 'p1' })).toEqual({ propertyId: 'p1', status: 'ACTIVE' });
  });

  it('lease -> leaseId', () => {
    expect(entityFilterParams(locataire, type, { bail: 'l1' })).toEqual({ leaseId: 'l1' });
  });

  it('autre entité -> <entité>Id', () => {
    const contactParent: EntityStepDef = { kind: 'entity', key: 'c', entity: 'contact', label: 'C', required: false };
    const enfant: EntityStepDef = {
      kind: 'entity',
      key: 'e',
      entity: 'user',
      label: 'E',
      required: false,
      dependsOn: 'c'
    };
    expect(entityFilterParams(enfant, makeType([contactParent, enfant]), { c: 'c9' })).toEqual({ contactId: 'c9' });
  });

  it('sans dépendance : seulement le filtre ; parent non choisi : paramètre vide', () => {
    expect(entityFilterParams(bien, type, {})).toEqual({});
    expect(entityFilterParams(bail, type, {})).toEqual({ propertyId: undefined, status: 'ACTIVE' });
  });

  it('dependentStepKeys est transitif', () => {
    expect(dependentStepKeys(type, 'bien').sort()).toEqual(['bail', 'locataire', 'proprio']);
    expect(dependentStepKeys(type, 'bail')).toEqual(['locataire']);
    expect(dependentStepKeys(type, 'locataire')).toEqual([]);
  });

  it('dependentStepKeys ne boucle pas sur un cycle', () => {
    const a: EntityStepDef = {
      kind: 'entity',
      key: 'a',
      entity: 'property',
      label: 'A',
      required: false,
      dependsOn: 'b'
    };
    const b: EntityStepDef = { kind: 'entity', key: 'b', entity: 'lease', label: 'B', required: false, dependsOn: 'a' };
    expect(dependentStepKeys(makeType([a, b]), 'a')).toEqual(['b']);
  });

  it('isEntityStepReady', () => {
    expect(isEntityStepReady(bien, {})).toBe(true);
    expect(isEntityStepReady(bail, {})).toBe(false);
    expect(isEntityStepReady(bail, { bien: 'p1' })).toBe(true);
  });
});

describe('formatFieldValue', () => {
  const f = (type: FieldDef['type'], extra: Partial<FieldDef> = {}): FieldDef => ({
    key: 'k',
    label: 'K',
    type,
    ...extra
  });
  const normalise = (s: string) => s.replace(/\p{Zs}/gu, ' ');

  it('money en FCFA', () => {
    expect(normalise(formatFieldValue(f('money'), 150000))).toBe('150 000 FCFA');
  });

  it('date lisible', () => {
    expect(formatFieldValue(f('date'), '2026-12-05')).toBe('05/12/2026');
  });

  it('checkbox Oui / Non', () => {
    expect(formatFieldValue(f('checkbox'), true)).toBe('Oui');
    expect(formatFieldValue(f('checkbox'), false)).toBe('Non');
  });

  it('select et multiselect : libellés, valeur libre conservée', () => {
    const options = [
      { value: 'fuite', label: 'Fuite d’eau' },
      { value: 'elec', label: 'Électricité' }
    ];
    expect(formatFieldValue(f('select', { options }), 'fuite')).toBe('Fuite d’eau');
    expect(formatFieldValue(f('select', { options, allowOther: true }), 'autre chose')).toBe('autre chose');
    expect(formatFieldValue(f('multiselect', { options }), ['fuite', 'elec', 'libre'])).toBe(
      'Fuite d’eau, Électricité, libre'
    );
  });

  it('vide -> tiret', () => {
    expect(formatFieldValue(f('text'), '')).toBe('—');
    expect(formatFieldValue(f('text'), undefined)).toBe('—');
    expect(formatFieldValue(f('multiselect'), [])).toBe('—');
    expect(formatFieldValue(f('text'), 'abc')).toBe('abc');
  });
});
