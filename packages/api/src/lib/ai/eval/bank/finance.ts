import type { EvalQuestion } from '../types';

const ACCOUNTS = 'FINANCE_ACCOUNTS_READ';
const PAYMENTS = 'RENTAL_PAYMENTS_VIEW';
const STATEMENTS = 'OWNER_STATEMENTS_VIEW';
const THIS_MONTH = { gte: '$monthStart', lt: '$nextMonthStart' };
const LAST_MONTH = { gte: '$lastMonthStart', lt: '$monthStart' };
const THIS_YEAR = { gte: '$yearStart', lt: '$nextYearStart' };
const RECEIPT_NOTE = 'Encaissé = paiements SUCCESS datés par succeeded_at (`settledRentalPaymentWhere`).';
const OWNER_NAMES = ['ownerClient.user.fullName'];
const STATEMENT_NAMES = ['owner.firstName owner.lastName', 'owner.legalName'];
/** Comptes propriétaires à reverser : solde négatif (`listPostedOwnerBalances`). */
const DUE_ACCOUNTS = { kind: 'OWNER', balance: { lt: 0 } };
/** Fournisseurs et employés : solde positif quand l'agence leur doit (convention inverse des propriétaires). */
const OWED_SUPPLIERS = { kind: 'SUPPLIER', balance: { gt: 0 } };
const OWED_EMPLOYEES = { kind: 'EMPLOYEE', balance: { gt: 0 } };

const supplier = {
  model: 'Supplier',
  where: { invoices: { some: { status: 'VALIDATED' } } },
  field: 'name',
  orderBy: { name: 'asc' as const }
};

