/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Le job planifié ne doit jamais passer en FAILED une campagne dont l'envoi
 * a été gagné par un envoi manuel (ConflictError de sendCampaign).
 */
const findMany = jest.fn();
const update = jest.fn(async () => ({}));
const sendCampaign = jest.fn();

jest.mock('../../src/utils/database', () => ({
  prisma: {
    newsletterCampaign: { findMany: (...a: any[]) => findMany(...a), update: (...a: any[]) => (update as any)(...a) }
  }
}));
jest.mock('../../src/services/newsletter-campaign.service', () => ({
  sendCampaign: (...a: any[]) => sendCampaign(...a)
}));
jest.mock('../../src/utils/job-lock', () => ({ withJobLock: async (_k: string, _t: number, fn: any) => fn() }));
jest.mock('../../src/utils/tenant-context', () => ({
  runWithTenantContext: async (_ctx: any, fn: any) => fn()
}));
jest.mock('node-cron', () => ({ schedule: jest.fn(() => ({ stop: jest.fn() })) }));

import { runNewsletterCampaignScheduler } from '../../src/jobs/newsletter-campaign-scheduler.job';
import { ConflictError } from '../../src/middleware/error-middleware';

describe("runNewsletterCampaignScheduler : conflit d'envoi", () => {
  beforeEach(() => {
    findMany.mockReset();
    update.mockClear();
    sendCampaign.mockReset();
    findMany.mockResolvedValue([
      { id: 'c1', tenantId: 't1' },
      { id: 'c2', tenantId: 't1' }
    ]);
  });

  it('un ConflictError ne passe pas la campagne en FAILED et la suivante est traitée', async () => {
    sendCampaign.mockRejectedValueOnce(new ConflictError('déjà en cours')).mockResolvedValueOnce(undefined);
    const result = await runNewsletterCampaignScheduler();
    expect(update).not.toHaveBeenCalled();
    expect(sendCampaign).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ sent: 1, failed: 0 });
  });

  it('une autre erreur passe toujours la campagne en FAILED', async () => {
    sendCampaign.mockRejectedValueOnce(new Error('smtp')).mockResolvedValueOnce(undefined);
    const result = await runNewsletterCampaignScheduler();
    expect(update).toHaveBeenCalledTimes(1);
    expect((update.mock.calls[0] as any[])[0].data).toEqual({ status: 'FAILED' });
    expect(result).toEqual({ sent: 1, failed: 1 });
  });
});
