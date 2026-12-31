import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const messageError = vi.fn();
vi.mock('antd', () => ({
  App: { useApp: () => ({ message: { error: messageError } }) },
  Button: () => null,
  Space: () => null
}));
vi.mock('@ant-design/icons', () => ({ DownloadOutlined: () => null }));
const download = vi.fn();
vi.mock('../../services/accounting-exports-service', () => ({
  downloadAccountingExport: (...args: unknown[]) => download(...args)
}));

import { useAccountingExport } from '../../pages/finance/comptabilite/shared/useAccountingExport';

describe('échec d’un export comptable', () => {
  it('affiche le message du serveur, lu dans le Blob de l’erreur', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const message = 'La synchronisation des comptes propriétaires a échoué. Réessayez dans une minute.';
    const body = JSON.stringify({ success: false, message });
    // jsdom : `Blob.text()` n'existe pas partout, on le fournit.
    const data = Object.assign(new Blob([body]), { text: async () => body });
    download.mockRejectedValue({ response: { status: 503, data } });
    const { result } = renderHook(() => useAccountingExport('agence'));
    await act(() => result.current.exporter('journal', 'csv', {}, 'journal.csv'));
    expect(messageError).toHaveBeenCalledWith(message);
    expect(result.current.exportEnCours).toBeNull();
  });
});
