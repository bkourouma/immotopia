/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Profils d'utilisateurs (lot 2) : invitations et profils PERSONNALISÉS.
 *
 * Depuis le lot 0, un rôle peut appartenir à UNE agence (`roles.tenant_id`).
 * Tout rôle lu « par id seul » devient une fuite ou une élévation entre
 * agences. Cas d'attaque couverts :
 *  (a) profil d'une autre agence passé par id à la création -> 404, rien créé ;
 *  (b) idem au renvoi ;
 *  (c) non-escalade (création et renvoi) ; administrateur, super-admin et
 *      profils standards inchangés ;
 *  (d) acceptation : id d'une autre agence planté, ou profil disparu, ignoré ;
 *      lecture bornée à l'agence DANS la transaction ;
 *  (e) `resolveRoleLabels` ne révèle jamais le libellé d'un profil étranger ;
 *  (f) flux super-admin (`regenerateInvitationLinkForPlatform`) : même périmètre.
 *
 * Faux Prisma en mémoire (`helpers/fake-prisma.ts`) : il applique vraiment les
 * `where` (AND / OR / notIn), condition pour qu'un test d'isolation prouve
 * quelque chose. Les gardes administrateur et les permissions de l'acteur sont
 * simulées (le faux Prisma ne sait pas évaluer `memberships: { some }`).
 */

import crypto from 'crypto';
import { InvitationStatus, MembershipStatus } from '@prisma/client';
import { createFakePrisma } from '../helpers/fake-prisma';

const PLAIN_TOKEN = 'jeton-profils-personnalises';
const TOKEN_HASH = crypto.createHash('sha256').update(PLAIN_TOKEN).digest('hex');

const mockPrisma = createFakePrisma();
jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));

const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
jest.mock('../../src/utils/logger', () => ({ logger: mockLogger }));

const mockSendInviteEmail = jest.fn();
jest.mock('../../src/services/email-service', () => ({
  emailService: { sendInviteEmail: (...args: any[]) => mockSendInviteEmail(...args) }
}));
jest.mock('../../src/services/audit-service', () => {
  const actual = jest.requireActual('../../src/services/audit-service');
  return { ...actual, logAuditEvent: jest.fn() };
});
jest.mock('../../src/services/whatsapp-contact-resolve', () => ({
  getCrmContactIdForWhatsApp: jest.fn().mockResolvedValue(null)
}));

/** Permissions (dans l'agence) de chaque acteur, lues par la non-escalade. */
const mockActorPermissions = new Map<string, string[]>();
const mockGetUserPermissions = jest.fn(async (userId: string) => mockActorPermissions.get(userId) ?? []);
jest.mock('../../src/services/permission-service', () => ({
  getUserPermissions: (...args: any[]) => mockGetUserPermissions(...(args as [string])),
  invalidateAllUserPermissionCache: jest.fn()
}));

const mockSuperAdmins = new Set<string>();
const mockActiveAdmins = new Set<string>();
jest.mock('../../src/services/tenant-admin-guard', () => {
  const actual = jest.requireActual('../../src/services/tenant-admin-guard');
  const { ForbiddenError } = jest.requireActual('../../src/middleware/error-middleware');
  return {
    ...actual,
    isSuperAdminUser: jest.fn(async (id: string | undefined) => Boolean(id && mockSuperAdmins.has(id))),
    isActiveTenantAdmin: jest.fn(async (id: string) => mockActiveAdmins.has(id)),
    isTenantAdmin: jest.fn(async () => false),
    assertActorMayTouchAdmin: jest.fn(async (id: string | undefined) => {
      if (!id || (!mockSuperAdmins.has(id) && !mockActiveAdmins.has(id))) {
        throw new ForbiddenError("Seul un administrateur de l'agence peut attribuer ou retirer ce rôle.");
      }
    })
  };
});

import {
  acceptInvitation,
  inviteCollaborator,
  regenerateInvitationLinkForPlatform,
  resendInvitation,
  resolveRoleLabels
} from '../../src/services/invitation-service';
import { tenantRoleScopeWhere } from '../../src/lib/rbac/tenant-roles';

const TENANT_A = 'a0000000-0000-0000-0000-00000000000a';
const TENANT_B = 'b0000000-0000-0000-0000-00000000000b';

const MANAGER = 'manager-a';
const ADMIN = 'admin-a';
const SUPER = 'super-1';

