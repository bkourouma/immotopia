/**
 * Lignes de test fabriquees a partir du schema Prisma, pour eprouver des centaines de vues sans ecrire
 * une fixture par modele. Tout est deterministe : meme agence, meme modele, memes conditions, meme ligne.
 *
 * Une ligne remplit d'elle-meme ses relations obligatoires, et les facultatives quand c'est possible.
 * Les noms portent le marqueur de l'agence, les montants un ordre de grandeur qui lui est propre.
 */
import { createHash } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { dataRegistry } from '../../src/lib/ai/data-layer/registry';
import {
  agencyFieldOf,
  agencyPathOf,
  columnName,
  enumValues,
  modelNamed,
  tableName,
  type SchemaField,
  type SchemaModel
} from '../../src/lib/ai/data-layer/schema-metadata';
import type { DataFilter } from '../../src/lib/ai/data-layer/types';

export type Row = Record<string, unknown>;
/** `full` : tout est rempli. `sparse` : champs facultatifs vides, nombres a zero. `stray` : autre ligne pleine. */
export type Variant = 'full' | 'sparse' | 'stray';

export interface Owner {
  tenantId: string;
  marker: string;
  /** Ordre de grandeur des montants : un total qui melange deux agences se voit. */
  scale: number;
  currency: string;
}

interface Request {
  where?: readonly DataFilter[];
  variant?: Variant;
  /** Proprietaire des lignes liees, hors du chemin qui rattache la ligne a son agence. */
  related?: Owner;
  /** Valeurs imposees, par nom de champ. */
  values?: Row;
  /** Distingue deux lignes par ailleurs identiques. */
  salt?: string;
}

/** Une seule ligne par agence (reglages) : rien a fabriquer de plus. */
export class SingletonError extends Error {}

/** Modeles sans agence : une ligne commune, sans marqueur. */
const isShared = (model: SchemaModel) => model.name !== 'User' && !agencyPathOf(model.name);

/** Champs exclusifs l'un de l'autre, ou de forme imposee par une contrainte CHECK de la base. */
const CONSTRAINED: Readonly<Record<string, Row>> = {
  User: { globalRole: 'USER', preferredAssistantLanguage: 'fr' },
  // Un seul modele par defaut et par type : index partiel, que Prisma ne decrit pas.
  DocumentTemplate: { is_default: false },
  Property: { ownershipType: 'TENANT', containerParentId: null },
  LotActivation: { unitKey: 'P:lot' },
  AssetValuation: { assetId: null },
  PropertyLoan: { assetId: null },
  PropertyHolding: { assetId: null },
  Asset: { assetClass: 'REAL_ESTATE' },
  StockTaker: { contractorId: null },
  StockAttachment: { targetType: 'MOVEMENT', slipId: null, countLineId: null, removedAt: null },
  StockFieldCapture: { photoRemovedAt: null },
  ReceivingAccount: { scope: 'SYNDICATE' },
  SyndicChargeSchedule: { amountSource: 'FIXED', budgetId: null, fixedAmount: 100, issueDay: 5, dueOffsetDays: 5 },
  SyndicChargeScheduleRun: { trigger: 'CRON' },
  PatrimonyScenario: { horizonYears: 10 },
  PatrimonyCashPlanSettings: { propertyTaxDueMonth: 3, propertyTaxDueDay: 15 }
};

/** Relations facultatives pour Prisma, exigees par une contrainte CHECK. */
const NEEDED: ReadonlySet<string> = new Set([
  'AssetValuation.property',
  'PropertyHolding.property',
  'ReceivingAccount.syndicate',
  'StockAttachment.movement'
]);

/** Identifiants enregistres sans cle etrangere : le modele qu'ils designent. */
const LOOSE_KEYS: readonly [RegExp, string][] = [
  [/lease_?id$/i, 'RentalLease'],
  [/property_?id$/i, 'Property'],
  [/(owner|renter|tenant)_?client_?id$/i, 'TenantClient'],
  [/syndicate_?id$/i, 'Syndicate'],
  [/site_?id$/i, 'ConstructionSite'],
  [/(user_?id|_by|By|By_?Id)$/, 'User']
];

const digest = (...parts: string[]) => createHash('sha256').update(parts.join('|')).digest('hex');
const uuid = (...parts: string[]) => {
  const hex = digest(...parts);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};
const small = (...parts: string[]) => parseInt(digest(...parts).slice(0, 6), 16);

