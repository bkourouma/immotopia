import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { GenerateLeaseDocumentButton } from '../../components/rental/lease-endings/GenerateLeaseDocumentButton';
import * as service from '../../services/lease-ending-documents-service';

/** Génération d'un document de fin de bail : l'étape de procédure part dans la requête (spec 053, raccord E.1). */

vi.mock('../../services/lease-ending-documents-service', () => ({
  generateLeaseEndingDocument: vi.fn()
}));
vi.mock('../../services/lease-attachments-service', () => ({
  listLeaseAttachments: vi.fn(async () => ({ data: [] }))
}));

const OPTS = { timeout: 8000 };
const RESULT = { document: { id: 'd1' }, signatureRequestId: null };

function monter(props: Partial<React.ComponentProps<typeof GenerateLeaseDocumentButton>> = {}) {
  render(
    <AntApp>
      <GenerateLeaseDocumentButton
        tenantId="t1"
        leaseId="l1"
        docType="LEGAL_CASE_FOLLOWUP_SHEET"
        source={{ legalCaseId: 'c1' }}
        {...props}
      />
    </AntApp>
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(service.generateLeaseEndingDocument).mockResolvedValue(RESULT as never);
});

describe('GenerateLeaseDocumentButton : étape de procédure', () => {
  it("envoie legalCaseStepId avec la source quand l'étape est connue", async () => {
    const user = userEvent.setup();
    monter({ legalCaseStepId: 's1' });
    await user.click(await screen.findByRole('button', { name: 'Générer le document' }, OPTS));
    await waitFor(() => expect(service.generateLeaseEndingDocument).toHaveBeenCalled(), OPTS);
    expect(service.generateLeaseEndingDocument).toHaveBeenCalledWith('t1', {
      docType: 'LEGAL_CASE_FOLLOWUP_SHEET',
      leaseId: 'l1',
      legalCaseId: 'c1',
      legalCaseStepId: 's1'
    });
  });

  it("n'envoie aucun legalCaseStepId sans étape (comportement inchangé)", async () => {
    const user = userEvent.setup();
    monter();
    await user.click(await screen.findByRole('button', { name: 'Générer le document' }, OPTS));
    await waitFor(() => expect(service.generateLeaseEndingDocument).toHaveBeenCalled(), OPTS);
    const body = vi.mocked(service.generateLeaseEndingDocument).mock.calls[0][1];
    expect(body).toEqual({ docType: 'LEGAL_CASE_FOLLOWUP_SHEET', leaseId: 'l1', legalCaseId: 'c1' });
    expect('legalCaseStepId' in body).toBe(false);
  });
});
