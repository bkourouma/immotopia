import type { Block } from './docx-standard-blocks';

/**
 * Contenu MINIMAL des 20 modèles DOCX de fin de bail, de congé, de sortie et de
 * contentieux (spec 053, partie G). Chaque modèle porte un titre, un tableau de
 * références (variables communes que `validateContext` exige : AGENCE_NOM,
 * LOCATAIRE_NOM, BAIL_NUMERO, BAIL_LOYER_MENSUEL) et la mention de l'article
 * qu'il applique. Le lot 5 étoffe ces textes ; les clés, les titres et les
 * mentions d'article de `LEASE_ENDING_TEMPLATE_META` sont, eux, figés.
 *
 * Les modèles dont le texte n'a pas de base légale précise portent
 * « Pratique de l'agence ». Ceux marqués `reviewRequired` portent en pied la
 * mention de relecture par un juriste (research.md, point 6).
 */

export const PRACTICE_MENTION = 'Pratique de l’agence';
export const REVIEW_FOOTER = 'Modèle à faire relire par un juriste avant diffusion';

/** Valeurs de `DocumentType` (Prisma) servies par ces modèles. */
export const LEASE_ENDING_DOC_TYPES = [
  'LEASE_END_NOTICE',
  'OWNER_END_INSTRUCTION_REQUEST',
  'RENEWAL_PROPOSAL',
  'RENEWAL_ADDENDUM',
  'LANDLORD_REPOSSESSION_NOTICE',
  'NON_RENEWAL_NOTICE',
  'TENANT_NOTICE_ACKNOWLEDGMENT',
  'RENEWAL_REQUEST_RESPONSE',
  'EXIT_INSPECTION_CONVOCATION',
  'KEYS_HANDOVER_REPORT',
  'EXIT_FINAL_STATEMENT',
  'DEPOSIT_REFUND_LETTER',
  'LEASE_END_CERTIFICATE',
  'PAYMENT_FORMAL_NOTICE',
  'TERMINATION_REQUEST_LETTER',
  'PAYMENT_PLAN_AGREEMENT',
  'VACATE_COMMITMENT',
  'LEGAL_TRANSMITTAL_SLIP',
  'LEGAL_CASE_FOLLOWUP_SHEET',
  'LEASE_AMENDMENT'
] as const;

export type LeaseEndingDocType = (typeof LEASE_ENDING_DOC_TYPES)[number];

/** Clés des vingt modèles de fin de bail : union fermée (une clé oubliée ou en trop ne compile pas). */
export type LeaseEndingTemplateKey =
  | 'avis_echeance_bail'
  | 'demande_instruction_proprietaire'
  | 'proposition_renouvellement'
  | 'avenant_renouvellement'
  | 'conge_bailleur_reprise'
  | 'notification_non_renouvellement'
  | 'accuse_reception_preavis'
  | 'reponse_demande_renouvellement'
  | 'convocation_etat_des_lieux_sortie'
  | 'proces_verbal_remise_cles'
  | 'decompte_sortie'
  | 'lettre_restitution_depot'
  | 'attestation_fin_bail'
  | 'mise_en_demeure_payer'
  | 'lettre_demande_resiliation'
  | 'protocole_accord_echeancier'
  | 'engagement_liberer_lieux'
  | 'bordereau_transmission_juridique'
  | 'fiche_suivi_contentieux'
  | 'avenant_enregistre';

export interface LeaseEndingTemplateMeta {
  /** Clé du modèle standard (`StandardTemplateKey`). */
  key: LeaseEndingTemplateKey;
  /** Nom de fichier livré dans `assets/modeles_standard/`. */
  fileName: string;
  /** Titre du document (en-tête du modèle) et nom lisible du modèle. */
  title: string;
  /** Mention de l'article appliqué, citée dans le modèle. */
  article: string;
  /** Vrai : le modèle porte le pied « à faire relire par un juriste ». */
  reviewRequired: boolean;
}

const CCH = 'Code de la construction et de l’habitat';

const meta = <K extends LeaseEndingTemplateKey>(
  key: K,
  title: string,
  article: string,
  reviewRequired = false
): LeaseEndingTemplateMeta & { key: K } => ({ key, fileName: `${key}.docx`, title, article, reviewRequired });

