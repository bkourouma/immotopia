import React, { useContext, useState } from 'react';
import { Alert, Button, DatePicker, Input, InputNumber, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import type { Dayjs } from 'dayjs';
import AuthContext from '../../context/AuthContext';
import { DataCard, DataView } from '../primitives';
import { activeLocale } from '../../i18n/format';
import { t } from '../../i18n/t';
import { feedback } from '../../lib/feedback';
import { detailKey, entityKeyPrefix, STALE_TIME } from '../../lib/query-keys';
import { listSiteProgress, recordSiteProgress } from '../../services/finance-lot3-service';
import type { SiteProgressEntry } from '../../types/finance-lot3-types';

const { Text } = Typography;

/** Astérisque des champs obligatoires, hors du `<label>` (même usage que `Chantiers.tsx`). */
const MarqueObligatoire: React.FC = () => (
  <span className="text-red-500" aria-hidden="true">
    *
  </span>
);

const STYLE_ETIQUETTE: React.CSSProperties = { display: 'block', marginBlockEnd: 'var(--space-1)' };

/**
 * Avancement daté d'un chantier : l'historique et, pour qui gère les chantiers,
 * la saisie d'un nouveau relevé.
 *
 * Règles du serveur (`packages/api/src/lib/finance/site-progress.ts`) que cet
 * écran ne contourne pas :
 * - l'historique est en ajout seul : ni modification ni suppression ;
 * - la carte « Avancement » de la fiche reprend le relevé dont la DATE est la
 *   plus récente. Le serveur rend la liste déjà triée ainsi : la première ligne
 *   est donc le relevé en vigueur ;
 * - une date future serait « le plus récent » et figerait la carte : le
 *   sélecteur la refuse.
 *
 * Le commentaire est du texte saisi par un utilisateur, rendu comme texte React.
 * Une chaîne vide est refusée par le serveur : on envoie `null`.
 */

const MAX_NOTE = 500;

// `entryDate` est un jour calendaire stocké à minuit UTC : l'afficher en UTC
// évite de reculer d'un jour dans un fuseau à l'ouest de Greenwich.
export function jourDuReleve(iso: string): string {
  return new Date(iso).toLocaleDateString(activeLocale(), { timeZone: 'UTC' });
}

function dateDeSaisie(iso: string): string {
  return new Date(iso).toLocaleDateString(activeLocale());
}

function messageDErreur(err: unknown): string {
  const message = (err as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
  return typeof message === 'string' && message ? message : t("L'enregistrement de l'avancement a échoué.");
}

function pourcentageValide(valeur: number | null): valeur is number {
  return valeur !== null && Number.isInteger(valeur) && valeur >= 0 && valeur <= 100;
}

/**
 * Enregistrement d'un relevé. `onSucces` remet le formulaire à zéro ; les
 * invalidations font suivre la liste, la carte « Avancement » de la fiche (le
 * préfixe `construction-sites` couvre le détail du chantier et la liste des
 * chantiers) et le tableau de bord.
 */
function useEnregistrerAvancement(tenantId: string, siteId: string, onSucces: () => void) {
  const queryClient = useQueryClient();
  const [erreur, setErreur] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: (saisie: { date: Dayjs; percent: number; commentaire: string }) => {
      const note = saisie.commentaire.trim();
      return recordSiteProgress(tenantId, {
        siteId,
        entryDate: saisie.date.format('YYYY-MM-DD'),
        percent: saisie.percent,
        note: note === '' ? null : note
      });
    },
    onSuccess: async () => {
      feedback.success(t('Avancement enregistré.'));
      setErreur(null);
      onSucces();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: detailKey('site-progress', tenantId, siteId) }),
        queryClient.invalidateQueries({ queryKey: entityKeyPrefix('construction-sites', tenantId) }),
        queryClient.invalidateQueries({ queryKey: entityKeyPrefix('sites-dashboard', tenantId) }),
        queryClient.invalidateQueries({ queryKey: entityKeyPrefix('sites-progress-board', tenantId) })
      ]);
    },
    onError: err => setErreur(messageDErreur(err))
  });
  return { mutation, erreur, effacerErreur: () => setErreur(null) };
}

