import { BadRequestError } from '../../src/middleware/error-middleware';
import {
  ICS_MAX_BYTES,
  ICS_MAX_EVENTS,
  buildIcs,
  escapeIcsText,
  foldIcsLine,
  type IcsEvent
} from '../../src/lib/lease-endings/insights/ics';

const NOW = new Date('2026-12-15T08:09:10.123Z');
const build = (events: IcsEvent[], extra: Record<string, unknown> = {}) =>
  buildIcs(events, { now: NOW, calendarName: 'Fins de bail', ...extra });
const unfold = (text: string) => text.replace(/\r\n /g, '');
const event = (day: string, extra: Partial<IcsEvent> = {}): IcsEvent => ({
  uid: `uid-${day}`,
  day,
  summary: 'Échéance du bail B-1',
  ...extra
});
const dtEnd = (ics: string) => /DTEND;VALUE=DATE:(\d{8})/.exec(ics)?.[1];

describe('ics — échappement', () => {
  it('échappe antislash, point-virgule, virgule et retours à la ligne', () => {
    expect(escapeIcsText(String.raw`a\b;c,d`)).toBe(String.raw`a\\b\;c\,d`);
  });

  it('place un VRAI antislash devant le point-virgule', () => {
    const out = escapeIcsText('a;b');
    expect(out).toBe('a\\;b');
    expect(out).toHaveLength(4);
    expect(out.charCodeAt(1)).toBe(92);
    expect(out.charCodeAt(2)).toBe(59);
  });

  it('double un antislash d’origine avant les autres échappements', () => {
    // « \; » en entrée : antislash puis point-virgule -> deux antislash, puis antislash + point-virgule.
    expect(escapeIcsText(String.raw`\;`)).toBe(String.raw`\\\;`);
    expect(escapeIcsText(String.raw`\,`)).toBe(String.raw`\\\,`);
    expect(escapeIcsText(String.raw`\n`)).toBe(String.raw`\\n`);
  });

  it('remplace les retours à la ligne par la séquence \\n littérale', () => {
    expect(escapeIcsText('l1\r\nl2\rl3\nl4')).toBe('l1\\nl2\\nl3\\nl4');
  });
});

describe('ics — pliage', () => {
  it('ne touche pas une ligne courte', () => {
    expect(foldIcsLine('SUMMARY:court')).toBe('SUMMARY:court');
  });

  it('plie à 75 octets au plus, sans couper un caractère multi-octets', () => {
    const text = `SUMMARY:${'é'.repeat(40)}😀${'a'.repeat(30)}😀😀${'ü'.repeat(50)}`;
    const folded = foldIcsLine(text);
    for (const line of folded.split('\r\n')) expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
    expect(unfold(folded)).toBe(text);
    expect(folded).not.toContain('\uFFFD');
  });

  it('place un émoji exactement au point de pliage sans le couper', () => {
    for (let pad = 60; pad < 80; pad += 1) {
      const text = `${'a'.repeat(pad)}😀fin`;
      const folded = foldIcsLine(text);
      for (const line of folded.split('\r\n')) expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
      expect(unfold(folded)).toBe(text);
    }
  });

  it('plie un texte très long', () => {
    const text = `DESCRIPTION:${'mot, '.repeat(2000)}`;
    const folded = foldIcsLine(text);
    for (const line of folded.split('\r\n')) expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
    expect(unfold(folded)).toBe(text);
  });
});

