import { Prisma } from '@prisma/client';
import { AuditLogEntry } from '../types/audit-types';
import { getAuditCatalogEntry } from '../types/audit-catalog';
import { getRequestContext, RequestContextData } from '../utils/request-context';
import { logger } from '../utils/logger';

/**
 * Construit la ligne `audit_logs` à partir de ce que l'appelant fournit, du
 * contexte de requête et du catalogue (ADR-006).
 *
 * Fonction pure hors lecture du contexte ambiant : l'enrichissement a lieu au
 * moment de l'appel (dans la requête, donc avec acteur et agence), jamais au
 * moment de la vidange de la file, qui tourne hors de toute requête.
 *
 * Règle d'or : **une valeur fournie par l'appelant l'emporte toujours**.
 * `undefined` = non fourni (on complète) ; `null` = fourni, vide (on respecte).
 */

/** Ligne prête à être écrite par `createMany` / `create`. */
export type AuditRow = Prisma.AuditLogUncheckedCreateInput;

export const REDACTED = '[masqué]';

/**
 * Mots qui rendent une clé sensible. La clé est découpée en mots
 * (`passwordHash` → password, hash ; `new_token` → new, token) pour ne pas
 * masquer `footprint` à cause de « otp ». Plutôt trop prudent que l'inverse :
 * `tokenCount` est masqué aussi.
 */
const SENSITIVE_WORDS = new Set([
  'password',
  'passwd',
  'secret',
  'token',
  'authorization',
  'cookie',
  'otp',
  'iban',
  'cvv'
]);
const SENSITIVE_JOINED = /(password|secret|apikey|privatekey|cardnumber)/;

function isSensitiveKey(key: string): boolean {
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  return words.some(word => SENSITIVE_WORDS.has(word)) || SENSITIVE_JOINED.test(words.join(''));
}

const MAX_DEPTH = 6;

/**
 * Copie `value` en masquant toute clé sensible (liste commune + `extraKeys` du
 * catalogue). Profondeur bornée : une structure cyclique ou démesurée ne bloque
 * jamais l'écriture d'un événement.
 */
export function redactAuditData(value: unknown, extraKeys: string[] = [], depth = 0): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (depth >= MAX_DEPTH) {
    return REDACTED;
  }
  if (value instanceof Date) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(item => redactAuditData(item, extraKeys, depth + 1));
  }
  const extra = new Set(extraKeys);
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    out[key] = isSensitiveKey(key) || extra.has(key) ? REDACTED : redactAuditData(child, extraKeys, depth + 1);
  }
  return out;
}

const unknownKeysWarned = new Set<string>();

/** Une clé hors catalogue est fermée par défaut ; on le dit une fois par clé. */
function warnUnknownKey(actionKey: string): void {
  if (unknownKeysWarned.has(actionKey)) {
    return;
  }
  unknownKeysWarned.add(actionKey);
  logger.warn('Audit: action absente du catalogue, visibilité PLATFORM_ONLY par défaut', { actionKey });
}

