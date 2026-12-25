import React, { useEffect, useState } from 'react';
import { Alert, App, Button, Modal, Select, Space, Typography } from 'antd';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { listPurchaseOrders, setPurchaseOrderForSupplierInvoice } from '../../services/finance-lot3-service';
import type { SupplierInvoice } from '../../types/finance-lot2-types';
import { detailKey, queryKey, STALE_TIME } from '../../lib/query-keys';
import { formatMoney } from '../primitives';
import { writeErrorMessage } from '../../utils/error-handler';
import { HelpSectionTitle } from '../../help';
import { t } from '../../i18n/t';

interface Props {
  tenantId: string;
  /** Facture en brouillon à rapprocher ; `null` : modale fermée. */
  invoice: SupplierInvoice | null;
  onClose: () => void;
}

/**
 * Rapprochement d'une facture fournisseur avec un bon de commande. Seuls les
 * bons ÉMIS du même fournisseur et du même chantier sont proposés : le serveur
 * refuse les autres, ainsi que toute facture déjà validée.
 */
export const SupplierInvoicePurchaseOrderModal: React.FC<Props> = ({ tenantId, invoice, onClose }) => {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [orderId, setOrderId] = useState<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setOrderId(invoice?.purchaseOrderId ?? undefined);
  }, [invoice]);

  const supplierId = invoice?.supplierId;
  const siteId = invoice?.siteId;
  const { data, isPending, error } = useQuery({
    queryKey: queryKey('finance-bons-rapprochement', tenantId, { supplierId }),
    queryFn: () => listPurchaseOrders(tenantId, { supplierId, status: 'ISSUED' }),
    enabled: Boolean(invoice && siteId),
    staleTime: STALE_TIME.list
  });

  const options = (data ?? [])
    .filter(order => order.siteId === siteId)
    .map(order => ({
      value: order.id,
      label: `${order.reference} — ${formatMoney(order.totalAmount)} (${t('reste à facturer')} : ${formatMoney(order.remainingAmount)})`
    }));

  const save = async (nextOrderId: string | null) => {
    if (!invoice) return;
    setSaving(true);
    try {
      await setPurchaseOrderForSupplierInvoice(tenantId, invoice.id, nextOrderId);
      await queryClient.invalidateQueries({ queryKey: detailKey('supplier-invoices', tenantId, invoice.supplierId) });
      message.success(
        nextOrderId
          ? t('Facture {{reference}} rapprochée du bon de commande.', { reference: invoice.reference })
          : t('Rapprochement de la facture {{reference}} retiré.', { reference: invoice.reference })
      );
      onClose();
    } catch (err: any) {
      message.error(
        writeErrorMessage(
          err,
          t('Le rapprochement a échoué.'),
          t("Vous n'avez pas le droit de rapprocher une facture fournisseur.")
        )
      );
    } finally {
      setSaving(false);
    }
  };

  const linkedId = invoice?.purchaseOrderId;

  return (
    <Modal
      title={
        <HelpSectionTitle
          title={t('Rapprocher la facture {{reference}}', { reference: invoice?.reference ?? '' })}
          helpId="finance.factures-fournisseurs.factures"
        />
      }
      open={Boolean(invoice)}
      onCancel={onClose}
      destroyOnHidden
      footer={
        <Space wrap>
          <Button onClick={onClose}>{t('Renoncer')}</Button>
          {linkedId && (
            <Button danger disabled={saving} onClick={() => save(null)}>
              {t('Retirer le rapprochement')}
            </Button>
          )}
          <Button
            type="primary"
            loading={saving}
            disabled={!orderId || orderId === linkedId}
            onClick={() => save(orderId!)}
          >
            {t('Rapprocher')}
          </Button>
        </Space>
      }
    >
      <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
        {linkedId && (
          <Typography.Text>
            {t('Bon de commande actuel : {{reference}}', { reference: invoice?.purchaseOrderReference ?? '—' })}
          </Typography.Text>
        )}
        {!siteId ? (
          <Alert
            type="info"
            showIcon
            message={t(
              "Cette facture n'est rattachée à aucun chantier : aucun bon de commande ne peut y correspondre."
            )}
          />
        ) : error ? (
          <Alert type="error" showIcon message={t('Impossible de charger les bons de commande.')} />
        ) : !isPending && options.length === 0 ? (
          <Alert type="info" showIcon message={t('Aucun bon de commande émis pour ce fournisseur sur ce chantier.')} />
        ) : (
          <Select
            aria-label={t('Bon de commande')}
            placeholder={t('Choisir un bon de commande')}
            style={{ width: '100%' }}
            loading={isPending}
            showSearch
            optionFilterProp="label"
            value={options.some(o => o.value === orderId) ? orderId : undefined}
            onChange={setOrderId}
            options={options}
          />
        )}
      </Space>
    </Modal>
  );
};
