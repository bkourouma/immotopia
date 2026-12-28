import type { ArtifactCell } from '../types/copilot';

/**
 * Règle anti-formule des exports de l'assistant (CSV et classeurs).
 *
 * Copie à l'identique de `packages/api/src/lib/ai/artifact-formula-guard.ts` (les deux
 * paquets ne s'importent pas) : toute retouche se fait des deux côtés, avec la
 * même liste de cas de test. Même comportement que `formula-guard.ts` des autres
 * exports (PR 311), à réunir avec lui quand les deux branches seront fusionnées.
 *
 * Un texte est neutralisé (apostrophe en tête) s'il commence par une tabulation
 * ou un retour chariot, ou si son premier caractère significatif — après les
 * espaces, sauts de ligne, contrôles et caractères invisibles — est `=`, `+`,
 * `-`, `@`, une variante de compatibilité (pleine chasse, petite forme…) ou le
 * signe moins.
 *
 * Restent intacts, car un tableur n'y trouve rien à exécuter : un nombre signé
 * (« -1 250,5 »), un téléphone international (« +225 07 00 00 00 00 ») et le
 * tiret seul. Une valeur qui n'est pas un texte n'est jamais modifiée.
 */

const INVISIBLES = /^[\s\p{Z}\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]+/u;
const FORMULA_SIGN = /^[=+\-@\u2212]/;
/** Séparateur de milliers : espace, espace insécable (fine), virgule ou point. */
const SIGNED_NUMBER =
  /^[-+\u2212](?:\d+(?:[.,]\d+)?|\d{1,3}(?:[ \u00A0\u202F]\d{3})+(?:[.,]\d+)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{1,3}(?:\.\d{3})+(?:,\d+)?)$/;
/** Chiffres et ponctuation de numérotation seulement : ni lettre, ni opérateur utile. */
const PHONE = /^\+\d[\d \u00A0\u202F().-]{5,}$/;
const LONE_DASH = /^ *[-\u2212] *$/;

function isFormulaLike(text: string): boolean {
  if (SIGNED_NUMBER.test(text) || PHONE.test(text) || LONE_DASH.test(text)) return false;
  if (text.startsWith('\t') || text.startsWith('\r')) return true;
  const first = text.replace(INVISIBLES, '').codePointAt(0);
  return first !== undefined && FORMULA_SIGN.test(String.fromCodePoint(first).normalize('NFKC'));
}

export function neutralizeFormulaCell<T>(value: T): T | string {
  return typeof value === 'string' && isFormulaLike(value) ? `'${value}` : value;
}

/** Une cellule CSV tient sur une ligne. À appliquer APRÈS la règle anti-formule, qui lit le texte d'origine. */
export function singleLineCell(text: string): string {
  return text.replace(/\r\n|[\r\n\u0085\u2028\u2029]/g, ' ');
}

/**
 * Cellule d'un CSV séparé par des VIRGULES. Excel en français découpe les
 * colonnes sur « ; » et ne respecte alors pas les guillemets ouverts en milieu
 * de ligne : « x;=1+1 » y ferait naître une cellule « =1+1 ». Chaque morceau est
 * donc neutralisé, en plus du début du texte. Les guillemets de tête d'un morceau
 * sont ignorés pour le juger : doublés à l'écriture, ils forment un champ vide et
 * « ""=1+1 » serait exécuté.
 */
export function neutralizeCommaCsvText(text: string): string {
  return neutralizeFormulaCell(text).replace(/[^;\r\n]+/g, part =>
    isFormulaLike(part) || isFormulaLike(part.replace(/^[\s"]+/, '')) ? `'${part}` : part
  );
}

function csvField(value: ArtifactCell, sep: ';' | ','): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    const text = sep === ';' ? String(value).replace('.', ',') : String(value);
    return text.includes(sep) ? `"${text}"` : text;
  }
  const guarded = sep === ',' ? neutralizeCommaCsvText(value) : neutralizeFormulaCell(value);
  const text = singleLineCell(guarded);
  // Les deux séparateurs sont protégés : un tableur réglé sur l'autre ne doit pas découper la cellule.
  return /["\t;,]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** CSV des artefacts, sans BOM, lignes séparées par CRLF. */
export function toGuardedCsv(
  columns: { key: string; label: string }[],
  rows: Record<string, ArtifactCell>[],
  sep: ';' | ','
): string {
  const lines = [columns.map(c => csvField(c.label, sep)).join(sep)];
  for (const row of rows) lines.push(columns.map(c => csvField(row[c.key] ?? null, sep)).join(sep));
  return lines.join('\r\n');
}
