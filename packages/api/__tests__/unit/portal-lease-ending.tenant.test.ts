/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Portail locataire, fin de bail (spec 053, lot 7, contracts.md §10.1) : lecture et dépôt du préavis.
 * Prisma est une petite base en mémoire ; les services des congés, la génération de documents,
 * le dépôt de pièces et la notification sont simulés.
 */
import { AppError } from '../../src/middleware/error-middleware';

type Row = Record<string, any>;

const TENANT = 'agence-1';
const CLIENT = 'client-1';
const LEASE = '11111111-1111-4111-8111-000000000001';
const OTHER_LEASE = '11111111-1111-4111-8111-000000000002';
const USER = 'user-1';

const db: { leases: Row[]; notices: Row[]; docs: Row[]; exits: Row[]; inspections: Row[] } = {
  leases: [],
  notices: [],
  docs: [],
  exits: [],
  inspections: []
};

function matches(row: Row, where: Row | undefined): boolean {
  for (const [key, cond] of Object.entries(where ?? {})) {
    if (cond !== null && typeof cond === 'object' && !(cond instanceof Date)) {
      if ('in' in cond && !(cond.in as unknown[]).includes(row[key])) return false;
      if ('not' in cond && row[key] === cond.not) return false;
      continue;
    }
    if ((row[key] ?? null) !== cond) return false;
  }
  return true;
}

const updateMany = jest.fn(async (args: any) => {
  const found = db.notices.filter(n => matches(n, args.where));
  found.forEach(n => Object.assign(n, args.data));
  return { count: found.length };
});
const docUpdateMany = jest.fn(async (args: any) => {
  const found = db.docs.filter(d => matches(d, args.where));
  found.forEach(d => Object.assign(d, args.data));
  return { count: found.length };
});

jest.mock('../../src/utils/database', () => ({
  prisma: {
    rentalLease: {
      findFirst: jest.fn(async (args: any) => {
        const w = args.where;
        const lease = db.leases.find(
          l =>
            l.id === w.id &&
            l.tenant_id === w.tenant_id &&
            // `assertLeaseWritable` relit le bail sans filtre de locataire (ni `OR`).
            (!w.OR ||
              w.OR.some(
                (c: any) =>
                  (c.primary_renter_client_id && l.primary_renter_client_id === c.primary_renter_client_id) ||
                  (c.coRenters &&
                    (l.coRenters ?? []).some((r: any) => r.renter_client_id === c.coRenters.some.renter_client_id))
              ))
        );
        if (!lease) return null;
        // Lecture de la garde : seule la clôture est sélectionnée.
        if (args.select?.closed_at && Object.keys(args.select).length === 1)
          return { closed_at: lease.closed_at ?? null };
        return lease;
      })
    },
    leaseNotice: {
      findMany: jest.fn(async (args: any) =>
        db.notices
          .filter(n => {
            const { status, NOT, ...rest } = args.where;
            if (status?.not && n.status === status.not) return false;
            // Retrait technique : retiré sans avoir jamais été notifié.
            if (NOT && n.status === NOT.status && (n.notifiedAt ?? null) === NOT.notifiedAt) return false;
            return matches(n, rest);
          })
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      ),
      findFirst: jest.fn(async (args: any) => db.notices.find(n => matches(n, args.where)) ?? null),
      updateMany: (a: any) => updateMany(a)
    },
    leaseExit: {
      findFirst: jest.fn(async (args: any) => {
        const { status, ...rest } = args.where;
        return db.exits.find(e => matches(e, rest) && e.status !== status?.not) ?? null;
      })
    },
    leaseInspection: {
      findFirst: jest.fn(async (args: any) => db.inspections.find(i => matches(i, args.where)) ?? null)
    },
    rentalDocument: {
      findMany: jest.fn(async (args: any) => {
        const { notice_id, ...rest } = args.where;
        return db.docs
          .filter(d => matches(d, rest) && (!notice_id || notice_id.in.includes(d.notice_id)))
          .map(d => ({ id: d.id, notice_id: d.notice_id ?? null, exit_id: d.exit_id ?? null }));
      }),
      updateMany: (a: any) => docUpdateMany(a)
    }
  }
}));

