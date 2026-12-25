import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { MemoryRouter } from 'react-router-dom';
import { SignatureDetailDrawer } from '../../pages/signatures/SignatureDetailDrawer';

/** Dossier de preuve du prestataire : bouton du tiroir de détail. Mock à la frontière api-client. */

const get = vi.fn();
const saveBlob = vi.fn();

vi.mock('../../utils/api-client', () => ({
  default: { get: (...a: unknown[]) => get(...a), post: vi.fn() },
  FILE_DOWNLOAD_TIMEOUT_MS: 120000
}));
vi.mock('../../utils/save-blob', () => ({ saveBlob: (...a: unknown[]) => saveBlob(...a) }));

const detail = {
  id: 'r1',
  kind: 'LEASE_CONTRACT',
  targetType: 'RentalLease',
  targetId: 'lease-1',
  title: 'Bail Villa Cocody',
  status: 'COMPLETED',
  expiresAt: '2026-12-01T00:00:00Z',
  createdAt: '2026-10-01T00:00:00Z',
  signers: [],
  events: []
};

function mockApi(hasEvidenceFile: boolean | undefined, file: () => Promise<unknown>) {
  get.mockImplementation((url: string) =>
    url.endsWith('/file') ? file() : Promise.resolve({ data: { success: true, data: { ...detail, hasEvidenceFile } } })
  );
}

function renderDrawer() {
  return render(
    <AntApp>
      <MemoryRouter>
        <SignatureDetailDrawer requestId="r1" onClose={() => {}} />
      </MemoryRouter>
    </AntApp>
  );
}

const label = 'Télécharger le dossier de preuve';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Signatures : dossier de preuve', () => {
  it('télécharge la variante evidence en blob quand le dossier existe', async () => {
    const blob = new Blob(['pdf']);
    mockApi(true, () => Promise.resolve({ data: blob }));
    renderDrawer();
    await userEvent.setup().click(await screen.findByRole('button', { name: label }, { timeout: 10_000 }));
    await waitFor(() => expect(saveBlob).toHaveBeenCalledWith(blob, 'preuve-r1.pdf'));
    expect(get).toHaveBeenCalledWith(
      '/signatures/r1/file',
      expect.objectContaining({ params: expect.objectContaining({ variant: 'evidence' }), responseType: 'blob' })
    );
  }, 60000);

  it('ne propose rien quand le dossier n’existe pas', async () => {
    mockApi(undefined, () => Promise.reject(new Error('inattendu')));
    renderDrawer();
    await screen.findByText('Aucun événement', {}, { timeout: 10_000 });
    expect(screen.queryByRole('button', { name: label })).not.toBeInTheDocument();
  }, 60000);

  it('affiche le message du serveur reçu en Blob', async () => {
    const body = new Blob([JSON.stringify({ success: false, message: 'Fichier introuvable.' })]);
    // jsdom : Blob.text() n'est pas toujours fourni.
    Object.defineProperty(body, 'text', {
      value: () => Promise.resolve(JSON.stringify({ success: false, message: 'Fichier introuvable.' }))
    });
    mockApi(true, () => Promise.reject({ response: { status: 404, data: body } }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderDrawer();
    await userEvent.setup().click(await screen.findByRole('button', { name: label }, { timeout: 10_000 }));
    expect(await screen.findByText('Fichier introuvable.')).toBeInTheDocument();
    expect(saveBlob).not.toHaveBeenCalled();
  }, 60000);
});
