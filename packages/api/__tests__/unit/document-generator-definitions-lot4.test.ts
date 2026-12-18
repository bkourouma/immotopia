/**
 * Générateur de documents, lot 4 : catégories « financier », « administratif » et « juridique ».
 *
 * Le test est écrit pour le résultat final : la liste des clés attendues vient de
 * `docs/generateur-documents/CATALOGUE.json`, les valeurs de formulaire et le contexte de rendu
 * sont fabriqués par code à partir des champs et de `SUPPORTED_PREFILL_PATHS`. Une définition
 * absente fait échouer son propre test (« définition absente »), sans jamais planter les autres.
 * Aucune base : l'identité de l'agence est simulée.
 */
import fs from 'fs';
import path from 'path';
import { PDFDocument } from 'pdf-lib';
import PizZip from 'pizzip';

jest.setTimeout(120000);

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
  EntityKind,
  EntityStepDef,
  FieldDef
} from '../../src/services/document-generator/types';

// ---------------------------------------------------------------------------
// Catalogue JSON et permissions RBAC connues
// ---------------------------------------------------------------------------

interface CatalogueEntity {
  kind: string;
  required?: boolean;
}
interface CatalogueEntry {
  key: string;
  categoryKey: string;
  entities?: CatalogueEntity[];
}

const CATALOGUE: CatalogueEntry[] = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../../../docs/generateur-documents/CATALOGUE.json'), 'utf8')
) as CatalogueEntry[];

const CATEGORIES = ['financier', 'administratif', 'juridique'] as const;
type Category = (typeof CATEGORIES)[number];

const catalogueKeys = (category: string): string[] =>
  CATALOGUE.filter(entry => entry.categoryKey === category).map(entry => entry.key);

const SUPPORTED_KINDS: readonly EntityKind[] = [
  'property',
  'lease',
  'contact',
  'owner',
  'tenantClient',
  'vendor',
  'syndicate',
  'coOwner',
  'maintenanceTicket',
  'user'
];