const createLeaseNotice = jest.fn();
const notifyNotice = jest.fn();
const withdrawNotice = jest.fn();
jest.mock('../../src/services/lease-notices-service', () => ({
  createLeaseNotice: (...a: any[]) => createLeaseNotice(...a),
  notifyNotice: (...a: any[]) => notifyNotice(...a),
  withdrawNotice: (...a: any[]) => withdrawNotice(...a)
}));

const generateLeaseEndingDocument = jest.fn();
jest.mock('../../src/lib/lease-endings/documents/generate', () => ({
  generateLeaseEndingDocument: (...a: any[]) => generateLeaseEndingDocument(...a)
}));

const uploadLeaseAttachment = jest.fn();
jest.mock('../../src/lib/lease-endings/attachments', () => ({
  ATTACHMENT_ALLOWED_KINDS: ['pdf', 'doc', 'docx', 'jpg', 'png', 'tiff'],
  uploadLeaseAttachment: (...a: any[]) => uploadLeaseAttachment(...a)
}));

jest.mock('../../src/lib/lease-endings/settings', () => {
  const actual = jest.requireActual('../../src/lib/lease-endings/settings');
  return {
    ...actual,
    getLeaseEndingSettings: jest.fn(async () => ({ settings: actual.cloneDefaultSettings(), isDefault: true }))
  };
});

const notifyManagers = jest.fn();
jest.mock('../../src/lib/lease-endings/manager-notify', () => {
  const actual = jest.requireActual('../../src/lib/lease-endings/manager-notify');
  return { ...actual, notifyLeaseManagers: (...a: any[]) => notifyManagers(...a) };
});

const recordAuditEvent = jest.fn();
jest.mock('../../src/services/audit-service', () => ({
  recordAuditEvent: (...a: any[]) => recordAuditEvent(...a)
}));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import {
  getTenantLeaseEnding,
  parseTenantNoticePayload,
  submitTenantNotice
} from '../../src/lib/lease-endings/portal/tenant-lease-ending';
import { logger } from '../../src/utils/logger';

const ctx = (over: Partial<any> = {}) => ({
  tenantId: TENANT,
  tenantClientId: CLIENT,
  leaseId: LEASE,
  userId: USER,
  readOnly: false,
  ...over
});

const NOTICE_KEYS = [
  'acknowledgment',
  'effectiveDate',
  'id',
  'isLate',
  'kind',
  'receivedAt',
  'requestedEffectiveDate',
  'status'
];
const EXIT_KEYS = ['depositRefundDeadline', 'endCertificate', 'exitInspectionAt', 'keysReturnedAt', 'status'];
const TOP_KEYS = [
  'canSubmitNotice',
  'endDate',
  'exit',
  'latestNoticeDateForEnd',
  'notices',
  'readOnly',
  'renewalMode',
  'tenantNoticeMonths'
];

const FUTURE_END = new Date(Date.UTC(2027, 11, 31));

function seedLease(over: Row = {}) {
  db.leases.push({
    id: LEASE,
    tenant_id: TENANT,
    primary_renter_client_id: CLIENT,
    coRenters: [],
    status: 'ACTIVE',
    closed_at: null,
    end_date: FUTURE_END,
    renewal_mode: 'TACIT',
    lease_type: 'HABITATION',
    lease_number: 'BAIL-001',
    landlord_notice_months: null,
    tenant_notice_months: null,
    ...over
  });
}

