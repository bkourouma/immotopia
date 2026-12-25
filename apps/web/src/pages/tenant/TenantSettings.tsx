import React, { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { App, Form, Input, Card, Button, Space, Alert, Typography, Row, Col, Upload } from 'antd';
import {
  SaveOutlined,
  SettingOutlined,
  CheckCircleOutlined,
  ExclamationCircleOutlined,
  UploadOutlined,
  DeleteOutlined
} from '@ant-design/icons';
import { getTenant, Tenant, UpdateTenantRequest } from '../../services/tenant-service';
import { updateTenantBrandingSelf, uploadTenantLogo, TenantWithBranding } from '../../services/tenant-branding-service';
import { onAntFormValidationFailed } from '../../lib/antFormFailure';
import { BrandingImageField } from '../../components/documents/BrandingImageField';
import {
  AgencyImageKind,
  fetchAgencyImageBlob,
  getAgencyDocumentIdentity,
  removeAgencyImage,
  uploadAgencyImage
} from '../../services/document-branding-service';
import { OwnerPortalSettingsCard } from '../../components/settings/OwnerPortalSettingsCard';
import { PageHeader, SkeletonDetail, StateBlock } from '../../components/primitives';
import { t } from '../../i18n/t';
import { HelpSectionTitle } from '../../help';
import { writeErrorMessage } from '../../utils/error-handler';
import { fileUrl } from '../../config/api';
import { useMyMenuAccess } from '../../hooks/useMenuAccess';

const { Text } = Typography;

const HEX_COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;

export const TenantSettings: React.FC = () => {
  const { message } = App.useApp();

  const { tenantId } = useParams<{ tenantId: string }>();
  const { permissions, ready: permissionsReady } = useMyMenuAccess(tenantId);
  // Même règle qu'AgencyFinanceSettings (sans liste de droits, la session décide ; l'API reste juge), mais
  // l'édition reste fermée tant que les droits ne sont pas connus : pas de carte ni d'appel 403 au chargement.
  const canEdit = permissionsReady && (permissions === null || permissions.has('TENANT_SETTINGS_EDIT'));
  const [form] = Form.useForm();
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [removingLogo, setRemovingLogo] = useState(false);
  const [hasSignature, setHasSignature] = useState(false);
  const [hasStamp, setHasStamp] = useState(false);
  const [identityVersion, setIdentityVersion] = useState(0);
  const brandingColorValue = Form.useWatch('brandingPrimaryColor', form);

  useEffect(() => {
    if (tenantId) {
      loadTenant();
    }
  }, [tenantId]);

  // La route document-identity répond 403 sans TENANT_SETTINGS_EDIT : on ne l'appelle
  // qu'une fois les droits connus et seulement pour qui peut modifier.
  useEffect(() => {
    if (tenantId && permissionsReady && canEdit) {
      void loadDocumentIdentity();
    }
  }, [tenantId, permissionsReady, canEdit]);

  // Signature et cachet pour les documents (lot S1, besoin 7) : chargés à
  // part du reste des réglages, sur une route dédiée (`document-identity`).
  const loadDocumentIdentity = async () => {
    if (!tenantId) return;
    try {
      const identity = await getAgencyDocumentIdentity(tenantId);
      setHasSignature(identity.hasSignature);
      setHasStamp(identity.hasStamp);
    } catch {
      setHasSignature(false);
      setHasStamp(false);
    }
  };

  const handleIdentityImageUpload = async (kind: AgencyImageKind, file: File) => {
    if (!tenantId) return;
    const updated = await uploadAgencyImage(tenantId, kind, file);
    setHasSignature(updated.hasSignature);
    setHasStamp(updated.hasStamp);
    setIdentityVersion(version => version + 1);
  };

  const handleIdentityImageRemove = async (kind: AgencyImageKind) => {
    if (!tenantId) return;
    const updated = await removeAgencyImage(tenantId, kind);
    setHasSignature(updated.hasSignature);
    setHasStamp(updated.hasStamp);
    setIdentityVersion(version => version + 1);
  };

  const loadTenant = async () => {
    if (!tenantId) return;
    setLoading(true);
    setError(null);
    try {
      const response = await getTenant(tenantId);
      if (response.success && response.data) {
        const tenantData = response.data;
        setTenant(tenantData);
        setLogoUrl((tenantData as TenantWithBranding).logoUrl ?? null);
        form.setFieldsValue({
          name: tenantData.name || '',
          legalName: tenantData.legalName || '',
          contactEmail: tenantData.contactEmail || '',
          contactPhone: tenantData.contactPhone || '',
          address: tenantData.address || '',
          city: tenantData.city || '',
          timeZone: tenantData.timeZone ?? 'UTC',
          country: tenantData.country || '',
          website: tenantData.website || '',
          brandingPrimaryColor: tenantData.brandingPrimaryColor || ''
        });
      } else {
        setError(t('Erreur lors du chargement des informations'));
      }
    } catch (err: any) {
      setError(err.response?.data?.message || t('Erreur lors du chargement des informations'));
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (values: any) => {
    if (!tenantId) return;

    setSuccess(false);
    setError(null);
    setSaving(true);

    try {
      const updateData: Omit<UpdateTenantRequest, 'status' | 'subdomain' | 'customDomain'> = {
        name: values.name,
        legalName: values.legalName || undefined,
        contactEmail: values.contactEmail || undefined,
        contactPhone: values.contactPhone || undefined,
        address: values.address || undefined,
        city: values.city || undefined,
        timeZone: values.timeZone?.trim() || undefined,
        country: values.country || undefined,
        website: values.website || undefined,
        brandingPrimaryColor: values.brandingPrimaryColor || undefined
      };

      const response = await updateTenantBrandingSelf(tenantId, updateData);
      if (response.success) {
        setSuccess(true);
        setTenant(response.data);
        message.success(t('Informations mises à jour avec succès !'));
        // Clear success message after 3 seconds
        setTimeout(() => setSuccess(false), 3000);
      } else {
        setError(t('Erreur lors de la sauvegarde'));
      }
    } catch (err: any) {
      const text = writeErrorMessage(
        err,
        t('Erreur lors de la sauvegarde'),
        t("Vous n'avez pas les droits nécessaires pour modifier les paramètres de l'agence.")
      );
      setError(text);
      message.error(text);
    } finally {
      setSaving(false);
    }
  };

  const handleLogoSelect = async (file: File) => {
    const allowed = ['image/png', 'image/jpeg', 'image/webp'];
    if (!allowed.includes(file.type)) {
      message.error(t('Format non supporté (PNG, JPEG ou WebP)'));
      return Upload.LIST_IGNORE;
    }
    if (file.size > 2 * 1024 * 1024) {
      message.error(t('Le logo ne doit pas dépasser 2 Mo'));
      return Upload.LIST_IGNORE;
    }
    if (!tenantId) return Upload.LIST_IGNORE;
    setUploadingLogo(true);
    try {
      const response = await uploadTenantLogo(tenantId, file);
      setLogoUrl(response.data.logoUrl);
      message.success(t('Logo mis à jour'));
    } catch (err: any) {
      message.error(err.response?.data?.message || t('Erreur lors du téléversement du logo'));
    } finally {
      setUploadingLogo(false);
    }
    return Upload.LIST_IGNORE;
  };

  const handleRemoveLogo = async () => {
    if (!tenantId) return;
    setRemovingLogo(true);
    try {
      await updateTenantBrandingSelf(tenantId, { logoUrl: null });
      setLogoUrl(null);
      message.success(t('Logo retiré'));
    } catch (err: any) {
      message.error(err.response?.data?.message || t('Erreur lors du retrait du logo'));
    } finally {
      setRemovingLogo(false);
    }
  };

  if (loading) {
    return (
      <>
        <div style={{ padding: 16 }}>
          <SkeletonDetail aria-label={t("Chargement des paramètres de l'agence")} />
        </div>
      </>
    );
  }

  if (error && !tenant) {
    return (
      <>
        <div style={{ padding: '48px 0' }}>
          <StateBlock
            variant="error"
            description={error}
            actions={[{ label: t('Réessayer'), onClick: loadTenant, primary: true }]}
          />
        </div>
      </>
    );
  }

  return (
    <>
      <Space direction="vertical" size="large" style={{ width: '100%' }}>
        {/* Header */}
        <PageHeader
          title={t("Paramètres de l'Agence")}
          subtitle={t(
            'Gérez les informations de votre agence. Ces informations seront utilisées dans les documents générés.'
          )}
        />

        {/* Portail propriétaire (lot P5) : masquage de la vue patrimoine. */}
        {tenantId && canEdit && <OwnerPortalSettingsCard tenantId={tenantId} />}

        {permissionsReady && !canEdit && (
          <Alert
            type="info"
            showIcon
            message={t('Lecture seule : vous n’avez pas le droit de modifier ces paramètres.')}
          />
        )}

        {/* Success Message */}
        {success && (
          <Alert
            message={t('Succès')}
            description={t('Informations mises à jour avec succès !')}
            type="success"
            showIcon
            icon={<CheckCircleOutlined />}
            closable
            onClose={() => setSuccess(false)}
          />
        )}

        {/* Error Message */}
        {error && (
          <Alert
            message={t('Erreur')}
            description={error}
            type="error"
            showIcon
            icon={<ExclamationCircleOutlined />}
            closable
            onClose={() => setError(null)}
          />
        )}

        {/* Settings Form */}
        <Form
          form={form}
          layout="vertical"
          disabled={!canEdit}
          onFinish={handleSubmit}
          onFinishFailed={onAntFormValidationFailed(form)}
          initialValues={{
            name: '',
            legalName: '',
            contactEmail: '',
            contactPhone: '',
            address: '',
            city: '',
            timeZone: 'UTC',
            country: '',
            website: '',
            brandingPrimaryColor: ''
          }}
        >
          {/* Logo et couleur de marque */}
          <Card
            title={
              <HelpSectionTitle title={t('Logo et couleur de marque')} helpId="administration.agence.parametres.logo" />
            }
            style={{ marginBottom: 16 }}
          >
            <Row gutter={16}>
              <Col xs={24} md={12}>
                <Form.Item label={t('Logo')}>
                  <Space align="start" wrap>
                    {logoUrl ? (
                      <img
                        src={fileUrl(logoUrl) || undefined}
                        alt={t("Logo de l'agence")}
                        style={{
                          width: 80,
                          height: 80,
                          objectFit: 'contain',
                          border: '1px solid var(--border-default)',
                          borderRadius: 'var(--radius-sm)'
                        }}
                      />
                    ) : (
                      <div
                        style={{
                          width: 80,
                          height: 80,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          border: '1px dashed var(--border-default)',
                          borderRadius: 'var(--radius-sm)',
                          color: 'var(--text-tertiary)',
                          fontSize: 'var(--font-size-sm)',
                          textAlign: 'center'
                        }}
                      >
                        {t('Aucun logo')}
                      </div>
                    )}
                    <Space direction="vertical">
                      <Upload
                        accept="image/png,image/jpeg,image/webp"
                        showUploadList={false}
                        beforeUpload={handleLogoSelect}
                        disabled={!canEdit}
                      >
                        <Button icon={<UploadOutlined />} loading={uploadingLogo} disabled={!canEdit}>
                          {t('Téléverser un logo')}
                        </Button>
                      </Upload>
                      {logoUrl && canEdit && (
                        <Button danger icon={<DeleteOutlined />} loading={removingLogo} onClick={handleRemoveLogo}>
                          {t('Retirer')}
                        </Button>
                      )}
                      <Text type="secondary" style={{ fontSize: 'var(--font-size-caption)' }}>
                        {t('PNG, JPEG ou WebP, 2 Mo maximum')}
                      </Text>
                    </Space>
                  </Space>
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item
                  label={t('Couleur de marque')}
                  name="brandingPrimaryColor"
                  rules={[{ pattern: HEX_COLOR_PATTERN, message: t('Couleur invalide (#RRGGBB)') }]}
                >
                  <Input
                    placeholder="#1677FF"
                    prefix={
                      <span
                        aria-hidden="true"
                        style={{
                          display: 'inline-block',
                          width: 14,
                          height: 14,
                          borderRadius: 'var(--radius-sm)',
                          border: '1px solid var(--border-default)',
                          backgroundColor: HEX_COLOR_PATTERN.test(brandingColorValue || '')
                            ? brandingColorValue
                            : 'transparent'
                        }}
                      />
                    }
                  />
                </Form.Item>
              </Col>
            </Row>
          </Card>

          {/* Signature et cachet pour les documents (lot S1, besoin 7) : images
              privées (jamais un <img src> direct), utilisées comme identité par
              défaut quand une copropriété n'a pas de mandant. */}
          {canEdit && (
            <Card
              title={
                <HelpSectionTitle
                  title={t('Signature et cachet pour les documents')}
                  helpId="administration.agence.parametres.signature-cachet"
                />
              }
              style={{ marginBottom: 16 }}
            >
              <Space direction="vertical" size="large" style={{ width: '100%' }}>
                <BrandingImageField
                  label={t('Signature')}
                  hasImage={hasSignature}
                  imageVersion={identityVersion}
                  fetchImage={() => fetchAgencyImageBlob(tenantId!, 'signature')}
                  onUpload={file => handleIdentityImageUpload('signature', file)}
                  onRemove={() => handleIdentityImageRemove('signature')}
                />
                <BrandingImageField
                  label={t('Cachet')}
                  hasImage={hasStamp}
                  imageVersion={identityVersion}
                  fetchImage={() => fetchAgencyImageBlob(tenantId!, 'stamp')}
                  onUpload={file => handleIdentityImageUpload('stamp', file)}
                  onRemove={() => handleIdentityImageRemove('stamp')}
                />
              </Space>
            </Card>
          )}

          {/* Informations Générales */}
          <Card
            title={
              <HelpSectionTitle
                title={t('Informations Générales')}
                helpId="administration.agence.parametres.informations"
              />
            }
            style={{ marginBottom: 16 }}
          >
            <Row gutter={16}>
              <Col xs={24} md={12}>
                <Form.Item
                  label={t("Nom de l'agence")}
                  name="name"
                  rules={[{ required: true, message: t('Le nom est requis') }]}
                >
                  <Input placeholder={t("Nom de l'agence")} />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item label={t('Dénomination légale')} name="legalName">
                  <Input placeholder={t('Dénomination légale (optionnel)')} />
                </Form.Item>
              </Col>
            </Row>
          </Card>

          {/* Informations de Contact */}
          <Card
            title={
              <HelpSectionTitle
                title={t('Informations de Contact')}
                helpId="administration.agence.parametres.contact"
              />
            }
            style={{ marginBottom: 16 }}
          >
            <Row gutter={16}>
              <Col xs={24} md={12}>
                <Form.Item
                  label={t('Email de contact')}
                  name="contactEmail"
                  rules={[{ type: 'email', message: t('Email invalide') }]}
                >
                  <Input type="email" placeholder="contact@agence.com" />
                </Form.Item>
                <Text
                  type="secondary"
                  style={{ fontSize: '12px', marginTop: '-12px', display: 'block', marginBottom: '16px' }}
                >
                  {t('Utilisé dans les documents générés')}
                </Text>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item label={t('Téléphone de contact')} name="contactPhone">
                  <Input type="tel" placeholder={t('+225 XX XX XX XX XX')} />
                </Form.Item>
                <Text
                  type="secondary"
                  style={{ fontSize: '12px', marginTop: '-12px', display: 'block', marginBottom: '16px' }}
                >
                  {t('Utilisé dans les documents générés')}
                </Text>
              </Col>
            </Row>
          </Card>

          {/* Adresse */}
          <Card
            title={<HelpSectionTitle title={t('Adresse')} helpId="administration.agence.parametres.adresse" />}
            style={{ marginBottom: 16 }}
          >
            <Row gutter={16}>
              <Col xs={24}>
                <Form.Item label={t('Adresse complète')} name="address">
                  <Input placeholder={t("Adresse complète de l'agence")} />
                </Form.Item>
                <Text
                  type="secondary"
                  style={{ fontSize: '12px', marginTop: '-12px', display: 'block', marginBottom: '16px' }}
                >
                  {t('Utilisé dans les documents générés')}
                </Text>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item label={t('Ville')} name="city">
                  <Input placeholder={t('Ville')} />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item label={t('Pays')} name="country">
                  <Input placeholder={t('Pays')} />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item label={t('Fuseau horaire')} name="timeZone">
                  <Input placeholder="Africa/Abidjan" maxLength={100} />
                </Form.Item>
              </Col>
            </Row>
          </Card>

          {/* Informations Supplémentaires */}
          <Card title={t('Informations Supplémentaires')} style={{ marginBottom: 16 }}>
            <Form.Item
              label={t('Site web')}
              name="website"
              rules={[
                {
                  pattern: /^https?:\/\/.+/,
                  message: t('URL invalide (doit commencer par http:// ou https://)')
                }
              ]}
            >
              <Input type="url" placeholder="https://www.agence.com" />
            </Form.Item>
          </Card>

          {/* Actions */}
          <div
            style={{
              position: 'sticky',
              bottom: 0,
              zIndex: 10,
              padding: '12px 16px',
              background: 'var(--color-bg-container, #fff)',
              borderTop: '1px solid var(--color-border-secondary, #f0f0f0)'
            }}
          >
            <Button
              type="primary"
              htmlType="submit"
              icon={<SaveOutlined />}
              loading={saving}
              size="large"
              disabled={!canEdit}
            >
              {saving ? t('Enregistrement...') : t('Enregistrer')}
            </Button>
          </div>
        </Form>

        {/* Info Box */}
        <Alert
          message={t('Information importante')}
          description={t(
            'Les informations renseignées ici seront utilisées automatiquement dans tous les documents générés (contrats de bail, quittances, etc.). Assurez-vous que les informations sont complètes et à jour.'
          )}
          type="info"
          showIcon
          icon={<SettingOutlined />}
        />
      </Space>
    </>
  );
};
