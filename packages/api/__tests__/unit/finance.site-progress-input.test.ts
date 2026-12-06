/**
 * Entrée de la saisie d'avancement : refus d'une date de relevé future (M2) et
 * libellé de l'auteur sans e-mail pour le porteur du seul droit de saisie (M1).
 */

const siteFindFirst = jest.fn();
const entryFindMany = jest.fn();
jest.mock('../../src/utils/database', () => ({
  prisma: {
    constructionSite: { findFirst: (...a: any[]) => siteFindFirst(...a) },
    siteProgressEntry: { findMany: (...a: any[]) => entryFindMany(...a) }
  }
}));

import { recordSiteProgressSchema } from '../../src/lib/finance/schemas-pilotage';
import { listSiteProgress } from '../../src/lib/finance/site-progress';

describe('recordSiteProgressSchema : date du relevé', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-05T10:00:00.000Z'));
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  const parse = (entryDate: string) => recordSiteProgressSchema.safeParse({ entryDate, percent: 10 });

  it("accepte aujourd'hui, hier et la tolérance de 24 h", () => {
    expect(parse('2026-12-05').success).toBe(true);
    expect(parse('2026-12-04').success).toBe(true);
    expect(parse('2026-12-06T09:00:00.000Z').success).toBe(true);
  });

  it('refuse une date postérieure à maintenant + 24 h, avec le message français', () => {
    for (const future of ['2026-12-06T10:00:01.000Z', '2026-12-07', '2099-01-01']) {
      const result = parse(future);
      expect(result.success).toBe(false);
      expect(JSON.stringify(result.error?.issues)).toContain('La date du relevé ne peut pas être dans le futur.');
    }
  });

  it('ne refuse pas sur le statut du chantier (hors du schéma)', () => {
    expect(parse('2026-01-01').success).toBe(true);
  });
});

describe("libellé de l'auteur d'un relevé", () => {
  const row = (createdBy: any) => ({
    id: 'e1',
    siteId: 's1',
    entryDate: new Date('2026-10-01'),
    percent: 10,
    note: null,
    createdByUserId: 'abcdef123456',
    createdAt: new Date('2026-10-01'),
    createdBy
  });

  beforeEach(() => {
    siteFindFirst.mockResolvedValue({ id: 's1' });
  });

  it('sans fullName : e-mail pour qui lit les comptes, libellé neutre pour le porteur du seul droit de saisie', async () => {
    entryFindMany.mockResolvedValue([row({ fullName: null, email: 'collegue@agence.ci' })]);

    const open = await listSiteProgress('t1', 's1', { revealCreatorEmail: true });
    const blind = await listSiteProgress('t1', 's1', { revealCreatorEmail: false });

    expect(open[0].createdByLabel).toBe('collegue@agence.ci');
    expect(blind[0].createdByLabel).toBe('Collaborateur');
    expect(JSON.stringify(blind)).not.toContain('collegue@agence.ci');
  });

  it('avec fullName : inchangé dans les deux cas', async () => {
    entryFindMany.mockResolvedValue([row({ fullName: 'Awa Koné', email: 'awa@agence.ci' })]);

    expect((await listSiteProgress('t1', 's1', { revealCreatorEmail: false }))[0].createdByLabel).toBe('Awa Koné');
    expect((await listSiteProgress('t1', 's1'))[0].createdByLabel).toBe('Awa Koné');
  });
});
