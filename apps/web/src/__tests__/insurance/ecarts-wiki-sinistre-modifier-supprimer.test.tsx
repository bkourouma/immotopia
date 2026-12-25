import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { ClaimDetailDrawer } from '../../components/insurance/ClaimDetailDrawer';

const get = vi.fn();
const patch = vi.fn();
const del = vi.fn();

vi.mock('../../utils/api-client', () => ({
  __esModule: true,
  default: {
    get: (...a: unknown[]) => get(...a),
    patch: (...a: unknown[]) => patch(...a),
    delete: (...a: unknown[]) => del(...a),
    post: vi.fn()
  }
}));

const URL_SINISTRE = '/tenants/agence-1/patrimoine/insurance/claims/sin-1';

const DETAIL = {
  id: 'sin-1',
  propertyId: 'bien-1',
  propertyReference: 'REF-1',
  policyId: 'pol-1',
  policyLabel: 'NSIA Assurances · n° P-2026-01',
  ticketId: null,
  ticketTitle: null,
  expenseId: null,
  occurredAt: '2026-03-10',
  declaredAt: '2026-03-11T08:00:00.000Z',
  cause: 'WATER_DAMAGE',
  description: 'Fuite dans la cuisine',
  status: 'DECLARED',
  claimedAmount: 500000,
  indemnifiedAmount: null,
  deductible: 20000,
  outOfPocketAmount: null,
  currency: 'XOF',
  rejectionReason: null,
  rejectedAt: null,
  allowedNextStatuses: ['INSURER_NOTIFIED'],
  documents: [],
  history: []
};

function servir(detail: object) {
  get.mockImplementation(async (url: string) => ({
    data: { success: true, data: url === URL_SINISTRE ? detail : [] }
  }));
}

function rendre(canEdit = true) {
  const onClose = vi.fn();
  const onChanged = vi.fn();
  render(
    <AntApp>
      <ClaimDetailDrawer
        tenantId="agence-1"
        claimId="sin-1"
        canEdit={canEdit}
        onClose={onClose}
        onChanged={onChanged}
      />
    </AntApp>
  );
  return { onClose, onChanged };
}

beforeEach(() => {
  vi.clearAllMocks();
  servir(DETAIL);
  patch.mockResolvedValue({ data: { success: true, data: DETAIL } });
  del.mockResolvedValue({ data: '' });
});

describe('Détail d’un sinistre : modifier et supprimer', () => {
  it('n’envoie que les champs modifiés, sans police ni bien', async () => {
    const user = userEvent.setup();
    const { onChanged } = rendre();
    await user.click(await screen.findByRole('button', { name: /Modifier/ }));
    const description = await screen.findByLabelText('Description');
    expect(description).toHaveValue('Fuite dans la cuisine');
    await user.clear(description);
    await user.type(description, 'Fuite dans la salle de bain');
    await user.clear(screen.getByLabelText('Franchise (FCFA)'));
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith(URL_SINISTRE, {
        description: 'Fuite dans la salle de bain',
        deductible: null
      })
    );
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it('supprime un sinistre déclaré après confirmation', async () => {
    const user = userEvent.setup();
    const { onClose, onChanged } = rendre();
    await user.click(await screen.findByRole('button', { name: /Supprimer/ }));
    expect(del).not.toHaveBeenCalled();
    await screen.findByText('Supprimer ce sinistre ?');
    const boutons = screen.getAllByRole('button', { name: /Supprimer$/ });
    await user.click(boutons[boutons.length - 1]);
    await waitFor(() => expect(del).toHaveBeenCalledWith(URL_SINISTRE));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onChanged).toHaveBeenCalled();
  });

  it('au-delà de « Déclaré », plus de suppression ; clos, plus de modification', async () => {
    servir({ ...DETAIL, status: 'EXPERTISE' });
    rendre();
    expect(await screen.findByRole('button', { name: /Modifier/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Supprimer/ })).not.toBeInTheDocument();
  });

  it.each([
    ['clos', 'CLOSED', true],
    ['sans droit d’édition', 'DECLARED', false]
  ])('sinistre %s : aucune des deux actions', async (_nom, status, canEdit) => {
    servir({ ...DETAIL, status });
    rendre(canEdit);
    expect(await screen.findByText('Fuite dans la cuisine')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Modifier/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Supprimer/ })).not.toBeInTheDocument();
  });
});
