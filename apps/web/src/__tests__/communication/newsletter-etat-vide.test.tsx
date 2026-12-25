import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { NewsletterCampaignsPage } from '../../pages/newsletter/NewsletterCampaignsPage';
import { NewsletterTemplatesPage } from '../../pages/newsletter/NewsletterTemplatesPage';

/** Newsletter : l'état vide propose la création, comme le bouton d'en-tête. */

vi.mock('../../utils/api-client', () => ({
  default: {
    get: vi.fn((url: string) =>
      Promise.resolve({
        data: url.includes('campaigns')
          ? { campaigns: [], pagination: { total: 0, page: 1, limit: 20, totalPages: 0 } }
          : []
      })
    )
  }
}));
vi.mock('../../components/newsletter/CampaignForm', () => ({ CampaignForm: () => <div>formulaire campagne</div> }));
vi.mock('../../components/HtmlCodeEditor', () => ({ HtmlCodeEditor: () => null }));

const T = { timeout: 8000 };

function mount(element: React.ReactElement) {
  return render(
    <AntApp>
      <MemoryRouter initialEntries={['/tenant/t1/n']}>
        <Routes>
          <Route path="/tenant/:tenantId/n" element={element} />
        </Routes>
      </MemoryRouter>
    </AntApp>
  );
}

describe('Newsletter — état vide avec action', () => {
  it.each([
    ['campagnes', <NewsletterCampaignsPage />, 'Aucune campagne pour le moment.', /Nouvelle campagne/],
    ['modèles', <NewsletterTemplatesPage />, /Aucun template\./, /Nouveau template/]
  ])('%s : le bouton de l’état vide ouvre la création', async (_nom, page, texte, bouton) => {
    const user = userEvent.setup();
    mount(page);
    await screen.findByText(texte, undefined, T);
    const boutons = screen.getAllByRole('button', { name: bouton });
    expect(boutons).toHaveLength(2);
    await user.click(boutons[1]);
    expect(await screen.findByRole('dialog', undefined, T)).toBeInTheDocument();
  });
});
