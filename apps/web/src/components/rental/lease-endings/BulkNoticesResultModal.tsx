import React from 'react';
import { Alert, Button, Modal, Typography } from 'antd';
import type { BulkGenerateResult } from '../../../services/lease-ending-documents-service';
import { t } from '../../../i18n/t';

/**
 * Résultat de la génération en lot des avis d'échéance (spec 053, contracts.md §5.2) :
 * documents générés, puis les baux en échec avec la raison donnée par le serveur.
 * Reste affiché jusqu'à la fermeture : un échec ne doit pas disparaître seul.
 */

export interface BulkNoticesResultModalProps {
  open: boolean;
  result: BulkGenerateResult | null;
  /** Identifiant du bail → numéro de bail, pour nommer les échecs. */
  leaseNumbers: ReadonlyMap<string, string>;
  onClose: () => void;
}

function generatedText(count: number): string {
  return count > 1
    ? t('{{count}} avis d’échéance générés.', { count })
    : t('{{count}} avis d’échéance généré.', { count });
}

export const BulkNoticesResultModal: React.FC<BulkNoticesResultModalProps> = ({
  open,
  result,
  leaseNumbers,
  onClose
}) => (
  <Modal
    open={open}
    title={t('Avis d’échéance de la sélection')}
    onCancel={onClose}
    footer={<Button onClick={onClose}>{t('Fermer')}</Button>}
    destroyOnHidden
  >
    {result && (
      <div>
        <Alert
          type={result.generated.length > 0 ? 'success' : 'warning'}
          showIcon
          message={generatedText(result.generated.length)}
        />
        {result.failed.length > 0 && (
          <div style={{ marginTop: 'var(--space-4)' }}>
            <Typography.Text strong>
              {result.failed.length > 1
                ? t('{{count}} baux en échec', { count: result.failed.length })
                : t('{{count}} bail en échec', { count: result.failed.length })}
            </Typography.Text>
            <ul style={{ margin: 'var(--space-2) 0 0', paddingInlineStart: 'var(--space-5)' }}>
              {result.failed.map(item => (
                <li key={item.leaseId}>
                  <strong>{leaseNumbers.get(item.leaseId) ?? item.leaseId}</strong>
                  {' — '}
                  {item.message}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    )}
  </Modal>
);
