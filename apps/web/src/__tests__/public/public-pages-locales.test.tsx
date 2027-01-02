/**
 * Lot 4 des langues es/zh/wo : les pages publiques de paiement et de signature
 * formatent leurs dates dans la locale de la langue active, et le texte de
 * consentement reçu du serveur est affiché tel quel. Aucune traduction précise
 * n'est affirmée.
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ChargeCallPaymentPage } from '../../pages/public/ChargeCallPaymentPage';
import { SignaturePage } from '../../pages/public/SignaturePage';
import { changeLanguage } from '../../i18n';
import apiClient from '../../utils/api-client';

vi.mock('../../utils/api-client', () => ({
  __esModule: true,
  default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }
}));

const mocked = apiClient as unknown as { get: ReturnType<typeof vi.fn>; post: ReturnType<typeof vi.fn> };
const ok = (data: unknown) => ({ status: 200, data: { success: true, data } });
const CONSENT = "J'ai lu le document et je consens à le signer électroniquement.";
const DATE = '2026-09-25T12:00:00.000Z';

const LOCALES = [
  ['fr', 'fr-FR'],
  ['en', 'en-US'],
  ['ar', 'ar'],
  ['es', 'es-ES'],
  ['zh', 'zh-CN'],
  ['wo', 'fr-SN']
] as const;

afterEach(async () => {
  cleanup();
  vi.clearAllMocks();
  window.history.replaceState(null, '', '/');
  await changeLanguage('fr');
});

describe.each(LOCALES)('pages publiques en %s', (language, locale) => {
  it("affiche l'échéance d'un appel de charges dans la locale active", async () => {
    await changeLanguage(language);
    window.history.replaceState(null, '', '/payer-charges#jeton-abc');
    mocked.post.mockResolvedValue(
      ok({
        syndicateName: 'Résidence Les Palmiers',
        lotLabel: 'Lot A12',
        period: '3e trimestre 2026',
        dueDate: DATE,
        amountDue: 125000,
        currency: 'FCFA',
        expiresAt: DATE,
        paymentMethods: ['WAVE'],
        simulated: false,
        feesPaidBy: 'CLIENT',
        paymentInProgress: false,
        reviewPending: false
      })
    );

    render(<ChargeCallPaymentPage />);

    expect(await screen.findByText('Lot A12')).toBeInTheDocument();
    expect(screen.getByText(new Date(DATE).toLocaleDateString(locale, { timeZone: 'UTC' }))).toBeInTheDocument();
  });

  it('affiche la date de validité de la signature et le consentement du serveur', async () => {
    await changeLanguage(language);
    mocked.get.mockResolvedValue(
      ok({
        request: { title: 'Bail', status: 'SENT', expiresAt: DATE },
        signer: {
          fullName: 'Awa Traoré',
          role: 'LOCATAIRE',
          status: 'OPENED',
          channel: 'EMAIL',
          maskedContact: 'a***'
        },
        consentText: CONSENT
      })
    );

    render(
      <MemoryRouter initialEntries={['/signer/jeton-abc']}>
        <Routes>
          <Route path="/signer/:token" element={<SignaturePage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText(CONSENT)).toBeInTheDocument();
    expect(screen.getByText(new Date(DATE).toLocaleDateString(locale))).toBeInTheDocument();
  });
});
