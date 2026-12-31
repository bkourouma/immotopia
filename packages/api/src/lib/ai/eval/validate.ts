import { Prisma } from '@prisma/client';
import {
  EVAL_DATE_TOKENS,
  EVAL_MODULES,
  EVAL_NUMBER_TOKENS,
  EVAL_QUESTION_TYPES,
  type EvalModule,
  type EvalQuestion,
  type EvalSource
} from './types';

/** Contrôle statique de la banque contre le schéma Prisma (DMMF) : sans base. */

export const EVAL_ID_PREFIXES: Record<EvalModule, string> = {
  gestion_locative: 'loc',
  biens_mandats: 'bien',
  crm: 'crm',
  finance: 'fin',
  syndic: 'syn',
  patrimoine: 'pat',
  chantiers_stock: 'cha',
  maintenance: 'mnt',
  administration: 'adm'
};

/** Champs qui ne doivent jamais servir de libellé, de valeur ni de filtre. */
const SECRET_FIELD = /password|token|secret|hash|iban|apikey/i;
const LOGICAL_KEYS = new Set(['AND', 'OR', 'NOT']);
const RELATION_FILTERS = new Set(['some', 'none', 'every', 'is', 'isNot']);

type Model = (typeof Prisma.dmmf.datamodel.models)[number];

export function findModel(name: string): Model | undefined {
  return Prisma.dmmf.datamodel.models.find(model => model.name === name);
}

const findField = (model: Model, name: string) => model.fields.find(field => field.name === name);

/** Chemin de la colonne d'agence du modèle : déclaré, sinon `tenantId` / `tenant_id`. */
export function tenantPathOf(source: Pick<EvalSource, 'model' | 'tenantPath'>): string | null {
  if (source.tenantPath) return source.tenantPath;
  const model = findModel(source.model);
  if (!model) return null;
  return ['tenantId', 'tenant_id'].find(name => findField(model, name)) ?? null;
}

/** Suit un chemin de champs ; renvoie le dernier champ, ou un message d'erreur. */
function walkPath(model: Model, path: string): { type: string; name: string } | string {
  let current = model;
  const segments = path.split('.').filter(segment => !RELATION_FILTERS.has(segment));
  for (let index = 0; index < segments.length; index += 1) {
    const field = findField(current, segments[index]);
    if (!field) return `champ inconnu ${current.name}.${segments[index]}`;
    if (SECRET_FIELD.test(field.name)) return `champ sensible ${current.name}.${field.name}`;
    if (index === segments.length - 1) return { type: field.type, name: field.name };
    if (field.kind !== 'object') return `${current.name}.${field.name} n'est pas une relation`;
    current = findModel(field.type) as Model;
  }
  return `chemin vide`;
}

function enumValues(name: string): string[] | null {
  const found = Prisma.dmmf.datamodel.enums.find(candidate => candidate.name === name);
  return found ? found.values.map(value => value.name) : null;
}

function checkToken(value: string, params: ReadonlySet<string>, errors: string[]): void {
  if (!value.startsWith('$')) return;
  if ((EVAL_DATE_TOKENS as readonly string[]).includes(value)) return;
  if ((EVAL_NUMBER_TOKENS as readonly string[]).includes(value)) return;
  if (value === '$userId') return;
  const param = /^\$param\.([A-Za-z]+)(\.value)?$/.exec(value);
  if (param && params.has(param[1])) return;
  errors.push(`jeton inconnu ${value}`);
}

function checkValues(value: unknown, enumName: string | null, params: ReadonlySet<string>, errors: string[]): void {
  if (Array.isArray(value)) {
    value.forEach(item => checkValues(item, enumName, params, errors));
  } else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (key === 'mode') continue;
      checkValues(item, enumName, params, errors);
    }
  } else if (typeof value === 'string') {
    checkToken(value, params, errors);
    const allowed = enumName ? enumValues(enumName) : null;
    if (allowed && !value.startsWith('$') && !allowed.includes(value)) {
      errors.push(`valeur ${value} absente de l'énumération ${enumName}`);
    }
  }
}

