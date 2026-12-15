/**
 * Service des dossiers de contentieux (spec 053, lot 3) : dépendances simulées, aucune base.
 * Les tables sont des tableaux en mémoire (filtre par égalité, `in` et `not: null`).
 */
import { Prisma } from '@prisma/client';

type Row = Record<string, any>;

function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (value === undefined) return true;
    if (value && typeof value === 'object' && !(value instanceof Date)) {
      if ('in' in value) return (value as { in: unknown[] }).in.includes(row[key]);
      if ('not' in value) return (value as { not: unknown }).not === null ? row[key] != null : row[key] !== value.not;
      return true;
    }
    return row[key] === value;
  });
}

let counter = 0;
function table(rows: Row[], defaults: () => Row = () => ({})) {
  return {
    rows,
    findFirst: jest.fn(async ({ where }: { where?: Row }) => rows.find(r => matches(r, where)) ?? null),
    findMany: jest.fn(async ({ where }: { where?: Row } = {}) => rows.filter(r => matches(r, where))),
    count: jest.fn(async ({ where }: { where?: Row } = {}) => rows.filter(r => matches(r, where)).length),
    create: jest.fn(async ({ data }: { data: Row }) => {
      counter += 1;
      const { steps, ...rest } = data;
      const row: Row = { id: `id-${counter}`, createdAt: new Date(), ...defaults(), ...rest };
      rows.push(row);
      return row;
    }),
    update: jest.fn(async ({ where, data }: { where: Row; data: Row }) => {
      const row = rows.find(r => matches(r, where));
      if (!row) throw new Error('update: ligne absente');
      for (const [k, v] of Object.entries(data)) row[k] = v === Prisma.DbNull ? null : v;
      return row;
    }),
    delete: jest.fn(async ({ where }: { where: Row }) => {
      const index = rows.findIndex(r => matches(r, where));
      if (index >= 0) rows.splice(index, 1);
    })
  };
}

const mockLeaseState: { lease: Row | null } = { lease: null };
let db: ReturnType<typeof buildDb>;

function buildDb() {
  const cases: Row[] = [];
  const steps: Row[] = [];
  const hearings: Row[] = [];
  const costs: Row[] = [];
  const journal: Row[] = [];
  const audit: Row[] = [];
  const legalCase = table(cases, () => ({
    status: 'OPEN',
    phase: 'AMICABLE',
    currentStepCode: null,
    nextDeadline: null,
    outcome: null,
    openedAt: new Date('2026-12-14T09:00:00Z'),
    closedAt: null,
    closingNote: null,
    court: null,
    bailiff: null,
    lawyer: null
  }));
  const baseCreate = legalCase.create;
  legalCase.create = jest.fn(async (args: { data: Row }) => {
    const created = await baseCreate(args);
    created.lease = mockLeaseState.lease && {
      id: mockLeaseState.lease.id,
      lease_number: 'BAIL-1',
      status: 'ACTIVE',
      currency: 'FCFA',
      property: { id: 'p1', title: 'Villa', internalReference: 'REF', address: 'Abidjan' },
      primaryRenter: { id: 'c1', user: { fullName: 'Awa K.', email: 'a@x.ci' } }
    };
    const nested = (args.data.steps as { create: Row[] }).create;
    for (const s of nested)
      steps.push({
        id: `step-${s.code}`,
        status: 'TODO',
        dueDate: null,
        doneAt: null,
        doneByUserId: null,
        note: null,
        data: null,
        legalCaseId: created.id,
        ...s
      });
    return created;
  }) as never;
  return {
    cases,
    steps,
    hearings,
    costs,
    journal,
    audit,
    legalCase,
    legalCaseStep: table(steps),
    legalCaseHearing: table(hearings, () => ({ result: 'PENDING', resultNote: null, postponedFromId: null })),
    legalCaseCost: table(costs, () => ({ recoveredAmount: '0', recoverableFromTenant: true, currency: 'FCFA' })),
    legalCaseJournalEntry: table(journal, () => ({ occurredAt: new Date() })),
    auditLog: table(audit),
    legalPartner: table([]),
    rentalInstallment: table([]),
    rentalDocument: table([]),
    leaseExit: table([]),
    user: table([{ id: 'u1', fullName: 'Gestionnaire' }]),
    rentalLease: {
      findFirst: jest.fn(async () => mockLeaseState.lease)
    }
  };
}

