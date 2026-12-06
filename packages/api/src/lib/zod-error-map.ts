import { z } from 'zod';
import { t } from '../i18n';
import { isWrongEnumType } from './zod-compat';

/**
 * Messages Zod par défaut, en français.
 *
 * Un schéma qui pose un message personnalisé (`z.string().min(1, 'Le motif
 * est obligatoire.')`) n'a pas besoin de cette carte : son texte gagne
 * toujours. Elle ne joue que quand Zod retombe sur SON propre message —
 * notamment `invalid_type` quand un champ obligatoire est absent du corps
 * (et non simplement vide), cas que le message personnalisé d'un `.min()`
 * ne couvre pas puisqu'il ne s'applique qu'une fois le type de base validé.
 *
 * Sans cette carte, ce message par défaut sort en anglais (« Required »,
 * « Expected string, received number »...), quelle que soit la langue de la
 * requête : `t()` ne traduit que des clés qui existent en français, et un
 * texte anglais codé en dur dans Zod n'en est pas une. C'est exactement ce
 * qui s'est produit le 20 septembre 2026 sur l'annulation d'un bon de
 * commande sans `reason` (voir `apps/web/src/utils/api-client.ts`,
 * `detaillerErreurDeValidation`).
 *
 * Posée une fois globalement (`z.config({ customError })`, appelé par effet de bord à
 * l'import de ce module) plutôt que schéma par schéma : les ~90 schémas Zod
 * du module financier, entre autres, n'ont pas à être touchés un par un pour
 * en bénéficier.
 *
 * Chaque message passe par `t()` ICI MÊME, avec des motifs `{{valeur}}`
 * plutôt que des valeurs déjà injectées dans le texte : c'est ce qui permet
 * à `npm run i18n:extract` (qui ne reconnaît que `throw new XxxError(...)`,
 * les fabriques de `lib/errors` et les appels `t(...)`) de recenser ces
 * clés, alors qu'un gabarit JavaScript (`` `${minimum}` ``) lui serait
 * invisible et disparaîtrait du catalogue au prochain passage. Le second
 * appel à `t()` dans `error-middleware.ts` (qui traduit `errors[].message`)
 * retombe alors sur un texte déjà dans la bonne langue : `t()` est sans
 * effet sur un texte qui n'est plus une clé française.
 */
/**
 * Nom du type d'une valeur, avec le vocabulaire de zod 3 (`ZodParsedType`) :
 * zod 4 n'expose plus `received` sur `invalid_type`, on le recalcule.
 */
function parsedType(input: unknown): string {
  switch (typeof input) {
    case 'undefined':
      return 'undefined';
    case 'number':
      return Number.isNaN(input) ? 'nan' : 'number';
    case 'string':
    case 'boolean':
    case 'bigint':
    case 'symbol':
    case 'function':
      return typeof input;
    default:
      if (input === null) return 'null';
      if (Array.isArray(input)) return 'array';
      if (input instanceof Date) return 'date';
      if (input instanceof Map) return 'map';
      if (input instanceof Set) return 'set';
      if (input instanceof Promise) return 'promise';
      return 'object';
  }
}

/** Anomalie brute de zod 4, lue de façon lâche : les champs varient selon le code. */
type LooseIssue = Record<string, unknown> & { code?: string; input?: unknown };

