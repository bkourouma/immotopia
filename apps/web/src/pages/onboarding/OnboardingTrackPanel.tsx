import React, { useId } from 'react';
import { Typography } from 'antd';
import type { OnboardingStageView, OnboardingTrackView } from '../../services/onboarding-service';
import { OnboardingProgressBar } from '../../components/onboarding/OnboardingProgress';
import { formatOnboardingStageTotal } from '../../components/onboarding/onboarding-utils';
import { t } from '../../i18n/t';
import { OnboardingObjectiveRow } from './OnboardingObjectiveRow';
import { StatusPill } from './OnboardingObjectiveStatus';
import {
  isStageCompleted,
  isStageSkipped,
  isTrackCompleted,
  isTrackSkipped,
  objectivesReachedText,
  stagePercent
} from './onboarding-page-utils';

const { Title, Text } = Typography;

const CARD_STYLE: React.CSSProperties = {
  background: 'var(--surface-card)',
  border: '1px solid var(--border-subtle)',
  borderRadius: 'var(--radius-lg)',
  boxShadow: 'var(--shadow-xs)'
};

function StageHeader({ stage, titleId }: { stage: OnboardingStageView; titleId: string }) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        gap: 'var(--space-3)',
        flexWrap: 'wrap'
      }}
    >
      <Title
        id={titleId}
        level={3}
        style={{
          margin: 0,
          fontSize: 'var(--font-size-h3)',
          lineHeight: 'var(--line-height-h3)',
          overflowWrap: 'anywhere'
        }}
      >
        {stage.label}
      </Title>
      {isStageSkipped(stage) ? (
        <StatusPill kind="skipped" />
      ) : (
        <Text style={{ whiteSpace: 'nowrap', color: 'var(--text-secondary)' }}>
          <span
            style={{
              fontVariantNumeric: 'tabular-nums',
              fontWeight: 'var(--font-weight-semibold)' as unknown as number,
              color: 'var(--text-primary)'
            }}
          >
            {formatOnboardingStageTotal(stage.pointsEarned, stage.pointsTotal)}
          </span>{' '}
          {t('points')}
        </Text>
      )}
    </div>
  );
}

function StageSection({ stage, isMobile }: { stage: OnboardingStageView; isMobile: boolean }) {
  const titleId = useId();
  return (
    <section
      aria-labelledby={titleId}
      style={{ ...CARD_STYLE, padding: isMobile ? 'var(--space-4)' : 'var(--space-5) var(--space-6)' }}
    >
      <StageHeader stage={stage} titleId={titleId} />
      {/* Étape entièrement écartée : ni « 0 / 0 » ni barre vide, l'étiquette suffit. */}
      {isStageSkipped(stage) ? (
        <div style={{ height: 'var(--space-2)' }} />
      ) : (
        <div style={{ marginBlock: 'var(--space-2) var(--space-1)' }}>
          <OnboardingProgressBar
            percent={stagePercent(stage)}
            completed={isStageCompleted(stage)}
            showInfo={false}
            label={t("Avancement de l'étape {{etape}}", { etape: stage.label })}
          />
        </div>
      )}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {stage.objectives.map(objective => (
          <OnboardingObjectiveRow key={objective.key} objective={objective} isMobile={isMobile} />
        ))}
      </ul>
    </section>
  );
}

function TrackProgress({ track, isMobile }: { track: OnboardingTrackView; isMobile: boolean }) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: isMobile ? 'column' : 'row',
        alignItems: isMobile ? 'stretch' : 'center',
        gap: isMobile ? 'var(--space-1)' : 'var(--space-4)'
      }}
    >
      <OnboardingProgressBar
        percent={track.percent}
        completed={isTrackCompleted(track)}
        label={t('Avancement du parcours {{parcours}}', { parcours: track.label })}
      />
      <Text type="secondary" style={{ whiteSpace: 'nowrap' }}>
        {objectivesReachedText(track.doneCount, track.totalCount)}
      </Text>
    </div>
  );
}

export interface OnboardingTrackPanelProps {
  track: OnboardingTrackView;
  /** Titre du parcours affiché : utile quand il est seul, redondant sous un onglet. */
  showTitle: boolean;
  isMobile: boolean;
}

/** Un parcours : en-tête (barre, « n sur m »), puis une carte par étape. */
export function OnboardingTrackPanel({ track, showTitle, isMobile }: OnboardingTrackPanelProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
        {showTitle && (
          <Title level={2} style={{ margin: 0, fontSize: 'var(--font-size-h2)', lineHeight: 'var(--line-height-h2)' }}>
            {track.label}
          </Title>
        )}
        {isTrackSkipped(track) ? (
          // Parcours entièrement écarté : ni barre à 0 % ni « 0 sur 0 ».
          <div>
            <StatusPill kind="skipped" />
          </div>
        ) : (
          <TrackProgress track={track} isMobile={isMobile} />
        )}
      </div>
      {track.stages.map(stage => (
        <StageSection key={stage.key} stage={stage} isMobile={isMobile} />
      ))}
    </div>
  );
}
