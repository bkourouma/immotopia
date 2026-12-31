import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { RentalDocumentType } from '@prisma/client';
import { t } from '../../../i18n';
import { listDocuments } from '../../../services/rental-document-service';
import { prisma } from '../../../utils/database';
import type { AnalysisTable, CopilotToolContext, CopilotToolDefinition, DocumentCardItem } from '../contracts';
import { rentalDocumentStatusLabels, rentalDocumentTypeLabels } from './document-labels';
import {
  assertToolPermission,
  clampLimit,
  isoDay,
  loadLeaseSummary,
  MAX_DISPLAY_ROWS,
  MAX_TOOL_ITEMS,
  outcome,
  sampleResult
} from './tool-utils';

const PERMISSION = 'RENTAL_DOCUMENTS_VIEW';

const inputSchema = z
  .object({
    leaseId: z.string().guid().optional(),
    offset: z.number().int().min(0).max(100_000).optional(),
    type: z.nativeEnum(RentalDocumentType).optional(),
    limit: z.number().int().min(1).max(MAX_TOOL_ITEMS).optional()
  })
  .strict();

interface RentalDocRow {
  id: string;
  type: string;
  status: string | null;
  document_number?: string | null;
  title?: string | null;
  issued_at?: Date | string | null;
  created_at?: Date | string | null;
  file_path?: string | null;
}

export const listLeaseDocumentsTool: CopilotToolDefinition<typeof inputSchema> = {
  name: 'list_lease_documents',
  description:
    "Liste les documents de location (contrat, quittances, relevés). Avec leaseId : ceux de ce bail ; sans ce paramètre, tout ce que l'agence possède. Au-delà de 10 documents (ou avec offset) : tableau paginé avec le total, dont tu ne lis qu'un échantillon ; pages via offset.",
  inputSchema,
  jsonSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      leaseId: {
        type: 'string',
        format: 'uuid',
        description:
          "Identifiant d'un bail, obtenu par search_leases. Facultatif : sans ce paramètre, porte sur tous les documents de l'agence."
      },
      offset: {
        type: 'integer',
        minimum: 0,
        description: 'Nombre de documents à sauter, avec ou sans leaseId (reprendre nextOffset).'
      },
      type: { type: 'string', enum: Object.values(RentalDocumentType) },
      limit: { type: 'integer', minimum: 1, maximum: MAX_TOOL_ITEMS }
    }
  },
  requiredPermission: PERMISSION,
  feature: 'RENTAL',
  kind: 'read',
  async execute(input, ctx) {
    assertToolPermission(ctx, PERMISSION);
    if (!input.leaseId) return listDocumentTable(input, ctx);
    const lease = await loadLeaseSummary(ctx.tenantId, input.leaseId);
    ctx.seenLeaseIds.add(lease.id);
    if (input.offset) return listDocumentTable(input, ctx, lease);
    const { data, pagination } = await listDocuments(
      ctx.tenantId,
      { leaseId: lease.id, type: input.type },
      { page: 1, limit: clampLimit(input.limit) }
    );
    if ((pagination?.total ?? 0) > MAX_TOOL_ITEMS) return listDocumentTable(input, ctx, lease);

    // Projection explicite : ni chemin de fichier, ni auteur, ni paiement.
    const items: DocumentCardItem[] = (data as unknown as RentalDocRow[])
      .slice(0, clampLimit(input.limit))
      .map(doc => ({
        id: doc.id,
        kind: 'rental',
        label: doc.document_number || doc.title || doc.type,
        type: doc.type,
        status: doc.status ?? null,
        date: isoDay(doc.issued_at ?? doc.created_at),
        downloadable: Boolean(doc.file_path) && doc.status !== 'VOID'
      }));

    const total = pagination?.total ?? items.length;
    return outcome(
      { leaseNumber: lease.leaseNumber, total, count: items.length, truncated: total > items.length, items },
      { type: 'document_list', scope: 'lease', items }
    );
  }
};

/**
 * Documents de tous les baux, ou d'un seul (`lease`, déjà vérifié comme étant à
 * l'agence) : tableau paginé, sans chemin de fichier, auteur, paiement ni e-mail.
 */
async function listDocumentTable(
  input: z.infer<typeof inputSchema>,
  ctx: CopilotToolContext,
  onlyLease?: { id: string; leaseNumber: string }
) {
  const offset = input.offset ?? 0;
  const where = { tenant_id: ctx.tenantId, type: input.type, ...(onlyLease ? { lease_id: onlyLease.id } : {}) };
  const [documents, total] = await Promise.all([
    prisma.rentalDocument.findMany({
      where,
      select: {
        id: true,
        type: true,
        status: true,
        document_number: true,
        title: true,
        issued_at: true,
        created_at: true,
        lease: { select: { id: true, lease_number: true, tenant_id: true } }
      },
      orderBy: [{ created_at: 'desc' }, { id: 'asc' }],
      skip: offset,
      take: MAX_DISPLAY_ROWS
    }),
    prisma.rentalDocument.count({ where })
  ]);
  const root = `/tenant/${encodeURIComponent(ctx.tenantId)}/rental/leases`;
  const types = rentalDocumentTypeLabels();
  const statuses = rentalDocumentStatusLabels();
  const records = documents.map(doc => {
    const lease = doc.lease?.tenant_id === ctx.tenantId ? doc.lease : null;
    const row: Record<string, string | null> = {
      lease: lease?.lease_number ?? null,
      type: types[doc.type] ?? doc.type,
      label: doc.document_number || doc.title || (types[doc.type] ?? doc.type),
      status: doc.status ? (statuses[doc.status] ?? doc.status) : null,
      date: isoDay(doc.issued_at ?? doc.created_at)
    };
    if (lease) row.href = `${root}/${encodeURIComponent(lease.id)}`;
    return { leaseId: lease?.id ?? null, row };
  });
  const truncated = offset + records.length < total;
  const now = new Date().toISOString();
  const artifact: AnalysisTable = {
    kind: 'table',
    id: randomUUID(),
    title: t('Documents de location'),
    columns: [
      { key: 'lease', label: t('Bail'), linkKey: 'href' },
      { key: 'type', label: t('Type') },
      { key: 'label', label: t('Numéro') },
      { key: 'status', label: t('Statut') },
      { key: 'date', label: t('Date'), type: 'date' }
    ],
    rows: records.map(record => record.row),
    truncated,
    page: { total, offset },
    provenance: {
      source: t('Documents de location'),
      href: onlyLease ? `${root}/${encodeURIComponent(onlyLease.id)}` : root,
      period: now.slice(0, 10),
      calculatedAt: now,
      rules: []
    }
  };
  const { modelResult, items } = sampleResult(
    {
      ...(onlyLease ? { leaseNumber: onlyLease.leaseNumber } : {}),
      total,
      offset,
      truncated,
      nextOffset: truncated ? offset + records.length : null
    },
    records.map(({ leaseId, row: { href: _href, ...row } }) => ({ leaseId, ...row })),
    'pour la suite, reprends nextOffset.'
  );
  // Seuls les baux réellement montrés au modèle comptent comme « vus ».
  for (const item of items) {
    if (item.leaseId) ctx.seenLeaseIds.add(item.leaseId);
  }
  return outcome(modelResult, records.length ? { type: 'artifact', artifact } : undefined);
}
