import { CLIENT_NAME_RULE, PROPERTY_RULE, REFERENCE_MODELS, SHARED_ROWS } from './protected-fields';
import type { DataRegistry } from './registry';
import {
  agencyFieldOf,
  agencyPathOf,
  columnName,
  fieldNamed,
  modelNamed,
  resolveChildren,
  resolvePath,
  resolveRelation,
  tableName,
  type ResolvedPath,
  type SchemaField,
  type SchemaModel
} from './schema-metadata';
import type {
  DataChildCount,
  DataChildFilter,
  DataChildLatest,
  DataChildSum,
  DataColumn,
  DataCondition,
  DataEntity,
  DataExpression,
  DataFilter,
  DataNotExists,
  DataRowException,
  DataRowRestriction
} from './types';

/**
 * Registre → SQL. Fonctions pures et déterministes : même registre, même texte.
 * Toute valeur du registre passe par `ident` ou `literal`.
 *
 * Fermé par défaut : sans variable de session, l'agence vaut NULL et aucune
 * comparaison n'est vraie, donc aucune ligne ne sort.
 */

export const ASSISTANT_SCHEMA = 'assistant_read';
export const ASSISTANT_ROLE = 'immotopia_assistant_reader';
export const SESSION_TENANT = 'immotopia.assistant_tenant';
export const SESSION_USER = 'immotopia.assistant_user';
export const SESSION_ROW_PERMISSIONS = 'immotopia.assistant_row_permissions';

const AGENCY = `nullif(current_setting('${SESSION_TENANT}', true), '')`;
/**
 * Jour UTC, quel que soit le fuseau de la connexion : les dates sont enregistrées en UTC. L'application
 * compare en jour LOCAL du serveur : les deux ne coïncident que si l'API tourne en UTC (voir README.md).
 */
const TODAY = "(now() AT TIME ZONE 'UTC')::date";
/** Instant présent, dans le même repère que les dates enregistrées. */
const NOW = "(now() AT TIME ZONE 'UTC')";
const CURRENT_USER = `nullif(current_setting('${SESSION_USER}', true), '')`;

export function ident(name: string): string {
  if (!name || name.includes('\0')) throw new Error('Identifiant SQL invalide.');
  return `"${name.replace(/"/g, '""')}"`;
}

export function literal(value: string | number | boolean): string {
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Nombre SQL invalide.');
    // Entre parenthèses : « a - -1 » reste lisible, « a --1 » serait un commentaire.
    return value < 0 ? `(${value})` : String(value);
  }
  // Une barre oblique inverse change de sens selon standard_conforming_strings : refusée.
  if (/[\0\\]/.test(value)) throw new Error('Texte SQL invalide.');
  return `'${value.replace(/'/g, "''")}'`;
}

const table = (model: SchemaModel) => `public.${ident(tableName(model))}`;
const at = (alias: string, field: SchemaField) => `${alias}.${ident(columnName(field))}`;
const INTEGERS = new Set(['Int', 'BigInt']);

function comparison(sql: string, filter: DataFilter): string {
  switch (filter.op) {
    case 'eq':
      return `${sql} = ${literal(filter.value)}`;
    case 'ne':
      return `${sql} <> ${literal(filter.value)}`;
    case 'in':
    case 'notIn':
      if (!filter.values.length) throw new Error('Liste de valeurs vide dans un filtre.');
      return `${sql} ${filter.op === 'in' ? 'IN' : 'NOT IN'} (${filter.values.map(literal).join(', ')})`;
    case 'isNull':
      return `${sql} IS NULL`;
    case 'isNotNull':
      return `${sql} IS NOT NULL`;
  }
}

/** Champs qui portent la relation. Sans eux, la jointure n'aurait aucune condition. */
function foreignKey(relation: SchemaField): readonly string[] {
  const fields = relation.relationFromFields ?? [];
  if (!fields.length || fields.length !== relation.relationToFields?.length)
    throw new Error(`Relation ${relation.name} sans clé étrangère.`);
  return fields;
}

