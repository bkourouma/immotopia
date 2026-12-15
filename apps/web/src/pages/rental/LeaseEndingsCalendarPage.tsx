import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { App, Button, Select, Space, Tooltip, Typography } from 'antd';
import { DownloadOutlined, LeftOutlined, RightOutlined } from '@ant-design/icons';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  downloadLeaseEndingsIcs,
  getLeaseEndingCalendar,
  type LeaseEndingCalendarEvent,
  type LeaseEndingCalendarEventType
} from '../../services/lease-endings-insights-service';
import { describeDownloadError } from '../../utils/download-error';
import { useMyMenuAccess } from '../../hooks/useMenuAccess';
import { handleApiError } from '../../utils/error-handler';
import { queryKey, STALE_TIME } from '../../lib/query-keys';
import { PageHeader, StateBlock, StatusTag } from '../../components/primitives';
import type { StatusTone } from '../../components/primitives';
import { activeLocale } from '../../i18n/format';
import { localizedRecord } from '../../i18n/localized';
import { t } from '../../i18n/t';
import { LEASE_TAB_PARAM } from './lease-detail-tabs';

/**
 * Calendrier des échéances (spec 053, contracts.md §8) : les fins de bail dans le
 * temps, une liste par jour. Le mois (`?mois=AAAA-MM`) et les types (`?types=A,B`)
 * vivent dans l'URL. Les jours sont des chaînes AAAA-MM-JJ : aucun objet Date
 * local ne sert à les calculer, pour qu'un fuseau ne les décale pas.
 */

const MONTH_PARAM = 'mois';
const TYPES_PARAM = 'types';

const ALL_TYPES: LeaseEndingCalendarEventType[] = [
  'TERM',
  'NOTICE_DEADLINE',
  'RENEWAL_REQUEST_DEADLINE',
  'HEARING',
  'LEGAL_DEADLINE',
  'DEPOSIT_REFUND_DEADLINE',
  'EXIT_INSPECTION'
];
const LITIGATION_TYPES: LeaseEndingCalendarEventType[] = ['HEARING', 'LEGAL_DEADLINE'];

const TYPE_LABELS = localizedRecord<Record<LeaseEndingCalendarEventType, string>>(() => ({
  TERM: t('Terme du bail et effet des congés'),
  NOTICE_DEADLINE: t('Date limite de congé'),
  RENEWAL_REQUEST_DEADLINE: t('Renouvellement (demande ou réponse)'),
  HEARING: t('Audiences'),
  LEGAL_DEADLINE: t('Échéances de procédure'),
  DEPOSIT_REFUND_DEADLINE: t('Restitution du dépôt'),
  EXIT_INSPECTION: t('Sortie (remise des clés, état des lieux)')
}));

/** Pastille d'un événement : les deux événements qui partagent un type du contrat se distinguent ici. */
function eventTypeLabel(event: { id: string; type: LeaseEndingCalendarEventType }): string {
  if (event.id.startsWith('notice-effect:')) return t('Effet du congé');
  if (event.id.startsWith('keys:')) return t('Remise des clés prévue');
  if (event.type === 'TERM') return t('Terme du bail');
  return TYPE_LABELS[event.type];
}

const TYPE_TONES: Record<LeaseEndingCalendarEventType, StatusTone> = {
  TERM: 'info',
  NOTICE_DEADLINE: 'warning',
  RENEWAL_REQUEST_DEADLINE: 'warning',
  HEARING: 'danger',
  LEGAL_DEADLINE: 'danger',
  DEPOSIT_REFUND_DEADLINE: 'neutral',
  EXIT_INSPECTION: 'neutral'
};

const TYPE_TABS: Record<LeaseEndingCalendarEventType, string> = {
  TERM: 'ending',
  NOTICE_DEADLINE: 'notices',
  RENEWAL_REQUEST_DEADLINE: 'notices',
  HEARING: 'ending',
  LEGAL_DEADLINE: 'ending',
  DEPOSIT_REFUND_DEADLINE: 'exit',
  EXIT_INSPECTION: 'exit'
};

// ---------------------------------------------------------------- jours et mois

const MONTH_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;

const pad = (value: number) => String(value).padStart(2, '0');

/** Aujourd'hui (jour du poste) en AAAA-MM-JJ. */
function todayDay(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Mois demandé par l'URL ; une valeur invalide donne le mois courant. */
function resolveMonth(raw: string | null): string {
  return raw && MONTH_PATTERN.test(raw) ? raw : todayDay().slice(0, 7);
}

function shiftMonth(month: string, delta: number): string {
  const [year, mon] = month.split('-').map(Number);
  const index = year * 12 + (mon - 1) + delta;
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${pad((index % 12) + 1)}`;
}

/** Premier et dernier jour du mois, en chaînes (le jour 0 du mois suivant, en UTC). */
function monthBounds(month: string): { from: string; to: string } {
  const [year, mon] = month.split('-').map(Number);
  const last = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${pad(last)}` };
}

