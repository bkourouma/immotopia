/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Spec 053, lot 1 : service des baux.
 * - pièces de contentieux masquées sans RENTAL_LITIGATION_VIEW ;
 * - valeurs par défaut de fin de bail à la création (H2) ;
 * - fin posée à la main = résiliation (correction 2), bien libéré à la remise des clés (H4) ;
 * - bail clos en lecture seule ;
 * - filtres et tris de la liste des baux.
 */
const mockPrisma: any = {
  $transaction: jest.fn(),
  rentalLease: { findFirst: jest.fn(), findMany: jest.fn(async () => []), count: jest.fn(async () => 0) },
  leaseEvent: { count: jest.fn(async () => 0) },
  property: { findFirst: jest.fn() }
};
const tx: any = { rentalLease: { create: jest.fn(), update: jest.fn() } };

jest.mock('../../src/utils/database', () => ({
  prisma: new Proxy({}, { get: (_t, prop) => mockPrisma[prop as string] })
}));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn(), recordAuditEvent: jest.fn() }));
jest.mock('../../src/services/lot-registry-service', () => ({ syncLotActivationsTx: jest.fn() }));
jest.mock('../../src/services/email-service', () => ({ emailService: {} }));
jest.mock('../../src/services/email-notification-config-service', () => ({ getEmailNotificationConfig: jest.fn() }));
jest.mock('../../src/services/tenant-service', () => ({ getTenantById: jest.fn() }));
jest.mock('../../src/services/own-assets-barrier-service', () => ({ assertThirdPartyAllowedForTenant: jest.fn() }));
jest.mock('../../src/lib/subscription/enforcement', () => ({ getSubscriptionEnforcement: () => 'off' }));
jest.mock('../../src/services/subscription-v2-service', () => ({
  getEntitlements: jest.fn(async () => ({ ownAssetsOnly: false }))
}));
const updatePropertyStatus = jest.fn();
jest.mock('../../src/services/property-status-service', () => ({
  updatePropertyStatus: (...a: any[]) => updatePropertyStatus(...a),
  validateStatusTransition: () => ({ valid: true })
}));
jest.mock('../../src/services/rental-document-service', () => ({ toRentalDocumentDto: (d: any) => d }));
jest.mock('../../src/lib/signature/cancel', () => ({ cancelOpenRequestsForTarget: jest.fn() }));
jest.mock('../../src/lib/lease-lifecycle/period-overlap', () => ({ assertNoLeaseOverlapTx: jest.fn() }));
const terminateLease = jest.fn(async () => ({}));
jest.mock('../../src/lib/lease-lifecycle/service', () => ({
  repriceUnstartedInstallmentsTx: jest.fn(async () => 0),
  terminateLease: (...a: any[]) => (terminateLease as any)(...a)
}));

import {
  addCoRenter,
  createLease,
  deleteLease,
  getLeaseById,
  listLeases,
  removeCoRenter,
  updateLease,
  updateLeaseStatus
} from '../../src/services/rental-lease-service';
import { parseLeaseListExtras } from '../../src/lib/rental/lease-list-filters';

const TENANT = 'tenant-1';
const LEASE = 'lease-1';

const DOCS = [
  { id: 'doc-bail', legal_case_id: null, title: 'Contrat' },
  { id: 'doc-contentieux', legal_case_id: 'case-1', title: 'Assignation' }
];

/** Simule la relation `documents` d'un include Prisma : applique son `where`. */
function applyDocumentsWhere(include: any) {
  const where = include?.documents?.where;
  return DOCS.filter(d => !where || d.legal_case_id === where.legal_case_id);
}

const activeLease = {
  id: LEASE,
  tenant_id: TENANT,
  status: 'ACTIVE',
  closed_at: null,
  property_id: 'bien-1',
  start_date: new Date('2026-01-01T00:00:00.000Z'),
  end_date: null,
  rent_amount: 100000,
  service_charge_amount: 0
};

