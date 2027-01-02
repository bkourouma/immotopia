import React, { useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { App, Button, Card, Input, Select, Space, Tabs, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { ThunderboltOutlined } from '@ant-design/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { listBillingRuns, getBillingRun, runBilling } from '../../services/finance-service';
import { BILLING_EXCLUSION_LABELS } from '../../types/finance-types';
import type { BillingExclusionReason, BillingRun, BillingRunSummary } from '../../types/finance-types';
import { detailKey, queryKey, STALE_TIME } from '../../lib/query-keys';
import { useLocalListSearch } from '../../utils/list-search';
import type { SearchCriterion } from '../../utils/list-search';
import {
  PageHeader,
  StateBlock,
  StatusTag,
  MoneyValue,
  StatCard,
  DataView,
  DataCard,
  ConfirmAction
} from '../../components/primitives';
import type { StatusTone } from '../../components/primitives';
import { t } from '../../i18n/t';
import { localizedList, localizedRecord } from '../../i18n/localized';
import { useAgencyFeatures } from '../../hooks/useAgencyFeatures';
import { ModuleNotIncluded } from '../../components/primitives/ModuleNotIncluded';

import { activeLocale } from '../../i18n/format';
import { HelpSectionTitle, helpAnchor } from '../../help';
const { Text, Title } = Typography;

/**
 * Facturation — l'écran « lancer la campagne », récit B3 du lot 1
 * (specs/016-finance-operationnelle/spec.md, User Story 3 ; PLAN §5.3 tâche
 * 1.14).
 *
 * Construit sur le même modèle que les écrans hybrides de la refonte
 * locative — `pages/rental/Installments.tsx`, `Penalties.tsx` — et que ses
 * voisins financiers (`BalanceClients.tsx`) : mêmes primitives, mêmes trois
 * états délégués à `<DataView>`. Ni l'historique ni un compte rendu ne sont
 * paginés par le contrat gelé : chaque tableau est reçu en entier, puis filtré
 * et paginé localement (`useLocalListSearch`, 20 par page).
 *
 * **Le point de conception qui compte : l'idempotence n'est pas un danger.**
 * `runBilling` (`finance-service.ts`) garantit que relancer la même période ne
 * duplique aucune échéance. Le bouton « Relancer » n'est donc jamais rendu
 * `danger`, sa confirmation ne parle d'aucune irréversibilité, et un texte
 * discret au-dessus l'annonce explicitement. Le résultat d'une relance —
 * des baux déjà facturés qui ressortent en exclusion — est rendu par le même
 * `<DataView>` neutre que n'importe quelle exclusion : rien n'y signale un
 * échec.
 *
 * **L'état de liste vit dans l'URL.** La campagne dont le compte rendu est
 * affiché (`?campagne=<id>`), l'onglet du compte rendu (`?detail=`) et les
 * critères de chaque tableau (préfixes `his.`, `fac.`, `exc.`, `av.`) : un lien
 * vers cet écran, partagé ou rechargé, rouvre exactement la même vue.
 *
 * **Vocabulaire (P-1 du PRD).** On *facture*, on *règle*, jamais « débit » ni
 * « crédit ». Les montants passent systématiquement par `<MoneyValue>`, sans
 * préciser `currency` : la devise stockée (`XOF`) s'affiche « FCFA » par le
 * défaut du composant.
 *
 * **Le compte rendu se lit sans rien aller chercher.** Chaque ligne porte un
 * libellé — « Fatoumata Kouassi — Villa Angré 12 » — résolu par le serveur au
 * moment de la campagne et stocké avec elle. L'identifiant reste dans la
 * donnée, pour les clés de ligne, mais ne s'affiche jamais : une gestionnaire
 * qui lit « Bail 3f2a9b8c-… » ne peut rien en faire.
 *
 * Les libellés sont recopiés, pas joints : un compte rendu est une trace. Il
 * doit rester lisible des mois plus tard, même si le bail a été clos depuis.
 */

const MOIS_FR = localizedList(() => [
  'janvier',
  t('février'),
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  t('août'),
  'septembre',
  'octobre',
  'novembre',
  t('décembre')
]);

function capitaliser(mot: string): string {
  return mot.charAt(0).toUpperCase() + mot.slice(1);
}

/**
 * La période nommée seule : « Septembre 2026 ».
 *
 * Distincte de `libellePeriode`, qui porte la préposition. Les deux existaient
 * confondues, si bien que la colonne « Période » affichait « De novembre
 * 2026 » — une préposition sans phrase où se rattacher.
 */
function periodeSeule(mois: number, annee: number): string {
  return capitaliser(`${MOIS_FR[mois - 1] ?? String(mois)} ${annee}`);
}

/**
 * La période dans une phrase : « de septembre 2026 », « d'octobre 2026 ».
 *
 * L'élision est correcte devant voyelle, y compris pour « août » que son
 * accent circonflexe ne dispense pas de la règle.
 */
function libellePeriode(mois: number, annee: number): string {
  const nom = MOIS_FR[mois - 1] ?? String(mois);
  const preposition = /^[aeiouyàâäéèêëîïôöùûü]/i.test(nom) ? `d’${nom}` : `de ${nom}`;
  return `${preposition} ${annee}`;
}

function libelleParDefaut(mois: number, annee: number): string {
  return `Loyer ${libellePeriode(mois, annee)}`;
}

function dateCourte(iso: string): string {
  return new Date(iso).toLocaleDateString(activeLocale());
}

function accord(n: number, singulier: string, pluriel: string): string {
  return `${n} ${n > 1 ? pluriel : singulier}`;
}

/**
 * Libellé français d'un motif d'exclusion.
 *
 * `BILLING_EXCLUSION_LABELS` couvre les six valeurs du type de façon
 * exhaustive — TypeScript l'exige — mais un filet de sécurité reste posé ici :
 * si l'API en renvoyait un jour une septième avant que ce fichier ne soit mis
 * à jour, l'écran ne doit jamais afficher un code brut. Une exclusion sans
 * motif lisible est un défaut.
 */
function libelleMotif(reason: BillingExclusionReason): string {
  return BILLING_EXCLUSION_LABELS[reason] ?? t('Motif non précisé');
}

const OPTIONS_MOIS = localizedList(() => MOIS_FR.map((nom, index) => ({ value: index + 1, label: capitaliser(nom) })));

const STATUT_CAMPAGNE: Record<BillingRun['status'], { tone: StatusTone; label: string }> = localizedRecord(() => ({
  RUNNING: { tone: 'info', label: t('En cours') },
  DONE: { tone: 'success', label: t('Exécutée') },
  FAILED: { tone: 'danger', label: t('Échouée') }
}));

type LigneFacturee = BillingRunSummary['billed'][number];
type LigneExclue = BillingRunSummary['excluded'][number];
type LigneAvance = BillingRunSummary['advancesApplied'][number];

const COLONNES_FACTUREES: ColumnsType<LigneFacturee> = localizedList(() => [
  { title: t('Bail'), dataIndex: 'leaseLabel', key: 'bail' },
  {
    title: t('Montant facturé'),
    key: 'montant',
    align: 'end',
    exportValue: ligne => ligne.amount,
    render: (_, ligne) => <MoneyValue value={ligne.amount} />
  }
]);

const COLONNES_EXCLUES: ColumnsType<LigneExclue> = localizedList(() => [
  { title: t('Bail'), dataIndex: 'leaseLabel', key: 'bail' },
  { title: t('Motif'), key: 'motif', render: (_, ligne) => libelleMotif(ligne.reason) }
]);

const COLONNES_AVANCES: ColumnsType<LigneAvance> = localizedList(() => [
  { title: t('Client'), dataIndex: 'tenantLabel', key: 'client' },
  {
    title: t('Montant imputé'),
    key: 'montant',
    align: 'end',
    exportValue: ligne => ligne.amount,
    render: (_, ligne) => <MoneyValue value={ligne.amount} />
  }
]);

const ONGLETS_DETAIL = ['factures', 'exclus', 'avances'] as const;
type OngletDetail = (typeof ONGLETS_DETAIL)[number];

// Accesseurs de recherche : constantes de module (identité stable, filtrage mémoïsé).
const TEXTE_FACTUREES = [(ligne: LigneFacturee) => ligne.leaseLabel];
const ACCESSEURS_FACTUREES = { montant: (ligne: LigneFacturee) => ligne.amount };

const TEXTE_EXCLUES = [(ligne: LigneExclue) => ligne.leaseLabel, (ligne: LigneExclue) => libelleMotif(ligne.reason)];
const ACCESSEURS_EXCLUES = { motif: (ligne: LigneExclue) => ligne.reason };

const TEXTE_AVANCES = [(ligne: LigneAvance) => ligne.tenantLabel];
const ACCESSEURS_AVANCES = { montant: (ligne: LigneAvance) => ligne.amount };

const TEXTE_HISTORIQUE = [
  (campagne: BillingRun) => campagne.label,
  (campagne: BillingRun) => periodeSeule(campagne.periodMonth, campagne.periodYear),
  (campagne: BillingRun) => libellePeriode(campagne.periodMonth, campagne.periodYear)
];
const ACCESSEURS_HISTORIQUE = {
  statut: (campagne: BillingRun) => campagne.status,
  annee: (campagne: BillingRun) => campagne.periodYear,
  executee: (campagne: BillingRun) => campagne.finishedAt
};

/** Baux facturés : préfixe d'URL `fac`, liste locale (le résumé de la campagne arrive en entier). */
function TableauFactures({ lignes }: { lignes: LigneFacturee[] }) {
  const criteres: SearchCriterion[] = [
    { key: 'q', type: 'text', label: t('Rechercher'), placeholder: t('Locataire, bien…') },
    { key: 'montant', type: 'numberRange', label: t('Montant facturé'), unit: 'FCFA', primary: true }
  ];
  const local = useLocalListSearch<LigneFacturee>(lignes, {
    paramPrefix: 'fac',
    criteria: criteres,
    text: TEXTE_FACTUREES,
    accessors: ACCESSEURS_FACTUREES
  });
  return (
    <DataView<LigneFacturee>
      helpId="finance.facturation.factures"
      {...local.dataViewProps}
      search={{ ...local.searchProps, 'aria-label': t('Rechercher dans les baux facturés') }}
      emptyDescription={t('Aucun bail facturé pour cette période.')}
      columns={COLONNES_FACTUREES}
      rowKey={ligne => ligne.installmentId}
      aria-label={t('Baux facturés')}
      export={{ filename: t('Baux facturés'), fetchAll: local.exportAll }}
      renderCard={ligne => (
        <DataCard
          title={ligne.leaseLabel}
          aria-label={t('Bail {{leaseLabel}} facturé', { leaseLabel: ligne.leaseLabel })}
          highlight={<MoneyValue value={ligne.amount} />}
        />
      )}
    />
  );
}

/**
 * Baux exclus : préfixe `exc`. Une campagne sans exclusion est une bonne
 * campagne : la phrase d'état vide le dit, elle ne constate pas une absence.
 */
function TableauExclus({ lignes }: { lignes: LigneExclue[] }) {
  const criteres: SearchCriterion[] = [
    { key: 'q', type: 'text', label: t('Rechercher'), placeholder: t('Locataire, bien, motif…') },
    {
      key: 'motif',
      type: 'multiSelect',
      label: t('Motif'),
      primary: true,
      options: (Object.keys(BILLING_EXCLUSION_LABELS) as BillingExclusionReason[]).map(raison => ({
        value: raison,
        label: BILLING_EXCLUSION_LABELS[raison]
      }))
    }
  ];
  const local = useLocalListSearch<LigneExclue>(lignes, {
    paramPrefix: 'exc',
    criteria: criteres,
    text: TEXTE_EXCLUES,
    accessors: ACCESSEURS_EXCLUES
  });
  return (
    <DataView<LigneExclue>
      helpId="finance.facturation.exclus"
      {...local.dataViewProps}
      search={{ ...local.searchProps, 'aria-label': t('Rechercher dans les baux exclus') }}
      emptyDescription={t("Aucun bail exclu : la campagne a facturé l'ensemble des baux éligibles.")}
      columns={COLONNES_EXCLUES}
      rowKey={ligne => ligne.leaseId}
      aria-label={t('Baux exclus')}
      export={{ filename: t('Baux exclus'), fetchAll: local.exportAll }}
      renderCard={ligne => (
        <DataCard
          title={ligne.leaseLabel}
          aria-label={t('Bail {{leaseLabel}} exclu', { leaseLabel: ligne.leaseLabel })}
          fields={[{ label: t('Motif'), value: libelleMotif(ligne.reason) }]}
        />
      )}
    />
  );
}

/** Avances imputées : préfixe `av`. La ligne ne porte que le client (pas de libellé de bail). */
function TableauAvances({ lignes }: { lignes: LigneAvance[] }) {
  const criteres: SearchCriterion[] = [
    { key: 'q', type: 'text', label: t('Rechercher'), placeholder: t('Client…') },
    { key: 'montant', type: 'numberRange', label: t('Montant imputé'), unit: 'FCFA', primary: true }
  ];
  const local = useLocalListSearch<LigneAvance>(lignes, {
    paramPrefix: 'av',
    criteria: criteres,
    text: TEXTE_AVANCES,
    accessors: ACCESSEURS_AVANCES
  });
  return (
    <DataView<LigneAvance>
      helpId="finance.facturation.avances"
      {...local.dataViewProps}
      search={{ ...local.searchProps, 'aria-label': t('Rechercher dans les avances imputées') }}
      emptyDescription={t('Aucune avance à imputer sur cette période.')}
      columns={COLONNES_AVANCES}
      rowKey={ligne => `${ligne.installmentId}-${ligne.sourcePaymentId}`}
      aria-label={t('Avances imputées')}
      export={{ filename: t('Avances imputées'), fetchAll: local.exportAll }}
      renderCard={ligne => (
        <DataCard
          title={ligne.tenantLabel}
          aria-label={t('Avance imputée pour {{tenantLabel}}', { tenantLabel: ligne.tenantLabel })}
          highlight={<MoneyValue value={ligne.amount} />}
        />
      )}
    />
  );
}

/**
 * Le détail d'un compte rendu en trois onglets paresseux (`destroyOnHidden`) :
 * un seul tableau est monté à la fois. L'onglet actif vit dans l'URL
 * (`?detail=factures|exclus|avances`) ; chaque tableau a sa recherche, son
 * préfixe d'URL et sa pagination locale (20 par page).
 * Le parent le monte avec `key={run.id}`.
 */
function DetailCompteRendu({ resume }: { resume: BillingRunSummary }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const brut = searchParams.get('detail');
  const onglet: OngletDetail = (ONGLETS_DETAIL as readonly string[]).includes(brut ?? '')
    ? (brut as OngletDetail)
    : 'factures';

  const changerOnglet = (cle: string) => {
    setSearchParams(
      prev => {
        const next = new URLSearchParams(prev);
        next.set('detail', cle);
        return next;
      },
      { replace: true }
    );
  };

  return (
    <Tabs
      activeKey={onglet}
      onChange={changerOnglet}
      destroyOnHidden
      items={[
        {
          key: 'factures',
          label: `${t('Baux facturés')} (${resume.billed.length})`,
          children: <TableauFactures lignes={resume.billed} />
        },
        {
          key: 'exclus',
          label: `${t('Baux exclus')} (${resume.excluded.length})`,
          children: <TableauExclus lignes={resume.excluded} />
        },
        {
          key: 'avances',
          label: `${t('Avances imputées')} (${resume.advancesApplied.length})`,
          children: <TableauAvances lignes={resume.advancesApplied} />
        }
      ]}
    />
  );
}

interface HistoriqueProps {
  campagnes: BillingRun[] | undefined;
  loading: boolean;
  fetching: boolean;
  error: unknown;
  onRetry: () => void;
  onOpen: (id: string) => void;
}

/** Historique des campagnes : préfixe `his`, liste locale (≤ 12 campagnes par an). */
function HistoriqueCampagnes({ campagnes, loading, fetching, error, onRetry, onOpen }: HistoriqueProps) {
  const annees = useMemo(
    () => Array.from(new Set((campagnes ?? []).map(c => c.periodYear))).sort((a, b) => b - a),
    [campagnes]
  );
  const criteres: SearchCriterion[] = [
    { key: 'q', type: 'text', label: t('Rechercher'), placeholder: t('Libellé, période…') },
    {
      key: 'statut',
      type: 'multiSelect',
      label: t('Statut'),
      primary: true,
      options: (Object.keys(STATUT_CAMPAGNE) as BillingRun['status'][]).map(statut => ({
        value: statut,
        label: STATUT_CAMPAGNE[statut].label
      }))
    },
    {
      key: 'annee',
      type: 'select',
      label: t('Année'),
      primary: true,
      options: annees.map(annee => ({ value: String(annee), label: String(annee) }))
    },
    { key: 'executee', type: 'dateRange', label: t('Exécutée le') }
  ];
  const local = useLocalListSearch<BillingRun>(campagnes, {
    paramPrefix: 'his',
    criteria: criteres,
    text: TEXTE_HISTORIQUE,
    accessors: ACCESSEURS_HISTORIQUE
  });

  const colonnes: ColumnsType<BillingRun> = [
    { title: t('Période'), key: 'periode', render: (_, c) => periodeSeule(c.periodMonth, c.periodYear) },
    { title: t('Libellé'), dataIndex: 'label', key: 'libelle' },
    {
      title: t('Statut'),
      key: 'statut',
      render: (_, c) => {
        const s = STATUT_CAMPAGNE[c.status];
        return <StatusTag status={c.status} tone={s.tone} label={s.label} />;
      }
    },
    { title: t('Exécutée le'), key: 'date', render: (_, c) => (c.finishedAt ? dateCourte(c.finishedAt) : '—') },
    {
      title: t('Actions'),
      key: 'actions',
      align: 'end',
      render: (_, c) => (
        <Button type="link" onClick={() => onOpen(c.id)}>
          {t('Voir le compte rendu')}
        </Button>
      )
    }
  ];

  return (
    <DataView<BillingRun>
      helpId="finance.facturation.historique"
      {...local.dataViewProps}
      search={{ ...local.searchProps, 'aria-label': t("Rechercher dans l'historique des campagnes") }}
      loading={loading}
      isReloading={fetching && !loading}
      error={error ? t("Impossible de charger l'historique des campagnes.") : null}
      errorCause={error}
      onRetry={onRetry}
      emptyDescription={t("Aucune campagne n'a encore été exécutée.")}
      columns={colonnes}
      rowKey={c => c.id}
      aria-label={t('Historique des campagnes')}
      export={{ filename: t('Historique des campagnes'), fetchAll: local.exportAll }}
      renderCard={c => {
        const s = STATUT_CAMPAGNE[c.status];
        return (
          <DataCard
            title={c.label}
            aria-label={t('Campagne {{label}}', { label: c.label })}
            subtitle={periodeSeule(c.periodMonth, c.periodYear)}
            status={<StatusTag status={c.status} tone={s.tone} label={s.label} />}
            fields={[{ label: t('Exécutée le'), value: c.finishedAt ? dateCourte(c.finishedAt) : '—' }]}
            onOpen={() => onOpen(c.id)}
          />
        );
      }}
    />
  );
}

interface CompteRenduProps {
  run: BillingRun | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}

function CompteRendu({ run, loading, error, onRetry }: CompteRenduProps) {
  if (loading) {
    return <StateBlock variant="loading" />;
  }

  if (error) {
    return (
      <StateBlock
        variant="error"
        description={error}
        actions={[{ label: t('Réessayer'), onClick: onRetry, primary: true }]}
      />
    );
  }

  if (!run) return null;

  const statut = STATUT_CAMPAGNE[run.status];
  const resume = run.summary;

  return (
    <Card style={{ marginBottom: 'var(--space-6)' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 'var(--space-3)',
          marginBottom: 'var(--space-4)'
        }}
      >
        <div>
          <Title level={4} style={{ margin: 0 }}>
            <HelpSectionTitle title={`${t('Compte rendu —')} ${run.label}`} helpId="finance.facturation.compte-rendu" />
          </Title>
          <Text type="secondary">
            {capitaliser(libellePeriode(run.periodMonth, run.periodYear))} {t('· Exécutée le')}{' '}
            {dateCourte(run.finishedAt || run.startedAt)}
          </Text>
        </div>
        <StatusTag status={run.status} tone={statut.tone} label={statut.label} />
      </div>

      {run.status === 'FAILED' && (
        <StateBlock
          variant="error"
          title={t('Cette campagne a échoué')}
          description={t("Aucun compte rendu n'a pu être produit pour cette exécution.")}
        />
      )}

      {run.status === 'RUNNING' && <StateBlock variant="loading" title={t("Campagne en cours d'exécution…")} />}

      {resume && (
        <>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: 'var(--space-3)',
              marginBottom: 'var(--space-6)'
            }}
          >
            <StatCard label={t('Baux facturés')} value={String(resume.billed.length)} tone="positive" />
            <StatCard label={t('Baux exclus')} value={String(resume.excluded.length)} />
            <StatCard label={t('Avances imputées')} value={String(resume.advancesApplied.length)} tone="positive" />
          </div>

          <DetailCompteRendu key={run.id} resume={resume} />
        </>
      )}
    </Card>
  );
}

