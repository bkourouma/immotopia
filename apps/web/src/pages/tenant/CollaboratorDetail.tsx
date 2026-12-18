import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Card, Button, Descriptions, Checkbox, Space, Typography } from 'antd';
import { ArrowLeftOutlined, EditOutlined, KeyOutlined, LogoutOutlined } from '@ant-design/icons';
import {
  getMember,
  updateMember,
  resetMemberPassword,
  revokeMemberSessions,
  Member
} from '../../services/membership-service';
import { useMyMenuAccess } from '../../hooks/useMenuAccess';
import { detailKey, entityKeyPrefix, queryKey, STALE_TIME } from '../../lib/query-keys';
import { listTenantRoles, type TenantRoleSummary } from '../../services/tenant-role-service';
import { roleDisplayName, roleDisplayDescription } from '../../utils/role-display';
import { CustomRoleTag } from '../../components/tenant/CustomRoleTag';
import {
  AccessDenied,
  AccessReadError,
  SkeletonDetail,
  StateBlock,
  useConfirmAction
} from '../../components/primitives';
import { t } from '../../i18n/t';
import { HelpSectionTitle } from '../../help';
import { localizedRecord } from '../../i18n/localized';

import { activeLocale } from '../../i18n/format';
const statusLabels: Record<string, string> = localizedRecord(() => ({
  ACTIVE: t('Actif'),
  PENDING_INVITE: t('Invitation en attente'),
  DISABLED: t('Désactivé'),
  INACTIVE: t('Désactivé')
}));

/** Même repli que la liste : un statut inconnu s'affiche comme « Désactivé ». */
const statusLabel = (status: string): string => statusLabels[status] ?? statusLabels.DISABLED;

