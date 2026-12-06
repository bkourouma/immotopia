import React, { useMemo, useState } from 'react';
import { Button, Card, Typography } from 'antd';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../hooks/useAuth';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { formatNumber } from '../../i18n/format';
import { t } from '../../i18n/t';
import { queryKey, STALE_TIME } from '../../lib/query-keys';
import {
  getOnboardingProgress,
  ONBOARDING_QUERY_ENTITY,
  type OnboardingNextObjective,
  type OnboardingProgress,
  type OnboardingTrackView
} from '../../services/onboarding-service';
import { OnboardingNextSteps } from './OnboardingNextSteps';
import { OnboardingProgressRing } from './OnboardingProgress';
import { OnboardingTrackRows } from './OnboardingTrackRows';
import {
  hideOnboardingCard,
  isOnboardingCelebration,
  isOnboardingNothingToDo,
  onboardingStatusKind,
  readOnboardingHidden
} from './onboarding-utils';

/**
 * Carte d'accueil « Objectifs de démarrage » (spec 051, proposition §8.5).
 *
 * Posée en haut du tableau de bord (et de l'écran patrimoine d'un espace
 * particulier), chargée en `React.lazy` avec `key={`${tenantId}:${user.id}`}`.
 *
 * Tous les collaborateurs de l'agence la voient (décision du 04/12 : aucune
 * permission exigée côté écran ; l'API reste juge). Elle ne s'affiche que si
 * tout va bien : session chargée, réponse de l'API avec au moins un parcours,
 * carte non masquée par cet utilisateur dans cette agence. Sinon elle rend
 * `null`, sans message : un 403 ou une panne réseau ne doivent pas encombrer
 * l'accueil. Rien n'est affiché pendant le chargement non plus, pour ne pas
 * montrer un squelette qui disparaîtrait aussitôt chez une agence sans parcours.
 *
 * Les objectifs écartés (« non concerné ») ne sont pas des prochaines étapes :
 * s'il en arrivait un dans `nextObjectives`, il est filtré. La carte n'offre
 * aucune action « Non concerné » ; c'est le rôle de la page.
 *
 * Même clé React Query que la page « Objectifs de démarrage » : cache partagé.
 */

/** Prochaines étapes réellement à faire : un objectif écarté n'en est pas une. */
function actionableNext(progress: OnboardingProgress): OnboardingNextObjective[] {
  const list = Array.isArray(progress.nextObjectives) ? progress.nextObjectives : [];
  return list.filter(objective => onboardingStatusKind(objective?.status) !== 'skipped');
}

interface CardViewProps {
  tenantId: string;
  progress: OnboardingProgress;
  tracks: OnboardingTrackView[];
  onHide: () => void;
}

/** « 1 objectif atteint sur 12 » / « 5 objectifs atteints sur 12 » (pas de pluriel i18next). */
function countLabel(done: number, total: number): string {
  const n = Number.isFinite(done) ? done : 0;
  const values = { n: formatNumber(n), total: formatNumber(Number.isFinite(total) ? total : 0) };
  return n <= 1
    ? t('{{n}} objectif atteint sur {{total}}', values)
    : t('{{n}} objectifs atteints sur {{total}}', values);
}

function CardSummary({
  progress,
  completed,
  compact
}: {
  progress: OnboardingProgress;
  completed: boolean;
  compact: boolean;
}) {
  // Tout est écarté : rien à atteindre, ni anneau (il afficherait « 99 % ») ni « 0 sur 0 ».
  if (isOnboardingNothingToDo(progress)) {
    return (
      <p style={{ margin: 0, color: 'var(--text-secondary)' }}>{t('Aucun objectif à atteindre pour le moment.')}</p>
    );
  }
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--space-4)' }}>
      <OnboardingProgressRing
        percent={Number(progress.percent)}
        completed={completed}
        size={compact ? 80 : 96}
        label={t('Avancement des objectifs de démarrage')}
      />
      <div style={{ flex: '1 1 160px', minWidth: 0 }}>
        <p
          style={{
            margin: 0,
            fontSize: 'var(--font-size-h3)',
            lineHeight: 'var(--line-height-h3)',
            fontWeight: 600,
            color: 'var(--text-primary)'
          }}
        >
          {countLabel(Number(progress.doneCount), Number(progress.totalCount))}
        </p>
        <p style={{ margin: 0, marginBlockStart: 'var(--space-1)', color: 'var(--text-secondary)' }}>
          {completed
            ? t('Votre espace est entièrement configuré.')
            : t('Chaque objectif atteint rend votre espace plus complet et plus utile au quotidien.')}
        </p>
      </div>
    </div>
  );
}

