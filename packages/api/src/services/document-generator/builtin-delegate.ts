/**
 * Générateur de documents : types `source: 'builtin-docx-template'`.
 *
 * Délègue au service DOCX existant (`document-generation-service`) EXACTEMENT comme
 * `document-generation-controller` : le RentalDocument est créé par ce service, avec sa
 * propre numérotation et son propre fichier. Ce module n'écrit PAS la ligne `GeneratedDocument` :
 * il renvoie un `PreparedFile` que `generated-document-service` enregistre dans la section
 * critique de numérotation DG-AAAA-NNNN (évite une dépendance circulaire entre les deux modules).
 * Le fichier du RentalDocument est référencé, jamais copié, déplacé ni supprimé.
 */

import type { DocumentType } from '@prisma/client';
import { t } from '../../i18n';
import { BadRequestError, NotFoundError } from '../../middleware/error-middleware';
import { calculateHash } from '../docx-renderer';
import { generateDocument, getDocumentFile, resolveLeaseDocumentType } from '../document-generation-service';
import type { BuiltinDocxDefinition, DocumentDefinition, GeneratorActor, ResolvedEntities } from './types';

const DOCX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Fichier prêt à être référencé par une ligne `GeneratedDocument`. */
export interface PreparedFile {
  title: string;
  mimeType: string;
  filePath: string;
  fileHash: string;
  fileSize: number;
  /** Présent pour un type builtin : id du RentalDocument créé en parallèle. */
  rentalDocumentId?: string;
  /** Vrai si le fichier a été écrit par cette génération (donc supprimable si l'insertion échoue). */
  ownsFile: boolean;
}

export interface PrepareBuiltinArgs {
  actor: GeneratorActor;
  def: DocumentDefinition;
  /** Entités DÉJÀ relues dans l'agence (`resolveEntities`). */
  resolved: ResolvedEntities;
  /** Valeurs DÉJÀ validées contre la définition. */
  values: Record<string, unknown>;
  title?: string;
}

function uuidValue(values: Record<string, unknown>, fieldKey: string | undefined, label: string): string | undefined {
  if (!fieldKey) return undefined;
  const value = values[fieldKey];
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
    throw new BadRequestError(t('Identifiant invalide : {{label}}.', { label }));
  }
  return value;
}

function dateValue(values: Record<string, unknown>, fieldKey: string | undefined): Date | undefined {
  if (!fieldKey) return undefined;
  const value = values[fieldKey];
  if (value === undefined || value === null || value === '') return undefined;
  const date = typeof value === 'string' ? new Date(value) : new Date(Number.NaN);
  if (Number.isNaN(date.getTime())) {
    throw new BadRequestError(t('Les dates de début et de fin du relevé sont invalides'));
  }
  return date;
}

export async function prepareBuiltinDocument(args: PrepareBuiltinArgs): Promise<PreparedFile> {
  const { actor, resolved, values } = args;
  if (args.def.source !== 'builtin-docx-template') {
    throw new Error('prepareBuiltinDocument : définition non builtin.');
  }
  const def: BuiltinDocxDefinition = args.def;
  const { builtin } = def;
  const { tenantId, userId } = actor;

  const lease = resolved[builtin.leaseStepKey];
  if (!lease) throw new BadRequestError(t('Le bail est obligatoire pour ce document.'));
  const leaseId = lease.id;

  const params = builtin.params ?? {};
  const templateId = uuidValue(values, params.templateId, 'modèle');
  const installmentId = uuidValue(values, params.installmentId, 'échéance');
  const startDate = dateValue(values, params.startDate);
  const endDate = dateValue(values, params.endDate);

  const additionalParams: { installmentId?: string; startDate?: Date; endDate?: Date } = {};
  if (installmentId) additionalParams.installmentId = installmentId;
  if (builtin.docType === 'RENT_STATEMENT') {
    if (!startDate || !endDate) {
      throw new BadRequestError(t('Les dates de début et de fin sont requises pour le relevé de loyer'));
    }
    if (endDate < startDate) {
      throw new BadRequestError(t('La date de fin du relevé doit être postérieure ou égale à la date de début'));
    }
    additionalParams.startDate = startDate;
    additionalParams.endDate = endDate;
  } else if (startDate && endDate) {
    additionalParams.startDate = startDate;
    additionalParams.endDate = endDate;
  }

  const docType: DocumentType =
    builtin.docType === 'LEASE_CONTRACT'
      ? await resolveLeaseDocumentType(tenantId, leaseId)
      : (builtin.docType as DocumentType);

  const document = await generateDocument(
    tenantId,
    docType,
    leaseId,
    templateId,
    Object.keys(additionalParams).length > 0 ? additionalParams : undefined,
    userId,
    { title: args.title }
  );
  if (!document.file_path) throw new NotFoundError(t('Fichier du document introuvable.'));

  // Relu par le service existant (même garde de chemin, même filtre d'agence) : hash et taille.
  const buffer = await getDocumentFile(tenantId, document.id);
  return {
    title: args.title || document.title || t(def.label),
    mimeType: DOCX_MIME_TYPE,
    filePath: document.file_path,
    fileHash: calculateHash(buffer),
    fileSize: buffer.length,
    rentalDocumentId: document.id,
    ownsFile: false
  };
}
