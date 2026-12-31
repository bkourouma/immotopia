import { t } from '../../../../i18n';
import { BadRequestError } from '../../../../middleware/error-middleware';
import { canReadEntity, type DataAccess, type DataRegistry } from '../registry';
import type { DataEntity } from '../types';

/** Refus : le message, déjà traduit, est lu par le modèle, qui corrige sa requête au tour suivant. */
export function refuse(message: string): never {
  throw new BadRequestError(message);
}

/** Texte du modèle repris dans un message : court, sur une ligne. */
export function shown(text: unknown): string {
  const clean = String(text)
    .replace(/[\s\p{C}]+/gu, ' ')
    .trim();
  return clean.length > 60 ? `${clean.slice(0, 60)}…` : clean;
}

function distance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++)
      row.push(Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
    previous = row;
  }
  return previous[b.length];
}

/** Noms les plus proches ; vide si rien ne ressemble. */
export function closest(name: string, candidates: readonly string[], count: number): string[] {
  const wanted = name.toLowerCase().slice(0, 40);
  if (!wanted) return [];
  const words = wanted.split('_').filter(word => word.length > 2);
  return candidates
    .map(candidate => {
      const shared = words.filter(word => candidate.includes(word)).length;
      return { candidate, shared, gap: distance(wanted, candidate) };
    })
    .filter(({ candidate, shared, gap }) => shared > 0 || gap <= Math.max(2, Math.floor(candidate.length / 3)))
    .sort((a, b) => b.shared - a.shared || a.gap - b.gap)
    .slice(0, count)
    .map(({ candidate }) => candidate);
}

const MAX_LISTED = 40;

/** Noms proches s'il y en a, sinon la liste (bornée) de ce qui existe. */
export function closestOrAll(name: string, candidates: readonly string[]): string {
  const near = closest(name, candidates, 6);
  return (near.length ? near : candidates.slice(0, MAX_LISTED)).join(', ');
}

/**
 * Vue citée, seulement si l'utilisateur peut la lire. Une vue interdite et une
 * vue inexistante suivent le même chemin : même message, et les suggestions ne
 * viennent que des vues lisibles.
 */
export function readableView(name: string, access: DataAccess, registry: DataRegistry): DataEntity {
  const readable = registry.entities.filter(entity => canReadEntity(entity, access));
  const entity = readable.find(candidate => candidate.name === name);
  if (entity) return entity;
  const names = readable.map(candidate => candidate.name);
  if (!names.length) return refuse(t('Vue « {{view}} » inconnue ou non autorisée.', { view: shown(name) }));
  // Peu de vues : toutes, sans rapport avec le nom demandé ; sinon les plus proches.
  const views = names.length <= MAX_LISTED ? names.join(', ') : closestOrAll(name, names);
  return refuse(
    t('Vue « {{view}} » inconnue ou non autorisée. Vues disponibles : {{views}}.', { view: shown(name), views })
  );
}

/**
 * Nom de colonne cité entre guillemets : son libellé français l'accompagne, pour la personne qui lit ; le nom exact
 * reste, pour que le modèle se corrige. Seules comptent les vues lisibles nommées dans la requête.
 */
export function withColumnLabels(message: string, source: string, access: DataAccess, registry: DataRegistry): string {
  const words = new Set(source.toLowerCase().match(/[a-z_][a-z0-9_]*/g));
  const columns = registry.entities
    .filter(entity => words.has(entity.name) && canReadEntity(entity, access))
    .flatMap(entity => entity.columns);
  return message.replace(/(?:«\s*|“|")([a-z][a-z0-9_]*)(?:\s*»|”|")/g, (quoted, name: string) => {
    const label = columns.find(column => column.name === name)?.label;
    return label && label !== name ? `${quoted} (${t(label)})` : quoted;
  });
}