const NOT_FOUND = { statusCode: 404, message: 'Profil introuvable.' };
const NO_LONGER_VALID = "Cette invitation n'est plus valide. Demandez à votre agence de vous en envoyer une nouvelle.";

const ESCALATION = {
  statusCode: 403,
  message: 'Vous ne pouvez pas attribuer un profil qui donne plus de droits que les vôtres.'
};

function perms(...keys: string[]) {
  return keys.map(key => ({ permission: { key } }));
}

function seedRoles() {
  mockPrisma.role.rows.push(
    {
      id: 'r-agent',
      key: 'TENANT_AGENT',
      name: 'Agent',
      scope: 'TENANT',
      tenantId: null,
      permissions: perms('PROPERTIES_VIEW')
    },
    { id: 'r-admin', key: 'TENANT_ADMIN', name: 'Admin', scope: 'TENANT', tenantId: null, permissions: [] },
    {
      id: 'r-custom-a',
      key: 'TENANT_CUSTOM_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      name: 'Commercial terrain',
      scope: 'TENANT',
      tenantId: TENANT_A,
      permissions: perms('CRM_VIEW', 'CRM_EDIT')
    },
    {
      id: 'r-custom-b',
      key: 'TENANT_CUSTOM_BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
      name: 'Profil secret de B',
      scope: 'TENANT',
      tenantId: TENANT_B,
      permissions: perms('FINANCE_VIEW')
    },
    { id: 'r-platform', key: 'SUPER_ADMIN', name: 'Super admin', scope: 'PLATFORM', tenantId: null, permissions: [] }
  );
}

function seedInvitation(overrides: Record<string, unknown> = {}) {
  const tenantId = (overrides.tenantId as string) ?? TENANT_A;
  const row: any = {
    id: `inv-${mockPrisma.invitation.rows.length + 1}`,
    tenantId,
    email: 'nouveau@example.com',
    tokenHash: TOKEN_HASH,
    status: InvitationStatus.PENDING,
    expiresAt: new Date(Date.now() + 7 * 86_400_000),
    roleIds: [] as string[],
    invitedBy: ADMIN,
    createdAt: new Date(),
    updatedAt: new Date(),
    acceptedAt: null,
    acceptedBy: null,
    revokedAt: null,
    tenant: { id: tenantId, name: `Agence ${tenantId}` },
    ...overrides
  };
  mockPrisma.invitation.rows.push(row);
  return row;
}

const invite = (roleIds: string[], invitedByUserId: string, tenantId = TENANT_A) =>
  inviteCollaborator({ email: 'nouveau@example.com', tenantId, roleIds, invitedByUserId });

const accept = () => acceptInvitation({ token: PLAIN_TOKEN, password: 'MotDePasseValide#1', fullName: 'Nouveau' });

function assignedRoleIds(): string[] {
  return mockPrisma.userRole.rows.map((row: any) => row.roleId).sort();
}

beforeEach(() => {
  mockPrisma.reset();
  jest.clearAllMocks();
  mockSendInviteEmail.mockResolvedValue(undefined);
  mockActorPermissions.clear();
  mockSuperAdmins.clear();
  mockActiveAdmins.clear();

  for (const id of [TENANT_A, TENANT_B]) {
    mockPrisma.tenant.rows.push({ id, name: `Agence ${id}`, status: 'ACTIVE' });
  }
  for (const id of [MANAGER, ADMIN, SUPER]) {
    mockPrisma.user.rows.push({
      id,
      email: `${id}@example.com`,
      globalRole: id === SUPER ? 'SUPER_ADMIN' : 'USER',
      isActive: true
    });
  }
  for (const userId of [MANAGER, ADMIN]) {
    mockPrisma.membership.rows.push({
      id: `m-${userId}`,
      userId,
      tenantId: TENANT_A,
      status: MembershipStatus.ACTIVE
    });
  }
  mockSuperAdmins.add(SUPER);
  mockActiveAdmins.add(ADMIN);
  seedRoles();
});