const mockPrisma: Row = {
  $transaction: jest.fn(async (cb: (tx: unknown) => unknown) => cb(mockPrisma))
};

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/lib/lease-endings/exit-open', () => ({ openLeaseExitTx: jest.fn() }));
jest.mock('../../src/lib/lease-endings/settings', () => ({
  getLeaseEndingSettings: jest.fn(async () => ({ settings: { formalNoticeDays: 8 }, isDefault: true, updatedAt: null }))
}));
jest.mock('../../src/lib/lease-endings/attachments', () => ({ toDocumentRef: jest.fn((d: Row) => ({ id: d.id })) }));
jest.mock('../../src/lib/lease-endings/legal/claim', () => ({
  computeLegalClaim: jest.fn(async () => ({
    rent: '100000.00',
    charges: '20000.00',
    penalties: '30000.00',
    occupancyIndemnities: '0.00',
    costs: '0.00',
    total: '150000.00'
  }))
}));
jest.mock('../../src/lib/lease-endings/legal/case-reference', () => ({
  allocateCaseReference: jest.fn(async () => 'CTX-2026-0001')
}));
jest.mock('../../src/services/payment-plans-service', () => ({ loadPaymentPlansForCase: jest.fn(async () => []) }));

import { openLeaseExitTx } from '../../src/lib/lease-endings/exit-open';
import { allocateCaseReference } from '../../src/lib/lease-endings/legal/case-reference';
import { stepsOf, CURRENT_PROCEDURE_VERSION } from '../../src/lib/lease-endings/procedure-reference';
import * as service from '../../src/services/legal-cases-service';

const TENANT = 'tenant-a';
const LEASE = '11111111-1111-4111-8111-111111111111';
const actor = { userId: 'u1' };
const exitMock = openLeaseExitTx as jest.Mock;

function lease(overrides: Row = {}): Row {
  return {
    id: LEASE,
    tenant_id: TENANT,
    closed_at: null,
    owner_client_id: 'owner-1',
    lease_type: 'HABITATION',
    currency: 'FCFA',
    ...overrides
  };
}

/** Dossier OPEN habitation avec ses 13 étapes, posé directement dans les tables. */
function seedCase(overrides: Row = {}): string {
  const caseId = 'case-seed';
  db.cases.push({
    id: caseId,
    tenantId: TENANT,
    leaseId: LEASE,
    reference: 'CTX-2026-0001',
    reason: 'UNPAID_RENT',
    track: 'HABITATION',
    procedureVersion: CURRENT_PROCEDURE_VERSION,
    status: 'OPEN',
    phase: 'AMICABLE',
    currentStepCode: 'REMINDERS',
    nextDeadline: null,
    outcome: null,
    claimAtOpening: '150000',
    claimBreakdownAtOpening: {},
    ownerConsentStatus: 'PENDING',
    openedAt: new Date('2026-12-14T09:00:00Z'),
    closedAt: null,
    court: null,
    bailiff: null,
    lawyer: null,
    lease: {
      id: LEASE,
      lease_number: 'BAIL-1',
      status: 'ACTIVE',
      currency: 'FCFA',
      property: { id: 'p1', title: 'Villa', internalReference: null, address: null },
      primaryRenter: { id: 'c1', user: { fullName: 'Awa K.', email: 'a@x.ci' } }
    },
    ...overrides
  });
  for (const def of stepsOf(CURRENT_PROCEDURE_VERSION, 'HABITATION')) {
    db.steps.push({
      id: `step-${def.code}`,
      tenantId: TENANT,
      legalCaseId: caseId,
      code: def.code,
      phase: def.phase,
      position: def.position,
      status: 'TODO',
      dueDate: null,
      doneAt: null,
      doneByUserId: null,
      note: null,
      data: null
    });
  }
  return caseId;
}

