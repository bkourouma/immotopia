import React, { useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { App, Button, Space, Modal, Drawer } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { ThunderboltOutlined, CreditCardOutlined, PlusOutlined, LinkOutlined, BellOutlined } from '@ant-design/icons';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  listInstallments,
  generateInstallments,
  recalculateInstallmentStatuses,
  deleteAllInstallments,
  createPayment,
  allocatePayment,
  calculatePenalties,
  RentalInstallment,
  InstallmentFilters,
  RentalPaymentMethod,
  CreatePaymentRequest
} from '../../services/rental-service';
import { collectAllPages } from '../../utils/table-export/collect';
import { PaymentForm } from '../../components/rental/PaymentForm';
import { InstallmentPaymentLinkModal, canOfferPaymentLink } from '../../components/rental/InstallmentPaymentLinkButton';
import { InstallmentReminderModal, canOfferReminder } from '../../components/rental/reminders/InstallmentReminderModal';
import { ReminderBatchButton } from '../../components/rental/reminders/ReminderBatchButton';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { useMyMenuAccess } from '../../hooks/useMenuAccess';
import { useListSearch } from '../../hooks/useListSearch';
import { renterCriterion } from './rental-search-criteria';
import { queryKey, STALE_TIME } from '../../lib/query-keys';
import { nomDuBien, nomDeLaPersonne, deviseAffichee, libellePeriodeEcheance } from '../../lib/rental-labels';
import {
  PageHeader,
  StateBlock,
  StatusTag,
  MoneyValue,
  formatMoney,
  DataView,
  DataCard,
  useConfirmAction
} from '../../components/primitives';
import { t } from '../../i18n/t';
import { localizedList } from '../../i18n/localized';

import { activeLocale } from '../../i18n/format';
/**
 * Échéances — l'écran « Encaisser », deuxième des six écrans hybrides (§9.7).
 *
 * C'est l'écran le plus utilisé du parcours terrain : le §10.2 en fait le KPI
 * n°3, « temps d'encaissement d'un loyer, cible < 60 s ». Il cumulait pourtant
 * les défauts que le Lot 2 doit traiter.
 *
 * **Huit colonnes derrière un `scroll={{ x: 900 }}`.** Sous 900 px, la moitié
 * du tableau — dont « Reste à payer » et les actions — n'était atteignable qu'en
 * faisant glisser le tableau. Ce geste ne se découvre pas. `<DataView>` rend des
 * cartes sous 992 px, et le reste à payer y figure en tête.
 *
 * **Quatre requêtes au montage**, là où le §10.1 en autorise trois : un
 * chargement, puis un recalcul de statuts, un calcul de pénalités, et un second
 * chargement. Les deux effets se déclenchaient indépendamment. Le flux est
 * désormais unique.
 *
 * **Une modale faite à la main en Tailwind**, `fixed inset-0 bg-black`, sans
 * piège de focus ni fermeture au clavier. Remplacée par un `<Drawer>` pleine
 * hauteur sous 992 px et une `<Modal>` au-dessus.
 *
 * **Une clé d'idempotence qui n'en était pas une** : elle contenait
 * `Date.now()`, donc chaque envoi en produisait une nouvelle. Deux envois du
 * même encaissement créaient deux paiements — le risque R6 du §11.1, classé
 * critique. La clé est maintenant fixée à l'intention, pas à l'envoi.
 */

interface InstallmentsProps {
  /** Fourni quand l'écran est monté en onglet d'un bail. */
  leaseId?: string;
}

const STATUS_OPTIONS = localizedList(() => [
  { value: 'DRAFT', label: t('Brouillon') },
  { value: 'DUE', label: t('À échoir') },
  { value: 'PARTIAL', label: t('Partiel') },
  { value: 'PAID', label: t('Payé') },
  { value: 'OVERDUE', label: t('En retard') },
  { value: 'CANCELED', label: t('Annulé') }
]);

/** Montant dû : loyer, charges, autres frais et pénalités. */
function totalDu(echeance: RentalInstallment): number {
  return (
    Number(echeance.amount_rent || 0) +
    Number(echeance.amount_service || 0) +
    Number(echeance.amount_other_fees || 0) +
    Number(echeance.penalty_amount || 0)
  );
}

