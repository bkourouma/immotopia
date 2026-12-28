import { t } from '../../../i18n';
import type { AnalysisTable } from '../contracts';

type Column = AnalysisTable['columns'][number];

/** Message de refus si cette colonne ne peut pas être agrégée ainsi ; minimum, maximum et compte restent justes. */
export function refusedTotal(column: Column, operation: 'sum' | 'average'): string | undefined {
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
