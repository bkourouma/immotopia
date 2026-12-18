/**
 * Générateur de documents : génération, historique, téléchargement et annulation.
 *
 * Isolation multi-tenant : `tenantId` et `userId` viennent TOUJOURS de la requête authentifiée
 * (`GeneratorActor`), jamais du corps. Chaque lecture ou écriture de `GeneratedDocument` porte
 * `tenantId` dans son `where`, identifiant compris ; une entité choisie est relue en base avec le
 * filtre d'agence (`resolveEntities`) avant d'être utilisée.
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import { Prisma } from '@prisma/client';
import { t } from '../../i18n';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../middleware/error-middleware';
import { prisma } from '../../utils/database';
import { logger } from '../../utils/logger';
import { propertyTenantWhere } from '../../utils/property-tenant-guard';
import {
  getGeneratedDocumentDir,
  getGeneratedDocumentsDir,
  getLegacyGeneratedDocumentsDir,
  isInsideDir
} from '../../utils/assets-paths';
import { logAuditEvent } from '../audit-service';
import { calculateHash } from '../docx-renderer';
import { hasPermission } from '../permission-service';
import { withDocumentNumberLock } from '../document-number-lock';
import { renderEngineDocument } from './engine';
import { resolveEntities } from './entity-resolvers';
import { buildGeneratorContext } from './prefill';
import { getDefinition } from './registry';
import { validateGenerateInput } from './validation';
import { prepareBuiltinDocument, stampGeneratedNumber, type PreparedFile } from './builtin-delegate';
import type { DocumentDefinition, GenerateRequest, GenerateResponse, GeneratorActor, ResolvedEntities } from './types';

const NUMBER_PREFIX = 'DG';
const MAX_TITLE_LENGTH = 200;
/** Sous-dossier du stockage privé des documents générés (`<agence>/generated-documents/AAAA/MM`). */
const STORAGE_FOLDER = 'generated-documents';
const MIME_BY_FORMAT: Record<'pdf' | 'docx', string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
};

type Format = 'pdf' | 'docx';

/** Chemin d'API (relatif à la base du client HTTP, comme `/tenants/:tid/documents/:id/download`). */
export function buildDownloadUrl(tenantId: string, id: string): string {
  return `/tenants/${tenantId}/document-generator/history/${id}/download`;
}

/** Re-vérifie la permission propre au type : la permission du module ne suffit jamais. */
export async function assertCanUseType(actor: GeneratorActor, def: DocumentDefinition): Promise<void> {
  const allowed = await hasPermission(actor.userId, def.requiredPermission, actor.tenantId);
  if (!allowed) {
    throw new ForbiddenError(t("Vous n'avez pas les droits nécessaires pour effectuer cette action."));
  }
}

// ---------------------------------------------------------------------------
// Numérotation
// ---------------------------------------------------------------------------

export function formatGeneratedNumber(year: number, sequence: number): string {
  return `${NUMBER_PREFIX}-${year}-${String(sequence).padStart(4, '0')}`;
}

/**
 * Prochain numéro de l'année pour l'agence : plus grand suffixe existant + 1, annulés (VOID)
 * compris, de sorte qu'un numéro n'est jamais réutilisé. À appeler DANS la section critique.
 *
 * Le tri lexicographique de `number` est faux au-delà de 9999 (`DG-2026-10000` < `DG-2026-9999`) :
 * un `findFirst … orderBy number desc` renverrait le mauvais maximum. Le maximum est donc calculé
 * numériquement en SQL (une seule ligne lue, aucune ligne chargée en mémoire). La requête est
 * paramétrée et filtrée par `tenant_id`, appuyée par l'unique (tenant_id, number). Le remplissage
 * minimal à 4 chiffres est conservé par `formatGeneratedNumber`.
 */
