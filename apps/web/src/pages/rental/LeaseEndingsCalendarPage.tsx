// Squelette du lot 0 de la spec 053 ; rempli par le lot 8
import { PageHeader, StateBlock } from '../../components/primitives';
import { t } from '../../i18n/t';

export default function LeaseEndingsCalendarPage() {
  return (
    <>
      <PageHeader title={t('Calendrier des échéances')} />
      <StateBlock
        variant="empty"
        title={t('Bientôt disponible')}
        description={t('Cet écran sera livré prochainement.')}
      />
    </>
  );
}
