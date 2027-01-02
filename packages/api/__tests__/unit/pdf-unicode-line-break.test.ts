/** Coupure de ligne des PDF : identique aux mots pour le latin, caractère par caractère pour le chinois. */
import { appendUnit, lineBreakUnits, wrapUnits } from '../../src/lib/documents/pdf-line-break';

const texts = (value: string) => lineBreakUnits(value).map(unit => unit.text);
const byLength = (max: number) => (line: string) => Array.from(line).length <= max;

describe('lineBreakUnits', () => {
  it('rend les mots d’un texte sans chinois', () => {
    const text = '  Réf. « A-12 » :  l’appartement (3e étage), 150 000 FCFA — ŋàññ ! ';
    expect(texts(text)).toEqual(text.split(/\s+/).filter(Boolean));
    expect(lineBreakUnits(text).map(unit => unit.spaceBefore)).toEqual(texts(text).map((_, index) => index > 0));
  });

  it('coupe le chinois un caractère à la fois et garde les mots latins entiers', () => {
    expect(texts('租金Contrat押金')).toEqual(['租', '金', 'Contrat', '押', '金']);
    expect(texts('共150 000 FCFA')).toEqual(['共', '150', '000', 'FCFA']);
  });

  it('colle la ponctuation fermante avant, l’ouvrante après', () => {
    expect(texts('已付。租金（元）：《合同》')).toEqual(['已', '付。', '租', '金', '（元）：', '《合', '同》']);
    expect(texts('日期:今')).toEqual(['日', '期:', '今']);
    expect(texts('等……好')).toEqual(['等……', '好']);
  });

  it('garde entier un caractère codé sur deux unités', () => {
    expect(texts('𠮷野')).toEqual(['𠮷', '野']);
  });

  it('se recompose à l’identique, espaces d’origine comprises', () => {
    const text = '张三 租赁 Villa 12（含车位）, 2027年1月。';
    expect(lineBreakUnits(text).reduce(appendUnit, '')).toBe(text);
  });
});

describe('wrapUnits', () => {
  /** Algorithme d'origine des générateurs, pour comparaison. */
  function legacy(text: string, fits: (line: string) => boolean): string[] {
    const lines: string[] = [];
    let current = '';
    for (const word of text.split(/\s+/).filter(Boolean)) {
      const candidate = current ? `${current} ${word}` : word;
      if (!current || fits(candidate)) current = candidate;
      else {
        lines.push(current);
        current = word;
      }
    }
    return current ? [...lines, current] : lines;
  }

  it('donne les mêmes lignes qu’avant pour un texte sans chinois', () => {
    const text = 'Boulevard de la République, Immeuble Les Cocotiers, 3e étage porte 12, anticonstitutionnellement';
    for (let width = 1; width <= 100; width += 1) {
      const before = legacy(text, byLength(width));
      expect(wrapUnits(text, byLength(width))).toEqual(before);
      const limited = before.length <= 3 ? before : [...before.slice(0, 2), before.slice(2).join(' ')];
      expect(wrapUnits(text, byLength(width), 3)).toEqual(limited);
    }
  });

  it('remplit les lignes chinoises sans ponctuation fermante en tête', () => {
    const text = '承租人应于每月五日前支付租金，逾期支付的，应按照合同约定承担违约责任。';
    for (let width = 2; width <= 12; width += 1) {
      const lines = wrapUnits(text, byLength(width));
      expect(lines.join('')).toBe(text);
      for (const line of lines) {
        expect(Array.from(line).length).toBeLessThanOrEqual(width);
        expect(line).not.toMatch(/^[，。]/);
      }
    }
  });

  it('rend le reste sur la dernière ligne permise, et rien pour un texte vide', () => {
    expect(wrapUnits('一二三四五六七', byLength(2), 2)).toEqual(['一二', '三四五六七']);
    expect(wrapUnits(' \n ', byLength(5))).toEqual([]);
  });
});
