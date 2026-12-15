/**
 * Générateur de documents, lot 2 : locatif, état des lieux, vente, gestion, promotion.
 * Valide chaque définition de ces catégories : couverture du catalogue JSON, rendu PDF/DOCX avec
 * des valeurs générées par code, rendu avec un contexte minimal, cohérence statique du gabarit.
 * Aucune base : l'identité de l'agence est simulée.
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

import { renderEngineDocument, resolveEngineTemplate } from '../../src/services/document-generator/engine';
import { SUPPORTED_PREFILL_PATHS } from '../../src/services/document-generator/prefill';
import { assertValidDefinitions } from '../../src/services/document-generator/registry';
import { validateValues } from '../../src/services/document-generator/validation';
import { ALL_DEFINITIONS } from '../../src/services/document-generator/definitions';
import type {
  DocumentDefinition,
  EngineDefinition,
  FieldDef,
  FormStepDef
} from '../../src/services/document-generator/types';

jest.setTimeout(30000);

const CATEGORIES = ['locatif', 'etat-des-lieux', 'vente', 'gestion', 'promotion'] as const;
/** Équivalent documenté de l'existant `lease-notice-tenant`. */
const COVERED_BY_EQUIVALENT: Record<string, string> = { 'tenant-notice-leave': 'lease-notice-tenant' };
const BUILTIN_KEYS = ['lease-habitation', 'lease-commercial', 'rent-receipt', 'rent-statement'];
const SIGNATURE_PREFIXES = [
  'lease-',
  'sale-compromis',
  'sale-promesse-unilaterale',
  'sale-reservation-vefa',
  'sale-avant-contrat-reservation',
  'mgmt-mandat-'
];
const ALLOWED_ROOTS = new Set(['values', 'number', 'title', 'today', 'agency', 'actor']);
const TEST_DATE = '2026-12-15';

// ---------------------------------------------------------------------------
// Aides
// ---------------------------------------------------------------------------

interface CatalogueEntry {
  key: string;
  categoryKey: string;
  permission?: string;
}
const CATALOGUE: CatalogueEntry[] = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../../../docs/generateur-documents/CATALOGUE.json'), 'utf8')
);

function fieldsOf(def: DocumentDefinition): FieldDef[] {
  return def.steps.flatMap(step => (step.kind === 'form' ? step.fields : []));
}

function exampleValue(field: FieldDef): unknown {
  const options = field.options ?? [];
  switch (field.type) {
    case 'text':
      return 'Exemple';
    case 'textarea':
      return 'Exemple de texte';
    case 'number':
      return 1;
    case 'money':
      return 150000;
    case 'date':
      return TEST_DATE;
    case 'select':
      return options.length > 0 ? options[0].value : 'Exemple';
    case 'multiselect':
      return options.length > 0 ? options.slice(0, 2).map(option => option.value) : ['Exemple'];
    case 'checkbox':
      return true;
    case 'email':
      return 'exemple@example.com';
    case 'phone':
      return '+225 07 00 00 00';
    default:
      return 'Exemple';
  }
}

/** Valeurs brutes de tous les champs, avec chaque condition showIf satisfaite. */
function generateRawValues(def: DocumentDefinition): Record<string, unknown> {
  const fields = fieldsOf(def);
  const values: Record<string, unknown> = {};
  for (const field of fields) values[field.key] = exampleValue(field);
  for (const field of fields) {
    if (field.showIf) values[field.showIf.field] = field.showIf.equals;
  }
  return values;
}

function setPath(target: Record<string, unknown>, dotted: string, value: unknown): void {
  const parts = dotted.split('.');
  let current = target;
  for (const part of parts.slice(0, -1)) {
    if (typeof current[part] !== 'object' || current[part] === null) current[part] = {};
    current = current[part] as Record<string, unknown>;
  }
  current[parts[parts.length - 1]] = value;
}

function prefillExample(prefillPath: string): unknown {
  if (prefillPath === 'lease.currency') return 'FCFA';
  if (prefillPath === 'today' || /Date$/.test(prefillPath)) return TEST_DATE;
  if (/(Amount|surface|rooms|dueDay)$/.test(prefillPath)) return 1;
  return `Exemple ${prefillPath}`;
}

function fullScope(values: Record<string, unknown>, title: string): Record<string, unknown> {
  const scope: Record<string, unknown> = {};
  for (const prefillPath of SUPPORTED_PREFILL_PATHS) setPath(scope, prefillPath, prefillExample(prefillPath));
  // Les montants du bail sont affichés avec un vrai montant, pas un « 1 ».
  (scope.lease as Record<string, unknown>).rentAmount = 250000;
  return { ...scope, values, number: 'DOC-2026-0001', title };
}

function minimalScope(values: Record<string, unknown>): Record<string, unknown> {
  return { today: TEST_DATE, agency: { name: 'Agence Étoile' }, values };
}

