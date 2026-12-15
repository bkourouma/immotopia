/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Portail propriétaire, fins de bail et instruction pour le terme (spec 053, lot 7,
 * contracts.md §10.2).
 *
 * Prisma est remplacé par une petite base en mémoire qui applique les filtres `where`
 * (agence, biens du périmètre, clôture, opérateurs `in`, `not`, `OR`). Le chargeur de faits du
 * lot 1 (`lease-facts.ts`), `assertLeaseWritable` et les calculs de situation sont les vrais ;
 * le journal d'audit et la notification sont des simulations observables. `$transaction`
 * restaure les baux si la transaction échoue (retour arrière).
 */
type Row = Record<string, any>;

const db: {
  leases: Row[];
  cases: Row[];
  exits: Row[];
  notices: Row[];
  events: Row[];
  clients: Row[];
  contacts: Row[];
} = { leases: [], cases: [], exits: [], notices: [], events: [], clients: [], contacts: [] };

const time = (v: unknown) => (v instanceof Date ? v.getTime() : v);

function condMatches(value: unknown, cond: any): boolean {
  if (cond !== null && typeof cond === 'object' && !(cond instanceof Date)) {
    if ('in' in cond && !(cond.in as unknown[]).includes(value)) return false;
    if ('not' in cond && cond.not !== null && time(value) === time(cond.not)) return false;
    if ('not' in cond && cond.not === null && (value ?? null) === null) return false;
    return true;
  }
  return time(value ?? null) === time(cond ?? null);
}

function matches(row: Row, where: Row | undefined): boolean {
  for (const [key, cond] of Object.entries(where ?? {})) {
    if (key === 'OR') {
      if (!(cond as Row[]).some(w => matches(row, w))) return false;
      continue;
    }
    if (!condMatches(row[key], cond)) return false;
  }
  return true;
}

/** `where` du chargeur : agence, `archived_at`, puis `AND: [leaseWhere]` (aplati pour les assertions). */
function flatWhere(where: Row): Row {
  const { AND, ...rest } = where;
  return { ...rest, ...((AND as Row[] | undefined)?.[0] ?? {}) };
}

function leaseRows(args: any): Row[] {
  calls.leaseFindMany(flatWhere(args.where));
  // Les opérateurs de date et de statut sont revérifiés par le code (fenêtre).
  const flat = flatWhere(args.where);
  const scope: Row = {};
  for (const key of ['tenant_id', 'property_id', 'closed_at', 'id']) if (key in flat) scope[key] = flat[key];
  return db.leases.filter(l => matches(l, scope));
}

const calls = {
  updateMany: jest.fn(),
  leaseFindMany: jest.fn(),
  caseFindMany: jest.fn(),
  exitFindMany: jest.fn(),
  noticeFindMany: jest.fn(),
  eventFindMany: jest.fn(),
  clientFindMany: jest.fn()
};

