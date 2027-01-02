import { randomUUID } from 'node:crypto';
import { LeaseEventType, RentalLeaseStatus } from '@prisma/client';
import { z } from 'zod';
import { t } from '../../../i18n';
import { BadRequestError } from '../../../middleware/error-middleware';
import { prisma } from '../../../utils/database';
import { propertyTenantWhere } from '../../../utils/property-tenant-guard';
import type { AnalysisTable, CopilotToolContext, CopilotToolDefinition } from '../contracts';
import { leasePortfolioTool } from './portfolio';
import { monthPattern } from './rental-arrears';
import {
  buildForecast,
  collectionRates,
  endingLeaseItems,
  forecastMonths,
  forecastTotals,
  roundAmounts,
  shortLeaseNumber,
  type ForecastMonth,
  type ForecastRow
} from './rental-forecast-compute';
import { assertToolPermission, isoDay, outcome } from './tool-utils';

const PERMISSION = 'RENTAL_INSTALLMENTS_VIEW';
const MAX_LEASES = 5_000;
const MAX_INSTALLMENTS = 100_000;
const DEFAULT_MONTHS = 12;
const MAX_MONTHS = 24;
const MAX_ROWS = 500;
/** 24 mois en deux devises. */
const MAX_MODEL_ROWS = 48;
const MAX_RATE_RULES = 5;
const MODEL_COLUMNS = [
  'period',
  'currency',
  'contractual',
  'central',
  'prudent',
  'activeLeases',
  'endingLeases'
] as const;

const permissions = [
  ...new Set([leasePortfolioTool.requiredPermission, ...(leasePortfolioTool.additionalPermissions ?? [])])
];
const inputSchema = z
  .object({
    from: z.string().regex(monthPattern).optional(),
    months: z.number().int().min(1).max(MAX_MONTHS).optional()
  })
  .strict();

const monthOf = (year: number, monthIndex: number) => new Date(Date.UTC(year, monthIndex, 1)).toISOString().slice(0, 7);

interface Horizon {
  months: ForecastMonth[];
  /** Mois demandés mais déjà écoulés, écartés de la prévision. */
  elapsed?: { from: string; to: string };
}

/**
 * Mois à prévoir (défaut : à partir du mois prochain, en UTC). Un début passé
 * est borné au mois courant, la fin demandée ne change pas : une analyse
 * enregistrée reste rejouable tant que son horizon n'est pas entièrement écoulé.
 */
function forecastHorizon(from: string | undefined, count: number, now: Date): Horizon {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const current = monthOf(year, month);
  const requested = forecastMonths(from ?? monthOf(year, month + 1), count);
  const months = requested.filter(item => item.period >= current);
  if (!months.length) throw new BadRequestError(t('Cette prévision porte sur une période entièrement passée.'));
  if (months.length === requested.length) return { months };
  return { months, elapsed: { from: requested[0].period, to: monthOf(year, month - 1) } };
}

/**
 * Titre conservé tel quel au rejeu : il doit rester vrai. Fenêtre glissante :
 * sans dates. Début demandé : la période DEMANDÉE, même bornée ensuite.
 */
function forecastTitle(from: string | undefined, count: number): string {
  if (!from) return t('Prévision des encaissements locatifs des {{months}} prochains mois', { months: count });
  const requested = forecastMonths(from, count);
  return t('Prévision des encaissements locatifs de {{from}} à {{to}}', { from, to: requested[count - 1].period });
}

const leaseScope = (tenantId: string) => ({ tenant_id: tenantId, property: propertyTenantWhere(tenantId) });

/**
 * « En cours » = statut ACTIVE seul, comme la campagne de facturation : un bail
 * suspendu n'est pas facturé, un brouillon n'engage rien, un bail terminé ou
 * annulé ne produit plus de loyer. Une résiliation à effet futur reste ACTIVE
 * et s'arrête à sa date d'effet (`departureDate`).
 */
