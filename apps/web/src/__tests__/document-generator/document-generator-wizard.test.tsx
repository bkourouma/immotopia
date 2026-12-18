import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp } from 'antd';
import { AxiosError } from 'axios';
import { DocumentGeneratorWizardPage } from '../../pages/documents/generator/DocumentGeneratorWizardPage';
import * as service from '../../services/document-generator-service';
import { saveBlob } from '../../utils/save-blob';
import type { DocumentCatalog, DocumentTypeDef } from '../../types/document-generator';

/** Assistant « Générateur de documents » : parcours bail, de la sélection à l'écran de succès. */

vi.mock('../../services/document-generator-service', () => ({
  getCatalog: vi.fn(),
  prefill: vi.fn(),
  generateDocument: vi.fn(),
  downloadGeneratedDocument: vi.fn()
}));
vi.mock('../../utils/save-blob', () => ({
  saveBlob: vi.fn(),
  filenameFromDisposition: vi.fn()
}));

// Les Select antd sont pénibles en jsdom : un sélecteur d'entité réduit à des boutons.
vi.mock('../../components/document-generator/EntityStepField', () => {
  const OPTIONS: Record<string, Array<{ id: string; label: string }>> = {
    property: [
      { id: 'p1', label: 'Bien Alpha' },
      { id: 'p2', label: 'Bien Beta' }
    ],
    lease: [
      { id: 'l1', label: 'Bail A' },
      { id: 'l2', label: 'Bail B' }
    ]
  };
  return {
    EntityStepField: ({
      step,
      value,
      onChange,
      disabled
    }: {
      step: { key: string; label: string };
      value?: string;
      onChange: (id: string | undefined, option?: { id: string; label: string }) => void;
      disabled?: boolean;
    }) => (
      <div data-testid={`entity-${step.key}`} data-value={value ?? ''}>
        {(OPTIONS[step.key] ?? []).map(option => (
          <button key={option.id} type="button" disabled={disabled} onClick={() => onChange(option.id, option)}>
            {option.label}
          </button>
        ))}
        <button type="button" disabled={disabled} onClick={() => onChange(undefined)}>
          {`Effacer ${step.label}`}
        </button>
      </div>
    )
  };
});

const bail: DocumentTypeDef = {
  key: 'lease-habitation',
  categoryKey: 'locatif',
  label: 'Bail habitation',
  description: "Contrat de location d'un logement.",
  keywords: [],
  requiredPermission: 'RENTAL_DOCUMENTS_GENERATE',
  formats: ['pdf', 'docx'],
  source: 'builtin-docx-template',
  steps: [
    { kind: 'entity', key: 'property', entity: 'property', label: 'Bien', required: true },
    { kind: 'entity', key: 'lease', entity: 'lease', label: 'Bail', required: false, dependsOn: 'property' },
    {
      kind: 'form',
      key: 'conditions',
      label: 'Conditions',
      fields: [
        { key: 'rent', label: 'Loyer mensuel', type: 'money', required: true },
        {
          key: 'usage',
          label: 'Usage',
          type: 'select',
          default: 'habitation',
          options: [
            { value: 'habitation', label: 'Habitation' },
            { value: 'commerce', label: 'Commerce' }
          ]
        },
        { key: 'reason', label: 'Motif', type: 'text', required: true },
        { key: 'furnished', label: 'Logement meublé', type: 'checkbox' },
        {
          key: 'furniture',
          label: 'Liste du mobilier',
          type: 'text',
          showIf: { field: 'furnished', equals: true }
        }
      ]
    }
  ]
};

const catalog: DocumentCatalog = {
  categories: [{ key: 'locatif', label: 'Locatif', count: 1 }],
  types: [bail]
};

function Probe() {
  const location = useLocation();
  return <div data-testid="probe">{`${location.pathname}${location.search}`}</div>;
}

