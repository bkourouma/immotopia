import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { LegalStepPanel } from '../../components/rental/lease-endings/LegalStepPanel';
import * as legal from '../../services/legal-cases-service';
import * as attachments from '../../services/lease-attachments-service';
import { saveBlob } from '../../utils/save-blob';
import type { LegalCaseDetail } from '../../services/legal-cases-service';

/** Pièces d'une étape de dossier (spec 053, raccord 13). */

vi.mock('../../services/legal-cases-service', () => ({
  getLegalCase: vi.fn(),
  updateLegalCaseStep: vi.fn()
}));
vi.mock('../../services/lease-attachments-service', () => ({
  uploadLeaseAttachment: vi.fn(),
  downloadLeaseAttachment: vi.fn()
}));
vi.mock('../../utils/save-blob', () => ({ saveBlob: vi.fn(), filenameFromDisposition: vi.fn() }));
vi.mock('../../components/rental/lease-endings/GenerateLeaseDocumentButton', () => ({
  GenerateLeaseDocumentButton: ({ label, legalCaseStepId }: { label?: string; legalCaseStepId?: string }) => (
    <button type="button" data-step-id={legalCaseStepId}>
      {label ?? 'generer'}
    </button>
  )
}));

const OPTS = { timeout: 8000 };

function makeCase(over: Record<string, unknown> = {}): LegalCaseDetail {
  return {
    id: 'c1',
    lease: { id: 'l1' },
    status: 'OPEN',
    currentStepCode: 'HEARING',
    steps: [
      {
        id: 's1',
        code: 'HEARING',
        label: 'Audience',
        phase: 'JUDICIAL',
        position: 1,
        optional: false,
        status: 'IN_PROGRESS',
        dueDate: null,
        doneAt: null,
        doneBy: null,
        note: null,
        data: null,
        legalRef: null,
        suggestedDocTypes: [],
        documents: [],
        ...over
      }
    ]
  } as unknown as LegalCaseDetail;
}

function monter(readOnly = false, onChanged = vi.fn(), stepOver: Record<string, unknown> = {}) {
  render(
    <AntApp>
      <LegalStepPanel tenantId="t1" legalCase={makeCase(stepOver)} readOnly={readOnly} onChanged={onChanged} />
    </AntApp>
  );
  return onChanged;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(legal.getLegalCase).mockResolvedValue(makeCase());
  vi.mocked(attachments.uploadLeaseAttachment).mockResolvedValue({ id: 'd1' } as never);
});

describe('LegalStepPanel : documents de l’étape', () => {
  it('le bouton de génération reçoit l’identifiant de l’étape affichée', async () => {
    monter(false, vi.fn(), { suggestedDocTypes: ['LEGAL_CASE_FOLLOWUP_SHEET'] });
    const button = await screen.findByRole('button', { name: /fiche de suivi/i }, OPTS);
    expect(button).toHaveAttribute('data-step-id', 's1');
  });

  it('le téléchargement d’une pièce passe par l’utilitaire commun saveBlob', async () => {
    const user = userEvent.setup();
    const blob = new Blob(['x']);
    vi.mocked(attachments.downloadLeaseAttachment).mockResolvedValue(blob);
    monter(false, vi.fn(), {
      documents: [{ id: 'd9', title: 'Jugement', originalFilename: 'jugement.pdf', createdAt: '2026-12-01T00:00:00Z' }]
    });
    await user.click(await screen.findByRole('button', { name: 'Télécharger' }, OPTS));
    await waitFor(() => expect(saveBlob).toHaveBeenCalledWith(blob, 'jugement.pdf'), OPTS);
  });
});

describe('LegalStepPanel : ajouter une pièce', () => {
  it("dépose la pièce avec le dossier et le code de l'étape, puis recharge le dossier", async () => {
    const user = userEvent.setup();
    const onChanged = monter();
    await user.click(await screen.findByRole('button', { name: 'Ajouter une pièce' }, OPTS));
    const dialog = await screen.findByRole('dialog');
    await user.upload(
      within(dialog).getByLabelText('Fichier'),
      new File(['x'], 'jugement.pdf', { type: 'application/pdf' })
    );
    await user.click(within(dialog).getByRole('combobox'));
    await user.click(await screen.findByText('Décision de justice'));
    await user.click(within(dialog).getByRole('button', { name: 'Déposer' }));
    await waitFor(() => expect(attachments.uploadLeaseAttachment).toHaveBeenCalled(), OPTS);
    const [tenantId, leaseId, , payload] = vi.mocked(attachments.uploadLeaseAttachment).mock.calls[0];
    expect([tenantId, leaseId]).toEqual(['t1', 'l1']);
    expect(payload).toMatchObject({ category: 'COURT_DECISION', legalCaseId: 'c1', legalCaseStepCode: 'HEARING' });
    await waitFor(() => expect(legal.getLegalCase).toHaveBeenCalledWith('t1', 'c1'), OPTS);
    await waitFor(() => expect(onChanged).toHaveBeenCalled(), OPTS);
  });

  it("n'affiche pas le bouton en lecture seule", async () => {
    monter(true);
    expect(await screen.findByText('1. Audience', {}, OPTS)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ajouter une pièce' })).toBeNull();
  });
});
