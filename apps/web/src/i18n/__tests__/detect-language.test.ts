import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectInitialLanguage, htmlLang, LANGUAGE_STORAGE_KEY } from '../config';

describe('detectInitialLanguage — langues du navigateur', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'fr');
  });

  it.each([
    ['es', 'es'],
    ['es-419', 'es'],
    ['zh-CN', 'zh'],
    ['zh-Hans-CN', 'zh'],
    ['wo', 'wo'],
    ['wo-SN', 'wo']
  ])('%s donne %s', (tag, expected) => {
    window.localStorage.removeItem(LANGUAGE_STORAGE_KEY);
    vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue([tag]);
    expect(detectInitialLanguage()).toBe(expected);
  });

  it("l'attribut lang est précisé pour le chinois seulement", () => {
    expect(htmlLang('zh')).toBe('zh-CN');
    expect(htmlLang('wo')).toBe('wo');
    expect(htmlLang('fr')).toBe('fr');
  });
});