/** Un mandat du bien `alias` donné à l'agence, éventuellement actif seulement. */
function hasMandate(alias: string, activeOnly: boolean): string {
  const { parent, child, back } = resolveChildren(PROPERTY_RULE.model, PROPERTY_RULE.mandates);
  const link = foreignKey(back).map(
    (name, index) =>
      `${at('m', fieldNamed(child, name))} = ${at(alias, fieldNamed(parent, back.relationToFields?.[index] ?? ''))}`
  );
  const agency = `${at('m', fieldNamed(child, agencyFieldOf(child) ?? ''))} = ${AGENCY}`;
  const active = activeOnly ? [`${at('m', fieldNamed(child, PROPERTY_RULE.activeMandate))} = true`] : [];
  return `EXISTS (SELECT 1 FROM ${table(child)} m WHERE ${[...link, agency, ...active].join(' AND ')})`;
}

/**
 * Biens lisibles par l'agence : voir `PROPERTY_RULE`. Un bien rattaché à une
 * autre agence ne passe par aucune branche, même avec un mandat.
 */
function propertyScope(alias: string, labelOnly = false): string {
  const model = modelNamed(PROPERTY_RULE.model);
  const agency = at(alias, fieldNamed(model, agencyFieldOf(model) ?? ''));
  const ownership = at(alias, fieldNamed(model, PROPERTY_RULE.ownership));
  const owned = `${agency} = ${AGENCY}`;
  const client = `${ownership} = ${literal(PROPERTY_RULE.ownedByClient)}`;
  if (labelOnly) return `(${owned} OR (${agency} IS NULL AND ${client} AND ${hasMandate(alias, true)}))`;
  return (
    `((${ownership} = ${literal(PROPERTY_RULE.ownedByAgency)} AND ${owned})` +
    ` OR (${client} AND (${owned} OR ${agency} IS NULL) AND ${hasMandate(alias, true)})` +
    ` OR (${client} AND ${owned} AND NOT ${hasMandate(alias, false)}))`
  );
}

/** Texte sans espaces autour, nul s'il est vide. */
const trimmed = (sql: string) => `nullif(btrim(${sql}), '')`;

const isLabel = (field: SchemaField) => (PROPERTY_RULE.labelFields as readonly string[]).includes(field.name);

/** Jointures d'une vue ou d'une sous-requête. Chaque table jointe est elle-même filtrée sur l'agence. */
class Joins {
  readonly sql: string[] = [];
  private readonly aliases = new Map<string, string>();
  private count = 0;

  /** `scopes` numérote les sous-requêtes de toute la vue : aucun alias n'en masque un autre. */
  constructor(
    private readonly base: SchemaModel,
    private readonly root = 't',
    private readonly scopes = { count: 0 }
  ) {}

  private next(): string {
    this.count += 1;
    return `${this.root === 't' ? '' : `${this.root}_`}j${this.count}`;
  }

  /** Condition qui rattache chaque ligne lue à l'agence de la session. */
  ownership(tenantPath: string): string {
    return this.base.name === PROPERTY_RULE.model
      ? propertyScope(this.root)
      : `${this.read(tenantPath).sql} = ${AGENCY}`;
  }

  /** Alias de la dernière table du chemin. `labelOnly` : le champ lu désigne le bien, rien de plus. */
  private follow(hops: ResolvedPath['hops'], labelOnly = false): string {
    let alias = this.root;
    let prefix = '';
    hops.forEach(({ from, relation, to }, index) => {
      prefix = prefix ? `${prefix}.${relation.name}` : relation.name;
      const label = labelOnly && index === hops.length - 1 && to.name === PROPERTY_RULE.model;
      const key = label ? `label:${prefix}` : prefix;
      alias = this.aliases.get(key) ?? this.join(key, alias, from, relation, to, label);
    });
    return alias;
  }

  /** Expression SQL du champ désigné par le chemin. */
  read(path: string): { sql: string; field: SchemaField } {
    const { hops, field } = resolvePath(this.base.name, path);
    return { sql: at(this.follow(hops, isLabel(field)), field), field };
  }

  /** Condition d'un filtre, ou absence de ligne liée. */
  filter(filter: DataChildFilter): string {
    if (filter.op === 'notExists') return this.notExists(filter);
    const { sql } = this.read(filter.field);
    return filter.op === 'beforeNow' ? `${sql} < ${NOW}` : comparison(sql, filter);
  }

