import dayjs from 'dayjs';
import { dateFormat, formatNumber } from '../../i18n/format';
import { t } from '../../i18n/t';
import { formatMoney } from '../primitives/MoneyValue';
import type {
  DocumentTypeDef,
  EntitySearchParams,
  EntitySelection,
  EntityStepDef,
  FieldDef,
  FieldValue,
  FormStepDef,
  FormValues
} from '../../types/document-generator';

/**
 * Logique pure de l'assistant « Générateur de documents » : visibilité des
 * champs, valeurs initiales, préremplissage, validation, dépendances entre
 * étapes d'entité et mise en forme du récapitulatif. Aucun accès réseau ni
 * React ici : tout se teste sans rendu.
 */

const EMPTY_DISPLAY = '—';
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const PHONE_CHARS = /^[+\d\s.\-()]+$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ---------------------------------------------------------------- étapes

export function entityStepsOf(type: DocumentTypeDef): EntityStepDef[] {
  return type.steps.filter((step): step is EntityStepDef => step.kind === 'entity');
}

export function formStepsOf(type: DocumentTypeDef): FormStepDef[] {
  return type.steps.filter((step): step is FormStepDef => step.kind === 'form');
}

function allFields(type: DocumentTypeDef): FieldDef[] {
  return formStepsOf(type).flatMap(step => step.fields);
}

// ---------------------------------------------------------------- visibilité

/** Un champ sans `showIf` est toujours visible ; une case non cochée vaut `false`. */
export function isFieldVisible(field: FieldDef, values: FormValues): boolean {
  const condition = field.showIf;
  if (!condition) return true;
  const actual = values[condition.field];
  if (typeof condition.equals === 'boolean') return (actual ?? false) === condition.equals;
  return actual === condition.equals;
}

export function visibleFields(fields: FieldDef[], values: FormValues): FieldDef[] {
  return fields.filter(field => isFieldVisible(field, values));
}

// ---------------------------------------------------------------- valeurs

function defaultValueOf(field: FieldDef): FieldValue {
  if (field.default !== undefined) {
    return Array.isArray(field.default) ? [...field.default] : field.default;
  }
  if (field.type === 'checkbox') return false;
  if (field.type === 'multiselect') return [];
  return undefined;
}

/** Valeurs de départ : `default` de chaque champ (case décochée, liste vide à défaut). */
export function buildInitialValues(type: DocumentTypeDef): FormValues {
  const values: FormValues = {};
  for (const field of allFields(type)) {
    const initial = defaultValueOf(field);
    if (initial !== undefined) values[field.key] = initial;
  }
  return values;
}

function isBlankPrefill(value: FieldValue): boolean {
  return value === null || value === undefined || value === '';
}

/**
 * Applique un préremplissage serveur : il écrase les valeurs courantes, sauf
 * celles que l'utilisateur a déjà modifiées, et une valeur vide n'efface rien.
 */
export function mergePrefill(current: FormValues, prefilled: FormValues, touched: ReadonlySet<string>): FormValues {
  const merged: FormValues = { ...current };
  for (const [key, value] of Object.entries(prefilled)) {
    if (touched.has(key) || isBlankPrefill(value)) continue;
    merged[key] = value;
  }
  return merged;
}

/**
 * Retire les valeurs des champs masqués par `showIf` et les clés inconnues.
 * Les champs sont parcourus dans l'ordre : un champ masqué n'active plus ceux
 * qui en dépendent.
 */
export function pruneHiddenValues(type: DocumentTypeDef, values: FormValues): FormValues {
  const working: FormValues = { ...values };
  const result: FormValues = {};
  for (const field of allFields(type)) {
    if (isFieldVisible(field, working)) {
      if (field.key in values) result[field.key] = values[field.key];
    } else {
      delete working[field.key];
    }
  }
  return result;
}

// ---------------------------------------------------------------- validation

function isEmptyValue(field: FieldDef, value: FieldValue): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.length === 0;
  if (field.type === 'checkbox') return value === false;
  return false;
}

function isValidIsoDate(value: string): boolean {
  if (ISO_DATE.test(value)) {
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  }
  return dayjs(value).isValid();
}

function toNumber(value: FieldValue): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value.replace(/\s/g, '').replace(',', '.'));
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function optionValues(field: FieldDef): string[] {
  return (field.options ?? []).map(option => option.value);
}

