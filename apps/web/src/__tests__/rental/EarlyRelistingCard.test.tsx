import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { EarlyRelistingCard } from '../../components/rental/lease-endings/EarlyRelistingCard';

/** Carte « Remise en location anticipée » (spec 053, lot 8) : réseau simulé au niveau d'api-client. */

const apiGet = vi.hoisted(() => vi.fn());
const apiPost = vi.hoisted(() => vi.fn());
const apiDelete = vi.hoisted(() => vi.fn());
const permissionsRef = vi.hoisted(() => ({ value: null as Set<string> | null }));

vi.mock('../../utils/api-client', () => ({
  default: {
    get: (...a: unknown[]) => apiGet(...a),
    post: (...a: unknown[]) => apiPost(...a),
    delete: (...a: unknown[]) => apiDelete(...a)
  },
  FILE_DOWNLOAD_TIMEOUT_MS: 1000
}));
vi.mock('../../hooks/useMenuAccess', () => ({
  useMyMenuAccess: () => ({ permissions: permissionsRef.value, ready: true, failed: false })
}));
vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({ screens: {}, active: 'xl', isMobile: false, isTablet: false, isDesktop: true })
}));

const OPTS = { timeout: 8000 };
const user = () => userEvent.setup({ delay: null });

type State = {
  lease: Record<string, unknown>;
  notices: unknown[];
  exit: unknown;
  exitFails?: boolean;
};
let state: State;

function lease(over: Record<string, unknown> = {}) {
  return {
    id: 'l1',
    status: 'ACTIVE',
    closed_at: null,
    relisting_available_from: null,
    keys_returned_at: null,
    ...over
  };
}

function notice(over: Record<string, unknown> = {}) {
  return {
    id: 'n1',
    leaseId: 'l1',
    kind: 'TENANT_NOTICE',
    status: 'NOTIFIED',
    isLate: false,
    effectiveDate: '2027-03-15',
    createdAt: '2026-12-01T10:00:00.000Z',
    ...over
  };
}

function exitDossier(over: Record<string, unknown> = {}) {
  return { id: 'e1', status: 'OPEN', plannedDepartureDate: '2027-04-10', keysReturnedAt: null, ...over };
}

function mount(props: { readOnly?: boolean } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AntApp>
        <EarlyRelistingCard tenantId="a1" leaseId="l1" readOnly={props.readOnly ?? false} />
      </AntApp>
    </QueryClientProvider>
  );
}

const ANNOUNCE = /Annoncer le bien « bientôt disponible »/;

beforeEach(() => {
  vi.clearAllMocks();
  permissionsRef.value = null;
  state = { lease: lease(), notices: [], exit: null };
  apiGet.mockImplementation(async (url: string) => {
    if (url.endsWith('/notices')) return { data: { data: state.notices } };
    if (url.endsWith('/exit')) {
      if (state.exitFails) throw Object.assign(new Error('403'), { response: { status: 403 } });
      return { data: { data: state.exit } };
    }
    return { data: { success: true, data: state.lease } };
  });
  apiPost.mockResolvedValue({ data: { data: {} } });
  apiDelete.mockResolvedValue({ data: { data: {} } });
});

