import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Alert, Button, Card, Space, Table, Tooltip, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { MoneyValue, StateBlock, StatusTag } from '../../primitives';
import { SkeletonList } from '../../primitives/Skeleton';
import OpenLegalCaseModal from './OpenLegalCaseModal';
import PaymentPlanPanel from './PaymentPlanPanel';
import { NO_SELF_HELP_NOTICE, phaseLabel, reasonLabel } from './legal-case-labels';
import { listLegalCases, type LegalCaseDetail, type LegalCaseSummary } from '../../../services/legal-cases-service';
import { useMyMenuAccess } from '../../../hooks/useMenuAccess';
import { handleApiError } from '../../../utils/error-handler';
import { t } from '../../../i18n/t';

const { Text } = Typography;

/**
 * Onglet « Contentieux » de la fiche d'un bail (spec 053, lot 3) : dossiers du
 * bail, ouverture d'un dossier, et vue simple des échéanciers amiables (leur
 * gestion détaillée est dans la fiche du dossier).
 */

export interface LeaseLegalCasesTabProps {
  tenantId: string;
  leaseId: string;
  readOnly: boolean;
}

export const LeaseLegalCasesTab: React.FC<LeaseLegalCasesTabProps> = ({ tenantId, leaseId, readOnly }) => {
  const navigate = useNavigate();
  const { permissions, ready } = useMyMenuAccess(tenantId);
  const canManage = ready && (permissions === null || permissions.has('RENTAL_LITIGATION_MANAGE'));

  const [cases, setCases] = useState<LegalCaseSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    listLegalCases(tenantId, { leaseId, status: ['OPEN', 'CLOSED'], sort: 'openedAt', order: 'desc', limit: 100 })
      .then(result => {
        if (!cancelled) setCases(result.data);
      })
      .catch(err => {
        if (!cancelled) setError(handleApiError(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tenantId, leaseId, reloadKey]);

  const handleOpened = useCallback(
    (legalCase: LegalCaseDetail) => {
      setModalOpen(false);
      setReloadKey(key => key + 1);
      navigate(`/tenant/${tenantId}/rental/legal-cases/${legalCase.id}`);
    },
    [navigate, tenantId]
  );

  const openDisabled = readOnly || !canManage;
  const openButton = (
    <Button type="primary" disabled={openDisabled} onClick={() => setModalOpen(true)}>
      {t('Ouvrir un dossier contentieux')}
    </Button>
  );

  const caseColumns: ColumnsType<LegalCaseSummary> = [
    {
      title: t('Référence'),
      key: 'reference',
      render: (_, item) => <Link to={`/tenant/${tenantId}/rental/legal-cases/${item.id}`}>{item.reference}</Link>
    },
    { title: t('Motif'), key: 'reason', render: (_, item) => reasonLabel(item.reason) },
    {
      title: t('Phase et étape'),
      key: 'phase',
      render: (_, item) => (
        <div>
          <div>{phaseLabel(item.phase)}</div>
          <Text type="secondary">{item.currentStepLabel ?? '—'}</Text>
        </div>
      )
    },
    {
      title: t('Créance courante'),
      key: 'claim',
      align: 'end',
      render: (_, item) => <MoneyValue value={item.currentClaim} currency={item.currency} />
    },
    { title: t('Statut'), key: 'status', render: (_, item) => <StatusTag status={item.status} /> }
  ];

  let casesBlock: React.ReactNode;
  if (loading) {
    casesBlock = <SkeletonList rows={3} aria-label={t('Chargement des dossiers')} />;
  } else if (error) {
    casesBlock = (
      <StateBlock
        variant="error"
        description={error}
        actions={[{ label: t('Réessayer'), onClick: () => setReloadKey(key => key + 1), primary: true }]}
      />
    );
  } else if (cases.length === 0) {
    casesBlock = (
      <StateBlock
        variant="empty"
        title={t('Aucun dossier contentieux')}
        description={t('Aucun dossier n’a été ouvert pour ce bail.')}
      />
    );
  } else {
    casesBlock = (
      <Table<LegalCaseSummary>
        size="small"
        rowKey={item => item.id}
        columns={caseColumns}
        dataSource={cases}
        pagination={false}
        scroll={{ x: 'max-content' }}
        aria-label={t('Dossiers contentieux du bail')}
      />
    );
  }

  return (
    <Space direction="vertical" size="large" style={{ width: '100%' }}>
      <Alert type="warning" showIcon message={NO_SELF_HELP_NOTICE()} />

      <Card
        title={t('Dossiers contentieux')}
        extra={
          openDisabled ? (
            <Tooltip
              title={
                readOnly
                  ? t('Ce bail est clos : il est en lecture seule.')
                  : t('Vous n’avez pas le droit d’ouvrir un dossier contentieux.')
              }
            >
              <span>{openButton}</span>
            </Tooltip>
          ) : (
            openButton
          )
        }
      >
        {casesBlock}
      </Card>

      <PaymentPlanPanel tenantId={tenantId} leaseId={leaseId} readOnly={readOnly} />

      <OpenLegalCaseModal
        tenantId={tenantId}
        leaseId={leaseId}
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onOpened={handleOpened}
      />
    </Space>
  );
};

export default LeaseLegalCasesTab;
