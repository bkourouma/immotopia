import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { LegalStepPanel, legalStepDocSource } from '../../components/rental/lease-endings/LegalStepPanel';
import { PaymentPlanPanel } from '../../components/rental/lease-endings/PaymentPlanPanel';
import * as docs from '../../services/lease-ending-documents-service';
import type { LegalCaseDetail, PaymentPlan } from '../../services/legal-cases-service';

/**
 * Chaque bouton de génération des dossiers de contentieux envoie la source que son type exige
 * (registre `doc-type-registry.ts`) ; un type dont la source manque n'est pas proposé (spec 053, H.2).
 */

let permissions: Set<string> | null = null;

vi.mock('../../services/lease-ending-documents-service', () => ({
  generateLeaseEndingDocument: vi.fn(),
  listLeaseEndingDocumentTypes: vi.fn(),
  bulkGenerateLeaseEndingDocuments: vi.fn()
}));
vi.mock('../../services/legal-cases-service', () => ({
  getLegalCase: vi.fn(),
  updateLegalCaseStep: vi.fn(),
  createPaymentPlan: vi.fn(),
  listPaymentPlans: vi.fn(),
  updatePaymentPlan: vi.fn()
}));
vi.mock('../../services/lease-attachments-service', () => ({
  uploadLeaseAttachment: vi.fn(),
  downloadLeaseAttachment: vi.fn(),
  listLeaseAttachments: vi.fn().mockResolvedValue({ data: [] })
}));
vi.mock('../../hooks/useMenuAccess', () => ({
  useMyMenuAccess: () => ({ disabled: new Set(), enabled: new Set(), permissions, ready: true })
}));

const OPTS = { timeout: 8000 };

function plan(over: Partial<PaymentPlan> = {}): PaymentPlan {
  return {
    id: 'pl1',
    leaseId: 'l1',
    legalCaseId: 'c1',
    status: 'ACTIVE',
    totalAmount: '300000.00',
    currency: 'XOF',
    startDate: '2026-12-01',
    graceDays: 5,
    signedAt: null,
    brokenAt: null,
    notes: null,
    paidTotal: '0.00',
    remaining: '300000.00',
    lines: [{ sequence: 1, dueDate: '2027-01-05', amount: '300000.00', paidAmount: '0.00', status: 'PENDING' }],
    ...over
  };
}

function makeCase(docTypes: string[], over: Record<string, unknown> = {}): LegalCaseDetail {
  return {
    id: 'c1',
    lease: { id: 'l1' },
    status: 'OPEN',
    currentStepCode: 'S',
    paymentPlans: [],
    exitId: null,
    steps: [
      {
        id: 's1',
        code: 'S',
        label: 'Étape',
        phase: 'AMICABLE',
        position: 1,
        optional: false,
        status: 'IN_PROGRESS',
        dueDate: null,
        doneAt: null,
        doneBy: null,
        note: null,
        data: null,
        legalRef: null,
        suggestedDocTypes: docTypes,
        documents: []
      }
    ],
    ...over
  } as unknown as LegalCaseDetail;
}

function monterEtapes(legalCase: LegalCaseDetail) {
  return render(
    <AntApp>
      <LegalStepPanel tenantId="t1" legalCase={legalCase} readOnly={false} onChanged={vi.fn()} />
    </AntApp>
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  permissions = null;
  vi.mocked(docs.generateLeaseEndingDocument).mockResolvedValue({
    document: { id: 'd1' },
    signatureRequestId: null
  } as never);
});

describe('legalStepDocSource', () => {
  it('donne la source exigée par chaque type, ou null quand elle manque', () => {
    const base = makeCase([]);
    expect(legalStepDocSource('PAYMENT_FORMAL_NOTICE', base)).toEqual({ legalCaseId: 'c1' });
    expect(legalStepDocSource('LEGAL_TRANSMITTAL_SLIP', base)).toEqual({ legalCaseId: 'c1' });
    expect(legalStepDocSource('VACATE_COMMITMENT', base)).toEqual({ legalCaseId: 'c1' });
    expect(legalStepDocSource('PAYMENT_PLAN_AGREEMENT', base)).toBeNull();
    expect(legalStepDocSource('EXIT_FINAL_STATEMENT', base)).toBeNull();
    expect(legalStepDocSource('LEASE_END_NOTICE', base)).toBeNull();
  });

  it('protocole : un seul échéancier en cours, sinon aucun', () => {
    const one = makeCase([], { paymentPlans: [plan(), plan({ id: 'pl0', status: 'CANCELED' })] });
    expect(legalStepDocSource('PAYMENT_PLAN_AGREEMENT', one)).toEqual({ paymentPlanId: 'pl1' });
    const two = makeCase([], { paymentPlans: [plan(), plan({ id: 'pl2' })] });
    expect(legalStepDocSource('PAYMENT_PLAN_AGREEMENT', two)).toBeNull();
  });

  it('décompte de sortie : le dossier de sortie du contentieux', () => {
    expect(legalStepDocSource('EXIT_FINAL_STATEMENT', makeCase([], { exitId: 'x1' }))).toEqual({ exitId: 'x1' });
  });
});