async function nextGeneratedNumber(tenantId: string, year: number): Promise<string> {
  const prefix = `${NUMBER_PREFIX}-${year}-`;
  const rows = await prisma.$queryRaw<Array<{ max: bigint | number | string | null }>>(Prisma.sql`
    SELECT MAX(
      CASE WHEN substring("number" FROM CAST(${prefix.length + 1} AS integer)) ~ '^[0-9]{1,15}$'
        THEN substring("number" FROM CAST(${prefix.length + 1} AS integer))::bigint END
    ) AS max
    FROM "generated_documents"
    WHERE "tenant_id" = ${tenantId} AND "number" LIKE ${`${prefix}%`}
  `);
  const raw = rows[0]?.max;
  const max = raw === null || raw === undefined ? 0 : Number(raw);
  return formatGeneratedNumber(year, (Number.isFinite(max) ? max : 0) + 1);
}

/** Violation d'unicité Prisma (P2002) sur (tenantId, number) : numéro pris entre le calcul et l'écriture. */
function isNumberCollision(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { code, meta } = error as { code?: unknown; meta?: { target?: unknown } };
  if (code !== 'P2002') return false;
  const target = meta?.target;
  if (target === undefined || target === null) return true;
  const fields = Array.isArray(target) ? target.map(String) : [String(target)];
  return fields.some(field => field.includes('number'));
}

/**
 * Supprime la ligne RentalDocument créée par `prepareBuiltinDocument` quand la ligne d'historique
 * n'a pas pu être écrite. Seule la ligne (filtrée par agence) est supprimée : son fichier physique
 * est référencé par chemin et reste régi par le garde commun du service documentaire, qui ne doit
 * pas être contourné. L'échec du nettoyage est journalisé sans masquer l'erreur d'origine.
 */
async function removeOrphanRentalDocument(tenantId: string, file: PreparedFile): Promise<void> {
  if (!file.rentalDocumentId) return;
  try {
    await prisma.rentalDocument.deleteMany({ where: { id: file.rentalDocumentId, tenant_id: tenantId } });
  } catch (cleanupError) {
    logger.error('Générateur de documents : RentalDocument orphelin non supprimé', {
      tenantId,
      rentalDocumentId: file.rentalDocumentId,
      error: cleanupError instanceof Error ? cleanupError.message : cleanupError
    });
  }
}

// ---------------------------------------------------------------------------
// Génération
// ---------------------------------------------------------------------------

interface LinkIds {
  propertyId?: string;
  leaseId?: string;
  contactId?: string;
  ownerId?: string;
}

const asId = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);

/** Rattachements d'historique déduits des entités déjà relues dans l'agence (jamais du corps). */
function deriveLinks(def: DocumentDefinition, resolved: ResolvedEntities): LinkIds {
  const links: LinkIds = {};
  for (const step of def.steps) {
    if (step.kind !== 'entity') continue;
    const entity = resolved[step.key];
    if (!entity) continue;
    switch (entity.kind) {
      case 'property':
        links.propertyId ??= entity.id;
        break;
      case 'lease':
        links.leaseId ??= entity.id;
        links.propertyId ??= asId(entity.record.property_id);
        break;
      case 'contact':
        links.contactId ??= entity.id;
        break;
      case 'owner':
        links.ownerId ??= entity.id;
        break;
      case 'maintenanceTicket':
        links.propertyId ??= asId(entity.record.property_id);
        links.leaseId ??= asId(entity.record.lease_id);
        break;
      default:
        break;
    }
  }
  return links;
}

function cleanTitle(title: unknown): string | undefined {
  if (title === undefined || title === null) return undefined;
  if (typeof title !== 'string') throw new BadRequestError(t('Titre invalide.'));
  const trimmed = title.trim();
  if (trimmed.length > MAX_TITLE_LENGTH) {
    throw new BadRequestError(t('Le titre ne doit pas dépasser {{max}} caractères.', { max: MAX_TITLE_LENGTH }));
  }
  return trimmed || undefined;
}

/**
 * Génère un document d'un type du catalogue.
 *
 * 1. type connu (404) puis permission propre au type re-vérifiée (403) ;
 * 2. validation des entités et des valeurs (400) ;
 * 3. entités relues dans l'agence (NotFoundError pour une référence d'une autre agence) ;
 * 4. numéro + fichier + ligne d'historique dans une même section critique par agence et par année.
 */
