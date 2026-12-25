/** Vote groupé par mandataire : enchaîne la route unitaire, exclut les votes en personne, rend compte lot par lot. */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ProxyGroupVote } from '../../components/syndics/ProxyGroupVote';

const lot = (id: string, owner: string) => ({ id, lotNumber: id, owner: { id: owner, firstName: owner } });
const lots = [lot('A1', 'g1'), lot('A2', 'g1'), lot('A3', 'g2'), lot('A4', 'other')];
const proxies = ['g1', 'g2'].map(g => ({
  id: `p-${g}`,
  grantorContactId: g,
  representativeContactId: 'rep',
  representative: { id: 'rep', firstName: 'Awa' }
}));
const resolution = { id: 'r1', title: 'Toiture', votes: [{ id: 'v', lotId: 'A3', vote: 'FOR', source: 'CO_OWNER' }] };

describe('ProxyGroupVote', () => {
  it('confirme puis affiche succès et échec lot par lot', async () => {
    const cast = vi.fn(async (_r: string, lotId: string) => {
      if (lotId === 'A2') throw { response: { data: { error: 'Lot absent' } } };
    });
    render(
      <ProxyGroupVote
        resolution={resolution as any}
        lots={lots as any}
        proxies={proxies as any}
        cast={cast}
        reload={vi.fn(async () => [resolution as any])}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Vote groupé par mandataire' }));
    fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Mandataire' }));
    fireEvent.click(await screen.findByTitle('Awa'));
    fireEvent.click(screen.getByRole('radio', { name: 'Contre' }));
    expect(screen.getByText(/a déjà voté lui-même/)).toBeInTheDocument();
    expect(cast).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer le vote de 2 lot(s)' }));

    await waitFor(() => expect(screen.getByText('Lot absent')).toBeInTheDocument());
    expect(cast.mock.calls).toEqual([
      ['r1', 'A1', 'AGAINST'],
      ['r1', 'A2', 'AGAINST']
    ]);
    expect(screen.getByText('1 vote(s) enregistré(s), 1 échec(s).')).toBeInTheDocument();
  });
});
