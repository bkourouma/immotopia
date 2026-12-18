import React from 'react';
import { Checkbox, DatePicker, Input, InputNumber, Select, Typography } from 'antd';
import dayjs from 'dayjs';
import type { Dayjs } from 'dayjs';
import { formatsSaisieDate } from '../rental/lease-date-formats';
import { montantSaisiProps } from '../../utils/montant-saisi';
import { devisePourAffichage } from '../primitives/MoneyValue';
import { t } from '../../i18n/t';
import type { FieldDef, FieldValue } from '../../types/document-generator';

interface FieldRendererProps {
  field: FieldDef;
  value: FieldValue;
  onChange: (value: FieldValue) => void;
  error?: string;
  disabled?: boolean;
  /** true pendant le pré-remplissage : le champ affiche un indicateur discret */
  loading?: boolean;
  /** Devise du bail choisi pour un champ montant ; absente : devise par défaut (FCFA). */
  currency?: string;
}

const FULL_WIDTH = { width: '100%' } as const;

export const fieldControlId = (key: string) => `docgen-field-${key}`;

function asText(value: FieldValue): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

function asNumber(value: FieldValue): number | null {
  if (value === '' || value === null || value === undefined || typeof value === 'boolean') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function asList(value: FieldValue): string[] {
  return Array.isArray(value) ? value : [];
}

function asDate(value: FieldValue): Dayjs | null {
  if (typeof value !== 'string' || value === '') return null;
  const parsed = dayjs(value);
  return parsed.isValid() ? parsed : null;
}

interface ControlProps {
  field: FieldDef;
  value: FieldValue;
  onChange: (value: FieldValue) => void;
  disabled?: boolean;
  loading?: boolean;
  controlId: string;
  describedBy?: string;
  invalid: boolean;
  currency?: string;
}

/** Attributs d'accessibilité communs à tous les contrôles. */
function a11y({ controlId, describedBy, invalid, field }: ControlProps) {
  return {
    id: controlId,
    'aria-describedby': describedBy,
    'aria-invalid': invalid || undefined,
    'aria-required': field.required || undefined
  };
}

function TextControl(props: ControlProps) {
  const { field, value, onChange, disabled, invalid } = props;
  const status = invalid ? 'error' : undefined;
  const common = { ...a11y(props), disabled, status, placeholder: field.placeholder, autoComplete: 'off' } as const;
  if (field.type === 'textarea') {
    return (
      <Input.TextArea
        {...common}
        value={asText(value)}
        autoSize={{ minRows: 3, maxRows: 10 }}
        onChange={event => onChange(event.target.value)}
      />
    );
  }
  const html = field.type === 'email' ? { type: 'email', inputMode: 'email' as const } : null;
  const tel = field.type === 'phone' ? { type: 'tel', inputMode: 'tel' as const } : null;
  return (
    <Input
      {...common}
      {...(html ?? tel ?? {})}
      value={asText(value)}
      onChange={event => onChange(event.target.value)}
    />
  );
}

function NumberControl(props: ControlProps) {
  const { field, value, onChange, disabled, invalid } = props;
  const isMoney = field.type === 'money';
  return (
    <InputNumber
      {...a11y(props)}
      style={FULL_WIDTH}
      disabled={disabled}
      status={invalid ? 'error' : undefined}
      placeholder={field.placeholder}
      value={asNumber(value)}
      min={isMoney ? 0 : undefined}
      controls={!isMoney}
      autoComplete="off"
      {...(isMoney ? { ...montantSaisiProps, suffix: devisePourAffichage(props.currency) || 'FCFA' } : {})}
      onChange={next => onChange(next === null ? undefined : next)}
    />
  );
}

function DateControl(props: ControlProps) {
  const { field, value, onChange, disabled, invalid } = props;
  return (
    <DatePicker
      id={props.controlId}
      aria-describedby={props.describedBy}
      aria-invalid={invalid || undefined}
      aria-required={field.required || undefined}
      style={FULL_WIDTH}
      disabled={disabled}
      status={invalid ? 'error' : undefined}
      placeholder={field.placeholder}
      format={formatsSaisieDate()}
      value={asDate(value)}
      // La valeur stockée est toujours une chaîne ISO, quel que soit l'affichage.
      onChange={date => onChange(date ? date.format('YYYY-MM-DD') : undefined)}
    />
  );
}

/**
 * Liste de choix. Avec `allowOther`, la saisie libre passe par `mode="tags"`
 * (une seule valeur pour `select`, plusieurs pour `multiselect`) : c'est le
 * mécanisme le plus sobre d'antd, sans option « Autre » ajoutée à la main. Le
 * texte tapé puis validé par Entrée devient la valeur ; la valeur libre est
 * conservée telle quelle.
 */
function ChoiceControl(props: ControlProps) {
  const { field, value, onChange, disabled, invalid } = props;
  const multiple = field.type === 'multiselect';
  const shared = {
    ...a11y(props),
    style: FULL_WIDTH,
    disabled,
    status: invalid ? ('error' as const) : undefined,
    placeholder: field.placeholder,
    options: field.options,
    optionFilterProp: 'label',
    allowClear: !field.required
  };

  if (multiple) {
    return (
      <Select<string[]>
        {...shared}
        mode={field.allowOther ? 'tags' : 'multiple'}
        tokenSeparators={[]}
        value={asList(value)}
        onChange={next => onChange(next)}
      />
    );
  }
  if (field.allowOther) {
    return (
      <Select<string[]>
        {...shared}
        mode="tags"
        tokenSeparators={[]}
        value={typeof value === 'string' && value ? [value] : []}
        // Une seule valeur : la dernière saisie remplace la précédente.
        onChange={next => onChange(next.length > 0 ? next[next.length - 1] : undefined)}
      />
    );
  }
  return (
    <Select<string>
      {...shared}
      showSearch
      value={typeof value === 'string' && value ? value : undefined}
      onChange={next => onChange(next ?? undefined)}
    />
  );
}

function renderControl(props: ControlProps): React.ReactNode {
  switch (props.field.type) {
    case 'number':
    case 'money':
      return <NumberControl {...props} />;
    case 'date':
      return <DateControl {...props} />;
    case 'select':
    case 'multiselect':
      return <ChoiceControl {...props} />;
    default:
      return <TextControl {...props} />;
  }
}

/**
 * Champ complet de l'assistant : libellé, contrôle, aide et erreur, sans
 * dépendre de `Form` d'antd (l'assistant porte son propre état). L'aide et
 * l'erreur sont reliées au contrôle par `aria-describedby`.
 */
export function FieldRenderer({ field, value, onChange, error, disabled, loading, currency }: FieldRendererProps) {
  const controlId = fieldControlId(field.key);
  const helpId = field.helpText ? `${controlId}-help` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const describedBy = [helpId, errorId].filter(Boolean).join(' ') || undefined;
  const props: ControlProps = {
    field,
    value,
    onChange,
    disabled,
    controlId,
    describedBy,
    invalid: Boolean(error),
    currency
  };

  const requiredMark = field.required ? (
    <>
      <span aria-hidden="true" style={{ color: 'var(--ant-color-error, #ff4d4f)' }}>
        {' *'}
      </span>
      <span style={VISUALLY_HIDDEN}>{` (${t('obligatoire')})`}</span>
    </>
  ) : null;

  return (
    <div style={{ marginBottom: 16 }} aria-busy={loading || undefined}>
      {field.type === 'checkbox' ? (
        <Checkbox
          {...a11y(props)}
          checked={value === true}
          disabled={disabled}
          onChange={event => onChange(event.target.checked)}
        >
          {field.label}
          {requiredMark}
        </Checkbox>
      ) : (
        <>
          <label htmlFor={controlId} style={{ display: 'block', marginBottom: 4, fontWeight: 500 }}>
            {field.label}
            {requiredMark}
          </label>
          {renderControl(props)}
        </>
      )}
      {loading && (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {t('Pré-remplissage en cours…')}
        </Typography.Text>
      )}
      {field.helpText && (
        <div id={helpId}>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {field.helpText}
          </Typography.Text>
        </div>
      )}
      {error && (
        <div id={errorId} role="alert">
          <Typography.Text type="danger" style={{ fontSize: 12 }}>
            {error}
          </Typography.Text>
        </div>
      )}
    </div>
  );
}

const VISUALLY_HIDDEN: React.CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap'
};
