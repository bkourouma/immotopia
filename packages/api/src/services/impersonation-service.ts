import { ClientType, MembershipStatus } from '@prisma/client';
import { prisma } from '../utils/database';
import { logger } from '../utils/logger';
import { t } from '../i18n';
import crypto from 'crypto';
import { decodeToken, generateAccessToken, verifyToken } from '../utils/jwt-utils';
import { BadRequestError, ForbiddenError, NotFoundError } from '../middleware/error-middleware';
import { logAuditEvent, recordAuditEvent } from './audit-service';
import { AuditActionKey, AuditLogEntry } from '../types/audit-types';
import { JWTPayload } from '../types/auth-types';

/**
 * Accès support du super-administrateur au compte d'un client (spec 050).
 *
 * Le super-admin ouvre une session de 30 minutes, en LECTURE SEULE, sous
 * l'identité d'un membre d'agence ou d'un client de portail. La session vit en
 * base (`ImpersonationSession`) : fermée, expirée ou dont l'initiateur a perdu
 * ses droits, elle invalide le jeton d'accès même s'il n'est pas expiré.
 * Tout est tracé dans le journal de PLATEFORME seulement.
 */

export const IMPERSONATION_DURATION_MS = 30 * 60 * 1000;
export const IMPERSONATION_READ_ONLY_CODE = 'IMPERSONATION_READ_ONLY';

export type ImpersonationEndReason = 'STOPPED' | 'EXPIRED' | 'LOGOUT' | 'REVOKED';
export type ImpersonationKind = 'MEMBER' | 'TENANT_CLIENT' | 'OWNER' | 'COOWNER';

const AUDIT_ENTITY = 'ImpersonationSession';

export interface ImpersonationTarget {
  userId: string;
  email: string;
  fullName: string | null;
  kind: ImpersonationKind;
  roleLabel: string | null;
  isActive: boolean;
  canImpersonate: boolean;
  reason?: string;
}

interface Actor {
  userId: string;
  email: string;
}

/** Absent : repris du contexte de la requête ; `null` : écrit vide. */
interface RequestMeta {
  ip?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}

/**
 * Ménage des sessions échues : il tourne pendant la requête d'un tiers (le
 * `/auth/refresh` de n'importe quel utilisateur, le démarrage d'un autre
 * super-admin). Ni son IP, ni son navigateur, ni son requestId ne vont sur la trace.
 */
const SWEEP_META: RequestMeta = { ip: null, userAgent: null, requestId: null };

/** Clients de portail : le type de client, sauf un compte ouvert au portail copropriétaire. */
async function clientKind(clientType: ClientType, details: unknown): Promise<ImpersonationKind | null> {
  // Import tardif : ce module est chargé par le middleware d'authentification, qui
  // n'a pas à tirer tout le module syndic à chaque démarrage.
  const { readCoOwnerContactIds } = await import('../lib/syndics/coowner-portal');
  if (readCoOwnerContactIds(details).length > 0) return 'COOWNER';
  switch (clientType) {
    case ClientType.OWNER:
      return 'OWNER';
    case ClientType.RENTER:
      return 'TENANT_CLIENT';
    case ClientType.CO_OWNER:
      return 'COOWNER';
    default:
      // Acheteur : aucun portail, rien à voir sous son identité.
      return null;
  }
}

/** Raison pour laquelle un compte ne peut pas être pris en main, ou `undefined` s'il le peut. */
function refusalReason(
  user: { globalRole: string; isActive: boolean },
  membershipActive: boolean,
  hasPlatformRole = false
): string | undefined {
  if (user.globalRole !== 'USER' || hasPlatformRole) return t('Compte de la plateforme : accès support impossible.');
  if (!user.isActive) return t('Compte désactivé.');
  if (!membershipActive) return t("Membre dont l'accès à l'agence n'est pas actif.");
  return undefined;
}

/**
 * Parmi ces comptes, ceux qui portent un rôle de portée PLATEFORME (A1-V1). Le
 * service de permissions accorde les droits `PLATFORM_*` d'un tel rôle à un compte
 * `USER` : il est de la plateforme même si `globalRole` n'en dit rien. Le filtre
 * de portée est refait ici sur les lignes lues, par prudence.
 */
