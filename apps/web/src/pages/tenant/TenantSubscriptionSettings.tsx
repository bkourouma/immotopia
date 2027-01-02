import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useLocation, useParams } from 'react-router-dom';
import {
  Alert,
  App,
  Button,
  Card,
  Descriptions,
  Form,
  Input,
  InputNumber,
  Progress,
  Select,
  Space,
  Typography
} from 'antd';
import { SendOutlined } from '@ant-design/icons';
import {
  getOwnEntitlements,
  type CapacityKeyCode,
  type TenantEntitlements
} from '../../services/subscription-v2-service';
import {
  createExtensionRequest,
  listExtensionOffers,
  listOwnExtensionRequests,
  type ExtensionOffer,
  type ExtensionRequest
} from '../../services/subscription-extras-service';
import { PersonalTierCard } from '../../components/personal-space/PersonalTierCard';
import { TenantInvoicesSection } from '../../components/subscription/TenantInvoicesSection';
import { AccountAccessReserved } from '../../components/subscription/AccountAccessReserved';
import { packLabel } from '../../components/subscription/pack-labels';
import { useMenuEntryAccess, useMyMenuAccess } from '../../hooks/useMenuAccess';
import { ASSET_USAGE_QUERY_KEY } from '../../services/personal-space-service';
import { useQueryClient } from '@tanstack/react-query';
import { StatusTag, Table } from '../../components/primitives';
import { formatFcfa } from '../../utils/crm-utils';
import { activeLocale } from '../../i18n/format';
import { t } from '../../i18n/t';
import { HelpSectionTitle } from '../../help';
import { AccessReadError, PageHeader, SkeletonDetail, StateBlock } from '../../components/primitives';

const { Text, Paragraph } = Typography;

// Fonctions et non constantes (comme `phaseLabels`) : un `t()` évalué à l'import resterait
// figé dans la langue active au chargement de la page (recette du 19/10 : anglais en arabe).
const capacityLabels = (): Record<CapacityKeyCode, string> => ({
  LOTS: t('Lots'),
  COPROPRIETES: t('Copropriétés'),
  CHANTIERS: t('Chantiers'),
  BIENS_DETENUS: t('Biens détenus'),
  ACTIFS: t('Nombre d’actifs'),
  PHOTOS_INVENTAIRE: t('Photos d’inventaire analysées (par mois)'),
  SIGNATURES_MENSUELLES: t('Signatures électroniques (par mois)')
});

// Fonction et non constante : un `t()` évalué à l'import resterait figé dans la langue
// active à ce moment-là (« Essai » restait en français après passage à l'anglais).
const phaseLabels = (): Record<
  string,
  { label: string; tone: 'neutral' | 'info' | 'success' | 'warning' | 'danger' }
> => ({
  NONE: { label: t('Aucun abonnement'), tone: 'neutral' },
  TRIAL: { label: t('Essai'), tone: 'info' },
  ACTIVE: { label: t('Actif'), tone: 'success' },
  GRACE: { label: t('Grâce'), tone: 'warning' },
  READ_ONLY: { label: t('Lecture seule'), tone: 'danger' }
});

const moduleLabels = (): Record<string, string> => ({
  MODULE_AGENCY: t('Agence'),
  MODULE_SYNDIC: t('Syndic'),
  MODULE_PROMOTER: t('Promoteur'),
  MODULE_PATRIMOINE: t('Patrimoine')
});

/** Packs de l'espace personnel : leur montée de palier revient sur cette page (`?paiement=`). */
const PERSONAL_PACKS = ['PARTICULIER_GRATUIT', 'PARTICULIER_PLUS'];

function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  return new Date(value).toLocaleDateString(activeLocale(), { year: 'numeric', month: 'long', day: 'numeric' });
}

function daysRemaining(value: string | null | undefined): number | null {
  if (!value) return null;
  const diff = new Date(value).getTime() - Date.now();
  return Math.max(0, Math.ceil(diff / (24 * 60 * 60 * 1000)));
}

