import { randomUUID } from 'node:crypto';
import { BatchType } from '@prisma/client';
import { z } from 'zod';
import { t } from '../../../i18n';
import { assertLotOfSyndicate, paidFromAllocations } from '../../syndics/charge-allocation';
import { fromCents, toCents } from '../../syndics/charge-allocation-plan';
import { computeOutstanding, deriveChargeCallStatus } from '../../syndics/finance-utils';
import { BadRequestError, NotFoundError } from '../../../middleware/error-middleware';
import { prisma } from '../../../utils/database';
import type { AnalysisTable, CopilotToolDefinition } from '../contracts';
import { assertToolPermission, MAX_MODEL_RESULT_BYTES, outcome } from './tool-utils';

const permission = 'SYNDIC_VIEW';
const maxCalls = 20_000;
const maxRows = 500;
const maxSample = 8;
const maxDetailSample = 25;
const maxSummaryCandidates = 100;
const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;
const inputSchema = z
  .object({
    syndicateId: z.string().guid().optional(),
    lotId: z.string().guid().optional(),
    year: z.number().int().min(1900).max(9998).optional(),
    month: z.string().regex(monthPattern).optional(),
    batchType: z.nativeEnum(BatchType).optional()
  })
  .strict();

/** L’application rend introuvable une copropriété en liquidation : les outils syndic aussi. */
export const NOT_IN_LIQUIDATION = { not: 'IN_LIQUIDATION' } as const;

/** Copropriété de l’agence, hors liquidation ; sinon la même erreur qu’une copropriété inconnue. */
export async function assertListedSyndicate(tenantId: string, syndicateId: string) {
  const syndicate = await prisma.syndicate.findFirst({
    where: { id: syndicateId, tenantId, status: NOT_IN_LIQUIDATION },
    select: { id: true }
  });
  if (!syndicate) throw new NotFoundError(t('Copropriété introuvable ou inaccessible.'));
}

/**
 * Retire des lignes d'échantillon, puis des lignes de résumé, jusqu'à tenir sous
 * `MAX_MODEL_RESULT_BYTES`. Les totaux ne sont jamais retirés.
 */
function fitModelResult(
  build: (items: number, summaries: number) => Record<string, unknown>,
  items: number,
  summaries: number
): Record<string, unknown> {
  let result = build(items, summaries);
  while (Buffer.byteLength(JSON.stringify(result), 'utf8') > MAX_MODEL_RESULT_BYTES && (items || summaries)) {
    if (items) items--;
    else summaries--;
    result = build(items, summaries);
  }
  return result;
}

/**
 * Nom affiché de chaque copropriété. Deux homonymes reçoivent un suffixe pour ne
 * pas être fusionnés dans un tableau croisé.
 */
export function syndicateLabels(syndicates: { id: string; name: string }[]): Map<string, string> {
  const uses = new Map<string, number>();
  for (const { name } of syndicates) uses.set(name, (uses.get(name) ?? 0) + 1);
  return new Map(
    syndicates.map(({ id, name }) => {
      const short = name.slice(0, 80);
      return [id, (uses.get(name) ?? 0) > 1 ? `${short} (${id.slice(0, 8)})` : short];
    })
  );
}

