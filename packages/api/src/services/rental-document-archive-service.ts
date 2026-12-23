import { RentalDocumentStatus } from '@prisma/client';
import archiver from 'archiver';
import type { Response } from 'express';
import { t } from '../i18n';
import { NotFoundError } from '../middleware/error-middleware';
import { prisma } from '../utils/database';
import { getDocumentFile } from './document-generation-service';

/**
 * Archive ZIP de documents locatifs (quittances) : même contenu et même contrôle de chemin que le
 * téléchargement unitaire (`getDocumentFile`). Tout est lu AVANT la première écriture dans la réponse :
 * jamais d'archive partielle.
 */

interface ArchiveEntry {
  name: string;
  buffer: Buffer;
}

/** Nom de fichier sûr : ni séparateur de chemin, ni `..`, ni caractère de contrôle. */
export function sanitizeArchiveName(raw: string): string {
  const cleaned = raw
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/\.{2,}/g, '_')
    .trim()
    .replace(/^\.+/, '');
  return cleaned.slice(0, 120);
}

const MIME_EXTENSIONS: Record<string, string> = {
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/msword': 'doc',
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'text/plain': 'txt'
};
const DEFAULT_EXTENSION = 'docx';

function extensionFromPath(filePath: string | null | undefined): string | null {
  const base = (filePath ?? '').split(/[\\/]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  if (dot < 0) return null;
  const ext = base.slice(dot + 1).toLowerCase();
  return /^[a-z0-9]{1,8}$/.test(ext) ? ext : null;
}

function extensionFromMime(mimeType: string | null | undefined): string | null {
  const mime = (mimeType ?? '').split(';')[0].trim().toLowerCase();
  return MIME_EXTENSIONS[mime] ?? null;
}

/** Extension du fichier stocké : celle du chemin, sinon celle du type MIME, sinon `docx`. Le chemin n'est jamais exposé. */
export function archiveExtension(row: { file_path?: string | null; mime_type?: string | null }): string {
  return extensionFromPath(row.file_path) ?? extensionFromMime(row.mime_type) ?? DEFAULT_EXTENSION;
}

/** Noms uniques (insensibles à la casse, extension comprise) : `a.docx`, `a-2.docx`, `a.pdf`. */
export function uniqueArchiveNames(baseNames: string[], extensions: string[] = []): string[] {
  const used = new Set<string>();
  return baseNames.map((base, i) => {
    const ext = extensions[i] ?? DEFAULT_EXTENSION;
    let name = `${base}.${ext}`;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base}-${n}.${ext}`;
    used.add(name.toLowerCase());
    return name;
  });
}

async function loadEntries(tenantId: string, documentIds: string[]): Promise<ArchiveEntry[]> {
  const distinct = [...new Set(documentIds)];
  const rows = await prisma.rentalDocument.findMany({
    // Un document annulé (VOID) n'est pas téléchargeable : même 404 qu'un identifiant inconnu.
    where: { id: { in: distinct }, tenant_id: tenantId, status: { not: RentalDocumentStatus.VOID } },
    select: { id: true, document_number: true, file_path: true, mime_type: true }
  });
  // Une seule réponse pour « inconnu » et « d'une autre agence » : rien ne dit quel identifiant est fautif.
  if (rows.length !== distinct.length) throw new NotFoundError(t('Document introuvable.'));

  const byId = new Map(rows.map(row => [row.id, row]));
  const ordered = distinct.map(id => byId.get(id)!);
  const bases = ordered.map(row => sanitizeArchiveName(row.document_number ?? '') || `document_${row.id}`);
  const names = uniqueArchiveNames(bases, ordered.map(archiveExtension));

  const entries: ArchiveEntry[] = [];
  for (let i = 0; i < ordered.length; i++) {
    entries.push({ name: names[i], buffer: await getDocumentFile(tenantId, ordered[i].id) });
  }
  return entries;
}

export function streamZip(res: Response, entries: ArchiveEntry[], filename: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const zip = archiver('zip', { zlib: { level: 6 } });
    let settled = false;
    let finished = false;
    const done = (err?: Error) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve();
    };
    zip.on('error', err => {
      if (settled) return;
      if (res.headersSent) {
        // Réponse déjà engagée : on coupe la connexion, le gestionnaire d'erreurs ne peut plus répondre.
        settled = true;
        zip.abort();
        res.destroy(err);
        resolve();
        return;
      }
      // En-têtes pas encore partis : le gestionnaire d'erreurs peut répondre proprement.
      res.removeHeader('Content-Type');
      res.removeHeader('Content-Disposition');
      zip.unpipe(res);
      zip.abort();
      done(err);
    });
    res.on('close', () => {
      // Client parti avant la fin : on arrête la compression.
      if (!finished) zip.abort();
      done();
    });
    res.on('finish', () => {
      finished = true;
      done();
    });
    res.status(200);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    zip.pipe(res);
    for (const entry of entries) zip.append(entry.buffer, { name: entry.name });
    void zip.finalize();
  });
}

/** Envoie l'archive des documents (identifiants distincts) de l'agence. */
export async function sendDocumentsArchive(
  tenantId: string,
  documentIds: string[],
  res: Response,
  now: Date = new Date()
): Promise<void> {
  const entries = await loadEntries(tenantId, documentIds);
  await streamZip(res, entries, `quittances-${now.toISOString().slice(0, 10)}.zip`);
}