async function platformRoleUserIds(userIds: string[]): Promise<Set<string>> {
  if (userIds.length === 0) return new Set();
  const rows = await prisma.userRole.findMany({
    where: { userId: { in: userIds }, role: { scope: 'PLATFORM' } },
    select: { userId: true, role: { select: { scope: true } } }
  });
  return new Set(rows.filter(row => row.role?.scope === 'PLATFORM').map(row => row.userId));
}

/**
 * Comptes de l'agence pouvant faire l'objet d'un accès support : ses membres et
 * ses clients de portail (locataires, propriétaires, copropriétaires).
 */
export async function listImpersonationTargets(tenantId: string): Promise<ImpersonationTarget[]> {
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true } });
  if (!tenant) throw new NotFoundError(t('Agence introuvable.'));

  const userSelect = { id: true, email: true, fullName: true, globalRole: true, isActive: true } as const;
  const [memberships, clients, userRoles] = await Promise.all([
    prisma.membership.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'asc' },
      select: { status: true, user: { select: userSelect } }
    }),
    prisma.tenantClient.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'asc' },
      select: { clientType: true, details: true, user: { select: userSelect } }
    }),
    prisma.userRole.findMany({
      where: { tenantId },
      select: { userId: true, role: { select: { name: true } } }
    })
  ]);

  const platformUsers = await platformRoleUserIds([
    ...new Set([...memberships.map(m => m.user.id), ...clients.map(c => c.user.id)])
  ]);
  const rolesByUser = new Map<string, string[]>();
  for (const row of userRoles) {
    rolesByUser.set(row.userId, [...(rolesByUser.get(row.userId) ?? []), row.role.name]);
  }

  const targets = new Map<string, ImpersonationTarget>();
  for (const member of memberships) {
    const reason = refusalReason(
      member.user,
      member.status === MembershipStatus.ACTIVE,
      platformUsers.has(member.user.id)
    );
    targets.set(member.user.id, {
      userId: member.user.id,
      email: member.user.email,
      fullName: member.user.fullName,
      kind: 'MEMBER',
      roleLabel: (rolesByUser.get(member.user.id) ?? []).sort().join(', ') || null,
      // Statut de l'accès à l'agence, pas seulement du compte (P6-07).
      isActive: member.user.isActive && member.status === MembershipStatus.ACTIVE,
      canImpersonate: reason === undefined,
      ...(reason ? { reason } : {})
    });
  }
  for (const client of clients) {
    // Un membre qui est aussi client de portail garde sa ligne de membre.
    if (targets.has(client.user.id)) continue;
    const kind = await clientKind(client.clientType, client.details);
    if (!kind) continue;
    const reason = refusalReason(client.user, true, platformUsers.has(client.user.id));
    targets.set(client.user.id, {
      userId: client.user.id,
      email: client.user.email,
      fullName: client.user.fullName,
      kind,
      roleLabel: null,
      isActive: client.user.isActive,
      canImpersonate: reason === undefined,
      ...(reason ? { reason } : {})
    });
  }
  return [...targets.values()];
}

/** Lien du compte avec l'agence : membre actif, sinon client de portail ; `null` s'il n'en a aucun. */
async function resolveKind(userId: string, tenantId: string): Promise<ImpersonationKind | null> {
  const membership = await prisma.membership.findFirst({
    where: { userId, tenantId, status: MembershipStatus.ACTIVE },
    select: { id: true }
  });
  if (membership) return 'MEMBER';
  const client = await prisma.tenantClient.findFirst({
    where: { userId, tenantId },
    select: { clientType: true, details: true }
  });
  return client ? await clientKind(client.clientType, client.details) : null;
}

/** Refus tracé dans le journal de plateforme (sans bloquer la réponse), puis erreur typée. */
function deny(actor: Actor, meta: RequestMeta, code: string, payload: Record<string, unknown>, error: Error): never {
  logAuditEvent({
    ...platformEntry(actor.userId, actor.email, AuditActionKey.IMPERSONATION_DENIED, actor.userId, meta),
    outcome: 'DENIED',
    payload: { code, ...payload }
  });
  throw error;
}

