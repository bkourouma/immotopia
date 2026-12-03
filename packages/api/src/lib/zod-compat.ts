import { z } from 'zod';

/**
 * Aides de migration zod 3 -> zod 4, pour garder les sites d'appel courts.
 *
 * Zod 4 a retiré `{ required_error, invalid_type_error }` : le seul levier
 * est le paramètre `error`, une fonction appelée pour chaque anomalie du
 * schéma. Une fonction qui renvoie `undefined` laisse la main à la carte
 * globale (`lib/zod-error-map.ts`), exactement comme zod 3 retombait sur son
 * `defaultError` quand `required_error` ou `invalid_type_error` manquait.
 *
 * Ce fichier ne contient que ce dont les sites d'appel ont besoin ; tout
 * message est passé tel quel (c'est le texte français, donc la clé de
 * traduction : `errorHandler` le traduit ensuite).
 */

/** Anomalie brute reçue par un paramètre `error` de schéma ou par `customError`. */
export type RawZodIssue = z.core.$ZodRawIssue;

export interface TypeErrorMessages {
  /** Message quand la valeur est absente (`undefined`) — ex-`required_error`. */
  required?: string;
  /** Message quand la valeur n'a pas le bon type — ex-`invalid_type_error`. */
  invalid?: string;
}

/**
 * Remplace `{ required_error, invalid_type_error }` :
 *
 * ```ts
 * // zod 3
 * z.string({ required_error: 'Le titre est requis.', invalid_type_error: 'Titre invalide.' })
 * // zod 4
 * z.string({ error: typeErrors({ required: 'Le titre est requis.', invalid: 'Titre invalide.' }) })
 * ```
 *
 * Règles (identiques à zod 3) :
 * - valeur `undefined` -> `required` ;
 * - mauvais type -> `invalid` ;
 * - tout autre anomalie du schéma (`min`, `email`, valeur d'énumération
 *   inconnue...) -> `undefined`, donc la carte globale ou le message posé sur
 *   la contrainte.
 *
 * Particularité des énumérations : zod 3 signalait `invalid_type` pour un
 * `undefined` ou un non-texte, zod 4 signale `invalid_value` pour tout. L'aide
 * rétablit la distinction : sur un `z.enum` / `z.nativeEnum`, une valeur dont
 * le type n'est celui d'aucune valeur autorisée est un « mauvais type », une
 * valeur du bon type mais inconnue reste une valeur invalide (carte globale).
 */
export function typeErrors(messages: TypeErrorMessages): (issue: RawZodIssue) => string | undefined {
  return issue => {
    const input = issue.input;
    if (issue.code === 'invalid_type') {
      if (input === undefined) return messages.required;
      return messages.invalid;
    }
    if (issue.code === 'invalid_value' && (issue.inst?._zod.def as { type?: string } | undefined)?.type === 'enum') {
      if (input === undefined) return messages.required;
      const values = (issue as { values?: unknown[] }).values ?? [];
      if (isWrongEnumType(input, values)) return messages.invalid;
    }
    return undefined;
  };
}

/**
 * Vrai quand la valeur reçue pour une énumération n'a le type d'aucune valeur
 * permise (un nombre pour une énumération de textes...). C'est le cas que
 * zod 3 signalait en `invalid_type` ; un texte inconnu restait
 * `invalid_enum_value`. Une énumération qui contient un nombre (`nativeEnum`
 * numérique) accepte aussi bien un texte qu'un nombre comme « bon type ».
 */
export function isWrongEnumType(input: unknown, values: readonly unknown[]): boolean {
  if (typeof input === 'string') return false;
  if (typeof input === 'number' && values.some(value => typeof value === 'number')) return false;
  return true;
}

/** Forme d'une anomalie lue par `visibleIssues` : seuls le code et le chemin comptent. */
interface PathIssue {
  code: string;
  path: ReadonlyArray<PropertyKey>;
}

/**
 * Liste des anomalies telle que zod 3 la renvoyait.
 *
 * Zod 4 exécute les contraintes de longueur (`.min`, `.max`, `.length`) sur
 * toute valeur qui possède une `length`, même quand le type a déjà échoué : un
 * texte donné à un `z.array().max(20)` ajoute « Le texte doit contenir au plus
 * 20 caractère(s). » à côté de « Type invalide : array attendu... ». Zod 3
 * s'arrêtait à l'anomalie de type. Quand une anomalie `invalid_type` existe à un
 * chemin, les autres anomalies de ce même chemin exact sont donc retirées.
 *
 * À utiliser partout où les anomalies d'une `ZodError` deviennent une réponse
 * ou un message (`error.issues` brut sinon).
 */
export function visibleIssues<T extends PathIssue>(issues: readonly T[]): T[] {
  const key = (issue: PathIssue) => JSON.stringify(issue.path.map(segment => [typeof segment, String(segment)]));
  const typeFailures = new Set(issues.filter(issue => issue.code === 'invalid_type').map(key));
  if (typeFailures.size === 0) return [...issues];
  return issues.filter(issue => issue.code === 'invalid_type' || !typeFailures.has(key(issue)));
}

/**
 * Condition d'exécution (`when`) d'un raffinement d'objet, calquée sur zod 3.
 *
 * Zod 3 n'appelait pas le raffinement d'un objet dès qu'un champ avait échoué
 * sur son type, ou qu'un champ à transformation (`isoDaySchema` : texte ->
 * `Date`) avait échoué sur une contrainte. Zod 4 l'appelle quand même dans ce
 * second cas, avec la valeur brute non transformée du champ : un raffinement
 * qui lit `value.from.getTime()` lève alors une exception (500 au lieu de 400).
 *
 * Un échec de contrainte sur un champ sans transformation n'empêchait pas le
 * raffinement en zod 3 : n'énumérer que les champs à transformation que le
 * raffinement lit.
 */
export function unlessFieldsFailed(...fields: string[]): (payload: z.core.ParsePayload) => boolean {
  return payload =>
    !z.core.util.aborted(payload) &&
    !payload.issues.some(issue => typeof issue.path?.[0] === 'string' && fields.includes(issue.path[0]));
}
