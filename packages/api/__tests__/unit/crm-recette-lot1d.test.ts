import {
  buildActivityListWhere,
  buildContactListWhere,
  buildDealListWhere,
  splitSearchWords
} from '../../src/services/crm-list-where';

const has = (v: string, f: string) => ({ [f]: { contains: v, mode: 'insensitive' } });

describe('recherche CRM : nom complet', () => {
  it('découpe en mots, 5 au plus, espaces superflus ignorés', () => {
    expect(splitSearchWords('  Drissa   Touré ')).toEqual(['Drissa', 'Touré']);
    expect(splitSearchWords('a b c d e f g')).toHaveLength(5);
    expect(splitSearchWords('   ')).toEqual([]);
  });

  it('contacts : un seul mot = OU simple comme avant', () => {
    const where = buildContactListWhere('t1', { search: 'Drissa' });
    expect(where.AND[0].OR).toEqual(expect.arrayContaining([has('Drissa', 'firstName'), has('Drissa', 'lastName')]));
  });

  it('contacts : chaque mot doit correspondre à une colonne (ET de OU)', () => {
    const where = buildContactListWhere('t1', { search: 'Touré Drissa' });
    const clause = where.AND[0];
    const all = clause.OR.find((c: any) => c.AND);
    expect(all.AND).toHaveLength(2);
    expect(all.AND[0].OR).toEqual(expect.arrayContaining([has('Touré', 'lastName'), has('Touré', 'firstName')]));
    expect(all.AND[1].OR).toEqual(expect.arrayContaining([has('Drissa', 'firstName')]));
  });

  it('contacts : un numéro avec espaces reste cherché en chaîne entière', () => {
    const clause = buildContactListWhere('t1', { search: '+225 05 59' }).AND[0];
    expect(clause.OR).toEqual(expect.arrayContaining([has('+225 05 59', 'phonePrimary'), has('+225 05 59', 'email')]));
  });

  it('échappe % et _', () => {
    const clause = buildContactListWhere('t1', { search: '50% a_b' }).AND[0];
    expect(JSON.stringify(clause)).toContain('50\\\\%');
    expect(JSON.stringify(clause)).toContain('a\\\\_b');
  });

  it('affaires : mots répartis sur le contact, la zone et le motif', () => {
    const where = buildDealListWhere('t1', { search: 'Alphéa Cocody' });
    const all = where.AND[0].OR.find((c: any) => c.AND);
    expect(all.AND[0].OR).toEqual(expect.arrayContaining([{ contact: has('Alphéa', 'lastName') }]));
    expect(all.AND[1].OR).toEqual(expect.arrayContaining([has('Cocody', 'locationZone')]));
  });

  it('activités : ET de OU, un mot inchangé', () => {
    const multi = buildActivityListWhere('t1', { search: 'Drissa devis' });
    expect(multi.AND[0].OR.find((c: any) => c.AND).AND).toHaveLength(2);
    const one = buildActivityListWhere('t1', { search: 'devis' });
    expect(one.AND[0].OR).toEqual(expect.arrayContaining([has('devis', 'subject')]));
  });

  it('recherche vide : aucune clause', () => {
    expect(buildContactListWhere('t1', { search: '  ' }).AND).toBeUndefined();
    expect(buildDealListWhere('t1', { search: ' ' }).AND).toBeUndefined();
    expect(buildActivityListWhere('t1', { search: ' ' }).AND).toBeUndefined();
  });
});