beforeEach(() => {
  jest.clearAllMocks();
  counter = 0;
  db = buildDb();
  mockLeaseState.lease = lease();
  for (const [key, value] of Object.entries(db)) {
    if (value && typeof value === 'object' && !Array.isArray(value)) mockPrisma[key] = value;
  }
});

describe('openLegalCase', () => {
  it("crée les étapes du référentiel, arrête la créance et met l'accord du propriétaire en attente", async () => {
    const detail = await service.openLegalCase(TENANT, LEASE, { reason: 'UNPAID_RENT' }, actor);

    expect(allocateCaseReference).toHaveBeenCalledWith(mockPrisma, TENANT);
    expect(db.steps).toHaveLength(stepsOf(CURRENT_PROCEDURE_VERSION, 'HABITATION').length);
    expect(db.steps.every(s => s.status === 'TODO' && s.tenantId === TENANT)).toBe(true);
    expect(detail.reference).toBe('CTX-2026-0001');
    expect(detail.track).toBe('HABITATION');
    expect(detail.ownerConsentStatus).toBe('PENDING');
    expect(detail.claimAtOpening).toBe('150000.00');
    expect(detail.noViolenceNotice).toBe(true);
    expect(db.journal.map(j => j.kind)).toContain('CASE_OPENED');
    expect(db.cases[0].currentStepCode).toBe('REMINDERS');
  });

  it('sans propriétaire : accord non requis ; bail professionnel : trame professionnelle', async () => {
    mockLeaseState.lease = lease({ owner_client_id: null, lease_type: 'PROFESSIONAL' });
    const detail = await service.openLegalCase(TENANT, LEASE, { reason: 'UNPAID_RENT' }, actor);
    expect(detail.ownerConsentStatus).toBe('NOT_REQUIRED');
    expect(detail.track).toBe('PROFESSIONAL');
  });

  it('refuse un second dossier OPEN pour le même bail et le même motif : 409 LEGAL_CASE_OPEN', async () => {
    await service.openLegalCase(TENANT, LEASE, { reason: 'UNPAID_RENT' }, actor);
    const error = await service.openLegalCase(TENANT, LEASE, { reason: 'UNPAID_RENT' }, actor).catch(e => e);
    expect(error.statusCode).toBe(409);
    expect(error.code).toBe('LEGAL_CASE_OPEN');
  });

  it("bail d'une autre agence ou inexistant : 404", async () => {
    mockLeaseState.lease = null;
    const error = await service.openLegalCase('tenant-b', LEASE, { reason: 'UNPAID_RENT' }, actor).catch(e => e);
    expect(error.statusCode).toBe(404);
    expect(db.cases).toHaveLength(0);
  });

  it('bail clos : 409 LEASE_CLOSED', async () => {
    mockLeaseState.lease = lease({ closed_at: new Date() });
    const error = await service.openLegalCase(TENANT, LEASE, { reason: 'UNPAID_RENT' }, actor).catch(e => e);
    expect(error.statusCode).toBe(409);
    expect(error.code).toBe('LEASE_CLOSED');
  });
});

