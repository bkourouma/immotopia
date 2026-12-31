/**
 * Listes que le serveur plafonne SANS le dire dans sa réponse : ni total, ni
 * pagination. Quand le plafond est atteint, le nombre reçu n'est pas un total.
 *
 * Un seul endroit pour les déclarer. `source` désigne le code métier qui pose le
 * plafond (chemin sous `src/`) et l'extrait qui le porte : un test vérifie que
 * l'extrait existe toujours. Les valeurs sont recopiées plutôt qu'importées, car
 * ces modules chargent la base ou gardent leur constante privée.
 */

type Query = Record<string, unknown>;

export interface ListCap {
  /** Chemin (clés) de la liste dans la réponse ; vide pour un tableau nu. */
  liste: readonly string[];
  /** Plafond appliqué à la demande ; `undefined` : la route rend alors un total, ou toute la liste. */
  plafond: number | ((query: Query) => number | undefined);
  /** La valeur au chemin est un dictionnaire de listes (calendrier) : on additionne. */
  dictionnaire?: true;
  source: { fichier: string; extrait: string };
}

const T = 'GET /api/tenants/:tenantId';

const asked = (query: Query, fallback: number, max = Number.POSITIVE_INFINITY) => {
  const limit = Number(query.limit);
  return Math.min(Number.isInteger(limit) && limit > 0 ? limit : fallback, max);
};

/** Plafond posé seulement si la demande en fixe un (sans `limit`, la route rend tout). */
const onlyAsked = (query: Query, max: number) => {
  const limit = Number(query.limit);
  return Number.isInteger(limit) && limit > 0 ? Math.min(limit, max) : undefined;
};

const cap = (
  liste: string,
  plafond: ListCap['plafond'],
  fichier: string,
  extrait: string,
  dictionnaire?: true
): ListCap => ({
  liste: liste ? liste.split('.') : [],
  plafond,
  ...(dictionnaire ? { dictionnaire } : {}),
  source: { fichier, extrait }
});

const EXTERNAL_ACCESS = 'lib/external-access/service.ts';
const CRM_DASHBOARD = 'services/crm-dashboard-service.ts';
const DASHBOARD = 'services/dashboard-service.ts';

