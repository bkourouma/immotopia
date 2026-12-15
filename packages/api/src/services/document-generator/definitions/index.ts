import type { DocumentDefinition } from '../types';
import { administratifDefinitions } from './administratif';
import { assuranceDefinitions } from './assurance';
import { diagnosticsDefinitions } from './diagnostics';
import { etatDesLieuxDefinitions } from './etat-des-lieux';
import { financierDefinitions } from './financier';
import { gestionDefinitions } from './gestion';
import { juridiqueDefinitions } from './juridique';
import { locatifDefinitions } from './locatif';
import { promotionDefinitions } from './promotion';
import { syndicDefinitions } from './syndic';
import { travauxDefinitions } from './travaux';
import { venteDefinitions } from './vente';

/**
 * Agrégat de TOUTES les définitions du catalogue : un fichier par catégorie, pour que les
 * lots de définitions ne se marchent pas dessus. Ajouter une catégorie = un fichier + une ligne ici.
 */
export const ALL_DEFINITIONS: DocumentDefinition[] = [
  ...locatifDefinitions,
  ...venteDefinitions,
  ...gestionDefinitions,
  ...syndicDefinitions,
  ...travauxDefinitions,
  ...administratifDefinitions,
  ...financierDefinitions,
  ...juridiqueDefinitions,
  ...etatDesLieuxDefinitions,
  ...promotionDefinitions,
  ...assuranceDefinitions,
  ...diagnosticsDefinitions
];
