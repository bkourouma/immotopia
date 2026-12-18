import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { GeneratorWizard } from '../../../components/document-generator/GeneratorWizard';
import { PageHeader } from '../../../components/primitives/PageHeader';
import { StateBlock } from '../../../components/primitives/StateBlock';
import i18next from '../../../i18n';
import { t } from '../../../i18n/t';
import { queryKey, STALE_TIME } from '../../../lib/query-keys';
import { getCatalog } from '../../../services/document-generator-service';

/** Page de l'assistant : `/tenant/:tenantId/document-generator/new/:typeKey`. */
export const DocumentGeneratorWizardPage: React.FC = () => {
  const { tenantId = '', typeKey = '' } = useParams<{ tenantId: string; typeKey: string }>();
  const navigate = useNavigate();
  const catalogPath = `/tenant/${tenantId}/document-generator`;

  const catalogQuery = useQuery({
    // La langue fait partie de la clé : le serveur traduit le catalogue (libellés, étapes, champs).
    queryKey: queryKey('document-generator', tenantId, { part: 'catalog', language: i18next.language }),
    queryFn: () => getCatalog(tenantId),
    staleTime: STALE_TIME.reference,
    enabled: Boolean(tenantId)
  });

  if (catalogQuery.isPending) return <StateBlock variant="loading" />;

  if (catalogQuery.isError || !catalogQuery.data) {
    const status = (catalogQuery.error as { response?: { status?: number } } | null)?.response?.status;
    return status === 403 ? (
      <StateBlock variant="forbidden" />
    ) : (
      <StateBlock variant="error" onRetry={() => void catalogQuery.refetch()} />
    );
  }

  const type = catalogQuery.data.types.find(candidate => candidate.key === typeKey);
  if (!type) {
    return (
      <StateBlock
        variant="empty"
        title={t("Ce type de document n'existe pas ou n'est pas disponible pour vous")}
        description={t('Choisissez un modèle dans le catalogue pour continuer.')}
        actions={[{ label: t('Retour au catalogue'), onClick: () => navigate(catalogPath), primary: true }]}
      />
    );
  }

  return (
    <div>
      <PageHeader title={type.label} subtitle={type.description} />
      <GeneratorWizard key={type.key} tenantId={tenantId} type={type} />
    </div>
  );
};

export default DocumentGeneratorWizardPage;
