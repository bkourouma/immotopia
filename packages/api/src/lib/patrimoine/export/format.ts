import type { Language } from '../../../i18n';

/**
 * Dates, décimales et pourcentages des exports selon la langue ; les montants
 * passent par `money()` (`lib/finance/statement-pdf.ts`). `fr`, `en` et `ar`
 * gardent leur sortie d'origine ; `wo` suit `fr-SN`, `es` suit `es-ES` et `zh`
 * suit `zh-CN`.
 */

const pad2 = (value: number) => String(value).padStart(2, '0');

/** Nombre décimal déjà écrit avec un point (`7.68`) : virgule en `es` et `wo`. */
export const formatDecimal = (value: number | string, language: Language): string =>
  language === 'es' || language === 'wo' ? String(value).replace('.', ',') : String(value);

export const formatPercent = (value: number | string, language: Language): string =>
  `${formatDecimal(value, language)}${language === 'zh' ? '%' : ' %'}`;

/** Jour UTC : `mm/jj/aaaa` en anglais, `aaaa/mm/jj` en chinois, `jj/mm/aaaa` ailleurs. */
export function formatExportDate(value: Date, language: Language): string {
  const d = new Date(value);
  const dd = pad2(d.getUTCDate());
  const mm = pad2(d.getUTCMonth() + 1);
  const yyyy = d.getUTCFullYear();
  if (language === 'zh') return `${yyyy}/${mm}/${dd}`;
  return language === 'en' ? `${mm}/${dd}/${yyyy}` : `${dd}/${mm}/${yyyy}`;
}
