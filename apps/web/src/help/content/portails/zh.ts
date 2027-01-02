import type { HelpEntry } from '../../types';
import locataire from './zh/locataire';
import proprietaireBiens from './zh/proprietaire-biens';
import proprietaireSuivi from './zh/proprietaire-suivi';

/**
 * Fiches d'aide du module « portails » (zh) : simple concatenation des zones
 * de `./zh/<zone>.ts` (voir docs/aide/GUIDE_REDACTION.md, « Decoupage par zone »).
 */
const entries: HelpEntry[] = [...locataire, ...proprietaireBiens, ...proprietaireSuivi];

export default entries;
