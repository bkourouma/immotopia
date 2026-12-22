import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { PaymentReceiptButton } from '../../components/rental/PaymentReceiptButton';
import { usePaymentReceipt } from '../../hooks/usePaymentReceipt';

/**
 * Bouton « quittance » d'un paiement de loyer : télécharger l'existante, ou générer puis télécharger.
 */

const generatePaymentReceipt = vi.fn();
const downloadDocument = vi.fn();
const saveBlob = vi.fn();
let permissions: Set<string> | null = null;
let ready = true;

vi.mock('../../services/rental-service', async importOriginal => {
  const actual = await importOriginal<typeof import('../../services/rental-service')>();
  return {
    ...actual,
    generatePaymentReceipt: (...a: unknown[]) => generatePaymentReceipt(...a),
    downloadDocument: (...a: unknown[]) => downloadDocument(...a)
  };
});
vi.mock('../../utils/save-blob', async importOriginal => {
  const actual = await importOriginal<typeof import('../../utils/save-blob')>();
  return { ...actual, saveBlob: (...a: unknown[]) => saveBlob(...a) };
});
vi.mock('../../hooks/useMenuAccess', () => ({
  useMyMenuAccess: () => ({ disabled: new Set<string>(), permissions, ready })
}));

const DELAI = { timeout: 8000 };
const TENANT = 'agence-1';
const BLOB = new Blob(['pdf']);

type Paiement = React.ComponentProps<typeof PaymentReceiptButton>['payment'];

function paiement(overrides: Record<string, unknown> = {}): Paiement {
  return { id: 'pay-1', status: 'SUCCESS', lease_id: 'bail-1', receipt: null, ...overrides } as Paiement;
}

function monter(payment: Paiement, props: Partial<React.ComponentProps<typeof PaymentReceiptButton>> = {}) {
  return render(
    <AntApp>
      <PaymentReceiptButton tenantId={TENANT} payment={payment} {...props} />
    </AntApp>
  );
}

function refus(status: number, message: string) {
  return Object.assign(new Error(message), { response: { status, data: { success: false, message } } });
}

const documentGenere = (created: boolean) => ({
  success: true,
  created,
  data: { id: 'doc-9', document_number: 'RCU-202612-0001' }
});

beforeEach(() => {
  vi.clearAllMocks();
  permissions = null;
  ready = true;
  downloadDocument.mockResolvedValue({ blob: BLOB, filename: 'RCU-202612-0001.pdf' });
});

describe('PaymentReceiptButton - télécharger', () => {
  it('télécharge la quittance existante sans la régénérer', async () => {
    const user = userEvent.setup();
    monter(paiement({ receipt: { id: 'doc-1', document_number: 'RCU-202612-0000', issued_at: null } }));
    await user.click(await screen.findByRole('button', { name: /Télécharger la quittance/ }));
    await waitFor(() => expect(saveBlob).toHaveBeenCalledWith(BLOB, 'RCU-202612-0001.pdf'), DELAI);
    expect(downloadDocument).toHaveBeenCalledWith(TENANT, 'doc-1', 'RCU-202612-0000');
    expect(generatePaymentReceipt).not.toHaveBeenCalled();
  });
});

describe('PaymentReceiptButton - générer', () => {
  it.each([[null], [undefined]])('génère puis télécharge (receipt = %s) et recharge', async receipt => {
    generatePaymentReceipt.mockResolvedValue(documentGenere(true));
    const onChanged = vi.fn();
    const user = userEvent.setup();
    monter(paiement({ receipt }), { onChanged });
    await user.click(await screen.findByRole('button', { name: /Générer la quittance/ }));
    await waitFor(() => expect(saveBlob).toHaveBeenCalledWith(BLOB, 'RCU-202612-0001.pdf'), DELAI);
    expect(generatePaymentReceipt).toHaveBeenCalledWith(TENANT, 'pay-1');
    expect(downloadDocument).toHaveBeenCalledWith(TENANT, 'doc-9', 'RCU-202612-0001');
    expect(await screen.findByText('Quittance RCU-202612-0001 générée.')).toBeTruthy();
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1), DELAI);
  });

  it("n'appelle pas onChanged quand la quittance existait déjà", async () => {
    generatePaymentReceipt.mockResolvedValue(documentGenere(false));
    const onChanged = vi.fn();
    const user = userEvent.setup();
    monter(paiement(), { onChanged });
    await user.click(await screen.findByRole('button', { name: /Générer la quittance/ }));
    expect(await screen.findByText(/déjà générée/)).toBeTruthy();
    await waitFor(() => expect(saveBlob).toHaveBeenCalled(), DELAI);
    expect(onChanged).not.toHaveBeenCalled();
  });
});

