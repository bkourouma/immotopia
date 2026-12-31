import {
  ADDITIVE_PARENT_VALUES,
  CHILD_SUM_GRANTS,
  CLIENT_NAME_RULE,
  FIELD_PERMISSIONS,
  FRESHNESS_EXEMPTIONS,
  FRESHNESS_MODELS,
  LIQUIDATION_EXEMPTIONS,
  LIQUIDATION_FREE_MODELS,
  LIQUIDATION_RULE,
  PERMISSIONS_BY_VALUE,
  PROPERTY_RULE,
  REFERENCE_MODELS,
  REQUIRED_FILTERS,
  ROW_GUARDS,
  SHARED_ROWS,
  THIRD_PARTY_MODELS,
  forbiddenFieldReason
} from './protected-fields';
import type { DataRegistry } from './registry';
import {
  agencyFieldOf,
  agencyPathOf,
  allModels,
  columnName,
  enumValues,
  modelNamed,
  resolveChildren,
  resolvePath,
  resolveRelation,
  type ResolvedChildren,
  type ResolvedPath,
  type SchemaField,
  type SchemaModel
} from './schema-metadata';
import { DATA_MODULE_KEYS } from './types';
import type {
  DataChildCount,
  DataChildFilter,
  DataChildLatest,
  DataChildSum,
  DataColumn,
  DataCondition,
  DataEntity,
  DataExpression,
  DataFeature,
  DataFilter,
  DataFirstMatch,
  DataNotExists,
  DataRowException,
  DataRowRestriction
} from './types';

/**
 * Contrôle du registre contre le schéma réel. Rend la liste des défauts, en
 * clair ; vide = registre acceptable. Joué par les tests et par le script de
 * génération : aucun SQL n'est produit d'un registre refusé.
 */

export interface CheckContext {
  /** Clés de permission connues du dépôt. */
  permissions: ReadonlySet<string>;
  /** Champs `Modèle.champ` stockés sans heure (`@db.Date`), que le client Prisma ne décrit pas. */
  dateOnlyFields: ReadonlySet<string>;
}

const NAME = /^[a-z][a-z0-9_]{0,39}$/;
const FEATURES: Record<DataFeature, true> = {
  CORE: true,
  RENTAL: true,
  SYNDIC: true,
  CONSTRUCTION: true,
  CRM: true,
  SALES: true,
  PATRIMOINE: true
};
const MONEY_WORDS = new Set(
  (
    'amount price cost total value fee fees balance rent paid due deposit penalty salary budget capital principal ' +
    'interest debit credit commission revenue income expense tax vat xof fcfa montant prix payout withholding refund'
  ).split(' ')
);
const PLAIN_NUMBER_WORDS = new Set('percent percentage quantity surface area latitude longitude'.split(' '));
/** Noms de colonnes dont la somme n'a pas de sens : une mesure qui se moyenne, puis un numéro ou une année. */
const AVERAGE_WORDS = new Set(
  'percent percentage rate score level probability days years latitude longitude quorum'.split(' ')
);
const ORDINAL_WORDS = new Set('year month day sequence position order index class version revision number'.split(' '));
const NUMERIC = new Set(['Int', 'BigInt', 'Float', 'Decimal']);

const wordsOf = (name: string) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .split('_');
const has = (record: object, key: string) => Object.prototype.hasOwnProperty.call(record, key);
/** Texte d'une valeur, sans tenir compte de l'ordre d'écriture des clés. */
const canonical = (value: unknown) =>
  JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1)))
      : item
  );
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
const isBlank = (text: string | undefined) => !text?.trim();

type ChildNode = DataChildSum | DataChildCount | DataChildLatest;

/** Champs lus sur la ligne de la vue ; les lignes enfants sont contrôlées à part. */
function expressionFields(node: DataExpression): string[] {
  if (!('op' in node)) return 'field' in node ? [node.field] : [];
  switch (node.op) {
    case 'sumOf':
    case 'countOf':
    case 'latestOf':
      return [];
    case 'before':
      return [node.field];
    case 'weighted':
      return [node.field, ...node.rules.flatMap(rule => rule.when.flatMap(conditionFields))];
    case 'clientName':
      return [[node.client, CLIENT_NAME_RULE.account, CLIENT_NAME_RULE.accountName].filter(Boolean).join('.')];
    case 'firstMatch':
      return node.rules.flatMap(rule => rule.when.flatMap(conditionFields));
    default:
      return node.args.flatMap(expressionFields);
  }
}

const conditionFields = (item: DataCondition): string[] => {
  if ('left' in item) return [item.left, item.right].flatMap(expressionFields);
  return item.op === 'notExists' ? [] : [item.field];
};

function childNodes(node: DataExpression): ChildNode[] {
  if ('args' in node) return node.args.flatMap(childNodes);
  return 'relation' in node ? [node] : [];
}

/** Dernières lignes que la colonne rend telles quelles : une seule, ou la première renseignée de plusieurs. */
function latestSources(node: DataExpression | undefined): readonly DataChildLatest[] {
  if (!node || !('op' in node)) return [];
  if (node.op === 'latestOf') return [node];
  if (node.op !== 'coalesce') return [];
  const sources = node.args.filter((arg): arg is DataChildLatest => 'op' in arg && arg.op === 'latestOf');
  return sources.length === node.args.length ? sources : [];
}

/** Vrai si `filter` garantit `required`. */
function implies(filter: DataFilter, required: DataFilter): boolean {
  if (filter.field !== required.field) return false;
  const kept = filter.op === 'eq' ? [filter.value] : filter.op === 'in' ? filter.values : undefined;
  if (kept && required.op === 'eq') return kept.every(value => value === required.value);
  if (kept && required.op === 'ne') return kept.every(value => value !== required.value);
  if (kept && required.op === 'in') return kept.every(value => required.values.includes(value));
  if (filter.op === 'notIn' && required.op === 'ne') return filter.values.includes(required.value);
  return (
    filter.op === required.op &&
    same('value' in filter ? filter.value : null, 'value' in required ? required.value : null) &&
    same('values' in filter ? filter.values : null, 'values' in required ? required.values : null)
  );
}

/** Filtres simples d'une liste de conditions. */
const plainFilters = (where: readonly DataChildFilter[] = []) =>
  where.filter((item): item is DataFilter => item.op !== 'notExists' && item.op !== 'beforeNow');

/** Vrai si toute ligne retenue par `where` remplit l'une des exceptions. */
const exempted = (orWhen: readonly DataRowException[] = [], where: readonly DataChildFilter[] = []) =>
  orWhen.some(
    exception =>
      exception.op !== 'isCurrentUser' &&
      exception.op !== 'notExists' &&
      plainFilters(where).some(filter => implies(filter, exception))
  );

class EntityCheck {
  readonly problems: string[] = [];
  /** Modèles lus par la vue, de toutes les façons possibles, sauf ceux qu'aucune mise à jour ne concerne. */
  private readonly models = new Set<string>();

  constructor(
    private readonly entity: DataEntity,
    private readonly model: SchemaModel,
    private readonly registry: DataRegistry,
    private readonly excluded: ReadonlyMap<string, string>,
    private readonly context: CheckContext
  ) {}

