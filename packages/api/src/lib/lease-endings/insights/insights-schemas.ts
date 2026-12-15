/**
 * Schémas zod stricts du calendrier et de la remise en location anticipée
 * (spec 053, lot 8, contracts.md §8). Tout paramètre ou champ inconnu est refusé (400).
 */
import { z } from 'zod';
import { t } from '../../../i18n';
import { dayStart, zCsvEnum, zDay } from '../../../utils/list-query-schemas';

/** Les sept types d'événements du calendrier, dans l'ordre de tri retenu. */
export const CALENDAR_EVENT_TYPES = [
  'TERM',
  'NOTICE_DEADLINE',
  'RENEWAL_REQUEST_DEADLINE',
  'HEARING',
  'LEGAL_DEADLINE',
  'DEPOSIT_REFUND_DEADLINE',
  'EXIT_INSPECTION'
] as const;
export type CalendarEventType = (typeof CALENDAR_EVENT_TYPES)[number];

/** Écart maximal entre `from` et `to`, en jours entiers (contracts.md §8). */
export const MAX_CALENDAR_SPAN_DAYS = 366;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface CalendarQuery {
  from: string;
  to: string;
  types?: CalendarEventType[];
}

/** `from` et `to` obligatoires, `from` ≤ `to`, écart ≤ 366 jours ; tout autre paramètre est refusé. */
export const calendarQuerySchema = z
  .strictObject({
    from: zDay,
    to: zDay,
    types: zCsvEnum(CALENDAR_EVENT_TYPES)
  })
  .superRefine((q, ctx) => {
    if (!q.from) {
      ctx.addIssue({ code: 'custom', path: ['from'], message: t('La date de début est obligatoire.') });
    }
    if (!q.to) {
      ctx.addIssue({ code: 'custom', path: ['to'], message: t('La date de fin est obligatoire.') });
    }
    if (!q.from || !q.to) return;
    if (q.from > q.to) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: t('La date de fin doit être postérieure ou égale à la date de début.')
      });
      return;
    }
    const span = Math.round((dayStart(q.to).getTime() - dayStart(q.from).getTime()) / DAY_MS);
    if (span > MAX_CALENDAR_SPAN_DAYS) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: t('La période du calendrier ne peut pas dépasser {{days}} jours.', { days: MAX_CALENDAR_SPAN_DAYS })
      });
    }
  })
  .transform((q): CalendarQuery => ({
    from: q.from as string,
    to: q.to as string,
    ...(q.types ? { types: q.types } : {})
  }));

/** `GET indicators` n'accepte aucun paramètre. */
export const indicatorsQuerySchema = z.strictObject({});

const bodyDay = z.string().refine(
  v => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    const d = new Date(`${v}T00:00:00.000Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  },
  { message: 'Date invalide (format attendu : aaaa-mm-jj).' }
);

export const earlyRelistingBodySchema = z.strictObject({ availableFrom: bodyDay });
export type EarlyRelistingBody = z.output<typeof earlyRelistingBodySchema>;
