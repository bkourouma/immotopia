import { t } from '../../i18n';
import { NotFoundError } from '../../middleware/error-middleware';
import { CATEGORY_LABELS, CATEGORY_ORDER } from './categories';
import { ALL_DEFINITIONS } from './definitions';
import type {
  CatalogResponse,
  DocumentDefinition,
  DocumentTypeDef,
  EntityStepDef,
  FieldDef,
  FormStepDef,
  StepDef
} from './types';

const KEBAB_CASE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const PREFILL_PATH = /^[a-zA-Z][\w]*(\.[\w]+)+$|^today$/;

const isBlank = (value: unknown): boolean => typeof value !== 'string' || value.trim() === '';

/**
 * Contrôle de cohérence du catalogue. Les messages sont des erreurs de développement
 * (pas de `t()`) : une définition invalide doit empêcher le démarrage du générateur, jamais
 * produire un écran à moitié fonctionnel.
 */
export function assertValidDefinitions(defs: DocumentDefinition[]): void {
  const problems: string[] = [];
  const seenKeys = new Set<string>();

  for (const def of defs) {
    const where = `Définition « ${def.key} »`;
    const fail = (message: string) => problems.push(`${where} : ${message}`);

    if (seenKeys.has(def.key)) fail('clé dupliquée.');
    seenKeys.add(def.key);
    if (isBlank(def.key) || !KEBAB_CASE.test(def.key)) fail('la clé doit être en kebab-case.');
    if (isBlank(def.requiredPermission)) fail('requiredPermission vide.');
    if (def.viewPermission !== undefined && isBlank(def.viewPermission)) fail('viewPermission vide.');
    if (def.voidPermission !== undefined && isBlank(def.voidPermission)) fail('voidPermission vide.');
    if (isBlank(def.label)) fail('label vide.');
    if (isBlank(def.categoryKey)) fail('categoryKey vide.');
    if (!Array.isArray(def.formats) || def.formats.length === 0) fail('formats vide.');

    const stepKeys = new Set<string>();
    const earlierSteps = new Map<string, StepDef>();
    const fieldKeys = new Set<string>();
    const fields: FieldDef[] = [];

    for (const step of def.steps ?? []) {
      if (stepKeys.has(step.key)) fail(`étape « ${step.key} » dupliquée.`);
      stepKeys.add(step.key);

      if (step.kind === 'entity') {
        if (step.dependsOn !== undefined) {
          const target = earlierSteps.get(step.dependsOn);
          if (!target || target.kind !== 'entity')
            fail(`l'étape « ${step.key} » dépend de « ${step.dependsOn} », qui n'est pas une étape précédente.`);
        }
      } else {
        for (const field of step.fields) {
          if (fieldKeys.has(field.key)) fail(`champ « ${field.key} » dupliqué.`);
          fieldKeys.add(field.key);
          fields.push(field);
        }
      }
      earlierSteps.set(step.key, step);
    }

    for (const field of fields) {
      const label = `champ « ${field.key} »`;
      if ((field.type === 'select' || field.type === 'multiselect') && !field.options?.length && !field.allowOther) {
        fail(`${label} de type ${field.type} sans options ni allowOther.`);
      }
      if (field.prefill !== undefined && !PREFILL_PATH.test(field.prefill)) {
        fail(`${label} : prefill « ${field.prefill} » mal formé.`);
      }
      if (field.showIf && !fieldKeys.has(field.showIf.field)) {
        fail(`${label} : showIf.field « ${field.showIf.field} » n'est pas un champ de la définition.`);
      }
    }

    if (def.source === 'engine') {
      if (!def.template) fail("source 'engine' sans template.");
    } else if (def.source === 'builtin-docx-template') {
      if (!def.builtin) {
        fail("source 'builtin-docx-template' sans builtin.");
      } else {
        const lease = (def.steps ?? []).find(step => step.key === def.builtin.leaseStepKey);
        if (!lease || lease.kind !== 'entity' || lease.entity !== 'lease') {
          fail(`builtin.leaseStepKey « ${def.builtin.leaseStepKey} » n'est pas une étape entity 'lease'.`);
        }
      }
    }
  }

  if (problems.length > 0) {
    throw new Error(`Catalogue du générateur de documents invalide :\n- ${problems.join('\n- ')}`);
  }
}

