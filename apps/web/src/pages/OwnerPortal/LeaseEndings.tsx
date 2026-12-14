// Squelette du lot 0 de la spec 053 ; rempli par le lot 7
import { PageHeader, StateBlock } from '../../components/primitives';
import { t } from '../../i18n/t';

export default function LeaseEndings() {
  return (
    <>
      <PageHeader title={t('Fins de bail')} />
      <StateBlock
        variant="empty"
        title={t('Bientôt disponible')}
        description={t('Cet écran sera livré prochainement.')}
      />
    </>
  );
}
