/**
 * Export du dossier d'un bail en archive ZIP — spec 053, contracts.md §7.
 *
 * `prepareLeaseDossierExport` fait TOUTES les validations et lit TOUTES les
 * métadonnées avant le moindre octet (bail de l'agence, limites, droit
 * contentieux) ; `pipeTo` ne fait plus que lire les fichiers, un à la fois, et
 * les écrire dans l'archive (`archiver`, flux). Le contrôleur pose les en-têtes.
 *
 * Garanties :
 *   - toute requête porte `tenant_id`/`tenantId` ET le bail ;
 *   - sans `RENTAL_LITIGATION_VIEW`, les pièces et documents du contentieux
 *     sont filtrés DANS LA REQUÊTE (jamais lus, jamais comptés, jamais nommés
 *     au sommaire, pas de `08-procedure/`) ;
 *   - les fichiers sortent UNIQUEMENT de `getLeaseAttachmentFile` (fichiers
 *     privés) ; aucun fichier temporaire, aucun chemin disque dans l'archive ;
 *   - noms d'entrées dérivés du type et du numéro du document, assainis
 *     (`safeEntryName`), jamais d'un titre ou d'un nom de fichier saisi ;
 *   - SHA-256 calculé sur les octets réellement écrits ; le sommaire est écrit
 *     EN DERNIER ;
 *   - 500 Mo et 2000 fichiers au plus (413), plus un garde-fou sur les octets lus ;
 *   - un fichier de plus de `DOSSIER_MAX_FILE_BYTES` n'est jamais lu en mémoire : contrôlé sur
 *     `size_bytes` (colonne), puis sur la taille réelle du fichier (stat) AVANT la lecture ; il est
 *     listé « non inclus » au sommaire avec sa raison ;
 *   - journal d'audit : au-delà de `DOSSIER_MAX_JOURNAL_ROWS` lignes, les plus RÉCENTES sont gardées
 *     (remises en ordre chronologique) et le sommaire le dit.
 *
 * Photos des états des lieux : non incluses (dit au sommaire). Journal d'audit :
 * clé dédiée `RENTAL_LEASE_DOSSIER_EXPORTED`, charge utile sans donnée personnelle.
 */
import archiver from 'archiver';
import { createHash } from 'crypto';
import { promises as fsp } from 'fs';
import * as path from 'path';
import type { Writable } from 'stream';
import { z } from 'zod';
import type { DocumentType, Prisma } from '@prisma/client';
import { AppError, NotFoundError } from '../../../middleware/error-middleware';
import { hasPermission } from '../../../services/permission-service';
import { logAuditEvent } from '../../../services/audit-service';
import { CSV_BOM, csvLine } from '../../../services/tenant-data-export/csv';
import { AuditActionKey } from '../../../types/audit-types';
import { prisma } from '../../../utils/database';
import { logger } from '../../../utils/logger';
import { getGeneratedDocumentsDir, getLegacyGeneratedDocumentsDir, isInsideDir } from '../../../utils/assets-paths';
import { privateUploadPath, privateUploadReadRoots } from '../../files/private-files';
import { ATTACHMENTS_FOLDER, getLeaseAttachmentFile } from '../attachments';
import { loadLeaseRefs } from '../exit/exit-dto';
import { buildSummaryCsv, buildSummaryPdf, type DossierSummaryModel, type SummaryEntry } from './dossier-summary-pdf';

// ---------------------------------------------------------------------------
// Constantes
// ---------------------------------------------------------------------------

export const DOSSIER_MAX_TOTAL_BYTES = 500 * 1024 * 1024;
export const DOSSIER_MAX_FILES = 2000;
/** Taille maximale d'un fichier de l'archive : au-delà il est listé « non inclus », jamais lu en mémoire. */
export const DOSSIER_MAX_FILE_BYTES = 100 * 1024 * 1024;
/** Lignes du journal d'audit exportées au plus. */
export const DOSSIER_MAX_JOURNAL_ROWS = 5000;
export const DOSSIER_TOO_LARGE_CODE = 'DOSSIER_TOO_LARGE';
export const LITIGATION_VIEW = 'RENTAL_LITIGATION_VIEW';

const TOO_LARGE_MESSAGE =
  'Le dossier dépasse la taille maximale exportable (500 Mo). Exportez les pièces par lots ou contactez le support.';
const TOO_MANY_MESSAGE = `Le dossier contient trop de fichiers (plus de ${DOSSIER_MAX_FILES}). Exportez les pièces par lots ou contactez le support.`;
const MSG_LEASE = 'Bail introuvable.';
const MISSING_REMARK = 'fichier introuvable';

const megabytes = (bytes: number): string => (bytes / (1024 * 1024)).toFixed(1).replace('.', ',');

