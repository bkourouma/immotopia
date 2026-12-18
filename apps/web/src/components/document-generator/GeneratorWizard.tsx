import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Typography } from 'antd';
import { useNavigate } from 'react-router-dom';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { t } from '../../i18n/t';
import { generateDocument, prefill } from '../../services/document-generator-service';
import { handleApiError } from '../../utils/error-handler';
import { StepRail } from '../primitives/StepRail';
import type {
  DocumentFormat,
  DocumentTypeDef,
  EntityOption,
  EntitySelection,
  EntityStepDef,
  FormStepDef,
  FormValues,
  GenerateResult,
  PrefillSummaryItem,
  StepDef
} from '../../types/document-generator';
import { EntityStepField } from './EntityStepField';
import { FieldRenderer } from './FieldRenderer';
import { GenerationSuccess } from './GenerationSuccess';
import { RecapStep } from './RecapStep';
import {
  buildInitialValues,
  dependentStepKeys,
  entityFilterParams,
  attachServerErrors,
  entityStepError,
  entityStepsOf,
  isEntityStepReady,
  pruneHiddenValues,
  reconcilePrefill,
  validateAll,
  validateFields,
  visibleFields
} from './wizard-logic';

const { Text } = Typography;

export interface GeneratorWizardProps {
  tenantId: string;
  type: DocumentTypeDef;
}

const CONTENT_MAX_WIDTH = 760;

interface ApiErrorShape {
  response?: {
    status?: number;
    data?: { message?: string; errors?: Array<{ field?: string; message?: string }> };
  };
}

interface SubmitError {
  message: string;
  /** Erreur transitoire (réseau, serveur) : on propose de réessayer. */
  retryable: boolean;
}

interface FocusTarget {
  /** Clé d'un champ (`entity:<étape>` pour une étape d'entité) ; absent = titre de l'étape. */
  field?: string;
  nonce: number;
}

const FOCUSABLE =
  'input:not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Format proposé par défaut : PDF s'il est supporté, sinon le premier de la liste. */
function defaultFormat(type: DocumentTypeDef): DocumentFormat {
  if (type.formats.includes('pdf')) return 'pdf';
  return type.formats[0] ?? 'pdf';
}

function fieldKeysOf(step: StepDef): string[] {
  return step.kind === 'form' ? step.fields.map(field => field.key) : [];
}

/** Message de génération lisible, jamais de détail technique. */
function describeGenerateError(err: unknown): SubmitError {
  const status = (err as ApiErrorShape | null)?.response?.status;
  if (status === 403) return { message: t("Vous n'avez pas le droit de générer ce document."), retryable: false };
  if (status === 404) {
    return {
      message: t(
        "Une des données choisies est introuvable (supprimée ou d'une autre agence). Recommencez la sélection."
      ),
      retryable: false
    };
  }
  if (status === 400) return { message: handleApiError(err), retryable: false };
  return {
    message: t('La génération du document a échoué. Vérifiez votre connexion puis réessayez.'),
    retryable: true
  };
}

/**
 * Assistant pas-à-pas du Générateur de documents.
 *
 * Générique : tout vient de `type` (étapes, champs, formats). Aucune connaissance
 * d'un type de document précis ici.
 */
