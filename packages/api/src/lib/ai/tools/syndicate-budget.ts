import { randomUUID } from 'node:crypto';
import { BudgetStatus } from '@prisma/client';
import { z } from 'zod';
import { t } from '../../../i18n';
import { NotFoundError } from '../../../middleware/error-middleware';
import { prisma } from '../../../utils/database';
import { attachBudgetActuals, type WithBudgetActuals } from '../../syndics/budget-actuals';
import { roundMoney } from '../../syndics/finance-utils';
import type { AnalysisTable, CopilotToolDefinition } from '../contracts';
import { assertListedSyndicate, NOT_IN_LIQUIDATION, syndicateLabels } from './syndicate-charges';
import { assertToolPermission, outcome } from './tool-utils';

const permission = 'SYNDIC_VIEW';
const maxBudgets = 100;
const maxLines = 500;
/** `attachBudgetActuals` prend une copropriété : au plus un appel par copropriété incluse. */
const maxSyndicates = 20;
const maxHeaders = 1000;
const maxSummaries = 20;
const maxSample = 8;
const inputSchema = z
  .object({
    syndicateId: z.string().guid().optional(),
    fiscalYear: z.number().int().min(1900).max(9998).optional(),
    budgetId: z.string().guid().optional(),
    status: z.nativeEnum(BudgetStatus).optional()
  })
  .strict();

