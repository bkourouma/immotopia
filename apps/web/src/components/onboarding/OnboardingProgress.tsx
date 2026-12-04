import React from 'react';
import { Progress } from 'antd';
import { formatOnboardingPercent, onboardingPercentValue } from './onboarding-utils';

/**
 * Anneau et barre d'avancement des objectifs de démarrage, partagés par la
 * carte d'accueil et la page. Le visuel d'Ant Design est masqué aux lecteurs
 * d'écran ; l'enveloppe porte le rôle `progressbar` et un nom accessible
 * (`label`, déjà traduit par l'appelant).
 */

interface ProgressCommonProps {
  /** Pourcentage brut de l'API (1 décimale) : arrondi à l'entier inférieur à l'affichage. */
  percent: number;
  /** 100 % n'est affiché que si tout est fait. */
  completed: boolean;
  /** Nom accessible, ex. « Avancement des objectifs de démarrage ». */
  label: string;
}

function strokeColor(completed: boolean): string {
  return completed ? 'var(--color-success)' : 'var(--color-primary)';
}

/** Rail : `railColor` (Ant Design 6), `trailColor` étant déprécié. */
const RAIL_COLOR = 'var(--neutral-200)';

function ariaProps(percent: number, completed: boolean, label: string) {
  const value = onboardingPercentValue(percent, completed);
  return {
    role: 'progressbar',
    'aria-label': label,
    'aria-valuemin': 0,
    'aria-valuemax': 100,
    'aria-valuenow': value,
    'aria-valuetext': formatOnboardingPercent(percent, completed)
  } as const;
}

export function OnboardingProgressRing({
  percent,
  completed,
  label,
  size = 96
}: ProgressCommonProps & { size?: number }) {
  const value = onboardingPercentValue(percent, completed);
  return (
    <div {...ariaProps(percent, completed, label)} style={{ display: 'inline-flex', flexShrink: 0 }}>
      <Progress
        aria-hidden
        type="circle"
        percent={value}
        size={size}
        strokeWidth={9}
        strokeColor={strokeColor(completed)}
        railColor={RAIL_COLOR}
        format={() => (
          <span
            style={{
              fontWeight: 700,
              // Le chiffre suit la taille de l'anneau : lisible à 72 px comme à 120 px.
              fontSize: Math.max(14, Math.round(size * 0.2)),
              fontVariantNumeric: 'tabular-nums',
              color: completed ? 'var(--color-success-text)' : 'var(--text-primary)',
              whiteSpace: 'nowrap'
            }}
          >
            {formatOnboardingPercent(percent, completed)}
          </span>
        )}
      />
    </div>
  );
}

export function OnboardingProgressBar({
  percent,
  completed,
  label,
  showInfo = true
}: ProgressCommonProps & { showInfo?: boolean }) {
  const value = onboardingPercentValue(percent, completed);
  return (
    <div {...ariaProps(percent, completed, label)} style={{ minWidth: 0, flex: 1 }}>
      <Progress
        aria-hidden
        percent={value}
        size="small"
        showInfo={showInfo}
        strokeColor={strokeColor(completed)}
        railColor={RAIL_COLOR}
        format={() => formatOnboardingPercent(percent, completed)}
      />
    </div>
  );
}
