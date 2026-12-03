import dayjs from 'dayjs';
import 'dayjs/locale/ar';
import 'dayjs/locale/en';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * BUG-2026-11-30-006 : `date-utils` arrive dans un chunk paresseux, après que
 * `LanguageProvider` a posé la locale dayjs de la langue choisie. Le module ne
 * doit pas la ramener au français.
 *
 * Pas de `vi.resetModules()` : il recréerait une autre instance de dayjs.
 */
describe('date-utils : locale dayjs globale', () => {
  afterAll(() => {
    dayjs.locale('fr');
  });

  it('ne réécrit pas la locale posée avant son chargement', async () => {
    dayjs.locale('ar');
    const { safeFormatDate } = await import('../../utils/date-utils');

    expect(dayjs.locale()).toBe('ar');
    expect(safeFormatDate('2026-11-15', 'MMMM YYYY')).toBe('نوفمبر 2026');

    dayjs.locale('en');
    expect(safeFormatDate('2026-11-15', 'MMMM YYYY')).toBe('November 2026');

    dayjs.locale('fr');
    expect(safeFormatDate('2026-11-15', 'MMMM YYYY')).toBe('novembre 2026');
  });
});
