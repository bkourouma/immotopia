/**
 * Parcours « Patrimoine » de l'assistant de démarrage (spec 051, §8.3).
 * Squelette du lot 0 : le bloc commun « Mon agence » seul ; les étapes métier
 * arrivent avec le lot P. Le bloc commun reste dans la liste : il se retire
 * seul pour un espace particulier par son `appliesTo`.
 */
import { t } from '../../../i18n';
import type { OnboardingTrackDefinition } from '../types';
import { agencyCommonStage } from './common';

export const patrimoineTrack: OnboardingTrackDefinition = {
  key: 'PATRIMOINE',
  label: () => t('Patrimoine'),
  stages: [
    agencyCommonStage
    // Étapes métier : lot P
  ]
};
