import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import { DEFAULT_LANGUAGE, LANGUAGE_CODES, type Language } from './config';

const NAMESPACE = 'app';

const loadedLanguages = new Set<Language>([DEFAULT_LANGUAGE]);

/**
 * Charge et enregistre les catalogues d'une langue. Idempotent : rappelé pour
 * une langue déjà chargée, il rend la main immédiatement.
 *
 * Les chargeurs des catalogues (`import.meta.glob`, une entrée par fichier et
 * par langue) sont dans `catalog-loaders.ts`, importé ici à la demande : hors
 * du chunk d'entrée, que le français n'a jamais à quitter (voir ce module). Si
 * ce module lui-même ne se charge pas, la langue retombe sur le français, comme
 * pour un catalogue illisible.
 */
export async function loadLanguage(language: Language): Promise<void> {
  if (loadedLanguages.has(language)) return;

  let resources: Record<string, string> = {};
  try {
    const { loadCatalogs } = await import('./catalog-loaders');
    resources = await loadCatalogs(language);
  } catch (error) {
    console.error('[i18n] chargeurs de catalogues illisibles', error);
  }

  i18next.addResourceBundle(language, NAMESPACE, resources, true, true);
  loadedLanguages.add(language);
}

/**
 * Bascule la langue de l'instance i18next, catalogue chargé d'abord. L'affichage
 * ne change donc jamais en deux temps (textes anglais puis textes arabes).
 */
export async function changeLanguage(language: Language): Promise<void> {
  await loadLanguage(language);
  await i18next.changeLanguage(language);
}

void i18next.use(initReactI18next).init({
  lng: DEFAULT_LANGUAGE,
  supportedLngs: LANGUAGE_CODES,
  ns: [NAMESPACE],
  defaultNS: NAMESPACE,
  resources: {},
  // Aucun repli d'une langue sur l'autre : le repli est le texte français
  // lui-même, que `t()` passe en `defaultValue` (voir `i18n/t.ts`).
  //
  // Et surtout **pas** de `parseMissingKeyHandler` ici. Il intercepte les clés
  // absentes avant `defaultValue` et renvoie la clé brute, sans interpolation :
  // comme le français n'a pas de catalogue, *toutes* ses clés sont absentes, et
  // l'écran affichait « Réf. HTTP-404 · {{pathname}} ».
  fallbackLng: false,
  // Une entrée encore vide dans un catalogue vaut « pas encore traduit », et
  // doit retomber sur le français. Sans cette option, i18next renvoie la chaîne
  // vide telle quelle : l'interface s'affichait avec des boutons sans libellé.
  returnEmptyString: false,
  // Les deux séparateurs sont désactivés : le texte français contient des « : »
  // et des « . » que i18next prendrait sinon pour une notation `ns:a.b`.
  keySeparator: false,
  nsSeparator: false,
  interpolation: {
    // React échappe déjà tout ce qu'il rend ; ré-échapper produisait des
    // « &#39; » visibles dans les apostrophes françaises.
    escapeValue: false
  },
  react: {
    // Les catalogues sont chargés avant le basculement (`changeLanguage`) :
    // aucune suspension à orchestrer, et les écrans déjà montés n'ont pas à
    // retomber sur leur `<Suspense>`.
    useSuspense: false
  }
});

// L'instance démarre en français, et **rien ici** ne la fait basculer.
//
// Appliquer la langue détectée dès le chargement du module semblait plus
// direct, mais cela créait deux propriétaires de la même décision : ce module
// et `<LanguageProvider>`, qui charge en plus la locale AntD et celle de dayjs.
// Les deux couraient l'un contre l'autre, et l'écran pouvait s'afficher avec
// des textes d'une langue et des dates d'une autre. Le provider décide seul.

export { i18next };
export default i18next;
