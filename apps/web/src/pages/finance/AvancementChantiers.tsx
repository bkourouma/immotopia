import React, { useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button, Drawer, Progress } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useQuery } from '@tanstack/react-query';
import { DataCard, DataView, PageHeader, StatusTag } from '../../components/primitives';
import { SiteProgressSection, jourDuReleve } from '../../components/finance/SiteProgressSection';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { t } from '../../i18n/t';
import { queryKey, STALE_TIME } from '../../lib/query-keys';
import { listSitesProgressBoard } from '../../services/finance-lot3-service';
import { SITE_STATUS_LABELS } from '../../types/finance-lot2-types';
import type { ConstructionSiteStatus } from '../../types/finance-lot2-types';
import type { SiteProgressBoardRow } from '../../types/finance-lot3-types';

/**
 * Avancement des chantiers : l'écran du chef de chantier, pensé pour le
 * téléphone, SANS AUCUN MONTANT.
 *
 * Il lit `GET …/finance/sites-progress` (droit de saisie de l'avancement OU
 * lecture des comptes) et n'appelle jamais la liste des chantiers, leur fiche,
 * leur détail ni un budget : ces routes exigent la lecture des comptes de
 * tiers, que le chef de chantier n'a pas, et leur forme porte des coûts.
 *
 * Une ligne ouvre un tiroir qui reprend `SiteProgressSection` : l'historique
 * des relevés et, pour qui en a le droit, le formulaire de saisie. La liste est
 * rangée sous sa propre entité `sites-progress-board` : l'enregistrement d'un relevé
 * invalide ce préfixe (voir `SiteProgressSection`) et la liste se rafraîchit.
 */

function libelleStatut(status: string): string {
  return SITE_STATUS_LABELS[status as ConstructionSiteStatus] ?? status;
}

function dernierReleve(iso: string | null): string {
  return iso ? jourDuReleve(iso) : t('Aucun relevé');
}

const BarreAvancement: React.FC<{ percent: number }> = ({ percent }) => (
  <Progress
    percent={percent}
    size="small"
    format={valeur => `${valeur ?? 0} %`}
    style={{ minWidth: 120, marginBlockEnd: 0 }}
  />
);

export const AvancementChantiers: React.FC = () => {
  const { tenantId } = useParams<{ tenantId: string }>();
  const { isMobile } = useBreakpoint();
  const [chantier, setChantier] = useState<SiteProgressBoardRow | null>(null);
  const [pageDemandee, setPage] = useState(1);
  const [taillePage, setTaillePage] = useState(20);

  const { data, isPending, isFetching, error, refetch } = useQuery({
    queryKey: queryKey('sites-progress-board', tenantId),
    queryFn: () => listSitesProgressBoard(tenantId as string),
    enabled: Boolean(tenantId),
    staleTime: STALE_TIME.list
  });

  const chantiers = data ?? [];
  // La liste peut rétrécir pendant qu'on est sur une page élevée : on revient dans les bornes.
  const page = Math.min(pageDemandee, Math.max(1, Math.ceil(chantiers.length / taillePage)));
  const ouvrir = (ligne: SiteProgressBoardRow) => setChantier(ligne);

  const colonnes: ColumnsType<SiteProgressBoardRow> = [
    {
      title: t('Chantier'),
      key: 'nom',
      render: (_, c) => (
        <>
          <div>{c.name}</div>
          {c.zone && <div style={{ color: 'var(--text-secondary)' }}>{c.zone}</div>}
        </>
      ),
      exportValue: c => c.name
    },
    {
      title: t('Statut'),
      key: 'statut',
      render: (_, c) => <StatusTag status={c.status} label={libelleStatut(c.status)} />,
      exportValue: c => libelleStatut(c.status)
    },
    {
      title: t('Avancement'),
      key: 'avancement',
      width: 200,
      render: (_, c) => <BarreAvancement percent={c.progressPercent} />,
      exportValue: c => c.progressPercent
    },
    {
      title: t('Dernier relevé'),
      key: 'dernier-releve',
      render: (_, c) => dernierReleve(c.lastEntryDate),
      exportValue: c => dernierReleve(c.lastEntryDate)
    },
    {
      title: t('Actions'),
      key: 'actions',
      align: 'end',
      render: (_, c) => (
        <Button type="link" onClick={() => ouvrir(c)}>
          {t("Voir l'avancement")}
        </Button>
      ),
      exportValue: () => ''
    }
  ];

  return (
    <>
      <PageHeader
        helpId="finance.avancement-chantiers.page"
        title={t('Avancement des chantiers')}
        subtitle={t("Relevez l'avancement physique de vos chantiers.")}
      />

      <DataView<SiteProgressBoardRow>
        items={chantiers.slice((page - 1) * taillePage, page * taillePage)}
        total={chantiers.length}
        page={page}
        pageSize={taillePage}
        onPageChange={(p, taille) => {
          setPage(taille !== taillePage ? 1 : p);
          setTaillePage(taille);
        }}
        loading={isPending && !error}
        isReloading={isFetching && !isPending}
        error={error ? t("Impossible de charger l'avancement des chantiers.") : null}
        errorCause={error}
        onRetry={() => void refetch()}
        emptyDescription={t("Aucun chantier n'est encore enregistré.")}
        columns={colonnes}
        rowKey={c => c.id}
        aria-label={t('Avancement des chantiers')}
        renderCard={c => (
          <DataCard
            title={c.name}
            aria-label={c.name}
            subtitle={c.zone ?? undefined}
            status={<StatusTag status={c.status} label={libelleStatut(c.status)} />}
            highlight={<BarreAvancement percent={c.progressPercent} />}
            fields={[{ label: t('Dernier relevé'), value: dernierReleve(c.lastEntryDate) }]}
            onOpen={() => ouvrir(c)}
          />
        )}
      />

      <Drawer
        open={chantier !== null}
        onClose={() => setChantier(null)}
        title={chantier?.name}
        size={isMobile ? '100%' : 640}
        destroyOnHidden
      >
        {chantier && tenantId && (
          <SiteProgressSection tenantId={tenantId} siteId={chantier.id} verrouille={chantier.closedAt !== null} />
        )}
      </Drawer>
    </>
  );
};

export default AvancementChantiers;
