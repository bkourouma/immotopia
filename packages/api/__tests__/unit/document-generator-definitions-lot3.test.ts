/**
 * Générateur de documents, lot 3 : syndic, travaux, assurance, diagnostics (75 types `engine`).
 * Cohérence du catalogue, validation et rendu PDF + DOCX de chaque définition, permissions RBAC
 * existantes, chemins de préremplissage. Aucune base : l'identité de l'agence est simulée.
 */
import fs from 'fs';
import path from 'path';
import { PDFDocument } from 'pdf-lib';
import PizZip from 'pizzip';

jest.mock('../../src/utils/database', () => ({ prisma: {} }));
jest.mock('../../src/lib/documents/document-branding', () => {
  const actual = jest.requireActual('../../src/lib/documents/document-branding');
  return {
    ...actual,
    resolveDocumentBranding: jest.fn(async () => ({
      issuer: {
        kind: 'AGENCY',
        name: 'Agence Étoile',
        legalName: null,
        address: '12 rue de l’Indépendance, Abidjan',
        phone: '+225 01 02 03',
        email: 'contact@etoile.ci',
        rccm: null,
        taxId: null
      },
      issuerLogo: null,
      signature: null,
      stamp: null,
      syndicate: null
    }))
  };
});

import { renderEngineDocument } from '../../src/services/document-generator/engine';
import { SUPPORTED_PREFILL_PATHS } from '../../src/services/document-generator/prefill';
import { assertValidDefinitions } from '../../src/services/document-generator/registry';
import { validateValues, isFieldVisible } from '../../src/services/document-generator/validation';
import { ALL_DEFINITIONS } from '../../src/services/document-generator/definitions';
import type { EngineDefinition, FieldDef } from '../../src/services/document-generator/types';

const EXPECTED_SYNDIC_KEYS = [
  'syndic-appel-de-fonds',
  'syndic-attestation-non-redevance',
  'syndic-avis-coproprietaires',
  'syndic-avis-travaux',
  'syndic-budget-previsionnel',
  'syndic-contrat-syndic',
  'syndic-convocation-ag-extraordinaire',
  'syndic-convocation-ag-ordinaire',
  'syndic-etat-depenses',
  'syndic-feuille-presence-ag',
  'syndic-mise-en-demeure-charges',
  'syndic-ordre-du-jour-ag',
  'syndic-pouvoir-ag',
  'syndic-proces-verbal-ag',
  'syndic-regularisation-charges',
  'syndic-relance-charges',
  'syndic-releve-individuel-charges',
  'syndic-autorisation-travaux-privatifs',
  'syndic-bulletin-vote-correspondance',
  'syndic-carnet-entretien',
  'syndic-certificat-copropriete',
  'syndic-compte-rendu-visite',
  'syndic-constat-troubles-voisinage',
  'syndic-etat-date',
  'syndic-extrait-reglement-copropriete',
  'syndic-fiche-controle-parties-communes',
  'syndic-lettre-mission-conseil-syndical',
  'syndic-rapport-conseil-syndical',
  'syndic-attestation-coproprietaire'
];

const EXPECTED_TRAVAUX_KEYS = [
  'breakdown-report',
  'intervention-report',
  'intervention-sheet',
  'maintenance-contract',
  'occupant-notice',
  'quote',
  'quote-acceptance',
  'quote-request',
  'reserves-lifting',
  'service-order',
  'subcontractor-contract',
  'work-order',
  'works-acceptance-report',
  'access-authorization',
  'delivery-note',
  'progress-invoice',
  'purchase-order-vendor',
  'quote-comparison',
  'site-agreement',
  'technical-visit-sheet',
  'works-completion-certificate',
  'works-schedule',
  'works-statement',
  'key-handover-after-works',
  'site-journal'
];

const EXPECTED_ASSURANCE_KEYS = [
  'claim-declaration',
  'insurance-certificate-request',
  'water-damage-report',
  'claim-certificate',
  'compensation-reminder',
  'damage-estimate-sheet',
  'damage-report-minutes',
  'insurer-formal-notice',
  'no-claim-certificate'
];

const EXPECTED_DIAGNOSTICS_KEYS = [
  'electrical-conformity-certificate',
  'area-survey-sheet',
  'elevator-conformity-certificate',
  'fire-safety-visit-report',
  'gas-conformity-certificate',
  'property-condition-sheet',
  'technical-diagnosis-sheet',
  'conformity-certificate-file',
  'safety-register',
  'salubrity-certificate',
  'termite-report',
  'working-order-certificate'
];

const LOT: Record<string, string[]> = {
  syndic: EXPECTED_SYNDIC_KEYS,
  travaux: EXPECTED_TRAVAUX_KEYS,
  assurance: EXPECTED_ASSURANCE_KEYS,
  diagnostics: EXPECTED_DIAGNOSTICS_KEYS
};

