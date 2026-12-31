import { averageOnly, noTotal, perSnapshot, within } from '../types';
import type {
  DataExpression,
  DataChildLatest,
  DataColumn,
  DataCurrency,
  DataEntity,
  DataModule,
  DataRelation,
  DataRowRestriction
} from '../types';

const many = (name: string, view: string, localColumn: string, remoteColumn = 'id'): DataRelation => ({
  name,
  view,
  localColumn,
  remoteColumn,
  cardinality: 'many-to-one'
});
const children = (name: string, view: string, remoteColumn: string): DataRelation => ({
  name,
  view,
  localColumn: 'id',
  remoteColumn,
  cardinality: 'one-to-many'
});
const twin = (name: string, view: string): DataRelation => ({
  name,
  view,
  localColumn: 'id',
  remoteColumn: 'id',
  cardinality: 'one-to-one'
});

const text = (name: string, field: string, label: string): DataColumn => ({ name, field, type: 'string', label });
const money = (name: string, field: string, label: string): DataColumn => ({ name, field, type: 'currency', label });
const day = (name: string, field: string, label: string): DataColumn => ({ name, field, type: 'date', label });
const moment = (name: string, field: string, label: string): DataColumn => ({ name, field, type: 'datetime', label });
const flag = (name: string, field: string, label: string): DataColumn => ({ name, field, type: 'boolean', label });
const num = (name: string, field: string, label: string, notMoney?: string): DataColumn => ({
  name,
  field,
  type: 'number',
  label,
  notMoney
});
const choice = (
  name: string,
  field: string,
  label: string,
  values: readonly { code: string; label: string }[]
): DataColumn => ({ name, field, type: 'enum', label, values });
const member = (name: string, memberName: string, label: string): DataColumn => ({
  name,
  memberName,
  type: 'string',
  label
});
const id = text('id', 'id', 'Identifiant');

/** Tout le module relève de l'abonnement Promoteur (lib/subscription/route-features.ts). */
type Declaration = Omit<DataEntity, 'feature' | 'tenantPath'> & { tenantPath?: string };
const entity = (declaration: Declaration): DataEntity => ({
  tenantPath: 'tenantId',
  ...declaration,
  feature: 'CONSTRUCTION'
});

const byCurrency = (field = 'currency'): DataCurrency => ({ field });
const xof = (reason: string): DataCurrency => ({ fixed: 'XOF', reason });

const SITE_STATUSES = [
  { code: 'PLANNED', label: 'Planifié' },
  { code: 'IN_PROGRESS', label: 'En cours' },
  { code: 'SUSPENDED', label: 'Suspendu' },
  { code: 'CLOSED', label: 'Clôturé' }
];
const ALLOCATION_METHODS = [
  { code: 'SURFACE', label: 'Au prorata des surfaces' },
  { code: 'EQUAL', label: 'Parts égales' },
  { code: 'MANUAL', label: 'Quotes-parts saisies' }
];
const BUDGET_STATUSES = [
  { code: 'DRAFT', label: 'Brouillon' },
  { code: 'VALIDATED', label: 'Validé' }
];
const ORDER_STATUSES = [
  { code: 'DRAFT', label: 'Brouillon' },
  { code: 'ISSUED', label: 'Émis' },
  { code: 'CANCELLED', label: 'Annulé' }
];
const DOCUMENT_STATUSES = [
  { code: 'DRAFT', label: 'Brouillon' },
  { code: 'VALIDATED', label: 'Validé' },
  { code: 'VOIDED', label: 'Annulé' }
];
const RETENTION_SOURCES = [
  { code: 'SUPPLIER_INVOICE', label: 'Facture fournisseur' },
  { code: 'PROGRESS_STATEMENT', label: 'Situation de travaux' }
];
const RETENTION_STATUSES = [
  { code: 'HELD', label: 'Détenue' },
  { code: 'RELEASED', label: 'Libérée' }
];
const LOCATION_KINDS = [
  { code: 'WAREHOUSE', label: 'Magasin' },
  { code: 'SITE', label: 'Lieu de chantier' }
];
const MOVEMENT_TYPES = [
  { code: 'RECEIPT', label: 'Réception' },
  { code: 'ISSUE', label: 'Sortie vers un chantier' },
  { code: 'TRANSFER', label: 'Transfert entre lieux' },
  { code: 'ADJUSTMENT', label: 'Ajustement d’inventaire' },
  { code: 'SUPPLIER_RETURN', label: 'Retour au fournisseur' },
  { code: 'SCRAP', label: 'Rebut' }
];
const REASONS = [
  { code: 'BREAKAGE', label: 'Casse' },
  { code: 'DETERIORATION', label: 'Détérioration (humidité, péremption)' },
  { code: 'COUNTING_ERROR', label: 'Erreur du comptage précédent' },
  { code: 'ENTRY_ERROR', label: 'Erreur de saisie d’un mouvement' },
  { code: 'UNIT_CONFUSION', label: 'Confusion d’unité' },
  { code: 'UNRECORDED_ISSUE', label: 'Sortie non enregistrée' },
  { code: 'UNRECORDED_RECEIPT', label: 'Réception non enregistrée' },
  { code: 'UNEXPLAINED_DISAPPEARANCE', label: 'Disparition non expliquée' },
  { code: 'OPENING_BALANCE', label: 'Stock d’ouverture (posé par le système)' },
  { code: 'NON_CONFORMING', label: 'Non conforme à la commande' },
  { code: 'DAMAGED_ON_DELIVERY', label: 'Endommagé à la livraison' },
  { code: 'EXCESS_DELIVERY', label: 'Livré en trop' },
  { code: 'SITE_SUPPLY', label: 'Approvisionnement d’un chantier' },
  { code: 'RETURN_TO_WAREHOUSE', label: 'Retour au magasin' },
  { code: 'SITE_EVACUATION', label: 'Évacuation d’un chantier' },
  { code: 'REBALANCING', label: 'Rééquilibrage entre lieux' },
  { code: 'OTHER', label: 'Autre' }
];
const COUNT_STATUSES = [
  { code: 'DRAFT', label: 'Comptage en cours' },
  { code: 'COUNTED', label: 'Comptage clos' },
  { code: 'VALIDATED', label: 'Validé' },
  { code: 'CANCELLED', label: 'Abandonné' }
];
const COUNT_KINDS = [
  { code: 'REGULAR', label: 'Inventaire courant' },
  { code: 'OPENING', label: 'Inventaire d’ouverture' },
  { code: 'CLOSING', label: 'Inventaire de clôture' }
];
const COUNT_SOURCES = [
  { code: 'WEB', label: 'Application web' },
  { code: 'WHATSAPP', label: 'WhatsApp' }
];
const VALUATION_METHODS = [{ code: 'WEIGHTED_AVERAGE', label: 'Coût moyen pondéré' }];
const VALUATION_SOURCES = [
  { code: 'DECLARED', label: 'Prix saisi' },
  { code: 'INVOICE_LINE', label: 'Prix de la ligne de facture' },
  { code: 'AVERAGE_COST', label: 'Coût moyen du lieu' },
  { code: 'LAST_RECEIPT', label: 'Dernier prix reçu' },
  { code: 'NONE', label: 'Aucun prix connu' }
];
const SLIP_KINDS = [
  { code: 'RECEIPT', label: 'Bon de réception' },
  { code: 'ISSUE', label: 'Bon de sortie' },
  { code: 'COUNT_REPORT', label: 'Procès-verbal d’inventaire' }
];
const ATTACHMENT_TARGETS = [
  { code: 'MOVEMENT', label: 'Mouvement' },
  { code: 'SLIP', label: 'Bon' },
  { code: 'COUNT_LINE', label: 'Ligne d’inventaire' }
];
const ATTACHMENT_PURPOSES = [
  { code: 'GOODS_PHOTO', label: 'Photo de la marchandise' },
  { code: 'DELIVERY_NOTE', label: 'Bon de livraison du fournisseur' },
  { code: 'SIGNED_SLIP', label: 'Bon signé' },
  { code: 'OTHER', label: 'Autre document' }
];
const ALERT_KINDS = [
  { code: 'COUNT_VARIANCE', label: 'Écart d’inventaire au-dessus du seuil' },
  { code: 'COUNT_LINE_SET_ASIDE', label: 'Lignes d’inventaire écartées' },
  { code: 'COUNT_CANCELLED', label: 'Inventaire abandonné' },
  { code: 'LARGE_ISSUE', label: 'Sortie importante' },
  { code: 'LARGE_SCRAP', label: 'Rebut important' },
  { code: 'RECEIPT_REPEATED', label: 'Facture déjà réceptionnée' },
  { code: 'RECEIPT_OVER_INVOICE', label: 'Valeur reçue supérieure à la facture' },
  { code: 'RECEIPT_UNVALUED', label: 'Réception sans prix connu' },
  { code: 'CASH_MATERIAL_PURCHASE', label: 'Achat de matériaux en espèces' },
  { code: 'COUNT_SELF_VALIDATED', label: 'Inventaire validé par son compteur' },
  { code: 'FIELD_COUNT_CLOSED', label: 'Inventaire de chantier clos par WhatsApp' },
  { code: 'FIELD_COUNT_CORRECTED', label: 'Comptage par photo corrigé au-delà du seuil' }
];
const ALERT_SEVERITIES = [
  { code: 'INFO', label: 'Information' },
  { code: 'WARNING', label: 'À regarder' }
];
const ALERT_STATUSES = [
  { code: 'OPEN', label: 'Ouverte' },
  { code: 'ACKNOWLEDGED', label: 'Traitée' }
];
const CAPTURE_OUTCOMES = [
  { code: 'RECEIVED', label: 'Reçue' },
  { code: 'PENDING', label: 'En attente de confirmation' },
  { code: 'ACCEPTED', label: 'Acceptée' },
  { code: 'CORRECTED', label: 'Corrigée' },
  { code: 'CANCELLED', label: 'Annulée' },
  { code: 'EXPIRED', label: 'Expirée' },
  { code: 'UNREADABLE', label: 'Photo illisible' },
  { code: 'UNRECOGNIZED', label: 'Article non reconnu' },
  { code: 'FAILED', label: 'Analyse en échec' }
];
const CAPTURE_VIAS = [
  { code: 'META', label: 'WhatsApp' },
  { code: 'SIMULATOR', label: 'Simulateur' }
];

