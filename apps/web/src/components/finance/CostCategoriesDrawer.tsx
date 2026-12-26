import React, { useEffect, useState } from 'react';
import { App, Button, Drawer, Input, Modal, Popconfirm, Select, Space, Table } from 'antd';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createCostCategory, listCostCategories, setCostCategoryAccount } from '../../services/finance-lot2-service';
import { searchAccountingAccounts } from '../../services/accounting-exports-service';
import type { CostCategory } from '../../types/finance-lot2-types';
import { useMyMenuAccess } from '../../hooks/useMenuAccess';
import { entityKeyPrefix, queryKey, STALE_TIME } from '../../lib/query-keys';
import { StateBlock, StatusTag } from '../primitives';
import { t } from '../../i18n/t';

/**
 * Référentiel des postes de dépense de chantier : liste, création et
 * rattachement à un compte comptable.
 *
 * Droits, alignés sur les routes : créer et rattacher exigent
 * `FINANCE_SETTINGS_MANAGE` ; la recherche de comptes, `FINANCE_REPORTS_READ`.
 */
/** Poste tel que servi par l'API, avec le compte rattaché. */
type PosteAvecCompte = CostCategory & { chartOfAccountId?: string | null; chartOfAccountLabel?: string | null };

export const CostCategoriesDrawer: React.FC<{ tenantId: string; onClose: () => void }> = ({ tenantId, onClose }) => {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { permissions, ready } = useMyMenuAccess(tenantId);
  const peutParametrer = ready && (permissions === null || permissions.has('FINANCE_SETTINGS_MANAGE'));
  const peutLireComptes = ready && (permissions === null || permissions.has('FINANCE_REPORTS_READ'));

  const [libelle, setLibelle] = useState('');
  const [creationEnCours, setCreationEnCours] = useState(false);
  const [posteARattacher, setPosteARattacher] = useState<PosteAvecCompte | null>(null);
  const [compteId, setCompteId] = useState<string | undefined>(undefined);
  const [saisie, setSaisie] = useState('');
  const [recherche, setRecherche] = useState('');
  const [rattachementEnCours, setRattachementEnCours] = useState(false);

  const postes = useQuery({
    queryKey: queryKey('cost-categories', tenantId, {}),
    queryFn: () => listCostCategories(tenantId),
    staleTime: STALE_TIME.reference
  });

  useEffect(() => {
    const minuteur = setTimeout(() => setRecherche(saisie.trim()), 300);
    return () => clearTimeout(minuteur);
  }, [saisie]);

  const comptes = useQuery({
    queryKey: queryKey('cost-category-accounts', tenantId, { search: recherche }),
    queryFn: () => searchAccountingAccounts(tenantId, { search: recherche || undefined, limit: 50 }),
    enabled: Boolean(posteARattacher) && peutLireComptes,
    staleTime: STALE_TIME.reference
  });

  const rafraichir = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: entityKeyPrefix('cost-categories', tenantId) }),
      // La saisie de facture fournisseur garde les postes sous sa propre clé.
      queryClient.invalidateQueries({ queryKey: entityKeyPrefix('finance-postes-reference', tenantId) })
    ]);

  const creer = async () => {
    const label = libelle.trim();
    if (!label) {
      message.error(t('Le libellé du poste de dépense est obligatoire.'));
      return;
    }
    setCreationEnCours(true);
    try {
      await createCostCategory(tenantId, label);
      setLibelle('');
      message.success(t('Poste de dépense créé.'));
      await rafraichir();
    } catch (err: any) {
      message.error(err?.response?.data?.message || t('La création du poste de dépense a échoué.'));
    } finally {
      setCreationEnCours(false);
    }
  };

  const ouvrirRattachement = (poste: PosteAvecCompte) => {
    setCompteId(undefined);
    setSaisie('');
    setRecherche('');
    setPosteARattacher(poste);
  };

  const enregistrerCompte = async (chartOfAccountId: string | null) => {
    if (!posteARattacher) return;
    setRattachementEnCours(true);
    try {
      await setCostCategoryAccount(tenantId, posteARattacher.id, chartOfAccountId);
      message.success(chartOfAccountId ? t('Compte comptable rattaché.') : t('Compte comptable détaché.'));
      setPosteARattacher(null);
      await rafraichir();
    } catch (err: any) {
      message.error(err?.response?.data?.message || t('Le rattachement du compte a échoué.'));
    } finally {
      setRattachementEnCours(false);
    }
  };

  return (
    <Drawer open title={t('Postes de dépense')} onClose={onClose} size="large">
      <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
        {peutParametrer && (
          <div>
            <label htmlFor="poste-libelle">{t('Libellé du nouveau poste')}</label>
            <Space.Compact style={{ width: '100%' }}>
              <Input
                id="poste-libelle"
                value={libelle}
                onChange={event => setLibelle(event.target.value)}
                onPressEnter={() => {
                  if (!creationEnCours) void creer();
                }}
              />
              <Button type="primary" loading={creationEnCours} onClick={creer}>
                {t('Ajouter le poste')}
              </Button>
            </Space.Compact>
          </div>
        )}

        {postes.error ? (
          <StateBlock
            variant="error"
            title={t('Impossible de charger les postes de dépense.')}
            onRetry={() => postes.refetch()}
          />
        ) : (
          <Table<PosteAvecCompte>
            aria-label={t('Postes de dépense')}
            rowKey="id"
            size="small"
            pagination={false}
            loading={postes.isPending}
            dataSource={postes.data ?? []}
            columns={[
              { title: t('Poste'), key: 'label', render: (_, p) => p.label },
              { title: t('Compte comptable'), key: 'compte', render: (_, p) => p.chartOfAccountLabel ?? '—' },
              {
                title: t('Statut'),
                key: 'statut',
                render: (_, p) => (
                  <StatusTag
                    status={p.isActive ? 'ACTIVE' : 'INACTIVE'}
                    label={p.isActive ? t('Actif') : t('Inactif')}
                  />
                )
              },
              ...(peutParametrer
                ? [
                    {
                      title: t('Actions'),
                      key: 'actions',
                      align: 'end' as const,
                      render: (_: unknown, p: PosteAvecCompte) => (
                        <Button type="link" onClick={() => ouvrirRattachement(p)}>
                          {t('Compte comptable')}
                        </Button>
                      )
                    }
                  ]
                : [])
            ]}
          />
        )}
      </Space>

      <Modal
        title={t('Compte comptable du poste « {{poste}} »', { poste: posteARattacher?.label ?? '' })}
        open={Boolean(posteARattacher)}
        onCancel={() => {
          if (!rattachementEnCours) setPosteARattacher(null);
        }}
        destroyOnHidden
        footer={[
          // Rien à détacher d'un poste sans compte.
          posteARattacher?.chartOfAccountId ? (
            <Popconfirm
              key="detacher"
              title={t('Détacher ce poste de son compte comptable ?')}
              onConfirm={() => enregistrerCompte(null)}
              okText={t('Détacher')}
              cancelText={t('Annuler')}
            >
              <Button danger disabled={rattachementEnCours}>
                {t('Détacher le compte')}
              </Button>
            </Popconfirm>
          ) : null,
          <Button key="annuler" disabled={rattachementEnCours} onClick={() => setPosteARattacher(null)}>
            {t('Annuler')}
          </Button>,
          <Button
            key="rattacher"
            type="primary"
            loading={rattachementEnCours}
            disabled={!compteId}
            onClick={() => compteId && enregistrerCompte(compteId)}
          >
            {t('Rattacher')}
          </Button>
        ]}
      >
        {ready && !peutLireComptes ? (
          <p>{t('La consultation du plan comptable ne fait pas partie de vos droits.')}</p>
        ) : (
          <>
            <label htmlFor="poste-compte">{t('Compte comptable')}</label>
            <Select
              id="poste-compte"
              style={{ width: '100%' }}
              showSearch
              filterOption={false}
              onSearch={setSaisie}
              loading={comptes.isFetching}
              placeholder={t('Numéro ou nom du compte')}
              value={compteId}
              onChange={setCompteId}
              options={(comptes.data ?? []).map(compte => ({
                value: compte.id,
                label: `${compte.accountNumber} — ${compte.accountName}`
              }))}
            />
            {comptes.error ? <p role="alert">{t('Impossible de charger les comptes comptables.')}</p> : null}
          </>
        )}
      </Modal>
    </Drawer>
  );
};
