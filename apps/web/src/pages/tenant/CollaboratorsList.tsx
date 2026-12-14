import React from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { App, Card, Button, Tag, Space, Avatar, Typography } from 'antd';
import { UserOutlined, PlusOutlined, EyeOutlined, UserDeleteOutlined, CheckCircleOutlined } from '@ant-design/icons';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { listMembers, Member, disableMember, enableMember } from '../../services/membership-service';
import { listTenantRoles } from '../../services/tenant-role-service';
import { roleDisplayName } from '../../utils/role-display';
import { CustomRoleTag } from '../../components/tenant/CustomRoleTag';
import type { ColumnsType } from 'antd/es/table';
import {
  AccessDenied,
  AccessReadError,
  ConfirmAction,
  PageHeader,
  StateBlock,
  Table
} from '../../components/primitives';
import { useListSearch } from '../../hooks/useListSearch';
import { queryKey, entityKeyPrefix, STALE_TIME } from '../../lib/query-keys';
import { collectAllPages } from '../../utils/table-export/collect';
import { useMyMenuAccess } from '../../hooks/useMenuAccess';
import { t } from '../../i18n/t';

import { activeLocale } from '../../i18n/format';
const { Text } = Typography;

/**
 * Collaborateurs — exemple « liste paginée serveur » de la recherche
 * multicritères (guide : `docs/architecture/recherche-listes.md`).
 *
 * Le patron en trois gestes :
 * 1. `useListSearch` déclare les critères (libellés en `t()`, dans le corps du
 *    composant) ; l'état vit dans l'URL : `?q=kou&status=ACTIVE,DISABLED&role=<id>&page=2`.
 * 2. `search.apiParams` (critères + page + limite) alimente `useQuery` et sa clé :
 *    changer un critère relance la requête, `keepPreviousData` garde la page
 *    affichée pendant ce temps.
 * 3. `<Table search pagination>` rend la barre, le compteur et l'état « aucun
 *    résultat ». L'export réutilise `search.filterParams` : mêmes critères que la liste.
 */