  private fail(message: string): void {
    this.problems.push(`${this.entity.name} : ${message}`);
  }

  run(): string[] {
    this.identity();
    this.agencyPath();
    const reads = [...this.columns(), ...this.currency()];
    for (const filter of this.entity.where ?? []) {
      const read = this.read(filter.field, 'filtre');
      if (read) {
        reads.push(read);
        this.filterValues(filter, read.field);
      }
    }
    this.snapshot();
    this.groups();
    this.rowRestriction();
    this.modelRules(reads);
    this.freshness();
    this.liquidation();
    this.relations();
    this.recordPath();
    return this.problems;
  }

  private identity(): void {
    const { entity } = this;
    if (!NAME.test(entity.name)) this.fail('nom de vue invalide (snake_case, 40 caractères au plus).');
    if (isBlank(entity.label) || isBlank(entity.description)) this.fail('libellé ou description manquant.');
    if (this.excluded.has(entity.model)) this.fail(`modèle exclu ${entity.model} (${this.excluded.get(entity.model)})`);
    if (!has(FEATURES, entity.feature)) this.fail(`module d'abonnement inconnu : ${entity.feature}.`);
    if (!entity.permissions.length) this.fail('aucune permission exigée.');
    for (const permission of entity.permissions) this.permission(permission);
  }

  /** Table tenue par une synchronisation : la vue doit dire qu'il faut la lancer avant de lire. */
  private freshness(): void {
    const { entity } = this;
    const own = FRESHNESS_EXEMPTIONS.rows[this.model.name];
    const untouched = own && (entity.where ?? []).some(filter => implies(filter, own));
    const stale = [...(untouched ? [] : [this.model.name]), ...this.models].filter(name => has(FRESHNESS_MODELS, name));
    const model = stale.find(name => FRESHNESS_MODELS[name] !== entity.freshness);
    if (model)
      this.fail(`lit ${model}, à mettre à jour avant lecture : freshness: '${FRESHNESS_MODELS[model]}' attendu.`);
    else if (entity.freshness && !stale.length)
      this.fail(`freshness: '${entity.freshness}' sans objet, rien de ce que lit la vue n'en dépend : le retirer.`);
  }

  /** Modèle lu par `from.relation` : à mettre à jour avant lecture, sauf exemption motivée. */
  private depends(from: SchemaModel, relation: SchemaField, to: SchemaModel): void {
    if (!has(FRESHNESS_EXEMPTIONS.relations, `${from.name}.${relation.name}`)) this.models.add(to.name);
  }

  /** Copropriété en liquidation : l'application ne montre plus rien d'elle, la vue non plus. */
  private liquidation(): void {
    const { entity } = this;
    const path = syndicatePathOf(this.model);
    if (!path && entity.feature !== 'SYNDIC') return;
    if (has(LIQUIDATION_EXEMPTIONS, entity.name) || has(LIQUIDATION_FREE_MODELS, entity.model)) return;
    const kept = (entity.where ?? []).some(filter => {
      const at = filter.field.lastIndexOf('.');
      const [prefix, name] = [filter.field.slice(0, Math.max(at, 0)), filter.field.slice(at + 1)];
      const { status, scope } = LIQUIDATION_RULE;
      if (name === scope.field) return implies({ ...filter, field: name }, { ...scope, op: 'eq' });
      return (
        implies({ ...filter, field: name }, status) &&
        (prefix ? this.relationTarget(prefix) : this.model.name) === LIQUIDATION_RULE.model
      );
    });
    if (!kept)
      this.fail(
        `montre une copropriété en liquidation : filtre { field: '${[...(path ?? ['…']), 'status'].join('.')}', op: 'ne', ` +
          `value: 'IN_LIQUIDATION' } attendu, ou exception motivée dans LIQUIDATION_EXEMPTIONS.`
      );
  }

  private permission(key: string): void {
    if (!/^[A-Z][A-Z0-9_]*$/.test(key) || !this.context.permissions.has(key))
      this.fail(`permission absente du catalogue : ${key}.`);
  }

  private agencyPath(): void {
    const { entity, model } = this;
    const own = entity.model === 'Tenant' ? 'id' : agencyFieldOf(model);
    if (own) {
      if (entity.tenantPath !== own) this.fail(`l'agence se lit sur ${entity.model}.${own}, pas ${entity.tenantPath}.`);
      return;
    }
    let path: ResolvedPath;
    try {
      path = resolvePath(entity.model, entity.tenantPath);
    } catch (error) {
      return this.fail(`chemin d'agence : ${(error as Error).message}`);
    }
    for (const { from, relation, to } of path.hops) {
      this.depends(from, relation, to);
      if (!relation.isRequired)
        this.fail(`chemin d'agence par une relation facultative : ${from.name}.${relation.name}.`);
      if (to.name === 'User' || to.name === 'Tenant') this.fail(`chemin d'agence par ${to.name} : ne prouve rien.`);
    }
    // Une ligne d'un lot appartient à la copropriété, pas à l'agence du contact qu'elle cite.
    const ofSyndicate = model.fields.some(
      field => field.isRequired && !field.isList && (field.type === 'SyndicateLot' || field.type === 'Syndicate')
    );
    if (ofSyndicate && path.hops.some(({ to }) => to.name === 'CrmContact'))
      this.fail("chemin d'agence par un contact : passer par la copropriété.");
    if (!path.hops.length || agencyFieldOf(path.model) !== path.field.name)
      this.fail(`${entity.tenantPath} ne mène pas à un champ d'agence.`);
    this.hopGuards(path, 'chemin d’agence');
  }

  /** Contrôle complet d'un champ lu, où qu'il serve. `child` : modèle enfant d'où part le chemin. */
  private read(path: string, use: string, child?: string): ResolvedPath | undefined {
    let resolved: ResolvedPath;
    try {
      resolved = resolvePath(child ?? this.entity.model, path);
    } catch (error) {
      this.fail(`${use} : ${(error as Error).message}`);
      return undefined;
    }
    const { hops, model, field } = resolved;
    const reason = forbiddenFieldReason(model, field);
    if (reason) this.fail(`${use} : ${model.name}.${field.name} interdit (${reason}).`);
    this.fieldPermissions(model, field.name, use, !child && !hops.length);
    this.hops(hops, use, !child);
    if (model.name === 'User' && field.name === 'email' && hops[hops.length - 1]?.from.name !== 'Membership')
      this.fail(`${use} : l'e-mail d'un compte ne se lit que sur l'appartenance (Membership).`);
    const shared = SHARED_ROWS[model.name];
    if (hops.length && shared && !shared.fields.includes(field.name))
      this.fail(`${use} : ${model.name}.${field.name} n'est pas lisible par une relation.`);
    this.hopGuards(resolved, use);
    return resolved;
  }

