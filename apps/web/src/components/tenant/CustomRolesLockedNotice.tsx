import React from 'react';
import { Link } from 'react-router-dom';
import { Alert } from 'antd';
import { activeLocale } from '../../i18n/format';
import { t } from '../../i18n/t';

/** « Agence, Syndic et Promoteur » dans la langue active. */
export function formatPackList(packs: string[]): string {
  return new Intl.ListFormat(activeLocale(), { style: 'long', type: 'conjunction' }).format(packs);
}

/**
 * Encart affiché quand le pack de l'agence ne comprend pas les profils
 * personnalisés (contrat §3 bis) : explique, et renvoie vers l'abonnement.
 */
export const CustomRolesLockedNotice: React.FC<{ tenantId: string; packs: string[] }> = ({ tenantId, packs }) => (
  <Alert
    type="info"
    showIcon
    message={t('La création de profils personnalisés est comprise dans les packs {{packs}}.', {
      packs: formatPackList(packs)
    })}
    description={<Link to={`/tenant/${tenantId}/settings/abonnement`}>{t('Voir mon abonnement')}</Link>}
  />
);
