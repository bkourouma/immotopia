import { currentAssistantLanguage } from '../../i18n';
import type { ArtifactCell } from './contracts';

/** Colonne issue d'une troncature : la valeur reste la date du premier jour, seul l'affichage change. */
export type CalendarPeriod = 'month' | 'year';

/** « janvier 2024 » ou « 2024 » pour `2024-01-01` ; toute autre valeur est rendue telle quelle. */
export function calendarLabel<T extends ArtifactCell>(value: T, period: CalendarPeriod | undefined): T | string {
  if (!period || typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(value)) return value;
  return new Intl.DateTimeFormat(currentAssistantLanguage(), {
    year: 'numeric',
    ...(period === 'month' ? { month: 'long' as const } : {}),
    timeZone: 'UTC'
  }).format(new Date(`${value.slice(0, 10)}T00:00:00Z`));
}
