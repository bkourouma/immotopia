import React, { useCallback, useEffect, useState } from 'react';
import { App, Button, Card, Tag, Typography } from 'antd';
import { PageHeader, StateBlock } from '../../components/primitives';
import { InstructionModal } from '../../components/portals/lease-endings/owner/InstructionModal';
import {
  daysRemainingLabel,
  formatDay,
  instructionLabel,
  renewalModeLabel,
  situationLabel,
  situationTone
} from '../../components/portals/lease-endings/owner/labels';
import { listOwnerLeaseEndings, type OwnerLeaseEnding } from '../../services/portal-lease-ending-service';
import { t } from '../../i18n/t';

const { Text } = Typography;

const FIELD_STYLE: React.CSSProperties = { display: 'flex', flexDirection: 'column', minWidth: 0 };

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={FIELD_STYLE}>
      <Text type="secondary" style={{ fontSize: 'var(--font-size-small)' }}>
        {label}
      </Text>
      <span style={{ overflowWrap: 'anywhere' }}>{children}</span>
    </div>
  );
}

export default function LeaseEndings() {
  const { message } = App.useApp();
  const [items, setItems] = useState<OwnerLeaseEnding[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<OwnerLeaseEnding | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    setItems(null);
    try {
      setItems(await listOwnerLeaseEndings());
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSent = (updated: OwnerLeaseEnding) => {
    setItems(current => (current ? current.map(i => (i.leaseId === updated.leaseId ? updated : i)) : current));
    setEditing(null);
    message.success(t('Vos instructions ont été transmises à l’agence.'));
  };

  let body: React.ReactNode;
  if (failed) {
    body = (
      <StateBlock
        variant="error"
        description={t('Impossible de charger les fins de bail. Vous pouvez réessayer.')}
        onRetry={() => void load()}
      />
    );
  } else if (items === null) {
    body = <StateBlock variant="loading" />;
  } else if (items.length === 0) {
    body = <StateBlock variant="empty" title={t('Aucune fin de bail à suivre pour le moment.')} description="" />;
  } else {
    body = (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        {items.map(lease => (
          <Card
            key={lease.leaseId}
            data-testid={`lease-ending-${lease.leaseId}`}
            title={
              <span style={{ overflowWrap: 'anywhere', whiteSpace: 'normal' }}>
                {lease.propertyTitle} · {lease.leaseNumber}
              </span>
            }
            extra={<Tag color={situationTone(lease.situation)}>{situationLabel(lease.situation)}</Tag>}
          >
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                gap: 'var(--space-3)'
              }}
            >
              <Field label={t('Locataire')}>{lease.renterName}</Field>
              <Field label={t('Date de fin')}>
                {formatDay(lease.endDate)}
                {lease.daysRemaining !== null && (
                  <Text type={lease.daysRemaining < 0 ? 'danger' : 'secondary'}>
                    {' '}
                    ({daysRemainingLabel(lease.daysRemaining)})
                  </Text>
                )}
              </Field>
              <Field label={t('Mode de reconduction')}>{renewalModeLabel(lease.renewalMode)}</Field>
              <Field label={t('Date limite de congé')}>{formatDay(lease.noticeDeadline)}</Field>
              <Field label={t('Mes instructions')}>
                {lease.instruction ? (
                  <>
                    <Text strong>{instructionLabel(lease.instruction.value)}</Text>
                    <br />
                    <Text type="secondary">{t('Donnée le {{date}}', { date: formatDay(lease.instruction.at) })}</Text>
                    {lease.instruction.note && (
                      <>
                        <br />
                        <Text type="secondary">{lease.instruction.note}</Text>
                      </>
                    )}
                  </>
                ) : (
                  '—'
                )}
              </Field>
            </div>
            {lease.canInstruct && (
              <div style={{ marginTop: 'var(--space-4)' }}>
                <Button type="primary" onClick={() => setEditing(lease)}>
                  {t('Donner mes instructions')}
                </Button>
              </div>
            )}
          </Card>
        ))}
      </div>
    );
  }

  return (
    <>
      <PageHeader title={t('Fins de bail')} />
      {body}
      {editing && <InstructionModal lease={editing} onClose={() => setEditing(null)} onSent={handleSent} />}
    </>
  );
}