function Congratulations({ onHide, touch }: { onHide: () => void; touch: boolean }) {
  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 'var(--space-3)',
        paddingBlock: 'var(--space-3)',
        paddingInline: 'var(--space-4)',
        borderRadius: 'var(--radius-lg)',
        background: 'var(--color-success-bg)',
        border: '1px solid var(--color-success)'
      }}
    >
      <p style={{ flex: '1 1 220px', margin: 0, color: 'var(--color-success-text)', fontWeight: 600 }}>
        {t('Bravo, votre espace est prêt : tous les objectifs sont atteints.')}
      </p>
      <Button onClick={onHide} size={touch ? 'large' : 'middle'}>
        {t('Masquer')}
      </Button>
    </div>
  );
}

function CardHeader(props: { titleId: string; completed: boolean; onHide: () => void; touch: boolean }) {
  const { titleId, completed, onHide, touch } = props;
  return (
    <header
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 'var(--space-2)',
        marginBlockEnd: 'var(--space-4)'
      }}
    >
      <Typography.Title id={titleId} level={3} style={{ margin: 0, fontSize: 'var(--font-size-h2)' }}>
        {t('Objectifs de démarrage')}
      </Typography.Title>
      {/* À 100 %, « Masquer » accompagne le message de félicitations. */}
      {!completed && (
        <Button
          type="text"
          size={touch ? 'large' : 'small'}
          onClick={onHide}
          style={{ color: 'var(--text-secondary)' }}
        >
          {t('Masquer')}
        </Button>
      )}
    </header>
  );
}

function AllObjectivesLink({ tenantId }: { tenantId: string }) {
  return (
    <footer style={{ display: 'flex', justifyContent: 'flex-end', marginBlockStart: 'var(--space-4)' }}>
      <Link to={`/tenant/${encodeURIComponent(tenantId)}/demarrage`} style={{ fontWeight: 500 }}>
        {t('Voir tous les objectifs')}
      </Link>
    </footer>
  );
}

function OnboardingCardView({ tenantId, progress, tracks, onHide }: CardViewProps) {
  const { isDesktop } = useBreakpoint();
  const titleId = React.useId();
  // Félicitations seulement si au moins un objectif est atteint : « tout écarté » n'est pas « terminé ».
  const completed = isOnboardingCelebration(progress);
  const next = actionableNext(progress);
  const severalTracks = tracks.length > 1;
  return (
    <section aria-labelledby={titleId} style={{ marginBlockEnd: 'var(--space-4)' }}>
      <Card
        style={{ borderColor: 'var(--border-default)' }}
        styles={{
          body: { paddingBlock: 'var(--space-4)', paddingInline: isDesktop ? 'var(--space-6)' : 'var(--space-4)' }
        }}
      >
        <CardHeader titleId={titleId} completed={completed} onHide={onHide} touch={!isDesktop} />
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-6)' }}>
          <div
            style={{ flex: '1 1 260px', minWidth: 0, display: 'grid', gap: 'var(--space-4)', alignContent: 'start' }}
          >
            <CardSummary progress={progress} completed={completed} compact={!isDesktop} />
            {!completed && severalTracks && <OnboardingTrackRows tracks={tracks} />}
          </div>
          {(completed || next.length > 0) && (
            <div style={{ flex: '2 1 320px', minWidth: 0, alignSelf: 'center' }}>
              {completed ? (
                <Congratulations onHide={onHide} touch={!isDesktop} />
              ) : (
                <OnboardingNextSteps objectives={next} showTrack={severalTracks} touch={!isDesktop} />
              )}
            </div>
          )}
        </div>
        <AllObjectivesLink tenantId={tenantId} />
      </Card>
    </section>
  );
}

export default function OnboardingCard({ tenantId }: { tenantId: string }) {
  const { user, isLoading, isAuthenticated } = useAuth();
  // Session chargée et connectée : ne rien conclure (ni requête) avant.
  const ready = !isLoading && isAuthenticated;
  const userId = user?.id;
  const stored = useMemo(() => (userId ? readOnboardingHidden(tenantId, userId) : 'visible'), [tenantId, userId]);
  const [dismissed, setDismissed] = useState(false);
  const visible = ready && Boolean(userId) && stored === 'visible' && !dismissed;

  const { data, isError } = useQuery({
    queryKey: queryKey(ONBOARDING_QUERY_ENTITY, tenantId),
    queryFn: () => getOnboardingProgress(tenantId),
    staleTime: STALE_TIME.list,
    retry: false,
    enabled: visible
  });

  if (!visible || !userId || isError || !data) return null;
  const tracks = Array.isArray(data.tracks) ? data.tracks : [];
  if (tracks.length === 0) return null;

  const onHide = () => {
    hideOnboardingCard(tenantId, userId, isOnboardingCelebration(data));
    setDismissed(true);
  };
  return <OnboardingCardView tenantId={tenantId} progress={data} tracks={tracks} onHide={onHide} />;
}
