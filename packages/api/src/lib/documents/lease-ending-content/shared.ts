import { COLOR } from '../docx-template-xml';
import type { Block } from '../docx-standard-blocks';
import { LEASE_ENDING_TEMPLATE_META, REVIEW_FOOTER, type LeaseEndingDocType } from './meta';

/**
 * Briques communes aux contenus des modèles de fin de bail. Chaque famille écrit le CORPS
 * de ses modèles et passe par `assemble` : titre, tableau de références, corps, lieu et
 * signatures, base légale citée, puis (modèles sensibles seulement) la ligne de relecture
 * en fin de document, en petit.
 *
 * Variables garanties dans TOUT contexte (voir `documents/context.ts`) : AGENCE_NOM,
 * AGENCE_ADRESSE, AGENCE_TELEPHONE, AGENCE_EMAIL, LOCATAIRE_NOM, LOCATAIRE_ADRESSE,
 * LOCATAIRE_TELEPHONE, LOCATAIRE_EMAIL, BAILLEUR_NOM, BAILLEUR_ADRESSE, ADRESSE_BIEN,
 * TYPE_BIEN, BAIL_NUMERO, BAIL_DATE_DEBUT, BAIL_DATE_FIN, DUREE_BAIL, BAIL_LOYER_MENSUEL
 * (avec devise), BAIL_CHARGES, BAIL_DEPOT_GARANTIE, LOYER_MENSUEL, DEVISE, JOUR_ECHEANCE,
 * BAIL_TYPE_LIBELLE, BAIL_PREAVIS_BAILLEUR, BAIL_PREAVIS_LOCATAIRE, LIEU_SIGNATURE,
 * DATE_EMISSION_DOCUMENT, REFERENCE_DOCUMENT (numéro du document), EMETTEUR_*.
 */

export const h2 = (text: string): Block => ({ t: 'h2', text });
export const p = (text: string): Block => ({ t: 'p', text });
export const lines = (...items: string[]): Block => ({ t: 'lines', lines: items });
export const bullets = (...items: string[]): Block => ({ t: 'bullets', items });
export const refs = (...rows: Array<[string, string]>): Block => ({ t: 'refs', rows });
export const spacer: Block = { t: 'spacer' };

/** Lieu et date du document (variables communes). */
export const PLACE_AND_DATE: Block = p('Fait à {{LIEU_SIGNATURE}}, le {{DATE_EMISSION_DOCUMENT}}.');

/** Bloc de signature de l'agence seule. */
export const AGENCY_SIGNATURE: Block = {
  t: 'sign',
  left: ['L’AGENCE', '{{AGENCE_NOM}}', 'Signature et cachet : _____________'],
  right: ['']
};

/** Bloc de signature de l'agence (ou du bailleur) et du locataire. */
export const PARTIES_SIGNATURE: Block = {
  t: 'sign',
  left: ['L’AGENCE / LE BAILLEUR', '{{AGENCE_NOM}}', 'Signature : _____________________'],
  right: ['LE LOCATAIRE', '{{LOCATAIRE_NOM}}', 'Signature : _____________________']
};

export interface AssembleOptions {
  /** Lignes supplémentaires du tableau de références (après les cinq lignes communes). */
  refs?: Array<[string, string]>;
  /** Blocs de signature, après « Fait à … ». Aucun par défaut. */
  signatures?: Block[];
  /** Vrai : pas de « Fait à … le … » (document qui n'en veut pas). */
  noPlaceAndDate?: boolean;
}

/**
 * Document complet : titre, références, `body`, lieu et date, signatures, BASE LÉGALE, puis la
 * ligne de relecture pour les modèles qui l'exigent (en petit, en fin de corps, jamais en pied de page).
 */
export function assemble(docType: LeaseEndingDocType, body: Block[], options: AssembleOptions = {}): Block[] {
  const info = LEASE_ENDING_TEMPLATE_META[docType];
  const blocks: Block[] = [
    { t: 'title', text: info.title.toUpperCase(), subtitle: 'Référence : {{REFERENCE_DOCUMENT}}' },
    refs(
      ['Agence', '{{AGENCE_NOM}}'],
      ['Locataire', '{{LOCATAIRE_NOM}}'],
      ['Bail', '{{BAIL_NUMERO}}'],
      ['Loyer mensuel', '{{BAIL_LOYER_MENSUEL}}'],
      ['Date d’émission', '{{DATE_EMISSION_DOCUMENT}}'],
      ['Bien concerné', '{{ADRESSE_BIEN}}'],
      ...(options.refs ?? [])
    ),
    ...body
  ];
  if (!options.noPlaceAndDate) blocks.push(PLACE_AND_DATE);
  if (options.signatures) blocks.push(...options.signatures);
  blocks.push(h2('BASE LÉGALE'), p(`Article appliqué : ${info.article}.`));
  if (info.reviewRequired) {
    blocks.push({ t: 'p', text: REVIEW_FOOTER, opts: { size: 15, italic: true, color: COLOR.grey } });
  }
  return blocks;
}