const LOT_KEYS = new Set(Object.values(LOT).flat());
const LOT_DEFS = ALL_DEFINITIONS.filter(def => LOT_KEYS.has(def.key));
const BAD_OUTPUT = /undefined|\[object/;

// ---------------------------------------------------------------------------
// Aides
// ---------------------------------------------------------------------------

function docxText(buffer: Buffer): string {
  const xml = new PizZip(buffer).file('word/document.xml')?.asText() ?? '';
  return xml.replace(/<[^>]+>/g, '');
}

function formFields(def: EngineDefinition): FieldDef[] {
  return def.steps.flatMap(step => (step.kind === 'form' ? step.fields : []));
}

function sampleValue(field: FieldDef): unknown {
  const first = field.options?.[0]?.value;
  switch (field.type) {
    case 'text':
    case 'textarea':
      return 'Exemple';
    case 'number':
      return 1;
    case 'money':
      return 1000;
    case 'date':
      return '2026-12-15';
    case 'select':
      return field.default ?? first ?? 'Exemple';
    case 'multiselect':
      return Array.isArray(field.default) && field.default.length > 0 ? field.default : first ? [first] : ['Exemple'];
    case 'checkbox':
      return true;
    case 'email':
      return 'exemple@exemple.ci';
    case 'phone':
      return '+225 01 02 03 04';
    default:
      throw new Error(`Type de champ inconnu : ${String(field.type)}`);
  }
}

/** Passe complète : tous les champs remplis, les conditions `showIf` rendues vraies. */
function fullValues(def: EngineDefinition): Record<string, unknown> {
  const fields = formFields(def);
  const values: Record<string, unknown> = {};
  for (const field of fields) values[field.key] = sampleValue(field);
  for (const field of fields) {
    if (field.showIf) values[field.showIf.field] = field.showIf.equals;
  }
  return values;
}

/** Passe minimale : seuls les champs requis visibles, avec les mêmes valeurs d'exemple. */
function minimalValues(def: EngineDefinition): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const field of formFields(def)) {
    if (field.required) values[field.key] = sampleValue(field);
  }
  return values;
}

const NUMERIC_SUFFIXES = ['Amount', 'surface', 'rooms', 'dueDay'];

function sampleEntity(kind: string): Record<string, unknown> {
  const record: Record<string, unknown> = {};
  for (const prefillPath of SUPPORTED_PREFILL_PATHS) {
    const [root, leaf] = prefillPath.split('.');
    if (root !== kind || !leaf) continue;
    if (/date$/i.test(leaf)) record[leaf] = '2026-01-01';
    else if (NUMERIC_SUFFIXES.some(suffix => leaf.endsWith(suffix))) record[leaf] = 1000;
    else record[leaf] = `Exemple ${leaf}`;
  }
  record.id = `${kind}-1`;
  return record;
}

function buildContext(def: EngineDefinition, onlyRequired: boolean): Record<string, unknown> {
  const ctx: Record<string, unknown> = {
    today: '2026-12-15',
    agency: sampleEntity('agency'),
    actor: { fullName: 'Fatou Diallo', email: 'fatou@etoile.ci' }
  };
  for (const step of def.steps) {
    if (step.kind !== 'entity') continue;
    if (onlyRequired && !step.required) continue;
    ctx[step.entity] = sampleEntity(step.entity);
  }
  return ctx;
}

async function renderBoth(
  def: EngineDefinition,
  values: Record<string, unknown>,
  ctx: Record<string, unknown>
): Promise<void> {
  const scope = { ...ctx, values };
  for (const format of ['pdf', 'docx'] as const) {
    const result = await renderEngineDocument({
      template: def.template,
      scope,
      format,
      tenantId: 't1',
      number: 'DOC-2026-0001',
      date: new Date(Date.UTC(2026, 11, 15))
    });
    expect({ key: def.key, format, title: result.title }).toEqual({
      key: def.key,
      format,
      title: expect.not.stringMatching(BAD_OUTPUT)
    });
    if (format === 'pdf') {
      expect(result.buffer.subarray(0, 4).toString()).toBe('%PDF');
      const pdf = await PDFDocument.load(result.buffer);
      expect(pdf.getPageCount()).toBeGreaterThanOrEqual(1);
    } else {
      const text = docxText(result.buffer);
      expect(text.length).toBeGreaterThan(0);
      expect({ key: def.key, bad: BAD_OUTPUT.exec(text)?.[0] }).toEqual({ key: def.key, bad: undefined });
    }
  }
}

// ---------------------------------------------------------------------------
// (a) Catalogue
// ---------------------------------------------------------------------------

