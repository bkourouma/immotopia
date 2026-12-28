import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { ArtifactTable } from '../../components/copilot/artifact/ArtifactTable';

const table = (rows: number, extra: Record<string, unknown>) => ({
  kind: 'table' as const,
  id: 't',
  title: 'Contacts',
  columns: [{ key: 'name', label: 'Nom' }],
  rows: Array.from({ length: rows }, (_, i) => ({ name: `Contact ${i + 1}` })),
  ...extra
});

const show = (artifact: ReturnType<typeof table>) =>
  render(
    <MemoryRouter>
      <ArtifactTable artifact={artifact} />
    </MemoryRouter>
  );

describe('ArtifactTable : listes paginées', () => {
  it('annonce les lignes affichées, le total et la suite', () => {
    show(table(100, { truncated: true, page: { total: 245, offset: 100 } }));
    expect(screen.getByText(/Lignes 101 à 200 sur 245\./)).toHaveTextContent(
      'Demandez la suite pour afficher les lignes suivantes.'
    );
    expect(screen.queryByText(/Résultat tronqué/)).not.toBeInTheDocument();
  });

  it('ne propose pas la suite sur la dernière page', () => {
    show(table(45, { truncated: false, page: { total: 45, offset: 0 } }));
    expect(screen.getByText('Lignes 1 à 45 sur 45.')).toBeInTheDocument();
    expect(screen.queryByText(/Demandez la suite/)).not.toBeInTheDocument();
  });

  it('garde le message de troncature sans pagination', () => {
    show(table(2, { truncated: true }));
    expect(screen.getByText('Résultat tronqué : seules les premières lignes sont affichées.')).toBeInTheDocument();
  });
});
