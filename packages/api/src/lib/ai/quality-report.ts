import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { t } from '../../i18n';
import { BadRequestError } from '../../middleware/error-middleware';
import { prisma } from '../../utils/database';

/**
 * Qualité de l'assistant, pour la plateforme (super-admin) : des compteurs, jamais de texte.
 *
 * Confidentialité : du journal d'audit, seuls `category`, `tool`, `status` et `reason` sont lus
 * dans `payload` ; des avis, seuls l'agence et le pouce. Ni question, ni réponse, ni commentaire,
 * ni extrait.
 */

/** Une date inexploitable par PostgreSQL (an 0000) est refusée à la validation. */
const day = z
  .string()
  .date()
  .refine(value => value >= '1970-01-01');

export const qualityReportQuery = z.object({ from: day.optional(), to: day.optional() }).strict();

const categoryKeys = [
  'answered',
  'partial',
  'clarification_asked',
  'tool_failed',
  'max_rounds',
  'refused',
  'error',
  'aborted',
  'unclassified'
] as const;
type Category = (typeof categoryKeys)[number];
type Counts = { turns: number; categories: Record<Category, number> };

const dayMs = 86_400_000;
const maxDays = 92;
const maxAgencies = 100;
const maxTools = 20;
const toolName = /^[a-z][a-z0-9_]{0,63}$/;
export const QUALITY_ROW_CAP = 200_000;

const emptyCounts = (): Counts => ({
  turns: 0,
  categories: Object.fromEntries(categoryKeys.map(key => [key, 0])) as Record<Category, number>
});

function add(target: Counts, category: Category, turns: number) {
  target.turns += turns;
  target.categories[category] += turns;
}

export async function assistantQualityReport(
  query: z.infer<typeof qualityReportQuery>,
  rowCap = QUALITY_ROW_CAP,
  now = new Date()
) {
  const to = query.to ?? now.toISOString().slice(0, 10);
  const toMs = Date.parse(to + 'T00:00:00Z');
  const from = query.from ?? new Date(toMs - 29 * dayMs).toISOString().slice(0, 10);
  const fromMs = Date.parse(from + 'T00:00:00Z');
  if (from > to) throw new BadRequestError(t('La période demandée est invalide.'));
  const days = (toMs - fromMs) / dayMs + 1;
  if (days > maxDays) throw new BadRequestError(t('La période demandée ne peut pas dépasser 92 jours.'));

  // `created_at` est un timestamp sans fuseau en UTC : bornes en dates, indépendantes de la session.
  const period = Prisma.sql`created_at >= ${from}::date AND created_at < ${to}::date + 1`;

  const [turnRows, toolRows, feedbackRows] = await Promise.all([
    prisma.$queryRaw<Array<{ tenantId: string | null; date: string; category: Category; turns: number }>>`
      WITH bounded AS (
        SELECT tenant_id, created_at, payload->>'category' AS category
        FROM audit_logs
        WHERE action_key = 'AI_CHAT_TURN' AND ${period}
        ORDER BY created_at DESC
        LIMIT ${rowCap}
      )
      SELECT tenant_id AS "tenantId",
             to_char(created_at, 'YYYY-MM-DD') AS date,
             CASE WHEN category IN (${Prisma.join([...categoryKeys])}) THEN category ELSE 'unclassified' END AS category,
             COUNT(*)::int AS turns
      FROM bounded
      GROUP BY 1, 2, 3`,
    // Un nom hors registre est du texte produit par le modèle : il est effacé dès la base.
    prisma.$queryRaw<Array<{ tool: string | null; calls: number; failed: number; denied: number }>>`
      WITH bounded AS (
        SELECT action_key,
               payload->>'tool' AS tool,
               payload->>'status' AS status,
               payload->>'reason' AS reason
        FROM audit_logs
        WHERE action_key IN ('AI_TOOL_CALLED', 'AI_TOOL_DENIED') AND ${period}
        ORDER BY created_at DESC
        LIMIT ${rowCap}
      )
      SELECT CASE WHEN reason IS DISTINCT FROM 'UNKNOWN_TOOL' AND tool ~ ${toolName.source} THEN tool END AS tool,
             COUNT(*)::int AS calls,
             COUNT(*) FILTER (WHERE action_key = 'AI_TOOL_CALLED' AND status IS DISTINCT FROM 'ok')::int AS failed,
             COUNT(*) FILTER (WHERE action_key = 'AI_TOOL_DENIED')::int AS denied
      FROM bounded
      GROUP BY 1`,
    prisma.assistantResponseFeedback.groupBy({
      by: ['tenantId', 'helpful'],
      where: { updatedAt: { gte: new Date(fromMs), lt: new Date(toMs + dayMs) } },
      _count: { _all: true }
    })
  ]);

  const totals = emptyCounts();
  const daily = new Map(
    Array.from({ length: days }, (_, index) => {
      const date = new Date(fromMs + index * dayMs).toISOString().slice(0, 10);
      return [date, { date, ...emptyCounts() }] as const;
    })
  );
  const agencies = new Map<string, Counts & { tenantId: string; helpful: number; unhelpful: number }>();
  const agencyOf = (tenantId: string) => {
    let agency = agencies.get(tenantId);
    if (!agency) {
      agency = { tenantId, ...emptyCounts(), helpful: 0, unhelpful: 0 };
      agencies.set(tenantId, agency);
    }
    return agency;
  };

  for (const row of turnRows) {
    add(totals, row.category, row.turns);
    const dayCounts = daily.get(row.date);
    if (dayCounts) add(dayCounts, row.category, row.turns);
    if (row.tenantId) add(agencyOf(row.tenantId), row.category, row.turns);
  }

  const feedback = { helpful: 0, unhelpful: 0 };
  for (const row of feedbackRows) {
    const key = row.helpful ? 'helpful' : 'unhelpful';
    feedback[key] += row._count._all;
    agencyOf(row.tenantId)[key] += row._count._all;
  }

  const listed = [...agencies.values()]
    .sort((a, b) => b.turns - a.turns || a.tenantId.localeCompare(b.tenantId))
    .slice(0, maxAgencies);
  const tenants = listed.length
    ? await prisma.tenant.findMany({
        where: { id: { in: listed.map(agency => agency.tenantId) } },
        select: { id: true, name: true }
      })
    : [];
  const names = new Map(tenants.map(tenant => [tenant.id, tenant.name]));

  // Les groupes couvrent toutes les lignes lues : leur somme dit si le plafond est atteint.
  const toolRowsRead = toolRows.reduce((sum, row) => sum + row.calls, 0);

  return {
    from,
    to,
    truncated: totals.turns >= rowCap || toolRowsRead >= rowCap,
    totals,
    daily: [...daily.values()],
    agencies: listed.map(({ tenantId, turns, categories, helpful, unhelpful }) => ({
      tenantId,
      agency: names.get(tenantId) ?? null,
      turns,
      categories,
      helpful,
      unhelpful
    })),
    tools: toolRows
      .filter(row => row.failed + row.denied > 0)
      .sort(
        (a, b) =>
          b.failed + b.denied - (a.failed + a.denied) || b.calls - a.calls || (a.tool ?? '').localeCompare(b.tool ?? '')
      )
      .slice(0, maxTools)
      .map(({ tool, calls, failed, denied }) => ({ tool, calls, failed, denied })),
    feedback
  };
}