  /** Relations traversées. `own` : le chemin part de la ligne de la vue. */
  private hops(hops: ResolvedPath['hops'], use: string, own: boolean): void {
    for (const [index, { from, relation, to }] of hops.entries()) {
      this.depends(from, relation, to);
      // Lire un nom à travers `createdBy` révèle autant que lire `createdByUserId`.
      for (const key of relation.relationFromFields ?? []) this.fieldPermissions(from, key, use, own && !index);
      if (from.name === 'User' || from.name === 'Tenant')
        this.fail(`${use} : aucune relation ne se lit à travers ${from.name}.`);
      if (to.name === 'User' || REFERENCE_MODELS.has(to.name)) continue;
      if (this.excluded.has(to.name)) this.fail(`${use} : jointure vers le modèle exclu ${to.name}.`);
      else if (!agencyPathOf(to.name)) this.fail(`${use} : ${to.name} n'est rattaché à aucune agence.`);
    }
  }

  /** `own` : champ de la ligne même de la vue, que sa restriction de lignes peut donc protéger. */
  private fieldPermissions(model: SchemaModel, field: string, use: string, own = false): void {
    for (const rule of FIELD_PERMISSIONS[model.name] ?? []) {
      if (!rule.fields.includes(field) || this.entity.permissions.includes(rule.permission)) continue;
      if (own && rule.orWhen && this.restrictedBy({ permission: rule.permission, orWhen: rule.orWhen })) continue;
      const alternative =
        own && rule.orWhen ? `, ou la restriction de lignes ${canonical({ ...rule, fields: undefined })}` : '';
      this.fail(`${use} : ${model.name}.${field} exige la permission ${rule.permission} sur la vue${alternative}.`);
    }
  }

  /** Vrai si la vue porte cette restriction de lignes, ou une plus stricte (moins d'exceptions). */
  private restrictedBy({ permission, orWhen = [] }: DataRowRestriction): boolean {
    const own = this.entity.rowRestriction;
    return (
      own?.permission === permission &&
      (own.orWhen ?? []).every(item => orWhen.some(candidate => same(item, candidate)))
    );
  }

  /**
   * Lignes enfants : mêmes règles qu'une jointure. `root` : modèle d'où part la
   * relation quand ce n'est pas celui de la vue.
   */
  private children(node: ChildNode | DataNotExists, use: string, root?: string): ResolvedChildren | undefined {
    let resolved: ResolvedChildren;
    try {
      resolved = resolveChildren(root ?? this.entity.model, node.relation);
    } catch (error) {
      this.fail(`${use} : ${(error as Error).message}`);
      return undefined;
    }
    const { hops, parent, list, child, back } = resolved;
    this.depends(parent, list, child);
    this.hops(hops, use, !root);
    this.hopGuards({ hops, model: parent, field: list }, use);
    if (parent.name === 'User' || parent.name === 'Tenant')
      this.fail(`${use} : aucune relation ne se lit à travers ${parent.name}.`);
    if (this.excluded.has(child.name)) {
      this.fail(`${use} : ${child.name} est un modèle exclu.`);
      return undefined;
    }
    if (!agencyPathOf(child.name)) this.fail(`${use} : ${child.name} n'est rattaché à aucune agence.`);
    for (const key of back.relationFromFields ?? []) this.fieldPermissions(child, key, use);

    for (const filter of node.where ?? []) {
      if (filter.op === 'notExists') {
        this.children(filter, use, child.name);
        continue;
      }
      if (node.op === 'notExists' && filter.field.includes('.'))
        this.fail(`${use} : une absence ne se filtre que sur les champs de ${child.name}, pas ${filter.field}.`);
      const read = this.read(filter.field, use, child.name);
      if (!read) continue;
      if (filter.op === 'beforeNow') {
        if (read.field.type !== 'DateTime' || read.field.isList)
          this.fail(`${use} : ${filter.field} n'est pas une date.`);
        continue;
      }
      this.filterValues(filter, read.field);
      // Une valeur vide n'est jamais « différente » : la ligne échapperait au filtre, donc passerait pour absente.
      if (node.op === 'notExists' && (filter.op === 'ne' || filter.op === 'notIn') && !read.field.isRequired)
        this.fail(
          `${use} : ${child.name}.${read.field.name} peut être vide, ${filter.op} ne le voit pas et l'absence ` +
            'serait vraie à tort. Lister les valeurs cherchées (eq ou in).'
        );
    }
    const filtered = plainFilters(node.where).map(filter => filter.field);
    if (node.op === 'notExists' && new Set(filtered).size !== filtered.length)
      this.fail(`${use} : deux conditions sur le même champ, l'absence pourrait être toujours vraie.`);
    this.childGuards(child, node, filtered, use);
    return resolved;
  }

  /**
   * Le seul oui/non lu sur un actif sans le droit personnel : « ce bien n'a pas d'actif cédé ou archivé », la règle
   * de l'écran patrimoine (HELD_PROPERTY_FILTER). Ni ligne ni valeur de l'actif ne sort.
   */
  private isHeldTest(child: SchemaModel, node: ChildNode | DataNotExists): boolean {
    return (
      'op' in node &&
      node.op === 'notExists' &&
      this.entity.model === 'Property' &&
      child.name === 'Asset' &&
      same(node.where, [{ field: 'status', op: 'ne', value: 'ACTIVE' }])
    );
  }

  /** Lignes réservées, filtres imposés et permissions du modèle enfant. */
  private childGuards(child: SchemaModel, node: ChildNode | DataNotExists, filtered: string[], use: string): void {
    const guard = ROW_GUARDS[child.name];
    if (
      guard &&
      !this.restrictedBy({ permission: guard.permission }) &&
      !exempted(guard.orWhen, node.where) &&
      !this.isHeldTest(child, node)
    )
      this.fail(`${use} : ${child.name} exige la restriction de lignes ${guard.permission}, sans exception.`);
    if (THIRD_PARTY_MODELS.has(child.name) && !this.entity.thirdPartyManagement)
      this.fail(`${use} : ${child.name} exige thirdPartyManagement.`);
    this.requiredFilters(child.name, new Set([...filtered, ...(node.field ? [node.field] : [])]), node.where, use);
    this.permissionsByValue(child.name, node.where, use);
  }

  /** Somme, compte ou dernière ligne dans une colonne : règles des lignes enfants, puis droit de lire ce total. */
  private aggregate(node: ChildNode, column: DataColumn, use: string): ResolvedChildren | undefined {
    const resolved = this.children(node, use);
    if (resolved) this.total(resolved, node, column, use);
    return resolved;
  }

  private total(resolved: ResolvedChildren, node: ChildNode, column: DataColumn, use: string): void {
    const { child } = resolved;
    if (node.field?.includes('.')) return this.fail(`${use} : ${node.field} n'est pas un champ de ${child.name}.`);
    const field = node.field === undefined ? undefined : this.read(node.field, use, child.name)?.field;
    if (node.op === 'sumOf') {
      if (!field) return node.field ? undefined : this.fail(`${use} : sumOf attend un champ.`);
      if (field.isList || !NUMERIC.has(field.type))
        this.fail(`${use} : ${child.name}.${field.name} (${field.type}) ne s'additionne pas.`);
      if (looksLikeMoney(field) && column.type === 'number' && isBlank(column.notMoney))
        this.fail(`${use} : ${field.name} ressemble à un montant (type currency, ou notMoney avec un motif).`);
      if (column.type === 'currency') this.childCurrency(node, resolved, use);
    }
    if (node.op === 'latestOf') this.latest(resolved, node, field, column, use);
    if (!this.grantedBalance(node, column) && !this.registry.entities.some(view => this.shows(view, child, node)))
      this.fail(
        `${use} : aucune vue de ${child.name} ouverte avec les droits de celle-ci ne montre ces lignes` +
          `${node.field ? ` et leur champ ${node.field}` : ''} ; la valeur calculée en dirait plus que le détail.`
      );
  }

