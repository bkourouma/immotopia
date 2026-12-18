import React, { useState } from 'react';
import { Alert, Button, Result, Typography } from 'antd';
import { DownloadOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { t } from '../../i18n/t';
import { downloadGeneratedDocument } from '../../services/document-generator-service';
import { describeDownloadError } from '../../utils/download-error';
import { saveBlob } from '../../utils/save-blob';
import type { GenerateResult } from '../../types/document-generator';
import { formatLabel } from './RecapStep';

const { Text } = Typography;

export interface GenerationSuccessProps {
  tenantId: string;
  result: GenerateResult;
}

/** Nom de repli du fichier téléchargé (le serveur fournit le sien dans Content-Disposition). */
function fallbackFileName(result: GenerateResult): string {
  const base = (result.number || result.title || 'document').replace(/[\\/:*?"<>|\s]+/g, '-');
  return `${base}.${result.format}`;
}

/** Écran affiché une fois le document généré. */
export const GenerationSuccess: React.FC<GenerationSuccessProps> = ({ tenantId, result }) => {
  const navigate = useNavigate();
  const { isMobile } = useBreakpoint();
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const catalogPath = `/tenant/${tenantId}/document-generator`;

  const download = async () => {
    setDownloading(true);
    setDownloadError(null);
    try {
      const file = await downloadGeneratedDocument(tenantId, result.id, fallbackFileName(result));
      saveBlob(file.blob, file.filename);
    } catch (err) {
      setDownloadError(await describeDownloadError(err));
    } finally {
      setDownloading(false);
    }
  };

  const fullWidth: React.CSSProperties | undefined = isMobile ? { width: '100%' } : undefined;

  return (
    <div style={{ maxWidth: 760, marginInline: 'auto' }} data-testid="generation-success">
      <Result
        status="success"
        title={t('Document généré')}
        subTitle={
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)', alignItems: 'center' }}>
            <Text strong style={{ overflowWrap: 'anywhere' }}>
              {result.title}
            </Text>
            <Text type="secondary">
              {t('N° {{number}} · {{format}}', { number: result.number, format: formatLabel(result.format) })}
            </Text>
          </div>
        }
        extra={
          <div
            style={{
              display: 'flex',
              flexDirection: isMobile ? 'column' : 'row',
              justifyContent: 'center',
              gap: 'var(--space-3)'
            }}
          >
            <Button
              type="primary"
              icon={<DownloadOutlined />}
              loading={downloading}
              onClick={download}
              style={fullWidth}
            >
              {t('Télécharger')}
            </Button>
            <Button onClick={() => navigate(`${catalogPath}?tab=history`)} style={fullWidth}>
              {t("Voir dans l'historique")}
            </Button>
            <Button onClick={() => navigate(catalogPath)} style={fullWidth}>
              {t('Générer un autre')}
            </Button>
          </div>
        }
      />
      {downloadError && <Alert type="error" showIcon role="alert" title={downloadError} />}
    </div>
  );
};

export default GenerationSuccess;
