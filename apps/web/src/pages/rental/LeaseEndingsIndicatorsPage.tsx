import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { Typography } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useMyMenuAccess } from '../../hooks/useMenuAccess';
import { queryKey, STALE_TIME } from '../../lib/query-keys';
import { MoneyValue, PageHeader, StatCard, StateBlock } from '../../components/primitives';
import {
  getLeaseEndingCounters,
  type LeaseEndingCounterKey,
  type LeaseEndingCounters
} from '../../services/lease-endings-service';
import { getLeaseEndingIndicators, type LeaseEndingIndicators } from '../../services/lease-endings-insights-service';
import type { LegalPhase } from '../../services/legal-cases-service';
import { formatNumber, formatPercent } from '../../i18n/format';
import { t } from '../../i18n/t';

/**
 * Indicateurs de fin de bail (spec 053, contracts.md §8) : quatre chiffres de
 * pilotage, un bloc réservé au droit de contentieux, et les compteurs « À
 * suivre » qui mènent au tableau filtré.
 */

const { Text, Title } = Typography;

const COUNTER_KEYS: LeaseEndingCounterKey[] = [
  'overdue',
  'actionRequired',
  'tacitRenewalPlanned',
  'noticesInProgress',
  'exitsInProgress',
  'inLitigation'
];

const PHASES: LegalPhase[] = ['AMICABLE', 'PRELIMINARY', 'JUDICIAL', 'ENFORCEMENT', 'CLOSING'];

const GRID_STYLE: React.CSSProperties = {
  display: 'grid',
  gap: 'var(--space-3)',
  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))'
};

function counterLabel(key: LeaseEndingCounterKey): string {
  switch (key) {
    case 'overdue':
      return t('Échus à régulariser');
    case 'actionRequired':
      return t('Action requise avant le terme');
    case 'tacitRenewalPlanned':
      return t('Reconduction tacite prévue');
    case 'noticesInProgress':
      return t('Congés et préavis en cours');
    case 'exitsInProgress':
      return t('Sorties en cours');
    default:
      return t('En contentieux');
  }
}

function phaseLabel(phase: LegalPhase): string {
  switch (phase) {
    case 'AMICABLE':
      return t('Amiable');
    case 'PRELIMINARY':
      return t('Préalable');
    case 'JUDICIAL':
      return t('Judiciaire');
    case 'ENFORCEMENT':
      return t('Exécution');
    default:
      return t('Clôture');
  }
}

/** « 1 jour », « 12 jours » : le singulier jusqu'à 1,99 (usage français). */
function daysText(value: number): string {
  const text = formatNumber(value, { maximumFractionDigits: 1 });
  return Math.abs(value) < 2 ? t('{{n}} jour', { n: text }) : t('{{n}} jours', { n: text });
}

function notEnoughData(): string {
  return t('Pas assez de données');
}

function daysOrNone(value: number | null): string {
  return value === null ? notEnoughData() : daysText(value);
}