async function ready() {
  await screen.findByText(/Le bien ne passe « Disponible » qu'à la remise des clés/, undefined, OPTS);
}

describe('EarlyRelistingCard', () => {
  it('sans congé ni sortie : texte explicatif, aucun bouton', async () => {
    mount();
    await ready();
    expect(
      screen.getByText(/Cette annonce est possible dès qu'un congé ou un préavis est notifié/)
    ).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('congé notifié non tardif : bouton désactivé sans date, puis POST avec la date choisie', async () => {
    state.notices = [notice()];
    mount();
    await ready();
    const button = await screen.findByRole('button', { name: ANNOUNCE }, OPTS);
    expect(button).toBeDisabled();
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: '20/03/2027' } });
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 13 });
    await waitFor(() => expect(button).toBeEnabled(), OPTS);
    await user().click(button);
    await waitFor(() => expect(apiPost).toHaveBeenCalledTimes(1), OPTS);
    expect(apiPost).toHaveBeenCalledWith('/tenants/a1/rental/leases/l1/early-relisting', {
      availableFrom: '2027-03-20'
    });
    expect(await screen.findByText('Bien annoncé « bientôt disponible ».', undefined, OPTS)).toBeInTheDocument();
  });

  it('congé tardif ou brouillon : non éligible', async () => {
    state.notices = [notice({ id: 'n1', isLate: true }), notice({ id: 'n2', status: 'DRAFT' })];
    mount();
    await ready();
    expect(await screen.findByText(/Cette annonce est possible dès qu'un congé/, undefined, OPTS)).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('sortie ouverte seule : éligible', async () => {
    state.exit = exitDossier();
    mount();
    await ready();
    expect(await screen.findByRole('button', { name: ANNOUNCE }, OPTS)).toBeInTheDocument();
  });

  it('la lecture de la sortie en échec vaut « pas de sortie »', async () => {
    state.exitFails = true;
    mount();
    await ready();
    expect(await screen.findByText(/Cette annonce est possible dès qu'un congé/, undefined, OPTS)).toBeInTheDocument();
  });

  it('date minimale : la veille de la date d’effet est désactivée', async () => {
    state.notices = [notice({ effectiveDate: '2027-03-15' })];
    mount();
    await ready();
    await screen.findByRole('button', { name: ANNOUNCE }, OPTS);
    const input = screen.getByRole('textbox');
    await user().click(input);
    const before = await waitFor(() => {
      const cell = document.querySelector('td[title="2027-03-14"]');
      if (!cell) {
        fireEvent.change(input, { target: { value: '15/03/2027' } });
        throw new Error('calendrier non ouvert sur mars 2027');
      }
      return cell;
    }, OPTS);
    expect(before).toHaveClass('ant-picker-cell-disabled');
    expect(document.querySelector('td[title="2027-03-15"]')).not.toHaveClass('ant-picker-cell-disabled');
  });

  it('date posée : bandeau, puis annulation après confirmation', async () => {
    state.lease = lease({ relisting_available_from: '2027-03-20' });
    state.notices = [notice()];
    mount();
    expect(
      await screen.findByText(/Annoncé « bientôt disponible » à partir du 20\/03\/2027/, undefined, OPTS)
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: ANNOUNCE })).toBeNull();
    await user().click(screen.getByRole('button', { name: "Annuler l'annonce" }));
    expect(apiDelete).not.toHaveBeenCalled();
    const confirm = await screen.findAllByRole('button', { name: "Annuler l'annonce" }, OPTS);
    await user().click(confirm[confirm.length - 1]);
    await waitFor(() => expect(apiDelete).toHaveBeenCalledWith('/tenants/a1/rental/leases/l1/early-relisting'), OPTS);
  });

  it('readOnly : aucun bouton d’écriture', async () => {
    state.notices = [notice()];
    state.lease = lease({ relisting_available_from: '2027-03-20' });
    mount({ readOnly: true });
    await screen.findByText(/Annoncé « bientôt disponible » à partir du/, undefined, OPTS);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('sans PROPERTIES_EDIT : aucun bouton d’écriture', async () => {
    permissionsRef.value = new Set(['RENTAL_LEASES_EDIT']);
    state.notices = [notice()];
    mount();
    await ready();
    expect(
      await screen.findByText(/Vous n'avez pas le droit de modifier cette annonce/, undefined, OPTS)
    ).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('bail clos : lecture seule avec message', async () => {
    state.lease = lease({ closed_at: '2027-01-01T00:00:00.000Z' });
    state.notices = [notice()];
    mount();
    expect(await screen.findByText('Ce bail est clos : il est en lecture seule.', undefined, OPTS)).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('clés rendues : date figée, sans annulation', async () => {
    state.lease = lease({ relisting_available_from: '2027-03-20' });
    state.exit = exitDossier({ keysReturnedAt: '2027-03-18T09:00:00.000Z' });
    mount();
    expect(
      await screen.findByText('Les clés sont rendues : la date ne peut plus être modifiée.', undefined, OPTS)
    ).toBeInTheDocument();
    expect(screen.getByText(/à partir du 20\/03\/2027/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('affiche le message du serveur sur une erreur 409', async () => {
    state.notices = [notice()];
    apiPost.mockRejectedValue({ response: { status: 409, data: { message: 'Les clés sont déjà rendues.' } } });
    mount();
    await ready();
    const button = await screen.findByRole('button', { name: ANNOUNCE }, OPTS);
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: '20/03/2027' } });
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 13 });
    await waitFor(() => expect(button).toBeEnabled(), OPTS);
    await user().click(button);
    expect(await screen.findByText('Les clés sont déjà rendues.', undefined, OPTS)).toBeInTheDocument();
  });

  it('erreur de lecture : message et Réessayer', async () => {
    apiGet.mockRejectedValue(new Error('boom'));
    mount();
    expect(
      await screen.findByText(/Impossible de charger les données de cette annonce/, undefined, OPTS)
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument();
  });
});
