import React, { useEffect, useState } from 'react';
import { App, Button, Card, Empty, List, Modal, Select, Space } from 'antd';
import { DeleteOutlined, PlusOutlined, TeamOutlined } from '@ant-design/icons';
import { addCoRenter, removeCoRenter, RentalLease } from '../../services/rental-service';
import { getTenantClients, TenantClient } from '../../services/tenant-service';
import { useConfirmAction } from '../primitives/ConfirmAction';
import { t } from '../../i18n/t';

interface LeaseCoRentersCardProps {
  tenantId: string;
  lease: RentalLease;
  canEdit: boolean;
  /** Relit le bail après un ajout ou un retrait. */
  onChanged: () => void | Promise<unknown>;
}

type CoRenter = NonNullable<RentalLease['coRenters']>[number] & {
  renterClient?: { userId?: string; user?: { fullName?: string | null; email?: string | null } | null };
};

function nomDuClient(user?: { fullName?: string | null; email?: string | null } | null): string {
  return user?.fullName?.trim() || user?.email || t('Contact');
}

/**
 * Clients proposables : de type locataire, hors parties déjà au bail (locataire
 * principal, propriétaire, co-locataires), règle reprise de l'API.
 */
function candidats(clients: TenantClient[], lease: RentalLease): TenantClient[] {
  const coRenters = (lease.coRenters ?? []) as CoRenter[];
  const idsExclus = new Set([
    lease.primary_renter_client_id,
    lease.owner_client_id,
    ...coRenters.map(c => c.renter_client_id)
  ]);
  const comptesExclus = new Set([lease.primaryRenter?.userId, lease.ownerClient?.userId].filter(Boolean));
  return clients.filter(c => c.clientType === 'RENTER' && !idsExclus.has(c.id) && !comptesExclus.has(c.userId));
}

export const LeaseCoRentersCard: React.FC<LeaseCoRentersCardProps> = ({ tenantId, lease, canEdit, onChanged }) => {
  const { message } = App.useApp();
  const confirmer = useConfirmAction();
  const [ouvert, setOuvert] = useState(false);
  const [choisi, setChoisi] = useState<string | undefined>();
  const [enCours, setEnCours] = useState(false);
  const coRenters = (lease.coRenters ?? []) as CoRenter[];

  const [clients, setClients] = useState<TenantClient[]>([]);
  const [isFetching, setFetching] = useState(false);
  const [isError, setErreur] = useState(false);

  // Les clients ne sont lus qu'à l'ouverture de la boîte d'ajout.
  useEffect(() => {
    if (!ouvert) return;
    let actif = true;
    setFetching(true);
    setErreur(false);
    getTenantClients(tenantId)
      .then(reponse => actif && setClients(reponse.data ?? []))
      .catch(() => actif && setErreur(true))
      .finally(() => actif && setFetching(false));
    return () => {
      actif = false;
    };
  }, [ouvert, tenantId]);

  const fermer = () => {
    setOuvert(false);
    setChoisi(undefined);
  };

  const ajouter = async () => {
    if (!choisi) return;
    setEnCours(true);
    try {
      await addCoRenter(tenantId, lease.id, choisi);
      message.success(t('Co-locataire ajouté.'));
      fermer();
      await onChanged();
    } catch (err: any) {
      message.error(err?.response?.data?.message || t("Erreur lors de l'ajout du co-locataire."));
    } finally {
      setEnCours(false);
    }
  };

  const retirer = async (coRenter: CoRenter) => {
    try {
      await removeCoRenter(tenantId, lease.id, coRenter.renter_client_id);
      message.success(t('Co-locataire retiré.'));
      await onChanged();
    } catch (err: any) {
      message.error(err?.response?.data?.message || t('Erreur lors du retrait du co-locataire.'));
    }
  };

  const demanderRetrait = (coRenter: CoRenter) => {
    const nom = nomDuClient(coRenter.renterClient?.user);
    confirmer({
      title: t('Retirer {{nom}} du bail ?', { nom }),
      description: t('Cette personne ne sera plus co-locataire de ce bail.'),
      okText: t('Retirer'),
      cancelText: t('Annuler'),
      danger: true,
      onConfirm: () => retirer(coRenter)
    });
  };

  return (
    <Card
      title={
        <Space>
          <TeamOutlined />
          <span>{t('Co-locataires')}</span>
        </Space>
      }
      extra={
        canEdit ? (
          <Button icon={<PlusOutlined />} onClick={() => setOuvert(true)}>
            {t('Ajouter un co-locataire')}
          </Button>
        ) : undefined
      }
    >
      {coRenters.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('Aucun co-locataire sur ce bail')} />
      ) : (
        <List
          dataSource={coRenters}
          rowKey={c => c.id}
          renderItem={coRenter => {
            const nom = nomDuClient(coRenter.renterClient?.user);
            return (
              <List.Item
                actions={
                  canEdit
                    ? [
                        <Button
                          key="retirer"
                          danger
                          type="text"
                          icon={<DeleteOutlined />}
                          aria-label={t('Retirer {{nom}}', { nom })}
                          onClick={() => demanderRetrait(coRenter)}
                        />
                      ]
                    : undefined
                }
              >
                <List.Item.Meta title={nom} description={coRenter.renterClient?.user?.email || undefined} />
              </List.Item>
            );
          }}
        />
      )}

      <Modal
        open={ouvert}
        title={t('Ajouter un co-locataire')}
        okText={t('Ajouter')}
        cancelText={t('Annuler')}
        okButtonProps={{ disabled: !choisi, loading: enCours }}
        onOk={() => void ajouter()}
        onCancel={fermer}
        destroyOnHidden
      >
        <Select
          showSearch
          optionFilterProp="label"
          style={{ width: '100%' }}
          aria-label={t('Co-locataire')}
          placeholder={t('Sélectionner un locataire')}
          value={choisi}
          onChange={setChoisi}
          loading={isFetching}
          notFoundContent={
            isError
              ? t('Impossible de charger les clients.')
              : isFetching
                ? t('Chargement…')
                : t('Aucun client locataire')
          }
          options={candidats(clients, lease).map(c => ({ value: c.id, label: nomDuClient(c.user) }))}
        />
      </Modal>
    </Card>
  );
};
