import React from 'react';
import { Tabs } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { PageHeader } from '../../../components/primitives/PageHeader';
import { StateBlock } from '../../../components/primitives/StateBlock';
import { DocumentCatalogView } from '../../../components/document-generator/DocumentCatalogView';
import { HistoryTab } from '../../../components/document-generator/HistoryTab';
import { getCatalog } from '../../../services/document-generator-service';
import { queryKey, STALE_TIME } from '../../../lib/query-keys';
import i18next from '../../../i18n';
import { t } from '../../../i18n/t';
import type { DocumentTypeDef } from '../../../types/document-generator';

type TabKey = 'catalog' | 'history';

/** Page d'accueil du Générateur de documents : catalogue et historique. */
export const DocumentGeneratorPage: React.FC = () => {
  const { tenantId = '' } = useParams<{ tenantId: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab: TabKey = searchParams.get('tab') === 'history' ? 'history' : 'catalog';

  const catalogQuery = useQuery({
    // La langue fait partie de la clé : le serveur traduit le catalogue (libellés, étapes, champs).
    queryKey: queryKey('document-generator', tenantId, { part: 'catalog', language: i18next.language }),
    queryFn: () => getCatalog(tenantId),
    staleTime: STALE_TIME.reference,
    enabled: Boolean(tenantId)
  });

  const changeTab = (key: string) => {
    const next = new URLSearchParams(searchParams);
    if (key === 'history') next.set('tab', 'history');
    else next.delete('tab');
    setSearchParams(next);
  };

  const select = (type: DocumentTypeDef) => {
    navigate(`/tenant/${tenantId}/document-generator/new/${encodeURIComponent(type.key)}`);
  };

  const renderBody = (tab: TabKey): React.ReactNode => {
    if (catalogQuery.isPending) return <StateBlock variant="loading" />;
    if (catalogQuery.isError || !catalogQuery.data) {
      const status = (catalogQuery.error as { response?: { status?: number } } | null)?.response?.status;
      return status === 403 ? (
        <StateBlock variant="forbidden" />
      ) : (
        <StateBlock variant="error" onRetry={() => void catalogQuery.refetch()} />
      );
    }
    return tab === 'catalog' ? (
      <DocumentCatalogView catalog={catalogQuery.data} onSelect={select} />
    ) : (
      <HistoryTab tenantId={tenantId} types={catalogQuery.data.types} />
    );
  };

  return (
    <div>
      <PageHeader
        title={t('Générateur de documents')}
        subtitle={t(
          'Créez un document à partir des données de votre agence : choisissez un modèle, vérifiez les informations pré-remplies, puis téléchargez-le.'
        )}
      />
      <Tabs
        activeKey={activeTab}
        onChange={changeTab}
        items={[
          { key: 'catalog', label: t('Catalogue'), children: activeTab === 'catalog' ? renderBody('catalog') : null },
          { key: 'history', label: t('Historique'), children: activeTab === 'history' ? renderBody('history') : null }
        ]}
      />
    </div>
  );
};

export default DocumentGeneratorPage;
