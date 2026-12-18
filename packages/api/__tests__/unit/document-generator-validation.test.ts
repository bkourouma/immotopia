import { BadRequestError } from '../../src/middleware/error-middleware';
import {
  isFieldVisible,
  validateEntitiesInput,
  validateGenerateInput,
  validateValues
} from '../../src/services/document-generator/validation';
import type { DocumentDefinition, FieldDef } from '../../src/services/document-generator/types';

function defWith(fields: FieldDef[], formats: ('pdf' | 'docx')[] = ['pdf']): DocumentDefinition {
  return {
    key: 'doc-test',
    categoryKey: 'locatif',
    label: 'Doc',
    description: 'd',
    keywords: [],
    requiredPermission: 'P',
    steps: [
      { kind: 'entity', key: 'lease', entity: 'lease', label: 'Bail', required: true },
      { kind: 'entity', key: 'contact', entity: 'contact', label: 'Contact', required: false },
      { kind: 'form', key: 'form', label: 'Saisie', fields }
    ],
    formats,
    source: 'engine',
    template: { title: 'T', sections: [] }
  };
}

function expectBadRequest(fn: () => unknown, pattern?: RegExp): BadRequestError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestError);
    if (pattern) expect((error as Error).message).toMatch(pattern);
    return error as BadRequestError;
  }
  throw new Error('BadRequestError attendue');
}

const ok = (field: Omit<FieldDef, 'key' | 'label'>, value: unknown) =>
  validateValues(defWith([{ key: 'f', label: 'Champ', ...field }]), { f: value }).f;
const ko = (field: Omit<FieldDef, 'key' | 'label'>, value: unknown) =>
  expectBadRequest(() => validateValues(defWith([{ key: 'f', label: 'Champ', ...field }]), { f: value }), /Champ :/);

describe('validateEntitiesInput', () => {
  const def = defWith([]);

  it('accepte les étapes connues et ignore les facultatives vides', () => {
    expect(validateEntitiesInput(def, { lease: 'abc', contact: '' })).toEqual({ lease: 'abc' });
  });

  it('refuse une étape obligatoire absente, avec son libellé', () => {
    expectBadRequest(() => validateEntitiesInput(def, {}), /Bail/);
    expectBadRequest(() => validateEntitiesInput(def, undefined), /Bail/);
  });

  it("refuse une clé qui n'est pas une étape entity", () => {
    expectBadRequest(() => validateEntitiesInput(def, { lease: 'a', form: 'x' }));
    expectBadRequest(() => validateEntitiesInput(def, { lease: 'a', inconnue: 'x' }));
  });

  it('refuse un id non chaîne ou trop long, ou des entités non objet', () => {
    expectBadRequest(() => validateEntitiesInput(def, { lease: 12 }));
    expectBadRequest(() => validateEntitiesInput(def, { lease: 'a'.repeat(101) }));
    expect(validateEntitiesInput(def, { lease: 'a'.repeat(100) })).toEqual({ lease: 'a'.repeat(100) });
    expectBadRequest(() => validateEntitiesInput(def, ['lease']));
  });
});

describe('isFieldVisible', () => {
  const field: FieldDef = { key: 'x', label: 'X', type: 'text', showIf: { field: 'mode', equals: 'new' } };
  it('évalue showIf', () => {
    expect(isFieldVisible(field, { mode: 'new' })).toBe(true);
    expect(isFieldVisible(field, { mode: 'old' })).toBe(false);
    expect(isFieldVisible(field, {})).toBe(false);
    expect(isFieldVisible({ key: 'y', label: 'Y', type: 'text' }, {})).toBe(true);
    expect(isFieldVisible({ ...field, showIf: { field: 'ok', equals: true } }, { ok: true })).toBe(true);
  });
});

