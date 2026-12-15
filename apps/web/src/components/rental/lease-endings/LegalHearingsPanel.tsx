import React, { useState } from 'react';
import { Alert, Button, Form, Input, Modal, Select, Space, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import { StateBlock } from '../../primitives';
import {
  createHearing,
  updateHearing,
  type HearingResult,
  type LegalCaseDetail,
  type LegalCaseHearing
} from '../../../services/legal-cases-service';
import { writeErrorMessage } from '../../../utils/error-handler';
import { dateFormat } from '../../../i18n/format';
import { t } from '../../../i18n/t';
import { hearingResultLabel } from './legal-case-labels';

const { Text } = Typography;

export interface LegalHearingsPanelProps {
  tenantId: string;
  legalCase: LegalCaseDetail;
  readOnly: boolean;
  onChanged: (next: LegalCaseDetail) => void;
}

type ModalState = { kind: 'create' } | { kind: 'postpone' | 'reschedule' | 'result'; hearing: LegalCaseHearing } | null;

type HearingFormValues = {
  date?: string;
  time?: string;
  court?: string;
  chamber?: string;
  purpose?: string;
  result?: Exclude<HearingResult, 'PENDING' | 'POSTPONED'>;
  resultNote?: string;
};

/** Date et heure saisies (heure locale) → instant ISO UTC. */
function toInstant(date = '', time = ''): string {
  return new Date(`${date}T${time}`).toISOString();
}

function clean(value?: string): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : null;
}

function formatDateTime(value: string): string {
  const date = dayjs(value);
  return date.isValid() ? date.format(dateFormat('dateTime')) : '—';
}

function sortByDate(hearings: LegalCaseHearing[]): LegalCaseHearing[] {
  return [...hearings].sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt));
}

function titleFor(kind: NonNullable<ModalState>['kind']): string {
  switch (kind) {
    case 'create':
      return t('Ajouter une audience');
    case 'postpone':
      return t('Renvoyer l’audience');
    case 'reschedule':
      return t('Modifier la date de l’audience');
    case 'result':
      return t('Enregistrer le résultat');
  }
}

function okTextFor(kind: NonNullable<ModalState>['kind']): string {
  switch (kind) {
    case 'create':
      return t('Ajouter');
    case 'postpone':
      return t('Renvoyer');
    default:
      return t('Enregistrer');
  }
}

function initialValuesFor(modal: NonNullable<ModalState>): HearingFormValues {
  if (modal.kind !== 'reschedule') return {};
  const at = dayjs(modal.hearing.scheduledAt);
  return { date: at.format('YYYY-MM-DD'), time: at.format('HH:mm') };
}

function dateTimeFields(): React.ReactNode {
  return (
    <>
      <Form.Item name="date" label={t('Date')} rules={[{ required: true, message: t('Choisissez une date.') }]}>
        <Input type="date" />
      </Form.Item>
      <Form.Item name="time" label={t('Heure')} rules={[{ required: true, message: t('Choisissez une heure.') }]}>
        <Input type="time" />
      </Form.Item>
    </>
  );
}

function resultFields(): React.ReactNode {
  return (
    <>
      <Form.Item
        name="result"
        label={t('Résultat')}
        rules={[{ required: true, message: t('Choisissez un résultat.') }]}
      >
        <Select
          options={(['DECIDED', 'STRUCK_OFF'] as const).map(value => ({ value, label: hearingResultLabel(value) }))}
        />
      </Form.Item>
      <Form.Item name="resultNote" label={t('Note')}>
        <Input.TextArea rows={3} />
      </Form.Item>
    </>
  );
}

function createFields(): React.ReactNode {
  return (
    <>
      {dateTimeFields()}
      <Form.Item name="court" label={t('Tribunal')}>
        <Input />
      </Form.Item>
      <Form.Item name="chamber" label={t('Chambre')}>
        <Input />
      </Form.Item>
      <Form.Item name="purpose" label={t('Objet')}>
        <Input />
      </Form.Item>
    </>
  );
}

function fieldsFor(kind: NonNullable<ModalState>['kind']): React.ReactNode {
  if (kind === 'result') return resultFields();
  if (kind === 'create') return createFields();
  return dateTimeFields();
}

