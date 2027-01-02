/**
 * Langues de l'interface — source unique de vérité.
 *
 * Le **français est la langue source** : les clés de traduction *sont* le texte
 * français. `t('Ajouter un bien')` renvoie « Ajouter un bien » tant qu'aucun
 * catalogue n'est chargé, et les autres langues (anglais, arabe, espagnol,
 * chinois simplifié, wolof) se contentent d'associer ce texte à leur propre
 * formulation (`locales/en/*.json`).
 *
 * Ce choix, inhabituel, est celui qui rendait la reprise des 328 composants
 * déjà écrits automatisable : aucune clé à nommer, aucune collision à arbitrer,
 * et un diff qui reste lisible. Sa contrepartie : **retoucher un texte français
 * casse ses traductions**. Passer alors par `npm run i18n:extract -w
 * @immotopia/web`, qui signale les clés orphelines.
 */
export const LANGUAGES = {
  fr: {
    code: 'fr',
    /** Nom de la langue, écrit dans cette langue (§ jamais traduit). */
    nativeName: 'Français',
    englishName: 'French',
    dir: 'ltr',
    /** Étiquette compacte du sélecteur de l'en-tête. */
    short: 'FR',
    /** Locale BCP-47 passée à `Intl` et à `toLocaleString`. */
    locale: 'fr-FR',
    /** Nom du fichier `dayjs/locale/*` correspondant. */
    dayjs: 'fr',
    /** Nom du fichier `antd/locale/*` correspondant. */
    antd: 'fr_FR'
  },
  en: {
    code: 'en',
    nativeName: 'English',
    englishName: 'English',
    dir: 'ltr',
    short: 'EN',
    locale: 'en-US',
    dayjs: 'en',
    antd: 'en_US'
  },
  ar: {
    code: 'ar',
    nativeName: 'العربية',
    englishName: 'Arabic',
    dir: 'rtl',
    short: 'ع',
    // `ar` sans région : les chiffres restent en chiffres arabes occidentaux
    // (0-9) plutôt qu'en chiffres indo-arabes (٠-٩), que `ar-EG` imposerait.
    // Des montants en ٣٥٠٠٠٠ dans un tableau financier seraient illisibles
    // pour la moitié des utilisateurs de la région.
    locale: 'ar',
    dayjs: 'ar',
    antd: 'ar_EG'
  },
  es: {
    code: 'es',
    nativeName: 'Español',
    englishName: 'Spanish',
    dir: 'ltr',
    short: 'ES',
    locale: 'es-ES',
    dayjs: 'es',
    antd: 'es_ES'
  },
  zh: {
    code: 'zh',
    nativeName: '简体中文',
    englishName: 'Chinese (Simplified)',
    dir: 'ltr',
    short: '中',
    locale: 'zh-CN',
    dayjs: 'zh-cn',
    antd: 'zh_CN',
    /** Attribut `lang` du document quand il diffère du code (chinois simplifié). */
    htmlLang: 'zh-CN'
  },
  wo: {
    code: 'wo',
    nativeName: 'Wolof',
    englishName: 'Wolof',
    dir: 'ltr',
    short: 'WO',
    // `Intl` ne connaît pas le wolof de façon fiable dans les navigateurs :
    // nombres et dates au format du français du Sénégal.
    locale: 'fr-SN',
    // Ni dayjs ni Ant Design n'ont de locale wolof : modules locaux basés sur
    // le français (`dayjs-wo.ts`, `antd-wo.ts`).
    dayjs: 'wo',
    antd: 'wo'
  }
} as const;

export type Language = keyof typeof LANGUAGES;

export const LANGUAGE_CODES = Object.keys(LANGUAGES) as Language[];

export const DEFAULT_LANGUAGE: Language = 'fr';

/** Clé `localStorage` du choix de langue, partagée avec `api-client`. */
export const LANGUAGE_STORAGE_KEY = 'immotopia.language';

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && (LANGUAGE_CODES as string[]).includes(value);
}

/** Valeur de l'attribut `lang` à poser sur un élément écrit dans cette langue. */
export function htmlLang(language: Language): string {
  const meta = LANGUAGES[language];
  return 'htmlLang' in meta ? meta.htmlLang : language;
}

export function isRtl(language: Language): boolean {
  return LANGUAGES[language].dir === 'rtl';
}

/**
 * Langue à afficher au premier rendu, avant même que `<AuthProvider>` ait
 * répondu : langue déjà mémorisée dans `localStorage` (choix explicite, ou
 * préférence du compte reprise à une connexion précédente), puis préférence
 * du navigateur, puis français. Ce dernier repli n'est PAS mémorisé par
 * l'appelant (`LanguageProvider`, `persist: false`) : deviner depuis
 * `navigator.languages` n'est pas un choix de la personne, et l'écrire dans
 * `localStorage` le ferait passer pour tel aux yeux de
 * `LanguagePreferenceSync`, qui l'enverrait alors au compte connecté. La
 * préférence stockée en base s'applique à la connexion (`LanguagePreferenceSync`,
 * une fois par compte), et prime sur tout ce que cette fonction a retourné.
 */
export function detectInitialLanguage(): Language {
  if (typeof window === 'undefined') return DEFAULT_LANGUAGE;

  try {
    const stored = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (isLanguage(stored)) return stored;
  } catch {
    // Navigation privée ou stockage refusé : on continue sans mémoire.
  }

  const navigatorLanguages = window.navigator.languages ?? [window.navigator.language];
  for (const tag of navigatorLanguages) {
    const base = tag?.split('-')[0]?.toLowerCase();
    if (isLanguage(base)) return base;
  }

  return DEFAULT_LANGUAGE;
}
