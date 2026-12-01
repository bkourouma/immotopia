import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { AxiosError } from 'axios';
import { App as AntApp, Button } from 'antd';
import { useAuth } from '../hooks/useAuth';
import apiClient from '../utils/api-client';
import { leaveImpersonation } from '../utils/impersonation';
import { t } from '../i18n/t';

/**
 * Avance de la fermeture automatique sur l'échéance : l'accès est fermé tant
 * que la session support est encore valable, pour que `/auth/impersonation/stop`
 * rende sa session au super-admin au lieu de répondre 401.
 */
const AUTO_LEAVE_BEFORE_EXPIRY_MS = 5_000;

/** « mm:ss » ; jamais négatif. */
export function formatCountdown(remainingMs: number): string {
  const total = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Hauteur du bandeau, publiée sur `<html>` tant qu'il est affiché. La barre
 * latérale, l'en-tête et le tiroir de navigation s'en servent pour se placer
 * sous lui (`var(--impersonation-banner-h, 0px)` : 0 hors accès support).
 */
export const BANNER_HEIGHT_VAR = '--impersonation-banner-h';

/**
 * `<ImpersonationBanner>` — bandeau d'alerte de l'accès support, monté une
 * seule fois au-dessus des routes (`SupportAccessBanner`, `App.tsx`) : visible
 * sur l'espace agence, l'administration, les trois portails et les pages hors
 * coquille, page de refus comprise. Non masquable. Absent hors accès support.
 *
 * Juste avant l'expiration du compte à rebours : fermeture automatique de
 * l'accès (`leaveImpersonation`) et retour à l'espace super-admin.
 *
 * Traite aussi le refus d'écriture (403 `IMPERSONATION_READ_ONLY`) : tant que
 * l'accès dure, un intercepteur posé sur `apiClient` l'affiche en information,
 * pas en erreur. Il vit ici et non dans `api-client.ts` pour rester hors du
 * chunk d'entrée (budget §8.1), comme `subscription-denial-notice.ts`.
 */
export const ImpersonationBanner: React.FC = () => {
  const { impersonation, user } = useAuth();
  const { notification } = AntApp.useApp();
  const expiresAtMs = impersonation ? new Date(impersonation.expiresAt).getTime() : 0;
  const [now, setNow] = useState(() => Date.now());
  const [leaving, setLeaving] = useState(false);
  const expiredHandled = useRef(false);
  const bannerRef = useRef<HTMLDivElement>(null);

  // Le bandeau peut passer sur deux lignes (écran étroit, texte arabe) : sa
  // hauteur réelle est suivie, pas supposée.
  useLayoutEffect(() => {
    const node = bannerRef.current;
    if (!node) return;
    const root = document.documentElement;
    const publish = () => root.style.setProperty(BANNER_HEIGHT_VAR, `${node.offsetHeight}px`);
    publish();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(publish);
    observer?.observe(node);
    return () => {
      observer?.disconnect();
      root.style.removeProperty(BANNER_HEIGHT_VAR);
    };
  }, [impersonation]);

  useEffect(() => {
    if (!impersonation) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [impersonation]);

  const remaining = expiresAtMs - now;

  useEffect(() => {
    if (!impersonation || remaining > AUTO_LEAVE_BEFORE_EXPIRY_MS || expiredHandled.current) return;
    expiredHandled.current = true;
    setLeaving(true);
    void leaveImpersonation();
  }, [impersonation, remaining]);

  // Toute écriture est refusée en 403 `IMPERSONATION_READ_ONLY`. Ce n'est ni une
  // déconnexion ni une session à rafraîchir : le message du serveur (ou le texte
  // de repli) est remonté dans `error.response.data.message`, que tous les écrans
  // affichent déjà, et annoncé une fois en information. L'erreur reste rejetée.
  useEffect(() => {
    if (!impersonation) return;
    const id = apiClient.interceptors.response.use(undefined, (error: AxiosError) => {
      const body = error.response?.data as { code?: string; message?: string } | undefined;
      if (error.response?.status === 403 && body?.code === 'IMPERSONATION_READ_ONLY') {
        body.message = body.message || t('Accès support en lecture seule : cette action est désactivée.');
        notification.info({ key: 'impersonation-read-only', title: body.message });
      }
      return Promise.reject(error);
    });
    return () => apiClient.interceptors.response.eject(id);
  }, [impersonation, notification]);

  if (!impersonation) return null;

  const handleQuit = () => {
    setLeaving(true);
    void leaveImpersonation().finally(() => setLeaving(false));
  };

  return (
    <div
      ref={bannerRef}
      role="alert"
      data-testid="impersonation-banner"
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 1100,
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        columnGap: 16,
        rowGap: 8,
        paddingInline: 16,
        paddingBlock: 8,
        background: '#b42318',
        color: '#ffffff',
        fontWeight: 600,
        fontSize: 14
      }}
    >
      <span>
        {t('Accès support : vous consultez le compte de {{name}} ({{email}}) en lecture seule', {
          name: user?.fullName || user?.email || '',
          email: user?.email || ''
        })}
      </span>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 12 }}>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>
          {t('fin dans {{time}}', { time: formatCountdown(remaining) })}
        </span>
        <Button size="small" onClick={handleQuit} loading={leaving}>
          {t('Quitter')}
        </Button>
      </span>
    </div>
  );
};

export default ImpersonationBanner;
