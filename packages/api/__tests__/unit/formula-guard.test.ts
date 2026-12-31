import { readFileSync } from 'fs';
import { join } from 'path';
import {
  isFormulaLike,
  neutralizeCommaCsvText,
  neutralizeFormula,
  restoreNeutralizedText
} from '../../src/lib/formula-guard';
import { FORMULA_TEXTS, SAFE_TEXTS } from '../helpers/formula-guard-cases';

const REPO = join(__dirname, '../../../..');
const source = (path: string) => readFileSync(join(REPO, path), 'utf8').replace(/\r\n/g, '\n');

describe('règle anti-formule', () => {
  it.each(FORMULA_TEXTS)('neutralise %j, et sait relire la valeur', text => {
    expect(isFormulaLike(text)).toBe(true);
    expect(neutralizeFormula(text)).toBe(`'${text}`);
    expect(restoreNeutralizedText(`'${text}`)).toBe(text);
  });

  it.each(SAFE_TEXTS)('laisse %j', text => {
    expect(neutralizeFormula(text)).toBe(text);
  });

  it('ne touche jamais une valeur qui n’est pas un texte', () => {
    const date = new Date();
    for (const value of [-350000, 0, true, null, undefined, date]) expect(neutralizeFormula(value)).toBe(value);
  });

  it('ne retire l’apostrophe que devant une formule', () => {
    for (const text of ["'Villa", "'-5", "'", 'Villa', '=1']) expect(restoreNeutralizedText(text)).toBe(text);
  });

  it('CSV à virgules : neutralise aussi après « ; » et après un saut de ligne', () => {
    expect(neutralizeCommaCsvText("Koné;=cmd|' /C calc'!A0;x")).toBe("Koné;'=cmd|' /C calc'!A0;x");
    expect(neutralizeCommaCsvText('Koné\n=1+1')).toBe("Koné\n'=1+1");
    expect(neutralizeCommaCsvText('=1+1')).toBe("'=1+1");
    expect(neutralizeCommaCsvText('Client;VIP;-5')).toBe('Client;VIP;-5');
    // Guillemet après le séparateur : contournement reproduit dans Excel.
    expect(neutralizeCommaCsvText('x;"=1+1;')).toBe('x;\'"=1+1;');
    expect(neutralizeCommaCsvText('x\n" "@A1\n')).toBe('x\n\'" "@A1\n');
    expect(neutralizeCommaCsvText('Résidence "A";"B"')).toBe('Résidence "A";"B"');
  });

  it('les copies API et web de la règle et des cas de test sont identiques', () => {
    expect(source('apps/web/src/utils/formula-guard.ts')).toBe(source('packages/api/src/lib/formula-guard.ts'));
    expect(source('apps/web/src/__tests__/utils/formula-guard-cases.ts')).toBe(
      source('packages/api/__tests__/helpers/formula-guard-cases.ts')
    );
  });
});