describe('(a) création : profil hors périmètre de l’agence', () => {
  it("profil personnalisé d'une AUTRE agence -> 404 « Profil introuvable. », aucune invitation, aucun e-mail", async () => {
    await expect(invite(['r-custom-b'], ADMIN)).rejects.toMatchObject(NOT_FOUND);
    expect(mockPrisma.invitation.rows).toHaveLength(0);
    expect(mockSendInviteEmail).not.toHaveBeenCalled();
  });

  it('même refus quand le profil étranger est mêlé à un profil valide, y compris pour un super-admin', async () => {
    await expect(invite(['r-agent', 'r-custom-b'], SUPER)).rejects.toMatchObject(NOT_FOUND);
    expect(mockPrisma.invitation.rows).toHaveLength(0);
  });

  it('rôle de scope plateforme ou id inexistant -> même 404 (avant : 400)', async () => {
    await expect(invite(['r-platform'], ADMIN)).rejects.toMatchObject(NOT_FOUND);
    await expect(invite(['r-inexistant'], ADMIN)).rejects.toMatchObject(NOT_FOUND);
    expect(mockPrisma.invitation.rows).toHaveLength(0);
  });

  it("le profil de l'agence B est attribuable dans l'agence B (par un super-admin)", async () => {
    await invite(['r-custom-b'], SUPER, TENANT_B);
    expect(mockPrisma.invitation.rows).toHaveLength(1);
    expect(mockPrisma.invitation.rows[0]).toMatchObject({ tenantId: TENANT_B, roleIds: ['r-custom-b'] });
  });
});

describe('(c) non-escalade à la création', () => {
  it('gestionnaire sans toutes les permissions du profil personnalisé -> 403, rien créé', async () => {
    mockActorPermissions.set(MANAGER, ['USERS_CREATE', 'CRM_VIEW']);
    await expect(invite(['r-custom-a'], MANAGER)).rejects.toMatchObject(ESCALATION);
    expect(mockPrisma.invitation.rows).toHaveLength(0);
    expect(mockGetUserPermissions).toHaveBeenCalledWith(MANAGER, TENANT_A, { fresh: true });
  });

  it('gestionnaire qui détient toutes les permissions du profil -> accepté', async () => {
    mockActorPermissions.set(MANAGER, ['USERS_CREATE', 'CRM_VIEW', 'CRM_EDIT']);
    await invite(['r-custom-a'], MANAGER);
    expect(mockPrisma.invitation.rows).toHaveLength(1);
  });

  it('administrateur actif de l’agence -> accepté sans lire ses permissions', async () => {
    await invite(['r-custom-a'], ADMIN);
    expect(mockPrisma.invitation.rows).toHaveLength(1);
    expect(mockGetUserPermissions).not.toHaveBeenCalled();
  });

  it('super-admin -> accepté', async () => {
    await invite(['r-custom-a'], SUPER);
    expect(mockPrisma.invitation.rows).toHaveLength(1);
  });

  it('profil standard : comportement inchangé (agent accepté pour un gestionnaire, permissions non lues)', async () => {
    await invite(['r-agent'], MANAGER);
    expect(mockPrisma.invitation.rows).toHaveLength(1);
    expect(mockGetUserPermissions).not.toHaveBeenCalled();
  });

  it('profil standard TENANT_ADMIN : la garde administrateur reste appliquée (gestionnaire -> 403)', async () => {
    await expect(invite(['r-admin'], MANAGER)).rejects.toMatchObject({ statusCode: 403 });
    expect(mockPrisma.invitation.rows).toHaveLength(0);
  });
});

describe('(b) et (c) renvoi (resend)', () => {
  it("profil d'une autre agence planté dans l'invitation -> 404, jeton et e-mail inchangés", async () => {
    const invitation = seedInvitation({ roleIds: ['r-agent', 'r-custom-b'] });
    await expect(resendInvitation(invitation.id, TENANT_A, ADMIN)).rejects.toMatchObject(NOT_FOUND);
    expect(invitation.tokenHash).toBe(TOKEN_HASH);
    expect(mockSendInviteEmail).not.toHaveBeenCalled();
  });

  it('gestionnaire sans toutes les permissions du profil personnalisé -> 403, jeton inchangé', async () => {
    mockActorPermissions.set(MANAGER, ['USERS_CREATE']);
    const invitation = seedInvitation({ roleIds: ['r-custom-a'] });
    await expect(resendInvitation(invitation.id, TENANT_A, MANAGER)).rejects.toMatchObject(ESCALATION);
    expect(invitation.tokenHash).toBe(TOKEN_HASH);
    expect(mockSendInviteEmail).not.toHaveBeenCalled();
  });

  it('administrateur actif -> renvoyé, avec le libellé du profil de SON agence', async () => {
    const invitation = seedInvitation({ roleIds: ['r-custom-a'] });
    await resendInvitation(invitation.id, TENANT_A, ADMIN);
    expect(invitation.tokenHash).not.toBe(TOKEN_HASH);
    expect(mockSendInviteEmail).toHaveBeenCalledTimes(1);
    expect(mockSendInviteEmail.mock.calls[0][3]).toEqual(['Commercial terrain']);
  });

  it('profil standard : un gestionnaire renvoie sans contrôle de permissions (inchangé)', async () => {
    const invitation = seedInvitation({ roleIds: ['r-agent'] });
    await resendInvitation(invitation.id, TENANT_A, MANAGER);
    expect(mockSendInviteEmail).toHaveBeenCalledTimes(1);
    expect(mockGetUserPermissions).not.toHaveBeenCalled();
  });
});

