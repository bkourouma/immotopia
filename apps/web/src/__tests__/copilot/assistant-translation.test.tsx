import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { i18next } from '../../i18n';
import { selectAssistantLanguage } from '../../i18n/assistant-language';
import { useAssistantTranslation } from '../../i18n/useAssistantTranslation';
import es from '../../i18n/locales/assistant-es.json';

const [key, fromAssistant] = Object.entries(es).find(([k, v]) => !k.includes('{{') && k !== v)!;

describe('useAssistantTranslation — repli es', () => {
  afterEach(() => {
    selectAssistantLanguage(null);
    i18next.removeResourceBundle('es', 'app');
  });

  it('le catalogue principal non vide prime sur le fichier de l’assistant', () => {
    i18next.addResourceBundle('es', 'app', { [key]: 'valeur principale' }, true, true);
    selectAssistantLanguage('es');
    const { result } = renderHook(() => useAssistantTranslation());
    expect(result.current.t(key)).toBe('valeur principale');
  });

  it('valeur principale vide : fichier de l’assistant, dès le premier rendu', () => {
    i18next.addResourceBundle('es', 'app', { [key]: '' }, true, true);
    selectAssistantLanguage('es');
    const { result } = renderHook(() => useAssistantTranslation());
    expect(result.current.t(key)).toBe(fromAssistant);
  });

  it('sans traduction nulle part : français interpolé', () => {
    selectAssistantLanguage('wo');
    const { result } = renderHook(() => useAssistantTranslation());
    expect(result.current.t('Texte inconnu {{n}}', { n: 2 })).toBe('Texte inconnu 2');
    expect(result.current.locale).toBe('fr-SN');
  });
});
