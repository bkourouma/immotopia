import React from 'react';
import { StateBlock } from './StateBlock';
import { t } from '../../i18n/t';

/**
 * `<AccessReadError>` — la lecture des droits de la personne connectée a échoué
 * (réseau coupé, délai, 5xx).
 *
 * Ce n'est ni un refus (`AccessDenied` : on sait que le rôle ne donne pas accès)
 * ni une absence de données : on ne sait pas encore. Un seul geste : réessayer.
 */
export interface AccessReadErrorProps {
  onRetry: () => void;
}

export const AccessReadError: React.FC<AccessReadErrorProps> = ({ onRetry }) => (
  <div data-testid="access-read-error">
    <StateBlock
      variant="error"
      title={t('Impossible de vérifier vos droits')}
      description={t('Le service ne répond pas. Vérifiez votre connexion, puis réessayez.')}
      onRetry={onRetry}
    />
  </div>
);