function notice(over: Row = {}): Row {
  return {
    id: '22222222-2222-4222-8222-000000000001',
    tenantId: TENANT,
    leaseId: LEASE,
    kind: 'TENANT_NOTICE',
    status: 'NOTIFIED',
    requestedEffectiveDate: new Date(Date.UTC(2027, 5, 30)),
    effectiveDate: new Date(Date.UTC(2027, 5, 30)),
    isLate: false,
    receivedAt: new Date(Date.UTC(2027, 0, 5)),
    notifiedAt: new Date('2027-01-05T10:00:00Z'),
    createdAt: new Date('2027-01-05T10:00:00Z'),
    reasonDetails: 'secret',
    warnings: [],
    ...over
  };
}

function doc(over: Row = {}): Row {
  return {
    id: '33333333-3333-4333-8333-000000000001',
    tenant_id: TENANT,
    lease_id: LEASE,
    origin: 'GENERATED',
    status: 'FINAL',
    visible_to_tenant: true,
    generated_doc_type: 'TENANT_NOTICE_ACKNOWLEDGMENT',
    notice_id: '22222222-2222-4222-8222-000000000001',
    created_at: new Date(),
    ...over
  };
}

beforeEach(() => {
  db.leases = [];
  db.notices = [];
  db.docs = [];
  db.exits = [];
  db.inspections = [];
  jest.clearAllMocks();
  seedLease();
});

