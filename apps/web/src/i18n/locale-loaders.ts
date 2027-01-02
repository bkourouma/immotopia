import type { Locale as AntdLocale } from 'antd/es/locale';
import type { Language } from './config';

/**
 * Locales Ant Design (~12 Ko chacune) et dayjs des langues autres que le
 * français. Module lui-même importé à la demande par `LanguageProvider`, comme
 * `catalog-loaders.ts` : la table ne pèse pas sur le chunk d'entrée (§8.1).
 */
const loaders: Record<
  Exclude<Language, 'fr'>,
  { antd: () => Promise<{ default: AntdLocale }>; dayjs: () => Promise<unknown> }
> = {
  en: { antd: () => import('antd/locale/en_US'), dayjs: () => import('dayjs/locale/en') },
  ar: { antd: () => import('antd/locale/ar_EG'), dayjs: () => import('dayjs/locale/ar') },
  es: { antd: () => import('antd/locale/es_ES'), dayjs: () => import('dayjs/locale/es') },
  zh: { antd: () => import('antd/locale/zh_CN'), dayjs: () => import('dayjs/locale/zh-cn') },
  wo: { antd: () => import('./antd-wo'), dayjs: () => import('./dayjs-wo') }
};

/** Charge les deux locales d'une langue et rend celle d'Ant Design. */
export async function loadUiLocales(language: Exclude<Language, 'fr'>): Promise<AntdLocale> {
  const [antd] = await Promise.all([loaders[language].antd(), loaders[language].dayjs()]);
  return antd.default;
}