describe('updateLegalCaseStep', () => {
  it('H7 : la première étape judiciaire est refusée tant que l’accord est en attente, acceptée une fois donné', async () => {
    const caseId = seedCase();
    const refused = await service
      .updateLegalCaseStep(TENANT, caseId, 'SUMMONS_INTERIM_JUDGE', { status: 'IN_PROGRESS' }, actor)
      .catch(e => e);
    expect(refused.statusCode).toBe(409);
    expect(refused.code).toBe('LEGAL_CONSENT_REQUIRED');

    await service.recordOwnerConsent(TENANT, caseId, { status: 'GRANTED', at: '2026-12-15' }, actor);
    expect(db.cases[0].ownerConsentStatus).toBe('GRANTED');
    expect(db.cases[0].ownerConsentVia).toBe('AGENCY');

    const detail = await service.updateLegalCaseStep(
      TENANT,
      caseId,
      'SUMMONS_INTERIM_JUDGE',
      { status: 'IN_PROGRESS' },
      actor
    );
    expect(detail.steps.find(s => s.code === 'SUMMONS_INTERIM_JUDGE')?.status).toBe('IN_PROGRESS');
    expect(db.journal.map(j => j.kind)).toEqual(expect.arrayContaining(['CONSENT_GRANTED', 'STEP_UPDATED']));
  });

  it("accord du propriétaire refusé quand il n'est pas requis", async () => {
    const caseId = seedCase({ ownerConsentStatus: 'NOT_REQUIRED' });
    const error = await service
      .recordOwnerConsent(TENANT, caseId, { status: 'GRANTED', at: '2026-12-15' }, actor)
      .catch(e => e);
    expect(error.statusCode).toBe(409);
  });

  it('critère 8 : commandement signifié, libération à +8 jours par défaut ; +3 jours refusé', async () => {
    const caseId = seedCase({ ownerConsentStatus: 'GRANTED' });
    const detail = await service.updateLegalCaseStep(
      TENANT,
      caseId,
      'COMMAND_TO_VACATE',
      { status: 'IN_PROGRESS', data: { servedOn: '2026-12-01' } },
      actor
    );
    const step = detail.steps.find(s => s.code === 'COMMAND_TO_VACATE');
    expect(step?.dueDate).toBe('2026-12-09');
    expect(detail.nextDeadline).not.toBeNull();

    const tooShort = await service
      .updateLegalCaseStep(
        TENANT,
        caseId,
        'COMMAND_TO_VACATE',
        { status: 'IN_PROGRESS', data: { servedOn: '2026-12-01', vacateBy: '2026-12-04' } },
        actor
      )
      .catch(e => e);
    expect(tooShort.statusCode).toBe(400);
  });

  it('critère 8 : délai de grâce de 4 mois refusé, de 3 mois accepté', async () => {
    const caseId = seedCase({ ownerConsentStatus: 'GRANTED' });
    const refused = await service
      .updateLegalCaseStep(TENANT, caseId, 'GRACE_PERIOD', { status: 'IN_PROGRESS', data: { months: 4 } }, actor)
      .catch(e => e);
    expect(refused.statusCode).toBe(400);

    const ok = await service.updateLegalCaseStep(
      TENANT,
      caseId,
      'GRACE_PERIOD',
      { status: 'IN_PROGRESS', data: { months: 3 } },
      actor
    );
    expect(ok.steps.find(s => s.code === 'GRACE_PERIOD')?.data).toEqual({ months: 3 });
  });

  it('une étape terminée porte doneAt et son auteur ; étape inconnue : 404 ; dossier clos : 409', async () => {
    const caseId = seedCase();
    const detail = await service.updateLegalCaseStep(TENANT, caseId, 'REMINDERS', { status: 'DONE' }, actor);
    const done = detail.steps.find(s => s.code === 'REMINDERS');
    expect(done?.doneAt).not.toBeNull();
    expect(done?.doneBy).toEqual({ id: 'u1', fullName: 'Gestionnaire' });
    expect(detail.currentStepCode).toBe('FORMAL_NOTICE');

    const unknown = await service.updateLegalCaseStep(TENANT, caseId, 'NOPE', { status: 'DONE' }, actor).catch(e => e);
    expect(unknown.statusCode).toBe(404);

    db.cases[0].status = 'CLOSED';
    const closed = await service
      .updateLegalCaseStep(TENANT, caseId, 'FORMAL_NOTICE', { status: 'DONE' }, actor)
      .catch(e => e);
    expect(closed.statusCode).toBe(409);
  });
});

