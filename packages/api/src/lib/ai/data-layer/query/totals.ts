import { t } from '../../../../i18n';
import { canReadEntity, type DataAccess, type DataRegistry } from '../registry';
import { refuse } from './refusal';
import type { Scope } from './scope';
import { allColumns, limitsOf, type Node, type TotalLimit, type Value } from './values';

/**
 * Règle des totaux (`totals` du registre, README.md, « Ce qui ne s'additionne pas »).
 * Une valeur garde les limites de chaque colonne qu'elle lit, à travers calculs,
 * MIN, MAX, SUM, AVG et sous-requêtes ; seul un comptage n'en garde rien.
 */

/** SUM ou AVG écrit dans un SELECT. */
export interface Total {
  fn: 'sum' | 'avg';
  value: Value;
  /** Porte un FILTER : il ne fixe pas une photo. */
  filtered: boolean;
}

/** Refus qui ne dépendent pas du reste de la requête. */
export function checkTotal(fn: Total['fn'], value: Value): void {
  const limits = limitsOf(value);
  const never = limits.find(({ totals }) => totals === 'NEVER');
  if (never)
    refuse(
      t(
        '« {{column}} » ne s’additionne pas et n’a pas de moyenne, même dans un calcul : c’est un solde, une année, un numéro ou une valeur partagée par plusieurs lignes. L’afficher, grouper par elle, ou utiliser COUNT, MIN ou MAX ; la description de la vue (describe_data) dit où lire un total juste.',
        { column: never.column }
      )
    );
  const rate = fn === 'sum' && limits.find(({ totals }) => totals === 'AVERAGE_ONLY');
  if (rate)
    refuse(
      t(
        '« {{column}} » ne s’additionne pas, même dans un calcul : c’est un taux, un niveau, une durée ou un prix unitaire. Utiliser AVG, MIN ou MAX ; pour un total, additionner une colonne de montant ou de quantité.',
        { column: rate.column }
      )
    );
}

/** Limites qui restent sur les lignes du SELECT : une photo fixée par son WHERE l'est pour toute requête qui le lit. */
export function pendingLimits(value: Value, scope: Scope): TotalLimit[] {
  return limitsOf(value).flatMap(limit => {
    if (limit.totals !== 'PER_SNAPSHOT') return [limit];
    const snapshot = limit.snapshot.filter(({ nodes }) => !nodes.some(node => scope.pinned.has(node)));
    return snapshot.length ? [{ ...limit, snapshot }] : [];
  });
}

/** Chaque photo est fixée par le WHERE, ou groupée par ses colonnes nues. À appeler une fois le GROUP BY connu. */
export function checkSnapshots(
  totals: readonly Total[],
  groups: Iterable<Value>,
  scope: Scope,
  env: { access: DataAccess; registry: DataRegistry }
): void {
  const grouped = new Set([...groups].flatMap(({ column }) => (column ? [column.node] : [])));
  for (const total of totals)
    for (const limit of pendingLimits(total.value, scope)) {
      const missing = limit.snapshot.filter(({ nodes }) => !nodes.some(node => grouped.has(node)));
      if (missing.length) refuseSnapshot(total, { ...limit, snapshot: missing }, scope, env);
    }
}

/** Vue et colonne de la situation actuelle, seulement si l'utilisateur peut lire cette vue. */
function readableCurrent({ entity }: TotalLimit, access: DataAccess, registry: DataRegistry): string | undefined {
  const current = entity.snapshot?.current;
  const view = registry.entities.find(({ name }) => name === current?.split('.')[0]);
  return view && canReadEntity(view, access) ? current : undefined;
}

/** Nom courant d'une photo, tiré du libellé de ses colonnes : « Identifiant de l’inventaire » donne « inventaire ». */
function snapshotName({ entity }: TotalLimit): string {
  const names = (entity.snapshot?.columns ?? []).map(name => {
    const column = entity.columns.find(candidate => candidate.name === name);
    if (!column || column.field === 'id') return t('ligne de « {{view}} »', { view: t(entity.label) });
    const label = t(column.label);
    return (
      /^Identifiant (?:de l[’']|de la |du )(.+)$/.exec(label)?.[1] ?? label.charAt(0).toLowerCase() + label.slice(1)
    );
  });
  return names.join(' + ');
}

function refuseSnapshot(
  { value, filtered }: Total,
  limit: TotalLimit,
  scope: Scope,
  { access, registry }: { access: DataAccess; registry: DataRegistry }
): never {
  const written = (node: Node) => {
    const [source, column] = node.split('.');
    return scope.sources.length > 1 ? `${scope.sources[Number(source)].alias}.${column}` : column;
  };
  const names = limit.snapshot.map(({ name, nodes }) => (nodes.length ? written(nodes[0]) : name));
  const words = {
    column: limit.column,
    snapshot: snapshotName(limit),
    filter: names.map(name => `${name} = …`).join(' AND '),
    group: names.join(', ')
  };
  const isLost = limit.snapshot.some(({ nodes }) => !nodes.length);
  const reader = allColumns(value).find(({ limits }) => limits?.some(({ column }) => column === limit.column));
  const current = readableCurrent(limit, access, registry);
  return refuse(
    [
      isLost
        ? t(
            '« {{column}} » est un état par {{snapshot}} : filtrer {{filter}} dans la sous-requête « {{source}} », ou garder {{group}} dans son résultat et grouper aussi par cette colonne ici.',
            { ...words, source: reader ? scope.sources[reader.source].alias : '' }
          )
        : t('« {{column}} » est un état par {{snapshot}} : filtrer {{filter}} ou grouper par {{group}}.', words),
      ...(filtered ? [t('Le filtre va dans WHERE : FILTER ne suffit pas.')] : []),
      ...(current ? [t('Pour la situation actuelle, utiliser {{current}}.', { current })] : [])
    ].join(' ')
  );
}
