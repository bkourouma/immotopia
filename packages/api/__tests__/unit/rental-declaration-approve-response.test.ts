/* eslint-disable @typescript-eslint/no-explicit-any */
/** Audit A4-V5 : la réponse d'approbation ne porte pas `proof_file_url` (identifiant d'un fichier privé). */
const approvePaymentDeclaration = jest.fn();
jest.mock('../../src/services/rental-payment-declaration-service', () => ({
  approvePaymentDeclaration: (...a: unknown[]) => approvePaymentDeclaration(...a),
  rejectPaymentDeclaration: jest.fn(),
  getPaymentDeclarations: jest.fn(),
  getPaymentDeclarationById: jest.fn()
}));
const loadDeclarationDto = jest.fn();
jest.mock('../../src/lib/rental/declared-payment/declaration-dto', () => ({
  loadDeclarationDto: (...a: unknown[]) => loadDeclarationDto(...a)
}));

import { approvePaymentDeclarationHandler } from '../../src/controllers/rental-payment-declaration-controller';

const PROOF = '/uploads/portal/payments/agence-1/preuve.jpg';

it('la réponse d’approbation ne contient pas proof_file_url, les autres champs restent', async () => {
  approvePaymentDeclaration.mockResolvedValue({
    declaration: { id: 'd1', status: 'APPROVED', amount: 1000, review_notes: 'ok', proof_file_url: PROOF },
    payment: { id: 'p1', amount: 1000, succeeded_at: new Date('2026-11-01') },
    installment: { id: 'i1' },
    corrected: false
  });
  loadDeclarationDto.mockResolvedValue({ id: 'd1', hasProof: true, paidAt: '2026-11-01T00:00:00.000Z' });

  const req: any = {
    tenantContext: { tenantId: 't' },
    user: { userId: 'u' },
    params: { declarationId: 'd1' },
    body: {}
  };
  const res: any = { json: jest.fn() };
  const next = jest.fn();
  await (approvePaymentDeclarationHandler as any)(req, res, next);

  expect(next).not.toHaveBeenCalled();
  const payload = res.json.mock.calls[0][0];
  expect(JSON.stringify(payload)).not.toContain('proof_file_url');
  expect(JSON.stringify(payload)).not.toContain('/uploads/');
  expect(payload.data.declaration).toMatchObject({ id: 'd1', status: 'APPROVED', review_notes: 'ok', hasProof: true });
  expect(payload.data.payment.paymentDate).toBeInstanceOf(Date);
});
