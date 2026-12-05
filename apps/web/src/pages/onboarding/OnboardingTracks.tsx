import React, { useId } from 'react';
import { Tabs, Typography } from 'antd';
import type { OnboardingTrackView } from '../../services/onboarding-service';
import { formatOnboardingPercent } from '../../components/onboarding/onboarding-utils';
import { OnboardingTrackPanel } from './OnboardingTrackPanel';
import { isTrackCompleted, isTrackSkipped } from './onboarding-page-utils';
import { t } from '../../i18n/t';

const { Title } = Typography;

function TrackTabLabel({ track }: { track: OnboardingTrackView }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 'var(--space-2)' }}>
      <span>{track.label}</span>
      <span style={{ color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
        {isTrackSkipped(track) ? t('Non concerné') : formatOnboardingPercent(track.percent, isTrackCompleted(track))}
      </span>
    </span>
  );
}

export interface OnboardingTracksProps {
  tracks: OnboardingTrackView[];
  isMobile: boolean;
}

/**
 * Les parcours de l'espace : un onglet par parcours (libellé de l'API et
 * pourcentage) quand il y en a plusieurs, un bloc simple sinon.
 */
export function OnboardingTracks({ tracks, isMobile }: OnboardingTracksProps) {
  const headingId = useId();
  if (tracks.length === 1) {
    return <OnboardingTrackPanel track={tracks[0]} showTitle isMobile={isMobile} />;
  }
  return (
    <section aria-labelledby={headingId}>
      <Title
        id={headingId}
        level={2}
        style={{ margin: 0, fontSize: 'var(--font-size-h2)', lineHeight: 'var(--line-height-h2)' }}
      >
        {t('Détail par parcours')}
      </Title>
      <Tabs
        items={tracks.map(track => ({
          key: track.key,
          label: <TrackTabLabel track={track} />,
          children: <OnboardingTrackPanel track={track} showTitle={false} isMobile={isMobile} />
        }))}
      />
    </section>
  );
}