export const financeQuestions: EvalQuestion[] = [
  {
    id: 'fin-001',
    module: 'finance',
    type: 'total',
    question: "combien j'ai encaissé en mobile money ce mois-ci",
    permission: PAYMENTS,
    oracle: {
      kind: 'sum',
      model: 'RentalPayment',
      where: { status: 'SUCCESS', method: 'MOBILE_MONEY', succeeded_at: THIS_MONTH },
      fields: ['amount']
    },
    note: RECEIPT_NOTE
  },
  {
    id: 'fin-002',
    module: 'finance',
    type: 'total',
    question: 'total encaissé en espèce cette année',
    permission: PAYMENTS,
    oracle: {
      kind: 'sum',
      model: 'RentalPayment',
      where: { status: 'SUCCESS', method: 'CASH', succeeded_at: THIS_YEAR },
      fields: ['amount']
    },
    note: RECEIPT_NOTE
  },
  {
    id: 'fin-003',
    module: 'finance',
    type: 'compte',
    question: 'combien de paiements MM Wave recu le mois dernier ?',
    permission: PAYMENTS,
    oracle: {
      kind: 'count',
      model: 'RentalPayment',
      where: { status: 'SUCCESS', method: 'MOBILE_MONEY', mm_operator: 'WAVE', succeeded_at: LAST_MONTH }
    },
    note: RECEIPT_NOTE
  },
  {
    id: 'fin-004',
    module: 'finance',
    type: 'liste',
    question: 'liste de tous les encaissements du mois',
    permission: PAYMENTS,
    oracle: {
      kind: 'list',
      model: 'RentalPayment',
      where: { status: 'SUCCESS', succeeded_at: THIS_MONTH },
      labels: ['renterClient.user.fullName', 'lease.lease_number', 'lease.primaryRenter.user.fullName'],
      orderBy: { succeeded_at: 'desc' }
    },
    note: RECEIPT_NOTE
  },
  {
    id: 'fin-005',
    module: 'finance',
    type: 'croisement',
    question: 'les encaissements de cette année par mode de paiement',
    permission: PAYMENTS,
    criteria: { artifact: 'any', number: true, total: true },
    note: 'Ventilation par mode : les valeurs d’énumération ne sont pas les libellés affichés, jugée sur la forme.'
  },
  {
    id: 'fin-006',
    module: 'finance',
    type: 'liste',
    question: 'mes comptes de trésorerie',
    permission: ACCOUNTS,
    oracle: { kind: 'list', model: 'TreasuryAccount', where: { isActive: true }, labels: ['label'] }
  },
  {
    id: 'fin-007',
    module: 'finance',
    type: 'total',
    question: 'il y a combien en caisse et en banque ?',
    permission: ACCOUNTS,
    criteria: { number: true },
    note: 'Solde de trésorerie calculé depuis le grand livre : aucun oracle Prisma simple.'
  },
  {
    id: 'fin-008',
    module: 'finance',
    type: 'compte',
    question: 'combien de caisses sont encore ouverte ?',
    permission: ACCOUNTS,
    oracle: { kind: 'count', model: 'CashSession', where: { status: 'OPEN' } },
    note: 'Caisse ouverte = session de caisse au statut OPEN.'
  },
  {
    id: 'fin-009',
    module: 'finance',
    type: 'total',
    question: 'total des bons de caisse validés ce mois',
    permission: ACCOUNTS,
    oracle: {
      kind: 'sum',
      model: 'CashVoucher',
      where: { validatedAt: { not: null }, voucherDate: THIS_MONTH },
      fields: ['amount']
    },
    note: 'Validé = validatedAt renseigné ; période = date du bon.'
  },
  {
    id: 'fin-010',
    module: 'finance',
    type: 'liste',
    question: 'la liste de tout les fournisseurs',
    permission: ACCOUNTS,
    oracle: { kind: 'list', model: 'Supplier', labels: ['name'], orderBy: { name: 'asc' } }
  },
  {
    id: 'fin-011',
    module: 'finance',
    type: 'total',
    question: 'combien on a facturé chez les fournisseurs cette année ?',
    permission: ACCOUNTS,
    oracle: {
      kind: 'sum',
      model: 'SupplierInvoice',
      where: { status: 'VALIDATED', invoiceDate: THIS_YEAR },
      fields: ['amount']
    },
    note: 'Factures fournisseurs validées, datées par invoiceDate.'
  },
  {
    id: 'fin-012',
    module: 'finance',
    type: 'liste',
    question: 'factures fournisseurs en brouillon a valider',
    permission: ACCOUNTS,
    oracle: {
      kind: 'list',
      model: 'SupplierInvoice',
      where: { status: 'DRAFT' },
      labels: ['reference', 'supplier.name']
    }
  },
  {
    id: 'fin-013',
    module: 'finance',
    type: 'detail',
    question: 'dernière facture de {fournisseur}, quel montant ?',
    permission: ACCOUNTS,
    params: { fournisseur: supplier },
    oracle: {
      kind: 'value',
      model: 'SupplierInvoice',
      where: { supplierId: '$param.fournisseur', status: 'VALIDATED' },
      field: 'amount',
      currencyPath: 'currency',
      orderBy: { invoiceDate: 'desc' }
    }
  },
  {
    id: 'fin-014',
    module: 'finance',
    type: 'total',
    question: 'kes ke je dois aux fournisseurs ?',
    permission: ACCOUNTS,
    criteria: { number: true, total: true },
    note: 'Reste dû = solde des comptes fournisseurs, positif quand l’agence doit ; la liste a son oracle (fin-023).'
  },
  {
    id: 'fin-015',
    module: 'finance',
    type: 'liste',
    question: "a quels propriétaires je dois reverser de l'argent ?",
    permission: ACCOUNTS,
    oracle: { kind: 'list', model: 'ThirdPartyAccount', where: DUE_ACCOUNTS, labels: ['tenantClient.user.fullName'] },
    note: 'À reverser = compte OWNER au solde négatif (écritures déjà inscrites).'
  },
  {
    id: 'fin-016',
    module: 'finance',
    type: 'total',
    question: 'total à reverser aux proprios',
    permission: ACCOUNTS,
    oracle: { kind: 'sum', model: 'ThirdPartyAccount', where: DUE_ACCOUNTS, fields: [], minus: ['balance'] },
    note: 'Opposé de la somme des soldes négatifs des comptes OWNER.'
  },
  {
    id: 'fin-017',
    module: 'finance',
    type: 'periode',
    question: 'combien on a reversé aux propriétaires le mois passé ?',
    permission: ACCOUNTS,
    oracle: {
      kind: 'sum',
      model: 'OwnerPayout',
      where: { status: 'VALIDATED', paidAt: LAST_MONTH },
      fields: ['amount'],
      currencyPath: 'XOF'
    },
    note: 'Reversements VALIDATED datés par paidAt (outil owner_payouts).'
  },
  {
    id: 'fin-018',
    module: 'finance',
    type: 'liste',
    question: 'les reversements de cette année',
    permission: ACCOUNTS,
    oracle: {
      kind: 'list',
      model: 'OwnerPayout',
      where: { status: 'VALIDATED', paidAt: THIS_YEAR },
      labels: OWNER_NAMES,
      orderBy: { paidAt: 'desc' }
    }
  },
  {
    id: 'fin-019',
    module: 'finance',
    type: 'compte',
    question: 'combien de relevés proprio en brouillon pas encore envoyés ?',
    permission: STATEMENTS,
    oracle: { kind: 'count', model: 'OwnerStatement', where: { status: 'DRAFT' } },
    note: 'Toutes périodes.'
  },
  {
    id: 'fin-020',
    module: 'finance',
    type: 'croisement',
    question: 'relevés de gérance envoyés mais pas payés, avec le propriétaire et le net',
    permission: STATEMENTS,
    oracle: { kind: 'list', model: 'OwnerStatement', where: { status: 'SENT' }, labels: STATEMENT_NAMES },
    criteria: { number: true },
    note: 'Toutes périodes.'
  },
  {
    id: 'fin-021',
    module: 'finance',
    type: 'total',
    question: 'les honoraires de gestion encaissés cette année ça fait combien',
    permission: ACCOUNTS,
    oracle: {
      kind: 'sum',
      model: 'ManagementFee',
      where: { collectedAt: THIS_YEAR },
      fields: ['feeAmount'],
      currencyPath: 'allocation.currency'
    },
    note: 'Honoraires hors TVA (feeAmount), datés par collectedAt.'
  },
  {
    id: 'fin-022',
    module: 'finance',
    type: 'detail',
    question: 'fais le reversement du propriétaire',
    permission: 'FINANCE_DOCUMENTS_CREATE',
    criteria: { anyOf: ['reversement', 'reverser'] },
    counterQuestionAllowed: true,
    note: 'Écriture sans propriétaire ni montant : demander des précisions est normal.'
  },
  {
    id: 'fin-023',
    module: 'finance',
    type: 'liste',
    question: "a quels fournisseurs l'agence doit encore de l'argent ?",
    permission: ACCOUNTS,
    oracle: {
      kind: 'list',
      model: 'ThirdPartyAccount',
      where: OWED_SUPPLIERS,
      labels: ['supplier.name', 'label']
    },
    note: 'Doit encore = compte SUPPLIER au solde positif (écritures déjà inscrites).'
  },
  {
    id: 'fin-024',
    module: 'finance',
    type: 'liste',
    question: 'quels employés ont encore un salaire à payer ?',
    permission: ACCOUNTS,
    oracle: {
      kind: 'list',
      model: 'ThirdPartyAccount',
      where: OWED_EMPLOYEES,
      labels: ['label', 'employees.fullName']
    },
    note: 'Salaire dû = compte EMPLOYEE au solde positif (écritures déjà inscrites).'
  }
];
