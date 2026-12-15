const mockGetFinalSettlement = jest.fn();
const mockPrisma = {
  rentalLease: { findFirst: jest.fn(), findMany: jest.fn() }
};

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/services/permission-service', () => ({ hasPermission: jest.fn() }));
jest.mock('../../src/lib/lease-lifecycle/service', () => ({
  getFinalSettlement: (...args: unknown[]) => mockGetFinalSettlement(...args)
}));

import {
  cancelExitBodySchema,
  completeExitBodySchema,
  depositRefundBodySchema,
  keysHandoverBodySchema,
  listExitsQuerySchema,
  lockFinalStatementBodySchema,
  MANDATORY_EXIT_STEPS,
  openExitBodySchema,
  parseStepCodeParam,
  parseUuidParam,
  STEPS_WITH_OWN_ROUTE,
  updateExitBodySchema,
  updateExitStepBodySchema
} from '../../src/lib/lease-endings/exit/exit-schemas';
import {
  currentStepCode,
  depositRefundDaysLeft,
  loadLeaseExitDto,
  loadLeaseRefs,
  toLeaseExitListRow,
  type LeaseExitListContext
} from '../../src/lib/lease-endings/exit/exit-dto';
import { NotFoundError } from '../../src/middleware/error-middleware';

const TENANT = 'tenant-a';
const UUID = '11111111-1111-4111-8111-111111111111';
const UUID2 = '22222222-2222-4222-8222-222222222222';