/** Raison affichée au sommaire pour un fichier laissé hors de l'archive. */
const tooBigRemark = (bytes: number): string =>
  `non inclus : fichier trop volumineux (${megabytes(bytes)} Mo, maximum ${megabytes(DOSSIER_MAX_FILE_BYTES)} Mo par fichier)`;

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.docx', '.doc', '.png', '.jpg', '.jpeg', '.tiff', '.gif', '.webp']);
const EXTENSION_BY_MIME: Record<string, string> = {
  'application/pdf': '.pdf',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/tiff': '.tiff',
  'image/gif': '.gif',
  'image/webp': '.webp'
};

/** Documents du contentieux par nature, même sans rattachement à un dossier. */
const LITIGATION_ONLY_TYPES = ['LEGAL_TRANSMITTAL_SLIP', 'LEGAL_CASE_FOLLOWUP_SHEET'];

export type DossierFolder =
  | '01-contrat'
  | '02-avenants'
  | '04-etats-des-lieux'
  | '05-decomptes'
  | '06-courriers'
  | '07-conges'
  | '08-procedure'
  | '09-pieces';

// ---------------------------------------------------------------------------
// Noms d'entrées (purs)
// ---------------------------------------------------------------------------

/** Extension de la liste blanche tirée du nom stocké, sinon du type MIME, sinon `.bin`. */
export function pickExtension(storedName: string | null | undefined, mimeType?: string | null): string {
  const fromName = path.extname((storedName ?? '').split(/[/\\]/).pop() ?? '').toLowerCase();
  if (ALLOWED_EXTENSIONS.has(fromName)) return fromName;
  const fromMime = EXTENSION_BY_MIME[(mimeType ?? '').toLowerCase().trim()];
  return fromMime ?? '.bin';
}

export interface SafeEntryOptions {
  /** Préfixe d'unicité : 7 donne `007-`. */
  index?: number;
  /** Ajoutée seulement si elle est dans la liste blanche, sinon `.bin`. */
  extension?: string;
  maxLength?: number;
}

/**
 * Nom d'UN fichier d'archive (jamais un chemin) : seuls `[A-Za-z0-9._-]`
 * survivent (le reste devient `-`, `/` et `\` compris), pas de `..`, pas de
 * point ou de tiret en tête ou en queue du radical, jamais vide, longueur
 * bornée (120 par défaut), préfixe numérique d'unicité et extension de liste
 * blanche en option.
 */
export function safeEntryName(raw: string, options: SafeEntryOptions = {}): string {
  const maxLength = options.maxLength ?? 120;
  const extension =
    options.extension === undefined
      ? ''
      : ALLOWED_EXTENSIONS.has(options.extension.toLowerCase())
        ? options.extension.toLowerCase()
        : '.bin';
  const prefix =
    options.index === undefined ? '' : `${String(Math.max(0, Math.trunc(options.index))).padStart(3, '0')}-`;
  let base = String(raw ?? '')
    .replace(/[^A-Za-z0-9._-]/gu, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/-{2,}/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '');
  if (!base) base = 'document';
  const room = Math.max(1, maxLength - prefix.length - extension.length);
  base = base.slice(0, room).replace(/[.-]+$/g, '') || 'document';
  return `${prefix}${base}${extension}`;
}

// ---------------------------------------------------------------------------
// Classification (pure)
// ---------------------------------------------------------------------------

export interface ClassifiableDocument {
  origin: string;
  type: string;
  generated_doc_type: string | null;
  notice_id: string | null;
  legal_case_id: string | null;
  legal_case_step_id: string | null;
  payment_plan_id: string | null;
  /** Échéancier chargé : porte-t-il un dossier contentieux ? */
  paymentPlan?: { legalCaseId: string | null } | null;
}

/** Document du contentieux : dossier, étape, échéancier rattaché à un dossier, ou type propre au contentieux. */
export function isLitigationDocument(doc: ClassifiableDocument): boolean {
  return Boolean(
    doc.legal_case_id ||
    doc.legal_case_step_id ||
    (doc.payment_plan_id && doc.paymentPlan?.legalCaseId) ||
    (doc.generated_doc_type && LITIGATION_ONLY_TYPES.includes(doc.generated_doc_type))
  );
}

/**
 * Clause Prisma POSITIVE équivalente à `!isLitigationDocument` (pas de `NOT`
 * sur des colonnes nullables, qui exclurait les lignes à NULL).
 */
export function nonLitigationDocumentWhere(): Prisma.RentalDocumentWhereInput {
  return {
    AND: [
      { legal_case_id: null },
      { legal_case_step_id: null },
      { OR: [{ payment_plan_id: null }, { paymentPlan: { is: { legalCaseId: null } } }] },
      {
        OR: [{ generated_doc_type: null }, { generated_doc_type: { notIn: LITIGATION_ONLY_TYPES as DocumentType[] } }]
      }
    ]
  };
}

