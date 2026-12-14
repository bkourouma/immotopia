import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { LeaseAttachmentsPanel } from '../../components/rental/lease-endings/LeaseAttachmentsPanel';
import { GenerateLeaseDocumentButton } from '../../components/rental/lease-endings/GenerateLeaseDocumentButton';
import * as attachments from '../../services/lease-attachments-service';
import * as generation from '../../services/lease-ending-documents-service';
import type { DocumentRef } from '../../services/lease-attachments-service';

/** Pièces d'un bail (spec 053, lot 0) : liste, droits, dépôt contrôlé, génération 501. */

vi.mock('../../services/lease-attachments-service', () => ({
  listLeaseAttachments: vi.fn(),
  uploadLeaseAttachment: vi.fn(),
  updateLeaseAttachment: vi.fn(),
  downloadLeaseAttachment: vi.fn()
}));
vi.mock('../../services/lease-ending-documents-service', () => ({
  generateLeaseEndingDocument: vi.fn(),
  listLeaseEndingDocumentTypes: vi.fn(),
  bulkGenerateLeaseEndingDocuments: vi.fn()
}));

const OPTS = { timeout: 8000 };

function doc(over: Partial<DocumentRef>): DocumentRef {
  return {
    id: 'd1',
    origin: 'UPLOADED',
    generatedDocType: null,
    category: 'SERVED_ACT',
    title: 'Commandement de payer',
    documentNumber: null,
    documentDate: '2026-11-03',
    issuedAt: null,
    mimeType: 'application/pdf',
    sizeBytes: 2048,
    originalFilename: 'commandement.pdf',
    fileHash: 'abcdef0123456789',
    visibleToTenant: false,
    visibleToOwner: true,
    createdBy: { id: 'u1', fullName: 'Awa Traoré' },
    createdAt: '2026-11-04T10:00:00.000Z',
    downloadPath: '/tenants/a/rental/leases/b/attachments/d1/download',
    ...over
  };
}

const UPLOADED = doc({});
const GENERATED = doc({
  id: 'd2',
  origin: 'GENERATED',
  generatedDocType: 'LEASE_END_NOTICE',
  category: null,
  title: 'Avis de fin de bail',
  originalFilename: null,
  fileHash: '99999999aaaaaaaa'
});

const page = (data: DocumentRef[]) => ({
  data,
  pagination: { page: 1, limit: 20, total: data.length, totalPages: 1 }
});

function monter(readOnly = false) {
  return render(
    <AntApp>
      <LeaseAttachmentsPanel tenantId="agence-1" leaseId="bail-1" readOnly={readOnly} />
    </AntApp>
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(attachments.listLeaseAttachments).mockResolvedValue(page([UPLOADED, GENERATED]));
});

