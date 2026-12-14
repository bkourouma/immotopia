// Squelette du lot 0 de la spec 053 ; rempli par le lot 2
import { PageHeader, StateBlock } from '../../components/primitives';
import { t } from '../../i18n/t';

export default function LeaseNoticesRegisterPage() {
  return (
    <>
      <PageHeader title={t('Congés et préavis')} />
      <StateBlock
        variant="empty"
        title={t('Bientôt disponible')}
        description={t('Cet écran sera livré prochainement.')}
      />
    </>
  );
}
