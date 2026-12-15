import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { App as AntApp } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import LeaseEndingsCalendarPage from '../../pages/rental/LeaseEndingsCalendarPage';

/** Calendrier des échéances (spec 053, lot 8) : api-client simulé, français imposé par setupTests. */

const apiGet = vi.hoisted(() => vi.fn());
const permissionsRef = vi.hoisted(() => ({ value: null as Set<string> | null }));

vi.mock('../../utils/api-client', () => ({
  __esModule: true,
  default: { get: (...a: unknown[]) => apiGet(...a) },
  FILE_DOWNLOAD_TIMEOUT_MS: 120000
}));

vi.mock('../../hooks/useMenuAccess', () => ({
  useMyMenuAccess: () => ({ permissions: permissionsRef.value, ready: true, failed: false })
}));

vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({ screens: {}, active: 'xl', isMobile: false, isTablet: false, isDesktop: true })
}));

function Where() {
  const loc = useLocation();
  return <div data-testid="where">{loc.pathname + loc.search}</div>;
}

function ev(overrides: Record<string, unknown>) {
  return {
    id: 'e',
    type: 'TERM',
    date: '2026-12-10',
    at: null,
    title: 'Titre',
    leaseId: 'bail-1',
    legalCaseId: null,
    link: '/ignore',
    ...overrides
  };
}

const EVENTS = [
  ev({ id: 'a', type: 'DEPOSIT_REFUND_DEADLINE', date: '2026-12-20', title: 'Restitution BX-3' }),
  ev({ id: 'b', type: 'TERM', date: '2026-12-10', title: 'Terme BX-1' }),
  ev({ id: 'c', type: 'NOTICE_DEADLINE', date: '2026-12-10', title: 'Congé BX-2', leaseId: 'bail-2' }),
  ev({ id: 'notice-effect:n1', type: 'TERM', date: '2026-12-15', title: 'Effet du congé BX-4', leaseId: 'bail-4' }),
  ev({
    id: 'keys:x1',
    type: 'EXIT_INSPECTION',
    date: '2026-12-16',
    title: 'Remise des clés prévue BX-6',
    leaseId: 'bail-6'
  }),
  ev({ id: 'd', type: 'HEARING', date: '2026-12-18', title: 'Audience BX-5', legalCaseId: 'dossier-9' })
];

function renderPage(url = '/tenant/agence-1/rental/lease-endings/calendar?mois=2026-12') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <AntApp>
        <MemoryRouter initialEntries={[url]}>
          <Where />
          <Routes>
            <Route path="/tenant/:tenantId/rental/lease-endings/calendar" element={<LeaseEndingsCalendarPage />} />
          </Routes>
        </MemoryRouter>
      </AntApp>
    </QueryClientProvider>
  );
}

const T = { timeout: 8000 };

function calendarCalls() {
  return apiGet.mock.calls.filter(c => String(c[0]).endsWith('/calendar'));
}
function lastCalendarParams() {
  const calls = calendarCalls();
  return (calls[calls.length - 1][1] as { params: Record<string, string> }).params;
}

