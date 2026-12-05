/**
 * Assistant de démarrage (spec 051, §8.1) : calcul de l'avancement d'une agence et
 * objectifs écartés (« non concerné »).
 *
 * Cache en mémoire de 30 s par agence du résultat BRUT du moteur (statuts et liens) :
 * jamais des libellés traduits ni de `canManage`. Le rendu (`renderOnboardingProgress`)
 * se refait à chaque requête, dans la langue de la requête, avec le `canManage` de
 * l'utilisateur courant.
 *
 * Concurrence : deux lectures simultanées d'une même agence partagent le même calcul ;
 * chaque calcul porte un numéro d'ordre, et une invalidation survenue pendant un calcul
 * l'empêche d'entrer en cache (il sert seulement les appelants qui l'attendaient).
 *
 * `fresh` (`?fresh=1`, ouvert à tout collaborateur) ne contourne pas ces protections :
 * il rejoint un calcul en cours encore valable et se contente d'une valeur en cache de
 * moins de `ONBOARDING_FRESH_MIN_INTERVAL_MS`. Une écriture de l'assistant vide le cache
 * de l'agence : la lecture qui la suit recalcule donc toujours, sans attendre ce délai.
 */
import { t } from '../i18n';
import { evaluateOnboarding, renderOnboardingProgress, type RawOnboardingProgress } from '../lib/onboarding/engine';
import { createOnboardingContext } from '../lib/onboarding/context';
import { tracksForTenant, type TenantTrack } from '../lib/onboarding/registry';
import { loadSkippedKeys, skipObjective, unskipObjective } from '../lib/onboarding/skipped-objectives';
import type { OnboardingProgress } from '../lib/onboarding/types';
import { isItemEffective, type TenantEntitlements } from '../lib/subscription/entitlements';
import { NotFoundError } from '../middleware/error-middleware';
import { prisma } from '../utils/database';
import { hasPermission } from './permission-service';
import { getEntitlements } from './subscription-v2-service';

export const ONBOARDING_CACHE_TTL_MS = 30_000;

/**
 * Âge minimal d'une entrée en cache pour qu'une demande `fresh` la recalcule : en deçà,
 * la valeur en cache est servie. Borne le coût d'un `?fresh=1` répété (≈ 86 lectures
 * par calcul) à un calcul toutes les 5 s par agence.
 */
export const ONBOARDING_FRESH_MIN_INTERVAL_MS = 5_000;

/** Au-delà, les entrées expirées sont purgées, puis les plus anciennes. */
const MAX_CACHE_ENTRIES = 1000;

/** Permission qui ouvre « Non concerné » et « Réactiver » (paramétrage de l'agence). */
const MANAGE_PERMISSION = 'TENANT_SETTINGS_EDIT';

interface CacheEntry {
  value: RawOnboardingProgress;
  /** Numéro d'ordre du calcul qui a produit la valeur. */
  seq: number;
  storedAt: number;
  expiresAt: number;
}

interface InflightComputation {
  seq: number;
  promise: Promise<RawOnboardingProgress>;
}

/** Compteur monotone : numéros des calculs et des invalidations, dans un même ordre. */
let sequence = 0;
/** Toute valeur calculée avant ce numéro est périmée, quelle que soit l'agence. */
let globalInvalidatedAt = 0;
const invalidatedAt = new Map<string, number>();
const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, InflightComputation>();

function nextSeq(): number {
  sequence += 1;
  return sequence;
}

/** Vrai si un calcul démarré sous ce numéro n'a été suivi d'aucune invalidation. */
function isCurrent(tenantId: string, seq: number): boolean {
  return seq > globalInvalidatedAt && seq > (invalidatedAt.get(tenantId) ?? 0);
}

function invalidateTenant(tenantId: string): void {
  cache.delete(tenantId);
  inflight.delete(tenantId);
  invalidatedAt.set(tenantId, nextSeq());
  if (invalidatedAt.size > MAX_CACHE_ENTRIES) {
    // Repli prudent : périmer tout calcul en cours plutôt que garder une marque par agence.
    invalidatedAt.clear();
    globalInvalidatedAt = nextSeq();
  }
}

/** Pour les tests : vide le cache d'une agence, ou tout. */
export function clearOnboardingCache(tenantId?: string): void {
  if (tenantId) {
    invalidateTenant(tenantId);
    return;
  }
  cache.clear();
  inflight.clear();
  invalidatedAt.clear();
  globalInvalidatedAt = nextSeq();
}

function pruneCache(now: number): void {
  if (cache.size < MAX_CACHE_ENTRIES) return;
  for (const [tenantId, entry] of cache) {
    if (entry.expiresAt <= now) cache.delete(tenantId);
  }
  // Map garde l'ordre d'insertion : les premières clés sont les plus anciennes.
  for (const tenantId of cache.keys()) {
    if (cache.size < MAX_CACHE_ENTRIES) break;
    cache.delete(tenantId);
  }
}

function storeResult(tenantId: string, seq: number, value: RawOnboardingProgress): void {
  if (!isCurrent(tenantId, seq)) return;
  const existing = cache.get(tenantId);
  if (existing && existing.seq > seq) return;
  const now = Date.now();
  cache.delete(tenantId);
  pruneCache(now);
  cache.set(tenantId, { value, seq, storedAt: now, expiresAt: now + ONBOARDING_CACHE_TTL_MS });
}

