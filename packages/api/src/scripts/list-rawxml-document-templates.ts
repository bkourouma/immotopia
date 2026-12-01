/**
 * Inventaire LECTURE SEULE des modèles de documents importés qui contiennent
 * une balise de XML brut `{{@…}}`.
 *
 * Le rendu (`renderDocxBuffer`) refuse désormais ces modèles : un modèle déjà
 * importé par une agence qui en contiendrait deviendrait inutilisable après le
 * déploiement. Ce script les repère avant.
 *
 * Pour chaque modèle, le fichier .docx est ouvert et passé par la MÊME détection
 * que le rendu (compilation docxtemplater avec les mêmes options, puis recherche
 * d'un nœud `rawxml`). Par agence, il n'affiche que l'identifiant de l'agence,
 * l'identifiant et le nom du modèle : jamais de contenu de document. Il n'écrit
 * rien (ni en base ni sur disque) et sort en code 0 même s'il en trouve.
 *
 * Usage (depuis packages/api) :
 *   npm run ops:list-rawxml-templates
 * Sur un serveur (image sans ts-node) :
 *   node dist/scripts/list-rawxml-document-templates.js
 */
import * as fs from 'fs/promises';
import PizZip from 'pizzip';
import Docxtemplater from 'docxtemplater';
import { prisma, disconnectDatabase } from '../utils/database';
import { findReadableTemplatePath } from '../utils/template-file-paths';
import { hasRawXmlTag } from '../services/docx-renderer';

/** Lignes lues par page (pagination par curseur sur l'id). */
const BATCH_SIZE = 200;

export interface RawXmlTemplate {
  /** `null` : modèle par défaut de la plateforme (sans agence). */
  tenantId: string | null;
  templateId: string;
  name: string;
}

/**
 * Même détection que le rendu : `hasRawXmlTag` de `services/docx-renderer.ts`,
 * appliquée aux modèles compilés (`doc.compiled`) du fichier ouvert ici.
 */
export function docxHasRawXmlTag(templateBuffer: Buffer): boolean {
  const doc = new Docxtemplater(new PizZip(templateBuffer), {
    paragraphLoop: true,
    linebreaks: true,
    delimiters: { start: '{{', end: '}}' }
  });
  return hasRawXmlTag((doc as any).compiled ?? {});
}

export interface RawXmlInventory {
  found: RawXmlTemplate[];
  /** Modèles dont le fichier est introuvable ou illisible (identifiants seulement). */
  unreadable: Array<{ tenantId: string | null; templateId: string }>;
  scanned: number;
}

export type TemplateInventoryClient = Pick<typeof prisma, 'documentTemplate'>;

type TemplateFileRow = { tenant_id: string | null; stored_filename: string; storage_path: string };

async function readTemplateFile(template: TemplateFileRow): Promise<Buffer | null> {
  const filePath = await findReadableTemplatePath(template);
  return filePath ? fs.readFile(filePath) : null;
}

export async function listRawXmlTemplates(
  client: TemplateInventoryClient = prisma,
  readBuffer: (template: TemplateFileRow) => Promise<Buffer | null> = readTemplateFile
): Promise<RawXmlInventory> {
  const inventory: RawXmlInventory = { found: [], unreadable: [], scanned: 0 };
  let cursor: string | undefined;
  for (;;) {
    const rows = await client.documentTemplate.findMany({
      orderBy: { id: 'asc' },
      take: BATCH_SIZE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: { id: true, tenant_id: true, name: true, stored_filename: true, storage_path: true }
    });
    if (rows.length === 0) break;
    for (const row of rows) {
      inventory.scanned += 1;
      try {
        const buffer = await readBuffer(row);
        if (!buffer) {
          inventory.unreadable.push({ tenantId: row.tenant_id, templateId: row.id });
        } else if (docxHasRawXmlTag(buffer)) {
          inventory.found.push({ tenantId: row.tenant_id, templateId: row.id, name: row.name });
        }
      } catch {
        inventory.unreadable.push({ tenantId: row.tenant_id, templateId: row.id });
      }
    }
    if (rows.length < BATCH_SIZE) break;
    cursor = rows[rows.length - 1].id;
  }
  return inventory;
}

const label = (tenantId: string | null) => tenantId ?? '(plateforme)';

export function formatReport(inventory: RawXmlInventory): string[] {
  const lines = inventory.found
    .slice()
    .sort((a, b) => label(a.tenantId).localeCompare(label(b.tenantId)))
    .map(item => `XML_BRUT\tagence : ${label(item.tenantId)}\tmodèle : ${item.templateId}\tnom : ${item.name}`);
  for (const item of inventory.unreadable) {
    lines.push(`ILLISIBLE\tagence : ${label(item.tenantId)}\tmodèle : ${item.templateId}`);
  }
  lines.push(`Total : ${inventory.found.length} modèle(s) avec balise de XML brut sur ${inventory.scanned} examiné(s)`);
  lines.push(`Illisibles ou introuvables : ${inventory.unreadable.length}`);
  return lines;
}

async function main(): Promise<void> {
  try {
    const inventory = await listRawXmlTemplates();
    for (const line of formatReport(inventory)) console.log(line);
  } finally {
    await disconnectDatabase();
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