export const LEASE_ENDING_TEMPLATE_META = {
  LEASE_END_NOTICE: meta('avis_echeance_bail', 'Avis d’échéance du bail', `Art. 439 du ${CCH} (reconduction tacite)`),
  OWNER_END_INSTRUCTION_REQUEST: meta(
    'demande_instruction_proprietaire',
    'Information du propriétaire sur l’échéance du bail et demande d’instruction',
    PRACTICE_MENTION
  ),
  RENEWAL_PROPOSAL: meta(
    'proposition_renouvellement',
    'Proposition de renouvellement du bail',
    `Art. 439 du ${CCH} ; art. 123 de l’AUDCG pour un bail professionnel`
  ),
  RENEWAL_ADDENDUM: meta(
    'avenant_renouvellement',
    'Avenant de renouvellement du bail',
    `Art. 414 du ${CCH} (bail écrit et enregistré)`
  ),
  LANDLORD_REPOSSESSION_NOTICE: meta(
    'conge_bailleur_reprise',
    'Congé du bailleur pour reprise',
    `Art. 440 du ${CCH} (préavis de trois mois, art. 442 pour la forme de la notification)`,
    true
  ),
  NON_RENEWAL_NOTICE: meta(
    'notification_non_renouvellement',
    'Notification de non-renouvellement motivée',
    `Art. 439 du ${CCH} ; art. 126 ou 127 de l’AUDCG pour un bail professionnel`,
    true
  ),
  TENANT_NOTICE_ACKNOWLEDGMENT: meta(
    'accuse_reception_preavis',
    'Accusé de réception du préavis du locataire',
    `Art. 442 du ${CCH} (préavis de trois mois)`
  ),
  RENEWAL_REQUEST_RESPONSE: meta(
    'reponse_demande_renouvellement',
    'Réponse à la demande de renouvellement',
    'Art. 124 de l’AUDCG (réponse un mois avant l’expiration)'
  ),
  EXIT_INSPECTION_CONVOCATION: meta(
    'convocation_etat_des_lieux_sortie',
    'Convocation à l’état des lieux de sortie',
    PRACTICE_MENTION
  ),
  KEYS_HANDOVER_REPORT: meta('proces_verbal_remise_cles', 'Procès-verbal de remise des clés', PRACTICE_MENTION),
  EXIT_FINAL_STATEMENT: meta(
    'decompte_sortie',
    'Décompte de sortie',
    `Art. 416 du ${CCH} (retenues dûment justifiées)`
  ),
  DEPOSIT_REFUND_LETTER: meta(
    'lettre_restitution_depot',
    'Lettre de restitution du dépôt de garantie',
    `Art. 416 du ${CCH} (restitution dans le délai d’un mois)`
  ),
  LEASE_END_CERTIFICATE: meta('attestation_fin_bail', 'Attestation de fin de bail', PRACTICE_MENTION),
  PAYMENT_FORMAL_NOTICE: meta(
    'mise_en_demeure_payer',
    'Mise en demeure de payer',
    'Art. 133 de l’AUDCG (mise en demeure préalable à la résiliation pour un bail professionnel)',
    true
  ),
  TERMINATION_REQUEST_LETTER: meta(
    'lettre_demande_resiliation',
    'Lettre de demande de résiliation',
    `Art. 443 du ${CCH} (contestation sous 30 jours, art. 444)`,
    true
  ),
  PAYMENT_PLAN_AGREEMENT: meta(
    'protocole_accord_echeancier',
    'Protocole d’accord et échéancier de règlement',
    PRACTICE_MENTION,
    true
  ),
  VACATE_COMMITMENT: meta('engagement_liberer_lieux', 'Engagement de libérer les lieux', PRACTICE_MENTION, true),
  LEGAL_TRANSMITTAL_SLIP: meta(
    'bordereau_transmission_juridique',
    'Bordereau de transmission au commissaire de justice ou à l’avocat',
    PRACTICE_MENTION
  ),
  LEGAL_CASE_FOLLOWUP_SHEET: meta('fiche_suivi_contentieux', 'Fiche de suivi du dossier contentieux', PRACTICE_MENTION),
  LEASE_AMENDMENT: meta('avenant_enregistre', 'Avenant enregistré', `Art. 414 du ${CCH} (bail écrit et enregistré)`)
} satisfies Record<LeaseEndingDocType, LeaseEndingTemplateMeta>;

/**
 * Contrôle de compilation : chaque clé de `LeaseEndingTemplateKey` est portée par
 * exactement un type de document (aucune clé oubliée, aucune clé en trop).
 */
type MetaKeys = (typeof LEASE_ENDING_TEMPLATE_META)[LeaseEndingDocType]['key'];
const _everyKeyIsUsed: [Exclude<LeaseEndingTemplateKey, MetaKeys>] extends [never] ? true : never = true;
void _everyKeyIsUsed;

function minimalBlocks(info: LeaseEndingTemplateMeta): Block[] {
  const blocks: Block[] = [
    { t: 'title', text: info.title.toUpperCase(), subtitle: 'Référence : {{REFERENCE_DOCUMENT}}' },
    {
      t: 'refs',
      rows: [
        ['Agence', '{{AGENCE_NOM}}'],
        ['Locataire', '{{LOCATAIRE_NOM}}'],
        ['Bail', '{{BAIL_NUMERO}}'],
        ['Loyer mensuel', '{{BAIL_LOYER_MENSUEL}}'],
        ['Date d’émission', '{{DATE_EMISSION_DOCUMENT}}']
      ]
    },
    { t: 'h2', text: 'BASE LÉGALE' },
    { t: 'p', text: `Article appliqué : ${info.article}.` }
  ];
  if (info.reviewRequired) blocks.push({ t: 'p', text: REVIEW_FOOTER });
  return blocks;
}

/** Contenu par clé de modèle, au même format que `STANDARD_CONTENT`. */
function buildLeaseEndingContent(): Record<LeaseEndingTemplateKey, () => Block[]> {
  const content = {} as Record<LeaseEndingTemplateKey, () => Block[]>;
  for (const docType of LEASE_ENDING_DOC_TYPES) {
    const info: LeaseEndingTemplateMeta = LEASE_ENDING_TEMPLATE_META[docType];
    content[info.key] = () => minimalBlocks(info);
  }
  return content;
}

export const LEASE_ENDING_CONTENT: Readonly<Record<LeaseEndingTemplateKey, () => Block[]>> = buildLeaseEndingContent();
