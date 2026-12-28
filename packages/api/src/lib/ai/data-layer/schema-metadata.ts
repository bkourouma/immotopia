import { schemaModels, tenantFieldOf } from '../../../services/tenant-data-export/model-registry';
import type { DmmfField } from '../../../services/tenant-data-export/model-registry';
import { Prisma } from '@prisma/client';

/** Lecture typée du schéma Prisma (client généré), sans base ni fichier. */

export interface SchemaField extends DmmfField {
  dbName?: string | null;
  isUnique?: boolean;
  isUpdatedAt?: boolean;
  relationName?: string;
  relationFromFields?: string[];
  relationToFields?: string[];
}
export interface SchemaModel {
  name: string;
  dbName?: string | null;
  fields: SchemaField[];
}

let models: Map<string, SchemaModel> | undefined;
export function allModels(): Map<string, SchemaModel> {
  models ??= new Map((schemaModels() as SchemaModel[]).map(model => [model.name, model]));
  return models;
}

export function modelNamed(name: string): SchemaModel {
  const model = allModels().get(name);
  if (!model) throw new Error(`Modèle Prisma inconnu : ${name}.`);
  return model;
}

export function fieldNamed(model: SchemaModel, name: string): SchemaField {
  const field = model.fields.find(candidate => candidate.name === name);
  if (!field) throw new Error(`Champ inconnu : ${model.name}.${name}.`);
  return field;
}

export function enumValues(name: string): string[] {
  const enums = (
    Prisma as unknown as { dmmf: { datamodel: { enums: { name: string; values: { name: string }[] }[] } } }
  ).dmmf.datamodel.enums;
  const found = enums.find(candidate => candidate.name === name);
  if (!found) throw new Error(`Énumération inconnue : ${name}.`);
  return found.values.map(value => value.name);
}

export const tableName = (model: SchemaModel): string => model.dbName || model.name;
export const columnName = (field: SchemaField): string => field.dbName || field.name;

/**
 * Champ d'agence du modèle. Écarte un champ nommé `tenantId` qui désigne autre
 * chose : dans `LotTenantAssignment`, c'est le contact du locataire. La clé
 * étrangère fait foi ; sans clé étrangère, le nom suffit.
 */
export function agencyFieldOf(model: SchemaModel): string | undefined {
  const name = tenantFieldOf(model);
  if (!name) return undefined;
  const misleading = model.fields.some(field => {
    const index = field.relationFromFields?.indexOf(name) ?? -1;
    if (index < 0) return false;
    const target = field.relationToFields?.[index];
    return field.type === 'Tenant' ? target !== 'id' : target !== 'tenantId' && target !== 'tenant_id';
  });
  return misleading ? undefined : name;
}

/**
 * Chemin le plus court vers l'agence par des relations obligatoires vers-un,
 * champ d'agence compris. `undefined` : le modèle n'est pas rattaché.
 */
export function agencyPathOf(modelName: string): string[] | undefined {
  if (modelName === 'Tenant') return ['id'];
  // Un contact est une personne citée par la ligne, rarement son propriétaire : dernier recours.
  return shortestPath(modelName, true) ?? shortestPath(modelName, false);
}

function shortestPath(modelName: string, skipContacts: boolean): string[] | undefined {
  let frontier: { model: SchemaModel; path: string[] }[] = [{ model: modelNamed(modelName), path: [] }];
  const seen = new Set([modelName]);
  while (frontier.length) {
    for (const { model, path } of frontier) {
      const field = agencyFieldOf(model);
      if (field) return [...path, field];
    }
    const next: typeof frontier = [];
    for (const { model, path } of frontier) {
      for (const field of model.fields) {
        // `User` et `Tenant` ne prouvent rien : un compte peut appartenir à plusieurs agences.
        if (field.kind !== 'object' || field.isList || !field.isRequired) continue;
        if (field.type === 'User' || field.type === 'Tenant' || seen.has(field.type)) continue;
        if (skipContacts && field.type === 'CrmContact') continue;
        seen.add(field.type);
        next.push({ model: modelNamed(field.type), path: [...path, field.name] });
      }
    }
    frontier = next;
  }
  return undefined;
}

export interface ResolvedPath {
  /** Relations traversées, dans l'ordre. */
  hops: { from: SchemaModel; relation: SchemaField; to: SchemaModel }[];
  /** Modèle qui porte le champ final. */
  model: SchemaModel;
  field: SchemaField;
}

/** Suit des relations vers-un. Lève si un segment n'existe pas ou n'en est pas une. */
function followHops(modelName: string, segments: readonly string[]): Pick<ResolvedPath, 'hops' | 'model'> {
  let model = modelNamed(modelName);
  const hops: ResolvedPath['hops'] = [];
  for (const segment of segments) {
    const relation = fieldNamed(model, segment);
    if (relation.kind !== 'object') throw new Error(`${model.name}.${segment} n'est pas une relation.`);
    if (relation.isList || !relation.relationFromFields?.length)
      throw new Error(`${model.name}.${segment} n'est pas une relation vers-un portée par ce modèle.`);
    const to = modelNamed(relation.type);
    hops.push({ from: model, relation, to });
    model = to;
  }
  return { hops, model };
}

/** Suit `relation.relation` jusqu'à un modèle ; chemin vide : le modèle de départ. */
export function resolveRelation(modelName: string, path = ''): Pick<ResolvedPath, 'hops' | 'model'> {
  return followHops(modelName, path ? path.split('.') : []);
}

/** Résout `relation.relation.champ`. Lève si un segment n'existe pas ou n'est pas une relation vers-un. */
export function resolvePath(modelName: string, path: string): ResolvedPath {
  const segments = path.split('.');
  const { hops, model } = followHops(modelName, segments.slice(0, -1));
  const field = fieldNamed(model, segments[segments.length - 1]);
  if (field.kind !== 'scalar' && field.kind !== 'enum')
    throw new Error(`${model.name}.${field.name} n'est pas une valeur.`);
  return { hops, model, field };
}

export interface ResolvedChildren {
  /** Relations vers-un suivies avant d'arriver au parent. */
  hops: ResolvedPath['hops'];
  parent: SchemaModel;
  /** Relation vers-plusieurs, côté parent. */
  list: SchemaField;
  child: SchemaModel;
  /** Relation inverse, côté enfant : c'est elle qui porte la clé étrangère. */
  back: SchemaField;
}

/** Résout `enfants` ou `relation.enfants`. Lève si le dernier segment n'est pas une relation vers-plusieurs. */
export function resolveChildren(modelName: string, path: string): ResolvedChildren {
  const segments = path.split('.');
  const { hops, model: parent } = followHops(modelName, segments.slice(0, -1));
  const list = fieldNamed(parent, segments[segments.length - 1]);
  // Vers-plusieurs, ou l'autre côté d'un un-à-un : dans les deux cas la clé est chez l'enfant.
  if (list.kind !== 'object' || (!list.isList && list.relationFromFields?.length))
    throw new Error(`${parent.name}.${list.name} n'est pas une relation vers-plusieurs.`);
  const child = modelNamed(list.type);
  const back = child.fields.find(
    field =>
      field.relationName === list.relationName &&
      field.type === parent.name &&
      !field.isList &&
      field.relationFromFields?.length
  );
  if (!back) throw new Error(`${parent.name}.${list.name} n'est pas portée par une clé étrangère de ${child.name}.`);
  return { hops, parent, list, child, back };
}
