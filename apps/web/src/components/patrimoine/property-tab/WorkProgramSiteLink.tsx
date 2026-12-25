import React, { useContext, useState } from 'react';
import { Alert, App, Button, Modal, Select, Space, Typography } from 'antd';
import AuthContext from '../../../context/AuthContext';
import { listConstructionSites } from '../../../services/finance-lot2-service';
import { linkWorkProgramConstructionSite } from '../../../services/patrimoine-service';
import type { ConstructionSite } from '../../../types/finance-lot2-types';
import type { WorkProgram } from '../../../types/patrimoine-types';
import { apiErrorMessage } from '../actifs/asset-format';
import { t } from '../../../i18n/t';

/**
 * Rattache ou détache un programme de travaux d'un chantier financier.
 * Geste de gestion de chantier : réservé à `FINANCE_SITES_MANAGE`.
 */
export const WorkProgramSiteLink: React.FC<{
  tenantId: string;
  program: WorkProgram;
  onLinked?: () => void;
}> = ({ tenantId, program, onLinked }) => {
  const auth = useContext(AuthContext);
  const { message } = App.useApp();
  const [open, setOpen] = useState(false);
  const [sites, setSites] = useState<ConstructionSite[]>([]);
  const [siteId, setSiteId] = useState<string | undefined>();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!auth?.hasPermission?.(tenantId, 'FINANCE_SITES_MANAGE')) return null;

  const linked = program.constructionSiteId ?? program.constructionSite?.id;

  const openModal = async () => {
    setOpen(true);
    setSiteId(linked ?? undefined);
    setError(null);
    setLoading(true);
    try {
      setSites(await listConstructionSites(tenantId));
    } catch (failure) {
      setError(apiErrorMessage(failure, t('Impossible de charger les chantiers.')));
    } finally {
      setLoading(false);
    }
  };

  const save = async (value: string | null) => {
    setSaving(true);
    setError(null);
    try {
      await linkWorkProgramConstructionSite(tenantId, program.id, value);
      message.success(value ? t('Programme rattaché au chantier.') : t('Programme détaché du chantier.'));
      setOpen(false);
      onLinked?.();
    } catch (failure) {
      setError(apiErrorMessage(failure, t('Impossible de modifier le rattachement au chantier.')));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button size="small" onClick={() => void openModal()}>
        {t('Chantier')}
      </Button>
      <Modal
        open={open}
        title={t('Rattacher à un chantier')}
        onCancel={() => setOpen(false)}
        footer={
          <Space wrap>
            <Button onClick={() => setOpen(false)}>{t('Annuler')}</Button>
            {linked ? (
              <Button danger loading={saving} onClick={() => void save(null)}>
                {t('Détacher du chantier')}
              </Button>
            ) : null}
            <Button
              type="primary"
              loading={saving}
              disabled={!siteId || siteId === linked}
              onClick={() => siteId && void save(siteId)}
            >
              {t('Rattacher')}
            </Button>
          </Space>
        }
      >
        <Space direction="vertical" style={{ width: '100%' }}>
          <Typography.Text>{program.title}</Typography.Text>
          <Alert
            type="warning"
            showIcon
            message={t(
              'Une fois rattaché, le coût réel du programme vient du chantier : un montant saisi à la main est remplacé.'
            )}
          />
          {error ? <Alert type="error" showIcon message={error} /> : null}
          <Select
            aria-label={t('Chantier')}
            placeholder={t('Choisir un chantier')}
            style={{ width: '100%' }}
            loading={loading}
            showSearch
            optionFilterProp="label"
            value={siteId}
            onChange={setSiteId}
            options={sites.map(site => ({ value: site.id, label: site.name }))}
          />
        </Space>
      </Modal>
    </>
  );
};