const HearingModal: React.FC<{
  modal: NonNullable<ModalState>;
  saving: boolean;
  error: string | null;
  onCancel: () => void;
  onSubmit: (values: HearingFormValues) => void;
}> = ({ modal, saving, error, onCancel, onSubmit }) => {
  const [form] = Form.useForm<HearingFormValues>();
  return (
    <Modal
      open
      title={titleFor(modal.kind)}
      okText={okTextFor(modal.kind)}
      cancelText={t('Annuler')}
      confirmLoading={saving}
      onOk={() => form.submit()}
      onCancel={() => !saving && onCancel()}
      destroyOnHidden
      maskClosable={false}
    >
      <Form<HearingFormValues>
        form={form}
        layout="vertical"
        preserve={false}
        initialValues={initialValuesFor(modal)}
        onFinish={onSubmit}
      >
        {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
        {fieldsFor(modal.kind)}
      </Form>
    </Modal>
  );
};

export const LegalHearingsPanel: React.FC<LegalHearingsPanelProps> = ({ tenantId, legalCase, readOnly, onChanged }) => {
  const [modal, setModal] = useState<ModalState>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canWrite = !readOnly && legalCase.status !== 'CLOSED';
  const hearings = sortByDate(legalCase.hearings);
  const byId = new Map(legalCase.hearings.map(h => [h.id, h]));

  const open = (next: NonNullable<ModalState>) => {
    setError(null);
    setModal(next);
  };
  const close = () => {
    setError(null);
    setModal(null);
  };

  const save = async (action: () => Promise<LegalCaseDetail>, fallback: string) => {
    setSaving(true);
    setError(null);
    try {
      const next = await action();
      setModal(null);
      onChanged(next);
    } catch (e) {
      setError(writeErrorMessage(e, fallback, t("Vous n'avez pas le droit de modifier ce dossier.")));
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = (values: HearingFormValues) => {
    if (!modal) return;
    const caseId = legalCase.id;
    switch (modal.kind) {
      case 'create':
        return save(
          () =>
            createHearing(tenantId, caseId, {
              scheduledAt: toInstant(values.date, values.time),
              court: clean(values.court),
              chamber: clean(values.chamber),
              purpose: clean(values.purpose)
            }),
          t('Impossible d’enregistrer l’audience.')
        );
      case 'postpone':
        return save(
          () => updateHearing(tenantId, caseId, modal.hearing.id, { postponeTo: toInstant(values.date, values.time) }),
          t('Impossible de renvoyer l’audience.')
        );
      case 'reschedule':
        return save(
          () => updateHearing(tenantId, caseId, modal.hearing.id, { scheduledAt: toInstant(values.date, values.time) }),
          t('Impossible de modifier la date de l’audience.')
        );
      case 'result':
        return save(
          () =>
            updateHearing(tenantId, caseId, modal.hearing.id, {
              result: values.result,
              resultNote: clean(values.resultNote)
            }),
          t('Impossible d’enregistrer le résultat.')
        );
    }
  };

  const postponedText = (hearing: LegalCaseHearing): React.ReactNode => {
    const origin = hearing.postponedFromId ? byId.get(hearing.postponedFromId) : undefined;
    if (!origin) return null;
    return (
      <Text type="secondary">
        {t("Renvoi de l'audience du {{date}}", { date: formatDateTime(origin.scheduledAt) })}
      </Text>
    );
  };

  const columns: ColumnsType<LegalCaseHearing> = [
    {
      title: t('Date et heure'),
      dataIndex: 'scheduledAt',
      render: (value: string, hearing) => (
        <Space orientation="vertical" size={0}>
          <Text>{formatDateTime(value)}</Text>
          {postponedText(hearing)}
        </Space>
      )
    },
    { title: t('Tribunal'), dataIndex: 'court', render: (value: string | null) => value ?? '—' },
    { title: t('Chambre'), dataIndex: 'chamber', render: (value: string | null) => value ?? '—' },
    { title: t('Objet'), dataIndex: 'purpose', render: (value: string | null) => value ?? '—' },
    {
      title: t('Résultat'),
      dataIndex: 'result',
      render: (value: HearingResult) => <Tag>{hearingResultLabel(value)}</Tag>
    },
    { title: t('Note'), dataIndex: 'resultNote', render: (value: string | null) => value ?? '—' }
  ];

  if (canWrite) {
    columns.push({
      title: t('Actions'),
      key: 'actions',
      align: 'end',
      render: (_: unknown, hearing: LegalCaseHearing) =>
        hearing.result === 'PENDING' ? (
          <Space size="small" wrap>
            <Button size="small" onClick={() => open({ kind: 'reschedule', hearing })}>
              {t('Modifier la date')}
            </Button>
            <Button size="small" onClick={() => open({ kind: 'postpone', hearing })}>
              {t('Renvoyer')}
            </Button>
            <Button size="small" onClick={() => open({ kind: 'result', hearing })}>
              {t('Enregistrer le résultat')}
            </Button>
          </Space>
        ) : null
    });
  }

  return (
    <div>
      <Space style={{ marginBottom: 16, width: '100%', justifyContent: 'space-between' }} wrap>
        <Text strong>{t('Audiences')}</Text>
        {canWrite && (
          <Button type="primary" onClick={() => open({ kind: 'create' })}>
            {t('Ajouter une audience')}
          </Button>
        )}
      </Space>

      {hearings.length === 0 ? (
        <StateBlock
          variant="empty"
          title={t('Aucune audience')}
          description={t('Aucune audience n’est encore enregistrée pour ce dossier.')}
        />
      ) : (
        <Table<LegalCaseHearing>
          rowKey="id"
          size="small"
          columns={columns}
          dataSource={hearings}
          pagination={false}
          scroll={{ x: 'max-content' }}
        />
      )}

      {modal && <HearingModal modal={modal} saving={saving} error={error} onCancel={close} onSubmit={handleSubmit} />}
    </div>
  );
};

export default LegalHearingsPanel;
