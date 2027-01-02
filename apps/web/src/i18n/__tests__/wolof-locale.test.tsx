import React from 'react';
import { act, render, screen } from '@testing-library/react';
import dayjs from 'dayjs';
import { afterEach, describe, expect, it } from 'vitest';
import { LanguageProvider } from '../LanguageProvider';
import { useLanguage } from '../useLanguage';
import { LANGUAGE_STORAGE_KEY, type Language } from '../config';
import { i18next } from '../index';
import { t } from '../t';
import { dateFormat, formatNumber } from '../format';

let switchTo: (language: Language) => Promise<void>;

function Harness() {
  const { language, setLanguage, antdLocale } = useLanguage();
  switchTo = setLanguage;
  return (
    <div data-testid="state">
      {language} {antdLocale.locale}
    </div>
  );
}

describe('LanguageProvider — wolof, chinois, espagnol', () => {
  afterEach(async () => {
    await act(() => switchTo('fr'));
    dayjs.locale('fr');
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, 'fr');
  });

  it.each([
    ['wo', 'wo', 'wo', 'wo'],
    ['zh', 'zh-cn', 'zh-cn', 'zh-CN'],
    ['es', 'es', 'es', 'es']
  ] as const)('%s charge ses locales et retombe sur le français', async (language, antd, day, lang) => {
    render(
      <LanguageProvider>
        <Harness />
      </LanguageProvider>
    );

    await act(() => switchTo(language));

    expect(screen.getByTestId('state')).toHaveTextContent(`${language} ${antd}`);
    expect(dayjs.locale()).toBe(day);
    expect(document.documentElement).toHaveAttribute('lang', lang);
    expect(document.documentElement).toHaveAttribute('data-lang', language);
    expect(document.documentElement).toHaveAttribute('dir', 'ltr');
    expect(i18next.language).toBe(language);
    // Clé sans traduction : le français, interpolé.
    expect(t('Libellé sans traduction {{n}}', { n: 3 })).toBe('Libellé sans traduction 3');
    expect(() => formatNumber(1234.5)).not.toThrow();
    expect(dayjs('2027-01-02T08:30:00').format(dateFormat('dateTime'))).not.toContain('à');
  });

  it('le wolof garde les noms de mois français', async () => {
    render(
      <LanguageProvider>
        <Harness />
      </LanguageProvider>
    );

    await act(() => switchTo('wo'));

    expect(dayjs('2027-02-01').format(dateFormat('long'))).toBe('01 février 2027');
  });
});