/** Formulaire de saisie, rendu seulement pour qui a le droit de gérer les chantiers. */
const FormulaireAvancement: React.FC<{ tenantId: string; siteId: string }> = ({ tenantId, siteId }) => {
  const [date, setDate] = useState<Dayjs>(() => dayjs());
  const [percent, setPercent] = useState<number | null>(null);
  const [commentaire, setCommentaire] = useState('');
  const [verifie, setVerifie] = useState(false);
  const { mutation, erreur, effacerErreur } = useEnregistrerAvancement(tenantId, siteId, () => {
    setDate(dayjs());
    setPercent(null);
    setCommentaire('');
    setVerifie(false);
  });

  const envoyer = () => {
    if (mutation.isPending) return;
    setVerifie(true);
    if (!pourcentageValide(percent)) return;
    effacerErreur();
    mutation.mutate({ date, percent, commentaire });
  };

  const pourcentageRefuse = verifie && !pourcentageValide(percent);

  return (
    <form
      aria-label={t("Saisir l'avancement")}
      onSubmit={e => {
        e.preventDefault();
        envoyer();
      }}
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
        gap: 'var(--space-3)',
        marginBottom: 'var(--space-6)'
      }}
    >
      <div>
        <label htmlFor="avancement-date" style={STYLE_ETIQUETTE}>
          {t('Date du relevé')} <MarqueObligatoire />
        </label>
        <DatePicker
          id="avancement-date"
          aria-required
          style={{ width: '100%' }}
          format="DD/MM/YYYY"
          allowClear={false}
          value={date}
          onChange={v => setDate(v ?? dayjs())}
          disabledDate={jour => jour.isAfter(dayjs(), 'day')}
        />
      </div>
      <div>
        <label htmlFor="avancement-pourcentage" style={STYLE_ETIQUETTE}>
          {t('Avancement (%)')} <MarqueObligatoire />
        </label>
        <InputNumber
          id="avancement-pourcentage"
          aria-required
          aria-invalid={pourcentageRefuse}
          aria-describedby={pourcentageRefuse ? 'avancement-pourcentage-erreur' : undefined}
          style={{ width: '100%' }}
          precision={0}
          value={percent}
          status={pourcentageRefuse ? 'error' : undefined}
          onChange={v => setPercent(typeof v === 'number' ? v : null)}
        />
        {pourcentageRefuse && (
          <Text type="danger" role="alert" id="avancement-pourcentage-erreur" style={{ display: 'block' }}>
            {t("L'avancement doit être un nombre entier de 0 à 100.")}
          </Text>
        )}
      </div>
      <div style={{ gridColumn: '1 / -1' }}>
        <label htmlFor="avancement-commentaire" style={STYLE_ETIQUETTE}>
          {t('Commentaire (facultatif)')}
        </label>
        <Input.TextArea
          id="avancement-commentaire"
          rows={2}
          maxLength={MAX_NOTE}
          showCount
          value={commentaire}
          onChange={e => setCommentaire(e.target.value)}
        />
      </div>
      {erreur && (
        <div style={{ gridColumn: '1 / -1' }}>
          <Alert type="error" showIcon message={erreur} />
        </div>
      )}
      <div style={{ gridColumn: '1 / -1' }}>
        <Button type="primary" htmlType="submit" loading={mutation.isPending} disabled={mutation.isPending}>
          {t("Enregistrer l'avancement")}
        </Button>
        <Text type="secondary" style={{ display: 'block', marginTop: 'var(--space-2)' }}>
          {t(
            'La carte « Avancement » de la fiche reprend le relevé dont la date est la plus récente. Un relevé ne se modifie ni ne se supprime : pour corriger, saisissez-en un nouveau.'
          )}
        </Text>
      </div>
    </form>
  );
};

/**
 * Colonnes de l'historique. `exportValue` : le rendu de la première colonne est
 * un fragment (date + étiquette) que l'export lirait comme « 15/09/2026Dernier
 * relevé ». La date sort en texte localisé (UTC) : un `Date` serait relu dans le
 * fuseau local par l'export et pourrait reculer d'un jour.
 */
