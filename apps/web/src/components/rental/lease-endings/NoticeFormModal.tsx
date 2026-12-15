import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, App, Form, Input, Modal, Select, Space, Typography } from 'antd';
import dayjs from 'dayjs';
import {
  checkNotice,
  createNotice,
  listLeaseNotices,
  updateNotice,
  type Notice,
  type NoticeCheckResult,
  type NoticeDelivery,
  type NoticeInput,
  type NoticeKind,
  type NoticeReason,
  type NoticeUpdateInput
} from '../../../services/lease-notices-service';
import type { Warning } from '../../../services/lease-endings-service';
import { extractFieldErrors, writeErrorMessage } from '../../../utils/error-handler';
import { dateFormat } from '../../../i18n/format';
import { t } from '../../../i18n/t';

/**
 * Saisie d'un congé ou préavis (spec 053, partie D, contracts.md §2).
 *
 * Un congé hors délai n'est JAMAIS refusé (critère 5, hypothèse H5) : le contrôle préalable affiche
 * les avertissements et le bouton d'enregistrement reste actif.
 */

const { TextArea } = Input;
const { Text } = Typography;

export type NoticeLeaseType = 'HABITATION' | 'PROFESSIONAL' | 'OTHER';

export interface NoticeFormModalProps {
  open: boolean;
  tenantId: string;
  leaseId: string;
  /** Type de bail, pour la liste des motifs et les textes d'aide ; si absent, motifs de l'habitation. */
  leaseType?: NoticeLeaseType;
  /** Création si absent ; si présent (statut DRAFT), modification via updateNotice. */
  notice?: Notice | null;
  onClose: () => void;
  /** Appelée avec le congé enregistré (création ou modification). */
  onSaved: (notice: Notice) => void;
}

// ==================== Libellés (résolus à l'affichage : t() dépend de la langue active) ====================

export const NOTICE_KINDS: NoticeKind[] = [
  'LANDLORD_NOTICE',
  'TENANT_NOTICE',
  'RENEWAL_REQUEST',
  'RENEWAL_RESPONSE',
  'TERMINATION_REQUEST'
];

export const NOTICE_DELIVERIES: NoticeDelivery[] = [
  'BAILIFF',
  'HAND_DELIVERY_RECEIPT',
  'REGISTERED_LETTER',
  'ACCEPTED_EMAIL',
  'PORTAL'
];

/** Textes français (clés de traduction) : `t()` est appelé à l'affichage par les fonctions ci-dessous. */
export const NOTICE_KIND_LABELS: Record<NoticeKind, string> = {
  LANDLORD_NOTICE: 'Congé du bailleur',
  TENANT_NOTICE: 'Préavis du locataire',
  RENEWAL_REQUEST: 'Demande de renouvellement',
  RENEWAL_RESPONSE: 'Réponse du bailleur à la demande de renouvellement',
  TERMINATION_REQUEST: 'Lettre de demande de résiliation'
};

export const NOTICE_REASON_LABELS: Record<NoticeReason, string> = {
  REPOSSESSION_FOR_OCCUPATION: 'Reprise pour occupation',
  TENANT_BREACH: 'Manquement du locataire',
  SERIOUS_LEGITIMATE_REASON: 'Motif grave et légitime',
  SALE: 'Vente',
  REFUSAL_WITH_EVICTION_INDEMNITY: "Refus avec indemnité d'éviction",
  DEMOLITION_RECONSTRUCTION: 'Démolition et reconstruction',
  TENANT_DEPARTURE: 'Départ du locataire',
  RENEWAL_ACCEPTED: 'Renouvellement accepté',
  RENEWAL_ACCEPTED_NEW_TERMS: 'Renouvellement accepté à de nouvelles conditions',
  RENEWAL_REFUSED: 'Renouvellement refusé',
  UNPAID_RENT: 'Loyers impayés',
  OTHER: 'Autre'
};

export const NOTICE_DELIVERY_LABELS: Record<NoticeDelivery, string> = {
  BAILIFF: 'Commissaire de justice (huissier)',
  HAND_DELIVERY_RECEIPT: 'Remise en main propre contre décharge',
  REGISTERED_LETTER: 'Lettre recommandée avec accusé de réception',
  ACCEPTED_EMAIL: 'Courriel accepté',
  PORTAL: 'Portail'
};

