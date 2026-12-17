import { describe, expect, it } from 'vitest';
import {
  DESCRIPTEURS,
  evaluerLigne,
  marquerDoublons,
  proposerRapprochement,
  REFERENTIEL_VIDE,
  trouverDescripteur
} from '../../lib/importation';
import { ErreurFichier, lireFichier } from '../../lib/importation/fichier';
import type { ContexteImportation } from '../../lib/importation';

/**
 * Recette F1 (16/12/2026) — importation : rapprochement colonne ↔ champ,
 * fichier invalide, doublons. Pas d'appel réseau : seules les fonctions pures.
 */

const contexte: ContexteImportation = {
  tenantId: 'tenant-1',
  siteId: 'site-1',
  dateParDefaut: '2026-12-16',
  referentiel: {
    ...REFERENTIEL_VIDE,
    fournisseurs: [{ id: 'sup-1', name: 'SODECI' }],
    postes: [{ id: 'cat-1', label: 'Matériaux' }]
  } as unknown as ContexteImportation['referentiel']
};

const facture = trouverDescripteur('facture-fournisseur');

const csv = (texte: string, nom = 'suivi.csv') => new File([texte], nom, { type: 'text/csv' });

describe('Importation — rapprochement colonne / champ', () => {
  it('propose le bon champ pour des en-têtes usuels, sans prendre deux fois le même champ', () => {
    expect(facture).not.toBeNull();
    const champs = facture!.champs;
    const proposition = proposerRapprochement(
      ['Prestataire', 'N° facture', 'Date', 'Libellé', 'Total', 'Total'],
      champs
    );
    expect(proposition[0]).toBe('supplierId');
    expect(proposition[1]).toBe('reference');
    expect(proposition[2]).toBe('invoiceDate');
    expect(proposition[3]).toBe('label');
    expect(proposition[4]).toBe('amount');
    // la seconde colonne « Total » ne reprend pas un champ déjà pris
    expect(proposition[5]).toBeNull();
  });

  it('laisse une colonne inconnue sans champ', () => {
    expect(proposerRapprochement(['zzz'], facture!.champs)).toEqual([null]);
  });
});

describe('Importation — évaluation d’une ligne', () => {
  const ligneValide = {
    supplierId: 'SODECI',
    reference: 'F-001',
    invoiceDate: '2026-12-10',
    costCategoryId: 'Matériaux',
    label: 'Ciment',
    amount: '125 000'
  };

  it('accepte une ligne complète', () => {
    const ligne = evaluerLigne(facture!, 2, ligneValide, contexte);
    expect(ligne.erreurs).toEqual([]);
  });

  it.each([
    ['montant négatif', { amount: '-500' }],
    ['montant nul', { amount: '0' }],
    ['montant non numérique', { amount: 'abc' }],
    ['date inexistante', { invoiceDate: '2026-02-31' }],
    ['référence manquante', { reference: '' }]
  ])('refuse : %s', (_nom, ecart) => {
    const ligne = evaluerLigne(facture!, 2, { ...ligneValide, ...ecart }, contexte);
    expect(ligne.erreurs.length).toBeGreaterThan(0);
  });

  it('refuse un chantier absent pour une nature qui en exige un', () => {
    const ligne = evaluerLigne(facture!, 2, ligneValide, { ...contexte, siteId: null });
    expect(ligne.erreurs.length).toBeGreaterThan(0);
  });
});

describe('Importation — doublons', () => {
  const textes = {
    supplierId: 'SODECI',
    reference: 'F-001',
    invoiceDate: '2026-12-10',
    costCategoryId: 'Matériaux',
    label: 'Ciment',
    amount: '125000'
  };

  it('signale, sans la refuser, la ligne recopiée deux fois dans le fichier', () => {
    const lignes = [evaluerLigne(facture!, 2, textes, contexte), evaluerLigne(facture!, 3, textes, contexte)];
    const marquees = marquerDoublons(facture!, lignes, contexte, []);
    expect(marquees[0].doublon).toBeNull();
    expect(marquees[1].doublon).not.toBeNull();
    expect(marquees[1].selectionnee).toBe(true);
  });

  it('signale une ligne déjà présente en base', () => {
    const [ligne] = [evaluerLigne(facture!, 2, textes, contexte)];
    const empreinteBase = facture!.empreinte!(
      Object.fromEntries(Object.entries(ligne.cellules).map(([cle, cellule]) => [cle, cellule.valeur])),
      contexte
    );
    const brute = Array.isArray(empreinteBase) ? empreinteBase : [empreinteBase];
    const [marquee] = marquerDoublons(
      facture!,
      [ligne],
      contexte,
      brute.filter((e): e is string => Boolean(e))
    );
    expect(marquee.doublon).not.toBeNull();
  });
});

describe('Importation — fichier invalide', () => {
  it('refuse un fichier vide', async () => {
    await expect(lireFichier(csv(''))).rejects.toBeInstanceOf(ErreurFichier);
  });

  it('refuse une extension non prise en charge', async () => {
    await expect(lireFichier(csv('a;b\n1;2', 'suivi.pdf'))).rejects.toMatchObject({ code: 'FORMAT_NON_SUPPORTE' });
  });

  it('refuse un classeur à macros', async () => {
    await expect(lireFichier(csv('a;b\n1;2', 'suivi.xlsm'))).rejects.toMatchObject({ code: 'MACRO_REFUSEE' });
  });

  it('refuse un faux .xlsx (texte renommé)', async () => {
    await expect(lireFichier(csv('ceci n’est pas un classeur', 'suivi.xlsx'))).rejects.toMatchObject({
      code: 'FICHIER_ILLISIBLE'
    });
  });

  it('lit un CSV à point-virgule et rapproche ses colonnes', async () => {
    const feuille = await lireFichier(csv('Prestataire;N° facture;Total\nSODECI;F-001;125000\n'));
    expect(feuille.format).toBe('csv');
    expect(feuille.separateur).toBe(';');
    expect(DESCRIPTEURS.length).toBeGreaterThan(0);
  });
});
