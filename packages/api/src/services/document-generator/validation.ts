import { t } from '../../i18n';
import { BadRequestError } from '../../middleware/error-middleware';
import type { DocumentDefinition, FieldDef } from './types';

const MAX_ID_LENGTH = 100;
const MAX_TEXT = 500;
const MAX_TEXTAREA = 5000;
const MAX_OTHER = 200;
const MAX_MULTI = 50;
const MAX_EMAIL = 254;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
const PHONE_PATTERN = /^\+?[\d\s().-]{6,25}$/;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface GenerateInput {
  entities: Record<string, string>;
  values: Record<string, unknown>;
  format: 'pdf' | 'docx';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Étapes `entity` -> id (chaîne non vide, 100 caractères au plus). */
export function validateEntitiesInput(def: DocumentDefinition, entities: unknown): Record<string, string> {
  if (entities === undefined || entities === null) entities = {};
  if (!isRecord(entities)) throw new BadRequestError(t('Les entités choisies sont invalides.'));

  const entitySteps = def.steps.filter(step => step.kind === 'entity');
  const known = new Set(entitySteps.map(step => step.key));
  const result: Record<string, string> = {};

  for (const [key, value] of Object.entries(entities)) {
    if (!known.has(key)) throw new BadRequestError(t('Entité inconnue pour ce type de document : {{key}}.', { key }));
    if (value === undefined || value === null || value === '') continue;
    if (typeof value !== 'string' || value.trim() === '' || value.length > MAX_ID_LENGTH) {
      throw new BadRequestError(t('Identifiant invalide pour « {{label}} ».', { label: stepLabel(def, key) }));
    }
    result[key] = value;
  }

  for (const step of entitySteps) {
    if (step.required && !result[step.key]) {
      throw new BadRequestError(t('« {{label}} » est obligatoire.', { label: t(step.label) }));
    }
  }
  return result;
}

function stepLabel(def: DocumentDefinition, key: string): string {
  const step = def.steps.find(candidate => candidate.key === key);
  return step ? t(step.label) : key;
}

/** Évalue `showIf` contre les valeurs saisies. Sans condition, le champ est toujours visible. */
export function isFieldVisible(field: FieldDef, values: Record<string, unknown>): boolean {
  if (!field.showIf) return true;
  return values[field.showIf.field] === field.showIf.equals;
}

function isEmpty(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
}

function isRealDate(text: string): boolean {
  const match = DATE_PATTERN.exec(text);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function toNumber(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value.trim());
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

/** Normalise une valeur non vide. Renvoie la valeur ou lève `string` (problème, traduit). */
function normalize(field: FieldDef, value: unknown): unknown {
  const optionValues = (field.options ?? []).map(option => option.value);
  switch (field.type) {
    case 'text':
    case 'textarea': {
      const max = field.type === 'text' ? MAX_TEXT : MAX_TEXTAREA;
      if (typeof value !== 'string') throw t('texte attendu');
      if (value.length > max) throw t('{{max}} caractères au plus', { max });
      return value;
    }
    case 'number': {
      const number = toNumber(value);
      if (number === undefined) throw t('nombre attendu');
      return number;
    }
    case 'money': {
      const number = toNumber(value);
      if (number === undefined) throw t('montant attendu');
      if (number < 0) throw t('le montant ne peut pas être négatif');
      return number;
    }
    case 'date': {
      if (typeof value !== 'string' || !isRealDate(value)) throw t('date attendue (AAAA-MM-JJ)');
      return value;
    }
    case 'select': {
      if (typeof value !== 'string') throw t('valeur invalide');
      if (optionValues.includes(value)) return value;
      if (field.allowOther && value.length <= MAX_OTHER) return value;
      throw t('valeur non autorisée');
    }
    case 'multiselect': {
      if (!Array.isArray(value)) throw t('liste attendue');
      if (value.length > MAX_MULTI) throw t('{{max}} choix au plus', { max: MAX_MULTI });
      for (const item of value) {
        if (typeof item !== 'string' || item === '') throw t('valeur invalide');
        if (optionValues.includes(item)) continue;
        if (!field.allowOther || item.length > MAX_OTHER) throw t('valeur non autorisée');
      }
      return value as string[];
    }
    case 'checkbox': {
      if (typeof value !== 'boolean') throw t('oui ou non attendu');
      return value;
    }
    case 'email': {
      if (typeof value !== 'string' || value.length > MAX_EMAIL || !EMAIL_PATTERN.test(value.trim())) {
        throw t('adresse e-mail invalide');
      }
      return value.trim();
    }
    case 'phone': {
      if (typeof value !== 'string' || !PHONE_PATTERN.test(value.trim())) throw t('numéro de téléphone invalide');
      return value.trim();
    }
    default:
      throw t('type de champ inconnu');
  }
}

/**
 * Valide et normalise `values` contre les champs de toutes les étapes formulaire.
 * Champs cachés (showIf) et clés inconnues sont retirés ; toutes les erreurs sont collectées.
 */
export function validateValues(def: DocumentDefinition, raw: unknown): Record<string, unknown> {
  if (raw === undefined || raw === null) raw = {};
  if (!isRecord(raw)) throw new BadRequestError(t('Les valeurs saisies sont invalides.'));

  const fields = def.steps.flatMap(step => (step.kind === 'form' ? step.fields : []));
  const result: Record<string, unknown> = {};
  const errors: { field: string; message: string }[] = [];
  const addError = (field: FieldDef, problem: string) =>
    errors.push({ field: field.key, message: `${t(field.label)} : ${problem}` });

  // La visibilité se juge sur les valeurs brutes, comme le front : un champ conditionné par un
  // champ lui-même caché reste donc évalué sur ce que l'utilisateur a réellement envoyé.
  for (const field of fields) {
    if (!isFieldVisible(field, raw)) continue;
    const value = raw[field.key];

    if (isEmpty(value)) {
      if (field.required) addError(field, t('champ obligatoire'));
      continue;
    }

    try {
      const normalized = normalize(field, value);
      if (field.type === 'checkbox' && field.required && normalized !== true) {
        addError(field, t('doit être coché'));
        continue;
      }
      if (field.type === 'multiselect' && (normalized as string[]).length === 0) {
        if (field.required) addError(field, t('champ obligatoire'));
        continue;
      }
      result[field.key] = normalized;
    } catch (problem) {
      if (typeof problem !== 'string') throw problem;
      addError(field, problem);
    }
  }

  if (errors.length > 0) {
    throw new BadRequestError(errors.map(error => error.message).join('\n'), errors);
  }
  return result;
}

/** Entrée complète de `POST /generate` : format, entités, valeurs. */
export function validateGenerateInput(def: DocumentDefinition, input: unknown, format: unknown): GenerateInput {
  if (format !== 'pdf' && format !== 'docx') throw new BadRequestError(t('Format de document invalide.'));
  if (!def.formats.includes(format)) {
    throw new BadRequestError(t('Ce type de document n’est pas disponible au format demandé.'));
  }
  const body = input === undefined || input === null ? {} : input;
  if (!isRecord(body)) throw new BadRequestError(t('Requête invalide.'));

  const entities = validateEntitiesInput(def, body.entities);
  const values = validateValues(def, body.values);
  return { entities, values, format };
}
