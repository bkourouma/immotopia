import React, { useEffect, useState } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { App, Badge, Button, Space, Tabs, Modal, Drawer } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { PlusOutlined } from '@ant-design/icons';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  listPayments,
  generatePaymentReceiptsBatch,
  PAYMENT_RECEIPTS_BATCH_MAX,
  type PaymentReceiptBatchResult as BatchResultRow,
  createPayment,
  allocatePayment,
  RentalPayment,
  RentalPaymentMethod,
  CreatePaymentRequest,
  AllocatePaymentRequest
} from '../../services/rental-service';
import { getRentalPendingCount } from '../../services/rental-declared-payment-service';
import { collectAllPages } from '../../utils/table-export/collect';
import { PaymentForm } from '../../components/rental/PaymentForm';
import { AllocatePaymentForm } from '../../components/rental/AllocatePaymentForm';
import { PaymentDeclarationsList } from '../../components/rental/PaymentDeclarationsList';
import { OnlineCheckoutStatus } from '../../components/rental/OnlineCheckoutStatus';
import { PaymentReceiptButton, receiptActionLabel } from '../../components/rental/PaymentReceiptButton';
import { PaymentReceiptsBatchResult } from '../../components/rental/PaymentReceiptsBatchResult';
import { usePaymentReceipt } from '../../hooks/usePaymentReceipt';
import { writeErrorMessage } from '../../utils/error-handler';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { useListSearch } from '../../hooks/useListSearch';
import { paymentCriteria } from './payment-search-criteria';
import { queryKey, STALE_TIME } from '../../lib/query-keys';
import { nomDuBien, nomDeLaPersonne, deviseAffichee } from '../../lib/rental-labels';
import {
  PageHeader,
  StateBlock,
  StatusTag,
  statusLabel,
  MoneyValue,
  DataView,
  DataCard,
  formatMoney
} from '../../components/primitives';
import { useMyMenuAccess } from '../../hooks/useMenuAccess';
import { t } from '../../i18n/t';
import { localizedRecord } from '../../i18n/localized';
import { HelpSectionTitle, helpAnchor } from '../../help';

import { activeLocale } from '../../i18n/format';
/**
 * Paiements — quatrième des six écrans hybrides (§9.7).
 *
 * Défauts corrigés, chacun avec son test :
 *
 * **Le calcul du montant affecté était écrit deux fois, à l'identique.** Deux
 * colonnes le recalculaient chacune de leur côté, à partir des allocations et
 * des mouvements de dépôt. Deux copies d'une règle financière finissent par
 * diverger, et la divergence ne se voit qu'en les comparant. Il n'y en a plus
 * qu'une.
 *
 * **Affecter un paiement quittait l'écran.** L'allocation réussie renvoyait
 * vers la liste globale des échéances — y compris depuis l'onglet d'un bail,
 * d'où l'on se retrouvait ailleurs sans l'avoir demandé. On reste, et la liste
 * se met à jour.
 *
 * **Sept colonnes derrière `scroll={{ x: 'max-content' }}`**, des formulaires
 * ouverts en pleine page qui poussaient la liste hors de l'écran, et une action
 * en icône seule sans nom accessible.
 *
 * `handleStatusChange`, défini et jamais appelé, est retiré.
 */

interface PaymentsProps {
  /** Fourni quand l'écran est monté en onglet d'un bail. */
  leaseId?: string;
}

const METHOD_LABELS: Record<string, string> = localizedRecord(() => ({
  CASH: t('Espèces'),
  BANK_TRANSFER: t('Virement bancaire'),
  CHECK: t('Chèque'),
  MOBILE_MONEY: t('Mobile Money'),
  DIRECT_DEBIT: t('Prélèvement bancaire'),
  CARD: t('Carte bancaire'),
  OTHER: t('Autre')
}));

/**
 * Montant déjà affecté d'un paiement.
 *
 * Un paiement se répartit entre des échéances et des mouvements de dépôt de
 * garantie. Les deux comptent : ne sommer que les allocations ferait apparaître
 * comme « non affecté » un paiement entièrement versé au dépôt.
 */
function montantAffecte(paiement: RentalPayment): number {
  const versEcheances = paiement.allocations?.reduce((somme, a) => somme + Number(a.amount || 0), 0) || 0;
  const versDepot = paiement.depositMovements?.reduce((somme, m) => somme + Number(m.amount || 0), 0) || 0;
  return versEcheances + versDepot;
}