const requestStatusLabels = (): Record<
  string,
  { label: string; tone: 'neutral' | 'info' | 'success' | 'warning' | 'danger' }
> => ({
  OPEN: { label: t('En attente'), tone: 'warning' },
  HANDLED: { label: t('Traitée'), tone: 'success' },
  DECLINED: { label: t('Refusée'), tone: 'neutral' }
});

/**
 * Offre d'une demande : nom traduit lu dans les offres chargées (l'API les traduit), sinon le
 * nom du catalogue renvoyé avec la demande, sinon le code ; « Autre demande » sans offre.
 */
function requestOfferName(request: ExtensionRequest, offers: ExtensionOffer[]): string {
  if (!request.catalogCode) return t('Autre demande');
  return offers.find(offer => offer.code === request.catalogCode)?.name ?? request.catalogName ?? request.catalogCode;
}

interface RequestValues {
  catalogCode?: string;
  quantity?: number;
  message: string;
}

/** Aide sous le sélecteur : description de l'offre et prix d'une unité (ou tarif à confirmer). */
function offerHelp(offer: ExtensionOffer | undefined): string | undefined {
  if (!offer) return undefined;
  const hasQuantity = Object.keys(offer.capacities).length > 0;
  const price = offer.isSellable
    ? hasQuantity
      ? t('{{price}} HT par mois et par unité', { price: formatFcfa(offer.monthlyPrice) })
      : t('{{price}} HT par mois', { price: formatFcfa(offer.monthlyPrice) })
    : t('Tarif à confirmer');
  return offer.description ? `${offer.description} — ${price}` : price;
}

/**
 * `/tenant/:tenantId/settings/abonnement` — abonnement vu par l'agence.
 *
 * Menu « Mon compte › Abonnement ». Formule et consommation en consultation
 * (les modifications passent par le super-admin) et demande d'extension
 * envoyée à ImmoTopia (`POST /api/tenants/:tenantId/subscription/extension-requests`,
 * notifiée par e-mail au super-admin et visible dans la fiche agence). Les
 * extensions proposées viennent du catalogue en base
 * (`GET …/subscription/extension-offers`). Les factures et le paiement en
 * ligne sont sur `/settings/facturation`.
 *
 * Retour de paiement : la passerelle revient ici (`?paiement=<code>`, adresse
 * commune à la montée de palier de l'espace personnel et aux factures
 * d'agence). Le palier personnel est suivi par `PersonalTierCard` ; pour une
 * agence, la page renvoie vers Facturation en gardant la requête.
 * Routes ouvertes à une agence en lecture seule.
 */