const frenchZodErrorMap: z.core.$ZodErrorMap = rawIssue => {
  const issue = rawIssue as unknown as LooseIssue;
  switch (issue.code) {
    case 'invalid_type': {
      const input = issue.input;
      if (input === undefined) {
        return { message: t('Ce champ est obligatoire.') };
      }
      // Zod 3 acceptait Infinity pour z.number() (sauf `.finite()`) ; zod 4 le
      // refuse en `invalid_type`. On reprend le message de `.finite()` de zod 3.
      if (input === Infinity || input === -Infinity) {
        return { message: t('Le nombre doit être fini.') };
      }
      // Zod 3 : une date invalide levait `invalid_date`.
      if (input instanceof Date && Number.isNaN(input.getTime())) {
        return { message: t('Date invalide.') };
      }
      // Zod 4 nomme `record` ce que zod 3 appelait `object`.
      const expected =
        issue.expected === 'int' ? 'integer' : issue.expected === 'record' ? 'object' : String(issue.expected);
      const received = issue.expected === 'int' && typeof input === 'number' ? 'float' : parsedType(input);
      return {
        message: t('Type invalide : {{expected}} attendu, {{received}} reçu.', { expected, received })
      };
    }

    case 'invalid_value': {
      const values = (issue.values as unknown[] | undefined) ?? [];
      const def = (issue.inst as { _zod?: { def?: { type?: string } } } | undefined)?._zod?.def;
      if (def?.type === 'literal') {
        return {
          message: t('Valeur invalide, {{expected}} attendu.', {
            expected: values.map(value => JSON.stringify(value)).join(' | ')
          })
        };
      }
      // Zod 3 signalait `invalid_type` (et non `invalid_enum_value`) pour une
      // énumération qui reçoit `undefined` ou une valeur d'un autre type.
      if (issue.input === undefined) {
        return { message: t('Ce champ est obligatoire.') };
      }
      if (isWrongEnumType(issue.input, values)) {
        return {
          message: t('Type invalide : {{expected}} attendu, {{received}} reçu.', {
            expected: values.map(value => (typeof value === 'string' ? `'${value}'` : String(value))).join(' | '),
            received: parsedType(issue.input)
          })
        };
      }
      return {
        message: t('Valeur invalide. Attendu : {{options}}, reçu « {{received}} ».', {
          options: values.join(', '),
          received: String(issue.input)
        })
      };
    }

    case 'unrecognized_keys':
      return { message: t('Clé(s) non reconnue(s) : {{keys}}.', { keys: (issue.keys as string[]).join(', ') }) };

    case 'invalid_union': {
      if (issue.discriminator !== undefined && Array.isArray(issue.options)) {
        return {
          message: t('Valeur de discrimination invalide. Attendu : {{options}}.', {
            options: (issue.options as unknown[]).map(String).join(', ')
          })
        };
      }
      return { message: t('Entrée invalide.') };
    }

    case 'invalid_format': {
      switch (issue.format) {
        case 'includes':
          return { message: t('Doit contenir « {{valeur}} ».', { valeur: String(issue.includes) }) };
        case 'starts_with':
          return { message: t('Doit commencer par « {{valeur}} ».', { valeur: String(issue.prefix) }) };
        case 'ends_with':
          return { message: t('Doit se terminer par « {{valeur}} ».', { valeur: String(issue.suffix) }) };
        case 'email':
          return { message: t('Adresse email invalide.') };
        case 'url':
          return { message: t('URL invalide.') };
        // `guid` est le format souple (`.guid()`) qui remplace `.uuid()` pour garder
        // le comportement de zod 3 (voir la note de migration zod 4).
        case 'uuid':
        case 'guid':
        case 'cuid':
        case 'cuid2':
        case 'ulid':
          return { message: t('Identifiant invalide.') };
        case 'datetime':
          return { message: t('Date et heure invalides.') };
        case 'ipv4':
        case 'ipv6':
          return { message: t('Adresse IP invalide.') };
        case 'regex':
          return { message: t('Format invalide.') };
        default:
          return { message: t('Format invalide ({{validation}}).', { validation: String(issue.format) }) };
      }
    }

    case 'too_small': {
      const minimum = String(issue.minimum);
      const origin = issue.origin;
      if (origin === 'array') {
        if (issue.exact)
          return { message: t('Le tableau doit contenir exactement {{minimum}} élément(s).', { minimum }) };
        if (issue.inclusive)
          return { message: t('Le tableau doit contenir au moins {{minimum}} élément(s).', { minimum }) };
        return { message: t('Le tableau doit contenir plus de {{minimum}} élément(s).', { minimum }) };
      }
      if (origin === 'string') {
        if (issue.exact)
          return { message: t('Le texte doit contenir exactement {{minimum}} caractère(s).', { minimum }) };
        if (issue.inclusive)
          return { message: t('Le texte doit contenir au moins {{minimum}} caractère(s).', { minimum }) };
        return { message: t('Le texte doit contenir plus de {{minimum}} caractère(s).', { minimum }) };
      }
      if (origin === 'number' || origin === 'int' || origin === 'bigint') {
        if (issue.exact) return { message: t('Le nombre doit être exactement égal à {{minimum}}.', { minimum }) };
        if (issue.inclusive) return { message: t('Le nombre doit être supérieur ou égal à {{minimum}}.', { minimum }) };
        return { message: t('Le nombre doit être supérieur à {{minimum}}.', { minimum }) };
      }
      if (origin === 'date') {
        const date = new Date(Number(issue.minimum)).toISOString();
        if (issue.exact) return { message: t('La date doit être exactement égale au {{date}}.', { date }) };
        if (issue.inclusive) return { message: t('La date doit être postérieure ou égale au {{date}}.', { date }) };
        return { message: t('La date doit être postérieure au {{date}}.', { date }) };
      }
      return { message: t('Entrée invalide.') };
    }

    case 'too_big': {
      const maximum = String(issue.maximum);
      const origin = issue.origin;
      if (origin === 'array') {
        if (issue.exact)
          return { message: t('Le tableau doit contenir exactement {{maximum}} élément(s).', { maximum }) };
        if (issue.inclusive)
          return { message: t('Le tableau doit contenir au plus {{maximum}} élément(s).', { maximum }) };
        return { message: t('Le tableau doit contenir moins de {{maximum}} élément(s).', { maximum }) };
      }
      if (origin === 'string') {
        if (issue.exact)
          return { message: t('Le texte doit contenir exactement {{maximum}} caractère(s).', { maximum }) };
        if (issue.inclusive)
          return { message: t('Le texte doit contenir au plus {{maximum}} caractère(s).', { maximum }) };
        return { message: t('Le texte doit contenir moins de {{maximum}} caractère(s).', { maximum }) };
      }
      if (origin === 'number' || origin === 'int' || origin === 'bigint') {
        if (issue.exact) return { message: t('Le nombre doit être exactement égal à {{maximum}}.', { maximum }) };
        if (issue.inclusive) return { message: t('Le nombre doit être inférieur ou égal à {{maximum}}.', { maximum }) };
        return { message: t('Le nombre doit être inférieur à {{maximum}}.', { maximum }) };
      }
      if (origin === 'date') {
        const date = new Date(Number(issue.maximum)).toISOString();
        if (issue.exact) return { message: t('La date doit être exactement égale au {{date}}.', { date }) };
        if (issue.inclusive) return { message: t('La date doit être antérieure ou égale au {{date}}.', { date }) };
        return { message: t('La date doit être antérieure au {{date}}.', { date }) };
      }
      return { message: t('Entrée invalide.') };
    }

    case 'not_multiple_of':
      return {
        message: t('Le nombre doit être un multiple de {{multipleOf}}.', { multipleOf: String(issue.divisor) })
      };

    case 'custom':
      return {
        message: (issue.params as { message?: string } | undefined)?.message ?? t('Entrée invalide.')
      };

    // Clé de `z.record` refusée : zod 3 signalait directement l'anomalie de la
    // clé (ex. longueur) au chemin de la clé ; zod 4 l'enveloppe dans
    // `invalid_key` et garde le détail dans `issues`. On reprend le message de
    // la première anomalie de la clé, déjà finalisé par cette même carte.
    case 'invalid_key': {
      const nested = issue.issues as Array<{ message?: unknown }> | undefined;
      const inner = nested?.[0]?.message;
      return { message: typeof inner === 'string' ? inner : t('Entrée invalide.') };
    }

    // Autre code nouveau de zod 4 (élément invalide d'une map / d'un set) :
    // texte générique existant plutôt qu'une nouvelle clé française.
    case 'invalid_element':
      return { message: t('Entrée invalide.') };

    default:
      // Filet de sécurité : un code Zod inconnu de cette carte garde le message
      // par défaut de Zod plutôt que de casser la validation.
      return undefined;
  }
};

z.config({ customError: frenchZodErrorMap });

export { frenchZodErrorMap };