const TENANT_KEYS = ['tenantId', 'tenant_id'];
/** Modèles partagés entre agences : leurs relations multiples se filtrent par agence. */
const SHARED_MODELS = new Set(['Property', 'User']);

/** Un filtre `some` / `none` / `every` d'un modèle partagé doit porter `'$tenantId'`. */
function checkSharedRelation(model: Model, key: string, value: object, errors: string[]): void {
  const field = findField(model, key);
  if (!field || !SHARED_MODELS.has(model.name)) return;
  const related = findModel(field.type) as Model;
  const tenantKey = TENANT_KEYS.find(name => findField(related, name));
  if (!tenantKey) return;
  for (const [filter, nested] of Object.entries(value)) {
    if (filter !== 'some' && filter !== 'none' && filter !== 'every') continue;
    if ((nested as Record<string, unknown>)?.[tenantKey] !== '$tenantId') {
      errors.push(`${model.name}.${key} : filtre non lié à l'agence (${tenantKey}: '$tenantId')`);
    }
  }
}

function checkWhere(model: Model, where: unknown, params: ReadonlySet<string>, errors: string[], nested = false): void {
  if (Array.isArray(where)) {
    where.forEach(item => checkWhere(model, item, params, errors, nested));
    return;
  }
  if (!where || typeof where !== 'object') return;
  for (const [key, value] of Object.entries(where)) {
    if (LOGICAL_KEYS.has(key)) {
      checkWhere(model, value, params, errors, nested);
      continue;
    }
    const field = findField(model, key);
    if (!field) {
      errors.push(`champ inconnu ${model.name}.${key}`);
    } else if (SECRET_FIELD.test(key)) {
      errors.push(`champ sensible ${model.name}.${key}`);
    } else if (TENANT_KEYS.includes(key)) {
      // Seul cas permis : lier une relation imbriquée à l'agence du banc.
      if (!nested || value !== '$tenantId') errors.push(`filtre d'agence écrit à la main sur ${model.name}`);
    } else if (field.kind !== 'object') {
      checkValues(value, field.kind === 'enum' ? field.type : null, params, errors);
    } else if (value && typeof value === 'object') {
      const related = findModel(field.type) as Model;
      checkSharedRelation(model, key, value, errors);
      for (const [filter, inner] of Object.entries(value)) {
        if (RELATION_FILTERS.has(filter)) checkWhere(related, inner, params, errors, true);
        else checkWhere(related, { [filter]: inner }, params, errors, true);
      }
    }
  }
}

/** Le `where` filtre-t-il la relation au bout de `chain` ? */
function filtersRelation(where: unknown, chain: readonly string[]): boolean {
  if (Array.isArray(where)) return where.some(item => filtersRelation(item, chain));
  if (!where || typeof where !== 'object') return false;
  return Object.entries(where).some(([key, value]) => {
    if (LOGICAL_KEYS.has(key) || RELATION_FILTERS.has(key)) return filtersRelation(value, chain);
    if (key !== chain[0]) return false;
    return chain.length === 1 || filtersRelation(value, chain.slice(1));
  });
}

/**
 * Un filtre sur la relation `some` qui porte l'agence s'appliquerait à une AUTRE
 * ligne que celle de l'agence (membre désactivé ici, actif ailleurs).
 */
function checkTenantRelation(source: EvalSource, tenantPath: string, errors: string[]): void {
  const segments = tenantPath.split('.');
  const some = segments.indexOf('some');
  if (some < 0) return;
  const chain = segments.slice(0, some).filter(segment => !RELATION_FILTERS.has(segment));
  if (filtersRelation(source.where, chain)) {
    errors.push(`where filtre ${chain.join('.')}, déjà traversée par tenantPath : partir du modèle lié`);
  }
}

