import type { HelpEntry } from '../../types';
import locataire from './es/locataire';
import proprietaireBiens from './es/proprietaire-biens';
import proprietaireSuivi from './es/proprietaire-suivi';

/**
 * Fiches d'aide du module « portails » (es) : simple concatenation des zones
 * de `./es/<zone>.ts` (voir docs/aide/GUIDE_REDACTION.md, « Decoupage par zone »).
 */
const entries: HelpEntry[] = [...locataire, ...proprietaireBiens, ...proprietaireSuivi];

export default entries;