describe('schémas du dossier de sortie', () => {
  it('openExit : motif obligatoire, champ inconnu refusé', () => {
    expect(openExitBodySchema.safeParse({ reason: 'TERMINATION' }).success).toBe(true);
    expect(
      openExitBodySchema.safeParse({ reason: 'TERMINATION', plannedDepartureDate: '2026-12-31', noticeId: UUID })
        .success
    ).toBe(true);
    expect(openExitBodySchema.safeParse({}).success).toBe(false);
    expect(openExitBodySchema.safeParse({ reason: 'AUTRE' }).success).toBe(false);
    expect(openExitBodySchema.safeParse({ reason: 'TERMINATION', extra: 1 }).success).toBe(false);
    expect(openExitBodySchema.safeParse({ reason: 'TERMINATION', plannedDepartureDate: '2026-02-30' }).success).toBe(
      false
    );
    expect(openExitBodySchema.safeParse({ reason: 'TERMINATION', noticeId: 'abc' }).success).toBe(false);
    expect(openExitBodySchema.safeParse({ reason: 'TERMINATION', plannedDepartureDate: null }).success).toBe(true);
  });

  it('listExits : statuts en liste, étape, depositOverdue, recherche, pagination brute', () => {
    const parsed = listExitsQuerySchema.parse({
      status: 'OPEN, COMPLETED',
      step: 'KEYS_HANDOVER',
      depositOverdue: 'true',
      search: 'dupont',
      page: '2',
      limit: '10'
    });
    expect(parsed.status).toEqual(['OPEN', 'COMPLETED']);
    expect(parsed.page).toBe('2');
    expect(parsed.limit).toBe('10');
    expect(listExitsQuerySchema.safeParse({ status: 'OPEN,NOPE' }).success).toBe(false);
    expect(listExitsQuerySchema.safeParse({ status: '' }).success).toBe(false);
    expect(listExitsQuerySchema.safeParse({ step: 'NOPE' }).success).toBe(false);
    expect(listExitsQuerySchema.safeParse({ depositOverdue: 'false' }).success).toBe(false);
    expect(listExitsQuerySchema.safeParse({ search: 'x'.repeat(201) }).success).toBe(false);
    expect(listExitsQuerySchema.safeParse({ inconnu: '1' }).success).toBe(false);
    expect(listExitsQuerySchema.parse({})).toEqual({});
  });

  it('updateExit : au moins une clé', () => {
    expect(updateExitBodySchema.safeParse({}).success).toBe(false);
    expect(updateExitBodySchema.safeParse({ availableFrom: null }).success).toBe(true);
    expect(updateExitBodySchema.safeParse({ plannedDepartureDate: '2027-01-15' }).success).toBe(true);
    expect(updateExitBodySchema.safeParse({ availableFrom: '15/01/2027' }).success).toBe(false);
    expect(updateExitBodySchema.safeParse({ availableFrom: '2027-01-15', x: 1 }).success).toBe(false);
  });

  it('updateExitStep : statut valide, note ≤ 5000, data objet', () => {
    expect(updateExitStepBodySchema.safeParse({ status: 'DONE' }).success).toBe(true);
    expect(updateExitStepBodySchema.safeParse({ status: 'DONE', note: null, data: { a: 1 } }).success).toBe(true);
    expect(updateExitStepBodySchema.safeParse({ status: 'FINI' }).success).toBe(false);
    expect(updateExitStepBodySchema.safeParse({ status: 'DONE', note: 'x'.repeat(5001) }).success).toBe(false);
    expect(updateExitStepBodySchema.safeParse({ status: 'DONE', note: 'x'.repeat(5000) }).success).toBe(true);
    expect(updateExitStepBodySchema.safeParse({ status: 'DONE', data: [] }).success).toBe(false);
    expect(updateExitStepBodySchema.safeParse({}).success).toBe(false);
  });

  it('keysHandover : instant ISO, 0..100 clés, compteurs ≤ 100', () => {
    const base = { keysReturnedAt: '2026-12-14T09:00:00.000Z', keysCount: 3 };
    expect(keysHandoverBodySchema.safeParse(base).success).toBe(true);
    expect(keysHandoverBodySchema.safeParse({ ...base, keysReturnedAt: '2026-12-14T10:00:00+01:00' }).success).toBe(
      true
    );
    expect(keysHandoverBodySchema.safeParse({ ...base, keysReturnedAt: '2026-12-14' }).success).toBe(false);
    expect(keysHandoverBodySchema.safeParse({ ...base, keysCount: 0 }).success).toBe(true);
    expect(keysHandoverBodySchema.safeParse({ ...base, keysCount: 100 }).success).toBe(true);
    expect(keysHandoverBodySchema.safeParse({ ...base, keysCount: 101 }).success).toBe(false);
    expect(keysHandoverBodySchema.safeParse({ ...base, keysCount: -1 }).success).toBe(false);
    expect(keysHandoverBodySchema.safeParse({ ...base, keysCount: 1.5 }).success).toBe(false);
    expect(
      keysHandoverBodySchema.safeParse({ ...base, meters: { electricity: '123', water: '45', gas: '6' } }).success
    ).toBe(true);
    expect(keysHandoverBodySchema.safeParse({ ...base, meters: { electricity: 'x'.repeat(101) } }).success).toBe(false);
    expect(keysHandoverBodySchema.safeParse({ ...base, meters: { solar: '1' } }).success).toBe(false);
    expect(keysHandoverBodySchema.safeParse({ ...base, tenantNewAddress: 'x'.repeat(1001) }).success).toBe(false);
    expect(keysHandoverBodySchema.safeParse({ ...base, tenantNewAddress: null }).success).toBe(true);
  });

  it('lockFinalStatement : retenues ≤ 50, motif 1..200 après trim, montant > 0', () => {
    expect(lockFinalStatementBodySchema.safeParse({}).success).toBe(true);
    const ok = lockFinalStatementBodySchema.parse({ deductions: [{ label: '  Serrure  ', amount: '15000.50' }] });
    expect(ok.deductions?.[0].label).toBe('Serrure');
    expect(lockFinalStatementBodySchema.safeParse({ deductions: [{ label: '   ', amount: '10.00' }] }).success).toBe(
      false
    );
    expect(
      lockFinalStatementBodySchema.safeParse({ deductions: [{ label: 'x'.repeat(201), amount: '10.00' }] }).success
    ).toBe(false);
    expect(lockFinalStatementBodySchema.safeParse({ deductions: [{ label: 'a', amount: '0.00' }] }).success).toBe(
      false
    );
    expect(lockFinalStatementBodySchema.safeParse({ deductions: [{ label: 'a', amount: '-5.00' }] }).success).toBe(
      false
    );
    expect(lockFinalStatementBodySchema.safeParse({ deductions: [{ label: 'a', amount: 10 }] }).success).toBe(false);
    expect(lockFinalStatementBodySchema.safeParse({ deductions: [{ label: 'a', amount: '1.005' }] }).success).toBe(
      false
    );
    const fifty = Array.from({ length: 50 }, () => ({ label: 'a', amount: '1.00' }));
    expect(lockFinalStatementBodySchema.safeParse({ deductions: fifty }).success).toBe(true);
    expect(lockFinalStatementBodySchema.safeParse({ deductions: [...fifty, fifty[0]] }).success).toBe(false);
    expect(
      lockFinalStatementBodySchema.safeParse({ deductions: [{ label: 'a', amount: '1.00', source: 'INSPECTION' }] })
        .success
    ).toBe(false);
  });

  it('depositRefund : montants ≥ 0, jour, mode, référence ≤ 200', () => {
    const base = {
      refundAmount: '100000.00',
      forfeitAmount: '0.00',
      paidAt: '2026-12-20',
      method: 'BANK_TRANSFER'
    };
    expect(depositRefundBodySchema.safeParse(base).success).toBe(true);
    for (const method of ['CASH', 'BANK_TRANSFER', 'MOBILE_MONEY', 'CHECK', 'OTHER']) {
      expect(depositRefundBodySchema.safeParse({ ...base, method }).success).toBe(true);
    }
    expect(depositRefundBodySchema.safeParse({ ...base, method: 'BITCOIN' }).success).toBe(false);
    expect(depositRefundBodySchema.safeParse({ ...base, refundAmount: '-1.00' }).success).toBe(false);
    expect(depositRefundBodySchema.safeParse({ ...base, forfeitAmount: 5 }).success).toBe(false);
    expect(depositRefundBodySchema.safeParse({ ...base, paidAt: '2026-13-01' }).success).toBe(false);
    expect(depositRefundBodySchema.safeParse({ ...base, reference: 'x'.repeat(200) }).success).toBe(true);
    expect(depositRefundBodySchema.safeParse({ ...base, reference: 'x'.repeat(201) }).success).toBe(false);
    expect(depositRefundBodySchema.safeParse({ ...base, reference: null }).success).toBe(true);
    const { paidAt: _paidAt, ...withoutDate } = base;
    expect(depositRefundBodySchema.safeParse(withoutDate).success).toBe(false);
  });

  it('complete et cancel', () => {
    expect(completeExitBodySchema.safeParse({}).success).toBe(true);
    expect(completeExitBodySchema.safeParse({ note: null }).success).toBe(true);
    expect(completeExitBodySchema.safeParse({ note: 'x'.repeat(5001) }).success).toBe(false);
    expect(completeExitBodySchema.safeParse({ autre: 1 }).success).toBe(false);
    expect(cancelExitBodySchema.parse({ reason: '  Locataire resté  ' }).reason).toBe('Locataire resté');
    expect(cancelExitBodySchema.safeParse({ reason: '   ' }).success).toBe(false);
    expect(cancelExitBodySchema.safeParse({}).success).toBe(false);
    expect(cancelExitBodySchema.safeParse({ reason: 'x'.repeat(1001) }).success).toBe(false);
    expect(cancelExitBodySchema.safeParse({ reason: 'x'.repeat(1000) }).success).toBe(true);
  });

  it('parseUuidParam et parseStepCodeParam : 404', () => {
    expect(parseUuidParam(UUID)).toBe(UUID);
    expect(() => parseUuidParam('pas-un-guid')).toThrow(NotFoundError);
    expect(() => parseUuidParam(undefined)).toThrow(NotFoundError);
    expect(() => parseUuidParam(['a'])).toThrow(NotFoundError);
    expect(parseStepCodeParam('KEYS_HANDOVER')).toBe('KEYS_HANDOVER');
    expect(() => parseStepCodeParam('keys_handover')).toThrow(NotFoundError);
    expect(() => parseStepCodeParam('INCONNUE')).toThrow(NotFoundError);
  });

  it('listes d’étapes', () => {
    expect([...STEPS_WITH_OWN_ROUTE].sort()).toEqual(
      ['CLOSING', 'DEPOSIT_REFUND', 'FINAL_STATEMENT', 'KEYS_HANDOVER'].sort()
    );
    expect([...MANDATORY_EXIT_STEPS].sort()).toEqual(
      ['DEPOSIT_REFUND', 'END_CERTIFICATE', 'EXIT_INSPECTION', 'FINAL_STATEMENT', 'KEYS_HANDOVER'].sort()
    );
  });
});

