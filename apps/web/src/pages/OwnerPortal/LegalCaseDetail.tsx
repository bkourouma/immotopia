import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Tag, Typography } from 'antd';
import { useParams } from 'react-router-dom';
import { MoneyValue, PageHeader, StateBlock } from '../../components/primitives';
import { ConsentModal } from '../../components/portals/lease-endings/owner/ConsentModal';
import { FollowupSheetButton } from '../../components/portals/lease-endings/owner/FollowupSheetButton';
import {
  consentStateLabel,
  formatDay,
  hearingResultLabel,
  phaseLabel,
  stepStatusLabel
} from '../../components/portals/lease-endings/owner/labels';
import {
  getOwnerLegalCase,
  type OwnerLegalCase,
  type OwnerLegalCaseDetail
} from '../../services/portal-lease-ending-service';
import { t } from '../../i18n/t';

const { Text } = Typography;

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
      <Text type="secondary" style={{ fontSize: 'var(--font-size-small)' }}>
        {label}
      </Text>
      <span style={{ overflowWrap: 'anywhere' }}>{children}</span>
    </div>
  );
}

const GRID: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
  gap: 'var(--space-3)'
};

const ROW: React.CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  justifyContent: 'space-between',
  gap: 'var(--space-2)',
  padding: 'var(--space-2) 0',
  borderBlockEnd: '1px solid var(--border-subtle)'
};

export default function LegalCaseDetail() {
  const { caseId } = useParams<{ caseId: string }>();
  const [detail, setDetail] = useState<OwnerLegalCaseDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [decision, setDecision] = useState<'GRANTED' | 'REFUSED' | null>(null);

  const load = useCallback(async () => {
    if (!caseId) {
      setFailed(true);
      return;
    }
    setFailed(false);
    setDetail(null);
    try {
      setDetail(await getOwnerLegalCase(caseId));
    } catch {
      setFailed(true);
    }
  }, [caseId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleDone = (updated: OwnerLegalCase) => {
    // La réponse ne porte ni étapes ni audiences : on garde celles déjà chargées.
    setDetail(current =>
      current ? { ...current, ...updated, steps: current.steps, hearings: current.hearings } : current
    );
    setDecision(null);
  };

  if (failed) {
    return (
      <>
        <PageHeader title={t('Détail de la procédure')} />
        <StateBlock
          variant="error"
          description={t('Impossible de charger cette procédure. Vous pouvez réessayer.')}
          onRetry={() => void load()}
        />
      </>
    );
  }
  if (!detail) {
    return (
      <>
        <PageHeader title={t('Détail de la procédure')} />
        <StateBlock variant="loading" />
      </>
    );
  }

  const status = detail.ownerConsentStatus;
  // Dossier clos : plus d'accord à donner ni à refuser, la carte (et ses boutons) disparaît tant
  // qu'aucune décision n'a été prise ; une décision déjà prise reste affichée.
  const showConsentCard = status !== 'NOT_REQUIRED' && !(detail.closed && status === 'PENDING');

  return (
    <>
      <PageHeader
        title={detail.reference}
        subtitle={`${detail.propertyTitle} · ${t('Bail')} ${detail.leaseNumber} · ${phaseLabel(detail.phase)}`}
        extra={
          detail.followupSheet ? (
            <FollowupSheetButton documentId={detail.followupSheet.documentId} reference={detail.reference} />
          ) : undefined
        }
      />

      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        {showConsentCard && (
          <Card title={t('Accord du propriétaire')} data-testid="consent-card">
            {status === 'PENDING' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
                <Text>{t('Votre accord permet à l’agence de poursuivre la procédure devant le tribunal.')}</Text>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
                  <Button type="primary" onClick={() => setDecision('GRANTED')}>
                    {t('Donner mon accord')}
                  </Button>
                  <Button danger onClick={() => setDecision('REFUSED')}>
                    {t('Refuser')}
                  </Button>
                </div>
              </div>
            ) : (
              <Alert type={status === 'GRANTED' ? 'success' : 'info'} showIcon message={consentStateLabel(status)} />
            )}
          </Card>
        )}

        <Card title={t('Situation')}>
          <div style={GRID}>
            <Field label={t('Phase')}>
              <Tag>{phaseLabel(detail.phase)}</Tag>
            </Field>
            <Field label={t('Étape en cours')}>{detail.currentStepLabel ?? '—'}</Field>
            <Field label={t('Prochaine date')}>{formatDay(detail.nextDeadline)}</Field>
            <Field label={t('Frais récupérables en cours')}>
              <MoneyValue value={detail.costsTotal} currency={detail.currency} />
            </Field>
            <Field label={t('Créance')}>
              <MoneyValue value={detail.currentClaim} currency={detail.currency} />
            </Field>
          </div>
        </Card>

        <Card title={t('Déroulé de la procédure')}>
          {detail.steps.length === 0 ? (
            <Text type="secondary">{t('Aucune étape pour le moment.')}</Text>
          ) : (
            <ol style={{ listStyle: 'none', margin: 0, padding: 0 }} data-testid="steps">
              {detail.steps.map((step, index) => (
                <li key={`${index}-${step.label}`} style={ROW}>
                  <span>
                    <Text strong>{step.label}</Text>
                    <br />
                    <Text type="secondary">
                      {step.dueDate && t('Échéance : {{date}}', { date: formatDay(step.dueDate) })}
                      {step.dueDate && step.doneAt && ' · '}
                      {step.doneAt && t('Réalisée le {{date}}', { date: formatDay(step.doneAt) })}
                    </Text>
                  </span>
                  <Tag color={step.status === 'DONE' ? 'green' : step.status === 'IN_PROGRESS' ? 'blue' : 'default'}>
                    {stepStatusLabel(step.status)}
                  </Tag>
                </li>
              ))}
            </ol>
          )}
        </Card>

        <Card title={t('Audiences')}>
          {detail.hearings.length === 0 ? (
            <Text type="secondary">{t('Aucune audience programmée.')}</Text>
          ) : (
            <ul style={{ listStyle: 'none', margin: 0, padding: 0 }} data-testid="hearings">
              {detail.hearings.map((h, index) => (
                <li key={`${index}-${h.scheduledAt}`} style={ROW}>
                  <Text>{formatDay(h.scheduledAt, 'dateTime')}</Text>
                  <Tag>{hearingResultLabel(h.result)}</Tag>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {decision && caseId && (
        <ConsentModal caseId={caseId} decision={decision} onClose={() => setDecision(null)} onDone={handleDone} />
      )}
    </>
  );
}
