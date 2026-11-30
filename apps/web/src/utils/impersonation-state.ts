/**
 * État partagé de l'accès support (super-admin connecté en lecture seule au
 * compte d'un client). Module sans import : `api-client` le lit sans créer de
 * cycle, `AuthContext` l'écrit dès que `/auth/me` porte `impersonation`.
 *
 * Il est dans le chunk d'entrée (importé par `api-client`) : n'y ajouter que le
 * strict nécessaire (budget §8.1). Le 403 `IMPERSONATION_READ_ONLY` est traité
 * par `<ImpersonationBanner>`, le 409 `IMPERSONATION_ACTIVE` par un rechargement
 * de la page dans `refreshSession`.
 */

let impersonationActive = false;

export function setImpersonationActive(active: boolean): void {
  impersonationActive = active;
}

export function isImpersonationActive(): boolean {
  return impersonationActive;
}