/** Message d'erreur d'un champ renseigné (le « obligatoire » est traité à part). */
function typeError(field: FieldDef, value: FieldValue): string | undefined {
  switch (field.type) {
    case 'email':
      return typeof value === 'string' && EMAIL.test(value.trim()) ? undefined : t('Adresse e-mail invalide');
    case 'phone': {
      const text = typeof value === 'string' ? value.trim() : '';
      const digits = text.replace(/\D/g, '');
      return PHONE_CHARS.test(text) && digits.length >= 8 ? undefined : t('Numéro de téléphone invalide');
    }
    case 'number': {
      return toNumber(value) === null ? t('Nombre invalide') : undefined;
    }
    case 'money': {
      const amount = toNumber(value);
      if (amount === null) return t('Montant invalide');
      return amount < 0 ? t('Le montant ne peut pas être négatif') : undefined;
    }
    case 'date':
      return typeof value === 'string' && isValidIsoDate(value) ? undefined : t('Date invalide');
    case 'select': {
      if (field.allowOther || !field.options) return undefined;
      return typeof value === 'string' && optionValues(field).includes(value) ? undefined : t('Choix invalide');
    }
    case 'multiselect': {
      if (!Array.isArray(value)) return t('Choix invalide');
      if (field.allowOther || !field.options) return undefined;
      const allowed = optionValues(field);
      return value.every(item => allowed.includes(item)) ? undefined : t('Choix invalide');
    }
    default:
      return undefined;
  }
}

/** Erreurs par clé de champ ; seuls les champs visibles sont contrôlés. */
export function validateFields(fields: FieldDef[], values: FormValues): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const field of visibleFields(fields, values)) {
    const value = values[field.key];
    if (isEmptyValue(field, value)) {
      if (field.required) errors[field.key] = t('Ce champ est obligatoire');
      continue;
    }
    // Une case cochée ou décochée n'a pas d'autre contrôle de format.
    if (field.type === 'checkbox') continue;
    const message = typeError(field, value);
    if (message) errors[field.key] = message;
  }
  return errors;
}

// ---------------------------------------------------------------- entités

/** Étape parente d'une étape d'entité (par clé), si elle existe. */
function parentStepOf(step: EntityStepDef, type: DocumentTypeDef): EntityStepDef | undefined {
  if (!step.dependsOn) return undefined;
  return entityStepsOf(type).find(candidate => candidate.key === step.dependsOn);
}

/** Paramètre de filtre porté par l'entité du parent : `propertyId`, `leaseId`, sinon `<entité>Id`. */
function parentParamName(parent: EntityStepDef): string {
  if (parent.entity === 'property') return 'propertyId';
  if (parent.entity === 'lease') return 'leaseId';
  return `${parent.entity}Id`;
}

export function entityFilterParams(
  step: EntityStepDef,
  type: DocumentTypeDef,
  selection: EntitySelection
): EntitySearchParams {
  const params: EntitySearchParams = {};
  const parent = parentStepOf(step, type);
  if (parent) params[parentParamName(parent)] = selection[parent.key];
  return { ...params, ...(step.filter ?? {}) };
}

/** Étapes d'entité qui dépendent (directement ou non) de `stepKey` : à vider quand elle change. */
export function dependentStepKeys(type: DocumentTypeDef, stepKey: string): string[] {
  const steps = entityStepsOf(type);
  const found: string[] = [];
  const queue = [stepKey];
  while (queue.length > 0) {
    const current = queue.shift() as string;
    for (const step of steps) {
      if (step.dependsOn === current && !found.includes(step.key) && step.key !== stepKey) {
        found.push(step.key);
        queue.push(step.key);
      }
    }
  }
  return found;
}

/** Une étape qui dépend d'une autre ne peut être remplie qu'une fois sa parente choisie. */
export function isEntityStepReady(step: EntityStepDef, selection: EntitySelection): boolean {
  return !step.dependsOn || Boolean(selection[step.dependsOn]);
}

// ---------------------------------------------------------------- affichage

function optionLabel(field: FieldDef, value: string): string {
  return field.options?.find(option => option.value === value)?.label ?? value;
}

function formatDate(value: string): string {
  const parsed = dayjs(value);
  return parsed.isValid() ? parsed.format(dateFormat('short')) : value;
}

/** Valeur lisible pour le récapitulatif ; « — » quand elle est vide. */
export function formatFieldValue(field: FieldDef, value: FieldValue): string {
  if (field.type === 'checkbox') return value === true ? t('Oui') : t('Non');
  if (isEmptyValue(field, value)) return EMPTY_DISPLAY;
  switch (field.type) {
    case 'money': {
      const amount = toNumber(value);
      return amount === null ? String(value) : formatMoney(amount);
    }
    case 'number': {
      const amount = toNumber(value);
      return amount === null ? String(value) : formatNumber(amount);
    }
    case 'date':
      return typeof value === 'string' ? formatDate(value) : String(value);
    case 'select':
      return optionLabel(field, String(value));
    case 'multiselect':
      return Array.isArray(value) ? value.map(item => optionLabel(field, item)).join(', ') : String(value);
    default:
      return String(value);
  }
}