  /** Somme ou nombre des lignes enfants de l'agence : sous-requête corrélée, 0 sans enfant. */
  aggregate(node: DataChildSum | DataChildCount): string {
    const { child } = resolveChildren(this.base.name, node.relation);
    const field = node.field === undefined ? undefined : fieldNamed(child, node.field);
    const { query } = this.children(node.relation, node.where, alias => {
      const value = field ? at(alias, field) : '1';
      // Un entier de 64 bits ne passe pas en JSON : jamais de bigint en sortie.
      if (node.op === 'countOf') return `count(${value})::int`;
      return field && INTEGERS.has(field.type) ? `sum(${value})::numeric` : `sum(${value})`;
    });
    return node.op === 'countOf' ? query : `coalesce(${query}, 0)`;
  }

  /** Champ de la dernière ligne enfant de l'agence. `id` en dernier : toujours la même ligne à égalité. */
  latest({ relation, field, orderBy, where }: DataChildLatest): string {
    const { child } = resolveChildren(this.base.name, relation);
    if (!orderBy.length) throw new Error(`${relation} : dernière ligne sans ordre.`);
    const order = [...new Set([...orderBy, 'id'])].map(name => fieldNamed(child, name));
    return this.children(relation, where, alias => at(alias, fieldNamed(child, field)), order).query;
  }

  /**
   * Vrai si aucune ligne liée ne remplit `where`. Faux si l'agence ou la ligne de
   * départ manque : une jointure vide ne prouve pas une absence.
   */
  private notExists({ relation, where }: DataNotExists): string {
    // Une jointure vide rendrait la condition fausse, donc l'absence vraie : champs directs seulement.
    if (where?.some(({ field }) => field.includes('.')))
      throw new Error(`${relation} : une absence ne se filtre que sur les champs de l'enfant.`);
    const { query, parentKey } = this.children(relation, where, () => '1');
    const known = [AGENCY, ...parentKey].map(sql => `${sql} IS NOT NULL`);
    return `(${known.join(' AND ')} AND NOT EXISTS ${query})`;
  }

  /** `order` : ne garder que la première ligne dans cet ordre décroissant. */
  private children(
    relation: string,
    where: readonly DataChildFilter[] = [],
    select: (alias: string) => string,
    order: readonly SchemaField[] = []
  ) {
    const { hops, parent, child, back } = resolveChildren(this.base.name, relation);
    const path = agencyPathOf(child.name);
    if (!path) throw new Error(`${child.name} n'est rattaché à aucune agence : lecture refusée.`);
    const parentAlias = this.follow(hops);
    const parentKey = (back.relationToFields ?? []).map(name => at(parentAlias, fieldNamed(parent, name)));
    this.scopes.count += 1;
    const alias = `c${this.scopes.count}`;
    const scope = new Joins(child, alias, this.scopes);
    const conditions = [
      ...foreignKey(back).map((name, index) => `${at(alias, fieldNamed(child, name))} = ${parentKey[index]}`),
      scope.ownership(path.join('.')),
      ...where.map(filter => scope.filter(filter))
    ];
    const from = [`${table(child)} ${alias}`, ...scope.sql].join(' ');
    const last = order.length ? ` ORDER BY ${order.map(field => `${at(alias, field)} DESC`).join(', ')} LIMIT 1` : '';
    return { query: `(SELECT ${select(alias)} FROM ${from} WHERE ${conditions.join(' AND ')}${last})`, parentKey };
  }

  /** Nom du collaborateur, seulement s'il est (ou a été) membre de l'agence. */
  memberName(path: string): string {
    const user = this.read(path);
    const key = `member:${path}`;
    const alias = this.aliases.get(key) ?? this.joinMember(key, `${user.sql}::text`);
    return at(alias, fieldNamed(modelNamed('User'), 'fullName'));
  }

