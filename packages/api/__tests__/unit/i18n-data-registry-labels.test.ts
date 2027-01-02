import { ASSISTANT_LANGUAGES } from '../../src/i18n';
import ar from '../../src/i18n/locales/ar.json';
import en from '../../src/i18n/locales/en.json';
import es from '../../src/i18n/locales/es-assistant.json';
import hi from '../../src/i18n/locales/hi-assistant.json';
import zh from '../../src/i18n/locales/zh-assistant.json';
import { dataRegistry } from '../../src/lib/ai/data-layer/registry';

/**
 * Les libellés des vues, colonnes et codes s'affichent en en-tête et en cellule des résultats : un libellé sans
 * traduction sort en français. Les descriptions, lues par le seul modèle, ne sont pas exigées ici.
 */
const catalogs: Record<string, Record<string, string>> = { en, ar, es, hi, zh };
const labels = new Set(
  dataRegistry.entities.flatMap(entity => [
    entity.label,
    ...entity.columns.flatMap(column => [
      column.label,
      ...(column.type === 'enum' ? column.values.map(value => value.label) : [])
    ])
  ])
);

// Le français est la source ; le wolof n'a pas encore de traductions (repli français).
it.each(ASSISTANT_LANGUAGES.filter(language => language !== 'fr' && language !== 'wo'))(
  'traduit chaque libellé du registre de données en %s',
  language => {
    expect([...labels].filter(label => !catalogs[language][label]?.trim())).toEqual([]);
  }
);
