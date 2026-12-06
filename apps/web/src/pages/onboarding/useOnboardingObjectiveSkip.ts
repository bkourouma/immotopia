import { createContext, useCallback, useContext, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ONBOARDING_QUERY_ENTITY,
  setOnboardingObjectiveSkipped,
  type OnboardingObjectiveView
} from '../../services/onboarding-service';
import { queryKey } from '../../lib/query-keys';
import { feedback } from '../../lib/feedback';
import { t } from '../../i18n/t';

/**
 * Écarter (« Non concerné ») ou réactiver un objectif (proposition §7 H1, §8.1).
 *
 * La réponse de l'API (avancement recalculé) est posée dans le cache partagé
 * avec la carte d'accueil : les deux écrans se mettent à jour sans relecture.
 * Un seul appel à la fois par objectif ; un échec laisse les données intactes.
 */

export interface OnboardingObjectiveSkip {
  /** Vrai pendant l'appel pour cet objectif. */
  isPending: (objectiveKey: string) => boolean;
  /** Ne rejette jamais : un échec est signalé par un message, les données restent en l'état. */
  setSkipped: (objective: OnboardingObjectiveView, skipped: boolean) => Promise<void>;
}

export function useOnboardingObjectiveSkip(tenantId: string): OnboardingObjectiveSkip {
  const queryClient = useQueryClient();
  // La référence bloque le double clic avant même le rendu suivant ; l'état sert l'affichage.
  const inFlight = useRef(new Set<string>());
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set());

  const setSkipped = useCallback(
    async (objective: OnboardingObjectiveView, skipped: boolean) => {
      if (inFlight.current.has(objective.key)) return;
      inFlight.current.add(objective.key);
      setPending(new Set(inFlight.current));
      try {
        const next = await setOnboardingObjectiveSkipped(tenantId, objective.key, skipped);
        queryClient.setQueryData(queryKey(ONBOARDING_QUERY_ENTITY, tenantId), next);
      } catch {
        // Message flottant : le bouton cliqué peut être loin du haut de page.
        feedback.error(
          t("« {{objectif}} » n'a pas pu être modifié. Réessayez dans un instant.", { objectif: objective.label })
        );
      } finally {
        inFlight.current.delete(objective.key);
        setPending(new Set(inFlight.current));
      }
    },
    [tenantId, queryClient]
  );

  const isPending = useCallback((objectiveKey: string) => pending.has(objectiveKey), [pending]);
  return { isPending, setSkipped };
}

/** Actions de gestion, fournies seulement si l'API renvoie `canManage` ; `null` sinon. */
export const OnboardingManageContext = createContext<OnboardingObjectiveSkip | null>(null);

export function useOnboardingManage(): OnboardingObjectiveSkip | null {
  return useContext(OnboardingManageContext);
}
