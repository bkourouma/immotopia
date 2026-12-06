/**
 * Contexte d'un calcul de l'assistant de démarrage (spec 051) et petits utilitaires
 * partagés par tous les parcours. Lecture seule : aucune écriture en base ici.
 */
import type { OnboardingContext, OnboardingDb } from './types';

export interface CreateOnboardingContextInput {
  tenantId: string;
  tenantType: string;
  packs: readonly string[];
  features: readonly string[];
  db: OnboardingDb;
  /** Objectifs écartés de l'agence (`loadSkippedKeys`) ; vide par défaut. */
  skippedKeys?: Iterable<string>;
}

/**
 * Fabrique le contexte d'un calcul. `memo` partage la même promesse entre les objectifs
 * qui demandent la même clé ; une promesse rejetée est oubliée, pour qu'une erreur de
 * chargement n'empoisonne ni les autres clés ni un nouvel essai.
 */
export function createOnboardingContext(input: CreateOnboardingContextInput): OnboardingContext {
  const cache = new Map<string, Promise<unknown>>();
  function memo<T>(key: string, load: () => Promise<T>): Promise<T> {
    const cached = cache.get(key);
    if (cached) return cached as Promise<T>;
    const pending = Promise.resolve().then(load);
    cache.set(key, pending);
    pending.catch(() => {
      if (cache.get(key) === pending) cache.delete(key);
    });
    return pending;
  }
  return {
    tenantId: input.tenantId,
    tenantType: input.tenantType,
    packs: [...input.packs],
    features: [...input.features],
    db: input.db,
    skippedKeys: new Set(input.skippedKeys ?? []),
    memo
  };
}

/** Vrai si la lecture renvoie une ligne (résultat de `findFirst` / `findUnique`). */
export async function exists(query: Promise<unknown>): Promise<boolean> {
  return (await query) != null;
}

/** Vrai si un `count` renvoie au moins 1. */
export async function atLeastOne(query: Promise<number>): Promise<boolean> {
  return (await query) > 0;
}

/** Texte renseigné (ni null, ni vide, ni blanc). */
export function isFilled(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Chemin web absolu dans l'espace de l'agence : `tenantHref(ctx, '/settings')` →
 * `/tenant/<id>/settings`. Le chemin donné commence par « / » (ajouté sinon).
 */
export function tenantHref(ctx: Pick<OnboardingContext, 'tenantId'>, path: string): string {
  const suffix = path.startsWith('/') ? path : `/${path}`;
  return `/tenant/${encodeURIComponent(ctx.tenantId)}${suffix}`;
}

/** Vrai si l'agence détient ce pack ou cette extension. */
export function hasPack(ctx: Pick<OnboardingContext, 'packs'>, code: string): boolean {
  return ctx.packs.includes(code);
}

/** Vrai si la fonctionnalité est ouverte par les droits de l'agence. */
export function hasFeature(ctx: Pick<OnboardingContext, 'features'>, feature: string): boolean {
  return ctx.features.includes(feature);
}
