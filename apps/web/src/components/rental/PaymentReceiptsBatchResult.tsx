import React, { useState } from 'react';
import { App, Button, Modal, Space, Tag } from 'antd';
import { DownloadOutlined } from '@ant-design/icons';
import {
  downloadDocumentsArchive,
  type PaymentReceiptBatchResult,
  type RentalPayment
} from '../../services/rental-service';
import { saveBlob } from '../../utils/save-blob';
import { writeErrorMessage } from '../../utils/error-handler';
import { formatMoney } from '../primitives';
import { deviseAffichee } from '../../lib/rental-labels';
import { activeLocale } from '../../i18n/format';
import { t } from '../../i18n/t';

interface PaymentReceiptsBatchResultProps {
  open: boolean;
  tenantId: string;
  results: PaymentReceiptBatchResult[];
  /** Paiements de l'écran : permettent de rappeler bail, date et montant d'une ligne. Facultatif. */
  payments?: RentalPayment[];
  onClose: () => void;
}

/** Raison de l'ignorance d'un paiement, en clair. */
function raison(code: PaymentReceiptBatchResult['reason']): string {
  switch (code) {
    case 'NOT_FOUND':
      return t('Paiement introuvable');
    case 'NOT_SUCCESS':
      return t('Paiement non réussi');
    case 'NO_LEASE':
      return t('Paiement sans bail');
    case 'FAILED':
      return t('Échec de la génération');
    default:
      return t('Paiement ignoré');
  }
}

/**
 * Récapitulatif d'une génération groupée de quittances : trois compteurs, les paiements ignorés
 * avec leur raison, les quittances obtenues et le téléchargement de l'archive ZIP.
 */
export const PaymentReceiptsBatchResult: React.FC<PaymentReceiptsBatchResultProps> = ({
  open,
  tenantId,
  results,
  payments,
  onClose
}) => {
  const { message } = App.useApp();
  const [enCours, setEnCours] = useState(false);

  const creees = results.filter(r => r.outcome === 'CREATED');
  const existantes = results.filter(r => r.outcome === 'EXISTING');
  const ignorees = results.filter(r => r.outcome === 'SKIPPED');
  const obtenues = results.filter(r => r.document && (r.outcome === 'CREATED' || r.outcome === 'EXISTING'));
  const documentIds = obtenues.map(r => (r.document as { id: string }).id);

  const paiementDe = (id: string) => payments?.find(p => p.id === id);
  /**
   * Rappel d'un paiement : chaque morceau (bail, date, montant) est isolé dans un `<bdi>`, sinon
   * l'algorithme bidirectionnel brouille numéros et dates en arabe.
   */
  const description = (id: string): React.ReactNode => {
    const p = paiementDe(id);
    if (!p) return <bdi>{t('Paiement {{id}}', { id: id.slice(0, 8) })}</bdi>;
    const morceaux = [
      p.lease?.lease_number,
      new Date(p.succeeded_at ?? p.initiated_at).toLocaleDateString(activeLocale()),
      formatMoney(p.amount, { currency: deviseAffichee(p.currency) })
    ].filter(Boolean);
    return morceaux.map((morceau, i) => (
      <React.Fragment key={i}>
        {i > 0 && ' · '}
        <bdi>{morceau}</bdi>
      </React.Fragment>
    ));
  };

  const telecharger = async () => {
    if (enCours || documentIds.length === 0) return;
    setEnCours(true);
    try {
      const { blob, filename } = await downloadDocumentsArchive(tenantId, documentIds);
      saveBlob(blob, filename);
    } catch (err: unknown) {
      message.error(
        writeErrorMessage(
          err,
          t("L'archive est indisponible pour le moment."),
          t("Vous n'avez pas le droit de générer ce document.")
        )
      );
    } finally {
      setEnCours(false);
    }
  };

  return (
    <Modal
      open={open}
      title={t('Génération des quittances')}
      onCancel={onClose}
      width={640}
      destroyOnHidden
      footer={
        <Space>
          {documentIds.length > 0 && (
            <Button type="primary" icon={<DownloadOutlined />} loading={enCours} onClick={() => void telecharger()}>
              {t("Télécharger l'archive ({{n}} quittances)", { n: documentIds.length })}
            </Button>
          )}
          <Button onClick={onClose}>{t('Fermer')}</Button>
        </Space>
      }
    >
      <Space size="small" wrap style={{ marginBottom: 'var(--space-4)' }}>
        <Tag color="success">{t('{{n}} créée(s)', { n: creees.length })}</Tag>
        <Tag color="blue">{t('{{n}} déjà existante(s)', { n: existantes.length })}</Tag>
        <Tag color={ignorees.length > 0 ? 'warning' : 'default'}>{t('{{n}} ignorée(s)', { n: ignorees.length })}</Tag>
      </Space>

      {ignorees.length > 0 && (
        <section aria-label={t('Paiements ignorés')} style={{ marginBottom: 'var(--space-4)' }}>
          <h4>{t('Paiements ignorés')}</h4>
          <ul style={{ paddingInlineStart: 'var(--space-5)' }}>
            {ignorees.map(r => (
              <li key={r.paymentId}>
                {description(r.paymentId)} — <bdi>{raison(r.reason)}</bdi>
                {r.message ? (
                  <>
                    {' : '}
                    <bdi>{r.message}</bdi>
                  </>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      )}

      {obtenues.length > 0 && (
        <section aria-label={t('Quittances obtenues')}>
          <h4>{t('Quittances obtenues')}</h4>
          <ul style={{ paddingInlineStart: 'var(--space-5)' }}>
            {obtenues.map(r => (
              <li key={r.paymentId}>
                <bdi>{r.document?.document_number || t('Quittance sans numéro')}</bdi> — {description(r.paymentId)}
              </li>
            ))}
          </ul>
        </section>
      )}
    </Modal>
  );
};