describe('PaymentReceiptButton - variante courte', () => {
  it('affiche « Quittance de loyer »', async () => {
    monter(paiement(), { short: true });
    expect(await screen.findByRole('button', { name: /^Quittance de loyer$/ })).toBeTruthy();
    expect(screen.queryByText('Générer la quittance')).toBeNull();
  });
});

describe('PaymentReceiptButton - rien à afficher', () => {
  it.each(['PENDING', 'FAILED', 'CANCELED'])('paiement %s sans quittance', status => {
    const { container } = monter(paiement({ status }));
    expect(container.querySelector('button')).toBeNull();
  });

  it('paiement réussi sans bail ni quittance', () => {
    const { container } = monter(paiement({ lease_id: null }));
    expect(container.querySelector('button')).toBeNull();
  });

  it('sans droit de génération', () => {
    permissions = new Set(['RENTAL_DOCUMENTS_VIEW']);
    const { container } = monter(paiement());
    expect(container.querySelector('button')).toBeNull();
  });

  it('quittance présente mais ni lecture ni génération', () => {
    permissions = new Set(['RENTAL_PAYMENTS_VIEW']);
    const { container } = monter(
      paiement({ receipt: { id: 'doc-1', document_number: 'RCU-202612-0002', issued_at: null } })
    );
    expect(container.querySelector('button')).toBeNull();
  });

  it('lecture seule : télécharger visible, générer invisible', () => {
    permissions = new Set(['RENTAL_DOCUMENTS_VIEW']);
    const avec = monter(paiement({ receipt: { id: 'doc-1', document_number: 'RCU-202612-0002', issued_at: null } }));
    expect(screen.getByRole('button', { name: /Télécharger la quittance/ })).toBeTruthy();
    avec.unmount();
    const sans = monter(paiement());
    expect(sans.container.querySelector('button')).toBeNull();
  });

  it.each([
    ['générable', paiement()],
    ['avec quittance', paiement({ receipt: { id: 'doc-1', document_number: 'RCU-202612-0002', issued_at: null } })]
  ])('droits pas encore lus (ready faux, permissions null) : rien, paiement %s', (_nom, payment) => {
    ready = false;
    permissions = null;
    const { container } = monter(payment);
    expect(container.querySelector('button')).toBeNull();
  });

  it('permissions null = tous les droits', () => {
    permissions = null;
    monter(paiement());
    expect(screen.getByRole('button', { name: /Générer la quittance/ })).toBeTruthy();
  });
});

describe('PaymentReceiptButton - erreur API', () => {
  it("affiche le message de l'API et réactive le bouton", async () => {
    generatePaymentReceipt.mockRejectedValue(refus(400, 'Aucun modèle de quittance configuré.'));
    const user = userEvent.setup();
    monter(paiement());
    const bouton = await screen.findByRole('button', { name: /Générer la quittance/ });
    await user.click(bouton);
    expect(await screen.findByText('Aucun modèle de quittance configuré.')).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('button', { name: /Générer la quittance/ })).toBeEnabled(), DELAI);
    expect(downloadDocument).not.toHaveBeenCalled();
    expect(saveBlob).not.toHaveBeenCalled();
  });
});

describe('PaymentReceiptButton - double envoi', () => {
  it("une seule génération pour deux clics, bouton en chargement pendant l'appel", async () => {
    let resoudre: (v: unknown) => void = () => {};
    generatePaymentReceipt.mockReturnValue(new Promise(r => (resoudre = r)));
    const user = userEvent.setup();
    monter(paiement());
    const bouton = await screen.findByRole('button', { name: /Générer la quittance/ });
    await user.click(bouton);
    await user.click(bouton);
    expect(generatePaymentReceipt).toHaveBeenCalledTimes(1);
    await waitFor(
      () => expect(screen.getByRole('button', { name: /Générer la quittance/ }).className).toContain('ant-btn-loading'),
      DELAI
    );
    resoudre(documentGenere(true));
    await waitFor(() => expect(saveBlob).toHaveBeenCalledTimes(1), DELAI);
    expect(generatePaymentReceipt).toHaveBeenCalledTimes(1);
    await waitFor(
      () =>
        expect(screen.getByRole('button', { name: /Générer la quittance/ }).className).not.toContain('ant-btn-loading'),
      DELAI
    );
  });
});