jest.mock('../../src/utils/database', () => ({
  prisma: {
    rentalLease: {
      findFirst: jest.fn(async (args: any) => {
        const lease = db.leases.find(l => matches(l, args.where));
        if (!lease) return null;
        if (args.select?.closed_at && Object.keys(args.select).length === 1)
          return { closed_at: lease.closed_at ?? null };
        return lease;
      }),
      count: jest.fn(async (args: any) => leaseRows(args).length),
      findMany: jest.fn(async (args: any) => {
        const rows = leaseRows(args);
        // Forme lue par le chargeur de faits : relations du locataire, du bien, du gestionnaire.
        return rows.map(l => {
          const client = db.clients.find(c => c.id === l.primary_renter_client_id);
          return {
            ...l,
            archived_at: l.archived_at ?? null,
            primaryRenter: {
              id: l.primary_renter_client_id,
              user: client?.user ? { fullName: client.user.fullName } : null
            },
            ownerClient: null,
            managementTerms: null
          };
        });
      }),
      updateMany: jest.fn(async (args: any) => {
        calls.updateMany(args);
        const found = db.leases.filter(l => matches(l, args.where));
        found.forEach(l => Object.assign(l, args.data));
        return { count: found.length };
      })
    },
    legalCase: {
      findMany: jest.fn(async (args: any) => {
        calls.caseFindMany(args);
        return db.cases.filter(c =>
          matches(c, { tenantId: args.where.tenantId, leaseId: args.where.leaseId, status: args.where.status })
        );
      })
    },
    leaseExit: {
      findMany: jest.fn(async (args: any) => {
        calls.exitFindMany(args);
        return db.exits.filter(e =>
          matches(e, { tenantId: args.where.tenantId, leaseId: args.where.leaseId, status: args.where.status })
        );
      })
    },
    leaseNotice: {
      findMany: jest.fn(async (args: any) => {
        calls.noticeFindMany(args);
        const { tenantId, leaseId, OR } = args.where;
        return db.notices.filter(n => matches(n, { tenantId, leaseId, OR }));
      })
    },
    leaseEvent: {
      findMany: jest.fn(async (args: any) => {
        calls.eventFindMany(args);
        return db.events.filter(e =>
          matches(e, { tenantId: args.where.tenantId, leaseId: args.where.leaseId, type: args.where.type })
        );
      })
    },
    tenantClient: {
      findMany: jest.fn(async (args: any) => {
        calls.clientFindMany(args);
        return db.clients.filter(c => matches(c, { tenantId: args.where.tenantId, id: args.where.id }));
      })
    },
    crmContact: {
      findMany: jest.fn(async (args: any) =>
        db.contacts.filter(c => matches(c, { tenantId: args.where.tenantId, id: args.where.id }))
      )
    },
    rentalInstallment: { findMany: jest.fn(async () => []) },
    rentalLeaseEndingSettings: { findFirst: jest.fn(async () => null) },
    auditLog: { create: jest.fn() },
    // Retour arrière : si le corps échoue, les baux retrouvent leur état d'avant.
    $transaction: jest.fn(async function (this: any, fn: any) {
      const { prisma: self } = jest.requireMock('../../src/utils/database');
      const snapshot = db.leases.map(l => ({ ...l }));
      try {
        return await fn(self);
      } catch (error) {
        db.leases = snapshot;
        throw error;
      }
    })
  }
}));

jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn(), recordAuditEvent: jest.fn() }));
jest.mock('../../src/utils/logger', () => ({
  logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/lib/lease-endings/manager-notify', () => ({
  ...jest.requireActual('../../src/lib/lease-endings/manager-notify'),
  notifyLeaseManagers: jest.fn(async () => ({ recipients: 1, notified: 1 }))
}));

import { recordAuditEvent } from '../../src/services/audit-service';
import { notifyLeaseManagers } from '../../src/lib/lease-endings/manager-notify';
import { logger } from '../../src/utils/logger';
import { listOwnerLeaseEndings, submitOwnerInstruction } from '../../src/lib/lease-endings/portal/owner-lease-endings';

const TENANT = 'tenant-a';
const OTHER_TENANT = 'tenant-b';
const L1 = '22222222-2222-4222-8222-111111111111';
const L2 = '22222222-2222-4222-8222-222222222222';
const L3 = '22222222-2222-4222-8222-333333333333';
const L_OTHER_OWNER = '22222222-2222-4222-8222-444444444444';
const L_OTHER_TENANT = '22222222-2222-4222-8222-555555555555';
const L_CLOSED = '22222222-2222-4222-8222-666666666666';
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

const ctx = { tenantId: TENANT, tenantClientId: 'owner-1', propertyIds: ['prop-1', 'prop-2'], userId: 'user-owner' };

function lease(id: string, over: Row = {}): Row {
  return {
    id,
    tenant_id: TENANT,
    property_id: 'prop-1',
    lease_number: `BL-${id.slice(-3)}`,
    status: 'ACTIVE',
    lease_type: 'HABITATION',
    renewal_mode: 'TACIT',
    start_date: day('2025-07-01'),
    end_date: day('2027-06-30'),
    duration_months: null,
    renewal_term_months: null,
    landlord_notice_months: 3,
    tenant_notice_months: null,
    owner_instruction: null,
    owner_instruction_end_date: null,
    owner_instruction_at: null,
    owner_instruction_note: null,
    auto_renewal_blocked_reason: null,
    keys_returned_at: null,
    closed_at: null,
    primary_renter_client_id: 'client-1',
    property: { id: 'prop-1', title: 'Villa Cocody' },
    // Champs qui ne doivent jamais sortir.
    rent_amount: '250000',
    owner_client_id: 'owner-1',
    ...over
  };
}