describe('LeaseAttachmentsPanel', () => {
  it('affiche la liste sans chemin disque', async () => {
    monter();
    expect(await screen.findByText('Commandement de payer', {}, OPTS)).toBeInTheDocument();
    expect(screen.getByText('Avis de fin de bail')).toBeInTheDocument();
    expect(screen.getByText('abcdef01')).toBeInTheDocument();
    expect(screen.getAllByText('Awa Traoré').length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toContain('/uploads');
    expect(screen.getByRole('button', { name: 'Déposer une pièce' })).toBeEnabled();
    expect(screen.getAllByRole('button', { name: 'Télécharger' })).toHaveLength(2);
  });

  it("en lecture seule, aucune action d'écriture n'est rendue", async () => {
    monter(true);
    await screen.findByText('Commandement de payer', {}, OPTS);
    expect(screen.queryByRole('button', { name: 'Déposer une pièce' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Modifier' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Télécharger' })).toHaveLength(2);
  });

  it('ne propose la modification que pour une pièce déposée', async () => {
    monter();
    await screen.findByText('Avis de fin de bail', {}, OPTS);
    expect(screen.getAllByRole('button', { name: 'Modifier' })).toHaveLength(1);
  });

  it('le téléchargement appelle le service avec la pièce choisie', async () => {
    const createObjectURL = vi.fn().mockReturnValue('blob:x');
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    vi.mocked(attachments.downloadLeaseAttachment).mockResolvedValue(new Blob(['x']));
    monter();
    await screen.findByText('Commandement de payer', {}, OPTS);
    await userEvent.click(screen.getAllByRole('button', { name: 'Télécharger' })[0]);
    await waitFor(() => expect(attachments.downloadLeaseAttachment).toHaveBeenCalledWith('agence-1', 'bail-1', 'd1'));
    await waitFor(() => expect(createObjectURL).toHaveBeenCalled());
  });

  it("rejette côté client un fichier de plus de 10 Mo ou d'un format refusé", async () => {
    const user = userEvent.setup({ applyAccept: false });
    monter();
    await screen.findByText('Commandement de payer', {}, OPTS);
    await user.click(screen.getByRole('button', { name: 'Déposer une pièce' }));
    const input = (await screen.findByLabelText('Fichier', {}, OPTS)) as HTMLInputElement;

    const gros = new File(['x'], 'gros.pdf', { type: 'application/pdf' });
    Object.defineProperty(gros, 'size', { value: 11 * 1024 * 1024 });
    await user.upload(input, gros);
    expect(await screen.findByText('Ce fichier dépasse la taille maximale de 10 Mo.', {}, OPTS)).toBeInTheDocument();

    await user.upload(input, new File(['x'], 'script.exe', { type: 'application/x-msdownload' }));
    expect(
      await screen.findByText('Format refusé. Formats acceptés : PDF, DOC, DOCX, JPEG, PNG, TIFF.', {}, OPTS)
    ).toBeInTheDocument();
    expect(attachments.uploadLeaseAttachment).not.toHaveBeenCalled();
  });

  it("affiche l'état vide", async () => {
    vi.mocked(attachments.listLeaseAttachments).mockResolvedValue(page([]));
    monter();
    expect(await screen.findByText('Aucune pièce', {}, OPTS)).toBeInTheDocument();
  });

  it("affiche l'erreur avec « Réessayer » et recharge", async () => {
    vi.mocked(attachments.listLeaseAttachments).mockRejectedValueOnce(new Error('boom'));
    monter();
    const retry = await screen.findByRole('button', { name: 'Réessayer' }, OPTS);
    await userEvent.click(retry);
    expect(await screen.findByText('Commandement de payer', {}, OPTS)).toBeInTheDocument();
    expect(attachments.listLeaseAttachments).toHaveBeenCalledTimes(2);
  });

  it('affiche « accès non autorisé » sur un 403', async () => {
    vi.mocked(attachments.listLeaseAttachments).mockRejectedValueOnce({ response: { status: 403 } });
    monter();
    expect(await screen.findByText("Vous n'avez pas accès aux pièces de ce bail.", {}, OPTS)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Réessayer' })).not.toBeInTheDocument();
  });
});

describe('GenerateLeaseDocumentButton', () => {
  it('affiche une information (pas une erreur) sur un 501', async () => {
    vi.mocked(generation.generateLeaseEndingDocument).mockRejectedValue({
      response: { status: 501, data: { code: 'NOT_IMPLEMENTED' } }
    });
    const onGenerated = vi.fn();
    render(
      <AntApp>
        <GenerateLeaseDocumentButton
          tenantId="agence-1"
          leaseId="bail-1"
          docType="LEASE_END_NOTICE"
          onGenerated={onGenerated}
        />
      </AntApp>
    );
    await userEvent.click(screen.getByRole('button', { name: 'Générer le document' }));
    expect(await screen.findByText("Cette génération n'est pas encore disponible.", {}, OPTS)).toBeInTheDocument();
    expect(onGenerated).not.toHaveBeenCalled();
  });

  it("avertit qu'un modèle sensible est à faire relire", async () => {
    render(
      <AntApp>
        <GenerateLeaseDocumentButton tenantId="agence-1" leaseId="bail-1" docType="NON_RENEWAL_NOTICE" />
      </AntApp>
    );
    await userEvent.click(screen.getByRole('button', { name: 'Générer le document' }));
    expect(
      await screen.findByText('Modèle à faire relire par un juriste avant diffusion.', {}, OPTS)
    ).toBeInTheDocument();
    expect(generation.generateLeaseEndingDocument).not.toHaveBeenCalled();
  });
});