describe('updateLegalCase : intervenants', () => {
  const partner = (id: string, over: Row = {}): Row => ({
    id,
    tenantId: TENANT,
    kind: 'BAILIFF',
    isActive: true,
    ...over
  });

  it('un intervenant inchangé mais désactivé ne bloque pas la modification', async () => {
    db.legalPartner.rows.push(partner('b1', { isActive: false }));
    const caseId = seedCase({ bailiffPartnerId: 'b1' });
    await service.updateLegalCase(
      TENANT,
      caseId,
      { court: 'Tribunal', bailiffPartnerId: 'b1', lawyerPartnerId: null },
      actor
    );
    expect(db.cases[0].court).toBe('Tribunal');
    expect(db.cases[0].bailiffPartnerId).toBe('b1');
  });

  it('remplacer par un intervenant désactivé : 404', async () => {
    db.legalPartner.rows.push(partner('b2', { isActive: false }));
    const caseId = seedCase({ bailiffPartnerId: 'b1' });
    const error = await service.updateLegalCase(TENANT, caseId, { bailiffPartnerId: 'b2' }, actor).catch(e => e);
    expect(error.statusCode).toBe(404);
  });

  it("remplacer par un intervenant d'une autre agence : 404, même message qu'inexistant", async () => {
    db.legalPartner.rows.push(partner('b3', { tenantId: 'tenant-b' }));
    const caseId = seedCase();
    const other = await service.updateLegalCase(TENANT, caseId, { bailiffPartnerId: 'b3' }, actor).catch(e => e);
    const missing = await service.updateLegalCase(TENANT, caseId, { bailiffPartnerId: 'zzz' }, actor).catch(e => e);
    expect(other.statusCode).toBe(404);
    expect(other.message).toBe(missing.message);
  });

  it('null détache, un nouvel intervenant actif est accepté', async () => {
    db.legalPartner.rows.push(partner('b4'));
    const caseId = seedCase({ bailiffPartnerId: 'b1' });
    await service.updateLegalCase(TENANT, caseId, { bailiffPartnerId: 'b4' }, actor);
    expect(db.cases[0].bailiffPartnerId).toBe('b4');
    await service.updateLegalCase(TENANT, caseId, { bailiffPartnerId: null }, actor);
    expect(db.cases[0].bailiffPartnerId).toBeNull();
  });
});

describe('étapes facultatives', () => {
  it('NOT_APPLICABLE refusé (400) sur une étape obligatoire, accepté sur une étape facultative', async () => {
    const caseId = seedCase();
    const refused = await service
      .updateLegalCaseStep(TENANT, caseId, 'FORMAL_NOTICE', { status: 'NOT_APPLICABLE' }, actor)
      .catch(e => e);
    expect(refused.statusCode).toBe(400);
    expect(db.steps.find(s => s.code === 'FORMAL_NOTICE')?.status).toBe('TODO');

    const detail = await service.updateLegalCaseStep(TENANT, caseId, 'REMINDERS', { status: 'NOT_APPLICABLE' }, actor);
    expect(detail.steps.find(s => s.code === 'REMINDERS')?.status).toBe('NOT_APPLICABLE');
  });
});