export function noticeKindLabel(kind: NoticeKind | null | undefined): string {
  return kind && NOTICE_KIND_LABELS[kind] ? t(NOTICE_KIND_LABELS[kind]) : '—';
}

export function noticeReasonLabel(reason: NoticeReason | null | undefined): string {
  return reason && NOTICE_REASON_LABELS[reason] ? t(NOTICE_REASON_LABELS[reason]) : '—';
}

export function noticeDeliveryLabel(delivery: NoticeDelivery | null | undefined): string {
  return delivery && NOTICE_DELIVERY_LABELS[delivery] ? t(NOTICE_DELIVERY_LABELS[delivery]) : '—';
}

// ==================== Motifs permis (miroir de lib/lease-endings/lease-term-reference.ts, côté API) ====================

const RENEWAL_RESPONSE_BASE: NoticeReason[] = ['RENEWAL_ACCEPTED', 'RENEWAL_ACCEPTED_NEW_TERMS', 'RENEWAL_REFUSED'];
const TERMINATION_REASONS: NoticeReason[] = ['UNPAID_RENT', 'TENANT_BREACH', 'SERIOUS_LEGITIMATE_REASON', 'OTHER'];

export const ALLOWED_NOTICE_REASONS: Record<NoticeLeaseType, Record<NoticeKind, NoticeReason[]>> = {
  HABITATION: {
    LANDLORD_NOTICE: ['REPOSSESSION_FOR_OCCUPATION', 'TENANT_BREACH', 'SERIOUS_LEGITIMATE_REASON', 'SALE'],
    TENANT_NOTICE: ['TENANT_DEPARTURE'],
    RENEWAL_REQUEST: [],
    RENEWAL_RESPONSE: RENEWAL_RESPONSE_BASE,
    TERMINATION_REQUEST: TERMINATION_REASONS
  },
  PROFESSIONAL: {
    LANDLORD_NOTICE: [
      'REFUSAL_WITH_EVICTION_INDEMNITY',
      'DEMOLITION_RECONSTRUCTION',
      'SERIOUS_LEGITIMATE_REASON',
      'TENANT_BREACH'
    ],
    TENANT_NOTICE: ['TENANT_DEPARTURE'],
    RENEWAL_REQUEST: [],
    RENEWAL_RESPONSE: [
      ...RENEWAL_RESPONSE_BASE,
      'REFUSAL_WITH_EVICTION_INDEMNITY',
      'DEMOLITION_RECONSTRUCTION',
      'SERIOUS_LEGITIMATE_REASON'
    ],
    TERMINATION_REQUEST: TERMINATION_REASONS
  },
  OTHER: {
    LANDLORD_NOTICE: ['REPOSSESSION_FOR_OCCUPATION', 'TENANT_BREACH', 'SERIOUS_LEGITIMATE_REASON', 'SALE', 'OTHER'],
    TENANT_NOTICE: ['TENANT_DEPARTURE', 'OTHER'],
    RENEWAL_REQUEST: [],
    RENEWAL_RESPONSE: RENEWAL_RESPONSE_BASE,
    TERMINATION_REQUEST: TERMINATION_REASONS
  }
};

export function allowedNoticeReasons(leaseType: NoticeLeaseType | undefined, kind: NoticeKind): NoticeReason[] {
  return ALLOWED_NOTICE_REASONS[leaseType ?? 'HABITATION'][kind];
}

// ==================== Avertissements ====================

function formatDay(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const d = dayjs(value);
  return d.isValid() ? d.format(dateFormat('short')) : String(value);
}

/**
 * Phrase lisible d'un avertissement du contrôle d'un congé. Cite l'article (`legalRef`) quand il existe.
 * Résolue à chaque appel pour suivre la langue active ; un code inconnu reçoit un texte générique.
 */
