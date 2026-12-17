import React, { useState, useEffect, useMemo } from 'react';
import { useParams } from 'react-router-dom';
import {
  App,
  Card,
  Switch,
  Button,
  Form,
  Input,
  Spin,
  Tag,
  Space,
  Typography,
  Tooltip,
  Collapse,
  Select,
  Divider,
  Checkbox,
  Alert
} from 'antd';
import { EditOutlined, MailOutlined, CodeOutlined, TeamOutlined, UserOutlined } from '@ant-design/icons';
import { HtmlCodeEditor } from '../../components/HtmlCodeEditor';
import { ConfirmAction, StateBlock, Table } from '../../components/primitives';
import { VariableChip } from '../../components/communication/VariableChip';
import {
  emailNotificationConfigService,
  type EmailNotificationConfigItem,
  type UpdateEmailNotificationPayload
} from '../../services/email-notification-config-service';
import { VARIABLES_BY_EVENT_KEY, getEventGroupKey } from '../../constants/email-notification-events';
import { getVariablePlaceholder } from '../../constants/template-variables';
import { useLocalListSearch } from '../../utils/list-search';
import type { SearchCriterion } from '../../utils/list-search';
import { useMyMenuAccess } from '../../hooks/useMenuAccess';
import { t } from '../../i18n/t';
import { HelpButton, HelpSectionTitle } from '../../help';

const { Title, Text } = Typography;

// Stables (hors du composant) : le filtrage local reste mémoïsé.
const TEXTE_RECHERCHE = [
  (item: EmailNotificationConfigItem) => item.label,
  (item: EmailNotificationConfigItem) => item.description,
  (item: EmailNotificationConfigItem) => item.recipientLabel
];
const ACCESSEURS = {
  recipient: (item: EmailNotificationConfigItem) => item.recipientLabel,
  enabled: (item: EmailNotificationConfigItem) => item.enabled,
  event: (item: EmailNotificationConfigItem) => getEventGroupKey(item.key)
};

/** Un événement déclencheur unique (sans doublon par groupe). */
interface UniqueEventOption {
  eventGroupKey: string;
  label: string;
}

