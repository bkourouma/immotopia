import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HistoryTab } from '../../components/document-generator/HistoryTab';
import type { DocumentTypeDef, GeneratedDocumentRow, HistoryPage } from '../../types/document-generator';

/** Générateur de documents, onglet « Historique » : liste, téléchargement, annulation. */

const listHistory = vi.fn();
const downloadGeneratedDocument = vi.fn();
const voidGeneratedDocument = vi.fn();
const saveBlob = vi.fn();

vi.mock('../../services/document-generator-service', () => ({
  listHistory: (...a: unknown[]) => listHistory(...a),
  downloadGeneratedDocument: (...a: unknown[]) => downloadGeneratedDocument(...a),
  voidGeneratedDocument: (...a: unknown[]) => voidGeneratedDocument(...a)
}));

vi.mock('../../utils/save-blob', () => ({
  saveBlob: (...a: unknown[]) => saveBlob(...a),
  filenameFromDisposition: (_h: unknown, fallback: string) => fallback
}));

vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({ screens: {}, active: 'lg', isMobile: false, isTablet: false, isDesktop: true })
}));

const TYPES = [
  { key: 'lease-habitation', label: 'Bail d’habitation' },
  { key: 'intervention-sheet', label: 'Fiche d’intervention' }
] as unknown as DocumentTypeDef[];

function row(overrides: Partial<GeneratedDocumentRow> = {}): GeneratedDocumentRow {
  return {
    id: 'doc-1',
    number: 'DOC-2026-0001',
    typeKey: 'lease-habitation',
    categoryKey: 'locatif',
    title: 'Bail Villa Cocody',
    format: 'pdf',
    status: 'FINAL',
    propertyId: 'p1',
    propertyLabel: 'Villa Cocody',
    canVoid: true,
    createdAt: '2026-12-10T09:30:00.000Z',
    createdByName: 'Awa Koné',
    ...overrides
  };
}

function page(items: GeneratedDocumentRow[]): HistoryPage {
  return { items, total: items.length, page: 1, pageSize: 10 };
}

function mount() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(
    <QueryClientProvider client={queryClient}>
      <App>
        <HistoryTab tenantId="t1" types={TYPES} />
      </App>
    </QueryClientProvider>
  );
}

describe('HistoryTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('affiche la liste des documents générés', async () => {
    listHistory.mockResolvedValue(
      page([
        row(),
        row({
          id: 'doc-2',
          number: 'DOC-2026-0002',
          title: 'Fiche chantier',
          typeKey: 'inconnu',
          propertyLabel: null,
          createdByName: null
        })
      ])
    );
    mount();

    expect(await screen.findByText('DOC-2026-0001')).toBeInTheDocument();
    expect(screen.getByText('Bail d’habitation')).toBeInTheDocument();
    expect(screen.getByText('Bail Villa Cocody')).toBeInTheDocument();
    expect(screen.getByText('Villa Cocody')).toBeInTheDocument();
    expect(screen.getByText('Awa Koné')).toBeInTheDocument();
    // Type inconnu : la clé brute ; bien et auteur absents : un tiret.
    expect(screen.getByText('inconnu')).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(2);
    expect(listHistory).toHaveBeenCalledWith('t1', expect.objectContaining({ page: 1, pageSize: 10 }));
  });

  it('télécharge le document puis l’enregistre', async () => {
    const blob = new Blob(['pdf']);
    listHistory.mockResolvedValue(page([row()]));
    downloadGeneratedDocument.mockResolvedValue({ blob, filename: 'bail.pdf' });
    mount();

    await userEvent.click(await screen.findByRole('button', { name: /Télécharger le document DOC-2026-0001/ }));

    await waitFor(() => expect(saveBlob).toHaveBeenCalledWith(blob, 'bail.pdf'));
    expect(downloadGeneratedDocument).toHaveBeenCalledWith('t1', 'doc-1', 'DOC-2026-0001.pdf');
  });

  it('demande confirmation avant d’annuler, puis recharge la liste', async () => {
    listHistory.mockResolvedValue(page([row()]));
    voidGeneratedDocument.mockResolvedValue(undefined);
    mount();

    await userEvent.click(await screen.findByRole('button', { name: /Annuler le document DOC-2026-0001/ }));
    expect(voidGeneratedDocument).not.toHaveBeenCalled();

    const callsBefore = listHistory.mock.calls.length;
    listHistory.mockResolvedValue(page([row({ status: 'VOID' })]));
    const dialog = await screen.findByRole('tooltip');
    await userEvent.click(within(dialog).getByRole('button', { name: /Annuler le document$/ }));

    await waitFor(() => expect(voidGeneratedDocument).toHaveBeenCalledWith('t1', 'doc-1'));
    await waitFor(() => expect(listHistory.mock.calls.length).toBeGreaterThan(callsBefore));
    expect(await screen.findByText(/a été annulé/)).toBeInTheDocument();
  });

  it('n’offre pas l’annulation d’un document déjà annulé, mais le laisse téléchargeable', async () => {
    listHistory.mockResolvedValue(page([row({ status: 'VOID' })]));
    mount();

    expect(await screen.findByText('DOC-2026-0001')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Annuler le document/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Télécharger le document DOC-2026-0001/ })).toBeInTheDocument();
  });

  it('masque « Annuler » quand le serveur ne confirme pas le droit (canVoid faux)', async () => {
    listHistory.mockResolvedValue(page([row({ canVoid: false })]));
    mount();

    expect(await screen.findByText('DOC-2026-0001')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Annuler le document/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Télécharger le document DOC-2026-0001/ })).toBeInTheDocument();
  });

  it('affiche « Annuler » quand canVoid est vrai et le document final', async () => {
    listHistory.mockResolvedValue(page([row({ canVoid: true })]));
    mount();

    expect(await screen.findByRole('button', { name: /Annuler le document DOC-2026-0001/ })).toBeInTheDocument();
  });

  it('affiche un état vide explicite', async () => {
    listHistory.mockResolvedValue(page([]));
    mount();

    expect(await screen.findByText(/Aucun document généré pour le moment/)).toBeInTheDocument();
  });

  it('propose de réessayer après une erreur de chargement', async () => {
    listHistory.mockRejectedValueOnce(new Error('boom'));
    listHistory.mockResolvedValue(page([row()]));
    mount();

    await userEvent.click(await screen.findByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByText('DOC-2026-0001')).toBeInTheDocument();
  });
});
