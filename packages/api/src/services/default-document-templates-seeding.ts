import * as fs from 'fs/promises';
import * as path from 'path';
import { createHash } from 'crypto';
import { DocumentTemplateStatus, DocumentType } from '@prisma/client';
import { prisma } from '../utils/database';
import { logger } from '../utils/logger';
import { getShippedAssetsRoot, getShippedTemplatesDir, getTemplatesWriteDir } from '../utils/assets-paths';
import { standardTemplateForDocType } from '../lib/documents/docx-standard-templates';
import {
  decideTemplateRefresh,
  PREVIOUS_SHIPPED_HASHES,
  type ExistingDefaultTemplate
} from './document-template-refresh';
import { extractPlaceholders, uploadTemplate } from './document-template-service';

/**
 * Semis des modèles de documents globaux par défaut (bail habitation, bail
 * commercial, reçu de loyer, relevé locatif, puis les 20 modèles de fin de bail).
 *
 * Utilisable en production dans le conteneur de l'API (pas de ts-node) :
 *   docker exec immotopia-prod-api node dist/scripts/seed-default-document-templates.js
 *
 * Par défaut le semis est INSERT-ONLY : un modèle global par défaut actif déjà
 * présent n'est jamais modifié. Le rafraîchissement (remplacement du fichier
 * d'un ancien modèle livré) n'a lieu qu'avec `refresh` ; `force` (remplacer
 * aussi un global d'empreinte inconnue) n'a de sens qu'avec `refresh`.
 */

export interface SeedOptions {
  refresh: boolean;
  force: boolean;
}

export type SeedAction = 'CREATE' | 'SKIP_EXISTS' | 'SKIP_UP_TO_DATE' | 'SKIP_CUSTOM' | 'REFRESH';

/** Choix pur : insérer, ignorer ou (sur option explicite) rafraîchir. */
export function decideSeedAction(
  existing: ExistingDefaultTemplate | null,
  shippedHash: string,
  previousShippedHashes: readonly string[],
  options: SeedOptions
): SeedAction {
  if (!existing) return 'CREATE';
  if (!options.refresh) return 'SKIP_EXISTS';
  // `force` n'agit qu'avec `refresh` (déjà acquis ici).
  const decision = decideTemplateRefresh(existing, shippedHash, previousShippedHashes, options.force);
  if (decision === 'REFRESH') return 'REFRESH';
  if (decision === 'UP_TO_DATE') return 'SKIP_UP_TO_DATE';
  if (decision === 'KEEP_CUSTOM') return 'SKIP_CUSTOM';
  return 'CREATE';
}

export interface DefaultTemplateConfig {
  type: DocumentType;
  filename: string;
  legacyFilename: string;
  name: string;
}

