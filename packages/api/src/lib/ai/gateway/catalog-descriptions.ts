/**
 * Descriptions françaises des routes de lecture, agrégées par domaine (voir `descriptions/types.ts`).
 *
 * Importé par le GÉNÉRATEUR du catalogue (`catalog-builder.ts`) et les tests seulement :
 * il charge les schémas zod de tous les modules. L'exécution lit `catalog.generated.json`.
 */
import { FINANCE_DESCRIPTIONS } from './descriptions/finance';
import { GENERAL_DESCRIPTIONS } from './descriptions/general';
import { PATRIMOINE_DESCRIPTIONS } from './descriptions/patrimoine';
import { SYNDIC_DESCRIPTIONS } from './descriptions/syndics';
import type { RouteDescriptions } from './descriptions/types';

/** Les quatre sources, exposées pour que le test détecte une clé définie deux fois. */
export const DESCRIPTION_SOURCES: readonly RouteDescriptions[] = [
  FINANCE_DESCRIPTIONS,
  SYNDIC_DESCRIPTIONS,
  PATRIMOINE_DESCRIPTIONS,
  GENERAL_DESCRIPTIONS
];

export const CATALOG_DESCRIPTIONS: RouteDescriptions = Object.assign({}, ...DESCRIPTION_SOURCES);
