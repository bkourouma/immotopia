import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  App,
  Alert,
  Button,
  Card,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Spin,
  Tag,
  TimePicker,
  Tooltip,
  Typography
} from 'antd';
import { ArrowLeftOutlined, DeleteOutlined, DownloadOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { meetingStatusLabels, meetingTypeLabels } from '../../components/syndics/labels';
import { MeetingAgenda } from '../../components/syndics/MeetingAgenda';
import { MeetingConvocationWord } from '../../components/syndics/MeetingConvocationWord';
import { MANUAL_VOTE_ANCHOR_ID, MeetingLiveConsole } from '../../components/syndics/MeetingLiveConsole';
import { MeetingProxies } from '../../components/syndics/MeetingProxies';
import { MeetingStatusActions } from '../../components/syndics/MeetingStatusActions';
import { VoteBoard } from '../../components/syndics/VoteBoard';
import {
  DEFAULT_MAJORITY_RULE,
  isMeetingFrozen,
  majorityRuleHint,
  majorityRuleOptions,
  describeConvocation,
  meetingFrozenReason,
  meetingStatusColors
} from '../../components/syndics/meeting-governance';
import {
  addMeetingAgendaItem,
  addMeetingResolution,
  castResolutionVote,
  deleteMeetingAgendaItem,
  deleteMeetingResolution,
  generateMeetingMinutesDocx,
  getMeeting,
  resendMeetingConvocation,
  updateMeeting,
  updateMeetingAgendaItem,
  updateMeetingStatus
} from '../../services/syndic-service';
import {
  GeneralMeeting,
  MajorityRule,
  MeetingAgendaItem,
  MeetingLot,
  MeetingStatus,
  VoteChoice
} from '../../types/syndic-types';
import { useSyndicRouteContext } from './useSyndicRouteContext';
import { t } from '../../i18n/t';
import { useFormFieldModes } from '../../hooks/useFormFieldModes';
import { saveBlob } from '../../utils/save-blob';
import { describeDownloadError } from '../../utils/download-error';
import { HelpButton, HelpSectionTitle, helpAnchor } from '../../help';

const { Paragraph, Title, Text } = Typography;

function newIdempotencyKey(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch {
    // contexte non sécurisé : repli ci-dessous
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

export const SyndicMeetingDetail: React.FC = () => {
  const { message } = App.useApp();

  const { tenantId: effectiveTenantId, syndicId, meetingId } = useSyndicRouteContext();
  const navigate = useNavigate();

  const [meeting, setMeeting] = useState<GeneralMeeting | null>(null);
  const [resendingConvocation, setResendingConvocation] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [voting, setVoting] = useState(false);
  const [openResolution, setOpenResolution] = useState(false);
  const [submittingResolution, setSubmittingResolution] = useState(false);
  const [openAgenda, setOpenAgenda] = useState(false);
  const [editingAgendaId, setEditingAgendaId] = useState<string | null>(null);
  const [savingAgenda, setSavingAgenda] = useState(false);
  const [savingMeetingMeta, setSavingMeetingMeta] = useState(false);
  const [deletingAgendaId, setDeletingAgendaId] = useState<string | null>(null);
  const [deletingResolutionId, setDeletingResolutionId] = useState<string | null>(null);
  // Clé d'idempotence de l'ajout de résolution : conservée tant que le serveur n'a pas répondu
  // définitivement (un réessai après 5xx/coupure rejoue la même création), renouvelée sinon.
  const resolutionKeyRef = useRef<string>(newIdempotencyKey());
  const resolutionFingerprintRef = useRef<string | null>(null);
  const submittingResolutionRef = useRef(false);
  const [generatingMinutes, setGeneratingMinutes] = useState(false);
  const [changingStatus, setChangingStatus] = useState(false);
  const [selectedMajorityRule, setSelectedMajorityRule] = useState<MajorityRule>(DEFAULT_MAJORITY_RULE);
  const [resolutionForm] = Form.useForm();
  const [agendaForm] = Form.useForm();
  const [meetingMetaForm] = Form.useForm();
  const fmInfo = useFormFieldModes('syndic.assemblee-informations');
  const fmResolution = useFormFieldModes('syndic.assemblee-resolution');
  const fmAgenda = useFormFieldModes('syndic.assemblee-ordre-du-jour');
  // Tous les champs masqués : rien à enregistrer (un PATCH vide serait refusé en 400).
  const metaEditable = fmInfo.isVisible('startTime') || fmInfo.isVisible('endTime') || fmInfo.isVisible('location');

  useEffect(() => {
    if (!effectiveTenantId || !syndicId || !meetingId) {
      setLoading(false);
      setError(t('Paramètres assemblée manquants'));
      return;
    }
    void loadMeeting();
  }, [effectiveTenantId, syndicId, meetingId]);

  const loadMeeting = async () => {
    if (!effectiveTenantId || !syndicId || !meetingId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await getMeeting(effectiveTenantId, syndicId, meetingId);
      setMeeting(data);
    } catch (err: any) {
      setError(err.response?.data?.error || t('Impossible de charger le détail AG'));
    } finally {
      setLoading(false);
    }
  };

  /**
   * Rafraîchit le détail en silence (séance en direct) : ni `loading` ni message d'erreur,
   * la console reste montée et les blocs du bas se mettent à jour.
   */
  const refreshMeetingSilently = async () => {
    if (!effectiveTenantId || !syndicId || !meetingId) return;
    try {
      setMeeting(await getMeeting(effectiveTenantId, syndicId, meetingId));
    } catch {
      // Échec passager : on garde l'état affiché, la prochaine variation relancera une lecture.
    }
  };

  const metaStartTime = meeting?.startTime ?? null;
  const metaEndTime = meeting?.endTime ?? null;
  const metaLocation = meeting?.location ?? '';
  const hasMeeting = meeting !== null;

  // Dépendances ciblées : un rafraîchissement silencieux ne doit pas écraser une saisie en cours.
  useEffect(() => {
    if (!hasMeeting) return;
    meetingMetaForm.setFieldsValue({
      startTime: metaStartTime ? dayjs(metaStartTime) : null,
      endTime: metaEndTime ? dayjs(metaEndTime) : null,
      location: metaLocation || ''
    });
  }, [hasMeeting, metaStartTime, metaEndTime, metaLocation, meetingMetaForm]);

  const handleVote = async (resolutionId: string, lotId: string, vote: VoteChoice) => {
    if (!effectiveTenantId || !syndicId || !meetingId) return;
    setVoting(true);
    try {
      await castResolutionVote(effectiveTenantId, syndicId, meetingId, resolutionId, { lotId, vote });
      message.success(t('Vote enregistré'));
      await refreshMeetingSilently();
    } catch (err: any) {
      message.error(err.response?.data?.error || t('Vote impossible'));
    } finally {
      setVoting(false);
    }
  };

  const groupVote = {
    cast: async (resolutionId: string, lotId: string, vote: VoteChoice) => {
      await castResolutionVote(effectiveTenantId!, syndicId!, meetingId!, resolutionId, { lotId, vote });
    },
    reload: async () => {
      const data = await getMeeting(effectiveTenantId!, syndicId!, meetingId!);
      setMeeting(data);
      return data.resolutions || [];
    }
  };

  const handleStatusChange = async (status: MeetingStatus) => {
    if (!effectiveTenantId || !syndicId || !meetingId) return;
    setChangingStatus(true);
    try {
      await updateMeetingStatus(effectiveTenantId, syndicId, meetingId, status);
      const successMessages: Partial<Record<MeetingStatus, string>> = {
        IN_PROGRESS: t('Séance ouverte'),
        COMPLETED: t('Séance clôturée : les votes sont figés'),
        CANCELLED: t('Assemblée annulée')
      };
      message.success(successMessages[status] || t('Statut mis à jour'));
      await refreshMeetingSilently();
    } catch (err: any) {
      message.error(err.response?.data?.error || t('Changement de statut impossible'));
    } finally {
      setChangingStatus(false);
    }
  };

  const handleAddResolution = async () => {
    if (!effectiveTenantId || !syndicId || !meetingId) return;
    // Anti-réentrance synchrone : un double clic ne lance qu'un seul envoi.
    if (submittingResolutionRef.current) return;
    submittingResolutionRef.current = true;
    setSubmittingResolution(true);
    try {
      let values;
      try {
        values = await resolutionForm.validateFields();
      } catch {
        return; // saisie invalide : les messages sont affichés dans le formulaire
      }
      if (!fmResolution.isVisible('description')) {
        // Champ masqué par l'agence : jamais envoyé.
        const { description: _hidden, ...rest } = values;
        values = rest;
      }
      // La clé suit le contenu : une saisie modifiée après un échec est une nouvelle résolution.
      const fingerprint = JSON.stringify(values);
      if (resolutionFingerprintRef.current !== fingerprint) {
        resolutionKeyRef.current = newIdempotencyKey();
        resolutionFingerprintRef.current = fingerprint;
      }
      try {
        await addMeetingResolution(effectiveTenantId, syndicId, meetingId, values, resolutionKeyRef.current);
        resolutionKeyRef.current = newIdempotencyKey();
        resolutionFingerprintRef.current = null;
        message.success(t('Résolution ajoutée'));
        setOpenResolution(false);
        resolutionForm.resetFields();
        setSelectedMajorityRule(DEFAULT_MAJORITY_RULE);
        await refreshMeetingSilently();
      } catch (err: any) {
        const status = err.response?.status as number | undefined;
        if (status && status >= 400 && status < 500) {
          // Refus définitif du serveur : rien n'a été créé, un nouvel essai est une nouvelle création.
          resolutionKeyRef.current = newIdempotencyKey();
          resolutionFingerprintRef.current = null;
          message.error(err.response?.data?.error || t('Ajout impossible'));
        } else {
          // Coupure, délai dépassé ou 5xx : la résolution a pu être créée. La clé est conservée,
          // un nouveau clic rejoue la même création au lieu d'en ajouter une.
          message.warning(t('La résolution a peut-être été enregistrée, vérifiez la liste.'), 8);
          await refreshMeetingSilently();
        }
      }
    } finally {
      submittingResolutionRef.current = false;
      setSubmittingResolution(false);
    }
  };

  const handleDeleteResolution = async (resolutionId: string) => {
    if (!effectiveTenantId || !syndicId || !meetingId) return;
    setDeletingResolutionId(resolutionId);
    try {
      await deleteMeetingResolution(effectiveTenantId, syndicId, meetingId, resolutionId);
      message.success(t('Résolution supprimée'));
      await refreshMeetingSilently();
    } catch (err: any) {
      message.error(err.response?.data?.error || t('Suppression impossible'));
      if (err.response?.status === 409) await refreshMeetingSilently();
    } finally {
      setDeletingResolutionId(null);
    }
  };

  const openCreateAgendaModal = () => {
    setEditingAgendaId(null);
    agendaForm.setFieldsValue({
      title: '',
      orderIndex: (meeting?.agendaItems?.length || 0) + 1,
      discussionsText: ''
    });
    setOpenAgenda(true);
  };

  const openEditAgendaModal = (item: MeetingAgendaItem) => {
    setEditingAgendaId(item.id);
    agendaForm.setFieldsValue({
      title: item.title,
      orderIndex: item.orderIndex,
      discussionsText: (item.discussions || []).join('\n')
    });
    setOpenAgenda(true);
  };

  const handleSaveAgenda = async () => {
    if (!effectiveTenantId || !syndicId || !meetingId) return;
    let values;
    try {
      values = await agendaForm.validateFields();
    } catch {
      return; // saisie invalide : les messages sont affichés dans le formulaire
    }
    const discussions = String(values.discussionsText || '')
      .split('\n')
      .map((item: string) => item.trim())
      .filter((item: string) => item.length > 0);

    setSavingAgenda(true);
    try {
      if (editingAgendaId) {
        await updateMeetingAgendaItem(effectiveTenantId, syndicId, meetingId, editingAgendaId, {
          title: values.title,
          orderIndex: Number(values.orderIndex),
          ...(fmAgenda.isVisible('discussions') ? { discussions } : {})
        });
      } else {
        await addMeetingAgendaItem(effectiveTenantId, syndicId, meetingId, {
          title: values.title,
          orderIndex: Number(values.orderIndex),
          ...(fmAgenda.isVisible('discussions') ? { discussions } : {})
        });
      }
      message.success(t("Point d'ordre du jour enregistré"));
      setOpenAgenda(false);
      agendaForm.resetFields();
      await refreshMeetingSilently();
    } catch (err: any) {
      message.error(err.response?.data?.error || t("Échec de l'enregistrement du point"));
    } finally {
      setSavingAgenda(false);
    }
  };

  const handleDeleteAgenda = async (agendaItemId: string) => {
    if (!effectiveTenantId || !syndicId || !meetingId) return;
    setDeletingAgendaId(agendaItemId);
    try {
      await deleteMeetingAgendaItem(effectiveTenantId, syndicId, meetingId, agendaItemId);
      message.success(t("Point d'ordre du jour supprimé"));
      await refreshMeetingSilently();
    } catch (err: any) {
      message.error(err.response?.data?.error || t('Suppression impossible'));
    } finally {
      setDeletingAgendaId(null);
    }
  };

  const handleResendConvocation = async () => {
    if (!effectiveTenantId || !syndicId || !meetingId) return;
    // Absent (API plus ancienne) : la convocation est considérée comme déjà envoyée.
    const firstSend = meeting?.convocationSent === false;
    setResendingConvocation(true);
    try {
      const result = await resendMeetingConvocation(effectiveTenantId, syndicId, meetingId);
      const summary = describeConvocation(result);
      if (summary.type === 'warning') message.warning(summary.text);
      else message.success(summary.text);
      await refreshMeetingSilently();
    } catch (err: any) {
      message.error(
        err.response?.data?.error ||
          (firstSend ? t('Envoi des convocations impossible') : t('Renvoi de la convocation impossible'))
      );
    } finally {
      setResendingConvocation(false);
    }
  };

  const handleGenerateMinutes = async () => {
    if (!effectiveTenantId || !syndicId || !meetingId) return;
    setGeneratingMinutes(true);
    try {
      const fallbackName = `compte-rendu-AG-${dayjs(meeting?.scheduledAt).format('YYYY-MM-DD')}.docx`;
      const { blob, filename } = await generateMeetingMinutesDocx(effectiveTenantId, syndicId, meetingId, fallbackName);
      saveBlob(blob, filename);
      message.success(t('Compte rendu téléchargé : {{filename}}', { filename }));
    } catch (err) {
      message.error(await describeDownloadError(err));
    } finally {
      setGeneratingMinutes(false);
    }
  };

  const handleSaveMeetingMeta = async () => {
    if (!effectiveTenantId || !syndicId || !meetingId || !meeting) return;
    let values;
    try {
      values = await meetingMetaForm.validateFields();
    } catch {
      return; // saisie invalide : les messages sont affichés dans le formulaire
    }
    const meetingDate = dayjs(meeting.scheduledAt);
    const startTime = values.startTime
      ? meetingDate
          .hour(values.startTime.hour())
          .minute(values.startTime.minute())
          .second(0)
          .millisecond(0)
          .toISOString()
      : null;
    const endTime = values.endTime
      ? meetingDate.hour(values.endTime.hour()).minute(values.endTime.minute()).second(0).millisecond(0).toISOString()
      : null;

    if (!metaEditable) return;
    setSavingMeetingMeta(true);
    try {
      // Un champ masqué par l'agence n'est pas envoyé (la valeur existante reste inchangée).
      await updateMeeting(effectiveTenantId, syndicId, meetingId, {
        ...(fmInfo.isVisible('startTime') ? { startTime } : {}),
        ...(fmInfo.isVisible('endTime') ? { endTime } : {}),
        ...(fmInfo.isVisible('location') ? { location: values.location?.trim() ? values.location.trim() : null } : {})
      });
      message.success(t('Informations de réunion mises à jour'));
      await refreshMeetingSilently();
    } catch (err: any) {
      message.error(err.response?.data?.error || t('Mise à jour impossible'));
    } finally {
      setSavingMeetingMeta(false);
    }
  };

  /** Prochaine action évidente, déduite du statut et de l'état de la convocation (aucune règle nouvelle). */
  function describeNextStep(): { step: string; text: string; action?: { label: string; onClick: () => void } } | null {
    if (!meeting) return null;
    const agendaTotal = (meeting.agendaItems || []).length;
    if (meeting.status === 'PLANNED') {
      if (agendaTotal === 0) {
        return {
          step: t('Étape 1 sur 4 · Préparer'),
          text: t("Saisissez l'ordre du jour : il sera joint aux convocations."),
          action: { label: t("Saisir l'ordre du jour"), onClick: openCreateAgendaModal }
        };
      }
      if (meeting.convocationSent === false) {
        return {
          step: t('Étape 2 sur 4 · Convoquer'),
          text: t(
            "L'ordre du jour est prêt : envoyez les convocations aux copropriétaires (bouton « Envoyer les convocations »)."
          )
        };
      }
      return {
        step: t('Étape 3 sur 4 · Tenir la séance'),
        text: t(
          'Convocations envoyées. Enregistrez les procurations reçues, puis ouvrez la séance le jour de l’assemblée.'
        )
      };
    }
    if (meeting.status === 'IN_PROGRESS') {
      return {
        step: t('Étape 3 sur 4 · Tenir la séance'),
        text: t('Séance en cours : ouvrez chaque vote, enregistrez les voix, puis clôturez la séance.')
      };
    }
    if (meeting.status === 'COMPLETED') {
      return {
        step: t('Étape 4 sur 4 · Procès-verbal'),
        text: t('Séance clôturée. Générez le compte rendu (PV) pour le diffuser.'),
        action: { label: t('Générer compte rendu Word'), onClick: () => void handleGenerateMinutes() }
      };
    }
    return null;
  }

  if (loading) {
    return (
      <>
        <div style={{ minHeight: 300, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Spin size="large" />
        </div>
      </>
    );
  }

  if (error || !meeting) {
    return (
      <>
        <Alert
          type="error"
          message={error || t('Assemblée introuvable')}
          showIcon
          action={
            <Button size="small" onClick={() => void loadMeeting()}>
              {t('Réessayer')}
            </Button>
          }
        />
      </>
    );
  }

  const frozen = isMeetingFrozen(meeting.status);
  const meetingLots = (meeting.syndicate?.lots || []) as MeetingLot[];
  const convocationSent = meeting.convocationSent !== false;
  const agendaCount = (meeting.agendaItems || []).length;
  const nextStep = describeNextStep();

  return (
    <>
      <Space direction="vertical" size="large" style={{ width: '100%' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
          <Space direction="vertical" size={4}>
            <Button
              icon={<ArrowLeftOutlined />}
              onClick={() => navigate(`/tenant/${effectiveTenantId}/syndics/${syndicId}/assemblees`)}
            >
              {t('Retour aux assemblées')}
            </Button>
            <Space wrap>
              <Title level={2} style={{ margin: 0 }}>
                {t('Détail assemblée générale')}
              </Title>
              <Tag color={meetingStatusColors[meeting.status]}>{meetingStatusLabels[meeting.status]}</Tag>
              <HelpButton helpId="syndic.assemblees.detail.statuts" />
            </Space>
            <Paragraph type="secondary" style={{ marginBottom: 0 }}>
              {t('Date :')} {dayjs(meeting.scheduledAt).format('DD/MM/YYYY HH:mm')} {t('| Type:')}{' '}
              {t(meetingTypeLabels[meeting.type] ?? meeting.type)}
            </Paragraph>
            {metaEditable ? (
              <Form form={meetingMetaForm} layout="inline" disabled={frozen}>
                {fmInfo.isVisible('startTime') && (
                  <Form.Item
                    label={t('Heure début')}
                    name="startTime"
                    rules={[
                      {
                        required: fmInfo.isRequired('startTime', false),
                        message: t("L'heure de début est obligatoire")
                      }
                    ]}
                  >
                    <TimePicker format="HH:mm" minuteStep={5} allowClear disabled={frozen} />
                  </Form.Item>
                )}
                {fmInfo.isVisible('endTime') && (
                  <Form.Item
                    label={t('Heure fin')}
                    name="endTime"
                    rules={[
                      { required: fmInfo.isRequired('endTime', false), message: t("L'heure de fin est obligatoire") }
                    ]}
                  >
                    <TimePicker format="HH:mm" minuteStep={5} allowClear disabled={frozen} />
                  </Form.Item>
                )}
                {fmInfo.isVisible('location') && (
                  <Form.Item
                    label={t('Lieu')}
                    name="location"
                    rules={[
                      {
                        required: fmInfo.isRequired('location', false),
                        whitespace: true,
                        message: t('Le lieu est obligatoire')
                      }
                    ]}
                  >
                    <Input placeholder={t("Lieu de l'assemblée")} style={{ minWidth: 240 }} disabled={frozen} />
                  </Form.Item>
                )}
                <Form.Item>
                  {frozen ? (
                    <Tooltip title={meetingFrozenReason(meeting.status)}>
                      <Button disabled>{t('Enregistrer')}</Button>
                    </Tooltip>
                  ) : (
                    <Button onClick={() => void handleSaveMeetingMeta()} loading={savingMeetingMeta}>
                      {t('Enregistrer')}
                    </Button>
                  )}
                </Form.Item>
              </Form>
            ) : null}
          </Space>
          <Space wrap align="start">
            <MeetingStatusActions status={meeting.status} onChange={handleStatusChange} loading={changingStatus} />
            <Button
              icon={<DownloadOutlined />}
              onClick={() => void handleGenerateMinutes()}
              loading={generatingMinutes}
            >
              {t('Générer compte rendu Word')}
            </Button>
            <MeetingConvocationWord
              tenantId={effectiveTenantId || ''}
              syndicId={syndicId || ''}
              meetingId={meeting.id}
              lots={meetingLots}
            />
            {meeting.status === 'PLANNED' ? (
              <Popconfirm
                title={convocationSent ? t('Renvoyer la convocation ?') : t('Envoyer les convocations ?')}
                description={
                  agendaCount > 0
                    ? t("{{count}} point(s) à l'ordre du jour sera/seront envoyé(s) dans la convocation.", {
                        count: agendaCount
                      })
                    : t("Aucun point n'est inscrit à l'ordre du jour : les convocations partiront sans ordre du jour.")
                }
                okText={convocationSent ? t('Renvoyer') : t('Envoyer')}
                cancelText={t('Annuler')}
                onConfirm={() => handleResendConvocation()}
              >
                <Button loading={resendingConvocation} {...helpAnchor('ag-convocation')}>
                  {convocationSent ? t('Renvoyer la convocation') : t('Envoyer les convocations')}
                </Button>
              </Popconfirm>
            ) : null}
            <HelpButton helpId="syndic.assemblees.detail.convocation" />
            {frozen ? null : (
              <Button
                type="primary"
                icon={<PlusOutlined />}
                disabled={submittingResolution}
                {...helpAnchor('ag-resolution')}
                onClick={() => setOpenResolution(true)}
              >
                {t('Ajouter une résolution')}
              </Button>
            )}
          </Space>
        </div>

        {nextStep ? (
          <Alert
            type="info"
            showIcon
            role="status"
            message={nextStep.step}
            description={nextStep.text}
            action={
              nextStep.action ? (
                <Button size="small" type="primary" onClick={nextStep.action.onClick}>
                  {nextStep.action.label}
                </Button>
              ) : null
            }
          />
        ) : null}

        {meeting.status === 'CANCELLED' ? null : (
          <Card title={<HelpSectionTitle title={t('En direct')} helpId="syndic.assemblees.detail.direct" />}>
            <MeetingLiveConsole
              tenantId={effectiveTenantId || ''}
              syndicId={syndicId || ''}
              meetingId={meeting.id}
              meetingStatus={meeting.status}
              videoConferenceUrl={meeting.videoConferenceUrl}
              refreshKey={meeting.updatedAt}
              proxies={meeting.proxies}
              onMeetingChanged={refreshMeetingSilently}
              onLiveChanged={refreshMeetingSilently}
            />
          </Card>
        )}

        <VoteBoard
          quorum={meeting.quorum || 0}
          resolutions={meeting.resolutions || []}
          attendance={meeting.attendance}
          frozen={frozen}
          onDeleteResolution={frozen ? undefined : handleDeleteResolution}
          deletingResolutionId={deletingResolutionId}
        />

        <MeetingProxies
          tenantId={effectiveTenantId || ''}
          syndicId={syndicId || ''}
          meetingId={meeting.id}
          proxies={meeting.proxies || []}
          lots={meetingLots}
          readOnly={frozen}
          onChanged={refreshMeetingSilently}
        />

        <Card
          {...helpAnchor('ag-ordre-du-jour')}
          title={<HelpSectionTitle title={t('Ordre du jour')} helpId="syndic.assemblees.detail.ordre-du-jour" />}
          extra={
            frozen ? (
              <Tooltip title={meetingFrozenReason(meeting.status)}>
                <Button size="small" type="primary" icon={<PlusOutlined />} disabled>
                  {t('Ajouter un point')}
                </Button>
              </Tooltip>
            ) : (
              <Button size="small" type="primary" icon={<PlusOutlined />} onClick={openCreateAgendaModal}>
                {t('Ajouter un point')}
              </Button>
            )
          }
        >
          <Space direction="vertical" size="middle" style={{ width: '100%' }}>
            {(meeting.agendaItems || []).length === 0 ? (
              <Text type="secondary">{t("Aucun point d'ordre du jour enregistré.")}</Text>
            ) : (
              (meeting.agendaItems || [])
                .slice()
                .sort((a, b) => a.orderIndex - b.orderIndex)
                .map(item => (
                  <Card
                    key={item.id}
                    size="small"
                    title={`${item.orderIndex}. ${item.title}`}
                    extra={
                      <Space>
                        {frozen ? (
                          <Tooltip title={meetingFrozenReason(meeting.status)}>
                            <Button size="small" icon={<EditOutlined />} disabled>
                              {t('Modifier')}
                            </Button>
                          </Tooltip>
                        ) : (
                          <Button size="small" icon={<EditOutlined />} onClick={() => openEditAgendaModal(item)}>
                            {t('Modifier')}
                          </Button>
                        )}
                        {frozen ? (
                          <Tooltip title={meetingFrozenReason(meeting.status)}>
                            <Button size="small" danger icon={<DeleteOutlined />} disabled>
                              {t('Supprimer')}
                            </Button>
                          </Tooltip>
                        ) : (
                          <Popconfirm
                            title={t("Supprimer ce point de l'ordre du jour ?")}
                            description={t(
                              '« {{title}} » sera retiré de l’ordre du jour. Cette action est définitive.',
                              {
                                title: item.title
                              }
                            )}
                            okText={t('Supprimer')}
                            cancelText={t('Annuler')}
                            okButtonProps={{ danger: true }}
                            onConfirm={() => handleDeleteAgenda(item.id)}
                          >
                            <Button
                              size="small"
                              danger
                              icon={<DeleteOutlined />}
                              loading={deletingAgendaId === item.id}
                            >
                              {t('Supprimer')}
                            </Button>
                          </Popconfirm>
                        )}
                      </Space>
                    }
                  >
                    <Space direction="vertical" size={4}>
                      {(item.discussions || []).length === 0 ? (
                        <Text type="secondary">{t('Aucune discussion renseignée.')}</Text>
                      ) : (
                        (item.discussions || []).map((discussion, index) => (
                          <Text key={`${item.id}-${index}`}>- {discussion}</Text>
                        ))
                      )}
                    </Space>
                  </Card>
                ))
            )}
          </Space>
        </Card>

        <Card
          id={MANUAL_VOTE_ANCHOR_ID}
          {...helpAnchor('ag-vote')}
          title={<HelpSectionTitle title={t('Ordre du jour et votes')} helpId="syndic.assemblees.detail.vote" />}
        >
          <MeetingAgenda
            resolutions={meeting.resolutions || []}
            lots={meetingLots}
            onVote={handleVote}
            groupVote={groupVote}
            voting={voting}
            proxies={meeting.proxies || []}
            readOnly={frozen}
            readOnlyReason={
              meeting.status === 'CANCELLED'
                ? t('Assemblée annulée : aucun vote possible.')
                : t('Séance clôturée : les votes sont figés.')
            }
          />
        </Card>
      </Space>

      <Modal
        title={<HelpSectionTitle title={t('Ajouter une résolution')} helpId="syndic.assemblees.detail.resolution" />}
        open={openResolution}
        onCancel={() => {
          if (!submittingResolution) setOpenResolution(false);
        }}
        onOk={() => void handleAddResolution()}
        okText={t('Ajouter')}
        cancelText={t('Annuler')}
        confirmLoading={submittingResolution}
        okButtonProps={{ disabled: submittingResolution }}
        cancelButtonProps={{ disabled: submittingResolution }}
        maskClosable={!submittingResolution}
        closable={!submittingResolution}
        keyboard={!submittingResolution}
      >
        <Form form={resolutionForm} layout="vertical">
          <Form.Item
            label={t('Titre')}
            name="title"
            rules={[{ required: true, message: t('Le titre est obligatoire') }]}
          >
            <Input autoFocus />
          </Form.Item>
          {fmResolution.isVisible('description') && (
            <Form.Item
              label={t('Description')}
              name="description"
              rules={[
                {
                  required: fmResolution.isRequired('description', false),
                  whitespace: true,
                  message: t('La description est obligatoire')
                }
              ]}
            >
              <Input.TextArea rows={4} />
            </Form.Item>
          )}
          <Form.Item
            label={t('Règle de majorité')}
            name="majorityRule"
            initialValue={DEFAULT_MAJORITY_RULE}
            extra={majorityRuleHint(selectedMajorityRule)}
          >
            <Select<MajorityRule> options={majorityRuleOptions()} onChange={value => setSelectedMajorityRule(value)} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={editingAgendaId ? t("Modifier le point d'ordre du jour") : t("Ajouter un point d'ordre du jour")}
        open={openAgenda}
        onCancel={() => setOpenAgenda(false)}
        onOk={() => void handleSaveAgenda()}
        okText={t('Enregistrer')}
        cancelText={t('Annuler')}
        confirmLoading={savingAgenda}
        okButtonProps={{ disabled: savingAgenda }}
      >
        <Form form={agendaForm} layout="vertical">
          <Form.Item
            label={t('Titre du point')}
            name="title"
            rules={[{ required: true, message: t('Le titre est obligatoire') }]}
          >
            <Input autoFocus />
          </Form.Item>
          <Form.Item
            label={t('Ordre')}
            name="orderIndex"
            rules={[{ required: true, message: t("L'ordre est obligatoire") }]}
          >
            <Input type="number" min={1} />
          </Form.Item>
          {fmAgenda.isVisible('discussions') && (
            <Form.Item
              label={t('Discussions (une ligne par discussion)')}
              name="discussionsText"
              rules={[
                {
                  required: fmAgenda.isRequired('discussions', false),
                  whitespace: true,
                  message: t('Les discussions sont obligatoires')
                }
              ]}
            >
              <Input.TextArea rows={6} />
            </Form.Item>
          )}
        </Form>
      </Modal>
    </>
  );
};
