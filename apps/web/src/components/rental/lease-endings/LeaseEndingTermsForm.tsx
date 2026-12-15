import React from 'react';
import { Alert, Col, DatePicker, InputNumber, Row, Select, Space, Switch, Typography } from 'antd';
import dayjs from 'dayjs';
import type {
  LeaseType,
  RenewalMode,
  UpdateLeaseEndingTermsInput,
  Warning
} from '../../../services/lease-endings-service';
import { t } from '../../../i18n/t';
import { formatsSaisieDate } from '../lease-date-formats';
import {
  LEASE_TYPES,
  RENEWAL_MODES,
  computeDurationMonths,
  leaseTypeLabel,
  renewalModeLabel,
  suggestedRenewalMode,
  warningText
} from './lease-ending-labels';

const { Text } = Typography;

/** Minimum légal d'une reconduction d'un bail professionnel (Acte uniforme OHADA, art. 123). */
const PROFESSIONAL_MIN_RENEWAL_MONTHS = 36;
const PROFESSIONAL_RENEWAL_REF = 'Acte uniforme OHADA, art. 123';

export interface LeaseEndingTermsFormProps {
  /** Valeurs saisies ; un champ absent n'a pas été renseigné (le serveur applique son défaut). */
  value: UpdateLeaseEndingTermsInput;
  onChange: (next: UpdateLeaseEndingTermsInput) => void;
  readOnly?: boolean;
  /** Avertissements renvoyés par l'API (H5). Jamais bloquants. */
  warnings?: Warning[];
  /** Type connu (déduit du bien) quand `value.leaseType` n'est pas encore choisi. */
  defaultLeaseType?: LeaseType;
  /** Dates du bail (AAAA-MM-JJ) : servent à calculer la durée. Sans date de fin = durée indéterminée. */
  startDate?: string | null;
  endDate?: string | null;
  /** Préavis effectifs (bail, sinon réglage d'agence), affichés en indication. */
  effectiveLandlordNoticeMonths?: number;
  effectiveTenantNoticeMonths?: number;
  idPrefix?: string;
}

