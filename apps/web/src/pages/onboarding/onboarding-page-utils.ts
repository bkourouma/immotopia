import { formatNumber } from '../../i18n/format';
import { t } from '../../i18n/t';
import { onboardingStatusKind } from '../../components/onboarding/onboarding-utils';
import type { OnboardingStageView, OnboardingTrackView } from '../../services/onboarding-service';

/**
 * Petits calculs et textes partagés par les sous-composants de la page
 * « Objectifs de démarrage ». Les libellés de l'API n'y passent jamais par `t()`.
 */

/** « 3 objectifs atteints sur 20 » ; singulier à 0 et 1, comme en français. */
export function objectivesReachedText(done: number, total: number): string {
  const values = { n: formatNumber(done), total: formatNumber(total) };
  return done <= 1
    ? t('{{n}} objectif atteint sur {{total}}', values)
    : t('{{n}} objectifs atteints sur {{total}}', values);
}

/** Un parcours est terminé quand tous ses objectifs applicables sont faits. */
export function isTrackCompleted(track: OnboardingTrackView): boolean {
  return track.totalCount > 0 && track.doneCount === track.totalCount;
}

/**
 * Une étape est terminée quand tous ses objectifs NON ÉCARTÉS sont faits : un
 * objectif « Non concerné » ne la bloque pas. On regarde les états plutôt que
 * de refaire l'arithmétique des points de l'API : deux décimales arrondies ne
 * doivent pas laisser une étape finie à « 99 % ».
 */
export function isStageCompleted(stage: OnboardingStageView): boolean {
  const counted = stage.objectives.filter(objective => onboardingStatusKind(objective.status) !== 'skipped');
  return counted.length > 0 && counted.every(objective => onboardingStatusKind(objective.status) === 'done');
}

/**
 * Étape entièrement écartée (« Non concerné ») : l'API lui donne un total de 0
 * point. On s'en tient à ce champ, sans recalculer les points côté web.
 */
export function isStageSkipped(stage: OnboardingStageView): boolean {
  return stage.pointsTotal === 0;
}

/** Parcours entièrement écarté : aucun objectif applicable selon l'API. */
export function isTrackSkipped(track: OnboardingTrackView): boolean {
  return track.totalCount === 0;
}

/** Avancement d'une étape en pourcentage brut (0 à 100), pour la barre. */
export function stagePercent(stage: OnboardingStageView): number {
  if (!(stage.pointsTotal > 0)) return 0;
  return (stage.pointsEarned / stage.pointsTotal) * 100;
}
