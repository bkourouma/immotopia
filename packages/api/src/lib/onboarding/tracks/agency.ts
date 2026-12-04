/**
 * Parcours « Gestion locative » de l'assistant de démarrage (spec 051, §8.3).
 * Squelette du lot 0 : le bloc commun « Mon agence » seul ; les étapes métier
 * arrivent avec le lot L.
 */
import { t } from '../../../i18n';
import type { OnboardingTrackDefinition } from '../types';
import { agencyCommonStage } from './common';

export const agencyTrack: OnboardingTrackDefinition = {
  key: 'AGENCY',
  label: () => t('Gestion locative'),
  stages: [
    agencyCommonStage
    // Étapes métier : lot L
  ]
};
