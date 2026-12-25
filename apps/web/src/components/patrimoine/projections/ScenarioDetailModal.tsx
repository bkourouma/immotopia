import React from 'react';
import { Descriptions, Modal, Skeleton } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { getScenario, type SimulationOperation } from '../../../services/patrimoine-projections-service';
import { apiErrorMessage, formatAmount } from '../actifs/asset-format';
import { assetClassLabel } from '../actifs/asset-classes';
import type { AssetClass } from '../../../services/patrimoine-assets-service';
import { StateBlock } from '../../primitives';
import { queryKey, STALE_TIME } from '../../../lib/query-keys';
import { activeLocale } from '../../../i18n/format';
import { t } from '../../../i18n/t';
import { formatPercent, scenarioLabel } from './projection-helpers';

function operationText(operation: SimulationOperation): string {
  if (operation.type === 'SELL_ASSET') {
    return operation.salePrice === undefined
      ? t("Année {{year}} : vente d'un actif", { year: operation.year })
      : t("Année {{year}} : vente d'un actif à {{montant}}", {
          year: operation.year,
          montant: formatAmount(operation.salePrice, 'XOF')
        });
  }
  if (operation.type === 'BUY_ASSET') {
    return t('Année {{year}} : achat de « {{name}} » à {{montant}}', {
      year: operation.year,
      name: operation.name,
      montant: formatAmount(operation.price, 'XOF')
    });
  }
  if (operation.type === 'TAKE_LOAN') {
    return t('Année {{year}} : emprunt de {{montant}} à {{taux}} % sur {{duree}} ans', {
      year: operation.year,
      montant: formatAmount(operation.amount, 'XOF'),
      taux: formatPercent(operation.annualRatePercent),
      duree: operation.termYears
    });
  }
  if (operation.type === 'PREPAY_LOAN') {
    return t('Année {{year}} : remboursement anticipé de {{montant}}', {
      year: operation.year,
      montant: formatAmount(operation.amount, 'XOF')
    });
  }
  return t('À partir de l’année {{year}} : épargne mensuelle de {{montant}}', {
    year: operation.fromYear,
    montant: formatAmount(operation.amount, 'XOF')
  });
}

/** Lecture seule des réglages d'un scénario enregistré, relu sur le serveur. */
export const ScenarioDetailModal: React.FC<{ tenantId: string; scenarioId: string; onClose: () => void }> = ({
  tenantId,
  scenarioId,
  onClose
}) => {
  const { data, error, isPending, refetch } = useQuery({
    queryKey: queryKey('patrimoine-scenarios', tenantId, { scenarioId }),
    queryFn: () => getScenario(tenantId, scenarioId),
    staleTime: STALE_TIME.list
  });

  const growth = Object.entries(data?.assumptions.growthPercentByClass ?? {});

  return (
    <Modal open title={data?.name ?? t('Scénario enregistré')} onCancel={onClose} footer={null}>
      {error ? (
        <StateBlock
          variant="error"
          description={apiErrorMessage(error, t('Impossible de charger ce scénario.'))}
          actions={[{ label: t('Réessayer'), onClick: () => refetch(), primary: true }]}
        />
      ) : isPending || !data ? (
        <Skeleton active />
      ) : (
        <Descriptions column={1} size="small" bordered>
          <Descriptions.Item label={t('Horizon')}>{t('{{years}} ans', { years: data.horizonYears })}</Descriptions.Item>
          <Descriptions.Item label={t('Scénario de base')}>{scenarioLabel(data.baseScenario)}</Descriptions.Item>
          <Descriptions.Item label={t('Inflation')}>
            {data.assumptions.inflationPercent === undefined
              ? t('Valeur par défaut')
              : `${formatPercent(data.assumptions.inflationPercent)} %`}
          </Descriptions.Item>
          <Descriptions.Item label={t('Croissance par classe')}>
            {growth.length === 0
              ? t('Valeur par défaut')
              : growth.map(([assetClass, value]) => (
                  <div key={assetClass}>
                    {assetClassLabel(assetClass as AssetClass)} : {formatPercent(value as number)} %
                  </div>
                ))}
          </Descriptions.Item>
          <Descriptions.Item label={t('Opérations')}>
            {data.operations.length === 0
              ? t('Aucune opération')
              : data.operations.map((operation, index) => <div key={index}>{operationText(operation)}</div>)}
          </Descriptions.Item>
          <Descriptions.Item label={t('Modifié le')}>
            {new Date(data.updatedAt).toLocaleDateString(activeLocale())}
          </Descriptions.Item>
        </Descriptions>
      )}
    </Modal>
  );
};
