/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Portail propriétaire, dossiers contentieux et accord avant la phase judiciaire
 * (spec 053, lot 7, contracts.md §10.2, H7).
 *
 * Prisma est remplacé par une petite base en mémoire (agence, périmètre des biens,
 * statuts) ; `assertLeaseWritable` est le vrai. La créance courante, le journal d'audit
 * et la notification sont simulés.
 */
type Row = Record<string, any>;

const db: {
  cases: Row[];
  leases: Row[];
  steps: Row[];
  hearings: Row[];
  costs: Row[];
  docs: Row[];
  journal: Row[];
  audit: Row[];
} = {
  cases: [],
  leases: [],
  steps: [],
  hearings: [],
  costs: [],
  docs: [],
  journal: [],
  audit: []
};

function condMatches(value: unknown, cond: any): boolean {
  if (cond !== null && typeof cond === 'object' && !(cond instanceof Date)) {
    if ('in' in cond && !(cond.in as unknown[]).includes(value)) return false;
    if ('not' in cond && value === cond.not) return false;
    return true;
  }
  return (value ?? null) === (cond ?? null);
}

function matches(row: Row, where: Row | undefined): boolean {
  for (const [key, cond] of Object.entries(where ?? {})) {
    if (key === 'lease') {
      const lease = db.leases.find(l => l.id === row.leaseId);
      if (!lease || !matches(lease, cond)) return false;
      continue;
    }
    if (!condMatches(row[key], cond)) return false;
  }
  return true;
}

/** Ligne telle que le `select` explicite du code la ferait relire (jamais plus). */
function project(row: Row, select: Row | undefined): Row {
  if (!select) return row;
  const out: Row = {};
  for (const key of Object.keys(select)) {
    if (key === 'lease') {
      const lease = db.leases.find(l => l.id === row.leaseId)!;
      out.lease = {
        lease_number: lease.lease_number,
        currency: lease.currency,
        property: { title: lease.property.title }
      };
    } else out[key] = row[key];
  }
  return out;
}

const calls = {
  caseSelect: jest.fn(),
  stepSelect: jest.fn(),
  hearingSelect: jest.fn(),
  docWhere: jest.fn(),
  costWhere: jest.fn()
};

jest.mock('../../src/utils/database', () => {
  const client: Row = {
    legalCase: {
      findMany: jest.fn(async (args: any) => {
        calls.caseSelect(args.select);
        return db.cases.filter(c => matches(c, args.where)).map(c => project(c, args.select));
      }),
      findFirst: jest.fn(async (args: any) => {
        const found = db.cases.find(c => matches(c, args.where));
        return found ? project(found, args.select) : null;
      }),
      updateMany: jest.fn(async (args: any) => {
        const found = db.cases.filter(c => matches(c, args.where));
        found.forEach(c => Object.assign(c, args.data));
        return { count: found.length };
      })
    },
    rentalLease: {
      findFirst: jest.fn(async (args: any) => {
        const lease = db.leases.find(l => matches(l, args.where));
        return lease ? { closed_at: lease.closed_at ?? null } : null;
      })
    },
    legalCaseStep: {
      findMany: jest.fn(async (args: any) => {
        calls.stepSelect(args.select);
        return db.steps.filter(s => matches(s, args.where)).map(s => project(s, args.select));
      })
    },
    legalCaseHearing: {
      findMany: jest.fn(async (args: any) => {
        calls.hearingSelect(args.select);
        return db.hearings.filter(h => matches(h, args.where)).map(h => project(h, args.select));
      })
    },
    legalCaseCost: {
      findMany: jest.fn(async (args: any) => {
        calls.costWhere(args.where);
        return db.costs.filter(c => matches(c, args.where)).map(c => project(c, args.select));
      })
    },
    rentalDocument: {
      findMany: jest.fn(async (args: any) => {
        calls.docWhere(args.where);
        const w = args.where;
        return db.docs
          .filter(
            d =>
              d.tenant_id === w.tenant_id &&
              w.legal_case_id.in.includes(d.legal_case_id) &&
              d.origin === w.origin &&
              d.status === w.status &&
              d.generated_doc_type === w.generated_doc_type &&
              d.visible_to_owner === w.visible_to_owner
          )
          .map(d => ({ id: d.id, legal_case_id: d.legal_case_id, created_at: d.created_at }));
      })
    },
    legalCaseJournalEntry: {
      create: jest.fn(async (args: any) => {
        db.journal.push(args.data);
        return args.data;
      })
    },
    auditLog: {
      create: jest.fn(async (args: any) => {
        db.audit.push(args.data);
        return args.data;
      })
    }
  };
  client.$transaction = jest.fn(async (fn: any) => fn(client));
  return { prisma: client };
});