describe('audiences', () => {
  it("un renvoi passe l'audience POSTPONED et crée la suivante", async () => {
    const caseId = seedCase();
    const created = await service.createLegalHearing(
      TENANT,
      caseId,
      { scheduledAt: '2027-01-10T09:00:00.000Z' },
      actor
    );
    const first = created.hearings[0];

    const detail = await service.updateLegalHearing(
      TENANT,
      caseId,
      first.id,
      { postponeTo: '2027-02-10T09:00:00.000Z' },
      actor
    );
    expect(detail.hearings).toHaveLength(2);
    expect(detail.hearings.find(h => h.id === first.id)?.result).toBe('POSTPONED');
    const next = detail.hearings.find(h => h.id !== first.id);
    expect(next?.postponedFromId).toBe(first.id);
    expect(next?.result).toBe('PENDING');
    expect(db.journal.map(j => j.kind)).toEqual(expect.arrayContaining(['HEARING_ADDED', 'HEARING_POSTPONED']));
  });

  it("audience d'un autre dossier : 404", async () => {
    const caseId = seedCase();
    const error = await service
      .updateLegalHearing(TENANT, caseId, 'inconnue', { result: 'DECIDED' }, actor)
      .catch(e => e);
    expect(error.statusCode).toBe(404);
  });
});

describe('frais (H8 : suivi seul)', () => {
  const cost = {
    nature: 'BAILIFF_FEES' as const,
    label: 'Commandement',
    amount: '50000',
    incurredOn: '2026-12-10',
    advancedBy: 'AGENCY' as const
  };

  it('totalise sans toucher à aucune table comptable', async () => {
    const caseId = seedCase();
    await service.createLegalCost(TENANT, caseId, cost, actor);
    const detail = await service.createLegalCost(
      TENANT,
      caseId,
      { ...cost, amount: '20000', recoverableFromTenant: false, label: 'Garde' },
      actor
    );
    expect(detail.costsTotals).toEqual({ engaged: '70000.00', recoverable: '50000.00', recovered: '0.00' });
    expect(detail.costsTotal).toBe('70000.00');
    // Le faux client n'expose aucun modèle comptable : tout accès lèverait une erreur.
    expect(Object.keys(mockPrisma).filter(k => /invoice|ledger|treasury|movement|journalEntry$/i.test(k))).toEqual([
      'legalCaseJournalEntry'
    ]);
  });

  it('montant récupéré supérieur au frais : 400 ; suppression journalisée', async () => {
    const caseId = seedCase();
    const error = await service
      .createLegalCost(TENANT, caseId, { ...cost, recoveredAmount: '60000' }, actor)
      .catch(e => e);
    expect(error.statusCode).toBe(400);

    const detail = await service.createLegalCost(TENANT, caseId, cost, actor);
    await service.deleteLegalCost(TENANT, caseId, detail.costs[0].id, actor);
    expect(db.costs).toHaveLength(0);
    expect(db.journal.map(j => j.kind)).toContain('COST_DELETED');
  });

  it("justificatif d'un autre dossier : 404", async () => {
    const caseId = seedCase();
    const error = await service
      .createLegalCost(TENANT, caseId, { ...cost, receiptDocumentId: '22222222-2222-4222-8222-222222222222' }, actor)
      .catch(e => e);
    expect(error.statusCode).toBe(404);
  });
});