/** Chantier d'une ligne (`via` : chemin vers la ligne qui porte `siteId`). */
const siteRef = (field = 'siteId', name = 'site.name'): DataColumn[] => [
  text('site_id', field, 'Identifiant du chantier'),
  text('site_name', name, 'Chantier')
];

const itemRef = (): DataColumn[] => [
  text('item_id', 'itemId', 'Identifiant de l’article'),
  text('item_reference', 'item.reference', 'Référence de l’article'),
  text('item_label', 'item.label', 'Article'),
  text('unit', 'item.unit', 'Unité')
];
const locationRef = (): DataColumn[] => [
  text('location_id', 'locationId', 'Identifiant du lieu'),
  text('location_label', 'location.label', 'Lieu de stockage')
];
/** En-tête d'inventaire d'une ligne de comptage. */
const countRef = (): DataColumn[] => [
  text('count_id', 'countId', 'Identifiant de l’inventaire'),
  day('counted_on', 'count.countedAt', 'Date de l’inventaire'),
  choice('count_status', 'count.status', 'Statut de l’inventaire', COUNT_STATUSES),
  choice('count_kind', 'count.kind', 'Nature de l’inventaire', COUNT_KINDS),
  text('location_id', 'count.locationId', 'Identifiant du lieu'),
  text('location_label', 'count.location.label', 'Lieu de stockage'),
  ...itemRef()
];

const movementColumns = (): DataColumn[] => [
  id,
  choice('movement_type', 'type', 'Type de mouvement', MOVEMENT_TYPES),
  day('movement_date', 'movementDate', 'Date du mouvement'),
  ...itemRef(),
  ...locationRef()
];

const siteProgressColumns: DataColumn[] = [
  id,
  ...siteRef(),
  day('entry_date', 'entryDate', 'Date du relevé'),
  perSnapshot(num('percent', 'percent', 'Avancement (%)', 'Pourcentage.')),
  text('note', 'note', 'Note'),
  member('recorded_by', 'createdByUserId', 'Saisi par'),
  moment('created_at', 'createdAt', 'Date de saisie')
];

/**
 * Dernier inventaire VALIDÉ du lieu (lui seul est définitif et porte des valeurs figées), par date de validation
 * comme lib/finance/stock-controles.ts et site-closing.ts.
 */
const lastCount = (field: string): DataChildLatest => ({
  op: 'latestOf',
  relation: 'counts',
  field,
  orderBy: ['validatedAt', 'createdAt'],
  where: [
    { field: 'status', op: 'eq', value: 'VALIDATED' },
    { field: 'validatedAt', op: 'isNotNull' }
  ]
});
const signedByDirection = (field: string): DataExpression => ({
  op: 'weighted',
  field,
  rules: [
    { when: [{ field: 'isDecrease', op: 'eq', value: true }], times: -1 },
    { when: [{ field: 'isDecrease', op: 'eq', value: false }], times: 1 }
  ]
});

const lastCountColumns = (): DataColumn[] => [
  {
    name: 'last_count_id',
    type: 'string',
    label: 'Identifiant du dernier inventaire validé',
    compute: lastCount('id')
  },
  {
    name: 'last_counted_on',
    type: 'date',
    label: 'Date du dernier inventaire validé',
    compute: lastCount('countedAt')
  }
];
/** Même ordre que `latestProgressEntry` (lib/finance/site-progress.ts). */
const lastProgressOn: DataColumn = {
  name: 'last_progress_on',
  type: 'date',
  label: 'Date du dernier relevé d’avancement',
  compute: {
    op: 'latestOf',
    relation: 'progressEntries',
    field: 'entryDate',
    orderBy: ['entryDate', 'createdAt']
  }
};

const CONTROLLED = ['STOCK_VIEW', 'STOCK_COUNT_VALIDATE'] as const;

/**
 * Un lieu « en comptage » (inventaire DRAFT) cache ses quantités à qui ne valide pas les inventaires
 * (lib/finance/stock-controles.ts, loadBlindLocationIds).
 */
const BLIND_LOCATIONS: DataRowRestriction = {
  permission: 'STOCK_COUNT_VALIDATE',
  orWhen: [{ op: 'notExists', relation: 'location.counts', where: [{ field: 'status', op: 'eq', value: 'DRAFT' }] }]
};