jest.mock('../../src/utils/logger', () => ({
  logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/lib/lease-endings/manager-notify', () => ({
  ...jest.requireActual('../../src/lib/lease-endings/manager-notify'),
  notifyLeaseManagers: jest.fn(async () => ({ recipients: 1, notified: 1 }))
}));
jest.mock('../../src/lib/lease-endings/legal/claim', () => ({
  ...jest.requireActual('../../src/lib/lease-endings/legal/claim'),
  computeLegalClaim: jest.fn(async () => ({
    rent: '300000.00',
    charges: '0.00',
    penalties: '0.00',
    occupancyIndemnities: '0.00',
    costs: '1500.00',
    total: '301500.00'
  }))
}));

import { notifyLeaseManagers } from '../../src/lib/lease-endings/manager-notify';
import { computeLegalClaim } from '../../src/lib/lease-endings/legal/claim';
import { logger } from '../../src/utils/logger';
import {
  getOwnerLegalCase,
  listOwnerLegalCases,
  submitOwnerConsent
} from '../../src/lib/lease-endings/portal/owner-legal-cases';
import { CURRENT_PROCEDURE_VERSION, stepsOf } from '../../src/lib/lease-endings/procedure-reference';

const TENANT = 'tenant-a';
const OTHER_TENANT = 'tenant-b';
const C1 = '33333333-3333-4333-8333-111111111111';
const C2 = '33333333-3333-4333-8333-222222222222';
const C_OTHER_OWNER = '33333333-3333-4333-8333-333333333333';
const C_OTHER_TENANT = '33333333-3333-4333-8333-444444444444';
const C_CLOSED = '33333333-3333-4333-8333-555555555555';
const LEASE1 = '22222222-2222-4222-8222-111111111111';
const LEASE2 = '22222222-2222-4222-8222-222222222222';
const LEASE_OTHER_OWNER = '22222222-2222-4222-8222-333333333333';
const LEASE_OTHER_TENANT = '22222222-2222-4222-8222-444444444444';
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

const ctx = { tenantId: TENANT, tenantClientId: 'owner-1', propertyIds: ['prop-1', 'prop-2'], userId: 'user-owner' };

const STEPS = stepsOf(CURRENT_PROCEDURE_VERSION, 'HABITATION' as any);

function leaseRow(id: string, over: Row = {}): Row {
  return {
    id,
    tenant_id: TENANT,
    property_id: 'prop-1',
    lease_number: `BL-${id.slice(-3)}`,
    currency: 'FCFA',
    closed_at: null,
    property: { title: 'Villa Cocody' },
    ...over
  };
}

function caseRow(id: string, leaseId: string, over: Row = {}): Row {
  return {
    id,
    tenantId: TENANT,
    leaseId,
    reference: `CTX-2027-${id.slice(-3)}`,
    procedureVersion: CURRENT_PROCEDURE_VERSION,
    track: 'HABITATION',
    status: 'OPEN',
    phase: 'AMICABLE',
    currentStepCode: STEPS[0].code,
    nextDeadline: day('2027-02-15'),
    ownerConsentStatus: 'PENDING',
    // Champs internes : ne doivent jamais sortir.
    court: 'Tribunal d’Abidjan Plateau',
    docketNumber: 'RG 42/2027',
    closingNote: 'Note de clôture interne',
    ownerConsentNote: 'Note interne',
    provisionRequestedAmount: '75000',
    bailiff: { name: 'Maître Secret', phone: '0102030405' },
    ...over
  };
}

