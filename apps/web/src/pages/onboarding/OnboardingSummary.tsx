import React, { useState } from 'react';
import { Button, Typography } from 'antd';
import { EyeOutlined, TrophyOutlined } from '@ant-design/icons';
import type { OnboardingProgress } from '../../services/onboarding-service';
import { OnboardingProgressRing } from '../../components/onboarding/OnboardingProgress';
import {
  isOnboardingCelebration,
  isOnboardingNothingToDo,
  readOnboardingHidden,
  showOnboardingCard,
  type OnboardingHiddenState
} from '../../components/onboarding/onboarding-utils';
import { safeFormatDate } from '../../utils/date-utils';
import { formatNumber } from '../../i18n/format';
import { t } from '../../i18n/t';
import { objectivesReachedText } from './onboarding-page-utils';

const { Title, Text, Paragraph } = Typography;

/**
 * Bouton « Afficher sur le tableau de bord » : proposé seulement si la carte
 * d'accueil a été masquée EN COURS DE ROUTE. Une carte masquée une fois tout
 * terminé ne revient pas (proposition §8.5).
 */
function ShowCardAgain({ tenantId, userId }: { tenantId: string; userId: string }) {
  const [state, setState] = useState<OnboardingHiddenState | 'restored'>(() => readOnboardingHidden(tenantId, userId));
  if (state === 'restored') {
    return (
      <Text role="status" type="secondary" style={{ fontSize: 'var(--font-size-small)' }}>
        {t('La carte est de nouveau affichée sur le tableau de bord.')}
      </Text>
    );
  }
  if (state !== 'hidden') return null;
  const restore = () => {
    showOnboardingCard(tenantId, userId);
    setState('restored');
  };
  return (
    <Button size="small" icon={<EyeOutlined aria-hidden />} onClick={restore}>
      {t('Afficher sur le tableau de bord')}
    </Button>
  );
}

function SummaryText({ progress }: { progress: OnboardingProgress }) {
  const multiple = progress.tracks.length > 1;
  const celebrate = isOnboardingCelebration(progress);
  const nothingToDo = isOnboardingNothingToDo(progress);
  return (
    <>
      <Title level={2} style={{ margin: 0, fontSize: 'var(--font-size-h2)', lineHeight: 'var(--line-height-h2)' }}>
        {celebrate ? t('Bravo, tous les objectifs sont atteints !') : t('Votre progression')}
      </Title>
      <Text strong style={{ fontSize: 'var(--font-size-body)' }}>
        {nothingToDo
          ? t('Aucun objectif à atteindre pour le moment.')
          : objectivesReachedText(progress.doneCount, progress.totalCount)}
      </Text>
      <Paragraph type="secondary" style={{ margin: 0 }}>
        {celebrate
          ? t('Votre espace est prêt. Cette page reste disponible pour revoir les objectifs à tout moment.')
          : t('Chaque objectif passe à « Fait » tout seul dès que la donnée existe dans votre espace.')}
        {multiple &&
          ` ${t('Le pourcentage global est la moyenne de vos {{n}} parcours.', {
            n: formatNumber(progress.tracks.length)
          })}`}
      </Paragraph>
    </>
  );
}

export interface OnboardingSummaryProps {
  progress: OnboardingProgress;
  tenantId: string;
  userId: string | null;
  isMobile: boolean;
}

/** Synthèse en haut de page : anneau global, compte des objectifs, félicitations. */
export function OnboardingSummary({ progress, tenantId, userId, isMobile }: OnboardingSummaryProps) {
  const updatedAt = safeFormatDate(progress.generatedAt, undefined, '');
  const celebrate = isOnboardingCelebration(progress);
  const nothingToDo = isOnboardingNothingToDo(progress);
  return (
    <section
      aria-label={t('Synthèse des objectifs de démarrage')}
      style={{
        display: 'flex',
        flexDirection: isMobile ? 'column' : 'row',
        alignItems: isMobile ? 'flex-start' : 'center',
        gap: isMobile ? 'var(--space-4)' : 'var(--space-6)',
        padding: isMobile ? 'var(--space-4)' : 'var(--space-6)',
        marginBlockEnd: 'var(--space-6)',
        borderRadius: 'var(--radius-lg)',
        border: `1px solid ${celebrate ? 'var(--color-success)' : 'var(--border-subtle)'}`,
        background: celebrate ? 'var(--color-success-bg)' : 'var(--surface-card)',
        boxShadow: 'var(--shadow-xs)'
      }}
    >
      {!nothingToDo && (
        <OnboardingProgressRing
          percent={progress.percent}
          completed={celebrate}
          size={isMobile ? 88 : 112}
          label={t('Avancement global des objectifs de démarrage')}
        />
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)', minWidth: 0, flex: 1 }}>
        {celebrate && <TrophyOutlined aria-hidden style={{ fontSize: 24, color: 'var(--color-success)' }} />}
        <SummaryText progress={progress} />
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 'var(--space-3)',
            marginBlockStart: 'var(--space-2)'
          }}
        >
          {updatedAt && (
            <Text type="secondary" style={{ fontSize: 'var(--font-size-caption)' }}>
              {t('Mis à jour le {{date}}', { date: updatedAt })}
            </Text>
          )}
          {userId && <ShowCardAgain key={`${tenantId}.${userId}`} tenantId={tenantId} userId={userId} />}
        </div>
      </div>
    </section>
  );
}
