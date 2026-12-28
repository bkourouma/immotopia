import { randomUUID } from 'node:crypto';
import { MaintenanceTicketPriority, MaintenanceTicketStatus } from '@prisma/client';
import { z } from 'zod';
import { t } from '../../../i18n';
import { BadRequestError, NotFoundError } from '../../../middleware/error-middleware';
import { prisma } from '../../../utils/database';
import {
  isOpenMaintenanceOverdue,
  OPEN_TICKET_STATUSES,
  startOfMaintenanceDay
} from '../../../utils/maintenance-ticket-status';
import { getPropertyForTenant, propertyTenantWhere } from '../../../utils/property-tenant-guard';
import {
  COPILOT_ARTIFACT_MAX_ROWS,
  type AnalysisTable,
  type CopilotToolContext,
  type CopilotToolDefinition
} from '../contracts';
import { NOT_IN_LIQUIDATION, syndicateLabels } from './syndicate-charges';
import { assertToolPermission, outcome } from './tool-utils';

const permission = 'MAINTENANCE_ADMIN';
const maxTickets = 20_000;
const maxSummaries = 20;
const dayMs = 86_400_000;
const inputSchema = z
  .object({
    propertyId: z.string().guid().optional(),
    vendorId: z.string().guid().optional(),
    priority: z.nativeEnum(MaintenanceTicketPriority).optional(),
    status: z.nativeEnum(MaintenanceTicketStatus).optional(),
    onlyOverdue: z.boolean().optional()
  })
  .strict();

export const maintenanceOverviewTool: CopilotToolDefinition<typeof inputSchema> = {
  name: 'maintenance_overview',
  description:
    'Analyse les tickets actuels par statut et priorité, dont les tickets ouverts dont la date contractuelle est dépassée. onlyOverdue liste ces tickets individuellement. Filtres facultatifs par bien, prestataire, priorité ou statut.',
  inputSchema,
  jsonSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      propertyId: { type: 'string', format: 'uuid' },
      vendorId: { type: 'string', format: 'uuid' },
      priority: { type: 'string', enum: Object.values(MaintenanceTicketPriority) },
      status: { type: 'string', enum: Object.values(MaintenanceTicketStatus) },
      onlyOverdue: { type: 'boolean' }
    }
  },
  requiredPermission: permission,
  feature: 'CORE',
  kind: 'read',
  execute: (input, ctx) => analyzeMaintenance(input, ctx, false)
};

const syndicateInputSchema = inputSchema.extend({ syndicateId: z.string().guid().optional() });
export const syndicateMaintenanceTool: CopilotToolDefinition<typeof syndicateInputSchema> = {
  ...maintenanceOverviewTool,
  name: 'syndicate_maintenance',
  description:
    'Analyse les tickets liés aux copropriétés. Sans syndicateId, porte sur toutes les copropriétés de l’agence. Accepte les filtres bien, prestataire, statut et priorité. onlyOverdue liste les tickets ouverts dont la date contractuelle est dépassée.',
  inputSchema: syndicateInputSchema,
  jsonSchema: {
    ...maintenanceOverviewTool.jsonSchema,
    properties: {
      ...(maintenanceOverviewTool.jsonSchema.properties as object),
      syndicateId: {
        type: 'string',
        format: 'uuid'
      }
    }
  },
  additionalPermissions: ['SYNDIC_VIEW'],
  feature: 'SYNDIC',
  execute: (input, ctx) => analyzeMaintenance(input, ctx, true)
};

