import { formatNumber } from '../../i18n/format';

/**
 * Utilitaires partagés par la carte d'accueil et la page « Objectifs de
 * démarrage » (spec 051). Aucun texte affiché ici : les libellés viennent de
 * l'API, déjà traduits, ou des composants via `t()`.
 */

/**
 * Pourcentage affiché : arrondi à l'entier INFÉRIEUR, borné à 0-100. 100 %
 * n'apparaît que lorsque tout est fait (`completed`) : 99,96 reste « 99 % ».
 */
export function onboardingPercentValue(percent: number, completed: boolean): number {
  if (completed) return 100;
  const value = Number.isFinite(percent) ? Math.floor(percent) : 0;
  return Math.min(99, Math.max(0, value));
}

/** « 40 % », chiffres selon la langue affichée. */
export function formatOnboardingPercent(percent: number, completed: boolean): string {
  return `${formatNumber(onboardingPercentValue(percent, completed), { maximumFractionDigits: 0 })} %`;
}

/** Poids d'un objectif : « +10 % », « +2,5 % » ; une décimale seulement si nécessaire. */
export function formatOnboardingPoints(points: number): string {
  const value = Number.isFinite(points) ? Math.max(0, points) : 0;
  return `+${formatNumber(value, { minimumFractionDigits: 0, maximumFractionDigits: 1 })} %`;
}

/** Sous-total d'une étape : « 12 / 40 », une décimale seulement si nécessaire. */
export function formatOnboardingStageTotal(earned: number, total: number): string {
  const format = (value: number) =>
    formatNumber(Number.isFinite(value) ? value : 0, { minimumFractionDigits: 0, maximumFractionDigits: 1 });
  return `${format(earned)} / ${format(total)}`;
}

/** Seul un chemin interne de l'application est suivi (« /tenant/… »), jamais une URL externe. */
export function internalHref(href: unknown): string | null {
  return typeof href === 'string' && href.startsWith('/') && !href.startsWith('//') ? href : null;
}

/**
 * Félicitations seulement si tout est fait ET qu'au moins un objectif l'a été.
 * Quand tout est écarté (« non concerné »), l'API renvoie `completed: true` avec
 * `doneCount: 0` : il n'y a rien à féliciter, ni « terminé » à mémoriser.
 */
export function isOnboardingCelebration(progress: { completed?: unknown; doneCount?: unknown }): boolean {
  return progress.completed === true && Number(progress.doneCount) > 0;
}

/** Tout est écarté : aucun objectif à atteindre pour le moment. */
export function isOnboardingNothingToDo(progress: { completed?: unknown; doneCount?: unknown }): boolean {
  return progress.completed === true && !(Number(progress.doneCount) > 0);
}

export type OnboardingStatusKind = 'done' | 'todo' | 'skipped' | 'neutral';

/**
 * `SKIPPED` = écarté par un administrateur (« non concerné »). Tout autre statut
 * que `DONE` / `TODO` / `SKIPPED` (valeur future de l'API) est neutre.
 */
export function onboardingStatusKind(status: unknown): OnboardingStatusKind {
  if (status === 'DONE') return 'done';
  if (status === 'TODO') return 'todo';
  if (status === 'SKIPPED') return 'skipped';
  return 'neutral';
}

/** Un 403 de l'API : la personne n'a pas le droit, la carte se masque sans message. */
export function isOnboardingForbidden(error: unknown): boolean {
  const response = (error as { response?: { status?: number } } | null | undefined)?.response;
  return response?.status === 403;
}

/** Préfixe des clés localStorage de la carte masquée (même style que `help/tour-storage.ts`). */
export const ONBOARDING_HIDDEN_PREFIX = 'immotopia.onboarding.hidden.';

/** Valeurs stockées : masquée en cours de route, ou masquée une fois tout terminé. */
const HIDDEN_IN_PROGRESS = '1';
const HIDDEN_COMPLETED = 'completed';

export type OnboardingHiddenState = 'visible' | 'hidden' | 'hidden-completed';

/** Une clé par agence ET par utilisateur : deux collaborateurs d'un même poste ne se gênent pas. */
export function onboardingHiddenKey(tenantId: string, userId: string): string {
  return `${ONBOARDING_HIDDEN_PREFIX}${tenantId}.${userId}`;
}

export function readOnboardingHidden(tenantId: string, userId: string): OnboardingHiddenState {
  try {
    const value = window.localStorage.getItem(onboardingHiddenKey(tenantId, userId));
    if (value === HIDDEN_COMPLETED) return 'hidden-completed';
    if (value === HIDDEN_IN_PROGRESS) return 'hidden';
    return 'visible';
  } catch {
    // Stockage refusé : la carte reste affichée (la masquer ne serait pas mémorisé).
    return 'visible';
  }
}

/** Masque la carte. Masquée à 100 % (`completed`), elle ne revient plus. */
export function hideOnboardingCard(tenantId: string, userId: string, completed: boolean): void {
  try {
    window.localStorage.setItem(
      onboardingHiddenKey(tenantId, userId),
      completed ? HIDDEN_COMPLETED : HIDDEN_IN_PROGRESS
    );
  } catch {
    /* sans conséquence : la carte réapparaîtra au prochain chargement */
  }
}

/** Réaffiche la carte masquée en cours de route (jamais celle masquée à 100 %). */
export function showOnboardingCard(tenantId: string, userId: string): void {
  try {
    const key = onboardingHiddenKey(tenantId, userId);
    if (window.localStorage.getItem(key) === HIDDEN_IN_PROGRESS) window.localStorage.removeItem(key);
  } catch {
    /* sans conséquence */
  }
}