describe('getTenantLeaseEnding', () => {
  it('rend exactement les clés du contrat, sans champ interne', async () => {
    db.notices.push(notice());
    db.docs.push(doc());
    db.exits.push({
      id: 'exit-1',
      tenantId: TENANT,
      leaseId: LEASE,
      status: 'OPEN',
      keysReturnedAt: new Date('2027-07-01T09:00:00Z'),
      depositRefundDeadline: new Date(Date.UTC(2027, 7, 1)),
      openedAt: new Date(),
      finalStatement: { secret: true }
    });
    db.inspections.push({
      tenantId: TENANT,
      leaseId: LEASE,
      type: 'EXIT',
      inspectionDate: new Date('2027-06-30T08:00:00Z')
    });
    db.docs.push(
      doc({
        id: '33333333-3333-4333-8333-000000000002',
        generated_doc_type: 'LEASE_END_CERTIFICATE',
        notice_id: null,
        exit_id: 'exit-1'
      })
    );
    const res: any = await getTenantLeaseEnding(ctx());
    expect(Object.keys(res).sort()).toEqual(TOP_KEYS);
    expect(Object.keys(res.notices[0]).sort()).toEqual(NOTICE_KEYS);
    expect(Object.keys(res.exit).sort()).toEqual(EXIT_KEYS);
    expect(res.endDate).toBe('2027-12-31');
    expect(res.tenantNoticeMonths).toBe(3);
    expect(res.latestNoticeDateForEnd).toBe('2027-09-30');
    expect(res.notices[0].acknowledgment).toEqual({
      documentId: '33333333-3333-4333-8333-000000000001',
      downloadPath: '/portal/tenant/lease-ending/documents/33333333-3333-4333-8333-000000000001/download'
    });
    expect(res.exit.exitInspectionAt).toBe('2027-06-30T08:00:00.000Z');
    expect(res.exit.depositRefundDeadline).toBe('2027-08-01');
    expect(res.exit.endCertificate.documentId).toBe('33333333-3333-4333-8333-000000000002');
    expect(res.canSubmitNotice).toBe(false);
    expect(JSON.stringify(res)).not.toMatch(/secret|reasonDetails|warnings|file_path|uploads/);
  });

  it('autorise le dépôt sans préavis en cours et prend le délai du bail quand il dépasse le minimum légal', async () => {
    db.leases[0]!.tenant_notice_months = 5;
    const res = await getTenantLeaseEnding(ctx());
    expect(res.canSubmitNotice).toBe(true);
    expect(res.readOnly).toBe(false);
    expect(res.tenantNoticeMonths).toBe(5);
    expect(res.latestNoticeDateForEnd).toBe('2027-07-31');
    expect(res.notices).toEqual([]);
    expect(res.exit).toBeNull();
  });

  it('applique le minimum légal comme le serveur : un délai de bail de 1 mois en habitation vaut 3 mois', async () => {
    db.leases[0]!.tenant_notice_months = 1;
    const res = await getTenantLeaseEnding(ctx());
    expect(res.tenantNoticeMonths).toBe(3);
    expect(res.latestNoticeDateForEnd).toBe('2027-09-30');
  });

  it('sans délai au bail, prend le délai des réglages d’agence, au moins le minimum légal', async () => {
    db.leases[0]!.lease_type = 'PROFESSIONAL';
    db.leases[0]!.tenant_notice_months = null;
    const res = await getTenantLeaseEnding(ctx());
    // Professionnel : aucun minimum légal pour le locataire, réglage d'agence par défaut.
    expect(res.tenantNoticeMonths).toBe(
      jest.requireActual('../../src/lib/lease-endings/settings').cloneDefaultSettings().noticeMonths.PROFESSIONAL.tenant
    );
  });

  it('readOnly : portail en lecture seule ou bail clos', async () => {
    expect((await getTenantLeaseEnding(ctx())).readOnly).toBe(false);
    expect((await getTenantLeaseEnding(ctx({ readOnly: true }))).readOnly).toBe(true);
    db.leases[0]!.closed_at = new Date();
    const closed = await getTenantLeaseEnding(ctx());
    expect(closed.readOnly).toBe(true);
    expect(closed.canSubmitNotice).toBe(false);
  });

  it('ne liste pas un dépôt non abouti (retrait technique, jamais notifié), mais liste un retrait de l’agence', async () => {
    db.notices.push(
      notice({
        id: '22222222-2222-4222-8222-0000000000f1',
        status: 'WITHDRAWN',
        notifiedAt: null,
        withdrawnReason: 'Dépôt au portail non abouti.'
      }),
      notice({ id: '22222222-2222-4222-8222-0000000000f2', status: 'WITHDRAWN' })
    );
    const res = await getTenantLeaseEnding(ctx());
    expect(res.notices.map(n => n.id)).toEqual(['22222222-2222-4222-8222-0000000000f2']);
  });

  it('sans terme, pas de date limite', async () => {
    db.leases[0]!.end_date = null;
    const res = await getTenantLeaseEnding(ctx());
    expect(res.endDate).toBeNull();
    expect(res.latestNoticeDateForEnd).toBeNull();
  });

  it('colocataire accepté ; autre locataire ou autre agence = 404', async () => {
    db.leases[0]!.primary_renter_client_id = 'autre';
    await expect(getTenantLeaseEnding(ctx())).rejects.toMatchObject({ statusCode: 404, message: 'Bail introuvable.' });
    db.leases[0]!.coRenters = [{ renter_client_id: CLIENT }];
    await expect(getTenantLeaseEnding(ctx())).resolves.toBeDefined();
    await expect(getTenantLeaseEnding(ctx({ tenantId: 'autre-agence' }))).rejects.toMatchObject({ statusCode: 404 });
    await expect(getTenantLeaseEnding(ctx({ leaseId: OTHER_LEASE }))).rejects.toMatchObject({ statusCode: 404 });
  });

  it('bail terminé ou clos : servi, dépôt impossible, attestation présente', async () => {
    db.leases[0]!.status = 'ENDED';
    db.leases[0]!.closed_at = new Date();
    db.exits.push({
      id: 'exit-1',
      tenantId: TENANT,
      leaseId: LEASE,
      status: 'COMPLETED',
      keysReturnedAt: null,
      depositRefundDeadline: null,
      openedAt: new Date()
    });
    db.docs.push(
      doc({
        id: '33333333-3333-4333-8333-000000000009',
        generated_doc_type: 'LEASE_END_CERTIFICATE',
        notice_id: null,
        exit_id: 'exit-1'
      })
    );
    const res = await getTenantLeaseEnding(ctx({ readOnly: true }));
    expect(res.canSubmitNotice).toBe(false);
    expect(res.exit?.status).toBe('COMPLETED');
    expect(res.exit?.endCertificate?.documentId).toBe('33333333-3333-4333-8333-000000000009');
  });

  it('écarte brouillons, sortie annulée et documents non visibles, brouillons ou déposés', async () => {
    db.notices.push(notice({ status: 'DRAFT' }));
    db.notices.push(notice({ id: '22222222-2222-4222-8222-000000000003', status: 'WITHDRAWN' }));
    db.docs.push(doc({ id: 'd-hidden', visible_to_tenant: false, notice_id: '22222222-2222-4222-8222-000000000003' }));
    db.docs.push(doc({ id: 'd-draft', status: 'DRAFT', notice_id: '22222222-2222-4222-8222-000000000003' }));
    db.docs.push(doc({ id: 'd-up', origin: 'UPLOADED', notice_id: '22222222-2222-4222-8222-000000000003' }));
    db.exits.push({ id: 'e', tenantId: TENANT, leaseId: LEASE, status: 'CANCELED', openedAt: new Date() });
    const res = await getTenantLeaseEnding(ctx());
    expect(res.notices).toHaveLength(1);
    expect(res.notices[0]!.status).toBe('WITHDRAWN');
    expect(res.notices[0]!.acknowledgment).toBeNull();
    expect(res.exit).toBeNull();
    expect(res.canSubmitNotice).toBe(true);
  });
});

