import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import {
  AttachmentUploadModal,
  type AttachmentContext
} from '../../components/rental/lease-endings/AttachmentUploadModal';
import * as attachments from '../../services/lease-attachments-service';

/** Rattachement d'une pièce déposée (spec 053, contracts.md §5.1). */

vi.mock('../../services/lease-attachments-service', () => ({ uploadLeaseAttachment: vi.fn() }));

const OPTS = { timeout: 8000 };

async function deposer(context?: AttachmentContext) {
  const user = userEvent.setup();
  render(
    <AntApp>
      <AttachmentUploadModal open tenantId="t1" leaseId="l1" context={context} onClose={vi.fn()} onUploaded={vi.fn()} />
    </AntApp>
  );
  const dialog = await screen.findByRole('dialog');
  await user.upload(within(dialog).getByLabelText('Fichier'), new File(['x'], 'acte.pdf', { type: 'application/pdf' }));
  await user.click(within(dialog).getByRole('combobox'));
  await user.click(await screen.findByText('Acte signifié'));
  await user.click(within(dialog).getByRole('button', { name: 'Déposer' }));
  await waitFor(() => expect(attachments.uploadLeaseAttachment).toHaveBeenCalled(), OPTS);
  return vi.mocked(attachments.uploadLeaseAttachment).mock.calls[0][3] as Record<string, unknown>;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(attachments.uploadLeaseAttachment).mockResolvedValue({ id: 'd1' } as never);
});

describe('AttachmentUploadModal', () => {
  it("envoie le dossier et l'étape quand le contexte les porte", async () => {
    const payload = await deposer({ legalCaseId: 'c1', legalCaseStepCode: 'HEARING' });
    expect(payload).toMatchObject({ legalCaseId: 'c1', legalCaseStepCode: 'HEARING' });
  });

  it("n'envoie ni dossier ni étape sans contexte", async () => {
    const payload = await deposer();
    expect(payload).not.toHaveProperty('legalCaseId');
    expect(payload).not.toHaveProperty('legalCaseStepCode');
  });

  it("n'envoie pas l'étape sans le dossier", async () => {
    const payload = await deposer({ legalCaseStepCode: 'HEARING' });
    expect(payload).not.toHaveProperty('legalCaseStepCode');
  });
});
