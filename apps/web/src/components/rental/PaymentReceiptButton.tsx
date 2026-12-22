import React from 'react';
import { Button } from 'antd';
import type { ButtonProps } from 'antd';
import { FilePdfOutlined } from '@ant-design/icons';
import { usePaymentReceipt, type PaymentReceiptController, type ReceiptPayment } from '../../hooks/usePaymentReceipt';
import { t } from '../../i18n/t';

/** Libellé du bouton selon l'action ; `court` (« Quittance de loyer ») pour un tableau étroit. */
export function receiptActionLabel(action: 'download' | 'generate', court = false): string {
  if (court) return t('Quittance de loyer');
  return action === 'download' ? t('Télécharger la quittance') : t('Générer la quittance');
}

interface PaymentReceiptButtonProps {
  tenantId: string | undefined;
  payment: ReceiptPayment;
  /** Appelé après la création d'une quittance : l'écran recharge ses données. Ignoré avec `controller`. */
  onChanged?: () => void;
  /**
   * Contrôleur partagé (`usePaymentReceipt`, appelé UNE fois par l'écran) : les lignes d'une liste ne relisent
   * pas chacune les droits. Sans lui, le bouton est autonome et appelle le hook lui-même (fiche d'un paiement).
   */
  controller?: PaymentReceiptController;
  /** « Quittance de loyer » au lieu de « Générer / Télécharger la quittance ». */
  short?: boolean;
  type?: ButtonProps['type'];
  size?: ButtonProps['size'];
  icon?: boolean;
}

type ViewProps = Omit<PaymentReceiptButtonProps, 'tenantId' | 'onChanged' | 'controller'> & {
  controller: PaymentReceiptController;
};

const ReceiptButtonView: React.FC<ViewProps> = ({
  payment,
  controller,
  short = false,
  type = 'link',
  size,
  icon = false
}) => {
  const { actionFor, run, enCours } = controller;
  const action = actionFor(payment);
  if (!action) return null;
  return (
    <Button
      type={type}
      size={size}
      icon={icon ? <FilePdfOutlined /> : undefined}
      loading={enCours === payment.id}
      disabled={enCours !== null && enCours !== payment.id}
      onClick={() => void run(payment)}
    >
      {receiptActionLabel(action, short)}
    </Button>
  );
};

const StandaloneReceiptButton: React.FC<Omit<PaymentReceiptButtonProps, 'controller'>> = ({
  tenantId,
  onChanged,
  ...rest
}) => <ReceiptButtonView {...rest} controller={usePaymentReceipt(tenantId, onChanged)} />;

/**
 * Bouton « quittance » d'un paiement de loyer : télécharge la quittance existante, ou la génère
 * puis la télécharge. Rien n'est affiché quand le paiement n'en ouvre pas le droit (voir `usePaymentReceipt`).
 */
export const PaymentReceiptButton: React.FC<PaymentReceiptButtonProps> = ({ controller, ...props }) =>
  controller ? <ReceiptButtonView {...props} controller={controller} /> : <StandaloneReceiptButton {...props} />;