describe("(d) acceptation : rôles revalidés dans le périmètre de l'agence", () => {
  it("un id d'une autre agence planté avant l'acceptation n'est PAS attribué ; les profils valides le sont", async () => {
    seedInvitation({ roleIds: ['r-agent', 'r-custom-b', 'r-custom-a'] });

    const result = await accept();

    expect(result.membership.status).toBe(MembershipStatus.ACTIVE);
    expect(assignedRoleIds()).toEqual(['r-agent', 'r-custom-a']);
    const createManyData = mockPrisma.userRole.createMany.mock.calls[0][0].data;
    expect(createManyData.map((row: any) => row.roleId)).toEqual(['r-agent', 'r-custom-a']);
    expect(createManyData.every((row: any) => row.tenantId === TENANT_A)).toBe(true);
    expect(mockPrisma.invitation.rows[0].status).toBe(InvitationStatus.ACCEPTED);
  });

  it("l'id ignoré est journalisé sans donnée personnelle", async () => {
    seedInvitation({ roleIds: ['r-agent', 'r-custom-b'] });
    await accept();

    const ignored = mockLogger.warn.mock.calls.find(call => String(call[0]).includes('ignored'));
    expect(ignored).toBeDefined();
    expect(ignored![1]).toEqual({ invitationId: 'inv-1', tenantId: TENANT_A, ignoredCount: 1 });
    expect(JSON.stringify(mockLogger.warn.mock.calls)).not.toContain('nouveau@example.com');
  });

  it('profil supprimé entre la création et l’acceptation : ignoré, invitation acceptée avec le reste', async () => {
    seedInvitation({ roleIds: ['r-agent', 'r-supprime'] });
    await accept();
    expect(assignedRoleIds()).toEqual(['r-agent']);
  });

  it('tous les profils disparus ou hors périmètre : refus « plus valide » (409), aucun membre créé sans profil', async () => {
    seedInvitation({ roleIds: ['r-supprime', 'r-custom-b'] });
    await expect(accept()).rejects.toMatchObject({ statusCode: 409, message: NO_LONGER_VALID });
    expect(mockPrisma.userRole.createMany).not.toHaveBeenCalled();
    expect(mockPrisma.userRole.rows).toHaveLength(0);
    // Refus avant l'upsert de l'appartenance (la réservation de l'invitation est annulée par la transaction réelle).
    const invitee = mockPrisma.user.rows.find((row: any) => row.email === 'nouveau@example.com');
    expect(mockPrisma.membership.rows.find((row: any) => row.userId === invitee?.id)).toBeUndefined();
  });

  it("la lecture des rôles se fait sur le client de TRANSACTION, bornée par tenantRoleScopeWhere(agence de l'invitation)", async () => {
    seedInvitation({ roleIds: ['r-agent', 'r-custom-b'] });
    const txFindMany = jest.fn((args: any) => mockPrisma.role.findMany(args));
    const txCount = jest.fn((args: any) => mockPrisma.role.count(args));
    mockPrisma.$transaction.mockImplementationOnce(async (fn: any) =>
      fn({ ...mockPrisma, role: { ...mockPrisma.role, findMany: txFindMany, count: txCount } })
    );

    await accept();

    expect(txFindMany).toHaveBeenCalledTimes(1);
    expect(txFindMany.mock.calls[0][0].where).toEqual({
      AND: [{ id: { in: ['r-agent', 'r-custom-b'] } }, tenantRoleScopeWhere(TENANT_A)]
    });
    // Détection de TENANT_ADMIN : bornée elle aussi à l'agence.
    expect(txCount.mock.calls[0][0].where.AND).toContainEqual(tenantRoleScopeWhere(TENANT_A));
  });

  it("un profil de l'agence A planté dans une invitation de l'agence B n'est pas attribué", async () => {
    mockPrisma.membership.rows.push({ id: 'm-admin-b', userId: ADMIN, tenantId: TENANT_B, status: 'ACTIVE' });
    seedInvitation({ tenantId: TENANT_B, roleIds: ['r-custom-a', 'r-custom-b'] });
    await accept();
    expect(assignedRoleIds()).toEqual(['r-custom-b']);
    expect(mockPrisma.userRole.rows.every((row: any) => row.tenantId === TENANT_B)).toBe(true);
  });

  it("non-escalade rejouée sur l'auteur : invitant rétrogradé -> 409 « plus valide » (pas le message de l'invitant), aucun rôle", async () => {
    mockActorPermissions.set(MANAGER, ['CRM_VIEW']);
    seedInvitation({ roleIds: ['r-custom-a'], invitedBy: MANAGER });

    const error: any = await accept().catch(e => e);
    expect(error).toMatchObject({ statusCode: 409, message: NO_LONGER_VALID });
    expect(error.message).not.toContain('plus de droits');
    expect(mockPrisma.userRole.rows).toHaveLength(0);
    // Refus avant l'upsert de l'appartenance : l'invité n'entre pas dans l'agence.
    const invitee = mockPrisma.user.rows.find((row: any) => row.email === 'nouveau@example.com');
    expect(mockPrisma.membership.rows.find((row: any) => row.userId === invitee?.id)).toBeUndefined();
  });

  it('profil standard : un gestionnaire auteur ne déclenche ni contrôle de permissions ni refus (inchangé)', async () => {
    seedInvitation({ roleIds: ['r-agent'], invitedBy: MANAGER });
    await accept();
    expect(assignedRoleIds()).toEqual(['r-agent']);
    expect(mockGetUserPermissions).not.toHaveBeenCalled();
  });

  it('garde administrateur inchangée : invitation TENANT_ADMIN posée par un gestionnaire -> 403', async () => {
    seedInvitation({ roleIds: ['r-admin'], invitedBy: MANAGER });
    await expect(accept()).rejects.toMatchObject({ statusCode: 403 });
    expect(mockPrisma.userRole.rows).toHaveLength(0);
  });
});

