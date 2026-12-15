/**
 * Résolveur unique du gestionnaire d'un bail (`lib/lease-endings/manager-notify.ts`,
 * spec 053, data-model.md §2) : gestionnaire désigné, sinon créateur, sinon administrateurs.
 * Base simulée en mémoire : l'appartenance à l'agence est lue comme Prisma la lirait.
 */

type Row = Record<string, any>;

interface FakeUser {
  id: string;
  fullName: string | null;
  email: string | null;
  preferredLanguage: string | null;
  isActive: boolean;
  /** agence -> statut d'appartenance */
  memberships: Record<string, string>;
}

const T = 'tenant-A';
const OTHER = 'tenant-B';

const db: {
  users: FakeUser[];
  terms: Array<{ tenantId: string; leaseId: string; agentUserId: string | null }>;
  leases: Array<{ id: string; tenant_id: string; created_by_user_id: string | null }>;
  userRoles: Array<{ tenantId: string; roleId: string; userId: string }>;
  adminRole: { id: string } | null;
} = { users: [], terms: [], leases: [], userRoles: [], adminRole: { id: 'role-admin' } };

const queries: Array<{ model: string; args: Row }> = [];
const notify = jest.fn();
const loggerWarn = jest.fn();
const loggerError = jest.fn();

function userMatches(user: FakeUser, where: Row): boolean {
  if (where.id !== undefined) {
    const ids: string[] = typeof where.id === 'string' ? [where.id] : where.id.in;
    if (!ids.includes(user.id)) return false;
  }
  if (where.isActive !== undefined && user.isActive !== where.isActive) return false;
  const some = where.memberships?.some;
  if (some && user.memberships[some.tenantId] !== some.status) return false;
  return true;
}

function project(user: FakeUser, select: Row): Row {
  return Object.fromEntries(Object.keys(select).map(key => [key, (user as Row)[key]]));
}

jest.mock('../../src/utils/database', () => ({
  prisma: {
    leaseManagementTerms: {
      findFirst: jest.fn(async (args: Row) => {
        queries.push({ model: 'leaseManagementTerms.findFirst', args });
        return db.terms.find(t => t.tenantId === args.where.tenantId && t.leaseId === args.where.leaseId) ?? null;
      })
    },
    rentalLease: {
      findFirst: jest.fn(async (args: Row) => {
        queries.push({ model: 'rentalLease.findFirst', args });
        return db.leases.find(l => l.id === args.where.id && l.tenant_id === args.where.tenant_id) ?? null;
      })
    },
    role: {
      findUnique: jest.fn(async (args: Row) => {
        queries.push({ model: 'role.findUnique', args });
        return db.adminRole;
      })
    },
    userRole: {
      findMany: jest.fn(async (args: Row) => {
        queries.push({ model: 'userRole.findMany', args });
        return db.userRoles
          .filter(r => r.tenantId === args.where.tenantId && r.roleId === args.where.roleId)
          .map(r => ({ userId: r.userId }));
      })
    },
    user: {
      findFirst: jest.fn(async (args: Row) => {
        queries.push({ model: 'user.findFirst', args });
        const user = db.users.find(u => userMatches(u, args.where));
        return user ? project(user, args.select) : null;
      }),
      findMany: jest.fn(async (args: Row) => {
        queries.push({ model: 'user.findMany', args });
        const sorted = db.users
          .filter(u => userMatches(u, args.where))
          .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
        return sorted.slice(0, args.take ?? sorted.length).map(u => project(u, args.select));
      })
    }
  }
}));
jest.mock('../../src/utils/logger', () => ({
  logger: {
    info: jest.fn(),
    debug: jest.fn(),
    warn: (...a: unknown[]) => loggerWarn(...a),
    error: (...a: unknown[]) => loggerError(...a)
  }
}));
jest.mock('../../src/lib/notifications/notify', () => ({ notify: (...a: unknown[]) => notify(...a) }));

import {
  MAX_ADMIN_RECIPIENTS,
  leaseDetailLink,
  notifyLeaseManagers,
  resolveLeaseManagerRecipients
} from '../../src/lib/lease-endings/manager-notify';

function addUser(id: string, patch: Partial<FakeUser> = {}): FakeUser {
  const user: FakeUser = {
    id,
    fullName: `Nom ${id}`,
    email: `${id}@agence.test`,
    preferredLanguage: 'fr',
    isActive: true,
    memberships: { [T]: 'ACTIVE' },
    ...patch
  };
  db.users.push(user);
  return user;
}

