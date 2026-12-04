import React from 'react';
import { CheckOutlined } from '@ant-design/icons';
import { Link } from 'react-router-dom';
import { t } from '../../i18n/t';
import type { OnboardingNextObjective } from '../../services/onboarding-service';
import { formatOnboardingPoints, onboardingStatusKind, type OnboardingStatusKind } from './onboarding-utils';

/**
 * Les trois prochaines étapes de la carte d'accueil, chacune avec son poids
 * (« +10 % ») et un lien « Faire maintenant » vers l'écran concerné.
 *
 * Les libellés viennent de l'API, déjà traduits : jamais de `t()` dessus.
 */

/** Nombre d'étapes montrées sur la carte ; la page les liste toutes. */
const ONBOARDING_CARD_STEPS = 3;

const MARKER_TONES: Record<OnboardingStatusKind, React.CSSProperties> = {
  todo: {
    background: 'var(--color-primary-bg)',
    color: 'var(--color-primary)',
    border: '1px solid var(--color-primary-border)'
  },
  done: {
    background: 'var(--color-success-bg)',
    color: 'var(--color-success-text)',
    border: '1px solid var(--color-success)'
  },
  // Écarté par un administrateur (« non concerné ») : atténué. La carte les
  // filtre normalement ; cette entrée n'est qu'un filet de sécurité.
  skipped: {
    background: 'var(--surface-sunken)',
    color: 'var(--text-tertiary)',
    border: '1px solid var(--border-subtle)'
  },
  // Statut inconnu (valeur future de l'API) : ni fait ni à faire.
  neutral: {
    background: 'var(--surface-sunken)',
    color: 'var(--text-tertiary)',
    border: '1px dashed var(--border-default)'
  }
};

/** Seul un chemin interne de l'application est suivi (« /tenant/… »), jamais une URL externe. */
function internalHref(href: unknown): string | null {
  return typeof href === 'string' && href.startsWith('/') && !href.startsWith('//') ? href : null;
}

function StepMarker({ index, kind }: { index: number; kind: OnboardingStatusKind }) {
  return (
    <span
      aria-hidden
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        inlineSize: 28,
        blockSize: 28,
        borderRadius: 'var(--radius-full)',
        fontSize: 'var(--font-size-small)',
        fontWeight: 600,
        ...MARKER_TONES[kind]
      }}
    >
      {kind === 'done' ? <CheckOutlined /> : index + 1}
    </span>
  );
}

function StepMeta({ objective, showTrack }: { objective: OnboardingNextObjective; showTrack: boolean }) {
  const context = [showTrack ? objective.trackLabel : null, objective.stageLabel]
    .filter((part): part is string => typeof part === 'string' && part.trim() !== '')
    .join(' · ');
  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 'var(--space-2)',
        marginBlockStart: 'var(--space-1)',
        fontSize: 'var(--font-size-caption)',
        lineHeight: 'var(--line-height-caption)'
      }}
    >
      <span
        style={{
          paddingInline: 'var(--space-2)',
          borderRadius: 'var(--radius-full)',
          background: 'var(--color-primary-bg)',
          color: 'var(--color-primary)',
          fontWeight: 600,
          fontVariantNumeric: 'tabular-nums',
          whiteSpace: 'nowrap'
        }}
      >
        {formatOnboardingPoints(Number(objective.points))}
      </span>
      {context && <span style={{ color: 'var(--text-tertiary)', overflowWrap: 'anywhere' }}>{context}</span>}
    </div>
  );
}

function StepAction({ href, label, touch }: { href: string; label: string; touch: boolean }) {
  return (
    <Link
      to={href}
      aria-label={t('Faire maintenant : {{objectif}}', { objectif: label })}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        flexShrink: 0,
        minBlockSize: touch ? 'var(--control-h-lg)' : 'var(--control-h-sm)',
        paddingInline: 'var(--space-3)',
        borderRadius: 'var(--radius-md)',
        border: '1px solid var(--color-primary)',
        background: 'var(--surface-card)',
        color: 'var(--color-primary)',
        fontWeight: 500,
        whiteSpace: 'nowrap',
        textDecoration: 'none'
      }}
    >
      {t('Faire maintenant')}
    </Link>
  );
}

function StepItem(props: { objective: OnboardingNextObjective; index: number; showTrack: boolean; touch: boolean }) {
  const { objective, index, showTrack, touch } = props;
  const label = String(objective.label ?? '');
  const kind = onboardingStatusKind(objective.status);
  // Un objectif écarté (« non concerné ») n'appelle aucune action.
  const href = kind === 'skipped' ? null : internalHref(objective.href);
  return (
    <li
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 'var(--space-3)',
        paddingBlock: 'var(--space-3)',
        paddingInline: 'var(--space-3)',
        border: '1px solid var(--border-subtle)',
        borderRadius: 'var(--radius-lg)',
        background: 'var(--surface-card)'
      }}
    >
      <StepMarker index={index} kind={kind} />
      <div style={{ flex: '1 1 180px', minWidth: 0 }}>
        <div style={{ fontWeight: 600, color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>{label}</div>
        <StepMeta objective={objective} showTrack={showTrack} />
      </div>
      {href && <StepAction href={href} label={label} touch={touch} />}
    </li>
  );
}

export function OnboardingNextSteps(props: {
  objectives: OnboardingNextObjective[];
  showTrack: boolean;
  touch: boolean;
}) {
  const { objectives, showTrack, touch } = props;
  const headingId = React.useId();
  return (
    <div>
      <h4
        id={headingId}
        style={{
          margin: 0,
          marginBlockEnd: 'var(--space-2)',
          fontSize: 'var(--font-size-small)',
          fontWeight: 600,
          color: 'var(--text-secondary)'
        }}
      >
        {t('Prochaines étapes')}
      </h4>
      <ol
        aria-labelledby={headingId}
        style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 'var(--space-2)' }}
      >
        {objectives.slice(0, ONBOARDING_CARD_STEPS).map((objective, index) => (
          <StepItem
            key={`${String(objective.key)}-${index}`}
            objective={objective}
            index={index}
            showTrack={showTrack}
            touch={touch}
          />
        ))}
      </ol>
    </div>
  );
}
