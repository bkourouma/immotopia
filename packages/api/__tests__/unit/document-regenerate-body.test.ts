/* eslint-disable @typescript-eslint/no-explicit-any */
/** Audit A4-V1 : le corps de `POST /documents/:id/regenerate` est validé (templateId UUID ou absent). */
const regenerateDocument = jest.fn();
jest.mock('../../src/services/document-generation-service', () => ({
  generateDocument: jest.fn(),
  regenerateDocument: (...a: unknown[]) => regenerateDocument(...a),
  getDocumentFile: jest.fn(),
  resolveLeaseDocumentType: jest.fn()
}));
jest.mock('../../src/services/permission-service', () => ({ hasPermission: jest.fn(async () => false) }));
jest.mock('../../src/services/rental-document-service', () => ({
  toRentalDocumentDto: (d: any) => ({ id: d.id })
}));

import { ZodError } from 'zod';
import { regenerateDocumentHandler } from '../../src/controllers/document-generation-controller';

const UUID = '00000000-0000-4000-8000-000000000001';

async function run(body: unknown) {
  const req: any = { tenantContext: { tenantId: 't' }, user: { userId: 'u' }, params: { id: 'doc-1' }, body };
  const res: any = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
  const next = jest.fn();
  await (regenerateDocumentHandler as any)(req, res, next);
  return { res, next };
}

beforeEach(() => {
  jest.clearAllMocks();
  regenerateDocument.mockResolvedValue({ id: 'doc-1', revision: 2 });
});

describe('régénération : corps du POST', () => {
  it.each([
    ['objet de filtre Prisma', { templateId: { not: '' } }],
    ['chaîne qui n’est pas un UUID', { templateId: 'abc' }],
    ['champ inattendu', { templateId: UUID, other: 1 }]
  ])('%s : ZodError (400), service jamais appelé', async (_label, body) => {
    const { next } = await run(body);
    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0][0]).toBeInstanceOf(ZodError);
    expect(regenerateDocument).not.toHaveBeenCalled();
  });

  it.each([
    ['UUID valide', { templateId: UUID }, UUID],
    ['corps vide', {}, undefined],
    ['corps absent', undefined, undefined],
    ['templateId null', { templateId: null }, undefined]
  ])('%s : service appelé', async (_label, body, expected) => {
    const { res, next } = await run(body);
    expect(next).not.toHaveBeenCalled();
    expect(regenerateDocument).toHaveBeenCalledWith('t', 'doc-1', expected, 'u', { canViewLitigation: false });
    expect(res.json).toHaveBeenCalled();
  });
});