export const CollaboratorsList: React.FC = () => {
  const { message } = App.useApp();

  const { tenantId } = useParams<{ tenantId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // Mêmes droits que l'API : invitation = USERS_CREATE, désactivation = USERS_DISABLE, réactivation = USERS_EDIT.
  // Avant la réponse, rien n'est proposé ; administrateur d'agence et super-admin (`permissions` nul) gardent tout.
  const access = useMyMenuAccess(tenantId);
  const can = (permission: string) =>
    access.ready && (access.permissions === null || access.permissions.has(permission));
  // Lecture (liste, fiche, invitations) : USERS_VIEW. Si la lecture des droits échoue, `permissions` est vide et l'écran affiche l'état d'erreur.
  const canView = can('USERS_VIEW');
  const canInvite = can('USERS_CREATE');
  const canDisable = can('USERS_DISABLE');
  const canEnable = can('USERS_EDIT');

  // Rôles de l'agence, chargés une fois ; un échec laisse simplement le critère sans options.
  const { data: roles } = useQuery({
    queryKey: queryKey('tenant-roles', tenantId),
    queryFn: () => listTenantRoles(tenantId as string),
    enabled: Boolean(tenantId) && canView,
    staleTime: STALE_TIME.reference
  });

  const search = useListSearch({
    criteria: [
      { key: 'q', type: 'text', label: t('Rechercher'), placeholder: t('Nom ou e-mail…') },
      {
        key: 'status',
        type: 'multiSelect',
        label: t('Statut'),
        primary: true,
        options: [
          { value: 'ACTIVE', label: t('Actif') },
          { value: 'PENDING_INVITE', label: t('Invitation en attente') },
          { value: 'DISABLED', label: t('Désactivé') }
        ]
      },
      {
        key: 'role',
        type: 'select',
        label: t('Rôle'),
        primary: true,
        api: 'roleId',
        options: (roles ?? []).map(role => ({
          value: role.id,
          label: role.isCustom ? `${roleDisplayName(role)} (${t('Personnalisé')})` : roleDisplayName(role)
        }))
      }
    ]
  });

  const {
    data,
    isFetching,
    refetch,
    error: queryError
  } = useQuery({
    queryKey: queryKey('members', tenantId, search.apiParams),
    queryFn: () => listMembers(tenantId as string, search.apiParams),
    enabled: Boolean(tenantId) && canView,
    staleTime: STALE_TIME.list,
    placeholderData: keepPreviousData
  });

  const members = data?.data?.members ?? [];
  const total = data?.data?.pagination?.total ?? 0;
  const error = queryError
    ? (queryError as { response?: { data?: { message?: string } } }).response?.data?.message ||
      t('Erreur lors du chargement des collaborateurs')
    : null;

  const handleToggleStatus = async (userId: string, currentStatus: string) => {
    if (!tenantId) return;
    try {
      if (currentStatus === 'ACTIVE') {
        await disableMember(tenantId, userId);
        message.success(t('Collaborateur désactivé avec succès'));
      } else {
        await enableMember(tenantId, userId);
        message.success(t('Collaborateur activé avec succès'));
      }
      await queryClient.invalidateQueries({ queryKey: entityKeyPrefix('members', tenantId) });
    } catch (err: any) {
      message.error(err.response?.data?.message || t('Erreur lors de la modification'));
    }
  };

  const getStatusTag = (status: string) => {
    const statusConfig = {
      ACTIVE: { color: 'success', text: t('Actif') },
      PENDING_INVITE: { color: 'warning', text: t('Invitation en attente') },
      DISABLED: { color: 'error', text: t('Désactivé') }
    };
    const config = statusConfig[status as keyof typeof statusConfig] || statusConfig.DISABLED;
    return <Tag color={config.color}>{config.text}</Tag>;
  };

  const columns: ColumnsType<Member> = [
    {
      title: t('Utilisateur'),
      key: 'user',
      width: 250,
      exportValue: record =>
        record.user.fullName ? `${record.user.fullName} — ${record.user.email}` : record.user.email,
      render: (_, record) => (
        <Space>
          <Avatar icon={<UserOutlined />} />
          <div>
            <div>{record.user.fullName || record.user.email}</div>
            <Text type="secondary" style={{ fontSize: '12px' }}>
              {record.user.email}
            </Text>
          </div>
        </Space>
      )
    },
    {
      title: t('Rôles'),
      key: 'roles',
      width: 200,
      exportValue: record => record.roles.map(role => roleDisplayName(role)).join(', '),
      render: (_, record) => (
        <Space size="small" wrap>
          {record.roles.map(role => (
            <Tag key={role.id} color="blue">
              {roleDisplayName(role)}
              {role.isCustom && <CustomRoleTag />}
            </Tag>
          ))}
        </Space>
      )
    },
    {
      title: t('Statut'),
      dataIndex: 'status',
      key: 'status',
      width: 150,
      render: (status: string) => getStatusTag(status)
    },
    {
      title: t('Dernière connexion'),
      key: 'lastLogin',
      width: 150,
      render: (_, record) =>
        record.user.lastLoginAt ? new Date(record.user.lastLoginAt).toLocaleDateString(activeLocale()) : t('Jamais')
    },
    {
      title: t('Actions'),
      key: 'actions',
      align: 'end',
      width: 120,
      render: (_, record) => (
        <Space>
          <Button
            type="text"
            icon={<EyeOutlined />}
            onClick={() => navigate(`/tenant/${tenantId}/collaborators/${record.userId}`)}
            title={t('Voir les détails')}
            aria-label={t('Voir les détails de {{name}}', { name: record.user.fullName || record.user.email })}
            style={{ minWidth: 44, minHeight: 44 }}
          />
          {record.status === 'ACTIVE'
            ? canDisable && (
                <ConfirmAction
                  title={t('Désactiver {{name}} ?', { name: record.user.fullName || record.user.email })}
                  description={t("Cette personne ne pourra plus se connecter à l'agence. Vous pourrez la réactiver.")}
                  onConfirm={() => handleToggleStatus(record.userId, record.status)}
                  okText={t('Oui, désactiver')}
                  cancelText={t('Non')}
                  danger
                >
                  <Button
                    type="text"
                    danger
                    icon={<UserDeleteOutlined />}
                    title={t('Désactiver')}
                    aria-label={t('Désactiver {{name}}', { name: record.user.fullName || record.user.email })}
                    style={{ minWidth: 44, minHeight: 44 }}
                  />
                </ConfirmAction>
              )
            : canEnable && (
                <ConfirmAction
                  title={t('Activer {{name}} ?', { name: record.user.fullName || record.user.email })}
                  onConfirm={() => handleToggleStatus(record.userId, record.status)}
                  okText={t('Oui, activer')}
                  cancelText={t('Non')}
                >
                  <Button
                    type="text"
                    icon={<CheckCircleOutlined />}
                    title={t('Activer')}
                    aria-label={t('Activer {{name}}', { name: record.user.fullName || record.user.email })}
                    style={{ minWidth: 44, minHeight: 44 }}
                  />
                </ConfirmAction>
              )}
        </Space>
      )
    }
  ];

  if (!access.ready) return <StateBlock variant="loading" />;
  if (access.failed) return <AccessReadError onRetry={access.retry} />;
  if (!canView) return <AccessDenied reason="role" />;

  return (
    <>
      <Space direction="vertical" size="large" style={{ width: '100%' }}>
        {/* Header */}
        <PageHeader
          title={t('Collaborateurs')}
          subtitle={t('Gérez les collaborateurs de votre agence')}
          primaryAction={
            canInvite
              ? {
                  label: t('Inviter un collaborateur'),
                  icon: <PlusOutlined />,
                  onClick: () => navigate(`/tenant/${tenantId}/invite`)
                }
              : undefined
          }
        />

        {/* Error Message */}
        {error && (
          <StateBlock
            variant="error"
            description={error}
            actions={[{ label: t('Réessayer'), onClick: () => void refetch(), primary: true }]}
          />
        )}

        {/* Members Table */}
        <Card>
          <div style={{ overflowX: 'auto' }}>
            <Table
              aria-label={t('Collaborateurs')}
              helpId="administration.equipe.collaborateurs.tableau"
              search={search.searchProps}
              exportFilename={t('Collaborateurs')}
              exportFetchAll={() =>
                collectAllPages<Member>(async (page, limit) => {
                  const response = await listMembers(tenantId as string, { ...search.filterParams, page, limit });
                  return { items: response.data?.members ?? [], total: response.data?.pagination?.total ?? 0 };
                })
              }
              columns={columns}
              dataSource={members}
              rowKey="id"
              loading={isFetching}
              scroll={{ x: 'max-content' }}
              pagination={search.tablePagination(total)}
              // Sous critère, la Table affiche seule « aucun résultat » + Effacer.
              locale={search.isFiltered ? undefined : { emptyText: t('Aucun collaborateur pour le moment.') }}
            />
          </div>
        </Card>
      </Space>
    </>
  );
};