function platformEntry(
  actorUserId: string,
  actorLabel: string,
  actionKey: AuditActionKey,
  entityId: string,
  meta: RequestMeta
): AuditLogEntry {
  return {
    actorUserId,
    actorLabel,
    actorType: 'SUPER_ADMIN',
    tenantId: null,
    scope: 'PLATFORM',
    visibility: 'PLATFORM_ONLY',
    category: 'SECURITY',
    actionKey,
    entityType: AUDIT_ENTITY,
    entityId,
    ...(meta.ip !== undefined ? { ipAddress: meta.ip } : {}),
    ...(meta.userAgent !== undefined ? { userAgent: meta.userAgent } : {}),
    ...(meta.requestId !== undefined ? { requestId: meta.requestId } : {})
  };
}

/** Ce que ces services lisent du jeton d'accès : l'appelant peut être un accès support ou non. */
export type SupportClaims = { userId: string; email: string; impersonatorId?: string; impersonationSessionId?: string };

export interface StartImpersonationInput {
  actor: Actor;
  /** Jeton de l'appelant : un accès support ne s'imbrique pas. */
  claims: SupportClaims | undefined;
  targetUserId: string;
  tenantId: string;
  reason: string;
  meta: RequestMeta;
}

export interface StartedImpersonation {
  sessionId: string;
  expiresAt: Date;
  accessToken: string;
  target: { id: string; email: string; fullName: string | null; kind: ImpersonationKind };
}

/** Ouvre l'accès support : contrôles, session, trace critique et jeton d'accès de 30 minutes. */
export async function startImpersonation(input: StartImpersonationInput): Promise<StartedImpersonation> {
  const { actor, claims, targetUserId, tenantId, reason, meta } = input;
  const base = { targetUserId, tenantId };

  if (claims?.impersonationSessionId) {
    deny(
      actor,
      meta,
      'NESTED',
      base,
      new ForbiddenError(t("Un accès support est déjà en cours : terminez-le d'abord."))
    );
  }
  if (targetUserId === actor.userId) {
    deny(actor, meta, 'SELF', base, new BadRequestError(t('Vous ne pouvez pas prendre votre propre compte.')));
  }

  const target = await prisma.user.findUnique({
    where: { id: targetUserId },
    select: { id: true, email: true, fullName: true, globalRole: true, isActive: true }
  });
  if (!target) {
    deny(actor, meta, 'TARGET_NOT_FOUND', base, new NotFoundError(t('Utilisateur introuvable.')));
  }
  if (target.globalRole !== 'USER' || (await platformRoleUserIds([target.id])).has(target.id)) {
    deny(
      actor,
      meta,
      'TARGET_PLATFORM_ACCOUNT',
      { ...base, targetEmail: target.email },
      new ForbiddenError(t('Compte de la plateforme : accès support impossible.'))
    );
  }
  if (!target.isActive) {
    deny(
      actor,
      meta,
      'TARGET_INACTIVE',
      { ...base, targetEmail: target.email },
      new BadRequestError(t('Compte désactivé.'))
    );
  }
  const kind = await resolveKind(target.id, tenantId);
  if (!kind) {
    // Même réponse qu'un utilisateur inexistant : aucun oracle d'appartenance.
    deny(
      actor,
      meta,
      'TARGET_NOT_IN_TENANT',
      { ...base, targetEmail: target.email },
      new NotFoundError(t('Utilisateur introuvable.'))
    );
  }

  // Ménage opportuniste : les accès laissés ouverts sont clos (et tracés) ici.
  await closeExpiredImpersonationSessions().catch(error => {
    logger.warn('Accès support : clôture des sessions expirées impossible', {
      error: error instanceof Error ? error.message : String(error)
    });
  });

  const expiresAt = new Date(Date.now() + IMPERSONATION_DURATION_MS);
  const session = await prisma.$transaction(async tx => {
    // Un verrou consultatif par initiateur sérialise les démarrages simultanés : sans lui,
    // deux transactions ne voient aucune session ouverte et en laissent deux.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`impersonation:start:${actor.userId}`}, 0))`;
    // A1-03 : un seul accès support ouvert par initiateur. Les précédents sont
    // fermés (REVOKED) dans la même transaction que l'ouverture du nouveau : leur
    // jeton, encore non expiré, est refusé dès maintenant.
    await revokeOpenSessionsOf(tx, actor.userId, meta);
    const created = await tx.impersonationSession.create({
      data: {
        impersonatorUserId: actor.userId,
        targetUserId: target.id,
        originTenantId: tenantId,
        reason,
        expiresAt,
        ipAddress: meta.ip ?? null,
        userAgent: meta.userAgent ?? null
      },
      select: { id: true, expiresAt: true }
    });
    // Critique : pas d'accès sans sa trace, ni de trace sans accès.
    await recordAuditEvent(tx, {
      ...platformEntry(actor.userId, actor.email, AuditActionKey.IMPERSONATION_STARTED, created.id, meta),
      payload: {
        targetUserId: target.id,
        targetEmail: target.email,
        tenantId,
        reason,
        sessionId: created.id,
        kind
      }
    });
    return created;
  });

  const accessToken = generateAccessToken(
    {
      userId: target.id,
      email: target.email,
      globalRole: target.globalRole,
      impersonatorId: actor.userId,
      impersonationSessionId: session.id,
      // Agence de la session : les gardes d'agence et de portail n'en ouvrent aucune autre.
      impersonationTenantId: tenantId,
      readOnly: true
    },
    { expiresInSeconds: Math.floor(IMPERSONATION_DURATION_MS / 1000) }
  );

  return {
    sessionId: session.id,
    expiresAt: session.expiresAt,
    accessToken,
    target: { id: target.id, email: target.email, fullName: target.fullName, kind }
  };
}

