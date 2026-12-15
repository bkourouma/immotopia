import React, { useState, useEffect, useContext, useRef } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { App, Button, Card, Tag, Tabs, Select, Descriptions, Space, Row, Col, Typography } from 'antd';
import {
  EditOutlined,
  FileTextOutlined,
  CalendarOutlined,
  DollarOutlined,
  CreditCardOutlined,
  SafetyOutlined,
  HistoryOutlined,
  FileSearchOutlined,
  BankOutlined,
  LogoutOutlined,
  NotificationOutlined,
  AuditOutlined,
  PaperClipOutlined
} from '@ant-design/icons';
import { getLease, RentalLease, RentalLeaseStatus, updateLeaseStatus } from '../../services/rental-service';
import { getContact } from '../../services/crm-service';
import { formatMontantLocatif } from '../../lib/rental-labels';
import { queryKey } from '../../lib/query-keys';
import { PropertyTransactionMode } from '../../types/property-types';
import { Installments } from './Installments';
import { Payments } from './Payments';
import { Penalties } from './Penalties';
import { Deposits } from './Deposits';
import { Documents } from './Documents';
import { LeaseManagementTermsCard } from '../../components/rental/LeaseManagementTermsCard';
import { LeaseLifecyclePanel } from '../../components/rental/LeaseLifecyclePanel';
import { LeaseInspectionsPanel } from '../../components/rental/inspections/LeaseInspectionsPanel';
import { SignaturesPanel } from '../../components/signature/SignaturesPanel';
import type { SignerInput } from '../../types/signature-types';
import { LeaseDirectDebitPanel } from '../../components/rental/direct-debit/LeaseDirectDebitPanel';
import { LeaseEndingTab } from '../../components/rental/lease-endings/LeaseEndingTab';
import { LeaseNoticesTab } from '../../components/rental/lease-endings/LeaseNoticesTab';
import { LeaseExitTab } from '../../components/rental/lease-endings/LeaseExitTab';
import { LeaseLegalCasesTab } from '../../components/rental/lease-endings/LeaseLegalCasesTab';
import { LeaseAttachmentsPanel } from '../../components/rental/lease-endings/LeaseAttachmentsPanel';
import { OccupancyIndemnityCard } from '../../components/rental/lease-endings/OccupancyIndemnityCard';
import { EarlyRelistingCard } from '../../components/rental/lease-endings/EarlyRelistingCard';
import { LeaseClosureBanner } from '../../components/rental/lease-endings/LeaseClosureBanner';
import { useMyMenuAccess } from '../../hooks/useMenuAccess';
import { HelpButton, HelpSectionTitle } from '../../help';
import { PageHeader } from '../../components/primitives/PageHeader';
import { StateBlock } from '../../components/primitives/StateBlock';
import { SkeletonDetail } from '../../components/primitives/Skeleton';
import { useConfirmAction } from '../../components/primitives/ConfirmAction';
import { t as translate } from '../../i18n/t';
import { LEASE_TAB_PARAM, defaultLeaseTab, resolveLeaseTab, withLeaseTab, withTabLifecycle } from './lease-detail-tabs';

import { activeLocale } from '../../i18n/format';
const { Text } = Typography;

/**
 * Paramètres d'URL propres à la liste d'un onglet (filtres, page, tri). Chaque
 * onglet a les siens : sans remise à zéro, le statut d'échéance `OVERDUE` de
 * l'onglet Échéances partait à la liste des paiements (BUG-2026-11-03-010).
 */
const PARAMS_PROPRES_A_UN_ONGLET = ['status', 'overdue', 'renterClientId', 'page', 'limit', 'sort'];

/** Paramètre d'URL de l'onglet principal de la fiche (Échéances, Paiements, Documents…). */
const ONGLET_PRINCIPAL_PARAM = 'tab';

