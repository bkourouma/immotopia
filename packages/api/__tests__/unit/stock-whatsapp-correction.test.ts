/** Écart de correction d'un total proposé par photo (lot 041, spec W15). */
import { computeCorrectionPercent, isCorrectionFlagged } from '../../src/lib/stock-whatsapp/correction';

describe('computeCorrectionPercent', () => {
  it('écart en % du total proposé, dans les deux sens, à 1 décimale', () => {
    expect(computeCorrectionPercent(90, 84)).toBe(6.7);
    expect(computeCorrectionPercent(84, 95)).toBe(13.1);
    expect(computeCorrectionPercent(100, 90)).toBe(10);
    expect(computeCorrectionPercent(100, 100)).toBe(0);
    expect(computeCorrectionPercent(10, 0)).toBe(100);
  });

  it('null sans total proposé positif ou sans quantité', () => {
    for (const [proposed, confirmed] of [
      [null, 10],
      [10, null],
      [undefined, 10],
      [0, 10],
      [-5, 10],
      [Number.NaN, 10],
      [10, Number.POSITIVE_INFINITY]
    ] as const) {
      expect(computeCorrectionPercent(proposed, confirmed)).toBeNull();
    }
  });
});

describe('isCorrectionFlagged', () => {
  it('atteint le seuil ; un seuil nul désactive', () => {
    expect(isCorrectionFlagged(10, 10)).toBe(true);
    expect(isCorrectionFlagged(9.9, 10)).toBe(false);
    expect(isCorrectionFlagged(null, 10)).toBe(false);
    expect(isCorrectionFlagged(80, null)).toBe(false);
    expect(isCorrectionFlagged(80, 0)).toBe(false);
  });
});