const CONTRACT_TYPES = ['LEASE_HABITATION', 'LEASE_COMMERCIAL'];
const ADDENDUM_TYPES = ['RENEWAL_ADDENDUM', 'LEASE_AMENDMENT'];
const STATEMENT_TYPES = ['EXIT_FINAL_STATEMENT', 'DEPOSIT_REFUND_LETTER', 'LEASE_END_CERTIFICATE', 'RENT_STATEMENT'];
const LETTER_TYPES = [
  'LEASE_END_NOTICE',
  'OWNER_END_INSTRUCTION_REQUEST',
  'RENEWAL_PROPOSAL',
  'LANDLORD_REPOSSESSION_NOTICE',
  'NON_RENEWAL_NOTICE',
  'TENANT_NOTICE_ACKNOWLEDGMENT',
  'RENEWAL_REQUEST_RESPONSE',
  'EXIT_INSPECTION_CONVOCATION',
  'PAYMENT_PLAN_AGREEMENT',
  'PAYMENT_FORMAL_NOTICE',
  'TERMINATION_REQUEST_LETTER',
  'VACATE_COMMITMENT'
];

/**
 * Dossier d'archive d'un document du bail. Ordre : contentieux, congé, pièce
 * déposée, puis type du document généré ; le reste (quittances, reçus…) va en
 * « pièces ».
 */
export function classifyDossierDocument(doc: ClassifiableDocument): { folder: DossierFolder; litigation: boolean } {
  if (isLitigationDocument(doc)) return { folder: '08-procedure', litigation: true };
  if (doc.notice_id) return { folder: '07-conges', litigation: false };
  if (doc.origin === 'UPLOADED') return { folder: '09-pieces', litigation: false };
  const generated = doc.generated_doc_type;
  if ((generated && CONTRACT_TYPES.includes(generated)) || (!generated && doc.type === 'LEASE_CONTRACT')) {
    return { folder: '01-contrat', litigation: false };
  }
  if ((generated && ADDENDUM_TYPES.includes(generated)) || (!generated && doc.type === 'LEASE_ADDENDUM')) {
    return { folder: '02-avenants', litigation: false };
  }
  if (generated === 'KEYS_HANDOVER_REPORT') return { folder: '04-etats-des-lieux', litigation: false };
  if ((generated && STATEMENT_TYPES.includes(generated)) || (!generated && doc.type === 'STATEMENT')) {
    return { folder: '05-decomptes', litigation: false };
  }
  if (generated && LETTER_TYPES.includes(generated)) return { folder: '06-courriers', litigation: false };
  return { folder: '09-pieces', litigation: false };
}

// ---------------------------------------------------------------------------
// Données lues avant le flux
// ---------------------------------------------------------------------------

export interface LeaseDossierExportInput {
  tenantId: string;
  leaseId: string;
  actorUserId: string;
  now?: Date;
}

export interface PreparedLeaseDossierExport {
  fileName: string;
  pipeTo(res: Writable): Promise<void>;
}

const DOCUMENT_SELECT = {
  id: true,
  type: true,
  status: true,
  origin: true,
  generated_doc_type: true,
  category: true,
  document_number: true,
  title: true,
  original_filename: true,
  mime_type: true,
  size_bytes: true,
  document_date: true,
  issued_at: true,
  created_at: true,
  notice_id: true,
  legal_case_id: true,
  legal_case_step_id: true,
  payment_plan_id: true,
  // Lus pour mesurer le fichier avant de le lire (jamais écrits dans l'archive ni au sommaire).
  file_path: true,
  file_url: true,
  paymentPlan: { select: { legalCaseId: true } }
} satisfies Prisma.RentalDocumentSelect;

type DocumentRow = Prisma.RentalDocumentGetPayload<{ select: typeof DOCUMENT_SELECT }>;

interface PlannedFile {
  documentId: string;
  folder: DossierFolder;
  stem: string;
  index: number;
  hintExtension: string;
  title: string;
  type: string;
  date: string | null;
  sizeBytes: number | null;
  /** Fichier jugé trop gros d'après `size_bytes` : jamais lu, listé « non inclus ». */
  excludedRemark: string | null;
  /** Emplacements possibles du fichier, tous vérifiés dans les dossiers privés autorisés. */
  candidatePaths: string[];
}

interface PlannedCsv {
  path: string;
  title: string;
  content: string;
}

const day = (value: Date | null | undefined): string => (value ? value.toISOString().slice(0, 10) : '');

function table(header: string[], rows: unknown[][]): string {
  return CSV_BOM + csvLine(header) + rows.map(row => csvLine(row)).join('');
}

const TYPE_LABELS: Record<string, string> = {
  LEASE_HABITATION: 'Contrat de bail',
  LEASE_COMMERCIAL: 'Contrat de bail commercial',
  LEASE_CONTRACT: 'Contrat de bail',
  LEASE_ADDENDUM: 'Avenant',
  RENEWAL_ADDENDUM: 'Avenant de renouvellement',
  LEASE_AMENDMENT: 'Avenant',
  EXIT_FINAL_STATEMENT: 'Décompte de sortie',
  DEPOSIT_REFUND_LETTER: 'Restitution du dépôt',
  LEASE_END_CERTIFICATE: 'Attestation de fin de bail',
  KEYS_HANDOVER_REPORT: 'Remise des clés',
  RENT_RECEIPT: 'Quittance',
  RENT_QUITTANCE: 'Quittance',
  RENT_STATEMENT: 'Relevé',
  STATEMENT: 'Relevé',
  DEPOSIT_RECEIPT: 'Reçu de dépôt'
};

