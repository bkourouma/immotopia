/**
 * Nom d'affichage du locataire principal pour le portail propriétaire (spec 053, lot 7).
 *
 * Le chargeur de faits (`../lease-facts.ts`) donne le nom du compte du locataire ; quand le
 * locataire n'a pas de compte, ce module cherche la fiche CRM, puis rend « Locataire ». Jamais
 * d'e-mail ni de téléphone. Une requête par nature, pour tous les clients du lot.
 */
import { t } from '../../../i18n';
import { prisma } from '../../../utils/database';

/** Nom de chaque client demandé : compte, sinon fiche CRM, sinon « Locataire ». */
export async function resolveRenterNames(tenantId: string, clientIds: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const unique = [...new Set(clientIds)];
  if (unique.length === 0) return names;

  const clients = await prisma.tenantClient.findMany({
    where: { tenantId, id: { in: unique } },
    select: { id: true, details: true, user: { select: { fullName: true } } }
  });
  const crmByClient = new Map<string, string>();
  for (const client of clients) {
    const own = client.user?.fullName?.trim();
    if (own) names.set(client.id, own);
    else {
      const crmId = (client.details as { crmContactId?: string } | null)?.crmContactId;
      if (crmId) crmByClient.set(client.id, crmId);
    }
  }
  if (crmByClient.size > 0) {
    const contacts = await prisma.crmContact.findMany({
      where: { tenantId, id: { in: [...new Set(crmByClient.values())] } },
      select: { id: true, firstName: true, lastName: true, legalName: true }
    });
    const labelById = new Map<string, string>();
    for (const c of contacts) {
      const label = c.legalName?.trim() || `${c.firstName ?? ''} ${c.lastName ?? ''}`.trim();
      if (label) labelById.set(c.id, label);
    }
    for (const [clientId, crmId] of crmByClient) {
      const label = labelById.get(crmId);
      if (label) names.set(clientId, label);
    }
  }
  for (const id of unique) if (!names.has(id)) names.set(id, t('Locataire'));
  return names;
}