function addAdmin(id: string, patch: Partial<FakeUser> = {}, tenantId = T): void {
  addUser(id, patch);
  db.userRoles.push({ tenantId, roleId: 'role-admin', userId: id });
}

const ids = (list: Array<{ userId: string }>) => list.map(m => m.userId);

beforeEach(() => {
  db.users = [];
  db.terms = [];
  db.leases = [{ id: 'lease-1', tenant_id: T, created_by_user_id: null }];
  db.userRoles = [];
  db.adminRole = { id: 'role-admin' };
  queries.length = 0;
  notify.mockReset();
  notify.mockResolvedValue({ notifications: [{ id: 'n1', recipientLabel: 'x', status: 'SENT' }] });
  loggerWarn.mockReset();
  loggerError.mockReset();
});

describe('resolveLeaseManagerRecipients', () => {
  it('gestionnaire désigné actif et membre actif : lui seul, ni le créateur ni les administrateurs', async () => {
    addUser('agent');
    addUser('creator');
    addAdmin('admin-1');
    db.terms.push({ tenantId: T, leaseId: 'lease-1', agentUserId: 'agent' });
    db.leases[0]!.created_by_user_id = 'creator';

    const result = await resolveLeaseManagerRecipients(T, 'lease-1');

    expect(result).toEqual([
      { userId: 'agent', fullName: 'Nom agent', email: 'agent@agence.test', preferredLanguage: 'fr' }
    ]);
    expect(queries.map(q => q.model)).toEqual(['leaseManagementTerms.findFirst', 'user.findFirst']);
  });

  it('gestionnaire désigné inactif : le créateur du bail', async () => {
    addUser('agent', { isActive: false });
    addUser('creator');
    addAdmin('admin-1');
    db.terms.push({ tenantId: T, leaseId: 'lease-1', agentUserId: 'agent' });
    db.leases[0]!.created_by_user_id = 'creator';

    expect(ids(await resolveLeaseManagerRecipients(T, 'lease-1'))).toEqual(['creator']);
  });

  it('gestionnaire désigné membre d’une autre agence seulement : le créateur du bail', async () => {
    addUser('agent', { memberships: { [OTHER]: 'ACTIVE' } });
    addUser('creator');
    db.terms.push({ tenantId: T, leaseId: 'lease-1', agentUserId: 'agent' });
    db.leases[0]!.created_by_user_id = 'creator';

    expect(ids(await resolveLeaseManagerRecipients(T, 'lease-1'))).toEqual(['creator']);
  });

  it('gestionnaire désigné dont l’appartenance n’est plus ACTIVE : le créateur du bail', async () => {
    addUser('agent', { memberships: { [T]: 'SUSPENDED' } });
    addUser('creator');
    db.terms.push({ tenantId: T, leaseId: 'lease-1', agentUserId: 'agent' });
    db.leases[0]!.created_by_user_id = 'creator';

    expect(ids(await resolveLeaseManagerRecipients(T, 'lease-1'))).toEqual(['creator']);
  });

  it('sans gestionnaire désigné : le créateur actif du bail', async () => {
    addUser('creator');
    addAdmin('admin-1');
    db.leases[0]!.created_by_user_id = 'creator';

    expect(ids(await resolveLeaseManagerRecipients(T, 'lease-1'))).toEqual(['creator']);
  });

  it('gestionnaire désigné et créateur inactifs : les administrateurs actifs de l’agence, triés par id', async () => {
    addUser('agent', { isActive: false });
    addUser('creator', { isActive: false });
    addAdmin('admin-b');
    addAdmin('admin-a');
    addAdmin('admin-off', { isActive: false });
    addAdmin('admin-pending', { memberships: { [T]: 'INVITED' } });
    db.terms.push({ tenantId: T, leaseId: 'lease-1', agentUserId: 'agent' });
    db.leases[0]!.created_by_user_id = 'creator';

    expect(ids(await resolveLeaseManagerRecipients(T, 'lease-1'))).toEqual(['admin-a', 'admin-b']);
  });

  it('jamais un membre d’une autre agence : administrateur d’une autre agence ou rôle posé ailleurs ignorés', async () => {
    addAdmin('admin-here');
    addAdmin('admin-elsewhere', { memberships: { [OTHER]: 'ACTIVE' } }, OTHER);
    // Rôle posé dans l'agence A mais compte membre de B seulement : écarté par l'appartenance.
    addAdmin('admin-wrong', { memberships: { [OTHER]: 'ACTIVE' } });
    // Créateur et agent d'une autre agence : jamais retenus.
    addUser('creator-b', { memberships: { [OTHER]: 'ACTIVE' } });
    addUser('agent-b', { memberships: { [OTHER]: 'ACTIVE' } });
    db.terms.push({ tenantId: T, leaseId: 'lease-1', agentUserId: 'agent-b' });
    db.leases[0]!.created_by_user_id = 'creator-b';

    expect(ids(await resolveLeaseManagerRecipients(T, 'lease-1'))).toEqual(['admin-here']);
  });

  it('un bail ou des termes d’une autre agence ne sont jamais lus', async () => {
    addUser('creator-b', { memberships: { [OTHER]: 'ACTIVE', [T]: 'ACTIVE' } });
    db.leases = [{ id: 'lease-1', tenant_id: OTHER, created_by_user_id: 'creator-b' }];
    db.terms.push({ tenantId: OTHER, leaseId: 'lease-1', agentUserId: 'creator-b' });

    expect(await resolveLeaseManagerRecipients(T, 'lease-1')).toEqual([]);
  });

  it(`plafond : au plus ${MAX_ADMIN_RECIPIENTS} administrateurs`, async () => {
    for (let i = 0; i < 14; i += 1) addAdmin(`admin-${String(i).padStart(2, '0')}`);
    const result = await resolveLeaseManagerRecipients(T, 'lease-1');
    expect(MAX_ADMIN_RECIPIENTS).toBe(10);
    expect(ids(result)).toEqual(Array.from({ length: 10 }, (_, i) => `admin-${String(i).padStart(2, '0')}`));
    const adminQuery = queries.find(q => q.model === 'user.findMany')!;
    expect(adminQuery.args.take).toBe(10);
    expect(adminQuery.args.orderBy).toEqual({ id: 'asc' });
  });

  it('personne : liste vide (rôle absent ou aucun administrateur)', async () => {
    expect(await resolveLeaseManagerRecipients(T, 'lease-1')).toEqual([]);
    db.adminRole = null;
    expect(await resolveLeaseManagerRecipients(T, 'lease-1')).toEqual([]);
  });

  it('chaque requête est bornée à l’agence et chaque lecture de User passe par un select explicite', async () => {
    addUser('agent', { isActive: false });
    addUser('creator', { isActive: false });
    addAdmin('admin-1');
    db.terms.push({ tenantId: T, leaseId: 'lease-1', agentUserId: 'agent' });
    db.leases[0]!.created_by_user_id = 'creator';

    await resolveLeaseManagerRecipients(T, 'lease-1');

    const by = (model: string) => queries.filter(q => q.model === model);
    expect(by('leaseManagementTerms.findFirst')[0]!.args.where).toMatchObject({ tenantId: T });
    expect(by('rentalLease.findFirst')[0]!.args.where).toMatchObject({ tenant_id: T });
    expect(by('userRole.findMany')[0]!.args.where).toMatchObject({ tenantId: T });
    const userQueries = queries.filter(q => q.model.startsWith('user.'));
    expect(userQueries.length).toBeGreaterThanOrEqual(3);
    for (const { args } of userQueries) {
      expect(args.where.isActive).toBe(true);
      expect(args.where.memberships).toEqual({ some: { tenantId: T, status: 'ACTIVE' } });
      expect(args.select).toEqual({ id: true, fullName: true, email: true, preferredLanguage: true });
      expect(args.select.passwordHash).toBeUndefined();
      expect(args.include).toBeUndefined();
    }
  });

  it('accepte un client de transaction à la place de prisma', async () => {
    const tx = {
      leaseManagementTerms: { findFirst: jest.fn().mockResolvedValue({ agentUserId: 'tx-agent' }) },
      user: {
        findFirst: jest.fn().mockResolvedValue({ id: 'tx-agent', fullName: null, email: null, preferredLanguage: null })
      }
    };
    const result = await resolveLeaseManagerRecipients(T, 'lease-1', tx as never);
    expect(ids(result)).toEqual(['tx-agent']);
    expect(queries).toHaveLength(0);
  });
});

