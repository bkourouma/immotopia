import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LeaseNoticesTab } from '../../components/rental/lease-endings/LeaseNoticesTab';
import type { Notice } from '../../services/lease-notices-service';

/** Onglet « Congés et préavis » du bail (spec 053, lot 2). */

const listLeaseNotices = vi.fn();
const notifyNotice = vi.fn();
const contestNotice = vi.fn();
const withdrawNotice = vi.fn();
const makeNoticeEffective = vi.fn();
const getLeaseEndingTerms = vi.fn();
const panelProps = vi.fn();

vi.mock('../../services/lease-notices-service', () => ({
  listLeaseNotices: (...a: unknown[]) => listLeaseNotices(...a),
  notifyNotice: (...a: unknown[]) => notifyNotice(...a),
  contestNotice: (...a: unknown[]) => contestNotice(...a),
  withdrawNotice: (...a: unknown[]) => withdrawNotice(...a),
  makeNoticeEffective: (...a: unknown[]) => makeNoticeEffective(...a)
}));
vi.mock('../../services/lease-endings-service', () => ({
  getLeaseEndingTerms: (...a: unknown[]) => getLeaseEndingTerms(...a)
}));
vi.mock('../../components/rental/lease-endings/NoticeFormModal', () => ({
  NoticeFormModal: () => <div data-testid="notice-form-modal" />,
  noticeKindLabel: (k: string) => `Nature ${k}`,
  noticeReasonLabel: (r: string) => `Motif ${r}`,
  noticeDeliveryLabel: (d: string | null) => (d ? `Remise ${d}` : '—'),
  describeWarning: (w: { code: string; legalRef: string | null }) => `Avertissement ${w.code} ${w.legalRef ?? ''}`
}));
vi.mock('../../components/rental/lease-endings/NoticeTimeline', () => ({
  NoticeTimeline: () => <div data-testid="timeline" />,
  noticeStatusLabel: (s: string) => `Statut ${s}`,
  noticeStatusColor: () => 'blue'
}));
vi.mock('../../components/rental/lease-endings/LeaseAttachmentsPanel', () => ({
  LeaseAttachmentsPanel: (props: unknown) => {
    panelProps(props);
    return <div data-testid="attachments-panel" />;
  }
}));
vi.mock('../../components/rental/lease-endings/GenerateLeaseDocumentButton', () => ({
  GenerateLeaseDocumentButton: (p: { label?: string; docType: string; disabled?: boolean; source?: object }) => (
    <button disabled={p.disabled} data-testid={`generate-${p.docType}`} data-source={JSON.stringify(p.source ?? {})}>
      {p.label ?? p.docType}
    </button>
  )
}));

const OPTS = { timeout: 8000 };
const user = () => userEvent.setup({ delay: null });

function notice(over: Partial<Notice> = {}): Notice {
  return {
    id: 'n1',
    leaseId: 'l1',
    lease: {} as Notice['lease'],
    kind: 'LANDLORD_NOTICE',
    reason: 'REPOSSESSION_FOR_OCCUPATION',
    requestedEffectiveDate: '2027-03-01',
    status: 'DRAFT',
    origin: 'AGENCY',
    effectiveDate: '2027-03-01',
    isLate: false,
    contestationDeadline: null,
    occupyByDate: null,
    warnings: [],
    referenceVersion: 'v1',
    notifiedAt: null,
    contestedAt: null,
    contestNote: null,
    withdrawnAt: null,
    withdrawnReason: null,
    effectiveAt: null,
    terminationEventId: null,
    exitId: null,
    documents: [],
    createdBy: null,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...over
  };
}

function mount(readOnly = false) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AntApp>
        <LeaseNoticesTab tenantId="a1" leaseId="l1" readOnly={readOnly} />
      </AntApp>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  getLeaseEndingTerms.mockResolvedValue({ leaseType: 'HABITATION' });
});

