/**
 * Registre des parcours de l'assistant de démarrage (spec 051, §1 et §8.4).
 *
 * `tracksForTenant` est PURE (aucun accès base) : elle reçoit les codes de packs et
 * l'accès aux modules déjà résolus par les droits de l'agence (`getEntitlements`) et
 * renvoie les parcours qui s'appliquent, toujours dans l'ordre de `ONBOARDING_TRACKS`.
 *
 * Les modules de chaque pack viennent du catalogue de référence (`DEFAULT_CATALOG`) :
 * aucune table pack → parcours n'est recopiée ici, sauf la restriction Patrimoine
 * (le parcours Patrimoine ne s'ouvre que par un pack Patrimoine ou Particulier, jamais
 * par un pack d'agence qui inclurait le module).
 */
import {
  DEFAULT_CATALOG,
  MODULE_KEYS,
  PARTICULIER_PACKS,
  PATRIMOINE_PACKS,
  type ModuleKeyCode
} from '../subscription/catalog';
import type { ModuleAccess } from '../subscription/entitlements';
import { agencyTrack } from './tracks/agency';
import { patrimoineTrack } from './tracks/patrimoine';
import { promoterTrack } from './tracks/promoter';
import { syndicTrack } from './tracks/syndic';
import type { OnboardingTrackDefinition, OnboardingTrackKey } from './types';

/** Tous les parcours, dans l'ordre d'affichage. */
export const ONBOARDING_TRACKS: readonly OnboardingTrackDefinition[] = [
  agencyTrack,
  syndicTrack,
  promoterTrack,
  patrimoineTrack
];

export interface TenantTrack {
  track: OnboardingTrackDefinition;
  /** Codes des packs de l'agence qui ouvrent ce parcours ; [] si déduit des modules. */
  packs: string[];
}

export interface TracksForTenantInput {
  /** Codes détenus par l'agence (packs, éventuellement extensions : ignorées). */
  packs: readonly string[];
  /** Accès aux modules, utilisé seulement quand aucun pack n'est reconnu. */
  moduleAccess?: Partial<Record<ModuleKeyCode, ModuleAccess>>;
}

const TRACK_BY_MODULE: Record<ModuleKeyCode, OnboardingTrackKey> = {
  MODULE_AGENCY: 'AGENCY',
  MODULE_SYNDIC: 'SYNDIC',
  MODULE_PROMOTER: 'PROMOTER',
  MODULE_PATRIMOINE: 'PATRIMOINE'
};

/** Seuls ces packs ouvrent le parcours Patrimoine (H5). */
const PATRIMOINE_TRACK_PACKS: ReadonlySet<string> = new Set([...PATRIMOINE_PACKS, ...PARTICULIER_PACKS]);

const MODULES_BY_PACK: ReadonlyMap<string, readonly ModuleKeyCode[]> = new Map(
  DEFAULT_CATALOG.filter(item => item.kind === 'PACK').map((item): [string, readonly ModuleKeyCode[]] => [
    item.code,
    item.modules
  ])
);

/** Parcours ouverts par un code de pack ; [] pour une extension ou un code inconnu. */
function trackKeysForPack(code: string): OnboardingTrackKey[] {
  const modules = MODULES_BY_PACK.get(code) ?? [];
  return modules
    .filter(moduleKey => moduleKey !== 'MODULE_PATRIMOINE' || PATRIMOINE_TRACK_PACKS.has(code))
    .map(moduleKey => TRACK_BY_MODULE[moduleKey]);
}

/** Parcours → packs qui l'ouvrent, packs dans l'ordre reçu et sans doublon. */
function packsByTrack(packs: readonly string[]): Map<OnboardingTrackKey, string[]> {
  const result = new Map<OnboardingTrackKey, string[]>();
  for (const code of packs) {
    for (const key of trackKeysForPack(code)) {
      const opened = result.get(key) ?? [];
      if (!opened.includes(code)) opened.push(code);
      result.set(key, opened);
    }
  }
  return result;
}

/** Repli sans pack reconnu : un parcours par module ouvert (FULL ou READ_ONLY). */
function packsByOpenModule(
  moduleAccess: Partial<Record<ModuleKeyCode, ModuleAccess>> | undefined
): Map<OnboardingTrackKey, string[]> {
  const result = new Map<OnboardingTrackKey, string[]>();
  for (const moduleKey of MODULE_KEYS) {
    const access = moduleAccess?.[moduleKey];
    if (access && access !== 'NONE') result.set(TRACK_BY_MODULE[moduleKey], []);
  }
  return result;
}

/**
 * Parcours de l'agence. Plusieurs packs ouvrant le même parcours n'en donnent qu'un,
 * avec leurs codes cumulés. Sans aucun pack reconnu : parcours déduits des modules
 * ouverts (`packs: []`) ; à défaut, aucun parcours.
 */
export function tracksForTenant(input: TracksForTenantInput): TenantTrack[] {
  const fromPacks = packsByTrack(input.packs);
  const opened = fromPacks.size > 0 ? fromPacks : packsByOpenModule(input.moduleAccess);
  return ONBOARDING_TRACKS.filter(track => opened.has(track.key)).map(track => ({
    track,
    packs: [...(opened.get(track.key) ?? [])]
  }));
}
