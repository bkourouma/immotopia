import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, DatePicker, Form, Input, InputNumber, Modal, Select, Space, Typography, App } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { PlusOutlined } from '@ant-design/icons';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { createTreasuryFunding, listTreasuryFundings, voidTreasuryFunding } from '../../../services/treasury-service';
import type {
  ListTreasuryFundingsFilters,
  TreasuryAccountDto,
  TreasuryAccountKind,
  TreasuryFundingDto,
  TreasuryFundingKind
} from '../../../services/treasury-service';
import { queryKey, entityKeyPrefix, STALE_TIME } from '../../../lib/query-keys';
import { useListSearch } from '../../../hooks/useListSearch';
import { collectAllPages } from '../../../utils/table-export/collect';
import type { SearchCriterion } from '../../../utils/list-search';
import { MoneyValue, formatMoney, DataView, DataCard, StatusTag } from '../../primitives';
import { dateFormat } from '../../../i18n/format';
import { t } from '../../../i18n/t';
import { localizedList, localizedRecord } from '../../../i18n/localized';
import { montantSaisiProps } from '../../../utils/montant-saisi';

const { Text } = Typography;
const { TextArea } = Input;

/**
 * Apports de trésorerie : de l'argent qui entre dans un compte de caisse, de
 * banque ou de Mobile Money sans passer par un encaissement client — apport du
 * dirigeant ou d'un associé, appel de fonds chantier, solde d'ouverture. Sans
 * cet écran, une agence neuve n'a aucun moyen d'alimenter sa trésorerie, et la
 * règle « jamais de solde négatif » lui interdit tout paiement.
 *
 * Ce fichier porte l'onglet « Apports » (tableau paginé côté serveur, préfixe
 * d'URL `app`) et les deux modales (enregistrement, annulation), pour ne pas
 * gonfler `pages/finance/Tresorerie.tsx`.
 */

/**
 * Plafond d'un montant, en FCFA. Même valeur que `MAX_MONEY_AMOUNT` dans
 * `packages/api/src/lib/finance/schemas-suppliers.ts` : au-delà, l'API refuse.
 */
const MAX_MONEY_AMOUNT = 999_999_999_999;

/** Longueurs maximales des champs texte, alignées sur l'API. */
const NOTES_MAX = 300;
const MOTIF_MIN = 3;
const MOTIF_MAX = 500;

/** Date la plus ancienne acceptée pour un apport. */
const DATE_MIN = dayjs('2000-01-01');

/** Seules ces natures de compte peuvent recevoir un apport (l'API refuse les autres). */
const NATURES_ELIGIBLES: TreasuryAccountKind[] = ['CASH', 'BANK', 'MOBILE_MONEY'];

export const FUNDING_KIND_LABEL: Record<TreasuryFundingKind, string> = localizedRecord(() => ({
  PARTNER_CONTRIBUTION: t('Apport de l’associé / du dirigeant'),
  CAPITAL_CALL: t('Appel de fonds (chantier)'),
  OPENING_BALANCE: t('Solde d’ouverture')
}));

export const FUNDING_KIND_OPTIONS = localizedList(() =>
  (Object.keys(FUNDING_KIND_LABEL) as TreasuryFundingKind[]).map(kind => ({
    value: kind,
    label: FUNDING_KIND_LABEL[kind]
  }))
);

/** Aide affichée sous le choix du type : où l'apport est comptabilisé. */
const FUNDING_KIND_HELP: Record<TreasuryFundingKind, string> = localizedRecord(() => ({
  PARTNER_CONTRIBUTION: t(
    "Argent mis par le dirigeant ou un associé dans l'agence : il est enregistré en compte courant d'associé et reste dû à l'associé."
  ),
  CAPITAL_CALL: t(
    'Fonds appelés auprès des acquéreurs pour financer un chantier : ils sont enregistrés en avances et acomptes reçus.'
  ),
  OPENING_BALANCE: t(
    "Argent déjà présent sur le compte à l'ouverture de la comptabilité : il est enregistré en compte d'attente, que votre comptable pourra reclasser."
  )
}));

