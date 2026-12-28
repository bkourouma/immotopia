import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ArtifactTable } from '../../components/copilot/artifact/ArtifactTable';
import type { CopilotArtifact } from '../../types/copilot';
import { exportableTable, sanitizeArtifact } from '../../utils/copilot-artifact';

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

describe('ArtifactTable : « Afficher la suite »', () => {
  const paged = table(100, { truncated: true, page: { total: 245, offset: 100 } });
  const name = 'Afficher la suite';

  it('envoie la demande à partir de la ligne suivante', () => {
    const onShowMore = vi.fn();
    render(
      <MemoryRouter>
        <ArtifactTable artifact={paged} onShowMore={onShowMore} />
      </MemoryRouter>
    );
    screen.getByRole('button', { name }).click();
    expect(onShowMore).toHaveBeenCalledWith(201);
    expect(screen.queryByText(/Demandez la suite/)).not.toBeInTheDocument();
  });

  it('absent sans droit d’écrire, et sur la dernière page', () => {
    show(paged);
    expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    render(
      <MemoryRouter>
        <ArtifactTable artifact={table(45, { page: { total: 45, offset: 0 } })} onShowMore={vi.fn()} />
      </MemoryRouter>
    );
    expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
  });
});

describe('regroupement par mois ou par année', () => {
  const raw = {
    kind: 'table',
    id: 't',
    title: 'Encaissements',
    columns: [
      { key: 'month', label: 'Mois', type: 'date', period: 'month' },
      { key: 'year', label: 'Année', type: 'date', period: 'year' }
    ],
    rows: [{ month: '2024-01-01', year: '2024-01-01' }]
  };
  const artifact = sanitizeArtifact(raw) as Extract<CopilotArtifact, { kind: 'table' }>;

  it('s’affiche en clair', () => {
    render(
      <MemoryRouter>
        <ArtifactTable artifact={artifact} />
      </MemoryRouter>
    );
    expect(screen.getByRole('cell', { name: 'janvier 2024' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: '2024' })).toBeInTheDocument();
  });

  it('s’exporte en clair, pour un tableau comme pour un graphique, sans modifier les données', () => {
    expect(exportableTable(artifact)?.rows).toEqual([{ month: 'janvier 2024', year: '2024' }]);
    expect(artifact.rows[0].month).toBe('2024-01-01');
    const chart = sanitizeArtifact({
      kind: 'chart',
      id: 'c',
      title: 'G',
      chartType: 'bar',
      xKey: 'category',
      xPeriod: 'month',
      series: [{ key: 'value0', label: 'Montant' }],
      data: [{ category: '2024-02-01', value0: 1 }]
    })!;
    expect(exportableTable(chart)?.rows).toEqual([{ category: 'février 2024', value0: 1 }]);
  });
});
