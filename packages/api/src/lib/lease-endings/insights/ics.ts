/**
 * Construction d'un fichier iCalendar (RFC 5545) pour le calendrier des fins de
 * bail — spec 053, lot 8. Module PUR : aucun accès base, aucune donnée ajoutée
 * à celles reçues (l'appelant décide de ce qui figure dans l'export).
 */
import { BadRequestError } from '../../../middleware/error-middleware';

export interface IcsEvent {
  uid: string;
  /** Jour de l'événement, AAAA-MM-JJ (journée entière). */
  day: string;
  summary: string;
  description?: string;
}

export interface BuildIcsOptions {
  now?: Date;
  calendarName: string;
  maxEvents?: number;
  maxBytes?: number;
}

export const ICS_MAX_EVENTS = 2000;
export const ICS_MAX_BYTES = 512 * 1024;

const CRLF = '\r\n';
const MAX_LINE_OCTETS = 75;
const TOO_MANY_MESSAGE = "Trop d'événements pour l'export : réduisez la période ou les types.";

/** RFC 5545 §3.3.11 : antislash d'abord, puis `;` `,` et les retours à la ligne. */
export function escapeIcsText(value: string): string {
  return (
    value
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0009\u000B\u000C\u000E-\u001F\u007F]/g, '')
      .replace(/\\/g, '\\\\')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,')
      .replace(/\r\n|\r|\n/g, '\\n')
  );
}

/**
 * Pliage à 75 octets UTF-8 (RFC 5545 §3.1), jamais au milieu d'un caractère :
 * la continuation est CRLF + une espace, et cette espace compte dans les 75.
 */
export function foldIcsLine(line: string): string {
  if (Buffer.byteLength(line, 'utf8') <= MAX_LINE_OCTETS) return line;
  const parts: string[] = [];
  let current = '';
  let currentBytes = 0;
  let limit = MAX_LINE_OCTETS;
  for (const char of line) {
    const size = Buffer.byteLength(char, 'utf8');
    if (currentBytes + size > limit) {
      parts.push(current);
      current = '';
      currentBytes = 0;
      limit = MAX_LINE_OCTETS - 1;
    }
    current += char;
    currentBytes += size;
  }
  if (current) parts.push(current);
  return parts.join(`${CRLF} `);
}

function parseDay(day: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) throw new BadRequestError(`Jour invalide pour l'export : ${day}.`);
  const [year, month, date] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const parsed = new Date(Date.UTC(year, month - 1, date));
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== date) {
    throw new BadRequestError(`Jour invalide pour l'export : ${day}.`);
  }
  return parsed;
}

const compactDay = (date: Date): string => date.toISOString().slice(0, 10).replace(/-/g, '');

function formatStamp(now: Date): string {
  return `${now
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z')
    .replace(/[-:]/g, '')}`;
}

export function buildIcs(events: IcsEvent[], options: BuildIcsOptions): string {
  const maxEvents = options.maxEvents ?? ICS_MAX_EVENTS;
  const maxBytes = options.maxBytes ?? ICS_MAX_BYTES;
  if (events.length > maxEvents) throw new BadRequestError(TOO_MANY_MESSAGE);

  const stamp = formatStamp(options.now ?? new Date());
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//ImmoTopia//Fins de bail//FR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(options.calendarName)}`
  ];

  const seen = new Set<string>();
  for (const event of events) {
    if (seen.has(event.uid)) throw new BadRequestError(`Identifiant d'événement en double : ${event.uid}.`);
    seen.add(event.uid);
    const start = parseDay(event.day);
    const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
    lines.push(
      'BEGIN:VEVENT',
      `UID:${escapeIcsText(event.uid)}`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compactDay(start)}`,
      `DTEND;VALUE=DATE:${compactDay(end)}`,
      `SUMMARY:${escapeIcsText(event.summary)}`
    );
    if (event.description) lines.push(`DESCRIPTION:${escapeIcsText(event.description)}`);
    lines.push('TRANSP:TRANSPARENT', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');

  const output = lines.map(foldIcsLine).join(CRLF) + CRLF;
  if (Buffer.byteLength(output, 'utf8') > maxBytes) throw new BadRequestError(TOO_MANY_MESSAGE);
  return output;
}