export const syndicateChargesTool: CopilotToolDefinition<typeof inputSchema> = {
  name: 'syndicate_charges',
  description:
    'Analyse les appels de charges par lot et devise : appelé, réglé par affectation, solde et retard actuels. Sélection par année ou mois de la date d’échéance, et éventuellement par copropriété, lot et type de campagne. Sans syndicateId, porte sur toutes les copropriétés de l’agence ; sans year, sur l’année du mois ou l’année en cours.',
  inputSchema,
  jsonSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      syndicateId: {
        type: 'string',
        format: 'uuid'
      },
      lotId: { type: 'string', format: 'uuid' },
      year: {
        type: 'integer',
        minimum: 1900,
        maximum: 9998
      },
      month: { type: 'string', pattern: monthPattern.source },
      batchType: { type: 'string', enum: Object.values(BatchType) }
    }
  },
  requiredPermission: permission,
  feature: 'SYNDIC',
  kind: 'read',
  async execute(input, ctx) {
    assertToolPermission(ctx, permission);
    const { lotId, month, batchType } = input;
    const now = new Date();
    const year = input.year ?? (month ? Number(month.slice(0, 4)) : now.getUTCFullYear());
    if (month && Number(month.slice(0, 4)) !== year) {
      throw new BadRequestError(t('Le mois doit appartenir à l’année sélectionnée.'));
    }
    let syndicateId = input.syndicateId;
    if (syndicateId) {
      await assertListedSyndicate(ctx.tenantId, syndicateId);
      if (lotId) await assertLotOfSyndicate(prisma, ctx.tenantId, syndicateId, lotId);
    } else if (lotId) {
      const lot = await prisma.syndicateLot.findFirst({
        where: { id: lotId, syndicate: { tenantId: ctx.tenantId, status: NOT_IN_LIQUIDATION } },
        select: { syndicateId: true }
      });
      if (!lot) throw new NotFoundError();
      syndicateId = lot.syndicateId;
    }
    const monthIndex = month ? Number(month.slice(5)) - 1 : 0;
    const listed = { tenantId: ctx.tenantId, status: NOT_IN_LIQUIDATION };
    const where = {
      syndicateId,
      syndicate: listed,
      lotId,
      lot: syndicateId ? { syndicateId } : { syndicate: listed },
      dueDate: {
        gte: new Date(Date.UTC(year, monthIndex, 1)),
        lt: new Date(Date.UTC(year, month ? monthIndex + 1 : 12, 1))
      },
      ...(batchType ? { batch: { syndicateId, batchType } } : {})
    };

    // Toutes copropriétés : seules des copropriétés entières entrent sous le plafond d'appels.
    let names = new Map<string, string>();
    const includedIds: string[] = [];
    let syndicatesTotal = 0;
    if (!syndicateId) {
      const counts = await prisma.chargeCall.groupBy({ by: ['syndicateId'], where, _count: { _all: true } });
      syndicatesTotal = counts.length;
      const syndicates = counts.length
        ? await prisma.syndicate.findMany({
            where: { id: { in: counts.map(row => row.syndicateId) }, ...listed },
            select: { id: true, name: true },
            orderBy: [{ name: 'asc' }, { id: 'asc' }]
          })
        : [];
      names = syndicateLabels(syndicates);
      const countById = new Map(counts.map(row => [row.syndicateId, row._count._all]));
      let total = 0;
      for (const syndicate of syndicates) {
        const count = countById.get(syndicate.id) ?? 0;
        if (total + count > maxCalls) continue;
        total += count;
        includedIds.push(syndicate.id);
      }
      if (syndicates.length && !includedIds.length) {
        throw new BadRequestError(t('Trop d’appels de charges. Précisez un mois ou un lot.'));
      }
    }

    const calls =
      !syndicateId && !includedIds.length
        ? []
        : await prisma.chargeCall.findMany({
            where: syndicateId ? where : { ...where, syndicateId: { in: includedIds } },
            select: {
              syndicateId: true,
              lotId: true,
              lot: { select: { lotNumber: true } },
              amount: true,
              currency: true,
              dueDate: true,
              status: true,
              allocations: {
                where: {
                  payment: {
                    lot: syndicateId
                      ? { syndicateId, syndicate: { tenantId: ctx.tenantId } }
                      : { syndicate: { tenantId: ctx.tenantId } }
                  }
                },
                select: { amount: true }
              }
            },
            take: maxCalls + 1
          });
    if (calls.length > maxCalls) {
      throw new BadRequestError(t('Trop d’appels de charges. Précisez un mois ou un lot.'));
    }

    const totals = new Map<
      string,
      {
        syndicateId: string;
        lot: string;
        currency: string;
        count: number;
        called: number;
        paid: number;
        outstanding: number;
        overdue: number;
      }
    >();
    for (const call of calls) {
      const currency = call.currency === 'FCFA' ? 'XOF' : call.currency;
      const key = JSON.stringify([call.lotId, currency]);
      const row = totals.get(key) ?? {
        syndicateId: syndicateId ?? call.syndicateId,
        lot: call.lot.lotNumber,
        currency,
        count: 0,
        called: 0,
        paid: 0,
        outstanding: 0,
        overdue: 0
      };
      const paid = paidFromAllocations(call.allocations);
      const remaining = computeOutstanding(Number(call.amount), paid);
      row.count += 1;
      row.called += toCents(call.amount);
      row.paid += toCents(paid);
      row.outstanding += toCents(remaining);
      if (deriveChargeCallStatus(call.status, call.dueDate, now) === 'OVERDUE') row.overdue += toCents(remaining);
      totals.set(key, row);
    }
    const cents = [...totals.values()].sort(
      (a, b) => a.currency.localeCompare(b.currency) || b.overdue - a.overdue || a.lot.localeCompare(b.lot)
    );
    // Le tableau (et lui seul) ne garde que des copropriétés entières, sauf si la première dépasse déjà seule.
    // Totaux et résumé portent toujours sur toutes les lignes calculées.
    let detail = cents;
    if (!syndicateId && cents.length > maxRows) {
      const fitting = new Set<string>();
      let total = 0;
      for (const id of includedIds) {
        const size = cents.filter(row => row.syndicateId === id).length;
        if (total + size > maxRows) continue;
        total += size;
        fitting.add(id);
      }
      if (fitting.size) detail = cents.filter(row => fitting.has(row.syndicateId));
    }
    const amounts = (row: { called: number; paid: number; outstanding: number; overdue: number }) => ({
      called: fromCents(row.called),
      paid: fromCents(row.paid),
      outstanding: fromCents(row.outstanding),
      overdue: fromCents(row.overdue)
    });
    const rows: Record<string, string | number>[] = detail.map(
      ({ syndicateId: id, lot, currency, count, ...sums }) => ({
        ...(syndicateId ? { lot } : { syndicate: names.get(id) ?? '', lot: `${names.get(id) ?? ''} — ${lot}` }),
        currency,
        count,
        ...amounts(sums)
      })
    );
    const partialSyndicates = !syndicateId && includedIds.length < syndicatesTotal;
    const displayed = Math.min(rows.length, maxRows);
    const detailCut = displayed < cents.length;
    const truncated = partialSyndicates || detailCut;
    const partialNote = partialSyndicates
      ? t('Résultat partiel : {{included}} copropriétés sur {{total}} sont incluses, en entier.', {
          included: includedIds.length,
          total: syndicatesTotal
        })
      : undefined;
    let detailNote: string | undefined;
    if (detailCut) {
      const values = { displayed, total: cents.length };
      detailNote = syndicateId
        ? t('Le tableau est coupé : {{displayed}} lignes sur {{total}} sont affichées.', values)
        : t(
            'Le tableau est coupé : {{displayed}} lignes sur {{total}} sont affichées. Les totaux restent complets.',
            values
          );
    }
    const sampleNote = 'items n’est qu’un échantillon des lignes : n’en déduis aucun total.';
    const period = month ?? String(year);
    const root = `/tenant/${encodeURIComponent(ctx.tenantId)}/syndics`;
    const artifact: AnalysisTable = {
      kind: 'table',
      id: randomUUID(),
      title: t('Analyse des charges de copropriété'),
      query: { tool: 'syndicate_charges', ...input, year },
      columns: [
        ...(syndicateId ? [] : [{ key: 'syndicate', label: t('Copropriété') }]),
        { key: 'lot', label: t('Lot') },
        { key: 'currency', label: t('Devise') },
        { key: 'count', label: t('Nombre d’appels'), type: 'number' },
        { key: 'called', label: t('Montant appelé'), type: 'currency' },
        { key: 'paid', label: t('Montant réglé'), type: 'currency' },
        { key: 'outstanding', label: t('Reste à payer'), type: 'currency' },
        { key: 'overdue', label: t('Montant en retard'), type: 'currency' }
      ],
      rows: rows.slice(0, maxRows),
      truncated,
      provenance: {
        source: t('Appels de charges'),
        href: syndicateId ? `${root}/${syndicateId}/charges` : root,
        period,
        calculatedAt: now.toISOString(),
        rules: [
          t(
            'La période sélectionne la date d’échéance. Les règlements affectés et le retard sont calculés à la date de consultation.'
          ),
          t('Le reste à payer de chaque appel vaut zéro en cas de trop-perçu. Les montants sont séparés par devise.'),
          ...(partialNote ? [partialNote] : []),
          ...(detailNote ? [detailNote] : [])
        ]
      }
    };
    // Totaux par devise sur toutes les lignes calculées, même quand le tableau est coupé.
    const byCurrency = new Map<string, { called: number; paid: number; outstanding: number; overdue: number }>();
    for (const row of cents) {
      const sum = byCurrency.get(row.currency) ?? { called: 0, paid: 0, outstanding: 0, overdue: 0 };
      sum.called += row.called;
      sum.paid += row.paid;
      sum.outstanding += row.outstanding;
      sum.overdue += row.overdue;
      byCurrency.set(row.currency, sum);
    }
    const currencyTotals = [...byCurrency].map(([currency, sums]) => ({ currency, ...amounts(sums) }));
    if (syndicateId) {
      const modelResult = fitModelResult(
        count => {
          const notes = [detailNote, count < cents.length ? sampleNote : undefined].filter(Boolean);
          return {
            artifactId: artifact.id,
            period,
            total: cents.length,
            displayed,
            count,
            truncated: count < cents.length,
            ...(notes.length ? { note: notes.join(' ') } : {}),
            syndicateTotals: currencyTotals,
            items: rows.slice(0, count)
          };
        },
        Math.min(rows.length, maxDetailSample),
        0
      );
      return outcome(modelResult, { type: 'artifact', artifact });
    }

    const summaries = new Map<
      string,
      { syndicateId: string; currency: string; called: number; paid: number; outstanding: number; overdue: number }
    >();
    for (const row of cents) {
      const key = JSON.stringify([row.syndicateId, row.currency]);
      const sum = summaries.get(key) ?? {
        syndicateId: row.syndicateId,
        currency: row.currency,
        called: 0,
        paid: 0,
        outstanding: 0,
        overdue: 0
      };
      sum.called += row.called;
      sum.paid += row.paid;
      sum.outstanding += row.outstanding;
      sum.overdue += row.overdue;
      summaries.set(key, sum);
    }
    const summary = [...summaries.values()]
      .sort((a, b) => a.currency.localeCompare(b.currency) || b.overdue - a.overdue)
      .map(({ syndicateId: id, currency, ...sums }) => ({
        syndicate: names.get(id) ?? '',
        currency,
        ...amounts(sums)
      }));
    const modelResult = fitModelResult(
      (count, shown) => {
        const notes = [
          partialNote,
          detailNote,
          count < cents.length ? sampleNote : undefined,
          shown < summary.length
            ? `summary ne montre que ${shown} lignes sur ${summary.length} ; agencyTotals reste complet.`
            : undefined
        ].filter(Boolean);
        return {
          artifactId: artifact.id,
          period,
          syndicatesTotal,
          syndicatesIncluded: includedIds.length,
          total: cents.length,
          displayed,
          count,
          truncated: partialSyndicates || count < cents.length || shown < summary.length,
          ...(notes.length ? { note: notes.join(' ') } : {}),
          agencyTotals: currencyTotals,
          summaryTotal: summary.length,
          summary: summary.slice(0, shown),
          items: rows.slice(0, count)
        };
      },
      Math.min(rows.length, maxSample),
      // Borne de départ : au-delà, le résumé dépasse de toute façon la taille permise.
      Math.min(summary.length, maxSummaryCandidates)
    );
    return outcome(modelResult, { type: 'artifact', artifact });
  }
};
