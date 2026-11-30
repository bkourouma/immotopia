import React, { useEffect, useRef, useState } from 'react';
import { App as AntApp, Button } from 'antd';
import { useAuth } from '../hooks/useAuth';
import { leaveImpersonation } from '../utils/impersonation';
import { IMPERSONATION_READ_ONLY_EVENT, ImpersonationReadOnlyEventDetail } from '../utils/impersonation-state';
import { t } from '../i18n/t';

/** « mm:ss » ; jamais négatif. */
export function formatCountdown(remainingMs: number): string {
  const total = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * `<ImpersonationBanner>` — bandeau d'alerte de l'accès support, monté dans la
 * coquille (`AppShell`) : visible sur l'espace agence, l'administration et les
 * trois portails. Non masquable. Absent hors accès support.
 *
 * À l'expiration du compte à rebours : fermeture automatique de l'accès
 * (`leaveImpersonation`), retour à l'espace super-admin ou à `/login`.
 *
 * Écoute aussi le refus d'écriture (403 `IMPERSONATION_READ_ONLY`) émis par
 * `api-client` pour l'afficher en information, pas en erreur.
 */
export const ImpersonationBanner: React.FC = () => {
  const { impersonation, user } = useAuth();
  const { notification } = AntApp.useApp();
  const expiresAtMs = impersonation ? new Date(impersonation.expiresAt).getTime() : 0;
  const [now, setNow] = useState(() => Date.now());
  const [leaving, setLeaving] = useState(false);
  const expiredHandled = useRef(false);

  useEffect(() => {
    if (!impersonation) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [impersonation]);

  const remaining = expiresAtMs - now;

  useEffect(() => {
    if (!impersonation || remaining > 0 || expiredHandled.current) return;
    expiredHandled.current = true;
    setLeaving(true);
    void leaveImpersonation();
  }, [impersonation, remaining]);

  useEffect(() => {
    if (!impersonation) return;
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<ImpersonationReadOnlyEventDetail>).detail;
      notification.info({
        key: 'impersonation-read-only',
        message: detail?.message || t('Accès support en lecture seule : cette action est désactivée.')
      });
    };
    window.addEventListener(IMPERSONATION_READ_ONLY_EVENT, handler);
    return () => window.removeEventListener(IMPERSONATION_READ_ONLY_EVENT, handler);
  }, [impersonation, notification]);

  if (!impersonation) return null;

  const handleQuit = () => {
    setLeaving(true);
    void leaveImpersonation().finally(() => setLeaving(false));
  };

  return (
    <div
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
