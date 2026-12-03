import { isSensitivePath } from '../../src/lib/ai/gateway/path-rules';
import { findCatalogEntry, findWritableEntry, getCatalogEntries } from '../../src/lib/ai/gateway/catalog';

/**
 * A5-02 : la configuration du compte marchand d'une copropriété (identifiant marchand, clé API), ses
 * réglages de paiement déclaré, ses reversements et les comptes de réception sont interdits à
 * l'assistant (SECURITY.md §12, passerelle de paiement), en lecture comme en écriture, en français
 * comme en anglais.
 */
describe('passerelle IA : paiement en ligne et comptes de réception', () => {
  const syndic = '/api/tenants/:tenantId/syndics/:syndicId';

  it.each([
    `${syndic}/paiement-en-ligne/configuration`,
    `${syndic}/paiement-en-ligne/configuration/test`,
    `${syndic}/paiements-declares/reglages`,
    `${syndic}/paiement-en-ligne/reversements`,
    `${syndic}/paiement-en-ligne/solde`,
    '/api/tenants/:tenantId/crm/contacts-search/export',
    `${syndic}/receiving-accounts`,
    `${syndic}/receiving-accounts/:accountId`,
    '/api/tenants/:tenantId/settings/receiving-accounts',
    '/api/tenants/:tenantId/settings/receiving-accounts/:accountId'
  ])('%s est sensible', path => {
    expect(isSensitivePath(path)).toBe(true);
  });

  it('les autres routes du paiement en ligne restent ordinaires', () => {
    expect(isSensitivePath(`${syndic}/paiement-en-ligne/statut`)).toBe(false);
    expect(isSensitivePath('/api/tenants/:tenantId/crm/contacts-search')).toBe(false);
    expect(isSensitivePath(`${syndic}/paiements-declares`)).toBe(false);
  });

  it('la configuration marchande du catalogue est sensible et non proposable en écriture', () => {
    const id = `PUT ${syndic}/paiement-en-ligne/configuration`;
    const entry = findCatalogEntry(id);
    expect(entry).toBeDefined();
    expect(entry?.sensitive).toBe(true);
    expect(findWritableEntry(id)).toBeUndefined();
  });

  it("le solde du compte marchand et l'export de contacts sont sensibles dans le catalogue", () => {
    const solde = findCatalogEntry(`GET ${syndic}/paiement-en-ligne/solde`);
    const exportContacts = findCatalogEntry('POST /api/tenants/:tenantId/crm/contacts-search/export');
    expect(solde?.sensitive).toBe(true);
    expect(exportContacts?.sensitive).toBe(true);
  });

  it("la recherche d'entrée inscriptible refuse l'export de contacts", () => {
    expect(findWritableEntry('POST /api/tenants/:tenantId/crm/contacts-search/export')).toBeUndefined();
  });

  it('toute entrée du catalogue sur ces chemins est sensible (lecture et écriture)', () => {
    const entries = getCatalogEntries().filter(entry =>
      /paiement-en-ligne\/(configuration|reversements|solde)|contacts-search\/export|paiements-declares\/reglages|reversement|receiving-accounts/.test(
        entry.path
      )
    );
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.filter(entry => !entry.sensitive).map(entry => entry.id)).toEqual([]);
    for (const entry of entries.filter(item => item.method !== 'GET')) {
      expect(findWritableEntry(entry.id)).toBeUndefined();
    }
  });
});
