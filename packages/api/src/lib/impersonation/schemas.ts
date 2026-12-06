import { z } from 'zod';

/** Spec 050 : démarrage d'un accès support. Motif obligatoire, tracé au journal de plateforme. */
export const startImpersonationSchema = z
  .object({
    targetUserId: z.string().guid(),
    tenantId: z.string().guid(),
    reason: z.string().trim().min(10).max(500)
  })
  .strict();

export const impersonationTargetsQuerySchema = z.object({ tenantId: z.string().guid() }).strict();