describe('closeLegalCase', () => {
  it('OPEN_EXIT ouvre la sortie dans la même transaction avec le motif EVICTION', async () => {
    const caseId = seedCase();
    exitMock.mockResolvedValue({ id: 'exit-1', legalCaseId: caseId });
    const result = await service.closeLegalCase(
      TENANT,
      caseId,
      { outcome: 'EVICTION_EXECUTED', exitAction: 'OPEN_EXIT', closingNote: 'PV du 10/12' },
      actor
    );
    expect(exitMock).toHaveBeenCalledWith(
      mockPrisma,
      expect.objectContaining({
        tenantId: TENANT,
        leaseId: LEASE,
        reason: 'EVICTION',
        legalCaseId: caseId,
        actorUserId: 'u1'
      })
    );
    expect(result.exitId).toBe('exit-1');
    expect(result.legalCase.status).toBe('CLOSED');
    expect(result.legalCase.outcome).toBe('EVICTION_EXECUTED');
    expect(db.cases[0].closedByUserId).toBe('u1');
    expect(db.journal.map(j => j.kind)).toContain('CASE_CLOSED');
  });

  it("NONE n'ouvre rien ; dossier déjà clos : 409", async () => {
    const caseId = seedCase();
    const result = await service.closeLegalCase(TENANT, caseId, { outcome: 'SETTLED', exitAction: 'NONE' }, actor);
    expect(exitMock).not.toHaveBeenCalled();
    expect(result.exitId).toBeNull();

    const again = await service
      .closeLegalCase(TENANT, caseId, { outcome: 'SETTLED', exitAction: 'NONE' }, actor)
      .catch(e => e);
    expect(again.statusCode).toBe(409);
  });

  it('abandon : motif ABANDONMENT pour la sortie', async () => {
    const caseId = seedCase({ reason: 'ABANDONMENT' });
    exitMock.mockResolvedValue({ id: 'exit-2', legalCaseId: caseId });
    await service.closeLegalCase(TENANT, caseId, { outcome: 'IRRECOVERABLE', exitAction: 'COMPLETE_EXIT' }, actor);
    expect(exitMock).toHaveBeenCalledWith(mockPrisma, expect.objectContaining({ reason: 'ABANDONMENT' }));
  });
});

describe('isolation entre agences', () => {
  it("un dossier d'une autre agence répond comme un dossier inexistant", async () => {
    const caseId = seedCase();
    const other = await service.getLegalCase('tenant-b', caseId).catch(e => e);
    const missing = await service.getLegalCase(TENANT, 'absent').catch(e => e);
    expect(other.statusCode).toBe(404);
    expect(other.message).toBe(missing.message);

    for (const call of [
      () => service.updateLegalCase('tenant-b', caseId, { court: 'X' }, actor),
      () => service.createLegalHearing('tenant-b', caseId, { scheduledAt: '2027-01-10T09:00:00.000Z' }, actor),
      () => service.closeLegalCase('tenant-b', caseId, { outcome: 'SETTLED', exitAction: 'NONE' }, actor),
      () => service.getLegalCaseJournal('tenant-b', caseId, { page: 1, limit: 10 })
    ]) {
      expect((await call().catch(e => e)).statusCode).toBe(404);
    }
  });

  it('le journal est traduit et paginé', async () => {
    const caseId = seedCase();
    await service.updateLegalCaseStep(TENANT, caseId, 'REMINDERS', { status: 'DONE' }, actor);
    const page = await service.getLegalCaseJournal(TENANT, caseId, { page: 1, limit: 10 });
    expect(page.pagination.total).toBe(1);
    expect(page.items[0]).toMatchObject({ kind: 'STEP_UPDATED', label: 'Étape mise à jour' });
    expect(page.items[0].user).toEqual({ id: 'u1', fullName: 'Gestionnaire' });
  });
});