function typeLabel(row: DocumentRow): string {
  const code = row.origin === 'UPLOADED' ? (row.category ?? 'OTHER') : (row.generated_doc_type ?? row.type);
  const label = row.origin === 'UPLOADED' ? `Pièce déposée (${code})` : (TYPE_LABELS[code] ?? code);
  return row.status === 'FINAL' ? label : `${label} [${row.status}]`;
}

function documentStem(row: DocumentRow): string {
  const code = row.origin === 'UPLOADED' ? `PIECE-${row.category ?? 'OTHER'}` : (row.generated_doc_type ?? row.type);
  const parts = [code, row.document_number, row.origin === 'UPLOADED' ? day(row.document_date) : ''];
  return parts.filter(Boolean).join('-');
}

/** Emplacements disque du fichier d'un document, limités aux dossiers privés de CE bail et de CETTE agence. */
function candidatePathsOf(row: DocumentRow, tenantId: string, leaseId: string): string[] {
  if (row.origin === 'UPLOADED') {
    const relative = privateUploadPath(row.file_url, [...ATTACHMENTS_FOLDER, tenantId, leaseId]);
    if (!relative) return [];
    return privateUploadReadRoots()
      .map(root => ({ root: path.resolve(root), absolute: path.resolve(root, relative) }))
      .filter(({ root, absolute }) => absolute.startsWith(root + path.sep))
      .map(({ absolute }) => absolute);
  }
  if (!row.file_path) return [];
  const resolved = path.resolve(row.file_path);
  const allowed = [getGeneratedDocumentsDir(), getLegacyGeneratedDocumentsDir()].some(base =>
    isInsideDir(resolved, path.join(base, tenantId))
  );
  return allowed ? [resolved] : [];
}

/** Taille réelle du fichier (stat, sans le lire) ; `null` si aucun emplacement n'existe. */
async function sizeOnDisk(file: PlannedFile): Promise<number | null> {
  for (const candidate of file.candidatePaths) {
    try {
      return (await fsp.stat(candidate)).size;
    } catch {
      // Emplacement suivant.
    }
  }
  return null;
}

function planFiles(rows: DocumentRow[], tenantId: string, leaseId: string): PlannedFile[] {
  const counters = new Map<DossierFolder, number>();
  const sorted = rows
    .map(row => ({ row, folder: classifyDossierDocument(row).folder }))
    .sort((a, b) => a.folder.localeCompare(b.folder) || a.row.created_at.getTime() - b.row.created_at.getTime());
  return sorted.map(({ row, folder }) => {
    const index = (counters.get(folder) ?? 0) + 1;
    counters.set(folder, index);
    const date = row.document_date ?? row.issued_at ?? row.created_at;
    return {
      documentId: row.id,
      folder,
      stem: documentStem(row),
      index,
      hintExtension: pickExtension(row.original_filename, row.mime_type),
      title: row.title?.trim() || row.document_number || `Document ${index}`,
      type: typeLabel(row),
      date: day(date) || null,
      sizeBytes: row.size_bytes ?? null,
      excludedRemark:
        row.size_bytes != null && row.size_bytes > DOSSIER_MAX_FILE_BYTES ? tooBigRemark(row.size_bytes) : null,
      candidatePaths: candidatePathsOf(row, tenantId, leaseId)
    };
  });
}

function entryPath(file: PlannedFile, extension: string): string {
  return `${file.folder}/${safeEntryName(file.stem, { index: file.index, extension })}`;
}

function describeDeductions(raw: unknown): { text: string; total: string } {
  if (!Array.isArray(raw)) return { text: '', total: '' };
  let cents = 0;
  const parts: string[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const { label, amount } = item as { label?: unknown; amount?: unknown };
    const value = Number(amount);
    if (Number.isFinite(value)) cents += Math.round(value * 100);
    parts.push(`${typeof label === 'string' ? label : ''}: ${String(amount ?? '')}`);
  }
  return { text: parts.join(' | '), total: parts.length > 0 ? (cents / 100).toFixed(2) : '' };
}

interface DossierTables {
  events: PlannedCsv;
  inspections: PlannedCsv;
  exits: PlannedCsv;
  notices: PlannedCsv;
  journal: PlannedCsv;
  /** Vrai si le journal compte plus de lignes que le plafond : seules les plus récentes sont exportées. */
  journalTruncated: boolean;
  litigation: PlannedCsv[];
}

