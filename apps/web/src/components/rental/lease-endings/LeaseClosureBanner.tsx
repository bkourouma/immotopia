import React, { useState } from 'react';
import { Alert, App, Button, Space, Tag, Typography } from 'antd';
import dayjs from 'dayjs';
import { useMyMenuAccess } from '../../../hooks/useMenuAccess';
import { RentalLeaseStatus, type RentalLease } from '../../../services/rental-service';
import { archiveLease, downloadLeaseDossierExport, unarchiveLease } from '../../../services/lease-archive-service';
import { writeErrorMessage } from '../../../utils/error-handler';
import { dateFormat } from '../../../i18n/format';
import { t } from '../../../i18n/t';
import { CloseLeaseModal } from './CloseLeaseModal';
import { ReopenLeaseModal } from './ReopenLeaseModal';

const { Text } = Typography;

function formatDay(value: string | null | undefined): string {
  if (!value) return '—';
  const d = dayjs(value);
  return d.isValid() ? d.format(dateFormat('short')) : '—';
}

/** Télécharge le ZIP du dossier : lien temporaire, révoqué juste après le clic. */
export async function downloadDossierZip(tenantId: string, leaseId: string, leaseNumber: string): Promise<void> {
  const blob = await downloadLeaseDossierExport(tenantId, leaseId);
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = `dossier-bail-${leaseNumber}-${dayjs().format('YYYYMMDD')}.zip`;
    link.click();
  } finally {
    URL.revokeObjectURL(url);
  }
}

export interface LeaseClosureBannerProps {
  lease: RentalLease;
  onChanged?: () => void;
}

type Action = 'export' | 'archive' | 'unarchive';

export const LeaseClosureBanner: React.FC<LeaseClosureBannerProps> = ({ lease, onChanged }) => {
  const { message } = App.useApp();
  const { permissions, ready } = useMyMenuAccess(lease.tenant_id);
  const [busy, setBusy] = useState<Action | null>(null);
  const [closeOpen, setCloseOpen] = useState(false);
  const [reopenOpen, setReopenOpen] = useState(false);

  const has = (code: string) => ready && (permissions === null || permissions.has(code));
  const canArchive = has('RENTAL_LEASES_ARCHIVE');
  const canReopen = canArchive && has('TENANT_SETTINGS_EDIT');
  const canExport = has('RENTAL_LEASES_VIEW') && has('RENTAL_DOCUMENTS_VIEW');

  const run = async (action: Action, work: () => Promise<void>, success: string, fallback: string) => {
    setBusy(action);
    try {
      await work();
      message.success(success);
      onChanged?.();
    } catch (error) {
      message.error(writeErrorMessage(error, fallback, t("Vous n'avez pas le droit d'effectuer cette action.")));
    } finally {
      setBusy(null);
    }
  };

  const handleExport = () =>
    run(
      'export',
      () => downloadDossierZip(lease.tenant_id, lease.id, lease.lease_number),
      t('Le dossier du bail est téléchargé.'),
      t("Impossible d'exporter le dossier du bail.")
    );

  const handleArchive = () =>
    run(
      'archive',
      async () => {
        await archiveLease(lease.tenant_id, lease.id);
      },
      t('Le bail est archivé.'),
      t("Impossible d'archiver le bail.")
    );

  const handleUnarchive = () =>
    run(
      'unarchive',
      async () => {
        await unarchiveLease(lease.tenant_id, lease.id);
      },
      t('Le bail est désarchivé.'),
      t('Impossible de désarchiver le bail.')
    );

  if (lease.closed_at) {
    const archived = Boolean(lease.archived_at);
    return (
      <>
        <Alert
          type="info"
          showIcon
          style={{ marginBlockEnd: 16 }}
          message={
            <Space size="small" wrap>
              <Text strong>{t('Ce bail est clos : il est en lecture seule.')}</Text>
              {archived && <Tag>{t('Archivé')}</Tag>}
            </Space>
          }
          description={
            <Space direction="vertical" size="small" style={{ width: '100%' }}>
              <Text>{t('Clos le {{date}}', { date: formatDay(lease.closed_at) })}</Text>
              {lease.retention_until && (
                <Text>{t("Conservé jusqu'au {{date}}", { date: formatDay(lease.retention_until) })}</Text>
              )}
              {(canExport || canArchive) && (
                <Space size="small" wrap>
                  {canExport && (
                    <Button size="small" loading={busy === 'export'} disabled={busy !== null} onClick={handleExport}>
                      {t('Exporter le dossier')}
                    </Button>
                  )}
                  {canArchive &&
                    (archived ? (
                      <Button
                        size="small"
                        loading={busy === 'unarchive'}
                        disabled={busy !== null}
                        onClick={handleUnarchive}
                      >
                        {t('Désarchiver')}
                      </Button>
                    ) : (
                      <Button
                        size="small"
                        loading={busy === 'archive'}
                        disabled={busy !== null}
                        onClick={handleArchive}
                      >
                        {t('Archiver')}
                      </Button>
                    ))}
                  {canReopen && (
                    <Button size="small" danger disabled={busy !== null} onClick={() => setReopenOpen(true)}>
                      {t('Rouvrir le bail')}
                    </Button>
                  )}
                </Space>
              )}
            </Space>
          }
        />
        {canReopen && (
          <ReopenLeaseModal
            open={reopenOpen}
            tenantId={lease.tenant_id}
            leaseId={lease.id}
            onClose={() => setReopenOpen(false)}
            onDone={() => {
              setReopenOpen(false);
              onChanged?.();
            }}
          />
        )}
      </>
    );
  }

  if (lease.status === RentalLeaseStatus.ENDED && canArchive) {
    return (
      <>
        <Alert
          type="warning"
          showIcon
          style={{ marginBlockEnd: 16 }}
          message={t('Ce bail est terminé mais pas encore clos.')}
          action={
            <Button size="small" type="primary" onClick={() => setCloseOpen(true)}>
              {t('Clore le bail')}
            </Button>
          }
        />
        <CloseLeaseModal
          open={closeOpen}
          tenantId={lease.tenant_id}
          leaseId={lease.id}
          currency={lease.currency}
          onClose={() => setCloseOpen(false)}
          onDone={() => {
            setCloseOpen(false);
            onChanged?.();
          }}
        />
      </>
    );
  }

  return null;
};

export default LeaseClosureBanner;
