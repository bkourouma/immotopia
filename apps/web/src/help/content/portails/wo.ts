import type { HelpEntry } from '../../types';
import locataire from './wo/locataire';
import proprietaireBiens from './wo/proprietaire-biens';
import proprietaireSuivi from './wo/proprietaire-suivi';

/**
 * Fiches d'aide du module « portails » (wo) : simple concatenation des zones
 * de `./wo/<zone>.ts` (voir docs/aide/GUIDE_REDACTION.md, « Decoupage par zone »).
 */
const entries: HelpEntry[] = [...locataire, ...proprietaireBiens, ...proprietaireSuivi];

export default entries;