export const LIST_CAPS: Readonly<Record<string, readonly ListCap[]>> = {
  [`${T}/admin/notifications/recipients`]: [cap('data', 50, 'lib/notifications/queries.ts', 'take: 50')],
  [`${T}/crm/contacts-search/suggestions/:field`]: [cap('', 20, 'services/contact-search.service.ts', 'take: 20')],
  [`${T}/crm/dashboard`]: [
    cap('data.workbench.overdue', 10, CRM_DASHBOARD, 'take: 10'),
    cap('data.workbench.thisWeek', 10, CRM_DASHBOARD, 'take: 10')
  ],
  [`${T}/dashboard`]: [
    cap('data.workQueue', 8, DASHBOARD, 'WORK_QUEUE_LIMIT = 8'),
    cap('data.recentActivity', 8, DASHBOARD, 'RECENT_ACTIVITY_LIMIT = 8')
  ],
  [`${T}/document-generator/entities/:entity`]: [
    cap('data', query => asked(query, 20, 50), 'services/document-generator/entity-resolvers.ts', 'MAX_LIMIT = 50')
  ],
  [`${T}/finance/accounting/accounts`]: [
    cap('data.items', query => asked(query, 20), 'lib/accounting-exports/schemas.ts', 'limit(50).default(20)')
  ],
  [`${T}/finance/stock/field-context`]: [
    cap('data.receivableInvoices', 50, 'lib/finance/stock-terrain.ts', 'FIELD_CONTEXT_INVOICE_LIMIT = 50')
  ],
  [`${T}/help-feedback`]: [cap('items', 200, 'services/help-feedback-service.ts', 'MAX_ITEMS = 200')],
  [`${T}/patrimoine/assets`]: [
    cap('data', 500, 'services/patrimoine-assets/limits.ts', 'LIST_ASSETS_HARD_LIMIT = 500')
  ],
  [`${T}/patrimoine/external-access/property-documents/:propertyId`]: [
    cap('data.items', 500, EXTERNAL_ACCESS, 'take: 500')
  ],
  [`${T}/patrimoine/external-access/scope-options`]: [
    cap('data.owners', 500, EXTERNAL_ACCESS, 'take: 500'),
    cap('data.properties', 500, EXTERNAL_ACCESS, 'take: 500'),
    cap('data.entities', 500, EXTERNAL_ACCESS, 'take: 500')
  ],
  [`${T}/patrimoine/insurance/claims`]: [
    cap(
      'data',
      // Avec `page`, la réponse porte son total.
      query => (query.page !== undefined ? undefined : asked(query, 200, 500)),
      'lib/patrimoine/insurance/claim-service.ts',
      'DEFAULT_LIMIT = 200'
    )
  ],
  [`${T}/patrimoine/insurance/policies`]: [
    cap('data', 1000, 'lib/patrimoine/insurance/policy-service.ts', 'MAX_POLICIES = 1000')
  ],
  [`${T}/patrimoine/scenarios`]: [
    cap('data', 100, 'services/patrimoine-projections/scenario-service.ts', 'MAX_SCENARIOS_PER_TENANT = 100')
  ],
  [`${T}/properties/:id/status/history`]: [
    cap('data', query => asked(query, 50), 'services/property-status-service.ts', 'limit: number = 50')
  ],
  [`${T}/properties/visits/calendar`]: [
    cap('data', 2000, 'services/property-visit-service.ts', 'CALENDAR_VISITS_MAX_ROWS = 2000', true)
  ],
  [`${T}/rental/installments/:installmentId/reminders`]: [
    cap('data', 50, 'lib/rental/payment-reminders/history.ts', 'MAX_INSTALLMENT_HISTORY = 50')
  ],
  [`${T}/subscription/extension-requests`]: [
    cap('data', 100, 'services/subscription-admin-extras-service.ts', 'take: 100')
  ],
  [`${T}/syndics/:syndicId/assemblees`]: [
    // Avec `paginated=true` (ou un filtre), la réponse porte son total, qui l'emporte.
    cap('data', query => asked(query, 20, 100), 'lib/syndics/schemas.ts', 'max(100).optional().default(20)')
  ],
  [`${T}/syndics/:syndicId/comptabilite/comptes`]: [
    cap(
      'data',
      query => onlyAsked(query, 100),
      'lib/syndics/accounting-reads.ts',
      'limit: optionalQuery(z.coerce.number().int().positive().max(100))'
    )
  ],
  [`${T}/syndics/:syndicId/lots`]: [
    cap('data', query => onlyAsked(query, 50), 'lib/syndics/schemas.ts', 'int().min(1).max(50).optional()')
  ],
  [`${T}/syndics/:syndicId/programmations/:scheduleId/executions`]: [
    cap('data', query => asked(query, 50, 100), 'lib/syndics/charge-schedule-schemas.ts', 'max(100).default(50)')
  ]
};

export interface ReachedCap {
  /** Chemin de la liste, séparé par des points (vide : tableau nu). */
  cle: string;
  plafond: number;
  elementsRecus: number;
}

function sizeOf(value: unknown, dictionnaire: boolean): number {
  if (!dictionnaire) return Array.isArray(value) ? value.length : 0;
  if (!value || typeof value !== 'object') return 0;
  return Object.values(value).reduce((sum: number, list) => sum + (Array.isArray(list) ? list.length : 0), 0);
}

/** Listes de la réponse (complète, avant réduction) qui ont atteint leur plafond. */
export function reachedCaps(capabilityId: string, response: unknown, query: Query = {}): ReachedCap[] {
  const reached: ReachedCap[] = [];
  for (const { liste, plafond, dictionnaire } of LIST_CAPS[capabilityId] ?? []) {
    const limit = typeof plafond === 'function' ? plafond(query) : plafond;
    if (limit === undefined) continue;
    let node = response;
    for (const key of liste) node = (node as Record<string, unknown> | null | undefined)?.[key];
    const elementsRecus = sizeOf(node, !!dictionnaire);
    if (elementsRecus >= limit) reached.push({ cle: liste.join('.'), plafond: limit, elementsRecus });
  }
  return reached;
}
