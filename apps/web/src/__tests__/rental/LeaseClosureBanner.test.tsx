import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { LeaseClosureBanner } from '../../components/rental/lease-endings/LeaseClosureBanner';
import * as archiveService from '../../services/lease-archive-service';
import type { RentalLease } from '../../services/rental-service';

/** Spec 053, lot 6 : bandeau de bail clos. */

vi.mock('../../services/lease-archive-service', () => ({
  archiveLease: vi.fn(),
  unarchiveLease: vi.fn(),
  downloadLeaseDossierExport: vi.fn(),
  getLeaseClosureCheck: vi.fn(),
  closeLease: vi.fn(),
  reopenLease: vi.fn(),
  listRetention: vi.fn()
}));

let permissionsDetenues: Set<string> | null = null;
vi.mock('../../hooks/useMenuAccess', () => ({
  useMyMenuAccess: () => ({ disabled: new Set<string>(), permissions: permissionsDetenues, ready: true })
}));

vi.mock('../../components/rental/lease-endings/CloseLeaseModal', () => ({
  CloseLeaseModal: (props: { open: boolean }) => (props.open ? <div role="dialog">close-modal</div> : null)
}));
vi.mock('../../components/rental/lease-endings/ReopenLeaseModal', () => ({
  ReopenLeaseModal: (props: { open: boolean }) => (props.open ? <div role="dialog">reopen-modal</div> : null)
}));

const OPTS = { timeout: 8000 };

function lease(over: Partial<RentalLease> = {}): RentalLease {
  return {
    id: 'lease-1',
    tenant_id: 't1',
    lease_number: 'BL-2026-001',
    status: 'ACTIVE',
    currency: 'XOF',
    closed_at: null,
    archived_at: null,
    retention_until: null,
    ...over
  } as unknown as RentalLease;
}

const CLOSED = { status: 'ENDED', closed_at: '2026-12-01T00:00:00.000Z' } as Partial<RentalLease>;

function wrap(node: React.ReactElement) {
  return render(<AntApp>{node}</AntApp>);
}

