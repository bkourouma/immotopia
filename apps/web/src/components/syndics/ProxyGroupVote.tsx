import React, { useState } from 'react';
import { Alert, Button, Modal, Radio, Select, Space, Typography } from 'antd';
import { MeetingLot, MeetingProxy, MeetingResolution, VoteChoice } from '../../types/syndic-types';
import { contactName, proxyForLot, voterNames } from './meeting-governance';
import { formatLotLabel } from '../../utils/syndic-lot-label';
import { t } from '../../i18n/t';

const { Text } = Typography;

export interface GroupVoteActions {
  /** Vote d'un lot par la route unitaire ; rejette en cas de refus. */
  cast: (resolutionId: string, lotId: string, vote: VoteChoice) => Promise<void>;
  /** Relit l'assemblee et rend les resolutions a jour. */
  reload: () => Promise<MeetingResolution[]>;
}

interface ProxyGroupVoteProps extends GroupVoteActions {
  resolution: MeetingResolution;
  lots: MeetingLot[];
  proxies: MeetingProxy[];
}

interface LotOutcome {
  lotId: string;
  error: string | null;
}

/** Le vote emis par le coproprietaire lui-meme n'est pas remplace par son mandataire. */
const votedInPerson = (resolution: MeetingResolution, lotId: string) =>
  (resolution.votes || []).some(vote => vote.lotId === lotId && vote.source === 'CO_OWNER');

export const ProxyGroupVote: React.FC<ProxyGroupVoteProps> = ({ resolution, lots, proxies, cast, reload }) => {
  const [open, setOpen] = useState(false);
  const [representativeId, setRepresentativeId] = useState<string>();
  const [choice, setChoice] = useState<VoteChoice>();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcomes, setOutcomes] = useState<LotOutcome[] | null>(null);

  const voteLabels: Record<VoteChoice, string> = {
    FOR: t('Pour'),
    AGAINST: t('Contre'),
    ABSTAIN: t('Abstention')
  };

  const representatives = Array.from(
    new Map(proxies.map(proxy => [proxy.representativeContactId, contactName(proxy.representative)])).entries()
  ).map(([value, label]) => ({ value, label }));
  const ownProxies = proxies.filter(proxy => proxy.representativeContactId === representativeId);
  const represented = lots.filter(lot => proxyForLot(lot, ownProxies));
  const eligible = represented.filter(lot => !votedInPerson(resolution, lot.id));
  const lotName = (lot: MeetingLot) => `${formatLotLabel(lot, undefined, { withShares: true })} — ${voterNames(lot)}`;

  const openModal = () => {
    setRepresentativeId(undefined);
    setChoice(undefined);
    setError(null);
    setOutcomes(null);
    setOpen(true);
  };

  const handleConfirm = async () => {
    if (!choice || eligible.length === 0) return;
    setSending(true);
    setError(null);
    // Relecture avant envoi : un coproprietaire a pu voter depuis l'affichage.
    let fresh: MeetingResolution;
    try {
      const found = (await reload()).find(item => item.id === resolution.id);
      if (!found) throw new Error('missing');
      fresh = found;
    } catch {
      setError(t("Impossible de vérifier les votes déjà enregistrés : aucun vote n'a été envoyé."));
      setSending(false);
      return;
    }
    const results: LotOutcome[] = [];
    for (const lot of eligible) {
      if (votedInPerson(fresh, lot.id)) {
        results.push({ lotId: lot.id, error: t('Le copropriétaire a déjà voté lui-même.') });
        continue;
      }
      try {
        await cast(resolution.id, lot.id, choice);
        results.push({ lotId: lot.id, error: null });
      } catch (err: any) {
        results.push({ lotId: lot.id, error: err.response?.data?.error || t('Vote impossible') });
      }
    }
    setOutcomes(results);
    setSending(false);
    try {
      await reload();
    } catch {
      // Les resultats lot par lot restent affiches.
    }
  };

  const describeLot = (lot: MeetingLot) => {
    if (votedInPerson(resolution, lot.id)) return t('exclu : le copropriétaire a déjà voté lui-même');
    const current = (resolution.votes || []).find(vote => vote.lotId === lot.id);
    return current
      ? t('vote actuel « {{vote}} », qui sera remplacé', { vote: voteLabels[current.vote] })
      : t('pas encore voté');
  };

  const failures = outcomes?.filter(outcome => outcome.error).length ?? 0;

  return (
    <>
      <Button size="small" onClick={openModal}>
        {t('Vote groupé par mandataire')}
      </Button>
      <Modal
        title={`${t('Vote groupé par mandataire')} : ${resolution.title}`}
        open={open}
        onCancel={() => {
          if (!sending) setOpen(false);
        }}
        footer={
          outcomes ? (
            <Button onClick={() => setOpen(false)}>{t('Fermer')}</Button>
          ) : (
            <Space>
              <Button onClick={() => setOpen(false)} disabled={sending}>
                {t('Annuler')}
              </Button>
              <Button
                type="primary"
                loading={sending}
                disabled={!choice || eligible.length === 0}
                onClick={() => void handleConfirm()}
              >
                {t('Confirmer le vote de {{count}} lot(s)', { count: eligible.length })}
              </Button>
            </Space>
          )
        }
      >
        <Space direction="vertical" size="middle" style={{ width: '100%' }}>
          {error ? <Alert type="error" showIcon message={error} /> : null}
          {outcomes ? (
            <>
              <Alert
                type={failures ? 'warning' : 'success'}
                showIcon
                message={t('{{success}} vote(s) enregistré(s), {{failures}} échec(s).', {
                  success: outcomes.length - failures,
                  failures
                })}
              />
              <ul>
                {outcomes.map(outcome => {
                  const lot = lots.find(item => item.id === outcome.lotId);
                  return (
                    <li key={outcome.lotId}>
                      {lot ? lotName(lot) : outcome.lotId} :{' '}
                      <Text type={outcome.error ? 'danger' : 'success'}>{outcome.error ?? t('Vote enregistré')}</Text>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : (
            <>
              <Select
                style={{ width: '100%' }}
                aria-label={t('Mandataire')}
                placeholder={t('Mandataire')}
                showSearch
                optionFilterProp="label"
                options={representatives}
                value={representativeId}
                onChange={setRepresentativeId}
                disabled={sending}
              />
              <Radio.Group value={choice} onChange={event => setChoice(event.target.value)} disabled={sending}>
                <Radio value="FOR">{voteLabels.FOR}</Radio>
                <Radio value="AGAINST">{voteLabels.AGAINST}</Radio>
                <Radio value="ABSTAIN">{voteLabels.ABSTAIN}</Radio>
              </Radio.Group>
              {representativeId ? (
                <>
                  <Text strong>{t('Récapitulatif')}</Text>
                  {represented.length === 0 ? (
                    <Text type="secondary">{t('Aucun lot représenté par ce mandataire.')}</Text>
                  ) : (
                    <ul>
                      {represented.map(lot => (
                        <li key={lot.id}>
                          {lotName(lot)} : <Text type="secondary">{describeLot(lot)}</Text>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              ) : null}
            </>
          )}
        </Space>
      </Modal>
    </>
  );
};