const CASE_KEYS = [
  'closed',
  'currency',
  'currentClaim',
  'currentStepLabel',
  'costsTotal',
  'followupSheet',
  'id',
  'leaseNumber',
  'nextDeadline',
  'ownerConsentStatus',
  'phase',
  'propertyTitle',
  'reference'
].sort();

beforeEach(() => {
  jest.clearAllMocks();
  db.leases = [
    leaseRow(LEASE1),
    leaseRow(LEASE2, { property_id: 'prop-2' }),
    leaseRow(LEASE_OTHER_OWNER, { property_id: 'prop-9' }),
    leaseRow(LEASE_OTHER_TENANT, { tenant_id: OTHER_TENANT })
  ];
  db.cases = [
    caseRow(C1, LEASE1),
    caseRow(C2, LEASE2, { nextDeadline: null, ownerConsentStatus: 'NOT_REQUIRED' }),
    caseRow(C_OTHER_OWNER, LEASE_OTHER_OWNER),
    caseRow(C_OTHER_TENANT, LEASE_OTHER_TENANT, { tenantId: OTHER_TENANT }),
    caseRow(C_CLOSED, LEASE1, { status: 'CLOSED' })
  ];
  db.steps = [
    {
      tenantId: TENANT,
      legalCaseId: C1,
      code: STEPS[0].code,
      phase: STEPS[0].phase,
      position: 1,
      status: 'IN_PROGRESS',
      dueDate: day('2027-02-15'),
      doneAt: null,
      note: 'note interne',
      data: { secret: 1 }
    },
    {
      tenantId: TENANT,
      legalCaseId: C1,
      code: STEPS[1].code,
      phase: STEPS[1].phase,
      position: 2,
      status: 'NOT_APPLICABLE',
      dueDate: null,
      doneAt: null,
      note: null,
      data: null
    },
    {
      tenantId: TENANT,
      legalCaseId: C1,
      code: STEPS[2].code,
      phase: STEPS[2].phase,
      position: 3,
      status: 'TODO',
      dueDate: null,
      doneAt: null,
      note: null,
      data: null
    }
  ];
  db.hearings = [
    {
      tenantId: TENANT,
      legalCaseId: C1,
      scheduledAt: new Date('2027-03-10T08:00:00.000Z'),
      result: 'PENDING',
      resultNote: 'interne',
      court: 'Tribunal',
      chamber: 'Ch. 2'
    }
  ];
  db.costs = [
    { tenantId: TENANT, legalCaseId: C1, amount: '1500.00', recoverableFromTenant: true },
    { tenantId: TENANT, legalCaseId: C1, amount: '40000.00', recoverableFromTenant: false },
    { tenantId: TENANT, legalCaseId: C1, amount: '500.50', recoverableFromTenant: true }
  ];
  db.docs = [
    {
      id: 'doc-old',
      tenant_id: TENANT,
      legal_case_id: C1,
      origin: 'GENERATED',
      status: 'FINAL',
      generated_doc_type: 'LEGAL_CASE_FOLLOWUP_SHEET',
      visible_to_owner: true,
      created_at: new Date('2027-01-10T00:00:00Z')
    },
    {
      id: 'doc-new',
      tenant_id: TENANT,
      legal_case_id: C1,
      origin: 'GENERATED',
      status: 'FINAL',
      generated_doc_type: 'LEGAL_CASE_FOLLOWUP_SHEET',
      visible_to_owner: true,
      created_at: new Date('2027-01-20T00:00:00Z')
    }
  ];
  db.journal = [];
  db.audit = [];
});