interface ColumnShape {
  type: string;
  length: number | null;
  precision: number | null;
  scale: number | null;
}

export class SchemaRows {
  private readonly made = new Map<string, Row>();
  private readonly running = new Set<string>();
  private readonly codes = new Map<string, string>();
  /**
   * Renseigne : les comptes fabriques n'ont plus de nom, et chaque client designe une fiche CRM de cette
   * agence (la sienne, ou celle d'une autre pour eprouver le filtre de la jointure).
   */
  unnamed?: Owner;

  private constructor(
    private readonly client: PrismaClient,
    private readonly shapes: ReadonlyMap<string, ColumnShape>
  ) {
    // Un code tenu dans un texte libre : le premier que la vue sait nommer.
    for (const entity of dataRegistry.entities)
      for (const column of entity.columns)
        if (column.type === 'enum' && column.field && !column.field.includes('.'))
          this.codes.set(`${entity.model}.${column.field}`, column.values[0].code);
  }

  static async open(client: PrismaClient): Promise<SchemaRows> {
    const columns = await client.$queryRaw<
      { t: string; c: string; type: string; length: number | null; precision: number | null; scale: number | null }[]
    >`SELECT table_name::text AS t, column_name::text AS c, udt_name::text AS type,
             character_maximum_length::int AS length, numeric_precision::int AS precision, numeric_scale::int AS scale
      FROM information_schema.columns WHERE table_schema = 'public'`;
    return new SchemaRows(client, new Map(columns.map(({ t, c, ...shape }) => [`${t}.${c}`, shape])));
  }

  /** Identifiants de toutes les lignes creees pour une agence. */
  idsOf(owner: Owner): Set<string> {
    const ids = [...this.made].filter(([key]) => key.startsWith(`${owner.marker}|`)).map(([, row]) => row.id);
    return new Set(ids.filter((id): id is string => typeof id === 'string'));
  }

  async make(owner: Owner, name: string, request: Request = {}): Promise<Row> {
    const row = await this.attempt(owner, name, request);
    if (!row) throw new Error(`${name} : relation obligatoire circulaire.`);
    return row;
  }

  async find(name: string, key: Row): Promise<Row> {
    const delegate = (this.client as unknown as Record<string, { findFirstOrThrow(args: object): Promise<Row> }>)[
      name[0].toLowerCase() + name.slice(1)
    ];
    return delegate.findFirstOrThrow({ where: key });
  }

  /** `undefined` : la ligne est en cours de creation plus haut, le lien reste vide. */
  private async attempt(owner: Owner, name: string, request: Request): Promise<Row | undefined> {
    const model = modelNamed(name);
    if (name === 'Tenant') return { id: owner.tenantId };
    const variant = request.variant ?? 'full';
    const holder = isShared(model) ? 'COMMUN' : owner.marker;
    const plain = [
      holder,
      name,
      variant,
      request.related?.marker ?? '',
      JSON.stringify(request.where ?? []),
      JSON.stringify(request.values ?? {}),
      request.salt ?? ''
    ].join('|');
    const key = this.unnamed ? `${plain}|${this.unnamed.marker}` : plain;
    const known = this.made.get(key);
    if (known) return known;
    if (this.running.has(name)) return undefined;
    this.running.add(name);
    try {
      // Un nom de collaborateur ne se lit que s'il est membre de l'agence : compte et appartenance vont ensemble.
      const row =
        name === 'Membership'
          ? await this.membership(owner, (await this.make(owner, 'User', { salt: request.salt ?? variant })).id)
          : await this.insert(owner, model, key, variant, request);
      if (name === 'User') await this.membership(owner, row.id);
      this.made.set(key, row);
      return row;
    } catch (error) {
      // Ligne unique par agence (abonnement) : elle ne porte aucun client, celle deja faite sert encore.
      const known = error instanceof SingletonError ? this.made.get(plain) : undefined;
      if (!known) throw error;
      return known;
    } finally {
      this.running.delete(name);
    }
  }

  private membership(owner: Owner, userId: unknown): Promise<Row> {
    const pair = { userId: userId as string, tenantId: owner.tenantId };
    return this.client.membership.upsert({
      where: { userId_tenantId: pair },
      create: { ...pair, status: 'ACTIVE' },
      update: {}
    });
  }

