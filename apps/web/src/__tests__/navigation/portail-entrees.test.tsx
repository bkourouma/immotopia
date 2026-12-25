import { getNavigation } from '../../navigation/model';

/** Chaque écran routé d'un portail doit avoir une entrée de menu (bureau et tiroir mobile). */
describe('portails — entrées de menu', () => {
  const sousMenu = (persona: 'proprietaire' | 'locataire', key: string) =>
    getNavigation()
      [persona].tree.find(g => g.key === key)
      ?.children?.map(c => [c.label, c.href]);

  it('mène aux baux sous « Mes biens »', () => {
    expect(sousMenu('proprietaire', 'biens')).toEqual([
      ['Mes biens', '/owner/properties'],
      ['Mes baux', '/owner/leases']
    ]);
  });

  it('mène aux échéances, paiements et dépôts sous « Revenus »', () => {
    expect(sousMenu('proprietaire', 'revenus')).toEqual([
      ['Revenus', '/owner/revenues'],
      ['Échéances', '/owner/installments'],
      ['Paiements', '/owner/payments'],
      ['Dépôts de garantie', '/owner/deposits']
    ]);
  });

  it('mène au dépôt de garantie et aux documents sous « Mon bail »', () => {
    expect(sousMenu('locataire', 'bail')).toEqual([
      ['Mon bail', '/tenant/lease'],
      ['Dépôt de garantie', '/tenant/deposit'],
      ['Documents', '/tenant/documents']
    ]);
  });
});