function resteAAffecter(paiement: RentalPayment): number {
  // Seul un paiement encaissé (« Réussi ») s'affecte : l'API répond 409 pour tout autre statut
  // (en attente, échoué, annulé, remboursé : l'argent n'est pas reçu — BUG-2026-10-02-017).
  if (paiement.status !== 'SUCCESS') return 0;
  // Sans bail il n'y a aucune échéance où affecter (l'API répond 400) : pas de bouton « Affecter ».
  if (!paiement.lease_id) return 0;
  // Arrondi au centime : 0,1 + 0,2 en flottant laissait un « reste » de 1e-13 et un bouton fantôme.
  return Math.round((Number(paiement.amount || 0) - montantAffecte(paiement)) * 100) / 100;
}

function dateCourte(iso: string): string {
  return new Date(iso).toLocaleDateString(activeLocale());
}

/**
 * Date du règlement : le jour où le locataire a payé, pas celui où la ligne a
 * été saisie. `succeeded_at` la porte pour un paiement encaissé ; un paiement
 * encore en attente n'a que sa date de saisie.
 */
function dateDuReglement(paiement: RentalPayment): string {
  return dateCourte(paiement.succeeded_at ?? paiement.initiated_at);
}

export const Payments: React.FC<PaymentsProps> = ({ leaseId: propLeaseId }) => {
  const { message } = App.useApp();
  const { tenantId, leaseId: paramLeaseId } = useParams<{ tenantId: string; leaseId?: string }>();
  const leaseId = propLeaseId || paramLeaseId;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { isDesktop } = useBreakpoint();
  // Encaisser et affecter exigent RENTAL_PAYMENTS_CREATE / RENTAL_PAYMENTS_ALLOCATE :
  // un rôle en lecture seule (Comptable) ne voit pas d'action qui répondrait 403.
  const { permissions, ready } = useMyMenuAccess(tenantId);
  const peutEncaisser = permissions === null || permissions.has('RENTAL_PAYMENTS_CREATE');
  const peutAffecter = permissions === null || permissions.has('RENTAL_PAYMENTS_ALLOCATE');
  // La génération groupée de quittances exige RENTAL_DOCUMENTS_GENERATE : sans ce droit, pas de cases à cocher.
  const peutGenererQuittances = ready && (permissions === null || permissions.has('RENTAL_DOCUMENTS_GENERATE'));

  // Recherche multicritères dans l'URL. Dans l'onglet d'un bail, préfixe `pai` (le bail porte
  // ses propres onglets) ; sur la page autonome, clés brutes (liens existants conservés).
  const search = useListSearch({
    criteria: paymentCriteria(tenantId, leaseId),
    paramPrefix: leaseId ? 'pai' : undefined,
    ariaLabel: leaseId ? t('Rechercher dans les paiements') : undefined,
    defaultPageSize: 50
  });
  const [searchParams, setSearchParams] = useSearchParams();
  const [saisieOuverte, setSaisieOuverte] = useState(false);
  const [affectePour, setAffectePour] = useState<RentalPayment | null>(null);
  // Sélection pour la génération groupée de quittances (tableau uniquement) et son récapitulatif.
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [generationEnCours, setGenerationEnCours] = useState(false);
  const [recapitulatif, setRecapitulatif] = useState<BatchResultRow[] | null>(null);

  // Une sélection ne vaut que pour la liste affichée : elle est vidée quand les critères de
  // chargement (filtres, recherche, page, taille, tri, bail) changent ou quand les cases disparaissent
  // (cartes). `apiParams` est stable par contenu : un simple rechargement des mêmes données n'y touche pas.
  useEffect(() => {
    setSelectedKeys(prev => (prev.length > 0 ? [] : prev));
  }, [search.apiParams, leaseId, tenantId, isDesktop]);

  // Sous-onglet Paiements / Déclarations dans l'URL : `onglet` (page), `pai.onglet` (onglet d'un bail).
  const ongletKey = leaseId ? 'pai.onglet' : 'onglet';
  // Avant les onglets préfixés, un lien de bail portait `tab=payments&onglet=declarations`.
  // Le repli n'est valable que pour ces deux valeurs historiques : `onglet=payments`
  // désigne maintenant l'onglet principal du bail, pas celui de cette liste.
  const ancienSousOnglet = leaseId && searchParams.get('tab') === 'payments' ? searchParams.get('onglet') : null;
  const onglet =
    searchParams.get(ongletKey) ||
    (ancienSousOnglet === 'declarations' || ancienSousOnglet === 'paiements' ? ancienSousOnglet : 'paiements');

  const {
    data,
    isPending,
    isFetching,
    error: erreurRequete,
    refetch
  } = useQuery({
    queryKey: queryKey('payments', tenantId, { leaseId: leaseId ?? '', ...search.apiParams }),
    queryFn: () => listPayments(tenantId as string, { ...search.apiParams, ...(leaseId ? { leaseId } : {}) }),
    enabled: Boolean(tenantId),
    staleTime: STALE_TIME.list,
    placeholderData: keepPreviousData
  });

  const paiements = data?.data ?? [];
  const total = data?.pagination?.total ?? 0;

  const rafraichir = () => queryClient.invalidateQueries({ queryKey: ['payments', tenantId] });

  // Compteur de l'onglet « Déclarations en attente » : un échec reste silencieux (pas de badge).
  const { data: enAttente } = useQuery({
    queryKey: queryKey('rental-declarations-pending', tenantId),
    queryFn: () => getRentalPendingCount(tenantId as string),
    enabled: Boolean(tenantId),
    staleTime: STALE_TIME.list,
    retry: false
  });
  const rafraichirCompteur = () =>
    queryClient.invalidateQueries({ queryKey: ['rental-declarations-pending', tenantId] });

  // Action « quittance » des cartes (mobile). Appelé avant le retour conditionnel : règle des hooks.
  const quittance = usePaymentReceipt(tenantId, () => void rafraichir());

  const handleCreate = async (donnees: CreatePaymentRequest) => {
    if (!tenantId) return;
    // Les erreurs remontent au formulaire, qui les affiche lui-même.
    await createPayment(tenantId, donnees);
    setSaisieOuverte(false);
    await rafraichir();
    message.success(t('Paiement enregistré.'));
  };

  const handleAllocate = async (donnees: AllocatePaymentRequest) => {
    if (!tenantId || !affectePour) return;
    await allocatePayment(tenantId, affectePour.id, donnees);
    setAffectePour(null);
    // On reste sur l'écran. L'ancienne version renvoyait vers la liste globale
    // des échéances, y compris depuis l'onglet d'un bail : on se retrouvait
    // ailleurs sans l'avoir demandé, et il fallait revenir pour affecter le
    // paiement suivant.
    await Promise.all([rafraichir(), queryClient.invalidateQueries({ queryKey: ['installments', tenantId] })]);
    message.success(t('Paiement affecté.'));
  };

  /** Génère les quittances des paiements cochés ; les refus de l'API s'affichent tels quels. */
  const genererLesQuittances = async () => {
    if (!tenantId || generationEnCours || selectedKeys.length === 0) return;
    if (selectedKeys.length > PAYMENT_RECEIPTS_BATCH_MAX) {
      message.error(
        t('{{max}} paiements au plus par génération groupée : retirez-en {{n}}.', {
          max: PAYMENT_RECEIPTS_BATCH_MAX,
          n: selectedKeys.length - PAYMENT_RECEIPTS_BATCH_MAX
        })
      );
      return;
    }
    setGenerationEnCours(true);
    try {
      const reponse = await generatePaymentReceiptsBatch(tenantId, selectedKeys);
      const resultats = reponse.data.results;
      setSelectedKeys([]);
      setRecapitulatif(resultats);
      if (resultats.some(r => r.outcome === 'CREATED')) void rafraichir();
    } catch (err: unknown) {
      message.error(
        writeErrorMessage(
          err,
          t('La génération des quittances a échoué.'),
          t("Vous n'avez pas le droit de générer ce document.")
        )
      );
    } finally {
      setGenerationEnCours(false);
    }
  };

  if (!tenantId) {
    return <StateBlock variant="empty" title={t('Aucune agence sélectionnée')} />;
  }

  const colonnes: ColumnsType<RentalPayment> = [
    // Dans l'onglet d'un bail, ces deux colonnes répéteraient la même valeur
    // sur chaque ligne.
    ...(leaseId
      ? []
      : [
          {
            title: t('Bail'),
            key: 'bail',
            width: 250,
            exportValue: (p: RentalPayment) => `${p.lease?.lease_number || '—'} — ${nomDuBien(p.lease?.property)}`,
            render: (_: unknown, p: RentalPayment) => (
              <>
                <div style={{ fontWeight: 600 }}>{p.lease?.lease_number || '—'}</div>
                <div style={{ color: 'var(--text-secondary)', fontSize: 'var(--font-size-sm)' }}>
                  {nomDuBien(p.lease?.property)}
                </div>
              </>
            )
          },
          {
            title: t('Locataire'),
            key: 'locataire',
            width: 170,
            render: (_: unknown, p: RentalPayment) =>
              nomDeLaPersonne(p.renterClient?.user ?? p.lease?.primaryRenter?.user)
          }
        ]),
    { title: t('Date'), key: 'date', render: (_, p) => dateDuReglement(p) },
    {
      title: t('Montant'),
      key: 'montant',
      align: 'end',
      exportValue: p => Number(p.amount || 0),
      render: (_, p) => <MoneyValue value={p.amount} currency={deviseAffichee(p.currency)} />
    },
    {
      title: t('Reste à affecter'),
      key: 'reste',
      align: 'end',
      exportValue: p => resteAAffecter(p),
      render: (_, p) => {
        const reste = resteAAffecter(p);
        return reste > 0 ? (
          <MoneyValue value={reste} currency={deviseAffichee(p.currency)} />
        ) : (
          // Un paiement entièrement affecté n'a pas besoin d'un « 0 » :
          // le mot dit la même chose et se lit plus vite.
          <span style={{ color: 'var(--text-secondary)' }}>{t('Affecté')}</span>
        );
      }
    },
    { title: t('Méthode'), key: 'methode', render: (_, p) => METHOD_LABELS[p.method] || p.method },
    {
      title: t('Statut'),
      key: 'statut',
      // Le libellé traduit du statut, rien d'autre (BUG-2026-11-04-061).
      exportValue: p => statusLabel(p.status) ?? p.status,
      render: (_, p) => <StatusTag status={p.status} />
    },
    {
      title: t('En ligne'),
      key: 'en-ligne',
      // Sans cette valeur, l'export lisait le texte rendu de la cellule : les
      // deux badges mis bout à bout, « En ligneRéussi » (BUG-2026-11-04-061).
      // La colonne dit seulement si le paiement est passé par le paiement en
      // ligne ; son statut est celui de la colonne « Statut ».
      exportValue: p => (p.onlineCheckout ? t('Oui') : t('Non')),
      render: (_, p) =>
        p.onlineCheckout ? (
          <OnlineCheckoutStatus
            compact
            tenantId={tenantId as string}
            paymentId={p.id}
            checkout={p.onlineCheckout}
            onChecked={() => rafraichir()}
          />
        ) : null
    },
    {
      title: t('Actions'),
      key: 'actions',
      align: 'end',
      render: (_, p) => (
        <>
          <Button type="link" onClick={() => navigate(`/tenant/${tenantId}/rental/payments/${p.id}`)}>
            {t('Voir')}
          </Button>
          <PaymentReceiptButton tenantId={tenantId} payment={p} controller={quittance} />
          {peutAffecter && resteAAffecter(p) > 0 && (
            <Button type="primary" onClick={() => setAffectePour(p)}>
              {t('Affecter')}
            </Button>
          )}
        </>
      )
    }
  ];

  const listeDesPaiements = (
    <div {...helpAnchor('paiements-tableau')}>
      {peutGenererQuittances && isDesktop && selectedKeys.length > 0 && (
        <Space
          role="region"
          aria-label={t('Action groupée sur les paiements')}
          wrap
          style={{ marginBottom: 'var(--space-3)' }}
        >
          <span>
            {selectedKeys.length > 1
              ? t('{{n}} paiements sélectionnés', { n: selectedKeys.length })
              : t('{{n}} paiement sélectionné', { n: selectedKeys.length })}
          </span>
          <Button type="primary" loading={generationEnCours} onClick={() => void genererLesQuittances()}>
            {t('Générer les quittances')}
          </Button>
          <Button disabled={generationEnCours} onClick={() => setSelectedKeys([])}>
            {t('Désélectionner')}
          </Button>
        </Space>
      )}
      <DataView<RentalPayment>
        // Cases à cocher (tableau seulement) : un paiement ouvre une quittance s'il est réussi et lié à un bail.
        selection={
          peutGenererQuittances
            ? {
                selectedKeys,
                onChange: setSelectedKeys,
                isSelectable: p => p.status === 'SUCCESS' && Boolean(p.lease_id),
                checkboxLabel: p =>
                  p.status !== 'SUCCESS'
                    ? t('Paiement du {{value}} : quittance impossible, paiement non réussi', {
                        value: dateDuReglement(p)
                      })
                    : !p.lease_id
                      ? t('Paiement du {{value}} : quittance impossible, paiement sans bail', {
                          value: dateDuReglement(p)
                        })
                      : t('Sélectionner le paiement du {{value}}', { value: dateDuReglement(p) })
              }
            : undefined
        }
        helpId="locatif.paiements.liste.tableau"
        // Export de TOUS les paiements, avec les mêmes filtres que la liste affichée.
        export={{
          filename: t('Paiements'),
          fetchAll: () =>
            collectAllPages<RentalPayment>(async (page, limit) => {
              const reponse = await listPayments(tenantId, {
                ...search.filterParams,
                ...(leaseId ? { leaseId } : {}),
                page,
                limit
              });
              return { items: reponse.data ?? [], total: reponse.pagination?.total ?? 0 };
            })
        }}
        // Neuf colonnes hors onglet de bail — le bail et le locataire s'ajoutent
        // aux sept d'origine. Elles ne tiennent pas dans les ~690 px utiles au
        // plancher du desktop.
        scrollX={leaseId ? undefined : 1320}
        items={paiements}
        total={total}
        search={search.searchProps}
        {...search.dataViewProps}
        loading={isPending}
        isReloading={isFetching && !isPending}
        error={erreurRequete ? t('Impossible de charger les paiements.') : null}
        errorCause={erreurRequete}
        onRetry={() => refetch()}
        emptyDescription={t('Aucun paiement enregistré.')}
        emptyAction={
          peutEncaisser ? { label: t('Enregistrer un paiement'), onClick: () => setSaisieOuverte(true) } : undefined
        }
        columns={colonnes}
        rowKey={p => p.id}
        aria-label={t('Paiements')}
        renderCard={p => {
          const reste = resteAAffecter(p);
          const actionQuittance = quittance.actionFor(p);
          return (
            <DataCard
              title={<MoneyValue value={p.amount} currency={deviseAffichee(p.currency)} />}
              aria-label={t('Paiement du {{value}}', { value: dateDuReglement(p) })}
              subtitle={`${dateDuReglement(p)} · ${METHOD_LABELS[p.method as RentalPaymentMethod] || p.method}`}
              status={<StatusTag status={p.status} />}
              fields={[
                ...(reste > 0
                  ? [
                      {
                        label: t('Déjà affecté'),
                        value: <MoneyValue value={montantAffecte(p)} currency={deviseAffichee(p.currency)} />
                      },
                      {
                        label: t('Reste à affecter'),
                        value: <MoneyValue value={reste} currency={deviseAffichee(p.currency)} />
                      }
                    ]
                  : [{ label: t('Affectation'), value: t('Intégralement affecté') }]),
                ...(p.onlineCheckout
                  ? [
                      {
                        label: t('En ligne'),
                        value: (
                          <OnlineCheckoutStatus
                            compact
                            tenantId={tenantId as string}
                            paymentId={p.id}
                            checkout={p.onlineCheckout}
                            onChecked={() => rafraichir()}
                          />
                        )
                      }
                    ]
                  : [])
              ]}
              onOpen={() => navigate(`/tenant/${tenantId}/rental/payments/${p.id}`)}
              primaryAction={
                peutAffecter && reste > 0 ? { label: t('Affecter'), onClick: () => setAffectePour(p) } : undefined
              }
              secondaryActions={
                actionQuittance
                  ? [
                      {
                        key: 'quittance',
                        label: receiptActionLabel(actionQuittance),
                        disabled: quittance.enCours !== null,
                        onClick: () => void quittance.run(p)
                      }
                    ]
                  : undefined
              }
            />
          );
        }}
      />
    </div>
  );

  /** Modale au-dessus de 992 px, feuille pleine hauteur en dessous (§10.1). */
  const boite = (ouvert: boolean, titre: React.ReactNode, fermer: () => void, contenu: React.ReactNode) =>
    isDesktop ? (
      <Modal open={ouvert} title={titre} onCancel={fermer} footer={null} width={720} destroyOnHidden>
        {contenu}
      </Modal>
    ) : (
      <Drawer open={ouvert} title={titre} onClose={fermer} placement="bottom" height="92%" destroyOnHidden>
        {contenu}
      </Drawer>
    );

  return (
    <>
      <PageHeader
        helpId="locatif.paiements.liste"
        title={t('Paiements')}
        subtitle={
          total > 0 ? (total > 1 ? t('{{n}} paiements', { n: total }) : t('{{n}} paiement', { n: total })) : undefined
        }
        primaryAction={
          peutEncaisser
            ? {
                label: t('Nouveau paiement'),
                helpAnchor: 'paiements-nouveau',
                icon: <PlusOutlined />,
                onClick: () => setSaisieOuverte(true)
              }
            : undefined
        }
      />

      <div>
        <Tabs
          // L'ancre de visite ne couvre que la barre d'onglets, pas leur contenu (le tableau).
          renderTabBar={(barProps, DefaultTabBar) => (
            <div {...helpAnchor('paiements-onglets')}>
              <DefaultTabBar {...barProps} />
            </div>
          )}
          activeKey={onglet}
          // L'onglet actif vit dans l'URL : revenir depuis le détail d'un
          // paiement retrouve l'onglet d'où l'on venait, et un lien vers les
          // déclarations en attente est partageable.
          onChange={cle =>
            setSearchParams(
              previous => {
                const next = new URLSearchParams(previous);
                if (ancienSousOnglet === 'declarations' || ancienSousOnglet === 'paiements') next.delete('onglet');
                if (cle === 'paiements') next.delete(ongletKey);
                else next.set(ongletKey, cle);
                return next;
              },
              { replace: true }
            )
          }
          // La liste des déclarations ne se charge que quand son onglet est affiché.
          destroyOnHidden
          items={[
            { key: 'paiements', label: t('Paiements'), children: listeDesPaiements },
            {
              key: 'declarations',
              label: (
                <Space size={6}>
                  <span>{t('Déclarations en attente')}</span>
                  {enAttente && enAttente.pending > 0 ? (
                    <Badge
                      count={enAttente.pending}
                      overflowCount={99}
                      // Le badge Ant Design est rouge par défaut : sans retard, une
                      // couleur explicite neutre, le rouge reste réservé au retard.
                      color={enAttente.overdue > 0 ? 'red' : 'blue'}
                      title={
                        enAttente.overdue > 0
                          ? t('{{n}} en attente, dont {{retard}} en retard', {
                              n: enAttente.pending,
                              retard: enAttente.overdue
                            })
                          : t('{{n}} en attente', { n: enAttente.pending })
                      }
                    />
                  ) : null}
                </Space>
              ),
              children: (
                <PaymentDeclarationsList
                  tenantId={tenantId}
                  leaseId={leaseId}
                  canReview={ready && peutAffecter}
                  canCreate={ready && peutEncaisser}
                  onApproveSuccess={() => {
                    void rafraichir();
                    void rafraichirCompteur();
                  }}
                  onRejectSuccess={() => void rafraichirCompteur()}
                  onCreated={() => void rafraichirCompteur()}
                />
              )
            }
          ]}
        />
      </div>

      {recapitulatif && (
        <PaymentReceiptsBatchResult
          open
          tenantId={tenantId}
          results={recapitulatif}
          payments={paiements}
          onClose={() => setRecapitulatif(null)}
        />
      )}

      {boite(
        saisieOuverte,
        <HelpSectionTitle title={t('Nouveau paiement')} helpId="locatif.paiements.nouveau" />,
        () => setSaisieOuverte(false),
        <PaymentForm
          tenantId={tenantId}
          leaseId={leaseId}
          onSubmit={handleCreate}
          onCancel={() => setSaisieOuverte(false)}
        />
      )}

      {boite(
        Boolean(affectePour),
        affectePour
          ? t('Affecter {{value}}', {
              value: formatMoney(affectePour.amount, { currency: deviseAffichee(affectePour.currency) })
            })
          : '',
        () => setAffectePour(null),
        affectePour ? (
          <AllocatePaymentForm
            tenantId={tenantId}
            payment={affectePour}
            onSubmit={handleAllocate}
            onCancel={() => setAffectePour(null)}
          />
        ) : null
      )}
    </>
  );
};
