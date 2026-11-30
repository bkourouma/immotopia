/**
 * Request-scoped context (IP, User-Agent, request id, actor) for audit and logging.
 * Uses AsyncLocalStorage so services can access the current request's client IP
 * without passing req through every layer.
 *
 * The store object is created before authentication and completed afterwards
 * (`setAuditActor`), so audit events written deep in a service know who acted
 * and for which agency without every caller passing it.
 */
import { AsyncLocalStorage } from 'async_hooks';

export type AuditActorKind = 'USER' | 'SUPER_ADMIN' | 'PORTAL' | 'SYSTEM' | 'AI';

export interface RequestActor {
  userId?: string;
  type?: AuditActorKind;
  tenantId?: string;
  /** Display name or e-mail at the time of the action. */
  label?: string;
  /**
   * Accès support (spec 050) : la requête est faite par un super-administrateur
   * sous l'identité d'un client. L'acteur reste le super-admin, et tout
   * événement d'audit écrit pendant la requête est réservé à la plateforme.
   */
  supportAccess?: boolean;
  /**
   * Accès support : identifiant de la session (`ImpersonationSession`). Reporté
   * dans la charge utile de toute ligne d'audit écrite pendant la requête.
   */
  impersonationSessionId?: string;
}

export interface RequestContextData {
  ip: string | null;
  userAgent: string | null;
  requestId?: string;
  actor?: RequestActor;
}

const asyncLocalStorage = new AsyncLocalStorage<RequestContextData>();

export function getRequestContext(): RequestContextData | undefined {
  return asyncLocalStorage.getStore();
}

export function runWithRequestContext<T>(context: RequestContextData, fn: () => T): T {
  return asyncLocalStorage.run(context, fn);
}

/**
 * Completes the actor of the current request. Merges into the existing actor
 * (authentication sets the user, tenant resolution adds the agency later).
 * No-op outside a request (jobs, scripts, tests).
 */
export function setAuditActor(actor: RequestActor): void {
  const store = asyncLocalStorage.getStore();
  if (!store) {
    return;
  }
  if (store.actor?.supportAccess) {
    // Accès support : les middlewares de portail posent `type: 'PORTAL'` ; ils ne
    // doivent ni masquer le super-admin ni lever la restriction de visibilité.
    // Seule l'agence résolue s'ajoute.
    store.actor = { ...store.actor, ...(actor.tenantId ? { tenantId: actor.tenantId } : {}) };
    return;
  }
  store.actor = { ...store.actor, ...actor };
}

/**
 * Pose l'acteur d'un accès support : le super-admin (`impersonator`) agit, la
 * cible n'apparaît que dans le libellé, et la session est retenue pour être
 * reportée dans le journal. Remplace tout acteur posé plus tôt.
 */
export function setSupportAuditActor(
  impersonator: { userId: string; email: string },
  targetEmail: string,
  impersonationSessionId: string
): void {
  const store = asyncLocalStorage.getStore();
  if (!store) {
    return;
  }
  store.actor = {
    ...store.actor,
    userId: impersonator.userId,
    type: 'SUPER_ADMIN',
    label: `${impersonator.email} (accès support : ${targetEmail})`,
    supportAccess: true,
    impersonationSessionId
  };
}

export { asyncLocalStorage };