describe('(e) resolveRoleLabels', () => {
  it("ne renvoie jamais le libellé d'un profil d'une autre agence", async () => {
    const labels = await resolveRoleLabels(['r-custom-b', 'r-agent', 'r-custom-a'], TENANT_A);
    expect(labels).toEqual(['Agent immobilier', 'Commercial terrain']);
    expect(labels).not.toContain('Profil secret de B');
  });

  it('ignore un profil disparu ou de scope plateforme', async () => {
    expect(await resolveRoleLabels(['r-supprime', 'r-platform', 'r-agent'], TENANT_A)).toEqual(['Agent immobilier']);
  });

  it('sans agence : profils standards seulement', async () => {
    expect(await resolveRoleLabels(['r-custom-a', 'r-admin'])).toEqual(["Administrateur de l'agence"]);
  });
});

describe('(f) flux super-admin : regenerateInvitationLinkForPlatform', () => {
  it("profil d'une autre agence planté dans l'invitation -> 404, jeton inchangé", async () => {
    const invitation = seedInvitation({ roleIds: ['r-custom-b'] });
    await expect(regenerateInvitationLinkForPlatform(TENANT_A, SUPER, invitation.id)).rejects.toMatchObject(NOT_FOUND);
    expect(invitation.tokenHash).toBe(TOKEN_HASH);
  });

  it("même règle sans invitationId (invitation par défaut de l'agence)", async () => {
    const invitation = seedInvitation({ roleIds: ['r-custom-b'] });
    await expect(regenerateInvitationLinkForPlatform(TENANT_A, SUPER)).rejects.toMatchObject(NOT_FOUND);
    expect(invitation.tokenHash).toBe(TOKEN_HASH);
  });

  it("profil de l'agence VISÉE : le super-admin passe la non-escalade", async () => {
    const invitation = seedInvitation({ tenantId: TENANT_B, roleIds: ['r-custom-b'] });
    const result = await regenerateInvitationLinkForPlatform(TENANT_B, SUPER, invitation.id);
    expect(result.acceptUrl).toContain('/auth/accept-invite?token=');
    expect(invitation.tokenHash).not.toBe(TOKEN_HASH);
    expect(mockGetUserPermissions).not.toHaveBeenCalled();
  });
});