let knownPermissionsCache: Set<string> | undefined;
function knownPermissions(): Set<string> {
  if (knownPermissionsCache) return knownPermissionsCache;
  const prismaDir = path.resolve(__dirname, '../../prisma');
  const files: string[] = [];
  const seedsDir = path.join(prismaDir, 'seeds');
  for (const name of fs.readdirSync(seedsDir)) {
    if (name.endsWith('.ts')) files.push(path.join(seedsDir, name));
  }
  const migrationsDir = path.join(prismaDir, 'migrations');
  for (const name of fs.readdirSync(migrationsDir)) {
    const file = path.join(migrationsDir, name, 'migration.sql');
    if (fs.existsSync(file)) files.push(file);
  }
  const known = new Set<string>();
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    for (const match of content.matchAll(/['"]([A-Z][A-Z0-9_]{3,})['"]/g)) known.add(match[1]);
  }
  knownPermissionsCache = known;
  return known;
}

// ---------------------------------------------------------------------------
// Outils sur les définitions
// ---------------------------------------------------------------------------

const defsOfCategory = (category: string): DocumentDefinition[] =>
  ALL_DEFINITIONS.filter(def => def.categoryKey === category);

function engineDefOrFail(key: string, category: string): EngineDefinition {
  const def = ALL_DEFINITIONS.find(candidate => candidate.key === key);
  if (!def) throw new Error(`définition absente : ${key}`);
  if (def.categoryKey !== category)
    throw new Error(`${key} : categoryKey « ${def.categoryKey} », attendu « ${category} »`);
  if (def.source !== 'engine') throw new Error(`${key} n'est pas une définition engine`);
  return def;
}

const formFields = (def: DocumentDefinition): FieldDef[] =>
  def.steps.flatMap(step => (step.kind === 'form' ? step.fields : []));

const entitySteps = (def: DocumentDefinition): EntityStepDef[] =>
  def.steps.filter((step): step is EntityStepDef => step.kind === 'entity');

// ---------------------------------------------------------------------------
// Génération des valeurs de formulaire
// ---------------------------------------------------------------------------

function sampleValue(field: FieldDef): unknown {
  switch (field.type) {
    case 'text':
    case 'textarea':
      return `Exemple ${field.key}`;
    case 'number':
      return 1;
    case 'money':
      return 125000;
    case 'date':
      return '2026-12-15';
    case 'select':
      return field.options?.[0]?.value ?? 'Exemple';
    case 'multiselect': {
      const picked = (field.options ?? []).slice(0, 2).map(option => option.value);
      return picked.length > 0 ? picked : ['Exemple'];
    }
    case 'checkbox':
      return true;
    case 'email':
      return 'exemple@exemple.ci';
    case 'phone':
      return '+225 07 00 00 00';
    default:
      return 'Exemple';
  }
}

interface Variant {
  name: string;
  values: Record<string, unknown>;
  /** Contexte de rendu « complet » (toutes les racines) ou « minimal ». */
  fullScope: boolean;
}

const MAX_SHOWIF_VARIANTS = 4;

function buildVariants(def: DocumentDefinition): Variant[] {
  const fields = formFields(def);
  const full: Record<string, unknown> = {};
  const minimal: Record<string, unknown> = {};
  for (const field of fields) {
    full[field.key] = sampleValue(field);
    if (field.required) minimal[field.key] = sampleValue(field);
  }
  const variants: Variant[] = [
    { name: 'minimale', values: minimal, fullScope: false },
    { name: 'complète', values: full, fullScope: true }
  ];

  const seen = new Set<string>();
  for (const field of fields) {
    if (!field.showIf || variants.length >= 2 + MAX_SHOWIF_VARIANTS) continue;
    const { field: pilotKey, equals } = field.showIf;
    const id = `${pilotKey}=${String(equals)}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const pilot = fields.find(candidate => candidate.key === pilotKey);
    if (!pilot) continue;
    // Un pilote coché obligatoire ne peut pas valoir « faux » : la validation le refuserait à juste titre.
    if (pilot.type === 'checkbox' && pilot.required && equals === false) continue;
    // Valeur déjà celle de la variante complète : rien de nouveau à couvrir.
    if (full[pilotKey] === equals) continue;
    variants.push({ name: `showIf ${id}`, values: { ...full, [pilotKey]: equals }, fullScope: true });
  }
  return variants;
}

// ---------------------------------------------------------------------------
// Génération du contexte de rendu
// ---------------------------------------------------------------------------

function sampleForPath(pathName: string): unknown {
  if (pathName === 'today') return '2026-12-15';
  if (pathName === 'lease.currency') return 'FCFA';
  const leaf = pathName.split('.').pop() ?? pathName;
  if (/Date$/.test(leaf)) return '2026-12-15';
  if (/Amount$/.test(leaf) || ['dueDay', 'surface', 'rooms'].includes(leaf)) return 125000;
  return `Exemple ${pathName}`;
}

function setPath(target: Record<string, unknown>, pathName: string, value: unknown): void {
  const parts = pathName.split('.');
  let cursor = target;
  for (const part of parts.slice(0, -1)) {
    const next = cursor[part];
    if (typeof next === 'object' && next !== null) {
      cursor = next as Record<string, unknown>;
    } else {
      const created: Record<string, unknown> = {};
      cursor[part] = created;
      cursor = created;
    }
  }
  cursor[parts[parts.length - 1]] = value;
}

function buildFullContext(): Record<string, unknown> {
  const ctx: Record<string, unknown> = {};
  for (const pathName of SUPPORTED_PREFILL_PATHS) setPath(ctx, pathName, sampleForPath(pathName));
  return ctx;
}

const NAME_KEY: Record<EntityKind, string> = {
  property: 'title',
  lease: 'number',
  contact: 'fullName',
  owner: 'fullName',
  tenantClient: 'fullName',
  vendor: 'name',
  syndicate: 'name',
  coOwner: 'fullName',
  maintenanceTicket: 'title',
  user: 'fullName'
};

function buildMinimalContext(def: DocumentDefinition): Record<string, unknown> {
  const ctx: Record<string, unknown> = { today: '2026-12-15', agency: { name: 'Agence Étoile' } };
  for (const step of entitySteps(def)) {
    if (!step.required) continue;
    ctx[step.entity] = { id: `${step.entity}-1`, [NAME_KEY[step.entity] ?? 'id']: `Exemple ${step.entity}` };
  }
  return ctx;
}

const FULL_CONTEXT = buildFullContext();

// ---------------------------------------------------------------------------
// Rendu et contrôle des sorties
// ---------------------------------------------------------------------------

const NUMBER = 'DOC-2026-0001';

async function render(def: EngineDefinition, scope: Record<string, unknown>, format: 'pdf' | 'docx') {
  return renderEngineDocument({
    template: def.template,
    scope,
    format,
    tenantId: 't1',
    number: NUMBER,
    date: new Date(Date.UTC(2026, 11, 15))
  });
}

function docxText(buffer: Buffer): string {
  const xml = new PizZip(buffer).file('word/document.xml')?.asText() ?? '';
  return xml.replace(/<[^>]+>/g, '');
}

/** Premier défaut trouvé dans un texte rendu, ou `null`. */
function textDefect(text: string): string | null {
  if (text.includes('undefined')) return 'contient « undefined »';
  if (text.includes('[object')) return 'contient « [object »';
  if (text.includes('{{')) return 'contient « {{ » (variable non résolue)';
  if (/\bNaN\b/.test(text)) return 'contient « NaN »';
  return null;
}

/** Rend une définition dans toutes ses variantes et lève au premier défaut (message explicite). */
async function checkRendering(def: EngineDefinition): Promise<void> {
  const problems: string[] = [];
  for (const variant of buildVariants(def)) {
    const where = `${def.key} [${variant.name}]`;
    let values: Record<string, unknown>;
    try {
      values = validateValues(def, variant.values);
    } catch (error) {
      problems.push(`${where} : valeurs générées refusées par validateValues : ${(error as Error).message}`);
      continue;
    }
    const scope: Record<string, unknown> = {
      ...(variant.fullScope ? FULL_CONTEXT : buildMinimalContext(def)),
      values
    };

    const resolved = resolveEngineTemplate(def.template, { ...scope, number: NUMBER, title: def.label });
    const resolvedDefect = textDefect(JSON.stringify(resolved));
    if (resolvedDefect) problems.push(`${where} : gabarit résolu ${resolvedDefect}`);

    const pdf = await render(def, scope, 'pdf');
    if (pdf.buffer.length === 0) problems.push(`${where} : PDF vide`);
    if (pdf.buffer.subarray(0, 4).toString() !== '%PDF') problems.push(`${where} : PDF sans en-tête %PDF`);
    else if ((await PDFDocument.load(pdf.buffer)).getPageCount() < 1) problems.push(`${where} : PDF sans page`);
    if (!pdf.title || pdf.title.trim() === '' || pdf.title === 'Document') {
      problems.push(`${where} : titre rendu vide ou « Document »`);
    }

    const docx = await render(def, scope, 'docx');
    if (docx.buffer.length === 0) problems.push(`${where} : DOCX vide`);
    const defect = textDefect(docxText(docx.buffer));
    if (defect) problems.push(`${where} : DOCX ${defect}`);
  }
  if (problems.length > 0) throw new Error(`Rendu défectueux :\n- ${problems.join('\n- ')}`);
}

/** Documents résolus (gabarit appliqué) pour chaque variante ; les valeurs refusées sont ignorées (couvert par le test de rendu). */
function resolvedVariants(def: EngineDefinition): { name: string; doc: ReturnType<typeof resolveEngineTemplate> }[] {
  const out: { name: string; doc: ReturnType<typeof resolveEngineTemplate> }[] = [];
  for (const variant of buildVariants(def)) {
    let values: Record<string, unknown>;
    try {
      values = validateValues(def, variant.values);
    } catch {
      continue;
    }
    const scope: Record<string, unknown> = {
      ...(variant.fullScope ? FULL_CONTEXT : buildMinimalContext(def)),
      values
    };
    out.push({
      name: variant.name,
      doc: resolveEngineTemplate(def.template, { ...scope, number: NUMBER, title: def.label })
    });
  }
  return out;
}

/** Valeur de sous-titre inacceptable (tiret long isolé), ou `null`. */
function subtitleDefect(subtitle: string): string | null {
  const text = subtitle.trim();
  if (text === '—') return 'sous-titre réduit à « — »';
  if (text.endsWith('—')) return 'sous-titre terminé par « — »';
  if (text.includes('| —')) return 'sous-titre contenant « | — »';
  if (/—\s*\|/.test(text)) return 'sous-titre contenant « — | »';
  return null;
}

// ---------------------------------------------------------------------------
// Contrôles globaux
// ---------------------------------------------------------------------------

describe('Lot 4 : catalogue', () => {
  it('toutes les définitions du catalogue sont valides (assertValidDefinitions)', () => {
    expect(() => assertValidDefinitions(ALL_DEFINITIONS)).not.toThrow();
  });

  it('aucune clé dupliquée, clés en kebab-case dans financier, administratif et juridique', () => {
    const keys = ALL_DEFINITIONS.filter(def => (CATEGORIES as readonly string[]).includes(def.categoryKey)).map(
      def => def.key
    );
    const duplicates = keys.filter((key, index) => keys.indexOf(key) !== index);
    expect({ duplicates }).toEqual({ duplicates: [] });
    const notKebab = keys.filter(key => !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(key));
    expect({ notKebab }).toEqual({ notKebab: [] });

    const jsonKeys = CATEGORIES.flatMap(catalogueKeys);
    const jsonDuplicates = jsonKeys.filter((key, index) => jsonKeys.indexOf(key) !== index);
    expect({ jsonDuplicates }).toEqual({ jsonDuplicates: [] });
  });
});

// ---------------------------------------------------------------------------
// Une catégorie
// ---------------------------------------------------------------------------

describe.each(CATEGORIES)('Lot 4 : %s', (category: Category) => {
  const expectedKeys = catalogueKeys(category);

  it('couvre toutes les clés du catalogue JSON', () => {
    const present = new Map(ALL_DEFINITIONS.map(def => [def.key, def.categoryKey]));
    const missing = expectedKeys.filter(key => !present.has(key));
    const wrongCategory = expectedKeys.filter(key => present.has(key) && present.get(key) !== category);
    expect({ category, attendu: expectedKeys.length, missing, wrongCategory }).toEqual({
      category,
      attendu: expectedKeys.length,
      missing: [],
      wrongCategory: []
    });
  });

  it('ne définit aucune clé hors catalogue JSON', () => {
    const extra = defsOfCategory(category)
      .map(def => def.key)
      .filter(key => !expectedKeys.includes(key));
    if (extra.length > 0) console.warn(`Lot 4 : ${category} : clés absentes du JSON : ${extra.join(', ')}`);
  });

  describe.each(expectedKeys)('%s', key => {
    it('définition conforme (formats, prefill, permissions, entités)', () => {
      const def = engineDefOrFail(key, category);
      expect(def.formats).toEqual(expect.arrayContaining(['pdf', 'docx']));

      const badPrefill: string[] = [];
      for (const field of formFields(def)) {
        if (field.prefill !== undefined && !SUPPORTED_PREFILL_PATHS.includes(field.prefill)) {
          badPrefill.push(`${field.key} → ${field.prefill}`);
        }
      }
      expect({ badPrefill }).toEqual({ badPrefill: [] });

      const known = knownPermissions();
      const badPermissions: string[] = [];
      const permissions: [string, string | undefined][] = [
        ['requiredPermission', def.requiredPermission],
        ['viewPermission', def.viewPermission],
        ['voidPermission', def.voidPermission]
      ];
      for (const [name, value] of permissions) {
        if (value === undefined && name !== 'requiredPermission') continue;
        if (!value || value.startsWith('PROPOSED:') || !known.has(value)) {
          badPermissions.push(`${name} = ${String(value)}`);
        }
      }
      expect({ badPermissions }).toEqual({ badPermissions: [] });

      // Cohérence métier légère avec le JSON : les entités obligatoires de types supportés.
      const entry = CATALOGUE.find(candidate => candidate.key === key);
      const requiredKinds = (entry?.entities ?? [])
        .filter(entity => entity.required && (SUPPORTED_KINDS as readonly string[]).includes(entity.kind))
        .map(entity => entity.kind);
      const defKinds = entitySteps(def).map(step => step.entity as string);
      const missingKinds = [...new Set(requiredKinds)].filter(kind => !defKinds.includes(kind));
      expect({ missingKinds }).toEqual({ missingKinds: [] });
      if (defKinds.length < requiredKinds.length) {
        console.warn(
          `Lot 4 : ${key} : ${defKinds.length} étape(s) entity pour ${requiredKinds.length} entité(s) obligatoire(s) du JSON`
        );
      }
    });

    it('rendu PDF et DOCX', async () => {
      await checkRendering(engineDefOrFail(key, category));
    });

    it("droits d'annulation : jamais un simple droit de lecture", () => {
      const def = engineDefOrFail(key, category);
      const bad: string[] = [];
      const effective = def.voidPermission ?? def.requiredPermission;
      if (/_(VIEW|READ)$/.test(effective)) {
        bad.push(
          `${key} : ${def.voidPermission ? 'voidPermission' : 'requiredPermission (défaut de voidPermission)'} = ${effective}`
        );
      }
      if (def.voidPermission && /_(VIEW|READ)$/.test(def.voidPermission) && !bad.length) {
        bad.push(`${key} : voidPermission = ${def.voidPermission}`);
      }
      if (category === 'financier') {
        if (!def.viewPermission) bad.push(`${key} : viewPermission non défini explicitement`);
        if (!def.voidPermission) bad.push(`${key} : voidPermission non défini explicitement`);
      }
      expect({ bad }).toEqual({ bad: [] });
    });

    it('numérotation des sections continue (aucune ou 1, 2, 3...)', () => {
      const def = engineDefOrFail(key, category);
      const problems: string[] = [];
      for (const { name, doc } of resolvedVariants(def)) {
        const headings = doc.sections.map(section => section.heading).filter((h): h is string => !!h);
        const numbers = headings.map(h => /^\s*(\d+)[.)]\s/.exec(h)?.[1]);
        const numbered = numbers.filter(n => n !== undefined);
        if (numbered.length === 0) continue;
        const continuous = numbered.every((n, index) => Number(n) === index + 1);
        if (numbered.length !== headings.length || !continuous) {
          problems.push(`${key} [${name}] : titres ${JSON.stringify(headings)}`);
        }
      }
      expect({ problems }).toEqual({ problems: [] });
    });

    it('sous-titre propre (pas de tiret isolé, numéro ni date dupliqués)', () => {
      const def = engineDefOrFail(key, category);
      const rawSubtitle = def.template.subtitle ?? '';
      const duplicatesMeta = rawSubtitle.includes('{{today | date}}') || rawSubtitle.includes('{{number}}');
      const problems: string[] = [];
      for (const { name, doc } of resolvedVariants(def)) {
        if (!doc.subtitle) continue;
        const defect = subtitleDefect(doc.subtitle);
        if (defect) problems.push(`${key} [${name}] : ${defect} (« ${doc.subtitle} »)`);
        if (duplicatesMeta) {
          if (doc.subtitle.includes(NUMBER))
            problems.push(`${key} [${name}] : sous-titre contenant le numéro (« ${doc.subtitle} »)`);
          if (/\bN°\s*DOC-/.test(doc.subtitle))
            problems.push(`${key} [${name}] : sous-titre contenant « N° DOC- » (« ${doc.subtitle} »)`);
          if (doc.subtitle.includes('15/12/2026'))
            problems.push(`${key} [${name}] : sous-titre contenant la date du jour (« ${doc.subtitle} »)`);
        }
      }
      expect({ problems }).toEqual({ problems: [] });
    });

    if (category === 'juridique') {
      it('placeholders des délais sans point de départ doublé', () => {
        const def = engineDefOrFail(key, category);
        const bad: string[] = [];
        for (const field of formFields(def)) {
          if (!field.placeholder) continue;
          if (/à compter|à partir de/i.test(field.placeholder)) {
            bad.push(`${key} : champ ${field.key} : placeholder « ${field.placeholder} »`);
          }
        }
        expect({ bad }).toEqual({ bad: [] });
      });
    }

    if (category === 'juridique') {
      it('mention « Modèle indicatif » en fin de document', async () => {
        const def = engineDefOrFail(key, category);
        expect(def.template.closing ?? '').toContain('Modèle indicatif');
        expect(def.template.closing ?? '').toContain('professionnel du droit');
        const variant = buildVariants(def)[0];
        const scope = { ...buildMinimalContext(def), values: validateValues(def, variant.values) };
        const text = docxText((await render(def, scope, 'docx')).buffer);
        expect(text).toContain('Modèle indicatif');
        expect(text).toContain('professionnel du droit');
      });
    }
  });
});
