import React, { useMemo, useState } from 'react';
import { Alert, App, Button, Card, DatePicker, Skeleton, Space, Typography } from 'antd';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs, { type Dayjs } from 'dayjs';
import { ConfirmAction } from '../../primitives';
import { useMyMenuAccess } from '../../../hooks/useMenuAccess';
import { getLease } from '../../../services/rental-service';
import { listLeaseNotices, type Notice } from '../../../services/lease-notices-service';
import { getLeaseExit, type LeaseExitDossier } from '../../../services/lease-exit-service';
import { removeEarlyRelisting, setEarlyRelisting } from '../../../services/lease-endings-insights-service';
import { writeErrorMessage } from '../../../utils/error-handler';
import { queryKey, STALE_TIME } from '../../../lib/query-keys';
import { dateFormat } from '../../../i18n/format';
import { t } from '../../../i18n/t';

const { Text } = Typography;

/** Même entité que l'onglet « Congés et préavis » : les deux partagent la liste en cache. */
const NOTICES_QUERY_ENTITY = 'lease-notices';
const EXIT_QUERY_ENTITY = 'lease-exit';
const LEASE_QUERY_ENTITY = 'leases';

/** Statuts de bail qui acceptent encore l'annonce (comme le serveur). */
const WRITABLE_STATUSES: ReadonlySet<string> = new Set(['ACTIVE', 'SUSPENDED', 'ENDED']);

/** Natures de congé dont la prise d'effet met fin au bail. */
const TERMINATING_KINDS: ReadonlySet<Notice['kind']> = new Set<Notice['kind']>([
  'LANDLORD_NOTICE',
  'TENANT_NOTICE',
  'TERMINATION_REQUEST'
]);

type Eligibility = { eligible: boolean; minDate: string | null };

/**
 * Éligibilité identique à celle du serveur : un congé notifié, non tardif et
 * daté, ou une sortie ouverte. Date minimale : l'effet du congé éligible le
 * plus récent, sinon le départ prévu de la sortie.
 */
export function computeEligibility(notices: Notice[], exit: LeaseExitDossier | null): Eligibility {
  const eligibleNotices = notices
    .filter(n => TERMINATING_KINDS.has(n.kind) && n.status === 'NOTIFIED' && !n.isLate && Boolean(n.effectiveDate))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  const openExit = exit && exit.status === 'OPEN' ? exit : null;
  const minDate = eligibleNotices[0]?.effectiveDate ?? openExit?.plannedDepartureDate ?? null;
  return { eligible: eligibleNotices.length > 0 || openExit !== null, minDate };
}

function formatDay(value: string): string {
  const d = dayjs(value);
  return d.isValid() ? d.format(dateFormat('short')) : value;
}

type CardProps = { tenantId: string; leaseId: string; readOnly: boolean };