async function loadTables(
  tenantId: string,
  leaseId: string,
  canLitigation: boolean,
  documentIds: string[]
): Promise<DossierTables> {
  const where = { tenantId, leaseId };
  const [events, inspections, exits, notices] = await Promise.all([
    prisma.leaseEvent.findMany({ where, orderBy: { effectiveDate: 'asc' } }),
    prisma.leaseInspection.findMany({
      where,
      select: {
        id: true,
        type: true,
        status: true,
        inspectionDate: true,
        keysCount: true,
        generalComment: true,
        deductions: true,
        _count: { select: { photos: true } }
      },
      orderBy: { inspectionDate: 'asc' }
    }),
    prisma.leaseExit.findMany({
      where,
      select: {
        id: true,
        reason: true,
        status: true,
        openedAt: true,
        completedAt: true,
        keysReturnedAt: true,
        keysCount: true,
        depositRefundDeadline: true,
        finalStatement: true,
        finalBalance: true,
        finalStatementLockedAt: true
      },
      orderBy: { openedAt: 'asc' }
    }),
    prisma.leaseNotice.findMany({
      where,
      select: {
        id: true,
        kind: true,
        status: true,
        reason: true,
        deliveryMethod: true,
        sentAt: true,
        receivedAt: true,
        requestedEffectiveDate: true,
        effectiveDate: true,
        isLate: true,
        notifiedAt: true,
        contestedAt: true,
        withdrawnAt: true
      },
      orderBy: { createdAt: 'asc' }
    })
  ]);

  const litigation = canLitigation ? await loadLitigation(tenantId, leaseId) : null;
  const entityIds = [
    leaseId,
    ...exits.map(e => e.id),
    ...notices.map(n => n.id),
    ...inspections.map(i => i.id),
    ...events.map(e => e.id),
    ...documentIds,
    ...(litigation?.entityIds ?? [])
  ];
  const journal = await loadJournal(tenantId, entityIds, canLitigation);

  return {
    events: {
      path: '03-evenements.csv',
      title: 'Événements du bail',
      content: table(
        [
          'Type',
          'Date d’effet',
          'Loyer précédent',
          'Nouveau loyer',
          'Charges précédentes',
          'Nouvelles charges',
          'Nouvelle fin',
          'Date du congé',
          'Départ',
          'Objet'
        ],
        events.map(e => [
          e.type,
          day(e.effectiveDate),
          e.previousRent,
          e.newRent,
          e.previousCharges,
          e.newCharges,
          day(e.newEndDate),
          day(e.noticeDate),
          day(e.moveOutDate),
          e.summary
        ])
      )
    },
    inspections: {
      path: '04-etats-des-lieux/etats-des-lieux.csv',
      title: 'États des lieux (récapitulatif, photos non incluses)',
      content: table(
        [
          'Type',
          'Date',
          'Statut',
          'Nombre de clés',
          'Commentaire',
          'Retenues',
          'Total des retenues',
          'Photos (non incluses)'
        ],
        inspections.map(i => {
          const deductions = describeDeductions(i.deductions);
          return [
            i.type,
            day(i.inspectionDate),
            i.status,
            i.keysCount,
            i.generalComment,
            deductions.text,
            deductions.total,
            i._count.photos
          ];
        })
      )
    },
    exits: {
      path: '05-decomptes/decomptes-de-sortie.csv',
      title: 'Décomptes de sortie',
      content: table(
        [
          'Motif',
          'Statut',
          'Ouverture',
          'Clôture',
          'Remise des clés',
          'Nombre de clés',
          'Limite de restitution du dépôt',
          'Solde final',
          'Décompte arrêté le',
          'Décompte (JSON)'
        ],
        exits.map(x => [
          x.reason,
          x.status,
          day(x.openedAt),
          day(x.completedAt),
          day(x.keysReturnedAt),
          x.keysCount,
          day(x.depositRefundDeadline),
          x.finalBalance,
          day(x.finalStatementLockedAt),
          x.finalStatement
        ])
      )
    },
    notices: {
      path: '07-conges/conges.csv',
      title: 'Congés et préavis',
      content: table(
        [
          'Nature',
          'Statut',
          'Motif',
          'Mode de remise',
          'Envoyé le',
          'Reçu le',
          'Date d’effet demandée',
          'Date d’effet retenue',
          'Tardif',
          'Notifié le',
          'Contesté le',
          'Retiré le'
        ],
        notices.map(n => [
          n.kind,
          n.status,
          n.reason,
          n.deliveryMethod,
          day(n.sentAt),
          day(n.receivedAt),
          day(n.requestedEffectiveDate),
          day(n.effectiveDate),
          n.isLate ? 'oui' : 'non',
          day(n.notifiedAt),
          day(n.contestedAt),
          day(n.withdrawnAt)
        ])
      )
    },
    journal: { path: '10-journal.csv', title: 'Journal d’audit du bail', content: journal.content },
    journalTruncated: journal.truncated,
    litigation: litigation?.csvs ?? []
  };
}