export const Facturation: React.FC = () => {
  const { message } = App.useApp();
  const { tenantId } = useParams<{ tenantId: string }>();
  // Locatif : sans gestion locative (RENTAL), ni campagne ni balance de locataires (BUG-051).
  const features = useAgencyFeatures(tenantId);
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const campagneId = searchParams.get('campagne');

  const anneeCourante = new Date().getFullYear();
  const [anneeChoisie, setAnneeChoisie] = useState(anneeCourante);
  const [moisChoisi, setMoisChoisi] = useState(new Date().getMonth() + 1);
  const [libelleModifie, setLibelleModifie] = useState(false);
  const [libelle, setLibelle] = useState(() => libelleParDefaut(moisChoisi, anneeCourante));

  // Le libellé suit le mois et l'année tant que la gestionnaire ne l'a pas
  // modifié à la main : elle peut toujours reprendre la proposition
  // automatique en changeant à nouveau la période.
  useEffect(() => {
    if (!libelleModifie) setLibelle(libelleParDefaut(moisChoisi, anneeChoisie));
  }, [moisChoisi, anneeChoisie, libelleModifie]);

  const optionsAnnees = useMemo(
    () => [anneeCourante - 1, anneeCourante, anneeCourante + 1].map(a => ({ value: a, label: String(a) })),
    [anneeCourante]
  );

  const {
    data: campagnesData,
    isPending: historiqueEnAttente,
    isFetching: historiqueEnCours,
    error: erreurHistorique,
    refetch: refetchHistorique
  } = useQuery({
    queryKey: queryKey('billing-runs', tenantId),
    queryFn: () => listBillingRuns(tenantId as string),
    enabled: Boolean(tenantId),
    staleTime: STALE_TIME.list
  });

  const campagnes = campagnesData ?? [];
  const campagneExistante = campagnes.find(c => c.periodYear === anneeChoisie && c.periodMonth === moisChoisi);

  const {
    data: rapport,
    isPending: rapportEnAttente,
    error: erreurRapport,
    refetch: refetchRapport
  } = useQuery({
    queryKey: detailKey('billing-runs', tenantId, campagneId ?? ''),
    queryFn: () => getBillingRun(tenantId as string, campagneId as string),
    enabled: Boolean(tenantId) && Boolean(campagneId),
    staleTime: STALE_TIME.list
  });

  const ouvrirCampagne = (id: string) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.set('campagne', id);
      return next;
    });
  };

  const handleLaunch = async () => {
    if (!tenantId) return;
    try {
      const run = await runBilling(tenantId, { periodYear: anneeChoisie, periodMonth: moisChoisi, label: libelle });
      // Le résultat est déjà connu : pas besoin d'attendre un second
      // aller-retour pour afficher son compte rendu.
      queryClient.setQueryData(detailKey('billing-runs', tenantId, run.id), run);
      // Cible précisément la clé de l'historique non filtré — pas un simple
      // préfixe `['billing-runs', tenantId]`, qui invaliderait aussi la clé de
      // détail juste amorcée ci-dessus et déclencherait un second
      // aller-retour inutile pour une donnée déjà en main.
      await queryClient.invalidateQueries({ queryKey: queryKey('billing-runs', tenantId) });
      ouvrirCampagne(run.id);

      const nbFactures = run.summary?.billed.length ?? 0;
      const nbExclus = run.summary?.excluded.length ?? 0;
      message.success(
        t('Campagne exécutée : {{value}}, {{value2}}.', {
          value: accord(nbFactures, t('bail facturé'), t('baux facturés')),
          value2: accord(nbExclus, 'bail exclu', 'baux exclus')
        })
      );
    } catch (err: any) {
      message.error(err?.response?.data?.message || t('Le lancement de la campagne a échoué.'));
    }
  };

  if (!tenantId) {
    return <StateBlock variant="empty" title={t('Aucune agence sélectionnée')} />;
  }

  if (features.ready && !features.has('RENTAL')) {
    return <ModuleNotIncluded />;
  }

  const titreConfirmation = campagneExistante
    ? t('Relancer la campagne « {{libelle}} » ?', { libelle: libelle })
    : t('Lancer la campagne « {{libelle}} » ?', { libelle: libelle });

  const descriptionConfirmation = campagneExistante ? (
    <>
      {t('Une campagne a déjà été exécutée pour cette période, le')}{' '}
      {dateCourte(campagneExistante.finishedAt || campagneExistante.startedAt)}.{' '}
      {t(
        'Relancer ne crée aucun doublon : les baux déjà facturés ressortiront simplement en exclusion, et seuls les baux nouvellement éligibles seront facturés.'
      )}
    </>
  ) : (
    <>
      {t(
        'Une échéance sera créée pour chaque bail actif éligible sur cette période. Les baux suspendus, hors durée de bail, déjà facturés ou sans loyer renseigné seront exclus, chacun avec son motif.'
      )}
    </>
  );

  return (
    <>
      <PageHeader
        helpId="finance.facturation.page"
        title={t('Facturation')}
        subtitle={campagnes.length > 0 ? `${campagnes.length} campagne${campagnes.length > 1 ? 's' : ''}` : undefined}
      />

      <Card style={{ marginBottom: 'var(--space-6)' }}>
        <Title level={4} style={{ marginTop: 0 }}>
          <HelpSectionTitle title={t('Lancer la facturation du mois')} helpId="finance.facturation.lancer" />
        </Title>

        <Space
          wrap
          size="middle"
          align="end"
          style={{ marginBottom: 'var(--space-3)', width: '100%' }}
          {...helpAnchor('facturation-periode')}
        >
          <div>
            <div>
              <label htmlFor="facturation-mois">{t('Mois')}</label>
            </div>
            <Select
              id="facturation-mois"
              style={{ width: 180 }}
              value={moisChoisi}
              onChange={setMoisChoisi}
              showSearch
              optionFilterProp="label"
              options={OPTIONS_MOIS}
            />
          </div>
          <div>
            <div>
              <label htmlFor="facturation-annee">{t('Année')}</label>
            </div>
            <Select
              id="facturation-annee"
              style={{ width: 120 }}
              value={anneeChoisie}
              onChange={setAnneeChoisie}
              showSearch
              optionFilterProp="label"
              options={optionsAnnees}
            />
          </div>
          <div style={{ minWidth: 260, flex: 1 }}>
            <div>
              <label htmlFor="facturation-libelle">{t('Libellé')}</label>
            </div>
            <Input
              id="facturation-libelle"
              value={libelle}
              onChange={event => {
                setLibelle(event.target.value);
                setLibelleModifie(true);
              }}
            />
          </div>
        </Space>

        {/* Le point qui compte : la campagne est idempotente côté serveur.
            Ce n'est pas une action destructive qu'il faudrait faire craindre —
            un avertissement anxiogène sur une opération sans risque
            apprendrait à l'ignorer. */}
        <Text type="secondary" style={{ display: 'block', marginBottom: 'var(--space-4)' }}>
          {t(
            "Cette opération est sans risque : relancer une période déjà facturée ne crée aucun doublon d'échéance. Les baux déjà à jour ressortent simplement dans les exclusions, avec ce motif."
          )}
        </Text>

        <ConfirmAction
          title={titreConfirmation}
          description={descriptionConfirmation}
          okText={campagneExistante ? t('Relancer la campagne') : t('Lancer')}
          onConfirm={handleLaunch}
        >
          <Button type="primary" icon={<ThunderboltOutlined />} {...helpAnchor('facturation-lancer')}>
            {campagneExistante ? t('Relancer la campagne') : t('Lancer la campagne')}
          </Button>
        </ConfirmAction>
      </Card>

      {campagneId ? (
        <CompteRendu
          run={rapport ?? null}
          loading={rapportEnAttente}
          error={erreurRapport ? t('Impossible de charger ce compte rendu.') : null}
          onRetry={() => refetchRapport()}
        />
      ) : (
        <Card style={{ marginBottom: 'var(--space-6)' }}>
          <Text type="secondary">
            {t("Lancez une campagne ci-dessus, ou choisissez-en une dans l'historique pour afficher son compte rendu.")}
          </Text>
        </Card>
      )}

      <Title level={4}>{t('Historique des campagnes')}</Title>
      <div {...helpAnchor('facturation-historique')}>
        <HistoriqueCampagnes
          campagnes={campagnesData}
          loading={historiqueEnAttente}
          fetching={historiqueEnCours}
          error={erreurHistorique}
          onRetry={() => refetchHistorique()}
          onOpen={ouvrirCampagne}
        />
      </div>
    </>
  );
};