async function loadLeases(tenantId: string, currentStart: Date, end: Date) {
  const leases = await prisma.rentalLease.findMany({
    where: {
      ...leaseScope(tenantId),
      status: RentalLeaseStatus.ACTIVE,
      start_date: { lt: end },
      OR: [{ end_date: null }, { end_date: { gte: currentStart } }]
    },
    select: {
      id: true,
      tenant_id: true,
      lease_number: true,
      start_date: true,
      end_date: true,
      move_out_date: true,
      billing_frequency: true,
      due_day_of_month: true,
      currency: true,
      rent_amount: true,
      service_charge_amount: true,
      events: {
        where: { tenantId, type: { in: [LeaseEventType.REVISION, LeaseEventType.TERMINATION] } },
        orderBy: { createdAt: 'asc' },
        select: {
          type: true,
          effectiveDate: true,
          newRent: true,
          newCharges: true,
          previousRent: true,
          previousCharges: true
        }
      }
    },
    take: MAX_LEASES + 1
  });
  if (leases.length > MAX_LEASES) {
    throw new BadRequestError(t('Le volume des baux dépasse la limite de cette analyse.'));
  }
  return leases;
}

/** Les seuls (année, mois) de l'horizon. */
function periodFilter(months: ForecastMonth[]) {
  return [...new Set(months.map(item => item.year))].map(year => ({
    period_year: year,
    period_month: { in: months.filter(item => item.year === year).map(item => item.month) }
  }));
}

async function loadInstallments(tenantId: string, months: ForecastMonth[]) {
  const rows = await prisma.rentalInstallment.findMany({
    where: {
      tenant_id: tenantId,
      status: { not: 'CANCELED' },
      OR: periodFilter(months),
      lease: { ...leaseScope(tenantId), status: RentalLeaseStatus.ACTIVE }
    },
    select: {
      lease_id: true,
      period_year: true,
      period_month: true,
      currency: true,
      amount_rent: true,
      amount_service: true,
      amount_other_fees: true
    },
    take: MAX_INSTALLMENTS + 1
  });
  if (rows.length > MAX_INSTALLMENTS) {
    throw new BadRequestError(t('Le volume des échéances dépasse la limite de cette analyse.'));
  }
  return rows;
}

/** Baux restés Actif alors que leur fin est dépassée : non repris, mais signalés. */
async function loadExpiredActiveLeases(tenantId: string, currentStart: Date) {
  const where = { ...leaseScope(tenantId), status: RentalLeaseStatus.ACTIVE, end_date: { lt: currentStart } };
  const [count, leases] = await Promise.all([
    prisma.rentalLease.count({ where }),
    prisma.rentalLease.findMany({
      where,
      select: { lease_number: true, end_date: true },
      orderBy: [{ end_date: 'asc' }, { lease_number: 'asc' }],
      take: 15
    })
  ]);
  return {
    count,
    items: leases.map(lease => ({
      leaseNumber: shortLeaseNumber(lease.lease_number),
      endDate: isoDay(lease.end_date)
    }))
  };
}

/** Les 12 mois clos avant le mois courant. */
function rateWindow(now: Date) {
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const start = new Date(Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth(), 1));
  const last = new Date(end.getTime() - 1);
  return { start, end, from: start.toISOString().slice(0, 7), to: last.toISOString().slice(0, 7) };
}

async function loadRates(tenantId: string, start: Date, end: Date) {
  const rows = await prisma.rentalInstallment.findMany({
    where: {
      tenant_id: tenantId,
      due_date: { gte: start, lt: end },
      status: { not: 'CANCELED' },
      lease: leaseScope(tenantId)
    },
    select: { currency: true, amount_rent: true, amount_service: true, amount_other_fees: true, amount_paid: true },
    take: MAX_INSTALLMENTS + 1
  });
  if (rows.length > MAX_INSTALLMENTS) {
    throw new BadRequestError(t('Le volume des échéances dépasse la limite de cette analyse.'));
  }
  return collectionRates(
    rows.map(row => ({
      currency: row.currency,
      expected: row.amount_rent.plus(row.amount_service).plus(row.amount_other_fees),
      paid: row.amount_paid
    }))
  );
}