function toJson(value: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull {
  return (value ?? Prisma.DbNull) as Prisma.InputJsonValue | typeof Prisma.DbNull;
}

export function buildAuditRow(
  entry: AuditLogEntry,
  ctx: RequestContextData | undefined = getRequestContext()
): AuditRow {
  const actor = ctx?.actor;
  const catalog = getAuditCatalogEntry(entry.actionKey);
  if (!catalog) {
    warnUnknownKey(entry.actionKey);
  }

  // Accès support (spec 050) : un `actorUserId` passé explicitement par l'appelant désigne la
  // cible (`req.user.userId`). L'acteur reste le super-admin ; la cible va dans le payload.
  // Exception : un `actorUserId: null` EXPLICITE, sans type d'acteur ou de type SYSTEM, est un
  // évènement système (ex. rapprochement avec la passerelle déclenché par une lecture). Il reste
  // ce qu'il serait hors accès : ni super-admin, ni libellé, ni IP ni navigateur de la requête,
  // ni identifiant de session, et sa visibilité normale. Un acteur ABSENT (`undefined`) reste
  // attribué au super-admin, comme un `null` déclaré PORTAL ou USER (action d'une personne).
  const supportRequest = actor?.supportAccess === true;
  const systemEvent =
    supportRequest && entry.actorUserId === null && (entry.actorType === undefined || entry.actorType === 'SYSTEM');
  const support = supportRequest && !systemEvent;
  const explicitActor = entry.actorUserId !== undefined ? entry.actorUserId : undefined;
  const actorUserId = support
    ? (actor?.userId ?? null)
    : explicitActor !== undefined
      ? explicitActor
      : (actor?.userId ?? null);
  const supportTargetUserId = support && explicitActor && explicitActor !== actor?.userId ? explicitActor : null;
  // Toute ligne écrite pendant un accès support porte aussi l'identifiant de la session.
  const supportSessionId = support ? (actor?.impersonationSessionId ?? null) : null;
  const supportNotes = {
    ...(supportSessionId ? { impersonationSessionId: supportSessionId } : {}),
    ...(supportTargetUserId ? { supportTargetUserId } : {})
  };
  const entryPayload =
    Object.keys(supportNotes).length > 0 &&
    (entry.payload == null || (typeof entry.payload === 'object' && !Array.isArray(entry.payload)))
      ? { ...((entry.payload as Record<string, unknown> | null | undefined) ?? {}), ...supportNotes }
      : entry.payload;
  const tenantId = entry.tenantId !== undefined ? entry.tenantId : (actor?.tenantId ?? null);

  // Une ligne sans agence n'est lisible par aucune agence : on ne lui laisse
  // pas une visibilité TENANT qui ne voudrait rien dire.
  // Accès support (spec 050) : l'agence ne voit rien de ce que le super-admin fait sous
  // l'identité d'un de ses clients, quoi que demandent l'appelant ou le catalogue (un
  // évènement système garde la visibilité qu'il aurait hors accès, voir plus haut).
  const visibility =
    support || !tenantId ? 'PLATFORM_ONLY' : (entry.visibility ?? catalog?.visibility ?? 'PLATFORM_ONLY');
  const redact = catalog?.redact ?? [];

  return {
    actorUserId: actorUserId || null,
    tenantId: tenantId || null,
    actionKey: entry.actionKey,
    entityType: entry.entityType,
    entityId: entry.entityId,
    // Évènement système sous accès support : l'IP et le navigateur de la requête sont ceux du super-admin.
    ipAddress: systemEvent ? null : entry.ipAddress !== undefined ? entry.ipAddress : (ctx?.ip ?? null),
    userAgent: systemEvent ? null : entry.userAgent !== undefined ? entry.userAgent : (ctx?.userAgent ?? null),
    payload: toJson(entryPayload == null ? null : redactAuditData(entryPayload, redact)),
    changes: toJson(entry.changes == null ? null : redactAuditData(entry.changes, redact)),
    createdAt: entry.createdAt ?? new Date(),
    scope: entry.scope ?? (tenantId ? 'TENANT' : 'PLATFORM'),
    visibility,
    category: entry.category ?? catalog?.category ?? 'DATA',
    outcome: entry.outcome ?? 'SUCCESS',
    actorType: support
      ? (actor?.type ?? 'SUPER_ADMIN')
      : systemEvent
        ? 'SYSTEM'
        : (entry.actorType ?? actor?.type ?? (actorUserId ? 'USER' : 'SYSTEM')),
    actorLabel: support
      ? (actor?.label ?? null)
      : systemEvent
        ? (entry.actorLabel ?? null)
        : entry.actorLabel !== undefined
          ? entry.actorLabel
          : (actor?.label ?? null),
    requestId: entry.requestId !== undefined ? entry.requestId : (ctx?.requestId ?? null),
    source: entry.source !== undefined ? entry.source : ctx ? 'http' : null
  };
}
