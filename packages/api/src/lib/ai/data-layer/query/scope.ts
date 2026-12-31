import type { Prisma } from '@prisma/client';
import { t } from '../../../../i18n';
import type { DataRegistry } from '../registry';
import { closestOrAll, refuse, shown } from './refusal';
import type { Node, SourceColumn } from './values';

export interface Source {
  index: number;
  alias: string;
  sql: Prisma.Sql;
  columns: ReadonlyMap<string, SourceColumn>;
  /** Jeux de colonnes dont la combinaison désigne au plus une ligne. `[]` : la source n'a qu'une ligne. */
  keys: readonly (readonly string[])[];
  /** Première source ou INNER JOIN : jamais remplacée par des valeurs nulles. */
  always: boolean;
}

export interface Equality {
  a: Node;
  b: Node;
  /** Source d'un LEFT JOIN dont le ON porte l'égalité : elle ne vaut que si cette source a une ligne. */
  owner?: number;
  /** Devise fixe déclarée par le registre, et non filtre de la requête. */
  declared?: boolean;
}

export const nodeOf = (source: number, column: string): Node => `${source}.${column}`;
export const fixedNode = (text: string): Node => `=${text}`;
export const isFixed = (node: Node): boolean => node.startsWith('=');
const sourceOf = (node: Node): number => (isFixed(node) ? -1 : Number(node.slice(0, node.indexOf('.'))));

/** Sources d'un SELECT et égalités certaines entre leurs colonnes. */
export class Scope {
  readonly sources: Source[] = [];
  private readonly equalities: Equality[] = [];
  /** Colonnes égales à une constante dans le AND de tête du WHERE : rien d'autre ne fixe une photo. */
  readonly pinned = new Set<Node>();
  private determined = new Map<number, ReadonlySet<number>>();

  add(source: Source): void {
    if (this.sources.some(other => other.alias === source.alias))
      refuse(
        t('L’alias « {{alias}} » est utilisé deux fois : donne un alias différent à chaque vue.', {
          alias: source.alias
        })
      );
    this.sources.push(source);
    this.determined.clear();
  }

  learn(equalities: readonly Equality[]): void {
    this.equalities.push(...equalities);
    this.determined.clear();
  }

  /** Égalités du WHERE. Celles d'un ON n'y passent pas. */
  filter(equalities: readonly Equality[]): void {
    this.learn(equalities);
    for (const { a, b } of equalities) if (isFixed(a) !== isFixed(b)) this.pinned.add(isFixed(a) ? b : a);
  }

  column(node: Node): SourceColumn | undefined {
    return this.sources[sourceOf(node)]?.columns.get(node.slice(node.indexOf('.') + 1));
  }

  /** Colonne nommée, ou `undefined` si aucune source ne la porte. Un nom ambigu est refusé. */
  find(name: string, alias?: string): { source: Source; column: SourceColumn } | undefined {
    const matches = this.sources
      .filter(source => alias === undefined || source.alias === alias)
      .flatMap(source => {
        const column = source.columns.get(name);
        return column ? [{ source, column }] : [];
      });
    if (matches.length > 1) {
      const names = matches.map(match => `${match.source.alias}.${name}`).join(', ');
      return refuse(t('Colonne « {{column}} » ambiguë : précise {{names}}.', { column: shown(name), names }));
    }
    return matches[0];
  }

  unknown(name: string, alias?: string): never {
    const source = alias === undefined ? undefined : this.sources.find(candidate => candidate.alias === alias);
    if (alias !== undefined && !source)
      return refuse(
        t('« {{alias}} » ne désigne aucune source de cette requête. Alias disponibles : {{aliases}}.', {
          alias: shown(alias),
          aliases: this.sources.map(candidate => candidate.alias).join(', ')
        })
      );
    const names = [...new Set((source ? [source] : this.sources).flatMap(candidate => [...candidate.columns.keys()]))];
    return refuse(
      t('Colonne « {{column}} » inconnue. Colonnes possibles : {{columns}}.', {
        column: shown(name),
        columns: closestOrAll(name, names)
      })
    );
  }

