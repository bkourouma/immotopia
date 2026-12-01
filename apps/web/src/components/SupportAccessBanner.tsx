import React, { Suspense, lazy } from 'react';
import { useAuth } from '../hooks/useAuth';

// Chargé à part, et seulement pendant un accès support : rien dans le chunk
// d'entrée au-delà de ce point de montage (budget §8.1).
const ImpersonationBanner = lazy(() => import('./ImpersonationBanner'));

/**
 * Point de montage UNIQUE du bandeau d'accès support, au-dessus des routes
 * (`App.tsx`) : le bandeau, son compte à rebours et « Quitter » restent
 * visibles sur toute page pendant l'accès, y compris la page de refus que
 * `ProtectedRoute` rend à la place de la coquille (BUG-2026-11-30-002) et les
 * pages hors coquille. Ne rend rien hors accès support.
 */
export const SupportAccessBanner: React.FC = () => {
  const { impersonation } = useAuth();
  if (!impersonation) return null;
  return (
    <Suspense fallback={null}>
      <ImpersonationBanner />
    </Suspense>
  );
};