async function loadLitigation(tenantId: string, leaseId: string): Promise<{ csvs: PlannedCsv[]; entityIds: string[] }> {
  const cases = await prisma.legalCase.findMany({
    where: { tenantId, leaseId },
    select: {
      id: true,
      reference: true,
      reason: true,
      track: true,
      status: true,
      phase: true,
      currentStepCode: true,
      nextDeadline: true,
      outcome: true,
      claimAtOpening: true,
      court: true,
      docketNumber: true,
      openedAt: true,
      closedAt: true
    },
    orderBy: { openedAt: 'asc' }
  });
  const ids = cases.map(c => c.id);
  const byId = new Map(cases.map(c => [c.id, c.reference]));
  const scoped = { tenantId, legalCaseId: { in: ids } };
  const [steps, hearings, costs, plans] =
    ids.length === 0
      ? [[], [], [], []]
      : await Promise.all([
          prisma.legalCaseStep.findMany({
            where: scoped,
            select: {
              id: true,
              legalCaseId: true,
              code: true,
              phase: true,
              position: true,
              status: true,
              dueDate: true,
              doneAt: true,
              note: true
            },
            orderBy: [{ legalCaseId: 'asc' }, { position: 'asc' }]
          }),
          prisma.legalCaseHearing.findMany({
            where: scoped,
            select: {
              id: true,
              legalCaseId: true,
              scheduledAt: true,
              court: true,
              chamber: true,
              purpose: true,
              result: true,
              resultNote: true
            },
            orderBy: { scheduledAt: 'asc' }
          }),
          prisma.legalCaseCost.findMany({
            where: scoped,
            select: {
              id: true,
              legalCaseId: true,
              nature: true,
              label: true,
              amount: true,
              currency: true,
              incurredOn: true,
              advancedBy: true,
              recoverableFromTenant: true,
              recoveredAmount: true
            },
            orderBy: { incurredOn: 'asc' }
          }),
          prisma.rentalPaymentPlan.findMany({ where: scoped, select: { id: true } })
        ]);
  const ref = (id: string): string => byId.get(id) ?? '';
  return {
    entityIds: [
      ...ids,
      ...steps.map(s => s.id),
      ...hearings.map(h => h.id),
      ...costs.map(c => c.id),
      ...plans.map(p => p.id)
    ],
    csvs: [
      {
        path: '08-procedure/dossiers.csv',
        title: 'Dossiers contentieux',
        content: table(
          [
            'Référence',
            'Motif',
            'Voie',
            'Statut',
            'Phase',
            'Étape courante',
            'Prochaine échéance',
            'Issue',
            'Créance à l’ouverture',
            'Juridiction',
            'N° de rôle',
            'Ouvert le',
            'Clos le'
          ],
          cases.map(c => [
            c.reference,
            c.reason,
            c.track,
            c.status,
            c.phase,
            c.currentStepCode,
            day(c.nextDeadline),
            c.outcome,
            c.claimAtOpening,
            c.court,
            c.docketNumber,
            day(c.openedAt),
            day(c.closedAt)
          ])
        )
      },
      {
        path: '08-procedure/etapes.csv',
        title: 'Étapes des dossiers contentieux',
        content: table(
          ['Dossier', 'Code', 'Phase', 'Position', 'Statut', 'Échéance', 'Faite le', 'Note'],
          steps.map(s => [
            ref(s.legalCaseId),
            s.code,
            s.phase,
            s.position,
            s.status,
            day(s.dueDate),
            day(s.doneAt),
            s.note
          ])
        )
      },
      {
        path: '08-procedure/audiences.csv',
        title: 'Audiences',
        content: table(
          ['Dossier', 'Date', 'Juridiction', 'Chambre', 'Objet', 'Résultat', 'Note'],
          hearings.map(h => [ref(h.legalCaseId), h.scheduledAt, h.court, h.chamber, h.purpose, h.result, h.resultNote])
        )
      },
      {
        path: '08-procedure/frais.csv',
        title: 'Frais de procédure',
        content: table(
          [
            'Dossier',
            'Nature',
            'Libellé',
            'Montant',
            'Devise',
            'Date',
            'Avancé par',
            'Récupérable sur le locataire',
            'Montant récupéré'
          ],
          costs.map(c => [
            ref(c.legalCaseId),
            c.nature,
            c.label,
            c.amount,
            c.currency,
            day(c.incurredOn),
            c.advancedBy,
            c.recoverableFromTenant ? 'oui' : 'non',
            c.recoveredAmount
          ])
        )
      }
    ]
  };
}

/** Journal d'audit de l'agence limité aux objets du bail ; ni charge utile, ni IP, ni agent. */
async function loadJournal(
  tenantId: string,
  entityIds: string[],
  canLitigation: boolean
): Promise<{ content: string; truncated: boolean }> {
  const found = await prisma.auditLog.findMany({
    where: {
      tenantId,
      visibility: 'TENANT',
      entityId: { in: entityIds },
      ...(canLitigation
        ? {}
        : {
            NOT: [
              { entityType: { contains: 'LEGAL', mode: 'insensitive' } },
              { actionKey: { contains: 'LEGAL', mode: 'insensitive' } }
            ]
          })
    },
    select: {
      createdAt: true,
      actionKey: true,
      entityType: true,
      entityId: true,
      outcome: true,
      actorLabel: true,
      actorType: true
    },
    // Les plus RÉCENTES d'abord : au-delà du plafond, ce sont les plus anciennes qui sont laissées.
    orderBy: { createdAt: 'desc' },
    take: DOSSIER_MAX_JOURNAL_ROWS + 1
  });
  const truncated = found.length > DOSSIER_MAX_JOURNAL_ROWS;
  // Remise en ordre chronologique, comme le fichier l'a toujours été.
  const rows = found.slice(0, DOSSIER_MAX_JOURNAL_ROWS).reverse();
  const content = table(
    ['Date', 'Action', 'Type d’objet', 'Identifiant', 'Résultat', 'Acteur'],
    rows.map(r => [
      r.createdAt,
      r.actionKey,
      r.entityType,
      r.entityId,
      r.outcome,
      r.actorType === 'SUPER_ADMIN' ? 'Plateforme' : r.actorLabel
    ])
  );
  return { content, truncated };
}

