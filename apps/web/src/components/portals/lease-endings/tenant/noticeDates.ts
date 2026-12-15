/**
 * Calculs de dates du préavis locataire (aperçu côté page, spec 053 §10.1).
 * Tout est en jours calendaires AAAA-MM-JJ, sans fuseau : le serveur reste l'autorité.
 */

export const NOTICE_MAX_FILE_BYTES = 5 * 1024 * 1024;
export const NOTICE_REASON_MAX = 2000;

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** Jour local de `date` au format AAAA-MM-JJ. */
export function toIsoDay(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function isValidIsoDay(value: string): boolean {
  const match = ISO_DAY.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const probe = new Date(Date.UTC(year, month - 1, day));
  return probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day;
}

/** Ajoute des mois calendaires ; le jour est ramené au dernier jour du mois d'arrivée si besoin. */
export function addMonthsIso(day: string, months: number): string {
  const match = ISO_DAY.exec(day);
  if (!match) return day;
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1 + months;
  const wantedDay = Number(match[3]);
  const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const result = new Date(Date.UTC(year, monthIndex, Math.min(wantedDay, lastDay)));
  return `${result.getUTCFullYear()}-${pad(result.getUTCMonth() + 1)}-${pad(result.getUTCDate())}`;
}

export function addDaysIso(day: string, days: number): string {
  const match = ISO_DAY.exec(day);
  if (!match) return day;
  const result = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days));
  return `${result.getUTCFullYear()}-${pad(result.getUTCMonth() + 1)}-${pad(result.getUTCDate())}`;
}

export interface EffectiveDatePreview {
  /** Fin du préavis légal : aujourd'hui + durée du préavis. */
  noticeEndDate: string;
  /** max(date souhaitée, fin du préavis). */
  effectiveDate: string;
  /** La date souhaitée est antérieure à la fin du préavis légal. */
  isEarlierThanNotice: boolean;
}

export function previewEffectiveDate(requested: string, today: string, noticeMonths: number): EffectiveDatePreview {
  const noticeEndDate = addMonthsIso(today, noticeMonths);
  const isEarlierThanNotice = requested < noticeEndDate;
  return { noticeEndDate, effectiveDate: isEarlierThanNotice ? noticeEndDate : requested, isEarlierThanNotice };
}

export const ALLOWED_NOTICE_FILE_TYPES: Record<string, string[]> = {
  'application/pdf': ['pdf'],
  'application/msword': ['doc'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['docx'],
  'image/jpeg': ['jpg', 'jpeg'],
  'image/png': ['png'],
  'image/tiff': ['tif', 'tiff']
};

export const NOTICE_FILE_ACCEPT = '.pdf,.doc,.docx,.jpg,.jpeg,.png,.tif,.tiff';

export type NoticeFileProblem = 'TOO_LARGE' | 'BAD_TYPE' | 'EMPTY' | null;

export function checkNoticeFile(file: { name: string; size: number; type: string }): NoticeFileProblem {
  if (file.size <= 0) return 'EMPTY';
  if (file.size > NOTICE_MAX_FILE_BYTES) return 'TOO_LARGE';
  const extension = file.name.includes('.') ? (file.name.split('.').pop() ?? '').toLowerCase() : '';
  const allowedExtensions = Object.values(ALLOWED_NOTICE_FILE_TYPES).flat();
  if (!allowedExtensions.includes(extension)) return 'BAD_TYPE';
  // Le type MIME, quand le navigateur le donne, doit être cohérent.
  if (file.type && !(file.type in ALLOWED_NOTICE_FILE_TYPES)) return 'BAD_TYPE';
  return null;
}