export const LeaseDetailPage: React.FC = () => {
  const { message } = App.useApp();
  const confirmer = useConfirmAction();

  const { tenantId, leaseId } = useParams<{ tenantId: string; leaseId: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { permissions, ready } = useMyMenuAccess(tenantId);
  // Modifier le bail et changer son statut exigent RENTAL_LEASES_EDIT (BUG-2026-11-03-011).
  // Un bail clos (spec 053) est en lecture seule : aucune écriture, même avec le droit.
  const peutModifierDroit = ready && (permissions === null || permissions.has('RENTAL_LEASES_EDIT'));
  const peutVoirContentieux = ready && (permissions === null || permissions.has('RENTAL_LITIGATION_VIEW'));
  const peutVoirPrelevements = ready && (permissions === null || permissions.has('RENTAL_DIRECT_DEBIT_VIEW'));

  // L'onglet principal actif vit dans l'URL (`tab`) : il survit au rechargement
  // (BUG-2026-11-04-041). Il n'est pas dans PARAMS_PROPRES_A_UN_ONGLET, donc la
  // remise à zéro des paramètres d'un onglet ne le retire pas.
  // L'onglet affiché est DÉRIVÉ de l'URL (liens `?tab=documents`, Précédent,
  // Suivant, autre bail sans `tab`) : aucun état local à resynchroniser.
  const handleTabChange = (cle: string, affiche: string) => {
    // Appui sur l'onglet déjà affiché (même absent de l'URL) : ses filtres
    // reçus par lien (ex. `status=OVERDUE`, `onglet=declarations`) restent.
    if (affiche === cle) return;
    const next = withLeaseTab(searchParams, cle);
    PARAMS_PROPRES_A_UN_ONGLET.forEach(key => next.delete(key));
    // `tab` reste accepté pour les anciens liens partagés ; `onglet` est la clé actuelle.
    next.set(ONGLET_PRINCIPAL_PARAM, cle);
    setSearchParams(next, { replace: true });
  };
  const activeTab = searchParams.get(ONGLET_PRINCIPAL_PARAM) ?? searchParams.get(LEASE_TAB_PARAM);
  const [lease, setLease] = useState<RentalLease | null>(null);
  const bailClos = Boolean(lease?.closed_at);
  const peutModifier = peutModifierDroit && !bailClos;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [contactNameById, setContactNameById] = useState<Record<string, string>>({});

  useEffect(() => {
    if (tenantId && leaseId) {
      loadLease();
    }
  }, [tenantId, leaseId]);

  useEffect(() => {
    const loadMissingContactNames = async () => {
      if (!tenantId || !lease) return;

      const candidates = [
        { id: lease.primaryRenter?.crmContactId, currentName: lease.primaryRenter?.user?.fullName },
        { id: lease.ownerClient?.crmContactId, currentName: lease.ownerClient?.user?.fullName }
      ]
        .filter(item => Boolean(item.id))
        .filter(item => !item.currentName?.trim())
        .filter(item => !contactNameById[item.id as string])
        .map(item => ({ id: item.id as string }));

      if (candidates.length === 0) return;

      const entries = await Promise.all(
        candidates.map(async ({ id }) => {
          try {
            const response = await getContact(tenantId, id);
            const firstName = response.data?.firstName?.trim() || '';
            const lastName = response.data?.lastName?.trim() || '';
            const fullName = `${firstName} ${lastName}`.trim();
            return [id, fullName || 'Contact'] as const;
          } catch {
            return [id, 'Contact'] as const;
          }
        })
      );

      setContactNameById(prev => ({ ...prev, ...Object.fromEntries(entries) }));
    };

    loadMissingContactNames();
  }, [tenantId, lease, contactNameById]);

  /**
   * Relit le bail sans passer par l'état de chargement : après une révision
   * ou une résiliation, l'en-tête doit refléter le nouveau loyer ou la
   * nouvelle fin, sans que la page se vide et renvoie au premier onglet.
   */
  const refreshLease = async () => {
    if (!tenantId || !leaseId) return;
    try {
      const response = await getLease(tenantId, leaseId);
      if (response.success) setLease(response.data);
    } catch {
      // L'onglet a déjà affiché son propre résultat : un échec de relecture
      // laisse simplement l'en-tête tel qu'il était.
    }
  };

  // L'annonce « bientôt disponible » (EarlyRelistingCard) n'a pas de rappel : elle
  // invalide le cache après chaque écriture. On relit le bail quand sa lecture
  // propre se renouvelle, pour que l'en-tête suive. Contexte absent (tests) : rien.
  const queryClient = useContext(QueryClientContext);
  const refreshLeaseRef = useRef(refreshLease);
  refreshLeaseRef.current = refreshLease;
  useEffect(() => {
    if (!queryClient || !tenantId || !leaseId) return undefined;
    const watched = JSON.stringify(queryKey('leases', tenantId, { leaseId, view: 'early-relisting' }));
    return queryClient.getQueryCache().subscribe(event => {
      if (
        event.type === 'updated' &&
        event.action.type === 'success' &&
        event.query.state.dataUpdateCount > 1 &&
        JSON.stringify(event.query.queryKey) === watched
      ) {
        void refreshLeaseRef.current();
      }
    });
  }, [queryClient, tenantId, leaseId]);

  const loadLease = async () => {
    if (!tenantId || !leaseId) return;
    setLoading(true);
    setError(null);
    try {
      const response = await getLease(tenantId, leaseId);
      if (response.success) {
        setLease(response.data);
      } else {
        setError(translate('Erreur lors du chargement du bail'));
      }
    } catch (err: any) {
      setError(err.response?.data?.message || translate('Erreur lors du chargement du bail'));
    } finally {
      setLoading(false);
    }
  };

  const handleStatusChange = async (newStatus: RentalLeaseStatus) => {
    if (!tenantId || !leaseId) return;
    try {
      await updateLeaseStatus(tenantId, leaseId, newStatus);
      message.success(translate('Statut mis à jour avec succès'));
      loadLease();
    } catch (err: any) {
      // Le refus n'est pas une erreur de chargement : la fiche reste affichée
      // (BUG-2026-11-03-019), le message de l'API est montré en toast.
      const errorMsg = err.response?.data?.message || translate('Erreur lors de la mise à jour du statut');
      message.error(errorMsg);
    }
  };

  /**
   * Terminer ou annuler un bail est un geste lourd : on le confirme en nommant
   * le bail et la conséquence. Les autres statuts s'appliquent directement.
   */
  const demanderChangementStatut = (newStatus: RentalLeaseStatus) => {
    if (newStatus !== 'ENDED' && newStatus !== 'CANCELED') {
      void handleStatusChange(newStatus);
      return;
    }
    const numero = lease?.lease_number ?? '';
    confirmer({
      title:
        newStatus === 'ENDED'
          ? translate('Marquer le bail {{numero}} comme terminé ?', { numero })
          : translate('Annuler le bail {{numero}} ?', { numero }),
      description: translate('Le statut du bail changera. Vous pourrez le modifier de nouveau depuis cette fiche.'),
      okText: newStatus === 'ENDED' ? translate('Marquer comme terminé') : translate('Annuler le bail'),
      cancelText: translate('Garder le statut actuel'),
      danger: true,
      onConfirm: () => handleStatusChange(newStatus)
    });
  };

  const getStatusTag = (status: RentalLeaseStatus) => {
    const statusMap: Record<RentalLeaseStatus, { label: string; color: string }> = {
      DRAFT: { label: translate('Brouillon'), color: 'default' },
      ACTIVE: { label: translate('Actif'), color: 'success' },
      SUSPENDED: { label: translate('Suspendu'), color: 'warning' },
      ENDED: { label: translate('Terminé'), color: 'default' },
      CANCELED: { label: translate('Annulé'), color: 'error' }
    };
    const config = statusMap[status] || { label: status, color: 'default' };
    return <Tag color={config.color}>{config.label}</Tag>;
  };

  const formatDate = (dateString: string | null | undefined) => {
    if (!dateString) return '-';
    return new Date(dateString).toLocaleDateString(activeLocale());
  };

  const formatCurrency = (amount: number, currency: string = 'FCFA') => formatMontantLocatif(amount, currency);

  const formatPenaltyRate = (rate: number | string | null | undefined): string => {
    // Convert to number if it's a string or handle null/undefined
    if (rate === null || rate === undefined) {
      return '0.00';
    }

    const numRate = typeof rate === 'string' ? parseFloat(rate) : Number(rate);

    // Check if it's a valid number
    if (isNaN(numRate)) {
      return '0.00';
    }

    // L'API stocke un pourcentage (2 = 2 %, 0,5 = 0,5 %), cf. rental-penalty-service :
    // aucune conversion. Multiplier par 100 sous 1 affichait 0,5 % en « 50.00 % »
    // (BUG-2026-11-03-017).
    return numRate.toFixed(2);
  };

  if (loading) {
    return <SkeletonDetail aria-label={translate('Chargement du bail')} />;
  }

  if (error || !lease) {
    return (
      <StateBlock
        variant="error"
        title={translate('Bail non chargé')}
        description={error || translate('Bail non trouvé')}
        actions={[
          { label: translate('Réessayer'), onClick: () => void loadLease(), primary: true },
          { label: translate('Retour aux baux'), onClick: () => navigate(`/tenant/${tenantId}/rental/leases`) }
        ]}
      />
    );
  }

  const modes = lease.property?.transactionModes ?? [];
  const isSaleOnly =
    modes.includes(PropertyTransactionMode.SALE) &&
    !modes.includes(PropertyTransactionMode.RENTAL) &&
    !modes.includes(PropertyTransactionMode.SHORT_TERM);
  const renterDisplayName =
    lease.primaryRenter?.user?.fullName?.trim() ||
    (lease.primaryRenter?.crmContactId ? contactNameById[lease.primaryRenter.crmContactId] : '') ||
    '-';
  const ownerDisplayName =
    lease.ownerClient?.user?.fullName?.trim() ||
    (lease.ownerClient?.crmContactId ? contactNameById[lease.ownerClient.crmContactId] : '') ||
    '-';

  // Signataires proposés à l'envoi du bail : locataire, co-locataires (nom à saisir), bailleur.
  const signatureSigners: SignerInput[] = [
    {
      role: 'LOCATAIRE',
      fullName: renterDisplayName === '-' ? '' : renterDisplayName,
      channel: 'EMAIL',
      contact: lease.primaryRenter?.user?.email ?? '',
      contactId: lease.primaryRenter?.crmContactId
    },
    ...(lease.coRenters ?? []).map(() => ({
      role: 'CO_LOCATAIRE',
      fullName: '',
      channel: 'EMAIL' as const,
      contact: ''
    })),
    {
      role: 'BAILLEUR',
      fullName: ownerDisplayName === '-' ? '' : ownerDisplayName,
      channel: 'EMAIL',
      contact: lease.ownerClient?.user?.email ?? '',
      contactId: lease.ownerClient?.crmContactId
    }
  ];

  return (
    <>
      <Space direction="vertical" size="large" style={{ width: '100%' }}>
        <PageHeader
          title={`${translate('Bail')} ${lease.lease_number}`}
          subtitle={
            <Space size="small">
              {getStatusTag(lease.status)}
              <span>{translate('Détails du bail de location')}</span>
            </Space>
          }
          breadcrumbs={[
            { label: translate('Baux'), to: `/tenant/${tenantId}/rental/leases` },
            { label: lease.lease_number }
          ]}
          extra={
            <Select
              showSearch
              optionFilterProp="children"
              aria-label={translate('Statut du bail')}
              value={lease.status}
              onChange={value => demanderChangementStatut(value as RentalLeaseStatus)}
              style={{ width: 180 }}
              disabled={!peutModifier}
            >
              <Select.Option value="DRAFT">{translate('Brouillon')}</Select.Option>
              <Select.Option value="ACTIVE">{translate('Actif')}</Select.Option>
              <Select.Option value="SUSPENDED">{translate('Suspendu')}</Select.Option>
              <Select.Option value="ENDED">{translate('Terminé')}</Select.Option>
              <Select.Option value="CANCELED">{translate('Annulé')}</Select.Option>
            </Select>
          }
          primaryAction={
            peutModifier
              ? {
                  label: translate('Modifier'),
                  icon: <EditOutlined />,
                  onClick: () => navigate(`/tenant/${tenantId}/rental/leases/${leaseId}/edit`)
                }
              : undefined
          }
        />

        <LeaseClosureBanner lease={lease} onChanged={() => void refreshLease()} />

        <Row gutter={[16, 16]}>
          <Col xs={24} md={12}>
            <Card
              title={
                <Space>
                  <FileTextOutlined />
                  <HelpSectionTitle title={translate('Informations générales')} helpId="locatif.baux.fiche.identite" />
                </Space>
              }
            >
              <Descriptions column={1} bordered size="small">
                <Descriptions.Item label={translate('Numéro de bail')}>{lease.lease_number}</Descriptions.Item>
                <Descriptions.Item label={translate('Statut')}>{getStatusTag(lease.status)}</Descriptions.Item>
                <Descriptions.Item label={translate('Propriété')}>
                  {lease.property?.internalReference || '-'}
                  {lease.property?.title && ` - ${lease.property.title}`}
                  {lease.property?.address && ` - ${lease.property.address}`}
                </Descriptions.Item>
                <Descriptions.Item label={translate('Locataire principal')}>
                  {lease.primaryRenter?.crmContactId ? (
                    <Button
                      type="link"
                      onClick={() =>
                        navigate(`/tenant/${tenantId}/crm/contacts/${lease.primaryRenter?.crmContactId}/edit`)
                      }
                      style={{ padding: 0 }}
                    >
                      {renterDisplayName}
                    </Button>
                  ) : (
                    <span>{renterDisplayName}</span>
                  )}
                </Descriptions.Item>
                <Descriptions.Item label={translate('Propriétaire')}>
                  {lease.ownerClient ? (
                    lease.ownerClient.crmContactId ? (
                      <Button
                        type="link"
                        onClick={() =>
                          navigate(`/tenant/${tenantId}/crm/contacts/${lease.ownerClient?.crmContactId}/edit`)
                        }
                        style={{ padding: 0 }}
                      >
                        {ownerDisplayName}
                      </Button>
                    ) : (
                      <span>{ownerDisplayName}</span>
                    )
                  ) : (
                    <Text type="secondary">{translate('Non renseigné')}</Text>
                  )}
                </Descriptions.Item>
              </Descriptions>
            </Card>
          </Col>

          <Col xs={24} md={12}>
            <Card
              title={
                <Space>
                  <CalendarOutlined />
                  <span>{translate('Dates')}</span>
                </Space>
              }
            >
              <Descriptions column={1} bordered size="small">
                <Descriptions.Item label={translate('Date de début')}>{formatDate(lease.start_date)}</Descriptions.Item>
                <Descriptions.Item label={translate('Date de fin')}>{formatDate(lease.end_date)}</Descriptions.Item>
                <Descriptions.Item label={translate("Date d'emménagement")}>
                  {formatDate(lease.move_in_date)}
                </Descriptions.Item>
                <Descriptions.Item label={translate('Date de déménagement')}>
                  {formatDate(lease.move_out_date)}
                </Descriptions.Item>
              </Descriptions>
            </Card>
          </Col>

          {!isSaleOnly && (
            <Col xs={24} md={12}>
              <Card
                title={
                  <Space>
                    <DollarOutlined />
                    <HelpSectionTitle title={translate('Financier')} helpId="locatif.baux.fiche.financier" />
                  </Space>
                }
              >
                <Descriptions column={1} bordered size="small">
                  <Descriptions.Item label={translate('Loyer')}>
                    {formatCurrency(lease.rent_amount, lease.currency)}
                  </Descriptions.Item>
                  <Descriptions.Item label={translate('Charges de service')}>
                    {formatCurrency(lease.service_charge_amount, lease.currency)}
                  </Descriptions.Item>
                  <Descriptions.Item label={translate('Dépôt de garantie')}>
                    {formatCurrency(lease.security_deposit_amount, lease.currency)}
                  </Descriptions.Item>
                  <Descriptions.Item label={translate('Fréquence de facturation')}>
                    {lease.billing_frequency === 'MONTHLY' && translate('Mensuel')}
                    {lease.billing_frequency === 'QUARTERLY' && translate('Trimestriel')}
                    {lease.billing_frequency === 'SEMIANNUAL' && translate('Semestriel')}
                    {lease.billing_frequency === 'ANNUAL' && translate('Annuel')}
                  </Descriptions.Item>
                  <Descriptions.Item label={translate("Jour d'échéance")}>
                    {translate('Le')} {lease.due_day_of_month} {translate('de chaque mois')}
                  </Descriptions.Item>
                </Descriptions>
              </Card>
            </Col>
          )}

          {!isSaleOnly && tenantId && leaseId && (
            <Col xs={24} md={12}>
              <LeaseManagementTermsCard tenantId={tenantId} leaseId={leaseId} />
            </Col>
          )}

          {!isSaleOnly && (
            <Col xs={24} md={12}>
              <Card
                title={
                  <Space>
                    <SafetyOutlined />
                    <HelpSectionTitle title={translate('Pénalités de retard')} helpId="locatif.baux.fiche.penalites" />
                  </Space>
                }
              >
                <Descriptions column={1} bordered size="small">
                  <Descriptions.Item label={translate('Jours de grâce')}>
                    {lease.penalty_grace_days > 0 ? (
                      <>
                        {lease.penalty_grace_days}{' '}
                        {lease.penalty_grace_days > 1 ? translate('jours') : translate('jour')}
                        <br />
                        <Text type="secondary" style={{ fontSize: '12px' }}>
                          {translate('Les pénalités seront appliquées après')} {lease.penalty_grace_days}{' '}
                          {lease.penalty_grace_days > 1 ? translate('jours') : translate('jour')}{' '}
                          {translate('de retard')}
                        </Text>
                      </>
                    ) : (
                      translate('Aucun')
                    )}
                  </Descriptions.Item>
                  <Descriptions.Item label={translate('Mode de pénalité')}>
                    {lease.penalty_mode === 'PERCENT_OF_BALANCE' && translate('Pourcentage du solde')}
                    {lease.penalty_mode === 'FIXED_AMOUNT' && translate('Montant fixe')}
                    {lease.penalty_mode === 'PERCENT_OF_RENT' && translate('Pourcentage du loyer')}
                  </Descriptions.Item>
                  {lease.penalty_mode === 'PERCENT_OF_BALANCE' && (
                    <>
                      <Descriptions.Item label={translate('Taux de pénalité')}>
                        {formatPenaltyRate(lease.penalty_rate)}%
                        <br />
                        <Text type="secondary" style={{ fontSize: '12px' }}>
                          {translate('Appliqué sur le solde impayé')}
                        </Text>
                      </Descriptions.Item>
                      {lease.penalty_cap_amount && lease.penalty_cap_amount > 0 && (
                        <Descriptions.Item label={translate('Montant maximum de pénalité')}>
                          {formatCurrency(lease.penalty_cap_amount, lease.currency)}
                          <br />
                          <Text type="secondary" style={{ fontSize: '12px' }}>
                            {translate('La pénalité ne dépassera pas ce montant')}
                          </Text>
                        </Descriptions.Item>
                      )}
                    </>
                  )}
                  {lease.penalty_mode === 'FIXED_AMOUNT' && (
                    <Descriptions.Item label={translate('Montant fixe de pénalité')}>
                      {formatCurrency(lease.penalty_fixed_amount, lease.currency)}
                      <br />
                      <Text type="secondary" style={{ fontSize: '12px' }}>
                        {translate('Montant fixe appliqué par période de retard')}
                      </Text>
                    </Descriptions.Item>
                  )}
                  {lease.penalty_mode === 'PERCENT_OF_RENT' && (
                    <>
                      <Descriptions.Item label={translate('Taux de pénalité')}>
                        {formatPenaltyRate(lease.penalty_rate)}%
                        <br />
                        <Text type="secondary" style={{ fontSize: '12px' }}>
                          {translate('Appliqué sur le montant du loyer')}
                        </Text>
                      </Descriptions.Item>
                      {lease.penalty_cap_amount && lease.penalty_cap_amount > 0 && (
                        <Descriptions.Item label={translate('Montant maximum de pénalité')}>
                          {formatCurrency(lease.penalty_cap_amount, lease.currency)}
                        </Descriptions.Item>
                      )}
                    </>
                  )}
                </Descriptions>
              </Card>
            </Col>
          )}

          {lease.notes && (
            <Col xs={24}>
              <Card title={translate('Notes')}>
                <Text style={{ whiteSpace: 'pre-wrap' }}>{lease.notes}</Text>
              </Card>
            </Col>
          )}
        </Row>

        <Card>
          {(() => {
            const allTabItems = [
              {
                key: 'installments',
                label: (
                  <span>
                    <CalendarOutlined />
                    {translate('Échéances')}
                  </span>
                ),
                children: <Installments leaseId={leaseId} />
              },
              {
                key: 'payments',
                label: (
                  <span>
                    <CreditCardOutlined />
                    {translate('Paiements')}
                  </span>
                ),
                children: <Payments leaseId={leaseId} />
              },
              {
                key: 'penalties',
                label: (
                  <span>
                    <DollarOutlined />
                    {translate('Pénalités')}
                  </span>
                ),
                children: <Penalties leaseId={leaseId} />
              },
              {
                key: 'deposit',
                label: (
                  <span>
                    <SafetyOutlined />
                    {translate('Dépôt de garantie')}
                  </span>
                ),
                children: <Deposits leaseId={leaseId} />
              },
              {
                key: 'lifecycle',
                label: (
                  <span>
                    <HistoryOutlined />
                    {translate('Vie du bail')}
                  </span>
                ),
                children:
                  tenantId && leaseId ? (
                    <LeaseLifecyclePanel
                      tenantId={tenantId}
                      leaseId={leaseId}
                      canEdit={ready && peutModifier}
                      onLeaseChanged={refreshLease}
                    />
                  ) : null
              },
              {
                key: 'inspections',
                label: (
                  <span>
                    <FileSearchOutlined />
                    {translate('États des lieux')}
                  </span>
                ),
                children:
                  tenantId && leaseId ? (
                    <LeaseInspectionsPanel
                      tenantId={tenantId}
                      leaseId={leaseId}
                      propertyFurnishingStatus={lease?.property?.furnishingStatus}
                    />
                  ) : null
              },
              {
                key: 'signatures',
                label: (
                  <span>
                    <EditOutlined />
                    {translate('Signatures')}
                  </span>
                ),
                children: leaseId ? (
                  <SignaturesPanel
                    kind="LEASE_CONTRACT"
                    targetType="RentalLease"
                    targetId={leaseId}
                    defaultSigners={signatureSigners}
                    fileLabel={`bail-${lease.lease_number}`}
                    canEdit={ready && peutModifier}
                  />
                ) : null
              },
              {
                key: 'ending',
                label: (
                  <span>
                    <LogoutOutlined />
                    {translate('Fin de bail')}
                  </span>
                ),
                children:
                  tenantId && leaseId ? (
                    <>
                      <LeaseEndingTab tenantId={tenantId} leaseId={leaseId} readOnly={!peutModifier} />
                      <OccupancyIndemnityCard tenantId={tenantId} leaseId={leaseId} readOnly={!peutModifier} />
                    </>
                  ) : null
              },
              {
                key: 'notices',
                label: (
                  <span>
                    <NotificationOutlined />
                    {translate('Congés et préavis')}
                  </span>
                ),
                children:
                  tenantId && leaseId ? (
                    <>
                      <LeaseNoticesTab tenantId={tenantId} leaseId={leaseId} readOnly={!peutModifier} />
                      <EarlyRelistingCard tenantId={tenantId} leaseId={leaseId} readOnly={!peutModifier} />
                    </>
                  ) : null
              },
              {
                key: 'exit',
                label: (
                  <span>
                    <FileSearchOutlined />
                    {translate('Sortie')}
                  </span>
                ),
                children:
                  tenantId && leaseId ? (
                    <LeaseExitTab tenantId={tenantId} leaseId={leaseId} readOnly={!peutModifier} />
                  ) : null
              },
              {
                key: 'legal',
                label: (
                  <span>
                    <AuditOutlined />
                    {translate('Contentieux')}
                  </span>
                ),
                children:
                  tenantId && leaseId ? (
                    <LeaseLegalCasesTab tenantId={tenantId} leaseId={leaseId} readOnly={!peutModifier} />
                  ) : null
              },
              {
                key: 'attachments',
                label: (
                  <span>
                    <PaperClipOutlined />
                    {translate('Pièces du bail')}
                  </span>
                ),
                children:
                  tenantId && leaseId ? (
                    <LeaseAttachmentsPanel tenantId={tenantId} leaseId={leaseId} readOnly={!peutModifier} />
                  ) : null
              },
              {
                key: 'direct-debit',
                label: (
                  <span>
                    <BankOutlined />
                    {translate('Prélèvements')}
                  </span>
                ),
                children: tenantId && leaseId ? <LeaseDirectDebitPanel tenantId={tenantId} leaseId={leaseId} /> : null
              },
              {
                key: 'documents',
                label: (
                  <span>
                    <FileTextOutlined />
                    {translate('Documents')}
                  </span>
                ),
                children: <Documents leaseId={leaseId} />
              }
            ];

            const tabItems = allTabItems.filter(tab =>
              isSaleOnly
                ? tab.key === 'documents'
                : (tab.key !== 'direct-debit' || peutVoirPrelevements) && (tab.key !== 'legal' || peutVoirContentieux)
            );

            // BUG-2026-11-04-035 : sur une barre qui défile (375 px), le focus
            // qu'un appui donne à l'onglet fait défiler la barre (`scrollToTab`
            // de rc-tabs) ENTRE l'appui et le relâchement : le clic retombe sur
            // un autre élément et ne l'active pas ; la touche Entrée ne le fait
            // pas non plus après un appui souris (aucun onglet « focalisé »).
            // On active donc l'onglet dès l'appui, avant tout déplacement.
            const currentTab = resolveLeaseTab(
              activeTab,
              tabItems.map(item => item.key),
              defaultLeaseTab(isSaleOnly)
            );
            const itemsWithPress = tabItems.map(item => ({
              ...item,
              label: <span onMouseDown={() => handleTabChange(item.key, currentTab)}>{item.label}</span>
            }));

            return (
              <Tabs
                activeKey={currentTab}
                type="line"
                size="large"
                tabBarExtraContent={<HelpButton helpId="locatif.baux.fiche.onglets" />}
                onChange={key => handleTabChange(key, currentTab)}
                // Les listes lourdes sont démontées ; dépôt et état des lieux gardent leur saisie.
                items={withTabLifecycle(itemsWithPress)}
              />
            );
          })()}
        </Card>
      </Space>
    </>
  );
};
