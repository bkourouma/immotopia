import { t } from '../../../i18n';
import type { AnalysisTable } from '../contracts';

type Column = AnalysisTable['columns'][number];

/** Les lignes réunies dans une même somme, et les colonnes du tableau dont elles viennent. */
export interface Summed {
  rows: AnalysisTable['rows'];
  columns: readonly Column[];
}

/** Vrai si la colonne citée par `within` manque au tableau ou varie parmi les lignes additionnées. */
export function variesWithin(name: string, { rows, columns }: Summed): boolean {
  if (!columns.some(column => column.key === name)) return true;
  return new Set(rows.map(row => row[name] ?? null)).size > 1;
}

/** Message de refus si cette colonne ne peut pas être agrégée ainsi ; minimum, maximum et compte restent justes. */
export function refusedTotal(column: Column, operation: 'sum' | 'average', summed?: Summed): string | undefined {
  if (column.within) {
    const mixed = column.within.filter(name => !summed || variesWithin(name, summed));
    if (!mixed.length) return undefined;
    const group = mixed.map(name => summed?.columns.find(item => item.key === name)?.label ?? name).join(', ');
    return t(
      '« {{column}} » ne s’additionne et ne se moyenne qu’à l’intérieur de « {{group}} » : filtrer sur une seule valeur, ou placer « {{group}} » en axe.',
      { column: column.label, group }
    );
  }
  if (!column.totals || (operation === 'average' && column.totals === 'AVERAGE_ONLY')) return undefined;
  return column.totals === 'AVERAGE_ONLY'
    ? t(
        '« {{column}} » ne s’additionne pas : c’est un taux, une moyenne ou un prix unitaire. Demander la moyenne, le minimum, le maximum ou un nombre ; pour un total, partir d’une colonne de montant ou de quantité.',
        { column: column.label }
      )
    : t(
        '« {{column}} » ne s’additionne pas et n’a pas de moyenne : solde, état à une date ou valeur répétée sur plusieurs lignes. Demander le minimum, le maximum ou un nombre, afficher une ligne par valeur, ou calculer le total avec query_data.',
        { column: column.label }
      );
}