export const DEFAULT_TEMPLATES: readonly DefaultTemplateConfig[] = [
  {
    type: DocumentType.LEASE_HABITATION,
    filename: 'LEASE_HABITATION.docx',
    legacyFilename: 'contrat_bail_habitation.docx',
    name: 'Contrat de Bail Habitation (Par défaut)'
  },
  {
    type: DocumentType.LEASE_COMMERCIAL,
    filename: 'LEASE_COMMERCIAL.docx',
    legacyFilename: 'contrat_bail_commercial.docx',
    name: 'Contrat de Bail Commercial (Par défaut)'
  },
  {
    type: DocumentType.RENT_RECEIPT,
    filename: 'RENT_RECEIPT.docx',
    legacyFilename: 'Reçu_Loyer.docx',
    name: 'Reçu de Loyer (Par défaut)'
  },
  {
    type: DocumentType.RENT_STATEMENT,
    filename: 'RENT_STATEMENT.docx',
    legacyFilename: 'Releve_Compte.docx',
    name: 'Relevé de Compte Locatif (Par défaut)'
  },
  // Fin de bail, congé, sortie et contentieux (spec 053) : fichiers produits par le script de génération des modèles standard.
  {
    type: DocumentType.LEASE_END_NOTICE,
    filename: 'LEASE_END_NOTICE.docx',
    legacyFilename: 'LEASE_END_NOTICE.docx',
    name: 'Avis d’échéance du bail (Par défaut)'
  },
  {
    type: DocumentType.OWNER_END_INSTRUCTION_REQUEST,
    filename: 'OWNER_END_INSTRUCTION_REQUEST.docx',
    legacyFilename: 'OWNER_END_INSTRUCTION_REQUEST.docx',
    name: 'Information du propriétaire sur l’échéance du bail et demande d’instruction (Par défaut)'
  },
  {
    type: DocumentType.RENEWAL_PROPOSAL,
    filename: 'RENEWAL_PROPOSAL.docx',
    legacyFilename: 'RENEWAL_PROPOSAL.docx',
    name: 'Proposition de renouvellement du bail (Par défaut)'
  },
  {
    type: DocumentType.RENEWAL_ADDENDUM,
    filename: 'RENEWAL_ADDENDUM.docx',
    legacyFilename: 'RENEWAL_ADDENDUM.docx',
    name: 'Avenant de renouvellement du bail (Par défaut)'
  },
  {
    type: DocumentType.LANDLORD_REPOSSESSION_NOTICE,
    filename: 'LANDLORD_REPOSSESSION_NOTICE.docx',
    legacyFilename: 'LANDLORD_REPOSSESSION_NOTICE.docx',
    name: 'Congé du bailleur pour reprise (Par défaut)'
  },
  {
    type: DocumentType.NON_RENEWAL_NOTICE,
    filename: 'NON_RENEWAL_NOTICE.docx',
    legacyFilename: 'NON_RENEWAL_NOTICE.docx',
    name: 'Notification de non-renouvellement motivée (Par défaut)'
  },
  {
    type: DocumentType.TENANT_NOTICE_ACKNOWLEDGMENT,
    filename: 'TENANT_NOTICE_ACKNOWLEDGMENT.docx',
    legacyFilename: 'TENANT_NOTICE_ACKNOWLEDGMENT.docx',
    name: 'Accusé de réception du préavis du locataire (Par défaut)'
  },
  {
    type: DocumentType.RENEWAL_REQUEST_RESPONSE,
    filename: 'RENEWAL_REQUEST_RESPONSE.docx',
    legacyFilename: 'RENEWAL_REQUEST_RESPONSE.docx',
    name: 'Réponse à la demande de renouvellement (Par défaut)'
  },
  {
    type: DocumentType.EXIT_INSPECTION_CONVOCATION,
    filename: 'EXIT_INSPECTION_CONVOCATION.docx',
    legacyFilename: 'EXIT_INSPECTION_CONVOCATION.docx',
    name: 'Convocation à l’état des lieux de sortie (Par défaut)'
  },
  {
    type: DocumentType.KEYS_HANDOVER_REPORT,
    filename: 'KEYS_HANDOVER_REPORT.docx',
    legacyFilename: 'KEYS_HANDOVER_REPORT.docx',
    name: 'Procès-verbal de remise des clés (Par défaut)'
  },
  {
    type: DocumentType.EXIT_FINAL_STATEMENT,
    filename: 'EXIT_FINAL_STATEMENT.docx',
    legacyFilename: 'EXIT_FINAL_STATEMENT.docx',
    name: 'Décompte de sortie (Par défaut)'
  },
  {
    type: DocumentType.DEPOSIT_REFUND_LETTER,
    filename: 'DEPOSIT_REFUND_LETTER.docx',
    legacyFilename: 'DEPOSIT_REFUND_LETTER.docx',
    name: 'Lettre de restitution du dépôt de garantie (Par défaut)'
  },
  {
    type: DocumentType.LEASE_END_CERTIFICATE,
    filename: 'LEASE_END_CERTIFICATE.docx',
    legacyFilename: 'LEASE_END_CERTIFICATE.docx',
    name: 'Attestation de fin de bail (Par défaut)'
  },
  {
    type: DocumentType.PAYMENT_FORMAL_NOTICE,
    filename: 'PAYMENT_FORMAL_NOTICE.docx',
    legacyFilename: 'PAYMENT_FORMAL_NOTICE.docx',
    name: 'Mise en demeure de payer (Par défaut)'
  },
  {
    type: DocumentType.TERMINATION_REQUEST_LETTER,
    filename: 'TERMINATION_REQUEST_LETTER.docx',
    legacyFilename: 'TERMINATION_REQUEST_LETTER.docx',
    name: 'Lettre de demande de résiliation (Par défaut)'
  },
  {
    type: DocumentType.PAYMENT_PLAN_AGREEMENT,
    filename: 'PAYMENT_PLAN_AGREEMENT.docx',
    legacyFilename: 'PAYMENT_PLAN_AGREEMENT.docx',
    name: 'Protocole d’accord et échéancier de règlement (Par défaut)'
  },
  {
    type: DocumentType.VACATE_COMMITMENT,
    filename: 'VACATE_COMMITMENT.docx',
    legacyFilename: 'VACATE_COMMITMENT.docx',
    name: 'Engagement de libérer les lieux (Par défaut)'
  },
  {
    type: DocumentType.LEGAL_TRANSMITTAL_SLIP,
    filename: 'LEGAL_TRANSMITTAL_SLIP.docx',
    legacyFilename: 'LEGAL_TRANSMITTAL_SLIP.docx',
    name: 'Bordereau de transmission au commissaire de justice ou à l’avocat (Par défaut)'
  },
  {
    type: DocumentType.LEGAL_CASE_FOLLOWUP_SHEET,
    filename: 'LEGAL_CASE_FOLLOWUP_SHEET.docx',
    legacyFilename: 'LEGAL_CASE_FOLLOWUP_SHEET.docx',
    name: 'Fiche de suivi du dossier contentieux (Par défaut)'
  },
  {
    type: DocumentType.LEASE_AMENDMENT,
    filename: 'LEASE_AMENDMENT.docx',
    legacyFilename: 'LEASE_AMENDMENT.docx',
    name: 'Avenant enregistré (Par défaut)'
  }
];