  /** Nom du compte du client, sinon celui de sa fiche CRM si elle est de l'agence : voir `CLIENT_NAME_RULE`. */
  clientName(path = ''): string {
    const { hops, model } = resolveRelation(this.base.name, path);
    if (model.name !== CLIENT_NAME_RULE.model) throw new Error(`${path || model.name} ne désigne pas un client.`);
    const account = this.read(
      [...(path ? [path] : []), CLIENT_NAME_RULE.account, CLIENT_NAME_RULE.accountName].join('.')
    );
    const key = `contact:${path}`;
    const alias = this.aliases.get(key) ?? this.joinContact(key, this.follow(hops), model);
    const contact = modelNamed(CLIENT_NAME_RULE.contact);
    const read = (name: string) => trimmed(at(alias, fieldNamed(contact, name)));
    const company = `${at(alias, fieldNamed(contact, CLIENT_NAME_RULE.contactType))} = ${literal(CLIENT_NAME_RULE.company)}`;
    const person = `nullif(concat_ws(' ', ${CLIENT_NAME_RULE.personNames.map(read).join(', ')}), '')`;
    return `coalesce(${trimmed(account.sql)}, CASE WHEN ${company} THEN ${read(CLIENT_NAME_RULE.companyName)} ELSE ${person} END)`;
  }

  /** Le lien vient d'un JSON : seul le filtre d'agence empêche d'ouvrir le contact d'une autre. */
  private joinContact(key: string, client: string, model: SchemaModel): string {
    const contact = modelNamed(CLIENT_NAME_RULE.contact);
    const alias = this.next();
    const link = `${at(client, fieldNamed(model, CLIENT_NAME_RULE.link))} ->> ${literal(CLIENT_NAME_RULE.linkKey)}`;
    this.sql.push(
      `LEFT JOIN ${table(contact)} ${alias} ON ${at(alias, fieldNamed(contact, 'id'))} = (${link})` +
        ` AND ${at(alias, fieldNamed(contact, agencyFieldOf(contact) ?? ''))} = ${AGENCY}`
    );
    this.aliases.set(key, alias);
    return alias;
  }

  private joinMember(key: string, userSql: string): string {
    const membership = modelNamed('Membership');
    const user = modelNamed('User');
    const member = this.next();
    const alias = this.next();
    // (userId, tenantId) est unique : au plus une ligne, la jointure ne duplique rien.
    this.sql.push(
      `LEFT JOIN (${table(membership)} ${member} JOIN ${table(user)} ${alias}` +
        ` ON ${at(alias, fieldNamed(user, 'id'))} = ${at(member, fieldNamed(membership, 'userId'))})` +
        ` ON ${at(member, fieldNamed(membership, 'userId'))} = ${userSql}` +
        ` AND ${at(member, fieldNamed(membership, 'tenantId'))} = ${AGENCY}`
    );
    this.aliases.set(key, alias);
    return alias;
  }

  private on(fromAlias: string, relation: SchemaField, alias: string, from: SchemaModel, to: SchemaModel): string {
    const remote = relation.relationToFields ?? [];
    return foreignKey(relation)
      .map((name, index) => `${at(alias, fieldNamed(to, remote[index]))} = ${at(fromAlias, fieldNamed(from, name))}`)
      .join(' AND ');
  }

  private join(
    key: string,
    fromAlias: string,
    from: SchemaModel,
    relation: SchemaField,
    to: SchemaModel,
    label: boolean
  ): string {
    if (to.name === 'User' && from.name !== 'Membership' && from.name !== 'TenantClient') {
      return this.joinMember(key, `${at(fromAlias, fieldNamed(from, foreignKey(relation)[0]))}::text`);
    }
    const alias = this.next();
    this.aliases.set(key, alias);
    const on = this.on(fromAlias, relation, alias, from, to);

    // Compte lu depuis l'appartenance ou la fiche client, déjà filtrée sur l'agence ; référentiel public.
    if (to.name === 'User' || REFERENCE_MODELS.has(to.name)) {
      this.sql.push(`LEFT JOIN ${table(to)} ${alias} ON ${on}`);
      return alias;
    }

    if (to.name === PROPERTY_RULE.model) {
      this.sql.push(`LEFT JOIN ${table(to)} ${alias} ON ${on} AND ${propertyScope(alias, label)}`);
      return alias;
    }

    const path = agencyPathOf(to.name);
    if (!path) throw new Error(`${to.name} n'est rattaché à aucune agence : jointure refusée.`);
    let nested = `${table(to)} ${alias}`;
    let model = to;
    let last = alias;
    for (const segment of path.slice(0, -1)) {
      const hop = fieldNamed(model, segment);
      const target = modelNamed(hop.type);
      const hopAlias = this.next();
      nested += ` JOIN ${table(target)} ${hopAlias} ON ${this.on(last, hop, hopAlias, model, target)}`;
      // Rattaché à l'agence par un bien : le bien doit être lisible ET porter l'agence.
      if (target.name === PROPERTY_RULE.model) nested += ` AND ${propertyScope(hopAlias)}`;
      model = target;
      last = hopAlias;
    }
    const agency = at(last, fieldNamed(model, path[path.length - 1]));
    let owned = `${agency} = ${AGENCY}`;
    const shared = SHARED_ROWS[to.name];
    if (shared) {
      const filter = comparison(at(alias, fieldNamed(to, shared.filter.field)), shared.filter);
      owned = `(${owned} OR (${agency} IS NULL AND ${filter}))`;
    }
    this.sql.push(`LEFT JOIN ${last === alias ? nested : `(${nested})`} ON ${on} AND ${owned}`);
    return alias;
  }
}