  /**
   * Nœuds de même valeur que `node` sur toute ligne où sa source est présente.
   * Une égalité de LEFT JOIN se lit depuis la source jointe, pas depuis l'autre.
   */
  reach(node: Node, withDeclared: boolean): ReadonlySet<Node> {
    const seen = new Set<Node>([node]);
    for (const current of seen) {
      if (isFixed(current)) continue;
      for (const { a, b, owner, declared } of this.equalities) {
        if ((declared && !withDeclared) || (owner !== undefined && owner !== sourceOf(current))) continue;
        if (a === current) seen.add(b);
        if (b === current) seen.add(a);
      }
    }
    return seen;
  }

  /** Devise commune à deux montants, ou `undefined` si leur égalité n'est pas prouvée. */
  commonUnit(a: Node, b: Node): Node | undefined {
    const fromA = this.reach(a, true);
    const fromB = this.reach(b, true);
    // La devise retenue est celle qui reste connue quand l'autre source n'a pas de ligne.
    if (fromB.has(a)) return a;
    if (fromA.has(b)) return b;
    return [...fromA].find(node => fromB.has(node));
  }

  /**
   * Sources dont la ligne est unique une fois connue celle de `start`. Si toutes
   * le sont, aucune ligne de `start` ne sort deux fois de la jointure.
   */
  determinedBy(start: number): ReadonlySet<number> {
    const known = this.determined.get(start);
    if (known) return known;
    const done = new Set([start]);
    const present = new Set(this.sources.filter(source => source.always).map(source => source.index));
    present.add(start);
    for (let grew = true; grew;) {
      grew = false;
      for (const target of this.sources) {
        if (done.has(target.index)) continue;
        if (!target.keys.some(key => key.every(column => this.fixedFrom(nodeOf(target.index, column), done, present))))
          continue;
        done.add(target.index);
        if (this.isPresent(target.index, present)) present.add(target.index);
        grew = true;
      }
    }
    this.determined.set(start, done);
    return done;
  }

  /** Vrai si la colonne vaut une constante ou une colonne d'une source déjà déterminée. */
  private fixedFrom(node: Node, done: ReadonlySet<number>, present: ReadonlySet<number>): boolean {
    return this.equalities.some(({ a, b, owner }) => {
      if (a !== node && b !== node) return false;
      const other = a === node ? b : a;
      if (!isFixed(other) && !done.has(sourceOf(other))) return false;
      return owner === undefined || owner === sourceOf(node) || present.has(owner);
    });
  }

  /** Vrai si une égalité certaine porte sur la source : elle a donc une ligne. */
  private isPresent(source: number, present: ReadonlySet<number>): boolean {
    return this.equalities.some(
      ({ a, b, owner }) =>
        (sourceOf(a) === source || sourceOf(b) === source) && (owner === undefined || present.has(owner))
    );
  }

  /** Vrai si une ligne de la source peut sortir plusieurs fois de la jointure. */
  repeats(source: number): boolean {
    return this.determinedBy(source).size < this.sources.length;
  }

  /** Vrai si `sources` ne varie pas pour une ligne donnée de `source`. */
  covers(source: number, sources: Iterable<number>): boolean {
    const determined = this.determinedBy(source);
    return [...sources].every(other => determined.has(other));
  }
}

const uniqueByRegistry = new WeakMap<DataRegistry, ReadonlyMap<string, ReadonlySet<string>>>();

/**
 * Colonnes uniques de chaque vue. Seulement ce que `check-registry.ts` vérifie :
 * la cible d'une relation vers-un et la clé locale d'une relation vers-plusieurs.
 * Une relation « one-to-one » ne prouve donc que l'unicité de sa cible.
 */
export function uniqueColumns(registry: DataRegistry, view: string): ReadonlySet<string> {
  let unique = uniqueByRegistry.get(registry);
  if (!unique) {
    const found = new Map<string, Set<string>>();
    const add = (name: string, column: string) => found.set(name, (found.get(name) ?? new Set()).add(column));
    for (const entity of registry.entities) {
      for (const column of entity.columns) if (column.field === 'id') add(entity.name, column.name);
      for (const relation of entity.relations ?? []) {
        if (relation.cardinality === 'one-to-many') add(entity.name, relation.localColumn);
        else add(relation.view, relation.remoteColumn);
      }
    }
    unique = found;
    uniqueByRegistry.set(registry, unique);
  }
  return unique.get(view) ?? new Set();
}
