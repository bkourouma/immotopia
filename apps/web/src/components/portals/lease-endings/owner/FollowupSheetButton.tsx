import React, { useState } from 'react';
import { App, Button } from 'antd';
import { DownloadOutlined } from '@ant-design/icons';
import { downloadOwnerLeaseEndingDocument } from '../../../../services/portal-lease-ending-service';
import { describeDownloadError } from '../../../../utils/download-error';
import { t } from '../../../../i18n/t';
import { saveBlob } from '../../../../utils/save-blob';

export interface FollowupSheetButtonProps {
  documentId: string;
  reference: string;
}

/** Téléchargement de la fiche de suivi d'un dossier (route authentifiée, jamais de chemin disque). */
export const FollowupSheetButton: React.FC<FollowupSheetButtonProps> = ({ documentId, reference }) => {
  const { message } = App.useApp();
  const [loading, setLoading] = useState(false);

  const handle = async () => {
    setLoading(true);
    try {
      const { blob, filename } = await downloadOwnerLeaseEndingDocument(documentId);
      saveBlob(blob, filename ?? `fiche-suivi-${reference}.pdf`);
    } catch (error) {
      message.error(await describeDownloadError(error));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Button icon={<DownloadOutlined />} loading={loading} disabled={loading} onClick={handle}>
      {t('Télécharger la fiche de suivi')}
    </Button>
  );
};