function dayAsDate(day: string): Date {
  return new Date(`${day}T00:00:00Z`);
}

function formatMonth(month: string): string {
  return dayAsDate(`${month}-01`).toLocaleDateString(activeLocale(), {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  });
}

function formatLongDay(day: string): string {
  return dayAsDate(day).toLocaleDateString(activeLocale(), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  });
}

function formatTime(instant: string): string | null {
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleTimeString(activeLocale(), { hour: '2-digit', minute: '2-digit' });
}

// -------------------------------------------------------------------- liens

function eventHref(tenantId: string, event: LeaseEndingCalendarEvent): string {
  if ((event.type === 'HEARING' || event.type === 'LEGAL_DEADLINE') && event.legalCaseId) {
    return `/tenant/${tenantId}/rental/legal-cases/${event.legalCaseId}`;
  }
  // L'effet d'un congé arrive typé TERM : c'est l'onglet des congés qui l'explique.
  const tab = event.id.startsWith('notice-effect:') ? 'notices' : TYPE_TABS[event.type];
  return `/tenant/${tenantId}/rental/leases/${event.leaseId}?${LEASE_TAB_PARAM}=${tab}`;
}

function groupByDay(events: LeaseEndingCalendarEvent[]): Array<[string, LeaseEndingCalendarEvent[]]> {
  const sorted = [...events].sort(
    (a, b) => a.date.localeCompare(b.date) || (a.at ?? '').localeCompare(b.at ?? '') || a.title.localeCompare(b.title)
  );
  const groups = new Map<string, LeaseEndingCalendarEvent[]>();
  for (const event of sorted) {
    const list = groups.get(event.date) ?? [];
    list.push(event);
    groups.set(event.date, list);
  }
  return [...groups.entries()];
}

function triggerDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

// --------------------------------------------------------------------- page