const NATURE_LABEL: Record<string, string> = localizedRecord(() => ({
  CASH: t('Caisse'),
  BANK: t('Banque'),
  MOBILE_MONEY: t('Mobile Money')
}));

const OPTIONS_STATUT = localizedList(() => [
  { value: 'VALIDATED', label: t('Validé') },
  { value: 'VOIDED', label: t('Annulée') }
]);

function dateJour(iso: string): string {
  return dayjs(iso).format(dateFormat('short'));
}

/** Comptes qui peuvent recevoir un apport : actifs, de nature caisse, banque ou Mobile Money. */
export function comptesEligiblesApport(comptes: TreasuryAccountDto[]): TreasuryAccountDto[] {
  return comptes.filter(c => c.isActive && NATURES_ELIGIBLES.includes(c.kind));
}

function messageErreur(err: unknown, repli: string): string {
  return (err as { response?: { data?: { message?: string } } })?.response?.data?.message || repli;
}

// ---------------------------------------------------------------------------
// Onglet « Apports »
// ---------------------------------------------------------------------------

interface OngletApportsProps {
  tenantId: string;
  comptes: TreasuryAccountDto[];
  /** Droit d'enregistrer et d'annuler un apport (`FINANCE_TREASURY_FUNDING`). */
  peutGerer: boolean;
  onNouveau: () => void;
  onAnnuler: (apport: TreasuryFundingDto) => void;
}