/** Codes des extensions souscrites et en vigueur (`getEntitlements().packs` n'a que les packs). */
async function loadActiveExtensionCodes(tenantId: string, now: Date): Promise<string[]> {
  const items = await prisma.subscriptionItem.findMany({
    where: { tenantId, status: { not: 'ENDED' }, catalogItem: { kind: 'EXTENSION' } },
    select: { status: true, startsAt: true, endsAt: true, catalogItem: { select: { code: true } } }
  });
  return items.filter(item => isItemEffective(item, now)).map(item => item.catalogItem.code);
}

async function loadTenantType(tenantId: string): Promise<string> {
  const tenant = await prisma.tenant.findFirst({ where: { id: tenantId }, select: { type: true } });
  if (!tenant) throw new NotFoundError(t('Agence introuvable.'));
  return tenant.type;
}

function tenantTracksFor(entitlements: TenantEntitlements): TenantTrack[] {
  return tracksForTenant({ packs: entitlements.packs, moduleAccess: entitlements.moduleAccess });
}

/** Calcul complet, sans cache. */
async function computeRawProgress(tenantId: string): Promise<RawOnboardingProgress> {
  const [entitlements, extensions, tenantType, skippedKeys] = await Promise.all([
    getEntitlements(tenantId),
    loadActiveExtensionCodes(tenantId, new Date()),
    loadTenantType(tenantId),
    loadSkippedKeys(prisma, tenantId)
  ]);
  const ctx = createOnboardingContext({
    tenantId,
    tenantType,
    packs: [...new Set([...entitlements.packs, ...extensions])],
    features: entitlements.features,
    db: prisma,
    skippedKeys
  });
  return evaluateOnboarding(tenantTracksFor(entitlements), ctx);
}

/** Lance un calcul partagé ; une promesse rejetée n'est jamais mise en cache. */
function startComputation(tenantId: string): Promise<RawOnboardingProgress> {
  const seq = nextSeq();
  const promise = computeRawProgress(tenantId);
  inflight.set(tenantId, { seq, promise });
  const release = () => {
    if (inflight.get(tenantId)?.seq === seq) inflight.delete(tenantId);
  };
  promise.then(value => {
    storeResult(tenantId, seq, value);
    release();
  }, release);
  return promise;
}

/**
 * Valeur brute de l'agence. Sans `fresh` : l'entrée en cache tant qu'elle n'a pas expiré.
 * Avec `fresh` : l'entrée en cache seulement si elle a moins de
 * `ONBOARDING_FRESH_MIN_INTERVAL_MS`. Dans les deux cas, un calcul en cours qu'aucune
 * invalidation n'a périmé est rejoint plutôt que doublé. Le cache ne contient jamais une
 * valeur périmée : toute invalidation retire l'entrée de l'agence.
 */
async function getRawProgress(tenantId: string, fresh: boolean): Promise<RawOnboardingProgress> {
  const now = Date.now();
  const entry = cache.get(tenantId);
  if (entry) {
    const usable = fresh ? now - entry.storedAt < ONBOARDING_FRESH_MIN_INTERVAL_MS : entry.expiresAt > now;
    if (usable) return entry.value;
  }
  const running = inflight.get(tenantId);
  if (running && isCurrent(tenantId, running.seq)) return running.promise;
  return startComputation(tenantId);
}

/**
 * Avancement de l'agence pour l'utilisateur courant. Libellés traduits dans la langue
 * de la requête ; `canManage` calculé pour cet utilisateur, jamais mis en cache.
 */
export async function getOnboardingProgress(
  tenantId: string,
  userId: string,
  options: { fresh?: boolean } = {}
): Promise<OnboardingProgress> {
  const [raw, canManage] = await Promise.all([
    getRawProgress(tenantId, options.fresh === true),
    hasPermission(userId, MANAGE_PERMISSION, tenantId)
  ]);
  return renderOnboardingProgress(raw, { canManage });
}

/** Clés de tous les objectifs des parcours ouverts à l'agence (applicables ou non). */
async function knownObjectiveKeys(tenantId: string): Promise<Set<string>> {
  const tenantTracks = tenantTracksFor(await getEntitlements(tenantId));
  const keys = new Set<string>();
  for (const { track } of tenantTracks) {
    for (const stage of track.stages) {
      for (const objective of stage.objectives) keys.add(objective.key);
    }
  }
  return keys;
}

/**
 * Écarte (`skipped: true`) ou réactive un objectif, puis renvoie l'avancement recalculé.
 * Idempotent. La clé doit appartenir à un parcours ouvert à l'agence, sinon
 * `NotFoundError` sans aucune écriture. La permission est vérifiée par la route.
 */
export async function setObjectiveSkipped(
  tenantId: string,
  userId: string,
  objectiveKey: string,
  skipped: boolean
): Promise<OnboardingProgress> {
  const known = await knownObjectiveKeys(tenantId);
  if (!known.has(objectiveKey)) throw new NotFoundError(t('Objectif introuvable.'));
  if (skipped) await skipObjective(prisma, tenantId, objectiveKey, userId);
  else await unskipObjective(prisma, tenantId, objectiveKey);
  // L'invalidation retire l'entrée en cache et périme le calcul en cours : la lecture
  // qui suit recalcule toujours, quel que soit l'âge de l'ancienne valeur.
  invalidateTenant(tenantId);
  return getOnboardingProgress(tenantId, userId, { fresh: true });
}