function checkSource(source: EvalSource, params: ReadonlySet<string>, errors: string[]): Model | null {
  const model = findModel(source.model);
  if (!model) {
    errors.push(`modèle inconnu ${source.model}`);
    return null;
  }
  const tenantPath = tenantPathOf(source);
  // Le périmètre des biens est posé par `oracle.ts` : un chemin déclaré serait ignoré.
  if (model.name === 'Property' && source.tenantPath) errors.push('Property : tenantPath interdit');
  if (tenantPath) checkTenantRelation(source, tenantPath, errors);
  if (!tenantPath) {
    errors.push(`${model.name} : tenantPath obligatoire`);
  } else {
    const end = walkPath(model, tenantPath);
    if (typeof end === 'string') errors.push(end);
    else if (end.name !== 'tenantId' && end.name !== 'tenant_id') errors.push(`${tenantPath} n'est pas une agence`);
  }
  checkWhere(model, source.where, params, errors);
  return model;
}

function checkPaths(model: Model, paths: readonly string[], errors: string[]): void {
  for (const path of paths) {
    const end = walkPath(model, path);
    if (typeof end === 'string') errors.push(end);
  }
}

/** `currencyPath` : un champ `currency` du schéma, ou `'XOF'` (aucune colonne de devise). */
function checkCurrency(model: Model, path: string | undefined, errors: string[]): void {
  if (path === undefined || path === 'XOF') return;
  const end = walkPath(model, path);
  if (typeof end === 'string') errors.push(end);
  else if (end.name !== 'currency' || end.type !== 'String') errors.push(`${path} n'est pas une devise`);
}

function checkQuestion(question: EvalQuestion): string[] {
  const errors: string[] = [];
  if (!EVAL_MODULES.includes(question.module)) errors.push(`module inconnu ${question.module}`);
  else if (!new RegExp(`^${EVAL_ID_PREFIXES[question.module]}-\\d{3}$`).test(question.id)) {
    errors.push('identifiant mal formé');
  }
  if (!EVAL_QUESTION_TYPES.includes(question.type)) errors.push(`type inconnu ${question.type}`);
  if (!question.question.trim()) errors.push('question vide');
  if (!/^[A-Z]+(_[A-Z]+)+$/.test(question.permission)) errors.push('permission mal formée');
  if (!question.oracle && !question.criteria) errors.push('ni oracle ni critères');
  if (question.criteria && Object.keys(question.criteria).length === 0) errors.push('critères vides');

  const params = new Set(Object.keys(question.params ?? {}));
  const used = [...question.question.matchAll(/\{([A-Za-z]+)\}/g)].map(match => match[1]);
  for (const name of used) if (!params.has(name)) errors.push(`paramètre non déclaré {${name}}`);
  for (const [name, param] of Object.entries(question.params ?? {})) {
    if (!used.includes(name)) errors.push(`paramètre ${name} absent de la question`);
    const model = checkSource(param, new Set(), errors);
    if (model) checkPaths(model, [...param.field.split(' '), ...Object.keys(param.orderBy ?? {})], errors);
  }

  const oracle = question.oracle;
  if (!oracle) return errors;
  const model = checkSource(oracle, params, errors);
  if (!model) return errors;
  if (oracle.kind === 'list') {
    if (oracle.labels.length === 0) errors.push('liste sans libellé');
    checkPaths(
      model,
      oracle.labels.flatMap(label => label.split(' ')),
      errors
    );
    checkPaths(model, Object.keys(oracle.orderBy ?? {}), errors);
  } else if (oracle.kind === 'sum') {
    checkPaths(model, [...oracle.fields, ...(oracle.minus ?? [])], errors);
    checkCurrency(model, oracle.currencyPath, errors);
    if (oracle.unit && oracle.currencyPath) errors.push('quantité avec devise');
  } else if (oracle.kind === 'value') {
    checkPaths(model, [oracle.field, ...Object.keys(oracle.orderBy ?? {})], errors);
    checkCurrency(model, oracle.currencyPath, errors);
  }
  return errors;
}

/** Erreurs de la banque, une ligne `id : problème` par défaut ; vide = banque valide. */
export function validateBank(bank: readonly EvalQuestion[]): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  const texts = new Set<string>();
  for (const question of bank) {
    if (ids.has(question.id)) errors.push(`${question.id} : identifiant en double`);
    ids.add(question.id);
    const text = question.question.trim().toLowerCase();
    if (texts.has(text)) errors.push(`${question.id} : question en double`);
    texts.add(text);
    errors.push(...checkQuestion(question).map(error => `${question.id} : ${error}`));
  }
  return errors;
}
