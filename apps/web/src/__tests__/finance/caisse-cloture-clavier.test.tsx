import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { App as AntApp } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Caisse } from '../../pages/finance/Caisse';
import type { CashSession } from '../../services/cash-sessions-service';

/** Modale de clôture de caisse : focus à l'ouverture, Entrée ne clôture pas. */

const getCurrentCashSession = vi.fn();
const openCashSession = vi.fn();
const closeCashSession = vi.fn();
const validateCashSession = vi.fn();
const listCashSessions = vi.fn();
const getCashSession = vi.fn();

vi.mock('../../services/cash-sessions-service', () => ({
  getCurrentCashSession: (...a: unknown[]) => getCurrentCashSession(...a),
  openCashSession: (...a: unknown[]) => openCashSession(...a),
  closeCashSession: (...a: unknown[]) => closeCashSession(...a),
  validateCashSession: (...a: unknown[]) => validateCashSession(...a),
  listCashSessions: (...a: unknown[]) => listCashSessions(...a),
  getCashSession: (...a: unknown[]) => getCashSession(...a)
}));

// Permissions de la personne connectée : `null` = aucune restriction
// (administrateur d'agence). Un test les restreint pour le Comptable ou le
// Gestionnaire (BUG-2026-09-29-006).
const permissionsDetenues = null as Set<string> | null;
vi.mock('../../hooks/useMenuAccess', () => ({
  useMyMenuAccess: () => ({ disabled: new Set<string>(), permissions: permissionsDetenues, ready: true })
}));

// Personne connectée : ni le caissier des sessions de test (`user-1`) par défaut.
const utilisateurId = 'user-99';
vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: utilisateurId } })
}));

vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({ screens: {}, active: 'lg', isMobile: false, isTablet: false, isDesktop: true })
}));

// `TreasuryAccountSelector` (lot 10) appelle `listTreasuryAccounts` : sans ce
// mock, Vitest laisserait partir une vraie requête réseau depuis le
// formulaire d'ouverture.
vi.mock('../../services/treasury-service', () => ({
  listTreasuryAccounts: vi.fn().mockResolvedValue([])
}));

function sessionOuverte(overrides: Partial<CashSession> = {}): CashSession {
  return {
    id: 'sess-1',
    number: 'CAI-2026-0001',
    cashierUserId: 'user-1',
    cashierName: 'Awa Koné',
    status: 'OPEN',
    openedAt: '2026-09-23T08:00:00.000Z',
    openingFloat: 50_000,
    openingNote: null,
    treasuryAccountId: 'caisse-1',
    treasuryLabel: 'Caisse principale · 5711',
    closedAt: null,
    expected: {
      receipts: 120_000,
      disbursements: 20_000,
      amount: 150_000,
      lines: [
        { kind: 'RENT_PAYMENT', label: 'Loyer — BAIL-2026-0012', amount: 120_000, at: '2026-09-23T09:00:00.000Z' },
        { kind: 'CASH_VOUCHER', label: 'Pièce de caisse PC-2026-0004', amount: -20_000, at: '2026-09-23T10:00:00.000Z' }
      ]
    },
    countedAmount: null,
    denominations: null,
    difference: null,
    differenceReason: null,
    validatedAt: null,
    validatedByName: null,
    validationComment: null,
    ...overrides
  };
}

/** Expose l'URL courante pour vérifier les clés `det.*`. */
const SondeUrl: React.FC = () => <output data-testid="url">{useLocation().search}</output>;

function mount(url = '/tenant/agence-1/finance/caisse') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AntApp>
        <MemoryRouter initialEntries={[url]}>
          <SondeUrl />
          <Routes>
            <Route path="/tenant/:tenantId/finance/caisse" element={<Caisse />} />
          </Routes>
        </MemoryRouter>
      </AntApp>
    </QueryClientProvider>
  );
}

describe('Clôture de caisse au clavier', () => {
  it('place le focus sur le premier champ et ne clôture pas avec Entrée', async () => {
    const user = userEvent.setup();
    getCurrentCashSession.mockResolvedValue(
      sessionOuverte({ expected: { receipts: 0, disbursements: 0, amount: 10_000, lines: [] } })
    );
    listCashSessions.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 });
    mount();

    await user.click(await screen.findByRole('button', { name: /Clôturer la caisse/ }, { timeout: 8000 }));
    await waitFor(() => expect(document.activeElement?.id).toBe('caisse-billet-10000'));
    await user.keyboard('1{Enter}{Enter}');

    expect(closeCashSession).not.toHaveBeenCalled();
  }, 30_000);
});