export default function LeaseEndingsIndicatorsPage() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const { permissions, ready } = useMyMenuAccess(tenantId);
  const canSeeLitigation = ready && (permissions === null || permissions.has('RENTAL_LITIGATION_VIEW'));

  const indicatorsQuery = useQuery<LeaseEndingIndicators>({
    queryKey: queryKey('lease-endings', tenantId, { view: 'indicators' }),
    queryFn: () => getLeaseEndingIndicators(tenantId as string),
    enabled: Boolean(tenantId),
    staleTime: STALE_TIME.list
  });
  const countersQuery = useQuery<LeaseEndingCounters>({
    queryKey: queryKey('lease-endings', tenantId, { view: 'counters', period: '90d' }),
    queryFn: async () => (await getLeaseEndingCounters(tenantId as string, { period: '90d' })).counters,
    enabled: Boolean(tenantId),
    staleTime: STALE_TIME.list
  });

  if (!tenantId) return <StateBlock variant="empty" title={t('Aucune agence sélectionnée')} />;

  const base = `/tenant/${tenantId}/rental/lease-endings`;
  const header = (
    <PageHeader
      title={t('Indicateurs de fin de bail')}
      subtitle={<Link to={`${base}/calendar`}>{t('Voir le calendrier')}</Link>}
    />
  );

  if (indicatorsQuery.isPending) {
    return (
      <>
        {header}
        <StateBlock variant="loading" />
      </>
    );
  }

  if (indicatorsQuery.isError || !indicatorsQuery.data) {
    return (
      <>
        {header}
        <StateBlock
          variant="error"
          title={t('Impossible de charger les indicateurs')}
          onRetry={() => {
            void indicatorsQuery.refetch();
            void countersQuery.refetch();
          }}
        />
      </>
    );
  }

  const data = indicatorsQuery.data;
  const showLitigation = canSeeLitigation && data.claimInLitigation !== null;
  const counterKeys = canSeeLitigation ? COUNTER_KEYS : COUNTER_KEYS.filter(key => key !== 'inLitigation');
  const counters = countersQuery.data;

  return (
    <>
      {header}

      <section aria-label={t('Indicateurs')} style={{ marginBlockEnd: 'var(--space-6)' }}>
        <div style={GRID_STYLE}>
          <StatCard
            label={t('Loyers à risque à 90 jours')}
            value={<MoneyValue value={data.rentAtRisk90d} currency={data.currency} />}
            hint={t(
              'Loyer mensuel des baux qui arrivent à terme dans les 90 jours sans reconduction acquise (hors reconduction tacite prévue, baux déjà terminés).'
            )}
          />
          <StatCard
            label={t('Taux de renouvellement sur 12 mois')}
            value={data.renewalRate12m === null ? notEnoughData() : formatPercent(data.renewalRate12m)}
            hint={t('Baux reconduits parmi ceux arrivés à terme sur les 12 derniers mois.')}
          />
          <StatCard
            label={t('Vacance prévue à 90 jours')}
            value={data.plannedVacancyDays90d === 0 ? t('Aucune vacance prévue') : daysText(data.plannedVacancyDays90d)}
            hint={t(
              'Jours pendant lesquels les biens dont le départ est connu resteraient vides dans les 90 prochains jours, sans nouveau bail déjà prévu.'
            )}
          />
          <StatCard
            label={t('Délai moyen de restitution du dépôt')}
            value={daysOrNone(data.avgDepositRefundDays)}
            hint={t('Jours entre la remise des clés et la restitution du dépôt, sur les 12 derniers mois.')}
          />
        </div>
      </section>

      {showLitigation && (
        <section aria-label={t('Procédures')} style={{ marginBlockEnd: 'var(--space-6)' }}>
          <Title level={4}>{t('Procédures')}</Title>
          <Title level={5}>{t('Dossiers ouverts par étape')}</Title>
          <div style={{ ...GRID_STYLE, marginBlockEnd: 'var(--space-3)' }}>
            {PHASES.map(phase => (
              <StatCard key={phase} label={phaseLabel(phase)} value={formatNumber(data.casesByPhase[phase] ?? 0)} />
            ))}
          </div>
          <div style={GRID_STYLE}>
            <StatCard
              label={t('Créance en contentieux')}
              value={<MoneyValue value={data.claimInLitigation} currency={data.currency} />}
              hint={t('Somme des créances courantes des dossiers ouverts.')}
            />
            <StatCard
              label={t("Durée moyenne d'une procédure")}
              value={daysOrNone(data.avgCaseDurationDays)}
              hint={t("Jours entre l'ouverture et la clôture, sur les dossiers clos des 12 derniers mois.")}
            />
            <StatCard
              label={t("Coût moyen d'une procédure")}
              value={
                data.avgCaseCost === null ? (
                  notEnoughData()
                ) : (
                  <MoneyValue value={data.avgCaseCost} currency={data.currency} />
                )
              }
              hint={t('Frais moyens par dossier clos, sur les 12 derniers mois.')}
            />
          </div>
        </section>
      )}

      <section aria-label={t('À suivre')}>
        <Title level={4}>{t('À suivre')}</Title>
        {countersQuery.isPending ? (
          <StateBlock variant="loading" />
        ) : countersQuery.isError || !counters ? (
          <Text type="secondary">{t('Les compteurs ne sont pas disponibles pour le moment.')}</Text>
        ) : (
          <div style={GRID_STYLE}>
            {counterKeys.map(key => (
              <Link
                key={key}
                to={`${base}?counter=${key}&period=90d`}
                data-testid={`counter-${key}`}
                style={{
                  display: 'block',
                  padding: 'var(--space-3) var(--space-4)',
                  border: '1px solid var(--border-default)',
                  borderRadius: 'var(--radius-md)'
                }}
              >
                <strong style={{ display: 'block', fontSize: 'var(--font-size-h3)' }}>
                  {formatNumber(counters[key] ?? 0)}
                </strong>
                <span>{counterLabel(key)}</span>
              </Link>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
