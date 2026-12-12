/**
 * resetMemberPassword : membre ACTIF seulement ; pas d'écrasement du mot de
 * passe GLOBAL d'un super-admin ni d'un compte actif dans d'autres agences
 * (lien de réinitialisation seul) ; select minimal. M1 : les sessions d'un
 * compte partagé sont révoquées quand même (seul le super-admin y échappe).
 * S1 : un membre dont les droits ne sont pas tous détenus par l'acteur (ni
 * super-admin ni administrateur actif) est protégé comme un administrateur.
 */
const tx: any = {
  // Verrou consultatif des administrateurs, pris avant les contrôles rejoués.
  $executeRaw: jest.fn(),
  user: { update: jest.fn(), findUnique: jest.fn() },
  membership: { count: jest.fn(), findUnique: jest.fn() },
  userRole: { count: jest.fn() },
  tenantClient: { count: jest.fn() },
  refreshToken: { updateMany: jest.fn() },
  passwordResetToken: { updateMany: jest.fn(), create: jest.fn() }
};
const prismaMock: any = {
  membership: { findUnique: jest.fn(), count: jest.fn() },
  userRole: { count: jest.fn() },
  tenantClient: { count: jest.fn() },
  user: { findUnique: jest.fn() },
  $transaction: jest.fn(async (cb: (client: unknown) => Promise<unknown>) => cb(tx))
};
const sendPasswordResetEmail = jest.fn();
const recordAuditEvent = jest.fn().mockResolvedValue(undefined);
jest.mock('../../src/utils/database', () => ({ prisma: prismaMock }));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/services/audit-service', () => {
  const actual = jest.requireActual('../../src/services/audit-service');
  return { ...actual, recordAuditEvent: (...a: unknown[]) => recordAuditEvent(...a) };
});
const mockGetUserPermissions = jest.fn();
jest.mock('../../src/services/permission-service', () => ({
  invalidateAllUserPermissionCache: jest.fn(),
  getUserPermissions: (...a: unknown[]) => mockGetUserPermissions(...a)
}));
jest.mock('../../src/services/email-service', () => ({
  emailService: { sendPasswordResetEmail: (...a: unknown[]) => sendPasswordResetEmail(...a) }
}));

import { MembershipStatus } from '@prisma/client';
import { resetMemberPassword } from '../../src/services/membership-service';

