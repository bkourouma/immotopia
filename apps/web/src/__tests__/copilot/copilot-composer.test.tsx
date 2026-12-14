import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CopilotComposer } from '../../components/copilot/CopilotComposer';
import { CopilotComposerOptions } from '../../components/copilot/CopilotComposerOptions';

interface HarnessProps {
  onSubmit?: (v: string) => void;
  onStop?: () => void;
  streaming?: boolean;
  maxChars?: number;
  initial?: string;
  autoFocus?: boolean;
  withFiles?: boolean;
  initialFiles?: File[];
}

function Harness({
  onSubmit = vi.fn(),
  onStop = vi.fn(),
  streaming = false,
  maxChars,
  initial = '',
  autoFocus,
  withFiles = false,
  initialFiles = []
}: HarnessProps) {
  const [value, setValue] = React.useState(initial);
  const [files, setFiles] = React.useState<File[]>(initialFiles);
  return (
    <CopilotComposer
      value={value}
      onChange={setValue}
      onSubmit={onSubmit}
      onStop={onStop}
      streaming={streaming}
      maxChars={maxChars}
      autoFocus={autoFocus}
      files={files}
      onFilesChange={withFiles ? setFiles : undefined}
    />
  );
}

const field = () => screen.getByRole('textbox', { name: 'Votre message' });

describe('CopilotComposer', () => {
  it('affiche le compteur sous la limite', () => {
    render(<Harness maxChars={100} initial="abc" />);
    expect(screen.getByText('3 / 100').className).not.toContain('--limit');
  });

  it('marque le compteur à 95 % du maximum', () => {
    render(<Harness maxChars={100} initial={'a'.repeat(95)} />);
    expect(screen.getByText('95 / 100').className).toContain('it-composer-counter--limit');
  });

  it('n’affiche pas de compteur sans maximum', () => {
    render(<Harness initial="abc" />);
    expect(screen.queryByText(/\/ /)).toBeNull();
  });

  it('désactive « Envoyer » tant que la saisie est vide', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const send = screen.getByRole('button', { name: 'Envoyer' });
    expect(send).toBeDisabled();
    await user.type(field(), 'Bonjour');
    expect(send).toBeEnabled();
  });

  it('Entrée envoie, Maj+Entrée ne l’envoie pas', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} />);
    await user.type(field(), 'Bonjour{Shift>}{Enter}{/Shift}');
    expect(onSubmit).not.toHaveBeenCalled();
    await user.type(field(), '{Enter}');
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('propose « Arrêter la réponse » pendant le streaming', async () => {
    const user = userEvent.setup();
    const onStop = vi.fn();
    render(<Harness streaming onStop={onStop} />);
    expect(screen.queryByRole('button', { name: 'Envoyer' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Arrêter la réponse' }));
    expect(onStop).toHaveBeenCalled();
  });

  it('focalise la saisie au montage avec autoFocus', () => {
    render(<Harness autoFocus />);
    expect(document.activeElement).toBe(field());
  });

  it('ne focalise pas la saisie par défaut', () => {
    render(<Harness />);
    expect(document.activeElement).not.toBe(field());
  });

  it('ajoute puis retire un fichier', () => {
    const { container } = render(<Harness withFiles />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['a;b'], 'loyers.csv', { type: 'text/csv' });
    fireEvent.change(input, { target: { files: [file] } });
    const remove = screen.getByRole('button', { name: 'Retirer loyers.csv' });
    fireEvent.click(remove);
    expect(screen.queryByRole('button', { name: 'Retirer loyers.csv' })).toBeNull();
  });

  it('signale un fichier refusé par une alerte', () => {
    const { container } = render(<Harness withFiles />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['x'], 'photo.png', { type: 'image/png' })] } });
    expect(screen.getByRole('alert').textContent).toContain('CSV, TXT, XLSX ou PDF');
    expect(screen.queryByRole('button', { name: 'Retirer photo.png' })).toBeNull();
  });
});

describe('CopilotComposerOptions', () => {
  const base = {
    deep: false,
    onDeepChange: vi.fn(),
    disabled: false,
    canRegenerate: false,
    regenerating: false,
    onRegenerate: vi.fn(),
    onClearFocus: vi.fn()
  };

  it('appelle onDeepChange depuis l’interrupteur', async () => {
    const user = userEvent.setup();
    const onDeepChange = vi.fn();
    render(<CopilotComposerOptions {...base} onDeepChange={onDeepChange} />);
    await user.click(screen.getByRole('switch', { name: 'Analyse approfondie' }));
    expect(onDeepChange).toHaveBeenCalledWith(true, expect.anything());
  });

  it('n’affiche « Régénérer » que si une réponse est régénérable', async () => {
    const user = userEvent.setup();
    const onRegenerate = vi.fn();
    const { rerender } = render(<CopilotComposerOptions {...base} onRegenerate={onRegenerate} />);
    expect(screen.queryByRole('button', { name: 'Régénérer la dernière réponse' })).toBeNull();
    rerender(<CopilotComposerOptions {...base} canRegenerate onRegenerate={onRegenerate} />);
    await user.click(screen.getByRole('button', { name: 'Régénérer la dernière réponse' }));
    expect(onRegenerate).toHaveBeenCalled();
  });

  it('affiche la puce du résultat visé et permet de la retirer', async () => {
    const user = userEvent.setup();
    const onClearFocus = vi.fn();
    render(<CopilotComposerOptions {...base} focus={{ title: 'Loyers 2026' }} onClearFocus={onClearFocus} />);
    expect(screen.getByText('Question sur :')).toBeInTheDocument();
    expect(screen.getByText('Loyers 2026')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retirer le résultat de la question' }));
    expect(onClearFocus).toHaveBeenCalled();
  });

  it('désactive l’interrupteur et la régénération pendant la réponse', () => {
    render(<CopilotComposerOptions {...base} disabled canRegenerate />);
    expect(screen.getByRole('switch', { name: 'Analyse approfondie' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Régénérer la dernière réponse' })).toBeDisabled();
  });
});