describe('listOwnerLegalCases', () => {
  it('rend une liste vide sans propriété', async () => {
    await expect(listOwnerLegalCases({ ...ctx, propertyIds: [] })).resolves.toEqual([]);
    expect(calls.caseSelect).not.toHaveBeenCalled();
  });

  it('ne liste que les dossiers OPEN du périmètre, triés par échéance (sans échéance en dernier)', async () => {
    const list = await listOwnerLegalCases(ctx);
    expect(list.map(c => c.id)).toEqual([C1, C2]);
  });

  it('expose exactement les champs du contrat, sans champ interne', async () => {
    const [item] = await listOwnerLegalCases(ctx);
    expect(Object.keys(item).sort()).toEqual(CASE_KEYS);
    const json = JSON.stringify(item);
    for (const secret of [
      'Abidjan Plateau',
      'RG 42',
      'Note de clôture',
      'Note interne',
      '75000',
      'Maître Secret',
      '0102030405',
      'leaseId'
    ]) {
      expect(json).not.toContain(secret);
    }
  });

  it('calcule le libellé de l’étape, les frais récupérables seuls, la créance et la fiche de suivi', async () => {
    const [item] = await listOwnerLegalCases(ctx);
    expect(item).toMatchObject({
      id: C1,
      leaseNumber: 'BL-111',
      propertyTitle: 'Villa Cocody',
      phase: 'AMICABLE',
      nextDeadline: '2027-02-15',
      costsTotal: '2000.50',
      currentClaim: '301500.00',
      currency: 'FCFA',
      ownerConsentStatus: 'PENDING'
    });
    expect(item.currentStepLabel).toBeTruthy();
    expect(item.currentStepLabel).not.toBe(STEPS[0].code);
    expect(item.followupSheet).toEqual({
      documentId: 'doc-new',
      downloadPath: '/portal/owner/lease-ending/documents/doc-new/download'
    });
    expect(computeLegalClaim).toHaveBeenCalledWith(expect.anything(), TENANT, LEASE1, { legalCaseId: C1 });
    expect(calls.costWhere.mock.calls[0][0]).toMatchObject({ tenantId: TENANT, recoverableFromTenant: true });
  });

  it('ne rend la fiche de suivi que si elle est générée, finale et visible du propriétaire', async () => {
    db.docs = [
      { ...db.docs[1], visible_to_owner: false },
      { ...db.docs[1], id: 'doc-draft', status: 'DRAFT' },
      { ...db.docs[1], id: 'doc-up', origin: 'UPLOADED' },
      { ...db.docs[1], id: 'doc-other', tenant_id: OTHER_TENANT }
    ];
    const [item] = await listOwnerLegalCases(ctx);
    expect(item.followupSheet).toBeNull();
    expect(calls.docWhere.mock.calls[0][0]).toMatchObject({
      tenant_id: TENANT,
      origin: 'GENERATED',
      status: 'FINAL',
      generated_doc_type: 'LEGAL_CASE_FOLLOWUP_SHEET',
      visible_to_owner: true
    });
  });

  it('rend une étape courante inconnue sans libellé plutôt que son code', async () => {
    db.cases[0].currentStepCode = 'ETAPE_DISPARUE';
    const [item] = await listOwnerLegalCases(ctx);
    expect(item.currentStepLabel).toBeNull();
  });
});