describe('(g) espace particulier : invitation [TENANT_ADMIN, PERSONAL_SPACE_OWNER] posée par le provisionnement', () => {
  const OWNER_ROLES = ['r-admin', 'r-owner'];

  beforeEach(() => {
    mockPrisma.role.rows.push({
      id: 'r-owner',
      key: 'PERSONAL_SPACE_OWNER',
      name: 'Propriétaire',
      scope: 'TENANT',
      tenantId: null,
      permissions: []
    });
  });

  it("renvoi : accepté, l'invitation garde ses deux ids, nouveau jeton et e-mail", async () => {
    const invitation = seedInvitation({ roleIds: [...OWNER_ROLES] });
    await resendInvitation(invitation.id, TENANT_A, ADMIN);
    expect(invitation.roleIds).toEqual(OWNER_ROLES);
    expect(invitation.tokenHash).not.toBe(TOKEN_HASH);
    expect(mockSendInviteEmail).toHaveBeenCalledTimes(1);
  });

  it("régénération par le super-admin : acceptée, l'invitation garde ses deux ids", async () => {
    const invitation = seedInvitation({ roleIds: [...OWNER_ROLES] });
    const result = await regenerateInvitationLinkForPlatform(TENANT_A, SUPER, invitation.id);
    expect(result.acceptUrl).toContain('/auth/accept-invite?token=');
    expect(invitation.roleIds).toEqual(OWNER_ROLES);
    expect(invitation.tokenHash).not.toBe(TOKEN_HASH);
  });

  it('renvoi : le tri des ids réservés ne lit que les profils standards de clé réservée (jamais un Role par id seul)', async () => {
    const invitation = seedInvitation({ roleIds: [...OWNER_ROLES] });
    const original = mockPrisma.role.findMany;
    const calls: any[] = [];
    mockPrisma.role.findMany = ((args: any) => {
      calls.push(args);
      return original(args);
    }) as typeof original;
    try {
      await resendInvitation(invitation.id, TENANT_A, ADMIN);
    } finally {
      mockPrisma.role.findMany = original;
    }
    const where = calls[0].where;
    expect(where).toEqual({
      tenantId: null,
      id: { in: OWNER_ROLES },
      key: { in: expect.arrayContaining(['PERSONAL_SPACE_OWNER']) }
    });
  });

  it("renvoi : un id réservé n'exempte pas le reste (profil d'une autre agence -> 404)", async () => {
    const invitation = seedInvitation({ roleIds: ['r-admin', 'r-owner', 'r-custom-b'] });
    await expect(resendInvitation(invitation.id, TENANT_A, ADMIN)).rejects.toMatchObject(NOT_FOUND);
    expect(invitation.tokenHash).toBe(TOKEN_HASH);
  });

  it('renvoi : un profil personnalisé disparu reste refusé (404), même avec un id réservé', async () => {
    const invitation = seedInvitation({ roleIds: ['r-admin', 'r-owner', 'r-disparu'] });
    await expect(resendInvitation(invitation.id, TENANT_A, ADMIN)).rejects.toMatchObject(NOT_FOUND);
    expect(invitation.tokenHash).toBe(TOKEN_HASH);
  });

  it('création par un acteur avec un id réservé -> 404 « Profil introuvable. » (inchangé)', async () => {
    await expect(invite(['r-owner'], ADMIN)).rejects.toMatchObject(NOT_FOUND);
    await expect(invite(['r-admin', 'r-owner'], SUPER)).rejects.toMatchObject(NOT_FOUND);
    expect(mockPrisma.invitation.rows).toHaveLength(0);
  });

  it("acceptation : fonctionne de bout en bout, TENANT_ADMIN attribué, le rôle réservé n'est pas réattribué par l'API", async () => {
    seedInvitation({ roleIds: [...OWNER_ROLES] });
    const result = await accept();
    expect(result.membership.status).toBe(MembershipStatus.ACTIVE);
    expect(assignedRoleIds()).toEqual(['r-admin']);
    expect(mockPrisma.invitation.rows[0].status).toBe(InvitationStatus.ACCEPTED);
  });
});