describe('ics — buildIcs', () => {
  it('utilise CRLF partout, aucun LF nu, et se termine par CRLF', () => {
    const ics = build([event('2026-12-31', { description: 'ligne 1\nligne 2' })]);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
  });

  it('produit les en-têtes et le VEVENT attendus', () => {
    const ics = build([event('2026-12-20', { description: 'Bien P-9' })]);
    const lines = ics.split('\r\n');
    expect(lines.slice(0, 6)).toEqual([
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//ImmoTopia//Fins de bail//FR',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'X-WR-CALNAME:Fins de bail'
    ]);
    expect(lines).toEqual(
      expect.arrayContaining([
        'BEGIN:VEVENT',
        'UID:uid-2026-12-20',
        'DTSTAMP:20261215T080910Z',
        'DTSTART;VALUE=DATE:20261220',
        'DTEND;VALUE=DATE:20261221',
        'SUMMARY:Échéance du bail B-1',
        'DESCRIPTION:Bien P-9',
        'TRANSP:TRANSPARENT',
        'END:VEVENT'
      ])
    );
  });

  it('échappe le nom du calendrier, le résumé et la description', () => {
    const ics = build([event('2026-12-20', { summary: 'a,b;c\\d', description: 'x\ny' })], {
      calendarName: 'Mon; agenda, perso'
    });
    expect(ics).toContain(String.raw`X-WR-CALNAME:Mon\; agenda\, perso` + '\r\n');
    expect(ics).toContain(String.raw`SUMMARY:a\,b\;c\\d` + '\r\n');
    expect(ics).toContain('DESCRIPTION:x\\ny\r\n');
  });

  it('omet DESCRIPTION quand elle est absente', () => {
    expect(build([event('2026-12-20')])).not.toContain('DESCRIPTION');
  });

  it("DTEND est le jour suivant (fin exclusive), fins de mois et d'année comprises", () => {
    expect(dtEnd(build([event('2026-12-31')]))).toBe('20270101');
    expect(dtEnd(build([event('2026-02-28')]))).toBe('20260301');
    expect(dtEnd(build([event('2028-02-28')]))).toBe('20280229');
    expect(dtEnd(build([event('2028-02-29')]))).toBe('20280301');
    expect(dtEnd(build([event('2026-04-30')]))).toBe('20260501');
  });

  it('DTSTAMP est stable avec now fourni', () => {
    expect(build([event('2026-12-20')])).toBe(build([event('2026-12-20')]));
  });

  it("reprend les UID tels quels et conserve l'ordre reçu", () => {
    const ics = build([event('2026-12-25', { uid: 'z-last@x' }), event('2026-01-01', { uid: 'a-first@x' })]);
    expect(ics.indexOf('UID:z-last@x')).toBeLessThan(ics.indexOf('UID:a-first@x'));
  });

  it.each(['2026-02-30', '2026-13-01', '2026-1-01', '20261201', '', '2026-12-01T00:00:00Z'])(
    'refuse le jour invalide %p',
    day => {
      expect(() => build([event(day, { uid: 'u' })])).toThrow(BadRequestError);
    }
  );

  it("refuse trop d'événements", () => {
    const events = Array.from({ length: 3 }, (_, i) => event('2026-12-20', { uid: `u${i}` }));
    expect(() => build(events, { maxEvents: 2 })).toThrow(BadRequestError);
    expect(() => build(events, { maxEvents: 2 })).toThrow("Trop d'événements pour l'export");
    expect(ICS_MAX_EVENTS).toBe(2000);
    const many = Array.from({ length: ICS_MAX_EVENTS + 1 }, (_, i) => event('2026-12-20', { uid: `u${i}` }));
    expect(() => build(many)).toThrow(BadRequestError);
  });

  it('refuse un fichier trop gros', () => {
    expect(ICS_MAX_BYTES).toBe(512 * 1024);
    const events = [event('2026-12-20', { description: 'x'.repeat(2000) })];
    expect(() => build(events, { maxBytes: 500 })).toThrow("Trop d'événements pour l'export");
    expect(() => build(events)).not.toThrow();
  });

  it('refuse deux UID identiques', () => {
    expect(() => build([event('2026-12-20', { uid: 'dup' }), event('2026-12-21', { uid: 'dup' })])).toThrow(
      BadRequestError
    );
  });

  it('produit un calendrier valide sans VEVENT quand il est vide', () => {
    const ics = build([]);
    expect(ics).not.toContain('VEVENT');
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });

  it("ne laisse fuir aucune donnée absente de l'entrée et redonne le texte après dépliage", () => {
    const summary = `Échéance ${'très longue, '.repeat(20)}😀`;
    const ics = build([event('2026-12-20', { summary })]);
    for (const line of ics.split('\r\n')) expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
    const unfolded = unfold(ics);
    expect(unfolded).toContain(`SUMMARY:${escapeIcsText(summary)}\r\n`);
    const names = unfolded
      .split('\r\n')
      .filter(Boolean)
      .map(line => line.split(/[:;]/)[0]);
    expect(new Set(names)).toEqual(
      new Set([
        'BEGIN',
        'VERSION',
        'PRODID',
        'CALSCALE',
        'METHOD',
        'X-WR-CALNAME',
        'UID',
        'DTSTAMP',
        'DTSTART',
        'DTEND',
        'SUMMARY',
        'TRANSP',
        'END'
      ])
    );
  });
});