function condition(item: DataCondition, joins: Joins): string {
  switch (item.op) {
    case 'beforeToday':
      return `${joins.read(item.field).sql}::date < ${TODAY}`;
    case 'beforeNow':
      return `${joins.read(item.field).sql} < ${NOW}`;
    case 'startsWith':
      return `left(${joins.read(item.field).sql}, ${[...item.value].length}) = ${literal(item.value)}`;
    case 'gt':
    case 'gte':
      return `${expression(item.left, joins)} ${item.op === 'gt' ? '>' : '>='} ${expression(item.right, joins)}`;
    default:
      return joins.filter(item);
  }
}

const INFIX = { add: ' + ', subtract: ' - ', multiply: ' * ' } as const;

function expression(node: DataExpression, joins: Joins): string {
  if ('literal' in node) return literal(node.literal);
  if (!('op' in node)) return joins.read(node.field).sql;
  if (node.op === 'sumOf' || node.op === 'countOf') return joins.aggregate(node);
  if (node.op === 'latestOf') return joins.latest(node);
  if (node.op === 'clientName') return joins.clientName(node.client);
  if (node.op === 'weighted') {
    if (!node.rules.length || node.rules.some(rule => !rule.when.length)) throw new Error('Règle sans condition.');
    const value = joins.read(node.field).sql;
    const rules = node.rules.map(({ when, times, over }) => {
      const scaled = `${value} * ${literal(times)}${over === undefined ? '' : ` / ${literal(over)}`}`;
      return `WHEN ${when.map(item => condition(item, joins)).join(' AND ')} THEN ${scaled}`;
    });
    return `(CASE ${rules.join(' ')} END)`;
  }
  if (node.op === 'before') {
    if ([...node.separator].length !== 1) throw new Error('Séparateur : un seul caractère attendu.');
    return `nullif(split_part(${joins.read(node.field).sql}, ${literal(node.separator)}, 1), '')`;
  }
  if (node.op === 'firstMatch') {
    if (!node.rules.length || node.rules.some(rule => !rule.when.length)) throw new Error('Règle sans condition.');
    const rules = node.rules.map(
      ({ when, then }) => `WHEN ${when.map(item => condition(item, joins)).join(' AND ')} THEN ${literal(then)}`
    );
    return `(CASE ${rules.join(' ')} END)`;
  }
  if (!node.args.length) throw new Error('Calcul sans opérande.');
  const args = node.args.map(arg =>
    node.op === 'concat' ? `nullif(btrim((${expression(arg, joins)})::text), '')` : expression(arg, joins)
  );
  switch (node.op) {
    case 'add':
    case 'subtract':
    case 'multiply':
      return `(${args.join(INFIX[node.op])})`;
    case 'concat':
      return `nullif(concat_ws(' ', ${args.join(', ')}), '')`;
    default:
      return `${node.op}(${args.join(', ')})`;
  }
}

/** Code d'énumération ; hors liste, nul si la colonne le demande, sinon tel quel. */
function enumSql(column: DataColumn & { type: 'enum' }, sql: string): string {
  if (column.unlisted !== 'NULL') return `${sql}::text`;
  if (!column.values.length) throw new Error(`${column.name} : énumération sans valeur.`);
  return `CASE WHEN ${sql}::text IN (${column.values.map(value => literal(value.code)).join(', ')}) THEN ${sql}::text END`;
}