describe('catalogue du lot 3', () => {
  it('toutes les définitions sont valides', () => {
    expect(() => assertValidDefinitions(ALL_DEFINITIONS)).not.toThrow();
  });

  it('aucune clé n’est dupliquée dans ALL_DEFINITIONS', () => {
    const keys = ALL_DEFINITIONS.map(def => def.key);
    expect(keys.filter((key, index) => keys.indexOf(key) !== index)).toEqual([]);
  });

  it('le lot compte 75 types', () => {
    expect(LOT_KEYS.size).toBe(75);
    expect(EXPECTED_SYNDIC_KEYS).toHaveLength(29);
    expect(EXPECTED_TRAVAUX_KEYS).toHaveLength(25);
    expect(EXPECTED_ASSURANCE_KEYS).toHaveLength(9);
    expect(EXPECTED_DIAGNOSTICS_KEYS).toHaveLength(12);
  });

  it.each(Object.entries(LOT))('catégorie %s : exactement les clés attendues', (categoryKey, expected) => {
    const actual = ALL_DEFINITIONS.filter(def => def.categoryKey === categoryKey).map(def => def.key);
    expect([...actual].sort()).toEqual([...expected].sort());
  });

  it('chaque clé attendue existe dans sa catégorie', () => {
    for (const [categoryKey, keys] of Object.entries(LOT)) {
      for (const key of keys) {
        expect({ key, categoryKey: ALL_DEFINITIONS.find(def => def.key === key)?.categoryKey }).toEqual({
          key,
          categoryKey
        });
      }
    }
  });

  it.each(LOT_DEFS.map(def => [def.key, def] as const))('%s : structure', (_key, def) => {
    expect(def.source).toBe('engine');
    expect(def.formats).toEqual(['pdf', 'docx']);
    expect(def.steps.some(step => step.kind === 'entity' || step.kind === 'form')).toBe(true);
    if (def.source !== 'engine') return;
    expect(def.template.title.trim()).not.toBe('');
    expect(def.template.sections.length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// (b) Validation et rendu
// ---------------------------------------------------------------------------

describe('validation et rendu des définitions du lot', () => {
  const engineDefs = LOT_DEFS.filter((def): def is EngineDefinition => def.source === 'engine');

  it.each(engineDefs.map(def => [def.key, def] as const))(
    '%s : valeurs complètes validées puis rendues en PDF et DOCX',
    async (_key, def) => {
      const values = fullValues(def);
      const validated = validateValues(def, values);
      for (const field of formFields(def)) {
        if (isFieldVisible(field, values)) expect(validated).toHaveProperty(field.key);
      }
      await renderBoth(def, validated, buildContext(def, false));
    },
    60000
  );

  it.each(engineDefs.map(def => [def.key, def] as const))(
    '%s : passe minimale (requis seuls, entités facultatives absentes)',
    async (_key, def) => {
      const validated = validateValues(def, minimalValues(def));
      await renderBoth(def, validated, buildContext(def, true));
    },
    60000
  );

  it('multiselect : une seconde option et une valeur libre (si allowOther) sont acceptées', () => {
    let checked = 0;
    for (const def of engineDefs) {
      for (const field of formFields(def)) {
        if (field.type !== 'multiselect' || !field.options?.length) continue;
        const choice = field.options.slice(0, 2).map(option => option.value);
        if (field.allowOther) choice.push('Autre précision');
        const values = { ...fullValues(def), [field.key]: choice };
        expect(validateValues(def, values)[field.key]).toEqual(choice);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// (c) Permissions
// ---------------------------------------------------------------------------

function knownPermissionKeys(): Set<string> {
  const dir = path.resolve(__dirname, '../../prisma/seeds');
  const keys = new Set<string>();
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith('.ts')) continue;
    const source = fs.readFileSync(path.join(dir, file), 'utf8');
    for (const match of source.matchAll(/'([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)'/g)) keys.add(match[1]);
  }
  return keys;
}

describe('permissions du lot', () => {
  const known = knownPermissionKeys();

  it('le catalogue de permissions lu dans les seeds n’est pas vide', () => {
    expect(known.size).toBeGreaterThan(50);
  });

  it.each(LOT_DEFS.map(def => [def.key, def] as const))('%s : permissions existantes', (_key, def) => {
    const declared = [def.requiredPermission, def.viewPermission, def.voidPermission].filter(
      (permission): permission is string => permission !== undefined
    );
    expect(declared.length).toBeGreaterThanOrEqual(1);
    for (const permission of declared) {
      expect(permission.startsWith('PROPOSED:')).toBe(false);
      expect({ key: def.key, permission, known: known.has(permission) }).toEqual({
        key: def.key,
        permission,
        known: true
      });
    }
  });
});

// ---------------------------------------------------------------------------
// Préremplissage
// ---------------------------------------------------------------------------

describe('prefill du lot', () => {
  it('chaque prefill appartient à SUPPORTED_PREFILL_PATHS ou vaut « today »', () => {
    let count = 0;
    for (const def of LOT_DEFS) {
      for (const step of def.steps) {
        if (step.kind !== 'form') continue;
        for (const field of step.fields) {
          if (field.prefill === undefined) continue;
          count += 1;
          const ok = field.prefill === 'today' || SUPPORTED_PREFILL_PATHS.includes(field.prefill);
          expect({ def: def.key, field: field.key, prefill: field.prefill, ok }).toMatchObject({ ok: true });
        }
      }
    }
    expect(count).toBeGreaterThan(0);
  });
});
