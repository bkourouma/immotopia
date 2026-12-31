import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { t } from '../../../i18n';
import { getDocuments } from '../../../services/property-document-service';
import { prisma } from '../../../utils/database';
import { getPropertyForTenant, propertyTenantWhere } from '../../../utils/property-tenant-guard';
import type { AnalysisTable, CopilotToolContext, CopilotToolDefinition, DocumentCardItem } from '../contracts';
import { propertyDocumentStatusLabels, propertyDocumentTypeLabels } from './document-labels';
import { assertToolPermission, isoDay, MAX_DISPLAY_ROWS, MAX_TOOL_ITEMS, outcome, sampleResult } from './tool-utils';

const PERMISSION = 'PROPERTIES_VIEW';

const inputSchema = z
  .object({
    propertyId: z.string().guid().optional(),
    offset: z.number().int().min(0).max(100_000).optional(),
    includeExpired: z.boolean().optional()
  })
  .strict();

interface PropertyDocRow {
  id: string;
  documentType: string;
  fileName: string;
  expirationDate?: Date | string | null;
  createdAt?: Date | string | null;
}

export const listPropertyDocumentsTool: CopilotToolDefinition<typeof inputSchema> = {
  name: 'list_property_documents',
  description:
    "Liste les pièces des dossiers de biens (titre foncier, mandat, plans…). Avec propertyId : celles de ce bien ; sans ce paramètre, tout ce que l'agence possède. Au-delà de 10 documents (ou avec offset) : tableau paginé avec le total, dont tu ne lis qu'un échantillon ; pages via offset.",
  inputSchema,
  jsonSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      propertyId: {
        type: 'string',
        format: 'uuid',
        description:
          "Identifiant d'un bien, obtenu par search_properties. Facultatif : sans ce paramètre, porte sur tous les biens de l'agence."
      },
      offset: {
        type: 'integer',
        minimum: 0,
        description: 'Nombre de documents à sauter, avec ou sans propertyId (reprendre nextOffset).'
      },
      includeExpired: { type: 'boolean', description: 'Inclure les documents expirés (défaut : oui).' }
    }
  },
  requiredPermission: PERMISSION,
  feature: 'CORE',
  kind: 'read',
  async execute(input, ctx) {
    assertToolPermission(ctx, PERMISSION);
    if (!input.propertyId) return listDocumentTable(input, ctx);
    // Appartenance vérifiée ici (NotFoundError si autre agence), puis par le service.
    const property = await getPropertyForTenant(input.propertyId, ctx.tenantId);
    if (input.offset) return listDocumentTable(input, ctx, property.id);
    const documents = await getDocuments(property.id, ctx.tenantId, input.includeExpired ?? true);

    const now = Date.now();
    const rows = documents as unknown as PropertyDocRow[];
    if (rows.length > MAX_TOOL_ITEMS) return listDocumentTable(input, ctx, property.id);
    const items: DocumentCardItem[] = rows.slice(0, MAX_TOOL_ITEMS).map(doc => {
      const expired = doc.expirationDate ? new Date(doc.expirationDate).getTime() <= now : false;
      return {
        id: doc.id,
        kind: 'property',
        label: doc.fileName,
        type: doc.documentType,
        status: expired ? 'EXPIRED' : 'VALID',
        date: isoDay(doc.createdAt),
        downloadable: true,
        propertyId: property.id
      };
    });

    return outcome(
      { total: rows.length, count: items.length, truncated: rows.length > items.length, items },
      { type: 'document_list', scope: 'property', items }
    );
  }
};

/**
 * Pièces de tous les biens de l'agence, ou d'un seul (`propertyId`, déjà vérifié
 * comme étant à l'agence) : tableau paginé, sans chemin ni adresse de fichier.
 */
async function listDocumentTable(input: z.infer<typeof inputSchema>, ctx: CopilotToolContext, propertyId?: string) {
  const offset = input.offset ?? 0;
  const now = new Date();
  // Même périmètre que `getDocuments` (tenantId de la pièce), plus celui du bien.
  const where = {
    tenantId: ctx.tenantId,
    property: propertyTenantWhere(ctx.tenantId),
    ...(propertyId ? { propertyId } : {}),
    ...((input.includeExpired ?? true) ? {} : { OR: [{ expirationDate: null }, { expirationDate: { gt: now } }] })
  };
  const [documents, total] = await Promise.all([
    prisma.propertyDocument.findMany({
      where,
      select: {
        documentType: true,
        fileName: true,
        expirationDate: true,
        createdAt: true,
        property: { select: { id: true, title: true } }
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      skip: offset,
      take: MAX_DISPLAY_ROWS
    }),
    prisma.propertyDocument.count({ where })
  ]);
  const root = `/tenant/${encodeURIComponent(ctx.tenantId)}/properties`;
  const types = propertyDocumentTypeLabels();
  const statuses = propertyDocumentStatusLabels();
  const rows = documents.map(doc => ({
    property: doc.property.title,
    type: types[doc.documentType] ?? doc.documentType,
    label: doc.fileName,
    status: statuses[doc.expirationDate && doc.expirationDate.getTime() <= now.getTime() ? 'EXPIRED' : 'VALID'],
    date: isoDay(doc.createdAt),
    href: `${root}/${encodeURIComponent(doc.property.id)}`
  }));
  const truncated = offset + rows.length < total;
  const artifact: AnalysisTable = {
    kind: 'table',
    id: randomUUID(),
    title: t('Documents des biens'),
    columns: [
      { key: 'property', label: t('Bien'), linkKey: 'href' },
      { key: 'type', label: t('Type') },
      { key: 'label', label: t('Nom du document') },
      { key: 'status', label: t('Statut') },
      { key: 'date', label: t('Date'), type: 'date' }
    ],
    rows,
    truncated,
    page: { total, offset },
    provenance: {
      source: t('Documents des biens'),
      href: propertyId ? `${root}/${encodeURIComponent(propertyId)}` : root,
      period: now.toISOString().slice(0, 10),
      calculatedAt: now.toISOString(),
      rules: []
    }
  };
  const { modelResult } = sampleResult(
    { total, offset, truncated, nextOffset: truncated ? offset + rows.length : null },
    rows.map(({ href: _href, ...row }) => row),
    'pour la suite, reprends nextOffset.'
  );
  return outcome(modelResult, rows.length ? { type: 'artifact', artifact } : undefined);
}