beforeEach(() => {
  apiGet.mockReset();
  permissionsRef.value = null;
  apiGet.mockImplementation((url: string) =>
    String(url).endsWith('.ics')
      ? Promise.resolve({ data: new Blob(['BEGIN:VCALENDAR']) })
      : Promise.resolve({ data: { data: EVENTS } })
  );
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Calendrier des échéances', () => {
  it('groupe les événements par jour, dans l’ordre, un titre par date', async () => {
    renderPage();
    await screen.findByText('Terme BX-1', undefined, T);
    const headings = screen.getAllByRole('heading', { level: 3 });
    expect(headings).toHaveLength(5);
    expect(headings[0].textContent).toContain('10 décembre 2026');
    expect(headings[1].textContent).toContain('15 décembre 2026');
    expect(headings[2].textContent).toContain('16 décembre 2026');
    expect(headings[3].textContent).toContain('18 décembre 2026');
    expect(headings[4].textContent).toContain('20 décembre 2026');
    const firstDay = headings[0].closest('section') as HTMLElement;
    expect(within(firstDay).getAllByRole('listitem')).toHaveLength(2);
    expect(within(firstDay).getByText('Terme du bail')).toBeInTheDocument();
    // Les deux événements qui partagent un type du contrat ont leur propre pastille.
    expect(screen.getByText('Effet du congé')).toBeInTheDocument();
    expect(screen.getByText('Remise des clés prévue')).toBeInTheDocument();
    expect(screen.getByText('6 échéance(s) sur ce mois.')).toBeInTheDocument();
  });

  it('construit les liens par type, sans se servir de event.link', async () => {
    renderPage();
    const href = async (title: string) => (await screen.findByRole('link', { name: title }, T)).getAttribute('href');
    expect(await href('Terme BX-1')).toBe('/tenant/agence-1/rental/leases/bail-1?onglet=ending');
    expect(await href('Congé BX-2')).toBe('/tenant/agence-1/rental/leases/bail-2?onglet=notices');
    expect(await href('Restitution BX-3')).toBe('/tenant/agence-1/rental/leases/bail-1?onglet=exit');
    expect(await href('Effet du congé BX-4')).toBe('/tenant/agence-1/rental/leases/bail-4?onglet=notices');
    expect(await href('Audience BX-5')).toBe('/tenant/agence-1/rental/legal-cases/dossier-9');
  });

  it('envoie les bornes du mois de l’URL, février bissextile compris', async () => {
    renderPage('/tenant/agence-1/rental/lease-endings/calendar?mois=2028-02');
    await screen.findByText('Terme BX-1', undefined, T);
    expect(lastCalendarParams()).toMatchObject({ from: '2028-02-01', to: '2028-02-29' });
  });

  it('envoie du 1er au 31 pour 2026-12', async () => {
    renderPage();
    await screen.findByText('Terme BX-1', undefined, T);
    expect(lastCalendarParams()).toMatchObject({ from: '2026-12-01', to: '2026-12-31' });
  });

  it('change de mois par le bouton : URL mise à jour et nouvelle requête', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Terme BX-1', undefined, T);
    await user.click(screen.getByRole('button', { name: 'Mois suivant' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toContain('mois=2027-01'), T);
    await waitFor(() => expect(lastCalendarParams()).toMatchObject({ from: '2027-01-01', to: '2027-01-31' }), T);
    await user.click(screen.getByRole('button', { name: 'Mois précédent' }));
    await user.click(screen.getByRole('button', { name: 'Mois précédent' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toContain('mois=2026-11'), T);
    await waitFor(() => expect(lastCalendarParams()).toMatchObject({ from: '2026-11-01', to: '2026-11-30' }), T);
  });

  it('un mois invalide donne le mois courant', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-15T10:00:00'));
    renderPage('/tenant/agence-1/rental/lease-endings/calendar?mois=2026-13');
    await screen.findByText('Terme BX-1', undefined, T);
    expect(lastCalendarParams()).toMatchObject({ from: '2026-12-01', to: '2026-12-31' });
  });

  it('repère aujourd’hui', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-15T10:00:00'));
    renderPage();
    await screen.findByText('Terme BX-1', undefined, T);
    const today = screen.getAllByRole('heading', { level: 3 }).find(h => h.getAttribute('aria-current') === 'date');
    expect(today?.textContent).toContain('15 décembre 2026');
    expect(today?.textContent).toContain("Aujourd'hui");
  });

  it('sans RENTAL_LITIGATION_VIEW : pas d’audiences, jamais dans la requête', async () => {
    permissionsRef.value = new Set(['RENTAL_VIEW']);
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Terme BX-1', undefined, T);
    const types = lastCalendarParams().types.split(',');
    expect(types).not.toContain('HEARING');
    expect(types).not.toContain('LEGAL_DEADLINE');
    expect(types).toContain('TERM');
    await user.click(screen.getByRole('combobox', { name: "Types d'échéances" }));
    await waitFor(
      () =>
        expect(
          document.querySelector('.ant-select-item-option[title="Terme du bail et effet des congés"]')
        ).not.toBeNull(),
      T
    );
    expect(document.querySelector('.ant-select-item-option[title="Audiences"]')).toBeNull();
    expect(document.querySelector('.ant-select-item-option[title="Échéances de procédure"]')).toBeNull();
  });

  it('avec le droit : audiences et échéances de procédure proposées et demandées', async () => {
    permissionsRef.value = new Set(['RENTAL_LITIGATION_VIEW']);
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Terme BX-1', undefined, T);
    const types = lastCalendarParams().types.split(',');
    expect(types).toEqual(expect.arrayContaining(['HEARING', 'LEGAL_DEADLINE']));
    await user.click(screen.getByRole('combobox', { name: "Types d'échéances" }));
    await waitFor(() => expect(document.querySelector('.ant-select-item-option[title="Audiences"]')).not.toBeNull(), T);
    expect(document.querySelector('.ant-select-item-option[title="Échéances de procédure"]')).not.toBeNull();
  });

  it('exporte en .ics avec les mêmes bornes, sans types de contentieux', async () => {
    const user = userEvent.setup();
    const createObjectURL = vi.fn(() => 'blob:fake');
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const timers = vi.spyOn(globalThis, 'setTimeout');
    const downloads: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push(this.download);
    });
    renderPage();
    await screen.findByText('Terme BX-1', undefined, T);
    await user.click(screen.getByRole('button', { name: /Exporter vers mon agenda/ }));
    await waitFor(() => expect(downloads).toEqual(['fins-de-bail.ics']), T);
    const icsCall = apiGet.mock.calls.find(c => String(c[0]).endsWith('/calendar.ics'));
    expect(icsCall?.[0]).toBe('/tenants/agence-1/rental/lease-endings/calendar.ics');
    const params = (icsCall?.[1] as { params: Record<string, string> }).params;
    expect(params).toMatchObject({ from: '2026-12-01', to: '2026-12-31' });
    expect(params.types).not.toMatch(/HEARING|LEGAL_DEADLINE/);
    expect(createObjectURL).toHaveBeenCalled();
    // La révocation est différée (le téléchargement peut être annulé sous Firefox et Safari).
    expect(revokeObjectURL).not.toHaveBeenCalled();
    const deferred = timers.mock.calls.filter(call => typeof call[1] === 'number' && call[1] >= 1000);
    expect(deferred.length).toBeGreaterThan(0);
    for (const call of deferred) (call[0] as () => void)();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:fake');
    timers.mockRestore();
    click.mockRestore();
  });

  it('affiche un message si l’export échoue', async () => {
    const user = userEvent.setup();
    apiGet.mockImplementation((url: string) =>
      String(url).endsWith('.ics')
        ? Promise.reject(new Error('Export impossible'))
        : Promise.resolve({ data: { data: EVENTS } })
    );
    renderPage();
    await screen.findByText('Terme BX-1', undefined, T);
    await user.click(screen.getByRole('button', { name: /Exporter vers mon agenda/ }));
    expect(await screen.findByText('Téléchargement impossible.', undefined, T)).toBeInTheDocument();
  });

  it('affiche le message du serveur quand l’export est refusé (erreur reçue en blob)', async () => {
    const user = userEvent.setup();
    const serverMessage = "Trop d'événements pour l'export : réduisez la période ou les types.";
    apiGet.mockImplementation((url: string) =>
      String(url).endsWith('.ics')
        ? Promise.reject({
            response: { status: 400, data: new Blob([JSON.stringify({ success: false, message: serverMessage })]) }
          })
        : Promise.resolve({ data: { data: EVENTS } })
    );
    renderPage();
    await screen.findByText('Terme BX-1', undefined, T);
    await user.click(screen.getByRole('button', { name: /Exporter vers mon agenda/ }));
    expect(await screen.findByText(serverMessage, undefined, T)).toBeInTheDocument();
  });

  it('désactive l’export quand seuls des types de contentieux sont choisis', async () => {
    const user = userEvent.setup();
    permissionsRef.value = new Set(['RENTAL_LITIGATION_VIEW']);
    renderPage('/tenant/agence-1/rental/lease-endings/calendar?mois=2026-12&types=HEARING,LEGAL_DEADLINE');
    await screen.findByText('Audience BX-5', undefined, T);
    const button = screen.getByRole('button', { name: /Exporter vers mon agenda/ });
    expect(button).toBeDisabled();
    expect(apiGet.mock.calls.some(c => String(c[0]).endsWith('/calendar.ics'))).toBe(false);
    await user.hover(button.parentElement as HTMLElement);
    expect(
      await screen.findByText('Les audiences et échéances de procédure ne sont pas exportées.', undefined, T)
    ).toBeInTheDocument();
  });

  it('état vide', async () => {
    apiGet.mockResolvedValue({ data: { data: [] } });
    renderPage();
    expect(await screen.findByText('Aucune échéance sur ce mois.', undefined, T)).toBeInTheDocument();
  });

  it('état d’erreur avec Réessayer', async () => {
    const user = userEvent.setup();
    apiGet.mockRejectedValueOnce(new Error('Panne'));
    renderPage();
    const retry = await screen.findByRole('button', { name: /Réessayer/ }, T);
    await user.click(retry);
    expect(await screen.findByText('Terme BX-1', undefined, T)).toBeInTheDocument();
  });

  it('état de chargement : pas d’écran blanc', async () => {
    apiGet.mockReturnValue(new Promise(() => {}));
    const { container } = renderPage();
    expect(container.textContent).toContain('Calendrier des échéances');
    expect(screen.queryByText('Aucune échéance sur ce mois.')).toBeNull();
  });
});
