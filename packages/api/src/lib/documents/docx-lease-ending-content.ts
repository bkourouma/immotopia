import type { Block } from './docx-standard-blocks';
import { EXIT_CONTENT } from './lease-ending-content/exit';
import { LITIGATION_CONTENT } from './lease-ending-content/litigation';
import {
  LEASE_ENDING_DOC_TYPES,
  LEASE_ENDING_TEMPLATE_META,
  PRACTICE_MENTION,
  REVIEW_FOOTER,
  type LeaseEndingDocType,
  type LeaseEndingTemplateKey,
  type LeaseEndingTemplateMeta
} from './lease-ending-content/meta';
import { NOTICES_CONTENT } from './lease-ending-content/notices';
import { RENEWAL_CONTENT } from './lease-ending-content/renewal';

/**
 * Contenu des 20 modèles DOCX de fin de bail, de congé, de sortie et de contentieux
 * (spec 053, partie G), assemblé depuis les quatre familles :
 *
 * - `renewal` : échéance, renouvellement, avenants (modèles 1 à 4, avenant enregistré) ;
 * - `notices` : congés, préavis, lettre de demande de résiliation (modèles 5 à 8, 15) ;
 * - `exit` : état des lieux, clés, décompte, dépôt, attestation (modèles 9 à 13) ;
 * - `litigation` : mise en demeure, protocole, engagement, bordereau, fiche de suivi (14, 16, 17, 18).
 *
 * Les clés, titres et mentions d'article (`LEASE_ENDING_TEMPLATE_META`) sont figés depuis le lot 0.
 * Les modèles `reviewRequired` portent, en fin de corps et en petit, la ligne de relecture.
 */
export {
  LEASE_ENDING_DOC_TYPES,
  LEASE_ENDING_TEMPLATE_META,
  PRACTICE_MENTION,
  REVIEW_FOOTER,
  type LeaseEndingDocType,
  type LeaseEndingTemplateKey,
  type LeaseEndingTemplateMeta
};

const FAMILIES: ReadonlyArray<Partial<Record<LeaseEndingTemplateKey, () => Block[]>>> = [
  RENEWAL_CONTENT,
  NOTICES_CONTENT,
  EXIT_CONTENT,
  LITIGATION_CONTENT
];

/** Contenu par clé de modèle, au même format que `STANDARD_CONTENT`. */
function buildLeaseEndingContent(): Record<LeaseEndingTemplateKey, () => Block[]> {
  const written: Partial<Record<LeaseEndingTemplateKey, () => Block[]>> = Object.assign({}, ...FAMILIES);
  const content = {} as Record<LeaseEndingTemplateKey, () => Block[]>;
  for (const docType of LEASE_ENDING_DOC_TYPES) {
    const { key } = LEASE_ENDING_TEMPLATE_META[docType];
    const blocks = written[key];
    if (!blocks) throw new Error(`Contenu du modèle de fin de bail manquant : ${key}`);
    content[key] = blocks;
  }
  return content;
}

export const LEASE_ENDING_CONTENT: Readonly<Record<LeaseEndingTemplateKey, () => Block[]>> = buildLeaseEndingContent();