beforeEach(() => {
  jest.resetAllMocks();
  mockPrisma.$transaction.mockImplementation(async (cb: any) => cb(tx));
  mockPrisma.rentalLease.findMany.mockResolvedValue([]);
  mockPrisma.rentalLease.count.mockResolvedValue(0);
  mockPrisma.leaseEvent.count.mockResolvedValue(0);
  mockPrisma.rentalLease.findFirst.mockResolvedValue({ ...activeLease });
  terminateLease.mockResolvedValue({});
  tx.rentalLease.update.mockImplementation(async (args: any) => ({
    ...activeLease,
    documents: applyDocumentsWhere(args.include)
  }));
});

describe('pièces de contentieux dans le détail du bail', () => {
  beforeEach(() => {
    mockPrisma.rentalLease.findFirst.mockImplementation(async (args: any) => ({
      ...activeLease,
      primaryRenter: null,
      ownerClient: null,
      documents: applyDocumentsWhere(args.include)
    }));
  });

  it('getLeaseById sans le droit : la pièce de contentieux est absente', async () => {
    const lease: any = await getLeaseById(TENANT, LEASE);
    const args = mockPrisma.rentalLease.findFirst.mock.calls[0][0];
    expect(args.where).toEqual({ id: LEASE, tenant_id: TENANT });
    expect(args.include.documents.where).toEqual({ legal_case_id: null });
    expect(lease.documents.map((d: any) => d.id)).toEqual(['doc-bail']);
  });

  it('getLeaseById avec le droit : la pièce de contentieux est présente', async () => {
    const lease: any = await getLeaseById(TENANT, LEASE, true);
    const args = mockPrisma.rentalLease.findFirst.mock.calls[0][0];
    expect(args.include.documents.where).toBeUndefined();
    expect(lease.documents.map((d: any) => d.id)).toEqual(['doc-bail', 'doc-contentieux']);
  });

  it('getLeaseById garde les colonnes scalaires (include, jamais select)', async () => {
    await getLeaseById(TENANT, LEASE);
    const args = mockPrisma.rentalLease.findFirst.mock.calls[0][0];
    expect(args.select).toBeUndefined();
    expect(args.include).toBeDefined();
  });

  it.each([
    ['updateLease', (canView: boolean) => updateLease(TENANT, LEASE, { notes: 'x' } as any, 'u', canView)],
    ['updateLeaseStatus', (canView: boolean) => updateLeaseStatus(TENANT, LEASE, 'SUSPENDED' as any, 'u', canView)]
  ])('%s filtre les pièces de contentieux selon le droit', async (_name, call) => {
    const sans: any = await call(false);
    expect(tx.rentalLease.update.mock.calls[0][0].include.documents).toEqual({ where: { legal_case_id: null } });
    expect(sans.documents.map((d: any) => d.id)).toEqual(['doc-bail']);

    tx.rentalLease.update.mockClear();
    const avec: any = await call(true);
    expect(tx.rentalLease.update.mock.calls[0][0].include.documents).toEqual({ where: undefined });
    expect(avec.documents.map((d: any) => d.id)).toEqual(['doc-bail', 'doc-contentieux']);
  });
});

