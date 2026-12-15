/**
 * Conservation des baux clos (spec 053, lot 6, H10) : calculs purs, signalement,
 * absence de toute suppression, garde de la route de réouverture.
 */
import * as fs from 'fs';
import * as path from 'path';

const mockPrisma = { rentalLease: { count: jest.fn() } };
const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/utils/logger', () => ({ logger: mockLogger }));

import {
  computeRetentionUntil,
  flagRetentionExpired,
  isRetentionExpired
} from '../../src/lib/lease-endings/archive/retention';

const SRC = path.join(__dirname, '..', '..', 'src');
const read = (relative: string) => fs.readFileSync(path.join(SRC, relative), 'utf8');

beforeEach(() => jest.clearAllMocks());

describe('computeRetentionUntil', () => {
  it('ajoute les années au jour UTC de la clôture', () => {
    expect(computeRetentionUntil(new Date('2026-12-14T23:30:00.000Z'), 10).toISOString()).toBe(
      '2036-12-14T00:00:00.000Z'
    );
  });

  it('ne tient pas compte de l’heure locale : le jour est celui de l’instant UTC', () => {
    expect(computeRetentionUntil(new Date('2026-12-31T23:59:59.999Z'), 1).toISOString()).toBe(
      '2027-12-31T00:00:00.000Z'
    );
  });

  it('29 février : bascule au 1er mars quand l’année cible n’est pas bissextile', () => {
    expect(computeRetentionUntil(new Date('2028-02-29T10:00:00.000Z'), 10).toISOString()).toBe(
      '2038-03-01T00:00:00.000Z'
    );
  });

  it('29 février : conservé quand l’année cible est bissextile', () => {
    expect(computeRetentionUntil(new Date('2028-02-29T10:00:00.000Z'), 4).toISOString()).toBe(
      '2032-02-29T00:00:00.000Z'
    );
  });
});

describe('isRetentionExpired', () => {
  const today = new Date('2026-12-14T08:00:00.000Z');
  it('échue le jour même et après', () => {
    expect(isRetentionExpired(new Date('2026-12-14T00:00:00.000Z'), today)).toBe(true);
    expect(isRetentionExpired(new Date('2025-01-01T00:00:00.000Z'), today)).toBe(true);
  });
  it('non échue demain, ou sans date', () => {
    expect(isRetentionExpired(new Date('2026-12-15T00:00:00.000Z'), today)).toBe(false);
    expect(isRetentionExpired(null, today)).toBe(false);
  });
});

describe('flagRetentionExpired', () => {
  const today = new Date('2026-12-14T00:00:00.000Z');

  it("compte les baux clos de l'agence dont la conservation est échue et le journalise", async () => {
    mockPrisma.rentalLease.count.mockResolvedValue(3);
    await expect(flagRetentionExpired({ tenantId: 't1', today })).resolves.toEqual({ count: 3 });
    expect(mockPrisma.rentalLease.count).toHaveBeenCalledWith({
      where: { tenant_id: 't1', closed_at: { not: null }, retention_until: { lte: today } }
    });
    expect(mockLogger.info).toHaveBeenCalledTimes(1);
  });

  it('ne journalise rien quand aucun bail n’est échu', async () => {
    mockPrisma.rentalLease.count.mockResolvedValue(0);
    await expect(flagRetentionExpired({ tenantId: 't1', today })).resolves.toEqual({ count: 0 });
    expect(mockLogger.info).not.toHaveBeenCalled();
  });
});

describe('aucune suppression (H10)', () => {
  const files = [
    'lib/lease-endings/archive/retention.ts',
    'lib/lease-endings/archive/closure-check.ts',
    'services/lease-archive-service.ts',
    'controllers/lease-archive-controller.ts'
  ];
  it.each(files)('%s ne contient aucun appel de suppression', file => {
    const source = read(file);
    expect(source).not.toMatch(/\.delete\(/);
    expect(source).not.toMatch(/\.deleteMany\(/);
    expect(source).not.toMatch(/unlink/);
    expect(source).not.toMatch(/\brm\(/);
    expect(source).not.toMatch(/\$queryRawUnsafe/);
  });
});

describe('routes de clôture', () => {
  const routes = read('routes/lease-archive-routes.ts');
  it('la réouverture exige RENTAL_LEASES_ARCHIVE et TENANT_SETTINGS_EDIT', () => {
    expect(routes).toMatch(
      /\/leases\/:leaseId\/reopen`,\s*\.\.\.guardAll\(\['RENTAL_LEASES_ARCHIVE', 'TENANT_SETTINGS_EDIT'\]\)/
    );
    expect(routes).toContain('requireAllPermissions');
  });
  it('clore, archiver et la conservation exigent RENTAL_LEASES_ARCHIVE', () => {
    expect(routes).toMatch(/leases\/retention`, \.\.\.guard\('RENTAL_LEASES_ARCHIVE'\)/);
    expect(routes).toMatch(/\/close`, \.\.\.guard\('RENTAL_LEASES_ARCHIVE'\)/);
  });
});
