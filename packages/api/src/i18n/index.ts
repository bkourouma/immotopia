import { AsyncLocalStorage } from 'node:async_hooks';
import en from './locales/en.json';
import ar from './locales/ar.json';
import es from './locales/es.json';
import esAssistant from './locales/es-assistant.json';
import hi from './locales/hi-assistant.json';
import wo from './locales/wo.json';
import zh from './locales/zh.json';
import zhAssistant from './locales/zh-assistant.json';

/**
 * i18n du serveur — messages d'erreur, e-mails et documents generes.
 *
 * Meme principe que cote web (`apps/web/src/i18n`) : **le francais est la
 * langue source**, et la cle de traduction *est* le texte francais. Un message
 * sans traduction sort donc en francais, jamais vide et jamais en `error.key`.
 */

export const LANGUAGES = ['fr', 'en', 'ar', 'es', 'zh', 'wo'] as const;
export type Language = (typeof LANGUAGES)[number];
export const ASSISTANT_LANGUAGES = [...LANGUAGES, 'hi'] as const;
export type AssistantLanguage = (typeof ASSISTANT_LANGUAGES)[number];

export const DEFAULT_LANGUAGE: Language = 'fr';

/**
 * Catalogue principal complete par un catalogue de repli : une cle absente ou
 * vide dans le principal prend la valeur du repli (sinon le francais).
 */
export function mergeCatalogs(
  primary: Record<string, string>,
  fallback: Record<string, string>
): Record<string, string> {
  const merged = { ...fallback };
  for (const [key, value] of Object.entries(primary)) {
    if (value) merged[key] = value;
  }
  return merged;
}

/** Le francais n'a pas de catalogue : sa cle est deja son texte. */
const CATALOGS: Record<Exclude<AssistantLanguage, 'fr'>, Record<string, string>> = {
  en,
  ar,
  es: mergeCatalogs(es, esAssistant),
  zh: mergeCatalogs(zh, zhAssistant),
  wo,
  hi
};

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && (LANGUAGES as readonly string[]).includes(value);
}

export function isAssistantLanguage(value: unknown): value is AssistantLanguage {
  return typeof value === 'string' && (ASSISTANT_LANGUAGES as readonly string[]).includes(value);
}

export function assistantLanguageFor(
  account?: {
    preferredAssistantLanguage?: string | null;
    preferredLanguage?: string | null;
  } | null
): AssistantLanguage {
  if (isAssistantLanguage(account?.preferredAssistantLanguage)) return account.preferredAssistantLanguage;
  return isLanguage(account?.preferredLanguage) ? account.preferredLanguage : DEFAULT_LANGUAGE;
}

/**
 * Langue de la requete en cours.
 *
 * Passe par `AsyncLocalStorage` plutot que par un parametre : les erreurs
 * typees sont levees a 87 endroits, au fond de services qui ne connaissent pas
 * la requete HTTP. Leur faire porter une langue aurait voulu dire modifier
 * chaque signature de service jusqu'a la racine — pour un besoin qui ne
 * concerne que la mise en forme finale du message.
 */
const requestLanguage = new AsyncLocalStorage<{ language: Language; assistantLanguage?: AssistantLanguage }>();

export function runWithLanguage<T>(language: Language, callback: () => T): T {
  return requestLanguage.run({ language }, callback);
}

export function runWithAssistantLanguage<T>(language: AssistantLanguage, callback: () => T): T {
  return requestLanguage.run(
    {
      language: isLanguage(language) ? language : currentLanguage(),
      assistantLanguage: language
    },
    callback
  );
}

export function currentAssistantLanguage(): AssistantLanguage {
  return requestLanguage.getStore()?.assistantLanguage ?? currentLanguage();
}

/**
 * Documents officiels (PV d'AG, convocation, avis d'appel, quittance) :
 * toujours en francais, quelle que soit la langue de l'interface. Les textes
 * dynamiques `t()` produits dans le callback (et dans les promesses qu'il
 * lance) restent en francais.
 */
export function runInFrench<T>(callback: () => T): T {
  return runWithLanguage(DEFAULT_LANGUAGE, callback);
}

/** Langue de la requete en cours, ou francais hors requete (jobs, scripts). */
export function currentLanguage(): Language {
  return requestLanguage.getStore()?.language ?? DEFAULT_LANGUAGE;
}

/**
 * Negocie une langue a partir d'un en-tete `Accept-Language`.
 *
 * Volontairement simple : on lit les etiquettes dans l'ordre, on ne garde que
 * la sous-etiquette primaire (`fr-CA` -> `fr`), et on renvoie la premiere que
 * nous supportons. Les facteurs de qualite (`;q=0.8`) sont ignores — les
 * navigateurs listent deja leurs preferences dans l'ordre.
 */
function negotiate<T extends string>(acceptLanguage: string | undefined, supported: readonly T[]): T | null {
  if (!acceptLanguage) return null;

  for (const part of acceptLanguage.split(',')) {
    const tag = part.split(';')[0]?.trim().toLowerCase();
    const base = tag?.split('-')[0];
    const supportedLanguage = supported.find(language => language === base);
    if (supportedLanguage) return supportedLanguage;
  }

  return null;
}

export function negotiateLanguage(acceptLanguage: string | undefined): Language | null {
  return negotiate(acceptLanguage, LANGUAGES);
}

export function negotiateAssistantLanguage(acceptLanguage: string | undefined): AssistantLanguage | null {
  return negotiate(acceptLanguage, ASSISTANT_LANGUAGES);
}

/** Remplace les `{{nom}}` par leur valeur. Une valeur absente laisse le motif. */
function interpolate(text: string, values?: Record<string, string | number>): string {
  if (!values) return text;
  return text.replace(/\{\{(\w+)\}\}/g, (match, key: string) => (key in values ? String(values[key]) : match));
}

/**
 * Traduit un texte francais.
 *
 * @param text     Texte francais, qui sert aussi de cle.
 * @param values   Valeurs interpolees, referencees `{{nom}}` dans le texte.
 * @param language Langue visee. Par defaut, celle de la requete en cours.
 */
export function t(
  text: string,
  values?: Record<string, string | number>,
  language: AssistantLanguage = currentAssistantLanguage()
): string {
  // `language !== 'fr'` ne suffit pas a TypeScript pour indexer CATALOGS : il
  // faut lui dire que ce qui reste est bien une de ses cles.
  if (language === 'fr') return interpolate(text, values);

  const translated = CATALOGS[language]?.[text];
  // Une entree vide vaut « pas encore traduit » et retombe sur le francais.
  return interpolate(translated || text, values);
}