describe('PaymentReceiptButton - téléchargement échoué après génération', () => {
  it('dit que la quittance est créée, recharge et réactive le bouton', async () => {
    generatePaymentReceipt.mockResolvedValue(documentGenere(true));
    downloadDocument.mockRejectedValue(new Error('réseau'));
    const onChanged = vi.fn();
    const user = userEvent.setup();
    monter(paiement(), { onChanged });
    await user.click(await screen.findByRole('button', { name: /Générer la quittance/ }));
    expect(
      await screen.findByText(
        'La quittance est créée, mais son téléchargement a échoué. Utilisez le bouton « Télécharger la quittance » pour la récupérer.'
      )
    ).toBeTruthy();
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1), DELAI);
    expect(saveBlob).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole('button', { name: /Générer la quittance/ })).toBeEnabled(), DELAI);
  });
});

describe('PaymentReceiptButton - refus 403', () => {
  it("sans code d'erreur : message de droit manquant", async () => {
    generatePaymentReceipt.mockRejectedValue(
      Object.assign(new Error('Forbidden'), { response: { status: 403, data: { success: false } } })
    );
    const user = userEvent.setup();
    monter(paiement());
    await user.click(await screen.findByRole('button', { name: /Générer la quittance/ }));
    expect(await screen.findByText("Vous n'avez pas le droit de générer ce document.")).toBeTruthy();
    expect(downloadDocument).not.toHaveBeenCalled();
  });

  it("téléchargement d'une quittance existante refusé : message neutre, sans « générer »", async () => {
    downloadDocument.mockRejectedValue(
      Object.assign(new Error('Forbidden'), { response: { status: 403, data: { success: false } } })
    );
    const user = userEvent.setup();
    monter(paiement({ receipt: { id: 'doc-1', document_number: 'RCU-202612-0001', issued_at: null } }));
    await user.click(await screen.findByRole('button', { name: /Télécharger la quittance/ }));
    expect(await screen.findByText('Accès refusé : droit manquant pour cette action')).toBeTruthy();
    expect(screen.queryByText("Vous n'avez pas le droit de générer ce document.")).toBeNull();
  });
});

describe('PaymentReceiptButton - contrôleur partagé', () => {
  const P1 = paiement({ id: 'pay-1' });
  const P2 = paiement({ id: 'pay-2' });

  // Le hook est appelé UNE fois ici, comme le fait un écran de liste.
  const Liste: React.FC = () => {
    const controller = usePaymentReceipt(TENANT);
    return (
      <div>
        <PaymentReceiptButton tenantId={TENANT} payment={P1} controller={controller} short />
        <PaymentReceiptButton tenantId={TENANT} payment={P2} controller={controller} short />
      </div>
    );
  };

  it("un seul appel à la fois : l'autre bouton est désactivé pendant l'appel", async () => {
    let resoudre: (v: unknown) => void = () => {};
    generatePaymentReceipt.mockReturnValue(new Promise(r => (resoudre = r)));
    const user = userEvent.setup();
    render(
      <AntApp>
        <Liste />
      </AntApp>
    );
    const boutons = await screen.findAllByRole('button', { name: /Quittance/ });
    expect(boutons).toHaveLength(2);
    await user.click(boutons[0]);
    await waitFor(() => expect(screen.getAllByRole('button', { name: /Quittance/ })[1]).toBeDisabled(), DELAI);
    await user.click(screen.getAllByRole('button', { name: /Quittance/ })[1]);
    expect(generatePaymentReceipt).toHaveBeenCalledTimes(1);
    expect(generatePaymentReceipt).toHaveBeenCalledWith(TENANT, 'pay-1');
    resoudre(documentGenere(true));
    await waitFor(() => expect(saveBlob).toHaveBeenCalledTimes(1), DELAI);
    await waitFor(() => expect(screen.getAllByRole('button', { name: /Quittance/ })[1]).toBeEnabled(), DELAI);
  });
});
