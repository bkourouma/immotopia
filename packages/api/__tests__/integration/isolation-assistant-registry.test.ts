/**
 * Etancheite de TOUTES les vues de l'assistant, avec le role lecteur, sur des lignes presentes dans chaque
 * module pour deux agences. Complete isolation-assistant-views.test.ts, qui eprouve le generateur de vues.
 *
 * Les lignes sont fabriquees a partir du schema (helpers/schema-rows.ts), sur une copie jetable de la base
 * de test. Meme garde que les autres suites : `DATABASE_URL` doit egaler `DATABASE_URL_TEST`.
 */
import { PrismaClient } from '@prisma/client';
import { SESSION_ROW_PERMISSIONS, SESSION_TENANT, SESSION_USER } from '../../src/lib/ai/data-layer/generate-views';
import { dataRegistry, rowPermissionKeys } from '../../src/lib/ai/data-layer/registry';
import {
  agencyFieldOf,
  agencyPathOf,
  enumValues,
  fieldNamed,
  resolveChildren
} from '../../src/lib/ai/data-layer/schema-metadata';
import type {
  DataChildCount,
  DataChildLatest,
  DataChildSum,
  DataEntity,
  DataExpression,
  DataFilter
} from '../../src/lib/ai/data-layer/types';
import { connectReader, prepareReader, Reader } from '../helpers/assistant-reader';
import { Owner, Row, SchemaRows, SingletonError } from '../helpers/schema-rows';
import { createScratchDatabase } from '../helpers/scratch-database';

const HAS_TEST_DATABASE =
  Boolean(process.env.DATABASE_URL_TEST) && process.env.DATABASE_URL === process.env.DATABASE_URL_TEST;
const maybeDescribe = HAS_TEST_DATABASE ? describe : describe.skip;

/** Vues qu'aucune ligne ne peut remplir ici : non eprouvees. Vue -> raison. */
const EMPTY: Readonly<Record<string, string>> = {};

type Aggregate = DataChildSum | DataChildCount | DataChildLatest;
function aggregatesOf(node: DataExpression): Aggregate[] {
  if ('args' in node) return node.args.flatMap(aggregatesOf);
  return 'relation' in node ? [node] : [];
}
const totals = dataRegistry.entities.flatMap(entity =>
  entity.columns.flatMap(column =>
    column.compute ? aggregatesOf(column.compute).map(node => ({ entity, column: column.name, node })) : []
  )
);
const plain = (where: Aggregate['where'] = []) =>
  where.filter((item): item is DataFilter => item.op !== 'notExists' && item.op !== 'beforeNow');

