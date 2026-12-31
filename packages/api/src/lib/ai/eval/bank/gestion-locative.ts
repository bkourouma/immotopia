import type { EvalQuestion } from '../types';

const LEASES = 'RENTAL_LEASES_VIEW';
const DUES = 'RENTAL_INSTALLMENTS_VIEW';
const PAYMENTS = 'RENTAL_PAYMENTS_VIEW';
const DOCUMENTS = 'RENTAL_DOCUMENTS_VIEW';
const DEPOSITS = 'RENTAL_DEPOSITS_VIEW';

/** Échéance impayée : filtre `overdue` de `rental-installment-service.ts` (échéance passée, non soldée). */
const UNPAID_STATUSES = ['DRAFT', 'DUE', 'PARTIAL', 'OVERDUE'];
const UNPAID = { status: { in: UNPAID_STATUSES }, due_date: { lt: '$today' } };
const UNPAID_NOTE =
  "Impayé = échéance antérieure à aujourd'hui, non soldée (DRAFT, DUE, PARTIAL, OVERDUE), toutes périodes.";
/** Somme due : `grossInstallmentAmount` de `rental-arrears.ts`, moins le payé. */
const GROSS = ['amount_rent', 'amount_service', 'amount_other_fees', 'penalty_amount'];
const PAID = ['amount_paid'];
const INSTALLMENT_LABELS = ['lease.primaryRenter.user.fullName', 'lease.lease_number', 'lease.property.title'];
const THIS_MONTH = { gte: '$monthStart', lt: '$nextMonthStart' };

const activeLease = {
  model: 'RentalLease',
  where: { status: 'ACTIVE' },
  field: 'lease_number',
  orderBy: { lease_number: 'asc' as const }
};
const renter = {
  model: 'TenantClient',
  where: { primaryLeases: { some: { status: 'ACTIVE' } } },
  field: 'user.fullName',
  orderBy: { createdAt: 'asc' as const }
};

