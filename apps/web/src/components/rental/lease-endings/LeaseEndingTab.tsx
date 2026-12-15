import React, { useCallback, useEffect, useState } from 'react';
import { App, Button, Card, Descriptions, Input, Radio, Space, Tag, Typography } from 'antd';
import { SaveOutlined } from '@ant-design/icons';
import {
  getLeaseEndingTerms,
  updateLeaseEndingTerms,
  type LeaseEndingTerms,
  type OwnerInstructionValue,
  type UpdateLeaseEndingTermsInput
} from '../../../services/lease-endings-service';
import {
  listLeaseEndingDocumentTypes,
  type LeaseEndingDocumentTypeInfo
} from '../../../services/lease-ending-documents-service';
import { useMyMenuAccess } from '../../../hooks/useMenuAccess';
import { StateBlock } from '../../primitives';
import { t } from '../../../i18n/t';
import { LeaseEndingTermsForm } from './LeaseEndingTermsForm';
import { GenerateLeaseDocumentButton } from './GenerateLeaseDocumentButton';
import {
  diffTerms,
  expectedActionLabel,
  formatDay,
  daysRemainingLabel,
  ownerInstructionLabel,
  situationLabel,
  termsToInput
} from './lease-ending-labels';

const { Text } = Typography;

const INSTRUCTIONS: OwnerInstructionValue[] = ['RENEW', 'REPOSSESS', 'AGENCY_DECIDES'];

function errorMessage(error: unknown): string {
  const e = error as { response?: { data?: { message?: string } }; message?: string };
  return e?.response?.data?.message || e?.message || t('Erreur lors du chargement des données de fin de bail');
}

/**
 * Courriers rattachés au bail seul (avis d'échéance, demande d'instruction au
 * propriétaire, proposition de renouvellement) : la liste vient de l'API, filtrée
 * sur la source « bail ». Absent sans le droit de générer ; désactivé en lecture seule.
 */
const LeaseDocumentsCard: React.FC<{ tenantId: string; leaseId: string; readOnly: boolean }> = ({
  tenantId,
  leaseId,
  readOnly
}) => {
  const { permissions, ready } = useMyMenuAccess(tenantId);
  const canGenerate = ready && (permissions === null || permissions.has('RENTAL_DOCUMENTS_GENERATE'));
  const [types, setTypes] = useState<LeaseEndingDocumentTypeInfo[]>([]);

  useEffect(() => {
    if (!canGenerate) return undefined;
    let active = true;
    listLeaseEndingDocumentTypes(tenantId)
      .then(list => active && setTypes(list.filter(info => info.source === 'LEASE')))
      .catch(() => active && setTypes([]));
    return () => {
      active = false;
    };
  }, [canGenerate, tenantId]);

  if (!canGenerate || types.length === 0) return null;
  return (
    <Card title={t('Courriers du bail')}>
      <Space size={[8, 8]} wrap>
        {types.map(info => (
          <GenerateLeaseDocumentButton
            key={info.docType}
            tenantId={tenantId}
            leaseId={leaseId}
            docType={info.docType}
            label={info.label}
            disabled={readOnly}
          />
        ))}
      </Space>
    </Card>
  );
};