function monter(typeKey = 'lease-habitation') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AntApp>
        <MemoryRouter initialEntries={[`/tenant/t1/document-generator/new/${typeKey}`]}>
          <Routes>
            <Route path="/tenant/:tenantId/document-generator/new/:typeKey" element={<DocumentGeneratorWizardPage />} />
            <Route path="*" element={<Probe />} />
          </Routes>
        </MemoryRouter>
      </AntApp>
    </QueryClientProvider>
  );
}

const mocked = {
  getCatalog: vi.mocked(service.getCatalog),
  prefill: vi.mocked(service.prefill),
  generateDocument: vi.mocked(service.generateDocument),
  download: vi.mocked(service.downloadGeneratedDocument)
};

type User = ReturnType<typeof userEvent.setup>;
const OPTIONS = { timeout: 5000 };

const bouton = (name: string | RegExp) => screen.findByRole('button', { name });
const clic = async (user: User, name: string | RegExp) => user.click(await bouton(name));
const suivant = (user: User) => clic(user, 'Suivant');

/** Choisit le bien p1 puis le bail `lease`, et arrive sur l'étape « Conditions ». */
async function jusquAuxConditions(user: User, lease = 'Bail A') {
  await clic(user, 'Bien Alpha');
  await suivant(user);
  await clic(user, lease);
  await suivant(user);
  await screen.findByRole('heading', { level: 2, name: 'Conditions' });
}

/** jsdom se déclare mobile : tous les paliers vrais donnent le rail complet, cliquable. */
function modeBureau() {
  window.matchMedia = ((query: string) => ({
    matches: true,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false
  })) as typeof window.matchMedia;
}

const matchMediaInitial = window.matchMedia;

beforeEach(() => {
  window.matchMedia = matchMediaInitial;
  vi.clearAllMocks();
  mocked.getCatalog.mockResolvedValue(catalog);
  mocked.prefill.mockImplementation(async (_tenant, _type, entities) => {
    if (entities.lease === 'l1') {
      return {
        values: { rent: 90000, reason: 'Reconduction' },
        summary: [{ label: 'Locataire', value: 'Awa Traoré' }]
      };
    }
    if (entities.lease === 'l2') return { values: { rent: 95000, reason: 'Écrasé ?' }, summary: [] };
    return { values: { rent: 75000 }, summary: [] };
  });
  mocked.generateDocument.mockResolvedValue({
    id: 'g1',
    number: 'DOC-2026-0001',
    title: 'Mon bail',
    format: 'docx',
    downloadUrl: '/x'
  });
  mocked.download.mockResolvedValue({ blob: new Blob(['x']), filename: 'bail.docx' });
});

