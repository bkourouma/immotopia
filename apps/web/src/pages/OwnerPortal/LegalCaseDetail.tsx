// Squelette du lot 0 de la spec 053 ; rempli par le lot 7
import { PageHeader, StateBlock } from '../../components/primitives';
import { t } from '../../i18n/t';

export default function LegalCaseDetail() {
  return (
    <>
      <PageHeader title={t('Détail de la procédure')} />
      <StateBlock
        variant="empty"
        title={t('Bientôt disponible')}
        description={t('Cet écran sera livré prochainement.')}
      />
    </>
  );
}