/** Liste des apports : filtres de statut, de période et de compte, pagination serveur. */
export function OngletApports({ tenantId, comptes, peutGerer, onNouveau, onAnnuler }: OngletApportsProps) {
  const optionsComptes = useMemo(
    () => comptes.map(c => ({ value: c.id, label: `${c.label} (${c.accountNumber})` })),
    [comptes]
  );
  const criteres: SearchCriterion[] = [
    { key: 'status', type: 'multiSelect', label: t('Statut'), primary: true, options: OPTIONS_STATUT },
    { key: 'date', type: 'dateRange', label: t('Date'), primary: true, api: ['from', 'to'] },
    { key: 'compte', type: 'select', label: t('Compte'), options: optionsComptes, api: 'accountId' }
  ];
  const recherche = useListSearch({ paramPrefix: 'app', criteria: criteres, defaultPageSize: 20 });

  const query = useQuery({
    queryKey: queryKey('treasury-fundings', tenantId, recherche.apiParams),
    queryFn: () => listTreasuryFundings(tenantId, recherche.apiParams as ListTreasuryFundingsFilters),
    staleTime: STALE_TIME.list,
    placeholderData: keepPreviousData
  });

  const response = query.data;
  const rows = Array.isArray(response) ? response : (response?.items ?? []);
  const total = Array.isArray(response) ? response.length : (response?.total ?? 0);
  const { clampPage } = recherche;
  useEffect(() => {
    if (response && !query.isPlaceholderData) clampPage?.(total);
  }, [response, total, query.isPlaceholderData, clampPage]);

  const colonnes: ColumnsType<TreasuryFundingDto> = [
    { title: t('N°'), key: 'numero', render: (_, a) => <span style={{ whiteSpace: 'nowrap' }}>{a.number}</span> },
    {
      title: t('Date'),
      key: 'date',
      render: (_, a) => <span style={{ whiteSpace: 'nowrap' }}>{dateJour(a.fundedAt)}</span>
    },
    { title: t('Type'), key: 'type', render: (_, a) => FUNDING_KIND_LABEL[a.kind] ?? a.kind },
    { title: t('Compte'), key: 'compte', render: (_, a) => a.treasuryLabel },
    {
      title: t('Montant'),
      key: 'montant',
      align: 'end',
      render: (_, a) => <MoneyValue value={a.amount} />,
      exportValue: a => a.amount
    },
    { title: t('Notes'), key: 'notes', render: (_, a) => a.notes || '—' },
    { title: t('Statut'), key: 'statut', render: (_, a) => <StatusTag status={a.status} /> },
    {
      title: t('Actions'),
      key: 'actions',
      align: 'end',
      render: (_, a) =>
        peutGerer && a.status === 'VALIDATED' ? (
          <Button
            type="link"
            danger
            onClick={() => onAnnuler(a)}
            aria-label={t('Annuler l’apport {{number}}', { number: a.number })}
          >
            {t('Annuler')}
          </Button>
        ) : null
    }
  ];

  return (
    <>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 'var(--space-3)',
          marginBottom: 'var(--space-4)'
        }}
      >
        <Text type="secondary">
          {t(
            'Un apport alimente un compte de caisse, de banque ou de Mobile Money : apport du dirigeant ou d’un associé, appel de fonds chantier ou solde d’ouverture.'
          )}
        </Text>
        {peutGerer && (
          <Button type="primary" icon={<PlusOutlined />} onClick={onNouveau}>
            {t('Enregistrer un apport')}
          </Button>
        )}
      </div>

      <DataView<TreasuryFundingDto>
        items={rows}
        total={total}
        {...recherche.dataViewProps}
        search={{ ...recherche.searchProps, 'aria-label': t('Rechercher dans les apports') }}
        export={{
          filename: t('Apports'),
          fetchAll: () =>
            collectAllPages<TreasuryFundingDto>(async (page, limit) => {
              const result = await listTreasuryFundings(tenantId, { ...recherche.filterParams, page, limit });
              return Array.isArray(result)
                ? { items: result, total: result.length }
                : { items: result.items, total: result.total };
            })
        }}
        loading={query.isPending}
        isReloading={query.isFetching && !query.isPending}
        error={query.error ? t('Impossible de charger les apports.') : null}
        errorCause={query.error}
        onRetry={() => query.refetch()}
        emptyDescription={t(
          "Aucun apport enregistré. Enregistrez un apport ou un solde d'ouverture pour alimenter la trésorerie avant de payer."
        )}
        emptyAction={peutGerer ? { label: t('Enregistrer un apport'), onClick: onNouveau } : undefined}
        columns={colonnes}
        rowKey={a => a.id}
        aria-label={t('Apports')}
        renderCard={a => (
          <DataCard
            title={a.number}
            aria-label={a.number}
            subtitle={FUNDING_KIND_LABEL[a.kind] ?? a.kind}
            status={<StatusTag status={a.status} />}
            highlight={<MoneyValue value={a.amount} />}
            fields={[
              { label: t('Date'), value: dateJour(a.fundedAt) },
              { label: t('Compte'), value: a.treasuryLabel }
            ]}
            primaryAction={
              peutGerer && a.status === 'VALIDATED' ? { label: t('Annuler'), onClick: () => onAnnuler(a) } : undefined
            }
          />
        )}
      />
    </>
  );
}

// ---------------------------------------------------------------------------
// Modale « Enregistrer un apport »
// ---------------------------------------------------------------------------

interface FormulaireApport {
  kind: TreasuryFundingKind;
  treasuryAccountId: string;
  amount: number;
  fundedAt: dayjs.Dayjs;
  notes?: string;
}

interface ModalApportProps {
  tenantId: string;
  open: boolean;
  onClose: () => void;
  comptes: TreasuryAccountDto[];
  /** Vrai tant que la liste des comptes charge : pas encore de message « aucun compte ». */
  comptesEnChargement?: boolean;
}

/** Date interdite : dans le futur ou avant 2000. */
const dateInterdite = (courante: dayjs.Dayjs) => courante.isAfter(dayjs(), 'day') || courante.isBefore(DATE_MIN, 'day');

