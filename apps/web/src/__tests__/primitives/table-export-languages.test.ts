import { afterEach, describe, expect, it, vi } from 'vitest';
import * as translation from '../../i18n/t';
import { needsPrintFallback } from '../../utils/table-export/pdf';
import { buildPrintHtml } from '../../utils/table-export/print';
import type { ExportTable } from '../../utils/table-export/types';

const table = (text: string): ExportTable => ({
  columns: [{ header: 'Nom', numeric: false, integer: true }],
  rows: [[{ text, value: text, kind: 'text' }]]
});

afterEach(() => vi.restoreAllMocks());

describe('repli impression du PDF', () => {
  it('suit le contenu en wolof : « ŋ » part à l’impression, le reste en fichier', () => {
    expect(needsPrintFallback(table('Fey ŋga'), 'Luye', 'wo')).toBe(true);
    expect(needsPrintFallback(table('Ñaari weer'), 'Ŋàmb', 'wo')).toBe(true);
    expect(needsPrintFallback(table('Ñaari weer'), 'Luye', 'wo')).toBe(false);
  });

  it('voit aussi « ŋ » dans les textes ajoutés par l’écrivain', () => {
    vi.spyOn(translation, 't').mockReturnValue('Xët ŋ');
    expect(needsPrintFallback(table('Ñaari weer'), 'Luye', 'wo')).toBe(true);
  });

  it('garde l’espagnol en fichier et le chinois à l’impression', () => {
    expect(needsPrintFallback(table('¿Año señalado?'), 'Alquileres', 'es')).toBe(false);
    expect(needsPrintFallback(table('Nom'), 'Baux', 'zh')).toBe(true);
    expect(needsPrintFallback(table('Nom'), 'Baux', 'fr')).toBe(false);
  });
});

describe('page d’impression', () => {
  const html = (language: string) => buildPrintHtml(table('租金'), { title: '租金', language, locale: 'zh-CN' });

  it('déclare zh-CN et des polices chinoises', () => {
    expect(html('zh')).toContain('<html lang="zh-CN" dir="ltr">');
    expect(html('zh')).toContain('Microsoft YaHei');
  });

  it('ne change rien aux autres langues', () => {
    expect(html('wo')).toContain('<html lang="wo" dir="ltr">');
    expect(html('ar')).toContain('<html lang="ar" dir="rtl">');
    expect(html('fr')).toContain('font-family: Arial, "Segoe UI", Tahoma, sans-serif;');
  });
});