async function render(def: EngineDefinition, scope: Record<string, unknown>, format: 'pdf' | 'docx') {
  return renderEngineDocument({
    template: def.template,
    scope,
    format,
    tenantId: 't1',
    number: 'DOC-2026-0001',
    date: new Date(Date.UTC(2026, 11, 15))
  });
}

function docxText(buffer: Buffer): string {
  const xml = new PizZip(buffer).file('word/document.xml')?.asText() ?? '';
  return xml.replace(/<[^>]+>/g, '');
}

/** Numéros des titres de section commençant par un numéro, dans l'ordre d'apparition. */
function headingNumbers(def: EngineDefinition, scope: Record<string, unknown>): number[] {
  const resolved = resolveEngineTemplate(def.template, { ...scope, number: 'DOC-2026-0001', title: 'Titre' });
  const numbers: number[] = [];
  for (const section of resolved.sections) {
    const match = /^\s*(?:Article\s+)?(\d+)\s*[.)\-–:]/i.exec(section.heading ?? '');
    if (match) numbers.push(Number(match[1]));
  }
  return numbers;
}

/** Structure résolue (équivalent du texte PDF) : aucune chaîne ne doit porter de valeur manquante. */
function resolvedBadText(def: EngineDefinition, scope: Record<string, unknown>): string | null {
  const resolved = resolveEngineTemplate(def.template, { ...scope, number: 'DOC-2026-0001', title: 'Titre' });
  return JSON.stringify(resolved).match(/undefined|\[object/)?.[0] ?? null;
}

const BAD_TEXT = /undefined|\[object|\{\{|\}\}/;

// ---------------------------------------------------------------------------
// Permissions connues (seeds + rbac-types)
// ---------------------------------------------------------------------------

function collectKnownPermissions(): Set<string> {
  const files: string[] = [path.resolve(__dirname, '../../src/types/rbac-types.ts')];
  const seedsDir = path.resolve(__dirname, '../../prisma/seeds');
  for (const name of fs.readdirSync(seedsDir)) {
    if (name.endsWith('.ts')) files.push(path.join(seedsDir, name));
  }
  const known = new Set<string>();
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    for (const match of text.matchAll(/['"`]([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)['"`]/g)) known.add(match[1]);
  }
  return known;
}
const KNOWN_PERMISSIONS = collectKnownPermissions();

// ---------------------------------------------------------------------------
// Catalogue complet
// ---------------------------------------------------------------------------

it('catalogue complet valide', () => {
  expect(() => assertValidDefinitions(ALL_DEFINITIONS)).not.toThrow();
});

it('permissions connues : jeux de contrôle présents', () => {
  for (const permission of [
    'RENTAL_DOCUMENTS_GENERATE',
    'RENTAL_DOCUMENTS_VIEW',
    'RENTAL_DOCUMENTS_EDIT',
    'DOCUMENT_GENERATOR_USE'
  ]) {
    expect({ permission, known: KNOWN_PERMISSIONS.has(permission) }).toEqual({ permission, known: true });
  }
});

// ---------------------------------------------------------------------------
// Une suite par catégorie
// ---------------------------------------------------------------------------

for (const category of CATEGORIES) {
  describe(category, () => {
    const defs = ALL_DEFINITIONS.filter(def => def.categoryKey === category);

    it('la catégorie contient des définitions', () => {
      expect({ category, count: defs.length > 0 ? 'ok' : 0 }).toEqual({ category, count: 'ok' });
    });

    it('couverture du catalogue JSON et clés uniques', () => {
      const expected = CATALOGUE.filter(entry => entry.categoryKey === category).map(entry => entry.key);
      const missing: string[] = [];
      for (const key of expected) {
        const target = COVERED_BY_EQUIVALENT[key] ?? key;
        const found = ALL_DEFINITIONS.find(def => def.key === target);
        if (!found || found.categoryKey !== category) missing.push(target);
      }
      expect({ category, missing }).toEqual({ category, missing: [] });

      const keys = defs.map(def => def.key);
      const duplicates = keys.filter((key, index) => keys.indexOf(key) !== index);
      expect({ category, duplicates }).toEqual({ category, duplicates: [] });
    });

    for (const def of defs) {
      it(`${def.key} : cohérence statique`, () => {
        const key = def.key;

        // Permissions existantes.
        const permissions = [def.requiredPermission, def.viewPermission, def.voidPermission].filter(
          (permission): permission is string => permission !== undefined
        );
        const unknownPermissions = permissions.filter(
          permission => !KNOWN_PERMISSIONS.has(permission) || permission.startsWith('PROPOSED')
        );
        expect({ key, unknownPermissions }).toEqual({ key, unknownPermissions: [] });

        // Préremplissages supportés.
        const badPrefills = fieldsOf(def)
          .filter(field => field.prefill !== undefined && !SUPPORTED_PREFILL_PATHS.includes(field.prefill))
          .map(field => `${field.key}: ${field.prefill}`);
        expect({ key, badPrefills }).toEqual({ key, badPrefills: [] });

        // Étapes formulaire non vides.
        const emptyForms = def.steps
          .filter((step): step is FormStepDef => step.kind === 'form' && step.fields.length === 0)
          .map(step => step.key);
        expect({ key, emptyForms }).toEqual({ key, emptyForms: [] });

        if (def.source !== 'engine') {
          expect({ key, builtin: BUILTIN_KEYS.includes(key) }).toEqual({ key, builtin: true });
          return;
        }

        expect({ key, formats: def.formats }).toEqual({ key, formats: ['pdf', 'docx'] });
        expect({ key, source: def.source }).toEqual({ key, source: 'engine' });

        const { template } = def;
        const serialized = JSON.stringify(template);
        const fieldKeys = new Set(fieldsOf(def).map(field => field.key));

        const unknownValues = [...new Set([...serialized.matchAll(/values\.([A-Za-z0-9_]+)/g)].map(m => m[1]))].filter(
          name => !fieldKeys.has(name)
        );
        expect({ key, unknownValues }).toEqual({ key, unknownValues: [] });

        const entityRoots = new Set(def.steps.filter(step => step.kind === 'entity').map(step => step.entity));
        const badRoots = [...new Set([...serialized.matchAll(/\{\{\s*([A-Za-z_]\w*)/g)].map(m => m[1]))].filter(
          root => !ALLOWED_ROOTS.has(root) && !entityRoots.has(root as never)
        );
        expect({ key, badRoots }).toEqual({ key, badRoots: [] });

        const unreferenced = fieldsOf(def)
          .filter(field => field.required)
          .map(field => field.key)
          .filter(name => !new RegExp(`values\\.${name}(?![A-Za-z0-9_])`).test(serialized));
        expect({ key, unreferencedRequired: unreferenced }).toEqual({ key, unreferencedRequired: [] });

        const blockCount = template.sections.reduce((total, section) => total + section.blocks.length, 0);
        expect({ key, hasContent: template.sections.length > 0 && blockCount > 0 }).toEqual({
          key,
          hasContent: true
        });

        if (SIGNATURE_PREFIXES.some(prefix => key.startsWith(prefix))) {
          expect({ key, signatures: (template.signatures ?? []).length > 0 }).toEqual({ key, signatures: true });
        }
      });

      if (def.source !== 'engine') continue;
      const engine = def;

      it(def.key, async () => {
        const key = engine.key;
        const raw = generateRawValues(engine);
        const values = validateValues(engine, raw);
        const scope = fullScope(values, `Titre ${key}`);

        // Rendu complet.
        const pdf = await render(engine, scope, 'pdf');
        expect({ key, pdfEmpty: pdf.buffer.length === 0 }).toEqual({ key, pdfEmpty: false });
        expect({ key, header: pdf.buffer.subarray(0, 4).toString() }).toEqual({ key, header: '%PDF' });
        const pages = (await PDFDocument.load(pdf.buffer)).getPageCount();
        expect({ key, pagesOk: pages >= 1 }).toEqual({ key, pagesOk: true });

        const docx = await render(engine, scope, 'docx');
        expect({ key, docxEmpty: docx.buffer.length === 0 }).toEqual({ key, docxEmpty: false });
        const text = docxText(docx.buffer);
        expect({ key, bad: text.match(BAD_TEXT)?.[0] ?? null }).toEqual({ key, bad: null });

        expect({ key, pdfStructure: resolvedBadText(engine, scope) }).toEqual({ key, pdfStructure: null });
        const fullNumbers = headingNumbers(engine, scope);
        expect({ key, mode: 'complet', numbers: fullNumbers }).toEqual({
          key,
          mode: 'complet',
          numbers: fullNumbers.map((_, index) => index + 1)
        });

        if (/Modèle\s+indicatif/.test(engine.template.closing ?? '')) {
          expect({ key, hasMention: /Modèle\s+indicatif/.test(text) }).toEqual({ key, hasMention: true });
        }

        // Rendu avec un contexte minimal : jamais d'erreur ni de valeur manquante visible.
        const required = Object.fromEntries(
          fieldsOf(engine)
            .filter(field => field.required && field.key in values)
            .map(field => [field.key, values[field.key]])
        );
        const minimal = minimalScope(required);
        expect({ key, pdfStructure: resolvedBadText(engine, minimal) }).toEqual({ key, pdfStructure: null });
        const minNumbers = headingNumbers(engine, minimal);
        expect({ key, mode: 'minimal', numbers: minNumbers }).toEqual({
          key,
          mode: 'minimal',
          numbers: minNumbers.map((_, index) => index + 1)
        });
        const minPdf = await render(engine, minimal, 'pdf');
        expect({ key, minPdfEmpty: minPdf.buffer.length === 0 }).toEqual({ key, minPdfEmpty: false });
        const minText = docxText((await render(engine, minimal, 'docx')).buffer);
        expect({ key, bad: minText.match(/undefined|\[object/)?.[0] ?? null }).toEqual({ key, bad: null });
      });
    }
  });
}