function columnSql(column: DataColumn, joins: Joins): string {
  if (column.memberName !== undefined) return `${joins.memberName(column.memberName)}::text`;
  if (column.compute !== undefined) {
    const sql = expression(column.compute, joins);
    if (column.type === 'enum') return enumSql(column, sql);
    if (column.type === 'date') return `${sql}::date`;
    return column.type === 'string' ? `${sql}::text` : sql;
  }
  const { sql, field } = joins.read(column.field);
  switch (column.type) {
    case 'string':
      return field.isList ? `array_to_string(${sql}::text[], ', ')` : `${sql}::text`;
    case 'enum':
      return enumSql(column, sql);
    case 'date':
      return `${sql}::date`;
    default:
      return sql;
  }
}

function currencySql(entity: DataEntity, joins: Joins): string {
  if (!entity.currency) throw new Error(`${entity.name} : montant sans devise.`);
  if ('fixed' in entity.currency) return `${literal(entity.currency.fixed)}::text`;
  if (entity.currency.latest) {
    const amount = entity.columns.find(column => column.type === 'currency')?.compute;
    const lines = amount && 'op' in amount ? (amount.op === 'coalesce' ? amount.args : [amount]) : [];
    const args = lines.map(line => {
      if (!('op' in line) || line.op !== 'latestOf')
        throw new Error(`${entity.name} : montant hors de la dernière ligne.`);
      return expression({ ...line, field: 'currency' }, joins);
    });
    // Jamais nul (`field` est obligatoire) : la devise n'est cherchée qu'une fois, contrairement au CASE ci-dessous.
    const own = `coalesce(${[...args, joins.read(entity.currency.field).sql].join(', ')})`;
    return `left(coalesce(nullif(${own}, 'FCFA'), 'XOF'), 12)`;
  }
  const { sql } = joins.read(entity.currency.field);
  return `CASE WHEN ${sql} = 'FCFA' THEN 'XOF' ELSE left(${sql}, 12) END`;
}

/** Colonnes de la vue dans l'ordre, devise ajoutée juste avant le premier montant. */
export function viewColumnNames(entity: DataEntity): string[] {
  const names = entity.columns.map(column => column.name);
  const firstAmount = entity.columns.findIndex(column => column.type === 'currency');
  if (firstAmount >= 0) names.splice(firstAmount, 0, 'currency');
  return names;
}

function exceptionSql(condition: DataRowException, joins: Joins): string {
  return condition.op === 'isCurrentUser'
    ? `${joins.read(condition.field).sql}::text = ${CURRENT_USER}`
    : joins.filter(condition);
}

function restrictionSql(restriction: DataRowRestriction, joins: Joins): string {
  const granted =
    `${literal(restriction.permission)} = ANY ` +
    `(string_to_array(current_setting('${SESSION_ROW_PERMISSIONS}', true), ','))`;
  return `(${[granted, ...(restriction.orWhen ?? []).map(item => exceptionSql(item, joins))].join(' OR ')})`;
}

export function generateViewSql(entity: DataEntity): string {
  const model = modelNamed(entity.model);
  const joins = new Joins(model);

  const segments = entity.tenantPath.split('.');
  const own = agencyFieldOf(model);
  if (own ? entity.tenantPath !== own : segments.length < 2 && entity.model !== 'Tenant')
    throw new Error(`${entity.name} : chemin d'agence refusé (${entity.tenantPath}).`);
  const where = [joins.ownership(entity.tenantPath)];
  for (const filter of entity.where ?? []) where.push(joins.filter(filter));
  if (entity.rowRestriction) where.push(restrictionSql(entity.rowRestriction, joins));

  const columns = new Map(entity.columns.map(column => [column.name, column]));
  const select = viewColumnNames(entity).map(name => {
    const column = columns.get(name);
    return `  ${column ? columnSql(column, joins) : currencySql(entity, joins)} AS ${ident(name)}`;
  });

  return [
    `CREATE VIEW ${ident(ASSISTANT_SCHEMA)}.${ident(entity.name)} WITH (security_barrier = true) AS`,
    `SELECT\n${select.join(',\n')}`,
    `FROM ${table(model)} t`,
    ...joins.sql,
    `WHERE ${where.join('\n  AND ')};`
  ].join('\n');
}