describe('depositRefundDaysLeft', () => {
  it('compte des jours UTC entiers, négatif si dépassé', () => {
    const today = new Date('2026-12-14T23:30:00.000Z');
    expect(depositRefundDaysLeft(new Date('2026-12-14T00:00:00.000Z'), today)).toBe(0);
    expect(depositRefundDaysLeft(new Date('2027-01-14T00:00:00.000Z'), today)).toBe(31);
    expect(depositRefundDaysLeft(new Date('2026-12-10T00:00:00.000Z'), today)).toBe(-4);
    expect(depositRefundDaysLeft(null, today)).toBeNull();
  });

  it('ignore l’heure : minuit UTC contre fin de journée UTC', () => {
    expect(depositRefundDaysLeft(new Date('2026-12-15T00:00:00.000Z'), new Date('2026-12-14T00:00:01.000Z'))).toBe(1);
    expect(depositRefundDaysLeft(new Date('2026-12-15T00:00:00.000Z'), new Date('2026-12-14T23:59:59.999Z'))).toBe(1);
  });
});

describe('currentStepCode', () => {
  const steps = [
    { code: 'ANNOUNCEMENT', position: 1, status: 'DONE' },
    { code: 'PRE_VISIT', position: 2, status: 'NOT_APPLICABLE' },
    { code: 'RELETTING', position: 3, status: 'TODO' },
    { code: 'EXIT_INSPECTION', position: 4, status: 'IN_PROGRESS' }
  ] as const;

  it('première étape ni DONE ni NOT_APPLICABLE, quel que soit l’ordre du tableau', () => {
    expect(currentStepCode([...steps].reverse())).toBe('RELETTING');
  });

  it('null quand tout est fait', () => {
    expect(currentStepCode(steps.map(step => ({ ...step, status: 'DONE' as const })))).toBeNull();
    expect(currentStepCode([])).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// DTO
// ---------------------------------------------------------------------------

const NOW = new Date('2026-12-14T10:00:00.000Z');

const storedStatement = {
  depositHeld: '300000.00',
  arrears: '0.00',
  deductions: [{ label: 'Peinture', amount: '20000.00', source: 'INSPECTION' }],
  deductionsTotal: '20000.00',
  balance: '280000.00',
  currency: 'FCFA',
  computedAt: '2026-12-10T08:00:00.000Z'
};

function makeExit(overrides: Record<string, unknown> = {}) {
  const step = (code: string, position: number, extra: Record<string, unknown> = {}) => ({
    id: `step-${position}`,
    tenantId: TENANT,
    exitId: UUID,
    code,
    position,
    status: 'TODO',
    doneAt: null,
    doneByUserId: null,
    note: null,
    data: null,
    ...extra
  });
  return {
    id: UUID,
    tenantId: TENANT,
    leaseId: UUID2,
    reason: 'TERMINATION',
    status: 'OPEN',
    legalCaseId: null,
    plannedDepartureDate: new Date('2026-12-31T00:00:00.000Z'),
    keysReturnedAt: new Date('2026-12-14T09:00:00.000Z'),
    keysCount: 2,
    meters: { electricity: '123', water: 4, bogus: 'x' },
    tenantNewAddress: 'Cocody',
    keysReceivedByUserId: 'user-1',
    depositRefundDeadline: new Date('2027-01-14T00:00:00.000Z'),
    finalStatement: storedStatement,
    finalBalance: '280000.00',
    finalStatementLockedAt: new Date('2026-12-10T08:00:00.000Z'),
    finalStatementLockedBy: 'user-1',
    openedAt: new Date('2026-12-01T08:00:00.000Z'),
    openedByUserId: 'user-1',
    completedAt: null,
    completedByUserId: null,
    canceledAt: null,
    cancelReason: null,
    steps: [
      step('ANNOUNCEMENT', 1, {
        status: 'DONE',
        doneAt: new Date('2026-12-01T08:00:00.000Z'),
        doneByUserId: 'user-2',
        data: { repairs: [] }
      }),
      step('PRE_VISIT', 2, { data: ['pas', 'un', 'objet'] })
    ],
    ...overrides
  };
}

const leaseRow = {
  id: UUID2,
  lease_number: 'BAIL-001',
  status: 'ACTIVE',
  currency: 'FCFA',
  relisting_available_from: new Date('2027-02-01T00:00:00.000Z'),
  primary_renter_client_id: 'client-abcdef123456',
  property: { id: 'prop-1', title: 'Villa', internalReference: 'REF-1', address: 'Rue 1' },
  primaryRenter: { user: { fullName: 'Awa Koné', email: 'awa@example.com' } }
};

const documentRow = (id: string, stepId: string) => ({
  id,
  origin: 'GENERATED',
  generated_doc_type: 'LEASE_END_CERTIFICATE',
  category: null,
  title: 'Attestation',
  document_number: 'ATT-1',
  document_date: new Date('2026-12-12T00:00:00.000Z'),
  issued_at: new Date('2026-12-12T09:00:00.000Z'),
  mime_type: 'application/pdf',
  size_bytes: 1234,
  original_filename: null,
  file_hash: 'abc',
  visible_to_tenant: true,
  visible_to_owner: false,
  created_at: new Date('2026-12-12T09:00:00.000Z'),
  exit_step_id: stepId,
  createdBy: { id: 'user-1', fullName: 'Marie' }
});

function makeClient(exit: unknown, extra: { documents?: unknown[] } = {}) {
  return {
    leaseExit: { findFirst: jest.fn().mockResolvedValue(exit) },
    rentalLease: {
      findMany: jest.fn().mockResolvedValue([leaseRow]),
      findFirst: jest.fn().mockResolvedValue({ currency: 'FCFA' })
    },
    leaseInspection: {
      findMany: jest.fn().mockResolvedValue([
        { id: 'insp-old', leaseId: UUID2 },
        { id: 'insp-1', leaseId: UUID2 }
      ])
    },
    leaseNotice: { findMany: jest.fn().mockResolvedValue([{ id: 'notice-1', exitId: UUID }]) },
    user: {
      findMany: jest.fn().mockResolvedValue([
        { id: 'user-1', fullName: 'Marie' },
        { id: 'user-2', fullName: null }
      ])
    },
    rentalDocument: { findMany: jest.fn().mockResolvedValue(extra.documents ?? []) }
  };
}

describe('loadLeaseExitDto', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetFinalSettlement.mockResolvedValue({
      depositHeld: 300000,
      arrears: 10000,
      deductions: [{ label: 'Peinture', amount: 20000 }],
      deductionsTotal: 20000,
      balanceToRefund: 270000,
      exitInspectionStatus: 'FINALIZED'
    });
    mockPrisma.rentalLease.findFirst.mockResolvedValue({ currency: 'FCFA' });
  });

  it('assemble le dossier complet', async () => {
    const client = makeClient(makeExit(), { documents: [documentRow('doc-1', 'step-1')] });
    const dto = await loadLeaseExitDto(client as never, TENANT, UUID, { now: NOW });

    expect(client.leaseExit.findFirst).toHaveBeenCalledWith({
      where: { id: UUID, tenantId: TENANT },
      include: { steps: { orderBy: { position: 'asc' } } }
    });
    expect(dto.id).toBe(UUID);
    expect(dto.noticeId).toBe('notice-1');
    expect(dto.lease).toEqual({
      id: UUID2,
      leaseNumber: 'BAIL-001',
      status: 'ACTIVE',
      property: { id: 'prop-1', title: 'Villa', internalReference: 'REF-1', address: 'Rue 1' },
      renter: { clientId: 'client-abcdef123456', name: 'Awa Koné' }
    });
    expect(dto.availableFrom).toBe('2027-02-01');
    expect(dto.plannedDepartureDate).toBe('2026-12-31');
    expect(dto.depositRefundDeadline).toBe('2027-01-14');
    expect(dto.depositRefundDaysLeft).toBe(31);
    expect(dto.keysReturnedAt).toBe('2026-12-14T09:00:00.000Z');
    expect(dto.meters).toEqual({ electricity: '123' });
    expect(dto.exitInspectionId).toBe('insp-1');
    expect(dto.finalStatement).toEqual(storedStatement);
    expect(dto.finalStatementLockedAt).toBe('2026-12-10T08:00:00.000Z');
    expect(dto.provisionalStatement).toEqual({
      depositHeld: '300000.00',
      arrears: '10000.00',
      deductions: [{ label: 'Peinture', amount: '20000.00', source: 'INSPECTION' }],
      deductionsTotal: '20000.00',
      balance: '270000.00',
      currency: 'FCFA',
      computedAt: '2026-12-14T10:00:00.000Z'
    });
    expect(dto.openedBy).toEqual({ id: 'user-1', fullName: 'Marie' });
    expect(dto.openedAt).toBe('2026-12-01T08:00:00.000Z');
    expect(dto.steps).toHaveLength(2);
    expect(dto.steps[0]).toMatchObject({
      id: 'step-1',
      code: 'ANNOUNCEMENT',
      status: 'DONE',
      doneAt: '2026-12-01T08:00:00.000Z',
      doneBy: { id: 'user-2', fullName: null },
      data: { repairs: [] }
    });
    expect(dto.steps[1].data).toBeNull();
    expect(dto.steps[0].documents).toHaveLength(1);
    expect(dto.steps[0].documents[0]).toMatchObject({
      id: 'doc-1',
      generatedDocType: 'LEASE_END_CERTIFICATE',
      documentDate: '2026-12-12',
      downloadPath: `/tenants/${TENANT}/rental/leases/${UUID2}/attachments/doc-1/download`
    });
    expect(dto.steps[1].documents).toEqual([]);
  });

  it("filtre chaque lecture par agence et lit l'utilisateur par select explicite", async () => {
    const client = makeClient(makeExit());
    await loadLeaseExitDto(client as never, TENANT, UUID, { now: NOW });

    expect(client.rentalLease.findMany.mock.calls[0][0].where).toEqual({ tenant_id: TENANT, id: { in: [UUID2] } });
    expect(client.leaseInspection.findMany.mock.calls[0][0].where).toMatchObject({ tenantId: TENANT, type: 'EXIT' });
    expect(client.leaseNotice.findMany.mock.calls[0][0].where).toMatchObject({ tenantId: TENANT });
    const userCall = client.user.findMany.mock.calls[0][0];
    expect(userCall.select).toEqual({ id: true, fullName: true });
    expect(userCall.include).toBeUndefined();
    expect(userCall.where.id.in.sort()).toEqual(['user-1', 'user-2']);
    const where = client.rentalDocument.findMany.mock.calls[0][0].where;
    expect(where.tenant_id).toBe(TENANT);
    expect(where.exit_step_id).toEqual({ in: ['step-1', 'step-2'] });
    expect(mockPrisma.rentalLease.findFirst).toHaveBeenCalledWith({
      where: { id: UUID2, tenant_id: TENANT },
      select: { currency: true }
    });
  });

  it("sortie d'une autre agence ou inexistante : NotFoundError « Sortie introuvable. »", async () => {
    const client = makeClient(null);
    const error = await loadLeaseExitDto(client as never, 'tenant-b', UUID).catch(e => e);
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error.message).toBe('Sortie introuvable.');
    expect(client.leaseExit.findFirst.mock.calls[0][0].where).toEqual({ id: UUID, tenantId: 'tenant-b' });
  });

  it('includeDocuments:false et includeProvisional:false : aucune requête de pièces ni de décompte', async () => {
    const client = makeClient(makeExit());
    const dto = await loadLeaseExitDto(client as never, TENANT, UUID, {
      includeDocuments: false,
      includeProvisional: false,
      now: NOW
    });
    expect(client.rentalDocument.findMany).not.toHaveBeenCalled();
    expect(mockGetFinalSettlement).not.toHaveBeenCalled();
    expect(dto.steps.every(step => step.documents.length === 0)).toBe(true);
    expect(dto.provisionalStatement).toEqual(storedStatement);
  });

  it('sans décompte arrêté ni calcul : décompte provisoire à zéro dans la devise du bail', async () => {
    const client = makeClient(makeExit({ finalStatement: null, finalStatementLockedAt: null }));
    const dto = await loadLeaseExitDto(client as never, TENANT, UUID, { includeProvisional: false, now: NOW });
    expect(dto.finalStatement).toBeNull();
    expect(dto.provisionalStatement).toMatchObject({ depositHeld: '0.00', balance: '0.00', currency: 'FCFA' });
  });

  it('JSON figé malformé : finalStatement null ; échéance, congé et état des lieux absents : null', async () => {
    const client = makeClient(makeExit({ finalStatement: { balance: 12 }, depositRefundDeadline: null, meters: null }));
    client.leaseInspection.findMany.mockResolvedValue([]);
    client.leaseNotice.findMany.mockResolvedValue([]);
    const dto = await loadLeaseExitDto(client as never, TENANT, UUID, { now: NOW });
    expect(dto.finalStatement).toBeNull();
    expect(dto.depositRefundDeadline).toBeNull();
    expect(dto.depositRefundDaysLeft).toBeNull();
    expect(dto.meters).toBeNull();
    expect(dto.exitInspectionId).toBeNull();
    expect(dto.noticeId).toBeNull();
  });

  it('nom du locataire : repli sur l’e-mail puis l’identifiant abrégé', async () => {
    const client = makeClient(makeExit());
    client.rentalLease.findMany.mockResolvedValue([
      { ...leaseRow, primaryRenter: { user: { fullName: null, email: 'awa@example.com' } } }
    ]);
    expect((await loadLeaseExitDto(client as never, TENANT, UUID, { now: NOW })).lease.renter.name).toBe(
      'awa@example.com'
    );
    client.rentalLease.findMany.mockResolvedValue([{ ...leaseRow, primaryRenter: null }]);
    expect((await loadLeaseExitDto(client as never, TENANT, UUID, { now: NOW })).lease.renter.name).toBe(
      'Locataire client-a'
    );
  });
});