maybeDescribe('Assistant : etancheite de tout le registre', () => {
  jest.setTimeout(300_000);
  let scratch: Awaited<ReturnType<typeof createScratchDatabase>>;
  let admin: PrismaClient;
  let reader: Reader;
  let rows: SchemaRows;
  let a: Owner;
  let b: Owner;

  /** Toutes les lignes d'une vue, avec tous les droits de lignes sauf demande contraire. */
  const read = (view: string, owner?: Owner, permissions = rowPermissionKeys()): Promise<Row[]> =>
    reader.client.$transaction(async tx => {
      if (owner) await tx.$queryRaw`SELECT set_config(${SESSION_TENANT}, ${owner.tenantId}, true)`;
      await tx.$queryRaw`SELECT set_config(${SESSION_ROW_PERMISSIONS}, ${permissions.join(',')}, true),
                                set_config(${SESSION_USER}, '', true)`;
      return tx.$queryRawUnsafe<Row[]>(`SELECT * FROM assistant_read."${view}"`);
    });
  const lines = (seen: Row[]) => seen.map(row => JSON.stringify(row)).sort();

  /** `false` : ligne unique par agence, deja presente. */
  const tryMake = async (...args: Parameters<SchemaRows['make']>): Promise<boolean> => {
    try {
      await rows.make(...args);
      return true;
    } catch (error) {
      if (error instanceof SingletonError) return false;
      throw error;
    }
  };

  const createOwner = async (marker: string, scale: number, currency: string): Promise<Owner> => {
    const tenant = await admin.tenant.create({
      data: { name: `Agence ${marker}`, slug: marker.toLowerCase(), type: 'AGENCY' }
    });
    return { tenantId: tenant.id, marker, scale, currency };
  };

  beforeAll(async () => {
    scratch = await createScratchDatabase(process.env.DATABASE_URL_TEST as string, 'assistant_registre');
    admin = new PrismaClient({ datasourceUrl: scratch.url, log: [] });
    await prepareReader(admin);
    reader = await connectReader(scratch.url);
    rows = await SchemaRows.open(admin);
    a = await createOwner('MARQUEA', 1_000, 'XOF');
    b = await createOwner('MARQUEB', 700_000, 'EUR');
    const missing: string[] = [];
    for (const owner of [a, b])
      for (const { model, where } of dataRegistry.entities)
        // Seule la deuxieme ligne peut manquer : une ligne de reglages est unique par agence.
        for (const variant of ['full', 'sparse'] as const)
          if (!(await tryMake(owner, model, { where, variant })) && variant === 'full')
            missing.push(`${owner.marker} ${model}`);
    expect(missing).toEqual([]);
  });

  afterAll(async () => {
    await reader?.client.$disconnect();
    await admin?.$disconnect();
    await scratch?.drop();
  });

  it('ne rend rien sans agence, meme avec tous les droits de lignes', async () => {
    for (const { name } of dataRegistry.entities) expect({ name, rows: await read(name) }).toEqual({ name, rows: [] });
  });

  it('rend a chaque agence ses lignes, sans erreur, et aucune ligne ni aucun nom de l’autre', async () => {
    const empty = new Set<string>();
    for (const { name } of dataRegistry.entities)
      for (const [own, other] of [
        [a, b],
        [b, a]
      ]) {
        const seen = await read(name, own);
        if (!seen.length) empty.add(name);
        const foreign = rows.idsOf(other).add(other.tenantId);
        const leaked = seen.flatMap(Object.values).filter(value => typeof value === 'string' && foreign.has(value));
        expect({ name, leaked, marked: JSON.stringify(seen).includes(other.marker) }).toEqual({
          name,
          leaked: [],
          marked: false
        });
      }
    // Une vue vide n'est pas eprouvee : elle doit etre nommee ici, avec sa raison.
    expect([...empty].sort()).toEqual(Object.keys(EMPTY).sort());
    expect(empty.size).toBeLessThan(dataRegistry.entities.length / 10);
  });

  it('ne rend sans permission que les lignes qu’une exception ouvre', async () => {
    const reserved = dataRegistry.entities.filter(entity => entity.rowRestriction);
    expect(reserved.length).toBeGreaterThan(0);
    for (const { name, rowRestriction } of reserved) {
      const all = lines(await read(name, a));
      const open = lines(await read(name, a, []));
      expect(all).toEqual(expect.arrayContaining(open));
      if (!rowRestriction?.orWhen?.some(item => item.op !== 'isCurrentUser'))
        expect({ name, open }).toEqual({ name, open: [] });
    }
  });

  /** Suit les relations vers-un d'une ligne de la vue jusqu'au parent des lignes additionnees. */
  async function parentOf(entity: DataEntity, relation: string): Promise<Row> {
    let row = await rows.make(a, entity.model, { where: entity.where });
    for (const { relation: link, to } of resolveChildren(entity.model, relation).hops) {
      const key = Object.fromEntries(
        (link.relationToFields ?? []).map((name, index) => [name, row[link.relationFromFields?.[index] ?? '']])
      );
      row = await rows.find(to.name, key);
    }
    return row;
  }

  it('ignore, dans chaque somme, chaque compte et chaque derniere ligne, les lignes d’une autre agence', async () => {
    // Enfant rattache a l'agence par ce parent meme : il ne peut pas etre a une autre.
    const open = totals.filter(({ entity, node }) => {
      const { child, back } = resolveChildren(entity.model, node.relation);
      return agencyFieldOf(child) || agencyPathOf(child.name)?.[0] !== back.name;
    });
    expect(open.length).toBeGreaterThan(20);
    // Une seconde de plus a chaque ligne : deux lignes plantees a la meme milliseconde seraient departagees par
    // leur identifiant, et la « derniere » pourrait etre celle plantee pour une autre colonne du meme parent.
    let instant = Date.now() - 86_400_000;
    /** Rend la ligne plus recente que toute autre, et son champ different de ce que la vue montre deja. */
    const newest = (
      { orderBy, field }: DataChildLatest,
      child: ReturnType<typeof resolveChildren>['child'],
      seen: string
    ) => {
      const values: Row = child.name === 'AssetValuation' ? { propertyId: null } : {};
      const date = new Date((instant += 1_000));
      for (const name of orderBy) if (fieldNamed(child, name).type === 'DateTime') values[name] = date;
      const { kind, type } = fieldNamed(child, field);
      if (kind === 'enum') values[field] = enumValues(type).find(code => !seen.includes(code));
      // La date rendue n'est pas toujours celle qui ordonne : un inventaire se classe par sa validation.
      else if (type === 'DateTime') values[field] = date;
      return values;
    };
    /** Ajoute a chaque total une ligne qui y repond en tout point, de l'agence donnee. */
    const plant = async (owner: Owner, seen: ReadonlyMap<string, string>) => {
      const refused: string[] = [];
      for (const { entity, column, node } of open) {
        const { child, back } = resolveChildren(entity.model, node.relation);
        const parent = await parentOf(entity, node.relation);
        const values: Row = {
          ...(node.op === 'latestOf' ? newest(node, child, seen.get(`${entity.name}.${column}`) ?? '') : {}),
          ...Object.fromEntries(
            (back.relationFromFields ?? []).map((name, index) => [name, parent[back.relationToFields?.[index] ?? 'id']])
          )
        };
        const request = {
          where: plain(node.where),
          values,
          variant: 'stray' as const,
          salt: `${entity.name}.${column}`
        };
        if (!(await tryMake(owner, child.name, request))) refused.push(request.salt);
      }
      return refused;
    };
    const snapshot = async () => {
      const seen = new Map<string, string>();
      for (const { entity, column } of open)
        seen.set(
          `${entity.name}.${column}`,
          JSON.stringify((await read(entity.name, a)).map(row => row[column]).sort())
        );
      return seen;
    };

    const before = await snapshot();
    expect(await plant(b, before)).toEqual([]);
    expect(await snapshot()).toEqual(before);

    // Contre-epreuve : la meme ligne, de l'agence cette fois, change bien le total.
    expect(await plant(a, before)).toEqual([]);
    const after = await snapshot();
    expect([...before.keys()].filter(key => after.get(key) === before.get(key))).toEqual([]);
  });

  it('nomme un client sans nom de compte par sa fiche, jamais par celle d’une autre agence', async () => {
    const named = dataRegistry.entities.flatMap(entity => {
      const columns = entity.columns.filter(
        column => column.compute && 'op' in column.compute && column.compute.op === 'clientName'
      );
      return columns.length ? [{ entity, columns: columns.map(column => column.name) }] : [];
    });
    expect(named.length).toBeGreaterThan(5);
    const plant = async (contact: Owner) => {
      rows.unnamed = contact;
      try {
        for (const { entity } of named) await tryMake(a, entity.model, { where: entity.where });
      } finally {
        rows.unnamed = undefined;
      }
    };

    await plant(a);
    for (const { entity, columns } of named) {
      const seen = await read(entity.name, a);
      for (const column of columns)
        expect({
          column: `${entity.name}.${column}`,
          fromFile: seen.some(row => String(row[column]).includes(`${a.marker} firstName`))
        }).toEqual({ column: `${entity.name}.${column}`, fromFile: true });
    }

    await plant(b);
    const marked: string[] = [];
    for (const { name } of dataRegistry.entities)
      if (JSON.stringify(await read(name, a)).includes(b.marker)) marked.push(name);
    expect(marked).toEqual([]);
  });

  it('ne nomme rien d’une autre agence a travers une ligne qui la designe', async () => {
    let planted = 0;
    for (const { model, where } of dataRegistry.entities)
      if (await tryMake(a, model, { where, variant: 'stray', related: b })) planted += 1;
    expect(planted).toBeGreaterThan(dataRegistry.entities.length / 2);
    for (const { name } of dataRegistry.entities)
      expect({ name, marked: JSON.stringify(await read(name, a)).includes(b.marker) }).toEqual({ name, marked: false });
  });
});
