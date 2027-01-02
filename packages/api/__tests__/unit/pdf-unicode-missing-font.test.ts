/**
 * Police Unicode absente du serveur : erreur typée et journal clair, jamais un
 * PDF rempli de « ? ».
 */
jest.mock('../../src/utils/database', () => ({ prisma: {} }));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('fs', () => {
  const actual = jest.requireActual('fs');
  return {
    ...actual,
    readFileSync: (path: unknown, ...rest: unknown[]) => {
      if (String(path).endsWith('.ttf')) throw new Error(`ENOENT: ${String(path)}`);
      return actual.readFileSync(path, ...rest);
    }
  };
});

import { PDFDocument, StandardFonts } from 'pdf-lib';
import { runWithLanguage } from '../../src/i18n';
import { sanitizeForPdf } from '../../src/lib/documents/pdf-text';
import { embedPdfFont, PdfFontUnavailableError } from '../../src/lib/documents/pdf-unicode';
import { logger } from '../../src/utils/logger';

describe('police introuvable', () => {
  it.each([
    ['zh', 'NotoSansSC_400Regular.ttf'],
    ['wo', 'LiberationSans-Regular.ttf']
  ] as const)('%s : erreur typée, fichier nommé dans le journal', async (language, file) => {
    await runWithLanguage(language, async () => {
      expect(() => sanitizeForPdf('Loyer')).toThrow(PdfFontUnavailableError);
      const pdfDoc = await PDFDocument.create();
      await expect(embedPdfFont(pdfDoc, StandardFonts.Helvetica)).rejects.toMatchObject({
        statusCode: 500,
        fontFile: expect.stringContaining(file)
      });
    });
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining(file), expect.anything());
  });

  it('fr : les polices standard ne lisent aucun fichier', () => {
    expect(sanitizeForPdf('Loyer')).toBe('Loyer');
  });
});