describe('loadLeaseRefs et toLeaseExitListRow', () => {
  it('loadLeaseRefs renvoie une Map par identifiant de bail', async () => {
    const client = makeClient(null);
    const refs = await loadLeaseRefs(TENANT, [UUID2, UUID2], client as never);
    expect(refs.get(UUID2)?.leaseNumber).toBe('BAIL-001');
    expect(client.rentalLease.findMany.mock.calls[0][0].where).toEqual({ tenant_id: TENANT, id: { in: [UUID2] } });
    expect((await loadLeaseRefs(TENANT, [], client as never)).size).toBe(0);
  });

  it('ligne de liste : sans documents ni décompte provisoire', () => {
    const context: LeaseExitListContext = {
      lease: {
        id: UUID2,
        leaseNumber: 'BAIL-001',
        status: 'ACTIVE',
        property: { id: 'p', title: 'Villa', internalReference: null, address: null },
        renter: { clientId: 'c', name: 'Awa' }
      },
      availableFrom: null,
      exitInspectionId: null,
      noticeId: null
    };
    const row = toLeaseExitListRow(
      makeExit() as never,
      context,
      new Map([['user-1', { id: 'user-1', fullName: 'Marie' }]]),
      NOW
    );
    expect(row).not.toHaveProperty('provisionalStatement');
    expect(row.steps[0]).not.toHaveProperty('documents');
    expect(row.steps).toHaveLength(2);
    expect(row.openedBy).toEqual({ id: 'user-1', fullName: 'Marie' });
    expect(row.steps[0].doneBy).toBeNull();
    expect(row.depositRefundDaysLeft).toBe(31);
    expect(row.finalStatement).toEqual(storedStatement);
    expect(row.availableFrom).toBeNull();
  });
});