// ---------------------------------------------------------------------------
// Préparation (validations avant le moindre octet)
// ---------------------------------------------------------------------------

function stamp(now: Date): string {
  return now.toISOString().slice(0, 10).replace(/-/g, '');
}

export async function prepareLeaseDossierExport(input: LeaseDossierExportInput): Promise<PreparedLeaseDossierExport> {
  const now = input.now ?? new Date();
  const { tenantId, actorUserId } = input;
  if (!z.string().guid().safeParse(input.leaseId).success) throw new NotFoundError(MSG_LEASE);
  const leaseId = input.leaseId;

  const lease = (await loadLeaseRefs(tenantId, [leaseId])).get(leaseId);
  if (!lease) throw new NotFoundError(MSG_LEASE);

  const canLitigation = await hasPermission(actorUserId, LITIGATION_VIEW, tenantId);
  const documents = await prisma.rentalDocument.findMany({
    where: {
      tenant_id: tenantId,
      lease_id: leaseId,
      status: { not: 'VOID' },
      ...(canLitigation ? {} : nonLitigationDocumentWhere())
    },
    select: DOCUMENT_SELECT,
    orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
    take: DOSSIER_MAX_FILES + 1
  });
  if (documents.length > DOSSIER_MAX_FILES) throw new AppError(TOO_MANY_MESSAGE, 413, DOSSIER_TOO_LARGE_CODE);
  const files = planFiles(documents, tenantId, leaseId);
  // Les fichiers trop gros ne seront pas lus : ils ne comptent pas dans la taille de l'archive.
  const storedBytes = files.reduce((sum, file) => (file.excludedRemark ? sum : sum + (file.sizeBytes ?? 0)), 0);
  if (storedBytes > DOSSIER_MAX_TOTAL_BYTES) throw new AppError(TOO_LARGE_MESSAGE, 413, DOSSIER_TOO_LARGE_CODE);
  const tables = await loadTables(
    tenantId,
    leaseId,
    canLitigation,
    documents.map(d => d.id)
  );
  const csvs: PlannedCsv[] = [
    tables.events,
    tables.inspections,
    tables.exits,
    tables.notices,
    ...tables.litigation,
    tables.journal
  ];
  const model = {
    lease: {
      leaseNumber: lease.leaseNumber,
      propertyTitle: lease.property.title,
      propertyAddress: lease.property.address,
      renterName: lease.renter.name
    },
    notes: [
      'Les photos des états des lieux ne sont pas incluses dans cette archive : seul le récapitulatif l’est.',
      'Les documents annulés ne sont pas inclus.',
      ...(tables.journalTruncated
        ? [
            `Le journal d’audit compte plus de ${DOSSIER_MAX_JOURNAL_ROWS} lignes : seules les ${DOSSIER_MAX_JOURNAL_ROWS} plus récentes sont exportées.`
          ]
        : [])
    ]
  };

  return {
    fileName: `dossier-bail-${safeEntryName(lease.leaseNumber, { maxLength: 60 }).replace(/\./g, '-')}-${stamp(now)}.zip`,
    pipeTo: res =>
      streamArchive({ res, tenantId, leaseId, actorUserId, now, files, csvs, model, litigationIncluded: canLitigation })
  };
}

// ---------------------------------------------------------------------------
// Flux
// ---------------------------------------------------------------------------

interface StreamJob {
  res: Writable;
  tenantId: string;
  leaseId: string;
  actorUserId: string;
  now: Date;
  files: PlannedFile[];
  csvs: PlannedCsv[];
  model: Pick<DossierSummaryModel, 'lease' | 'notes'>;
  litigationIncluded: boolean;
}

const sha256 = (data: Buffer): string => createHash('sha256').update(data).digest('hex');