const EXPECTED_KEYS = [
  'canInstruct',
  'daysRemaining',
  'endDate',
  'instruction',
  'leaseId',
  'leaseNumber',
  'noticeDeadline',
  'propertyTitle',
  'renewalMode',
  'renterName',
  'situation'
];

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(day('2027-01-31'));
  jest.clearAllMocks();
  db.leases = [lease(L1), lease(L2, { property_id: 'prop-2' })];
  db.cases = [];
  db.exits = [];
  db.notices = [];
  db.events = [];
  db.clients = [
    { id: 'client-1', tenantId: TENANT, details: null, user: { fullName: 'Awa Traoré', email: 'awa@example.test' } }
  ];
  db.contacts = [];
});

afterAll(() => jest.useRealTimers());

describe('listOwnerLeaseEndings', () => {
  it('rend une liste vide sans requête si le propriétaire n’a aucun bien', async () => {
    await expect(listOwnerLeaseEndings({ ...ctx, propertyIds: [] })).resolves.toEqual([]);
    expect(calls.leaseFindMany).not.toHaveBeenCalled();
  });

  it('respecte le périmètre : autre propriétaire, autre agence et bail clos sont absents', async () => {
    db.leases.push(
      lease(L_OTHER_OWNER, { property_id: 'prop-9' }),
      lease(L_OTHER_TENANT, { tenant_id: OTHER_TENANT }),
      lease(L_CLOSED, { closed_at: day('2027-01-10') })
    );
    const list = await listOwnerLeaseEndings(ctx);
    expect(list.map(l => l.leaseId).sort()).toEqual([L1, L2].sort());
    const where = calls.leaseFindMany.mock.calls[0][0];
    expect(where.tenant_id).toBe(TENANT);
    expect(where.property_id).toEqual({ in: ['prop-1', 'prop-2'] });
    expect(where.closed_at).toBeNull();
  });

  it('expose exactement les champs du contrat, sans champ interne', async () => {
    const [item] = await listOwnerLeaseEndings(ctx);
    expect(Object.keys(item).sort()).toEqual(EXPECTED_KEYS);
    const json = JSON.stringify(item);
    expect(json).not.toContain('250000');
    expect(json).not.toContain('awa@example.test');
    expect(json).not.toContain('client-1');
    expect(json).not.toContain('tenant_id');
  });

  it('calcule la situation, les jours restants et la date limite de congé', async () => {
    const [item] = await listOwnerLeaseEndings(ctx);
    expect(item).toMatchObject({
      leaseId: L1,
      endDate: '2027-06-30',
      daysRemaining: 150,
      renewalMode: 'TACIT',
      situation: 'TACIT_RENEWAL_PLANNED',
      noticeDeadline: '2027-03-30',
      instruction: null,
      canInstruct: true,
      renterName: 'Awa Traoré'
    });
  });

  it('trie par terme croissant', async () => {
    db.leases = [
      lease(L1, { end_date: day('2027-09-30') }),
      lease(L2, { end_date: day('2027-03-31') }),
      lease(L3, { end_date: day('2027-05-31') })
    ];
    expect((await listOwnerLeaseEndings(ctx)).map(l => l.leaseId)).toEqual([L2, L3, L1]);
  });

  it('applique la fenêtre de 12 mois et laisse les baux sans terme de côté', async () => {
    db.leases = [
      lease(L1, { end_date: day('2028-03-01') }),
      lease(L2, { end_date: null }),
      lease(L3, { end_date: day('2028-01-31') })
    ];
    expect((await listOwnerLeaseEndings(ctx)).map(l => l.leaseId)).toEqual([L3]);
  });

  it('garde un bail terminé depuis moins de 12 mois (régularisation) et écarte le plus ancien', async () => {
    db.leases = [
      lease(L1, { status: 'ENDED', end_date: day('2026-12-01') }),
      lease(L2, { status: 'ENDED', end_date: day('2025-12-01') })
    ];
    const list = await listOwnerLeaseEndings(ctx);
    expect(list.map(l => l.leaseId)).toEqual([L1]);
    expect(list[0]).toMatchObject({ situation: 'HOLDING_OVER', canInstruct: false });
  });

  it('n’autorise pas l’instruction quand le terme est passé ou qu’un dossier est ouvert', async () => {
    db.leases = [lease(L1, { end_date: day('2027-01-15') }), lease(L2, { property_id: 'prop-2' })];
    db.cases = [{ tenantId: TENANT, leaseId: L2, status: 'OPEN' }];
    const list = await listOwnerLeaseEndings(ctx);
    const byId = Object.fromEntries(list.map(l => [l.leaseId, l]));
    expect(byId[L1]).toMatchObject({ situation: 'OVERDUE', canInstruct: false });
    expect(byId[L2]).toMatchObject({ situation: 'IN_LITIGATION', canInstruct: false });
  });

  it('n’autorise pas l’instruction pendant un congé en cours', async () => {
    db.notices = [
      {
        id: 'n1',
        tenantId: TENANT,
        leaseId: L1,
        kind: 'LANDLORD_NOTICE',
        status: 'NOTIFIED',
        effectiveDate: day('2027-06-30'),
        respondsToNoticeId: null
      }
    ];
    const [item] = await listOwnerLeaseEndings(ctx);
    expect(item).toMatchObject({ situation: 'NOTICE_IN_PROGRESS', canInstruct: false });
  });

  it('rend l’instruction du terme actuel et ferme la saisie', async () => {
    db.leases = [
      lease(L1, {
        owner_instruction: 'RENEW',
        owner_instruction_end_date: day('2027-06-30'),
        owner_instruction_at: new Date('2027-01-20T09:00:00.000Z'),
        owner_instruction_note: 'Je souhaite renouveler.'
      })
    ];
    const [item] = await listOwnerLeaseEndings(ctx);
    expect(item.instruction).toEqual({
      value: 'RENEW',
      at: '2027-01-20T09:00:00.000Z',
      note: 'Je souhaite renouveler.'
    });
    expect(item.canInstruct).toBe(false);
  });

  it('ignore l’instruction d’un ancien terme : rien n’est rendu et la saisie est rouverte', async () => {
    db.leases = [
      lease(L1, {
        owner_instruction: 'REPOSSESS',
        owner_instruction_end_date: day('2026-06-30'),
        owner_instruction_at: new Date('2026-02-01T09:00:00.000Z')
      })
    ];
    const [item] = await listOwnerLeaseEndings(ctx);
    expect(item.instruction).toBeNull();
    expect(item.canInstruct).toBe(true);
    expect(item.situation).toBe('TACIT_RENEWAL_PLANNED');
  });

  it('retire la reconduction planifiée quand l’instruction du terme est REPOSSESS', async () => {
    db.leases = [
      lease(L1, {
        owner_instruction: 'REPOSSESS',
        owner_instruction_end_date: day('2027-06-30'),
        owner_instruction_at: new Date()
      })
    ];
    const [item] = await listOwnerLeaseEndings(ctx);
    expect(item.situation).toBe('UPCOMING');
  });

  it('résout le nom du locataire : compte, fiche CRM, sinon « Locataire »', async () => {
    db.leases = [
      lease(L1, { primary_renter_client_id: 'client-1' }),
      lease(L2, { property_id: 'prop-2', primary_renter_client_id: 'client-2' }),
      lease(L3, { primary_renter_client_id: 'client-3' })
    ];
    db.clients.push(
      { id: 'client-2', tenantId: TENANT, details: { crmContactId: 'crm-1' }, user: null },
      { id: 'client-3', tenantId: TENANT, details: null, user: null }
    );
    db.contacts = [{ id: 'crm-1', tenantId: TENANT, firstName: 'Moussa', lastName: 'Koné', legalName: null }];
    const names = Object.fromEntries((await listOwnerLeaseEndings(ctx)).map(l => [l.leaseId, l.renterName]));
    expect(names).toEqual({ [L1]: 'Awa Traoré', [L2]: 'Moussa Koné', [L3]: 'Locataire' });
    expect(JSON.stringify(names)).not.toContain('@');
  });

  it('rassemble les faits en lot : une requête par nature, quel que soit le nombre de baux', async () => {
    db.leases = [
      lease(L1),
      lease(L2, { property_id: 'prop-2', primary_renter_client_id: 'client-3' }),
      lease(L3, { primary_renter_client_id: 'client-3' })
    ];
    // Locataire sans compte : son nom vient d'une seule requête groupée, jamais une par bail.
    db.clients.push({ id: 'client-3', tenantId: TENANT, details: null, user: null });
    await listOwnerLeaseEndings(ctx);
    for (const spy of [
      calls.caseFindMany,
      calls.exitFindMany,
      calls.noticeFindMany,
      calls.eventFindMany,
      calls.clientFindMany
    ]) {
      expect(spy).toHaveBeenCalledTimes(1);
    }
    expect(calls.caseFindMany.mock.calls[0][0].where).toMatchObject({
      tenantId: TENANT,
      leaseId: { in: [L1, L2, L3] }
    });
  });
});