  /** Insere la ligne ; une cle deja prise est changee, en prenant une autre ligne liee s'il le faut. */
  private async insert(
    owner: Owner,
    model: SchemaModel,
    key: string,
    variant: Variant,
    request: Request
  ): Promise<Row> {
    const delegate = (this.client as unknown as Record<string, { create(args: object): Promise<Row> }>)[
      model.name[0].toLowerCase() + model.name.slice(1)
    ];
    const fresh = new Set<string>();
    for (;;) {
      const data = await this.values(owner, model, key, variant, request, fresh);
      try {
        return await delegate.create({ data });
      } catch (error) {
        const { code, meta } = error as { code?: string; meta?: { target?: string[] } };
        const taken = model.fields.filter(({ name, dbName }) => meta?.target?.includes(dbName ?? name));
        const imposed = { ...CONSTRAINED[model.name], ...request.values };
        const next = taken.find(({ name }) => name !== agencyFieldOf(model) && !fresh.has(name) && !(name in imposed));
        if (code === 'P2002' && !next)
          throw new SingletonError(`${key} : cle deja prise (${meta?.target?.join(', ')}).`);
        if (!next) throw new Error(`${key}\n${JSON.stringify(data)}\n${String(error).slice(-900)}`, { cause: error });
        fresh.add(next.name);
      }
    }
  }

  private async values(
    owner: Owner,
    model: SchemaModel,
    key: string,
    variant: Variant,
    request: Request,
    fresh: ReadonlySet<string>
  ): Promise<Row> {
    const where = request.where ?? [];
    const direct = new Map<string, DataFilter[]>();
    const nested = new Map<string, DataFilter[]>();
    for (const filter of where) {
      const [head, ...rest] = filter.field.split('.');
      const target = rest.length ? nested : direct;
      const item = { ...filter, field: rest.join('.') || head };
      target.set(head, [...(target.get(head) ?? []), item]);
    }
    const imposed: Row = { ...CONSTRAINED[model.name], ...request.values };
    if (this.unnamed && model.name === 'User') imposed.fullName = null;
    const agency = agencyFieldOf(model);
    const ownPath = agencyPathOf(model.name)?.[0];
    const data: Row = {};
    const linked = new Set(model.fields.flatMap(field => field.relationFromFields ?? []));

    for (const relation of model.fields.filter(field => field.kind === 'object' && !field.isList)) {
      const keys = relation.relationFromFields ?? [];
      if (!keys.length) continue;
      if (keys.some(name => name in imposed)) continue;
      const filters = nested.get(relation.name);
      const needed = relation.isRequired || NEEDED.has(`${model.name}.${relation.name}`);
      const wanted = needed || Boolean(filters) || keys.some(name => isSet(direct.get(name)));
      if (!wanted && (variant === 'sparse' || relation.type === model.name)) continue;
      if (relation.type !== 'Tenant' && keys.includes(agency ?? '')) continue;
      const own =
        !request.related || relation.name === ownPath || `${model.name}.${relation.name}` === 'TenantClient.user';
      // Le compte d'un client est commun aux agences dont il est client : son nom leur appartient a toutes.
      const target = own ? owner : request.related!;
      const salt = keys.some(name => fresh.has(name)) ? `${key}.${relation.name}` : undefined;
      const parent = await this.attempt(target, relation.type, { where: filters, salt });
      if (!parent && relation.isRequired)
        throw new Error(`${model.name}.${relation.name} : lien obligatoire circulaire.`);
      keys.forEach((name, index) => {
        if (parent) data[name] = parent[relation.relationToFields?.[index] ?? 'id'];
      });
    }

    for (const field of model.fields) {
      if (field.kind === 'object' || field.name in data || field.name in imposed) continue;
      const filters = direct.get(field.name) ?? [];
      if (field.name === agency) data[field.name] = owner.tenantId;
      else if (filters.some(filter => filter.op === 'isNull')) data[field.name] = null;
      // Lien laisse vide plus haut (circulaire ou facultatif), ou identifiant tenu par la base.
      else if (linked.has(field.name) || field.isUpdatedAt || (field.isId && field.type !== 'String')) continue;
      else if (!field.isRequired && variant === 'sparse' && !isSet(filters)) continue;
      else {
        const seed = fresh.has(field.name) ? `${key}~` : key;
        data[field.name] = await this.value(owner, model, field, seed, variant, filters, request.related ?? owner);
        // Code deja pris dans cette ligne liee : le dernier de la liste.
        if (fresh.has(field.name) && field.kind === 'enum' && !filters.length)
          data[field.name] = enumValues(field.type).at(-1);
      }
    }
    if (agency) data[agency] = owner.tenantId;
    Object.assign(data, imposed);
    // Le nom d'un client sans nom de compte se lit sur sa fiche.
    if (model.name === 'TenantClient' && variant !== 'sparse')
      data.details = {
        crmContactId: (await this.attempt(this.unnamed ?? request.related ?? owner, 'CrmContact', {}))?.id
      };
    return data;
  }

