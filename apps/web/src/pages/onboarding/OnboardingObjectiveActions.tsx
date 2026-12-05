import React from 'react';
import { Button, Popconfirm } from 'antd';
import { useHref, useLinkClickHandler } from 'react-router-dom';
import type { OnboardingObjectiveView } from '../../services/onboarding-service';
import { internalHref, type OnboardingStatusKind } from '../../components/onboarding/onboarding-utils';
import { t } from '../../i18n/t';
import { useOnboardingManage, type OnboardingObjectiveSkip } from './useOnboardingObjectiveSkip';

/**
 * « Faire maintenant » : un vrai lien (clic molette, Ctrl+clic, « ouvrir dans un
 * nouvel onglet ») rendu avec le style de bouton d'Ant Design, et une navigation
 * interne React Router sur un clic simple.
 */
function DoNowLink({ href, objectiveLabel, block }: { href: string; objectiveLabel: string; block: boolean }) {
  const resolvedHref = useHref(href);
  const handleClick = useLinkClickHandler<HTMLElement>(href);
  return (
    <Button
      type="primary"
      href={resolvedHref}
      onClick={handleClick}
      block={block}
      aria-label={t('Faire maintenant : {{objectif}}', { objectif: objectiveLabel })}
    >
      {t('Faire maintenant')}
    </Button>
  );
}

interface ManageButtonProps {
  objective: OnboardingObjectiveView;
  manage: OnboardingObjectiveSkip;
  block: boolean;
}

/** « Non concerné » : confirmation courte, l'objectif reste réactivable. */
function SkipButton({ objective, manage, block }: ManageButtonProps) {
  return (
    <Popconfirm
      title={t('Écarter cet objectif ?')}
      description={t("Il ne comptera plus dans l'avancement. Vous pourrez le réactiver.")}
      okText={t('Écarter')}
      cancelText={t('Annuler')}
      onConfirm={() => manage.setSkipped(objective, true)}
    >
      <Button
        type="text"
        block={block}
        loading={manage.isPending(objective.key)}
        aria-label={t('Non concerné : {{objectif}}', { objectif: objective.label })}
      >
        {t('Non concerné')}
      </Button>
    </Popconfirm>
  );
}

/** « Réactiver » : sans confirmation, le geste se défait aussitôt. */
function ReactivateButton({ objective, manage, block }: ManageButtonProps) {
  return (
    <Button
      block={block}
      loading={manage.isPending(objective.key)}
      onClick={() => void manage.setSkipped(objective, false)}
      aria-label={t('Réactiver : {{objectif}}', { objectif: objective.label })}
    >
      {t('Réactiver')}
    </Button>
  );
}

export interface OnboardingObjectiveActionsProps {
  objective: OnboardingObjectiveView;
  kind: OnboardingStatusKind;
  isMobile: boolean;
}

/**
 * Actions d'un objectif. À faire : « Faire maintenant » (s'il a un écran) et,
 * pour qui peut gérer, « Non concerné ». Écarté : « Réactiver » pour qui peut
 * gérer. Fait ou statut inconnu : aucune action.
 */
export function OnboardingObjectiveActions({ objective, kind, isMobile }: OnboardingObjectiveActionsProps) {
  const manage = useOnboardingManage();
  const href = kind === 'todo' ? internalHref(objective.href) : null;
  const canSkip = kind === 'todo' && manage !== null;
  const canReactivate = kind === 'skipped' && manage !== null;
  if (!href && !canSkip && !canReactivate) return null;
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: isMobile ? 'column' : 'row',
        alignItems: isMobile ? 'stretch' : 'center',
        gap: 'var(--space-2)'
      }}
    >
      {href && <DoNowLink href={href} objectiveLabel={objective.label} block={isMobile} />}
      {canSkip && manage && <SkipButton objective={objective} manage={manage} block={isMobile} />}
      {canReactivate && manage && <ReactivateButton objective={objective} manage={manage} block={isMobile} />}
    </div>
  );
}