describe('notifyLeaseManagers', () => {
  it('clé par défaut LEASE_ENDING_MANAGER_ALERT, IN_APP seul, bail rattaché, lien de la fiche', async () => {
    addUser('agent');
    db.terms.push({ tenantId: T, leaseId: 'lease-1', agentUserId: 'agent' });

    const result = await notifyLeaseManagers({ tenantId: T, leaseId: 'lease-1', title: 'Titre', body: 'Corps' });

    expect(result).toEqual({ recipients: 1, notified: 1 });
    expect(notify).toHaveBeenCalledWith({
      tenantId: T,
      recipients: [{ userId: 'agent' }],
      key: 'LEASE_ENDING_MANAGER_ALERT',
      title: 'Titre',
      body: 'Corps',
      link: leaseDetailLink(T, 'lease-1'),
      channels: ['IN_APP'],
      relatedEntity: { type: 'RentalLease', id: 'lease-1' }
    });
    expect(leaseDetailLink(T, 'lease-1')).toBe(`/tenant/${T}/rental/leases/lease-1`);
  });

  it.each(['TENANT_NOTICE_RECEIVED', 'OWNER_INSTRUCTION_RECEIVED'] as const)(
    'clé %s admise, avec l’objet rattaché fourni',
    async key => {
      addAdmin('admin-1');
      const result = await notifyLeaseManagers({
        tenantId: T,
        leaseId: 'lease-1',
        key,
        title: 'a',
        body: 'b',
        relatedEntity: { type: 'LeaseNotice', id: 'notice-1' },
        metadata: { x: 1 }
      });
      expect(result).toEqual({ recipients: 1, notified: 1 });
      expect(notify.mock.calls[0]![0]).toMatchObject({
        key,
        recipients: [{ userId: 'admin-1' }],
        relatedEntity: { type: 'LeaseNotice', id: 'notice-1' },
        metadata: { x: 1 }
      });
    }
  );

  it('personne à prévenir : aucun envoi, résultat à zéro, avertissement', async () => {
    const result = await notifyLeaseManagers({ tenantId: T, leaseId: 'lease-1', title: 'a', body: 'b' });
    expect(result).toEqual({ recipients: 0, notified: 0 });
    expect(notify).not.toHaveBeenCalled();
    expect(loggerWarn).toHaveBeenCalled();
  });

  it('notified compte les écritures réussies, pas les destinataires', async () => {
    addAdmin('admin-1');
    addAdmin('admin-2');
    notify.mockResolvedValue({ notifications: [{ id: 'n1', recipientLabel: 'x', status: 'SENT' }] });
    expect(await notifyLeaseManagers({ tenantId: T, leaseId: 'lease-1', title: 'a', body: 'b' })).toEqual({
      recipients: 2,
      notified: 1
    });
  });

  it('ne lève jamais : une erreur de lecture est journalisée', async () => {
    const tx = { leaseManagementTerms: { findFirst: jest.fn().mockRejectedValue(new Error('db down')) } };
    await expect(
      notifyLeaseManagers({ tenantId: T, leaseId: 'lease-1', title: 'a', body: 'b' }, tx as never)
    ).resolves.toEqual({ recipients: 0, notified: 0 });
    expect(loggerError).toHaveBeenCalledWith('Lease endings: manager notification failed', expect.anything());
    expect(notify).not.toHaveBeenCalled();
  });
});

describe('source du module', () => {
  it('aucun `include: { user: true }` dans le module ni dans ses appelants', () => {
    const fs = require('fs') as typeof import('fs');
    const path = require('path') as typeof import('path');
    const root = path.join(__dirname, '../../src/lib/lease-endings');
    const files = [
      'manager-notify.ts',
      'notices/apply-effective-notices.ts',
      'exit/deposit-refund-alerts.ts',
      'alerts/weekly-digest.ts',
      'alerts/send-lease-ending-alerts.ts',
      'terms/process-lease-terms.ts',
      'portal/portal-shared.ts'
    ];
    for (const file of files) {
      const source = fs.readFileSync(path.join(root, file), 'utf8');
      expect(source).not.toMatch(/user:\s*true/);
    }
  });

  it('les anciennes variantes ont disparu', () => {
    const fs = require('fs') as typeof import('fs');
    const path = require('path') as typeof import('path');
    const root = path.join(__dirname, '../../src/lib/lease-endings');
    expect(fs.existsSync(path.join(root, 'notices/notify-managers.ts'))).toBe(false);
    expect(fs.readFileSync(path.join(root, 'portal/portal-shared.ts'), 'utf8')).not.toContain(
      'notifyManagersFromPortal'
    );
  });
});
