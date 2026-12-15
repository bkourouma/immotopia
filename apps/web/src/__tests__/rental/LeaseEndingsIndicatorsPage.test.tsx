import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import LeaseEndingsIndicatorsPage from '../../pages/rental/LeaseEndingsIndicatorsPage';

/** Page « Indicateurs de fin de bail » (spec 053, lot 8) : réseau simulé au niveau d'api-client. */

const apiGet = vi.hoisted(() => vi.fn());
const permissionsRef = vi.hoisted(() => ({ value: null as Set<string> | null }));

vi.mock('../../utils/api-client', () => ({
  default: { get: (...a: unknown[]) => apiGet(...a) },
  FILE_DOWNLOAD_TIMEOUT_MS: 1000
}));
vi.mock('../../hooks/useMenuAccess', () => ({
  useMyMenuAccess: () => ({ permissions: permissionsRef.value, ready: true, failed: false })
}));

const OPTS = { timeout: 8000 };

const COUNTERS = {
  overdue: 11,
  actionRequired: 12,
  tacitRenewalPlanned: 13,
  noticesInProgress: 14,
  exitsInProgress: 15,
  inLitigation: 16
};

function indicators(over: Record<string, unknown> = {}) {
  return {
    rentAtRisk90d: '1500000.00',
    renewalRate12m: 72.5,
    plannedVacancyDays90d: 12,
    avgDepositRefundDays: 8.5,
    casesByPhase: { AMICABLE: 3, JUDICIAL: 2 },
    claimInLitigation: '900000.00',
    avgCaseDurationDays: 120,
    avgCaseCost: '45000.00',
    currency: 'XOF',
    ...over
  };
}

let indicatorsResult: () => Promise<unknown>;
let countersResult: () => Promise<unknown>;

function mount() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/tenant/a1/rental/lease-endings/indicators']}>
        <Routes>
          <Route path="/tenant/:tenantId/rental/lease-endings/indicators" element={<LeaseEndingsIndicatorsPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  permissionsRef.value = null;
  indicatorsResult = async () => ({ data: { data: indicators() } });
  countersResult = async () => ({
    data: { data: { counters: COUNTERS, period: { from: '2026-12-15', to: '2027-03-15' } } }
  });
  apiGet.mockImplementation((url: string) => (url.endsWith('/indicators') ? indicatorsResult() : countersResult()));
});

async function loaded() {
  await screen.findByText('Loyers à risque à 90 jours', undefined, OPTS);
}