describe('LeaseNoticesTab', () => {
  it('affiche le chargement puis la liste, le plus récent d’abord', async () => {
    listLeaseNotices.mockResolvedValue([
      notice({ id: 'old', kind: 'TENANT_NOTICE', createdAt: '2026-01-01T00:00:00.000Z' }),
      notice({ id: 'new', kind: 'LANDLORD_NOTICE', createdAt: '2026-12-01T00:00:00.000Z' })
    ]);
    mount();
    expect(screen.getByRole('status')).toBeInTheDocument();
    await screen.findByTestId('notice-new', undefined, OPTS);
    const items = screen.getAllByTestId(/^notice-/);
    expect(items[0]).toHaveTextContent('Nature LANDLORD_NOTICE');
    expect(items[1]).toHaveTextContent('Nature TENANT_NOTICE');
    expect(listLeaseNotices).toHaveBeenCalledWith('a1', 'l1');
  });

  it('affiche l’état vide', async () => {
    listLeaseNotices.mockResolvedValue([]);
    mount();
    expect(
      await screen.findByText(/Aucun congé ni préavis enregistré pour ce bail/, undefined, OPTS)
    ).toBeInTheDocument();
  });

  it('signale un congé tardif et cite l’article', async () => {
    listLeaseNotices.mockResolvedValue([
      notice({
        isLate: true,
        effectiveDate: null,
        warnings: [{ code: 'LATE_NOTICE', legalRef: 'article 437', params: {} }]
      })
    ]);
    mount();
    expect(await screen.findByText('Tardif', undefined, OPTS)).toBeInTheDocument();
    expect(screen.getByText(/Avertissement LATE_NOTICE article 437/)).toBeInTheDocument();
    expect(screen.getByText(/Aucune : le bail sera reconduit/)).toBeInTheDocument();
  });

  it('propose les actions selon le statut', async () => {
    listLeaseNotices.mockResolvedValue([
      notice({ id: 'a', status: 'DRAFT', createdAt: '2026-12-05T00:00:00Z' }),
      notice({ id: 'b', status: 'NOTIFIED', createdAt: '2026-12-04T00:00:00Z' }),
      notice({ id: 'c', status: 'EFFECTIVE', createdAt: '2026-12-03T00:00:00Z' })
    ]);
    mount();
    const draft = await screen.findByTestId('notice-a', undefined, OPTS);
    expect(within(draft).getByRole('button', { name: 'Notifier' })).toBeInTheDocument();
    expect(within(draft).getByRole('button', { name: 'Modifier' })).toBeInTheDocument();
    const notified = screen.getByTestId('notice-b');
    expect(within(notified).getByRole('button', { name: 'Enregistrer une contestation' })).toBeInTheDocument();
    expect(within(notified).getByRole('button', { name: 'Rendre effectif' })).toBeInTheDocument();
    const effective = screen.getByTestId('notice-c');
    for (const name of ['Notifier', 'Modifier', 'Rendre effectif', 'Retirer', 'Enregistrer une contestation']) {
      expect(within(effective).queryByRole('button', { name })).not.toBeInTheDocument();
    }
  });

  it('masque toute action et la création en lecture seule', async () => {
    listLeaseNotices.mockResolvedValue([notice({ status: 'NOTIFIED' })]);
    mount(true);
    await screen.findByTestId('notice-n1', undefined, OPTS);
    expect(screen.queryByRole('button', { name: /Nouveau congé ou préavis/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Rendre effectif' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retirer' })).not.toBeInTheDocument();
  });

  it('rend effectif avec ouverture du dossier de sortie par défaut', async () => {
    listLeaseNotices.mockResolvedValue([notice({ status: 'NOTIFIED' })]);
    makeNoticeEffective.mockResolvedValue({ notice: notice({ status: 'EFFECTIVE' }), exitId: 'x1' });
    mount();
    const u = user();
    await u.click(await screen.findByRole('button', { name: 'Rendre effectif' }, OPTS));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('checkbox', { name: /Ouvrir le dossier de sortie/ })).toBeChecked();
    await u.click(within(dialog).getByRole('button', { name: 'Rendre effectif' }));
    await waitFor(() => expect(makeNoticeEffective).toHaveBeenCalledTimes(1), OPTS);
    expect(makeNoticeEffective).toHaveBeenCalledWith('a1', 'n1', { effectiveDate: '2027-03-01', openExit: true });
  });

  it('exige un motif pour retirer', async () => {
    listLeaseNotices.mockResolvedValue([notice({ status: 'DRAFT' })]);
    withdrawNotice.mockResolvedValue(notice({ status: 'WITHDRAWN' }));
    mount();
    const u = user();
    await u.click(await screen.findByRole('button', { name: 'Retirer' }, OPTS));
    const dialog = await screen.findByRole('dialog');
    await u.click(within(dialog).getByRole('button', { name: 'Retirer' }));
    expect(await screen.findByText('Indiquez le motif du retrait.', undefined, OPTS)).toBeInTheDocument();
    expect(withdrawNotice).not.toHaveBeenCalled();
    await u.type(within(dialog).getByRole('textbox'), 'Erreur de saisie');
    await u.click(within(dialog).getByRole('button', { name: 'Retirer' }));
    await waitFor(() => expect(withdrawNotice).toHaveBeenCalledWith('a1', 'n1', { reason: 'Erreur de saisie' }), OPTS);
  });

  it('affiche un message de droit manquant sur 403', async () => {
    listLeaseNotices.mockRejectedValue({ response: { status: 403 } });
    mount();
    expect(
      await screen.findByText(/Vous n'avez pas le droit de consulter les congés/, undefined, OPTS)
    ).toBeInTheDocument();
  });

  it('monte le panneau de pièces seulement à l’ouverture, avec le noticeId', async () => {
    listLeaseNotices.mockResolvedValue([notice({ id: 'n9' })]);
    mount();
    const u = user();
    const card = await screen.findByTestId('notice-n9', undefined, OPTS);
    expect(screen.queryByTestId('attachments-panel')).not.toBeInTheDocument();
    await u.click(within(card).getByRole('button', { name: 'Afficher le détail' }));
    expect(await screen.findByTestId('attachments-panel')).toBeInTheDocument();
    expect(panelProps).toHaveBeenCalledWith(expect.objectContaining({ context: { noticeId: 'n9' }, leaseId: 'l1' }));
    expect(screen.getByRole('button', { name: 'Congé pour reprise' })).toBeInTheDocument();
    expect(screen.getByTestId('timeline')).toBeInTheDocument();
  });

  it('les documents d’un congé envoient le congé (noticeId) comme source', async () => {
    listLeaseNotices.mockResolvedValue([notice({ id: 'n9', kind: 'TERMINATION_REQUEST', reason: null })]);
    mount();
    const card = await screen.findByTestId('notice-n9', undefined, OPTS);
    await user().click(within(card).getByRole('button', { name: 'Afficher le détail' }));
    const button = await screen.findByTestId('generate-TERMINATION_REQUEST_LETTER');
    expect(JSON.parse(button.getAttribute('data-source') as string)).toEqual({ noticeId: 'n9' });
  });

  it('rend effectif une réponse de renouvellement tardive sans date', async () => {
    listLeaseNotices.mockResolvedValue([
      notice({ kind: 'RENEWAL_RESPONSE', reason: null, status: 'NOTIFIED', isLate: true, effectiveDate: null })
    ]);
    makeNoticeEffective.mockResolvedValue({ notice: notice({ status: 'EFFECTIVE' }), exitId: null });
    mount();
    const u = user();
    await u.click(await screen.findByRole('button', { name: 'Rendre effectif' }, OPTS));
    const dialog = await screen.findByRole('dialog');
    await u.click(within(dialog).getByRole('button', { name: 'Rendre effectif' }));
    await waitFor(() => expect(makeNoticeEffective).toHaveBeenCalledTimes(1), OPTS);
    expect(makeNoticeEffective).toHaveBeenCalledWith('a1', 'n1', {});
    expect(screen.queryByText("Indiquez la date d'effet.")).not.toBeInTheDocument();
  });

  it('bloque un congé de bailleur tardif sans date d’effet', async () => {
    listLeaseNotices.mockResolvedValue([
      notice({ kind: 'LANDLORD_NOTICE', status: 'NOTIFIED', isLate: true, effectiveDate: null })
    ]);
    mount();
    const u = user();
    await u.click(await screen.findByRole('button', { name: 'Rendre effectif' }, OPTS));
    const dialog = await screen.findByRole('dialog');
    await u.click(within(dialog).getByRole('button', { name: 'Rendre effectif' }));
    expect(await screen.findByText("Indiquez la date d'effet.", undefined, OPTS)).toBeInTheDocument();
    expect(makeNoticeEffective).not.toHaveBeenCalled();
  });
});
