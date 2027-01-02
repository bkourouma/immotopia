import React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { App, Button, Card, Space, Typography } from 'antd';
import { CopyOutlined, DeleteOutlined, EditOutlined, EyeOutlined, PlusOutlined } from '@ant-design/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnsType } from 'antd/es/table';
import {
  AccessDenied,
  AccessReadError,
  ConfirmAction,
  PageHeader,
  StateBlock,
  Table
} from '../../components/primitives';
import { CustomRoleTag } from '../../components/tenant/CustomRoleTag';
import { CustomRolesLockedNotice } from '../../components/tenant/CustomRolesLockedNotice';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { useMenuEntryAccess } from '../../hooks/useMenuAccess';
import { entityKeyPrefix, queryKey, STALE_TIME } from '../../lib/query-keys';
import {
  deleteTenantRole,
  getTenantRoleCapabilities,
  listTenantRoles,
  type TenantRoleSummary
} from '../../services/tenant-role-service';
import { roleDisplayDescription, roleDisplayName } from '../../utils/role-display';
import { t } from '../../i18n/t';

const { Text } = Typography;

type ApiError = { response?: { data?: { message?: string } } };

/** Description tronquée à deux lignes (mobile) : le tableau ne s'élargit plus à la longueur du texte. */
const CLAMP_STYLE: React.CSSProperties = {
  display: '-webkit-box',
  WebkitBoxOrient: 'vertical',
  WebkitLineClamp: 2,
  overflow: 'hidden',
  overflowWrap: 'anywhere'
};

const ACTION_BUTTON_STYLE: React.CSSProperties = { minWidth: 44, minHeight: 44 };

/**
 * Profils d'utilisateurs de l'agence : profils standards de la plateforme
 * (lecture seule) puis profils créés par l'agence (créer, modifier, dupliquer,
 * supprimer). Réservé à `TENANT_ROLES_MANAGE`.
 */
