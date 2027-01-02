import dayjs from 'dayjs';
import frLocale from 'dayjs/locale/fr';

/**
 * Locale dayjs « wo » : dayjs n'en fournit pas. Les noms de jours et de mois
 * restent ceux du français. Enregistrée sans devenir la locale active :
 * c'est `LanguageProvider` qui bascule.
 */
dayjs.locale({ ...frLocale, name: 'wo' }, undefined, true);