describe('LeaseEndingsIndicatorsPage', () => {
  it('affiche les valeurs et leurs définitions', async () => {
    mount();
    await loaded();
    expect(screen.getByText(/Loyer mensuel des baux qui arrivent à terme dans les 90 jours/)).toBeInTheDocument();
    expect(screen.getByText(/1\D?500\D?000/)).toBeInTheDocument();
    expect(screen.getByText(/72,5\s?%/)).toBeInTheDocument();
    expect(screen.getByText(/Baux reconduits parmi ceux arrivés à terme/)).toBeInTheDocument();
    expect(screen.getByText('12 jours')).toBeInTheDocument();
    expect(screen.getByText(/Jours pendant lesquels les biens dont le départ est connu/)).toBeInTheDocument();
    expect(screen.getByText('8,5 jours')).toBeInTheDocument();
    expect(screen.getByText(/Jours entre la remise des clés et la restitution du dépôt/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voir le calendrier' })).toHaveAttribute(
      'href',
      '/tenant/a1/rental/lease-endings/calendar'
    );
  });

  it('null = « Pas assez de données », 0 jour de vacance = « Aucune vacance prévue », 1 jour au singulier', async () => {
    indicatorsResult = async () => ({
      data: {
        data: indicators({
          renewalRate12m: null,
          plannedVacancyDays90d: 0,
          avgDepositRefundDays: null,
          avgCaseDurationDays: null,
          avgCaseCost: null
        })
      }
    });
    mount();
    await loaded();
    expect(screen.getAllByText('Pas assez de données')).toHaveLength(4);
    expect(screen.getByText('Aucune vacance prévue')).toBeInTheDocument();
  });

  it('un seul jour s’écrit au singulier', async () => {
    indicatorsResult = async () => ({ data: { data: indicators({ plannedVacancyDays90d: 1 }) } });
    mount();
    await loaded();
    expect(screen.getByText('1 jour')).toBeInTheDocument();
  });

  it('sans droit de contentieux : aucune trace du bloc ni du compteur', async () => {
    permissionsRef.value = new Set(['RENTAL_LEASES_VIEW']);
    indicatorsResult = async () => ({
      data: {
        data: indicators({ casesByPhase: {}, claimInLitigation: null, avgCaseDurationDays: null, avgCaseCost: null })
      }
    });
    mount();
    await loaded();
    await screen.findByText('Échus à régulariser', undefined, OPTS);
    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(/contentieux/i);
    expect(text).not.toMatch(/Créance/);
    expect(text).not.toMatch(/Dossiers ouverts/);
    expect(screen.queryByTestId('counter-inLitigation')).toBeNull();
    expect(screen.getByTestId('counter-overdue')).toBeInTheDocument();
  });

  it('même si le serveur renvoyait le bloc, l’absence de droit le masque', async () => {
    permissionsRef.value = new Set(['RENTAL_LEASES_VIEW']);
    mount();
    await loaded();
    expect(screen.queryByText(/Dossiers ouverts par étape/)).toBeNull();
    expect(screen.queryByText(/Créance/)).toBeNull();
  });

  it('avec le droit : bloc complet et cinq étapes, même à zéro', async () => {
    mount();
    await loaded();
    expect(screen.getByText('Dossiers ouverts par étape')).toBeInTheDocument();
    for (const label of ['Amiable', 'Préalable', 'Judiciaire', 'Exécution', 'Clôture']) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    const phase = (label: string) => screen.getByText(label).closest('.ant-card') as HTMLElement;
    expect(within(phase('Amiable')).getByText('3')).toBeInTheDocument();
    expect(within(phase('Préalable')).getByText('0')).toBeInTheDocument();
    expect(screen.getByText('Créance en contentieux')).toBeInTheDocument();
    expect(screen.getByText("Durée moyenne d'une procédure")).toBeInTheDocument();
    expect(screen.getByText('120 jours')).toBeInTheDocument();
    expect(screen.getByText("Coût moyen d'une procédure")).toBeInTheDocument();
  });

  it('« À suivre » : liens avec le compteur et la période, chiffre = valeur renvoyée', async () => {
    mount();
    await loaded();
    const expected: Record<string, number> = COUNTERS;
    for (const [key, value] of Object.entries(expected)) {
      const link = await screen.findByTestId(`counter-${key}`, undefined, OPTS);
      expect(link).toHaveAttribute('href', `/tenant/a1/rental/lease-endings?counter=${key}&period=90d`);
      expect(link).toHaveTextContent(String(value));
    }
  });

  it('erreur des indicateurs : message et Réessayer', async () => {
    indicatorsResult = async () => {
      throw new Error('boom');
    };
    mount();
    expect(await screen.findByText('Impossible de charger les indicateurs', undefined, OPTS)).toBeInTheDocument();
    indicatorsResult = async () => ({ data: { data: indicators() } });
    await userEvent.setup({ delay: null }).click(screen.getByRole('button', { name: 'Réessayer' }));
    await loaded();
  });

  it('compteurs en échec : le reste s’affiche avec un message discret', async () => {
    countersResult = async () => {
      throw new Error('boom');
    };
    mount();
    await loaded();
    expect(await screen.findByText(/Les compteurs ne sont pas disponibles/, undefined, OPTS)).toBeInTheDocument();
    expect(screen.getByText('72,5 %')).toBeInTheDocument();
  });
});