interface RateInfo {
  currency: string;
  ratePercent: number | null;
  from: string;
  to: string;
}

function rateRule({ currency, ratePercent, from, to }: RateInfo): string {
  if (ratePercent === null) {
    return t(
      'Aucun historique d’encaissement en {{currency}} de {{from}} à {{to}} : le scénario central reprend le dû contractuel et le scénario prudent le dû sans reconduction.',
      { currency, from, to }
    );
  }
  return t(
    'Taux d’encaissement observé en {{currency}} : {{rate}} % des loyers, charges et frais des échéances de {{from}} à {{to}}, hors pénalités.',
    { currency, rate: ratePercent, from, to }
  );
}

interface Exclusions {
  elapsed?: Horizon['elapsed'];
  expiredCount: number;
}

function exclusionRules({ elapsed, expiredCount }: Exclusions): string[] {
  return [
    ...(elapsed
      ? [t('Les mois déjà écoulés ({{from}} à {{to}}) ne sont pas prévus : consultez le réalisé.', elapsed)]
      : []),
    ...(expiredCount > 0
      ? [
          t(
            'Baux au statut Actif dont la date de fin est dépassée, non repris : {{count}}. Prolongez-les ou clôturez-les pour qu’ils comptent.',
            { count: expiredCount }
          )
        ]
      : [])
  ];
}

function forecastRules(rates: RateInfo[], exclusions: Exclusions): string[] {
  return [
    t(
      'Seuls les baux au statut Actif à la date du calcul, commencés avant la fin de la période et dont la date de fin n’est pas dépassée, sont repris.'
    ),
    t(
      'Le dû d’un mois est celui de l’échéance enregistrée (loyer, charges et autres frais, sans pénalité). À défaut, il est projeté depuis le bail, sa périodicité et les révisions de loyer enregistrées.'
    ),
    t(
      'Un mois déjà facturé reprend son échéance. Sans échéance, un bail résilié ou dont le départ est enregistré n’est plus projeté après cette date.'
    ),
    t('Dû contractuel : les baux arrivant à terme sont supposés reconduits aux mêmes conditions et encaissés à 100 %.'),
    t('Scénario central : dû contractuel multiplié par le taux d’encaissement observé.'),
    t('Scénario prudent : les baux arrivant à terme ne sont pas reconduits, puis le même taux s’applique.'),
    ...rates.slice(0, MAX_RATE_RULES).map(rateRule),
    ...(rates.length > MAX_RATE_RULES ? [t('Autres devises : taux non détaillés.')] : []),
    ...exclusionRules(exclusions),
    t(
      'Non compris : nouveaux baux sur des biens vacants, révisions de loyer non enregistrées, pénalités, dépôts de garantie et récupération des impayés existants.'
    ),
    t('Estimation, pas un engagement.')
  ];
}

function forecastTable(
  ctx: CopilotToolContext,
  rows: ForecastRow[],
  months: ForecastMonth[],
  rates: RateInfo[],
  now: Date,
  query: Extract<AnalysisTable['query'], { tool: 'rental_forecast' }>,
  exclusions: Exclusions
): AnalysisTable {
  const from = months[0].period;
  const to = months[months.length - 1].period;
  return {
    kind: 'table',
    id: randomUUID(),
    title: forecastTitle(query.from, query.months),
    query,
    columns: [
      { key: 'period', label: t('Période') },
      { key: 'currency', label: t('Devise') },
      { key: 'contractual', label: t('Dû contractuel'), type: 'currency' },
      { key: 'central', label: t('Scénario central'), type: 'currency' },
      { key: 'prudent', label: t('Scénario prudent'), type: 'currency' },
      { key: 'activeLeases', label: t('Baux comptés'), type: 'number' },
      { key: 'endingLeases', label: t('Baux arrivant à terme'), type: 'number' }
    ],
    rows: rows.slice(0, MAX_ROWS).map(row => ({ ...row, ...roundAmounts(row, row.currency) })),
    truncated: rows.length > MAX_ROWS,
    provenance: {
      source: t('Baux et échéances de la gestion locative'),
      href: `/tenant/${encodeURIComponent(ctx.tenantId)}/rental/leases?status=ACTIVE`,
      period: `${from} – ${to}`,
      calculatedAt: now.toISOString(),
      rules: forecastRules(rates, exclusions)
    }
  };
}

