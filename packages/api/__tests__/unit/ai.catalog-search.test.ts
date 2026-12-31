/**
 * Recherche du catalogue : des questions telles qu'un utilisateur d'agence les pose.
 * La route attendue doit sortir parmi les 5 premières (avec toutes les permissions).
 */
import { getCatalogEntries, isPermittedByCatalog, searchCapabilities } from '../../src/lib/ai/gateway/catalog';
import { isDestructive } from '../../src/lib/ai/gateway/path-rules';
import { capModelResult, MAX_MODEL_RESULT_BYTES } from '../../src/lib/ai/tools/tool-utils';
import { listCapabilitiesTool } from '../../src/lib/ai/tools/list-capabilities';
import type { CopilotToolContext } from '../../src/lib/ai/contracts';

const ALL = new Set(
  getCatalogEntries().flatMap(entry => [...(entry.permissions ?? []), ...(entry.anyOfPermissions ?? []).flat()])
);
ALL.add('PROPERTIES_VIEW');

const T = 'GET /api/tenants/:tenantId';
const F = `${T}/finance`;
const S = `${T}/syndics/:syndicId`;
const P = `${T}/patrimoine`;

const QUESTIONS: ReadonlyArray<readonly [string, string | readonly string[]]> = [
  // Gestion locative
  ['Quels sont les impayés de loyer ce mois-ci ?', `${T}/rental/installments`],
  ['Montre-moi la liste des baux en cours', `${T}/rental/leases`],
  ['Quels paiements de loyer avons-nous reçus cette semaine ?', `${T}/rental/payments`],
  ['Est-ce que la quittance de mars a été générée pour ce locataire ?', `${T}/rental/documents`],
  ['Quelles pénalités de retard ont été appliquées aux loyers ?', `${T}/rental/penalties`],
  ['Des locataires ont-ils déclaré des paiements à vérifier ?', `${T}/rental/payment-declarations`],
  ['Quel est le montant de la caution versée pour ce bail ?', `${T}/rental/leases/:leaseId/deposit`],
  ['Combien devons-nous reverser à chaque propriétaire ?', `${T}/owner-accounts`],
  ['Où en sont les relevés de gérance des propriétaires ?', `${T}/owner-statements`],
  // Syndic
  ['Quelles copropriétés gérons-nous ?', `${T}/syndics`],
  ['Quels copropriétaires sont en retard sur leurs charges ?', `${S}/retards`],
  ['Liste les appels de charges de la copropriété', `${S}/charges`],
  ['Quand a lieu la prochaine assemblée générale ?', `${S}/assemblees`],
  ['Quel est le budget prévisionnel du syndic pour cette année ?', `${S}/budgets`],
  ['Combien le syndic a-t-il encaissé de paiements ce mois ?', `${S}/paiements`],
  // Finance
  ['Quel est le solde de nos caisses et comptes bancaires ?', `${T}/treasury/accounts`],
  ['La caisse est-elle ouverte en ce moment ?', `${T}/cash-sessions/current`],
  ['Que devons-nous à nos fournisseurs ?', `${F}/suppliers/balance`],
  ['Quels clients nous doivent de l’argent depuis plus de trois mois ?', `${F}/clients/balance-agee`],
  ['Donne-moi la balance générale comptable de l’année', `${F}/accounting/trial-balance`],
  ['Quels salaires restent à payer aux employés ?', `${F}/salary-notes`],
  ['Quels bons de commande sont en attente de livraison ?', `${F}/purchase-orders`],
  // Chantiers et stock
  ['Quels sont nos chantiers en cours ?', `${F}/sites`],
  ['Est-ce qu’un chantier dépasse son budget ?', [`${F}/sites/dashboard`, `${F}/budget-alerts`]],
  ['Combien de sacs de ciment reste-t-il en stock ?', `${F}/stock/balances`],
  ['Montre les derniers mouvements de stock', `${F}/stock/movements`],
  // CRM et ventes
  ['Qui sont nos nouveaux prospects ?', `${T}/crm/contacts`],
  ['Quelles affaires sont en cours de négociation ?', `${T}/crm/deals`],
  ['Quels rendez-vous et relances sont prévus cette semaine ?', `${T}/crm/calendar`],
  ['Quels mandats de vente arrivent à expiration ?', `${T}/sales/mandates`],
  ['Combien de compromis de vente ont été signés ?', [`${T}/sales/agreements`, `${T}/sales/pipeline`]],
  ['Quelles commissions de vente ne sont pas encore encaissées ?', `${T}/sales/commissions`],
  // Patrimoine et biens
  ['Combien de biens avons-nous à louer à Cocody ?', `${T}/properties`],
  ['Quelle est la valeur nette de notre patrimoine ?', `${P}/net-worth`],
  ['Quelles assurances arrivent à échéance ?', `${P}/insurance/policies`],
  // Maintenance
  ['Quels tickets de maintenance sont encore ouverts ?', `${T}/maintenance/admin/tickets`],
  ['Donne-moi la liste de nos prestataires', `${T}/maintenance/admin/vendors`],
  ['Affiche le carnet d’entretien de cet immeuble', `${P}/maintenance-log`],
  // Administration
  ['Qui a supprimé ou modifié des données dans le journal d’audit ?', `${T}/audit`],
  ['Quels collaborateurs ont accès à notre agence ?', `${T}/users`],
  ['Où en est notre abonnement ImmoTopia et nos factures ?', `${T}/subscription/invoices`],
  // Anglais
  ['Which tenants have overdue rent?', `${T}/rental/installments`],
  ['Show me the open maintenance tickets', `${T}/maintenance/admin/tickets`],
  ['What is the current stock inventory?', `${F}/stock/balances`],
  ['List the property sale mandates', `${T}/sales/mandates`]
];

