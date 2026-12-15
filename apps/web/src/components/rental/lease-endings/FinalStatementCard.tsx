import React, { useMemo, useState } from 'react';
import { Alert, App, Button, Card, Input, InputNumber, Popconfirm, Space, Tag, Typography } from 'antd';
import dayjs from 'dayjs';
import {
  lockFinalStatement,
  type FinalStatement,
  type FinalStatementDeduction,
  type LeaseExitDossier
} from '../../../services/lease-exit-service';
import { writeErrorMessage } from '../../../utils/error-handler';
import { DEFAULT_CURRENCY, dateFormat, formatNumber } from '../../../i18n/format';
import { t } from '../../../i18n/t';

const { Text } = Typography;

export interface FinalStatementCardProps {
  tenantId: string;
  leaseId: string;
  exit: LeaseExitDossier;
  readOnly: boolean;
  onChanged: (exit: LeaseExitDossier) => void;
}

/** « 150000.00 » -> 15000000 (centimes entiers, jamais de flottant cumulé). */
export function moneyToCents(money: string | null | undefined): number {
  const parsed = Number.parseFloat(money ?? '0');
  return Number.isFinite(parsed) ? Math.round(parsed * 100) : 0;
}

/** 15000000 -> « 150000.00 ». */
export function centsToMoney(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(Math.round(cents));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** Montant lisible dans la langue courante, suivi de la devise (« XOF » s'écrit FCFA). */
export function formatExitCents(cents: number, currency: string | null | undefined): string {
  const code = !currency || currency === 'XOF' ? DEFAULT_CURRENCY : currency;
  return `${formatNumber(cents / 100, { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ${code}`;
}

type ManualLine = { key: number; label: string; cents: number };

export const FinalStatementCard: React.FC<FinalStatementCardProps> = ({ tenantId, exit, readOnly, onChanged }) => {
  const { message } = App.useApp();
  const locked: FinalStatement | null = exit.finalStatement;
  const statement: FinalStatement = locked ?? exit.provisionalStatement;
  const currency = statement.currency;
  const refundStep = exit.steps.find(step => step.code === 'DEPOSIT_REFUND');
  // Restitution engagée (en cours ou faite) : le décompte ne peut plus être réarrêté.
  const refundStarted = Boolean(refundStep) && refundStep?.status !== 'TODO';
  const keysReturned = Boolean(exit.keysReturnedAt);

  const [editing, setEditing] = useState(false);
  const [lines, setLines] = useState<ManualLine[]>([]);
  const [nextKey, setNextKey] = useState(1);
  const [label, setLabel] = useState('');
  const [amount, setAmount] = useState<number | null>(null);
  const [lineError, setLineError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const canEdit = !readOnly && (!locked || (!refundStarted && editing));
  const canReopen = !readOnly && Boolean(locked) && !refundStarted && !editing;

  const inspectionLines: FinalStatementDeduction[] = useMemo(
    () => statement.deductions.filter(line => line.source === 'INSPECTION'),
    [statement.deductions]
  );

  const held = moneyToCents(statement.depositHeld);
  const arrears = moneyToCents(statement.arrears);

  // Aperçu : calculé seulement quand la saisie est ouverte, sinon on affiche ce que le serveur a calculé.
  const previewTotal = useMemo(
    () =>
      inspectionLines.reduce((sum, line) => sum + moneyToCents(line.amount), 0) +
      lines.reduce((sum, line) => sum + line.cents, 0),
    [inspectionLines, lines]
  );
  const showPreview = canEdit;
  const deductionsCents = showPreview ? previewTotal : moneyToCents(statement.deductionsTotal);
  const balanceCents = showPreview ? held - arrears - previewTotal : moneyToCents(statement.balance);

  const displayedDeductions: Array<{
    label: string;
    cents: number;
    source: 'INSPECTION' | 'MANUAL';
    key: string;
    line?: ManualLine;
  }> = showPreview
    ? [
        ...inspectionLines.map((line, index) => ({
          label: line.label,
          cents: moneyToCents(line.amount),
          source: 'INSPECTION' as const,
          key: `i${index}`
        })),
        ...lines.map(line => ({
          label: line.label,
          cents: line.cents,
          source: 'MANUAL' as const,
          key: `m${line.key}`,
          line
        }))
      ]
    : statement.deductions.map((line, index) => ({
        label: line.label,
        cents: moneyToCents(line.amount),
        source: line.source,
        key: `s${index}`
      }));

  const addLine = () => {
    const trimmed = label.trim();
    if (!trimmed) {
      setLineError(t('Indiquez le motif de la retenue.'));
      return;
    }
    if (trimmed.length > 200) {
      setLineError(t('Le motif ne peut pas dépasser 200 caractères.'));
      return;
    }
    if (amount === null || !(amount > 0)) {
      setLineError(t('Indiquez un montant supérieur à zéro.'));
      return;
    }
    if (lines.length >= 50) {
      setLineError(t('Cinquante retenues saisies au plus.'));
      return;
    }
    setLines(current => [...current, { key: nextKey, label: trimmed, cents: Math.round(amount * 100) }]);
    setNextKey(nextKey + 1);
    setLabel('');
    setAmount(null);
    setLineError(null);
  };

  const startReopen = () => {
    // On reprend les retenues déjà saisies à la main : elles viennent de l'utilisateur, rien n'est deviné.
    let key = nextKey;
    const seeded = (locked?.deductions ?? [])
      .filter(line => line.source === 'MANUAL')
      .map(line => ({ key: key++, label: line.label, cents: moneyToCents(line.amount) }));
    setLines(seeded);
    setNextKey(key);
    setEditing(true);
    setSubmitError(null);
  };

  const handleLock = async () => {
    setSubmitting(true);
    setSubmitError(null);
    try {
      const updated = await lockFinalStatement(tenantId, exit.id, {
        deductions: lines.map(line => ({ label: line.label, amount: centsToMoney(line.cents) }))
      });
      message.success(t('Décompte arrêté.'));
      setEditing(false);
      setLines([]);
      onChanged(updated);
    } catch (error) {
      setSubmitError(
        writeErrorMessage(
          error,
          t("Une erreur est survenue lors de l'arrêt du décompte."),
          t("Vous n'avez pas le droit d'arrêter le décompte de ce bail.")
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  const balanceLabel =
    balanceCents > 0 ? t('À restituer au locataire') : balanceCents < 0 ? t('Dû par le locataire') : t('Soldé');
  const balanceColor = balanceCents > 0 ? 'green' : balanceCents < 0 ? 'red' : 'default';

  const row = (key: string, name: React.ReactNode, value: React.ReactNode, strong = false) => (
    <div
      key={key}
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        gap: 12,
        flexWrap: 'wrap',
        padding: '6px 0',
        borderBottom: '1px solid var(--ant-color-split, #f0f0f0)'
      }}
    >
      <span>{strong ? <strong>{name}</strong> : name}</span>
      <span style={{ textAlign: 'end' }}>{strong ? <strong>{value}</strong> : value}</span>
    </div>
  );

  return (
    <Card
      size="small"
      title={t('Décompte final')}
      extra={
        locked ? (
          <Tag color="blue">
            {t('Arrêté le {{date}}', {
              date: exit.finalStatementLockedAt ? dayjs(exit.finalStatementLockedAt).format(dateFormat('short')) : '—'
            })}
          </Tag>
        ) : (
          <Tag color="orange">{t('Provisoire')}</Tag>
        )
      }
    >
      {!locked && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12 }}
          message={t('Calcul provisoire : il sera figé quand vous arrêterez le décompte.')}
        />
      )}

      <div role="table" aria-label={t('Décompte final')}>
        {row('held', t('Dépôt de garantie détenu'), formatExitCents(held, currency))}
        {row('arrears', t('Arriérés de loyers et charges'), formatExitCents(arrears, currency))}
        {displayedDeductions.map(line => {
          const removable = line.line;
          return row(
            line.key,
            <Space size={6} wrap>
              <span>{line.label}</span>
              <Tag>{line.source === 'INSPECTION' ? t('État des lieux') : t('Saisie')}</Tag>
            </Space>,
            <Space size={8}>
              <span>{formatExitCents(line.cents, currency)}</span>
              {removable && canEdit && (
                <Button
                  type="link"
                  danger
                  size="small"
                  onClick={() => setLines(current => current.filter(item => item.key !== removable.key))}
                  aria-label={t('Supprimer la retenue {{label}}', { label: line.label })}
                >
                  {t('Supprimer')}
                </Button>
              )}
            </Space>
          );
        })}
        {displayedDeductions.length === 0 && row('none', t('Aucune retenue'), formatExitCents(0, currency))}
        {row('total', t('Total des retenues'), formatExitCents(deductionsCents, currency), true)}
        {row(
          'balance',
          <Space size={6} wrap>
            <span>{t('Solde')}</span>
            <Tag color={balanceColor}>{balanceLabel}</Tag>
          </Space>,
          formatExitCents(Math.abs(balanceCents), currency),
          true
        )}
      </div>

      {canEdit && (
        <div style={{ marginTop: 16 }}>
          <Text strong>{t('Ajouter une retenue')}</Text>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
            <Input
              style={{ flex: '2 1 200px' }}
              value={label}
              maxLength={200}
              placeholder={t('Motif de la retenue')}
              aria-label={t('Motif de la retenue')}
              onChange={event => {
                setLabel(event.target.value);
                setLineError(null);
              }}
            />
            <InputNumber
              style={{ flex: '1 1 140px' }}
              min={0}
              precision={2}
              value={amount}
              placeholder={t('Montant')}
              aria-label={t('Montant de la retenue')}
              onChange={value => {
                setAmount(typeof value === 'number' ? value : null);
                setLineError(null);
              }}
            />
            <Button onClick={addLine}>{t('Ajouter')}</Button>
          </div>
          {lineError && (
            <div role="alert" style={{ color: 'var(--ant-color-error, #ff4d4f)', marginTop: 4 }}>
              {lineError}
            </div>
          )}
        </div>
      )}

      {submitError && <Alert type="error" showIcon style={{ marginTop: 12 }} message={submitError} />}

      {canEdit && (
        <div style={{ marginTop: 16 }}>
          {!keysReturned && (
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 8 }}
              message={t("Enregistrez d'abord la remise des clés pour pouvoir arrêter le décompte.")}
            />
          )}
          <Space wrap>
            <Popconfirm
              title={t('Arrêter le décompte ?')}
              description={t(
                "Les montants seront figés. Vous pourrez le réarrêter tant que le dépôt n'est pas restitué."
              )}
              okText={t('Oui, arrêter')}
              cancelText={t('Annuler')}
              onConfirm={handleLock}
              disabled={!keysReturned}
            >
              <Button type="primary" disabled={!keysReturned} loading={submitting}>
                {t('Arrêter le décompte')}
              </Button>
            </Popconfirm>
            {locked && (
              <Button
                onClick={() => {
                  setEditing(false);
                  setLines([]);
                  setSubmitError(null);
                }}
                disabled={submitting}
              >
                {t('Annuler')}
              </Button>
            )}
          </Space>
        </div>
      )}

      {canReopen && (
        <div style={{ marginTop: 16 }}>
          <Button onClick={startReopen}>{t('Réarrêter')}</Button>
        </div>
      )}
    </Card>
  );
};

export default FinalStatementCard;