/** Onglet « Fin de bail » de la fiche : calculé en tête, puis bloc modifiable. */
export const LeaseEndingTab: React.FC<{ tenantId: string; leaseId: string; readOnly: boolean }> = ({
  tenantId,
  leaseId,
  readOnly
}) => {
  const { message } = App.useApp();
  const [terms, setTerms] = useState<LeaseEndingTerms | null>(null);
  const [form, setForm] = useState<UpdateLeaseEndingTermsInput>({});
  const [instruction, setInstruction] = useState<OwnerInstructionValue | undefined>();
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const apply = useCallback((data: LeaseEndingTerms) => {
    setTerms(data);
    setForm(termsToInput(data));
    setInstruction(data.ownerInstruction?.value);
    setNote(data.ownerInstruction?.note ?? '');
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      apply(await getLeaseEndingTerms(tenantId, leaseId));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [tenantId, leaseId, apply]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !terms) return <StateBlock variant="loading" />;
  if (error && !terms) return <StateBlock variant="error" description={error} onRetry={() => void load()} />;
  if (!terms) return <StateBlock variant="empty" description={t('Aucune donnée de fin de bail.')} />;

  const body: UpdateLeaseEndingTermsInput = diffTerms(termsToInput(terms), form);
  const instructionChanged =
    instruction !== undefined &&
    (instruction !== terms.ownerInstruction?.value || note.trim() !== (terms.ownerInstruction?.note ?? ''));
  if (instructionChanged && instruction) {
    body.ownerInstruction = { value: instruction, note: note.trim() === '' ? null : note.trim() };
  }
  const dirty = Object.keys(body).length > 0;

  const save = async () => {
    setSaving(true);
    try {
      apply(await updateLeaseEndingTerms(tenantId, leaseId, body));
      message.success(t('Données de fin de bail enregistrées'));
    } catch (e) {
      message.error(errorMessage(e) || t('Erreur lors de la sauvegarde'));
    } finally {
      setSaving(false);
    }
  };

  const c = terms.computed;
  const professional = terms.leaseType === 'PROFESSIONAL';

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Card title={t('Situation du terme')}>
        <Descriptions column={{ xs: 1, md: 2 }} size="small" bordered>
          <Descriptions.Item label={t('Situation')}>
            <Tag>{situationLabel(c.situation)}</Tag>
          </Descriptions.Item>
          <Descriptions.Item label={t('Action attendue')}>
            <span style={c.expectedAction.overdue ? { color: 'var(--color-error, #cf1322)' } : undefined}>
              {expectedActionLabel(c.expectedAction)}
            </span>
          </Descriptions.Item>
          <Descriptions.Item label={t('Jours restants')}>
            {c.daysRemaining === null ? t('Durée indéterminée') : daysRemainingLabel(c.daysRemaining)}
          </Descriptions.Item>
          <Descriptions.Item label={t('Date limite de congé')}>{formatDay(c.noticeDeadline)}</Descriptions.Item>
          {professional && (
            <>
              <Descriptions.Item label={t('Date limite de demande de renouvellement')}>
                {formatDay(c.renewalRequestDeadline)}
              </Descriptions.Item>
              <Descriptions.Item label={t('Date limite de réponse du bailleur')}>
                {formatDay(c.landlordResponseDeadline)}
              </Descriptions.Item>
            </>
          )}
          <Descriptions.Item label={t('Reconductions déjà faites')}>{c.renewalsCount}</Descriptions.Item>
          {(c.holdingOver || c.keysReturnedAt) && (
            <Descriptions.Item label={t('Remise des clés')}>
              {c.keysReturnedAt ? formatDay(c.keysReturnedAt) : c.holdingOver ? t('Maintien dans les lieux') : '—'}
            </Descriptions.Item>
          )}
          <Descriptions.Item label={t('Référentiel légal')}>{terms.referenceVersion}</Descriptions.Item>
        </Descriptions>
        {terms.ownerInstruction && (
          <div style={{ marginTop: 12 }}>
            <Text strong>{t('Instruction du propriétaire')} : </Text>
            <Text>
              {ownerInstructionLabel(terms.ownerInstruction.value)} (
              {t('pour le terme du {{date}}', {
                date: formatDay(terms.ownerInstruction.forEndDate)
              })}
              )
            </Text>
            {terms.ownerInstruction.note && <div>{terms.ownerInstruction.note}</div>}
          </div>
        )}
      </Card>

      <Card title={t('Durée et fin du bail')}>
        <LeaseEndingTermsForm
          idPrefix="lease-ending-tab"
          value={form}
          onChange={setForm}
          readOnly={readOnly}
          warnings={terms.warnings}
          endDate={terms.openEnded ? null : undefined}
          effectiveLandlordNoticeMonths={terms.effectiveLandlordNoticeMonths}
          effectiveTenantNoticeMonths={terms.effectiveTenantNoticeMonths}
        />
      </Card>

      <Card title={t('Instruction du propriétaire')}>
        <Space direction="vertical" style={{ width: '100%' }}>
          <Radio.Group
            disabled={readOnly}
            value={instruction}
            onChange={e => setInstruction(e.target.value as OwnerInstructionValue)}
          >
            <Space wrap>
              {INSTRUCTIONS.map(value => (
                <Radio key={value} value={value}>
                  {ownerInstructionLabel(value)}
                </Radio>
              ))}
            </Space>
          </Radio.Group>
          <Input.TextArea
            rows={2}
            disabled={readOnly}
            value={note}
            maxLength={1000}
            placeholder={t('Note (facultative)')}
            aria-label={t("Note sur l'instruction du propriétaire")}
            onChange={e => setNote(e.target.value)}
          />
        </Space>
      </Card>

      <LeaseDocumentsCard tenantId={tenantId} leaseId={leaseId} readOnly={readOnly} />

      <div style={{ textAlign: 'end' }}>
        <Button
          type="primary"
          icon={<SaveOutlined />}
          disabled={readOnly || !dirty}
          loading={saving}
          onClick={() => void save()}
        >
          {t('Enregistrer')}
        </Button>
      </div>
    </Space>
  );
};

export default LeaseEndingTab;