const idsFor = (query: string, permissions: ReadonlySet<string> = ALL) =>
  searchCapabilities({ query, permissions }).entries.map(entry => entry.id);

describe('searchCapabilities — questions réelles', () => {
  it.each(QUESTIONS)('%s', (question, expected) => {
    const accepted = ([] as string[]).concat(expected);
    const top = idsFor(question).slice(0, 5);
    expect({ question, top, found: accepted.some(id => top.includes(id)) }).toMatchObject({ found: true });
  });

  it('au moins 30 des 45 questions ont la route attendue au premier rang', () => {
    const first = QUESTIONS.filter(([question, expected]) =>
      ([] as string[]).concat(expected).includes(idsFor(question)[0]!)
    );
    const others = QUESTIONS.filter(q => !first.includes(q)).map(
      ([question]) => `${question} -> ${idsFor(question)[0]}`
    );
    // eslint-disable-next-line no-console
    console.info(`Premier rang : ${first.length}/${QUESTIONS.length}\n${others.join('\n')}`);
    expect(first.length).toBeGreaterThanOrEqual(30);
  });

  it('accents, casse et pluriels n’ont pas d’effet', () => {
    expect(idsFor('IMPAYES DE LOYERS')).toEqual(idsFor('impayé de loyer'));
    expect(idsFor('baux')).toContain(`${T}/rental/leases`);
  });

  it('un mot reconnu suffit ; mots vides ou inconnus seuls ne rendent rien', () => {
    expect(idsFor('quittances zzzqqq').length).toBeGreaterThan(0);
    for (const query of ['de la les des', 'quels sont les', 'show me the', 'zzzqqq xyzzy', '???']) {
      expect(idsFor(query)).toEqual([]);
    }
    expect(searchCapabilities({ query: 'les', module: 'rental', permissions: ALL }).total).toBeGreaterThan(0);
  });

  it('sans permission, la route n’apparaît pas', () => {
    for (const [question] of QUESTIONS) {
      const permissions = new Set(['PROPERTIES_VIEW']);
      for (const entry of searchCapabilities({ query: question, permissions }).entries) {
        expect(isPermittedByCatalog(entry, permissions)).toBe(true);
      }
    }
    const guarded = getCatalogEntries().find(e => e.id === `${F}/suppliers/balance`)!;
    expect(isPermittedByCatalog(guarded, new Set(['PROPERTIES_VIEW']))).toBe(false);
    expect(idsFor('Que devons-nous à nos fournisseurs ?', new Set(['PROPERTIES_VIEW']))).not.toContain(guarded.id);
  });

  it('jamais de route sensible ni destructive, en lecture comme en écriture', () => {
    const words = [
      'mot de passe',
      'password',
      'supprimer',
      'delete remove purge',
      'jeton',
      'token secret',
      'invitations'
    ];
    for (const query of words) {
      for (const kind of ['read', 'write'] as const) {
        for (const entry of searchCapabilities({ query, kind, permissions: ALL }).entries) {
          expect(entry.sensitive).toBe(false);
          expect(isDestructive(entry.method, entry.path)).toBe(false);
          expect(entry.method === 'GET').toBe(kind === 'read');
        }
      }
    }
  });
});