/** Bloc « Durée et fin du bail » : contrôlé, ne bloque jamais la saisie. */
export const LeaseEndingTermsForm: React.FC<LeaseEndingTermsFormProps> = ({
  value,
  onChange,
  readOnly = false,
  warnings = [],
  defaultLeaseType,
  startDate,
  endDate,
  effectiveLandlordNoticeMonths,
  effectiveTenantNoticeMonths,
  idPrefix = 'lease-ending'
}) => {
  const set = (patch: UpdateLeaseEndingTermsInput) => onChange({ ...value, ...patch });
  const leaseType = value.leaseType ?? defaultLeaseType;
  const professional = leaseType === 'PROFESSIONAL';
  const hasEnd = Boolean(endDate);
  const computedDuration = computeDurationMonths(startDate, endDate);
  const durationShown = value.durationMonths !== undefined ? value.durationMonths : computedDuration;
  const suggestedRenewal = suggestedRenewalMode(leaseType);
  const durationForRenewal = durationShown ?? undefined;

  // Avertissement local (durée de reconduction), sans doublon avec celui de l'API.
  const allWarnings: Warning[] = [...warnings];
  if (
    professional &&
    typeof value.renewalTermMonths === 'number' &&
    value.renewalTermMonths < PROFESSIONAL_MIN_RENEWAL_MONTHS &&
    !warnings.some(w => w.code === 'RENEWAL_TERM_BELOW_LEGAL_MINIMUM')
  ) {
    allWarnings.push({
      code: 'RENEWAL_TERM_BELOW_LEGAL_MINIMUM',
      legalRef: PROFESSIONAL_RENEWAL_REF,
      params: { months: value.renewalTermMonths, minimumMonths: PROFESSIONAL_MIN_RENEWAL_MONTHS }
    });
  }

  const noticePlaceholder = (months?: number) =>
    months === undefined ? t('Valeur par défaut') : t('{{n}} (valeur par défaut)', { n: months });

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Row gutter={[16, 16]}>
        <Col xs={24} md={12}>
          <label htmlFor={`${idPrefix}-type`}>{t('Type de bail')}</label>
          <Select
            id={`${idPrefix}-type`}
            style={{ width: '100%' }}
            disabled={readOnly}
            value={value.leaseType}
            placeholder={defaultLeaseType ? leaseTypeLabel(defaultLeaseType) : t('Déduit du type de bien')}
            options={LEASE_TYPES.map(type => ({ value: type, label: leaseTypeLabel(type) }))}
            onChange={(next: LeaseType) => set({ leaseType: next })}
          />
        </Col>
        <Col xs={24} md={12}>
          <label htmlFor={`${idPrefix}-duration`}>{t('Durée (mois)')}</label>
          <InputNumber
            id={`${idPrefix}-duration`}
            style={{ width: '100%' }}
            min={1}
            max={1200}
            precision={0}
            readOnly={readOnly}
            disabled={readOnly}
            value={durationShown}
            placeholder={hasEnd || endDate === undefined ? t('Calculée depuis les dates') : t('Durée indéterminée')}
            onChange={next => set({ durationMonths: typeof next === 'number' ? next : null })}
          />
          {!hasEnd && endDate !== undefined && (
            <Text type="secondary">{t('Durée indéterminée : le bail n’a pas de date de fin.')}</Text>
          )}
        </Col>
        <Col xs={24} md={12}>
          <label htmlFor={`${idPrefix}-renewal`}>{t('Reconduction')}</label>
          <Select
            id={`${idPrefix}-renewal`}
            style={{ width: '100%' }}
            disabled={readOnly}
            allowClear
            value={value.renewalMode ?? undefined}
            placeholder={suggestedRenewal ? renewalModeLabel(suggestedRenewal) : t('À préciser')}
            options={RENEWAL_MODES.map(mode => ({ value: mode, label: renewalModeLabel(mode) }))}
            onChange={(next: RenewalMode | undefined) => set({ renewalMode: next ?? null })}
          />
        </Col>
        <Col xs={24} md={12}>
          <label htmlFor={`${idPrefix}-renewal-term`}>{t('Durée de chaque reconduction (mois)')}</label>
          <InputNumber
            id={`${idPrefix}-renewal-term`}
            style={{ width: '100%' }}
            min={1}
            max={1200}
            precision={0}
            readOnly={readOnly}
            disabled={readOnly}
            value={value.renewalTermMonths ?? null}
            placeholder={
              durationForRenewal ? t('{{n}} (durée initiale)', { n: durationForRenewal }) : t('Durée initiale')
            }
            onChange={next => set({ renewalTermMonths: typeof next === 'number' ? next : null })}
          />
        </Col>
        <Col xs={24} md={12}>
          <label htmlFor={`${idPrefix}-landlord-notice`}>{t('Préavis du bailleur (mois)')}</label>
          <InputNumber
            id={`${idPrefix}-landlord-notice`}
            style={{ width: '100%' }}
            min={0}
            max={60}
            precision={0}
            readOnly={readOnly}
            disabled={readOnly}
            value={value.landlordNoticeMonths ?? null}
            placeholder={noticePlaceholder(effectiveLandlordNoticeMonths)}
            onChange={next => set({ landlordNoticeMonths: typeof next === 'number' ? next : null })}
          />
        </Col>
        <Col xs={24} md={12}>
          <label htmlFor={`${idPrefix}-tenant-notice`}>{t('Préavis du locataire (mois)')}</label>
          <InputNumber
            id={`${idPrefix}-tenant-notice`}
            style={{ width: '100%' }}
            min={0}
            max={60}
            precision={0}
            readOnly={readOnly}
            disabled={readOnly}
            value={value.tenantNoticeMonths ?? null}
            placeholder={noticePlaceholder(effectiveTenantNoticeMonths)}
            onChange={next => set({ tenantNoticeMonths: typeof next === 'number' ? next : null })}
          />
        </Col>
        {professional && (
          <>
            <Col xs={24} md={12}>
              <Space>
                <Switch
                  id={`${idPrefix}-termination-clause`}
                  disabled={readOnly}
                  checked={value.terminationClause ?? false}
                  onChange={checked => set({ terminationClause: checked })}
                />
                <label htmlFor={`${idPrefix}-termination-clause`}>{t('Clause résolutoire de plein droit')}</label>
              </Space>
            </Col>
            <Col xs={24} md={12}>
              <label htmlFor={`${idPrefix}-operation-start`}>{t("Début d'exploitation")}</label>
              <DatePicker
                id={`${idPrefix}-operation-start`}
                style={{ width: '100%' }}
                disabled={readOnly}
                format={formatsSaisieDate()}
                value={value.operationStartDate ? dayjs(value.operationStartDate) : null}
                onChange={date => set({ operationStartDate: date ? date.format('YYYY-MM-DD') : null })}
              />
            </Col>
          </>
        )}
      </Row>
      {allWarnings.map((warning, index) => (
        <Alert key={`${warning.code}-${index}`} type="warning" showIcon message={warningText(warning)} />
      ))}
    </Space>
  );
};

export default LeaseEndingTermsForm;