describe('Assistant du générateur de documents', () => {
  it("désactive l'étape bail tant que le bien n'est pas choisi, et refuse « Suivant » sans bien", async () => {
    const user = userEvent.setup();
    monter();

    expect(await screen.findByRole('heading', { level: 2, name: 'Bien' })).toBeInTheDocument();
    await suivant(user);
    expect(await screen.findByText('Cette sélection est obligatoire')).toBeInTheDocument();
    expect(mocked.prefill).not.toHaveBeenCalled();

    await clic(user, 'Bien Alpha');
    await suivant(user);
    await screen.findByRole('heading', { level: 2, name: 'Bail' });
    expect(await bouton('Bail A')).toBeEnabled();

    // Retour au bien, puis effacement : l'étape bail redevient inaccessible.
    await clic(user, 'Précédent');
    await clic(user, 'Effacer Bien');
    await suivant(user);
    expect(await screen.findByText('Cette sélection est obligatoire')).toBeInTheDocument();
  });

  it("explique pourquoi l'étape dépendante est désactivée", async () => {
    const user = userEvent.setup();
    modeBureau();
    monter();
    await clic(user, 'Bien Alpha');
    await suivant(user);
    await screen.findByRole('heading', { level: 2, name: 'Bail' });
    await clic(user, 'Précédent');
    await clic(user, 'Effacer Bien');
    // Retour sur l'étape bail par le rail (déjà atteinte) : champ désactivé + aide.
    await clic(user, /Revenir à l'étape 2/);
    await screen.findByRole('heading', { level: 2, name: 'Bail' });
    expect(screen.getByRole('button', { name: 'Bail A' })).toBeDisabled();
    expect(screen.getByText("Choisissez d'abord : Bien")).toBeInTheDocument();
  });

  it('pré-remplit les champs du formulaire après le choix du bien et sans écraser une saisie manuelle', async () => {
    const user = userEvent.setup();
    monter();

    await clic(user, 'Bien Alpha');
    await waitFor(
      () => expect(mocked.prefill).toHaveBeenCalledWith('t1', 'lease-habitation', { property: 'p1' }),
      OPTIONS
    );
    await suivant(user);
    await clic(user, 'Bail A');
    await waitFor(
      () => expect(mocked.prefill).toHaveBeenLastCalledWith('t1', 'lease-habitation', { property: 'p1', lease: 'l1' }),
      OPTIONS
    );
    await suivant(user);
    await screen.findByRole('heading', { level: 2, name: 'Conditions' });

    const motif = await screen.findByLabelText(/Motif/);
    await waitFor(() => expect(motif).toHaveValue('Reconduction'), OPTIONS);
    const loyer = screen.getByLabelText(/Loyer mensuel/) as HTMLInputElement;
    expect(loyer.value.replace(/\D/g, '')).toBe('90000');

    // Saisie manuelle du motif, puis second pré-remplissage avec un autre bail.
    await user.clear(motif);
    await user.type(motif, 'Motif manuel');
    await clic(user, 'Précédent');
    await clic(user, 'Bail B');
    await waitFor(() => expect(mocked.prefill).toHaveBeenCalledTimes(3), OPTIONS);
    await suivant(user);

    const motifApres = await screen.findByLabelText(/Motif/);
    expect(motifApres).toHaveValue('Motif manuel');
    await waitFor(
      () => expect((screen.getByLabelText(/Loyer mensuel/) as HTMLInputElement).value.replace(/\D/g, '')).toBe('95000'),
      OPTIONS
    );
  });

  it("n'avertit que discrètement quand le pré-remplissage échoue", async () => {
    const user = userEvent.setup();
    mocked.prefill.mockRejectedValue(new Error('boom'));
    monter();

    await clic(user, 'Bien Alpha');
    expect(
      await screen.findByText('Le pré-remplissage a échoué, vous pouvez saisir les valeurs à la main.')
    ).toBeInTheDocument();
    // Pas bloquant : on peut continuer.
    await suivant(user);
    expect(await screen.findByRole('heading', { level: 2, name: 'Bail' })).toBeInTheDocument();
  });

  it('bloque « Suivant » sur un champ obligatoire vide', async () => {
    const user = userEvent.setup();
    monter();
    await jusquAuxConditions(user);

    const motif = await screen.findByLabelText(/Motif/);
    await waitFor(() => expect(motif).toHaveValue('Reconduction'), OPTIONS);
    await user.clear(motif);
    await suivant(user);

    expect(await screen.findByText('Ce champ est obligatoire')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Conditions' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText(/Motif/)).toHaveFocus(), OPTIONS);

    // L'erreur disparaît quand le champ est corrigé.
    await user.type(screen.getByLabelText(/Motif/), 'Renouvellement');
    await waitFor(() => expect(screen.queryByText('Ce champ est obligatoire')).not.toBeInTheDocument(), OPTIONS);
  });

  it('affiche le récapitulatif, génère avec le corps attendu puis propose téléchargement et historique', async () => {
    const user = userEvent.setup();
    monter();
    await jusquAuxConditions(user);

    await waitFor(() => expect(screen.getByLabelText(/Motif/)).toHaveValue('Reconduction'), OPTIONS);
    // Case cochée : le champ conditionnel apparaît ; décochée : sa valeur est retirée du corps.
    await user.click(screen.getByLabelText(/Logement meublé/));
    await user.type(await screen.findByLabelText(/Liste du mobilier/), 'Table');
    await user.click(screen.getByLabelText(/Logement meublé/));
    expect(screen.queryByLabelText(/Liste du mobilier/)).not.toBeInTheDocument();
    await suivant(user);

    // Récapitulatif.
    await screen.findByRole('heading', { level: 2, name: 'Récapitulatif' });
    expect(screen.getByText('Bien Alpha')).toBeInTheDocument();
    expect(screen.getByText('Bail A')).toBeInTheDocument();
    expect(screen.getByText('Reconduction')).toBeInTheDocument();
    expect(screen.getByText('Habitation')).toBeInTheDocument();
    expect(screen.getByText('Awa Traoré')).toBeInTheDocument();
    expect(screen.queryByText('Liste du mobilier')).not.toBeInTheDocument();
    const titre = screen.getByLabelText('Titre du document');
    expect(titre).toHaveValue('Bail habitation — Bien Alpha');
    expect(screen.getByRole('radio', { name: 'PDF' })).toBeChecked();

    await user.clear(titre);
    await user.type(titre, 'Mon bail');
    await user.click(screen.getByText('Word (.docx)'));
    await clic(user, 'Générer le document');

    await waitFor(() => expect(mocked.generateDocument).toHaveBeenCalledTimes(1), OPTIONS);
    expect(mocked.generateDocument).toHaveBeenCalledWith('t1', {
      typeKey: 'lease-habitation',
      entities: { property: 'p1', lease: 'l1' },
      values: { rent: 90000, usage: 'habitation', reason: 'Reconduction', furnished: false },
      format: 'docx',
      title: 'Mon bail'
    });

    // Succès.
    expect(await screen.findByText('Document généré', undefined, OPTIONS)).toBeInTheDocument();
    expect(screen.getByText('Mon bail')).toBeInTheDocument();
    expect(screen.getByText(/DOC-2026-0001/)).toBeInTheDocument();

    await clic(user, /Télécharger/);
    await waitFor(() => expect(mocked.download).toHaveBeenCalledWith('t1', 'g1', expect.any(String)), OPTIONS);
    await waitFor(() => expect(saveBlob).toHaveBeenCalledWith(expect.any(Blob), 'bail.docx'), OPTIONS);

    await clic(user, "Voir dans l'historique");
    expect(await screen.findByTestId('probe')).toHaveTextContent('/tenant/t1/document-generator?tab=history');
  });

  it('revient à une étape depuis le récapitulatif avec « Modifier »', async () => {
    const user = userEvent.setup();
    monter();
    await jusquAuxConditions(user);
    await waitFor(() => expect(screen.getByLabelText(/Motif/)).toHaveValue('Reconduction'), OPTIONS);
    await suivant(user);
    await screen.findByRole('heading', { level: 2, name: 'Récapitulatif' });

    await clic(user, 'Modifier : Conditions');
    expect(await screen.findByRole('heading', { level: 2, name: 'Conditions' })).toBeInTheDocument();
  });

  it('affiche une erreur 400 lisiblement, rattache les erreurs aux champs et ramène à leur étape', async () => {
    const user = userEvent.setup();
    mocked.generateDocument.mockRejectedValue(
      new AxiosError('Request failed', 'ERR_BAD_REQUEST', undefined, undefined, {
        status: 400,
        statusText: 'Bad Request',
        headers: {},
        config: {} as never,
        data: {
          message: 'Le loyer est incohérent avec le bail.',
          errors: [{ field: 'rent', message: 'Loyer incohérent' }]
        }
      })
    );
    monter();
    await jusquAuxConditions(user);
    await waitFor(() => expect(screen.getByLabelText(/Motif/)).toHaveValue('Reconduction'), OPTIONS);
    await suivant(user);
    await clic(user, 'Générer le document');

    expect(await screen.findByText('Le loyer est incohérent avec le bail.', undefined, OPTIONS)).toBeInTheDocument();
    expect(await screen.findByText('Loyer incohérent')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Conditions' })).toBeInTheDocument();
  });

  it("masque le détail technique d'une erreur 404", async () => {
    const user = userEvent.setup();
    mocked.generateDocument.mockRejectedValue(
      new AxiosError('Request failed', 'ERR_BAD_REQUEST', undefined, undefined, {
        status: 404,
        statusText: 'Not Found',
        headers: {},
        config: {} as never,
        data: { message: 'Property abc not found in tenant xyz' }
      })
    );
    monter();
    await jusquAuxConditions(user);
    await waitFor(() => expect(screen.getByLabelText(/Motif/)).toHaveValue('Reconduction'), OPTIONS);
    await suivant(user);
    await clic(user, 'Générer le document');

    expect(
      await screen.findByText(
        "Une des données choisies est introuvable (supprimée ou d'une autre agence). Recommencez la sélection.",
        undefined,
        OPTIONS
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/Property abc/)).not.toBeInTheDocument();
  });

  it('revalide tout avant la génération et ramène à l’étape invalide', async () => {
    const user = userEvent.setup();
    modeBureau();
    monter();
    await jusquAuxConditions(user);
    await waitFor(() => expect(screen.getByLabelText(/Motif/)).toHaveValue('Reconduction'), OPTIONS);
    await suivant(user);
    await screen.findByRole('heading', { level: 2, name: 'Récapitulatif' });

    // Le bien est effacé après coup ; le rail permet de revenir au récapitulatif.
    await clic(user, 'Modifier : Entités');
    await clic(user, 'Effacer Bien');
    await clic(user, /Revenir à l'étape 4/);
    await clic(user, 'Générer le document');

    expect(await screen.findByText('Cette sélection est obligatoire')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Bien' })).toBeInTheDocument();
    expect(mocked.generateDocument).not.toHaveBeenCalled();
  });

  describe('pré-remplissage : réinitialisation, séquence et garde de génération', () => {
    type Outcome = Awaited<ReturnType<typeof service.prefill>>;

    function differe() {
      let resolve!: (outcome: Outcome) => void;
      const promise = new Promise<Outcome>(done => {
        resolve = done;
      });
      return { promise, resolve };
    }

    const loyerChiffres = () => (screen.getByLabelText(/Loyer mensuel/) as HTMLInputElement).value.replace(/\D/g, '');

    it('remet au défaut une valeur absente du nouveau bail (bail A puis bail B)', async () => {
      const user = userEvent.setup();
      mocked.prefill.mockImplementation(async (_tenant, _type, entities) => {
        if (entities.lease === 'l1') return { values: { rent: 90000, reason: 'Reconduction' }, summary: [] };
        if (entities.lease === 'l2') return { values: { rent: 95000 }, summary: [] };
        return { values: {}, summary: [] };
      });
      monter();
      await jusquAuxConditions(user);
      await waitFor(() => expect(screen.getByLabelText(/Motif/)).toHaveValue('Reconduction'), OPTIONS);

      await clic(user, 'Précédent');
      await clic(user, 'Bail B');
      await waitFor(
        () =>
          expect(mocked.prefill).toHaveBeenLastCalledWith('t1', 'lease-habitation', { property: 'p1', lease: 'l2' }),
        OPTIONS
      );
      await suivant(user);
      await screen.findByRole('heading', { level: 2, name: 'Conditions' });

      await waitFor(() => expect(loyerChiffres()).toBe('95000'), OPTIONS);
      expect(screen.getByLabelText(/Motif/)).toHaveValue('');
    });

    it('conserve une valeur modifiée à la main quand le nouveau bail ne la fournit pas', async () => {
      const user = userEvent.setup();
      mocked.prefill.mockImplementation(async (_tenant, _type, entities) =>
        entities.lease === 'l1'
          ? { values: { rent: 90000, reason: 'Reconduction' }, summary: [] }
          : { values: { rent: 95000 }, summary: [] }
      );
      monter();
      await jusquAuxConditions(user);
      const motif = await screen.findByLabelText(/Motif/);
      await waitFor(() => expect(motif).toHaveValue('Reconduction'), OPTIONS);
      await user.clear(motif);
      await user.type(motif, 'Motif manuel');

      await clic(user, 'Précédent');
      await clic(user, 'Bail B');
      await waitFor(() => expect(mocked.prefill).toHaveBeenCalledTimes(3), OPTIONS);
      await suivant(user);
      await screen.findByRole('heading', { level: 2, name: 'Conditions' });
      await waitFor(() => expect(loyerChiffres()).toBe('95000'), OPTIONS);
      expect(screen.getByLabelText(/Motif/)).toHaveValue('Motif manuel');
    });

    it('remet les valeurs pré-remplies au défaut quand la sélection est vidée', async () => {
      const user = userEvent.setup();
      modeBureau();
      monter();
      await jusquAuxConditions(user);
      await waitFor(() => expect(screen.getByLabelText(/Motif/)).toHaveValue('Reconduction'), OPTIONS);

      await clic(user, 'Précédent');
      await clic(user, 'Précédent');
      await clic(user, 'Effacer Bien');
      await clic(user, /Revenir à l'étape 3/);
      await screen.findByRole('heading', { level: 2, name: 'Conditions' });

      expect(screen.getByLabelText(/Motif/)).toHaveValue('');
      expect(loyerChiffres()).toBe('');
      expect(screen.getByLabelText(/Usage/)).toBeInTheDocument();
    });

    it('ignore une réponse de pré-remplissage tardive', async () => {
      const user = userEvent.setup();
      const premier = differe();
      const second = differe();
      mocked.prefill.mockReset();
      mocked.prefill.mockReturnValueOnce(premier.promise).mockReturnValueOnce(second.promise);
      monter();

      await clic(user, 'Bien Alpha');
      await clic(user, 'Bien Beta');
      await waitFor(() => expect(mocked.prefill).toHaveBeenCalledTimes(2), OPTIONS);

      await act(async () => {
        second.resolve({ values: { rent: 222000 }, summary: [] });
      });
      await act(async () => {
        premier.resolve({ values: { rent: 111000, reason: 'Ancien' }, summary: [] });
      });

      await suivant(user);
      await suivant(user);
      await screen.findByRole('heading', { level: 2, name: 'Conditions' });
      await waitFor(() => expect(loyerChiffres()).toBe('222000'), OPTIONS);
      expect(screen.getByLabelText(/Motif/)).toHaveValue('');
    });

    it('bloque « Générer le document » tant que le pré-remplissage est en cours', async () => {
      const user = userEvent.setup();
      modeBureau();
      monter();
      await jusquAuxConditions(user);
      await waitFor(() => expect(screen.getByLabelText(/Motif/)).toHaveValue('Reconduction'), OPTIONS);
      await suivant(user);
      await screen.findByRole('heading', { level: 2, name: 'Récapitulatif' });

      const attente = differe();
      mocked.prefill.mockReturnValueOnce(attente.promise);
      await clic(user, /Revenir à l'étape 2/);
      await clic(user, 'Bail B');
      await clic(user, /Revenir à l'étape 4/);

      const generer = await bouton('Générer le document');
      expect(generer).toBeDisabled();
      await user.click(generer);
      expect(mocked.generateDocument).not.toHaveBeenCalled();

      await act(async () => {
        attente.resolve({ values: { rent: 95000, reason: 'Reconduction' }, summary: [] });
      });
      await waitFor(() => expect(screen.getByRole('button', { name: 'Générer le document' })).toBeEnabled(), OPTIONS);
      await clic(user, 'Générer le document');
      await waitFor(() => expect(mocked.generateDocument).toHaveBeenCalledTimes(1), OPTIONS);
    });
  });

  it('affiche « type introuvable » pour une clé inconnue', async () => {
    const user = userEvent.setup();
    monter('inconnu');

    expect(
      await screen.findByText("Ce type de document n'existe pas ou n'est pas disponible pour vous", undefined, OPTIONS)
    ).toBeInTheDocument();
    await clic(user, 'Retour au catalogue');
    expect(await screen.findByTestId('probe')).toHaveTextContent('/tenant/t1/document-generator');
  });
});