export const EarlyRelistingCard: React.FC<CardProps> = ({ tenantId, leaseId, readOnly }) => {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { permissions, ready } = useMyMenuAccess(tenantId);
  const canEditProperties = ready && (permissions === null || permissions.has('PROPERTIES_EDIT'));
  const [picked, setPicked] = useState<Dayjs | null>(null);
  const [busy, setBusy] = useState(false);

  const leaseKey = queryKey(LEASE_QUERY_ENTITY, tenantId, { leaseId, view: 'early-relisting' });
  const noticesKey = queryKey(NOTICES_QUERY_ENTITY, tenantId, { leaseId });
  const exitKey = queryKey(EXIT_QUERY_ENTITY, tenantId, { leaseId });

  const leaseQuery = useQuery({
    queryKey: leaseKey,
    queryFn: async () => (await getLease(tenantId, leaseId)).data,
    staleTime: 0
  });
  const noticesQuery = useQuery({
    queryKey: noticesKey,
    queryFn: () => listLeaseNotices(tenantId, leaseId),
    staleTime: STALE_TIME.list
  });
  // Une lecture refusée ou en échec vaut « pas de sortie » : elle ne bloque pas la carte.
  const exitQuery = useQuery({
    queryKey: exitKey,
    queryFn: () => getLeaseExit(tenantId, leaseId).catch(() => null),
    staleTime: 0
  });

  const lease = leaseQuery.data;
  const notices = noticesQuery.data;
  const exit = exitQuery.data ?? null;

  const eligibility = useMemo(() => computeEligibility(notices ?? [], exit), [notices, exit]);

  const refetchAll = () => {
    void leaseQuery.refetch();
    void noticesQuery.refetch();
  };

  const invalidateAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: leaseKey }),
      queryClient.invalidateQueries({ queryKey: noticesKey }),
      queryClient.invalidateQueries({ queryKey: exitKey }),
      queryClient.invalidateQueries({ queryKey: [LEASE_QUERY_ENTITY, tenantId] }),
      queryClient.invalidateQueries({ queryKey: ['lease-endings', tenantId] })
    ]);
  };

  const run = async (action: () => Promise<unknown>, success: string) => {
    setBusy(true);
    try {
      await action();
      message.success(success);
      setPicked(null);
      await invalidateAll();
    } catch (error) {
      message.error(
        writeErrorMessage(
          error,
          t("L'annonce n'a pas pu être enregistrée. Réessayez."),
          t("Vous n'avez pas le droit de modifier cette annonce.")
        )
      );
    } finally {
      setBusy(false);
    }
  };

  const title = t('Remise en location anticipée');
  const cardStyle = { marginBlockStart: 'var(--space-3)' };

  if (leaseQuery.isPending || noticesQuery.isPending) {
    return (
      <Card size="small" title={title} style={cardStyle}>
        <Skeleton active paragraph={{ rows: 1 }} title={false} />
      </Card>
    );
  }

  if (leaseQuery.isError || noticesQuery.isError || !lease) {
    return (
      <Card size="small" title={title} style={cardStyle}>
        <Alert
          type="error"
          showIcon
          title={t('Impossible de charger les données de cette annonce.')}
          action={
            <Button size="small" onClick={refetchAll}>
              {t('Réessayer')}
            </Button>
          }
        />
      </Card>
    );
  }

  const availableFrom = lease.relisting_available_from ?? null;
  const leaseClosed = Boolean(lease.closed_at) || !WRITABLE_STATUSES.has(String(lease.status));
  const keysReturned = Boolean(lease.keys_returned_at) || Boolean(exit?.keysReturnedAt);
  const canWrite = !readOnly && canEditProperties && !leaseClosed && !keysReturned;
  const minDay = eligibility.minDate ? dayjs(eligibility.minDate) : null;

  let explanation: string | null = null;
  if (leaseClosed) {
    explanation = t('Ce bail est clos : il est en lecture seule.');
  } else if (keysReturned) {
    explanation = t('Les clés sont rendues : la date ne peut plus être modifiée.');
  } else if (!availableFrom && !eligibility.eligible) {
    explanation = t(
      "Cette annonce est possible dès qu'un congé ou un préavis est notifié, ou qu'une sortie est ouverte."
    );
  } else if (!canWrite) {
    explanation = t("Vous n'avez pas le droit de modifier cette annonce.");
  }

  return (
    <Card size="small" title={title} style={cardStyle} data-testid="early-relisting-card">
      <Space orientation="vertical" size="small" style={{ width: '100%' }}>
        <Text type="secondary">{t("Le bien ne passe « Disponible » qu'à la remise des clés.")}</Text>

        {availableFrom && (
          <Alert
            type="info"
            showIcon
            title={t('Annoncé « bientôt disponible » à partir du {{date}}', { date: formatDay(availableFrom) })}
            action={
              canWrite ? (
                <ConfirmAction
                  title={t("Annuler l'annonce « bientôt disponible » ?")}
                  okText={t("Annuler l'annonce")}
                  cancelText={t('Conserver')}
                  danger
                  onConfirm={() => run(() => removeEarlyRelisting(tenantId, leaseId), t('Annonce annulée.'))}
                >
                  <Button size="small" loading={busy}>
                    {t("Annuler l'annonce")}
                  </Button>
                </ConfirmAction>
              ) : undefined
            }
          />
        )}

        {!availableFrom && eligibility.eligible && canWrite && (
          <Space wrap>
            <DatePicker
              value={picked}
              onChange={value => setPicked(value)}
              format={dateFormat('short')}
              allowClear
              inputReadOnly={false}
              aria-label={t('Disponible à partir du')}
              placeholder={t('Disponible à partir du')}
              disabledDate={current => Boolean(minDay && current.isBefore(minDay, 'day'))}
            />
            <Button
              type="primary"
              disabled={!picked}
              loading={busy}
              onClick={() =>
                picked &&
                run(
                  () => setEarlyRelisting(tenantId, leaseId, { availableFrom: picked.format('YYYY-MM-DD') }),
                  t('Bien annoncé « bientôt disponible ».')
                )
              }
            >
              {t('Annoncer le bien « bientôt disponible »')}
            </Button>
          </Space>
        )}

        {explanation && <Text type="secondary">{explanation}</Text>}
      </Space>
    </Card>
  );
};

export default EarlyRelistingCard;
