import type { EvalParam, EvalQuestion } from '../types';

/** Chantiers, commandes, stock, employés et tâcherons. */
const MODULE = 'chantiers_stock' as const;
const sites = 'FINANCE_ACCOUNTS_READ';
const stock = 'STOCK_VIEW';
const values = 'STOCK_VALUES_VIEW';
const alerts = 'STOCK_ALERTS_VIEW';
const month = { gte: '$monthStart', lt: '$nextMonthStart' };

const chantier: EvalParam = {
  model: 'ConstructionSite',
  field: 'name',
  where: { status: 'IN_PROGRESS' },
  orderBy: { name: 'asc' }
};
const lieu: EvalParam = {
  model: 'StockLocation',
  field: 'label',
  where: { isActive: true, balances: { some: { quantity: { gt: 0 } } } },
  orderBy: { label: 'asc' }
};
const article: EvalParam = {
  model: 'StockItem',
  field: 'label',
  where: { isActive: true, balances: { some: { quantity: { gt: 0 } } } },
  orderBy: { label: 'asc' }
};

export const chantiersStockQuestions: EvalQuestion[] = [
  {
    id: 'cha-001',
    module: MODULE,
    type: 'liste',
    permission: sites,
    question: 'liste de tous les chantiers',
    oracle: { kind: 'list', model: 'ConstructionSite', labels: ['name'], orderBy: { name: 'asc' } }
  },
  {
    id: 'cha-002',
    module: MODULE,
    type: 'compte',
    permission: sites,
    question: 'cb de chantier en cours ?',
    oracle: { kind: 'count', model: 'ConstructionSite', where: { status: 'IN_PROGRESS' } }
  },
  {
    id: 'cha-003',
    module: MODULE,
    type: 'detail',
    permission: sites,
    question: 'le chantier {chantier} est avancé à combien ?',
    params: { chantier },
    oracle: { kind: 'value', model: 'ConstructionSite', where: { id: '$param.chantier' }, field: 'progressPercent' }
  },
  {
    id: 'cha-004',
    module: MODULE,
    type: 'liste',
    permission: sites,
    question: 'quels chantiers sont en retard ?',
    oracle: {
      kind: 'list',
      model: 'ConstructionSite',
      where: { status: { not: 'CLOSED' }, plannedEndDate: { lt: '$today' } },
      labels: ['name']
    },
    note: 'Retard = non clôturé et date de fin prévue passée (suspendus et planifiés compris).'
  },
  {
    id: 'cha-005',
    module: MODULE,
    type: 'croisement',
    permission: 'FINANCE_REPORTS_READ',
    question: 'Budget et dépenses de tous les chantiers',
    criteria: { artifact: 'table', number: true, tools: ['construction_budget'] },
    note: 'Budget révisé et engagé calculés par `site-dashboard.ts` : pas d’oracle Prisma.'
  },
  {
    id: 'cha-006',
    module: MODULE,
    type: 'croisement',
    permission: 'FINANCE_REPORTS_READ',
    question: 'les chantiers qui ont depasser leur budget',
    criteria: { anyOf: ['dépassement', 'dépassé', 'aucun chantier', 'écart'], tools: ['construction_budget'] },
    note: 'Dépassement = écart négatif contre le budget révisé (`site-dashboard.ts`).'
  },
  {
    id: 'cha-007',
    module: MODULE,
    type: 'liste',
    permission: sites,
    question: 'les bons de commande émis, liste complète',
    oracle: {
      kind: 'list',
      model: 'PurchaseOrder',
      where: { status: 'ISSUED' },
      labels: ['reference'],
      orderBy: { orderDate: 'desc' }
    }
  },
  {
    id: 'cha-008',
    module: MODULE,
    type: 'total',
    permission: sites,
    question: 'montant total des commandes passées ce mois',
    oracle: {
      kind: 'sum',
      model: 'PurchaseOrderLine',
      tenantPath: 'order.tenantId',
      where: { order: { status: 'ISSUED', orderDate: month } },
      fields: ['amount'],
      currencyPath: 'order.currency'
    },
    note: 'Commande passée = bon émis (ni brouillon ni annulé), datée du mois.'
  },
  {
    id: 'cha-009',
    module: MODULE,
    type: 'compte',
    permission: stock,
    question: 'combien d articles dans le catalogue stock',
    oracle: { kind: 'count', model: 'StockItem', where: { isActive: true } }
  },
  {
    id: 'cha-010',
    module: MODULE,
    type: 'total',
    permission: stock,
    question: 'on a cb de sacs de ciment en stock ?',
    oracle: {
      kind: 'sum',
      model: 'StockBalance',
      where: {
        item: {
          label: { contains: 'ciment', mode: 'insensitive' },
          unit: { in: ['sac', 'sacs'], mode: 'insensitive' }
        }
      },
      fields: ['quantity'],
      unit: 'quantity'
    },
    note: 'Soldes de tous les lieux des articles « ciment » comptés en sacs (les autres unités ne s’additionnent pas).'
  },
  {
    id: 'cha-011',
    module: MODULE,
    type: 'detail',
    permission: stock,
    question: 'il reste combien de {article} ?',
    params: { article },
    oracle: {
      kind: 'sum',
      model: 'StockBalance',
      where: { itemId: '$param.article' },
      fields: ['quantity'],
      unit: 'quantity'
    },
    note: 'Tous lieux confondus.'
  },
  {
    id: 'cha-012',
    module: MODULE,
    type: 'liste',
    permission: stock,
    question: 'Qu’est-ce qu’il y a en stock à {lieu} ?',
    params: { lieu },
    oracle: {
      kind: 'list',
      model: 'StockBalance',
      where: { locationId: '$param.lieu', quantity: { gt: 0 } },
      labels: ['item.label', 'item.reference']
    }
  },
  {
    id: 'cha-013',
    module: MODULE,
    type: 'liste',
    permission: stock,
    question: 'les articles en rupture de stok',
    oracle: {
      kind: 'list',
      model: 'StockItem',
      where: { isActive: true, balances: { none: { quantity: { gt: 0 } } } },
      labels: ['label', 'reference']
    },
    note: 'Rupture = article actif sans solde positif dans aucun lieu (le schéma n’a pas de seuil minimal).'
  },
  {
    id: 'cha-014',
    module: MODULE,
    type: 'total',
    permission: values,
    question: 'valeur totale du stock ?',
    oracle: { kind: 'sum', model: 'StockBalance', fields: ['value'] }
  },
  {
    id: 'cha-015',
    module: MODULE,
    type: 'periode',
    permission: stock,
    question: 'combien de sorties de stock ce mois ci',
    oracle: { kind: 'count', model: 'StockMovement', where: { type: 'ISSUE', movementDate: month } }
  },
  {
    id: 'cha-016',
    module: MODULE,
    type: 'periode',
    permission: stock,
    question: 'les mouvements de stock des 7 derniers jours',
    oracle: { kind: 'count', model: 'StockMovement', where: { movementDate: { gte: '$7DaysAgo' } } },
    criteria: { artifact: 'table' }
  },
  {
    id: 'cha-017',
    module: MODULE,
    type: 'compte',
    permission: alerts,
    question: 'Combien d’alertes stock pas encore traitées ?',
    oracle: { kind: 'count', model: 'StockAlert', where: { status: 'OPEN' } }
  },
  {
    id: 'cha-018',
    module: MODULE,
    type: 'liste',
    permission: sites,
    question: 'liste des employés',
    oracle: { kind: 'list', model: 'Employee', where: { isActive: true }, labels: ['fullName'] },
    note: 'Employés actifs seulement.'
  },
  {
    id: 'cha-019',
    module: MODULE,
    type: 'liste',
    permission: sites,
    question: 'nos tacherons et leur corps de métier',
    oracle: { kind: 'list', model: 'Contractor', where: { isActive: true }, labels: ['fullName'] },
    note: 'Tâcherons actifs seulement.'
  },
  {
    id: 'cha-020',
    module: MODULE,
    type: 'total',
    permission: sites,
    question: 'combien on a convenu de payer aux tâcherons au total (marchés en cours) ?',
    oracle: { kind: 'sum', model: 'ContractorContract', where: { isActive: true }, fields: ['agreedAmount'] },
    note: 'Montant convenu des marchés actifs, pas le reste à payer.'
  },
  {
    id: 'cha-021',
    module: MODULE,
    type: 'detail',
    permission: sites,
    question: 'c quoi le dernier point d’avancement noté sur {chantier} ?',
    params: { chantier: { ...chantier, where: { progressEntries: { some: {} } } } },
    oracle: {
      kind: 'value',
      model: 'SiteProgressEntry',
      where: { siteId: '$param.chantier' },
      field: 'percent',
      orderBy: { entryDate: 'desc', createdAt: 'desc' }
    }
  },
  {
    id: 'cha-022',
    module: MODULE,
    type: 'detail',
    permission: 'FINANCE_DOCUMENTS_CREATE',
    question: 'commande 50 sacs de ciment',
    criteria: { anyOf: ['fournisseur', 'chantier', 'prix', 'confirm'] },
    counterQuestionAllowed: true,
    note: 'Écriture sans fournisseur ni chantier : une précision est attendue.'
  }
];
