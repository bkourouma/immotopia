import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Drawer, Typography } from 'antd';
import { getTenantMandates } from '../../services/property-service';
import type { PropertyMandate } from '../../types/property-types';
import { SkeletonList, StateBlock, Table } from '../primitives';
import { apiErrorText } from './property-api-errors';
import { activeLocale } from '../../i18n/format';
import { t } from '../../i18n/t';

/** Réponse de `GET /tenants/:tenantId/mandates` : mandats actifs, bien et propriétaire joints. */
type TenantMandate = PropertyMandate & {
  property?: { id: string; title: string; internalReference?: string | null; address?: string | null } | null;
  owner?: { id: string; email: string; fullName?: string | null } | null;
};

interface Props {
  tenantId: string;
  open: boolean;
  onClose: () => void;
}

const formatDate = (value?: string | null): string =>
  value ? new Date(value).toLocaleDateString(activeLocale()) : '—';

const columns = (tenantId: string) => [
  {
    title: t('Bien'),
    key: 'property',
    exportValue: (m: TenantMandate) => m.property?.title,
    render: (_: unknown, m: TenantMandate) => (
      <Link to={`/tenant/${tenantId}/properties/${m.propertyId}?onglet=mandat`}>
        {m.property?.title || m.property?.internalReference || '—'}
      </Link>
    )
  },
  {
    title: t('Référence'),
    key: 'reference',
    exportValue: (m: TenantMandate) => m.property?.internalReference,
    render: (_: unknown, m: TenantMandate) => m.property?.internalReference || '—'
  },
  {
    title: t('Propriétaire'),
    key: 'owner',
    exportValue: (m: TenantMandate) => m.owner?.fullName || m.owner?.email,
    render: (_: unknown, m: TenantMandate) => m.owner?.fullName || m.owner?.email || '—'
  },
  { title: t('Début'), dataIndex: 'startDate', render: formatDate },
  { title: t('Fin'), dataIndex: 'endDate', render: formatDate },
  { title: t('Notes'), dataIndex: 'notes', render: (value?: string) => value || '—' }
];

/** Contenu du tiroir : n'est monté (et n'appelle l'API) qu'à l'ouverture. */
const Mandats: React.FC<{ tenantId: string }> = ({ tenantId }) => {
  const [mandates, setMandates] = useState<TenantMandate[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setMandates((await getTenantMandates(tenantId)) as TenantMandate[]);
    } catch (error) {
      setLoadError(apiErrorText(error, t('Impossible de charger les mandats.')));
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) return <SkeletonList rows={3} aria-label={t('Chargement des mandats')} />;
  if (loadError) {
    return (
      <StateBlock
        variant="error"
        title={t('Impossible de charger les mandats')}
        description={loadError}
        onRetry={() => void load()}
      />
    );
  }

  return (
    <Table<TenantMandate>
      exportFilename={t('Mandats de gestion')}
      scroll={{ x: 'max-content' }}
      rowKey="id"
      dataSource={mandates}
      columns={columns(tenantId)}
      locale={{ emptyText: t('Aucun mandat de gestion actif.') }}
    />
  );
};

/** Tous les mandats de gestion actifs de l'agence, depuis la liste des biens. */
export const TenantMandatesDrawer: React.FC<Props> = ({ tenantId, open, onClose }) => (
  <Drawer title={t('Mandats de gestion')} open={open} onClose={onClose} width="min(960px, 100vw)" destroyOnHidden>
    <Typography.Paragraph type="secondary">
      {t('Mandats actifs de l’agence. Les mandats résiliés restent visibles sur la fiche de chaque bien.')}
    </Typography.Paragraph>
    <Mandats tenantId={tenantId} />
  </Drawer>
);