export async function generateDocumentForType(
  actor: GeneratorActor,
  input: GenerateRequest
): Promise<GenerateResponse> {
  const { tenantId, userId } = actor;
  const def = getDefinition(input.typeKey);
  await assertCanUseType(actor, def);

  const { entities, values, format } = validateGenerateInput(
    def,
    { entities: input.entities, values: input.values },
    input.format
  );
  // Le titre vient du corps de la requête ; à défaut, du champ `title` facultatif du formulaire d'options.
  const requestedTitle = cleanTitle(input.title ?? values.title);

  // Aucune entité n'est utilisée avant d'avoir été relue avec le filtre d'agence.
  const resolved = await resolveEntities(tenantId, def, entities);

  let produce: (number: string, date: Date) => Promise<PreparedFile>;
  if (def.source === 'engine') {
    const ctx = await buildGeneratorContext(tenantId, resolved, actor);
    const scope = { values, ...ctx };
    const template = def.template;
    produce = async (number, date) => {
      const rendered = await renderEngineDocument({
        template,
        scope,
        format,
        tenantId,
        number,
        date,
        titleOverride: requestedTitle
      });
      const dir = getGeneratedDocumentDir(tenantId, STORAGE_FOLDER, date.getFullYear(), date.getMonth() + 1);
      await fs.mkdir(dir, { recursive: true });
      // Nom fabriqué côté serveur à partir du numéro (jamais d'une valeur utilisateur).
      const filePath = path.join(dir, `${number}.${rendered.extension}`);
      await fs.writeFile(filePath, rendered.buffer);
      return {
        title: rendered.title,
        mimeType: rendered.mimeType,
        filePath,
        fileHash: calculateHash(rendered.buffer),
        fileSize: rendered.buffer.length,
        ownsFile: true
      };
    };
  } else {
    if (format !== 'docx') throw new BadRequestError(t('Ce type de document n’est pas disponible au format demandé.'));
    // Le document locatif est produit avant la section critique : elle ne garde que « numéro + ligne ».
    const prepared = await prepareBuiltinDocument({ actor, def, resolved, values, title: requestedTitle });
    // Le numéro DG n'existe qu'une fois réservé : une COPIE du fichier le porte (l'original du
    // RentalDocument reste intact) ; sans copie possible, l'original est référencé comme avant.
    produce = async (number, date) => {
      const dir = getGeneratedDocumentDir(tenantId, STORAGE_FOLDER, date.getFullYear(), date.getMonth() + 1);
      return stampGeneratedNumber(prepared, number, path.join(dir, `${number}.docx`));
    };
  }

  const links = deriveLinks(def, resolved);
  const entityIds = Object.fromEntries(Object.entries(resolved).map(([key, entity]) => [key, entity.id]));

  const now = new Date();
  const year = now.getFullYear();
  const row = await withDocumentNumberLock(`generated-document:${tenantId}:${year}`, async () => {
    // Deux tentatives au plus : une collision (tenantId, number) relance le calcul du numéro.
    for (let attempt = 1; ; attempt++) {
      const number = await nextGeneratedNumber(tenantId, year);
      const file = await produce(number, now);
      try {
        return await prisma.generatedDocument.create({
          data: {
            tenantId,
            typeKey: def.key,
            categoryKey: def.categoryKey,
            number,
            title: file.title,
            format,
            mimeType: file.mimeType,
            filePath: file.filePath,
            fileHash: file.fileHash,
            fileSize: file.fileSize,
            propertyId: links.propertyId,
            leaseId: links.leaseId,
            contactId: links.contactId,
            ownerId: links.ownerId,
            rentalDocumentId: file.rentalDocumentId,
            entities: entityIds as Prisma.InputJsonValue,
            values: values as Prisma.InputJsonValue,
            createdByUserId: userId
          },
          select: { id: true, number: true, title: true, format: true }
        });
      } catch (error) {
        // Seul un fichier écrit par CETTE génération est supprimé ; celui d'un RentalDocument reste.
        if (file.ownsFile) {
          await fs.unlink(file.filePath).catch(unlinkError => {
            logger.error('Générateur de documents : fichier orphelin non supprimé', {
              tenantId,
              number,
              error: unlinkError instanceof Error ? unlinkError.message : unlinkError
            });
          });
        }
        const collision = isNumberCollision(error);
        if (collision && attempt < 2) continue;
        // Chemin builtin : le `produce` renvoie toujours le même document préparé, donc le
        // RentalDocument n'est nettoyé qu'à l'échec définitif (jamais entre deux tentatives).
        await removeOrphanRentalDocument(tenantId, file);
        if (collision) {
          throw new ConflictError(t('Le numéro du document est déjà utilisé. Veuillez réessayer.'));
        }
        throw error;
      }
    }
  });

  logAuditEvent({
    actorUserId: userId,
    tenantId,
    actionKey: 'DOCUMENT_GENERATED',
    entityType: 'GENERATED_DOCUMENT',
    entityId: row.id,
    payload: { typeKey: def.key, number: row.number, format: row.format, source: def.source }
  });

  return {
    id: row.id,
    number: row.number,
    title: row.title,
    format: row.format as Format,
    downloadUrl: buildDownloadUrl(tenantId, row.id)
  };
}

