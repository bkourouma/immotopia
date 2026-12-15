import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Tag, Typography } from 'antd';
import { Link } from 'react-router-dom';
import { MoneyValue, PageHeader, StateBlock } from '../../components/primitives';
import { FollowupSheetButton } from '../../components/portals/lease-endings/owner/FollowupSheetButton';
import { consentStateLabel, formatDay, phaseLabel } from '../../components/portals/lease-endings/owner/labels';
import { listOwnerLegalCases, type OwnerLegalCase } from '../../services/portal-lease-ending-service';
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

export default function LegalCases() {
  const [items, setItems] = useState<OwnerLegalCase[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    setItems(null);
    try {
      setItems(await listOwnerLegalCases());
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const pending = (items ?? []).filter(c => c.ownerConsentStatus === 'PENDING');

  let body: React.ReactNode;
  if (failed) {
    body = (
      <StateBlock
        variant="error"
        description={t('Impossible de charger les procédures. Vous pouvez réessayer.')}
        onRetry={() => void load()}
      />
    );
  } else if (items === null) {
    body = <StateBlock variant="loading" />;
  } else if (items.length === 0) {
    body = <StateBlock variant="empty" title={t('Aucune procédure en cours sur vos biens.')} description="" />;
  } else {
    body = (
      <>
        {pending.length > 0 && (
          <Alert
            type="warning"
            showIcon
            role="alert"
            style={{ marginBottom: 'var(--space-4)' }}
            message={
              pending.length === 1
                ? t('Votre accord est attendu pour une procédure.')
                : t('Votre accord est attendu pour {{n}} procédures.', { n: pending.length })
            }
            description={
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {pending.map(c => (
                  <Link key={c.id} to={c.id}>
                    {t('Donner ma réponse pour la procédure {{ref}}', { ref: c.reference })}
                  </Link>
                ))}
              </div>
            }
          />
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          {items.map(c => (
            <Card
              key={c.id}
              data-testid={`legal-case-${c.id}`}
              title={
                <span style={{ overflowWrap: 'anywhere', whiteSpace: 'normal' }}>
                  <Link to={c.id}>{c.reference}</Link> · {c.propertyTitle}
                </span>
              }
              extra={<Tag>{phaseLabel(c.phase)}</Tag>}
            >
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                  gap: 'var(--space-3)'
                }}
              >
                <Field label={t('Bail')}>{c.leaseNumber}</Field>
                <Field label={t('Étape en cours')}>{c.currentStepLabel ?? '—'}</Field>
                <Field label={t('Prochaine date')}>{formatDay(c.nextDeadline)}</Field>
                <Field label={t('Frais récupérables en cours')}>
                  <MoneyValue value={c.costsTotal} currency={c.currency} />
                </Field>
                <Field label={t('Créance')}>
                  <MoneyValue value={c.currentClaim} currency={c.currency} />
                </Field>
                <Field label={t('Accord du propriétaire')}>
                  <Tag color={c.ownerConsentStatus === 'PENDING' ? 'gold' : 'default'}>
                    {consentStateLabel(c.ownerConsentStatus)}
                  </Tag>
                </Field>
              </div>
              <div
                style={{
                  marginTop: 'var(--space-4)',
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 'var(--space-2)'
                }}
              >
                <Link to={c.id}>
                  <Button>{t('Voir le détail')}</Button>
                </Link>
                {c.followupSheet && (
                  <FollowupSheetButton documentId={c.followupSheet.documentId} reference={c.reference} />
                )}
              </div>
            </Card>
          ))}
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader title={t('Procédures en cours')} />
      {body}
    </>
  );
}