  private async value(
    owner: Owner,
    model: SchemaModel,
    field: SchemaField,
    key: string,
    variant: Variant,
    filters: readonly DataFilter[],
    related: Owner
  ): Promise<unknown> {
    const shape = this.shapes.get(`${tableName(model)}.${columnName(field)}`);
    if (!shape) throw new Error(`Colonne absente de la base : ${model.name}.${field.name}`);
    const imposed = filters.find(filter => filter.op === 'eq' || filter.op === 'in');
    if (imposed?.op === 'eq') return imposed.value;
    if (imposed?.op === 'in') return imposed.values[0];
    const refused = filters.flatMap(filter =>
      filter.op === 'ne' ? [filter.value] : filter.op === 'notIn' ? [...filter.values] : []
    );
    const at = [key, field.name];
    if (field.kind === 'enum') {
      const code = enumValues(field.type).find(value => !refused.includes(value));
      return field.isList ? [code] : code;
    }
    switch (field.type) {
      case 'String': {
        const text = await this.text(owner, model, field, shape, at, related);
        return field.isList ? [text] : text;
      }
      case 'Boolean':
        return refused.length ? !refused[0] : !/void|cancel|delet|lock|archiv|revoked|optout/i.test(field.name);
      case 'DateTime':
        return new Date(
          /end|until|expir|due|next|planned/i.test(field.name) ? '2027-03-15T00:00:00Z' : '2026-02-10T09:30:00Z'
        );
      case 'Json':
        return field.isList ? [] : {};
      case 'Bytes':
        return Buffer.from('x');
      default:
        return this.number(owner, field, shape, at, variant);
    }
  }

  private async text(
    owner: Owner,
    model: SchemaModel,
    field: SchemaField,
    shape: ColumnShape,
    at: string[],
    related: Owner
  ): Promise<string> {
    const code = this.codes.get(`${model.name}.${field.name}`);
    if (code) return code;
    if (/currency/i.test(field.name)) return owner.currency;
    if (field.isId) return uuid(...at);
    if (/E164$/.test(field.name)) return `+225${String(small(...at)).padStart(10, '0')}`;
    const loose = LOOSE_KEYS.find(([pattern]) => pattern.test(field.name));
    if (loose && !/[A-Z]_/.test(field.name) && loose[1] !== model.name) {
      const target = await this.attempt(related, loose[1], {});
      if (target) return target.id as string;
    }
    if (shape.type === 'uuid' || shape.type === '_uuid') return uuid(...at);
    const shared = isShared(model);
    const text = `${shared ? 'Commun' : owner.marker} ${field.name} ${digest(...at).slice(0, 10)}`;
    if (!shape.length || text.length <= shape.length) return text;
    // Colonne courte : l'empreinte garde l'unicite.
    const mark = shared || shape.length < owner.marker.length + 8 ? '' : owner.marker;
    return `${mark}${digest(...at)}`.slice(0, shape.length);
  }

  private number(owner: Owner, field: SchemaField, shape: ColumnShape, at: string[], variant: Variant): number {
    if (/year/i.test(field.name)) return 2000 + (small(...at) % 900);
    if (/month/i.test(field.name)) return 1 + (small(...at) % 12);
    if (/day/i.test(field.name)) return 1 + (small(...at) % 28);
    if (variant === 'sparse') return 0;
    const digits = shape.scale === null ? 9 : (shape.precision ?? 14) - shape.scale;
    if (digits < 2) return 1 + (small(...at) % 8);
    if (digits <= 4 || /percent|rate|score|level|count|position|order/i.test(field.name))
      return 1 + (small(...at) % 40) + (owner.scale > 10_000 ? 50 : 0);
    return owner.scale + (small(...at) % 900);
  }
}

const isSet = (filters: readonly DataFilter[] = []) =>
  filters.some(({ op }) => op === 'isNotNull' || op === 'eq' || op === 'in');