describe('getOwnerLegalCase', () => {
  it('dit si le dossier est clos : false pour un dossier ouvert, true pour un dossier clos', async () => {
    expect((await getOwnerLegalCase(ctx, C1)).closed).toBe(false);
    expect((await getOwnerLegalCase(ctx, C_CLOSED)).closed).toBe(true);
  });

  it('rend le détail avec étapes et audiences, sans champ interne', async () => {
    const detail = await getOwnerLegalCase(ctx, C1);
    expect(Object.keys(detail).sort()).toEqual([...CASE_KEYS, 'hearings', 'steps'].sort());
    expect(detail.steps).toHaveLength(2);
    expect(detail.steps.map(s => s.status)).toEqual(['IN_PROGRESS', 'TODO']);
    for (const step of detail.steps) {
      expect(Object.keys(step).sort()).toEqual(['doneAt', 'dueDate', 'label', 'phase', 'status']);
      expect(step.label).toBeTruthy();
      expect(step.label).not.toBe(STEPS[0].code);
    }
    expect(detail.steps[0].dueDate).toBe('2027-02-15');
    expect(detail.hearings).toEqual([{ scheduledAt: '2027-03-10T08:00:00.000Z', result: 'PENDING' }]);
    const json = JSON.stringify(detail);
    for (const secret of [
      'note interne',
      'secret',
      'interne',
      'Tribunal',
      'Ch. 2',
      'Maître Secret',
      '40000',
      'RG 42'
    ]) {
      expect(json).not.toContain(secret);
    }
    expect(calls.stepSelect.mock.calls[0][0]).not.toHaveProperty('note');
    expect(calls.stepSelect.mock.calls[0][0]).not.toHaveProperty('data');
    expect(calls.hearingSelect.mock.calls[0][0]).not.toHaveProperty('resultNote');
  });

  it.each([
    ['dossier d’un autre propriétaire', C_OTHER_OWNER],
    ['dossier d’une autre agence', C_OTHER_TENANT],
    ['dossier inexistant', '33333333-3333-4333-8333-999999999999'],
    ['identifiant mal formé', 'pas-un-guid']
  ])('répond 404 pour un %s', async (_label, id) => {
    await expect(getOwnerLegalCase(ctx, id)).rejects.toMatchObject({
      statusCode: 404,
      message: 'Dossier contentieux introuvable.'
    });
  });

  it('répond 404 sans propriété dans le périmètre', async () => {
    await expect(getOwnerLegalCase({ ...ctx, propertyIds: [] }, C1)).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('submitOwnerConsent', () => {
  it('enregistre l’accord via le portail, écrit le journal, notifie et rend le dossier', async () => {
    const result = await submitOwnerConsent(ctx, C1, { decision: 'GRANTED', note: 'D’accord.', confirm: true });

    expect(db.cases.find(c => c.id === C1)).toMatchObject({
      ownerConsentStatus: 'GRANTED',
      ownerConsentVia: 'OWNER_PORTAL',
      ownerConsentNote: 'D’accord.'
    });
    expect(db.cases.find(c => c.id === C1)!.ownerConsentAt).toBeInstanceOf(Date);
    expect(db.journal).toEqual([
      {
        tenantId: TENANT,
        legalCaseId: C1,
        kind: 'CONSENT_GRANTED',
        userId: 'user-owner',
        data: { via: 'OWNER_PORTAL' }
      }
    ]);
    expect(notifyLeaseManagers).toHaveBeenCalledWith(
      expect.objectContaining({
        key: 'OWNER_INSTRUCTION_RECEIVED',
        relatedEntity: { type: 'LegalCase', id: C1 },
        leaseId: LEASE1,
        tenantId: TENANT
      })
    );
    expect(Object.keys(result).sort()).toEqual(CASE_KEYS);
    expect(result.ownerConsentStatus).toBe('GRANTED');
  });

  it('écrit l’audit dans la transaction : identifiants et décision, aucune note libre', async () => {
    await submitOwnerConsent(ctx, C1, { decision: 'GRANTED', note: 'Note confidentielle.', confirm: true });

    expect(db.audit).toHaveLength(1);
    expect(db.audit[0]).toMatchObject({
      tenantId: TENANT,
      actionKey: 'LEGAL_CASE_OWNER_CONSENT_RECORDED',
      entityType: 'LEGAL_CASE',
      entityId: C1,
      actorUserId: 'user-owner'
    });
    expect(db.audit[0].payload).toEqual({
      caseId: C1,
      leaseId: LEASE1,
      decision: 'GRANTED',
      previousStatus: 'PENDING',
      via: 'OWNER_PORTAL',
      documentId: null
    });
    expect(JSON.stringify(db.audit[0])).not.toContain('Note confidentielle');
  });

  it('un refus est journalisé avec la décision REFUSED', async () => {
    await submitOwnerConsent(ctx, C1, { decision: 'REFUSED', confirm: true });
    expect(db.audit).toHaveLength(1);
    expect(db.audit[0].payload).toMatchObject({ decision: 'REFUSED', previousStatus: 'PENDING' });
  });

  it('aucun audit quand l’accord est refusé (déjà donné)', async () => {
    await submitOwnerConsent(ctx, C1, { decision: 'GRANTED', confirm: true });
    db.audit = [];
    await expect(submitOwnerConsent(ctx, C1, { decision: 'REFUSED', confirm: true })).rejects.toMatchObject({
      statusCode: 409
    });
    expect(db.audit).toHaveLength(0);
  });

  it('enregistre un refus', async () => {
    const result = await submitOwnerConsent(ctx, C1, { decision: 'REFUSED', confirm: true });
    expect(result.ownerConsentStatus).toBe('REFUSED');
    expect(db.journal[0].kind).toBe('CONSENT_REFUSED');
    expect(db.cases.find(c => c.id === C1)!.ownerConsentNote).toBeNull();
  });

  it('refuse (409) un accord déjà donné', async () => {
    await submitOwnerConsent(ctx, C1, { decision: 'GRANTED', confirm: true });
    await expect(submitOwnerConsent(ctx, C1, { decision: 'REFUSED', confirm: true })).rejects.toMatchObject({
      statusCode: 409,
      message: 'Aucun accord n’est attendu pour ce dossier.'
    });
    expect(db.cases.find(c => c.id === C1)!.ownerConsentStatus).toBe('GRANTED');
  });

  it('refuse (409) quand aucun accord n’est requis', async () => {
    await expect(submitOwnerConsent(ctx, C2, { decision: 'GRANTED', confirm: true })).rejects.toMatchObject({
      statusCode: 409
    });
    expect(db.journal).toHaveLength(0);
    expect(notifyLeaseManagers).not.toHaveBeenCalled();
  });

  it('refuse (409) sur un dossier clos, avec un code distinct, sans audit', async () => {
    await expect(submitOwnerConsent(ctx, C_CLOSED, { decision: 'GRANTED', confirm: true })).rejects.toMatchObject({
      statusCode: 409,
      code: 'LEGAL_CASE_CLOSED',
      message: 'Ce dossier est clos : il est en lecture seule.'
    });
    expect(db.audit).toHaveLength(0);
  });

  it('refuse (409 LEASE_CLOSED) quand le bail est clos', async () => {
    db.leases[0].closed_at = day('2027-01-10');
    await expect(submitOwnerConsent(ctx, C1, { decision: 'GRANTED', confirm: true })).rejects.toMatchObject({
      statusCode: 409,
      code: 'LEASE_CLOSED'
    });
    expect(db.cases.find(c => c.id === C1)!.ownerConsentStatus).toBe('PENDING');
  });

  it('refuse (409) quand l’écriture conditionnelle ne touche aucune ligne (course)', async () => {
    const { prisma } = jest.requireMock('../../src/utils/database');
    prisma.legalCase.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(submitOwnerConsent(ctx, C1, { decision: 'GRANTED', confirm: true })).rejects.toMatchObject({
      statusCode: 409
    });
    expect(db.journal).toHaveLength(0);
  });

  it.each([
    ['dossier d’un autre propriétaire', C_OTHER_OWNER],
    ['dossier d’une autre agence', C_OTHER_TENANT],
    ['identifiant mal formé', 'pas-un-guid']
  ])('répond 404 pour un %s', async (_label, id) => {
    await expect(submitOwnerConsent(ctx, id, { decision: 'GRANTED', confirm: true })).rejects.toMatchObject({
      statusCode: 404,
      message: 'Dossier contentieux introuvable.'
    });
    expect(db.journal).toHaveLength(0);
  });

  it('refuse (400) sans confirmation, avec un champ inconnu ou une décision inconnue', async () => {
    for (const body of [
      { decision: 'GRANTED' },
      { decision: 'GRANTED', confirm: false },
      { decision: 'GRANTED', confirm: true, extra: 1 },
      { decision: 'MAYBE', confirm: true },
      { decision: 'GRANTED', confirm: true, note: 'x'.repeat(1001) }
    ]) {
      await expect(submitOwnerConsent(ctx, C1, body)).rejects.toMatchObject({ name: 'ZodError' });
    }
    expect(db.cases.find(c => c.id === C1)!.ownerConsentStatus).toBe('PENDING');
  });

  it('n’annule pas l’accord quand la notification échoue', async () => {
    (notifyLeaseManagers as jest.Mock).mockRejectedValueOnce(new Error('boom'));
    const result = await submitOwnerConsent(ctx, C1, { decision: 'GRANTED', confirm: true });
    expect(result.ownerConsentStatus).toBe('GRANTED');
    expect(logger.error).toHaveBeenCalled();
  });
});
