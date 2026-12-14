import * as cron from 'node-cron';

import { alertDepositRefundDeadlines } from '../lib/lease-endings/exit/deposit-refund-alerts';
import { sendLeaseEndingAlerts } from '../lib/lease-endings/alerts/send-lease-ending-alerts';
import { sendWeeklyDigest } from '../lib/lease-endings/alerts/weekly-digest';
import { flagRetentionExpired } from '../lib/lease-endings/archive/retention';
import { generateDueOccupancyIndemnities } from '../lib/lease-endings/legal/occupancy-indemnity';
import { trackPaymentPlans } from '../lib/lease-endings/legal/payment-plan-tracking';
import { remindLegalDeadlines } from '../lib/lease-endings/legal/legal-reminders';
import { applyEffectiveNotices } from '../lib/lease-endings/notices/apply-effective-notices';
import { processLeaseTerms } from '../lib/lease-endings/terms/process-lease-terms';
import { getSubscriptionEnforcement } from '../lib/subscription/enforcement';
import { evaluateFeatureAccess } from '../lib/subscription/feature-access';
import { getEntitlements } from '../services/subscription-v2-service';
import { prisma } from '../utils/database';
import { withJobLock } from '../utils/job-lock';
import { logger } from '../utils/logger';
import { runWithTenantContext } from '../utils/tenant-context';

/**
 * Tâche quotidienne des fins de bail (spec 053, contracts.md §9).
 *
 * Chaque jour à 6 h UTC (avant les alertes patrimoine de 7 h), chaque agence
 * active dont l'abonnement ouvre la fonctionnalité `RENTAL` est traitée tour à
 * tour, dans son propre contexte tenant (`runWithTenantContext`), jamais en
 * parallèle. Les passes s'enchaînent dans l'ordre du contrat :
 *
 * 1. `applyEffectiveNotices` (lot 2) ;
 * 2. `processLeaseTerms` (lot 1) ;
 * 3. `generateDueOccupancyIndemnities`, puis `trackPaymentPlans` (lot 3) ;
 * 4. `remindLegalDeadlines` (lot 3) ;
 * 5. `alertDepositRefundDeadlines` (lot 4) ;
 * 6. `sendLeaseEndingAlerts` (lot 1) ;
 * 7. `flagRetentionExpired` (lot 6) ;
 * 8. le lundi seulement : `sendWeeklyDigest` (lot 1).
 *
 * Chaque passe est isolée : celle qui échoue est journalisée et comptée dans
 * `errors`, sans arrêter les suivantes ni les agences suivantes. Les passes
 * sont des fonctions exportées de signature figée (`lib/lease-endings/**`) :
 * les lots 1 à 6 les remplissent sans rouvrir ce fichier.
 *
 * Abonnement : en mode `enforce`, une agence dont les droits n'ouvrent pas
 * `RENTAL` est ignorée (même règle que `assistant-rental-alert-job.ts`) ; en
 * `warn` ou `off`, toutes les agences actives sont traitées, comme le garde de
 * routes qui ne bloque alors rien.
 */

let job: cron.ScheduledTask | null = null;

const JOB_LOCK_NAME = 'lease-endings';
const JOB_LOCK_TTL_MS = 60 * 60 * 1000;
const MONDAY_UTC = 1;

export interface LeaseEndingsJobReport {
  tenants: number;
  renewed: number;
  ended: number;
  blocked: number;
  alerts: number;
  indemnities: number;
  reminders: number;
  errors: number;
}

/** Début de la journée UTC de `date` (minuit UTC). */
function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

/** Agence dont l'abonnement ouvre `RENTAL` (toujours vrai hors mode `enforce`). */
async function hasRentalAccess(tenantId: string): Promise<boolean> {
  if (getSubscriptionEnforcement() !== 'enforce') return true;
  const entitlements = await getEntitlements(tenantId, { fresh: true });
  return evaluateFeatureAccess(entitlements, 'RENTAL', false).allowed;
}

export async function runLeaseEndingsJob(options: { now?: Date } = {}): Promise<LeaseEndingsJobReport> {
  const now = options.now ?? new Date();
  const today = startOfUtcDay(now);
  const isDigestDay = today.getUTCDay() === MONDAY_UTC;

  const tenants = await prisma.tenant.findMany({
    where: { status: 'ACTIVE', isActive: true },
    select: { id: true },
    orderBy: { id: 'asc' }
  });

  const report: LeaseEndingsJobReport = {
    tenants: 0,
    renewed: 0,
    ended: 0,
    blocked: 0,
    alerts: 0,
    indemnities: 0,
    reminders: 0,
    errors: 0
  };

  for (const tenant of tenants) {
    const tenantId = tenant.id;
    try {
      if (!(await hasRentalAccess(tenantId))) continue;
    } catch (error) {
      report.errors += 1;
      logger.error('Lease endings job: subscription check failed', {
        tenantId,
        error: error instanceof Error ? error.message : String(error)
      });
      continue;
    }
    report.tenants += 1;

    await runWithTenantContext({ tenantId }, async () => {
      /** Exécute une passe isolée ; une erreur est journalisée et comptée, jamais propagée. */
      const run = async <T>(name: string, pass: () => Promise<T>, accumulate?: (result: T) => void) => {
        try {
          const result = await pass();
          accumulate?.(result);
        } catch (error) {
          report.errors += 1;
          logger.error('Lease endings job: pass failed', {
            tenantId,
            pass: name,
            error: error instanceof Error ? error.message : String(error)
          });
        }
      };
      const input = { tenantId, today };

      await run('applyEffectiveNotices', () => applyEffectiveNotices(input));
      await run(
        'processLeaseTerms',
        () => processLeaseTerms(input),
        result => {
          report.renewed += result.renewed;
          report.ended += result.ended;
          report.blocked += result.blocked;
        }
      );
      await run(
        'generateDueOccupancyIndemnities',
        () => generateDueOccupancyIndemnities(input),
        result => {
          report.indemnities += result.count;
        }
      );
      await run('trackPaymentPlans', () => trackPaymentPlans(input));
      await run(
        'remindLegalDeadlines',
        () => remindLegalDeadlines(input),
        result => {
          report.reminders += result.count;
        }
      );
      await run(
        'alertDepositRefundDeadlines',
        () => alertDepositRefundDeadlines(input),
        result => {
          report.alerts += result.count;
        }
      );
      await run(
        'sendLeaseEndingAlerts',
        () => sendLeaseEndingAlerts(input),
        result => {
          report.alerts += result.count;
        }
      );
      await run('flagRetentionExpired', () => flagRetentionExpired(input));
      if (isDigestDay) await run('sendWeeklyDigest', () => sendWeeklyDigest(input));
    });
  }

  logger.info('Lease endings job run completed', { ...report });
  return report;
}

export function startLeaseEndingsJob(): void {
  if (job) {
    logger.warn('Lease endings job is already running');
    return;
  }
  job = cron.schedule(
    '0 6 * * *',
    async () => {
      try {
        await withJobLock(JOB_LOCK_NAME, JOB_LOCK_TTL_MS, () => runLeaseEndingsJob());
      } catch (error) {
        logger.error('Error in lease endings job', {
          error: error instanceof Error ? error.message : String(error)
        });
      }
    },
    { timezone: 'UTC' }
  );
  logger.info('Lease endings job started (runs daily at 6:00 AM UTC)');
}

export function stopLeaseEndingsJob(): void {
  if (!job) return;
  job.stop();
  job = null;
  logger.info('Lease endings job stopped');
}
