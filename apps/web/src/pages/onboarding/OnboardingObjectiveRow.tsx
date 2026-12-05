import React from 'react';
import { Typography } from 'antd';
import type { OnboardingObjectiveView } from '../../services/onboarding-service';
import { onboardingStatusKind, type OnboardingStatusKind } from '../../components/onboarding/onboarding-utils';
import { OnboardingObjectiveActions } from './OnboardingObjectiveActions';
import { PointsBadge, StatusIcon, StatusPill } from './OnboardingObjectiveStatus';

const { Text } = Typography;

/** Couleur du libellé : atténuée pour un objectif fait ou écarté. */
function labelColor(kind: OnboardingStatusKind): string | undefined {
  if (kind === 'skipped') return 'var(--text-tertiary)';
  if (kind === 'done') return 'var(--text-secondary)';
  return undefined;
}

/** Icône d'état, libellé et description venus de l'API (jamais repassés dans `t()`), état en toutes lettres. */
function ObjectiveText({
  objective,
  kind,
  isMobile
}: {
  objective: OnboardingObjectiveView;
  kind: OnboardingStatusKind;
  isMobile: boolean;
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--space-3)', flex: 1, minWidth: 0 }}>
      <span style={{ display: 'inline-flex', paddingBlockStart: 2, flexShrink: 0 }}>
        <StatusIcon kind={kind} />
      </span>
      <div style={{ minWidth: 0, flex: 1 }}>
        <Text strong style={{ display: 'block', overflowWrap: 'anywhere', color: labelColor(kind) }}>
          {objective.label}
        </Text>
        {objective.description && (
          <Text
            type="secondary"
            style={{
              display: 'block',
              fontSize: 'var(--font-size-small)',
              overflowWrap: 'anywhere',
              color: kind === 'skipped' ? 'var(--text-tertiary)' : undefined
            }}
          >
            {objective.description}
          </Text>
        )}
        <div
          style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', marginBlockStart: 'var(--space-1)' }}
        >
          <StatusPill kind={kind} />
          {/* Sous 768 px, le poids suit l'état pour libérer la largeur des boutons. */}
          {isMobile && <PointsBadge points={objective.points} hidden={kind === 'skipped'} />}
        </div>
      </div>
    </div>
  );
}

export interface OnboardingObjectiveRowProps {
  objective: OnboardingObjectiveView;
  isMobile: boolean;
}

/** Une ligne d'objectif : état, libellé et description de l'API, actions, poids. */
export function OnboardingObjectiveRow({ objective, isMobile }: OnboardingObjectiveRowProps) {
  const kind = onboardingStatusKind(objective.status);
  return (
    <li
      data-objective-key={objective.key}
      data-status={kind}
      style={{
        display: 'flex',
        flexDirection: isMobile ? 'column' : 'row',
        alignItems: isMobile ? 'stretch' : 'center',
        gap: 'var(--space-3)',
        paddingBlock: 'var(--space-3)',
        borderBlockStart: '1px solid var(--border-subtle)'
      }}
    >
      <ObjectiveText objective={objective} kind={kind} isMobile={isMobile} />
      {isMobile ? (
        // Sous 768 px : boutons pleine largeur sous le texte (rien du tout s'il n'y en a pas).
        <OnboardingObjectiveActions objective={objective} kind={kind} isMobile />
      ) : (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: 'var(--space-4)',
            flexShrink: 0
          }}
        >
          <OnboardingObjectiveActions objective={objective} kind={kind} isMobile={false} />
          <PointsBadge points={objective.points} column hidden={kind === 'skipped'} />
        </div>
      )}
    </li>
  );
}