async function streamArchive(job: StreamJob): Promise<void> {
  const { res } = job;
  const archive = archiver('zip', { zlib: { level: 6 } });
  let fail: (error: Error) => void = () => undefined;
  const broken = new Promise<never>((_resolve, reject) => {
    fail = reject;
  });
  broken.catch(() => undefined);
  const finished = new Promise<void>(resolve => res.once('finish', () => resolve()));
  archive.on('error', fail);
  archive.on('warning', warning =>
    logger.warn('Export du dossier de bail : avertissement archive', { message: warning.message })
  );
  res.once('error', fail);
  res.once('close', () => {
    if (!res.writableFinished) fail(new Error('Connexion interrompue pendant l’export du dossier.'));
  });
  archive.pipe(res);

  const entries: SummaryEntry[] = [];
  let totalBytes = 0;
  let fileCount = 0;

  /** Écrit une entrée et attend qu'elle soit traitée (mémoire bornée). */
  const append = async (name: string, data: Buffer): Promise<void> => {
    const processed = new Promise<void>(resolve => {
      const onEntry = (entry: { name?: string }): void => {
        if (entry.name !== name) return;
        archive.off('entry', onEntry);
        resolve();
      };
      archive.on('entry', onEntry);
    });
    archive.append(data, { name, date: job.now });
    await Promise.race([processed, broken]);
  };

  try {
    const tasks: Array<{ path: string; run: () => Promise<void> }> = [
      ...job.csvs.map(csv => ({
        path: csv.path,
        run: async () => {
          const data = Buffer.from(csv.content, 'utf8');
          await append(csv.path, data);
          entries.push({
            path: csv.path,
            title: csv.title,
            type: 'Tableau (CSV)',
            date: null,
            sizeBytes: data.length,
            sha256: sha256(data)
          });
        }
      })),
      ...job.files.map(file => ({
        path: `${file.folder}/${String(file.index).padStart(3, '0')}`,
        run: async () => {
          // Taille contrôlée AVANT la lecture : colonne `size_bytes`, puis taille réelle du fichier.
          const onDisk = file.excludedRemark ? null : await sizeOnDisk(file);
          const tooBig =
            file.excludedRemark ?? (onDisk !== null && onDisk > DOSSIER_MAX_FILE_BYTES ? tooBigRemark(onDisk) : null);
          if (tooBig) {
            entries.push({
              path: entryPath(file, file.hintExtension),
              title: file.title,
              type: file.type,
              date: file.date,
              sizeBytes: onDisk ?? file.sizeBytes,
              sha256: null,
              remark: tooBig
            });
            return;
          }
          const found = await readDocument(job, file);
          if (!found) {
            entries.push({
              path: entryPath(file, file.hintExtension),
              title: file.title,
              type: file.type,
              date: file.date,
              sizeBytes: null,
              sha256: null,
              remark: MISSING_REMARK
            });
            return;
          }
          totalBytes += found.length;
          if (totalBytes > DOSSIER_MAX_TOTAL_BYTES) throw new AppError(TOO_LARGE_MESSAGE, 413, DOSSIER_TOO_LARGE_CODE);
          const name = entryPath(file, found.extension);
          await append(name, found.buffer);
          fileCount += 1;
          entries.push({
            path: name,
            title: file.title,
            type: file.type,
            date: file.date,
            sizeBytes: found.length,
            sha256: sha256(found.buffer)
          });
        }
      }))
    ].sort((a, b) => a.path.localeCompare(b.path));

    for (const task of tasks) {
      await Promise.race([task.run(), broken]);
    }

    // Le sommaire en dernier : il a besoin de toutes les empreintes.
    const summary: DossierSummaryModel = { ...job.model, exportedAt: job.now, entries, notes: job.model.notes };
    await append('00-sommaire.csv', Buffer.from(buildSummaryCsv(summary), 'utf8'));
    await append('00-sommaire.pdf', Buffer.from(await buildSummaryPdf(summary)));
    await Promise.race([archive.finalize(), broken]);
    await Promise.race([finished, broken]);
  } catch (error) {
    logger.error('Export du dossier de bail interrompu', {
      tenantId: job.tenantId,
      leaseId: job.leaseId,
      error: error instanceof Error ? error.message : String(error)
    });
    archive.abort();
    res.destroy(error instanceof Error ? error : new Error(String(error)));
    throw error;
  }

  try {
    logAuditEvent({
      actorUserId: job.actorUserId,
      tenantId: job.tenantId,
      actionKey: AuditActionKey.RENTAL_LEASE_DOSSIER_EXPORTED,
      entityType: 'RENTAL_LEASE',
      entityId: job.leaseId,
      payload: { fileCount, totalBytes, litigationIncluded: job.litigationIncluded }
    });
  } catch (error) {
    logger.warn('Journal d’audit de l’export du dossier non écrit', {
      error: error instanceof Error ? error.message : String(error)
    });
  }
}

/** Lit UN fichier par l'utilitaire de fichiers privés ; `null` s'il est introuvable. */
async function readDocument(
  job: StreamJob,
  file: PlannedFile
): Promise<{ buffer: Buffer; length: number; extension: string } | null> {
  try {
    const found = await getLeaseAttachmentFile(job.tenantId, job.leaseId, file.documentId, { userId: job.actorUserId });
    return {
      buffer: found.buffer,
      length: found.buffer.length,
      extension: pickExtension(found.fileName, found.mimeType)
    };
  } catch (error) {
    if (error instanceof NotFoundError) return null;
    throw error;
  }
}
