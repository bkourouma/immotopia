import type { HelpEntry } from '../../types';
import baux from './fr/baux';
import echeances from './fr/echeances';
import paiements from './fr/paiements';
import enligne from './fr/enligne';
import mandats from './fr/mandats';
import remises from './fr/remises';
import signatures from './fr/signatures';
import dossier from './fr/dossier';
import finsdebail from './fr/finsdebail';
import conges from './fr/conges';
import sorties from './fr/sorties';
import contentieux from './fr/contentieux';
import cloture from './fr/cloture';

/**
 * Fiches d'aide du module « locatif » (fr) : simple concatenation des zones
 * de `./fr/<zone>.ts` (voir docs/aide/GUIDE_REDACTION.md, « Decoupage par zone »).
 */
const entries: HelpEntry[] = [
  ...baux,
  ...echeances,
  ...paiements,
  ...enligne,
  ...mandats,
  ...remises,
  ...signatures,
  ...dossier,
  ...finsdebail,
  ...conges,
  ...sorties,
  ...contentieux,
  ...cloture
];

export default entries;
