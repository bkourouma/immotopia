import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { DocumentCatalogView } from '../../components/document-generator/DocumentCatalogView';
import { DocumentGeneratorPage } from '../../pages/documents/generator/DocumentGeneratorPage';
import type { DocumentCatalog, DocumentTypeDef } from '../../types/document-generator';

/**
 * Générateur de documents — écran Catalogue et page d'accueil.
 * Le service réseau et l'onglet Historique (autre lot) sont mockés.
 */

const getCatalog = vi.fn();

vi.mock('../../services/document-generator-service', () => ({
  getCatalog: (...a: unknown[]) => getCatalog(...a)
}));

vi.mock('../../components/document-generator/HistoryTab', () => ({
  HistoryTab: ({ tenantId, types }: { tenantId: string; types: DocumentTypeDef[] }) => (
    <div data-testid="history-tab">
      historique {tenantId} ({types.length})
    </div>
  )
}));

function makeType(
  key: string,
  categoryKey: string,
  label: string,
  extra: Partial<DocumentTypeDef> = {}
): DocumentTypeDef {
  return {
    key,
    categoryKey,
    label,
    description: `Description de ${label}`,
    keywords: [],
    requiredPermission: 'DOCUMENT_GENERATOR_USE',
    steps: [],
    formats: ['pdf', 'docx'],
    source: 'engine',
    ...extra
  };
}

const CATALOG: DocumentCatalog = {
  categories: [
    { key: 'locatif', label: 'Locatif', count: 3 },
    { key: 'travaux', label: 'Travaux', count: 2 },
    { key: 'juridique', label: 'Juridique', count: 1 }
  ],
  types: [
    makeType('lease-habitation', 'locatif', "Bail d'habitation", { keywords: ['contrat', 'location'] }),
    makeType('receipt', 'locatif', 'Quittance de loyer', { formats: ['pdf'] }),
    makeType('termination', 'locatif', 'Résiliation de bail', { keywords: ['congé'] }),
    makeType('intervention-sheet', 'travaux', "Fiche d'intervention"),
    makeType('quote-request', 'travaux', 'Demande de devis'),
    makeType('formal-notice', 'juridique', 'Mise en demeure', { description: 'Courrier de relance' })
  ]
};

beforeEach(() => {
  vi.clearAllMocks();
  getCatalog.mockResolvedValue(CATALOG);
});

function cartes() {
  return screen.getAllByRole('button', { name: /^Créer le document/ });
}