export function EmailNotificationsUnifiedPage() {
  const { message } = App.useApp();

  const { tenantId } = useParams<{ tenantId: string }>();
  const [items, setItems] = useState<EmailNotificationConfigItem[]>([]);
  const [loading, setLoading] = useState(true);
  // Échec du chargement : le toast disparaît et laisserait croire à une liste vide ; ce bloc reste et propose « Réessayer ».
  const [loadFailed, setLoadFailed] = useState(false);
  const [selectedEventGroup, setSelectedEventGroup] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [applyToOtherKeys, setApplyToOtherKeys] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();
  // Mêmes droits que l'API (écriture = TENANT_SETTINGS_EDIT). `permissions === null` une fois `ready` :
  // aucune restriction (administrateur d'agence, super-admin, échec réseau : le serveur tranche).
  // Avant `ready`, `permissions` vaut aussi `null` sans rien dire des droits : lecture seule tant que
  // la réponse n'est pas arrivée (contre-audit A5), sans afficher « Lecture seule » pour autant.
  const { permissions, ready } = useMyMenuAccess(tenantId);
  const canEdit = ready && (permissions === null || permissions.has('TENANT_SETTINGS_EDIT'));
  const showReadOnlyNotice = ready && !canEdit;

  const load = async () => {
    if (!tenantId) return;
    setLoading(true);
    try {
      const list = await emailNotificationConfigService.list(tenantId);
      setLoadFailed(false);
      setItems(list);
      setSelectedKey(null);
      setSelectedEventGroup(null);
      form.resetFields();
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

  const uniqueEvents = useMemo((): UniqueEventOption[] => {
    const seen = new Set<string>();
    const result: UniqueEventOption[] = [];
    for (const item of items) {
      const group = getEventGroupKey(item.key);
      if (!seen.has(group)) {
        seen.add(group);
        result.push({ eventGroupKey: group, label: item.label });
      }
    }
    return result;
  }, [items]);

  // Liste reçue en entier (57 lignes au plus) : recherche et critères en local, 20 par page.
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
    { key: 'enabled', type: 'boolean', label: t('Activer'), primary: true, tristate: true },
    {
      key: 'event',
      type: 'select',
      label: t('Événement déclencheur'),
      options: uniqueEvents.map(event => ({ value: event.eventGroupKey, label: event.label }))
    }
  ];
  const local = useLocalListSearch<EmailNotificationConfigItem>(items, {
    criteria,
    text: TEXTE_RECHERCHE,
    accessors: ACCESSEURS
  });

  const recipientsForSelectedEvent = useMemo(() => {
    if (!selectedEventGroup) return [];
    return items.filter(i => getEventGroupKey(i.key) === selectedEventGroup);
  }, [items, selectedEventGroup]);

  useEffect(() => {
    if (!selectedKey || items.length === 0) return;
    const item = items.find(i => i.key === selectedKey);
    if (item) {
      form.setFieldsValue({
        subjectOverride: item.subjectOverride ?? item.defaultSubject ?? '',
        bodyHtmlOverride: item.bodyHtmlOverride ?? item.defaultBodyHtml ?? ''
      });
    }
  }, [selectedKey, items]);

  const selectedItem = items.find(i => i.key === selectedKey) ?? null;
  const variablesForEvent = selectedKey ? (VARIABLES_BY_EVENT_KEY[selectedKey] ?? []) : [];
  const sameEventOtherItems =
    selectedKey && selectedEventGroup ? recipientsForSelectedEvent.filter(i => i.key !== selectedKey) : [];

  const handleSelectEvent = (eventGroupKey: string | null) => {
    setSelectedEventGroup(eventGroupKey);
    setSelectedKey(null);
    setApplyToOtherKeys([]);
    form.resetFields();
  };

  const handleSelectRecipient = (key: string) => {
    setSelectedKey(key);
    setApplyToOtherKeys([]);
    const item = items.find(i => i.key === key);
    if (item) {
      form.setFieldsValue({
        subjectOverride: item.subjectOverride ?? item.defaultSubject ?? '',
        bodyHtmlOverride: item.bodyHtmlOverride ?? item.defaultBodyHtml ?? ''
      });
    }
  };

  const handleToggleEnabled = async (key: string, enabled: boolean) => {
    if (!tenantId || !canEdit) return;
    try {
      await emailNotificationConfigService.update(tenantId, key, { enabled });
      setItems(prev => prev.map(i => (i.key === key ? { ...i, enabled } : i)));
      message.success(enabled ? t('Notification activée') : t('Notification désactivée'));
    } catch (e: unknown) {
      const err = e as { response?: { data?: { message?: string } } };
      message.error(err.response?.data?.message || t('Erreur'));
    }
  };

  const fillWithDefaultTemplate = () => {
    if (!canEdit || !selectedItem) return;
    form.setFieldsValue({
      subjectOverride: selectedItem.defaultSubject || '',
      bodyHtmlOverride: selectedItem.defaultBodyHtml || ''
    });
    message.info(t('Formulaire rempli avec le template par défaut. Vous pouvez modifier puis enregistrer.'));
  };

  const handleSaveTemplate = async () => {
    if (!canEdit || !tenantId || !selectedItem) return;
    try {
      const values = await form.validateFields();
      const payload: UpdateEmailNotificationPayload = {
        subjectOverride: values.subjectOverride?.trim() || null,
        bodyHtmlOverride: values.bodyHtmlOverride?.trim() || null
      };
      setSaving(true);
      await emailNotificationConfigService.update(tenantId, selectedItem.key, payload);
      const keysToUpdate = [selectedItem.key, ...applyToOtherKeys];
      for (const key of keysToUpdate) {
        if (key !== selectedItem.key) {
          await emailNotificationConfigService.update(tenantId, key, payload);
        }
      }
      setApplyToOtherKeys([]);
      message.success(
        keysToUpdate.length > 1
          ? t('Template enregistré pour {{length}} destinataire(s).', { length: keysToUpdate.length })
          : t('Template enregistré')
      );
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
    if (!canEdit || !tenantId || !selectedItem) return;
    try {
      await emailNotificationConfigService.reset(tenantId, selectedItem.key);
      message.success(t('Template réinitialisé'));
      form.setFieldsValue({
        subjectOverride: selectedItem.defaultSubject ?? '',
        bodyHtmlOverride: selectedItem.defaultBodyHtml ?? ''
      });
      load();
    } catch (e: unknown) {
      const err = e as { response?: { data?: { message?: string } } };
      message.error(err.response?.data?.message || t('Erreur'));
    }
  };

  const insertVariable = (variableName: string) => {
    if (!canEdit) return;
    const placeholder = getVariablePlaceholder(variableName);
    const body = form.getFieldValue('bodyHtmlOverride') ?? '';
    form.setFieldsValue({ bodyHtmlOverride: body + placeholder });
    // L'éditeur ne montre pas où le texte arrive : on le dit.
    message.info(t('Variable {{name}} ajoutée à la fin du corps.', { name: variableName }));
  };

  const columns = [
    {
      title: t('Événement déclencheur'),
      key: 'label',
      exportValue: (r: EmailNotificationConfigItem) => (r.description ? `${r.label} — ${r.description}` : r.label),
      render: (_: unknown, r: EmailNotificationConfigItem) => (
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
      width: 160,
      render: (val: string) => <Tag color="blue">{val}</Tag>
    },
    {
      title: t('Activer'),
      dataIndex: 'enabled',
      key: 'enabled',
      width: 90,
      exportValue: (record: EmailNotificationConfigItem) => record.enabled,
      render: (enabled: boolean, record: EmailNotificationConfigItem) => (
        <Switch
          checked={enabled}
          disabled={!canEdit}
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
      render: (_: unknown, record: EmailNotificationConfigItem) => (
        <Tooltip title={t('Modifier le template')}>
          <Button
            type="link"
            size="small"
            icon={<EditOutlined />}
            onClick={() => {
              setSelectedEventGroup(getEventGroupKey(record.key));
              setSelectedKey(record.key);
              form.setFieldsValue({
                subjectOverride: record.subjectOverride ?? record.defaultSubject ?? '',
                bodyHtmlOverride: record.bodyHtmlOverride ?? record.defaultBodyHtml ?? ''
              });
              setApplyToOtherKeys([]);
              const el = document.getElementById('email-notif-edit-section');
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
          <MailOutlined style={{ fontSize: 20, color: '#1890ff' }} />
          <Title level={4} style={{ margin: 0 }}>
            {t('Notifications email')}
          </Title>
        </Space>
        <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
          {t(
            "Gérez les événements déclencheurs et personnalisez les templates d'emails (sujet et corps). Les variables sont remplacées à l'envoi. Canal : Email uniquement."
          )}
        </Text>

        <Divider style={{ margin: '16px 0' }} />

        <div id="email-notif-edit-section">
          <Text strong style={{ display: 'block', marginBottom: 8 }}>
            <HelpSectionTitle
              title={t('Choisir un événement déclencheur')}
              helpId="communication.canaux.email.evenement"
            />
          </Text>
          {showReadOnlyNotice && (
            <Alert
              type="info"
              showIcon
              style={{ marginBottom: 16 }}
              message={t("Lecture seule : vous n'avez pas le droit de modifier ces modèles d'e-mail")}
            />
          )}
          <Select
            showSearch
            optionFilterProp="label"
            placeholder={t('Sélectionner un événement déclencheur')}
            value={selectedEventGroup ?? undefined}
            onChange={value => handleSelectEvent(value ?? null)}
            allowClear
            style={{ width: '100%', maxWidth: 480, marginBottom: 16 }}
            options={uniqueEvents.map(ev => ({
              value: ev.eventGroupKey,
              label: ev.label
            }))}
            loading={loading}
          />

          {selectedEventGroup && recipientsForSelectedEvent.length > 0 && (
            <>
              <div style={{ marginBottom: 16 }}>
                <Space align="center" style={{ marginBottom: 8 }}>
                  <UserOutlined style={{ color: '#1890ff' }} />
                  <Text strong>{t('Destinataires pour cet événement')}</Text>
                </Space>
                <Text type="secondary" style={{ display: 'block', marginBottom: 8, fontSize: 12 }}>
                  {t('Cliquez sur un destinataire pour afficher et modifier le template qui lui est envoyé.')}
                </Text>
                <Space size={8} wrap>
                  {recipientsForSelectedEvent.map(item => (
                    <Button
                      key={item.key}
                      type={selectedKey === item.key ? 'primary' : 'default'}
                      icon={<MailOutlined />}
                      onClick={() => handleSelectRecipient(item.key)}
                    >
                      {item.recipientLabel}
                    </Button>
                  ))}
                </Space>
              </div>

              {selectedItem && (
                <>
                  <Card size="small" style={{ marginBottom: 16, background: '#fafafa' }}>
                    <Text type="secondary">{selectedItem.description}</Text>
                    <br />
                    <Tag color="blue" style={{ marginTop: 6 }}>
                      {t('Template pour :')} {selectedItem.recipientLabel}
                    </Tag>
                    <HelpButton size="small" helpId="communication.canaux.email.modele" />
                  </Card>

                  <Collapse
                    defaultActiveKey={['default']}
                    style={{ marginBottom: 16 }}
                    items={[
                      {
                        key: 'default',
                        label: t('Template par défaut (modèle)'),
                        children: (
                          <div
                            style={{ background: '#fff', padding: 12, borderRadius: 8, border: '1px solid #f0f0f0' }}
                          >
                            <div style={{ marginBottom: 12 }}>
                              <Text type="secondary" style={{ fontSize: 12 }}>
                                {t('Sujet par défaut :')}
                              </Text>
                              <div
                                style={{ marginTop: 4, fontFamily: 'monospace', fontSize: 13, wordBreak: 'break-word' }}
                              >
                                {selectedItem.defaultSubject || '—'}
                              </div>
                            </div>
                            <div>
                              <Text type="secondary" style={{ fontSize: 12 }}>
                                {t('Corps HTML par défaut :')}
                              </Text>
                              <div style={{ marginTop: 4 }}>
                                <HtmlCodeEditor readOnly value={selectedItem.defaultBodyHtml || ''} minHeight={180} />
                              </div>
                            </div>
                            <Button
                              type="dashed"
                              size="small"
                              onClick={fillWithDefaultTemplate}
                              disabled={!canEdit}
                              style={{ marginTop: 8 }}
                            >
                              {t('Utiliser ce modèle dans les champs ci-dessous')}
                            </Button>
                          </div>
                        )
                      }
                    ]}
                  />

                  <Form form={form} layout="vertical" disabled={!canEdit}>
                    <Form.Item name="subjectOverride" label={t('Sujet personnalisé (vide = sujet par défaut)')}>
                      <Input placeholder={t('Ex : Nouveau ticket - {{variable}}', { variable: '{{ticketTitle}}' })} />
                    </Form.Item>
                    <Form.Item
                      name="bodyHtmlOverride"
                      label={t('Corps personnalisé HTML (vide = contenu par défaut)')}
                      extra={t('Utilisez les variables ci-dessous avec la syntaxe {{syntaxe}}.', {
                        syntaxe: '{{nomVariable}}'
                      })}
                    >
                      <HtmlCodeEditor
                        placeholder={t('<p>Bonjour {{variable}}, ...</p>', { variable: '{{contactName}}' })}
                        minHeight={280}
                        readOnly={!canEdit}
                      />
                    </Form.Item>

                    <div style={{ marginBottom: 16 }}>
                      <Space align="center" style={{ marginBottom: 8 }}>
                        <CodeOutlined />
                        <Text type="secondary" strong>
                          <HelpSectionTitle
                            title={t('Variables pour cet événement')}
                            helpId="communication.canaux.email.variables"
                          />
                        </Text>
                        <Text type="secondary" style={{ fontSize: 12 }}>
                          {t('Cliquez pour insérer dans le corps du template.')}
                        </Text>
                      </Space>
                      <Space size={[4, 4]} wrap>
                        {variablesForEvent.map(name => (
                          <VariableChip
                            key={name}
                            name={name}
                            onActivate={canEdit ? () => insertVariable(name) : undefined}
                          />
                        ))}
                      </Space>
                    </div>

                    {sameEventOtherItems.length > 0 && (
                      <div
                        style={{
                          marginBottom: 16,
                          padding: 12,
                          background: '#f6ffed',
                          border: '1px solid #b7eb8f',
                          borderRadius: 8
                        }}
                      >
                        <Space align="center" style={{ marginBottom: 8 }}>
                          <TeamOutlined style={{ color: '#52c41a' }} />
                          <Text strong>
                            <HelpSectionTitle
                              title={t("Appliquer ce template à d'autres destinataires")}
                              helpId="communication.canaux.email.appliquer"
                            />
                          </Text>
                        </Space>
                        <Text type="secondary" style={{ display: 'block', marginBottom: 8, fontSize: 12 }}>
                          {t(
                            'En enregistrant, appliquer le même sujet et le même corps aux destinataires cochés ci-dessous.'
                          )}
                        </Text>
                        <Checkbox.Group
                          value={applyToOtherKeys}
                          onChange={checked => setApplyToOtherKeys(checked as string[])}
                          options={sameEventOtherItems.map(i => ({
                            value: i.key,
                            label: i.recipientLabel
                          }))}
                        />
                      </div>
                    )}

                    <Space wrap>
                      <Button type="primary" onClick={handleSaveTemplate} loading={saving} disabled={!canEdit}>
                        {t('Enregistrer')}
                      </Button>
                      {/* Efface la personnalisation : on nomme le modèle touché et la conséquence. */}
                      <ConfirmAction
                        danger
                        title={t('Réinitialiser le modèle « {{label}} » pour {{recipient}} ?', {
                          label: selectedItem.label,
                          recipient: selectedItem.recipientLabel
                        })}
                        description={t(
                          'Votre sujet et votre corps personnalisés seront remplacés par le modèle par défaut.'
                        )}
                        okText={t('Réinitialiser')}
                        onConfirm={handleReset}
                        disabled={!canEdit}
                      >
                        <Button disabled={!canEdit}>{t('Réinitialiser au modèle par défaut')}</Button>
                      </ConfirmAction>
                    </Space>
                  </Form>
                </>
              )}

              {selectedEventGroup && !selectedKey && (
                <Card size="small" style={{ background: '#fafafa', textAlign: 'center', padding: 24 }}>
                  <Text type="secondary">
                    {t('Cliquez sur un destinataire ci-dessus pour afficher et modifier son template.')}
                  </Text>
                </Card>
              )}
            </>
          )}
        </div>
      </Card>

      <Card title={t('Liste des notifications email')}>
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
              helpId="communication.canaux.email.tableau"
              exportFilename={t('Liste des notifications email')}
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