  /** Dernière ligne : un ordre total, donc toujours la même ligne, et un champ du type de la colonne. */
  private latest(
    resolved: ResolvedChildren,
    node: DataChildLatest,
    field: SchemaField | undefined,
    column: DataColumn,
    use: string
  ): void {
    const { child } = resolved;
    if (!node.orderBy.length) this.fail(`${use} : latestOf attend un ordre.`);
    for (const name of node.orderBy) {
      const key = this.read(name, use, child.name);
      const isKept = plainFilters(node.where).some(filter => filter.field === name && filter.op === 'isNotNull');
      if (key && (key.hops.length || key.field.isList || !(key.field.isRequired || isKept)))
        this.fail(`${use} : ${name} ne peut pas ordonner ${child.name} (champ de l'enfant, jamais vide, attendu).`);
    }
    if (!child.fields.some(item => item.name === 'id' && item.isId))
      this.fail(`${use} : ${child.name} n'a pas d'identifiant pour départager deux lignes.`);
    if (!field) return;
    if (latestSources(column.compute).includes(node)) this.direct(column, child, field, use);
    if (column.type === 'number' && isBlank(column.notMoney) && looksLikeMoney(field))
      this.fail(`${use} : ${field.name} ressemble à un montant (type currency, ou notMoney avec un motif).`);
    if (column.type === 'currency') this.childCurrency(node, resolved, use);
  }

  /** Solde net déjà montré par l'application sous cette permission : jamais l'une des deux sommes seule. */
  private grantedBalance(node: ChildNode, { compute }: DataColumn): boolean {
    if (!compute || !('op' in compute) || compute.op !== 'subtract') return false;
    const { args } = compute;
    return CHILD_SUM_GRANTS.some(
      ({ model, relation, balance, permission }) =>
        model === this.entity.model &&
        this.entity.permissions.includes(permission) &&
        args.length === balance.length &&
        args.some(arg => arg === node) &&
        args.every(
          (arg, index) =>
            'op' in arg &&
            arg.op === 'sumOf' &&
            arg.relation === relation &&
            arg.field === balance[index] &&
            !arg.where?.length
        )
    );
  }

  /** Vrai si qui lit cette vue-ci peut aussi lire, dans `view`, chaque ligne additionnée. */
  private shows(view: DataEntity, child: SchemaModel, node: ChildNode): boolean {
    const { entity } = this;
    const { rowRestriction } = view;
    return (
      view.model === child.name &&
      view.permissions.every(permission => entity.permissions.includes(permission)) &&
      (view.feature === 'CORE' || view.feature === entity.feature) &&
      (!view.thirdPartyManagement || Boolean(entity.thirdPartyManagement)) &&
      (!rowRestriction ||
        entity.permissions.includes(rowRestriction.permission) ||
        this.restrictedBy({ permission: rowRestriction.permission }) ||
        exempted(rowRestriction.orWhen, node.where)) &&
      (view.where ?? []).every(filter => plainFilters(node.where).some(kept => implies(kept, filter))) &&
      (node.field === undefined || view.columns.some(column => column.field === node.field))
    );
  }

  /** Additionner des montants d'une autre devise donnerait un total faux. */
  private childCurrency(node: DataChildSum | DataChildLatest, { hops, child }: ResolvedChildren, use: string): void {
    const { currency } = this.entity;
    if (!currency) return; // Déjà signalé.
    if ('latest' in currency && currency.latest) return; // Contrôlé par `latestCurrency`.
    const ofParent = [...hops.map(({ relation }) => relation.name), 'currency'].join('.');
    const proven =
      !child.fields.some(field => field.name === 'currency') && ('fixed' in currency || currency.field === ofParent);
    if (!proven && isBlank(node.currencyReason))
      this.fail(`${use} : rien ne prouve que ${child.name} est dans la devise de la vue (currencyReason attendu).`);
  }

  private hopGuards({ hops, field, model }: ResolvedPath, use: string): void {
    for (const { to } of hops) {
      const guard = ROW_GUARDS[to.name];
      const restriction = this.entity.rowRestriction;
      if (guard && !(restriction?.permission === guard.permission && !restriction.orWhen?.length))
        this.fail(`${use} : ${to.name} exige la restriction de lignes ${guard.permission}, sans exception.`);
      if (THIRD_PARTY_MODELS.has(to.name) && !this.entity.thirdPartyManagement)
        this.fail(`${use} : ${to.name} exige thirdPartyManagement.`);
      const rule = REQUIRED_FILTERS[to.name];
      if (rule && (!rule.fields || (to === model && rule.fields.includes(field.name))))
        this.fail(`${use} : ${to.name}.${field.name} ne se lit pas par une relation (filtre fixe imposé).`);
      const byValue = PERMISSIONS_BY_VALUE[to.name];
      if (byValue && !PERMISSIONS_BY_VALUE[this.entity.model])
        this.fail(`${use} : ${to.name} a une permission par ${byValue.field}, jointure refusée.`);
    }
  }

  private columns(): ResolvedPath[] {
    const seen = new Set<string>();
    const reads: ResolvedPath[] = [];
    if (!this.entity.columns.length) this.fail('aucune colonne.');
    for (const column of this.entity.columns) {
      const use = `colonne ${column.name}`;
      if (!NAME.test(column.name)) this.fail(`${use} : nom invalide.`);
      if (seen.has(column.name)) this.fail(`${use} : déclarée deux fois.`);
      if (column.name === 'currency') this.fail('la colonne currency est ajoutée par le générateur.');
      if (isBlank(column.label)) this.fail(`${use} : libellé manquant.`);
      seen.add(column.name);
      reads.push(...this.column(column, use));
    }
    return reads;
  }

  private column(column: DataColumn, use: string): ResolvedPath[] {
    const sources = [column.field, column.memberName, column.compute].filter(source => source !== undefined);
    if (sources.length !== 1) {
      this.fail(`${use} : une seule source attendue (field, memberName ou compute).`);
      return [];
    }
    const totals = (column.compute ? childNodes(column.compute) : []).map(node => this.aggregate(node, column, use));
    const paths = column.compute ? expressionFields(column.compute) : [(column.field ?? column.memberName) as string];
    const reads = paths.flatMap(path => this.read(path, use) ?? []);
    this.totals(
      column,
      [...reads, ...totals].flatMap(source => source?.hops ?? []),
      use
    );
    if (column.type === 'number' && !column.notMoney?.trim()) {
      const suspect = reads.find(({ field }) => looksLikeMoney(field));
      if (suspect)
        this.fail(`${use} : ${suspect.field.name} ressemble à un montant (type currency, ou notMoney avec un motif).`);
    }
    if (column.memberName !== undefined) {
      if (column.type !== 'string') this.fail(`${use} : un nom de collaborateur est de type string.`);
      for (const { field } of reads)
        if (field.type !== 'String' || field.isList) this.fail(`${use} : ${field.name} n'est pas un identifiant.`);
    } else if (column.compute !== undefined) this.computed(column, column.compute, use);
    else for (const { model, field } of reads) this.direct(column, model, field, use);
    return reads;
  }