describe('audit des dossiers (C.3) : écrit dans la transaction, sans donnée personnelle', () => {
  const keysOf = () => db.audit.map(a => a.actionKey);

  it('ouverture : LEGAL_CASE_OPENED, identifiants et énumérations, sans note ni nom', async () => {
    const detail = await service.openLegalCase(
      TENANT,
      LEASE,
      { reason: 'UNPAID_RENT', note: 'Locataire Awa K. injoignable' },
      actor
    );
    expect(keysOf()).toEqual(['LEGAL_CASE_OPENED']);
    const row = db.audit[0];
    expect(row).toMatchObject({ tenantId: TENANT, actorUserId: 'u1', entityType: 'LEGAL_CASE', entityId: detail.id });
    expect(row.payload).toMatchObject({
      caseId: detail.id,
      leaseId: LEASE,
      reason: 'UNPAID_RENT',
      track: 'HABITATION',
      phase: 'AMICABLE',
      ownerConsentStatus: 'PENDING'
    });
    expect(JSON.stringify(row)).not.toMatch(/Awa|injoignable|a@x\.ci/);
    // Même transaction que l'écriture : le faux `$transaction` passe le client de la transaction.
    expect(mockPrisma.auditLog.create).toHaveBeenCalledTimes(1);
  });

  it('ouverture refusée (doublon) : aucun événement', async () => {
    await service.openLegalCase(TENANT, LEASE, { reason: 'UNPAID_RENT' }, actor);
    db.audit.length = 0;
    await service.openLegalCase(TENANT, LEASE, { reason: 'UNPAID_RENT' }, actor).catch(() => undefined);
    expect(db.audit).toHaveLength(0);
  });

  it('changement de phase : LEGAL_CASE_PHASE_CHANGED seulement quand la phase change', async () => {
    const caseId = seedCase();
    await service.updateLegalCaseStep(TENANT, caseId, 'REMINDERS', { status: 'NOT_APPLICABLE', note: 'secret' }, actor);
    expect(keysOf()).toEqual([]);

    // La mise en demeure (étape obligatoire) est faite : la dernière étape amiable ferme la phase.
    db.steps.find(step => step.code === 'FORMAL_NOTICE')!.status = 'DONE';
    await service.updateLegalCaseStep(TENANT, caseId, 'PAYMENT_PLAN', { status: 'NOT_APPLICABLE' }, actor);
    expect(keysOf()).toEqual(['LEGAL_CASE_PHASE_CHANGED']);
    expect(db.audit[0]).toMatchObject({
      tenantId: TENANT,
      actorUserId: 'u1',
      entityType: 'LEGAL_CASE',
      entityId: caseId
    });
    expect(db.audit[0].payload).toEqual({
      caseId,
      leaseId: LEASE,
      fromPhase: 'AMICABLE',
      toPhase: 'PRELIMINARY',
      stepCode: 'PAYMENT_PLAN',
      stepStatus: 'NOT_APPLICABLE'
    });
    expect(JSON.stringify(db.audit)).not.toContain('secret');
  });

  it('accord du propriétaire : LEGAL_CASE_OWNER_CONSENT_RECORDED avec la décision, sans note', async () => {
    const caseId = seedCase();
    await service.recordOwnerConsent(
      TENANT,
      caseId,
      { status: 'REFUSED', at: '2026-12-15', note: 'Le propriétaire Koné refuse' } as never,
      actor
    );
    expect(keysOf()).toEqual(['LEGAL_CASE_OWNER_CONSENT_RECORDED']);
    expect(db.audit[0].payload).toEqual({
      caseId,
      leaseId: LEASE,
      decision: 'REFUSED',
      previousStatus: 'PENDING',
      via: 'AGENCY',
      at: '2026-12-15',
      documentId: null
    });
    expect(JSON.stringify(db.audit)).not.toMatch(/Koné|refuse/);
  });

  it("clôture : LEGAL_CASE_CLOSED avec l'issue et la sortie, sans note de clôture ; refus = rien", async () => {
    const caseId = seedCase();
    exitMock.mockResolvedValue({ id: 'exit-9', legalCaseId: caseId });
    await service.closeLegalCase(
      TENANT,
      caseId,
      { outcome: 'EVICTION_EXECUTED', exitAction: 'OPEN_EXIT', closingNote: 'PV huissier Traoré' },
      actor
    );
    expect(keysOf()).toEqual(['LEGAL_CASE_CLOSED']);
    expect(db.audit[0].payload).toEqual({
      caseId,
      leaseId: LEASE,
      outcome: 'EVICTION_EXECUTED',
      exitAction: 'OPEN_EXIT',
      exitId: 'exit-9'
    });
    expect(JSON.stringify(db.audit)).not.toMatch(/Traoré|huissier/);

    await service
      .closeLegalCase(TENANT, caseId, { outcome: 'SETTLED', exitAction: 'NONE' }, actor)
      .catch(() => undefined);
    expect(db.audit).toHaveLength(1);
  });
});
