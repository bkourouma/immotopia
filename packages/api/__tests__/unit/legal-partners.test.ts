/* eslint-disable @typescript-eslint/no-explicit-any */
const mockPrisma: Record<string, any> = {
  legalPartner: { count: jest.fn(), findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
  legalCase: { findMany: jest.fn() },
  auditLog: { create: jest.fn() },
  $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn(mockPrisma))
};
jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));

import { NotFoundError } from '../../src/middleware/error-middleware';
import { createLegalPartner, listLegalPartners, updateLegalPartner } from '../../src/services/legal-partners-service';

const TENANT = 'tenant-a';
const P1 = '11111111-1111-4111-8111-111111111111';
const P2 = '22222222-2222-4222-8222-222222222222';

const row = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  kind: 'BAILIFF',
  name: `Étude ${id.slice(0, 2)}`,
  contactName: null,
  jurisdiction: null,
  phone: '0102030405',
  email: null,
  address: null,
  notes: 'note interne',
  isActive: true,
  ...extra
});

beforeEach(() => jest.clearAllMocks());

describe('listLegalPartners', () => {
  it('filtre sur les intervenants actifs de l’agence par défaut', async () => {
    mockPrisma.legalPartner.count.mockResolvedValue(0);
    mockPrisma.legalPartner.findMany.mockResolvedValue([]);
    await listLegalPartners(TENANT, {}, { page: 1, limit: 20 });
    expect(mockPrisma.legalPartner.findMany.mock.calls[0][0].where).toEqual({ tenantId: TENANT, isActive: true });
  });

  it('active=all ne filtre pas l’état, active=false cible les désactivés, kind et search s’appliquent', async () => {
    mockPrisma.legalPartner.count.mockResolvedValue(0);
    mockPrisma.legalPartner.findMany.mockResolvedValue([]);
    await listLegalPartners(TENANT, { active: 'all', kind: 'LAWYER', search: ' Abidjan ' }, { page: 2, limit: 10 });
    const args = mockPrisma.legalPartner.findMany.mock.calls[0][0];
    expect(args.where.isActive).toBeUndefined();
    expect(args.where.kind).toBe('LAWYER');
    expect(args.where.OR).toHaveLength(3);
    expect(args.where.OR[0]).toEqual({ name: { contains: 'Abidjan', mode: 'insensitive' } });
    expect(args.skip).toBe(10);
    expect(args.take).toBe(10);

    mockPrisma.legalPartner.findMany.mockClear();
    await listLegalPartners(TENANT, { active: 'false' }, { page: 1, limit: 10 });
    expect(mockPrisma.legalPartner.findMany.mock.calls[0][0].where.isActive).toBe(false);
  });

  it('compte les dossiers OPEN en une seule requête groupée et pagine', async () => {
    mockPrisma.legalPartner.count.mockResolvedValue(45);
    mockPrisma.legalPartner.findMany.mockResolvedValue([row(P1), row(P2, { kind: 'LAWYER' })]);
    mockPrisma.legalCase.findMany.mockResolvedValue([
      { id: 'c1', bailiffPartnerId: P1, lawyerPartnerId: P2 },
      { id: 'c2', bailiffPartnerId: P1, lawyerPartnerId: null },
      { id: 'c3', bailiffPartnerId: 'autre', lawyerPartnerId: P2 }
    ]);
    const result = await listLegalPartners(TENANT, {}, { page: 1, limit: 20 });
    expect(mockPrisma.legalCase.findMany).toHaveBeenCalledTimes(1);
    const where = mockPrisma.legalCase.findMany.mock.calls[0][0].where;
    expect(where.tenantId).toBe(TENANT);
    expect(where.status).toBe('OPEN');
    expect(result.items.map(i => i.openCasesCount)).toEqual([2, 2]);
    expect(result.pagination).toEqual({ page: 1, limit: 20, total: 45, totalPages: 3 });
  });

  it('ne compte rien quand la page est vide', async () => {
    mockPrisma.legalPartner.count.mockResolvedValue(0);
    mockPrisma.legalPartner.findMany.mockResolvedValue([]);
    await listLegalPartners(TENANT, {}, { page: 1, limit: 20 });
    expect(mockPrisma.legalCase.findMany).not.toHaveBeenCalled();
  });
});