export const TenantRolesList: React.FC = () => {
  const { message } = App.useApp();
  const { tenantId } = useParams<{ tenantId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { isMobile } = useBreakpoint();

  // Mêmes droits que l'API : sans eux, aucun appel et un état « Accès non autorisé ».
  const access = useMenuEntryAccess(tenantId, 'agence-roles');
  const canManage = access.ready && access.allowed;

  const {
    data,
    isLoading,
    error: queryError,
    refetch
  } = useQuery({
    queryKey: queryKey('tenant-roles', tenantId),
    queryFn: () => listTenantRoles(tenantId as string),
    enabled: Boolean(tenantId) && canManage,
    staleTime: STALE_TIME.list
  });

  // Capacités de pack : en attente ou en échec, aucun verrou n'est inventé (l'API reste juge).
  const { data: capabilities } = useQuery({
    queryKey: queryKey('tenant-roles-capabilities', tenantId),
    queryFn: () => getTenantRoleCapabilities(tenantId as string),
    enabled: Boolean(tenantId) && canManage,
    staleTime: STALE_TIME.list,
    retry: false
  });
  const locked = capabilities?.customRolesAvailable === false;
  const atLimit =
    capabilities?.customRolesAvailable === true && capabilities.customRoleCount >= capabilities.maxCustomRoles;
  const lockedReason = t('Votre abonnement ne comprend pas les profils personnalisés.');
  const limitReason = t('Nombre maximal de profils atteint.');

  if (access.ready && access.failed) return <AccessReadError onRetry={access.retry} />;
  if (access.ready && !access.allowed) {
    return <AccessDenied reason="role" />;
  }

  const roles = data ?? [];
  const standardRoles = roles.filter(role => !role.isCustom);
  const customRoles = roles.filter(role => role.isCustom);
  const loading = !access.ready || isLoading;
  const error = queryError
    ? (queryError as ApiError).response?.data?.message || t('Erreur lors du chargement des profils')
    : null;

  const goToNew = () => navigate(`/tenant/${tenantId}/roles/new`);

  const handleDelete = async (role: TenantRoleSummary) => {
    if (!tenantId) return;
    try {
      await deleteTenantRole(tenantId, role.id);
      message.success(t('Profil supprimé'));
      await queryClient.invalidateQueries({ queryKey: entityKeyPrefix('tenant-roles', tenantId) });
      await queryClient.invalidateQueries({ queryKey: queryKey('tenant-roles-capabilities', tenantId) });
    } catch (err) {
      message.error((err as ApiError).response?.data?.message || t('Erreur lors de la suppression du profil'));
    }
  };

  const baseColumns: ColumnsType<TenantRoleSummary> = [
    {
      title: t("Profil d'accès"),
      key: 'name',
      render: (_, role) => {
        const description = roleDisplayDescription(role);
        return (
          <div>
            <div>
              <Text strong>{roleDisplayName(role)}</Text>
              {role.isCustom && <CustomRoleTag />}
            </div>
            {description && (
              <Text type="secondary" style={{ fontSize: 12, ...(isMobile ? CLAMP_STYLE : null) }}>
                {description}
              </Text>
            )}
            {isMobile && (
              <Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
                {t('Collaborateurs')} : {role.memberCount} · {t('Droits')} : {role.permissionCount}
              </Text>
            )}
          </div>
        );
      }
    },
    {
      title: t('Collaborateurs'),
      dataIndex: 'memberCount',
      key: 'memberCount',
      align: 'end',
      width: 140
    },
    {
      title: t('Droits'),
      dataIndex: 'permissionCount',
      key: 'permissionCount',
      align: 'end',
      width: 100
    }
  ];

  // Mobile : les compteurs passent sous le nom, l'action devient une icône (nom accessible conservé).
  const mainColumns = isMobile ? baseColumns.slice(0, 1) : baseColumns;

  const standardColumns: ColumnsType<TenantRoleSummary> = [
    ...mainColumns,
    {
      title: t('Actions'),
      key: 'actions',
      align: 'end',
      width: isMobile ? 60 : 180,
      render: (_, role) => (
        <Button
          type="text"
          icon={<EyeOutlined />}
          onClick={() => navigate(`/tenant/${tenantId}/roles/${role.id}`)}
          aria-label={t('Voir les droits du profil {{name}}', { name: roleDisplayName(role) })}
          title={t('Voir les droits')}
          style={isMobile ? ACTION_BUTTON_STYLE : undefined}
        >
          {isMobile ? null : t('Voir les droits')}
        </Button>
      )
    }
  ];

  const customColumns: ColumnsType<TenantRoleSummary> = [
    ...mainColumns,
    {
      title: t('Actions'),
      key: 'actions',
      align: 'end',
      // Mobile (cellules « small », 2 x 8 px) : 3 boutons de 44 px = 132 px + 16 px = 148 px, 152 px avec jeu.
      width: isMobile ? 152 : 160,
      render: (_, role) => {
        const name = roleDisplayName(role);
        return (
          <Space size={0}>
            <Button
              type="text"
              icon={<EditOutlined />}
              onClick={() => navigate(`/tenant/${tenantId}/roles/${role.id}`)}
              disabled={locked}
              title={locked ? lockedReason : t('Modifier')}
              aria-label={t('Modifier le profil {{name}}', { name })}
              style={ACTION_BUTTON_STYLE}
            />
            <Button
              type="text"
              icon={<CopyOutlined />}
              onClick={() => navigate(`/tenant/${tenantId}/roles/new?from=${encodeURIComponent(role.id)}`)}
              disabled={locked || atLimit}
              title={locked ? lockedReason : atLimit ? limitReason : t('Dupliquer')}
              aria-label={t('Dupliquer le profil {{name}}', { name })}
              style={ACTION_BUTTON_STYLE}
            />
            <ConfirmAction
              title={t('Supprimer le profil {{name}} ?', { name })}
              description={t('Le profil ne pourra être supprimé que si aucun collaborateur ni invitation ne le porte.')}
              okText={t('Oui, supprimer')}
              cancelText={t('Non')}
              danger
              onConfirm={() => handleDelete(role)}
            >
              <Button
                type="text"
                danger
                icon={<DeleteOutlined />}
                title={t('Supprimer')}
                aria-label={t('Supprimer le profil {{name}}', { name })}
                style={ACTION_BUTTON_STYLE}
              />
            </ConfirmAction>
          </Space>
        );
      }
    }
  ];

  return (
    <Space direction="vertical" size="large" style={{ width: '100%' }}>
      <PageHeader
        title={t("Profils d'utilisateurs")}
        subtitle={t('Définissez ce que chaque collaborateur peut voir et faire dans votre agence.')}
        primaryAction={
          locked
            ? undefined
            : {
                label: t('Créer un profil'),
                icon: <PlusOutlined />,
                onClick: goToNew,
                disabled: atLimit,
                disabledReason: atLimit ? limitReason : undefined
              }
        }
      />

      {atLimit && <Text type="secondary">{limitReason}</Text>}

      {error && (
        <StateBlock
          variant="error"
          description={error}
          actions={[{ label: t('Réessayer'), onClick: () => void refetch(), primary: true }]}
        />
      )}

      {!error && (
        <>
          <Card title={t('Profils standards')}>
            <Text type="secondary" style={{ display: 'block', marginBottom: 12 }}>
              {t('Fournis par ImmoTopia, identiques pour toutes les agences. Ils ne peuvent pas être modifiés.')}
            </Text>
            <div>
              <Table
                aria-label={t('Profils standards')}
                columns={standardColumns}
                dataSource={standardRoles}
                rowKey="id"
                loading={loading}
                pagination={false}
                tableLayout={isMobile ? 'fixed' : undefined}
                size={isMobile ? 'small' : undefined}
              />
            </div>
          </Card>

          <Card title={t('Profils personnalisés')}>
            {locked && (
              <div style={{ marginBottom: 12 }}>
                <CustomRolesLockedNotice tenantId={tenantId as string} packs={capabilities?.includedInPacks ?? []} />
              </div>
            )}
            {!loading && customRoles.length === 0 ? (
              <StateBlock
                variant="empty"
                title={t('Aucun profil personnalisé pour le moment.')}
                description={
                  locked
                    ? undefined
                    : t('Créez un profil pour donner à un collaborateur exactement les droits dont il a besoin.')
                }
                actions={locked || atLimit ? [] : [{ label: t('Créer un profil'), onClick: goToNew, primary: true }]}
              />
            ) : (
              <div>
                <Table
                  aria-label={t('Profils personnalisés')}
                  columns={customColumns}
                  dataSource={customRoles}
                  rowKey="id"
                  loading={loading}
                  pagination={false}
                  tableLayout={isMobile ? 'fixed' : undefined}
                  size={isMobile ? 'small' : undefined}
                />
              </div>
            )}
          </Card>
        </>
      )}
    </Space>
  );
};
