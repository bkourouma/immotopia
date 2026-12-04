/**
 * Parcours « Syndic de copropriété » de l'assistant de démarrage (spec 051, §8.3).
 * Squelette du lot 0 : le bloc commun « Mon agence » seul ; les étapes métier
 * arrivent avec le lot S.
 */
import { t } from '../../../i18n';
import type { OnboardingTrackDefinition } from '../types';
import { agencyCommonStage } from './common';

export const syndicTrack: OnboardingTrackDefinition = {
  key: 'SYNDIC',
  label: () => t('Syndic de copropriété'),
  stages: [
    agencyCommonStage
    // Étapes métier : lot S
  ]
};