describe('parseTenantNoticePayload', () => {
  const ok = { requestedEffectiveDate: '2027-06-30', confirm: true };
  it('accepte une charge valide', () => {
    expect(parseTenantNoticePayload(JSON.stringify(ok))).toEqual(ok);
  });
  it.each([
    ['confirm absent', { requestedEffectiveDate: '2027-06-30' }],
    ['confirm faux', { ...ok, confirm: false }],
    ['champ inconnu', { ...ok, status: 'NOTIFIED' }],
    ['jour inexistant', { ...ok, requestedEffectiveDate: '2027-02-30' }],
    ['détail trop long', { ...ok, reasonDetails: 'x'.repeat(2001) }]
  ])('refuse : %s', (_label, body) => {
    expect(() => parseTenantNoticePayload(JSON.stringify(body))).toThrow();
  });
  it('refuse un texte absent ou un JSON invalide (400)', () => {
    expect(() => parseTenantNoticePayload(undefined)).toThrow(expect.objectContaining({ statusCode: 400 }));
    expect(() => parseTenantNoticePayload('{')).toThrow(expect.objectContaining({ statusCode: 400 }));
  });
});

describe('submitTenantNotice', () => {
  const NOTICE_ID = '22222222-2222-4222-8222-000000000010';
  const payload = JSON.stringify({ requestedEffectiveDate: '2027-12-31', confirm: true });
  let late = false;

  beforeEach(() => {
    late = false;
    createLeaseNotice.mockImplementation(async (_t: string, leaseId: string, input: any) => {
      db.notices.push({
        id: NOTICE_ID,
        tenantId: TENANT,
        leaseId,
        kind: input.kind,
        status: 'DRAFT',
        origin: 'AGENCY',
        requestedEffectiveDate: new Date(`${input.requestedEffectiveDate}T00:00:00Z`),
        effectiveDate: null,
        isLate: false,
        receivedAt: null,
        createdAt: new Date()
      });
      return { id: NOTICE_ID };
    });
    notifyNotice.mockImplementation(async (_t: string, id: string, input: any) => {
      const n = db.notices.find(x => x.id === id)!;
      Object.assign(n, {
        status: 'NOTIFIED',
        isLate: late,
        effectiveDate: late ? null : n.requestedEffectiveDate,
        receivedAt: new Date(`${input.receivedAt}T00:00:00Z`)
      });
      return { id };
    });
    generateLeaseEndingDocument.mockImplementation(async () => {
      db.docs.push(doc({ id: '33333333-3333-4333-8333-0000000000aa', notice_id: NOTICE_ID }));
      return { document: { id: '33333333-3333-4333-8333-0000000000aa' } };
    });
    withdrawNotice.mockResolvedValue({});
    notifyManagers.mockResolvedValue({ recipients: 1, notified: 1 });
  });

  it('nominal : origine portail, notifié, accusé généré, gestionnaires et audit', async () => {
    const res: any = await submitTenantNotice(ctx(), payload);
    expect(createLeaseNotice).toHaveBeenCalledWith(
      TENANT,
      LEASE,
      { kind: 'TENANT_NOTICE', reason: 'TENANT_DEPARTURE', reasonDetails: null, requestedEffectiveDate: '2027-12-31' },
      USER
    );
    expect(db.notices[0]!.origin).toBe('TENANT_PORTAL');
    const today = new Date().toISOString().slice(0, 10);
    expect(notifyNotice).toHaveBeenCalledWith(
      TENANT,
      NOTICE_ID,
      { deliveryMethod: 'PORTAL', sentAt: today, receivedAt: today },
      USER
    );
    expect(generateLeaseEndingDocument).toHaveBeenCalledWith(
      expect.objectContaining({ noticeId: NOTICE_ID, docType: 'TENANT_NOTICE_ACKNOWLEDGMENT', actorUserId: USER })
    );
    expect(Object.keys(res).sort()).toEqual(NOTICE_KEYS);
    expect(res.status).toBe('NOTIFIED');
    expect(res.effectiveDate).toBe('2027-12-31');
    expect(res.acknowledgment?.documentId).toBe('33333333-3333-4333-8333-0000000000aa');
    expect(notifyManagers).toHaveBeenCalledWith(
      expect.objectContaining({
        key: 'TENANT_NOTICE_RECEIVED',
        relatedEntity: { type: 'LeaseNotice', id: NOTICE_ID },
        leaseId: LEASE
      })
    );
    expect(notifyManagers.mock.calls[0][0].body).toContain('BAIL-001');
    expect(notifyManagers.mock.calls[0][0].body).toContain('2027-12-31');
    // Journal : clé dédiée, aucune donnée personnelle ni texte libre dans la charge utile.
    expect(recordAuditEvent).toHaveBeenCalledTimes(1);
    const [, entry] = recordAuditEvent.mock.calls[0]!;
    expect(entry).toMatchObject({
      actionKey: 'LEASE_NOTICE_SUBMITTED',
      entityType: 'RENTAL_LEASE',
      entityId: LEASE,
      actorType: 'PORTAL',
      tenantId: TENANT,
      payload: {
        noticeId: NOTICE_ID,
        status: 'NOTIFIED',
        isLate: false,
        requestedEffectiveDate: '2027-12-31',
        effectiveDate: '2027-12-31',
        origin: 'TENANT_PORTAL'
      }
    });
    expect(entry.actionKey).not.toBe('RENTAL_LEASE_UPDATED');
    expect(entry.payload).not.toHaveProperty('kind');
    expect(entry.payload).not.toHaveProperty('event');
    expect(JSON.stringify(entry.payload)).not.toMatch(/secret|reasonDetails|@/);
    expect(res).not.toHaveProperty('attachmentSaved');
    expect(withdrawNotice).not.toHaveBeenCalled();
  });

  it('journal d’audit en échec : le préavis reste déposé', async () => {
    recordAuditEvent.mockRejectedValueOnce(new Error('audit'));
    const res = await submitTenantNotice(ctx(), payload);
    expect(res.status).toBe('NOTIFIED');
    expect(withdrawNotice).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalled();
  });

  it('préavis tardif : enregistré avec isLate', async () => {
    late = true;
    const res = await submitTenantNotice(ctx(), payload);
    expect(res.isLate).toBe(true);
    expect(res.effectiveDate).toBeNull();
    expect(res.status).toBe('NOTIFIED');
  });

  it('doublon : 409 NOTICE_STATE, rien d’autre n’est fait', async () => {
    createLeaseNotice.mockRejectedValueOnce(
      new AppError('Un congé de même nature est déjà notifié.', 409, 'NOTICE_STATE')
    );
    await expect(submitTenantNotice(ctx(), payload)).rejects.toMatchObject({ statusCode: 409, code: 'NOTICE_STATE' });
    expect(notifyNotice).not.toHaveBeenCalled();
    expect(generateLeaseEndingDocument).not.toHaveBeenCalled();
  });

  it('bail clos : 409 LEASE_CLOSED', async () => {
    createLeaseNotice.mockRejectedValueOnce(new AppError('Ce bail est clos.', 409, 'LEASE_CLOSED'));
    await expect(submitTenantNotice(ctx(), payload)).rejects.toMatchObject({ statusCode: 409, code: 'LEASE_CLOSED' });
  });

  it('bail clos (closed_at) : 409 LEASE_CLOSED par la garde, AVANT toute écriture, pièce comprise', async () => {
    db.leases[0]!.closed_at = new Date('2027-01-10T00:00:00Z');
    const good = { buffer: Buffer.from('%PDF-1.4\n%test\n'), mimetype: 'application/pdf', originalname: 'a.pdf' };
    await expect(submitTenantNotice(ctx(), payload, good)).rejects.toMatchObject({
      statusCode: 409,
      code: 'LEASE_CLOSED'
    });
    for (const spy of [
      createLeaseNotice,
      notifyNotice,
      withdrawNotice,
      generateLeaseEndingDocument,
      uploadLeaseAttachment,
      updateMany,
      docUpdateMany,
      notifyManagers,
      recordAuditEvent
    ]) {
      expect(spy).not.toHaveBeenCalled();
    }
  });

  it('échec de la notification : brouillon retiré, erreur d’origine relancée', async () => {
    notifyNotice.mockRejectedValueOnce(new AppError('Doublon.', 409, 'NOTICE_STATE'));
    await expect(submitTenantNotice(ctx(), payload)).rejects.toMatchObject({ code: 'NOTICE_STATE' });
    // Le motif stocké passe par t() (texte français en test).
    expect(withdrawNotice).toHaveBeenCalledWith(TENANT, NOTICE_ID, { reason: 'Dépôt au portail non abouti.' }, USER);
    expect(generateLeaseEndingDocument).not.toHaveBeenCalled();
  });

  it('lecture seule ou bail non actif : 403 PORTAL_READ_ONLY avant toute écriture', async () => {
    await expect(submitTenantNotice(ctx({ readOnly: true }), payload)).rejects.toMatchObject({
      statusCode: 403,
      code: 'PORTAL_READ_ONLY'
    });
    db.leases[0]!.status = 'ENDED';
    await expect(submitTenantNotice(ctx(), payload)).rejects.toMatchObject({
      statusCode: 403,
      code: 'PORTAL_READ_ONLY'
    });
    expect(createLeaseNotice).not.toHaveBeenCalled();
  });

  it('autre locataire : 404 ; charge invalide : 400 sans écriture', async () => {
    await expect(
      submitTenantNotice(ctx(), JSON.stringify({ requestedEffectiveDate: '2027-12-31' }))
    ).rejects.toBeDefined();
    await expect(
      submitTenantNotice(ctx(), JSON.stringify({ requestedEffectiveDate: '2027-12-31', confirm: true, x: 1 }))
    ).rejects.toBeDefined();
    db.leases[0]!.primary_renter_client_id = 'autre';
    await expect(submitTenantNotice(ctx(), payload)).rejects.toMatchObject({ statusCode: 404 });
    expect(createLeaseNotice).not.toHaveBeenCalled();
  });

  it('échec de génération de l’accusé : congé créé, acknowledgment null', async () => {
    generateLeaseEndingDocument.mockRejectedValueOnce(new Error('rendu impossible'));
    const res = await submitTenantNotice(ctx(), payload);
    expect(res.status).toBe('NOTIFIED');
    expect(res.acknowledgment).toBeNull();
    expect(logger.error).toHaveBeenCalled();
    expect(withdrawNotice).not.toHaveBeenCalled();
  });

  it('notification des gestionnaires en échec : le congé reste', async () => {
    notifyManagers.mockRejectedValueOnce(new Error('boom'));
    const res = await submitTenantNotice(ctx(), payload);
    expect(res.status).toBe('NOTIFIED');
    expect(withdrawNotice).not.toHaveBeenCalled();
  });

  it('pièce jointe : type réel vérifié avant écriture, puis rattachée au congé', async () => {
    const bad = { buffer: Buffer.from('MZ pas un pdf'), mimetype: 'application/pdf', originalname: 'a.pdf' };
    await expect(submitTenantNotice(ctx(), payload, bad)).rejects.toMatchObject({ statusCode: 400 });
    expect(createLeaseNotice).not.toHaveBeenCalled();

    const good = { buffer: Buffer.from('%PDF-1.4\n%test\n'), mimetype: 'application/pdf', originalname: 'a.pdf' };
    uploadLeaseAttachment.mockResolvedValueOnce({ id: '44444444-4444-4444-8444-000000000001' });
    db.docs.push({
      id: '44444444-4444-4444-8444-000000000001',
      tenant_id: TENANT,
      lease_id: LEASE,
      origin: 'UPLOADED'
    });
    const withFile: any = await submitTenantNotice(ctx(), payload, good);
    expect(withFile.attachmentSaved).toBe(true);
    expect(recordAuditEvent.mock.calls[0]![1].payload.attachmentSaved).toBe(true);
    const args = uploadLeaseAttachment.mock.calls[0]!;
    expect(args[2]).toEqual({
      category: 'OTHER',
      title: 'Pièce jointe au préavis du locataire',
      visibleToTenant: false,
      visibleToOwner: false
    });
    expect(db.docs.find(d => d.id === '44444444-4444-4444-8444-000000000001')!.notice_id).toBe(NOTICE_ID);
  });

  const goodFile = { buffer: Buffer.from('%PDF-1.4\n%test\n'), mimetype: 'application/pdf', originalname: 'a.pdf' };

  it('pièce jointe non enregistrée : le préavis est déposé et la réponse dit attachmentSaved: false', async () => {
    uploadLeaseAttachment.mockRejectedValueOnce(new Error('disque plein'));
    const res: any = await submitTenantNotice(ctx(), payload, goodFile);
    expect(res.status).toBe('NOTIFIED');
    expect(res.attachmentSaved).toBe(false);
    expect(Object.keys(res).sort()).toEqual([...NOTICE_KEYS, 'attachmentSaved'].sort());
    expect(withdrawNotice).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalled();
  });

  it('pièce enregistrée mais non rattachée au préavis : attachmentSaved: false', async () => {
    uploadLeaseAttachment.mockResolvedValueOnce({ id: '44444444-4444-4444-8444-0000000000ff' });
    // aucune ligne de document correspondante : le rattachement ne touche rien
    const res: any = await submitTenantNotice(ctx(), payload, goodFile);
    expect(res.attachmentSaved).toBe(false);
  });

  it('sans pièce jointe, attachmentSaved est absent de la réponse', async () => {
    const res = await submitTenantNotice(ctx(), payload);
    expect(res).not.toHaveProperty('attachmentSaved');
  });
});
