import { CENTRAL_EXCLUSIONS } from './exclusions';
import { administrationModule } from './modules/administration';
import { constructionStockModule } from './modules/construction-stock';
import { financeModule } from './modules/finance';
import { maintenanceModule } from './modules/maintenance';
import { patrimoineModule } from './modules/patrimoine';
import { propertiesCrmModule } from './modules/properties-crm';
import { rentalModule } from './modules/rental';
import { syndicModule } from './modules/syndic';
import type { DataEntity, DataFeature, DataModule } from './types';

export interface DataRegistry {
  modules: readonly DataModule[];
  /** Toutes les entités, triées par nom de vue. */
  entities: readonly DataEntity[];
  centralExclusions: Readonly<Record<string, string>>;
}

export function buildRegistry(
  modules: readonly DataModule[],
  centralExclusions: Readonly<Record<string, string>> = CENTRAL_EXCLUSIONS
): DataRegistry {
  const entities = modules
    .flatMap(module => module.entities)
    // Ordre des points de code : indépendant de la langue du poste.
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { modules, entities, centralExclusions };
}

export const dataRegistry: DataRegistry = buildRegistry([
  rentalModule,
  propertiesCrmModule,
  financeModule,
  syndicModule,
  patrimoineModule,
  constructionStockModule,
  maintenanceModule,
  administrationModule
]);

export function findEntity(name: string, registry: DataRegistry = dataRegistry): DataEntity | undefined {
  return registry.entities.find(entity => entity.name === name);
}

/** Permissions citées par une restriction de lignes : les seules transmises à la base. */
export function rowPermissionKeys(registry: DataRegistry = dataRegistry): string[] {
  return [
    ...new Set(registry.entities.flatMap(entity => (entity.rowRestriction ? [entity.rowRestriction.permission] : [])))
  ].sort();
}

export interface DataAccess {
  permissions: ReadonlySet<string>;
  /** Modules d'abonnement ouverts en lecture ; `null` : abonnement non appliqué (même règle que les outils). */
  features: ReadonlySet<DataFeature> | null;
  /** Agence « biens propres seulement ». À passer à `true` si l'information manque. */
  ownAssetsOnly: boolean;
}

/** Vrai si l'utilisateur peut citer cette vue. À vérifier pour CHAQUE vue d'une requête. */
export function canReadEntity(entity: DataEntity, access: DataAccess): boolean {
  return (
    entity.permissions.length > 0 &&
    entity.permissions.every(permission => access.permissions.has(permission)) &&
    (access.features === null || access.features.has(entity.feature)) &&
    !(entity.thirdPartyManagement && access.ownAssetsOnly)
  );
}

export function readableEntities(access: DataAccess, registry: DataRegistry = dataRegistry): DataEntity[] {
  return registry.entities.filter(entity => canReadEntity(entity, access));
}