export function ModalApport({ tenantId, open, onClose, comptes, comptesEnChargement }: ModalApportProps) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [form] = Form.useForm<FormulaireApport>();
  const [enregistrement, setEnregistrement] = useState(false);
  // Garde contre le double-clic : l'état React n'est visible qu'au rendu suivant.
  const enCours = useRef(false);

  const kind = Form.useWatch('kind', form) ?? 'PARTNER_CONTRIBUTION';
  const idCompte = Form.useWatch('treasuryAccountId', form);

  const eligibles = useMemo(() => comptesEligiblesApport(comptes), [comptes]);
  const compteChoisi = eligibles.find(c => c.id === idCompte);
  const aucunCompte = !comptesEnChargement && eligibles.length === 0;

  const fermer = () => {
    form.resetFields();
    onClose();
  };

  const soumettre = async () => {
    if (enCours.current) return;
    try {
      const valeurs = await form.validateFields();
      enCours.current = true;
      setEnregistrement(true);
      await createTreasuryFunding(tenantId, {
        kind: valeurs.kind,
        treasuryAccountId: valeurs.treasuryAccountId,
        amount: valeurs.amount,
        fundedAt: valeurs.fundedAt.format('YYYY-MM-DD'),
        notes: valeurs.notes?.trim() || undefined
      });
      await queryClient.invalidateQueries({ queryKey: entityKeyPrefix('treasury-fundings', tenantId) });
      await queryClient.invalidateQueries({ queryKey: entityKeyPrefix('treasury-accounts', tenantId) });
      message.success(t('Apport enregistré'));
      fermer();
    } catch (err: unknown) {
      if ((err as { errorFields?: unknown })?.errorFields) return; // Déjà signalé par les champs.
      message.error(messageErreur(err, t('L’enregistrement de l’apport a échoué.')), 8);
    } finally {
      enCours.current = false;
      setEnregistrement(false);
    }
  };

  return (
    <Modal
      title={t('Enregistrer un apport')}
      open={open}
      onCancel={fermer}
      onOk={soumettre}
      okText={t('Enregistrer l’apport')}
      okButtonProps={{ disabled: aucunCompte }}
      cancelText={t('Annuler')}
      confirmLoading={enregistrement}
      destroyOnHidden
    >
      <Form
        form={form}
        layout="vertical"
        requiredMark={false}
        initialValues={{ kind: 'PARTNER_CONTRIBUTION', fundedAt: dayjs() }}
      >
        <Form.Item
          name="kind"
          label={t('Type')}
          rules={[{ required: true, message: t('Le type est obligatoire.') }]}
          extra={FUNDING_KIND_HELP[kind]}
        >
          <Select options={FUNDING_KIND_OPTIONS} />
        </Form.Item>

        {aucunCompte && (
          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: 'var(--space-4)' }}
            message={t(
              "Aucun compte de caisse, de banque ou de Mobile Money actif. Créez-en un dans l'onglet Comptes avant d'enregistrer un apport."
            )}
          />
        )}

        <Form.Item
          name="treasuryAccountId"
          label={t('Compte de trésorerie')}
          rules={[{ required: true, message: t('Le compte de trésorerie est obligatoire.') }]}
          extra={compteChoisi ? t('Solde actuel : {{solde}}', { solde: formatMoney(compteChoisi.balance) }) : undefined}
        >
          <Select
            showSearch
            optionFilterProp="label"
            placeholder={t('Choisir…')}
            options={eligibles.map(c => ({
              value: c.id,
              label: `${c.label} (${c.accountNumber}) · ${NATURE_LABEL[c.kind] ?? c.kind}`
            }))}
          />
        </Form.Item>

        <Form.Item
          name="amount"
          label={t('Montant (FCFA)')}
          rules={[
            { required: true, message: t('Le montant est obligatoire.') },
            {
              validator: (_, valeur) =>
                valeur === undefined || valeur === null || (valeur > 0 && valeur <= MAX_MONEY_AMOUNT)
                  ? Promise.resolve()
                  : Promise.reject(new Error(t('Le montant doit être supérieur à 0 et inférieur à 1 000 milliards.')))
            }
          ]}
        >
          <InputNumber style={{ width: '100%' }} min={1} max={MAX_MONEY_AMOUNT} step={1000} {...montantSaisiProps} />
        </Form.Item>

        <Form.Item
          name="fundedAt"
          label={t('Date')}
          rules={[
            { required: true, message: t('La date est obligatoire.') },
            {
              validator: (_, valeur) =>
                !valeur || !dateInterdite(valeur)
                  ? Promise.resolve()
                  : Promise.reject(new Error(t('La date ne peut pas être dans le futur ni avant 2000.')))
            }
          ]}
        >
          <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" allowClear={false} disabledDate={dateInterdite} />
        </Form.Item>

        <Form.Item
          name="notes"
          label={t('Notes (facultatif)')}
          rules={[{ max: NOTES_MAX, message: t('Les notes ne peuvent pas dépasser 300 caractères.') }]}
        >
          <TextArea rows={2} maxLength={NOTES_MAX} showCount />
        </Form.Item>
      </Form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Modale « Annuler l'apport »
