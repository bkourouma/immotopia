import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Alert, App, Button, Card, Space, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { CreditCardOutlined, FilePdfOutlined } from '@ant-design/icons';
import {
  downloadOwnInvoicePdf,
  getInvoiceCheckout,
  getPaymentAvailability,
  listOwnPlatformInvoices,
  type AdminInvoiceFilters,
  startInvoiceCheckout,
  type PaymentAvailability,
  type PlatformCheckout,
  type PlatformInvoice
} from '../../services/platform-billing-service';
import { formatMoney, StatusTag, Table } from '../primitives';
import { collectAllPages } from '../../utils/table-export/collect';
import { useListSearch } from '../../hooks/useListSearch';
import { useMyMenuAccess } from '../../hooks/useMenuAccess';
import { platformInvoiceCriteria } from './platform-invoice-criteria';
import { TenantInvoiceDetailDrawer } from './TenantInvoiceDetailDrawer';
import {
  INVOICE_NATURE_LABEL,
  INVOICE_STATUS_LABEL,
  PAYABLE_STATUSES,
  formatDay,
  formatPeriod
} from './platform-invoice-labels';
import { t } from '../../i18n/t';

const { Text } = Typography;

/** Erreur HTTP 4xx qui ne passera pas en réessayant (hors délai d'attente et limitation de débit). */
function isDefinitiveError(err: any): boolean {
  const status = err?.response?.status;
  return typeof status === 'number' && status >= 400 && status < 500 && status !== 408 && status !== 429;
}

/** Suivi du retour de paiement : toutes les 3 s, 60 s au plus (comme le portail locataire du lot 7). */
const POLL_INTERVAL_MS = 3000;
const POLL_MAX_MS = 60_000;

interface Props {
  tenantId: string;
  /** Appelé quand un paiement réussit : l'abonnement a pu sortir de la lecture seule. */
  onPaid?: () => void;
}

/**
 * Factures de l'abonnement vues par l'agence (vague 3) : liste, PDF, bouton
 * « Payer en ligne » (compte PaySecureHub d'ImmoTopia) et suivi du retour
 * `?paiement=<codePaiement>`. Jamais bloqué par la lecture seule : les routes
 * `/subscription/*` sont EXEMPT côté API.
 */