describe('createLease : valeurs par défaut de fin de bail (H2)', () => {
  function input(over: Record<string, unknown> = {}): any {
    return {
      propertyId: 'bien-1',
      leaseNumber: 'BAIL-2026-0001',
      startDate: new Date('2026-01-01T00:00:00.000Z'),
      endDate: new Date('2026-12-31T00:00:00.000Z'),
      dueDayOfMonth: 1,
      rentAmount: 900000,
      primaryRenterClientId: 'client-loc',
      ...over
    };
  }
  beforeEach(() => {
    mockPrisma.rentalLease.findFirst.mockResolvedValue(null);
    mockPrisma.tenantClient = { findFirst: jest.fn(async () => ({ id: 'client-loc' })) };
    tx.rentalLease.create.mockImplementation(async (args: any) => ({
      id: LEASE,
      lease_number: 'BAIL-2026-0001',
      documents: applyDocumentsWhere(args.include)
    }));
  });
  const withProperty = (propertyType: string | null) =>
    mockPrisma.property.findFirst.mockResolvedValue({
      id: 'bien-1',
      tenantId: TENANT,
      status: 'AVAILABLE',
      propertyType,
      transactionModes: ['RENTAL']
    });

  it('habitation : HABITATION, reconduction tacite, durée en mois', async () => {
    withProperty('APPARTEMENT');
    await createLease(TENANT, input(), 'u');
    const data = tx.rentalLease.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ lease_type: 'HABITATION', renewal_mode: 'TACIT', duration_months: 12 });
  });

  it.each(['BUREAU', 'BOUTIQUE_COMMERCIAL', 'ENTREPOT_INDUSTRIEL'])(
    '%s : PROFESSIONAL, accord exprès',
    async propertyType => {
      withProperty(propertyType);
      await createLease(TENANT, input(), 'u');
      const data = tx.rentalLease.create.mock.calls[0][0].data;
      expect(data).toMatchObject({ lease_type: 'PROFESSIONAL', renewal_mode: 'EXPRESS_AGREEMENT' });
    }
  );

  it('sans date de fin : durée indéterminée (null) ; bien sans type : habitation', async () => {
    withProperty(null);
    await createLease(TENANT, input({ endDate: undefined }), 'u');
    const data = tx.rentalLease.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ lease_type: 'HABITATION', renewal_mode: 'TACIT', duration_months: null });
  });

  it('filtre aussi les pièces de contentieux dans le bail créé', async () => {
    withProperty('APPARTEMENT');
    const lease: any = await createLease(TENANT, input(), 'u');
    expect(tx.rentalLease.create.mock.calls[0][0].include.documents).toEqual({ where: { legal_case_id: null } });
    expect(lease.documents.map((d: any) => d.id)).toEqual(['doc-bail']);
  });
});