/**
 * Ferme, dans la transaction `tx`, les sessions encore ouvertes de l'initiateur et
 * trace chaque fermeture comme `endImpersonationSession` (journal de plateforme,
 * personnel anonymisé). Trace transactionnelle : pas de fermeture sans sa trace.
 */
async function revokeOpenSessionsOf(
  tx: Pick<typeof prisma, 'impersonationSession' | 'user' | 'auditLog'>,
  impersonatorUserId: string,
  meta: RequestMeta
): Promise<void> {
  const open = await tx.impersonationSession.findMany({
    where: { impersonatorUserId, endedAt: null },
    select: { id: true, targetUserId: true, originTenantId: true, startedAt: true }
  });
  if (open.length === 0) return;
  await tx.impersonationSession.updateMany({
    where: { id: { in: open.map(row => row.id) }, endedAt: null },
    data: { endedAt: new Date(), endReason: 'REVOKED' satisfies ImpersonationEndReason }
  });
  const users = await tx.user.findMany({
    where: { id: { in: [impersonatorUserId, ...open.map(row => row.targetUserId)] } },
    select: { id: true, email: true }
  });
  const emailOf = (id: string) => users.find(user => user.id === id)?.email ?? id;
  for (const row of open) {
    await recordAuditEvent(tx, {
      ...platformEntry(
        impersonatorUserId,
        `${emailOf(impersonatorUserId)} (accès support : ${emailOf(row.targetUserId)})`,
        AuditActionKey.IMPERSONATION_ENDED,
        row.id,
        meta
      ),
      payload: {
        targetUserId: row.targetUserId,
        targetEmail: emailOf(row.targetUserId),
        tenantId: row.originTenantId,
        sessionId: row.id,
        endReason: 'REVOKED',
        durationSeconds: Math.round((Date.now() - row.startedAt.getTime()) / 1000)
      }
    });
  }
}

interface EndedSession {
  id: string;
  impersonatorUserId: string;
  targetUserId: string;
  originTenantId: string | null;
  startedAt: Date;
}

/**
 * Clôt une session encore ouverte et trace la fin. Idempotent : une session déjà
 * close n'est pas retracée. Renvoie la session (close ou non), `null` si elle
 * n'existe pas.
 */
