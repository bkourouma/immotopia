import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { App, Card, Button, Descriptions, Checkbox, Space, Typography } from 'antd';
import { ArrowLeftOutlined, EditOutlined, KeyOutlined, LogoutOutlined } from '@ant-design/icons';
import {
  getMember,
  updateMember,
  resetMemberPassword,
  revokeMemberSessions,
  Member
} from '../../services/membership-service';
import { listTenantRoles, type TenantRoleSummary } from '../../services/tenant-role-service';
import { roleDisplayName, roleDisplayDescription } from '../../utils/role-display';
import { CustomRoleTag } from '../../components/tenant/CustomRoleTag';
import { SkeletonDetail, StateBlock, useConfirmAction } from '../../components/primitives';
import { t } from '../../i18n/t';
import { HelpSectionTitle } from '../../help';
import { localizedRecord } from '../../i18n/localized';

import { activeLocale } from '../../i18n/format';
const statusLabels: Record<string, string> = localizedRecord(() => ({
  ACTIVE: 'Actif',
  PENDING_INVITE: t('Invitation en attente'),
  INACTIVE: t('Désactivé')
}));

export const CollaboratorDetail: React.FC = () => {
  const { message } = App.useApp();
  const confirmAction = useConfirmAction();

  const { tenantId, userId } = useParams<{ tenantId: string; userId: string }>();
  const navigate = useNavigate();
  const [member, setMember] = useState<Member | null>(null);
  const [availableRoles, setAvailableRoles] = useState<TenantRoleSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedRoleIds, setSelectedRoleIds] = useState<string[]>([]);
  const [savingRoles, setSavingRoles] = useState(false);

  useEffect(() => {
    if (tenantId && userId) {
      loadMember();
      loadAvailableRoles();
    }
  }, [tenantId, userId]);

  const loadMember = async () => {
    if (!tenantId || !userId) return;
    setLoading(true);
    setError(null);
    try {
      const response = await getMember(tenantId, userId);
      if (response.success) {
        setMember(response.data);
        setSelectedRoleIds(response.data.roles.map(r => r.id));
      } else {
        setError(t('Erreur lors du chargement du collaborateur'));
      }
    } catch (err: any) {
      setError(err.response?.data?.message || t('Erreur lors du chargement du collaborateur'));
    } finally {
      setLoading(false);
    }
  };

  const loadAvailableRoles = async () => {
    try {
      if (!tenantId) return;
      setAvailableRoles(await listTenantRoles(tenantId));
    } catch (err) {
      console.error('Error loading roles:', err);
    }
  };

  const handleSaveRoles = async () => {
    if (!tenantId || !userId) return;
    setSavingRoles(true);
    try {
      await updateMember(tenantId, userId, { roleIds: selectedRoleIds });
      await loadMember();
      message.success(t('Rôles mis à jour avec succès'));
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
            <Descriptions.Item label={t('Statut')}>{statusLabels[member.status] ?? member.status}</Descriptions.Item>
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
                <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 12 }}>
                  {t("Les changements ne sont appliqués qu'après « Enregistrer les rôles ».")}
                </Typography.Text>
                <Checkbox.Group
                  value={selectedRoleIds}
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
                <Button
                  type="primary"
                  icon={<EditOutlined />}
                  onClick={handleSaveRoles}
                  loading={savingRoles}
                  style={{ marginTop: 16 }}
                >
                  {t('Enregistrer les rôles')}
                </Button>
              </>
            )}
          </div>

          {/* Actions */}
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
        </Card>
      </Space>
    </>
  );
};
