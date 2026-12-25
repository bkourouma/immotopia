import React, { useEffect, useState } from 'react';
import {
  App,
  Alert,
  Button,
  Card,
  Col,
  DatePicker,
  Form,
  Input,
  InputNumber,
  Modal,
  Row,
  Select,
  Space,
  Spin,
  Tabs,
  Typography
} from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { ContractList } from '../../components/syndics/ContractList';
import { ProviderInvoicesTab } from '../../components/syndics/ProviderInvoicesTab';
import { ProviderList, ProviderWithContracts } from '../../components/syndics/ProviderList';
import { useConfirmAction } from '../../components/primitives';
import {
  createContract,
  createProvider,
  deleteContract,
  deleteProvider,
  listProvidersContracts,
  updateContract,
  updateProvider
} from '../../services/syndic-service';
import { MaintenanceContract, ServiceProvider, SyndicProvidersPayload } from '../../types/syndic-types';
import { ContractDetailDrawer, LinkContractModal } from '../../components/syndics/ContractDialogs';
import { contractStatusLabels } from '../../components/syndics/labels';
import { useMyMenuAccess } from '../../hooks/useMenuAccess';
import { useTabParam } from '../../components/syndics/finances/url-params';
import { useFormFieldModes } from '../../hooks/useFormFieldModes';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { montantSaisiProps, saisieNombreProps } from '../../utils/montant-saisi';
import { useSyndicRouteContext } from './useSyndicRouteContext';
import dayjs from 'dayjs';
import { t } from '../../i18n/t';
import { HelpSectionTitle } from '../../help';

const { Paragraph, Title, Link: TypographyLink } = Typography;

/** Onglets de l'écran (le premier est le défaut de `?tab=`). */
const PROVIDER_TABS = ['prestataires', 'factures'] as const;
type ProviderTab = (typeof PROVIDER_TABS)[number];

interface ProviderFormValues {
  name: string;
  specialty?: string;
  email?: string;
  phone?: string;
}

