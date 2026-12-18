import React, { useState } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FieldRenderer } from '../../components/document-generator/FieldRenderer';
import { EntityStepField } from '../../components/document-generator/EntityStepField';
import type { EntityStepDef, FieldDef, FieldValue } from '../../types/document-generator';

/**
 * Briques de champs de l'assistant du générateur de documents.
 * `searchEntities` est mocké : aucun appel réseau.
 */

const searchEntities = vi.fn();

vi.mock('../../services/document-generator-service', () => ({
  searchEntities: (...a: unknown[]) => searchEntities(...a)
}));

/** Champ contrôlé : reproduit l'état que porte l'assistant et enregistre les émissions. */
function Harness({
  field,
  initial,
  error,
  currency,
  onEmit
}: {
  currency?: string;
  field: FieldDef;
  initial?: FieldValue;
  error?: string;
  onEmit?: (value: FieldValue) => void;
}) {
  const [value, setValue] = useState<FieldValue>(initial);
  return (
    <FieldRenderer
      field={field}
      value={value}
      error={error}
      currency={currency}
      onChange={next => {
        setValue(next);
        onEmit?.(next);
      }}
    />
  );
}

const last = (spy: ReturnType<typeof vi.fn>) => spy.mock.calls[spy.mock.calls.length - 1][0];