describe('LegalStepPanel : source envoyée à la génération', () => {
  it('fiche de suivi : legalCaseId et étape', async () => {
    const user = userEvent.setup();
    monterEtapes(makeCase(['LEGAL_CASE_FOLLOWUP_SHEET']));
    await user.click(await screen.findByRole('button', { name: 'Fiche de suivi du dossier' }, OPTS));
    await waitFor(() => expect(docs.generateLeaseEndingDocument).toHaveBeenCalled(), OPTS);
    expect(vi.mocked(docs.generateLeaseEndingDocument).mock.calls[0][1]).toMatchObject({
      docType: 'LEGAL_CASE_FOLLOWUP_SHEET',
      leaseId: 'l1',
      legalCaseId: 'c1',
      legalCaseStepId: 's1'
    });
  });

  it('protocole d’accord : paymentPlanId de l’échéancier en cours', async () => {
    const user = userEvent.setup();
    monterEtapes(makeCase(['PAYMENT_PLAN_AGREEMENT'], { paymentPlans: [plan()] }));
    await user.click(await screen.findByRole('button', { name: 'Protocole d’échéancier' }, OPTS));
    await user.click(await screen.findByRole('button', { name: 'Générer' }, OPTS));
    await waitFor(() => expect(docs.generateLeaseEndingDocument).toHaveBeenCalled(), OPTS);
    const body = vi.mocked(docs.generateLeaseEndingDocument).mock.calls[0][1];
    expect(body).toMatchObject({ docType: 'PAYMENT_PLAN_AGREEMENT', paymentPlanId: 'pl1' });
    expect(body.legalCaseId).toBeUndefined();
  });

  it('décompte de sortie : exitId du dossier', async () => {
    const user = userEvent.setup();
    monterEtapes(makeCase(['EXIT_FINAL_STATEMENT'], { exitId: 'x1' }));
    await user.click(await screen.findByRole('button', { name: 'Décompte de sortie' }, OPTS));
    await waitFor(() => expect(docs.generateLeaseEndingDocument).toHaveBeenCalled(), OPTS);
    expect(vi.mocked(docs.generateLeaseEndingDocument).mock.calls[0][1]).toMatchObject({ exitId: 'x1' });
  });

  it('source indisponible : protocole et décompte ne sont pas proposés', async () => {
    monterEtapes(makeCase(['PAYMENT_PLAN_AGREEMENT', 'EXIT_FINAL_STATEMENT', 'LEGAL_CASE_FOLLOWUP_SHEET']));
    expect(await screen.findByRole('button', { name: 'Fiche de suivi du dossier' }, OPTS)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Protocole d’échéancier' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Décompte de sortie' })).toBeNull();
  });
});

describe('PaymentPlanPanel : génération du protocole', () => {
  it('envoie paymentPlanId et le bail', async () => {
    const user = userEvent.setup();
    render(
      <AntApp>
        <PaymentPlanPanel tenantId="t1" leaseId="l1" legalCaseId="c1" plans={[plan()]} readOnly={false} />
      </AntApp>
    );
    await user.click(await screen.findByRole('button', { name: 'Générer le protocole d’accord' }, OPTS));
    await user.click(await screen.findByRole('button', { name: 'Générer' }, OPTS));
    await waitFor(() => expect(docs.generateLeaseEndingDocument).toHaveBeenCalled(), OPTS);
    expect(vi.mocked(docs.generateLeaseEndingDocument).mock.calls[0]).toEqual([
      't1',
      expect.objectContaining({ docType: 'PAYMENT_PLAN_AGREEMENT', leaseId: 'l1', paymentPlanId: 'pl1' })
    ]);
  });

  it('pas de bouton pour un échéancier annulé, sans échéance ou sans droit de contentieux', async () => {
    render(
      <AntApp>
        <PaymentPlanPanel
          tenantId="t1"
          leaseId="l1"
          plans={[plan({ id: 'a', status: 'CANCELED' }), plan({ id: 'b', lines: [] })]}
          readOnly={false}
        />
      </AntApp>
    );
    await screen.findAllByText(/Échéancier/, {}, OPTS);
    expect(screen.queryByRole('button', { name: 'Générer le protocole d’accord' })).toBeNull();
  });

  it('sans le droit de gérer le contentieux : pas de bouton', async () => {
    permissions = new Set(['RENTAL_LITIGATION_VIEW']);
    render(
      <AntApp>
        <PaymentPlanPanel tenantId="t1" leaseId="l1" plans={[plan()]} readOnly={false} />
      </AntApp>
    );
    await screen.findAllByText(/Échéancier/, {}, OPTS);
    expect(screen.queryByRole('button', { name: 'Générer le protocole d’accord' })).toBeNull();
  });
});
