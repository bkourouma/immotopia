import React from 'react';
import { Typography } from 'antd';
import { CheckCircleFilled, MinusCircleOutlined, QuestionCircleOutlined } from '@ant-design/icons';
import { formatOnboardingPoints, type OnboardingStatusKind } from '../../components/onboarding/onboarding-utils';
import { t } from '../../i18n/t';

const { Text } = Typography;

/** Texte et couleurs d'un état : l'icône et le mot portent l'information, pas la couleur seule. */
function statusAppearance(kind: OnboardingStatusKind): { label: string; color: string; background: string } {
  switch (kind) {
    case 'done':
      return { label: t('Fait'), color: 'var(--color-success-text)', background: 'var(--color-success-bg)' };
    case 'todo':
      return { label: t('À faire'), color: 'var(--color-primary)', background: 'var(--color-primary-bg)' };
    case 'skipped':
      return { label: t('Non concerné'), color: 'var(--text-secondary)', background: 'var(--surface-sunken)' };
    default:
      return { label: t('État inconnu'), color: 'var(--text-secondary)', background: 'var(--surface-sunken)' };
  }
}

export function StatusIcon({ kind }: { kind: OnboardingStatusKind }) {
  if (kind === 'done') {
    return <CheckCircleFilled aria-hidden style={{ fontSize: 20, color: 'var(--color-success)' }} />;
  }
  if (kind === 'skipped') {
    return <MinusCircleOutlined aria-hidden style={{ fontSize: 20, color: 'var(--text-tertiary)' }} />;
  }
  if (kind === 'neutral') {
    return <QuestionCircleOutlined aria-hidden style={{ fontSize: 20, color: 'var(--text-tertiary)' }} />;
  }
  // Cercle vide : la case d'une liste à cocher, pas encore cochée.
  return (
    <span
      aria-hidden
      style={{
        display: 'inline-block',
        width: 18,
        height: 18,
        borderRadius: 'var(--radius-full)',
        border: '2px solid var(--neutral-400)',
        boxSizing: 'border-box'
      }}
    />
  );
}

export function StatusPill({ kind }: { kind: OnboardingStatusKind }) {
  const appearance = statusAppearance(kind);
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        paddingInline: 'var(--space-2)',
        borderRadius: 'var(--radius-full)',
        background: appearance.background,
        color: appearance.color,
        fontSize: 'var(--font-size-caption)',
        lineHeight: 'var(--line-height-caption)',
        fontWeight: 'var(--font-weight-medium)' as unknown as number
      }}
    >
      {appearance.label}
    </span>
  );
}

/**
 * Poids d'un objectif (« +10 % »). En colonne (bureau), largeur fixe : la
 * colonne reste alignée avec ou sans bouton. Un objectif écarté ne pèse rien :
 * la cellule reste, vide, pour garder l'alignement.
 */
export function PointsBadge({
  points,
  column = false,
  hidden = false
}: {
  points: number;
  column?: boolean;
  hidden?: boolean;
}) {
  const style: React.CSSProperties = {
    display: column ? 'inline-block' : undefined,
    minWidth: column ? '4.5em' : undefined,
    textAlign: column ? 'end' : undefined,
    fontVariantNumeric: 'tabular-nums',
    fontWeight: 'var(--font-weight-semibold)' as unknown as number,
    color: 'var(--text-secondary)',
    whiteSpace: 'nowrap'
  };
  if (hidden) return column ? <span aria-hidden style={style} /> : null;
  return (
    <Text title={t('Part de cet objectif dans le parcours')} style={style}>
      {formatOnboardingPoints(points)}
    </Text>
  );
}
