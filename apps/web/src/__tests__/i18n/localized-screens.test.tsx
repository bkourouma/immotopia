import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../i18n/LanguageProvider';
import { LocalizedScreens } from '../../i18n/LocalizedScreens';
import { useLanguage } from '../../i18n/useLanguage';

let switchLanguage: ReturnType<typeof useLanguage>['setLanguage'] | undefined;

const Switcher = () => {
  switchLanguage = useLanguage().setLanguage;
  return null;
};

function mount(queryFn: () => Promise<string>) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const Screen = () => <p>{useQuery({ queryKey: ['activity'], queryFn }).data}</p>;
  render(
    <QueryClientProvider client={client}>
      <LanguageProvider>
        <Switcher />
        <LocalizedScreens>
          <Screen />
        </LocalizedScreens>
      </LanguageProvider>
    </QueryClientProvider>
  );
  return { invalidate };
}

const toEnglish = () =>
  act(async () => {
    await switchLanguage!('en', { persist: false });
  });

afterEach(async () => {
  await act(async () => {
    await switchLanguage!('fr', { persist: false });
  });
});

describe('LocalizedScreens', () => {
  it('ne recharge rien au premier affichage', async () => {
    const queryFn = vi.fn().mockResolvedValue('Paiement encaissé');
    const { invalidate } = mount(queryFn);

    expect(await screen.findByText('Paiement encaissé')).toBeInTheDocument();
    expect(invalidate).not.toHaveBeenCalled();
    expect(queryFn).toHaveBeenCalledTimes(1);
  });

  it('redemande les données du serveur après un changement de langue, même encore fraîches', async () => {
    const queryFn = vi.fn().mockResolvedValueOnce('Paiement encaissé').mockResolvedValue('Payment received');
    mount(queryFn);
    expect(await screen.findByText('Paiement encaissé')).toBeInTheDocument();

    await toEnglish();

    await waitFor(() => expect(screen.getByText('Payment received')).toBeInTheDocument());
  });

  it('abandonne la requête partie dans l’ancienne langue et encore en vol', async () => {
    let answerInFrench: (value: string) => void = () => undefined;
    const queryFn = vi
      .fn<() => Promise<string>>()
      .mockImplementationOnce(() => new Promise(resolve => (answerInFrench = resolve)))
      .mockResolvedValue('Payment received');
    mount(queryFn);
    await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(1));

    await toEnglish();
    await act(async () => answerInFrench('Paiement encaissé'));

    expect(await screen.findByText('Payment received')).toBeInTheDocument();
    expect(screen.queryByText('Paiement encaissé')).not.toBeInTheDocument();
  });
});
