import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ArtifactTable } from '../../components/copilot/artifact/ArtifactTable';
import { exportableTable, sanitizeArtifact, toCsv } from '../../utils/copilot-artifact';
import { downloadCsv } from '../../utils/copilot-artifact-export';
import { saveBlob } from '../../utils/save-blob';

vi.mock('../../utils/save-blob', () => ({ saveBlob: vi.fn() }));

const columns = Array.from({ length: 20 }, (_, index) => ({
  key: `c${index}`,
  label: `Colonne ${index}`,
  ...(index === 0 ? { linkKey: 'href' } : {}),
  ...(index === 1 ? { type: 'number' as const } : {})
}));

function rawTable(count: number, extra: Record<string, unknown> = {}) {
  return {
    kind: 'table',
    id: 'volume',
    title: 'Volume',
    columns,
    rows: Array.from({ length: count }, (_, row) => ({
      ...Object.fromEntries(columns.map((column, index) => [column.key, index === 1 ? row : `v${row}-${index}`])),
      href: `/tenant/agence/properties/${row}`
    })),
    totals: { c1: (count * (count - 1)) / 2 },
    ...extra
  };
}

function table(count: number, extra: Record<string, unknown> = {}) {
  const artifact = sanitizeArtifact(JSON.parse(JSON.stringify(rawTable(count, extra))));
  if (artifact?.kind !== 'table') throw new Error('tableau attendu');
  return artifact;
}

describe('tableau de 1 000 lignes et 20 colonnes', () => {
  it('garde tout à la relecture, sans mention de troncature', () => {
    const artifact = table(1000);
    expect(artifact.rows).toHaveLength(1000);
    expect(artifact.columns).toHaveLength(20);
    expect(artifact.rows[999].href).toBe('/tenant/agence/properties/999');
    expect(artifact.truncated).toBeUndefined();
    const data = exportableTable(artifact)!;
    expect(toCsv(data.columns, data.rows, ';').split('\r\n')).toHaveLength(1002);
  });

  it('signale la coupe au-delà de 1 000 lignes et la reprend du serveur', () => {
    expect(table(1001)).toMatchObject({ truncated: true });
    expect(table(1001).rows).toHaveLength(1000);
    expect(table(10, { truncated: true }).truncated).toBe(true);
  });

  it('pagine, trie sur toutes les lignes, garde les liens et les totaux', () => {
    render(
      <MemoryRouter>
        <ArtifactTable artifact={table(1000)} />
      </MemoryRouter>
    );
    expect(screen.getByRole('link', { name: 'v0-0' })).toHaveAttribute('href', '/tenant/agence/properties/0');
    expect(screen.queryByRole('link', { name: 'v50-0' })).not.toBeInTheDocument();
    expect(screen.getByTitle('20')).toBeInTheDocument();
    expect(screen.getByText(/499\s?500/)).toBeInTheDocument();
    expect(screen.queryByText(/Résultat tronqué/)).not.toBeInTheDocument();
    const header = screen.getAllByText('Colonne 1')[0];
    fireEvent.click(header);
    fireEvent.click(header);
    expect(screen.getByRole('link', { name: 'v999-0' })).toBeInTheDocument();
  }, 60_000);

  it('dit la troncature aussi dans le CSV fait par le navigateur', async () => {
    downloadCsv(table(1001));
    const blob = vi.mocked(saveBlob).mock.calls[0][0];
    const text = await new Promise<string>(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(blob);
    });
    expect(text).toContain('Résultat tronqué');
    expect(text).toContain('v999-0');
  });
});
