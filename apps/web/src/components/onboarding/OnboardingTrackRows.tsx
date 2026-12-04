import React from 'react';
import { t } from '../../i18n/t';
import type { OnboardingTrackView } from '../../services/onboarding-service';
import { OnboardingProgressBar } from './OnboardingProgress';
import { formatOnboardingPercent } from './onboarding-utils';

/**
 * Une ligne par parcours (Syndic, Gestion locative…) sur la carte d'accueil,
 * affichée seulement quand l'agence en a plusieurs : avec un seul parcours,
 * l'anneau dit déjà tout.
 *
 * Libellé et pourcentage sur une ligne, barre pleine largeur dessous : la
 * disposition tient à 320 px comme sur grand écran, et se retourne d'elle-même
 * en arabe (aucune propriété physique).
 */

/** Un parcours est terminé quand tous ses objectifs applicables sont faits. */
function trackCompleted(track: OnboardingTrackView): boolean {
  const done = Number(track.doneCount);
  const total = Number(track.totalCount);
  return Number.isFinite(done) && Number.isFinite(total) && total > 0 && done >= total;
}

function TrackRow({ track }: { track: OnboardingTrackView }) {
  const completed = trackCompleted(track);
  const label = String(track.label ?? '');
  // Parcours entièrement écarté (API : percent 100, totalCount 0) : ni « 99 % » ni barre.
  if (Number(track.totalCount) === 0) {
    return (
      <li
        style={{
          display: 'flex',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          gap: 'var(--space-2)'
        }}
      >
        <span style={{ minWidth: 0, overflowWrap: 'anywhere', color: 'var(--text-primary)' }}>{label}</span>
        <span
          style={{
            flexShrink: 0,
            paddingInline: 'var(--space-2)',
            borderRadius: 'var(--radius-full)',
            background: 'var(--surface-sunken)',
            color: 'var(--text-secondary)',
            fontSize: 'var(--font-size-caption)',
            lineHeight: 'var(--line-height-caption)',
            fontWeight: 600
          }}
        >
          {t('Non concerné')}
        </span>
      </li>
    );
  }
  return (
    <li style={{ display: 'grid', gap: 'var(--space-1)' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          gap: 'var(--space-2)'
        }}
      >
        <span style={{ minWidth: 0, overflowWrap: 'anywhere', color: 'var(--text-primary)' }}>{label}</span>
        {/* Le pourcentage est déjà annoncé par la barre (aria-valuetext). */}
        <span
          aria-hidden
          style={{
            flexShrink: 0,
            fontWeight: 600,
            fontVariantNumeric: 'tabular-nums',
            color: completed ? 'var(--color-success-text)' : 'var(--text-secondary)'
          }}
        >
          {formatOnboardingPercent(Number(track.percent), completed)}
        </span>
      </div>
      <OnboardingProgressBar
        percent={Number(track.percent)}
        completed={completed}
        showInfo={false}
        label={t('Avancement du parcours {{parcours}}', { parcours: label })}
      />
    </li>
  );
}

export function OnboardingTrackRows({ tracks }: { tracks: OnboardingTrackView[] }) {
  return (
    <ul
      aria-label={t('Avancement par parcours')}
      style={{
        listStyle: 'none',
        margin: 0,
        padding: 0,
        display: 'grid',
        gap: 'var(--space-3)',
        fontSize: 'var(--font-size-small)',
        lineHeight: 'var(--line-height-small)'
      }}
    >
      {tracks.map((track, index) => (
        <TrackRow key={`${String(track.key)}-${index}`} track={track} />
      ))}
    </ul>
  );
}
