/**
 * Règle anti-injection de formules des exports CSV et Excel.
 *
 * Fichier présent à l'IDENTIQUE dans `packages/api/src/lib/formula-guard.ts` et
 * `apps/web/src/utils/formula-guard.ts` (les deux paquets ne s'importent pas).
 * Toute retouche se fait des deux côtés, cas de test compris : le test
 * `packages/api/__tests__/unit/formula-guard.test.ts` échoue si les copies divergent.
 *
 * Un texte est neutralisé (apostrophe en tête) s'il commence par une tabulation
 * ou un retour chariot, ou si son premier caractère significatif — après les
 * espaces, sauts de ligne, contrôles et caractères invisibles — est `=`, `+`,
 * `-`, `@`, l'une de leurs variantes Unicode (pleine chasse, petite forme,
 * exposant…) ou le signe moins `−`.
 *
 * Restent intacts, car un tableur n'y trouve rien à exécuter : un nombre signé
 * (« -350000 », « -1 250,5 »), un téléphone international (« +225 07 00 00 00 00 »)
 * et le tiret seul. Une valeur qui n'est pas un texte n'est jamais modifiée.
 */

const INVISIBLES = /^[\s\p{Z}\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]+/u;
const FORMULA_SIGN = /^[=+\-@\u2212]/;
/** Séparateur de milliers : espace, espace insécable (fine), virgule ou point. */
const SIGNED_NUMBER =
  /^[-+\u2212](?:\d+(?:[.,]\d+)?|\d{1,3}(?:[ \u00A0\u202F]\d{3})+(?:[.,]\d+)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{1,3}(?:\.\d{3})+(?:,\d+)?)$/;
/** Chiffres et ponctuation de numérotation seulement : ni lettre, ni opérateur utile. */
const PHONE = /^\+\d[\d \u00A0\u202F().-]{5,}$/;
const LONE_DASH = /^ *[-\u2212] *$/;

/** Vrai si un tableur pourrait exécuter ce texte comme une formule. */
export function isFormulaLike(text: string): boolean {
  if (SIGNED_NUMBER.test(text) || PHONE.test(text) || LONE_DASH.test(text)) return false;
  if (text.startsWith('\t') || text.startsWith('\r')) return true;
  const first = text.replace(INVISIBLES, '').codePointAt(0);
  return first !== undefined && FORMULA_SIGN.test(String.fromCodePoint(first).normalize('NFKC'));
}

/** Préfixe d'une apostrophe un texte qui serait lu comme une formule ; rend toute autre valeur telle quelle. */
export function neutralizeFormula(value: string): string;
export function neutralizeFormula<T>(value: T): T | string;
export function neutralizeFormula(value: unknown): unknown {
  return typeof value === 'string' && isFormulaLike(value) ? `'${value}` : value;
}

/**
 * Cellule d'un CSV séparé par des VIRGULES. Excel en français découpe les
 * colonnes sur « ; » et ne respecte alors pas les guillemets ouverts en milieu
 * de ligne : « x;=1+1 » ou un saut de ligne y ferait naître une cellule
 * « =1+1 ». Chaque morceau est donc neutralisé, en plus du début du texte. Les
 * guillemets de tête d'un morceau sont ignorés pour le juger : doublés à
 * l'écriture, ils forment un champ vide et « ""=1+1 » serait exécuté.
 */
export function neutralizeCommaCsvText(text: string): string {
  return neutralizeFormula(text).replace(/[^;\r\n]+/g, part =>
    isFormulaLike(part) || isFormulaLike(part.replace(/^[\s"]+/, '')) ? `'${part}` : part
  );
}

/** Inverse de `neutralizeFormula`, pour relire un fichier exporté par ImmoTopia sans garder l'apostrophe. */
export function restoreNeutralizedText(text: string): string {
  return text.startsWith("'") && isFormulaLike(text.slice(1)) ? text.slice(1) : text;
}
