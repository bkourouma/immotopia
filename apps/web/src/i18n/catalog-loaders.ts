import type { Language } from './config';

/**
 * Chargeurs des catalogues de traduction, chargés à la demande par
 * `loadLanguage` (`i18n/index.ts`).
 *
 * Catalogues découpés par module (`locales/en/finance.json`, …) pour rester
 * relisibles, et agrégés en un espace de noms unique côté i18next : le codemod
 * émet `t('texte')` sans avoir à deviner à quel module appartient une chaîne
 * partagée entre deux écrans.
 *
 * `import.meta.glob` produit un import dynamique par fichier, et donc une
 * table d'une entrée par fichier et par langue (chemin et nom haché du chunk).
 * Cette table vit ici, dans un module à part, et non dans `i18n/index.ts` : elle
 * pesait près d'un kilo-octet compressé dans le chunk d'entrée (budget §8.1)
 * alors que le français, langue par défaut, n'en a jamais besoin (il n'a pas de
 * catalogue — la clé *est* le texte). L'anglais comme l'arabe ne sont
 * téléchargés qu'une fois choisis, fichier par fichier, comme avant.
 */
const catalogLoaders = import.meta.glob<Record<string, string>>('./locales/*/*.json', {
  import: 'default'
});

/**
 * Lit et fusionne tous les catalogues d'une langue. Ne rejette jamais : un
 * catalogue illisible compte pour vide.
 */
export async function loadCatalogs(language: Language): Promise<Record<string, string>> {
  const prefix = `./locales/${language}/`;
  const entries = Object.entries(catalogLoaders).filter(([path]) => path.startsWith(prefix));

  const catalogs = await Promise.all(
    entries.map(async ([path, load]) => {
      try {
        return await load();
      } catch (error) {
        // Un catalogue manquant dégrade l'écran vers le français : c'est
        // nettement préférable à un écran blanc.
        console.error(`[i18n] catalogue illisible : ${path}`, error);
        return {} as Record<string, string>;
      }
    })
  );

  return Object.assign({}, ...catalogs);
}