export const TenantInvoicesSection: React.FC<Props> = ({ tenantId, onPaid }) => {
  const { message, modal } = App.useApp();
  // Payer = écriture (`TENANT_SETTINGS_EDIT` côté API) ; la lecture des factures reste ouverte.
  const { permissions, ready: permissionsReady } = useMyMenuAccess(tenantId);
  const canPay = permissions === null || permissions.has('TENANT_SETTINGS_EDIT');
  const [searchParams, setSearchParams] = useSearchParams();
  const [invoices, setInvoices] = useState<PlatformInvoice[]>([]);
  const [loading, setLoading] = useState(true);
  // Échec du chargement : le toast disparaît ; ce bandeau reste et propose « Réessayer ».
  const [loadFailed, setLoadFailed] = useState(false);
  // Pagination et recherche serveur : les factures s'accumulent (une par période) au fil des années.
  // État dans l'URL (préfixe `fac`, qui n'écrase pas `?paiement=`) ; jamais de brouillon côté agence.
  const search = useListSearch({ paramPrefix: 'fac', criteria: platformInvoiceCriteria(false) });
  const [total, setTotal] = useState(0);
  const paramsKey = JSON.stringify(search.apiParams);
  const paramsRef = useRef(paramsKey);
  paramsRef.current = paramsKey;
  const [availability, setAvailability] = useState<PaymentAvailability | null>(null);
  const [paying, setPaying] = useState<string | null>(null);
  const [returned, setReturned] = useState<PlatformCheckout | null>(null);
  const [stillPending, setStillPending] = useState(false);
  const [unknownPayment, setUnknownPayment] = useState(false);
  const [opened, setOpened] = useState<PlatformInvoice | null>(null);
  const onPaidRef = useRef(onPaid);
  onPaidRef.current = onPaid;
  // Référence stable : `setSearchParams` change avec l'adresse et relancerait le suivi.
  const setSearchParamsRef = useRef(setSearchParams);
  setSearchParamsRef.current = setSearchParams;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [result, avail] = await Promise.all([
        listOwnPlatformInvoices(tenantId, JSON.parse(paramsRef.current)),
        getPaymentAvailability(tenantId).catch(() => null)
      ]);
      setLoadFailed(false);
      setInvoices(result.invoices);
      setTotal(result.pagination?.total ?? result.invoices.length);
      setAvailability(avail);
    } catch (err: any) {
      setLoadFailed(true);
      message.error(err.response?.data?.message || t('Erreur lors du chargement des factures'));
    } finally {
      setLoading(false);
    }
  }, [tenantId, message]);

  useEffect(() => {
    load();
  }, [load, paramsKey]);

  // Retour de la page de paiement : suivi du statut.
  const codePaiement = searchParams.get('paiement');
  useEffect(() => {
    if (!codePaiement) return undefined;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const startedAt = Date.now();

    const poll = async () => {
      try {
        const checkout = await getInvoiceCheckout(tenantId, codePaiement);
        if (cancelled) return;
        setReturned(checkout);
        if (checkout.status === 'PENDING') {
          if (Date.now() - startedAt < POLL_MAX_MS) timer = setTimeout(poll, POLL_INTERVAL_MS);
          else setStillPending(true);
          return;
        }
        if (checkout.status === 'SUCCESS') {
          await load();
          onPaidRef.current?.();
        }
      } catch (err: any) {
        if (cancelled) return;
        // Code inconnu (404) ou refus définitif : inutile de réinterroger, et le paramètre
        // `paiement` est retiré de l'adresse (rechargement sans boucle).
        if (isDefinitiveError(err)) {
          setStillPending(false);
          setReturned(null);
          setUnknownPayment(true);
          setSearchParamsRef.current(
            previous => {
              const next = new URLSearchParams(previous);
              next.delete('paiement');
              return next;
            },
            { replace: true }
          );
          return;
        }
        setStillPending(true);
      }
    };
    poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [codePaiement, tenantId, load]);

  const dismissReturn = () => {
    setReturned(null);
    setStillPending(false);
    const next = new URLSearchParams(searchParams);
    next.delete('paiement');
    setSearchParams(next, { replace: true });
  };

  const redirectTo = (url: string | null | undefined) => {
    if (url) window.location.assign(url);
    else message.error(t('Adresse de paiement indisponible.'));
  };

  const handlePay = async (invoice: PlatformInvoice) => {
    setPaying(invoice.id);
    try {
      const checkout = await startInvoiceCheckout(tenantId, invoice.id);
      redirectTo(checkout.checkoutUrl);
    } catch (err: any) {
      const data = err.response?.data?.data as { checkoutUrl?: string | null } | undefined;
      if (err.response?.status === 409 && data?.checkoutUrl) {
        modal.confirm({
          title: t('Un paiement est déjà en cours pour cette facture'),
          content: t('Reprenez-le pour le terminer.'),
          okText: t('Reprendre le paiement'),
          cancelText: t('Annuler'),
          onOk: () => redirectTo(data.checkoutUrl)
        });
      } else {
        message.error(err.response?.data?.message || t('Impossible de démarrer le paiement en ligne'));
      }
    } finally {
      setPaying(null);
    }
  };

  const handlePdf = async (invoice: PlatformInvoice, translation?: 'ar') => {
    try {
      if (translation) await downloadOwnInvoicePdf(tenantId, invoice, translation);
      else await downloadOwnInvoicePdf(tenantId, invoice);
    } catch (err: any) {
      message.error(err.response?.data?.message || t('Téléchargement impossible'));
    }
  };

  const columns: ColumnsType<PlatformInvoice> = [
    { title: t('Numéro'), dataIndex: 'invoiceNumber', key: 'number', render: (v: string | null) => v ?? '—' },
    {
      title: t('Nature'),
      dataIndex: 'nature',
      key: 'nature',
      render: (v: string | null) => (v ? (INVOICE_NATURE_LABEL[v] ?? v) : '—')
    },
    { title: t('Période'), key: 'period', render: (_, r) => formatPeriod(r.periodStart, r.periodEnd) },
    { title: t('Échéance'), dataIndex: 'dueDate', key: 'due', render: formatDay },
    {
      title: t('Montant TTC'),
      dataIndex: 'amountTotal',
      key: 'amount',
      align: 'end',
      render: (_, r) => formatMoney(r.amountTotal, { currency: r.currency })
    },
    {
      title: t('Statut'),
      dataIndex: 'status',
      key: 'status',
      render: (status: string) => {
        const info = INVOICE_STATUS_LABEL[status];
        return <StatusTag status={status} tone={info?.tone} label={info?.label} />;
      }
    },
    {
      title: t('Actions'),
      key: 'actions',
      align: 'end',
      render: (_, r) => (
        <Space wrap>
          <Button
            size="small"
            aria-label={r.invoiceNumber ? t('Détail de la facture {{number}}', { number: r.invoiceNumber }) : undefined}
            onClick={() => setOpened(r)}
          >
            {t('Détail')}
          </Button>
          <Button
            size="small"
            icon={<FilePdfOutlined />}
            aria-label={r.invoiceNumber ? t('PDF de la facture {{number}}', { number: r.invoiceNumber }) : undefined}
            onClick={() => handlePdf(r)}
          >
            {t('PDF')}
          </Button>
          <Button size="small" onClick={() => handlePdf(r, 'ar')}>
            {t('Traduction arabe')}
          </Button>
          {availability?.available &&
            PAYABLE_STATUSES.includes(r.status) &&
            r.amountTotal > 0 &&
            permissionsReady &&
            (canPay ? (
              <Button
                size="small"
                type="primary"
                icon={<CreditCardOutlined />}
                loading={paying === r.id}
                onClick={() => handlePay(r)}
              >
                {t('Payer en ligne')}
              </Button>
            ) : (
              <Text type="secondary">{t("Paiement réservé à l'administrateur de l'agence")}</Text>
            ))}
        </Space>
      )
    }
  ];

  return (
    <Card title={t('Factures')}>
      <Space direction="vertical" size="middle" style={{ width: '100%' }}>
        {returned && returned.status === 'SUCCESS' && (
          <Alert
            type="success"
            showIcon
            closable
            onClose={dismissReturn}
            message={t('Paiement reçu : la facture est réglée.')}
          />
        )}
        {returned &&
          (returned.status === 'FAILED' || returned.status === 'CANCELED' || returned.status === 'EXPIRED') && (
            <Alert
              type="error"
              showIcon
              closable
              onClose={dismissReturn}
              message={t("Le paiement n'a pas abouti.")}
              description={returned.failureMessage ?? undefined}
            />
          )}
        {unknownPayment && (
          <Alert
            type="error"
            showIcon
            closable
            onClose={() => setUnknownPayment(false)}
            message={t('Paiement introuvable')}
            description={t('Ce code de paiement ne correspond à aucun paiement de votre agence.')}
          />
        )}
        {returned && returned.status === 'REVIEW' && (
          <Alert
            type="warning"
            showIcon
            closable
            onClose={dismissReturn}
            message={t('Paiement en cours de vérification par ImmoTopia.')}
          />
        )}
        {codePaiement && (stillPending || (returned?.status === 'PENDING' && !stillPending)) && (
          <Alert
            type="info"
            showIcon
            closable
            onClose={dismissReturn}
            message={stillPending ? t('Paiement en cours de confirmation.') : t('Vérification du paiement…')}
          />
        )}
        {availability?.mode === 'SIMULATOR' && availability.available && (
          <Text type="secondary">{t('Mode démonstration : aucun paiement réel.')}</Text>
        )}
        {loadFailed && !loading && (
          <Alert
            type="error"
            showIcon
            message={t('Impossible de charger les factures')}
            description={t('La liste affichée peut être incomplète.')}
            action={
              <Button size="small" onClick={() => void load()}>
                {t('Réessayer')}
              </Button>
            }
          />
        )}
        <Table<PlatformInvoice>
          helpId="administration.agence.facturation.factures"
          search={search.searchProps}
          exportFilename={t('Factures')}
          exportFetchAll={() =>
            collectAllPages<PlatformInvoice>(async (page, limit) => {
              const result = await listOwnPlatformInvoices(tenantId, {
                ...(search.filterParams as AdminInvoiceFilters),
                page,
                limit
              });
              return { items: result.invoices, total: result.pagination.total };
            })
          }
          rowKey="id"
          size="small"
          columns={columns}
          dataSource={invoices}
          loading={loading}
          pagination={search.tablePagination(total)}
          scroll={{ x: 'max-content' }}
          aria-label={t('Factures')}
          locale={search.isFiltered ? undefined : { emptyText: t('Aucune facture') }}
        />
        <TenantInvoiceDetailDrawer tenantId={tenantId} invoice={opened} onClose={() => setOpened(null)} />
      </Space>
    </Card>
  );
};
