// Squelette du lot 0 de la spec 053 ; rempli par le lot 1
import React from 'react';
import { Card } from 'antd';
import { StateBlock } from '../../primitives';
import { t } from '../../../i18n/t';

export const LeaseEndingsDashboardBlock: React.FC<{ tenantId: string }> = _props => (
  <Card title={t('Fins de bail')}>
    <StateBlock
      variant="empty"
      title={t('Bientôt disponible')}
      description={t('Cet écran sera livré prochainement.')}
    />
  </Card>
);

export default LeaseEndingsDashboardBlock;