/**
 * Reste dû, au centime : 0,1 + 0,2 - 0,3 vaut 5,5e-17 en virgule flottante, ce
 * qui affichait « Encaisser » sur une échéance réglée.
 */
function resteAPayer(echeance: RentalInstallment): number {
  const reste = Math.round((totalDu(echeance) - Number(echeance.amount_paid || 0)) * 100) / 100;
  // Une échéance annulée ne se règle pas (l'API refuse l'affectation) : rien à encaisser.
  return String(echeance.status) === 'CANCELED' ? 0 : reste;
}

function periode(echeance: RentalInstallment): string {
  return libellePeriodeEcheance(echeance.period_month, echeance.period_year);
}

function dateCourte(iso: string): string {
  return new Date(iso).toLocaleDateString(activeLocale());
}

export const Installments: React.FC<InstallmentsProps> = ({ leaseId: propLeaseId }) => {
  const { message } = App.useApp();
  const { tenantId, leaseId: paramLeaseId } = useParams<{ tenantId: string; leaseId?: string }>();
  const leaseId = propLeaseId || paramLeaseId;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const confirmAction = useConfirmAction();
  const { isDesktop } = useBreakpoint();
  // Générer/supprimer exigent RENTAL_INSTALLMENTS_GENERATE, encaisser RENTAL_PAYMENTS_CREATE + _ALLOCATE :
  // un profil en lecture seule (Comptable) ne voit pas d'action qui répondrait 403 (BUG-2026-11-03-011).
  const { permissions } = useMyMenuAccess(tenantId);
  const peutGenerer = permissions === null || permissions.has('RENTAL_INSTALLMENTS_GENERATE');
  const peutEncaisser =
    permissions === null || (permissions.has('RENTAL_PAYMENTS_CREATE') && permissions.has('RENTAL_PAYMENTS_ALLOCATE'));
  const peutProposerLien = permissions === null || permissions.has('RENTAL_PAYMENTS_CREATE');
  const peutRelancer = permissions === null || permissions.has('RENTAL_PAYMENTS_ALLOCATE');

  // Onglet d'un bail : préfixe d'URL `ech` (les autres onglets ont leurs propres listes).
  const search = useListSearch({
    paramPrefix: propLeaseId ? 'ech' : undefined,
    ariaLabel: propLeaseId ? t('Rechercher dans les échéances') : undefined,
    defaultPageSize: 50,
    apiNames: { sort: false },
    criteria: [
      {
        key: 'q',
        type: 'text',
        label: t('Rechercher'),
        placeholder: t('N° de bail, bien, locataire…'),
        api: 'search'
      },
      { key: 'status', type: 'select', label: t('Statut'), primary: true, options: STATUS_OPTIONS },
      {
        key: 'overdue',
        type: 'boolean',
        label: t('En retard uniquement'),
        primary: true,
        api: value => (value ? { overdue: 'true' } : ({} as Record<string, string>))
      },
      { key: 'due', type: 'dateRange', label: t("Date d'échéance"), api: ['dueFrom', 'dueTo'] },
      ...(leaseId ? [] : [renterCriterion(tenantId, { api: 'renterClientId' })])
    ]
  });
  const [enCours, setEnCours] = useState<string | null>(null);
  const [formulairePour, setFormulairePour] = useState<RentalInstallment | null>(null);
  const [lienPour, setLienPour] = useState<RentalInstallment | null>(null);
  const [relancePour, setRelancePour] = useState<RentalInstallment | null>(null);
  const [action, setAction] = useState<'generer' | 'recalculer' | 'supprimer' | null>(null);

  /**
   * Clés d'idempotence, une par intention d'encaissement.
   *
   * Le §8.5 l'exige : « clé générée côté client **à la saisie**, pas à l'envoi ».
   * L'ancienne version concaténait `Date.now()`, ce qui produisait une clé neuve
   * à chaque tentative : un double appui, ou un renvoi après une réponse perdue,
   * créait un second paiement. La clé est ici créée au premier appui et
   * conservée jusqu'à ce que l'encaissement aboutisse.
   */
  const clesIdempotence = useRef(new Map<string, string>());

  function cleIdempotence(installmentId: string): string {
    const existante = clesIdempotence.current.get(installmentId);
    if (existante) return existante;
    const nouvelle =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${installmentId}-${Math.random().toString(36).slice(2)}`;
    clesIdempotence.current.set(installmentId, nouvelle);
    return nouvelle;
  }

  const filtresApi = { ...search.apiParams, leaseId } as InstallmentFilters;

  const {
    data,
    isPending,
    isFetching,
    error: erreurRequete,
    refetch
  } = useQuery({
    queryKey: queryKey('installments', tenantId, { ...search.apiParams, leaseId: leaseId ?? '' }),
    queryFn: () => listInstallments(tenantId as string, filtresApi),
    enabled: Boolean(tenantId),
    staleTime: STALE_TIME.list,
    placeholderData: keepPreviousData
  });

  const echeances = data?.data ?? [];
  const total = data?.pagination?.total ?? 0;

  /** Invalide toutes les échéances de l'agence, quels que soient filtres et page. */
  const rafraichir = () => queryClient.invalidateQueries({ queryKey: ['installments', tenantId] });

  const handleGenerate = async () => {
    if (!tenantId || !leaseId) return;
    setAction('generer');
    try {
      await generateInstallments(tenantId, leaseId);
      await rafraichir();
      message.success(t('Échéances générées.'));
    } catch (err: any) {
      message.error(err?.response?.data?.message || t('La génération a échoué.'));
    } finally {
      setAction(null);
    }
  };

  /**
   * Recalcul explicite, déclenché par l'utilisateur.
   *
   * L'ancienne version le lançait AUSSI automatiquement au montage, sans le
   * dire. Deux écritures en base — statuts puis pénalités — partaient à chaque
   * affichage de l'écran, y compris quand il est monté en onglet et remonté à
   * chaque aller-retour. Elles ne partent plus que sur demande.
   */
  const handleRecalculate = async () => {
    if (!tenantId || !leaseId) return;
    setAction('recalculer');
    try {
      await recalculateInstallmentStatuses(tenantId, leaseId);
      await calculatePenalties(tenantId);
      await rafraichir();
      message.success(t('Statuts et pénalités recalculés.'));
    } catch (err: any) {
      message.error(err?.response?.data?.message || t('Le recalcul a échoué.'));
    } finally {
      setAction(null);
    }
  };

  const handleDeleteAll = () => {
    if (!tenantId || !leaseId) return;
    confirmAction({
      title: t('Supprimer toutes les échéances de ce bail ?'),
      description: t('Cette action est irréversible.'),
      okText: t('Supprimer'),
      danger: true,
      onConfirm: async () => {
        setAction('supprimer');
        try {
          await deleteAllInstallments(tenantId, leaseId);
          await rafraichir();
          message.success(t('Échéances supprimées.'));
        } catch (err: any) {
          message.error(err?.response?.data?.message || t('La suppression a échoué.'));
        } finally {
          setAction(null);
        }
      }
    });
  };

  /**
   * Encaissement du reste dû, en espèces, à la date du jour — après
   * confirmation : un clic isolé ne doit pas écrire un paiement (montant,
   * locataire, mode et échéance sont rappelés avant l'enregistrement).
   */
  const handleQuickPayment = (echeance: RentalInstallment) => {
    if (!tenantId) return;
    const reste = resteAPayer(echeance);
    if (reste <= 0) {
      message.info(t('Cette échéance est déjà soldée.'));
      return;
    }

    confirmAction({
      title: t('Encaisser {{montant}} en espèces ?', {
        montant: formatMoney(reste, { currency: deviseAffichee(echeance.currency) })
      }),
      description: (
        <div>
          <div>
            {t('Locataire')} : {nomDeLaPersonne(echeance.lease?.primaryRenter?.user)}
          </div>
          <div>
            {t('Échéance de loyer')} : {periode(echeance)} — {echeance.lease?.lease_number ?? ''}
          </div>
          <div>
            {t('Mode de paiement')} : {t('Espèces')}
          </div>
        </div>
      ),
      okText: t("Confirmer l'encaissement"),
      onConfirm: () => executeQuickPayment(echeance, reste)
    });
  };

  const executeQuickPayment = async (echeance: RentalInstallment, reste: number) => {
    if (!tenantId) return;
    setEnCours(echeance.id);
    try {
      const paiement = await createPayment(tenantId, {
        leaseId: echeance.lease_id,
        method: RentalPaymentMethod.CASH,
        amount: reste,
        currency: echeance.currency,
        idempotencyKey: cleIdempotence(echeance.id)
      });

      if (paiement.success && paiement.data) {
        await allocatePayment(tenantId, paiement.data.id, { installmentIds: [echeance.id] });
        // L'intention est aboutie : la clé ne doit plus être réutilisée, sinon
        // un encaissement ultérieur du même bien serait rejeté comme doublon.
        clesIdempotence.current.delete(echeance.id);
        await rafraichir();
        message.success(t('Encaissement enregistré.'));
      }
    } catch (err: any) {
      message.error(err?.response?.data?.message || t("L'encaissement a échoué."));
    } finally {
      setEnCours(null);
    }
  };

  const handleCreatePayment = async (donnees: CreatePaymentRequest) => {
    if (!tenantId || !formulairePour) return;
    const echeance = formulairePour;
    try {
      const paiement = await createPayment(tenantId, {
        ...donnees,
        leaseId: echeance.lease_id,
        idempotencyKey: donnees.idempotencyKey || cleIdempotence(echeance.id)
      });

      if (paiement.success && paiement.data) {
        await allocatePayment(tenantId, paiement.data.id, { installmentIds: [echeance.id] });
        clesIdempotence.current.delete(echeance.id);
        setFormulairePour(null);
        await rafraichir();
        message.success(t('Paiement enregistré.'));
      }
    } catch (err: any) {
      message.error(err?.response?.data?.message || t("L'enregistrement du paiement a échoué."));
      throw err;
    }
  };

  if (!tenantId) {
    return <StateBlock variant="empty" title={t('Aucune agence sélectionnée')} />;
  }

  /**
   * Colonnes, au-dessus de 992 px.
   *
   * Elles tiennent sans défilement horizontal parce qu'elles sont moins
   * nombreuses : « Payé » et « Pénalités » sortent du tableau. Le reste à payer
   * les résume, et le détail de l'échéance les porte toutes les deux.
   */
  const colonnes: ColumnsType<RentalInstallment> = [
    // Dans l'onglet d'un bail, le locataire est deja connu : la colonne
    // repeterait la meme valeur sur toutes les lignes.
    ...(leaseId
      ? []
      : [
          {
            title: t('Bail'),
            key: 'bail',
            width: 260,
            exportValue: (e: RentalInstallment) => `${e.lease?.lease_number || '—'} — ${nomDuBien(e.lease?.property)}`,
            render: (_: unknown, e: RentalInstallment) => (
              <>
                <div style={{ fontWeight: 600 }}>{e.lease?.lease_number || '—'}</div>
                {/* Le bien sous son numéro : le bail se lit d'abord, le bien
                    le précise. Le locataire a sa propre colonne — on filtre
                    dessus, il doit se lire seul. */}
                <div style={{ color: 'var(--text-secondary)', fontSize: 'var(--font-size-sm)' }}>
                  {nomDuBien(e.lease?.property)}
                </div>
              </>
            )
          },
          {
            title: t('Locataire'),
            key: 'locataire',
            width: 170,
            render: (_: unknown, e: RentalInstallment) => nomDeLaPersonne(e.lease?.primaryRenter?.user)
          }
        ]),
    { title: t('Période'), key: 'periode', render: (_, e) => periode(e) },
    { title: t('Échéance'), key: 'due', render: (_, e) => dateCourte(e.due_date) },
    {
      title: t('Montant dû'),
      key: 'du',
      align: 'end',
      exportValue: e => totalDu(e),
      render: (_, e) => <MoneyValue value={totalDu(e)} currency={e.currency} />
    },
    {
      title: t('Reste à payer'),
      key: 'reste',
      align: 'end',
      exportValue: e => resteAPayer(e),
      render: (_, e) => <MoneyValue value={resteAPayer(e)} currency={e.currency} />
    },
    { title: t('Statut'), key: 'statut', render: (_, e) => <StatusTag status={e.status} /> },
    {
      title: t('Actions'),
      key: 'actions',
      align: 'end',
      render: (_, e) => {
        const voir = (
          <Button type="link" onClick={() => navigate(`/tenant/${tenantId}/rental/installments/${e.id}`)}>
            {t('Voir')}
          </Button>
        );
        if (resteAPayer(e) <= 0) return voir;
        return (
          <Space>
            {voir}
            {peutEncaisser && (
              <Button
                icon={<ThunderboltOutlined />}
                loading={enCours === e.id}
                onClick={() => handleQuickPayment(e)}
                // Le libellé dit ce qui va se passer : espèces, montant restant,
                // aujourd'hui. « Paiement rapide » ne le disait pas.
                title={t('Encaisser le reste dû en espèces, à la date du jour')}
              >
                {t('Encaisser')}
              </Button>
            )}
            {peutEncaisser && (
              <Button type="primary" icon={<CreditCardOutlined />} onClick={() => setFormulairePour(e)}>
                {t('Paiement…')}
              </Button>
            )}
            {peutProposerLien && canOfferPaymentLink(resteAPayer(e), e.status, e.lease?.status) && (
              <Button icon={<LinkOutlined />} onClick={() => setLienPour(e)}>
                {t('Envoyer un lien de paiement')}
              </Button>
            )}
            {peutRelancer && canOfferReminder(resteAPayer(e), e.status, e.lease?.status) && (
              <Button icon={<BellOutlined />} onClick={() => setRelancePour(e)}>
                {t('Envoyer une relance')}
              </Button>
            )}
          </Space>
        );
      }
    }
  ];

  const enTete = (
    <PageHeader
      helpId="locatif.echeances.liste"
      title={t('Échéances')}
      subtitle={total > 0 ? t('{{total}} échéance{{value}}', { total: total, value: total > 1 ? 's' : '' }) : undefined}
      primaryAction={
        leaseId && peutGenerer
          ? {
              label: t('Générer les échéances'),
              icon: <PlusOutlined />,
              onClick: handleGenerate,
              loading: action === 'generer'
            }
          : undefined
      }
      extra={
        <ReminderBatchButton tenantId={tenantId} canAllocate={peutRelancer} leaseId={leaseId} onDone={rafraichir} />
      }
      secondaryActions={
        leaseId && peutGenerer
          ? [
              { key: 'recalc', label: t('Recalculer les statuts et pénalités'), onClick: handleRecalculate },
              { type: 'divider' },
              { key: 'del', label: t('Supprimer toutes les échéances'), danger: true, onClick: handleDeleteAll }
            ]
          : undefined
      }
    />
  );

  const formulaire = formulairePour && (
    <PaymentForm
      tenantId={tenantId}
      leaseId={formulairePour.lease_id}
      defaultAmount={resteAPayer(formulairePour) > 0 ? resteAPayer(formulairePour) : undefined}
      defaultCurrency={formulairePour.currency}
      onSubmit={handleCreatePayment}
      onCancel={() => setFormulairePour(null)}
    />
  );

  const titreFormulaire = formulairePour
    ? t('Paiement · échéance {{value}} du {{value2}}', {
        value: periode(formulairePour),
        value2: dateCourte(formulairePour.due_date)
      })
    : '';

  return (
    <>
      {enTete}

      <DataView<RentalInstallment>
        helpId="locatif.echeances.liste.tableau"
        // Export de TOUTES les échéances, avec les mêmes filtres que la liste affichée.
        export={{
          filename: t('Échéances'),
          fetchAll: () =>
            collectAllPages<RentalInstallment>(async (page, limit) => {
              const reponse = await listInstallments(tenantId, {
                ...search.filterParams,
                leaseId,
                page,
                limit
              } as InstallmentFilters);
              return { items: reponse.data ?? [], total: reponse.pagination?.total ?? 0 };
            })
        }}
        // Huit colonnes hors onglet de bail — le bail, le locataire, la
        // période, l'échéance, deux montants, le statut et les actions. Elles
        // ne tiennent pas dans les ~690 px utiles au plancher du desktop :
        // sans défilement, Ant Design les comprime et casse les valeurs en
        // deux. Dans l'onglet d'un bail il n'y en a que six, elles tiennent.
        scrollX={leaseId ? undefined : 1180}
        items={echeances}
        total={total}
        search={search.searchProps}
        {...search.dataViewProps}
        loading={isPending}
        isReloading={isFetching && !isPending}
        error={erreurRequete ? t('Impossible de charger les échéances.') : null}
        errorCause={erreurRequete}
        onRetry={() => refetch()}
        emptyDescription={
          leaseId
            ? t('Aucune échéance pour ce bail. Générez-les depuis l’action ci-dessus.')
            : t('Aucune échéance enregistrée.')
        }
        columns={colonnes}
        rowKey={e => e.id}
        aria-label={t('Échéances')}
        renderCard={e => {
          const reste = resteAPayer(e);
          const solde = reste <= 0;
          return (
            <DataCard
              title={t('Échéance {{value}}', { value: periode(e) })}
              aria-label={t('Échéance {{value}}', { value: periode(e) })}
              subtitle={
                leaseId
                  ? t('À payer le {{value}}', { value: dateCourte(e.due_date) })
                  : t('{{value}} · {{value2}} — à payer le {{value3}}', {
                      value: nomDuBien(e.lease?.property),
                      value2: nomDeLaPersonne(e.lease?.primaryRenter?.user),
                      value3: dateCourte(e.due_date)
                    })
              }
              status={<StatusTag status={e.status} />}
              // Le reste à payer est LA donnée de cet écran : elle passe en
              // tête de carte, alors qu'elle était la cinquième colonne d'un
              // tableau qui défilait. Sur une échéance soldée, elle disparaît :
              // « 0 FCFA » en gros occuperait la place la plus visible de la
              // carte pour ne rien dire, quand l'étiquette « Payé » le dit déjà.
              highlight={solde ? undefined : <MoneyValue value={reste} currency={e.currency} />}
              fields={[
                { label: t('Montant dû'), value: <MoneyValue value={totalDu(e)} currency={e.currency} /> },
                { label: t('Déjà payé'), value: <MoneyValue value={e.amount_paid} currency={e.currency} /> },
                ...(Number(e.penalty_amount) > 0
                  ? [{ label: t('Pénalités'), value: <MoneyValue value={e.penalty_amount} currency={e.currency} /> }]
                  : [])
              ]}
              onOpen={() => navigate(`/tenant/${tenantId}/rental/installments/${e.id}`)}
              primaryAction={
                solde || !peutEncaisser
                  ? undefined
                  : {
                      label: t('Encaisser'),
                      icon: <ThunderboltOutlined />,
                      loading: enCours === e.id,
                      onClick: () => handleQuickPayment(e)
                    }
              }
              secondaryActions={
                solde
                  ? undefined
                  : [
                      ...(peutEncaisser
                        ? [{ key: 'form', label: t('Paiement détaillé…'), onClick: () => setFormulairePour(e) }]
                        : []),
                      ...(peutProposerLien && canOfferPaymentLink(reste, e.status, e.lease?.status)
                        ? [{ key: 'lien', label: t('Envoyer un lien de paiement'), onClick: () => setLienPour(e) }]
                        : []),
                      ...(peutRelancer && canOfferReminder(reste, e.status, e.lease?.status)
                        ? [{ key: 'relance', label: t('Envoyer une relance'), onClick: () => setRelancePour(e) }]
                        : [])
                    ]
              }
            />
          );
        }}
      />

      {lienPour && (
        <InstallmentPaymentLinkModal
          tenantId={tenantId}
          installmentId={lienPour.id}
          open
          periodLabel={periode(lienPour)}
          onClose={() => setLienPour(null)}
        />
      )}

      {relancePour && (
        <InstallmentReminderModal
          tenantId={tenantId}
          installmentId={relancePour.id}
          periodLabel={periode(relancePour)}
          open
          onClose={() => setRelancePour(null)}
          onSent={() => void rafraichir()}
        />
      )}

      {/* Sous 992 px, le formulaire occupe la hauteur de l'écran plutôt qu'une
          boîte flottante : le §10.1 impose une page pleine dès quatre champs.
          `<FormSheet>` du Lot 3 remplacera ces deux formes par une seule. */}
      {isDesktop ? (
        <Modal
          open={Boolean(formulairePour)}
          onCancel={() => setFormulairePour(null)}
          title={titreFormulaire}
          footer={null}
          width={720}
          destroyOnHidden
        >
          {formulaire}
        </Modal>
      ) : (
        <Drawer
          open={Boolean(formulairePour)}
          onClose={() => setFormulairePour(null)}
          title={titreFormulaire}
          placement="bottom"
          height="92%"
          destroyOnHidden
        >
          {formulaire}
        </Drawer>
      )}
    </>
  );
};
