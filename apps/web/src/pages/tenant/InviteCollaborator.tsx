import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { App, Alert, Button, Card, Checkbox, Form, Input, Space, Typography } from 'antd';
import { ArrowLeftOutlined, SendOutlined } from '@ant-design/icons';
import {
  InviteCollaboratorRequest,
  inviteCollaborator,
  isInvitationEmailNotSent
} from '../../services/invitation-service';
import { listTenantRoles, type TenantRoleSummary } from '../../services/tenant-role-service';
import { roleDisplayName, roleDisplayDescription } from '../../utils/role-display';
import { CustomRoleTag } from '../../components/tenant/CustomRoleTag';
import { AccessDenied, AccessReadError, PageHeader, StateBlock } from '../../components/primitives';
import { useMenuEntryAccess } from '../../hooks/useMenuAccess';
import { t } from '../../i18n/t';
import { HelpSectionTitle, helpAnchor } from '../../help';
import { writeErrorMessage } from '../../utils/error-handler';

const { Text } = Typography;

export const InviteCollaborator: React.FC = () => {
  const { message } = App.useApp();

  const { tenantId } = useParams<{ tenantId: string }>();
  const navigate = useNavigate();
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [roles, setRoles] = useState<TenantRoleSummary[]>([]);
  const [selectedRoles, setSelectedRoles] = useState<string[]>([]);
  const [rolesLoading, setRolesLoading] = useState(false);
  const [rolesError, setRolesError] = useState<string | null>(null);
  const [hasTriedSubmit, setHasTriedSubmit] = useState(false);

  // Mêmes droits que l'API (USERS_CREATE) : sans eux, ni formulaire ni appel, et pas d'éclair du
  // formulaire pendant la lecture des droits.
  const access = useMenuEntryAccess(tenantId, 'agence-invitations');
  const canInvite = access.ready && access.allowed;

  useEffect(() => {
    if (canInvite) void loadRoles();
  }, [canInvite]);

  const loadRoles = async () => {
    setRolesLoading(true);
    setRolesError(null);

    try {
      if (!tenantId) return;
      setRoles(await listTenantRoles(tenantId));
    } catch (err: any) {
      console.error('Error loading roles:', err);
      setRoles([]);
      setRolesError(err.response?.data?.message || t('Impossible de charger les rôles. Veuillez réessayer.'));
    } finally {
      setRolesLoading(false);
    }
  };

  const handleSubmit = async (values: { email: string }) => {
    if (!tenantId) return;

    setHasTriedSubmit(true);

    if (selectedRoles.length === 0) {
      setError(t('Veuillez sélectionner au moins un rôle'));
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const formData: InviteCollaboratorRequest = {
        email: values.email,
        roleIds: selectedRoles
      };

      const response = await inviteCollaborator(tenantId, formData);
      if (response.success) {
        const warning = t(
          "Invitation créée, mais l'e-mail n'a pas pu être envoyé. Utilisez « Renvoyer » pour réessayer."
        );
        if (isInvitationEmailNotSent(response, warning)) {
          // Invitation créée mais e-mail non parti : ne pas annoncer un succès.
          message.warning(response.message || warning);
        } else {
          message.success(t('Invitation envoyée avec succès'));
        }
        navigate(`/tenant/${tenantId}/invitations`);
      } else {
        setError(response.message || t("Erreur lors de l'invitation"));
      }
    } catch (err: any) {
      const apiMessage = writeErrorMessage(
        err,
        t("Erreur lors de l'invitation"),
        t("Vous n'avez pas les droits nécessaires pour inviter un collaborateur.")
      );
      setError(
        apiMessage.includes('plus actif')
          ? t('{{apiMessage}} Veuillez activer le tenant (paramètres ou administration) puis réessayer.', {
              apiMessage: apiMessage
            })
          : apiMessage
      );
      message.error(apiMessage);
    } finally {
      setLoading(false);
    }
  };

  const handleRoleChange = (roleId: string, checked: boolean) => {
    setSelectedRoles(prevSelectedRoles =>
      checked ? [...prevSelectedRoles, roleId] : prevSelectedRoles.filter(id => id !== roleId)
    );
    setError(null);
  };

  const handleRoleCardClick = (roleId: string) => {
    setSelectedRoles(prevSelectedRoles => {
      const isAlreadySelected = prevSelectedRoles.includes(roleId);
      if (isAlreadySelected) {
        return prevSelectedRoles.filter(id => id !== roleId);
      }
      return [...prevSelectedRoles, roleId];
    });
    setError(null);
  };

  if (!access.ready) return <StateBlock variant="loading" />;
  if (access.failed) return <AccessReadError onRetry={access.retry} />;
  if (!access.allowed) return <AccessDenied reason="role" />;

  return (
    <>
      <Space orientation="vertical" size="large" style={{ width: '100%' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '16px' }}>
          <Button
            type="text"
            icon={<ArrowLeftOutlined />}
            onClick={() => navigate(`/tenant/${tenantId}/collaborators`)}
            aria-label={t('Retour aux collaborateurs')}
            style={{ minWidth: 44, minHeight: 44 }}
          />
          <div style={{ flex: 1, minWidth: 0 }}>
            <PageHeader
              title={t('Inviter un collaborateur')}
              subtitle={t('Envoyer une invitation à un nouvel utilisateur')}
            />
          </div>
        </div>

        <Card>
          <Form
            form={form}
            layout="vertical"
            onFinish={handleSubmit}
            initialValues={{
              email: ''
            }}
          >
            {error && (
              <Alert
                message={t('Erreur')}
                description={error}
                type="error"
                showIcon
                closable
                onClose={() => setError(null)}
                style={{ marginBottom: 24 }}
              />
            )}

            <Form.Item
              label={t('Email')}
              name="email"
              rules={[
                { required: true, message: t("L'email est requis") },
                { type: 'email', message: t('Email invalide') }
              ]}
            >
              <Input type="email" placeholder="email@example.com" size="large" {...helpAnchor('inviter-email')} />
            </Form.Item>

            <Form.Item
              label={<HelpSectionTitle title={t('Rôles')} helpId="administration.equipe.inviter.roles" />}
              required
              validateStatus={
                hasTriedSubmit && !rolesLoading && roles.length > 0 && selectedRoles.length === 0 ? 'error' : ''
              }
              help={
                hasTriedSubmit && !rolesLoading && roles.length > 0 && selectedRoles.length === 0
                  ? t('Veuillez sélectionner au moins un rôle')
                  : t('Le rôle détermine ce que la personne pourra faire dans l’agence.')
              }
            >
              {rolesLoading ? (
                <Text type="secondary">{t('Chargement des rôles...')}</Text>
              ) : rolesError ? (
                <Space orientation="vertical">
                  <Text type="danger">{rolesError}</Text>
                  <Button onClick={loadRoles}>{t('Réessayer')}</Button>
                </Space>
              ) : roles.length === 0 ? (
                <Space orientation="vertical">
                  <Text type="secondary">{t('Aucun rôle disponible pour cette agence.')}</Text>
                  <Button onClick={loadRoles}>{t('Recharger')}</Button>
                </Space>
              ) : (
                <Space orientation="vertical" style={{ width: '100%' }} size="middle" {...helpAnchor('inviter-roles')}>
                  {roles.map(role => {
                    const labelFr = roleDisplayName(role);
                    const descFr = roleDisplayDescription(role);

                    return (
                      <Card
                        key={role.id}
                        size="small"
                        hoverable
                        onClick={() => handleRoleCardClick(role.id)}
                        style={{
                          border: selectedRoles.includes(role.id) ? '1px solid #1890ff' : '1px solid #d9d9d9',
                          backgroundColor: selectedRoles.includes(role.id) ? '#e6f7ff' : '#fff',
                          cursor: 'pointer'
                        }}
                      >
                        <Checkbox
                          checked={selectedRoles.includes(role.id)}
                          onChange={e => handleRoleChange(role.id, e.target.checked)}
                          onClick={e => e.stopPropagation()}
                        >
                          <div style={{ marginInlineStart: 8 }}>
                            <div style={{ fontWeight: 500 }}>
                              {labelFr}
                              {role.isCustom && <CustomRoleTag />}
                            </div>
                            {descFr && (
                              <Text type="secondary" style={{ fontSize: '12px' }}>
                                {descFr}
                              </Text>
                            )}
                          </div>
                        </Checkbox>
                      </Card>
                    );
                  })}
                </Space>
              )}
            </Form.Item>

            <Form.Item>
              <Space>
                <Button onClick={() => navigate(`/tenant/${tenantId}/collaborators`)}>{t('Annuler')}</Button>
                <Button
                  type="primary"
                  htmlType="submit"
                  {...helpAnchor('inviter-envoyer')}
                  icon={<SendOutlined />}
                  loading={loading}
                  disabled={selectedRoles.length === 0 || rolesLoading || roles.length === 0}
                >
                  {loading ? t('Envoi...') : t("Envoyer l'invitation")}
                </Button>
              </Space>
            </Form.Item>
          </Form>
        </Card>
      </Space>
    </>
  );
};
