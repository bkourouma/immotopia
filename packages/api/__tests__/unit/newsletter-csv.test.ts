jest.mock('../../src/utils/database', () => ({ prisma: {} }));
jest.mock('../../src/services/email-service', () => ({ emailService: {} }));
jest.mock('../../src/services/newsletter-campaign.service', () => ({
  escapeHtml: (v: string) => v,
  resolveRecipients: jest.fn()
}));

import { splitCsvRows } from '../../src/services/newsletter-subscriber.service';

describe('splitCsvRows (import CSV newsletter)', () => {
  it('garde la virgule et les guillemets doublés dans un champ entre guillemets', () => {
    const rows = splitCsvRows('email,nom\nq1@example.com,"Dupont, Marie"\nq2@example.com,"Le ""Grand"" Paul"\n');
    expect(rows).toEqual([
      ['email', 'nom'],
      ['q1@example.com', 'Dupont, Marie'],
      ['q2@example.com', 'Le "Grand" Paul']
    ]);
  });

  it('devine le point-virgule (Excel français), ignore le BOM et les lignes vides', () => {
    const rows = splitCsvRows('﻿email;nom\r\nbom@example.com;Bom\r\n\r\n');
    expect(rows).toEqual([
      ['email', 'nom'],
      ['bom@example.com', 'Bom']
    ]);
  });

  it('conserve accents et arabe', () => {
    expect(splitCsvRows('email,nom\na@b.co,Élodie عبد الله')[1]).toEqual(['a@b.co', 'Élodie عبد الله']);
  });
});