describe('FieldRenderer', () => {
  it('texte : libellé relié au contrôle et valeur émise', async () => {
    const user = userEvent.setup({ delay: null });
    const emit = vi.fn();
    render(<Harness field={{ key: 'objet', label: 'Objet', type: 'text' }} onEmit={emit} />);

    const input = screen.getByLabelText('Objet');
    expect(input).toHaveAttribute('id', 'docgen-field-objet');
    await user.type(input, 'Fuite');
    expect(last(emit)).toBe('Fuite');
  });

  it('e-mail et téléphone : types HTML adaptés', () => {
    render(
      <>
        <Harness field={{ key: 'mail', label: 'Courriel', type: 'email' }} />
        <Harness field={{ key: 'tel', label: 'Mobile', type: 'phone' }} />
      </>
    );
    expect(screen.getByLabelText('Courriel')).toHaveAttribute('type', 'email');
    expect(screen.getByLabelText('Mobile')).toHaveAttribute('type', 'tel');
  });

  it('montant : affiche le regroupement FCFA et émet un nombre', async () => {
    const user = userEvent.setup({ delay: null });
    const emit = vi.fn();
    render(<Harness field={{ key: 'loyer', label: 'Loyer', type: 'money' }} onEmit={emit} />);

    expect(screen.getByText('FCFA')).toBeInTheDocument();
    const input = screen.getByLabelText('Loyer') as HTMLInputElement;
    await user.type(input, '150000');
    expect(last(emit)).toBe(150000);
    expect(input.value.replace(/\p{Zs}/gu, ' ')).toBe('150 000');
  });

  it('GEN-03 : le montant porte la devise du bail', () => {
    render(<Harness field={{ key: 'loyer', label: 'Loyer', type: 'money' }} currency="GNF" />);
    expect(screen.getByText('GNF')).toBeInTheDocument();
    expect(screen.queryByText('FCFA')).toBeNull();
  });

  it('select avec allowOther : une saisie libre est émise', async () => {
    const user = userEvent.setup({ delay: null });
    const emit = vi.fn();
    const field: FieldDef = {
      key: 'cause',
      label: 'Cause',
      type: 'select',
      allowOther: true,
      options: [{ value: 'fuite', label: 'Fuite' }]
    };
    render(<Harness field={field} onEmit={emit} />);

    await user.type(screen.getByRole('combobox', { name: /Cause/ }), 'Rat dans le grenier');
    await user.click(await screen.findByTitle('Rat dans le grenier'));
    await waitFor(() => expect(last(emit)).toBe('Rat dans le grenier'));
  });

  it('select sans allowOther : choisit une option', async () => {
    const user = userEvent.setup({ delay: null });
    const emit = vi.fn();
    const field: FieldDef = {
      key: 'type',
      label: 'Type',
      type: 'select',
      options: [
        { value: 'a', label: 'Option A' },
        { value: 'b', label: 'Option B' }
      ]
    };
    render(<Harness field={field} onEmit={emit} />);

    await user.click(screen.getByRole('combobox', { name: /Type/ }));
    await user.click(await screen.findByTitle('Option B'));
    expect(last(emit)).toBe('b');
  });

  it('multiselect : plusieurs options, tableau émis', async () => {
    const user = userEvent.setup({ delay: null });
    const emit = vi.fn();
    const field: FieldDef = {
      key: 'problemes',
      label: 'Problèmes',
      type: 'multiselect',
      options: [
        { value: 'fuite', label: 'Fuite' },
        { value: 'elec', label: 'Électricité' }
      ]
    };
    render(<Harness field={field} initial={[]} onEmit={emit} />);

    const combo = screen.getByRole('combobox', { name: /Problèmes/ });
    await user.click(combo);
    await user.click(await screen.findByTitle('Fuite'));
    await user.click(await screen.findByTitle('Électricité'));
    expect(last(emit)).toEqual(['fuite', 'elec']);
  });

  it('multiselect avec allowOther : saisie libre sans séparateur', async () => {
    const user = userEvent.setup({ delay: null });
    const emit = vi.fn();
    const field: FieldDef = {
      key: 'autres',
      label: 'Autres',
      type: 'multiselect',
      allowOther: true,
      options: [{ value: 'fuite', label: 'Fuite' }]
    };
    render(<Harness field={field} initial={[]} onEmit={emit} />);

    await user.type(screen.getByRole('combobox', { name: /Autres/ }), 'porte, cassée');
    await user.click(await screen.findByTitle('porte, cassée'));
    await waitFor(() => expect(last(emit)).toEqual(['porte, cassée']));
  });

  it('case à cocher : libellé unique, valeur booléenne', async () => {
    const user = userEvent.setup({ delay: null });
    const emit = vi.fn();
    render(<Harness field={{ key: 'urgent', label: 'Urgent', type: 'checkbox' }} initial={false} onEmit={emit} />);

    expect(screen.getAllByText('Urgent')).toHaveLength(1);
    const box = screen.getByRole('checkbox', { name: /Urgent/ });
    expect(box).toHaveAttribute('id', 'docgen-field-urgent');
    await user.click(box);
    expect(last(emit)).toBe(true);
  });

  it('date : émet une chaîne ISO AAAA-MM-JJ', async () => {
    const user = userEvent.setup({ delay: null });
    const emit = vi.fn();
    render(<Harness field={{ key: 'debut', label: 'Début', type: 'date' }} onEmit={emit} />);

    await user.type(screen.getByLabelText('Début'), '15/12/2026{Enter}');
    await waitFor(() => expect(last(emit)).toBe('2026-12-15'));
  });

  it('date : valeur ISO affichée au format local', () => {
    render(<Harness field={{ key: 'debut', label: 'Début', type: 'date' }} initial="2026-12-05" />);
    expect(screen.getByLabelText('Début')).toHaveValue('05/12/2026');
  });

  it('erreur : role alert relié au contrôle, aria-invalid', () => {
    render(
      <Harness
        field={{ key: 'objet', label: 'Objet', type: 'text', helpText: 'Aide' }}
        error="Ce champ est obligatoire"
      />
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Ce champ est obligatoire');
    const input = screen.getByLabelText('Objet');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    const described = input.getAttribute('aria-describedby') ?? '';
    expect(described).toContain(alert.id);
    expect(described).toContain(screen.getByText('Aide').parentElement?.id ?? 'absent');
  });

  it('obligatoire : marqueur accessible dans le libellé', () => {
    render(<Harness field={{ key: 'objet', label: 'Objet', type: 'text', required: true }} />);
    expect(screen.getByLabelText(/Objet.*obligatoire/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Objet/)).toHaveAttribute('aria-required', 'true');
  });
});

describe('EntityStepField', () => {
  const step: EntityStepDef = { kind: 'entity', key: 'bail', entity: 'lease', label: 'Bail', required: true };

  beforeEach(() => {
    vi.clearAllMocks();
    searchEntities.mockResolvedValue([
      { id: 'b1', label: 'Bail Dupont', sublabel: 'Villa Cocody' },
      { id: 'b2', label: 'Bail Koné', sublabel: null }
    ]);
  });

  function mount(props: Partial<React.ComponentProps<typeof EntityStepField>> = {}) {
    const onChange = vi.fn();
    render(
      <EntityStepField
        tenantId="agence-1"
        step={step}
        filterParams={{}}
        onChange={onChange}
        id="champ-bail"
        {...props}
      />
    );
    return onChange;
  }

  it('charge les options à l’ouverture avec limite 20 et libellé composé', async () => {
    const user = userEvent.setup({ delay: null });
    mount();

    await user.click(screen.getByRole('combobox'));
    await waitFor(() => expect(searchEntities).toHaveBeenCalled(), { timeout: 8000 });
    expect(searchEntities).toHaveBeenCalledWith('agence-1', 'lease', { search: undefined, limit: 20 });
    expect(await screen.findByTitle('Bail Dupont — Villa Cocody')).toBeInTheDocument();
    expect(screen.getByTitle('Bail Koné')).toBeInTheDocument();
  }, 20000);

  it('filtre via search après la pause de saisie', async () => {
    const user = userEvent.setup({ delay: null });
    mount();

    await user.type(screen.getByRole('combobox'), 'Koné');
    await waitFor(
      () => expect(searchEntities).toHaveBeenCalledWith('agence-1', 'lease', { search: 'Koné', limit: 20 }),
      { timeout: 8000 }
    );
  }, 20000);

  it('appelle onChange avec l’identifiant et l’option complète', async () => {
    const user = userEvent.setup({ delay: null });
    const onChange = mount();

    await user.click(screen.getByRole('combobox'));
    await user.click(await screen.findByTitle('Bail Dupont — Villa Cocody'));
    expect(onChange).toHaveBeenCalledWith('b1', { id: 'b1', label: 'Bail Dupont', sublabel: 'Villa Cocody' });
  }, 20000);

  it('transmet propertyId et le filtre de l’étape dans les paramètres', async () => {
    const user = userEvent.setup({ delay: null });
    mount({ filterParams: { propertyId: 'p7', status: 'ACTIVE' } });

    await user.click(screen.getByRole('combobox'));
    await waitFor(
      () =>
        expect(searchEntities).toHaveBeenCalledWith('agence-1', 'lease', {
          propertyId: 'p7',
          status: 'ACTIVE',
          search: undefined,
          limit: 20
        }),
      { timeout: 8000 }
    );
  }, 20000);

  it('placeholder contextualisé', () => {
    mount();
    expect(screen.getByText('Rechercher : Bail')).toBeInTheDocument();
  });

  it('étape facultative : bouton d’effacement ; obligatoire : aucun', () => {
    const { unmount } = render(
      <EntityStepField
        tenantId="a"
        step={{ ...step, required: false }}
        filterParams={{}}
        value="b1"
        onChange={vi.fn()}
      />
    );
    expect(document.querySelector('.ant-select-clear')).not.toBeNull();
    unmount();
    render(<EntityStepField tenantId="a" step={step} filterParams={{}} value="b1" onChange={vi.fn()} />);
    expect(document.querySelector('.ant-select-clear')).toBeNull();
  });
});
