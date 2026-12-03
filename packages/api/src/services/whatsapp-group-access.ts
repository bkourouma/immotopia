import { env } from '../config/env';
import { ForbiddenError } from '../middleware/error-middleware';
import { t } from '../i18n';

/**
 * Point d'entrée unique du groupe WhatsApp de la plateforme (A5-01).
 * Destination et lien d'invitation sont globaux : seules les agences listées dans
 * WHATSAPP_GROUP_ALLOWED_TENANT_IDS peuvent s'en servir. Liste vide = coupé pour tous.
 * `env` est lu à chaque appel (les tests peuvent le simuler).
 */
export function isWhatsappGroupAllowedForTenant(tenantId: string): boolean {
  const allowed = env.WHATSAPP_GROUP_ALLOWED_TENANT_IDS ?? [];
  return Boolean(tenantId) && allowed.includes(tenantId);
}

export function assertWhatsappGroupAllowedForTenant(tenantId: string): void {
  if (!isWhatsappGroupAllowedForTenant(tenantId)) {
    throw new ForbiddenError(t("Le groupe WhatsApp de la plateforme n'est pas disponible pour votre agence."));
  }
}