describe('createLegalPartner', () => {
  it('rattache l’intervenant à l’agence, actif par défaut, textes vides en null', async () => {
    mockPrisma.legalPartner.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) =>
      row(P1, data)
    );
    const view = await createLegalPartner(TENANT, { kind: 'BAILIFF', name: ' Étude Koné ', phone: '  ' });
    const data = mockPrisma.legalPartner.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ tenantId: TENANT, name: 'Étude Koné', phone: null, isActive: true });
    expect(view.openCasesCount).toBe(0);
    // Audit dans la transaction : identifiant, type, état ; ni nom, ni téléphone, ni notes.
    expect(mockPrisma.auditLog.create).toHaveBeenCalledTimes(1);
    const audit = mockPrisma.auditLog.create.mock.calls[0][0].data;
    expect(audit).toMatchObject({
      actionKey: 'LEGAL_PARTNER_CREATED',
      tenantId: TENANT,
      entityType: 'LEGAL_PARTNER',
      entityId: P1
    });
    expect(audit.payload).toEqual({ partnerId: P1, kind: 'BAILIFF', isActive: true });
    expect(JSON.stringify(audit)).not.toMatch(/Koné|0102030405|note interne/);
  });
});

describe('updateLegalPartner', () => {
  it('désactive sans toucher aux autres champs', async () => {
    mockPrisma.legalPartner.findFirst.mockResolvedValue({ id: P1, isActive: true });
    mockPrisma.legalPartner.update.mockResolvedValue(row(P1, { isActive: false }));
    mockPrisma.legalCase.findMany.mockResolvedValue([{ id: 'c1', bailiffPartnerId: P1, lawyerPartnerId: null }]);
    const view = await updateLegalPartner(TENANT, P1, { isActive: false } as never);
    const args = mockPrisma.legalPartner.update.mock.calls[0][0];
    expect(args.data).toEqual({ isActive: false });
    expect(args.where).toEqual({ id: P1, tenantId: TENANT });
    expect(view.isActive).toBe(false);
    expect(view.openCasesCount).toBe(1);
    // Passage en inactif : la clé DEACTIVATED seule.
    expect(mockPrisma.auditLog.create).toHaveBeenCalledTimes(1);
    const audit = mockPrisma.auditLog.create.mock.calls[0][0].data;
    expect(audit).toMatchObject({ actionKey: 'LEGAL_PARTNER_DEACTIVATED', tenantId: TENANT, entityId: P1 });
    expect(audit.payload).toEqual({ partnerId: P1, kind: 'BAILIFF', isActive: false });
    expect(JSON.stringify(audit)).not.toMatch(/0102030405|note interne|Étude/);
  });

  it('modification sans désactivation : LEGAL_PARTNER_UPDATED avec les noms des champs seulement', async () => {
    mockPrisma.legalPartner.findFirst.mockResolvedValue({ id: P1, isActive: true });
    mockPrisma.legalPartner.update.mockResolvedValue(row(P1, { name: 'Nouveau nom' }));
    mockPrisma.legalCase.findMany.mockResolvedValue([]);
    await updateLegalPartner(TENANT, P1, { name: 'Nouveau nom', phone: '0700000000' } as never);
    expect(mockPrisma.auditLog.create).toHaveBeenCalledTimes(1);
    const audit = mockPrisma.auditLog.create.mock.calls[0][0].data;
    expect(audit.actionKey).toBe('LEGAL_PARTNER_UPDATED');
    expect(audit.payload).toEqual({ partnerId: P1, kind: 'BAILIFF', isActive: true, fields: ['name', 'phone'] });
    expect(JSON.stringify(audit)).not.toMatch(/Nouveau nom|0700000000/);
  });

  it('un intervenant déjà inactif qui reste inactif : UPDATED, pas DEACTIVATED', async () => {
    mockPrisma.legalPartner.findFirst.mockResolvedValue({ id: P1, isActive: false });
    mockPrisma.legalPartner.update.mockResolvedValue(row(P1, { isActive: false }));
    mockPrisma.legalCase.findMany.mockResolvedValue([]);
    await updateLegalPartner(TENANT, P1, { isActive: false } as never);
    expect(mockPrisma.auditLog.create.mock.calls[0][0].data.actionKey).toBe('LEGAL_PARTNER_UPDATED');
  });

  it('un intervenant d’une autre agence ou inexistant = NotFoundError, sans écriture', async () => {
    mockPrisma.legalPartner.findFirst.mockResolvedValue(null);
    await expect(updateLegalPartner(TENANT, P1, { name: 'X' } as never)).rejects.toBeInstanceOf(NotFoundError);
    expect(mockPrisma.legalPartner.findFirst.mock.calls[0][0].where).toEqual({ id: P1, tenantId: TENANT });
    expect(mockPrisma.legalPartner.update).not.toHaveBeenCalled();
  });
});