export function describeWarning(w: Warning): string {
  const p = w.params ?? {};
  let text: string;
  switch (w.code) {
    case 'LANDLORD_NOTICE_LATE':
      text = t(
        'Congé hors délai : notifié le {{notifiedOn}}, après le {{deadline}} (préavis de {{noticeMonths}} mois avant le terme du {{termDate}}). Le bail sera reconduit.',
        {
          notifiedOn: formatDay(p.notifiedOn),
          deadline: formatDay(p.deadline),
          noticeMonths: p.noticeMonths,
          termDate: formatDay(p.termDate)
        }
      );
      break;
    case 'TENANT_NOTICE_TOO_SHORT':
      text = t(
        'Préavis plus court que le minimum légal ({{noticeMonths}} mois) : la date de départ demandée ({{requestedDate}}) est repoussée au {{earliestDate}}.',
        {
          noticeMonths: p.noticeMonths,
          requestedDate: formatDay(p.requestedDate),
          earliestDate: formatDay(p.earliestDate)
        }
      );
      break;
    case 'RENEWAL_REQUEST_LATE':
      text = t(
        'Demande de renouvellement hors délai : reçue le {{notifiedOn}}, après le {{deadline}} (terme du {{termDate}}). Le droit au renouvellement est perdu.',
        { notifiedOn: formatDay(p.notifiedOn), deadline: formatDay(p.deadline), termDate: formatDay(p.termDate) }
      );
      break;
    case 'RENEWAL_RESPONSE_LATE':
      text = t(
        'Réponse hors délai : notifiée le {{notifiedOn}}, après le {{deadline}} (terme du {{termDate}}). Le bailleur est réputé avoir accepté le principe du renouvellement.',
        { notifiedOn: formatDay(p.notifiedOn), deadline: formatDay(p.deadline), termDate: formatDay(p.termDate) }
      );
      break;
    case 'SALE_NOT_A_GROUND':
      text = t("La vente de l'immeuble n'est pas un motif pour s'opposer à la reconduction du bail d'habitation.");
      break;
    case 'NOTICE_MONTHS_BELOW_LEGAL_MINIMUM':
      text =
        p.party === 'tenant'
          ? t(
              'Le préavis prévu au bail pour le locataire ({{months}} mois) est inférieur au minimum légal ({{minimumMonths}} mois).',
              {
                months: p.months,
                minimumMonths: p.minimumMonths
              }
            )
          : t(
              'Le préavis prévu au bail pour le bailleur ({{months}} mois) est inférieur au minimum légal ({{minimumMonths}} mois).',
              {
                months: p.months,
                minimumMonths: p.minimumMonths
              }
            );
      break;
    case 'REASON_REQUIRED':
      text = t('Un motif est exigé pour ce type de congé.');
      break;
    case 'RENEWAL_TERM_BELOW_LEGAL_MINIMUM':
      text = t('La durée de reconduction ({{months}} mois) est inférieure au minimum légal ({{minimumMonths}} mois).', {
        months: p.months,
        minimumMonths: p.minimumMonths
      });
      break;
    default:
      text = t("Point d'attention");
  }
  return w.legalRef ? `${text} (${w.legalRef})` : text;
}

/** Titre d'alerte d'un congé tardif, selon la nature ; null quand les avertissements suffisent. */
function lateHeadline(kind: NoticeKind): string | null {
  if (kind === 'LANDLORD_NOTICE') return t('Congé hors délai : le bail sera reconduit');
  if (kind === 'TENANT_NOTICE') {
    return t('Préavis plus court que le minimum légal : la date de départ est repoussée');
  }
  return null;
}

// ==================== Formulaire ====================

