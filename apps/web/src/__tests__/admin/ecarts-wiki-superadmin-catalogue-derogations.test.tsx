import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { App as AntApp } from 'antd';
import { CatalogDrawer } from '../../components/admin/CatalogDrawer';
import { ModuleOverrideActions } from '../../components/admin/tenant-detail/ModuleOverrideActions';
import { LotReconcileButton } from '../../components/admin/tenant-detail/LotReconcileButton';
import apiClient from '../../utils/api-client';

vi.mock('../../utils/api-client', () => ({
  default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }
}));

const api = apiClient as unknown as Record<'get' | 'post' | 'patch' | 'delete', ReturnType<typeof vi.fn>>;
const onDone = vi.fn().mockResolvedValue(undefined);
const wrap = (node: React.ReactElement) => render(<AntApp>{node}</AntApp>);
const confirmIn = async (name: string) => {
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name }));
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('dérogation de module', () => {
  const mount = (access: 'FULL' | 'NONE') =>
    wrap(
      <ModuleOverrideActions
        tenantId="t1"
        moduleKey="MODULE_SYNDIC"
        moduleLabel="Syndic"
        access={access}
        onDone={onDone}
      />
    );

  it('force l’ouverture seulement après confirmation', async () => {
    api.patch.mockResolvedValue({ data: {} });
    mount('NONE');
    fireEvent.click(screen.getByRole('button', { name: 'Forcer l’ouverture' }));
    expect(api.patch).not.toHaveBeenCalled();
    await confirmIn('Forcer l’ouverture');
    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith('/admin/tenants/t1/modules', {
        modules: [{ moduleKey: 'MODULE_SYNDIC', enabled: true }]
      })
    );
    await waitFor(() => expect(onDone).toHaveBeenCalled());
  });

  it('lève la dérogation et affiche le refus du serveur', async () => {
    api.delete.mockRejectedValue({ response: { data: { message: 'Aucune dérogation sur ce module.' } } });
    mount('FULL');
    fireEvent.click(screen.getByRole('button', { name: 'Lever la dérogation' }));
    await confirmIn('Lever la dérogation');
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/admin/tenants/t1/modules/MODULE_SYNDIC/override'));
    expect(await screen.findByText('Aucune dérogation sur ce module.')).toBeInTheDocument();
  });
});

describe('réconciliation des lots', () => {
  const result = (added: number) => ({ data: { data: { qualifying: 3, added, removed: 0, reclassified: 0 } } });

  it('simule puis écrit après confirmation', async () => {
    api.post.mockResolvedValue(result(2));
    wrap(<LotReconcileButton tenantId="t1" onDone={onDone} />);
    fireEvent.click(screen.getByRole('button', { name: 'Réconcilier les lots' }));
    expect(await screen.findByText('2 à ajouter, 0 à retirer, 0 à reclasser.')).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post).toHaveBeenCalledWith('/admin/tenants/t1/subscription/lots/reconcile', { dryRun: true });
    await confirmIn('Réconcilier');
    await waitFor(() =>
      expect(api.post).toHaveBeenLastCalledWith('/admin/tenants/t1/subscription/lots/reconcile', { dryRun: false })
    );
  });

  it('n’écrit rien quand le registre est à jour', async () => {
    api.post.mockResolvedValue(result(0));
    wrap(<LotReconcileButton tenantId="t1" onDone={onDone} />);
    fireEvent.click(screen.getByRole('button', { name: 'Réconcilier les lots' }));
    expect(await screen.findByText('Le registre des lots est déjà à jour.')).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledTimes(1);
  });
});

describe('catalogue des offres', () => {
  it('montre ancien et nouveau prix puis n’envoie que le champ modifié', async () => {
    api.get.mockResolvedValue({
      data: {
        data: [
          {
            id: 'c1',
            code: 'AGENCE',
            kind: 'PACK',
            name: 'Agence',
            description: null,
            monthlyPrice: 29900,
            setupPrice: 50000,
            modules: [],
            rules: null,
            isSellable: true,
            sortOrder: 1,
            capacities: {}
          }
        ]
      }
    });
    api.patch.mockResolvedValue({ data: { data: {} } });
    wrap(<CatalogDrawer open onClose={() => undefined} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Modifier' }));
    fireEvent.change(await screen.findByLabelText('Prix mensuel HT'), { target: { value: '35000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Vérifier les changements' }));

    const notice = await screen.findByText('Effet sur les abonnés existants');
    const dialog = notice.closest('[role="dialog"]') as HTMLElement;
    expect(dialog.textContent).toMatch(/29\s?900.*→.*35\s?000/);
    expect(api.patch).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirmer la modification' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/catalog/AGENCE', { monthlyPrice: 35000 }));
  });
});
