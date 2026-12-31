import { t } from '../../i18n';
import { env } from '../../config/env';
import { AppError } from '../../middleware/error-middleware';
import { getUserPermissions } from '../../services/permission-service';
import { getEntitlements } from '../../services/subscription-v2-service';
import { logger } from '../../utils/logger';
import { getSubscriptionEnforcement } from '../subscription/enforcement';
import { evaluateFeatureAccess } from '../subscription/feature-access';
import type { CopilotToolDefinition } from './contracts';
import { readableEntities, type DataAccess } from './data-layer/registry';
import { ALL_TOOLS, toolsForUser, type ToolFeature } from './tools/registry';

const TOOL_FEATURES: readonly ToolFeature[] = [
  'CORE',
  'RENTAL',
  'SYNDIC',
  'CONSTRUCTION',
  'CRM',
  'SALES',
  'PATRIMOINE'
];
const THIRD_PARTY_TOOLS = new Set(['owner_statements', 'owner_payouts', 'owner_balances']);

/**
 * Modules de l'abonnement ouvrant chaque fonctionnalité d'outil. `undefined`
 * (aucun filtre) hors mode `enforce`. Les conversations persistantes exigent
 * un périmètre établi avant de relire des données déjà calculées.
 */
async function entitledFeatures(
  tenantId: string,
  requireFreshScope: boolean
): Promise<{ read: Set<ToolFeature>; write: Set<ToolFeature>; ownAssetsOnly: boolean } | undefined> {
  if (getSubscriptionEnforcement() !== 'enforce') return undefined;
  try {
    const entitlements = await getEntitlements(tenantId, { fresh: requireFreshScope });
    const allowed = (write: boolean) =>
      new Set(TOOL_FEATURES.filter(feature => evaluateFeatureAccess(entitlements, feature, write).allowed));
    return { read: allowed(false), write: allowed(true), ownAssetsOnly: entitlements.ownAssetsOnly };
  } catch (error) {
    logger.error('ImmoCopilot : droits d’abonnement indisponibles', { tenantId, error });
    if (requireFreshScope) throw new AppError(t('Les droits de l’assistant sont temporairement indisponibles.'), 503);
    return undefined;
  }
}

const DATA_TOOLS = new Set(['describe_data', 'query_data']);
const SQL_TOOLS = new Set([...DATA_TOOLS, 'rental_receipts_sql', 'rental_installments_sql']);

function dataAccess(
  permissions: ReadonlySet<string>,
  features: Awaited<ReturnType<typeof entitledFeatures>>
): DataAccess {
  return {
    permissions,
    features: features?.read ?? null,
    ownAssetsOnly: features?.ownAssetsOnly ?? false
  };
}

/**
 * Droits de lecture de la couche de données, même règle que les outils.
 * En mode `enforce`, des droits d'abonnement indisponibles refusent (503).
 */
export async function resolveDataAccess(tenantId: string, permissions: ReadonlySet<string>): Promise<DataAccess> {
  return dataAccess(permissions, await entitledFeatures(tenantId, true));
}

/** Ce que l'utilisateur peut réellement lire : la matière de la clé des fils enregistrés. */
export interface ScopePerimeter {
  ownAssetsOnly: boolean;
  /** Modules dont il lit au moins une vue ou un outil. */
  modules: ToolFeature[];
  /** Outils de lecture disponibles (les propositions d'écriture n'en font pas partie). */
  readTools: string[];
}

/**
 * Un module fermé sur lequel l'utilisateur ne lisait rien ne change pas son
 * périmètre. En mode `enforce`, des droits d'abonnement indisponibles refusent (503).
 */
export async function resolveScopePerimeter(
  tenantId: string,
  permissions: ReadonlySet<string>,
  toolNames: readonly string[]
): Promise<ScopePerimeter> {
  const access = await resolveDataAccess(tenantId, permissions);
  const definitions = new Map<string, CopilotToolDefinition>(ALL_TOOLS.map(tool => [tool.name, tool]));
  const readTools = toolNames.filter(name => definitions.get(name)?.kind !== 'proposal');
  const modules = new Set<ToolFeature>(readableEntities(access).map(entity => entity.feature));
  for (const name of readTools) {
    const tool = definitions.get(name);
    if (tool && (access.features === null || access.features.has(tool.feature))) modules.add(tool.feature);
  }
  return { ownAssetsOnly: access.ownAssetsOnly, modules: [...modules].sort(), readTools };
}

/** Outils que cet utilisateur peut employer : permission détenue et module d'abonnement inclus. */
export async function resolveAvailableTools(
  userId: string,
  tenantId: string,
  requireFreshScope = false
): Promise<{ permissions: Set<string>; tools: CopilotToolDefinition[]; unavailableFeatures: Set<ToolFeature> }> {
  const permissions = new Set(await getUserPermissions(userId, tenantId, { fresh: requireFreshScope }));
  const features = await entitledFeatures(tenantId, requireFreshScope);
  // Données : au moins une vue lisible, et jamais sur des droits d'abonnement indisponibles.
  const hasViews =
    (!!features || getSubscriptionEnforcement() !== 'enforce') &&
    readableEntities(dataAccess(permissions, features)).length > 0;
  // Une proposition prépare une écriture : elle exige l'accès en écriture au module.
  const tools = toolsForUser(permissions, features?.read).filter(tool => {
    if (!env.AI_ASSISTANT_SQL_URL && SQL_TOOLS.has(tool.name)) return false;
    if (DATA_TOOLS.has(tool.name) && !hasViews) return false;
    if (features?.ownAssetsOnly && THIRD_PARTY_TOOLS.has(tool.name)) return false;
    return tool.kind !== 'proposal' || !features || features.write.has(tool.feature);
  });
  // Fonctionnalités sans accès en lecture : un appel forgé reçoit MODULE_NOT_INCLUDED.
  const unavailableFeatures = new Set<ToolFeature>(
    features ? TOOL_FEATURES.filter(feature => !features.read.has(feature)) : []
  );
  return { permissions, tools, unavailableFeatures };
}
