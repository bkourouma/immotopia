/**
 * Parcours « Promotion et chantiers » de l'assistant de démarrage (spec 051, §8.3).
 * Squelette du lot 0 : le bloc commun « Mon agence » seul ; les étapes métier
 * arrivent avec le lot P.
 */
import { t } from '../../../i18n';
import type { OnboardingTrackDefinition } from '../types';
import { agencyCommonStage } from './common';

export const promoterTrack: OnboardingTrackDefinition = {
  key: 'PROMOTER',
  label: () => t('Promotion et chantiers'),
  stages: [
    agencyCommonStage
    // Étapes métier : lot P
  ]
};