  /** `within`, `comparable` et `totalFilters` ne citent que des colonnes qui existent. */
  private groups(): void {
    const { columns, totalFilters = [] } = this.entity;
    const names = new Set(columns.map(column => column.name));
    for (const name of totalFilters)
      if (!names.has(name) || ['number', 'currency'].includes(columns.find(c => c.name === name)!.type))
        this.fail(`totalFilters : ${name} n'est pas une colonne de statut de la vue.`);
    for (const column of columns) {
      if (column.type !== 'currency' && column.type !== 'number') continue;
      for (const name of column.within ?? [])
        if (!names.has(name) || name === column.name)
          this.fail(`colonne ${column.name} : within cite ${name}, qui n'est pas une autre colonne de la vue.`);
      if (column.comparable === undefined) continue;
      const [first, second] = column.comparable.split('.');
      const view = second === undefined ? this.entity : this.registry.entities.find(item => item.name === first);
      const target = view?.columns.find(item => item.name === (second ?? first));
      if (!column.within || !target || (target.type !== 'currency' && target.type !== 'number'))
        this.fail(`colonne ${column.name} : comparable ${column.comparable} n'est pas une colonne numérique.`);
    }
  }

  /** Ce que valent SUM et AVG, quand le schéma ou le nom de la colonne le dit : voir `DataTotals`. */
  private totals(column: DataColumn, hops: ResolvedPath['hops'], use: string): void {
    if ((column.type !== 'currency' && column.type !== 'number') || column.totals === 'NEVER') return;
    if (has(ADDITIVE_PARENT_VALUES, `${this.entity.name}.${column.name}`)) return;
    // Une valeur portée par un parent partagé revient à chaque ligne : l'additionner la compterait plusieurs fois.
    const shared = hops.find(({ from, relation }) => !isUniqueIn(from, relation.relationFromFields ?? []));
    if (shared)
      return this.fail(
        `${use} : plusieurs lignes peuvent partager ${shared.from.name}.${shared.relation.name}, une somme compterait ` +
          "la valeur plusieurs fois. Écrire totals: 'NEVER', et dire dans la description où lire le total."
      );
    if (column.field?.endsWith('After') || column.field?.endsWith('_after'))
      return this.fail(`${use} : un solde après mouvement ne s'additionne pas. Écrire totals: 'NEVER'.`);
    const words = column.name.split('_');
    const measure = words.some(word => (column.type === 'number' ? AVERAGE_WORDS.has(word) : word === 'unit'));
    if (measure && !column.totals)
      this.fail(
        `${use} : un taux, un niveau, une durée ou un prix unitaire se moyenne. Écrire totals: 'AVERAGE_ONLY'.`
      );
    if (!measure && column.type === 'number' && words.some(word => ORDINAL_WORDS.has(word)))
      this.fail(`${use} : une année ou un numéro d'ordre n'a ni somme ni moyenne. Écrire totals: 'NEVER'.`);
  }

  /** Photos : la vue dit ce qui en identifie une, et le schéma le prouve. */
  private snapshot(): void {
    const { snapshot, columns } = this.entity;
    const used = columns.some(column => 'totals' in column && column.totals === 'PER_SNAPSHOT');
    if (!snapshot)
      return used ? this.fail("totals: 'PER_SNAPSHOT' sans snapshot, qui dit ce qui identifie une photo.") : undefined;
    if (!used) this.fail("snapshot sans aucune colonne totals: 'PER_SNAPSHOT'.");
    const fields = snapshot.columns.map(name => columns.find(column => column.name === name)?.field);
    if (!fields.length || fields.some(field => field === undefined || field.includes('.')))
      this.fail(`snapshot : ${snapshot.columns.join(', ')} attendu parmi les champs exposés du modèle lui-même.`);
    else if (!keysOf(this.model).some(key => fields.every(field => key.includes(field as string))))
      this.fail(
        `snapshot : aucune contrainte d'unicité de ${this.model.name} ne contient ${fields.join(', ')} ; ` +
          'une même photo pourrait compter deux fois la même chose.'
      );
    if (snapshot.current === undefined) return;
    const [view, name] = snapshot.current.split('.');
    const target = this.registry.entities.find(item => item.name === view)?.columns.find(item => item.name === name);
    if (!target || (target.type !== 'currency' && target.type !== 'number'))
      this.fail(`snapshot : ${snapshot.current} n'est pas une colonne numérique du registre.`);
    else if (target.totals === 'NEVER' || target.totals === 'PER_SNAPSHOT')
      this.fail(`snapshot : ${snapshot.current} n'est pas une situation actuelle (totals: '${target.totals}').`);
  }

  private computed(column: DataColumn, compute: DataExpression, use: string): void {
    if (latestSources(compute).length) return; // Typé par `latest`, comme un champ lu.
    const op = 'op' in compute ? compute.op : undefined;
    const text = op === 'concat' || op === 'clientName' || op === 'before';
    let types: DataColumn['type'][] = text ? ['string'] : ['number', 'currency'];
    if (op === 'countOf') types = ['number'];
    if (op === 'before') types = ['string', 'enum'];
    if (op === 'firstMatch') types = ['enum'];
    if (!types.includes(column.type)) this.fail(`${use} : type ${column.type} incompatible avec le calcul.`);
    if (column.type === 'enum') this.labels(column, use);
    if ('op' in compute && compute.op === 'firstMatch') this.rules(column, compute, use);
    else this.operands(compute, text, use);
  }

  /** Règles d'un statut calculé : seulement des codes libellés, et des conditions que l'on sait vérifier. */
  private rules(column: DataColumn, { rules }: DataFirstMatch, use: string): void {
    const codes = column.type === 'enum' ? column.values.map(value => value.code) : [];
    if (!rules.length || rules.some(rule => !rule.when.length)) this.fail(`${use} : règle sans condition.`);
    for (const { when, then } of rules) {
      if (!codes.includes(then)) this.fail(`${use} : valeur ${then} sans libellé.`);
      for (const item of when) this.condition(item, use);
    }
  }