describe('updateLeaseStatus ENDED : résiliation (correction 2) et remise des clés (H4)', () => {
  it('appelle terminateLease (aujourd’hui, commun accord) quand aucune résiliation n’existe', async () => {
    const today = new Date().toISOString().slice(0, 10);
    await updateLeaseStatus(TENANT, LEASE, 'ENDED' as any, 'user-1');
    expect(terminateLease).toHaveBeenCalledTimes(1);
    expect(terminateLease).toHaveBeenCalledWith(
      TENANT,
      LEASE,
      { noticeDate: today, effectiveDate: today, initiatedBy: 'MUTUAL', summary: 'Bail terminé manuellement' },
      'user-1'
    );
    expect(mockPrisma.leaseEvent.count).toHaveBeenCalledWith({
      where: { tenantId: TENANT, leaseId: LEASE, type: 'TERMINATION' }
    });
  });

  it('transmet keysReturnedAt à terminateLease', async () => {
    await updateLeaseStatus(TENANT, LEASE, 'ENDED' as any, 'user-1', false, {
      keysReturnedAt: '2026-12-14T09:00:00.000Z'
    });
    expect((terminateLease.mock.calls[0] as any[])[2]).toMatchObject({ keysReturnedAt: '2026-12-14T09:00:00.000Z' });
  });

  it('n’appelle pas terminateLease quand une résiliation est déjà enregistrée : seul le statut change', async () => {
    mockPrisma.leaseEvent.count.mockResolvedValue(1);
    await updateLeaseStatus(TENANT, LEASE, 'ENDED' as any, 'user-1');
    expect(terminateLease).not.toHaveBeenCalled();
    expect(tx.rentalLease.update.mock.calls[0][0].data).toEqual({ status: 'ENDED' });
  });

  it('ne libère pas le bien sans keysReturnedAt', async () => {
    await updateLeaseStatus(TENANT, LEASE, 'ENDED' as any, 'user-1');
    expect(updatePropertyStatus).not.toHaveBeenCalled();
  });

  it('libère le bien avec keysReturnedAt (résiliation déjà enregistrée)', async () => {
    mockPrisma.leaseEvent.count.mockResolvedValue(1);
    await updateLeaseStatus(TENANT, LEASE, 'ENDED' as any, 'user-1', false, {
      keysReturnedAt: '2026-12-14T09:00:00.000Z'
    });
    expect(updatePropertyStatus).toHaveBeenCalledWith(
      'bien-1',
      'AVAILABLE',
      TENANT,
      undefined,
      'user-1',
      expect.any(String)
    );
  });

  it('CANCELED : comportement inchangé, bien libéré, aucune résiliation', async () => {
    await updateLeaseStatus(TENANT, LEASE, 'CANCELED' as any, 'user-1');
    expect(terminateLease).not.toHaveBeenCalled();
    expect(updatePropertyStatus).toHaveBeenCalledTimes(1);
  });

  it('refuse ENDED depuis un brouillon (transition) sans résilier', async () => {
    mockPrisma.rentalLease.findFirst.mockResolvedValue({ ...activeLease, status: 'DRAFT' });
    await expect(updateLeaseStatus(TENANT, LEASE, 'ENDED' as any, 'user-1')).rejects.toThrow();
    expect(terminateLease).not.toHaveBeenCalled();
  });

  it('refuse ENDED depuis un brouillon avec un message qui guide vers l’annulation', async () => {
    mockPrisma.rentalLease.findFirst.mockResolvedValue({ ...activeLease, status: 'DRAFT' });
    await expect(updateLeaseStatus(TENANT, LEASE, 'ENDED' as any, 'user-1')).rejects.toThrow(
      "Ce bail n'a pas encore commencé : annulez-le."
    );
  });

  it('écrit keys_returned_at sur le bail quand la résiliation est déjà enregistrée', async () => {
    mockPrisma.leaseEvent.count.mockResolvedValue(1);
    await updateLeaseStatus(TENANT, LEASE, 'ENDED' as any, 'user-1', false, {
      keysReturnedAt: '2026-12-14T09:00:00.000Z'
    });
    expect(terminateLease).not.toHaveBeenCalled();
    expect(tx.rentalLease.update.mock.calls[0][0].data).toEqual({
      status: 'ENDED',
      keys_returned_at: new Date('2026-12-14T09:00:00.000Z')
    });
  });

  it('une seule libération du bien par appel : résiliation préexistante, keysReturnedAt', async () => {
    mockPrisma.leaseEvent.count.mockResolvedValue(1);
    await updateLeaseStatus(TENANT, LEASE, 'ENDED' as any, 'user-1', false, {
      keysReturnedAt: '2026-12-14T09:00:00.000Z'
    });
    expect(updatePropertyStatus).toHaveBeenCalledTimes(1);
  });

  it('une seule libération du bien par appel : sans résiliation préexistante, c’est terminateLease qui libère', async () => {
    await updateLeaseStatus(TENANT, LEASE, 'ENDED' as any, 'user-1', false, {
      keysReturnedAt: '2026-12-14T09:00:00.000Z'
    });
    expect(terminateLease).toHaveBeenCalledTimes(1);
    expect(updatePropertyStatus).not.toHaveBeenCalled();
    expect(tx.rentalLease.update.mock.calls[0][0].data).toEqual({ status: 'ENDED' });
  });
});

