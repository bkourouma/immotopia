import React, { useState } from 'react';
import { Alert, Button } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { PageHeader, SkeletonDetail, StateBlock } from '../../components/primitives';
import {
  getOnboardingProgress,
  ONBOARDING_QUERY_ENTITY,
  type OnboardingProgress
} from '../../services/onboarding-service';
import { isOnboardingForbidden } from '../../components/onboarding/onboarding-utils';
import { useAuth } from '../../hooks/useAuth';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { queryKey, STALE_TIME } from '../../lib/query-keys';
import { t } from '../../i18n/t';
import { OnboardingSummary } from './OnboardingSummary';
import { OnboardingTracks } from './OnboardingTracks';
import { OnboardingManageContext, useOnboardingObjectiveSkip } from './useOnboardingObjectiveSkip';

/**
 * Page « Objectifs de démarrage » (spec 051) : tous les objectifs des parcours
 * de l'espace, leur poids, leur état et « Faire maintenant ».
 *
 * Même clé React Query que la carte d'accueil : les deux écrans partagent le
 * cache. « Actualiser » force le recalcul côté API (`?fresh=1`) et pose la
 * réponse dans ce cache ; un échec se signale sans effacer ce qui est affiché.
 * Tous les collaborateurs lisent ; « Non concerné » / « Réactiver » n'apparaissent
 * que si l'API renvoie `canManage` (proposition §7 H1-H2).
 */

function useOnboardingRefresh(tenantId: string) {
  const queryClient = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    setFailed(false);
    try {
      const fresh = await getOnboardingProgress(tenantId, { fresh: true });
      queryClient.setQueryData(queryKey(ONBOARDING_QUERY_ENTITY, tenantId), fresh);
    } catch {
      setFailed(true);
    } finally {
      setRefreshing(false);
    }
  };
  return { refreshing, failed, dismissFailure: () => setFailed(false), refresh };
}

interface ContentProps {
  query: UseQueryResult<OnboardingProgress>;
  tenantId: string;
}

function OnboardingContent({ query, tenantId }: ContentProps) {
  const { user } = useAuth();
  const { isMobile } = useBreakpoint();
  const manage = useOnboardingObjectiveSkip(tenantId);
  const progress = query.data;

  // Une donnée déjà chargée reste affichée, même si une revalidation échoue.
  if (progress) {
    if (progress.tracks.length === 0) {
      return (
        <StateBlock
          variant="empty"
          title={t('Aucun objectif pour le moment')}
          description={t("Aucun objectif de démarrage ne s'applique à cet espace pour l'instant.")}
        />
      );
    }
    return (
      <>
        <OnboardingSummary progress={progress} tenantId={tenantId} userId={user?.id ?? null} isMobile={isMobile} />
        {/* « Non concerné » / « Réactiver » : seulement si l'API dit que la personne peut gérer. */}
        <OnboardingManageContext.Provider value={progress.canManage === true ? manage : null}>
          <OnboardingTracks tracks={progress.tracks} isMobile={isMobile} />
        </OnboardingManageContext.Provider>
      </>
    );
  }
  if (query.isError && isOnboardingForbidden(query.error)) {
    return (
      <StateBlock
        variant="forbidden"
        description={t("Vous n'avez pas accès aux objectifs de démarrage de cet espace.")}
      />
    );
  }
  if (query.isError) {
    return (
      <StateBlock
        variant="error"
        title={t('Objectifs indisponibles')}
        description={t("Les objectifs de démarrage n'ont pas pu être chargés.")}
        onRetry={() => void query.refetch()}
      />
    );
  }
  return <SkeletonDetail aria-label={t('Chargement des objectifs de démarrage')} />;
}

export default function OnboardingPage() {
  const { tenantId = '' } = useParams<{ tenantId: string }>();
  const query = useQuery({
    queryKey: queryKey(ONBOARDING_QUERY_ENTITY, tenantId),
    queryFn: () => getOnboardingProgress(tenantId),
    staleTime: STALE_TIME.list,
    retry: false,
    enabled: Boolean(tenantId)
  });
  const { refreshing, failed, dismissFailure, refresh } = useOnboardingRefresh(tenantId);
  const forbidden = !query.data && query.isError && isOnboardingForbidden(query.error);

  return (
    <div>
      <PageHeader
        title={t('Objectifs de démarrage')}
        subtitle={t('Les étapes clés pour bien démarrer, et où vous en êtes.')}
        helpId="administration.agence.demarrage"
        extra={
          forbidden ? undefined : (
            <Button icon={<ReloadOutlined aria-hidden />} loading={refreshing} onClick={() => void refresh()}>
              {t('Actualiser')}
            </Button>
          )
        }
      />
      {failed && (
        <Alert
          type="warning"
          showIcon
          closable
          onClose={dismissFailure}
          title={t("L'actualisation a échoué. Réessayez dans un instant.")}
          style={{ marginBlockEnd: 'var(--space-4)' }}
        />
      )}
      <OnboardingContent query={query} tenantId={tenantId} />
    </div>
  );
}