export interface DocumentRegistry {
  getDefinitions(): DocumentDefinition[];
  getDefinition(key: string): DocumentDefinition;
}

/** Registre sur une liste donnée (validée une fois à la création) ; sert surtout aux tests. */
export function createRegistry(defs: DocumentDefinition[]): DocumentRegistry {
  assertValidDefinitions(defs);
  const byKey = new Map(defs.map(def => [def.key, def]));
  return {
    getDefinitions: () => defs,
    getDefinition(key: string) {
      const def = byKey.get(key);
      if (!def) throw new NotFoundError(t('Type de document introuvable.'));
      return def;
    }
  };
}

let defaultRegistry: DocumentRegistry | undefined;

function registry(): DocumentRegistry {
  defaultRegistry ??= createRegistry(ALL_DEFINITIONS);
  return defaultRegistry;
}

export function getDefinitions(): DocumentDefinition[] {
  return registry().getDefinitions();
}

export function getDefinition(key: string): DocumentDefinition {
  return registry().getDefinition(key);
}

function publicStep(step: StepDef): StepDef {
  if (step.kind === 'entity') {
    const copy: EntityStepDef = { ...step, label: t(step.label) };
    if (step.filter) copy.filter = { ...step.filter };
    return copy;
  }
  const copy: FormStepDef = { ...step, label: t(step.label), fields: step.fields.map(publicField) };
  return copy;
}

function publicField(field: FieldDef): FieldDef {
  const copy: FieldDef = { ...field, label: t(field.label) };
  if (field.helpText !== undefined) copy.helpText = t(field.helpText);
  if (field.placeholder !== undefined) copy.placeholder = t(field.placeholder);
  if (field.options) copy.options = field.options.map(option => ({ value: option.value, label: t(option.label) }));
  if (Array.isArray(field.default)) copy.default = [...field.default];
  if (field.showIf) copy.showIf = { ...field.showIf };
  return copy;
}

/** Définition telle qu'envoyée au front : sans gabarit ni `builtin`, textes traduits, copie profonde. */
export function toPublicDef(def: DocumentDefinition): DocumentTypeDef {
  return {
    key: def.key,
    categoryKey: def.categoryKey,
    label: t(def.label),
    description: t(def.description),
    keywords: def.keywords.map(keyword => t(keyword)),
    requiredPermission: def.requiredPermission,
    steps: def.steps.map(publicStep),
    formats: [...def.formats],
    source: def.source
  };
}

/** Droit de lecture (historique, téléchargement) d'un type : `viewPermission`, sinon `requiredPermission`. */
export const viewPermissionOf = (def: DocumentDefinition): string => def.viewPermission ?? def.requiredPermission;

/** Droit d'annulation d'un type : `voidPermission`, sinon `requiredPermission`. */
export const voidPermissionOf = (def: DocumentDefinition): string => def.voidPermission ?? def.requiredPermission;

function categoryLabel(key: string): string {
  const label = CATEGORY_LABELS[key];
  return label ? t(label) : key.charAt(0).toUpperCase() + key.slice(1);
}

/** Catalogue filtré par permissions : types accessibles et catégories non vides, dans l'ordre d'affichage. */
export function buildCatalog(
  defs: DocumentDefinition[],
  hasPermission: (permissionKey: string) => boolean
): CatalogResponse {
  const allowed = defs.filter(def => hasPermission(def.requiredPermission));
  const counts = new Map<string, number>();
  for (const def of allowed) counts.set(def.categoryKey, (counts.get(def.categoryKey) ?? 0) + 1);

  const known = CATEGORY_ORDER.filter(key => counts.has(key));
  const unknown = [...counts.keys()].filter(key => !CATEGORY_ORDER.includes(key)).sort();

  return {
    categories: [...known, ...unknown].map(key => ({ key, label: categoryLabel(key), count: counts.get(key) ?? 0 })),
    types: allowed.map(toPublicDef)
  };
}
