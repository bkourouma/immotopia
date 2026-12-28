import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { AssistantQualityPage } from '../../pages/admin/AssistantQuality';
import { QUALITY_CATEGORIES } from '../../services/ai-quality-service';

/** Page super-admin « Qualité de l’assistant ». Le service est mocké en entier. */

const getAssistantQuality = vi.fn();

vi.mock('../../services/ai-quality-service', () => ({
  QUALITY_CATEGORIES: [
    'answered',
    'partial',
    'clarification_asked',
    'tool_failed',
    'max_rounds',
    'refused',
    'error',
    'aborted',
    'unclassified'
  ],
  getAssistantQuality: (...a: unknown[]) => getAssistantQuality(...a)
}));

function categories(values: Record<string, number> = {}) {
  return Object.fromEntries(QUALITY_CATEGORIES.map(key => [key, values[key] ?? 0]));
}

function report(overrides: Record<string, unknown> = {}) {
  const totals = { turns: 8, categories: categories({ answered: 6, error: 2 }) };
  return {
    from: '2026-11-29',
    to: '2026-12-28',
    truncated: false,
    totals,
    daily: [{ date: '2026-12-28', ...totals }],
    agencies: [{ tenantId: 'a', agency: 'Agence A', ...totals, helpful: 3, unhelpful: 1 }],
    tools: [
      { tool: 'search_leases', calls: 4, failed: 1, denied: 0 },
      { tool: 'outil_nouveau', calls: 2, failed: 0, denied: 0 },
      { tool: null, calls: 1, failed: 0, denied: 1 }
    ],
    agenciesTotal: 1,
    toolsTotal: 3,
    feedback: { helpful: 3, unhelpful: 1 },
    ...overrides
  };
}

describe('AssistantQualityPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('annonce le chargement', () => {
    getAssistantQuality.mockReturnValue(new Promise(() => {}));
    render(<AssistantQualityPage />);
    expect(screen.getByRole('status', { name: 'Chargement de la qualité de l’assistant' })).toBeInTheDocument();
    expect(getAssistantQuality).toHaveBeenCalledWith({}, expect.any(AbortSignal));
  });

  it('affiche les tuiles, les tableaux, l’outil inconnu et l’alerte de troncature', async () => {
    getAssistantQuality.mockResolvedValue(report({ truncated: true }));
    render(<AssistantQualityPage />);
    expect(await screen.findByText('Agence A')).toBeInTheDocument();
    expect(screen.getByText('Avis positifs')).toBeInTheDocument();
    expect(screen.getByText(/Tours antérieurs au classement/)).toBeInTheDocument();
    expect(screen.getAllByText('75,0 %').length).toBeGreaterThan(0);
    expect(screen.getByText('Recherche de baux')).toBeInTheDocument();
    expect(screen.getByText('outil_nouveau')).toBeInTheDocument();
    expect(screen.getByText('Outil inconnu')).toBeInTheDocument();
    expect(screen.getByText(/Volume trop important/)).toBeInTheDocument();
  });

  it('calcule « % répondu » sur les tours classés et signale les listes coupées', async () => {
    const agency = (tenantId: string, name: string, values: Record<string, number>, turns: number) => ({
      tenantId,
      agency: name,
      turns,
      categories: categories(values),
      helpful: 0,
      unhelpful: 0
    });
    getAssistantQuality.mockResolvedValue(
      report({
        agencies: [
          agency('a', 'Agence A', { answered: 2, error: 1, unclassified: 5 }, 8),
          agency('b', 'Agence B', { unclassified: 4 }, 4)
        ],
        agenciesTotal: 130,
        toolsTotal: 25
      })
    );
    render(<AssistantQualityPage />);
    expect(await screen.findByRole('row', { name: /Agence A.*66,7 %/ })).toBeInTheDocument();
    expect(screen.getByRole('row', { name: /Agence B 4 - / })).toBeInTheDocument();
    expect(screen.getByText(/seuls tours classés/)).toBeInTheDocument();
    expect(screen.getByText(/Seules les 2 agences les plus actives sont listées, sur 130/)).toBeInTheDocument();
    expect(screen.getByText(/Seuls les 3 premiers outils .* sur 25/)).toBeInTheDocument();
  });

  it('montre l’état vide en gardant le sélecteur de période', async () => {
    getAssistantQuality.mockResolvedValue(
      report({
        totals: { turns: 0, categories: categories() },
        agencies: [],
        tools: [],
        feedback: { helpful: 0, unhelpful: 0 }
      })
    );
    render(<AssistantQualityPage />);
    expect(await screen.findByText('Aucun tour sur la période')).toBeInTheDocument();
    expect(await screen.findByDisplayValue('29/11/2026')).toBeInTheDocument();
  });

  it('garde les avis visibles quand la période n’a aucun tour', async () => {
    getAssistantQuality.mockResolvedValue(
      report({ totals: { turns: 0, categories: categories() }, agencies: [], tools: [] })
    );
    render(<AssistantQualityPage />);
    expect(await screen.findByText('Avis positifs')).toBeInTheDocument();
    expect(screen.queryByText('Aucun tour sur la période')).not.toBeInTheDocument();
  });

  it('montre l’erreur puis recharge au réessai', async () => {
    getAssistantQuality.mockRejectedValueOnce(new Error('panne')).mockResolvedValueOnce(report());
    render(<AssistantQualityPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByText('Agence A')).toBeInTheDocument();
    expect(getAssistantQuality).toHaveBeenCalledTimes(2);
  });
});