// ---------------------------------------------------------------------------
// Historique
// ---------------------------------------------------------------------------

export interface HistoryQuery {
  /** Types que l'utilisateur a le droit de voir : tout autre type est invisible. */
  typeKeys: string[];
  /** Types que l'utilisateur peut annuler (sert à `canVoid` de chaque ligne). */
  voidableTypeKeys: string[];
  typeKey?: string;
  propertyId?: string;
  page: number;
  pageSize: number;
}

export interface HistoryItem {
  id: string;
  typeKey: string;
  categoryKey: string;
  number: string;
  title: string;
  format: string;
  status: string;
  voidedAt: Date | null;
  propertyId: string | null;
  /** Intitulé du bien rattaché (relu dans l'agence), sinon null. */
  propertyLabel: string | null;
  leaseId: string | null;
  contactId: string | null;
  ownerId: string | null;
  /** Vrai si l'utilisateur peut annuler ce document (type annulable). */
  canVoid: boolean;
  createdAt: Date;
  createdBy: { id: string; fullName: string | null } | null;
  downloadUrl: string;
}

export interface HistoryPage {
  items: HistoryItem[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** Documents de l'agence, VOID compris (le front les grise), restreints aux types permis. */
export async function listGeneratedDocuments(tenantId: string, query: HistoryQuery): Promise<HistoryPage> {
  const { page, pageSize } = query;
  const empty: HistoryPage = { items: [], page, pageSize, total: 0, totalPages: 0 };
  if (query.typeKey && !query.typeKeys.includes(query.typeKey)) return empty;
  if (query.typeKeys.length === 0) return empty;

  const where: Prisma.GeneratedDocumentWhereInput = {
    tenantId,
    typeKey: query.typeKey ? query.typeKey : { in: query.typeKeys },
    ...(query.propertyId ? { propertyId: query.propertyId } : {})
  };

  const [total, rows] = await Promise.all([
    prisma.generatedDocument.count({ where }),
    prisma.generatedDocument.findMany({
      where,
      select: {
        id: true,
        typeKey: true,
        categoryKey: true,
        number: true,
        title: true,
        format: true,
        status: true,
        voidedAt: true,
        propertyId: true,
        leaseId: true,
        contactId: true,
        ownerId: true,
        createdAt: true,
        createdBy: { select: { id: true, fullName: true } }
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize
    })
  ]);

  // Intitulés des biens de la page : UNE requête filtrée par agence (jamais d'id seul).
  const propertyIds = [...new Set(rows.map(row => row.propertyId).filter((id): id is string => !!id))];
  const properties =
    propertyIds.length > 0
      ? await prisma.property.findMany({
          where: { ...propertyTenantWhere(tenantId), id: { in: propertyIds } },
          select: { id: true, title: true }
        })
      : [];
  const titleById = new Map(properties.map(property => [property.id, property.title]));

  return {
    items: rows.map(row => ({
      ...row,
      propertyLabel: row.propertyId ? (titleById.get(row.propertyId) ?? null) : null,
      canVoid: (query.voidableTypeKeys ?? []).includes(row.typeKey),
      downloadUrl: buildDownloadUrl(tenantId, row.id)
    })),
    page,
    pageSize,
    total,
    totalPages: Math.ceil(total / pageSize)
  };
}

const notFound = () => new NotFoundError(t('Document introuvable.'));

/** Relit un document de l'agence ; absent, d'une autre agence ou de type non permis : même 404. */
async function findOwnDocument(tenantId: string, id: string, allowedTypeKeys: string[]) {
  const row = await prisma.generatedDocument.findFirst({
    where: { id, tenantId },
    select: {
      id: true,
      typeKey: true,
      number: true,
      format: true,
      mimeType: true,
      filePath: true,
      status: true,
      voidedAt: true
    }
  });
  if (!row || !allowedTypeKeys.includes(row.typeKey)) throw notFound();
  return row;
}

// ---------------------------------------------------------------------------
// Téléchargement
// ---------------------------------------------------------------------------

export async function getGeneratedDocumentFile(
  tenantId: string,
  id: string,
  allowedTypeKeys: string[]
): Promise<{ buffer: Buffer; mimeType: string; filename: string }> {
  const row = await findOwnDocument(tenantId, id, allowedTypeKeys);
  if (!row.filePath) throw new NotFoundError(t('Fichier du document introuvable.'));

  // Même garde que `getDocumentFile` : volume des fichiers ou ancien dossier `assets/generated_documents`.
  const resolvedPath = path.resolve(row.filePath);
  if (
    !isInsideDir(resolvedPath, getGeneratedDocumentsDir()) &&
    !isInsideDir(resolvedPath, getLegacyGeneratedDocumentsDir())
  ) {
    throw new BadRequestError(t('Fichier du document invalide.'));
  }

  const buffer = await fs.readFile(resolvedPath);
  return {
    buffer,
    mimeType: row.mimeType || MIME_BY_FORMAT[row.format as Format] || 'application/octet-stream',
    filename: `${row.number}.${row.format === 'pdf' ? 'pdf' : 'docx'}`
  };
}

// ---------------------------------------------------------------------------
// Annulation
// ---------------------------------------------------------------------------

/**
 * Passe le document à VOID. Jamais de suppression de la ligne ni du fichier (le fichier d'un
 * RentalDocument lié reste intact). Déjà VOID : idempotent, rien n'est réécrit.
 */
export async function voidGeneratedDocument(
  actor: GeneratorActor,
  id: string,
  typeKeys: { viewable: string[]; voidable: string[] }
): Promise<{ id: string; status: string; voidedAt: Date | null }> {
  const { tenantId, userId } = actor;
  // Document absent, d'une autre agence ou d'un type non lisible : 404 (rien n'est révélé).
  const row = await findOwnDocument(tenantId, id, typeKeys.viewable);
  // Document visible mais type non annulable : 403 (l'utilisateur le voit déjà, un 404 serait
  // trompeur). Contrôle AVANT toute écriture, y compris pour un document déjà VOID.
  if (!typeKeys.voidable.includes(row.typeKey)) {
    throw new ForbiddenError(t("Vous n'avez pas les droits nécessaires pour effectuer cette action."));
  }
  if (row.status === 'VOID') return { id: row.id, status: row.status, voidedAt: row.voidedAt };

  const voidedAt = new Date();
  const { count } = await prisma.generatedDocument.updateMany({
    where: { id: row.id, tenantId, status: 'FINAL' },
    data: { status: 'VOID', voidedAt }
  });

  if (count > 0) {
    logAuditEvent({
      actorUserId: userId,
      tenantId,
      actionKey: 'DOCUMENT_VOIDED',
      entityType: 'GENERATED_DOCUMENT',
      entityId: row.id,
      payload: { typeKey: row.typeKey }
    });
  }
  return { id: row.id, status: 'VOID', voidedAt };
}