  private condition(item: DataCondition, use: string): void {
    if (item.op === 'notExists') return void this.children(item, use);
    if ('left' in item) {
      for (const side of [item.left, item.right]) {
        this.operands(side, false, use);
        // Les lignes enfants ont leurs propres contrôles, qui ne sont pas joués ici.
        if (childNodes(side).length) this.fail(`${use} : ni somme ni compte d'enfants dans une condition.`);
      }
      return;
    }
    const field = this.resolved(item.field);
    if (!field) return; // Déjà signalé.
    if (item.op === 'startsWith') {
      if (field.type !== 'String' || field.isList || !item.value)
        this.fail(`${use} : ${item.field} n'est pas un texte.`);
    } else if (item.op !== 'beforeToday' && item.op !== 'beforeNow') this.filterValues(item, field);
    else if (field.type !== 'DateTime' || field.isList) this.fail(`${use} : ${item.field} n'est pas une date.`);
  }

  /** Libellés d'une énumération ; `expected` : toutes les valeurs du schéma, inconnues pour un texte libre. */
  private labels(column: DataColumn & { type: 'enum' }, use: string, expected?: readonly string[]): void {
    const labelled = column.values.filter(value => !isBlank(value.label)).map(value => value.code);
    const missing = (expected ?? column.values.map(value => value.code)).filter(code => !labelled.includes(code));
    const unknown = labelled.filter(
      (code, index) => isBlank(code) || (expected && !expected.includes(code)) || labelled.indexOf(code) !== index
    );
    if (!column.values.length) this.fail(`${use} : énumération sans valeur.`);
    if (missing.length) this.fail(`${use} : libellé manquant pour ${missing.join(', ')}.`);
    if (unknown.length) this.fail(`${use} : valeur inconnue ou répétée ${unknown.join(', ')}.`);
  }

  private operands(node: DataExpression, text: boolean, use: string): void {
    if ('literal' in node) {
      if (text || !Number.isFinite(node.literal)) this.fail(`${use} : constante invalide.`);
      return;
    }
    if ('relation' in node) {
      if (text || (node.op === 'latestOf' && !this.numericChild(node)))
        this.fail(`${use} : calcul mêlant texte et nombres.`);
      return;
    }
    if (!('op' in node) || node.op === 'before') {
      const field = this.resolved(node.field);
      if (field && (field.isList || (text ? field.type !== 'String' : !NUMERIC.has(field.type))))
        this.fail(`${use} : ${node.field} (${field.type}) inutilisable dans ce calcul.`);
      if (!('op' in node)) return;
      if (!text) this.fail(`${use} : calcul mêlant texte et nombres.`);
      if ([...node.separator].length !== 1 || /[\0\\]/.test(node.separator))
        this.fail(`${use} : séparateur d'un seul caractère attendu.`);
      return;
    }
    if (node.op === 'clientName') {
      if (!text) this.fail(`${use} : calcul mêlant texte et nombres.`);
      if (this.relationTarget(node.client) !== CLIENT_NAME_RULE.model)
        this.fail(`${use} : ${node.client ?? this.model.name} ne désigne pas un client.`);
      return;
    }
    if (node.op === 'weighted') {
      const read = this.resolved(node.field);
      if (text || (read && (read.isList || !NUMERIC.has(read.type))))
        this.fail(`${use} : ${node.field} inutilisable dans ce calcul.`);
      if (!node.rules.length) this.fail(`${use} : aucune règle.`);
      for (const { when, times, over } of node.rules) {
        if (!when.length || !Number.isFinite(times) || (over !== undefined && !(over > 0)))
          this.fail(`${use} : règle invalide.`);
        for (const item of when) this.condition(item, use);
      }
      return;
    }
    if (node.op === 'firstMatch') return this.fail(`${use} : firstMatch ne s'emploie pas dans un calcul.`);
    if (node.args.length < 2) this.fail(`${use} : ${node.op} attend au moins deux opérandes.`);
    if ((node.op === 'concat') !== text) this.fail(`${use} : calcul mêlant texte et nombres.`);
    for (const arg of node.args) this.operands(arg, text, use);
  }

  private numericChild({ relation, field }: DataChildLatest): boolean {
    try {
      const { child } = resolveChildren(this.entity.model, relation);
      const { type, isList } = resolvePath(child.name, field).field;
      return !isList && NUMERIC.has(type);
    } catch {
      return true; // Déjà signalé par `children` ou `read`.
    }
  }

  private resolved(path: string): SchemaField | undefined {
    try {
      return resolvePath(this.entity.model, path).field;
    } catch {
      return undefined; // Déjà signalé par `read`.
    }
  }

  private relationTarget(path?: string): string | undefined {
    try {
      return resolveRelation(this.entity.model, path).model.name;
    } catch {
      return undefined;
    }
  }

  private direct(column: DataColumn, model: SchemaModel, field: SchemaField, use: string): void {
    const actual = `${model.name}.${field.name} (${field.type}${field.isList ? '[]' : ''})`;
    if (field.isList && column.type !== 'string')
      return this.fail(`${use} : ${actual} est une liste, type string attendu.`);
    let ok: boolean;
    switch (column.type) {
      case 'string':
        ok = field.type === 'String' || (field.isList && field.kind === 'enum');
        break;
      case 'number':
      case 'currency':
        ok = NUMERIC.has(field.type);
        break;
      case 'boolean':
        ok = field.type === 'Boolean';
        break;
      case 'date':
      case 'datetime':
        ok = field.type === 'DateTime';
        if (column.type === 'datetime' && this.context.dateOnlyFields.has(`${model.name}.${field.name}`))
          this.fail(`${use} : ${actual} n'a pas d'heure, type date attendu.`);
        break;
      case 'enum':
        // Un code peut aussi être tenu dans un texte libre : la base ne garantit alors pas la liste.
        ok = field.kind === 'enum' || field.type === 'String';
        if (ok) this.labels(column, use, field.kind === 'enum' ? enumValues(field.type) : undefined);
        break;
      default:
        ok = false;
    }
    if (!ok) this.fail(`${use} : type ${column.type} incompatible avec ${actual}.`);
  }

  private currency(): ResolvedPath[] {
    const { entity } = this;
    const amounts = entity.columns.some(column => column.type === 'currency');
    if (!amounts) {
      if (entity.currency) this.fail('devise déclarée sans aucun montant.');
      return [];
    }
    if (!entity.currency) {
      this.fail('montant sans devise.');
      return [];
    }
    if ('fixed' in entity.currency) {
      if (entity.currency.fixed !== 'XOF') this.fail('seule la devise XOF peut être fixe.');
      if (isBlank(entity.currency.reason)) this.fail('devise fixe sans motif.');
      if (this.model.fields.some(field => field.name === 'currency'))
        this.fail(`${entity.model} porte sa devise : la lire au lieu de la fixer.`);
      return [];
    }
    const read = this.read(entity.currency.field, 'devise');
    if (!read) return [];
    if (read.field.type !== 'String' || read.field.isList || !wordsOf(read.field.name).includes('currency'))
      this.fail(`devise : ${read.model.name}.${read.field.name} n'est pas une devise.`);
    if (!read.field.isRequired || read.hops.some(({ relation }) => !relation.isRequired))
      this.fail(`devise : ${entity.currency.field} peut être vide, un montant resterait sans devise.`);
    if (entity.currency.latest) this.latestCurrency();
    return [read];
  }