export const SyndicProviders: React.FC = () => {
  const { message } = App.useApp();
  const confirmAction = useConfirmAction();
  const { isMobile } = useBreakpoint();
  const contractFm = useFormFieldModes('syndic.contrat-maintenance');
  const providerFm = useFormFieldModes('syndic.prestataire');

  const { tenantId: effectiveTenantId, syndicId } = useSyndicRouteContext();
  const [activeTab, setActiveTab] = useTabParam<ProviderTab>(PROVIDER_TABS, 'prestataires');

  const [payload, setPayload] = useState<SyndicProvidersPayload>({
    providers: [],
    contracts: [],
    commonAssets: []
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openCreateContract, setOpenCreateContract] = useState(false);
  const [submittingContract, setSubmittingContract] = useState(false);
  const [contractForm] = Form.useForm();
  const [editingContract, setEditingContract] = useState<MaintenanceContract | null>(null);
  const [viewedContractId, setViewedContractId] = useState<string | null>(null);
  const [openLinkContract, setOpenLinkContract] = useState(false);
  // L'API reste l'autorité : on ne retire l'action que lorsque l'absence du droit est connue.
  const { permissions, ready: permissionsReady } = useMyMenuAccess(effectiveTenantId);
  const canEdit = !(permissionsReady && permissions !== null && !permissions.has('SYNDIC_EDIT'));

  const [openProviderModal, setOpenProviderModal] = useState(false);
  const [editingProvider, setEditingProvider] = useState<ServiceProvider | null>(null);
  const [submittingProvider, setSubmittingProvider] = useState(false);
  const [deletingProviderId, setDeletingProviderId] = useState<string | null>(null);
  const [providerForm] = Form.useForm<ProviderFormValues>();

  useEffect(() => {
    if (!effectiveTenantId || !syndicId) {
      setLoading(false);
      setError(t('Paramètres prestataires manquants'));
      return;
    }
    void loadData();
  }, [effectiveTenantId, syndicId]);

  const loadData = async () => {
    if (!effectiveTenantId || !syndicId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await listProvidersContracts(effectiveTenantId, syndicId);
      setPayload(data);
    } catch (err: any) {
      setError(err.response?.data?.error || t('Impossible de charger les prestataires'));
    } finally {
      setLoading(false);
    }
  };

  const openCreateProviderModal = () => {
    setEditingProvider(null);
    providerForm.resetFields();
    setOpenProviderModal(true);
  };

  const openEditProviderModal = (provider: ServiceProvider) => {
    setEditingProvider(provider);
    providerForm.setFieldsValue({
      name: provider.name,
      specialty: provider.specialty ?? undefined,
      email: provider.email ?? undefined,
      phone: provider.phone ?? undefined
    });
    setOpenProviderModal(true);
  };

  const closeProviderModal = () => {
    setOpenProviderModal(false);
    setEditingProvider(null);
    providerForm.resetFields();
  };

  const handleSubmitProvider = async () => {
    if (!effectiveTenantId || !syndicId) return;
    let values: ProviderFormValues;
    try {
      values = await providerForm.validateFields();
    } catch {
      // Champ invalide : Ant Design l'affiche déjà sous le champ.
      return;
    }
    setSubmittingProvider(true);
    try {
      let provider: ServiceProvider;
      if (editingProvider) {
        // Un champ masqué n'est pas envoyé : la valeur enregistrée reste inchangée.
        provider = await updateProvider(effectiveTenantId, syndicId, editingProvider.id, {
          name: values.name,
          ...(providerFm.isVisible('specialty') ? { specialty: values.specialty || null } : {}),
          ...(providerFm.isVisible('email') ? { email: values.email || null } : {}),
          ...(providerFm.isVisible('phone') ? { phone: values.phone || null } : {})
        });
        message.success(t('Prestataire « {{name}} » mis à jour', { name: provider.name }));
      } else {
        provider = await createProvider(effectiveTenantId, syndicId, {
          name: values.name,
          specialty: providerFm.isVisible('specialty') ? values.specialty || undefined : undefined,
          email: providerFm.isVisible('email') ? values.email || undefined : undefined,
          phone: providerFm.isVisible('phone') ? values.phone || undefined : undefined
        });
        message.success(t('Prestataire « {{name}} » créé', { name: provider.name }));
      }
      closeProviderModal();
      await loadData();
      // Depuis la creation d'un contrat, le prestataire cree a la volee est
      // directement selectionne dans le formulaire de contrat ouvert.
      if (!editingProvider && openCreateContract) {
        contractForm.setFieldsValue({ providerId: provider.id });
      }
    } catch (err: any) {
      // Doublon de nom (409) : le message explicite est reporté sous le champ fautif.
      const fieldErrors: Array<{ field: string; message: string }> | undefined = err.response?.data?.errors;
      const nameError = fieldErrors?.find(fieldErr => fieldErr.field === 'name');
      if (nameError) providerForm.setFields([{ name: 'name', errors: [nameError.message] }]);
      message.error(err.response?.data?.error || t('Enregistrement du prestataire impossible'));
    } finally {
      setSubmittingProvider(false);
    }
  };

  const handleDeleteProvider = (provider: ServiceProvider) => {
    if (!effectiveTenantId || !syndicId) return;

    confirmAction({
      title: t('Supprimer le prestataire « {{name}} » ?', { name: provider.name }),
      description: t('Cette action est définitive. Impossible si le prestataire a des contrats ou des incidents liés.'),
      okText: t('Supprimer le prestataire'),
      danger: true,
      cancelText: t('Annuler'),
      onConfirm: async () => {
        setDeletingProviderId(provider.id);
        try {
          await deleteProvider(effectiveTenantId, syndicId, provider.id);
          message.success(t('Prestataire « {{name}} » supprimé', { name: provider.name }));
          await loadData();
        } catch (err: any) {
          message.error(err.response?.data?.error || t('Suppression du prestataire impossible'));
        } finally {
          setDeletingProviderId(null);
        }
      }
    });
  };

  const openCreateContractModal = () => {
    setEditingContract(null);
    contractForm.resetFields();
    setOpenCreateContract(true);
  };

  const openEditContractModal = (contract: MaintenanceContract) => {
    setEditingContract(contract);
    contractForm.resetFields();
    contractForm.setFieldsValue({
      providerId: contract.providerId,
      nature: contract.nature,
      startDate: dayjs(contract.startDate),
      endDate: contract.endDate ? dayjs(contract.endDate) : undefined,
      annualAmount: contract.annualAmount != null ? Number(contract.annualAmount) : undefined,
      currency: contract.currency,
      renewalAlertDays: contract.renewalAlertDays,
      status: contract.status
    });
    setOpenCreateContract(true);
  };

  const closeContractModal = () => {
    setOpenCreateContract(false);
    setEditingContract(null);
    contractForm.resetFields();
  };

  const handleDeleteContract = (contract: MaintenanceContract) => {
    if (!effectiveTenantId || !syndicId) return;
    confirmAction({
      title: t('Supprimer le contrat « {{name}} » ?', { name: contract.nature }),
      description: t(
        'Cette action est définitive. Ses rattachements sont supprimés ; les factures et imputations liées sont conservées sans référence au contrat.'
      ),
      okText: t('Supprimer le contrat'),
      danger: true,
      cancelText: t('Annuler'),
      onConfirm: async () => {
        try {
          await deleteContract(effectiveTenantId, syndicId, contract.id);
          message.success(t('Contrat supprimé'));
          await loadData();
        } catch (err: any) {
          message.error(err.response?.data?.error || t('Suppression du contrat impossible'));
        }
      }
    });
  };

  const renderContractActions = (contract: MaintenanceContract) => (
    <Space wrap>
      <Button
        size="small"
        aria-label={t('Consulter le contrat « {{name}} »', { name: contract.nature })}
        onClick={() => setViewedContractId(contract.id)}
      >
        {t('Consulter')}
      </Button>
      {canEdit && (
        <>
          <Button
            size="small"
            aria-label={t('Modifier le contrat « {{name}} »', { name: contract.nature })}
            onClick={() => openEditContractModal(contract)}
          >
            {t('Modifier')}
          </Button>
          <Button
            size="small"
            danger
            aria-label={t('Supprimer le contrat « {{name}} »', { name: contract.nature })}
            onClick={() => handleDeleteContract(contract)}
          >
            {t('Supprimer')}
          </Button>
        </>
      )}
    </Space>
  );

  const handleSubmitContract = async () => {
    if (!effectiveTenantId || !syndicId) return;
    let values;
    try {
      values = await contractForm.validateFields();
    } catch {
      // Champ invalide : Ant Design l'affiche déjà sous le champ.
      return;
    }
    setSubmittingContract(true);
    try {
      if (editingContract) {
        // Un champ masqué n'est pas envoyé ; un champ visible vidé efface la valeur.
        await updateContract(effectiveTenantId, syndicId, editingContract.id, {
          providerId: values.providerId,
          nature: values.nature,
          startDate: values.startDate.toISOString(),
          ...(contractFm.isVisible('endDate') ? { endDate: values.endDate ? values.endDate.toISOString() : null } : {}),
          ...(contractFm.isVisible('annualAmount') ? { annualAmount: values.annualAmount ?? null } : {}),
          ...(contractFm.isVisible('currency') ? { currency: values.currency || 'XOF' } : {}),
          ...(contractFm.isVisible('renewalAlertDays') ? { renewalAlertDays: values.renewalAlertDays ?? 30 } : {}),
          status: values.status
        });
        message.success(t('Contrat mis à jour'));
        closeContractModal();
        await loadData();
        return;
      }
      await createContract(effectiveTenantId, syndicId, {
        providerId: values.providerId,
        nature: values.nature,
        startDate: values.startDate.toISOString(),
        endDate: contractFm.isVisible('endDate') && values.endDate ? values.endDate.toISOString() : undefined,
        annualAmount: contractFm.isVisible('annualAmount') ? (values.annualAmount ?? undefined) : undefined,
        // Devise et délai masqués : non envoyés, le serveur applique XOF et 30 jours.
        currency: contractFm.isVisible('currency') ? values.currency || 'XOF' : undefined,
        renewalAlertDays: contractFm.isVisible('renewalAlertDays') ? (values.renewalAlertDays ?? 30) : undefined
      });
      message.success(t('Contrat créé avec succès'));
      setOpenCreateContract(false);
      contractForm.resetFields();
      await loadData();
    } catch (err: any) {
      message.error(
        err.response?.data?.error ||
          (editingContract ? t('Modification du contrat impossible') : t('Création du contrat impossible'))
      );
    } finally {
      setSubmittingContract(false);
    }
  };

  const renderProviderActions = (provider: ProviderWithContracts) => (
    <Space>
      <Button
        size="small"
        aria-label={t('Modifier le prestataire « {{name}} »', { name: provider.name })}
        onClick={() => openEditProviderModal(provider)}
      >
        {t('Modifier')}
      </Button>
      <Button
        size="small"
        danger
        aria-label={t('Supprimer le prestataire « {{name}} »', { name: provider.name })}
        loading={deletingProviderId === provider.id}
        onClick={() => handleDeleteProvider(provider)}
      >
        {t('Supprimer')}
      </Button>
    </Space>
  );

  const providersPanel = (
    <Space direction="vertical" size="large" style={{ width: '100%' }}>
      <Space direction="vertical" size={4}>
        <div className="it-toolbar">
          <Title level={2} className="it-toolbar__title" style={{ margin: 0 }}>
            {t('Prestataires et contrats')}
          </Title>
          <Space>
            <Button icon={<PlusOutlined />} onClick={openCreateProviderModal}>
              {t('Nouveau prestataire')}
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreateContractModal}>
              {t('Nouveau contrat')}
            </Button>
          </Space>
        </div>
        <Paragraph type="secondary" style={{ marginBottom: 0 }}>
          {t('Contrats actifs, prestataires relies et actifs des parties communes.')}
        </Paragraph>
      </Space>

      {error ? (
        <Alert
          type="error"
          message={error}
          showIcon
          action={
            <Button size="small" onClick={() => void loadData()}>
              {t('Réessayer')}
            </Button>
          }
        />
      ) : null}

      {loading ? (
        <div style={{ minHeight: 280, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Spin size="large" />
        </div>
      ) : (
        <>
          <Card
            title={
              <HelpSectionTitle
                title={t('Prestataires ({{length}})', { length: payload.providers.length })}
                helpId="syndic.prestataires.fiche"
              />
            }
          >
            <ProviderList
              providers={payload.providers as ProviderWithContracts[]}
              onCreate={openCreateProviderModal}
              renderActions={renderProviderActions}
            />
          </Card>
          <Card
            title={t('Contrats de maintenance')}
            extra={
              canEdit ? (
                <Button onClick={() => setOpenLinkContract(true)}>{t('Lier un contrat existant')}</Button>
              ) : null
            }
          >
            <ContractList
              renderActions={renderContractActions}
              contracts={payload.contracts}
              tenantId={effectiveTenantId ?? undefined}
              syndicId={syndicId ?? undefined}
            />
          </Card>
          <Card title={t('Actifs communs ({{length}})', { length: payload.commonAssets.length })}>
            <div>{payload.commonAssets.map(asset => asset.name).join(' | ') || t('Aucun actif commun')}</div>
          </Card>
        </>
      )}
    </Space>
  );

  return (
    <>
      <Tabs
        destroyOnHidden
        activeKey={activeTab}
        onChange={key => setActiveTab(key as ProviderTab)}
        items={[
          { key: 'prestataires', label: t('Prestataires'), children: providersPanel },
          {
            key: 'factures',
            label: t('Factures'),
            children:
              effectiveTenantId && syndicId ? (
                <ProviderInvoicesTab
                  tenantId={effectiveTenantId}
                  syndicId={syndicId}
                  providers={payload.providers}
                  contracts={payload.contracts}
                />
              ) : null
          }
        ]}
      />

      <Modal
        title={editingContract ? t('Modifier le contrat de maintenance') : t('Nouveau contrat de maintenance')}
        open={openCreateContract}
        onCancel={closeContractModal}
        onOk={() => void handleSubmitContract()}
        okText={editingContract ? t('Enregistrer les modifications') : t('Créer le contrat')}
        cancelText={t('Annuler')}
        confirmLoading={submittingContract}
        maskClosable={!submittingContract}
        // Plein écran sur téléphone : le clavier et les sélecteurs de date ne débordent plus.
        width={isMobile ? '100%' : 560}
        style={isMobile ? { top: 0, maxWidth: '100vw', paddingBottom: 0 } : undefined}
        afterOpenChange={visible => {
          if (visible) document.getElementById('contract-provider')?.focus();
        }}
      >
        <Form
          form={contractForm}
          layout="vertical"
          initialValues={{
            currency: 'XOF',
            renewalAlertDays: 30
          }}
        >
          <Form.Item
            label={t('Prestataire')}
            name="providerId"
            rules={[{ required: true, message: t('Choisissez le prestataire du contrat') }]}
            extra={
              <TypographyLink onClick={openCreateProviderModal}>
                {t('Pas de prestataire ? Créer un prestataire')}
              </TypographyLink>
            }
          >
            <Select
              id="contract-provider"
              showSearch
              optionFilterProp="label"
              options={payload.providers.map(provider => ({ value: provider.id, label: provider.name }))}
              placeholder={t('Sélectionner un prestataire')}
            />
          </Form.Item>
          <Form.Item
            label={t('Nature du contrat')}
            name="nature"
            rules={[{ required: true, message: t('Indiquez la nature du contrat (ex. Nettoyage)') }]}
          >
            <Input placeholder={t('Ex: Nettoyage parties communes')} />
          </Form.Item>
          <Row gutter={16}>
            <Col xs={24} md={12}>
              <Form.Item
                label={t('Date de début')}
                name="startDate"
                rules={[{ required: true, message: t('Choisissez la date de début du contrat') }]}
              >
                <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
              </Form.Item>
            </Col>
            {contractFm.isVisible('endDate') && (
              <Col xs={24} md={12}>
                <Form.Item
                  label={t('Date de fin')}
                  name="endDate"
                  dependencies={['startDate']}
                  rules={[
                    {
                      required: contractFm.isRequired('endDate', false),
                      message: t('Choisissez la date de fin du contrat')
                    },
                    ({ getFieldValue }) => ({
                      validator: (_rule, value) => {
                        const start = getFieldValue('startDate');
                        if (value && start && dayjs(value).isBefore(dayjs(start), 'day')) {
                          return Promise.reject(new Error(t('La date de fin doit suivre la date de début')));
                        }
                        return Promise.resolve();
                      }
                    })
                  ]}
                >
                  <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
                </Form.Item>
              </Col>
            )}
            {contractFm.isVisible('annualAmount') && (
              <Col xs={24} md={12}>
                <Form.Item
                  label={t('Montant annuel')}
                  name="annualAmount"
                  rules={[
                    {
                      required: contractFm.isRequired('annualAmount', false),
                      message: t('Saisissez le montant annuel du contrat')
                    }
                  ]}
                >
                  <InputNumber
                    {...montantSaisiProps}
                    style={{ width: '100%' }}
                    min={0}
                    inputMode="decimal"
                    addonAfter="FCFA"
                  />
                </Form.Item>
              </Col>
            )}
            {contractFm.isVisible('currency') && (
              <Col xs={24} md={12}>
                <Form.Item
                  label={t('Devise')}
                  name="currency"
                  rules={[
                    {
                      required: contractFm.isRequired('currency', false),
                      whitespace: contractFm.isRequired('currency', false),
                      message: t('Indiquez la devise du contrat (ex. XOF)')
                    }
                  ]}
                >
                  <Input />
                </Form.Item>
              </Col>
            )}
            {contractFm.isVisible('renewalAlertDays') && (
              <Col xs={24} md={12}>
                <Form.Item
                  label={t('Alerte renouvellement (jours)')}
                  name="renewalAlertDays"
                  rules={[
                    {
                      required: contractFm.isRequired('renewalAlertDays', false),
                      message: t('Indiquez le nombre de jours avant la fin du contrat')
                    }
                  ]}
                >
                  <InputNumber {...saisieNombreProps(0)} style={{ width: '100%' }} min={0} addonAfter={t('jours')} />
                </Form.Item>
              </Col>
            )}
          </Row>
          {editingContract && (
            <Form.Item label={t('Statut')} name="status">
              <Select
                options={(Object.keys(contractStatusLabels) as Array<MaintenanceContract['status']>).map(value => ({
                  value,
                  label: contractStatusLabels[value]
                }))}
              />
            </Form.Item>
          )}
        </Form>
      </Modal>

      {effectiveTenantId && syndicId ? (
        <>
          <ContractDetailDrawer
            tenantId={effectiveTenantId}
            syndicId={syndicId}
            contractId={viewedContractId}
            onClose={() => setViewedContractId(null)}
          />
          {openLinkContract && (
            <LinkContractModal
              tenantId={effectiveTenantId}
              syndicId={syndicId}
              contracts={payload.contracts}
              open={openLinkContract}
              onClose={() => setOpenLinkContract(false)}
            />
          )}
        </>
      ) : null}

      <Modal
        title={editingProvider ? t('Modifier le prestataire') : t('Nouveau prestataire')}
        open={openProviderModal}
        onCancel={closeProviderModal}
        onOk={() => void handleSubmitProvider()}
        okText={editingProvider ? t('Enregistrer les modifications') : t('Créer le prestataire')}
        cancelText={t('Annuler')}
        confirmLoading={submittingProvider}
        maskClosable={!submittingProvider}
        width={isMobile ? '100%' : 520}
        style={isMobile ? { top: 0, maxWidth: '100vw', paddingBottom: 0 } : undefined}
        afterOpenChange={visible => {
          if (visible) document.getElementById('provider-name')?.focus();
        }}
      >
        <Form form={providerForm} layout="vertical">
          <Form.Item
            label={t('Nom')}
            name="name"
            rules={[{ required: true, whitespace: true, message: t('Saisissez le nom du prestataire') }]}
          >
            <Input
              id="provider-name"
              placeholder={t('Ex: Ascenseurs Pro')}
              onPressEnter={() => void handleSubmitProvider()}
            />
          </Form.Item>
          {providerFm.isVisible('specialty') && (
            <Form.Item
              label={t('Spécialité')}
              name="specialty"
              rules={[
                {
                  required: providerFm.isRequired('specialty', false),
                  whitespace: providerFm.isRequired('specialty', false),
                  message: t('Ce champ est obligatoire')
                }
              ]}
            >
              <Input placeholder={t('Ex: Ascenseur, nettoyage, sécurité...')} />
            </Form.Item>
          )}
          {providerFm.isVisible('email') && (
            <Form.Item
              label={t('Email')}
              name="email"
              rules={[
                {
                  required: providerFm.isRequired('email', false),
                  whitespace: providerFm.isRequired('email', false),
                  message: t('Ce champ est obligatoire')
                },
                { type: 'email', message: t("L'email doit être valide") }
              ]}
            >
              <Input type="email" inputMode="email" placeholder="contact@prestataire.test" />
            </Form.Item>
          )}
          {providerFm.isVisible('phone') && (
            <Form.Item
              label={t('Téléphone')}
              name="phone"
              rules={[
                {
                  required: providerFm.isRequired('phone', false),
                  whitespace: providerFm.isRequired('phone', false),
                  message: t('Ce champ est obligatoire')
                }
              ]}
            >
              <Input type="tel" inputMode="tel" />
            </Form.Item>
          )}
        </Form>
      </Modal>
    </>
  );
};