const HEADER = '-- Généré par scripts/generate-assistant-views.ts : ne pas modifier à la main.\n';

/** Retire toutes les vues du schéma, s'il existe. Aucun CASCADE : un objet étranger qui en dépend fait échouer. */
const DROP_VIEWS = `DO $$
DECLARE existing record;
BEGIN
  FOR existing IN
    SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = ${literal(ASSISTANT_SCHEMA)} AND c.relkind = 'v'
  LOOP
    EXECUTE format('DROP VIEW ${ident(ASSISTANT_SCHEMA)}.%I', existing.relname);
  END LOOP;
END
$$;
`;

/**
 * Contenu d'une migration : remplace TOUTES les vues du schéma par celles du
 * registre. S'applique aussi bien sur une base neuve que sur une base qui a déjà
 * des vues.
 */
export function generateViewsSql(registry: DataRegistry): string {
  return `${HEADER}CREATE SCHEMA IF NOT EXISTS ${ident(ASSISTANT_SCHEMA)};
REVOKE ALL ON SCHEMA ${ident(ASSISTANT_SCHEMA)} FROM PUBLIC;

${DROP_VIEWS}
${registry.entities.map(generateViewSql).join('\n\n')}

REVOKE ALL ON ALL TABLES IN SCHEMA ${ident(ASSISTANT_SCHEMA)} FROM PUBLIC;

-- Le rôle est créé par scripts/provision-assistant-reader.sql ; absent, rien n'est accordé.
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = ${literal(ASSISTANT_ROLE)}) THEN
    GRANT USAGE ON SCHEMA ${ident(ASSISTANT_SCHEMA)} TO ${ident(ASSISTANT_ROLE)};
${registry.entities
  .map(entity => `    GRANT SELECT ON ${ident(ASSISTANT_SCHEMA)}.${ident(entity.name)} TO ${ident(ASSISTANT_ROLE)};`)
  .join('\n')}
  END IF;
END
$$;
`;
}

const CHANGES_START = '-- Vues de l’assistant retirées ci-dessus ; changements de tables ci-dessous.\n';
const CHANGES_END = '-- Fin des changements de tables ; vues de l’assistant recréées ci-dessous.\n';

/**
 * Migration qui change aussi des tables : PostgreSQL refuse de supprimer ou de retyper une colonne lue par
 * une vue. Les vues sont donc retirées avant les changements, puis recréées. `migration` : le fichier
 * produit par Prisma, ou déjà passé ici (seuls ses changements sont alors repris). Sans changement, les
 * vues seules.
 */
export function generateMigrationSql(registry: DataRegistry, migration = ''): string {
  const views = generateViewsSql(registry);
  const text = migration.replace(/\r\n/g, '\n');
  const [start, end] = [text.indexOf(CHANGES_START), text.indexOf(CHANGES_END)];
  // Une migration de vues seules, même produite d'un registre plus ancien, ne change aucune table.
  if (text.startsWith(HEADER)) return views;
  const changes = start < 0 ? text : text.slice(start + CHANGES_START.length, end < 0 ? undefined : end);
  if (!changes.trim()) return views;
  return `${DROP_VIEWS}\n${CHANGES_START}\n${changes.trim()}\n\n${CHANGES_END}\n${views}`;
}