export async function endImpersonationSession(
  sessionId: string,
  endReason: ImpersonationEndReason,
  meta: RequestMeta = {}
): Promise<EndedSession | null> {
  const session = await prisma.impersonationSession.findUnique({
    where: { id: sessionId },
    select: {
      id: true,
      impersonatorUserId: true,
      targetUserId: true,
      originTenantId: true,
      startedAt: true,
      endedAt: true
    }
  });
  if (!session) return null;
  if (session.endedAt) return session;

  const { count } = await prisma.impersonationSession.updateMany({
    where: { id: sessionId, endedAt: null },
    data: { endedAt: new Date(), endReason }
  });
  if (count === 0) return session; // Fermée entre-temps par une autre requête.

  const users = await prisma.user.findMany({
    where: { id: { in: [session.impersonatorUserId, session.targetUserId] } },
    select: { id: true, email: true }
  });
  const emailOf = (id: string) => users.find(user => user.id === id)?.email ?? id;
  logAuditEvent({
    ...platformEntry(
      session.impersonatorUserId,
      `${emailOf(session.impersonatorUserId)} (accès support : ${emailOf(session.targetUserId)})`,
      AuditActionKey.IMPERSONATION_ENDED,
      session.id,
      meta
    ),
    payload: {
      targetUserId: session.targetUserId,
      targetEmail: emailOf(session.targetUserId),
      tenantId: session.originTenantId,
      sessionId: session.id,
      endReason,
      durationSeconds: Math.round((Date.now() - session.startedAt.getTime()) / 1000)
    }
  });
  return session;
}

/**
 * Clôt, avec la raison `EXPIRED`, les sessions ouvertes dont l'échéance est passée.
 * Trace sans IP, navigateur ni requestId : la requête en cours est celle d'un tiers.
 */
export async function closeExpiredImpersonationSessions(limit = 50): Promise<number> {
  const stale = await prisma.impersonationSession.findMany({
    where: { endedAt: null, expiresAt: { lte: new Date() } },
    select: { id: true },
    take: limit
  });
  for (const { id } of stale) {
    await endImpersonationSession(id, 'EXPIRED', SWEEP_META);
  }
  return stale.length;
}

export interface ImpersonationAccessCheck {
  ok: boolean;
  impersonatorEmail?: string;
  targetEmail?: string;
  /** Agence de la session (relue en base), seule ouverte sous ce jeton. */
  tenantId?: string;
}

/**
 * Le jeton d'accès support est-il encore valable ? Relit la session (ouverte, non
 * expirée, bien celle de ce couple initiateur/cible ET de cette agence) et exige
 * que l'initiateur soit toujours un super-admin actif et la cible un compte client
 * (`USER`) actif : une cible promue sur la plateforme pendant l'accès le révoque.
 * Sinon la session est close (`EXPIRED` ou `REVOKED`).
 *
 * Agence (constat A1-01) : la revendication `impersonationTenantId` doit être
 * présente et égale à `originTenantId` ; un jeton sans agence, une agence qui
 * diffère, ou une session sans agence en base sont refusés (fail-closed).
 */
export async function checkImpersonationAccess(claims: JWTPayload): Promise<ImpersonationAccessCheck> {
  const sessionId = claims.impersonationSessionId;
  if (!sessionId || !claims.impersonatorId) return { ok: false };

  const session = await prisma.impersonationSession.findUnique({
    where: { id: sessionId },
    select: {
      id: true,
      impersonatorUserId: true,
      targetUserId: true,
      originTenantId: true,
      endedAt: true,
      expiresAt: true
    }
  });
  if (!session || session.endedAt) return { ok: false };
  if (session.impersonatorUserId !== claims.impersonatorId || session.targetUserId !== claims.userId) {
    return { ok: false };
  }
  const tenantId = session.originTenantId;
  if (!tenantId || typeof claims.impersonationTenantId !== 'string' || claims.impersonationTenantId !== tenantId) {
    // Jeton sans agence (émis avant ce contrôle) ou d'une autre agence : refusé, et la session
    // est close, sinon elle resterait ouverte et `/auth/refresh` (409) bloquerait le
    // super-admin jusqu'à son échéance.
    if (session.expiresAt.getTime() > Date.now()) {
      await endImpersonationSession(session.id, 'REVOKED');
    }
    return { ok: false };
  }
  if (session.expiresAt.getTime() <= Date.now()) {
    await endImpersonationSession(session.id, 'EXPIRED');
    return { ok: false };
  }

  const users = await prisma.user.findMany({
    where: { id: { in: [session.impersonatorUserId, session.targetUserId] } },
    select: { id: true, email: true, globalRole: true, isActive: true }
  });
  const impersonator = users.find(user => user.id === session.impersonatorUserId);
  const target = users.find(user => user.id === session.targetUserId);
  if (
    !impersonator ||
    impersonator.globalRole !== 'SUPER_ADMIN' ||
    !impersonator.isActive ||
    !target?.isActive ||
    target.globalRole !== 'USER'
  ) {
    await endImpersonationSession(session.id, 'REVOKED');
    return { ok: false };
  }
  // A1-V1 : une cible promue à un rôle de plateforme pendant l'accès le révoque aussi.
  if ((await platformRoleUserIds([target.id])).has(target.id)) {
    await endImpersonationSession(session.id, 'REVOKED');
    return { ok: false };
  }
  return { ok: true, impersonatorEmail: impersonator.email, targetEmail: target.email, tenantId };
}

