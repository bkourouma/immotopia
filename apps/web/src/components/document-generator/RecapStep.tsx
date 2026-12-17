import React from 'react';
import { Button, Input, Radio, Typography } from 'antd';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { t } from '../../i18n/t';
import type {
  DocumentFormat,
  DocumentTypeDef,
  EntitySelection,
  FormValues,
  PrefillSummaryItem
} from '../../types/document-generator';
import { entityStepsOf, formatFieldValue, formStepsOf, visibleFields } from './wizard-logic';

const { Text } = Typography;

export const TITLE_MAX_LENGTH = 200;

export interface RecapStepProps {
  type: DocumentTypeDef;
  selection: EntitySelection;
  /** Libellé affiché de chaque entité choisie, par clé d'étape. */
  entityLabels: Record<string, string>;
  values: FormValues;
  /** Résumé renvoyé par le pré-remplissage (facultatif). */
  summary: PrefillSummaryItem[];
  /** Devise du bail choisi (renvoyée par le pré-remplissage) ; absente : devise par défaut de l'affichage. */
  currency?: string;
  title: string;
  onTitleChange: (title: string) => void;
  format: DocumentFormat;
  onFormatChange: (format: DocumentFormat) => void;
  /** Revient à l'étape d'index `stepIndex` (dans `type.steps`). */
  onEdit: (stepIndex: number) => void;
  disabled?: boolean;
}

export function formatLabel(format: DocumentFormat): string {
  return format === 'docx' ? t('Word (.docx)') : t('PDF');
}

interface SectionProps {
  title: string;
  onEdit?: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}

const Section: React.FC<SectionProps> = ({ title, onEdit, disabled, children }) => (
  <section
    aria-label={title}
    style={{
      border: '1px solid var(--border-default)',
      borderRadius: 'var(--radius-md)',
      padding: 'var(--space-4)'
    }}
  >
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 'var(--space-3)',
        marginBottom: 'var(--space-3)'
      }}
    >
      <h3 style={{ margin: 0, fontSize: 'var(--font-size-body)', fontWeight: 600 }}>{title}</h3>
      {onEdit && (
        <Button
          type="link"
          size="small"
          disabled={disabled}
          onClick={onEdit}
          aria-label={t('Modifier : {{section}}', { section: title })}
        >
          {t('Modifier')}
        </Button>
      )}
    </div>
    {children}
  </section>
);

interface RowsProps {
  rows: Array<{ key: string; label: string; value: string; muted?: boolean }>;
}

const Rows: React.FC<RowsProps> = ({ rows }) => {
  const { isMobile } = useBreakpoint();
  return (
    <dl
      style={{
        margin: 0,
        display: 'grid',
        gridTemplateColumns: isMobile ? '1fr' : 'minmax(140px, 35%) 1fr',
        columnGap: 'var(--space-4)',
        rowGap: isMobile ? 'var(--space-1)' : 'var(--space-2)'
      }}
    >
      {rows.map(row => (
        <React.Fragment key={row.key}>
          <dt style={{ color: 'var(--text-secondary)', marginTop: isMobile ? 'var(--space-2)' : 0 }}>{row.label}</dt>
          <dd
            style={{
              margin: 0,
              overflowWrap: 'anywhere',
              whiteSpace: 'pre-wrap',
              color: row.muted ? 'var(--text-tertiary)' : undefined
            }}
          >
            {row.value}
          </dd>
        </React.Fragment>
      ))}
    </dl>
  );
};

/** Dernière étape : tout ce qui sera écrit dans le document, à relire avant de générer. */
export const RecapStep: React.FC<RecapStepProps> = ({
  type,
  selection,
  entityLabels,
  values,
  summary,
  currency,
  title,
  onTitleChange,
  format,
  onFormatChange,
  onEdit,
  disabled
}) => {
  const entitySteps = entityStepsOf(type);
  const formSteps = formStepsOf(type);
  const indexOfStep = (key: string) => type.steps.findIndex(step => step.key === key);

  const entityRows = entitySteps.map(step => {
    const id = selection[step.key];
    return {
      key: step.key,
      label: step.label,
      value: id ? (entityLabels[step.key] ?? id) : t('Non renseigné'),
      muted: !id
    };
  });

  const valueGroups = formSteps
    .map(step => ({
      step,
      rows: visibleFields(step.fields, values).map(field => ({
        key: field.key,
        label: field.label,
        value: formatFieldValue(field, values[field.key], currency)
      }))
    }))
    .filter(group => group.rows.length > 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
      {entityRows.length > 0 && (
        <Section title={t('Entités')} disabled={disabled} onEdit={() => onEdit(indexOfStep(entitySteps[0].key))}>
          <Rows rows={entityRows} />
        </Section>
      )}

      {summary.length > 0 && (
        <Section title={t('Informations liées')}>
          <Rows
            rows={summary.map((item, index) => ({
              key: `${item.label}-${index}`,
              label: item.label,
              value: item.value
            }))}
          />
        </Section>
      )}

      {valueGroups.map(group => (
        <Section
          key={group.step.key}
          title={group.step.label}
          disabled={disabled}
          onEdit={() => onEdit(indexOfStep(group.step.key))}
        >
          <Rows rows={group.rows} />
        </Section>
      ))}

      <Section title={t('Document à générer')}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <div>
            <label htmlFor="docgen-title" style={{ display: 'block', marginBottom: 'var(--space-1)', fontWeight: 500 }}>
              {t('Titre du document')}
            </label>
            <Input
              id="docgen-title"
              value={title}
              maxLength={TITLE_MAX_LENGTH}
              showCount
              disabled={disabled}
              onChange={event => onTitleChange(event.target.value)}
            />
          </div>

          {type.formats.length > 1 ? (
            <div>
              <div id="docgen-format-label" style={{ marginBottom: 'var(--space-1)', fontWeight: 500 }}>
                {t('Format')}
              </div>
              <Radio.Group
                aria-labelledby="docgen-format-label"
                optionType="button"
                buttonStyle="solid"
                value={format}
                disabled={disabled}
                onChange={event => onFormatChange(event.target.value as DocumentFormat)}
                options={type.formats.map(item => ({ value: item, label: formatLabel(item) }))}
              />
            </div>
          ) : (
            <Text type="secondary">
              {t('Ce document sera généré au format {{format}}.', { format: formatLabel(type.formats[0] ?? format) })}
            </Text>
          )}
        </div>
      </Section>
    </div>
  );
};

export default RecapStep;
