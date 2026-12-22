import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { DataView, type DataViewSelection } from '../../components/primitives/DataView';
import { DataCard } from '../../components/primitives/DataCard';

/**
 * `<DataView selection>` : cases à cocher du tableau (pas des cartes), sélection
 * conservée au changement de page. Sans la prop, rien ne change.
 */

const isDesktop = vi.hoisted(() => ({ value: true }));

vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({
    screens: {},
    active: isDesktop.value ? 'lg' : 'xs',
    isMobile: !isDesktop.value,
    isTablet: false,
    isDesktop: isDesktop.value
  })
}));

type Bien = { id: string; titre: string; verrouille?: boolean };
const PAGE_1: Bien[] = [
  { id: 'a', titre: 'Villa Angre' },
  { id: 'b', titre: 'Studio Marcory', verrouille: true }
];
const PAGE_2: Bien[] = [
  { id: 'c', titre: 'Duplex Cocody' },
  { id: 'd', titre: 'Terrain Bingerville' }
];
const COLUMNS = [{ title: 'Titre', dataIndex: 'titre', key: 'titre' }];

function vue(items: Bien[], selection?: DataViewSelection<Bien>) {
  return (
    <MemoryRouter>
      <DataView<Bien>
        items={items}
        total={4}
        page={1}
        pageSize={2}
        onPageChange={() => {}}
        columns={COLUMNS}
        rowKey={b => b.id}
        renderCard={b => <DataCard title={b.titre} />}
        selection={selection}
        aria-label="Biens"
      />
    </MemoryRouter>
  );
}

function selectionDe(overrides: Partial<DataViewSelection<Bien>> = {}): DataViewSelection<Bien> {
  return {
    selectedKeys: [],
    onChange: vi.fn(),
    checkboxLabel: b => `Sélectionner ${b.titre}`,
    ...overrides
  };
}

beforeEach(() => {
  isDesktop.value = true;
});

describe('DataView — prop selection', () => {
  it('sans la prop : aucune case à cocher', () => {
    render(vue(PAGE_1));
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('avec la prop : une case par ligne plus « tout sélectionner », et cocher une ligne appelle onChange avec sa clé', async () => {
    const selection = selectionDe();
    render(vue(PAGE_1, selection));
    // 2 lignes + la case de l'en-tête.
    expect(screen.getAllByRole('checkbox')).toHaveLength(3);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Sélectionner Villa Angre' }));
    expect(selection.onChange).toHaveBeenCalledWith(['a']);
  });

  it('isSelectable faux : la case est désactivée ; checkboxLabel devient son aria-label', () => {
    render(vue(PAGE_1, selectionDe({ isSelectable: b => !b.verrouille })));
    expect(screen.getByRole('checkbox', { name: 'Sélectionner Studio Marcory' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Sélectionner Villa Angre' })).toBeEnabled();
  });

  it('les selectedKeys fournies sont cochées', () => {
    render(vue(PAGE_1, selectionDe({ selectedKeys: ['a'] })));
    expect(screen.getByRole('checkbox', { name: 'Sélectionner Villa Angre' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Sélectionner Studio Marcory' })).not.toBeChecked();
  });

  it('la sélection survit au changement de page : cocher une ligne de la page 2 garde la clé de la page 1', async () => {
    const onChange = vi.fn();
    const { rerender } = render(vue(PAGE_1, selectionDe({ selectedKeys: ['a'], onChange })));
    expect(screen.getByRole('checkbox', { name: 'Sélectionner Villa Angre' })).toBeChecked();

    rerender(vue(PAGE_2, selectionDe({ selectedKeys: ['a'], onChange })));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Sélectionner Duplex Cocody' }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toEqual(expect.arrayContaining(['a', 'c']));
    expect(onChange.mock.calls[0][0]).toHaveLength(2);
  });

  it('en disposition cartes (mobile) : aucune case à cocher', () => {
    isDesktop.value = false;
    render(vue(PAGE_1, selectionDe({ selectedKeys: ['a'] })));
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
});
