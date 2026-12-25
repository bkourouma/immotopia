import React, { useState } from 'react';
import { Alert, App, Button, Card, Typography } from 'antd';
import { UsergroupAddOutlined } from '@ant-design/icons';
import { ConfirmAction } from '../primitives';
import {
  whatsappNotificationConfigService,
  type SendWhatsappGroupInviteBulkResult
} from '../../services/whatsapp-notification-config-service';
import { t } from '../../i18n/t';

const { Text } = Typography;

/** Plafond d'une campagne : la valeur par défaut de l'API, envoyée explicitement. */
export const GROUP_INVITE_LIMIT = 300;

interface ApiError {
  response?: { data?: { message?: string } };
}

/**
 * Invitation au groupe WhatsApp envoyée à tous les contacts éligibles.
 * `force` n'est jamais envoyé : un contact déjà invité ne reçoit pas de doublon.
 */
export function WhatsAppGroupInviteCard({ tenantId, enabled }: { tenantId: string; enabled: boolean }) {
  const { message } = App.useApp();
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<SendWhatsappGroupInviteBulkResult | null>(null);

  const send = async () => {
    setSending(true);
    setResult(null);
    try {
      setResult(await whatsappNotificationConfigService.sendGroupInviteToAll(tenantId, { limit: GROUP_INVITE_LIMIT }));
    } catch (e: unknown) {
      message.error(
        (e as ApiError).response?.data?.message ||
          t('Pas de réponse : des invitations ont pu partir. Patientez quelques minutes avant de relancer.')
      );
    } finally {
      setSending(false);
    }
  };

  const recipients = t(
    "Recevront l'invitation : les contacts CRM de votre agence qui ont consenti à WhatsApp et ont un numéro (WhatsApp ou téléphone principal), dans la limite des {{limit}} plus récemment créés. Ceux déjà invités avec le lien actuel ne la reçoivent pas à nouveau.",
    { limit: GROUP_INVITE_LIMIT }
  );

  return (
    <Card title={t('Invitation au groupe WhatsApp')} style={{ marginBottom: 24 }}>
      <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
        {recipients}
      </Text>
      {!enabled && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          title={t("L'invitation au groupe est désactivée : activez-la dans la liste ci-dessous pour l'envoyer.")}
        />
      )}
      <ConfirmAction
        title={t("Envoyer l'invitation à tous les contacts éligibles ?")}
        description={<div style={{ maxWidth: 360 }}>{recipients}</div>}
        okText={t('Envoyer les invitations')}
        onConfirm={send}
        disabled={!enabled || sending}
      >
        <Button icon={<UsergroupAddOutlined />} loading={sending} disabled={!enabled}>
          {t('Inviter tous les contacts éligibles')}
        </Button>
      </ConfirmAction>
      {result && (
        <Alert
          type={result.failed > 0 ? 'warning' : 'success'}
          showIcon
          style={{ marginTop: 16 }}
          title={t(
            'Contacts traités : {{processed}}. Envoyées : {{sent}}, ignorées : {{skipped}}, échecs : {{failed}}.',
            {
              processed: result.processed,
              sent: result.sent,
              skipped: result.skipped,
              failed: result.failed
            }
          )}
        />
      )}
    </Card>
  );
}
