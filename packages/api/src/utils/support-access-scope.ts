/**
 * Agence à laquelle un accès support (spec 050) est restreint, d'après l'identité
 * posée par `authenticate` :
 *   - `undefined` : session ordinaire, aucune restriction ;
 *   - la chaîne : l'agence de la session, la SEULE que les gardes d'agence et de
 *     portail laissent voir ;
 *   - `null` : accès support dont l'agence manque — tout refuser (fail-closed).
 */
export function supportAccessTenantScope(
  user: { impersonationSessionId?: string; impersonationTenantId?: string } | undefined
): string | null | undefined {
  if (!user?.impersonationSessionId) return undefined;
  return typeof user.impersonationTenantId === 'string' && user.impersonationTenantId
    ? user.impersonationTenantId
    : null;
}

/**
 * Borne une liste d'éléments rattachés à une agence à celle de l'accès support.
 * Hors accès support la liste est rendue telle quelle ; pendant un accès support
 * seuls les éléments de l'agence de la session restent (portée `null` : aucun).
 */
export function restrictToSupportTenant<T>(
  items: readonly T[],
  user: { impersonationSessionId?: string; impersonationTenantId?: string } | undefined,
  tenantIdOf: (item: T) => string | null | undefined
): T[] {
  const scope = supportAccessTenantScope(user);
  if (scope === undefined) return [...items];
  if (scope === null) return [];
  return items.filter(item => tenantIdOf(item) === scope);
}