export const TenantSubscriptionSettings: React.FC = () => {
  const { tenantId } = useParams<{ tenantId: string }>();
  const location = useLocation();
  // Mêmes droits que l'API (TENANT_SETTINGS_VIEW) : sans eux, aucun appel et un état « Accès réservé ».
  const access = useMenuEntryAccess(tenantId, 'mon-compte-abonnement');
  const canView = access.ready && access.allowed;
  // Envoyer une demande d'extension = écriture (`TENANT_SETTINGS_EDIT` côté API).
  const { permissions, ready: permissionsReady } = useMyMenuAccess(tenantId);
  const canRequest = permissions === null || permissions.has('TENANT_SETTINGS_EDIT');
  const [entitlements, setEntitlements] = useState<TenantEntitlements | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [offers, setOffers] = useState<ExtensionOffer[]>([]);
  const [requests, setRequests] = useState<ExtensionRequest[]>([]);
  const [sending, setSending] = useState(false);
  const [requestForm] = Form.useForm<RequestValues>();
  const selectedCode = Form.useWatch('catalogCode', requestForm);
  const selectedOffer = offers.find(offer => offer.code === selectedCode);

  // Capacités sans rapport avec les packs (limite 0, aucune extension qui les ouvre) : masquées.
  const extensibleCapacities = useMemo(() => {
    const keys = new Set<string>();
    for (const offer of offers) {
      for (const [key, amount] of Object.entries(offer.capacities)) if ((amount ?? 0) > 0) keys.add(key);
    }
    return keys;
  }, [offers]);

  const loadEntitlements = useCallback(
    (fresh = false) => {
      if (!tenantId) return Promise.resolve();
      if (!fresh) setLoading(true);
      setError(null);
      return getOwnEntitlements(tenantId)
        .then(setEntitlements)
        .catch((err: any) => setError(err.response?.data?.message || t("Erreur lors du chargement de l'abonnement")))
        .finally(() => setLoading(false));
    },
    [tenantId]
  );

  useEffect(() => {
    if (!canView) return;
    loadEntitlements();
    if (tenantId) {
      listOwnExtensionRequests(tenantId)
        .then(setRequests)
        .catch(() => setRequests([]));
      listExtensionOffers(tenantId)
        .then(setOffers)
        .catch(() => setOffers([]));
    }
  }, [tenantId, loadEntitlements, canView]);

  // Offre pré-sélectionnée par `?offre=<code>` (ex. lien « Demander l'option » de l'AG en direct).
  const requestedOffer = new URLSearchParams(location.search).get('offre');
  useEffect(() => {
    if (requestedOffer && offers.some(offer => offer.code === requestedOffer)) {
      requestForm.setFieldValue('catalogCode', requestedOffer);
    }
  }, [requestedOffer, offers, requestForm]);

  // Offre sans capacité (option comme « AG en direct et visio ») : une seule unité, pas de quantité.
  const offerHasQuantity = !selectedOffer || Object.keys(selectedOffer.capacities).length > 0;

  const handleRequestExtension = async (values: RequestValues) => {
    if (!tenantId) return;
    setSending(true);
    try {
      const created = await createExtensionRequest(tenantId, {
        catalogCode: values.catalogCode ?? null,
        quantity: values.catalogCode ? (offerHasQuantity ? (values.quantity ?? 1) : 1) : null,
        message: values.message
      });
      setRequests(previous => [created, ...previous]);
      requestForm.resetFields();
      message.success(t("Demande envoyée à l'équipe ImmoTopia"));
    } catch (err: any) {
      message.error(err.response?.data?.message || t("Erreur lors de l'envoi de la demande"));
    } finally {
      setSending(false);
    }
  };

  if (access.ready && access.failed) {
    return (
      <Space direction="vertical" size="large" style={{ width: '100%' }}>
        <PageHeader title={t('Abonnement')} />
        <AccessReadError onRetry={access.retry} />
      </Space>
    );
  }

  if (access.ready && !access.allowed) {
    return (
      <Space direction="vertical" size="large" style={{ width: '100%' }}>
        <PageHeader title={t('Abonnement')} />
        <AccountAccessReserved />
      </Space>
    );
  }

  if (loading) {
    return (
      <div style={{ padding: 'var(--space-4)' }}>
        <SkeletonDetail aria-label={t("Chargement de l'abonnement")} />
      </div>
    );
  }

  // Retour de paiement d'une facture d'agence : suivi sur la page Facturation (requête conservée),
  // même si la lecture des droits a échoué (la page Facturation sait suivre une facture seule).
  const returningFromPayment = new URLSearchParams(location.search).has('paiement');
  const isPersonalSpace = (entitlements?.packs ?? []).some(pack => PERSONAL_PACKS.includes(pack));
  if (tenantId && returningFromPayment && !isPersonalSpace) {
    return <Navigate to={`/tenant/${tenantId}/settings/facturation${location.search}`} replace />;
  }

  if (error) {
    return (
      <StateBlock
        variant="error"
        description={error}
        actions={[{ label: t('Réessayer'), onClick: () => void loadEntitlements(), primary: true }]}
      />
    );
  }

  if (!entitlements || entitlements.phase === 'NONE') {
    return (
      <Space direction="vertical" size="large" style={{ width: '100%' }}>
        <PageHeader title={t('Abonnement')} />
        <Alert type="info" showIcon message={t("Cette agence n'a pas encore d'abonnement.")} />
      </Space>
    );
  }

  const phaseInfo = phaseLabels()[entitlements.phase] ?? phaseLabels().NONE;
  const trialDays = entitlements.phase === 'TRIAL' ? daysRemaining(entitlements.trialEndsAt) : null;
  const visibleCapacities = (Object.keys(entitlements.capacities) as CapacityKeyCode[]).filter(
    key => entitlements.capacities[key].limit > 0 || extensibleCapacities.has(key)
  );

  return (
    <Space direction="vertical" size="large" style={{ width: '100%' }}>
      <PageHeader
        title={t('Abonnement')}
        subtitle={t('Les modifications de la formule passent par l’équipe ImmoTopia.')}
      />

      {entitlements.manualReadOnlyReason ? (
        <Alert
          type="error"
          showIcon
          message={t('Compte en lecture seule')}
          description={t('Décidée par ImmoTopia. Motif : {{value}}', { value: entitlements.manualReadOnlyReason })}
        />
      ) : (
        entitlements.readOnly && (
          <Alert
            type="warning"
            showIcon
            message={t('Compte en lecture seule')}
            description={
              <>
                {t('Réglez la facture en attente pour retrouver l’accès complet.')}{' '}
                <Link to={`/tenant/${tenantId}/settings/facturation`}>{t('Aller à la facturation')}</Link>
              </>
            }
          />
        )
      )}

      <Card title={<HelpSectionTitle title={t('Formule')} helpId="administration.agence.abonnement.formule" />}>
        <Descriptions column={{ xs: 1, sm: 2 }} size="small">
          <Descriptions.Item label={t('Statut')}>
            <StatusTag status={entitlements.phase} tone={phaseInfo.tone} label={phaseInfo.label} />
          </Descriptions.Item>
          <Descriptions.Item label={t('Cycle de facturation')}>
            {entitlements.billingCycle === 'ANNUAL' ? t('Annuel (11 mois facturés)') : t('Mensuel')}
          </Descriptions.Item>
          <Descriptions.Item label={t('Packs')}>
            {entitlements.packs.length > 0 ? entitlements.packs.map(packLabel).join(', ') : t('Aucun')}
          </Descriptions.Item>
          <Descriptions.Item label={t('Période en cours')}>
            {formatDate(entitlements.currentPeriodStart)} — {formatDate(entitlements.currentPeriodEnd)}
          </Descriptions.Item>
          {entitlements.phase === 'TRIAL' && (
            <Descriptions.Item label={t("Jours d'essai restants")}>
              {trialDays !== null ? t('{{value}} jour(s)', { value: trialDays }) : '—'}
            </Descriptions.Item>
          )}
        </Descriptions>
      </Card>

      {/* Palier de l'espace personnel seulement : pour une agence, la route d'usage répond 403. */}
      {tenantId && isPersonalSpace && (
        <PersonalTierCard tenantId={tenantId} onConfirmed={() => loadEntitlements(true)} />
      )}

      <Card
        title={<HelpSectionTitle title={t('Consommation')} helpId="administration.agence.abonnement.consommation" />}
      >
        <Space size="large" wrap style={{ width: '100%' }}>
          {visibleCapacities.map(key => {
            const capacity = entitlements.capacities[key];
            const percent =
              capacity.limit > 0
                ? Math.min(100, Math.round((capacity.used / capacity.limit) * 100))
                : capacity.used > 0
                  ? 100
                  : 0;
            return (
              <div key={key} style={{ width: 220 }}>
                <Text strong>{capacityLabels()[key]}</Text>
                <Progress
                  percent={percent}
                  status={percent >= 100 ? 'exception' : 'normal'}
                  strokeColor={
                    percent >= 100
                      ? 'var(--color-error-text)'
                      : percent >= 80
                        ? 'var(--color-warning-text)'
                        : 'var(--color-success-text)'
                  }
                  format={() => `${capacity.used} / ${capacity.limit}`}
                />
              </div>
            );
          })}
        </Space>
      </Card>

      <Card title={<HelpSectionTitle title={t('Modules')} helpId="administration.agence.abonnement.modules" />}>
        <Space wrap>
          {entitlements.modules.length > 0 ? (
            entitlements.modules.map(key => <StatusTag key={key} status="ACTIVE" label={moduleLabels()[key] ?? key} />)
          ) : (
            <Text type="secondary">{t('Aucun module ouvert')}</Text>
          )}
        </Space>
      </Card>

      {/* Espace personnel : ses factures restent aussi ici, où revient la passerelle
          (`?paiement=`) ; le statut d'une facture payée y est suivi comme avant. */}
      {tenantId && isPersonalSpace && (
        <TenantInvoicesSection
          tenantId={tenantId}
          onPaid={() => {
            loadEntitlements(true);
            queryClient.invalidateQueries({ queryKey: [ASSET_USAGE_QUERY_KEY] });
          }}
        />
      )}

      <Card
        title={
          <HelpSectionTitle title={t('Demander une extension')} helpId="administration.agence.abonnement.extension" />
        }
      >
        <Paragraph type="secondary">
          {t("Besoin de plus de capacité ? Envoyez une demande à l'équipe ImmoTopia.")}
        </Paragraph>
        <Form
          form={requestForm}
          layout="vertical"
          disabled={!canRequest}
          onFinish={handleRequestExtension}
          style={{ maxWidth: 560 }}
        >
          <Form.Item
            label={t('Offre souhaitée')}
            name="catalogCode"
            extra={
              offers.length === 0
                ? t('Aucune extension disponible pour vos packs, décrivez votre besoin')
                : offerHelp(selectedOffer)
            }
          >
            <Select
              allowClear
              placeholder={t('Autre demande')}
              options={offers.map(offer => ({ value: offer.code, label: offer.name }))}
            />
          </Form.Item>
          {offerHasQuantity && (
            <Form.Item label={t('Quantité')} name="quantity">
              <InputNumber<number> min={1} max={1000} style={{ width: '100%' }} />
            </Form.Item>
          )}
          <Form.Item
            label={t('Votre demande')}
            name="message"
            rules={[{ required: true, min: 3, message: t('Décrivez votre demande.') }]}
          >
            <Input.TextArea rows={3} maxLength={2000} />
          </Form.Item>
          {permissionsReady &&
            (canRequest ? (
              <Button type="primary" htmlType="submit" icon={<SendOutlined />} loading={sending}>
                {t('Envoyer la demande')}
              </Button>
            ) : (
              <Text type="secondary">{t("Demande réservée à l'administrateur de l'agence")}</Text>
            ))}
        </Form>
        {requests.length > 0 && (
          <Table<ExtensionRequest>
            helpId="administration.agence.abonnement.extension.demandes"
            exportFilename={t('Mes demandes')}
            style={{ marginBlockStart: 'var(--space-4)' }}
            rowKey="id"
            size="small"
            pagination={{ defaultPageSize: 10, hideOnSinglePage: true }}
            dataSource={requests}
            aria-label={t('Mes demandes')}
            columns={[
              { title: t('Date'), dataIndex: 'createdAt', key: 'createdAt', render: (v: string) => formatDate(v) },
              {
                title: t('Offre'),
                key: 'offer',
                render: (_: unknown, request: ExtensionRequest) => requestOfferName(request, offers)
              },
              {
                title: t('Quantité'),
                dataIndex: 'quantity',
                key: 'quantity',
                align: 'end',
                render: (quantity: number | null) => quantity ?? '—'
              },
              { title: t('Demande'), dataIndex: 'message', key: 'message' },
              {
                title: t('Statut'),
                dataIndex: 'status',
                key: 'status',
                render: (status: string) => {
                  const info = requestStatusLabels()[status];
                  return <StatusTag status={status} tone={info?.tone} label={info?.label} />;
                }
              }
            ]}
          />
        )}
      </Card>
    </Space>
  );
};