export const rentalForecastTool: CopilotToolDefinition<typeof inputSchema> = {
  name: 'rental_forecast',
  description:
    'Prévision des encaissements locatifs : à utiliser pour toute prévision d’encaissements ou de recettes locatives. Calcule par mois et par devise, depuis les baux actifs et leurs échéances, le dû contractuel, un scénario central (taux d’encaissement observé sur 12 mois) et un scénario prudent (sans reconduction des baux arrivant à terme). C’est une estimation, pas un engagement. Par défaut : les 12 mois qui suivent le mois en cours. Un début passé est borné au mois courant.',
  inputSchema,
  jsonSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      from: {
        type: 'string',
        pattern: monthPattern.source,
        description:
          'Premier mois AAAA-MM de la prévision. Un mois passé est accepté si la période n’est pas entièrement écoulée.'
      },
      months: { type: 'integer', minimum: 1, maximum: MAX_MONTHS, description: 'Nombre de mois, de 1 à 24.' }
    }
  },
  requiredPermission: PERMISSION,
  additionalPermissions: permissions,
  feature: 'RENTAL',
  kind: 'read',
  async execute(input, ctx) {
    assertToolPermission(ctx, PERMISSION);
    for (const permission of permissions) assertToolPermission(ctx, permission);
    const now = new Date();
    const requested = input.months ?? DEFAULT_MONTHS;
    const { months, elapsed } = forecastHorizon(input.from, requested, now);
    const last = months[months.length - 1];
    // Bornage sur le mois courant, pas sur le début demandé : un bail qui
    // finit entre les deux est en cours (reconduit, ou nul en prudent).
    const currentStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const window = rateWindow(now);
    const [leases, installments, observed, expired] = await Promise.all([
      loadLeases(ctx.tenantId, currentStart, new Date(Date.UTC(last.year, last.month, 1))),
      loadInstallments(ctx.tenantId, months),
      loadRates(ctx.tenantId, window.start, window.end),
      loadExpiredActiveLeases(ctx.tenantId, currentStart)
    ]);
    const rows = buildForecast(leases, installments, months, observed);
    const totals = forecastTotals(rows);
    const rates = totals.map(({ currency }) => ({
      currency,
      ratePercent: observed.get(currency)?.times(100).toDecimalPlaces(2).toNumber() ?? null,
      from: window.from,
      to: window.to
    }));
    // Sans `from`, la requête enregistrée reste sans début : chaque rejeu glisse.
    const query = {
      tool: 'rental_forecast' as const,
      ...(input.from ? { from: input.from } : {}),
      months: requested
    };
    const exclusions = { elapsed, expiredCount: expired.count };
    const artifact = forecastTable(ctx, rows, months, rates, now, query, exclusions);
    const ending = endingLeaseItems(leases, months);
    return outcome(
      {
        artifactId: artifact.id,
        from: months[0].period,
        to: last.period,
        months: months.length,
        rates,
        totals,
        endingLeases: { count: ending.length, items: ending.slice(0, 15) },
        expiredActiveLeases: expired,
        // Lignes en tableaux compacts : les 48 tiennent sous le plafond du modèle.
        columns: MODEL_COLUMNS,
        items: artifact.rows.slice(0, MAX_MODEL_ROWS).map(row => MODEL_COLUMNS.map(key => row[key])),
        ...(rows.length > MAX_MODEL_ROWS ? { truncated: true } : {})
      },
      { type: 'artifact', artifact }
    );
  }
};