/** Contenu de `scripts/provision-assistant-reader.sql`. */
export function generateProvisionSql(registry: DataRegistry): string {
  const views = registry.entities.map(entity => `    ${literal(entity.name)}`).join(',\n');
  return `-- Généré par scripts/generate-assistant-views.ts : ne pas modifier à la main.
-- À lancer comme administrateur PostgreSQL (psql -v ON_ERROR_STOP=1) après les migrations ;
-- peut être rejoué, et doit l'être après la restauration d'une sauvegarde (elle ne garde pas les droits).
-- Puis configurer l'authentification du rôle (p. ex. \\password dans psql).
-- Une vue de la liste encore absente de la base est signalée, sans échec : la
-- migration qui la crée accorde elle-même le droit de lecture.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = ${literal(ASSISTANT_ROLE)}) THEN
    CREATE ROLE ${ASSISTANT_ROLE} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
      NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 4;
  END IF;
END
$$;

ALTER ROLE ${ASSISTANT_ROLE} SET default_transaction_read_only = on;
ALTER ROLE ${ASSISTANT_ROLE} SET statement_timeout = '2s';
ALTER ROLE ${ASSISTANT_ROLE} SET search_path = pg_catalog;
-- Vues à totaux : le planificateur surestime leur coût et compile la requête, ce qui prend plus de 2 s à lui seul.
ALTER ROLE ${ASSISTANT_ROLE} SET jit = off;
-- Une requête explosive écrit ses tris sur le disque du serveur : ils sont plafonnés. Seul un superutilisateur
-- peut poser ce réglage ; rejoué par un autre rôle, le script garde celui déjà en place, ou prévient sans échouer.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT FROM pg_db_role_setting s JOIN pg_roles r ON r.oid = s.setrole
    WHERE r.rolname = ${literal(ASSISTANT_ROLE)} AND s.setdatabase = 0
      AND 'temp_file_limit=256MB' = ANY (s.setconfig)
  ) THEN
    ALTER ROLE ${ASSISTANT_ROLE} SET temp_file_limit = '256MB';
  END IF;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE WARNING 'temp_file_limit non posé sur ${ASSISTANT_ROLE} : rejouer ce script en superutilisateur.';
END
$$;

-- Aucune table temporaire pour ce rôle. PostgreSQL donne ce droit à PUBLIC : le retirer au rôle seul
-- ne change rien. Les autres rôles qui l'avaient par PUBLIC le reçoivent donc en leur nom d'abord ;
-- le propriétaire de la base et les superutilisateurs le gardent d'office. Seuls les rôles qui peuvent se
-- connecter à cette base sont concernés. Avant de supprimer l'un d'eux : voir RUNBOOK.md.
DO $$
DECLARE holder record;
BEGIN
  FOR holder IN
    SELECT r.rolname FROM pg_roles r JOIN pg_database d ON d.datname = current_database()
    WHERE NOT r.rolsuper AND r.oid <> d.datdba AND r.rolname <> ${literal(ASSISTANT_ROLE)}
      AND left(r.rolname, 3) <> 'pg_' AND has_database_privilege(r.oid, d.oid, 'CONNECT')
      AND has_database_privilege(r.oid, d.oid, 'TEMPORARY')
  LOOP
    EXECUTE format('GRANT TEMPORARY ON DATABASE %I TO %I', current_database(), holder.rolname);
  END LOOP;
  EXECUTE format('REVOKE TEMPORARY ON DATABASE %I FROM PUBLIC, ${ASSISTANT_ROLE}', current_database());
  -- Lancé par un rôle qui n'administre pas la base, REVOKE n'est qu'un avertissement : on vérifie.
  IF has_database_privilege(${literal(ASSISTANT_ROLE)}, current_database(), 'TEMPORARY') THEN
    RAISE EXCEPTION 'Droit TEMPORARY toujours ouvert à ${ASSISTANT_ROLE}.';
  END IF;
END
$$;

DO $$
DECLARE
  view_name text;
  allowed CONSTANT text[] := ARRAY[
${views}
  ];
BEGIN
  IF to_regnamespace(${literal(ASSISTANT_SCHEMA)}) IS NULL THEN
    RAISE EXCEPTION 'Schéma ${ASSISTANT_SCHEMA} absent : appliquer d''abord les migrations.';
  END IF;
  REVOKE ALL ON ALL TABLES IN SCHEMA ${ASSISTANT_SCHEMA} FROM ${ASSISTANT_ROLE};
  GRANT USAGE ON SCHEMA ${ASSISTANT_SCHEMA} TO ${ASSISTANT_ROLE};
  FOREACH view_name IN ARRAY allowed LOOP
    IF EXISTS (
      SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = ${literal(ASSISTANT_SCHEMA)} AND c.relname = view_name AND c.relkind = 'v'
    ) THEN
      EXECUTE format('GRANT SELECT ON ${ASSISTANT_SCHEMA}.%I TO ${ASSISTANT_ROLE}', view_name);
    ELSE
      RAISE WARNING 'Vue ${ASSISTANT_SCHEMA}.% absente : droit non accordé.', view_name;
    END IF;
  END LOOP;
END
$$;
`;
}
