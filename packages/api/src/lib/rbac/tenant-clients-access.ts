/**
 * Droits qui ouvrent l'annuaire des clients de l'agence (`TenantClient` : nom et
 * e-mail). Ce sont les droits d'ecriture des ecrans qui y choisissent un client :
 *
 * - proprietaire d'un bien : creation et modification d'un bien ;
 * - vendeur d'un mandat de vente : `POST /sales/mandates` (CRM_DEALS_EDIT) ;
 * - co-locataire d'un bail : `POST /rental/leases/:id/co-renters`.
 *
 * Un seul de ces droits suffit. Partage par `GET /:tenantId/clients` et par le
 * bloc `clients` de `GET /:tenantId`, qui ne doit pas contourner la premiere. Les
 * autres lectures d'un client (generateur de documents, paiements) ont leurs
 * propres droits.
 */
export const TENANT_CLIENTS_READ_PERMISSIONS: string[] = [
  'PROPERTIES_CREATE',
  'PROPERTIES_EDIT',
  'CRM_DEALS_EDIT',
  'RENTAL_LEASES_EDIT'
];