describe('submitOwnerInstruction', () => {
  it('enregistre l’instruction, journalise, notifie les gestionnaires et rend le bail relu', async () => {
    const result = await submitOwnerInstruction(ctx, L1, { value: 'REPOSSESS', note: 'Mon fils reprend le bien.' });

    const stored = db.leases.find(l => l.id === L1)!;
    expect(stored).toMatchObject({
      owner_instruction: 'REPOSSESS',
      owner_instruction_note: 'Mon fils reprend le bien.'
    });
    expect(stored.owner_instruction_end_date).toEqual(day('2027-06-30'));
    expect(stored.owner_instruction_at).toBeInstanceOf(Date);

    const where = calls.updateMany.mock.calls[0][0].where;
    expect(where).toMatchObject({
      id: L1,
      tenant_id: TENANT,
      property_id: { in: ['prop-1', 'prop-2'] },
      closed_at: null
    });

    // Journal dans la transaction de l'écriture : clé dédiée, sans note libre ni nom.
    expect(recordAuditEvent).toHaveBeenCalledTimes(1);
    const [tx, entry] = (recordAuditEvent as jest.Mock).mock.calls[0];
    expect(tx).toBe(jest.requireMock('../../src/utils/database').prisma);
    expect(entry).toMatchObject({
      tenantId: TENANT,
      actionKey: 'OWNER_INSTRUCTION_GIVEN',
      entityType: 'RENTAL_LEASE',
      entityId: L1,
      actorUserId: 'user-owner',
      actorType: 'PORTAL',
      payload: { value: 'REPOSSESS', endDate: '2027-06-30' }
    });
    expect(entry.actionKey).not.toBe('RENTAL_LEASE_UPDATED');
    expect(entry.payload).not.toHaveProperty('event');
    expect(JSON.stringify(entry.payload)).not.toMatch(/Mon fils|leaseNumber|BL-/);
    expect(notifyLeaseManagers).toHaveBeenCalledWith(
      expect.objectContaining({
        key: 'OWNER_INSTRUCTION_RECEIVED',
        relatedEntity: { type: 'RentalLease', id: L1 },
        leaseId: L1,
        tenantId: TENANT,
        title: 'Instruction du propriétaire reçue'
      })
    );

    expect(Object.keys(result).sort()).toEqual(EXPECTED_KEYS);
    expect(result.instruction).toMatchObject({ value: 'REPOSSESS', note: 'Mon fils reprend le bien.' });
    expect(result.canInstruct).toBe(false);
    expect(result.situation).toBe('UPCOMING');
  });

  it('accepte une note absente ou nulle', async () => {
    const result = await submitOwnerInstruction(ctx, L1, { value: 'AGENCY_DECIDES', note: null });
    expect(result.instruction).toMatchObject({ value: 'AGENCY_DECIDES', note: null });
  });

  it.each([
    ['un bien d’un autre propriétaire', L_OTHER_OWNER, { property_id: 'prop-9' }],
    ['une autre agence', L_OTHER_TENANT, { tenant_id: OTHER_TENANT }]
  ])('répond « Bail introuvable. » pour %s', async (_label, id, over) => {
    db.leases.push(lease(id, over));
    await expect(submitOwnerInstruction(ctx, id, { value: 'RENEW' })).rejects.toMatchObject({
      statusCode: 404,
      message: 'Bail introuvable.'
    });
    expect(calls.updateMany).not.toHaveBeenCalled();
  });

  it('répond « Bail introuvable. » pour un identifiant mal formé, inexistant ou sans bien', async () => {
    for (const id of ['pas-un-guid', '../etc', '22222222-2222-4222-8222-999999999999']) {
      await expect(submitOwnerInstruction(ctx, id, { value: 'RENEW' })).rejects.toMatchObject({
        statusCode: 404,
        message: 'Bail introuvable.'
      });
    }
    await expect(submitOwnerInstruction({ ...ctx, propertyIds: [] }, L1, { value: 'RENEW' })).rejects.toMatchObject({
      statusCode: 404
    });
  });

  it('refuse (409) une seconde instruction pour le même terme', async () => {
    await submitOwnerInstruction(ctx, L1, { value: 'RENEW' });
    await expect(submitOwnerInstruction(ctx, L1, { value: 'REPOSSESS' })).rejects.toMatchObject({
      statusCode: 409,
      message: 'Une instruction a déjà été donnée pour ce terme.'
    });
    expect(db.leases.find(l => l.id === L1)!.owner_instruction).toBe('RENEW');
  });

  it('accepte une instruction pour un nouveau terme après une instruction de l’ancien', async () => {
    db.leases = [
      lease(L1, {
        owner_instruction: 'REPOSSESS',
        owner_instruction_end_date: day('2026-06-30'),
        owner_instruction_at: new Date()
      })
    ];
    const result = await submitOwnerInstruction(ctx, L1, { value: 'RENEW' });
    expect(result.instruction?.value).toBe('RENEW');
    expect(db.leases[0].owner_instruction_end_date).toEqual(day('2027-06-30'));
  });

  it('refuse (409) quand l’écriture conditionnelle ne touche aucune ligne (course)', async () => {
    const { prisma } = jest.requireMock('../../src/utils/database');
    prisma.rentalLease.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(submitOwnerInstruction(ctx, L1, { value: 'RENEW' })).rejects.toMatchObject({
      statusCode: 409,
      message: 'Une instruction a déjà été donnée pour ce terme.'
    });
    expect(notifyLeaseManagers).not.toHaveBeenCalled();
    expect(recordAuditEvent).not.toHaveBeenCalled();
  });

  it('refuse (409) quand le terme est passé', async () => {
    db.leases = [lease(L1, { end_date: day('2027-01-15') })];
    await expect(submitOwnerInstruction(ctx, L1, { value: 'RENEW' })).rejects.toMatchObject({ statusCode: 409 });
    expect(calls.updateMany).not.toHaveBeenCalled();
  });

  it('refuse (409) quand le bail n’est ni actif ni suspendu', async () => {
    db.leases = [lease(L1, { status: 'ENDED' })];
    await expect(submitOwnerInstruction(ctx, L1, { value: 'RENEW' })).rejects.toMatchObject({ statusCode: 409 });
    db.leases = [lease(L1, { status: 'SUSPENDED' })];
    await expect(submitOwnerInstruction(ctx, L1, { value: 'RENEW' })).resolves.toMatchObject({ leaseId: L1 });
  });

  it('refuse (409 LEASE_CLOSED) sur un bail clos', async () => {
    db.leases = [lease(L1, { closed_at: day('2027-01-10') })];
    await expect(submitOwnerInstruction(ctx, L1, { value: 'RENEW' })).rejects.toMatchObject({
      statusCode: 409,
      code: 'LEASE_CLOSED'
    });
    // La garde passe AVANT toute écriture : ni écriture, ni trace, ni notification.
    expect(calls.updateMany).not.toHaveBeenCalled();
    expect(recordAuditEvent).not.toHaveBeenCalled();
    expect(notifyLeaseManagers).not.toHaveBeenCalled();
  });

  it('refuse (400) une valeur inconnue, un champ inconnu ou une note trop longue', async () => {
    for (const body of [
      { value: 'SELL' },
      { value: 'RENEW', extra: 1 },
      { value: 'RENEW', note: 'x'.repeat(1001) },
      {},
      null
    ]) {
      await expect(submitOwnerInstruction(ctx, L1, body)).rejects.toMatchObject({ name: 'ZodError' });
    }
    expect(calls.updateMany).not.toHaveBeenCalled();
  });

  it('n’annule pas l’instruction quand la notification échoue', async () => {
    (notifyLeaseManagers as jest.Mock).mockRejectedValueOnce(new Error('boom'));
    const result = await submitOwnerInstruction(ctx, L1, { value: 'RENEW' });
    expect(result.instruction?.value).toBe('RENEW');
    expect(db.leases.find(l => l.id === L1)!.owner_instruction).toBe('RENEW');
    expect(logger.error).toHaveBeenCalled();
  });

  it('sans trace d’audit, pas d’instruction : l’échec du journal annule l’écriture (même transaction)', async () => {
    (recordAuditEvent as jest.Mock).mockRejectedValueOnce(new Error('audit'));
    await expect(submitOwnerInstruction(ctx, L1, { value: 'RENEW' })).rejects.toThrow('audit');
    expect(db.leases.find(l => l.id === L1)!.owner_instruction).toBeNull();
    expect(notifyLeaseManagers).not.toHaveBeenCalled();
  });
});