describe('DocumentCatalogView', () => {
  it('affiche toutes les cartes, regroupées par catégorie', () => {
    render(<DocumentCatalogView catalog={CATALOG} onSelect={vi.fn()} />);

    expect(cartes()).toHaveLength(6);
    expect(screen.getByRole('heading', { level: 2, name: /Locatif/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: /Travaux/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: /Juridique/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Tous/ })).toHaveTextContent('Tous(6)');
  });

  it('filtre par la recherche, sans tenir compte des accents, et met à jour les compteurs', async () => {
    const user = userEvent.setup({ delay: null });
    render(<DocumentCatalogView catalog={CATALOG} onSelect={vi.fn()} />);

    await user.type(screen.getByRole('textbox', { name: 'Rechercher un type de document' }), 'resiliation');

    expect(cartes()).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Créer le document : Résiliation de bail' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Tous/ })).toHaveTextContent('Tous(1)');
    expect(screen.getByRole('button', { name: /Locatif/ })).toHaveTextContent('Locatif(1)');
    // Une catégorie sans résultat est grisée.
    expect(screen.getByRole('button', { name: /Travaux/ })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('1 type de document affiché');
  });

  it('cherche aussi dans la description et les mots-clés', async () => {
    const user = userEvent.setup({ delay: null });
    render(<DocumentCatalogView catalog={CATALOG} onSelect={vi.fn()} />);
    const champ = screen.getByRole('textbox', { name: 'Rechercher un type de document' });

    await user.type(champ, 'conge');
    expect(cartes()).toHaveLength(1);

    await user.clear(champ);
    await user.type(champ, 'relance');
    expect(screen.getByRole('button', { name: /Mise en demeure/ })).toBeInTheDocument();
    expect(cartes()).toHaveLength(1);
  });

  it('un chip de catégorie filtre la liste et porte aria-pressed', async () => {
    const user = userEvent.setup({ delay: null });
    render(<DocumentCatalogView catalog={CATALOG} onSelect={vi.fn()} />);

    const travaux = screen.getByRole('button', { name: /Travaux/ });
    expect(travaux).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: /Tous/ })).toHaveAttribute('aria-pressed', 'true');

    await user.click(travaux);

    expect(travaux).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /Tous/ })).toHaveAttribute('aria-pressed', 'false');
    expect(cartes()).toHaveLength(2);
    // Liste plate : plus de titres de section.
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Tous/ }));
    expect(cartes()).toHaveLength(6);
  });

  it('affiche « aucun résultat » et « Effacer les filtres » rétablit la liste', async () => {
    const user = userEvent.setup({ delay: null });
    render(<DocumentCatalogView catalog={CATALOG} onSelect={vi.fn()} />);

    await user.click(screen.getByRole('button', { name: /Travaux/ }));
    await user.type(screen.getByRole('textbox', { name: 'Rechercher un type de document' }), 'zzzz');

    expect(screen.queryAllByRole('button', { name: /^Créer le document/ })).toHaveLength(0);
    expect(screen.getAllByText('Aucun résultat').length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: 'Effacer les filtres' }));

    expect(cartes()).toHaveLength(6);
    expect(screen.getByRole('textbox', { name: 'Rechercher un type de document' })).toHaveValue('');
    expect(screen.getByRole('button', { name: /Tous/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('affiche un état vide quand le catalogue ne contient aucun type', () => {
    render(<DocumentCatalogView catalog={{ categories: [], types: [] }} onSelect={vi.fn()} />);
    expect(screen.getByText('Aucun modèle disponible')).toBeInTheDocument();
  });

  it('un clic et la touche Entrée sur une carte appellent onSelect avec le bon type', async () => {
    const user = userEvent.setup({ delay: null });
    const onSelect = vi.fn();
    render(<DocumentCatalogView catalog={CATALOG} onSelect={onSelect} />);

    await user.click(screen.getByRole('button', { name: 'Créer le document : Quittance de loyer' }));
    expect(onSelect).toHaveBeenLastCalledWith(CATALOG.types[1]);

    const carte = screen.getByRole('button', { name: 'Créer le document : Demande de devis' });
    carte.focus();
    await user.keyboard('{Enter}');
    expect(onSelect).toHaveBeenLastCalledWith(CATALOG.types[4]);
    expect(onSelect).toHaveBeenCalledTimes(2);

    // Formats affichés sur la carte.
    const quittance = screen.getByRole('button', { name: 'Créer le document : Quittance de loyer' });
    expect(within(quittance).getByText('PDF')).toBeInTheDocument();
    expect(within(quittance).queryByText('DOCX')).not.toBeInTheDocument();
  });
});

function LieuCourant() {
  const loc = useLocation();
  return <div data-testid="lieu">{loc.pathname + loc.search}</div>;
}

function montePage(entree: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[entree]}>
        <Routes>
          <Route path="/tenant/:tenantId/document-generator" element={<DocumentGeneratorPage />} />
          <Route path="/tenant/:tenantId/document-generator/new/:typeKey" element={<LieuCourant />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('DocumentGeneratorPage', () => {
  it('charge le catalogue de l’agence et navigue vers l’assistant au clic sur une carte', async () => {
    const user = userEvent.setup({ delay: null });
    montePage('/tenant/agence-1/document-generator');

    const carte = await screen.findByRole('button', { name: "Créer le document : Bail d'habitation" });
    expect(getCatalog).toHaveBeenCalledWith('agence-1');
    expect(screen.getByRole('heading', { level: 1, name: 'Générateur de documents' })).toBeInTheDocument();
    expect(screen.queryByTestId('history-tab')).not.toBeInTheDocument();

    await user.click(carte);

    expect(await screen.findByTestId('lieu')).toHaveTextContent(
      '/tenant/agence-1/document-generator/new/lease-habitation'
    );
  });

  it('affiche l’historique avec ?tab=history, et seulement dans cet onglet', async () => {
    const user = userEvent.setup({ delay: null });
    montePage('/tenant/agence-1/document-generator?tab=history');

    expect(await screen.findByTestId('history-tab')).toHaveTextContent('historique agence-1 (6)');
    expect(screen.queryAllByRole('button', { name: /^Créer le document/ })).toHaveLength(0);

    await user.click(screen.getByRole('tab', { name: 'Catalogue' }));
    await waitFor(() => expect(screen.queryByTestId('history-tab')).not.toBeInTheDocument());
    expect(await screen.findByRole('button', { name: /Quittance de loyer/ })).toBeInTheDocument();
  });

  it('propose de réessayer quand le catalogue ne se charge pas', async () => {
    getCatalog.mockRejectedValueOnce(new Error('réseau'));
    montePage('/tenant/agence-1/document-generator');

    const retry = await screen.findByRole('button', { name: 'Réessayer' });
    await userEvent.setup({ delay: null }).click(retry);

    expect(await screen.findByRole('button', { name: /Quittance de loyer/ })).toBeInTheDocument();
  });

  it('affiche un écran d’accès refusé sur une réponse 403', async () => {
    getCatalog.mockRejectedValueOnce({ response: { status: 403 } });
    montePage('/tenant/agence-1/document-generator');

    expect(await screen.findByText('Accès non autorisé')).toBeInTheDocument();
  });
});