export interface CurrentImpersonation {
  sessionId: string;
  expiresAt: string;
  readOnly: true;
  tenantId: string | null;
  impersonator: { id: string; email: string; fullName: string | null };
}

/** Bloc `impersonation` de `/api/auth/me` : `null` hors accès support. */
export async function getCurrentImpersonation(claims: SupportClaims | undefined): Promise<CurrentImpersonation | null> {
  if (!claims?.impersonationSessionId) return null;
  const session = await prisma.impersonationSession.findUnique({
    where: { id: claims.impersonationSessionId },
    select: { id: true, expiresAt: true, originTenantId: true, impersonatorUserId: true }
  });
  if (!session) return null;
  const impersonator = await prisma.user.findUnique({
    where: { id: session.impersonatorUserId },
    select: { id: true, email: true, fullName: true }
  });
  if (!impersonator) return null;
  return {
    sessionId: session.id,
    expiresAt: session.expiresAt.toISOString(),
    readOnly: true,
    tenantId: session.originTenantId,
    impersonator
  };
}

/** Chemin de retour du super-admin dans l'application, après la fin d'un accès support. */
export function impersonationReturnPath(tenantId: string | null | undefined): string {
  return tenantId ? `/admin/tenants/${tenantId}` : '/admin/tenants';
}

export type RefreshGuard = 'ACTIVE' | 'CLEAR';

/**
 * Garde de `/auth/refresh` (spec 050). Un jeton d'accès support valide ne doit jamais être
 * remplacé par un jeton super-admin complet : renvoie `ACTIVE` (le contrôleur répond 409
 * sans toucher aux cookies). Si le jeton est expiré ou illisible mais porte une session
 * support, celle-ci est close en `EXPIRED` à condition que le jeton de rafraîchissement
 * présenté appartienne à son initiateur ; les sessions échues sont aussi balayées
 * (sans jamais faire échouer le rafraîchissement).
 */
export async function guardRefreshAgainstImpersonation(
  accessToken: string | undefined,
  refreshToken: string
): Promise<RefreshGuard> {
  try {
    if (accessToken) {
      const valid = verifyToken(accessToken);
      const sessionId = valid?.impersonationSessionId;
      if (valid && sessionId) {
        const session = await prisma.impersonationSession.findUnique({
          where: { id: sessionId },
          select: { endedAt: true }
        });
        if (session && !session.endedAt) return 'ACTIVE';
      } else if (!valid) {
        const sessionId = decodeToken(accessToken)?.impersonationSessionId;
        if (sessionId) {
          const hash = crypto.createHash('sha256').update(refreshToken).digest('hex');
          const [session, owner] = await Promise.all([
            prisma.impersonationSession.findUnique({ where: { id: sessionId }, select: { impersonatorUserId: true } }),
            prisma.refreshToken.findFirst({ where: { token: hash }, select: { userId: true } })
          ]);
          if (session && owner && session.impersonatorUserId === owner.userId) {
            await endImpersonationSession(sessionId, 'EXPIRED');
          }
        }
      }
    }
    await closeExpiredImpersonationSessions();
  } catch (error) {
    logger.warn('Accès support : contrôle au rafraîchissement impossible', {
      error: error instanceof Error ? error.message : String(error)
    });
  }
  return 'CLEAR';
}