  /** Devise de la dernière ligne : tous les montants viennent de cette ligne, et elle porte une devise. */
  private latestCurrency(): void {
    const amounts = this.entity.columns.filter(column => column.type === 'currency');
    const sources = amounts.map(({ compute }) =>
      latestSources(compute).map(({ relation, orderBy, where }) => ({ relation, orderBy, where }))
    );
    if (sources.some(source => !source.length || !same(source, sources[0])))
      return this.fail('devise : avec latest, chaque montant est lu sur la même dernière ligne (latestOf).');
    for (const { relation } of sources[0]) {
      let child: SchemaModel;
      try {
        child = resolveChildren(this.entity.model, relation).child;
      } catch {
        continue; // Déjà signalé.
      }
      const field = child.fields.find(item => item.name === 'currency');
      if (field?.type !== 'String' || !field.isRequired || forbiddenFieldReason(child, field))
        this.fail(`devise : ${child.name} ne porte pas sa devise.`);
    }
  }

  private filterValues(filter: DataFilter, field: SchemaField): void {
    if (field.isList) return this.fail(`filtre : ${field.name} est une liste.`);
    if (filter.op === 'isNull' || filter.op === 'isNotNull') return;
    const values = 'values' in filter ? filter.values : 'value' in filter ? [filter.value] : [];
    if (!values.length) this.fail(`filtre : aucune valeur pour ${field.name}.`);
    const allowed = field.kind === 'enum' ? enumValues(field.type) : undefined;
    for (const value of values) {
      const ok = allowed
        ? allowed.includes(String(value))
        : field.type === 'Boolean'
          ? typeof value === 'boolean'
          : NUMERIC.has(field.type)
            ? typeof value === 'number' && Number.isFinite(value)
            : field.type === 'String' && typeof value === 'string';
      if (!ok) this.fail(`filtre : valeur ${JSON.stringify(value)} impossible pour ${field.name}.`);
    }
  }

  private rowRestriction(): void {
    const { rowRestriction, model } = this.entity;
    if (rowRestriction) {
      this.permission(rowRestriction.permission);
      for (const condition of rowRestriction.orWhen ?? []) this.exception(condition);
    }
    const guard = ROW_GUARDS[model];
    if (guard && !this.restrictedBy(guard))
      this.fail(`${model} exige la restriction de lignes ${JSON.stringify(guard)} (ou plus stricte).`);
  }

  private exception(condition: DataRowException): void {
    if (condition.op === 'notExists') return void this.children(condition, 'restriction');
    const read = this.read(condition.field, 'restriction');
    if (!read) return;
    if (condition.op === 'isNull' && read.hops.length)
      this.fail(
        `restriction : ${condition.field} est vide aussi quand la ligne liée manque ou est à une autre agence, ` +
          'la ligne serait ouverte par défaut. Tester un champ de la vue elle-même.'
      );
    if (condition.op !== 'isCurrentUser') return this.filterValues(condition, read.field);
    if (read.field.type !== 'String' || read.field.isList)
      this.fail(`restriction : ${condition.field} n'est pas un identifiant d'utilisateur.`);
  }

  /** Règles attachées au modèle : filtre imposé, permission par valeur, gestion pour un tiers. */
  private modelRules(reads: readonly ResolvedPath[]): void {
    const { entity } = this;
    const direct = new Set(reads.filter(read => !read.hops.length).map(read => read.field.name));
    this.requiredFilters(entity.model, direct, entity.where);
    this.permissionsByValue(entity.model, entity.where);
    if (THIRD_PARTY_MODELS.has(entity.model) && !entity.thirdPartyManagement)
      this.fail(`${entity.model} exige thirdPartyManagement.`);
  }

  private requiredFilters(
    model: string,
    fields: ReadonlySet<string>,
    where: readonly DataChildFilter[] | undefined,
    use?: string
  ): void {
    const required = REQUIRED_FILTERS[model];
    if (!required || (required.fields && !required.fields.some(field => fields.has(field)))) return;
    for (const filter of required.filters)
      if (!plainFilters(where).some(candidate => implies(candidate, filter)))
        this.fail(`${use ? `${use} : ` : ''}${model} exige le filtre ${JSON.stringify(filter)}.`);
  }

  private permissionsByValue(model: string, where: readonly DataChildFilter[] | undefined, use?: string): void {
    const byValue = PERMISSIONS_BY_VALUE[model];
    if (!byValue) return;
    const prefix = use ? `${use} : ` : '';
    const filter = plainFilters(where).find(
      item => item.field === byValue.field && (item.op === 'eq' || item.op === 'in')
    );
    if (!filter) this.fail(`${prefix}${model} exige un filtre eq ou in sur ${byValue.field}.`);
    const values = filter?.op === 'eq' ? [filter.value] : filter?.op === 'in' ? filter.values : [];
    for (const value of values) {
      const permission = has(byValue.permissions, String(value)) ? byValue.permissions[String(value)] : undefined;
      if (!permission) this.fail(`${prefix}${model} : ${byValue.field} = ${value} n'est ouvert à personne.`);
      else if (!this.entity.permissions.includes(permission))
        this.fail(`${prefix}${model} : ${byValue.field} = ${value} exige la permission ${permission}.`);
    }
  }

  private relations(): void {
    const names = new Set<string>();
    for (const relation of this.entity.relations ?? []) {
      const use = `relation ${relation.name}`;
      if (!NAME.test(relation.name) || names.has(relation.name)) this.fail(`${use} : nom invalide ou répété.`);
      names.add(relation.name);
      const target = this.registry.entities.find(candidate => candidate.name === relation.view);
      if (!target) {
        this.fail(`${use} : vue ${relation.view} absente.`);
        continue;
      }
      const local = this.entity.columns.find(column => column.name === relation.localColumn);
      const remote = target.columns.find(column => column.name === relation.remoteColumn);
      if (!local) this.fail(`${use} : clé locale ${relation.localColumn} non exposée.`);
      if (!remote) this.fail(`${use} : clé distante ${relation.view}.${relation.remoteColumn} non exposée.`);
      if (!local || !remote) continue;
      if (local.type !== 'string' || remote.type !== 'string') this.fail(`${use} : une clé est de type string.`);
      const [single, column] = relation.cardinality === 'one-to-many' ? [this.entity, local] : [target, remote];
      // Une clé non unique multiplierait les lignes, donc les totaux.
      if (!isUniqueKey(single, column)) this.fail(`${use} : ${single.name}.${column.name} n'est pas unique.`);
    }
  }

  private recordPath(): void {
    const { recordPath, columns } = this.entity;
    if (recordPath === undefined) return;
    if (!/^(\/([a-z0-9-]+|\{[a-z0-9_]+\}))+$/.test(recordPath)) return this.fail('lien vers la fiche invalide.');
    for (const [, name] of recordPath.matchAll(/\{([a-z0-9_]+)\}/g))
      if (!columns.some(column => column.name === name && column.type === 'string'))
        this.fail(`lien vers la fiche : colonne ${name} non exposée.`);
  }
}

