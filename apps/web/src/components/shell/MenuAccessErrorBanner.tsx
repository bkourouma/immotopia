import React from 'react';
import { Alert, Button } from 'antd';
import { t } from '../../i18n/t';

/**
 * Bandeau affiché au collaborateur quand la lecture de ses droits de menu a
 * échoué : par défaut les entrées et actions soumises à un droit sont masquées
 * (voir `useMyMenuAccess`), il faut donc le dire et offrir de réessayer.
 */
export const MenuAccessErrorBanner: React.FC<{ onRetry: () => void }> = ({ onRetry }) => (
  <Alert
    type="warning"
    showIcon
    banner
    data-testid="menu-access-error"
    message={t('Impossible de vérifier vos droits : des entrées du menu et des actions sont masquées.')}
    action={
      <Button size="small" onClick={onRetry}>
        {t('Réessayer')}
      </Button>
    }
    style={{ borderRadius: 0 }}
  />
);