// ---------------------------------------------------------------------------

interface ModalAnnulationApportProps {
  tenantId: string;
  apport: TreasuryFundingDto | null;
  onClose: () => void;
}

export function ModalAnnulationApport({ tenantId, apport, onClose }: ModalAnnulationApportProps) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [motif, setMotif] = useState('');
  const [enCoursEtat, setEnCoursEtat] = useState(false);
  const enCours = useRef(false);

  const fermer = () => {
    setMotif('');
    onClose();
  };

  const annuler = async () => {
    if (!apport || enCours.current) return;
    const motifNet = motif.trim();
    if (motifNet.length < MOTIF_MIN) {
      message.error(t("Indiquez le motif de l'annulation."));
      return;
    }
    enCours.current = true;
    setEnCoursEtat(true);
    try {
      await voidTreasuryFunding(tenantId, apport.id, { reason: motifNet });
      await queryClient.invalidateQueries({ queryKey: entityKeyPrefix('treasury-fundings', tenantId) });
      await queryClient.invalidateQueries({ queryKey: entityKeyPrefix('treasury-accounts', tenantId) });
      message.success(t('Apport {{number}} annulé.', { number: apport.number }));
      fermer();
    } catch (err: unknown) {
      message.error(messageErreur(err, t("L'annulation de l'apport a échoué.")), 8);
    } finally {
      enCours.current = false;
      setEnCoursEtat(false);
    }
  };

  return (
    <Modal
      title={t('Annuler l’apport')}
      open={Boolean(apport)}
      onCancel={fermer}
      onOk={annuler}
      okText={t('Annuler l’apport')}
      okButtonProps={{ danger: true }}
      cancelText={t('Retour')}
      confirmLoading={enCoursEtat}
      destroyOnHidden
    >
      {apport && (
        <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
          <Text>
            {t('Apport {{number}} : {{type}}, {{compte}},', {
              number: apport.number,
              type: FUNDING_KIND_LABEL[apport.kind] ?? apport.kind,
              compte: apport.treasuryLabel
            })}{' '}
            <MoneyValue value={apport.amount} />
          </Text>
          <Alert
            type="warning"
            showIcon
            message={t(
              "Annuler un apport reprend l'argent du compte : l'annulation est refusée si le solde devient négatif."
            )}
          />
          <div>
            <label htmlFor="apport-motif-annulation">{t("Motif de l'annulation")}</label>
            <TextArea
              id="apport-motif-annulation"
              rows={3}
              maxLength={MOTIF_MAX}
              showCount
              value={motif}
              onChange={event => setMotif(event.target.value)}
            />
          </div>
        </Space>
      )}
    </Modal>
  );
}
