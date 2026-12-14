// Squelette du lot 0 de la spec 053 ; rempli par le lot 3
import React from 'react';
import { StateBlock } from '../../primitives';
import { t } from '../../../i18n/t';

export const OccupancyIndemnityCard: React.FC<{ tenantId: string; leaseId: string; readOnly: boolean }> = _props => (
  <StateBlock variant="empty" title={t('Bientôt disponible')} description={t('Cet écran sera livré prochainement.')} />
);

export default OccupancyIndemnityCard;