describe('validateValues par type', () => {
  it('text et textarea : longueurs', () => {
    expect(ok({ type: 'text' }, 'a'.repeat(500))).toHaveLength(500);
    ko({ type: 'text' }, 'a'.repeat(501));
    expect(ok({ type: 'textarea' }, 'a'.repeat(5000))).toHaveLength(5000);
    ko({ type: 'textarea' }, 'a'.repeat(5001));
    ko({ type: 'text' }, 12);
  });

  it('number accepte nombre et chaîne numérique, refuse le reste', () => {
    expect(ok({ type: 'number' }, 12.5)).toBe(12.5);
    expect(ok({ type: 'number' }, '-3')).toBe(-3);
    ko({ type: 'number' }, 'abc');
    ko({ type: 'number' }, Infinity);
    ko({ type: 'number' }, NaN);
  });

  it('money est un nombre fini positif ou nul', () => {
    expect(ok({ type: 'money' }, '150000')).toBe(150000);
    expect(ok({ type: 'money' }, 0)).toBe(0);
    ko({ type: 'money' }, -1);
    ko({ type: 'money' }, 'x');
  });

  it('date : vraie date calendaire AAAA-MM-JJ', () => {
    expect(ok({ type: 'date' }, '2024-02-29')).toBe('2024-02-29');
    ko({ type: 'date' }, '2026-02-30');
    ko({ type: 'date' }, '2026-13-01');
    ko({ type: 'date' }, '30/01/2026');
    ko({ type: 'date' }, 20260101);
  });

  it('select : dans les options, ou libre avec allowOther', () => {
    const options = [{ value: 'a', label: 'A' }];
    expect(ok({ type: 'select', options }, 'a')).toBe('a');
    ko({ type: 'select', options }, 'b');
    expect(ok({ type: 'select', options, allowOther: true }, 'autre chose')).toBe('autre chose');
    ko({ type: 'select', options, allowOther: true }, 'x'.repeat(201));
  });

  it('multiselect : tableau de chaînes dans les options, ou libres avec allowOther', () => {
    const options = [
      { value: 'a', label: 'A' },
      { value: 'b', label: 'B' }
    ];
    expect(ok({ type: 'multiselect', options }, ['a', 'b'])).toEqual(['a', 'b']);
    ko({ type: 'multiselect', options }, ['a', 'z']);
    ko({ type: 'multiselect', options }, 'a');
    ko({ type: 'multiselect', options }, [1]);
    expect(ok({ type: 'multiselect', options, allowOther: true }, ['a', 'fuite'])).toEqual(['a', 'fuite']);
    ko({ type: 'multiselect', options, allowOther: true }, ['x'.repeat(201)]);
    ko(
      { type: 'multiselect', allowOther: true },
      Array.from({ length: 51 }, (_, i) => String(i))
    );
  });

  it('checkbox : booléen, et true si required', () => {
    expect(ok({ type: 'checkbox' }, false)).toBe(false);
    expect(ok({ type: 'checkbox', required: true }, true)).toBe(true);
    ko({ type: 'checkbox', required: true }, false);
    ko({ type: 'checkbox' }, 'true');
  });

  it('email et phone', () => {
    expect(ok({ type: 'email' }, ' a@b.ci ')).toBe('a@b.ci');
    ko({ type: 'email' }, 'pas-un-email');
    ko({ type: 'email' }, `${'a'.repeat(250)}@b.ci`);
    expect(ok({ type: 'phone' }, '+225 07 00 00 00 00')).toBe('+225 07 00 00 00 00');
    ko({ type: 'phone' }, '12');
    ko({ type: 'phone' }, 'abc12345');
  });
});