describe('searchCapabilities — autres formulations', () => {
  // Écrites avant de regarder leurs résultats ; hors du décompte du premier rang.
  it.each([
    ['Qui a réglé son loyer depuis lundi ?', `${T}/rental/payments`],
    ['Retrouve le reçu de loyer d’avril', `${T}/rental/documents`],
    ['Quelle quantité de fer à béton avons-nous au magasin ?', `${F}/stock/balances`],
    ['Combien d’appartements possédons-nous à Marcory ?', `${T}/properties`],
    ['Quelles sorties de matériaux ont été enregistrées ?', `${F}/stock/movements`],
    ['Liste de nos fournisseurs', `${F}/suppliers`],
    ['Which rent payments came in this month?', `${T}/rental/payments`],
    ['How many properties do we manage?', `${T}/properties`],
    ['Quels baux se terminent bientôt ?', `${T}/rental/leases`],
    ['Quelles factures fournisseurs restent à régler ?', `${F}/suppliers/balance`]
  ] as const)('%s', (question, expected) => {
    const accepted = ([] as string[]).concat(expected);
    const top = idsFor(question).slice(0, 5);
    expect({ question, top, found: accepted.some(id => top.includes(id)) }).toMatchObject({ found: true });
  });
});

describe('list_capabilities — sortie compacte', () => {
  const ctx = { permissions: ALL, tenantId: 't', userId: 'u' } as unknown as CopilotToolContext;
  const list = async (input: unknown) =>
    (await listCapabilitiesTool.execute(listCapabilitiesTool.inputSchema.parse(input), ctx)).modelResult;

  it('décrit les filtres d’une route', async () => {
    const result = await list({ query: 'Montre-moi la liste des baux en cours' });
    const items = result.items as Array<{ id: string; query?: string }>;
    const leases = items.find(item => item.id === `${T}/rental/leases`)!;
    expect(leases.query).toMatch(/^status: [A-Z_]+(\|[A-Z_…]+)*, propertyId, .*page: number/);
  });

  it('garde au moins 10 routes sous le plafond de 8 Ko, avec un compte exact', async () => {
    const queries = [...QUESTIONS.map(([question]) => ({ query: question })), { module: 'finance' }, { module: 'crm' }];
    for (const input of [...queries, { module: 'rental' }, { module: 'syndics' }, { module: 'properties' }]) {
      const result = await list(input);
      const items = result.items as unknown[];
      expect(Buffer.byteLength(JSON.stringify(result), 'utf8')).toBeLessThanOrEqual(MAX_MODEL_RESULT_BYTES);
      expect(items.length).toBeGreaterThanOrEqual(Math.min(10, result.total as number));
      expect(result.count).toBe(items.length);
      expect(capModelResult(result)).toBe(result);
    }
  });

  it('accepte une question de 200 caractères, pas plus', () => {
    expect(listCapabilitiesTool.inputSchema.safeParse({ query: 'a'.repeat(200) }).success).toBe(true);
    expect(listCapabilitiesTool.inputSchema.safeParse({ query: 'a'.repeat(201) }).success).toBe(false);
  });
});

describe('searchCapabilities — écritures en français courant', () => {
  const POST = 'POST /api/tenants/:tenantId';

  it.each([
    ['créer un contact', `${POST}/crm/contacts`],
    ['nouveau contact', `${POST}/crm/contacts`],
    ['nouveau bail', `${POST}/rental/leases`],
    ['enregistrer un paiement', `${POST}/rental/payments`],
    ['encaisser un loyer', `${POST}/rental/payments`],
    ['ajouter un bien', `${POST}/properties`],
    ['créer un chantier', `${POST}/finance/sites`],
    ['ajouter un fournisseur', `${POST}/finance/suppliers`],
    ['créer un mandat de vente', `${POST}/sales/mandates`],
    ['créer une copropriété', `${POST}/syndics`]
  ])('%s', (query, expected) => {
    const top = searchCapabilities({ query, kind: 'write', permissions: ALL })
      .entries.map(entry => entry.id)
      .slice(0, 5);
    expect(top).toContain(expected);
  });
});
