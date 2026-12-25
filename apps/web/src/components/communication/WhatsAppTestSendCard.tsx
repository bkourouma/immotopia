import React, { useState } from 'react';
import { App, Button, Card, Form, Input, Typography } from 'antd';
import { SendOutlined } from '@ant-design/icons';
import { ConfirmAction } from '../primitives';
import { whatsappNotificationConfigService } from '../../services/whatsapp-notification-config-service';
import { t } from '../../i18n/t';

const { Text } = Typography;

interface ApiError {
  response?: { data?: { message?: string } };
}

/** Envoi d'un message WhatsApp d'essai à un numéro saisi (envoi réel, donc confirmé). */
export function WhatsAppTestSendCard({ tenantId }: { tenantId: string }) {
  const { message } = App.useApp();
  const [to, setTo] = useState('');
  const [body, setBody] = useState(() => t('Ceci est un message de test.'));
  const [sending, setSending] = useState(false);
  const canSend = to.trim().length > 0 && body.trim().length > 0 && !sending;

  const send = async () => {
    setSending(true);
    try {
      await whatsappNotificationConfigService.sendTest(tenantId, { to: to.trim(), message: body.trim() });
      message.success(t('Message de test envoyé'));
    } catch (e: unknown) {
      message.error((e as ApiError).response?.data?.message || t("Erreur lors de l'envoi"));
    } finally {
      setSending(false);
    }
  };

  return (
    <Card title={t("Tester l'envoi WhatsApp")} style={{ marginBottom: 24 }}>
      <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
        {t('Un vrai message WhatsApp est envoyé au seul numéro saisi ci-dessous.')}
      </Text>
      <Form layout="vertical">
        <Form.Item
          label={t('Numéro de test')}
          htmlFor="whatsapp-test-to"
          extra={t("Saisissez le numéro au format international, avec l'indicatif du pays.")}
        >
          <Input id="whatsapp-test-to" type="tel" dir="ltr" value={to} onChange={e => setTo(e.target.value)} />
        </Form.Item>
        <Form.Item label={t('Message de test')} htmlFor="whatsapp-test-body">
          <Input.TextArea
            id="whatsapp-test-body"
            rows={3}
            maxLength={1500}
            showCount
            value={body}
            onChange={e => setBody(e.target.value)}
          />
        </Form.Item>
        <ConfirmAction
          title={t('Envoyer un message de test ?')}
          description={t('Le message partira tout de suite vers {{numero}}.', { numero: to.trim() })}
          okText={t('Envoyer')}
          onConfirm={send}
          disabled={!canSend}
        >
          <Button icon={<SendOutlined />} loading={sending} disabled={!canSend}>
            {t('Envoyer le test')}
          </Button>
        </ConfirmAction>
      </Form>
    </Card>
  );
}