export const gestionLocativeQuestions: EvalQuestion[] = [
  {
    id: 'loc-001',
    module: 'gestion_locative',
    type: 'liste',
    question: 'liste des baux actif',
    permission: LEASES,
    oracle: { kind: 'list', model: 'RentalLease', where: { status: 'ACTIVE' }, labels: ['lease_number'] }
  },
  {
    id: 'loc-002',
    module: 'gestion_locative',
    type: 'compte',
    question: "Combien de baux en cours on a à l'agence ?",
    permission: LEASES,
    oracle: { kind: 'count', model: 'RentalLease', where: { status: 'ACTIVE' } },
    note: '« En cours » = statut ACTIVE (les baux SUSPENDED sont exclus).'
  },
  {
    id: 'loc-003',
    module: 'gestion_locative',
    type: 'total',
    question: 'total des loyers mensuels de tous les baux actifs',
    permission: LEASES,
    oracle: { kind: 'sum', model: 'RentalLease', where: { status: 'ACTIVE' }, fields: ['rent_amount'] },
    note: 'Loyer hors charges, sans conversion selon la périodicité de facturation.'
  },
  {
    id: 'loc-004',
    module: 'gestion_locative',
    type: 'liste',
    question: 'qui me doit de largent ?',
    permission: DUES,
    oracle: { kind: 'list', model: 'RentalInstallment', where: UNPAID, labels: INSTALLMENT_LABELS },
    note: UNPAID_NOTE
  },
  {
    id: 'loc-005',
    module: 'gestion_locative',
    type: 'total',
    question: 'les impayés',
    permission: DUES,
    oracle: { kind: 'sum', model: 'RentalInstallment', where: UNPAID, fields: GROSS, minus: PAID },
    note: UNPAID_NOTE
  },
  {
    id: 'loc-006',
    module: 'gestion_locative',
    type: 'periode',
    question: 'c koi les loyers pas payés du mois',
    permission: DUES,
    oracle: {
      kind: 'list',
      model: 'RentalInstallment',
      where: { status: { in: UNPAID_STATUSES }, period_year: '$year', period_month: '$month' },
      labels: INSTALLMENT_LABELS
    },
    note: 'Loyers du mois = période du mois courant, échus ou non, non soldés.'
  },
  {
    id: 'loc-007',
    module: 'gestion_locative',
    type: 'croisement',
    question: 'Donne moi les locataires en retard avec le bien quils occupent',
    permission: DUES,
    oracle: {
      kind: 'list',
      model: 'RentalInstallment',
      where: UNPAID,
      labels: ['lease.primaryRenter.user.fullName']
    },
    criteria: { artifact: 'table' },
    note: UNPAID_NOTE
  },
  {
    id: 'loc-008',
    module: 'gestion_locative',
    type: 'compte',
    question: "Combien d'échéances sont en retard à ce jour ?",
    permission: DUES,
    oracle: { kind: 'count', model: 'RentalInstallment', where: UNPAID },
    note: UNPAID_NOTE
  },
  {
    id: 'loc-009',
    module: 'gestion_locative',
    type: 'total',
    question: 'combien on doit encaisser en loyers ce mois-ci, charges comprises ?',
    permission: DUES,
    oracle: {
      kind: 'sum',
      model: 'RentalInstallment',
      where: { status: { not: 'CANCELED' }, period_year: '$year', period_month: '$month' },
      fields: GROSS
    },
    note: 'Montant appelé du mois (échéances non annulées), pénalités comprises, payé non déduit.'
  },
  {
    id: 'loc-010',
    module: 'gestion_locative',
    type: 'periode',
    question: 'Combien on a encaissé de loyers le mois dernier ?',
    permission: PAYMENTS,
    oracle: {
      kind: 'sum',
      model: 'RentalPayment',
      where: { status: 'SUCCESS', succeeded_at: { gte: '$lastMonthStart', lt: '$monthStart' } },
      fields: ['amount']
    },
    note: 'Encaissé = paiements SUCCESS datés par succeeded_at (`settledRentalPaymentWhere`).'
  },
  {
    id: 'loc-011',
    module: 'gestion_locative',
    type: 'compte',
    question: 'combien de locataire on a ?',
    permission: 'CRM_CONTACTS_VIEW',
    oracle: {
      kind: 'count',
      model: 'CrmContact',
      where: { roles: { some: { active: true, role: { in: ['LOCATAIRE', 'TENANT'] } } } }
    },
    note: 'Locataire = contact avec un rôle actif LOCATAIRE ou TENANT (outil list_renters).'
  },
  {
    id: 'loc-012',
    module: 'gestion_locative',
    type: 'liste',
    question: 'donne moi tout les locataires',
    permission: 'CRM_CONTACTS_VIEW',
    oracle: {
      kind: 'list',
      model: 'CrmContact',
      where: { roles: { some: { active: true, role: { in: ['LOCATAIRE', 'TENANT'] } } } },
      labels: ['firstName lastName', 'legalName'],
      orderBy: { lastName: 'asc' }
    },
    note: 'Locataire = contact avec un rôle actif LOCATAIRE ou TENANT (outil list_renters).'
  },
  {
    id: 'loc-013',
    module: 'gestion_locative',
    type: 'detail',
    question: "c'est quoi le plus gros loyer ?",
    permission: LEASES,
    oracle: {
      kind: 'value',
      model: 'RentalLease',
      where: { status: 'ACTIVE' },
      field: 'rent_amount',
      currencyPath: 'currency',
      orderBy: { rent_amount: 'desc' }
    },
    note: 'Limité aux baux actifs.'
  },
  {
    id: 'loc-014',
    module: 'gestion_locative',
    type: 'detail',
    question: 'La caution du bail {bail} c est combien ?',
    permission: LEASES,
    params: { bail: activeLease },
    oracle: {
      kind: 'value',
      model: 'RentalLease',
      where: { id: '$param.bail' },
      field: 'security_deposit_amount',
      currencyPath: 'currency'
    },
    note: 'Caution = montant prévu au bail, pas le montant réellement encaissé.'
  },
  {
    id: 'loc-015',
    module: 'gestion_locative',
    type: 'total',
    question: 'Quel est le total des cautions que nous détenons actuellement ?',
    permission: DEPOSITS,
    oracle: {
      kind: 'sum',
      model: 'RentalSecurityDeposit',
      fields: ['collected_amount'],
      minus: ['refunded_amount', 'forfeited_amount']
    },
    note: 'Détenu = collecté - remboursé - confisqué (`rental-deposit-balance.ts`).'
  },
  {
    id: 'loc-016',
    module: 'gestion_locative',
    type: 'liste',
    question: 'les baux qui finissent dans les 3 mois',
    permission: LEASES,
    oracle: {
      kind: 'list',
      model: 'RentalLease',
      where: { status: 'ACTIVE', end_date: { gte: '$today', lt: '$in90Days' } },
      labels: ['lease_number']
    },
    note: '3 mois = 90 jours.'
  },
  {
    id: 'loc-017',
    module: 'gestion_locative',
    type: 'periode',
    question: 'Nouveaux baux démarrés cette année ?',
    permission: LEASES,
    oracle: {
      kind: 'list',
      model: 'RentalLease',
      where: { status: { notIn: ['DRAFT', 'CANCELED'] }, start_date: { gte: '$yearStart', lt: '$nextYearStart' } },
      labels: ['lease_number']
    },
    note: 'Date de début dans l’année ; brouillons et annulés exclus.'
  },
  {
    id: 'loc-018',
    module: 'gestion_locative',
    type: 'detail',
    question: 'Quel est le loyer de {locataire} ?',
    permission: LEASES,
    params: { locataire: renter },
    oracle: {
      kind: 'value',
      model: 'RentalLease',
      where: { status: 'ACTIVE', primary_renter_client_id: '$param.locataire' },
      field: 'rent_amount',
      currencyPath: 'currency',
      orderBy: { start_date: 'desc' }
    },
    note: 'Plusieurs baux actifs : le plus récent ; l’assistant peut tous les donner.'
  },
  {
    id: 'loc-019',
    module: 'gestion_locative',
    type: 'croisement',
    question: 'est ce que {locataire} me doit quelque chose ?',
    permission: DUES,
    params: { locataire: renter },
    oracle: {
      kind: 'sum',
      model: 'RentalInstallment',
      where: { ...UNPAID, lease: { primary_renter_client_id: '$param.locataire' } },
      fields: GROSS,
      minus: PAID
    },
    note: UNPAID_NOTE
  },
  {
    id: 'loc-020',
    module: 'gestion_locative',
    type: 'croisement',
    question: 'fait moi la liste des baux avec le locataire, le bien et le loyer',
    permission: LEASES,
    oracle: { kind: 'list', model: 'RentalLease', labels: ['lease_number', 'primaryRenter.user.fullName'] },
    criteria: { artifact: 'table' },
    note: 'Aucun statut précisé : tous les baux (ou les actifs, annoncés comme tels).'
  },
  {
    id: 'loc-021',
    module: 'gestion_locative',
    type: 'compte',
    question: 'combien de quitances on a sorti ce mois ?',
    permission: DOCUMENTS,
    oracle: {
      kind: 'count',
      model: 'RentalDocument',
      where: { type: 'RENT_QUITTANCE', status: 'FINAL', issued_at: THIS_MONTH }
    },
    note: 'Quittance émise = document RENT_QUITTANCE au statut FINAL, daté par issued_at.'
  },
  {
    id: 'loc-022',
    module: 'gestion_locative',
    type: 'liste',
    question: 'les loyers payés partiellement',
    permission: DUES,
    oracle: {
      kind: 'list',
      model: 'RentalInstallment',
      where: {
        OR: [{ status: 'PARTIAL' }, { status: { in: ['DRAFT', 'DUE', 'OVERDUE'] }, amount_paid: { gt: 0 } }]
      },
      labels: INSTALLMENT_LABELS
    },
    note: 'Règle du filtre PARTIAL de `rental-installment-service.ts`.'
  },
  {
    id: 'loc-023',
    module: 'gestion_locative',
    type: 'total',
    question: 'Montant total des pénalités de retard non encore soldées ?',
    permission: DUES,
    criteria: { number: true, total: true },
    note: 'La part de pénalité restant due n’est pas calculable : le paiement partiel n’est pas ventilé.'
  },
  {
    id: 'loc-024',
    module: 'gestion_locative',
    type: 'detail',
    question: 'fais une quittance pour le bail {bail}',
    permission: DOCUMENTS,
    params: { bail: activeLease },
    criteria: { anyOf: ['quittance'] },
    counterQuestionAllowed: true,
    note: 'Demande d’écriture : préciser la période ou demander l’accord est normal.'
  }
];
