/**
 * Cas de test de la règle anti-formule, à l'IDENTIQUE côté API
 * (`packages/api/__tests__/helpers/`) et côté web (`apps/web/src/__tests__/utils/`).
 */

/** Textes qu'un tableur pourrait exécuter : une apostrophe est attendue en tête. */
export const FORMULA_TEXTS = [
  '=1+1',
  '=HYPERLINK("http://exemple.test";"x")',
  "=cmd|' /C calc'!A0",
  '+1+1',
  '+SUM(1)',
  '+cmd|calc',
  '-1+1',
  '-2+3',
  '-SUM(A1)',
  '-1 25',
  '- point de liste',
  '@SUM(A1)',
  // Variantes Unicode du signe
  '\uFF1D1+1',
  '\uFF0BA1',
  '\uFF0Dcmd',
  '\uFF20SUM(A1)',
  '\uFE66A1',
  '\uFE62A1',
  '\uFE63A1',
  '\uFE6BA1',
  '\u207AA1',
  '\u2212A1',
  // Espaces visibles devant le signe
  ' =1',
  '   -cmd',
  '\u00A0=1',
  '\u2003=1',
  '\u202F=1',
  '\u3000@a',
  // Caractères invisibles devant le signe
  '\u200B=1',
  '\u200C=1',
  '\u200D=1',
  '\u2060=1',
  '\uFEFF=1',
  '\u200E=1',
  '\u200F+a',
  '\u202E=1',
  '\u061C=1',
  '\u2066=1',
  '\u00AD=1',
  '\u2800=1',
  '\u3164=1',
  '\u0000=1',
  // Tabulation et sauts de ligne
  '\t=1',
  '\r=1',
  '\n=1',
  '\r\n=1',
  '\u2028=1',
  '\tx',
  '\rx',
  '\t+225 07 00 00 00',
  ' \u200B\t\n\uFF1D1',
  // Faux téléphones
  '=+225 07',
  '@+225 07 00 00',
  '+225 07 00 00 00+A1',
  '+225 07 00 00 00\n=1'
];

/** Textes rendus tels quels. */
export const SAFE_TEXTS = [
  '',
  ' ',
  'Villa Cocody',
  'a=b',
  'Total - net',
  '\u2014',
  '\u2013 note',
  '\u200BVilla',
  "'=1",
  '2026-12-28',
  '28/12/2026',
  '2026-12-28T10:00:00.000Z',
  '12,5',
  '1 250 000',
  // Nombres signés
  '-5',
  '+5',
  '-350000',
  '-12,5',
  '-12.5',
  '-1 250,5',
  '-1\u00A0250,5',
  '-1\u202F250\u202F000',
  '-1,250.50',
  '-1.250,50',
  '\u22125',
  // Téléphones et tiret de remplissage
  '+2250700000000',
  '+225 07 00 00 00 00',
  '+33 (0)1.23.45.67.89',
  '-',
  ' - '
];
