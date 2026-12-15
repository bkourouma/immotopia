/**
 * Catégories du catalogue. Une clé inconnue ici reste acceptée par `categoryKey`
 * (extensible) : son libellé est alors la clé elle-même, mise en forme.
 * Le libellé est traduit (`t()`) au moment de servir le catalogue.
 */
export const CATEGORY_LABELS: Record<string, string> = {
  locatif: 'Location',
  vente: 'Vente',
  gestion: 'Gestion',
  syndic: 'Copropriété',
  travaux: 'Travaux et maintenance',
  administratif: 'Administratif',
  financier: 'Financier',
  juridique: 'Juridique',
  'etat-des-lieux': 'États des lieux et inventaires',
  promotion: 'Promotion et commercial',
  assurance: 'Assurance et sinistres',
  diagnostics: 'Diagnostics et conformité'
};

/** Ordre d'affichage des catégories dans le catalogue. */
export const CATEGORY_ORDER = Object.keys(CATEGORY_LABELS);
