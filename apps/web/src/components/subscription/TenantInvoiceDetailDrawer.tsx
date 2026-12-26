import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Descriptions, Drawer, Space, Spin, Typography } from 'antd';
import {
  getOwnInvoicePayment,
  getOwnPlatformInvoice,
  type PlatformInvoice,
  type PlatformInvoicePayment
} from '../../services/platform-billing-service';
import { formatMoney, StatusTag, Table } from '../primitives';
import {
  INVOICE_NATURE_LABEL,
  INVOICE_STATUS_LABEL,
  PAYMENT_METHOD_LABEL,
  formatDay,
  formatPeriod
} from './platform-invoice-labels';
import { t } from '../../i18n/t';

const { Text } = Typography;

interface Props {
  tenantId: string;
  /** Ligne choisie dans la liste ; `null` = fiche fermée. */
  invoice: PlatformInvoice | null;
  onClose: () => void;
}

/** Fiche en lecture seule d'une facture d'abonnement et de son règlement, vue par l'agence. */
export const TenantInvoiceDetailDrawer: React.FC<Props> = ({ tenantId, invoice, onClose }) => (
  <Drawer
    title={invoice ? t('Facture {{value}}', { value: invoice.invoiceNumber ?? t('Brouillon') }) : ''}
    open={Boolean(invoice)}
    onClose={onClose}
    width="min(100%, 560px)"
    destroyOnClose
  >
    {/* `key` : changer de facture repart de zéro, sans réponse tardive de la précédente. */}
    {invoice && <InvoiceDetail key={invoice.id} tenantId={tenantId} invoiceId={invoice.id} />}
  </Drawer>
);

const InvoiceDetail: React.FC<{ tenantId: string; invoiceId: string }> = ({ tenantId, invoiceId }) => {
  const [invoice, setInvoice] = useState<PlatformInvoice | null>(null);
  const [error, setError] = useState<string | null>(null);
  // `undefined` : en cours ; `null` : aucun règlement.
  const [payment, setPayment] = useState<PlatformInvoicePayment | null | undefined>(undefined);
  const [paymentFailed, setPaymentFailed] = useState(false);

  const loadInvoice = useCallback(async () => {
    setError(null);
    try {
      setInvoice(await getOwnPlatformInvoice(tenantId, invoiceId));
    } catch (err: any) {
      setError(err.response?.data?.message || t('Impossible de charger la facture'));
    }
  }, [tenantId, invoiceId]);

  // Chargé à part : un échec du règlement ne masque pas la facture.
  const loadPayment = useCallback(async () => {
    setPaymentFailed(false);
    try {
      setPayment(await getOwnInvoicePayment(tenantId, invoiceId));
    } catch {
      setPaymentFailed(true);
    }
  }, [tenantId, invoiceId]);

  useEffect(() => {
    void loadInvoice();
    void loadPayment();
  }, [loadInvoice, loadPayment]);

  if (error) {
    return (
      <Alert
        type="error"
        showIcon
        message={error}
        action={
          <Button size="small" onClick={() => void loadInvoice()}>
            {t('Réessayer')}
          </Button>
        }
      />
    );
  }
  if (!invoice) return <Spin />;

  const money = (value: number) => formatMoney(value, { currency: invoice.currency });
  const status = INVOICE_STATUS_LABEL[invoice.status];
  // La TVA est une ligne de facture (type TAX) : la colonne « Montant HT » ne la reprend pas, elle figure au-dessus.
  const linesExclTax = (invoice.lines ?? []).filter(line => line.kind !== 'TAX');

  return (
    <Space direction="vertical" size="large" style={{ width: '100%' }}>
      <Descriptions column={1} size="small">
        <Descriptions.Item label={t('Statut')}>
          <StatusTag status={invoice.status} tone={status?.tone} label={status?.label} />
        </Descriptions.Item>
        {invoice.nature && (
          <Descriptions.Item label={t('Nature')}>
            {INVOICE_NATURE_LABEL[invoice.nature] ?? invoice.nature}
          </Descriptions.Item>
        )}
        <Descriptions.Item label={t('Période')}>
          {formatPeriod(invoice.periodStart, invoice.periodEnd)}
        </Descriptions.Item>
        <Descriptions.Item label={t("Date d'émission")}>{formatDay(invoice.issueDate)}</Descriptions.Item>
        <Descriptions.Item label={t('Échéance')}>{formatDay(invoice.dueDate)}</Descriptions.Item>
        <Descriptions.Item label={t('Total HT')}>{money(invoice.amountExclTax)}</Descriptions.Item>
        <Descriptions.Item label={t('TVA {{value}} %', { value: invoice.taxRate })}>
          {money(invoice.taxAmount)}
        </Descriptions.Item>
        <Descriptions.Item label={t('Total TTC')}>{money(invoice.amountTotal)}</Descriptions.Item>
        {invoice.creditedInvoice && (
          <Descriptions.Item label={t('Facture annulée par cet avoir')}>
            {invoice.creditedInvoice.invoiceNumber}
          </Descriptions.Item>
        )}
        {invoice.cancelReason && (
          <Descriptions.Item label={t("Motif d'annulation")}>{invoice.cancelReason}</Descriptions.Item>
        )}
      </Descriptions>

      {linesExclTax.length > 0 && (
        <Table
          exportFilename={t('Lignes')}
          rowKey="id"
          size="small"
          pagination={false}
          dataSource={linesExclTax}
          aria-label={t('Lignes')}
          scroll={{ x: 'max-content' }}
          columns={[
            { title: t('Libellé'), dataIndex: 'label', key: 'label' },
            { title: t('Quantité'), dataIndex: 'quantity', key: 'quantity', align: 'end' },
            { title: t('Prix unitaire'), dataIndex: 'unitPrice', key: 'unitPrice', align: 'end', render: money },
            { title: t('Montant HT'), dataIndex: 'amount', key: 'amount', align: 'end', render: money }
          ]}
        />
      )}

      <div>
        <Text strong>{t('Règlement')}</Text>
        {paymentFailed ? (
          <Alert
            type="error"
            showIcon
            message={t('Impossible de charger le règlement')}
            action={
              <Button size="small" onClick={() => void loadPayment()}>
                {t('Réessayer')}
              </Button>
            }
          />
        ) : payment === undefined ? (
          <div>
            <Spin size="small" />
          </div>
        ) : payment === null ? (
          <div>
            <Text type="secondary">{t('Aucun règlement enregistré.')}</Text>
          </div>
        ) : (
          // La note de saisie et son auteur sont retirés par l'API ; le justificatif n'a pas de route agence.
          <Descriptions column={1} size="small" style={{ marginBlockStart: 'var(--space-2)' }}>
            <Descriptions.Item label={t('Mode de règlement')}>
              {PAYMENT_METHOD_LABEL[payment.method] ?? payment.method}
            </Descriptions.Item>
            <Descriptions.Item label={t('Montant réglé')}>
              {formatMoney(payment.amount, { currency: payment.currency })}
            </Descriptions.Item>
            <Descriptions.Item label={t('Date de paiement')}>{formatDay(payment.paidAt)}</Descriptions.Item>
            <Descriptions.Item label={t('Référence')}>{payment.reference ?? '—'}</Descriptions.Item>
          </Descriptions>
        )}
      </div>
    </Space>
  );
};