export interface SeedReport {
  created: string[];
  skipped: string[];
  refreshed: string[];
  errors: string[];
}

/** Message lisible d'une erreur capturée. */
export function errMsg(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class MissingSuperAdminError extends Error {
  constructor() {
    super(
      'Aucun utilisateur SUPER_ADMIN de plateforme : impossible de désigner le créateur des modèles. ' +
        "Aucun utilisateur n'est créé par ce script ; créez d'abord le super-administrateur."
    );
    this.name = 'MissingSuperAdminError';
  }
}

/** Fichier livré pour un type : modèle standard, puis ancien fichier de `assets/modeles_documents/`. */
export async function findShippedFile(config: DefaultTemplateConfig): Promise<string | null> {
  const candidates: string[] = [];
  const standard = standardTemplateForDocType(config.type);
  if (standard) candidates.push(path.join(getShippedAssetsRoot(), 'modeles_standard', standard.fileName));
  candidates.push(path.join(getShippedTemplatesDir(), config.legacyFilename));
  for (const candidate of candidates) {
    try {
      await fs.access(candidate);
      return candidate;
    } catch {
      // candidat suivant
    }
  }
  return null;
}

/** Plus ancien SUPER_ADMIN de plateforme ; jamais de création d'utilisateur. */
export async function findCreatorId(): Promise<string> {
  const admin = await prisma.user.findFirst({
    where: { globalRole: 'SUPER_ADMIN' },
    orderBy: { createdAt: 'asc' },
    select: { id: true }
  });
  if (!admin) throw new MissingSuperAdminError();
  return admin.id;
}

interface PlannedItem {
  config: DefaultTemplateConfig;
  action: SeedAction;
  buffer: Buffer;
  hash: string;
  existingId?: string;
}

export async function seedDefaultDocumentTemplates(
  options: SeedOptions,
  log: (message: string) => void = console.log
): Promise<SeedReport> {
  const report: SeedReport = { created: [], skipped: [], refreshed: [], errors: [] };
  const plan: PlannedItem[] = [];

  // Phase 1 : décider, sans rien écrire.
  for (const config of DEFAULT_TEMPLATES) {
    try {
      const filePath = await findShippedFile(config);
      if (!filePath) throw new Error(`fichier livré introuvable (${config.legacyFilename})`);
      const buffer = await fs.readFile(filePath);
      const hash = createHash('sha256').update(buffer).digest('hex');
      const existing = await prisma.documentTemplate.findFirst({
        where: {
          tenant_id: null,
          doc_type: config.type,
          is_default: true,
          status: DocumentTemplateStatus.ACTIVE
        },
        select: { id: true, tenant_id: true, is_default: true, file_hash_sha256: true }
      });
      const previous = [
        ...(PREVIOUS_SHIPPED_HASHES[config.legacyFilename] ?? []),
        ...(PREVIOUS_SHIPPED_HASHES[config.filename] ?? [])
      ];
      const action = decideSeedAction(existing, hash, previous, options);
      plan.push({ config, action, buffer, hash, existingId: existing?.id });
    } catch (error) {
      report.errors.push(config.type);
      log(`Erreur pour ${config.type} : ${errMsg(error)}`);
    }
  }

  // Le créateur n'est exigé que si au moins un modèle doit être créé ; échec avant toute écriture.
  let creatorId: string | null = null;
  if (plan.some(item => item.action === 'CREATE')) {
    creatorId = await findCreatorId();
  }

  // Phase 2 : écrire.
  for (const item of plan) {
    const { config, action } = item;
    try {
      if (action === 'SKIP_EXISTS') {
        log(`Ignoré ${config.type} : un modèle global par défaut actif existe déjà (non modifié).`);
        report.skipped.push(config.type);
      } else if (action === 'SKIP_UP_TO_DATE') {
        log(`Ignoré ${config.type} : modèle déjà à jour.`);
        report.skipped.push(config.type);
      } else if (action === 'SKIP_CUSTOM') {
        log(`Ignoré ${config.type} : modèle personnalisé, laissé intact (--force avec --refresh pour le remplacer).`);
        report.skipped.push(config.type);
      } else if (action === 'REFRESH' && item.existingId) {
        const storedFilename = `${config.type}_${Date.now()}.docx`;
        const storageDir = path.join(getTemplatesWriteDir(), 'default');
        await fs.mkdir(storageDir, { recursive: true });
        const storagePath = path.join(storageDir, storedFilename);
        await fs.writeFile(storagePath, item.buffer);
        let placeholders: string[] = [];
        try {
          placeholders = await extractPlaceholders(storagePath);
        } catch {
          // un modèle sans champ reste utilisable
        }
        await prisma.documentTemplate.update({
          where: { id: item.existingId },
          data: {
            stored_filename: storedFilename,
            storage_path: storagePath,
            file_size: item.buffer.length,
            file_hash_sha256: item.hash,
            placeholders,
            version: { increment: 1 }
          }
        });
        log(`Rafraîchi ${config.type} : fichier livré remplacé.`);
        report.refreshed.push(config.type);
      } else if (action === 'CREATE' && creatorId) {
        const template = await uploadTemplate(null, config.type, item.buffer, config.filename, config.name, creatorId);
        await prisma.documentTemplate.updateMany({
          where: { tenant_id: null, doc_type: config.type, is_default: true, id: { not: template.id } },
          data: { is_default: false }
        });
        await prisma.documentTemplate.update({
          where: { id: template.id },
          data: { is_default: true, status: DocumentTemplateStatus.ACTIVE }
        });
        log(`Créé ${config.type} : modèle global par défaut.`);
        report.created.push(config.type);
      }
    } catch (error) {
      report.errors.push(config.type);
      log(`Erreur pour ${config.type} : ${errMsg(error)}`);
    }
  }

  log(
    `Bilan : ${report.created.length} créé(s), ${report.skipped.length} ignoré(s), ` +
      `${report.refreshed.length} rafraîchi(s), ${report.errors.length} en erreur.`
  );
  return report;
}

export interface EnsureTenantTemplatesOptions {
  /** Super-administrateur acteur ; sinon le plus ancien SUPER_ADMIN. */
  creatorUserId?: string;
  /** N'écrit rien : liste seulement les types qui seraient créés. */
  dryRun?: boolean;
}

export interface EnsureTenantTemplatesReport {
  created: DocumentType[];
  skipped: DocumentType[];
  errors: DocumentType[];
}

/**
 * Dote une agence d'un modèle par défaut actif pour chaque document locatif
 * livré. Idempotent : un type pour lequel l'agence a déjà une ligne (même
 * supprimée) n'est jamais touché. Une erreur sur un type est journalisée et
 * les autres types continuent. Toute lecture/écriture est filtrée par `tenantId`.
 */
export async function ensureTenantDefaultDocumentTemplates(
  tenantId: string,
  options: EnsureTenantTemplatesOptions = {}
): Promise<EnsureTenantTemplatesReport> {
  const report: EnsureTenantTemplatesReport = { created: [], skipped: [], errors: [] };
  let creatorId: string | null = options.creatorUserId ?? null;

  for (const config of DEFAULT_TEMPLATES) {
    try {
      const existing = await prisma.documentTemplate.count({
        // Toute ligne compte, même supprimée : une agence qui a retiré son
        // modèle a fait un choix, le rattrapage ne le recrée pas.
        where: { tenant_id: tenantId, doc_type: config.type }
      });
      if (existing > 0) {
        report.skipped.push(config.type);
        continue;
      }
      if (options.dryRun) {
        report.created.push(config.type);
        continue;
      }
      const filePath = await findShippedFile(config);
      if (!filePath) throw new Error(`fichier livré introuvable (${config.legacyFilename})`);
      const buffer = await fs.readFile(filePath);
      if (!creatorId) creatorId = await findCreatorId();
      const template = await uploadTemplate(tenantId, config.type, buffer, config.filename, config.name, creatorId);
      await prisma.documentTemplate.updateMany({
        where: { tenant_id: tenantId, doc_type: config.type, is_default: true, id: { not: template.id } },
        data: { is_default: false }
      });
      await prisma.documentTemplate.update({
        where: { id: template.id, tenant_id: tenantId },
        data: { is_default: true, status: DocumentTemplateStatus.ACTIVE }
      });
      report.created.push(config.type);
    } catch (error) {
      report.errors.push(config.type);
      logger.warn("Modèles par défaut de l'agence : échec pour un type", {
        tenantId,
        docType: config.type,
        error: errMsg(error)
      });
    }
  }
  return report;
}