describe('bail clos : lecture seule', () => {
  beforeEach(() => {
    mockPrisma.rentalLease.findFirst.mockResolvedValue({ ...activeLease, closed_at: new Date('2026-12-01') });
  });
  const calls: Array<[string, () => Promise<unknown>]> = [
    ['updateLease', () => updateLease(TENANT, LEASE, { notes: 'x' } as any, 'u')],
    ['updateLeaseStatus', () => updateLeaseStatus(TENANT, LEASE, 'ENDED' as any, 'u')],
    ['deleteLease', () => deleteLease(TENANT, LEASE, 'u')],
    ['addCoRenter', () => addCoRenter(TENANT, LEASE, 'client-2', 'u')],
    ['removeCoRenter', () => removeCoRenter(TENANT, LEASE, 'client-2', 'u')]
  ];

  it.each(calls)('%s : 409 LEASE_CLOSED et aucune écriture', async (_name, call) => {
    await expect(call()).rejects.toMatchObject({
      statusCode: 409,
      code: 'LEASE_CLOSED',
      message: 'Ce bail est clos : il est en lecture seule.'
    });
    expect(mockPrisma.rentalLease.findFirst).toHaveBeenCalledWith({
      where: { id: LEASE, tenant_id: TENANT },
      select: { closed_at: true }
    });
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    expect(terminateLease).not.toHaveBeenCalled();
    expect(updatePropertyStatus).not.toHaveBeenCalled();
  });

  it('bail d’une autre agence ou inconnu : même NotFoundError', async () => {
    mockPrisma.rentalLease.findFirst.mockResolvedValue(null);
    await expect(updateLease(TENANT, LEASE, {} as any, 'u')).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('listLeases : filtres de fin, archivage et tri (contrats §1.7)', () => {
  const findManyArgs = () => (mockPrisma.rentalLease.findMany.mock.calls[0] as any[])[0];

  it('exclut les baux archivés par défaut et trie par numéro décroissant', async () => {
    await listLeases(TENANT);
    expect(findManyArgs().where).toEqual({ tenant_id: TENANT, archived_at: null });
    expect(findManyArgs().orderBy).toEqual([{ lease_number: 'desc' }]);
  });

  it('archived=include : aucun filtre, un bail archivé est trouvé par la recherche', async () => {
    await listLeases(TENANT, { archived: 'include', search: 'BAIL-2025' });
    const where = findManyArgs().where;
    expect(where).not.toHaveProperty('archived_at');
    expect(where.AND).toBeDefined();
    expect(mockPrisma.rentalLease.count).toHaveBeenCalledWith({ where });
  });

  it('archived=only : seulement les baux archivés', async () => {
    await listLeases(TENANT, { archived: 'only' });
    expect(findManyArgs().where.archived_at).toEqual({ not: null });
  });

  it('endFrom / endTo bornent end_date, jours inclus', async () => {
    const endFrom = new Date('2026-12-01T00:00:00.000Z');
    const endTo = new Date('2026-12-31T23:59:59.999Z');
    await listLeases(TENANT, { endFrom, endTo });
    expect(findManyArgs().where.end_date).toEqual({ gte: endFrom, lte: endTo });
    mockPrisma.rentalLease.findMany.mockClear();
    await listLeases(TENANT, { endTo });
    expect(findManyArgs().where.end_date).toEqual({ lte: endTo });
  });

  it.each(['asc', 'desc'] as const)('sort=endDate %s : sans fin en dernier, puis numéro', async order => {
    await listLeases(TENANT, { sort: 'endDate', order });
    expect(findManyArgs().orderBy).toEqual([{ end_date: { sort: order, nulls: 'last' } }, { lease_number: order }]);
  });

  it('la réponse porte toutes les colonnes du bail (include, jamais select)', async () => {
    await listLeases(TENANT);
    expect(findManyArgs().select).toBeUndefined();
    expect(findManyArgs().include).toEqual(expect.objectContaining({ property: expect.anything() }));
  });
});

describe('parseLeaseListExtras : paramètres de la liste des baux', () => {
  it('accepte les paramètres valides et les vides', () => {
    expect(
      parseLeaseListExtras({
        endFrom: '2026-01-01',
        endTo: '2026-12-31',
        archived: 'include',
        sort: 'endDate',
        order: 'asc'
      })
    ).toMatchObject({ endFrom: '2026-01-01', endTo: '2026-12-31', archived: 'include', sort: 'endDate', order: 'asc' });
    expect(parseLeaseListExtras({ archived: '', sort: '' })).toMatchObject({ archived: undefined, sort: undefined });
  });

  it.each([
    { archived: 'tous' },
    { sort: 'status' },
    { order: 'up' },
    { endFrom: '2026-02-31' },
    { endFrom: '2026-12-31', endTo: '2026-01-01' }
  ])('refuse %j (400)', query => {
    expect(() => parseLeaseListExtras(query as any)).toThrow(expect.objectContaining({ statusCode: 400 }));
  });
});