export const CollaboratorDetail: React.FC = () => {
  const { message } = App.useApp();
  const confirmAction = useConfirmAction();

  const { tenantId, userId } = useParams<{ tenantId: string; userId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [selectedRoleIds, setSelectedRoleIds] = useState<string[]>([]);
  const [savingRoles, setSavingRoles] = useState(false);

  // Mêmes droits que l'API (USERS_EDIT : rôles, mot de passe, sessions). Avant la réponse, rien n'est proposé ;
  // administrateur d'agence et super-admin : `permissions` vaut null, tout reste proposé.
  const access = useMyMenuAccess(tenantId);
  // Lecture de la fiche : USERS_VIEW. Si la lecture des droits échoue, `permissions` est vide et l'écran affiche l'état d'erreur.
  const canView = access.ready && (access.permissions === null || access.permissions.has('USERS_VIEW'));
  const canEdit = access.ready && (access.permissions === null || access.permissions.has('USERS_EDIT'));

  const memberKey = detailKey('members', tenantId, userId ?? '');
  const fetchMember = () => getMember(tenantId as string, userId as string);
  const memberQuery = useQuery({
    queryKey: memberKey,
    queryFn: fetchMember,
    enabled: Boolean(tenantId && userId) && canView,
    staleTime: STALE_TIME.list
  });
  const rolesQuery = useQuery({
    queryKey: queryKey('tenant-roles', tenantId),
    queryFn: () => listTenantRoles(tenantId as string),
    enabled: Boolean(tenantId) && canView,
    staleTime: STALE_TIME.reference
  });
  const availableRoles: TenantRoleSummary[] = rolesQuery.data ?? [];

  const response = memberQuery.data;
  const member: Member | null = response?.success ? response.data : null;
  const loading = memberQuery.isPending;
  const error = memberQuery.isError
    ? (memberQuery.error as { response?: { data?: { message?: string } } }).response?.data?.message ||
      t('Erreur lors du chargement du collaborateur')
    : response && !response.success
      ? t('Erreur lors du chargement du collaborateur')
      : null;
  const loadMember = () => void memberQuery.refetch();

  // La sélection ne vient du serveur qu'au premier chargement de ce collaborateur (et après un
  // enregistrement réussi, plus bas) : un rechargement en arrière-plan (retour de focus,
  // invalidation) ne doit jamais écraser des cases cochées et pas encore enregistrées.
  const [initializedFor, setInitializedFor] = useState<string | null>(null);
  useEffect(() => {
    if (!member || initializedFor === member.userId) return;
    setInitializedFor(member.userId);
    setSelectedRoleIds(member.roles.map(r => r.id));
  }, [member, initializedFor]);
  // Sélection prête : initialisée depuis les rôles du collaborateur chargé (pas de message pendant le chargement).
  const selectionEmpty = member !== null && initializedFor === member.userId && selectedRoleIds.length === 0;

  const handleSaveRoles = async () => {
    if (!tenantId || !userId || selectedRoleIds.length === 0) return;
    setSavingRoles(true);
    try {
      await updateMember(tenantId, userId, { roleIds: selectedRoleIds });
      message.success(t('Rôles mis à jour avec succès'));
      // Relecture après enregistrement : la sélection reprend alors l'état du serveur.
      try {
        const fresh = await queryClient.fetchQuery({ queryKey: memberKey, queryFn: fetchMember, staleTime: 0 });
        if (fresh.success) setSelectedRoleIds(fresh.data.roles.map(r => r.id));
      } catch {
        // La sélection saisie reste affichée ; l'écran se resynchronisera au prochain chargement.
      }
      // La liste des collaborateurs (colonne et filtre « Rôle ») doit relire les rôles à jour.
      await queryClient.invalidateQueries({ queryKey: entityKeyPrefix('members', tenantId) });
    } catch (err: any) {
      message.error(err.response?.data?.message || t('Erreur lors de la mise à jour'));
    } finally {
      setSavingRoles(false);
    }
  };

  const handleResetPassword = () => {
    if (!tenantId || !userId) return;
    confirmAction({
      title: t('Réinitialiser le mot de passe de {{name}} ?', {
        name: member?.user.fullName || member?.user.email || ''
      }),
      description: t("Un email sera envoyé à l'utilisateur pour qu'il choisisse un nouveau mot de passe."),
      okText: t('Réinitialiser'),
      cancelText: t('Annuler'),
      onConfirm: async () => {
        try {
          await resetMemberPassword(tenantId, userId, { sendEmail: true });
          message.success(t("Mot de passe réinitialisé. Un email a été envoyé à l'utilisateur."));
        } catch (err: any) {
          message.error(err.response?.data?.message || t('Erreur lors de la réinitialisation'));
        }
      }
    });
  };

  const handleRevokeSessions = () => {
    if (!tenantId || !userId) return;
    confirmAction({
      title: t('Révoquer les sessions de {{name}} ?', { name: member?.user.fullName || member?.user.email || '' }),
      description: t('Toutes ses connexions en cours seront fermées : la personne devra se reconnecter.'),
      okText: t('Révoquer'),
      cancelText: t('Annuler'),
      danger: true,
      onConfirm: async () => {
        try {
          await revokeMemberSessions(tenantId, userId);
          message.success(t('Toutes les sessions ont été révoquées'));
        } catch (err: any) {
          message.error(err.response?.data?.message || t('Erreur lors de la révocation'));
        }
      }
    });
  };

  if (!access.ready) return <StateBlock variant="loading" />;
  if (access.failed) return <AccessReadError onRetry={access.retry} />;
  if (!canView) return <AccessDenied reason="role" />;

  if (loading) {
    return (
      <>
        <div style={{ padding: 16 }}>
          <SkeletonDetail aria-label={t('Chargement du collaborateur')} />
        </div>
      </>
    );
  }

  if (error || !member) {
    return (
      <>
        <div style={{ padding: 16 }}>
          <StateBlock
            variant={error ? 'error' : 'empty'}
            title={error ? undefined : t('Collaborateur introuvable')}
            description={error ?? undefined}
            actions={[
              ...(error ? [{ label: t('Réessayer'), onClick: loadMember, primary: true }] : []),
              { label: t('Retour aux collaborateurs'), onClick: () => navigate(`/tenant/${tenantId}/collaborators`) }
            ]}
          />
        </div>
      </>
    );
  }

  return (
    <>
      <Space direction="vertical" size="large" style={{ width: '100%' }}>
        {/* Header */}
        <Space align="center" wrap>
          <Button
            type="text"
            icon={<ArrowLeftOutlined />}
            onClick={() => navigate(`/tenant/${tenantId}/collaborators`)}
            aria-label={t('Retour')}
            style={{ minWidth: 44, minHeight: 44 }}
          />
          <div>
            <Typography.Title level={1} style={{ margin: 0, fontSize: 24 }}>
              {member.user.fullName || member.user.email}
            </Typography.Title>
            <Typography.Text type="secondary">{member.user.email}</Typography.Text>
          </div>
        </Space>

        {/* User Info & Roles */}
        <Card
          title={
            <HelpSectionTitle
              title={t('Informations du collaborateur')}
              helpId="administration.equipe.collaborateur-detail.informations"
            />
          }
        >
          <Descriptions column={{ xs: 1, sm: 2 }} bordered size="small">
            <Descriptions.Item label={t('Email')}>{member.user.email}</Descriptions.Item>
            <Descriptions.Item label={t('Nom complet')}>{member.user.fullName || '—'}</Descriptions.Item>
            <Descriptions.Item label={t('Statut')}>{statusLabel(member.status)}</Descriptions.Item>
            <Descriptions.Item label={t('Dernière connexion')}>
              {member.user.lastLoginAt ? new Date(member.user.lastLoginAt).toLocaleString(activeLocale()) : t('Jamais')}
            </Descriptions.Item>
          </Descriptions>

          <div style={{ marginTop: 24 }}>
            <Typography.Text strong style={{ display: 'block', marginBottom: 12 }}>
              <HelpSectionTitle title={t('Rôles')} helpId="administration.equipe.collaborateur-detail.roles" />
            </Typography.Text>
            {availableRoles.length === 0 ? (
              <Typography.Text type="secondary">{t('Chargement des rôles...')}</Typography.Text>
            ) : (
              <>
                {canEdit && (
                  <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 12 }}>
                    {t("Les changements ne sont appliqués qu'après « Enregistrer les rôles ».")}
                  </Typography.Text>
                )}
                <Checkbox.Group
                  value={selectedRoleIds}
                  disabled={!canEdit}
                  onChange={ids => setSelectedRoleIds(ids as string[])}
                  style={{ width: '100%', display: 'block' }}
                >
                  <Space direction="vertical" style={{ width: '100%' }}>
                    {availableRoles.map(role => {
                      const labelFr = roleDisplayName(role);
                      const descFr = roleDisplayDescription(role);
                      return (
                        <Checkbox key={role.id} value={role.id}>
                          <Space direction="vertical" size={0}>
                            <Typography.Text>
                              {labelFr}
                              {role.isCustom && <CustomRoleTag />}
                            </Typography.Text>
                            {descFr && (
                              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                {descFr}
                              </Typography.Text>
                            )}
                          </Space>
                        </Checkbox>
                      );
                    })}
                  </Space>
                </Checkbox.Group>
                {canEdit && selectionEmpty && (
                  <Typography.Text type="danger" role="alert" style={{ display: 'block', marginTop: 12 }}>
                    {t('Veuillez sélectionner au moins un rôle')}
                  </Typography.Text>
                )}
                {canEdit && (
                  <Button
                    type="primary"
                    icon={<EditOutlined />}
                    onClick={handleSaveRoles}
                    loading={savingRoles}
                    disabled={selectionEmpty}
                    style={{ marginTop: 16 }}
                  >
                    {t('Enregistrer les rôles')}
                  </Button>
                )}
              </>
            )}
          </div>

          {/* Actions : réservées à USERS_EDIT, comme les routes de l'API */}
          {canEdit && (
            <div style={{ marginTop: 32, paddingTop: 24, borderTop: '1px solid #f0f0f0' }}>
              <Typography.Text strong style={{ display: 'block', marginBottom: 12 }}>
                <HelpSectionTitle title={t('Actions')} helpId="administration.equipe.collaborateur-detail.actions" />
              </Typography.Text>
              <Space wrap>
                <Button icon={<KeyOutlined />} onClick={handleResetPassword}>
                  {t('Réinitialiser le mot de passe')}
                </Button>
                <Button icon={<LogoutOutlined />} onClick={handleRevokeSessions} danger>
                  {t('Révoquer les sessions')}
                </Button>
              </Space>
            </div>
          )}
        </Card>
      </Space>
    </>
  );
};
