import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import LeaseRetentionPage from '../../pages/rental/LeaseRetentionPage';
import * as archiveService from '../../services/lease-archive-service';
import type { RetentionRow } from '../../services/lease-archive-service';

/** Spec 053, lot 6 : page « Conservation des baux ». */

vi.mock('../../services/lease-archive-service', () => ({
  listRetention: vi.fn(),
  downloadLeaseDossierExport: vi.fn(),
  getLeaseClosureCheck: vi.fn(),
  closeLease: vi.fn(),
  archiveLease: vi.fn(),
  unarchiveLease: vi.fn(),
  reopenLease: vi.fn()
}));

let permissionsDetenues: Set<string> | null = null;
vi.mock('../../hooks/useMenuAccess', () => ({
  useMyMenuAccess: () => ({ disabled: new Set<string>(), permissions: permissionsDetenues, ready: true })
}));

const OPTS = { timeout: 8000 };

function row(n: number, over: Partial<RetentionRow> = {}): RetentionRow {
  return {
    lease: {
      id: `lease-${n}`,
      leaseNumber: `BL-${n}`,
      status: 'ENDED',
      property: { id: 'p1', title: `Villa ${n}`, internalReference: null, address: null },
      renter: { clientId: 'c1', name: `Locataire ${n}` }
    },
    closedAt: '2016-01-10T00:00:00.000Z',
    retentionUntil: '2026-01-10',
    purgeable: true,
    ...over
  };
}

function result(rows: RetentionRow[], total = rows.length, page = 1) {
  return { data: rows, pagination: { page, limit: 20, total, totalPages: Math.max(1, Math.ceil(total / 20)) } };
}

function wrap() {
  return render(
    <AntApp>
      <MemoryRouter initialEntries={['/tenant/t1/rental/leases/retention']}>
        <Routes>
          <Route path="/tenant/:tenantId/rental/leases/retention" element={<LeaseRetentionPage />} />
        </Routes>
      </MemoryRouter>
    </AntApp>
  );
}

describe('LeaseRetentionPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    permissionsDetenues = null;
  });

  it('affiche le chargement puis la liste, sans bouton de suppression', async () => {
    vi.mocked(archiveService.listRetention).mockResolvedValue(result([row(1), row(2, { purgeable: false })]));
    wrap();
    expect(await screen.findByText('BL-1', {}, OPTS)).toBeInTheDocument();
    expect(screen.getByText('Villa 2')).toBeInTheDocument();
    expect(screen.getByText('Locataire 1')).toBeInTheDocument();
    expect(screen.getByText('Aucune purge automatique')).toBeInTheDocument();
    expect(screen.getByText('Dossier contentieux ouvert')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'BL-1' })).toHaveAttribute('href', '/tenant/t1/rental/leases/lease-1');
    expect(screen.queryByRole('button', { name: /supprim|purger|effacer/i })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Exporter le dossier' })).toHaveLength(2);
    expect(archiveService.listRetention).toHaveBeenCalledWith('t1', { status: 'expired', page: 1, limit: 20 });
  });

  it('affiche la phrase de conservation sans durée figée', async () => {
    vi.mocked(archiveService.listRetention).mockResolvedValue(result([row(1)]));
    wrap();
    expect(
      await screen.findByText(
        "Les baux clos sont conservés pendant la durée réglée pour l'agence, sans suppression automatique.",
        {},
        OPTS
      )
    ).toBeInTheDocument();
  });

  it('affiche l’état vide', async () => {
    vi.mocked(archiveService.listRetention).mockResolvedValue(result([]));
    wrap();
    expect(await screen.findByText('Aucun bail à afficher', {}, OPTS)).toBeInTheDocument();
  });

  it('affiche l’erreur et relance au clic sur Réessayer', async () => {
    vi.mocked(archiveService.listRetention)
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce(result([row(1)]));
    const user = userEvent.setup();
    wrap();
    const retry = await screen.findByRole('button', { name: /Réessayer/ }, OPTS);
    await user.click(retry);
    expect(await screen.findByText('BL-1', {}, OPTS)).toBeInTheDocument();
  });

  it('affiche l’accès refusé sur un 403', async () => {
    vi.mocked(archiveService.listRetention).mockRejectedValue({ response: { status: 403, data: {} } });
    wrap();
    expect(await screen.findByText('Accès refusé', {}, OPTS)).toBeInTheDocument();
  });

  it('masque Exporter sans les droits de lecture des baux et documents', async () => {
    permissionsDetenues = new Set(['RENTAL_LEASES_VIEW']);
    vi.mocked(archiveService.listRetention).mockResolvedValue(result([row(1)]));
    wrap();
    await screen.findByText('BL-1', {}, OPTS);
    expect(screen.queryByRole('button', { name: 'Exporter le dossier' })).toBeNull();
  });

  it('change de filtre puis de page : l’appel porte status et page', async () => {
    vi.mocked(archiveService.listRetention).mockImplementation(async (_t, params) =>
      result([row(params?.page ?? 1)], 45, params?.page ?? 1)
    );
    const user = userEvent.setup();
    wrap();
    await screen.findByText('BL-1', {}, OPTS);

    await user.click(screen.getByRole('combobox', { name: 'Conservation' }));
    await user.click(await screen.findByText('À venir'));
    await waitFor(
      () =>
        expect(archiveService.listRetention).toHaveBeenLastCalledWith('t1', { status: 'upcoming', page: 1, limit: 20 }),
      OPTS
    );

    await screen.findByText('BL-1', {}, OPTS);
    const item = await screen.findByTitle('2');
    await user.click(item.querySelector('a') ?? item);
    await waitFor(
      () =>
        expect(archiveService.listRetention).toHaveBeenLastCalledWith('t1', { status: 'upcoming', page: 2, limit: 20 }),
      OPTS
    );
    expect(await screen.findByText('BL-2', {}, OPTS)).toBeInTheDocument();
  });
});