export const syndicateBudgetTool: CopilotToolDefinition<typeof inputSchema> = {
  name: 'syndicate_budget',
  description:
    'Compare le budget prévisionnel et le réalisé par poste. Affiche chaque budget séparément, avec filtres facultatifs par copropriété, exercice, budget et statut. Sans syndicateId, porte sur toutes les copropriétés de l’agence ; sans fiscalYear, sur l’année en cours. Avec budgetId, l’exercice est celui du budget désigné. L’écart est le prévisionnel moins le réalisé.',
  inputSchema,
  jsonSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      syndicateId: {
        type: 'string',
        format: 'uuid'
      },
      fiscalYear: {
        type: 'integer',
        minimum: 1900,
        maximum: 9998
      },
      budgetId: { type: 'string', format: 'uuid' },
      status: { type: 'string', enum: Object.values(BudgetStatus) }
    }
  },
  requiredPermission: permission,
  feature: 'SYNDIC',
  kind: 'read',
  async execute(input, ctx) {
    assertToolPermission(ctx, permission);
    const { syndicateId, budgetId, status } = input;
    // Un budget désigné porte son exercice : aucune année (demandée ou par défaut) ne doit l'exclure.
    const yearFilter = budgetId ? undefined : (input.fiscalYear ?? new Date().getUTCFullYear());
    if (syndicateId) await assertListedSyndicate(ctx.tenantId, syndicateId);
    const where = {
      id: budgetId,
      syndicateId,
      syndicate: { tenantId: ctx.tenantId, status: NOT_IN_LIQUIDATION },
      fiscalYear: yearFilter,
      status
    };
    const [counts, headers] = await Promise.all([
      prisma.syndicateBudget.groupBy({ by: ['syndicateId'], where, _count: { _all: true } }),
      prisma.syndicateBudget.findMany({
        where,
        select: {
          id: true,
          syndicateId: true,
          syndicate: { select: { name: true } },
          fiscalYear: true,
          _count: { select: { lines: true } }
        },
        orderBy: [{ syndicate: { name: 'asc' } }, { syndicateId: 'asc' }, { label: 'asc' }, { id: 'asc' }],
        take: maxHeaders
      })
    ]);
    if (budgetId && headers.length === 0) throw new NotFoundError(t('Budget de copropriété introuvable.'));
    const fiscalYear = yearFilter ?? headers[0].fiscalYear;
    const budgetsTotal = counts.reduce((sum, row) => sum + row._count._all, 0);
    const syndicatesTotal = counts.length;

    // Copropriétés entières d'abord ; à défaut, budgets entiers ; à défaut, les premiers postes d'un budget.
    const groups = new Map<string, typeof headers>();
    for (const header of headers) {
      groups.set(header.syndicateId, [...(groups.get(header.syndicateId) ?? []), header]);
    }
    const lineTotal = (list: typeof headers) => list.reduce((sum, header) => sum + header._count.lines, 0);
    let selected: typeof headers = [];
    let includedSyndicates = 0;
    for (const [id, list] of groups) {
      if (includedSyndicates >= maxSyndicates) break;
      const complete = list.length === counts.find(row => row.syndicateId === id)?._count._all;
      if (!complete || selected.length + list.length > maxBudgets) continue;
      if (lineTotal(selected) + lineTotal(list) > maxLines) continue;
      selected = selected.concat(list);
      includedSyndicates++;
    }
    if (!selected.length) {
      for (const header of headers) {
        if (selected.length >= maxBudgets || new Set(selected.map(b => b.syndicateId)).size >= maxSyndicates) break;
        if (lineTotal(selected) + header._count.lines <= maxLines) selected.push(header);
      }
      if (!selected.length) selected = headers.slice(0, 1);
    }

    const budgets = selected.length
      ? await prisma.syndicateBudget.findMany({
          where: { ...where, id: { in: selected.map(header => header.id) } },
          select: {
            id: true,
            syndicateId: true,
            syndicate: { select: { name: true } },
            label: true,
            fiscalYear: true,
            currency: true,
            status: true,
            lines: {
              select: { id: true, category: true, description: true, amountForecast: true, amountActual: true },
              orderBy: [{ category: 'asc' }, { description: 'asc' }, { id: 'asc' }],
              take: maxLines + 1
            }
          },
          orderBy: [{ syndicate: { name: 'asc' } }, { syndicateId: 'asc' }, { label: 'asc' }, { id: 'asc' }]
        })
      : [];

    const sliced = new Set<string>();
    let remaining = maxLines;
    const visibleBudgets = budgets
      .map(budget => {
        const lines = budget.lines.slice(0, remaining);
        remaining -= lines.length;
        if (lines.length < budget.lines.length) sliced.add(budget.id);
        return { ...budget, lines };
      })
      .filter(budget => budget.lines.length > 0);
    const calculated: WithBudgetActuals<(typeof visibleBudgets)[number]>[] = [];
    const ids = [...new Set(visibleBudgets.map(budget => budget.syndicateId))];
    for (const id of ids) {
      calculated.push(
        ...(await attachBudgetActuals(
          ctx.tenantId,
          id,
          visibleBudgets.filter(budget => budget.syndicateId === id)
        ))
      );
    }
    const names = syndicateId
      ? new Map<string, string>()
      : syndicateLabels(
          [...new Map(budgets.map(b => [b.syndicateId, b.syndicate.name] as const))].map(([id, name]) => ({ id, name }))
        );
    const partial = selected.length < budgetsTotal || sliced.size > 0;
    const partialNote = partial
      ? t(
          'Résultat partiel : {{budgets}} budgets sur {{budgetsTotal}} et {{syndicates}} copropriétés sur {{syndicatesTotal}} sont inclus.',
          {
            budgets: selected.length,
            budgetsTotal,
            syndicates: new Set(selected.map(b => b.syndicateId)).size,
            syndicatesTotal
          }
        )
      : undefined;
    const statusLabels: Record<BudgetStatus, string> = {
      DRAFT: t('Brouillon'),
      APPROVED: t('Approuvé'),
      REVISED: t('Révisé'),
      CLOSED: t('Clôturé')
    };
    const rows = calculated.flatMap(budget =>
      (budget.lines ?? []).map((line): Record<string, string | number | null> => {
        const forecast = Number(line.amountForecast);
        const name = names.get(budget.syndicateId);
        return {
          ...(syndicateId ? {} : { syndicate: name ?? '' }),
          budget: syndicateId ? budget.label : `${name} — ${budget.label}`,
          status: statusLabels[budget.status],
          currency: budget.currency === 'FCFA' ? 'XOF' : budget.currency,
          category: line.category,
          line: line.description,
          forecast,
          actual: line.actualTotal,
          variance: roundMoney(forecast - line.actualTotal)
        };
      })
    );
    const artifact: AnalysisTable = {
      kind: 'table',
      id: randomUUID(),
      title: t('Écarts budgétaires de copropriété'),
      query: { tool: 'syndicate_budget', ...input, fiscalYear },
      columns: [
        ...(syndicateId ? [] : [{ key: 'syndicate', label: t('Copropriété') }]),
        { key: 'budget', label: t('Budget') },
        { key: 'status', label: t('Statut') },
        { key: 'currency', label: t('Devise') },
        { key: 'category', label: t('Catégorie') },
        { key: 'line', label: t('Poste budgétaire') },
        { key: 'forecast', label: t('Prévisionnel'), type: 'currency' },
        { key: 'actual', label: t('Réalisé'), type: 'currency' },
        { key: 'variance', label: t('Écart'), type: 'currency' }
      ],
      rows,
      truncated: partial,
      provenance: {
        source: t('Budgets de copropriété'),
        href: `/tenant/${encodeURIComponent(ctx.tenantId)}/syndics${syndicateId ? `/${syndicateId}/budgets` : ''}`,
        period: String(fiscalYear),
        calculatedAt: new Date().toISOString(),
        rules: [
          t(
            'Le réalisé inclut les factures non annulées et les coûts d’incident rattachés au poste qui ne sont pas déjà comptabilisés.'
          ),
          t('L’écart correspond au prévisionnel moins le réalisé. Un écart négatif indique un dépassement.'),
          ...(partialNote ? [partialNote] : [])
        ]
      }
    };
    if (syndicateId) {
      return outcome(
        {
          artifactId: artifact.id,
          fiscalYear,
          items: rows.slice(0, 10),
          truncated: partial || rows.length > 10,
          ...(partialNote ? { note: partialNote } : {})
        },
        { type: 'artifact', artifact }
      );
    }
    // Clé avec le statut : deux versions d'un budget ne sont jamais additionnées. Un budget coupé est omis.
    const summaries = new Map<
      string,
      { syndicate: string; status: string; currency: string; forecast: number; actual: number; variance: number }
    >();
    for (const budget of calculated) {
      if (sliced.has(budget.id)) continue;
      const currency = budget.currency === 'FCFA' ? 'XOF' : budget.currency;
      const key = JSON.stringify([budget.syndicateId, budget.status, currency]);
      const sum = summaries.get(key) ?? {
        syndicate: names.get(budget.syndicateId) ?? '',
        status: statusLabels[budget.status],
        currency,
        forecast: 0,
        actual: 0,
        variance: 0
      };
      for (const line of budget.lines ?? []) {
        sum.forecast = roundMoney(sum.forecast + Number(line.amountForecast));
        sum.actual = roundMoney(sum.actual + line.actualTotal);
        sum.variance = roundMoney(sum.forecast - sum.actual);
      }
      summaries.set(key, sum);
    }
    const summary = [...summaries.values()].slice(0, maxSummaries);
    return outcome(
      {
        artifactId: artifact.id,
        fiscalYear,
        syndicatesTotal,
        truncated: partial || summaries.size > summary.length || rows.length > maxSample,
        ...(partialNote ? { note: partialNote } : {}),
        summary,
        items: rows.slice(0, maxSample)
      },
      { type: 'artifact', artifact }
    );
  }
};