// @i18n-keys label description
export const constructionStockModule: DataModule = {
  key: 'construction-stock',
  entities: [
    // ------------------------------------------------------------ chantiers
    entity({
      name: 'construction_sites',
      model: 'ConstructionSite',
      label: 'Chantiers',
      description:
        'Un chantier par ligne, avec son coût réel (imputations validées et non annulées). Le coût final n’est figé qu’à la clôture. L’engagé = coût réel plus le reste à facturer des bons émis. progress_percent est l’avancement actuel, celui du dernier relevé : AVG en donne la moyenne des chantiers.',
      permissions: ['FINANCE_ACCOUNTS_READ'],
      currency: xof('Les chantiers sont tenus en francs CFA.'),
      columns: [
        id,
        text('name', 'name', 'Nom du chantier'),
        text('zone', 'zone', 'Zone'),
        choice('status', 'status', 'Statut', SITE_STATUSES),
        text('property_id', 'propertyId', 'Identifiant du bien'),
        text('property_reference', 'property.internalReference', 'Référence du bien'),
        text('land_lease_id', 'landLeaseId', 'Identifiant du bail de terrain'),
        text('manager_user_id', 'managerId', 'Identifiant du responsable'),
        member('manager_name', 'managerId', 'Responsable'),
        day('start_date', 'startDate', 'Date de début'),
        day('planned_end_date', 'plannedEndDate', 'Date de fin prévue'),
        averageOnly(num('progress_percent', 'progressPercent', 'Avancement (%)', 'Pourcentage.')),
        lastProgressOn,
        moment('closed_at', 'closedAt', 'Date de clôture'),
        member('closed_by', 'closedByUserId', 'Clôturé par'),
        money('final_cost', 'finalCost', 'Coût final à la clôture'),
        moment('stock_enabled_at', 'stockEnabledAt', 'Stock de chantier activé le'),
        choice('lot_allocation_method', 'lotAllocationMethod', 'Répartition du coût entre lots', ALLOCATION_METHODS),
        moment('created_at', 'createdAt', 'Date de création'),
        {
          name: 'actual_cost',
          type: 'currency',
          label: 'Coût réel',
          compute: {
            op: 'sumOf',
            relation: 'allocations',
            field: 'amount',
            where: [
              { field: 'validatedAt', op: 'isNotNull' },
              { field: 'voidedAt', op: 'isNull' }
            ]
          }
        }
      ],
      relations: [
        many('land_lease', 'land_leases', 'land_lease_id'),
        many('property', 'properties', 'property_id'),
        many('manager', 'agency_members', 'manager_user_id', 'user_id'),
        children('budgets', 'site_budgets', 'site_id'),
        children('purchase_orders', 'purchase_orders', 'site_id'),
        children('progress_entries', 'site_progress_entries', 'site_id'),
        children('budget_alerts', 'site_budget_alerts', 'site_id'),
        children('contractor_contracts', 'contractor_contracts', 'site_id'),
        children('retentions', 'retention_guarantees', 'site_id'),
        children('lots', 'site_lots', 'site_id'),
        children('stock_movements', 'stock_movements', 'site_id')
      ],
      recordPath: '/finance/chantiers/{id}'
    }),
    entity({
      name: 'construction_sites_progress_board',
      model: 'ConstructionSite',
      label: 'Avancement des chantiers',
      description:
        'Chantiers sans aucun montant, pour qui suit l’avancement sans lire les comptes (chef de chantier). progress_percent est l’avancement actuel. Préférer construction_sites si elle est accessible.',
      permissions: ['FINANCE_SITE_PROGRESS_RECORD'],
      columns: [
        id,
        text('name', 'name', 'Nom du chantier'),
        text('zone', 'zone', 'Zone'),
        choice('status', 'status', 'Statut', SITE_STATUSES),
        averageOnly(num('progress_percent', 'progressPercent', 'Avancement (%)', 'Pourcentage.')),
        lastProgressOn,
        moment('closed_at', 'closedAt', 'Date de clôture')
      ],
      relations: [children('progress_entries', 'site_progress_log', 'site_id')]
    }),
    entity({
      name: 'site_progress_entries',
      model: 'SiteProgressEntry',
      label: 'Relevés d’avancement',
      description:
        'Historique des relevés d’avancement physique saisis sur les chantiers ; plusieurs lignes par chantier. percent est l’avancement cumulé à la date du relevé. Avancement actuel, et moyenne des chantiers : progress_percent de construction_sites.',
      permissions: ['FINANCE_ACCOUNTS_READ'],
      snapshot: { columns: ['id'], current: 'construction_sites.progress_percent' },
      columns: siteProgressColumns,
      relations: [many('site', 'construction_sites', 'site_id')]
    }),
    entity({
      name: 'site_progress_log',
      model: 'SiteProgressEntry',
      label: 'Relevés d’avancement (chantier)',
      description:
        'Mêmes relevés que site_progress_entries, pour qui suit l’avancement sans lire les comptes (chef de chantier). percent est cumulé à la date du relevé. Avancement actuel, et moyenne des chantiers : progress_percent de construction_sites_progress_board.',
      permissions: ['FINANCE_SITE_PROGRESS_RECORD'],
      snapshot: { columns: ['id'], current: 'construction_sites_progress_board.progress_percent' },
      columns: siteProgressColumns,
      relations: [many('site', 'construction_sites_progress_board', 'site_id')]
    }),

    // ------------------------------------------------------------ budgets
    entity({
      name: 'site_budgets',
      totalFilters: ['status'],
      model: 'SiteBudget',
      label: 'Budgets de chantier',
      description:
        "Budgets (b) avec leur total initial. Le budget en vigueur est le budget validé du chantier ; un brouillon n’engage rien. Budget révisé de l’écran : LEFT JOIN (SELECT budget_id, currency, SUM(total_delta) AS delta FROM budget_amendments WHERE status = 'VALIDATED' GROUP BY budget_id, currency) a ON a.budget_id = b.id AND a.currency = b.currency, puis b.initial_total + COALESCE(a.delta, 0). Total des budgets en vigueur : SUM(initial_total) avec status = 'VALIDATED' (un seul par chantier) ; sans ce filtre, les brouillons s’ajoutent.",
      permissions: ['FINANCE_ACCOUNTS_READ'],
      currency: byCurrency(),
      columns: [
        id,
        ...siteRef(),
        text('label', 'label', 'Libellé'),
        choice('status', 'status', 'Statut', BUDGET_STATUSES),
        moment('validated_at', 'validatedAt', 'Date de validation'),
        member('validated_by', 'validatedByUserId', 'Validé par'),
        moment('created_at', 'createdAt', 'Date de création'),
        {
          name: 'initial_total',
          type: 'currency',
          label: 'Budget initial',
          compute: {
            op: 'sumOf',
            relation: 'lines',
            field: 'amountForecast'
          }
        }
      ],
      relations: [
        many('site', 'construction_sites', 'site_id'),
        children('lines', 'site_budget_lines', 'budget_id'),
        children('amendments', 'budget_amendments', 'budget_id'),
        children('alerts', 'site_budget_alerts', 'budget_id')
      ]
    }),
    entity({
      name: 'site_budget_lines',
      totalFilters: ['budget_status'],
      model: 'SiteBudgetLine',
      label: 'Lignes de budget de chantier',
      description:
        'Montant prévu par poste de dépense. Filtrer sur budget_status = VALIDATED pour le budget en vigueur, avenants non compris. Ne jamais recalculer le montant par quantité × prix unitaire.',
      tenantPath: 'budget.tenantId',
      permissions: ['FINANCE_ACCOUNTS_READ'],
      currency: byCurrency('budget.currency'),
      columns: [
        id,
        text('budget_id', 'budgetId', 'Identifiant du budget'),
        text('budget_label', 'budget.label', 'Budget'),
        choice('budget_status', 'budget.status', 'Statut du budget', BUDGET_STATUSES),
        ...siteRef('budget.siteId', 'budget.site.name'),
        text('cost_category_id', 'costCategoryId', 'Identifiant du poste de dépense'),
        text('cost_category_label', 'costCategory.label', 'Poste de dépense'),
        text('label', 'label', 'Libellé'),
        money('amount_forecast', 'amountForecast', 'Montant prévu'),
        within(num('quantity', 'quantity', 'Quantité'), ['label']),
        averageOnly(money('unit_price', 'unitPrice', 'Prix unitaire'))
      ],
      relations: [
        many('cost_category', 'cost_categories', 'cost_category_id'),
        many('budget', 'site_budgets', 'budget_id'),
        many('site', 'construction_sites', 'site_id')
      ]
    }),
    entity({
      name: 'budget_amendments',
      totalFilters: ['status'],
      model: 'BudgetAmendment',
      label: 'Avenants budgétaires',
      description: 'Avenants avec motif et écart total signé. Seuls les avenants validés modifient le budget.',
      permissions: ['FINANCE_ACCOUNTS_READ'],
      currency: byCurrency('budget.currency'),
      columns: [
        id,
        text('budget_id', 'budgetId', 'Identifiant du budget'),
        text('budget_label', 'budget.label', 'Budget'),
        ...siteRef('budget.siteId', 'budget.site.name'),
        day('amendment_date', 'amendmentDate', 'Date de l’avenant'),
        text('reason', 'reason', 'Motif'),
        choice('status', 'status', 'Statut', BUDGET_STATUSES),
        member('created_by', 'createdByUserId', 'Saisi par'),
        member('validated_by', 'validatedByUserId', 'Validé par'),
        moment('validated_at', 'validatedAt', 'Date de validation'),
        {
          name: 'total_delta',
          type: 'currency',
          label: 'Écart total',
          compute: {
            op: 'sumOf',
            relation: 'lines',
            field: 'amountDelta',
            currencyReason: 'Les lignes d’un avenant sont dans la devise de son budget.'
          }
        }
      ],
      relations: [
        many('budget', 'site_budgets', 'budget_id'),
        many('site', 'construction_sites', 'site_id'),
        children('lines', 'budget_amendment_lines', 'amendment_id')
      ]
    }),
    entity({
      name: 'budget_amendment_lines',
      totalFilters: ['amendment_status', 'budget_status'],
      model: 'BudgetAmendmentLine',
      label: 'Lignes d’avenant budgétaire',
      description:
        'Écart de budget par poste, SIGNÉ (négatif = réduction). Pour le budget en vigueur : amendment_status = VALIDATED et budget_status = VALIDATED, ajoutés aux lignes du même budget.',
      tenantPath: 'amendment.tenantId',
      permissions: ['FINANCE_ACCOUNTS_READ'],
      currency: byCurrency('amendment.budget.currency'),
      columns: [
        id,
        text('amendment_id', 'amendmentId', 'Identifiant de l’avenant'),
        day('amendment_date', 'amendment.amendmentDate', 'Date de l’avenant'),
        choice('amendment_status', 'amendment.status', 'Statut de l’avenant', BUDGET_STATUSES),
        text('budget_id', 'amendment.budgetId', 'Identifiant du budget'),
        choice('budget_status', 'amendment.budget.status', 'Statut du budget', BUDGET_STATUSES),
        ...siteRef('amendment.budget.siteId', 'amendment.budget.site.name'),
        text('cost_category_id', 'costCategoryId', 'Identifiant du poste de dépense'),
        text('cost_category_label', 'costCategory.label', 'Poste de dépense'),
        money('amount_delta', 'amountDelta', 'Écart de montant'),
        within(num('quantity', 'quantity', 'Quantité'), ['cost_category_id']),
        averageOnly(money('unit_price', 'unitPrice', 'Prix unitaire'))
      ],
      relations: [
        many('cost_category', 'cost_categories', 'cost_category_id'),
        many('amendment', 'budget_amendments', 'amendment_id'),
        many('budget', 'site_budgets', 'budget_id'),
        many('site', 'construction_sites', 'site_id')
      ]
    }),
    entity({
      name: 'site_budget_alerts',
      model: 'SiteBudgetAlert',
      label: 'Alertes de budget',
      description:
        'Alertes de dépassement de seuil, montants figés au moment de l’alerte (pas la situation actuelle). Sans date de prise en compte = encore ouverte. Plusieurs alertes reprennent le même budget et le même engagé : les lire alerte par alerte ; la situation actuelle est dans construction_sites et site_budgets.',
      permissions: ['FINANCE_REPORTS_READ'],
      currency: byCurrency('budget.currency'),
      snapshot: { columns: ['id'] },
      columns: [
        id,
        ...siteRef(),
        text('budget_id', 'budgetId', 'Identifiant du budget'),
        averageOnly(num('threshold_percent', 'thresholdPercent', 'Seuil (%)', 'Pourcentage.')),
        perSnapshot(money('engaged_amount', 'engagedAmount', 'Montant engagé')),
        perSnapshot(money('budget_amount', 'budgetAmount', 'Montant du budget')),
        moment('raised_at', 'raisedAt', 'Date de l’alerte'),
        moment('acknowledged_at', 'acknowledgedAt', 'Prise en compte le'),
        member('acknowledged_by', 'acknowledgedByUserId', 'Prise en compte par')
      ],
      relations: [many('site', 'construction_sites', 'site_id'), many('budget', 'site_budgets', 'budget_id')]
    }),

    // ------------------------------------------------------------ bons de commande
    entity({
      name: 'purchase_orders',
      totalFilters: ['status'],
      model: 'PurchaseOrder',
      label: 'Bons de commande',
      description:
        'Bons de commande avec total, facturé (factures fournisseurs validées) et reste à facturer (jamais négatif). Seuls les bons émis engagent le chantier : écarter brouillons et annulés d’un total.',
      permissions: ['FINANCE_ACCOUNTS_READ'],
      currency: byCurrency(),
      columns: [
        id,
        text('reference', 'reference', 'Référence'),
        ...siteRef(),
        text('supplier_id', 'supplierId', 'Identifiant du fournisseur'),
        text('supplier_name', 'supplier.name', 'Fournisseur'),
        day('order_date', 'orderDate', 'Date de commande'),
        choice('status', 'status', 'Statut', ORDER_STATUSES),
        member('created_by', 'createdByUserId', 'Saisi par'),
        member('issued_by', 'issuedByUserId', 'Émis par'),
        moment('issued_at', 'issuedAt', 'Date d’émission'),
        moment('cancelled_at', 'cancelledAt', 'Date d’annulation'),
        text('cancellation_reason', 'cancellationReason', 'Motif d’annulation'),
        {
          name: 'total_amount',
          type: 'currency',
          label: 'Montant total',
          compute: {
            op: 'sumOf',
            relation: 'lines',
            field: 'amount'
          }
        },
        {
          name: 'invoiced_amount',
          type: 'currency',
          label: 'Montant facturé',
          compute: {
            op: 'sumOf',
            relation: 'invoices',
            field: 'amount',
            where: [{ field: 'status', op: 'eq', value: 'VALIDATED' }],
            currencyReason: 'Pièces saisies en francs CFA sur le même dossier.'
          }
        },
        {
          name: 'remaining_amount',
          type: 'currency',
          label: 'Reste à facturer',
          compute: {
            op: 'greatest',
            args: [
              { literal: 0 },
              {
                op: 'subtract',
                args: [
                  { op: 'sumOf', relation: 'lines', field: 'amount' },
                  {
                    op: 'sumOf',
                    relation: 'invoices',
                    field: 'amount',
                    where: [{ field: 'status', op: 'eq', value: 'VALIDATED' }],
                    currencyReason: 'Pièces saisies en francs CFA sur le même dossier.'
                  }
                ]
              }
            ]
          }
        }
      ],
      relations: [
        many('supplier', 'suppliers', 'supplier_id'),
        children('invoices', 'supplier_invoices', 'purchase_order_id'),
        many('site', 'construction_sites', 'site_id'),
        children('lines', 'purchase_order_lines', 'order_id')
      ]
    }),
    entity({
      name: 'purchase_order_lines',
      totalFilters: ['order_status'],
      model: 'PurchaseOrderLine',
      label: 'Lignes de bons de commande',
      description:
        'Montant commandé par poste. Filtrer order_status : les brouillons et les bons annulés n’engagent rien.',
      tenantPath: 'order.tenantId',
      permissions: ['FINANCE_ACCOUNTS_READ'],
      currency: byCurrency('order.currency'),
      columns: [
        id,
        text('order_id', 'orderId', 'Identifiant du bon de commande'),
        text('order_reference', 'order.reference', 'Bon de commande'),
        choice('order_status', 'order.status', 'Statut du bon', ORDER_STATUSES),
        day('order_date', 'order.orderDate', 'Date de commande'),
        ...siteRef('order.siteId', 'order.site.name'),
        text('supplier_name', 'order.supplier.name', 'Fournisseur'),
        text('cost_category_id', 'costCategoryId', 'Identifiant du poste de dépense'),
        text('cost_category_label', 'costCategory.label', 'Poste de dépense'),
        text('label', 'label', 'Libellé'),
        money('amount', 'amount', 'Montant'),
        within(num('quantity', 'quantity', 'Quantité'), ['label']),
        averageOnly(money('unit_price', 'unitPrice', 'Prix unitaire'))
      ],
      relations: [
        many('cost_category', 'cost_categories', 'cost_category_id'),
        many('order', 'purchase_orders', 'order_id'),
        many('site', 'construction_sites', 'site_id')
      ]
    }),

    // ------------------------------------------------------------ tâcherons
    entity({
      name: 'contractors',
      model: 'Contractor',
      label: 'Tâcherons',
      description:
        "Tâcherons avec total réglé (règlements validés) et solde de leur compte : positif = l’agence lui doit, négatif = avance déjà versée. Ce n’est pas le reste à exécuter d’un marché. Un compte peut servir à plusieurs fiches : le solde ne s’additionne pas ici. Total dû aux tâcherons : SUM(balance) sur third_party_accounts avec kind = 'CONTRACTOR' AND balance > 0 ; avances : balance < 0.",
      permissions: ['FINANCE_ACCOUNTS_READ'],
      currency: byCurrency('thirdPartyAccount.currency'),
      columns: [
        id,
        text('full_name', 'fullName', 'Nom'),
        text('trade', 'trade', 'Corps de métier'),
        flag('is_active', 'isActive', 'Actif'),
        text('third_party_account_id', 'thirdPartyAccountId', 'Identifiant du compte de tiers'),
        moment('created_at', 'createdAt', 'Date de création'),
        {
          name: 'paid_amount',
          type: 'currency',
          label: 'Règlements validés',
          compute: {
            op: 'sumOf',
            relation: 'payments',
            field: 'amount',
            where: [{ field: 'status', op: 'eq', value: 'VALIDATED' }],
            currencyReason: 'Pièces saisies en francs CFA sur le même dossier.'
          }
        },
        noTotal(money('account_balance', 'thirdPartyAccount.balance', 'Reste dû au tâcheron'))
      ],
      relations: [
        many('third_party_account', 'third_party_accounts', 'third_party_account_id'),
        children('contracts', 'contractor_contracts', 'contractor_id'),
        children('payments', 'contractor_payments', 'contractor_id')
      ]
    }),
    entity({
      name: 'contractor_contracts',
      model: 'ContractorContract',
      label: 'Marchés de tâcherons',
      description:
        'Marchés de tâcherons avec situations validées et reste à exécuter (montant convenu moins situations ; négatif = dépassement). Ce n’est pas ce qui reste à payer au tâcheron.',
      permissions: ['FINANCE_ACCOUNTS_READ'],
      currency: byCurrency(),
      columns: [
        id,
        text('reference', 'reference', 'Référence'),
        text('contractor_id', 'contractorId', 'Identifiant du tâcheron'),
        text('contractor_name', 'contractor.fullName', 'Tâcheron'),
        ...siteRef(),
        text('cost_category_id', 'costCategoryId', 'Identifiant du poste de dépense'),
        text('cost_category_label', 'costCategory.label', 'Poste de dépense'),
        money('agreed_amount', 'agreedAmount', 'Montant convenu'),
        day('signed_date', 'signedDate', 'Date de signature'),
        flag('is_active', 'isActive', 'Actif'),
        {
          name: 'statemented_amount',
          type: 'currency',
          label: 'Situations validées',
          compute: {
            op: 'sumOf',
            relation: 'statements',
            field: 'amount',
            where: [{ field: 'validatedAt', op: 'isNotNull' }],
            currencyReason: 'Pièces saisies en francs CFA sur le même dossier.'
          }
        },
        {
          name: 'remaining_amount',
          type: 'currency',
          label: 'Reste à exécuter',
          compute: {
            op: 'subtract',
            args: [
              { field: 'agreedAmount' },
              {
                op: 'sumOf',
                relation: 'statements',
                field: 'amount',
                where: [{ field: 'validatedAt', op: 'isNotNull' }],
                currencyReason: 'Pièces saisies en francs CFA sur le même dossier.'
              }
            ]
          }
        }
      ],
      relations: [
        many('cost_category', 'cost_categories', 'cost_category_id'),
        many('contractor', 'contractors', 'contractor_id'),
        many('site', 'construction_sites', 'site_id'),
        children('statements', 'progress_statements', 'contract_id')
      ]
    }),
    entity({
      name: 'progress_statements',
      totalFilters: ['status'],
      model: 'ProgressStatement',
      label: 'Situations de travaux',
      description:
        'Travaux constatés sur un marché de tâcheron. Seules les situations validées comptent ; brouillons et annulées sont à écarter des totaux.',
      permissions: ['FINANCE_ACCOUNTS_READ'],
      currency: byCurrency(),
      columns: [
        id,
        text('contract_id', 'contractId', 'Identifiant du marché'),
        text('contract_reference', 'contract.reference', 'Marché'),
        text('contractor_id', 'contract.contractorId', 'Identifiant du tâcheron'),
        text('contractor_name', 'contract.contractor.fullName', 'Tâcheron'),
        ...siteRef('contract.siteId', 'contract.site.name'),
        day('statement_date', 'statementDate', 'Date de la situation'),
        money('amount', 'amount', 'Montant'),
        text('description', 'description', 'Travaux réalisés'),
        choice('status', 'status', 'Statut', DOCUMENT_STATUSES),
        member('created_by', 'createdByUserId', 'Saisi par'),
        member('validated_by', 'validatedByUserId', 'Validé par'),
        moment('validated_at', 'validatedAt', 'Date de validation')
      ],
      relations: [
        many('contract', 'contractor_contracts', 'contract_id'),
        many('contractor', 'contractors', 'contractor_id'),
        many('site', 'construction_sites', 'site_id')
      ]
    }),
    entity({
      name: 'contractor_payments',
      totalFilters: ['status'],
      model: 'ContractorPayment',
      label: 'Règlements de tâcherons',
      description:
        'Règlements versés à un tâcheron (pas à un marché précis). Seuls les règlements validés comptent comme payés.',
      permissions: ['FINANCE_ACCOUNTS_READ'],
      currency: byCurrency(),
      columns: [
        id,
        text('contractor_id', 'contractorId', 'Identifiant du tâcheron'),
        text('contractor_name', 'contractor.fullName', 'Tâcheron'),
        day('payment_date', 'paymentDate', 'Date du règlement'),
        money('amount', 'amount', 'Montant'),
        choice('status', 'status', 'Statut', DOCUMENT_STATUSES),
        member('created_by', 'createdByUserId', 'Saisi par'),
        member('validated_by', 'validatedByUserId', 'Validé par'),
        moment('validated_at', 'validatedAt', 'Date de validation')
      ],
      relations: [many('contractor', 'contractors', 'contractor_id')]
    }),
    entity({
      name: 'retention_guarantees',
      model: 'RetentionGuarantee',
      label: 'Retenues de garantie',
      description:
        'Retenues posées sur une facture fournisseur ou une situation de travaux. Détenue = encore à rendre ; en retard si la date prévue est dépassée. Rien ne se libère automatiquement.',
      permissions: ['FINANCE_ACCOUNTS_READ'],
      currency: byCurrency(),
      columns: [
        id,
        choice('source_type', 'sourceType', 'Pièce source', RETENTION_SOURCES),
        text('source_id', 'sourceId', 'Identifiant de la pièce source'),
        text('third_party_account_id', 'thirdPartyAccountId', 'Identifiant du compte de tiers'),
        text('third_party_name', 'thirdPartyAccount.label', 'Tiers retenu'),
        text('site_id', 'siteId', 'Identifiant du chantier'),
        money('base_amount', 'baseAmount', 'Montant de la pièce'),
        averageOnly(num('rate_percent', 'ratePercent', 'Taux de retenue (%)', 'Pourcentage.')),
        money('amount', 'amount', 'Montant retenu'),
        day('planned_release_date', 'plannedReleaseDate', 'Libération prévue'),
        choice('status', 'status', 'Statut', RETENTION_STATUSES),
        moment('released_at', 'releasedAt', 'Libérée le'),
        member('released_by', 'releasedByUserId', 'Libérée par'),
        member('created_by', 'createdByUserId', 'Posée par'),
        moment('created_at', 'createdAt', 'Date de pose')
      ],
      relations: [
        many('third_party_account', 'third_party_accounts', 'third_party_account_id'),
        many('site', 'construction_sites', 'site_id')
      ]
    }),
    entity({
      name: 'site_lots',
      model: 'SiteLot',
      label: 'Lots de chantier',
      description:
        'Lots produits par un chantier. Un lot rattaché à un bien a été basculé au patrimoine ; les coûts par lot se calculent dans l’application.',
      permissions: ['FINANCE_ACCOUNTS_READ'],
      columns: [
        id,
        ...siteRef(),
        text('name', 'name', 'Nom du lot'),
        num('surface_area', 'surfaceArea', 'Surface (m²)', 'Surface en mètres carrés.'),
        averageOnly(num('manual_share_percent', 'manualSharePercent', 'Quote-part saisie (%)', 'Pourcentage.')),
        text('property_id', 'propertyId', 'Identifiant du bien'),
        text('property_reference', 'property.internalReference', 'Référence du bien'),
        moment('created_at', 'createdAt', 'Date de création')
      ],
      relations: [many('site', 'construction_sites', 'site_id'), many('property', 'properties', 'property_id')]
    }),

    // ------------------------------------------------------------ stock : référentiel
    entity({
      name: 'stock_items',
      model: 'StockItem',
      label: 'Articles de stock',
      description: 'Catalogue des articles. Ne porte aucune quantité : les quantités sont dans stock_balances.',
      permissions: ['STOCK_VIEW'],
      columns: [
        id,
        text('reference', 'reference', 'Référence'),
        text('label', 'label', 'Libellé'),
        text('unit', 'unit', 'Unité'),
        text('category', 'category', 'Catégorie'),
        text('default_cost_category_id', 'defaultCostCategoryId', 'Identifiant du poste de dépense'),
        text('default_cost_category_label', 'defaultCostCategory.label', 'Poste de dépense par défaut'),
        flag('is_active', 'isActive', 'Actif'),
        moment('created_at', 'createdAt', 'Date de création')
      ],
      relations: [
        many('cost_category', 'cost_categories', 'default_cost_category_id'),
        children('movements', 'stock_movements', 'item_id')
      ]
    }),
    entity({
      name: 'stock_locations',
      model: 'StockLocation',
      label: 'Lieux de stockage',
      description:
        'Magasins et lieux de chantier, avec leur dernier inventaire validé. Ses lignes : stock_count_lines ou stock_count_variances avec count_id = last_count_id.',
      permissions: ['STOCK_VIEW'],
      columns: [
        id,
        choice('kind', 'kind', 'Type de lieu', LOCATION_KINDS),
        text('label', 'label', 'Lieu de stockage'),
        ...siteRef(),
        flag('is_active', 'isActive', 'Actif'),
        ...lastCountColumns()
      ],
      relations: [
        many('site', 'construction_sites', 'site_id'),
        many('last_count', 'stock_counts', 'last_count_id'),
        children('movements', 'stock_movements', 'location_id'),
        children('counts', 'stock_counts', 'location_id'),
        twin('last_count_value', 'stock_location_last_counts')
      ]
    }),
    entity({
      name: 'stock_location_last_counts',
      model: 'StockLocation',
      label: 'Valeur du dernier inventaire par lieu',
      description:
        'Une ligne par lieu, avec la valeur comptée et les écarts de son dernier inventaire validé, figés à la validation ; vide sans inventaire validé, ou s’il est antérieur au suivi des valeurs. Valeur totale au dernier inventaire : SUM(last_counted_value). La valeur du stock aujourd’hui est dans stock_balance_values.',
      permissions: ['STOCK_VIEW', 'STOCK_VALUES_VIEW'],
      currency: xof('Le stock est tenu en francs CFA.'),
      columns: [
        id,
        text('label', 'label', 'Lieu de stockage'),
        ...siteRef(),
        flag('is_active', 'isActive', 'Actif'),
        ...lastCountColumns(),
        {
          name: 'last_counted_value',
          type: 'currency',
          label: 'Valeur comptée au dernier inventaire',
          compute: lastCount('countedValue')
        },
        {
          name: 'last_variance_value_gross',
          type: 'currency',
          label: 'Écart brut au dernier inventaire',
          compute: lastCount('varianceValueGross')
        },
        {
          name: 'last_variance_value_net',
          type: 'currency',
          label: 'Écart net au dernier inventaire',
          compute: lastCount('varianceValueNet')
        }
      ],
      relations: [twin('location', 'stock_locations'), many('site', 'construction_sites', 'site_id')]
    }),
    entity({
      name: 'stock_settings',
      model: 'StockSettings',
      label: 'Réglages du stock',
      description:
        'Une ligne par agence : méthode de valorisation et règles de saisie. Sans ligne : coût moyen pondéré, antidatage de 7 jours, preneur non obligatoire.',
      permissions: ['STOCK_VIEW'],
      columns: [
        id,
        choice('valuation_method', 'valuationMethod', 'Méthode de valorisation', VALUATION_METHODS),
        moment('decided_at', 'decidedAt', 'Date de la décision'),
        text('decision_note', 'decisionNote', 'Motif de la décision'),
        averageOnly(
          num('backdating_limit_days', 'backdatingLimitDays', 'Antidatage autorisé (jours)', 'Nombre de jours.')
        ),
        flag('require_taker', 'requireTaker', 'Preneur obligatoire')
      ]
    }),
    entity({
      name: 'stock_alert_thresholds',
      model: 'StockSettings',
      label: 'Seuils d’alerte du stock',
      description:
        'Seuils qui déclenchent les alertes de stock. Sans ligne ici, l’application applique les défauts : sortie 500 000 FCFA, écart d’inventaire 100 000 FCFA ou 5 %, achat en espèces 100 000 FCFA. Sur une ligne existante, une valeur vide = seuil désactivé.',
      permissions: ['STOCK_VIEW', 'STOCK_VALUES_VIEW'],
      currency: xof('Les seuils du stock sont saisis en francs CFA.'),
      columns: [
        id,
        averageOnly(money('issue_alert_amount', 'issueAlertAmount', 'Seuil de sortie importante')),
        averageOnly(money('count_variance_alert_amount', 'countVarianceAlertAmount', 'Seuil d’écart d’inventaire')),
        averageOnly(
          num(
            'count_variance_alert_percent',
            'countVarianceAlertPercent',
            'Seuil d’écart d’inventaire (%)',
            'Pourcentage.'
          )
        ),
        averageOnly(money('cash_material_alert_amount', 'cashMaterialAlertAmount', 'Seuil d’achat en espèces')),
        moment('controls_updated_at', 'controlsUpdatedAt', 'Contrôles modifiés le'),
        member('controls_updated_by', 'controlsUpdatedByUserId', 'Contrôles modifiés par')
      ]
    }),

    // ------------------------------------------------------------ stock : quantités et valeurs
    entity({
      name: 'stock_balances',
      model: 'StockBalance',
      label: 'Quantités en stock',
      description:
        'Quantité actuelle de chaque article par lieu, lignes à zéro comprises (en stock = quantité positive). Les lieux en cours de comptage sont absents pour qui ne valide pas les inventaires ; ne pas additionner des unités différentes.',
      permissions: ['STOCK_VIEW'],
      rowRestriction: BLIND_LOCATIONS,
      columns: [
        id,
        ...itemRef(),
        ...locationRef(),
        within(num('quantity', 'quantity', 'Quantité'), ['item_id']),
        moment('updated_at', 'updatedAt', 'Dernière mise à jour')
      ],
      relations: [many('item', 'stock_items', 'item_id'), many('location', 'stock_locations', 'location_id')]
    }),
    entity({
      name: 'stock_balance_values',
      model: 'StockBalance',
      label: 'Valeur du stock',
      description:
        'Quantité et valeur actuelles de chaque article par lieu (coût moyen = valeur / quantité, 0 si quantité nulle ou négative). Les lieux en cours de comptage sont absents pour qui ne valide pas les inventaires : un total peut alors être partiel.',
      permissions: ['STOCK_VIEW', 'STOCK_VALUES_VIEW'],
      rowRestriction: BLIND_LOCATIONS,
      currency: byCurrency(),
      columns: [
        id,
        ...itemRef(),
        ...locationRef(),
        within(num('quantity', 'quantity', 'Quantité'), ['item_id']),
        money('value', 'value', 'Valeur'),
        moment('updated_at', 'updatedAt', 'Dernière mise à jour')
      ],
      relations: [many('item', 'stock_items', 'item_id'), many('location', 'stock_locations', 'location_id')]
    }),
    entity({
      name: 'stock_movements',
      model: 'StockMovement',
      label: 'Mouvements de stock',
      description:
        'Journal des mouvements, sans valeur ni personne. La quantité est toujours positive : is_decrease = vrai pour une diminution du lieu. Un transfert fait deux lignes liées. Variation du stock d’un article : SUM(signed_quantity).',
      permissions: ['STOCK_VIEW'],
      columns: [
        ...movementColumns(),
        within(num('quantity', 'quantity', 'Quantité'), ['item_id', 'movement_type', 'is_decrease'], 'signed_quantity'),
        within(
          {
            name: 'signed_quantity',
            type: 'number',
            label: 'Quantité signée (effet sur le stock)',
            compute: signedByDirection('quantity')
          },
          ['item_id']
        ),
        flag('is_decrease', 'isDecrease', 'Diminue le stock'),
        ...siteRef(),
        text('cost_category_id', 'costCategoryId', 'Identifiant du poste de dépense'),
        text('cost_category_label', 'costCategory.label', 'Poste de dépense'),
        choice('reason_code', 'reasonCode', 'Motif', REASONS),
        text('reason', 'reason', 'Précision du motif'),
        text('supplier_invoice_id', 'supplierInvoiceId', 'Identifiant de la facture fournisseur'),
        text('transfer_group_id', 'transferGroupId', 'Identifiant du transfert'),
        text('stock_count_id', 'stockCountId', 'Identifiant de l’inventaire'),
        text('slip_id', 'slipId', 'Identifiant du bon'),
        moment('created_at', 'createdAt', 'Date de saisie')
      ],
      relations: [
        many('supplier_invoice', 'supplier_invoices', 'supplier_invoice_id'),
        many('cost_category', 'cost_categories', 'cost_category_id'),
        many('item', 'stock_items', 'item_id'),
        many('location', 'stock_locations', 'location_id'),
        many('site', 'construction_sites', 'site_id'),
        many('count', 'stock_counts', 'stock_count_id'),
        many('slip', 'stock_slips', 'slip_id'),
        twin('values', 'stock_movement_values')
      ]
    }),
    entity({
      name: 'stock_movement_values',
      model: 'StockMovement',
      label: 'Valeurs et preneurs des mouvements',
      description:
        'Valeur et personnes de chaque mouvement de stock. La valeur est positive quel que soit le sens (voir is_decrease) : total_value ne s’additionne que par type de mouvement et par sens ; SUM(signed_value) donne la variation de la valeur du stock, les deux lignes d’un transfert s’annulant.',
      permissions: ['STOCK_VIEW', 'STOCK_VALUES_VIEW'],
      currency: byCurrency(),
      columns: [
        ...movementColumns(),
        within(num('quantity', 'quantity', 'Quantité'), ['item_id', 'movement_type', 'is_decrease'], 'signed_quantity'),
        within(
          {
            name: 'signed_quantity',
            type: 'number',
            label: 'Quantité signée (effet sur le stock)',
            compute: signedByDirection('quantity')
          },
          ['item_id']
        ),
        flag('is_decrease', 'isDecrease', 'Diminue le stock'),
        ...siteRef(),
        within(
          money('total_value', 'totalValue', 'Valeur du mouvement'),
          ['movement_type', 'is_decrease'],
          'signed_value'
        ),
        {
          name: 'signed_value',
          type: 'currency',
          label: 'Valeur signée (effet sur le stock)',
          compute: signedByDirection('totalValue')
        },
        money('supplier_credit_value', 'supplierCreditValue', 'Avoir fournisseur attendu'),
        choice('valuation_source', 'valuationSource', 'Origine du prix', VALUATION_SOURCES),
        text('taker_id', 'takerId', 'Identifiant du preneur'),
        text('taker_name', 'taker.fullName', 'Preneur'),
        text('requested_by', 'requestedBy', 'Demandé par'),
        member('created_by', 'createdByUserId', 'Saisi par')
      ],
      relations: [
        twin('movement', 'stock_movements'),
        many('taker', 'stock_takers', 'taker_id'),
        many('site', 'construction_sites', 'site_id')
      ]
    }),
    entity({
      name: 'stock_movement_levels',
      model: 'StockMovement',
      label: 'Quantités après mouvement',
      description:
        'Quantité restante sur le lieu juste après chaque mouvement. Les lieux en cours de comptage sont absents pour qui ne valide pas les inventaires.',
      permissions: ['STOCK_VIEW'],
      rowRestriction: BLIND_LOCATIONS,
      columns: [
        ...movementColumns(),
        noTotal(num('quantity_after', 'quantityAfter', 'Quantité après mouvement')),
        moment('created_at', 'createdAt', 'Date de saisie')
      ],
      relations: [twin('movement', 'stock_movements'), many('item', 'stock_items', 'item_id')]
    }),
    entity({
      name: 'stock_movement_balances',
      model: 'StockMovement',
      label: 'Coûts unitaires et soldes après mouvement',
      description:
        'Coût unitaire de chaque mouvement, puis quantité et valeur restantes sur le lieu juste après lui. Les lieux en cours de comptage sont absents pour qui ne valide pas les inventaires.',
      permissions: ['STOCK_VIEW', 'STOCK_VALUES_VIEW'],
      rowRestriction: BLIND_LOCATIONS,
      currency: byCurrency(),
      columns: [
        ...movementColumns(),
        averageOnly(money('unit_cost', 'unitCost', 'Coût unitaire')),
        noTotal(num('quantity_after', 'quantityAfter', 'Quantité après mouvement')),
        noTotal(money('value_after', 'valueAfter', 'Valeur après mouvement')),
        moment('created_at', 'createdAt', 'Date de saisie')
      ],
      relations: [twin('movement', 'stock_movements'), many('item', 'stock_items', 'item_id')]
    }),

    // ------------------------------------------------------------ stock : inventaires
    entity({
      name: 'stock_counts',
      model: 'StockCount',
      label: 'Inventaires',
      description:
        'En-têtes d’inventaire, tous statuts. Seul un inventaire validé a ajusté le stock ; en cours ou abandonné, aucun écart n’est connu.',
      permissions: ['STOCK_VIEW'],
      columns: [
        id,
        ...locationRef(),
        choice('kind', 'kind', 'Nature', COUNT_KINDS),
        choice('status', 'status', 'Statut', COUNT_STATUSES),
        choice('source', 'source', 'Saisie par', COUNT_SOURCES),
        day('counted_on', 'countedAt', 'Date de l’inventaire'),
        member('created_by', 'createdByUserId', 'Ouvert par'),
        moment('closed_at', 'closedAt', 'Comptage clos le'),
        member('closed_by', 'closedByUserId', 'Clos par'),
        moment('validated_at', 'validatedAt', 'Validé le'),
        member('validated_by', 'validatedByUserId', 'Validé par'),
        moment('cancelled_at', 'cancelledAt', 'Abandonné le'),
        member('cancelled_by', 'cancelledByUserId', 'Abandonné par'),
        text('cancel_reason', 'cancelReason', 'Motif d’abandon'),
        flag('self_validated', 'selfValidated', 'Validé par son compteur'),
        text('self_validation_reason', 'selfValidationReason', 'Motif de l’auto-validation')
      ],
      relations: [
        many('location', 'stock_locations', 'location_id'),
        children('lines', 'stock_count_lines', 'count_id'),
        children('variances', 'stock_count_variances', 'count_id'),
        children('adjustments', 'stock_movements', 'stock_count_id')
      ]
    }),
    entity({
      name: 'stock_count_values',
      model: 'StockCount',
      label: 'Valeurs des inventaires',
      description:
        'Valeur comptée et écarts en valeur, figés à la validation : un inventaire clos non validé peut ne rien porter (l’application estime alors à l’écran). Inventaires en cours ou abandonnés exclus. La valeur comptée est le stock à la date de l’inventaire, et un écart écarté revient au suivant : les lire inventaire par inventaire (id). Total au dernier inventaire de chaque lieu : stock_location_last_counts.',
      permissions: ['STOCK_VIEW', 'STOCK_VALUES_VIEW'],
      currency: xof('Le stock est tenu en francs CFA.'),
      where: [{ field: 'status', op: 'in', values: ['COUNTED', 'VALIDATED'] }],
      snapshot: { columns: ['id'], current: 'stock_location_last_counts.last_counted_value' },
      columns: [
        id,
        ...locationRef(),
        choice('status', 'status', 'Statut', COUNT_STATUSES),
        day('counted_on', 'countedAt', 'Date de l’inventaire'),
        perSnapshot(money('counted_value', 'countedValue', 'Valeur comptée')),
        money('variance_value_gross', 'varianceValueGross', 'Écart brut en valeur'),
        money('variance_value_net', 'varianceValueNet', 'Écart net en valeur'),
        perSnapshot(money('set_aside_variance_value', 'setAsideVarianceValue', 'Écart des lignes écartées'))
      ],
      relations: [twin('count', 'stock_counts'), many('location', 'stock_locations', 'location_id')]
    }),
    entity({
      name: 'stock_count_lines',
      model: 'StockCountLine',
      label: 'Lignes d’inventaire',
      description:
        'Quantités comptées et justifications, sans quantité attendue. Quantité vide = article pas encore compté. Une quantité comptée est le stock à une date : additionner par inventaire (count_id), et par article, les unités différant. Dernier inventaire d’un lieu : last_count_id de stock_locations.',
      tenantPath: 'count.tenantId',
      snapshot: { columns: ['count_id'] },
      permissions: ['STOCK_VIEW'],
      columns: [
        id,
        ...countRef(),
        within(perSnapshot(num('counted_quantity', 'countedQuantity', 'Quantité comptée')), ['item_id']),
        member('counted_by', 'countedByUserId', 'Compté par'),
        moment('counted_at', 'countedAtServer', 'Compté le'),
        flag('counted_blind', 'countedBlind', 'Compté à l’aveugle'),
        choice('reason_code', 'reasonCode', 'Motif de l’écart', REASONS),
        text('reason', 'reason', 'Précision du motif'),
        member('justified_by', 'justifiedByUserId', 'Justifié par'),
        moment('justified_at', 'justifiedAt', 'Justifié le'),
        moment('set_aside_at', 'setAsideAt', 'Écartée le'),
        member('set_aside_by', 'setAsideByUserId', 'Écartée par'),
        text('set_aside_reason', 'setAsideReason', 'Motif de la mise à l’écart')
      ],
      relations: [
        many('count', 'stock_counts', 'count_id'),
        many('item', 'stock_items', 'item_id'),
        twin('variance', 'stock_count_variances')
      ]
    }),
    entity({
      name: 'stock_count_variances',
      model: 'StockCountLine',
      label: 'Écarts d’inventaire',
      description:
        'Quantité attendue, comptée et écart (compté moins attendu) des inventaires clos ou validés. Négatif = manquant ; une ligne écartée n’a rien ajusté. Attendu et compté sont le stock à une date, et l’écart d’une ligne écartée revient à l’inventaire suivant : additionner par inventaire (count_id), et par article, les unités différant. Dernier inventaire d’un lieu : last_count_id de stock_locations.',
      tenantPath: 'count.tenantId',
      snapshot: { columns: ['count_id'] },
      permissions: ['STOCK_VIEW'],
      where: [{ field: 'count.status', op: 'in', values: ['COUNTED', 'VALIDATED'] }],
      columns: [
        id,
        ...countRef(),
        within(perSnapshot(num('expected_quantity', 'expectedQuantity', 'Quantité attendue')), ['item_id']),
        within(perSnapshot(num('counted_quantity', 'countedQuantity', 'Quantité comptée')), ['item_id']),
        within(
          perSnapshot({
            name: 'variance_quantity',
            compute: { op: 'subtract', args: [{ field: 'countedQuantity' }, { field: 'expectedQuantity' }] },
            type: 'number',
            label: 'Écart en quantité'
          }),
          ['item_id']
        ),
        choice('reason_code', 'reasonCode', 'Motif de l’écart', REASONS),
        moment('set_aside_at', 'setAsideAt', 'Écartée le'),
        num('movements_since_capture', 'movementsSinceCapture', 'Mouvements depuis le comptage', 'Nombre.')
      ],
      relations: [many('count', 'stock_counts', 'count_id'), many('item', 'stock_items', 'item_id')]
    }),
    entity({
      name: 'stock_count_line_costs',
      model: 'StockCountLine',
      label: 'Coûts figés des lignes d’inventaire',
      description:
        'Coût unitaire figé à la validation. Valeur d’écart = écart en quantité × ce coût, sauf surplus d’un inventaire d’ouverture (valeur nulle).',
      tenantPath: 'count.tenantId',
      permissions: ['STOCK_VIEW', 'STOCK_VALUES_VIEW'],
      currency: xof('Le stock est tenu en francs CFA.'),
      where: [{ field: 'count.status', op: 'eq', value: 'VALIDATED' }],
      columns: [
        id,
        ...countRef(),
        averageOnly(money('unit_cost_at_validation', 'unitCostAtValidation', 'Coût unitaire figé'))
      ],
      relations: [twin('variance', 'stock_count_variances'), many('count', 'stock_counts', 'count_id')]
    }),

    // ------------------------------------------------------------ stock : preneurs, bons, pièces, alertes
    entity({
      name: 'stock_takers',
      model: 'StockTaker',
      label: 'Preneurs',
      description: 'Carnet des personnes qui retirent du matériel, sans leur téléphone.',
      permissions: ['STOCK_VIEW'],
      columns: [
        id,
        text('full_name', 'fullName', 'Nom'),
        text('team_or_company', 'teamOrCompany', 'Équipe ou entreprise'),
        text('employee_id', 'employeeId', 'Identifiant de l’employé'),
        text('employee_name', 'employee.fullName', 'Employé lié'),
        text('contractor_id', 'contractorId', 'Identifiant du tâcheron'),
        text('contractor_name', 'contractor.fullName', 'Tâcheron lié'),
        flag('is_active', 'isActive', 'Actif'),
        moment('created_at', 'createdAt', 'Date de création')
      ],
      relations: [many('employee', 'employees', 'employee_id'), many('contractor', 'contractors', 'contractor_id')]
    }),
    entity({
      name: 'stock_taker_phones',
      model: 'StockTaker',
      label: 'Téléphones des preneurs',
      description: 'Téléphone des preneurs, réservé à qui gère le carnet.',
      permissions: ['STOCK_VIEW', 'STOCK_TAKERS_MANAGE'],
      columns: [id, text('full_name', 'fullName', 'Nom'), text('phone', 'phone', 'Téléphone')],
      relations: [twin('taker', 'stock_takers')]
    }),
    entity({
      name: 'stock_slips',
      model: 'StockSlip',
      label: 'Bons de stock',
      description:
        'Bons de réception (BR), de sortie (BS) et procès-verbaux d’inventaire (PVI). Le numéro imprimé est préfixe, année puis rang sur cinq chiffres. Les quantités sont dans les mouvements.',
      permissions: ['STOCK_VIEW'],
      columns: [
        id,
        choice('kind', 'kind', 'Nature', SLIP_KINDS),
        noTotal(num('slip_year', 'year', 'Année du bon')),
        noTotal(num('slip_number', 'number', 'Rang dans l’année')),
        day('document_date', 'documentDate', 'Date du document'),
        ...locationRef(),
        ...siteRef(),
        text('supplier_invoice_id', 'supplierInvoiceId', 'Identifiant de la facture fournisseur'),
        text('stock_count_id', 'stockCountId', 'Identifiant de l’inventaire'),
        moment('created_at', 'createdAt', 'Date de saisie')
      ],
      relations: [
        many('supplier_invoice', 'supplier_invoices', 'supplier_invoice_id'),
        many('location', 'stock_locations', 'location_id'),
        many('site', 'construction_sites', 'site_id'),
        many('count', 'stock_counts', 'stock_count_id'),
        children('movements', 'stock_movements', 'slip_id'),
        twin('people', 'stock_slip_people')
      ]
    }),
    entity({
      name: 'stock_slip_people',
      model: 'StockSlip',
      label: 'Personnes des bons de stock',
      description: 'Preneur, demandeur et auteur de chaque bon de stock.',
      permissions: ['STOCK_VIEW', 'STOCK_VALUES_VIEW'],
      columns: [
        id,
        choice('kind', 'kind', 'Nature', SLIP_KINDS),
        noTotal(num('slip_year', 'year', 'Année du bon')),
        noTotal(num('slip_number', 'number', 'Rang dans l’année')),
        day('document_date', 'documentDate', 'Date du document'),
        text('taker_id', 'takerId', 'Identifiant du preneur'),
        text('taker_name', 'taker.fullName', 'Preneur'),
        text('requested_by', 'requestedBy', 'Demandé par'),
        member('created_by', 'createdByUserId', 'Saisi par')
      ],
      relations: [twin('slip', 'stock_slips'), many('taker', 'stock_takers', 'taker_id')]
    }),
    entity({
      name: 'stock_attachments',
      model: 'StockAttachment',
      label: 'Pièces jointes du stock',
      description:
        'Liste des photos et bons joints (le fichier lui-même n’est pas lisible). Une pièce retirée reste listée avec son motif.',
      permissions: ['STOCK_VIEW'],
      columns: [
        id,
        choice('target_type', 'targetType', 'Rattachée à', ATTACHMENT_TARGETS),
        text('movement_id', 'movementId', 'Identifiant du mouvement'),
        text('slip_id', 'slipId', 'Identifiant du bon'),
        text('count_line_id', 'countLineId', 'Identifiant de la ligne d’inventaire'),
        choice('purpose', 'purpose', 'Nature de la pièce', ATTACHMENT_PURPOSES),
        text('caption', 'caption', 'Légende'),
        text('file_name', 'fileName', 'Nom du fichier'),
        member('uploaded_by', 'uploadedByUserId', 'Déposée par'),
        moment('created_at', 'createdAt', 'Date de dépôt'),
        moment('removed_at', 'removedAt', 'Retirée le'),
        member('removed_by', 'removedByUserId', 'Retirée par'),
        text('removal_reason', 'removalReason', 'Motif du retrait')
      ],
      relations: [
        many('movement', 'stock_movements', 'movement_id'),
        many('slip', 'stock_slips', 'slip_id'),
        many('count_line', 'stock_count_lines', 'count_line_id')
      ]
    }),
    entity({
      name: 'stock_alerts',
      model: 'StockAlert',
      label: 'Alertes de stock',
      description:
        'Alertes de contrôle du stock, sans montant. Une alerte signale un fait à regarder, pas une faute ; ouverte = pas encore traitée.',
      permissions: ['STOCK_ALERTS_VIEW'],
      columns: [
        id,
        choice('kind', 'kind', 'Nature', ALERT_KINDS),
        choice('severity', 'severity', 'Importance', ALERT_SEVERITIES),
        choice('status', 'status', 'Statut', ALERT_STATUSES),
        ...siteRef(),
        ...locationRef(),
        text('subject_type', 'subjectType', 'Type d’objet visé'),
        text('subject_id', 'subjectId', 'Identifiant de l’objet visé'),
        moment('raised_at', 'raisedAt', 'Date de l’alerte'),
        moment('acknowledged_at', 'acknowledgedAt', 'Traitée le'),
        member('acknowledged_by', 'acknowledgedByUserId', 'Traitée par'),
        text('acknowledge_note', 'acknowledgeNote', 'Note de traitement')
      ],
      relations: [
        many('site', 'construction_sites', 'site_id'),
        many('location', 'stock_locations', 'location_id'),
        twin('amounts', 'stock_alert_amounts')
      ]
    }),
    entity({
      name: 'stock_alert_amounts',
      model: 'StockAlert',
      label: 'Montants des alertes de stock',
      description:
        'Montant et seuil figés de chaque alerte de stock. Un montant peut être le cumul du mois, qui reprend d’autres alertes : les lire alerte par alerte.',
      permissions: ['STOCK_ALERTS_VIEW', 'STOCK_VALUES_VIEW'],
      snapshot: { columns: ['id'] },
      currency: byCurrency(),
      columns: [
        id,
        choice('kind', 'kind', 'Nature', ALERT_KINDS),
        choice('status', 'status', 'Statut', ALERT_STATUSES),
        moment('raised_at', 'raisedAt', 'Date de l’alerte'),
        perSnapshot(money('amount', 'amount', 'Montant')),
        averageOnly(money('threshold', 'threshold', 'Seuil'))
      ],
      relations: [twin('alert', 'stock_alerts')]
    }),

    // ------------------------------------------------------------ inventaire par WhatsApp
    entity({
      name: 'stock_field_captures',
      model: 'StockFieldCapture',
      label: 'Photos de comptage WhatsApp',
      description:
        'Photos envoyées par les chefs de chantier pour compter le stock, et leur issue. Ni message, ni numéro ; les quantités sont dans stock_field_capture_quantities.',
      permissions: ['STOCK_VIEW'],
      columns: [
        id,
        moment('received_at', 'receivedAt', 'Reçue le'),
        choice('outcome', 'outcome', 'Issue', CAPTURE_OUTCOMES),
        choice('via', 'via', 'Canal', CAPTURE_VIAS),
        text('chef_name', 'user.fullName', 'Chef de chantier'),
        ...siteRef(),
        ...locationRef(),
        ...itemRef(),
        text('count_id', 'countId', 'Identifiant de l’inventaire'),
        text('count_line_id', 'countLineId', 'Identifiant de la ligne d’inventaire'),
        flag('item_imposed', 'itemImposed', 'Article imposé'),
        moment('confirmed_at', 'confirmedAt', 'Confirmée le'),
        text('failure_reason', 'failureReason', 'Motif d’échec de l’analyse'),
        moment('photo_removed_at', 'photoRemovedAt', 'Photo retirée le'),
        member('photo_removed_by', 'photoRemovedByUserId', 'Photo retirée par'),
        text('photo_removal_reason', 'photoRemovalReason', 'Motif du retrait de la photo')
      ],
      relations: [
        many('count', 'stock_counts', 'count_id'),
        many('count_line', 'stock_count_lines', 'count_line_id'),
        many('item', 'stock_items', 'item_id'),
        many('site', 'construction_sites', 'site_id'),
        twin('quantities', 'stock_field_capture_quantities')
      ]
    }),
    entity({
      name: 'stock_field_capture_quantities',
      model: 'StockFieldCapture',
      label: 'Quantités des comptages WhatsApp',
      description:
        'Quantité proposée par la lecture de la photo, quantité indiquée par le chef et quantité de la ligne ensuite. La quantité indiquée n’est retenue dans l’inventaire que si l’issue est Acceptée ou Corrigée. Plusieurs photos peuvent compter le même tas : les lire photo par photo. Le total compté est dans stock_count_lines.',
      permissions: CONTROLLED,
      snapshot: { columns: ['id'] },
      columns: [
        id,
        moment('received_at', 'receivedAt', 'Reçue le'),
        choice('outcome', 'outcome', 'Issue', CAPTURE_OUTCOMES),
        ...itemRef(),
        perSnapshot(num('proposed_total', 'proposedTotal', 'Quantité proposée', 'Quantité.')),
        perSnapshot(num('indicated_quantity', 'confirmedQuantity', 'Quantité indiquée par le chef')),
        noTotal(num('line_quantity_after', 'lineQuantityAfter', 'Quantité de la ligne après')),
        {
          name: 'merge_mode',
          field: 'mergeMode',
          type: 'enum',
          label: 'Mode de cumul',
          unlisted: 'NULL',
          values: [
            { code: 'ADD', label: 'Ajout' },
            { code: 'REPLACE', label: 'Remplacement' }
          ]
        }
      ],
      relations: [twin('capture', 'stock_field_captures'), many('item', 'stock_items', 'item_id')]
    }),
    entity({
      name: 'stock_whatsapp_usage',
      model: 'StockWhatsappUsage',
      label: 'Consommation WhatsApp du stock',
      description: 'Photos décomptées du quota de l’agence, une ligne par mois (AAAA-MM).',
      permissions: ['FINANCE_SETTINGS_MANAGE'],
      columns: [
        id,
        text('month', 'month', 'Mois'),
        num('used', 'used', 'Photos analysées'),
        moment('quota_reached_at', 'quotaReachedAt', 'Quota atteint le')
      ]
    })
  ],
  exclusions: {},
  pending: []
};