export function colonnesAvancement(enVigueur: string | undefined): ColumnsType<SiteProgressEntry> {
  return [
    {
      title: t('Date du relevé'),
      key: 'date',
      width: 190,
      exportValue: r => jourDuReleve(r.entryDate),
      render: (_, r) => (
        <>
          {jourDuReleve(r.entryDate)}
          {r.id === enVigueur && (
            <Tag color="blue" style={{ marginInlineStart: 'var(--space-2)' }}>
              {t('Dernier relevé')}
            </Tag>
          )}
        </>
      )
    },
    {
      title: t('Avancement'),
      key: 'percent',
      width: 120,
      exportValue: r => r.percent,
      render: (_, r) => `${r.percent} %`
    },
    { title: t('Commentaire'), key: 'note', render: (_, r) => r.note || '—' },
    { title: t('Saisi par'), key: 'auteur', render: (_, r) => r.createdByLabel || '—' },
    { title: t('Saisi le'), key: 'saisi', width: 130, render: (_, r) => dateDeSaisie(r.createdAt) }
  ];
}

/** Historique des relevés, du plus récent au plus ancien, en pagination locale. */
const ListeAvancements: React.FC<{ tenantId: string; siteId: string }> = ({ tenantId, siteId }) => {
  const [page, setPage] = useState(1);
  const [taillePage, setTaillePage] = useState(20);
  const { data, isPending, isFetching, error, refetch } = useQuery({
    queryKey: detailKey('site-progress', tenantId, siteId),
    queryFn: () => listSiteProgress(tenantId, siteId),
    staleTime: STALE_TIME.list
  });

  const releves = data ?? [];
  const enVigueur = releves[0]?.id;

  return (
    <DataView<SiteProgressEntry>
      helpId="finance.chantier.avancement"
      items={releves.slice((page - 1) * taillePage, page * taillePage)}
      total={releves.length}
      page={page}
      pageSize={taillePage}
      onPageChange={(p, taille) => {
        setPage(taille !== taillePage ? 1 : p);
        setTaillePage(taille);
      }}
      loading={isPending && !error}
      isReloading={isFetching && !isPending}
      error={error ? t("Impossible de charger l'avancement de ce chantier.") : null}
      errorCause={error}
      onRetry={() => void refetch()}
      emptyDescription={t("Aucun avancement n'a encore été saisi sur ce chantier.")}
      columns={colonnesAvancement(enVigueur)}
      rowKey={r => r.id}
      aria-label={t('Avancement du chantier')}
      export={{
        filename: t('Avancement du chantier'),
        fetchAll: async () => ({ items: releves, truncated: false })
      }}
      renderCard={r => (
        <DataCard
          title={jourDuReleve(r.entryDate)}
          aria-label={`${jourDuReleve(r.entryDate)}, ${r.percent} %`}
          status={r.id === enVigueur ? <Tag color="blue">{t('Dernier relevé')}</Tag> : undefined}
          highlight={`${r.percent} %`}
          fields={[
            { label: t('Commentaire'), value: r.note || '—' },
            { label: t('Saisi par'), value: r.createdByLabel || '—' },
            { label: t('Saisi le'), value: dateDeSaisie(r.createdAt) }
          ]}
        />
      )}
    />
  );
};

export const SiteProgressSection: React.FC<{ tenantId: string; siteId: string; verrouille?: boolean }> = ({
  tenantId,
  siteId,
  verrouille = false
}) => {
  const auth = useContext(AuthContext);
  // Gérer les chantiers, ou le droit propre au chef de chantier : saisir
  // l'avancement physique, sans voir aucun montant.
  // Un chantier clôturé est figé : l'API refuse tout relevé (FIN-02).
  const peutSaisir =
    !verrouille &&
    Boolean(
      auth?.hasPermission?.(tenantId, 'FINANCE_SITES_MANAGE') ||
      auth?.hasPermission?.(tenantId, 'FINANCE_SITE_PROGRESS_RECORD')
    );
  return (
    <>
      {peutSaisir && <FormulaireAvancement tenantId={tenantId} siteId={siteId} />}
      <ListeAvancements tenantId={tenantId} siteId={siteId} />
    </>
  );
};

export default SiteProgressSection;
