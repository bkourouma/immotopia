/**
 * État partagé de l'accès support (super-admin connecté en lecture seule au
 * compte d'un client). Module sans import : `api-client` le lit sans créer de
 * cycle, `AuthContext` l'écrit dès que `/auth/me` porte `impersonation`.
 */

/** Évènement DOM émis quand l'API refuse une écriture : `detail.message` est affichable tel quel. */
export const IMPERSONATION_READ_ONLY_EVENT = 'immotopia:impersonation-read-only';

/**
 * Évènement DOM émis quand `/auth/refresh` répond 409 `IMPERSONATION_ACTIVE` : cet onglet porte
 * encore une session ordinaire alors qu'un accès support est ouvert. `AuthContext` relit alors
 * `/auth/me` pour passer en mode support (bandeau, lecture seule).
 */
export const IMPERSONATION_ACTIVE_EVENT = 'immotopia:impersonation-active';

export interface ImpersonationReadOnlyEventDetail {
  message: string;
}

let impersonationActive = false;

export function setImpersonationActive(active: boolean): void {
  impersonationActive = active;
}

export function isImpersonationActive(): boolean {
  return impersonationActive;
}
