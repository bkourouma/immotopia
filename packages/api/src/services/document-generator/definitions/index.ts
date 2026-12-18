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
/**
 * Une personne (locataire client, bailleur client) choisie à côté d'un bail OBLIGATOIRE doit être
 * partie à ce bail : l'étape dépend du bail (`dependsOn: 'lease'`), ce qui filtre la liste dans
 * l'assistant et fait contrôler le lien (`areLinked`) à la génération. Une étape qui déclare déjà
 * `dependsOn` est conservée telle quelle ; un bail facultatif n'impose rien.
 */
export function linkPartiesToLease(defs: DocumentDefinition[]): DocumentDefinition[] {
  return defs.map(def => {
    let leaseKey: string | undefined;
    let changed = false;
    const steps = def.steps.map(step => {
      if (step.kind !== 'entity') return step;
      if (step.entity === 'lease' && step.required && !leaseKey) leaseKey = step.key;
      if (leaseKey && (step.entity === 'tenantClient' || step.entity === 'owner') && !step.dependsOn) {
        changed = true;
        return { ...step, dependsOn: leaseKey };
      }
      return step;
    });
    return changed ? ({ ...def, steps } as DocumentDefinition) : def;
  });
}

export const ALL_DEFINITIONS: DocumentDefinition[] = linkPartiesToLease([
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
]);
