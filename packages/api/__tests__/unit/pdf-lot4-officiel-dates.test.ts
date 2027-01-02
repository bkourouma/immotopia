/** Mois et nombres des exports de l'assistant : jamais la locale « wo » de Node. */
import { runWithAssistantLanguage, runWithLanguage, type Language } from '../../src/i18n';
import { chartScene } from '../../src/lib/ai/artifact-chart-scene';
import { calendarLabel } from '../../src/lib/ai/calendar-label';

const month = (locale: string) =>
  new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', timeZone: 'UTC' }).format(
    new Date('2027-02-01T00:00:00Z')
  );
const number = (locale: string) => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(12345.5);

describe('locale des dates et des nombres', () => {
  it.each([
    ['fr', 'fr'],
    ['en', 'en'],
    ['ar', 'ar'],
    ['es', 'es-ES'],
    ['zh', 'zh-CN'],
    ['wo', 'fr-SN']
  ] as Array<[Language, string]>)('%s utilise %s', (language, locale) => {
    runWithLanguage(language, () => {
      expect(calendarLabel('2027-02-01', 'month')).toBe(month(locale));
      const scene = chartScene('gauge', [], { value: 12345.5, max: 20000, percent: false });
      expect(scene.marks.map(mark => ('text' in mark ? mark.text : ''))).toContain(number(locale));
    });
  });

  it('garde le hindi', () => {
    runWithAssistantLanguage('hi', () => expect(calendarLabel('2027-02-01', 'month')).toBe(month('hi')));
  });
});