function member(status: MembershipStatus, globalRole = 'USER') {
  prismaMock.membership.findUnique.mockResolvedValue({
    id: 'm1',
    status,
    user: { email: 'a@b.c', fullName: 'A', preferredLanguage: 'fr', globalRole }
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.membership.count.mockResolvedValue(0);
  prismaMock.userRole.count.mockReset().mockResolvedValue(0);
  prismaMock.tenantClient.count.mockResolvedValue(0);
  prismaMock.user.findUnique.mockResolvedValue({ globalRole: 'USER' });
  tx.refreshToken.updateMany.mockResolvedValue({ count: 1 });
  tx.user.findUnique.mockResolvedValue({ globalRole: 'USER' });
  tx.membership.count.mockResolvedValue(0);
  tx.userRole.count.mockResolvedValue(0);
  tx.tenantClient.count.mockResolvedValue(0);
  tx.$executeRaw.mockResolvedValue(1);
  tx.membership.findUnique.mockResolvedValue({ status: MembershipStatus.ACTIVE });
  // Par défaut, cible sans permission : rien à protéger (comportement antérieur).
  mockGetUserPermissions.mockReset().mockResolvedValue([]);
});

describe('resetMemberPassword', () => {
  it.each([MembershipStatus.PENDING_INVITE, MembershipStatus.DISABLED])('refuse un membre %s', async status => {
    member(status);
    await expect(resetMemberPassword('u2', 't1', undefined, 'admin')).rejects.toMatchObject({ statusCode: 409 });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
    expect(sendPasswordResetEmail).not.toHaveBeenCalled();
  });

  it('refuse un membre introuvable (404 typé)', async () => {
    prismaMock.membership.findUnique.mockResolvedValue(null);
    await expect(resetMemberPassword('u2', 't1')).rejects.toMatchObject({ statusCode: 404 });
  });

  it("super-admin : le hash n'est pas écrasé, seul le lien est envoyé", async () => {
    member(MembershipStatus.ACTIVE, 'SUPER_ADMIN');
    const res = await resetMemberPassword('u2', 't1', undefined, 'admin');
    expect(tx.user.update).not.toHaveBeenCalled();
    expect(tx.refreshToken.updateMany).not.toHaveBeenCalled();
    expect(tx.passwordResetToken.create).toHaveBeenCalledTimes(1);
    expect(sendPasswordResetEmail).toHaveBeenCalledTimes(1);
    expect(recordAuditEvent).toHaveBeenCalledTimes(1);
    expect(res).toMatchObject({ resetLinkSent: true, sessionsRevoked: false });
  });

  it('super-admin : un mot de passe imposé est refusé (403)', async () => {
    member(MembershipStatus.ACTIVE, 'SUPER_ADMIN');
    await expect(resetMemberPassword('u2', 't1', 'Abcdef1!xyz', 'admin')).rejects.toMatchObject({ statusCode: 403 });
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it("membre actif d'une autre agence : lien seul, mot de passe imposé refusé", async () => {
    member(MembershipStatus.ACTIVE);
    prismaMock.membership.count.mockResolvedValue(1);
    const res = await resetMemberPassword('u2', 't1', undefined, 'admin');
    expect(prismaMock.membership.count).toHaveBeenCalledWith({
      where: { userId: 'u2', tenantId: { not: 't1' } }
    });
    expect(tx.user.update).not.toHaveBeenCalled();
    // M1 : hash intact, mais sessions révoquées (déconnexion sans danger ailleurs).
    expect(tx.refreshToken.updateMany).toHaveBeenCalledTimes(1);
    expect(res).toMatchObject({ sessionsRevoked: true, passwordReplaced: false });
    await expect(resetMemberPassword('u2', 't1', 'Abcdef1!xyz', 'admin')).rejects.toMatchObject({ statusCode: 403 });
  });

  it('cas nominal mono-agence : hash remplacé, sessions révoquées, audit et lien conservés', async () => {
    member(MembershipStatus.ACTIVE);
    const res = await resetMemberPassword('u2', 't1', undefined, 'admin');
    expect(tx.user.update).toHaveBeenCalledWith({ where: { id: 'u2' }, data: { passwordHash: expect.any(String) } });
    expect(tx.refreshToken.updateMany).toHaveBeenCalled();
    expect(recordAuditEvent).toHaveBeenCalledWith(tx, expect.objectContaining({ entityId: 'u2', tenantId: 't1' }));
    expect(sendPasswordResetEmail).toHaveBeenCalledTimes(1);
    expect(res).toMatchObject({
      password: undefined,
      resetLinkSent: true,
      sessionsRevoked: true,
      passwordReplaced: true
    });
    expect(recordAuditEvent).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ actionKey: 'SESSIONS_REVOKED', entityId: 'u2', actorUserId: 'admin' })
    );
  });

  it('utilise un select minimal (jamais include user)', async () => {
    member(MembershipStatus.ACTIVE);
    await resetMemberPassword('u2', 't1');
    const arg = prismaMock.membership.findUnique.mock.calls[0][0];
    expect(arg.include).toBeUndefined();
    expect(arg.select.user.select.passwordHash).toBeUndefined();
  });

  describe('compte protégé étendu', () => {
    const PW = 'Abcdef1!xyz';

    it('rôle de portée plateforme ou autre agence : protégé', async () => {
      member(MembershipStatus.ACTIVE);
      prismaMock.userRole.count.mockResolvedValue(1);
      const res = await resetMemberPassword('u2', 't1', undefined, 'admin');
      expect(prismaMock.userRole.count).toHaveBeenCalledWith({
        where: { userId: 'u2', OR: [{ tenantId: null }, { tenantId: { not: 't1' } }] }
      });
      expect(tx.user.update).not.toHaveBeenCalled();
      expect(tx.refreshToken.updateMany).toHaveBeenCalledTimes(1);
      expect(res.sessionsRevoked).toBe(true);
      await expect(resetMemberPassword('u2', 't1', PW, 'admin')).rejects.toMatchObject({ statusCode: 403 });
    });

    it('profil client dans une autre agence : protégé', async () => {
      member(MembershipStatus.ACTIVE);
      prismaMock.tenantClient.count.mockResolvedValue(1);
      const res = await resetMemberPassword('u2', 't1', undefined, 'admin');
      expect(prismaMock.tenantClient.count).toHaveBeenCalledWith({
        where: { userId: 'u2', tenantId: { not: 't1' } }
      });
      expect(tx.user.update).not.toHaveBeenCalled();
      expect(tx.refreshToken.updateMany).toHaveBeenCalledTimes(1);
      expect(res.sessionsRevoked).toBe(true);
      await expect(resetMemberPassword('u2', 't1', PW, 'admin')).rejects.toMatchObject({ statusCode: 403 });
    });

    it('appartenance non active (en attente) ailleurs : protégé', async () => {
      member(MembershipStatus.ACTIVE);
      prismaMock.membership.count.mockResolvedValue(1); // la requête ne filtre plus sur le statut
      await expect(resetMemberPassword('u2', 't1', PW, 'admin')).rejects.toMatchObject({ statusCode: 403 });
      expect(tx.user.update).not.toHaveBeenCalled();
    });
  });

  describe('mot de passe imposé à un administrateur', () => {
    const PW = 'Abcdef1!xyz';
    // userRole.count : 1er appel = cible admin ? (protégé étendu : appel avec OR, séparé)
    function roles(opts: { targetAdmin: boolean; actorAdmin?: boolean }) {
      prismaMock.userRole.count.mockImplementation(async ({ where }: any) => {
        if (where.OR) return 0;
        if (where.userId === 'u2') return opts.targetAdmin ? 1 : 0;
        if (where.userId === 'actor') return opts.actorAdmin ? 1 : 0;
        return 0;
      });
    }

    it('gestionnaire -> administrateur avec mot de passe : refusé (403), aucun update', async () => {
      member(MembershipStatus.ACTIVE);
      roles({ targetAdmin: true, actorAdmin: false });
      await expect(resetMemberPassword('u2', 't1', PW, 'actor')).rejects.toMatchObject({
        statusCode: 403,
        message:
          "Seul un administrateur de l'agence peut imposer un mot de passe à un administrateur. Envoyez un lien de réinitialisation."
      });
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
      expect(tx.user.update).not.toHaveBeenCalled();
      expect(tx.refreshToken.updateMany).not.toHaveBeenCalled();
    });

    it('acteur absent : traité en non-administrateur', async () => {
      member(MembershipStatus.ACTIVE);
      roles({ targetAdmin: true });
      await expect(resetMemberPassword('u2', 't1', PW)).rejects.toMatchObject({ statusCode: 403 });
      expect(tx.user.update).not.toHaveBeenCalled();
    });

    it('gestionnaire -> administrateur sans mot de passe : hash intact, sessions conservées, lien envoyé', async () => {
      member(MembershipStatus.ACTIVE);
      roles({ targetAdmin: true, actorAdmin: false });
      const res = await resetMemberPassword('u2', 't1', undefined, 'actor');
      expect(tx.user.update).not.toHaveBeenCalled();
      expect(tx.refreshToken.updateMany).not.toHaveBeenCalled();
      expect(tx.passwordResetToken.create).toHaveBeenCalledTimes(1);
      expect(sendPasswordResetEmail).toHaveBeenCalledTimes(1);
      expect(res).toMatchObject({ resetLinkSent: true, sessionsRevoked: false });
    });

    it('administrateur -> administrateur sans mot de passe : hash remplacé comme avant', async () => {
      member(MembershipStatus.ACTIVE);
      roles({ targetAdmin: true, actorAdmin: true });
      const res = await resetMemberPassword('u2', 't1', undefined, 'actor');
      expect(tx.user.update).toHaveBeenCalledTimes(1);
      expect(res.sessionsRevoked).toBe(true);
    });

    it('administrateur -> administrateur avec mot de passe : accepté', async () => {
      member(MembershipStatus.ACTIVE);
      roles({ targetAdmin: true, actorAdmin: true });
      const res = await resetMemberPassword('u2', 't1', PW, 'actor');
      expect(tx.user.update).toHaveBeenCalledTimes(1);
      expect(res).toMatchObject({ password: PW, sessionsRevoked: true });
    });

    it('super-admin acteur -> administrateur avec mot de passe : accepté', async () => {
      member(MembershipStatus.ACTIVE);
      roles({ targetAdmin: true, actorAdmin: false });
      prismaMock.user.findUnique.mockResolvedValue({ globalRole: 'SUPER_ADMIN' });
      const res = await resetMemberPassword('u2', 't1', PW, 'actor');
      expect(tx.user.update).toHaveBeenCalledTimes(1);
      expect(res.sessionsRevoked).toBe(true);
    });

    it('cible non administrateur dont les droits sont couverts : mot de passe imposé accepté pour un gestionnaire', async () => {
      member(MembershipStatus.ACTIVE);
      roles({ targetAdmin: false });
      await resetMemberPassword('u2', 't1', PW, 'actor');
      expect(tx.user.update).toHaveBeenCalledTimes(1);
      expect(mockGetUserPermissions).toHaveBeenCalledWith('u2', 't1', { fresh: true });
    });
  });

  describe('S1 : membre plus riche que l’acteur', () => {
    const PW = 'Abcdef1!xyz';
    const MSG =
      "Seul un administrateur de l'agence peut imposer un mot de passe à ce collaborateur. Envoyez-lui un lien de réinitialisation.";
    const MANAGER = ['PROPERTIES_VIEW', 'USERS_VIEW', 'USERS_EDIT', 'CRM_CONTACTS_VIEW', 'BILLING_VIEW'];
    const AGENT = ['PROPERTIES_VIEW', 'CRM_CONTACTS_VIEW'];
    // « Directeur adjoint » : profil personnalisé qui porte des droits que le gestionnaire n'a pas.
    const DEPUTY = ['PROPERTIES_VIEW', 'FINANCE_DOCUMENTS_VALIDATE', 'SYNDIC_EDIT'];

    /** Permissions effectives fraîches par compte ; acteur ni super-admin ni administrateur par défaut. */
    function perms(map: Record<string, string[]>) {
      mockGetUserPermissions.mockImplementation(async (userId: string) => map[userId] ?? []);
    }
    function actorIs(opts: { admin?: boolean; superAdmin?: boolean }) {
      prismaMock.userRole.count.mockImplementation(async ({ where }: any) =>
        where.userId === 'actor' && !where.OR && opts.admin ? 1 : 0
      );
      prismaMock.user.findUnique.mockResolvedValue({ globalRole: opts.superAdmin ? 'SUPER_ADMIN' : 'USER' });
    }

    it('gestionnaire -> profil personnalisé plus riche, mot de passe imposé : 403 (même message), rien écrit', async () => {
      member(MembershipStatus.ACTIVE);
      actorIs({});
      perms({ u2: DEPUTY, actor: MANAGER });
      await expect(resetMemberPassword('u2', 't1', PW, 'actor')).rejects.toMatchObject({
        statusCode: 403,
        message: MSG
      });
      expect(mockGetUserPermissions).toHaveBeenCalledWith('u2', 't1', { fresh: true });
      expect(mockGetUserPermissions).toHaveBeenCalledWith('actor', 't1', { fresh: true });
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
      expect(tx.user.update).not.toHaveBeenCalled();
      expect(tx.passwordResetToken.create).not.toHaveBeenCalled();
      expect(sendPasswordResetEmail).not.toHaveBeenCalled();
    });

    it('gestionnaire -> profil plus riche, sans mot de passe : lien seul à l’adresse de la cible, hash et sessions intacts', async () => {
      member(MembershipStatus.ACTIVE);
      actorIs({});
      perms({ u2: DEPUTY, actor: MANAGER });
      const res = await resetMemberPassword('u2', 't1', undefined, 'actor');
      expect(tx.user.update).not.toHaveBeenCalled();
      expect(tx.refreshToken.updateMany).not.toHaveBeenCalled();
      expect(tx.passwordResetToken.create).toHaveBeenCalledTimes(1);
      expect(sendPasswordResetEmail).toHaveBeenCalledWith('a@b.c', expect.any(String), expect.anything());
      expect(res).toEqual({
        password: undefined,
        resetLinkSent: true,
        passwordReplaced: false,
        sessionsRevoked: false
      });
      // Le jeton ne sort jamais vers l'acteur.
      const token = tx.passwordResetToken.create.mock.calls[0][0].data.token;
      expect(JSON.stringify(res)).not.toContain(token);
    });

    it('membre portant plusieurs profils dont un dépasse l’acteur : protégé', async () => {
      member(MembershipStatus.ACTIVE);
      actorIs({});
      // Union Agent + Comptable vue par un gestionnaire sans les droits financiers.
      perms({ u2: [...AGENT, 'FINANCE_DOCUMENTS_CREATE', 'BILLING_EDIT'], actor: MANAGER });
      await expect(resetMemberPassword('u2', 't1', PW, 'actor')).rejects.toMatchObject({ statusCode: 403 });
      expect(tx.user.update).not.toHaveBeenCalled();
    });

    it('gestionnaire -> membre dont les droits sont inclus dans les siens : comportement inchangé', async () => {
      member(MembershipStatus.ACTIVE);
      actorIs({});
      perms({ u2: AGENT, actor: MANAGER });
      const res = await resetMemberPassword('u2', 't1', PW, 'actor');
      expect(tx.user.update).toHaveBeenCalledWith({ where: { id: 'u2' }, data: { passwordHash: expect.any(String) } });
      expect(tx.refreshToken.updateMany).toHaveBeenCalledTimes(1);
      expect(res).toMatchObject({ password: PW, passwordReplaced: true, sessionsRevoked: true });

      jest.clearAllMocks();
      const res2 = await resetMemberPassword('u2', 't1', undefined, 'actor');
      expect(tx.user.update).toHaveBeenCalledTimes(1);
      expect(res2).toMatchObject({ password: undefined, passwordReplaced: true, sessionsRevoked: true });
    });

    it('administrateur actif -> profil plus riche : mot de passe imposé accepté, sans lire les permissions', async () => {
      member(MembershipStatus.ACTIVE);
      actorIs({ admin: true });
      perms({ u2: DEPUTY, actor: [] });
      const res = await resetMemberPassword('u2', 't1', PW, 'actor');
      expect(tx.user.update).toHaveBeenCalledTimes(1);
      expect(res).toMatchObject({ password: PW, passwordReplaced: true, sessionsRevoked: true });
      expect(mockGetUserPermissions).not.toHaveBeenCalled();
    });

    it('super-admin -> profil plus riche : mot de passe imposé accepté, sans lire les permissions', async () => {
      member(MembershipStatus.ACTIVE);
      actorIs({ superAdmin: true });
      perms({ u2: DEPUTY, actor: [] });
      const res = await resetMemberPassword('u2', 't1', PW, 'actor');
      expect(tx.user.update).toHaveBeenCalledTimes(1);
      expect(res).toMatchObject({ password: PW, passwordReplaced: true });
      expect(mockGetUserPermissions).not.toHaveBeenCalled();
    });

    it('cible enrichie entre le premier contrôle et le verrou : refus rejoué sous verrou, rien écrit', async () => {
      member(MembershipStatus.ACTIVE);
      actorIs({});
      const order: string[] = [];
      tx.$executeRaw.mockImplementation(async () => {
        order.push('lock');
        return 1;
      });
      let targetReads = 0;
      mockGetUserPermissions.mockImplementation(async (userId: string) => {
        if (userId === 'actor') return MANAGER;
        targetReads += 1;
        order.push(`target-${targetReads}`);
        return targetReads === 1 ? AGENT : DEPUTY;
      });
      await expect(resetMemberPassword('u2', 't1', PW, 'actor')).rejects.toMatchObject({
        statusCode: 403,
        message: MSG
      });
      expect(order).toEqual(['target-1', 'lock', 'target-2']);
      expect(tx.user.update).not.toHaveBeenCalled();
      expect(tx.refreshToken.updateMany).not.toHaveBeenCalled();
      expect(tx.passwordResetToken.create).not.toHaveBeenCalled();
      expect(sendPasswordResetEmail).not.toHaveBeenCalled();
    });

    it('cible enrichie entre-temps, sans mot de passe : lien seul, hash déjà calculé non écrit', async () => {
      member(MembershipStatus.ACTIVE);
      actorIs({});
      let targetReads = 0;
      mockGetUserPermissions.mockImplementation(async (userId: string) => {
        if (userId === 'actor') return MANAGER;
        targetReads += 1;
        return targetReads === 1 ? AGENT : DEPUTY;
      });
      const res = await resetMemberPassword('u2', 't1', undefined, 'actor');
      expect(tx.user.update).not.toHaveBeenCalled();
      expect(tx.refreshToken.updateMany).not.toHaveBeenCalled();
      expect(res).toMatchObject({ passwordReplaced: false, sessionsRevoked: false });
    });

    it('cible désactivée entre le premier contrôle et le verrou : 409, rien écrit', async () => {
      member(MembershipStatus.ACTIVE);
      actorIs({});
      perms({ u2: AGENT, actor: MANAGER });
      tx.membership.findUnique.mockResolvedValue({ status: MembershipStatus.DISABLED });
      await expect(resetMemberPassword('u2', 't1', PW, 'actor')).rejects.toMatchObject({ statusCode: 409 });
      expect(tx.membership.findUnique).toHaveBeenCalledWith({
        where: { userId_tenantId: { userId: 'u2', tenantId: 't1' } },
        select: { status: true }
      });
      expect(tx.user.update).not.toHaveBeenCalled();
      expect(tx.passwordResetToken.create).not.toHaveBeenCalled();
    });
  });
});
