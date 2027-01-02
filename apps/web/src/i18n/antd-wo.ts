import frFR from 'antd/locale/fr_FR';

/**
 * Ant Design n'a pas de locale wolof : ses textes internes (pagination,
 * sélecteurs de date…) restent en français. Aucune traduction n'est inventée.
 */
const woAntd = { ...frFR, locale: 'wo' };

export default woAntd;
