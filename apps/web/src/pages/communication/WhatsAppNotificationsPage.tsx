import React, { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { App, Card, Switch, Button, Form, Input, Spin, Tag, Space, Typography, Tooltip, Collapse, Alert } from 'antd';
import { EditOutlined, MessageOutlined } from '@ant-design/icons';
import { ConfirmAction, StateBlock, Table } from '../../components/primitives';
import { VariableChip } from '../../components/communication/VariableChip';
import { WhatsAppTestSendCard } from '../../components/communication/WhatsAppTestSendCard';
import { WhatsAppGroupInviteCard } from '../../components/communication/WhatsAppGroupInviteCard';
import {
  whatsappNotificationConfigService,
  type WhatsappNotificationConfigItem,
  type UpdateWhatsappNotificationPayload
} from '../../services/whatsapp-notification-config-service';
import { WHATSAPP_VARIABLES_BY_KEY, getVariablePlaceholder } from '../../constants/whatsapp-notification-variables';
import { useLocalListSearch } from '../../utils/list-search';
import type { SearchCriterion } from '../../utils/list-search';
import { t } from '../../i18n/t';
import { HelpButton, HelpSectionTitle } from '../../help';

const { Title, Text } = Typography;

// Stables (hors du composant) : le filtrage local reste mémoïsé.
const TEXTE_RECHERCHE = [
  (item: WhatsappNotificationConfigItem) => item.label,
  (item: WhatsappNotificationConfigItem) => item.description,
  (item: WhatsappNotificationConfigItem) => item.recipientLabel
];
const ACCESSEURS = {
  recipient: (item: WhatsappNotificationConfigItem) => item.recipientLabel,
  enabled: (item: WhatsappNotificationConfigItem) => item.enabled
};
const { TextArea } = Input;

export function WhatsAppNotificationsPage() {
  const { message } = App.useApp();

  const { tenantId } = useParams<{ tenantId: string }>();
  const [items, setItems] = useState<WhatsappNotificationConfigItem[]>([]);
  const [loading, setLoading] = useState(true);
  // Échec du chargement : le bloc d'erreur reste à l'écran et propose « Réessayer ».
  const [loadFailed, setLoadFailed] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();

  // Liste reçue en entier (32 lignes au plus) : recherche et critères en local, 20 par page.
  const criteria: SearchCriterion[] = [
    {
      key: 'q',
      type: 'text',
      label: t('Rechercher'),
      placeholder: t('Événement, description, destinataire…')
    },
    {
      key: 'recipient',
      type: 'select',
      label: t('Destinataire'),
      primary: true,
      options: Array.from(new Set(items.map(item => item.recipientLabel))).map(label => ({ value: label, label }))
    },
    { key: 'enabled', type: 'boolean', label: t('Activer'), primary: true, tristate: true }
  ];
  const local = useLocalListSearch<WhatsappNotificationConfigItem>(items, {
    criteria,
    text: TEXTE_RECHERCHE,
    accessors: ACCESSEURS
  });

  const load = async () => {
    if (!tenantId) return;
    setLoading(true);
    try {
      const list = await whatsappNotificationConfigService.list(tenantId);
      setLoadFailed(false);
      setItems(list);
      if (!selectedKey) form.resetFields();
    } catch (e: unknown) {
      const err = e as { response?: { data?: { message?: string } } };
      setLoadFailed(true);
      message.error(err.response?.data?.message || t('Erreur lors du chargement'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [tenantId]);

  const selectedItem = items.find(i => i.key === selectedKey) ?? null;
  const variablesForEvent = selectedKey ? (WHATSAPP_VARIABLES_BY_KEY[selectedKey] ?? []) : [];
  // Absente de la liste quand l'abonnement ne couvre pas le CRM : la carte d'invitation est alors masquée.
  const groupInvite = items.find(i => i.key === 'CRM_CONTACT_GROUP_INVITE');

  useEffect(() => {
    if (!selectedItem) return;
    form.setFieldsValue({
      bodyOverride: selectedItem.bodyOverride ?? selectedItem.defaultBody ?? '',
      contentSid: selectedItem.contentSid ?? '',
      contentVariablesJson: selectedItem.contentVariablesJson ?? ''
    });
  }, [selectedKey, selectedItem]);

  const handleToggleEnabled = async (key: string, enabled: boolean) => {
    if (!tenantId) return;
    try {
      await whatsappNotificationConfigService.update(tenantId, key, { enabled });
      setItems(prev => prev.map(i => (i.key === key ? { ...i, enabled } : i)));
      message.success(enabled ? t('Notification activée') : t('Notification désactivée'));
    } catch (e: unknown) {
      const err = e as { response?: { data?: { message?: string } } };
      message.error(err.response?.data?.message || t('Erreur'));
    }
  };

  const handleSaveTemplate = async () => {
    if (!tenantId || !selectedItem) return;
    try {
      const values = await form.validateFields();
      const payload: UpdateWhatsappNotificationPayload = {
        bodyOverride: values.bodyOverride?.trim() || null,
        contentSid: values.contentSid?.trim() || null,
        contentVariablesJson: values.contentVariablesJson?.trim() || null
      };
      setSaving(true);
      await whatsappNotificationConfigService.update(tenantId, selectedItem.key, payload);
      message.success(t('Configuration enregistrée'));
      load();
    } catch (e: unknown) {
      if ((e as { errorFields?: unknown[] })?.errorFields) return;
      const err = e as { response?: { data?: { message?: string } } };
      message.error(err.response?.data?.message || t('Erreur'));
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    if (!tenantId || !selectedItem) return;
    try {
      await whatsappNotificationConfigService.reset(tenantId, selectedItem.key);
      message.success(t('Message réinitialisé'));
      form.setFieldsValue({ bodyOverride: selectedItem.defaultBody ?? '' });
      load();
    } catch (e: unknown) {
      const err = e as { response?: { data?: { message?: string } } };
      message.error(err.response?.data?.message || t('Erreur'));
    }
  };

  const insertVariable = (variableName: string) => {
    const placeholder = getVariablePlaceholder(variableName);
    const body = form.getFieldValue('bodyOverride') ?? '';
    form.setFieldsValue({ bodyOverride: body + placeholder });
    // Le champ ne montre pas où le texte arrive : on le dit.
    message.info(t('Variable {{name}} ajoutée à la fin du message.', { name: variableName }));
  };

  const columns = [
    {
      title: t('Événement déclencheur'),
      key: 'label',
      exportValue: (r: WhatsappNotificationConfigItem) => (r.description ? `${r.label} — ${r.description}` : r.label),
      render: (_: unknown, r: WhatsappNotificationConfigItem) => (
        <div>
          <Text strong>{r.label}</Text>
          <br />
          <Text type="secondary" style={{ fontSize: 12 }}>
            {r.description}
          </Text>
        </div>
      )
    },
    {
      title: t('Destinataire'),
      dataIndex: 'recipientLabel',
      key: 'recipientLabel',
      width: 140,
      render: (val: string) => <Tag color="green">{val}</Tag>
    },
    {
      title: t('Activer'),
      dataIndex: 'enabled',
      key: 'enabled',
      width: 90,
      exportValue: (record: WhatsappNotificationConfigItem) => record.enabled,
      render: (enabled: boolean, record: WhatsappNotificationConfigItem) => (
        <Switch
          checked={enabled}
          aria-label={t('Activer « {{label}} » pour {{recipient}}', {
            label: record.label,
            recipient: record.recipientLabel
          })}
          onChange={checked => handleToggleEnabled(record.key, checked)}
        />
      )
    },
    {
      title: t('Actions'),
      key: 'actions',
      width: 100,
      render: (_: unknown, record: WhatsappNotificationConfigItem) => (
        <Tooltip title={t('Modifier le message')}>
          <Button
            type="link"
            size="small"
            icon={<EditOutlined />}
            onClick={() => {
              setSelectedKey(record.key);
              form.setFieldsValue({
                bodyOverride: record.bodyOverride ?? record.defaultBody ?? '',
                contentSid: record.contentSid ?? '',
                contentVariablesJson: record.contentVariablesJson ?? ''
              });
              const el = document.getElementById('whatsapp-notif-edit-section');
              el?.scrollIntoView({ behavior: 'smooth' });
            }}
          >
            {t('Modifier')}
          </Button>
        </Tooltip>
      )
    }
  ];

  return (
    <>
      <Card style={{ marginBottom: 24 }}>
        <Space align="center" style={{ marginBottom: 8 }}>
          <MessageOutlined style={{ fontSize: 20, color: '#25D366' }} />
          <Title level={4} style={{ margin: 0 }}>
            {t('Notifications WhatsApp')}
          </Title>
        </Space>
        <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
          {t(
            "Gérez les événements déclencheurs et personnalisez les messages WhatsApp (Twilio). Les messages ne sont envoyés qu'aux contacts ayant donné leur consentement (consent_whatsapp) et un numéro WhatsApp renseigné."
          )}
        </Text>
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          title={t("Message initié par l'entreprise (Sandbox / production)")}
          description={t(
            'Pour envoyer sans que le client ait répondu, Twilio exige un modèle pré-approuvé. Renseignez un Content SID (ex. HXxxx) et le mapping des variables (ex. {"1":"appointmentDate","2":"appointmentTime"}) dans la section « Template Twilio » ci-dessous. Ex. Sandbox « Rappels de rendez-vous » : Content SID = HXb5b62575e6e4ff6129ad7c8efe1f983e.'
          )}
        />

        <div id="whatsapp-notif-edit-section">
          <Text strong style={{ display: 'block', marginBottom: 8 }}>
            <HelpSectionTitle
              title={t("Modifier le message d'un événement")}
              helpId="communication.canaux.whatsapp.evenement"
            />
          </Text>
          <Space wrap style={{ marginBottom: 16 }}>
            {items.map(item => (
              <Button
                key={item.key}
                type={selectedKey === item.key ? 'primary' : 'default'}
                icon={<MessageOutlined />}
                onClick={() => {
                  setSelectedKey(item.key);
                  form.setFieldsValue({
                    bodyOverride: item.bodyOverride ?? item.defaultBody ?? '',
                    contentSid: item.contentSid ?? '',
                    contentVariablesJson: item.contentVariablesJson ?? ''
                  });
                }}
              >
                {item.label}
              </Button>
            ))}
          </Space>

          {selectedItem && (
            <>
              <Card size="small" style={{ marginBottom: 16, background: '#f6ffed' }}>
                <Text type="secondary">{selectedItem.description}</Text>
                <br />
                <Tag color="green" style={{ marginTop: 6 }}>
                  {t('Destinataire :')} {selectedItem.recipientLabel}
                </Tag>
                <HelpButton size="small" helpId="communication.canaux.whatsapp.message" />
              </Card>

              <Form form={form} layout="vertical">
                <Form.Item
                  name="bodyOverride"
                  label={t('Message personnalisé (vide = message par défaut)')}
                  extra="Utilisez les variables avec la syntaxe {{nomVariable}}. Texte uniquement (pas de HTML)."
                >
                  <TextArea
                    rows={4}
                    placeholder="Ex: Bonjour {{tenantName}}, votre ticket {{ticketTitle}} a été enregistré."
                  />
                </Form.Item>

                <div style={{ marginBottom: 16 }}>
                  <Text type="secondary" strong style={{ display: 'block', marginBottom: 8 }}>
                    <HelpSectionTitle
                      title={t('Variables pour cet événement (cliquez pour insérer)')}
                      helpId="communication.canaux.whatsapp.variables"
                    />
                  </Text>
                  <Space size={[4, 4]} wrap>
                    {variablesForEvent.map(name => (
                      <VariableChip key={name} name={name} onActivate={() => insertVariable(name)} />
                    ))}
                  </Space>
                </div>

                <Collapse
                  style={{ marginBottom: 16 }}
                  items={[
                    {
                      key: 'twilio-template',
                      label: t("Template Twilio (message initié par l'entreprise)"),
                      children: (
                        <>
                          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                            <HelpButton size="small" helpId="communication.canaux.whatsapp.twilio" />
                          </div>
                          <Form.Item
                            name="contentSid"
                            label={t('Content SID (Twilio)')}
                            extra={t('Ex. Sandbox Rappels de rendez-vous : HXb5b62575e6e4ff6129ad7c8efe1f983e')}
                          >
                            <Input placeholder={'HXxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx'} />
                          </Form.Item>
                          <Form.Item
                            name="contentVariablesJson"
                            label={t('Mapping des variables (JSON)')}
                            extra={t(
                              'Placeholders Twilio (1, 2, ...) vers nos clés. Ex: {"1":"appointmentDate","2":"appointmentTime"}'
                            )}
                          >
                            <TextArea rows={2} placeholder='{"1":"appointmentDate","2":"appointmentTime"}' />
                          </Form.Item>
                        </>
                      )
                    }
                  ]}
                />

                <Space wrap>
                  <Button type="primary" onClick={handleSaveTemplate} loading={saving}>
                    {t('Enregistrer')}
                  </Button>
                  {/* Efface la personnalisation : on nomme le message touché et la conséquence. */}
                  <ConfirmAction
                    danger
                    title={t('Réinitialiser le message « {{label}} » pour {{recipient}} ?', {
                      label: selectedItem.label,
                      recipient: selectedItem.recipientLabel
                    })}
                    description={t('Votre message personnalisé sera remplacé par le message par défaut.')}
                    okText={t('Réinitialiser')}
                    onConfirm={handleReset}
                  >
                    <Button>{t('Réinitialiser au message par défaut')}</Button>
                  </ConfirmAction>
                </Space>
              </Form>
            </>
          )}
        </div>
      </Card>

      {tenantId && <WhatsAppTestSendCard tenantId={tenantId} />}
      {tenantId && groupInvite && <WhatsAppGroupInviteCard tenantId={tenantId} enabled={groupInvite.enabled} />}

      <Card title={t('Liste des notifications WhatsApp')}>
        {loadFailed && !loading && items.length === 0 ? (
          <StateBlock
            variant="error"
            title={t('Impossible de charger les notifications')}
            description={t('La liste n’a pas pu être récupérée. Vérifiez votre connexion puis réessayez.')}
            onRetry={() => void load()}
          />
        ) : (
          <Spin spinning={loading}>
            <Table
              helpId="communication.canaux.whatsapp.tableau"
              exportFilename={t('Liste des notifications WhatsApp')}
              {...local.tableProps}
              exportFetchAll={local.exportAll}
              scroll={{ x: 'max-content' }}
              rowKey="key"
              columns={columns}
              size="middle"
            />
          </Spin>
        )}
      </Card>
    </>
  );
}