async function analyzeMaintenance(
  input: z.infer<typeof inputSchema> & { syndicateId?: string },
  ctx: CopilotToolContext,
  syndicateScope: boolean
) {
  assertToolPermission(ctx, permission);
  if (syndicateScope) assertToolPermission(ctx, 'SYNDIC_VIEW');
  const syndicateId = input.syndicateId;
  let syndicate: { name: string } | null = null;
  if (syndicateId) {
    syndicate = await prisma.syndicate.findFirst({
      where: { id: syndicateId, tenantId: ctx.tenantId, status: NOT_IN_LIQUIDATION },
      select: { name: true }
    });
    if (!syndicate) throw new NotFoundError();
  }
  if (input.propertyId) await getPropertyForTenant(input.propertyId, ctx.tenantId);
  if (
    input.vendorId &&
    !(await prisma.maintenanceVendor.findFirst({
      where: { id: input.vendorId, tenant_id: ctx.tenantId },
      select: { id: true }
    }))
  )
    throw new NotFoundError();
  const now = new Date();
  const today = startOfMaintenanceDay(now);
  const where = {
    tenant_id: ctx.tenantId,
    property: propertyTenantWhere(ctx.tenantId),
    property_id: input.propertyId,
    assigned_vendor_id: input.vendorId,
    priority: input.priority,
    status: input.status,
    ...(input.onlyOverdue ? { AND: [{ status: { in: OPEN_TICKET_STATUSES }, contract_due_date: { lt: today } }] } : {}),
    ...(syndicateScope
      ? { syndicateLink: { is: { syndicateId, syndicate: { tenantId: ctx.tenantId, status: NOT_IN_LIQUIDATION } } } }
      : {})
  };
  const tickets = await prisma.maintenanceTicket.findMany({
    where,
    select: {
      id: true,
      title: true,
      status: true,
      priority: true,
      declared_at: true,
      resolved_at: true,
      contract_due_date: true,
      property: { select: { title: true } },
      ...(syndicateScope && !syndicateId
        ? { syndicateLink: { select: { syndicateId: true, syndicate: { select: { name: true } } } } }
        : {})
    },
    orderBy: input.onlyOverdue ? [{ contract_due_date: 'asc' }, { id: 'asc' }] : undefined,
    take: (input.onlyOverdue ? COPILOT_ARTIFACT_MAX_ROWS : maxTickets) + 1
  });
  if (tickets.length > maxTickets)
    throw new BadRequestError(t('Le volume des tickets dépasse la limite de cette analyse.'));
  // Toutes copropriétés : le résultat est ventilé par copropriété.
  const byBuilding = syndicateScope && !syndicateId;
  type Link = { syndicateId: string; syndicate: { name: string } };
  const linkOf = (ticket: unknown) => (ticket as { syndicateLink?: Link | null }).syndicateLink;
  const names = byBuilding
    ? syndicateLabels(
        [
          ...new Map(
            tickets.flatMap(ticket => {
              const link = linkOf(ticket);
              return link ? [[link.syndicateId, link.syndicate.name] as const] : [];
            })
          )
        ].map(([id, name]) => ({ id, name }))
      )
    : new Map<string, string>();
  const nameOf = (ticket: unknown) => names.get(linkOf(ticket)?.syndicateId ?? '') ?? '';
  const buildings = new Map<
    string,
    { syndicate: string; total: number; open: number; urgent: number; overdue: number }
  >();
  const groups = new Map<
    string,
    {
      syndicate: string;
      status: MaintenanceTicketStatus;
      priority: MaintenanceTicketPriority;
      count: number;
      open: number;
      openDays: number;
      overdue: number;
      withoutDeadline: number;
      resolved: number;
      resolutionDays: number;
    }
  >();
  let open = 0;
  let urgent = 0;
  let overdue = 0;
  for (const ticket of tickets) {
    const { status, priority } = ticket;
    const name = byBuilding ? nameOf(ticket) : '';
    const key = JSON.stringify([name, status, priority]);
    const building = buildings.get(name) ?? { syndicate: name, total: 0, open: 0, urgent: 0, overdue: 0 };
    building.total++;
    buildings.set(name, building);
    const group = groups.get(key) ?? {
      syndicate: name,
      status,
      priority,
      count: 0,
      open: 0,
      openDays: 0,
      overdue: 0,
      withoutDeadline: 0,
      resolved: 0,
      resolutionDays: 0
    };
    group.count++;
    if (OPEN_TICKET_STATUSES.includes(status)) {
      group.open++;
      group.openDays += Math.max(0, now.getTime() - ticket.declared_at.getTime()) / dayMs;
      open++;
      building.open++;
      if (priority === MaintenanceTicketPriority.URGENT) {
        urgent++;
        building.urgent++;
      }
      if (isOpenMaintenanceOverdue(status, ticket.contract_due_date, today)) {
        group.overdue++;
        overdue++;
        building.overdue++;
      }
      if (!ticket.contract_due_date) group.withoutDeadline++;
    }
    if (status === MaintenanceTicketStatus.RESOLVED && ticket.resolved_at && ticket.resolved_at >= ticket.declared_at) {
      group.resolved++;
      group.resolutionDays += (ticket.resolved_at.getTime() - ticket.declared_at.getTime()) / dayMs;
    }
    groups.set(key, group);
  }
  const summaryRows = [...groups.values()]
    .sort(
      (a, b) =>
        a.syndicate.localeCompare(b.syndicate) ||
        b.count - a.count ||
        a.status.localeCompare(b.status) ||
        a.priority.localeCompare(b.priority)
    )
    .map(group => ({
      ...(byBuilding ? { syndicate: group.syndicate } : {}),
      status: group.status,
      priority: group.priority,
      count: group.count,
      open: group.open,
      urgent: group.priority === MaintenanceTicketPriority.URGENT ? group.open : 0,
      overdue: group.overdue,
      withoutDeadline: group.withoutDeadline,
      averageAge: group.open ? Math.round((group.openDays / group.open) * 10) / 10 : null,
      averageResolution: group.resolved ? Math.round((group.resolutionDays / group.resolved) * 10) / 10 : null
    }));
  const period = now.toISOString().slice(0, 10);
  const href = '/tenant/' + encodeURIComponent(ctx.tenantId) + '/admin/maintenance/tickets';
  const rows: Record<string, string | number | null>[] = input.onlyOverdue
    ? tickets.slice(0, COPILOT_ARTIFACT_MAX_ROWS).map(ticket => ({
        ...(byBuilding ? { syndicate: nameOf(ticket) } : {}),
        ticket: ticket.title,
        href: `${href}/${encodeURIComponent(ticket.id)}`,
        property: ticket.property.title,
        status: ticket.status,
        priority: ticket.priority,
        contractDueDate: ticket.contract_due_date?.toISOString().slice(0, 10) ?? null
      }))
    : wholeBuildings(summaryRows);
  const truncated = input.onlyOverdue ? tickets.length > rows.length : summaryRows.length > rows.length;
  const buildingColumn = byBuilding ? [{ key: 'syndicate', label: t('Copropriété') }] : [];
  const artifact: AnalysisTable = {
    kind: 'table',
    id: randomUUID(),
    title: input.onlyOverdue ? t('Tickets de maintenance en retard') : t('Suivi des tickets de maintenance'),
    query: syndicateScope ? { ...input, tool: 'syndicate_maintenance' } : { ...input, tool: 'maintenance_overview' },
    columns: input.onlyOverdue
      ? [
          ...buildingColumn,
          { key: 'ticket', label: t('Ticket'), linkKey: 'href' },
          { key: 'property', label: t('Bien') },
          { key: 'status', label: t('Statut') },
          { key: 'priority', label: t('Priorité') },
          { key: 'contractDueDate', label: t('Échéance contractuelle'), type: 'date' }
        ]
      : [
          ...buildingColumn,
          { key: 'status', label: t('Statut') },
          { key: 'priority', label: t('Priorité') },
          { key: 'count', label: t('Nombre de tickets'), type: 'number' },
          { key: 'open', label: t('Tickets ouverts'), type: 'number' },
          { key: 'urgent', label: t('Tickets urgents ouverts'), type: 'number' },
          { key: 'overdue', label: t('Tickets en retard'), type: 'number' },
          { key: 'withoutDeadline', label: t('Tickets ouverts sans échéance'), type: 'number' },
          { key: 'averageAge', label: t('Ancienneté moyenne des tickets ouverts (jours)'), type: 'number' },
          { key: 'averageResolution', label: t('Délai moyen de résolution (jours)'), type: 'number' }
        ],
    rows,
    truncated,
    provenance: {
      source: t('Maintenance'),
      href: byBuilding ? `/tenant/${encodeURIComponent(ctx.tenantId)}/syndics` : href,
      period,
      calculatedAt: now.toISOString(),
      rules: [
        t(
          'Les tickets déclarés, assignés et en cours sont ouverts. Les tickets urgents comptés sont ceux qui restent ouverts.'
        ),
        t(
          'L’ancienneté part de la déclaration. Le délai de résolution utilise les dates enregistrées des tickets résolus.'
        ),
        t(
          'Un ticket ouvert est en retard à partir du lendemain de son échéance contractuelle, en UTC. Les tickets ouverts sans échéance sont comptés à part.'
        ),
        ...(syndicate ? [t('Copropriété retenue : {{name}}', { name: syndicate.name })] : []),
        ...(input.propertyId ? [t('Cette analyse est filtrée sur un seul bien.')] : []),
        ...(input.vendorId ? [t('Cette analyse est filtrée sur un seul prestataire.')] : []),
        ...(input.status ? [t('Statut filtré : {{value}}', { value: input.status })] : []),
        ...(input.priority ? [t('Priorité filtrée : {{value}}', { value: input.priority })] : [])
      ]
    }
  };
  // Résumé par copropriété, seulement quand tous les tickets ont été lus.
  const complete = !(input.onlyOverdue && truncated);
  // Liste des retards coupée : le total exact est recompté avec le même filtre.
  const total = complete ? tickets.length : await prisma.maintenanceTicket.count({ where });
  const items = rows.slice(0, 8);
  return outcome(
    {
      artifactId: artifact.id,
      total,
      ...(complete ? { open, urgent, overdue } : {}),
      truncated: truncated || rows.length > items.length || (byBuilding && complete && buildings.size > maxSummaries),
      ...(byBuilding && complete
        ? {
            syndicatesTotal: buildings.size,
            summary: [...buildings.values()]
              .sort((a, b) => b.overdue - a.overdue || b.open - a.open || a.syndicate.localeCompare(b.syndicate))
              .slice(0, maxSummaries)
          }
        : {}),
      columns: artifact.columns.map(column => column.key),
      items
    },
    { type: 'artifact', artifact }
  );
}

/** Plafonne le tableau ventilé sans couper une copropriété en deux. */
function wholeBuildings<T extends { syndicate?: string }>(rows: T[]): T[] {
  if (rows.length <= COPILOT_ARTIFACT_MAX_ROWS) return rows;
  const next = rows[COPILOT_ARTIFACT_MAX_ROWS].syndicate;
  const head = rows.slice(0, COPILOT_ARTIFACT_MAX_ROWS);
  return head.filter(row => row.syndicate !== next);
}
