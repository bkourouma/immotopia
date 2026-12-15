import React, { useEffect, useState } from 'react';
import { Alert, Button, InputNumber, Modal, Radio, Typography } from 'antd';
import type {
  BulkEndingTermsInput,
  BulkEndingTermsResult,
  BulkEndingTermsSkipReason,
  RenewalMode
} from '../../../services/lease-endings-service';
import { t } from '../../../i18n/t';

/**
 * Qualification de la reconduction de plusieurs baux (spec 053, partie B).
 *
 * Deux temps dans la même fenêtre : le choix (mode, durée facultative), puis le
 * résultat — nombre de baux mis à jour et baux ignorés avec la raison. Le
 * résultat reste affiché jusqu'à la fermeture : un bail ignoré ne doit pas
 * disparaître avec la fenêtre.
 */

/** Nombre maximal de baux qualifiés en une fois (contrat du serveur). */
export const BULK_MAX_LEASES = 500;

export function bulkLimitMessage(): string {
  return t('Sélectionnez au plus {{count}} baux à la fois.', { count: BULK_MAX_LEASES });
}

export interface BulkRenewalModeModalProps {
  open: boolean;
  /** Baux sélectionnés : identifiant et libellé (numéro de bail) pour afficher les ignorés. */
  selection: ReadonlyMap<string, string>;
  /** Appelle le service ; la fenêtre affiche le résultat rendu. */
  onSubmit: (input: Omit<BulkEndingTermsInput, 'leaseIds'>) => Promise<BulkEndingTermsResult>;
  /** Fermeture ; `done` vaut vrai quand une qualification a abouti. */
  onClose: (done: boolean) => void;
}

const MODE_OPTIONS = (): Array<{ value: RenewalMode; label: string }> => [
  { value: 'TACIT', label: t('Tacite') },
  { value: 'EXPRESS_AGREEMENT', label: t('Sur accord exprès') },
  { value: 'NON_RENEWABLE', label: t('Non renouvelable') }
];

function skipReasonLabel(reason: BulkEndingTermsSkipReason): string {
  switch (reason) {
    case 'NOT_FOUND':
      return t('introuvable');
    case 'LEASE_CLOSED':
      return t('clos');
    case 'NOT_ACTIVE':
      return t('non actif');
    default:
      return reason;
  }
}

function updatedText(count: number): string {
  return count > 1 ? t('{{count}} baux mis à jour.', { count }) : t('{{count}} bail mis à jour.', { count });
}

function errorText(error: unknown): string {
  const message = (error as { response?: { data?: { message?: unknown } }; message?: unknown } | null) ?? {};
  const fromServer = message.response?.data?.message;
  if (typeof fromServer === 'string' && fromServer) return fromServer;
  return typeof message.message === 'string' && message.message
    ? message.message
    : t('La qualification de la reconduction a échoué.');
}

export const BulkRenewalModeModal: React.FC<BulkRenewalModeModalProps> = ({ open, selection, onSubmit, onClose }) => {
  const [mode, setMode] = useState<RenewalMode | undefined>(undefined);
  const [termMonths, setTermMonths] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BulkEndingTermsResult | null>(null);
  // Le nombre et les libellés sont figés à l'ouverture : la sélection de l'écran se vide après succès.
  const [frozen, setFrozen] = useState<ReadonlyMap<string, string>>(selection);

  useEffect(() => {
    if (!open) return;
    setMode(undefined);
    setTermMonths(null);
    setError(null);
    setResult(null);
    setSubmitting(false);
    setFrozen(new Map(selection));
    // La sélection est lue une seule fois par ouverture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const submit = async () => {
    if (!mode || frozen.size > BULK_MAX_LEASES) return;
    setSubmitting(true);
    setError(null);
    try {
      const outcome = await onSubmit({ renewalMode: mode, renewalTermMonths: termMonths ?? null });
      setResult(outcome);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSubmitting(false);
    }
  };

  const count = frozen.size;
  const tooMany = count > BULK_MAX_LEASES;

  const form = (
    <div>
      <Typography.Paragraph>
        {count > 1
          ? t('Qualifier la reconduction de {{count}} baux sélectionnés.', { count })
          : t('Qualifier la reconduction de {{count}} bail sélectionné.', { count })}
      </Typography.Paragraph>
      <Radio.Group
        aria-label={t('Mode de reconduction')}
        value={mode}
        onChange={event => setMode(event.target.value as RenewalMode)}
        options={MODE_OPTIONS()}
        style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}
      />
      <div style={{ marginTop: 'var(--space-4)' }}>
        <label htmlFor="bulk-renewal-term">{t('Durée de reconduction (mois), facultative')}</label>
        <div>
          <InputNumber
            id="bulk-renewal-term"
            min={1}
            max={600}
            precision={0}
            value={termMonths}
            onChange={value => setTermMonths(typeof value === 'number' ? value : null)}
            style={{ width: 160 }}
          />
        </div>
      </div>
      {tooMany && <Alert style={{ marginTop: 'var(--space-4)' }} type="error" showIcon message={bulkLimitMessage()} />}
      {error && <Alert style={{ marginTop: 'var(--space-4)' }} type="error" showIcon message={error} />}
    </div>
  );

  const outcome = result && (
    <div>
      <Alert type={result.skipped.length > 0 ? 'warning' : 'success'} showIcon message={updatedText(result.updated)} />
      {result.skipped.length > 0 && (
        <div style={{ marginTop: 'var(--space-4)' }}>
          <Typography.Text strong>
            {result.skipped.length > 1
              ? t('{{count}} baux ignorés', { count: result.skipped.length })
              : t('{{count}} bail ignoré', { count: result.skipped.length })}
          </Typography.Text>
          <ul aria-label={t('Baux ignorés')}>
            {result.skipped.map(item => (
              <li
                key={item.leaseId}
              >{`${frozen.get(item.leaseId) ?? item.leaseId} — ${skipReasonLabel(item.reason)}`}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );

  return (
    <Modal
      open={open}
      title={t('Qualifier la reconduction')}
      onCancel={() => onClose(result !== null)}
      destroyOnHidden
      footer={
        result ? (
          <Button type="primary" onClick={() => onClose(true)}>
            {t('Fermer')}
          </Button>
        ) : (
          [
            <Button key="cancel" onClick={() => onClose(false)} disabled={submitting}>
              {t('Annuler')}
            </Button>,
            <Button key="ok" type="primary" onClick={submit} loading={submitting} disabled={!mode || tooMany}>
              {t('Appliquer')}
            </Button>
          ]
        )
      }
    >
      {outcome ?? form}
    </Modal>
  );
};

export default BulkRenewalModeModal;