export default function LeaseEndingsCalendarPage() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const { message } = App.useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const { permissions, ready } = useMyMenuAccess(tenantId);
  const canSeeLitigation = ready && (permissions === null || permissions.has('RENTAL_LITIGATION_VIEW'));
  const [exporting, setExporting] = useState(false);

  const month = resolveMonth(searchParams.get(MONTH_PARAM));
  const { from, to } = useMemo(() => monthBounds(month), [month]);
  const today = todayDay();

  const allowedTypes = useMemo(
    () => (canSeeLitigation ? ALL_TYPES : ALL_TYPES.filter(type => !LITIGATION_TYPES.includes(type))),
    [canSeeLitigation]
  );
  const typesParam = searchParams.get(TYPES_PARAM);
  // Sans choix (ou choix sans type permis), tous les types permis ; ordre canonique.
  const selectedTypes = useMemo(() => {
    const wanted = new Set((typesParam ?? '').split(','));
    const picked = allowedTypes.filter(type => wanted.has(type));
    return picked.length > 0 ? picked : allowedTypes;
  }, [typesParam, allowedTypes]);

  // Le fichier ne porte jamais les échéances de contentieux : sans autre type, rien à exporter.
  const exportableTypes = useMemo(
    () => selectedTypes.filter(type => !LITIGATION_TYPES.includes(type)),
    [selectedTypes]
  );

  const query = useQuery({
    queryKey: queryKey('lease-endings-calendar', tenantId, { from, to, types: selectedTypes.join(',') }),
    queryFn: () => getLeaseEndingCalendar(tenantId as string, { from, to, types: selectedTypes }),
    enabled: Boolean(tenantId) && ready,
    staleTime: STALE_TIME.list,
    placeholderData: keepPreviousData
  });

  const update = (changes: Record<string, string | undefined>) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(changes)) {
      if (value === undefined) next.delete(key);
      else next.set(key, value);
    }
    setSearchParams(next);
  };

  const exportIcs = async () => {
    if (!tenantId || exportableTypes.length === 0) return;
    setExporting(true);
    try {
      const blob = await downloadLeaseEndingsIcs(tenantId, { from, to, types: exportableTypes });
      triggerDownload(blob, 'fins-de-bail.ics');
    } catch (error) {
      // Une erreur du serveur (ex. trop d'événements) arrive en Blob : on lit son message.
      message.error(await describeDownloadError(error));
    } finally {
      setExporting(false);
    }
  };

  if (!tenantId) return <StateBlock variant="empty" title={t('Aucune agence sélectionnée')} />;

  const events = query.data ?? [];
  const days = groupByDay(events);
  const typeOptions = allowedTypes.map(type => ({ value: type, label: TYPE_LABELS[type] }));

  let body: React.ReactNode;
  if (query.isPending || !ready) {
    body = <StateBlock variant="loading" />;
  } else if (query.isError) {
    body = (
      <StateBlock
        variant="error"
        title={t('Impossible de charger le calendrier.')}
        description={handleApiError(query.error)}
        onRetry={() => void query.refetch()}
      />
    );
  } else if (days.length === 0) {
    body = <StateBlock variant="empty" title={t('Aucune échéance sur ce mois.')} />;
  } else {
    body = (
      <div style={{ opacity: query.isPlaceholderData ? 0.6 : 1 }}>
        {days.map(([day, dayEvents]) => {
          const isToday = day === today;
          const isPast = day < today;
          return (
            <section key={day} style={{ marginBottom: 'var(--space-4)' }}>
              <h3
                aria-current={isToday ? 'date' : undefined}
                style={{ fontSize: 'var(--font-size-md, 16px)', margin: '0 0 var(--space-2)' }}
              >
                {formatLongDay(day)}
                {isToday && (
                  <span style={{ marginInlineStart: 'var(--space-2)' }}>
                    <StatusTag status="TODAY" tone="info" label={t("Aujourd'hui")} />
                  </span>
                )}
              </h3>
              <ul style={{ listStyle: 'none', margin: 0, paddingInlineStart: 0 }}>
                {dayEvents.map(event => {
                  const time = event.at ? formatTime(event.at) : null;
                  return (
                    <li
                      key={event.id}
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        gap: 'var(--space-2)',
                        padding: 'var(--space-2) 0',
                        borderBlockEnd: '1px solid var(--border-subtle)',
                        color: isPast ? 'var(--text-secondary)' : 'var(--text-primary)'
                      }}
                    >
                      <StatusTag status={event.type} tone={TYPE_TONES[event.type]} label={eventTypeLabel(event)} />
                      {time && <time dateTime={event.at ?? undefined}>{time}</time>}
                      <Link to={eventHref(tenantId, event)}>{event.title}</Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title={t('Calendrier des échéances')}
        extra={
          <Space wrap>
            <Link to={`/tenant/${tenantId}/rental/lease-endings`}>{t('Voir le tableau des fins de bail')}</Link>
            <Link to={`/tenant/${tenantId}/rental/lease-endings/indicators`}>{t('Voir les indicateurs')}</Link>
          </Space>
        }
      />
      <Space wrap align="center" size="middle" style={{ marginBlockEnd: 'var(--space-3)' }}>
        <Button
          icon={<LeftOutlined />}
          aria-label={t('Mois précédent')}
          onClick={() => update({ [MONTH_PARAM]: shiftMonth(month, -1) })}
        />
        <Typography.Text strong style={{ textTransform: 'capitalize' }}>
          {formatMonth(month)}
        </Typography.Text>
        <Button
          icon={<RightOutlined />}
          aria-label={t('Mois suivant')}
          onClick={() => update({ [MONTH_PARAM]: shiftMonth(month, 1) })}
        />
        <Button aria-label={t("Aujourd'hui")} onClick={() => update({ [MONTH_PARAM]: undefined })}>
          {t("Aujourd'hui")}
        </Button>
        <Select
          mode="multiple"
          maxTagCount="responsive"
          aria-label={t("Types d'échéances")}
          placeholder={t("Types d'échéances")}
          style={{ minWidth: 240 }}
          value={selectedTypes}
          options={typeOptions}
          onChange={(values: string[]) =>
            update({
              [TYPES_PARAM]: values.length > 0 && values.length < allowedTypes.length ? values.join(',') : undefined
            })
          }
        />
        <Tooltip
          title={
            exportableTypes.length === 0
              ? t('Les audiences et échéances de procédure ne sont pas exportées.')
              : undefined
          }
        >
          <span>
            <Button
              icon={<DownloadOutlined />}
              loading={exporting}
              disabled={exportableTypes.length === 0}
              onClick={() => void exportIcs()}
            >
              {t('Exporter vers mon agenda (.ics)')}
            </Button>
          </span>
        </Tooltip>
      </Space>
      <Typography.Paragraph type="secondary" style={{ fontSize: 'var(--font-size-sm)' }}>
        {t(
          'Le fichier contient les échéances des baux (numéro du bail et bien), sans nom de locataire ni détail de contentieux.'
        )}
      </Typography.Paragraph>
      <p aria-live="polite" style={{ marginBlock: 'var(--space-2)' }}>
        {query.isSuccess ? t('{{count}} échéance(s) sur ce mois.', { count: events.length }) : ''}
      </p>
      {body}
    </>
  );
}