describe('LeaseClosureBanner', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    permissionsDetenues = null;
  });

  it('ne rend rien pour un bail actif', () => {
    const { container } = wrap(<LeaseClosureBanner lease={lease()} />);
    expect(container.querySelector('.ant-alert')).toBeNull();
    expect(screen.queryByText(/clos/i)).toBeNull();
  });

  it('ne fait aucun appel réseau au montage', () => {
    wrap(<LeaseClosureBanner lease={lease(CLOSED)} />);
    expect(archiveService.getLeaseClosureCheck).not.toHaveBeenCalled();
    expect(archiveService.downloadLeaseDossierExport).not.toHaveBeenCalled();
  });

  it("affiche la clôture, l'étiquette Archivé et la fin de conservation", () => {
    wrap(
      <LeaseClosureBanner
        lease={lease({ ...CLOSED, archived_at: '2026-12-02T00:00:00.000Z', retention_until: '2036-12-01' })}
      />
    );
    expect(screen.getByText('Ce bail est clos : il est en lecture seule.')).toBeInTheDocument();
    expect(screen.getByText('Archivé')).toBeInTheDocument();
    expect(screen.getByText(/Clos le/)).toBeInTheDocument();
    expect(screen.getByText(/Conservé jusqu'au/)).toBeInTheDocument();
  });

  it("n'affiche pas Archivé pour un bail clos non archivé", () => {
    wrap(<LeaseClosureBanner lease={lease(CLOSED)} />);
    expect(screen.queryByText('Archivé')).toBeNull();
    expect(screen.getByRole('button', { name: 'Archiver' })).toBeInTheDocument();
  });

  it('masque Rouvrir avec le seul droit d’archivage, le montre avec les deux droits', () => {
    permissionsDetenues = new Set(['RENTAL_LEASES_ARCHIVE']);
    const { unmount } = wrap(<LeaseClosureBanner lease={lease(CLOSED)} />);
    expect(screen.getByRole('button', { name: 'Archiver' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Rouvrir le bail' })).toBeNull();
    unmount();

    permissionsDetenues = new Set(['RENTAL_LEASES_ARCHIVE', 'TENANT_SETTINGS_EDIT']);
    wrap(<LeaseClosureBanner lease={lease(CLOSED)} />);
    expect(screen.getByRole('button', { name: 'Rouvrir le bail' })).toBeInTheDocument();
  });

  it('masque Exporter sans les droits de lecture des baux et des documents', () => {
    permissionsDetenues = new Set(['RENTAL_LEASES_VIEW']);
    const { unmount } = wrap(<LeaseClosureBanner lease={lease(CLOSED)} />);
    expect(screen.queryByRole('button', { name: 'Exporter le dossier' })).toBeNull();
    unmount();

    permissionsDetenues = new Set(['RENTAL_LEASES_VIEW', 'RENTAL_DOCUMENTS_VIEW']);
    wrap(<LeaseClosureBanner lease={lease(CLOSED)} />);
    expect(screen.getByRole('button', { name: 'Exporter le dossier' })).toBeInTheDocument();
  });

  it('ouvre la modale de réouverture', async () => {
    const user = userEvent.setup();
    wrap(<LeaseClosureBanner lease={lease(CLOSED)} />);
    await user.click(screen.getByRole('button', { name: 'Rouvrir le bail' }));
    expect(await screen.findByText('reopen-modal')).toBeInTheDocument();
  });

  it('archive puis prévient le parent', async () => {
    vi.mocked(archiveService.archiveLease).mockResolvedValue({});
    const onChanged = vi.fn();
    const user = userEvent.setup();
    wrap(<LeaseClosureBanner lease={lease(CLOSED)} onChanged={onChanged} />);
    await user.click(screen.getByRole('button', { name: 'Archiver' }));
    await waitFor(() => expect(archiveService.archiveLease).toHaveBeenCalledWith('t1', 'lease-1'), OPTS);
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1), OPTS);
  });

  it('désarchive un bail archivé', async () => {
    vi.mocked(archiveService.unarchiveLease).mockResolvedValue({});
    const onChanged = vi.fn();
    const user = userEvent.setup();
    wrap(
      <LeaseClosureBanner lease={lease({ ...CLOSED, archived_at: '2026-12-02T00:00:00.000Z' })} onChanged={onChanged} />
    );
    await user.click(screen.getByRole('button', { name: 'Désarchiver' }));
    await waitFor(() => expect(archiveService.unarchiveLease).toHaveBeenCalledWith('t1', 'lease-1'), OPTS);
    await waitFor(() => expect(onChanged).toHaveBeenCalled(), OPTS);
  });

  describe('export', () => {
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    let clickSpy: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      URL.createObjectURL = vi.fn(() => 'blob:dossier');
      URL.revokeObjectURL = vi.fn();
      clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    });
    afterEach(() => {
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
      clickSpy.mockRestore();
    });

    it('télécharge le ZIP puis révoque le lien temporaire avec délai', async () => {
      vi.mocked(archiveService.downloadLeaseDossierExport).mockResolvedValue(new Blob(['zip']));
      const user = userEvent.setup();
      wrap(<LeaseClosureBanner lease={lease(CLOSED)} />);
      const timeoutSpy = vi.spyOn(globalThis, 'setTimeout');
      await user.click(screen.getByRole('button', { name: 'Exporter le dossier' }));
      await waitFor(() => expect(clickSpy).toHaveBeenCalledTimes(1), OPTS);
      expect(archiveService.downloadLeaseDossierExport).toHaveBeenCalledWith('t1', 'lease-1');
      // Révoquer tout de suite peut annuler le téléchargement (Firefox, Safari).
      expect(URL.revokeObjectURL).not.toHaveBeenCalled();
      const call = timeoutSpy.mock.calls.find(([, delay]) => delay === 60_000);
      expect(call).toBeDefined();
      (call?.[0] as () => void)();
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:dossier');
      timeoutSpy.mockRestore();
    });

    it("affiche l'erreur sans télécharger", async () => {
      vi.mocked(archiveService.downloadLeaseDossierExport).mockRejectedValue(new Error('boom'));
      const user = userEvent.setup();
      wrap(<LeaseClosureBanner lease={lease(CLOSED)} />);
      await user.click(screen.getByRole('button', { name: 'Exporter le dossier' }));
      expect(await screen.findByText("Impossible d'exporter le dossier du bail.", {}, OPTS)).toBeInTheDocument();
      expect(clickSpy).not.toHaveBeenCalled();
    });
  });

  it('propose Clore le bail pour un bail terminé avec le droit d’archivage', async () => {
    const user = userEvent.setup();
    wrap(<LeaseClosureBanner lease={lease({ status: 'ENDED' as RentalLease['status'] })} />);
    await user.click(screen.getByRole('button', { name: 'Clore le bail' }));
    expect(await screen.findByText('close-modal')).toBeInTheDocument();
  });

  it('ne propose pas Clore le bail sans le droit ou pour un bail non terminé', () => {
    permissionsDetenues = new Set(['RENTAL_LEASES_VIEW']);
    const { unmount } = wrap(<LeaseClosureBanner lease={lease({ status: 'ENDED' as RentalLease['status'] })} />);
    expect(screen.queryByRole('button', { name: 'Clore le bail' })).toBeNull();
    unmount();
    permissionsDetenues = null;
    wrap(<LeaseClosureBanner lease={lease({ status: 'SUSPENDED' as RentalLease['status'] })} />);
    expect(screen.queryByRole('button', { name: 'Clore le bail' })).toBeNull();
  });
});