describe('validateValues : règles transverses', () => {
  it('chaîne vide ou null : refusé si required, retiré sinon', () => {
    const def = defWith([
      { key: 'r', label: 'Requis', type: 'text', required: true },
      { key: 'o', label: 'Option', type: 'text' }
    ]);
    expect(validateValues(def, { r: 'x', o: '' })).toEqual({ r: 'x' });
    expect(validateValues(def, { r: 'x', o: null })).toEqual({ r: 'x' });
    expectBadRequest(() => validateValues(def, { r: '  ' }), /Requis/);
    expectBadRequest(() => validateValues(def, { r: null }), /Requis/);
    expectBadRequest(() => validateValues(def, undefined), /Requis/);
  });

  it('showIf : champ caché ignoré, jamais requis, retiré du résultat', () => {
    const def = defWith([
      {
        key: 'mode',
        label: 'Mode',
        type: 'select',
        options: [
          { value: 'new', label: 'N' },
          { value: 'old', label: 'O' }
        ]
      },
      { key: 'detail', label: 'Détail', type: 'text', required: true, showIf: { field: 'mode', equals: 'new' } }
    ]);
    expect(validateValues(def, { mode: 'old', detail: 'x' })).toEqual({ mode: 'old' });
    expect(validateValues(def, { mode: 'old' })).toEqual({ mode: 'old' });
    expectBadRequest(() => validateValues(def, { mode: 'new' }), /Détail/);
    expect(validateValues(def, { mode: 'new', detail: 'ok' })).toEqual({ mode: 'new', detail: 'ok' });
  });

  it('retire les clés inconnues et ne pose pas de valeur par défaut', () => {
    const def = defWith([{ key: 'a', label: 'A', type: 'text', default: 'défaut' }]);
    expect(validateValues(def, { zz: 1, __proto__x: 2 })).toEqual({});
    expect(validateValues(def, { a: 'v', zz: 1 })).toEqual({ a: 'v' });
  });

  it('collecte les erreurs de tous les champs en une seule BadRequestError', () => {
    const def = defWith([
      { key: 'a', label: 'Alpha', type: 'number' },
      { key: 'b', label: 'Bravo', type: 'date', required: true },
      { key: 'c', label: 'Charlie', type: 'email' }
    ]);
    const error = expectBadRequest(() => validateValues(def, { a: 'x', c: 'nope' }));
    expect(error.message).toMatch(/Alpha :/);
    expect(error.message).toMatch(/Bravo :/);
    expect(error.message).toMatch(/Charlie :/);
    expect(error.message.split('\n')).toHaveLength(3);
  });

  it('refuse des values qui ne sont pas un objet', () => {
    expectBadRequest(() => validateValues(defWith([]), 'x'));
    expectBadRequest(() => validateValues(defWith([]), []));
  });
});

describe('validateGenerateInput', () => {
  const def = defWith([{ key: 'a', label: 'A', type: 'text' }], ['pdf']);

  it('enchaîne format, entités et valeurs', () => {
    expect(validateGenerateInput(def, { entities: { lease: 'l1' }, values: { a: 'x', zz: 1 } }, 'pdf')).toEqual({
      entities: { lease: 'l1' },
      values: { a: 'x' },
      format: 'pdf'
    });
  });

  it('refuse un format inconnu ou non listé', () => {
    expectBadRequest(() => validateGenerateInput(def, { entities: { lease: 'l1' } }, 'docx'));
    expectBadRequest(() => validateGenerateInput(def, { entities: { lease: 'l1' } }, 'rtf'));
    expectBadRequest(() => validateGenerateInput(def, { entities: { lease: 'l1' } }, undefined));
    expect(validateGenerateInput(defWith([], ['docx']), { entities: { lease: 'l1' } }, 'docx').format).toBe('docx');
  });

  it('refuse entité manquante, clé d’entité inconnue, corps invalide', () => {
    expectBadRequest(() => validateGenerateInput(def, { values: {} }, 'pdf'), /Bail/);
    expectBadRequest(() => validateGenerateInput(def, { entities: { lease: 'l1', nope: 'x' } }, 'pdf'));
    expectBadRequest(() => validateGenerateInput(def, 'x', 'pdf'));
  });
});
