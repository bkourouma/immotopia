import React from 'react';
import { Descriptions, Modal } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { getStockItem } from '../../services/finance-stock-referentiel-service';
import { queryKey, STALE_TIME } from '../../lib/query-keys';
import { StateBlock, StatusTag } from '../../components/primitives';
import { t } from '../../i18n/t';

interface Props {
  tenantId: string;
  /** Nul : la fenêtre est fermée. */
  itemId: string | null;
  onClose: () => void;
}

/**
 * Fiche d'un article de stock, en lecture seule (`GET stock/items/:itemId`).
 * Ouverte à qui voit le stock ; les corrections restent sur la liste.
 */
export function StockArticleDetail({ tenantId, itemId, onClose }: Props): React.ReactElement {
  const {
    data: article,
    error,
    refetch
  } = useQuery({
    // Sous l'entité `stock-items` : une correction de l'article rafraîchit la fiche.
    queryKey: queryKey('stock-items', tenantId, { detail: itemId ?? '' }),
    queryFn: () => getStockItem(tenantId, itemId as string),
    enabled: Boolean(itemId),
    staleTime: STALE_TIME.list
  });

  let contenu: React.ReactNode;
  if (error) {
    contenu = (
      <StateBlock
        variant="error"
        description={(error as any)?.response?.data?.message || t("Impossible de charger l'article.")}
        actions={[{ label: t('Réessayer'), onClick: () => refetch(), primary: true }]}
      />
    );
  } else if (!article) {
    contenu = <StateBlock variant="loading" />;
  } else {
    contenu = (
      <Descriptions
        column={1}
        bordered
        size="small"
        items={[
          { key: 'reference', label: t('Référence'), children: article.reference },
          { key: 'designation', label: t('Désignation'), children: article.label },
          { key: 'unite', label: t('Unité'), children: article.unit },
          { key: 'famille', label: t('Famille'), children: article.category ?? t('Non renseignée') },
          {
            key: 'poste',
            label: t('Poste proposé à la sortie'),
            children: article.defaultCostCategoryLabel ?? t('Aucun poste proposé')
          },
          {
            key: 'statut',
            label: t('Statut'),
            children: <StatusTag status={article.isActive ? 'ACTIVE' : 'INACTIVE'} />
          }
        ]}
      />
    );
  }

  return (
    <Modal title={t("Détail de l'article")} open={Boolean(itemId)} onCancel={onClose} footer={null} destroyOnHidden>
      {contenu}
    </Modal>
  );
}