export const GeneratorWizard: React.FC<GeneratorWizardProps> = ({ tenantId, type }) => {
  const navigate = useNavigate();
  const { isMobile } = useBreakpoint();

  const steps = type.steps;
  const recapIndex = steps.length;
  const total = steps.length + 1;
  const catalogPath = `/tenant/${tenantId}/document-generator`;

  const [stepIndex, setStepIndex] = useState(0);
  const [furthest, setFurthest] = useState(0);
  const [selection, setSelection] = useState<EntitySelection>({});
  const [entityLabels, setEntityLabels] = useState<Record<string, string>>({});
  const [values, setValues] = useState<FormValues>(() => buildInitialValues(type));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [entityErrors, setEntityErrors] = useState<Record<string, string>>({});
  const [summary, setSummary] = useState<PrefillSummaryItem[]>([]);
  const [currency, setCurrency] = useState<string | undefined>(undefined);
  const [prefillFailed, setPrefillFailed] = useState(false);
  const [prefillLoading, setPrefillLoading] = useState(false);
  const [titleOverride, setTitleOverride] = useState<string | null>(null);
  const [formatChoice, setFormatChoice] = useState<DocumentFormat | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  const [result, setResult] = useState<GenerateResult | null>(null);
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);

  const selectionRef = useRef<EntitySelection>({});
  const labelsRef = useRef<Record<string, string>>({});
  const touchedRef = useRef<Set<string>>(new Set());
  const prefilledKeysRef = useRef<Set<string>>(new Set());
  const valuesRef = useRef<FormValues>(values);
  const defaults = useMemo(() => buildInitialValues(type), [type]);
  const prefillSeqRef = useRef(0);
  const prefillLoadingRef = useRef(false);
  const mountedRef = useRef(true);
  const submittingRef = useRef(false);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const fieldRefs = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      // Une réponse de pré-remplissage qui arrive après le démontage est ignorée.
      prefillSeqRef.current += 1;
    };
  }, []);

  // ------------------------------------------------------------ focus

  useEffect(() => {
    if (!focusTarget) return;
    if (focusTarget.field) {
      const container = fieldRefs.current[focusTarget.field];
      const control = container?.querySelector<HTMLElement>(FOCUSABLE);
      if (control) {
        control.focus();
        return;
      }
    }
    headingRef.current?.focus();
  }, [focusTarget]);

  const goToStep = useCallback((index: number, field?: string) => {
    setStepIndex(index);
    setFurthest(previous => Math.max(previous, index));
    setFocusTarget(previous => ({ field, nonce: (previous?.nonce ?? 0) + 1 }));
  }, []);

  const setFieldRef = (key: string) => (element: HTMLElement | null) => {
    fieldRefs.current[key] = element;
  };

  // ------------------------------------------------------------ pré-remplissage

  const updateValues = useCallback((change: (current: FormValues) => FormValues) => {
    valuesRef.current = change(valuesRef.current);
    setValues(valuesRef.current);
  }, []);

  const setPrefillLoadingFlag = useCallback((loading: boolean) => {
    prefillLoadingRef.current = loading;
    setPrefillLoading(loading);
  }, []);

  /** Applique la réponse (ou son absence) : les valeurs de l'ancienne entité reviennent à leur défaut. */
  const applyPrefill = useCallback(
    (prefilled: FormValues) => {
      const outcome = reconcilePrefill(
        valuesRef.current,
        prefilled,
        touchedRef.current,
        prefilledKeysRef.current,
        defaults
      );
      prefilledKeysRef.current = outcome.prefilledKeys;
      updateValues(() => outcome.values);
    },
    [defaults, updateValues]
  );

  const runPrefill = useCallback(
    async (nextSelection: EntitySelection) => {
      const seq = ++prefillSeqRef.current;
      if (Object.keys(nextSelection).length === 0) {
        applyPrefill({});
        setSummary([]);
        setCurrency(undefined);
        setPrefillFailed(false);
        setPrefillLoadingFlag(false);
        return;
      }
      setPrefillLoadingFlag(true);
      try {
        const outcome = await prefill(tenantId, type.key, nextSelection);
        // Réponse obsolète : la sélection a changé depuis l'appel.
        if (!mountedRef.current || seq !== prefillSeqRef.current) return;
        applyPrefill(outcome.values);
        setSummary(outcome.summary);
        setCurrency(outcome.currency);
        setPrefillFailed(false);
      } catch {
        if (!mountedRef.current || seq !== prefillSeqRef.current) return;
        applyPrefill({});
        setSummary([]);
        setCurrency(undefined);
        setPrefillFailed(true);
      } finally {
        if (mountedRef.current && seq === prefillSeqRef.current) setPrefillLoadingFlag(false);
      }
    },
    [tenantId, type.key, applyPrefill, setPrefillLoadingFlag]
  );

  const handleEntityChange = (step: EntityStepDef, id: string | undefined, option?: EntityOption) => {
    const previousId = selectionRef.current[step.key];
    const nextSelection: EntitySelection = { ...selectionRef.current };
    const nextLabels: Record<string, string> = { ...labelsRef.current };
    if (id) {
      nextSelection[step.key] = id;
      nextLabels[step.key] = option?.label ?? id;
    } else {
      delete nextSelection[step.key];
      delete nextLabels[step.key];
    }
    const dependents = id === previousId ? [] : dependentStepKeys(type, step.key);
    for (const key of dependents) {
      delete nextSelection[key];
      delete nextLabels[key];
    }
    selectionRef.current = nextSelection;
    labelsRef.current = nextLabels;
    setSelection(nextSelection);
    setEntityLabels(nextLabels);
    setEntityErrors(previous => {
      const rest = { ...previous };
      delete rest[step.key];
      return rest;
    });
    setSubmitError(null);
    if (id !== previousId) void runPrefill(nextSelection);
  };

  // ------------------------------------------------------------ saisie

  const handleFieldChange = (key: string, value: FormValues[string]) => {
    touchedRef.current.add(key);
    prefilledKeysRef.current.delete(key);
    updateValues(previous => ({ ...previous, [key]: value }));
    setErrors(previous => {
      if (!(key in previous)) return previous;
      const rest = { ...previous };
      delete rest[key];
      return rest;
    });
  };

  // ------------------------------------------------------------ validation

  const invalidIndexes = useMemo(() => {
    const invalid: number[] = [];
    steps.forEach((step, index) => {
      if (step.kind === 'entity') {
        if (entityErrors[step.key]) invalid.push(index);
      } else if (visibleFields(step.fields, values).some(field => errors[field.key])) {
        invalid.push(index);
      }
    });
    return invalid;
  }, [steps, entityErrors, errors, values]);

  const validateStep = (index: number): boolean => {
    const step = steps[index];
    if (!step) return true;
    if (step.kind === 'entity') {
      const message = entityStepError(step, steps, selectionRef.current);
      setEntityErrors(previous => {
        const rest = { ...previous };
        if (message) rest[step.key] = message;
        else delete rest[step.key];
        return rest;
      });
      if (message) setFocusTarget(previous => ({ field: `entity:${step.key}`, nonce: (previous?.nonce ?? 0) + 1 }));
      return !message;
    }
    const found = validateFields(step.fields, values);
    setErrors(previous => {
      const rest = { ...previous };
      for (const key of fieldKeysOf(step)) delete rest[key];
      return { ...rest, ...found };
    });
    const first = visibleFields(step.fields, values).find(field => found[field.key]);
    if (first) setFocusTarget(previous => ({ field: first.key, nonce: (previous?.nonce ?? 0) + 1 }));
    return !first;
  };

  // ------------------------------------------------------------ navigation

  const next = () => {
    setSubmitError(null);
    if (!validateStep(stepIndex)) return;
    goToStep(Math.min(stepIndex + 1, recapIndex));
  };

  const previous = () => {
    setSubmitError(null);
    goToStep(Math.max(stepIndex - 1, 0));
  };

  const jumpTo = (index: number) => {
    if (submitting) return;
    setSubmitError(null);
    goToStep(index);
  };

  // ------------------------------------------------------------ génération

  const defaultTitle = useMemo(() => {
    const firstLabel = entityStepsOf(type)
      .map(step => entityLabels[step.key])
      .find(Boolean);
    return firstLabel ? `${type.label} — ${firstLabel}` : type.label;
  }, [type, entityLabels]);
  const title = titleOverride ?? defaultTitle;
  const format = formatChoice ?? defaultFormat(type);

  /** Erreur 400 avec des erreurs par champ : on les rattache et on ramène à l'étape concernée. */
  const handleGenerateFailure = (err: unknown) => {
    setSubmitError(describeGenerateError(err));
    const response = (err as ApiErrorShape | null)?.response;
    if (response?.status !== 400) return;
    const attached = attachServerErrors(steps, response.data?.errors);
    if (!attached) return;
    setErrors(previousErrors => ({ ...previousErrors, ...attached.byField }));
    goToStep(attached.stepIndex, attached.firstKey);
  };

  const generate = async () => {
    // Pas de génération pendant un pré-remplissage : les valeurs vont encore changer.
    if (submittingRef.current || prefillLoadingRef.current) return;
    const sel = selectionRef.current;
    const validation = validateAll(steps, sel, valuesRef.current);
    setEntityErrors(validation.entityErrors);
    setErrors(validation.errors);
    if (validation.firstInvalid >= 0) {
      setSubmitError(null);
      goToStep(validation.firstInvalid, validation.firstField);
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const generated = await generateDocument(tenantId, {
        typeKey: type.key,
        entities: sel,
        values: pruneHiddenValues(type, valuesRef.current),
        format,
        title: title.trim() || type.label
      });
      if (mountedRef.current) setResult(generated);
    } catch (err) {
      if (mountedRef.current) handleGenerateFailure(err);
    } finally {
      submittingRef.current = false;
      if (mountedRef.current) setSubmitting(false);
    }
  };

  // ------------------------------------------------------------ rendu

  if (result) return <GenerationSuccess tenantId={tenantId} result={result} />;

  const railItems = [...steps.map(step => ({ title: step.label })), { title: t('Récapitulatif') }];
  const currentStep: StepDef | undefined = steps[stepIndex];
  const currentLabel = currentStep ? currentStep.label : t('Récapitulatif');
  const isRecap = stepIndex === recapIndex;

  const renderEntityStep = (step: EntityStepDef) => {
    const ready = isEntityStepReady(step, selection);
    const parent = steps.find(candidate => candidate.key === step.dependsOn);
    const inputId = `docgen-entity-${step.key}`;
    const error = entityErrors[step.key];
    return (
      <div
        ref={setFieldRef(`entity:${step.key}`)}
        style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}
      >
        <label htmlFor={inputId} className="sr-only">
          {step.label}
        </label>
        <EntityStepField
          tenantId={tenantId}
          step={step}
          filterParams={entityFilterParams(step, type, selection)}
          value={selection[step.key]}
          onChange={(id, option) => handleEntityChange(step, id, option)}
          disabled={!ready || submitting}
          id={inputId}
          status={error ? 'error' : undefined}
        />
        {!ready && (
          <Text type="secondary">
            {t("Choisissez d'abord : {{label}}", { label: parent?.label ?? step.dependsOn })}
          </Text>
        )}
        {!step.required && ready && <Text type="secondary">{t('Cette étape est facultative.')}</Text>}
        {error && <Text type="danger">{error}</Text>}
      </div>
    );
  };

  const renderFormStep = (step: FormStepDef) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
      {visibleFields(step.fields, values).map(field => (
        <div key={field.key} ref={setFieldRef(field.key)}>
          <FieldRenderer
            field={field}
            value={values[field.key]}
            onChange={value => handleFieldChange(field.key, value)}
            error={errors[field.key]}
            disabled={submitting}
            loading={prefillLoading}
            currency={currency}
          />
        </div>
      ))}
    </div>
  );

  const body = isRecap ? (
    <RecapStep
      type={type}
      selection={selection}
      entityLabels={entityLabels}
      values={values}
      summary={summary}
      currency={currency}
      title={title}
      onTitleChange={setTitleOverride}
      format={format}
      onFormatChange={setFormatChoice}
      onEdit={jumpTo}
      disabled={submitting}
    />
  ) : currentStep?.kind === 'entity' ? (
    renderEntityStep(currentStep)
  ) : currentStep ? (
    renderFormStep(currentStep)
  ) : null;

  const buttonStyle: React.CSSProperties | undefined = isMobile ? { width: '100%' } : undefined;

  return (
    <div
      style={{
        maxWidth: CONTENT_MAX_WIDTH,
        marginInline: 'auto',
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--space-6)'
      }}
    >
      <StepRail items={railItems} current={stepIndex} furthest={furthest} onChange={jumpTo} invalid={invalidIndexes} />

      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {t('Étape {{current}} sur {{total}} : {{label}}', { current: stepIndex + 1, total, label: currentLabel })}
      </div>

      <form
        noValidate
        onSubmit={event => {
          event.preventDefault();
          // Sur le récapitulatif, Entrée ne génère jamais : seul le bouton le fait.
          if (!isRecap) next();
        }}
        style={{
          background: 'var(--surface-card)',
          border: '1px solid var(--border-default)',
          borderRadius: 'var(--radius-lg, 12px)',
          padding: isMobile ? 'var(--space-4)' : 'var(--space-6)',
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--space-5, 20px)'
        }}
      >
        <header>
          {!isMobile && (
            <Text type="secondary" style={{ fontSize: 'var(--font-size-caption)' }}>
              {t('Étape {{current}} sur {{total}}', { current: stepIndex + 1, total })}
            </Text>
          )}
          <h2
            ref={headingRef}
            tabIndex={-1}
            style={{ margin: 0, fontSize: 'var(--font-size-h3, 20px)', fontWeight: 600, outline: 'none' }}
          >
            {currentLabel}
          </h2>
        </header>

        {prefillFailed && !isRecap && (
          <Alert
            type="warning"
            showIcon
            role="status"
            title={t('Le pré-remplissage a échoué, vous pouvez saisir les valeurs à la main.')}
          />
        )}

        {body}

        {submitError && (
          <Alert
            type="error"
            showIcon
            role="alert"
            title={submitError.message}
            action={
              submitError.retryable ? (
                <Button size="small" disabled={prefillLoading} onClick={() => void generate()}>
                  {t('Réessayer')}
                </Button>
              ) : undefined
            }
          />
        )}

        <div
          style={{
            display: 'flex',
            flexDirection: isMobile ? 'column-reverse' : 'row',
            justifyContent: 'space-between',
            gap: 'var(--space-3)'
          }}
        >
          <Button onClick={() => navigate(catalogPath)} disabled={submitting} style={buttonStyle}>
            {t('Annuler')}
          </Button>
          <div
            style={{
              display: 'flex',
              flexDirection: isMobile ? 'column-reverse' : 'row',
              gap: 'var(--space-3)'
            }}
          >
            {stepIndex > 0 && (
              <Button onClick={previous} disabled={submitting} style={buttonStyle}>
                {t('Précédent')}
              </Button>
            )}
            {isRecap ? (
              <Button
                type="primary"
                loading={submitting}
                disabled={prefillLoading}
                onClick={() => void generate()}
                style={buttonStyle}
              >
                {t('Générer le document')}
              </Button>
            ) : (
              <Button type="primary" htmlType="submit" style={buttonStyle}>
                {t('Suivant')}
              </Button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
};

export default GeneratorWizard;