type FormValues = {
  kind?: NoticeKind;
  reason?: NoticeReason | null;
  reasonDetails?: string;
  beneficiaryName?: string;
  beneficiaryRelationship?: string;
  deliveryMethod?: NoticeDelivery | null;
  sentAt?: string;
  receivedAt?: string;
  requestedEffectiveDate?: string;
  proposedRent?: string;
  proposedTermMonths?: string;
  respondsToNoticeId?: string | null;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function blank(value: string | null | undefined): string | null {
  const v = typeof value === 'string' ? value.trim() : '';
  return v.length > 0 ? v : null;
}

/**
 * Construit le corps de la requête. `forUpdate` envoie `null` pour un champ vidé (effacement) ;
 * à la création, un champ vide est simplement omis. Renvoie null tant que nature et date d'effet manquent.
 */
function buildInput(values: FormValues | undefined, forUpdate: boolean): NoticeInput | null {
  if (!values?.kind || !values.requestedEffectiveDate || !DAY.test(values.requestedEffectiveDate)) return null;
  const reason = values.reason ?? null;
  const repossession = reason === 'REPOSSESSION_FOR_OCCUPATION';
  const newTerms = values.kind === 'RENEWAL_RESPONSE' && reason === 'RENEWAL_ACCEPTED_NEW_TERMS';
  const rentNumber = Number(values.proposedRent);
  const termNumber = Number(values.proposedTermMonths);

  const candidate: Record<string, unknown> = {
    reason,
    reasonDetails: blank(values.reasonDetails),
    beneficiaryName: repossession ? blank(values.beneficiaryName) : null,
    beneficiaryRelationship: repossession ? blank(values.beneficiaryRelationship) : null,
    deliveryMethod: values.deliveryMethod ?? null,
    sentAt: blank(values.sentAt),
    receivedAt: blank(values.receivedAt),
    proposedRent: newTerms && blank(values.proposedRent) && Number.isFinite(rentNumber) ? rentNumber.toFixed(2) : null,
    proposedTermMonths:
      newTerms && blank(values.proposedTermMonths) && Number.isInteger(termNumber) ? termNumber : null,
    respondsToNoticeId: values.kind === 'RENEWAL_RESPONSE' ? (values.respondsToNoticeId ?? null) : null
  };
  const body: Record<string, unknown> = { kind: values.kind, requestedEffectiveDate: values.requestedEffectiveDate };
  for (const [key, value] of Object.entries(candidate)) {
    if (value !== null || forUpdate) body[key] = value;
  }
  return body as unknown as NoticeInput;
}

function initialValues(notice: Notice | null | undefined): FormValues {
  if (!notice) return { kind: 'LANDLORD_NOTICE' };
  return {
    kind: notice.kind,
    reason: notice.reason ?? undefined,
    reasonDetails: notice.reasonDetails ?? undefined,
    beneficiaryName: notice.beneficiaryName ?? undefined,
    beneficiaryRelationship: notice.beneficiaryRelationship ?? undefined,
    deliveryMethod: notice.deliveryMethod ?? undefined,
    sentAt: notice.sentAt ?? undefined,
    receivedAt: notice.receivedAt ?? undefined,
    requestedEffectiveDate: notice.requestedEffectiveDate,
    proposedRent: notice.proposedRent ?? undefined,
    proposedTermMonths: notice.proposedTermMonths != null ? String(notice.proposedTermMonths) : undefined,
    respondsToNoticeId: notice.respondsToNoticeId ?? undefined
  };
}

const CHECK_DELAY_MS = 400;

export const NoticeFormModal: React.FC<NoticeFormModalProps> = ({
  open,
  tenantId,
  leaseId,
  leaseType,
  notice,
  onClose,
  onSaved
}) => {
  const { message } = App.useApp();
  const [form] = Form.useForm<FormValues>();
  const editing = Boolean(notice);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [checkResult, setCheckResult] = useState<NoticeCheckResult | null>(null);
  const [requests, setRequests] = useState<Notice[]>([]);
  const checkSeq = useRef(0);

  const watched = Form.useWatch([], form) as FormValues | undefined;
  const kind = watched?.kind ?? notice?.kind ?? 'LANDLORD_NOTICE';
  const reason = watched?.reason ?? null;
  const reasons = allowedNoticeReasons(leaseType, kind);
  const isRepossession = reason === 'REPOSSESSION_FOR_OCCUPATION';
  const isNewTerms = kind === 'RENEWAL_RESPONSE' && reason === 'RENEWAL_ACCEPTED_NEW_TERMS';

  // Remet le formulaire à l'état du congé (ou à zéro) à chaque ouverture.
  useEffect(() => {
    if (!open) return;
    form.resetFields();
    form.setFieldsValue(initialValues(notice));
    setSubmitError(null);
    setCheckResult(null);
  }, [open, notice, form]);

  // Demandes de renouvellement du bail, pour répondre à l'une d'elles.
  useEffect(() => {
    if (!open || kind !== 'RENEWAL_RESPONSE') return;
    let cancelled = false;
    listLeaseNotices(tenantId, leaseId)
      .then(list => {
        if (!cancelled) {
          setRequests(list.filter(n => n.kind === 'RENEWAL_REQUEST' && n.status !== 'WITHDRAWN'));
        }
      })
      .catch(() => {
        if (!cancelled) setRequests([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, kind, tenantId, leaseId]);

  // Contrôle préalable : anti-rebond, les réponses périmées sont ignorées.
  const checkBody = useMemo(() => buildInput(watched, false), [watched]);
  const checkKey = checkBody ? JSON.stringify(checkBody) : '';
  useEffect(() => {
    if (!open) return;
    const seq = ++checkSeq.current;
    if (!checkBody) {
      setCheckResult(null);
      return;
    }
    const timer = setTimeout(() => {
      checkNotice(tenantId, leaseId, checkBody)
        .then(result => {
          if (seq === checkSeq.current) setCheckResult(result);
        })
        .catch(() => {
          // Abonnement en lecture seule, 403… : on saute le contrôle, les avertissements suivront l'enregistrement.
          if (seq === checkSeq.current) setCheckResult(null);
        });
    }, CHECK_DELAY_MS);
    return () => clearTimeout(timer);
    // `checkKey` résume `checkBody`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, checkKey, tenantId, leaseId]);

  const handleClose = () => {
    if (submitting) return;
    checkSeq.current += 1;
    onClose();
  };

  const handleKindChange = (next: NoticeKind) => {
    const current = form.getFieldValue('reason') as NoticeReason | undefined;
    const patch: Partial<FormValues> = {};
    if (current && !allowedNoticeReasons(leaseType, next).includes(current)) patch.reason = undefined;
    if (next !== 'RENEWAL_RESPONSE') patch.respondsToNoticeId = undefined;
    form.setFieldsValue(patch);
  };

  const handleFinish = async (values: FormValues) => {
    const body = buildInput(values, editing);
    if (!body) return;
    setSubmitError(null);
    setSubmitting(true);
    try {
      let saved: Notice;
      if (notice) {
        const { kind: _kind, ...update } = body;
        void _kind;
        saved = await updateNotice(tenantId, notice.id, update as NoticeUpdateInput);
      } else {
        saved = await createNotice(tenantId, leaseId, body);
      }
      message.success(editing ? t('Congé modifié.') : t('Congé enregistré.'));
      onSaved(saved);
      onClose();
    } catch (error) {
      const fieldErrors = extractFieldErrors(error);
      const names = Object.keys(fieldErrors);
      if (names.length > 0) {
        form.setFields(names.map(name => ({ name: name as keyof FormValues, errors: [fieldErrors[name]] })));
      }
      setSubmitError(
        writeErrorMessage(
          error,
          t("Une erreur est survenue lors de l'enregistrement du congé."),
          t("Vous n'avez pas le droit d'enregistrer un congé sur ce bail.")
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  const headline = checkResult?.isLate ? lateHeadline(kind) : null;

  return (
    <Modal
      open={open}
      title={editing ? t('Modifier le congé') : t('Nouveau congé ou préavis')}
      onCancel={handleClose}
      onOk={() => form.submit()}
      okText={t('Enregistrer')}
      cancelText={t('Annuler')}
      confirmLoading={submitting}
      destroyOnHidden
      maskClosable={false}
      width="min(720px, calc(100vw - 32px))"
    >
      <Form<FormValues> form={form} name="notice-form" layout="vertical" preserve={false} onFinish={handleFinish}>
        {submitError && (
          <Alert
            type="error"
            showIcon
            closable
            message={submitError}
            onClose={() => setSubmitError(null)}
            className="mb-4"
          />
        )}

        <Form.Item name="kind" label={t('Nature')} rules={[{ required: true, message: t('Choisissez une nature.') }]}>
          <Select
            disabled={editing}
            onChange={handleKindChange}
            options={NOTICE_KINDS.map(value => ({ value, label: noticeKindLabel(value) }))}
          />
        </Form.Item>

        {reasons.length > 0 && (
          <Form.Item name="reason" label={t('Motif')}>
            <Select
              allowClear
              placeholder={t('Choisir un motif')}
              options={reasons.map(value => ({ value, label: noticeReasonLabel(value) }))}
            />
          </Form.Item>
        )}

        {isRepossession && (
          <Space orientation="vertical" size={0} className="w-full">
            <Form.Item
              name="beneficiaryName"
              label={t('Bénéficiaire de la reprise')}
              rules={[
                { required: true, whitespace: true, message: t('Indiquez le nom du bénéficiaire.') },
                { max: 200, message: t('200 caractères au maximum.') }
              ]}
            >
              <Input maxLength={200} />
            </Form.Item>
            <Form.Item
              name="beneficiaryRelationship"
              label={t('Lien avec le bailleur')}
              rules={[
                { required: true, whitespace: true, message: t('Indiquez le lien avec le bailleur.') },
                { max: 200, message: t('200 caractères au maximum.') }
              ]}
            >
              <Input maxLength={200} />
            </Form.Item>
          </Space>
        )}

        <Form.Item
          name="reasonDetails"
          label={t('Détail du motif')}
          rules={[{ max: 5000, message: t('5000 caractères au maximum.') }]}
        >
          <TextArea rows={3} maxLength={5000} />
        </Form.Item>

        {kind === 'RENEWAL_RESPONSE' && (
          <Form.Item
            name="respondsToNoticeId"
            label={t('Demande de renouvellement concernée')}
            rules={[{ required: true, message: t('Choisissez la demande de renouvellement.') }]}
            extra={requests.length === 0 ? t('Aucune demande de renouvellement sur ce bail.') : undefined}
          >
            <Select
              allowClear
              placeholder={t('Choisir une demande')}
              options={requests.map(r => ({
                value: r.id,
                label: `${formatDay(r.requestedEffectiveDate)} — ${noticeKindLabel(r.kind)}`
              }))}
            />
          </Form.Item>
        )}

        <Form.Item name="deliveryMethod" label={t('Mode de remise')}>
          <Select
            allowClear
            placeholder={t('Choisir un mode de remise')}
            options={NOTICE_DELIVERIES.map(value => ({ value, label: noticeDeliveryLabel(value) }))}
          />
        </Form.Item>

        <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-3">
          <Form.Item name="sentAt" label={t("Date d'envoi")}>
            <Input type="date" />
          </Form.Item>
          <Form.Item name="receivedAt" label={t('Date de réception')}>
            <Input type="date" />
          </Form.Item>
          <Form.Item
            name="requestedEffectiveDate"
            label={t("Date d'effet demandée")}
            rules={[{ required: true, message: t("Indiquez la date d'effet demandée.") }]}
          >
            <Input type="date" />
          </Form.Item>
        </div>

        {isNewTerms && (
          <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
            <Form.Item
              name="proposedRent"
              label={t('Loyer proposé')}
              rules={[
                {
                  validator: (_rule, value?: string) =>
                    !value || (Number.isFinite(Number(value)) && Number(value) >= 0)
                      ? Promise.resolve()
                      : Promise.reject(new Error(t('Saisissez un montant valide.')))
                }
              ]}
            >
              <Input type="number" min={0} step="0.01" inputMode="decimal" />
            </Form.Item>
            <Form.Item
              name="proposedTermMonths"
              label={t('Durée proposée (mois)')}
              rules={[
                {
                  validator: (_rule, value?: string) =>
                    !value || (Number.isInteger(Number(value)) && Number(value) > 0)
                      ? Promise.resolve()
                      : Promise.reject(new Error(t('Saisissez un nombre entier de mois.')))
                }
              ]}
            >
              <Input type="number" min={1} step={1} inputMode="numeric" />
            </Form.Item>
          </div>
        )}

        {checkResult && (
          <Space orientation="vertical" size={8} className="w-full" data-testid="notice-check">
            {headline && <Alert type="warning" showIcon message={headline} />}
            {checkResult.warnings.map((w, index) => (
              <Alert key={`${w.code}-${index}`} type="warning" showIcon message={describeWarning(w)} />
            ))}
            <Alert
              type="info"
              showIcon
              message={
                <Space orientation="vertical" size={2}>
                  <Text>
                    {t("Date d'effet retenue : {{date}}", {
                      date: checkResult.effectiveDate
                        ? formatDay(checkResult.effectiveDate)
                        : t('aucune (le bail sera reconduit)')
                    })}
                  </Text>
                  {checkResult.contestationDeadline && (
                    <Text>
                      {t('Fin du délai de contestation : {{date}}', {
                        date: formatDay(checkResult.contestationDeadline)
                      })}
                    </Text>
                  )}
                  {checkResult.occupyByDate && (
                    <Text>
                      {t("Date limite d'occupation après la reprise : {{date}}", {
                        date: formatDay(checkResult.occupyByDate)
                      })}
                    </Text>
                  )}
                </Space>
              }
            />
          </Space>
        )}
      </Form>
    </Modal>
  );
};

export default NoticeFormModal;