function looksLikeMoney(field: SchemaField): boolean {
  const words = [...wordsOf(field.name), ...wordsOf(columnName(field))];
  if (words.some(word => MONEY_WORDS.has(word))) return true;
  return field.type === 'Decimal' && !words.some(word => PLAIN_NUMBER_WORDS.has(word));
}

/**
 * Relations du modèle jusqu'à une copropriété, au plus court ; vide si le modèle en est une. Seule la
 * dernière étape peut être facultative : au-delà, la copropriété n'est qu'une donnée citée en passant.
 */
function syndicatePathOf(start: SchemaModel): string[] | undefined {
  if (start.name === LIQUIDATION_RULE.model) return [];
  const seen = new Set([start.name]);
  let frontier: { model: SchemaModel; path: string[] }[] = [{ model: start, path: [] }];
  while (frontier.length) {
    const next: typeof frontier = [];
    for (const { model, path } of frontier)
      for (const field of model.fields) {
        if (field.kind !== 'object' || field.isList || !field.relationFromFields?.length) continue;
        if (field.type === LIQUIDATION_RULE.model) return [...path, field.name];
        if (!field.isRequired || field.type === 'User' || field.type === 'Tenant' || seen.has(field.type)) continue;
        seen.add(field.type);
        next.push({ model: modelNamed(field.type), path: [...path, field.name] });
      }
    frontier = next;
  }
  return undefined;
}

/** Unique dans l'agence : clé du modèle, champ unique, ou couple (agence, champ). */
function isUniqueKey(entity: DataEntity, column: DataColumn): boolean {
  const name = column.field;
  return name !== undefined && !name.includes('.') && isUniqueIn(modelNamed(entity.model), [name]);
}

/** Contraintes d'unicité du modèle dont aucun champ ne peut être vide (deux vides ne se heurtent pas en base). */
function keysOf(model: SchemaModel & { uniqueFields?: string[][] }): string[][] {
  const single = model.fields.filter(field => field.isId || field.isUnique).map(field => [field.name]);
  return [...single, ...(model.uniqueFields ?? [])].filter(key =>
    key.every(name => model.fields.some(field => field.name === name && field.isRequired))
  );
}

/** Vrai si ces champs ne désignent qu'une ligne de l'agence. */
function isUniqueIn(model: SchemaModel & { uniqueFields?: string[][] }, names: readonly string[]): boolean {
  const agency = agencyFieldOf(model);
  return (
    model.fields.some(field => names.includes(field.name) && (field.isId || field.isUnique)) ||
    Boolean(
      model.uniqueFields?.some(
        key => key.some(part => names.includes(part)) && key.every(part => names.includes(part) || part === agency)
      )
    )
  );
}

/** Chaque modèle du schéma est exposé, exclu avec un motif, ou en attente : exactement un des trois. */
function checkCoverage(registry: DataRegistry, excluded: ReadonlyMap<string, string>): string[] {
  const problems: string[] = [];
  const exposed = new Set(registry.entities.map(entity => entity.model));
  const pending = registry.modules.flatMap(module => module.pending);
  const pendingSet = new Set(pending);
  if (pendingSet.size !== pending.length) problems.push('PENDING : un modèle est cité deux fois.');
  for (const name of [...exposed, ...excluded.keys(), ...pendingSet])
    if (!allModels().has(name)) problems.push(`modèle inconnu du schéma : ${name}.`);
  for (const name of allModels().keys()) {
    const states = [
      exposed.has(name) && 'exposé',
      excluded.has(name) && 'exclu',
      pendingSet.has(name) && 'en attente'
    ].filter(Boolean);
    if (!states.length)
      problems.push(
        `${name} : ni exposé, ni exclu avec un motif. Déclarer une vue dans src/lib/ai/data-layer/modules/, ou ` +
          `ajouter ${name} aux exclusions du module avec un motif (voir data-layer/README.md).`
      );
    if (states.length > 1) problems.push(`${name} : à la fois ${states.join(' et ')}.`);
  }
  return problems;
}

/** Le générateur écrit la règle des biens lui-même : un renommage du schéma doit se voir ici. */
function checkPropertyRule(): string[] {
  try {
    const ownership = resolvePath(PROPERTY_RULE.model, PROPERTY_RULE.ownership).field;
    const { child } = resolveChildren(PROPERTY_RULE.model, PROPERTY_RULE.mandates);
    for (const field of PROPERTY_RULE.labelFields) resolvePath(PROPERTY_RULE.model, field);
    const known = enumValues(ownership.type);
    const sound =
      known.includes(PROPERTY_RULE.ownedByAgency) &&
      known.includes(PROPERTY_RULE.ownedByClient) &&
      agencyFieldOf(child) !== undefined &&
      resolvePath(child.name, PROPERTY_RULE.activeMandate).field.type === 'Boolean';
    return sound ? [] : ['règle des biens : elle ne correspond plus au schéma.'];
  } catch (error) {
    return [`règle des biens : ${(error as Error).message}`];
  }
}

/** De même pour le nom d'un client : ni le contact ni son lien ne sont déclarés par un module. */
function checkClientNameRule(): string[] {
  try {
    const { model, account, accountName, link, contact, contactType, company, companyName, personNames } =
      CLIENT_NAME_RULE;
    const names = [`${account}.${accountName}`].map(path => resolvePath(model, path));
    names.push(...[companyName, ...personNames].map(name => resolvePath(contact, name)));
    const sound =
      names.every(({ model: owner, field }) => field.type === 'String' && !forbiddenFieldReason(owner, field)) &&
      resolvePath(model, link).field.type === 'Json' &&
      resolvePath(contact, 'id').field.type === 'String' &&
      enumValues(resolvePath(contact, contactType).field.type).includes(company) &&
      agencyFieldOf(modelNamed(contact)) !== undefined;
    return sound ? [] : ["règle du nom d'un client : elle ne correspond plus au schéma."];
  } catch (error) {
    return [`règle du nom d'un client : ${(error as Error).message}`];
  }
}

export function checkRegistry(registry: DataRegistry, context: CheckContext): string[] {
  const problems: string[] = [...checkPropertyRule(), ...checkClientNameRule()];
  const excluded = new Map(Object.entries(registry.centralExclusions));
  const keys = registry.modules.map(module => module.key);
  if (!same([...keys].sort(), [...DATA_MODULE_KEYS].sort())) problems.push('les huit modules doivent être présents.');
  for (const module of registry.modules)
    for (const [name, reason] of Object.entries(module.exclusions)) {
      if (excluded.has(name)) problems.push(`${name} : exclu deux fois.`);
      excluded.set(name, reason);
    }
  for (const [name, reason] of excluded)
    if (reason.trim().length < 20) problems.push(`${name} : motif d'exclusion trop court.`);

  const names = new Set<string>();
  for (const entity of registry.entities) {
    if (names.has(entity.name)) problems.push(`${entity.name} : vue déclarée deux fois.`);
    names.add(entity.name);
    const model = allModels().get(entity.model);
    if (!model) problems.push(`${entity.name} : modèle inconnu ${entity.model}.`);
    else problems.push(...new EntityCheck(entity, model, registry, excluded, context).run());
  }
  return [...problems, ...checkCoverage(registry, excluded)];
}
