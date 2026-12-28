import { averageOnly, noTotal, within } from '../types';
import type { DataColumn, DataExpression, DataModule, DataRelation } from '../types';

const grossAmount = {
  op: 'add',
  args: [
    { field: 'amount_rent' },
    { field: 'amount_service' },
    { field: 'amount_other_fees' },
    { field: 'penalty_amount' }
  ]
} as const;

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

const text = (name: string, field: string, label: string): DataColumn => ({ name, field, type: 'string', label });
const money = (name: string, field: string, label: string): DataColumn => ({ name, field, type: 'currency', label });
const day = (name: string, field: string, label: string): DataColumn => ({ name, field, type: 'date', label });
const moment = (name: string, field: string, label: string): DataColumn => ({ name, field, type: 'datetime', label });
const flag = (name: string, field: string, label: string): DataColumn => ({ name, field, type: 'boolean', label });
const count = (name: string, field: string, label: string, notMoney?: string): DataColumn => ({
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
/** Nom du client désigné par `client` : son compte, sinon sa fiche CRM dans l'agence. */
const clientName = (name: string, client: string, label: string): DataColumn => ({
  name,
  compute: { op: 'clientName', client },
  type: 'string',
  label
});
const id = text('id', 'id', 'Identifiant');

/** Numéro de bail, référence du bien et locataire d'une ligne rattachée à un bail (`via` : chemin vers le bail). */
const leaseNames = (via: string): DataColumn[] => [
  text('lease_number', `${via}.lease_number`, 'Numéro de bail'),
  text('property_reference', `${via}.property.internalReference`, 'Référence du bien'),
  clientName('renter_name', `${via}.primaryRenter`, 'Locataire')
];
const leaseId = (field = 'lease_id') => text('lease_id', field, 'Identifiant du bail');
const period = (via: string): DataColumn[] => [
  noTotal(count('period_year', `${via}period_year`, 'Année de la période')),
  noTotal(count('period_month', `${via}period_month`, 'Mois de la période'))
];

const METHODS = [
  { code: 'CASH', label: 'Espèces' },
  { code: 'BANK_TRANSFER', label: 'Virement' },
  { code: 'CHECK', label: 'Chèque' },
  { code: 'MOBILE_MONEY', label: 'Mobile money' },
  { code: 'CARD', label: 'Carte bancaire' },
  { code: 'OTHER', label: 'Autre' },
  { code: 'DIRECT_DEBIT', label: 'Prélèvement' }
];
const OPERATORS = [
  { code: 'ORANGE', label: 'Orange' },
  { code: 'MTN', label: 'MTN' },
  { code: 'MOOV', label: 'Moov' },
  { code: 'WAVE', label: 'Wave' },
  { code: 'OTHER', label: 'Autre' }
];
const PAYMENT_STATUSES = [
  { code: 'PENDING', label: 'En attente' },
  { code: 'SUCCESS', label: 'Réussi' },
  { code: 'FAILED', label: 'Échoué' },
  { code: 'CANCELED', label: 'Annulé' },
  { code: 'REFUNDED', label: 'Remboursé' },
  { code: 'PARTIALLY_REFUNDED', label: 'Partiellement remboursé' }
];
const INSTALLMENT_STATUSES = [
  { code: 'DRAFT', label: 'Brouillon' },
  { code: 'DUE', label: 'À payer' },
  { code: 'PARTIAL', label: 'Partiellement payée' },
  { code: 'PAID', label: 'Payée' },
  { code: 'OVERDUE', label: 'En retard' },
  { code: 'CANCELED', label: 'Annulée' }
];
const PENALTY_MODES = [
  { code: 'FIXED_AMOUNT', label: 'Montant fixe' },
  { code: 'PERCENT_OF_RENT', label: 'Pourcentage du loyer' },
  { code: 'PERCENT_OF_BALANCE', label: 'Pourcentage du solde' }
];
/** Montant attendu d'une échéance ; `via` : chemin vers elle, point final compris. */
const grossOf = (via: string): DataExpression => ({
  op: 'add',
  args: ['amount_rent', 'amount_service', 'amount_other_fees', 'penalty_amount'].map(field => ({
    field: `${via}${field}`
  }))
});
/** Statut que l'application affiche, recalculé à la lecture : `computeInstallmentStatus` (lib/finance/installment-status.ts). */
const installmentStatus = (name: string, label: string, via = ''): DataColumn => ({
  name,
  type: 'enum',
  label,
  values: INSTALLMENT_STATUSES,
  compute: {
    op: 'firstMatch',
    rules: [
      { when: [{ field: `${via}status`, op: 'eq', value: 'CANCELED' }], then: 'CANCELED' },
      {
        when: [
          { op: 'gt', left: grossOf(via), right: { literal: 0 } },
          { op: 'gte', left: { field: `${via}amount_paid` }, right: grossOf(via) }
        ],
        then: 'PAID'
      },
      { when: [{ op: 'gt', left: { field: `${via}amount_paid` }, right: { literal: 0 } }], then: 'PARTIAL' },
      { when: [{ field: `${via}due_date`, op: 'beforeToday' }], then: 'OVERDUE' },
      { when: [{ field: `${via}status`, op: 'eq', value: 'DRAFT' }], then: 'DRAFT' },
      // Dernière règle : sans échéance lisible, le statut reste vide.
      { when: [{ field: `${via}status`, op: 'isNotNull' }], then: 'DUE' }
    ]
  }
});

/** Comme `annualizeRent` (lib/patrimoine/yield.ts) rapporté au mois, sans arrondi. */
const monthlyEquivalent = (field: string): DataExpression => ({
  op: 'weighted',
  field,
  rules: [
    { when: [{ field: 'billing_frequency', op: 'eq', value: 'MONTHLY' }], times: 1 },
    { when: [{ field: 'billing_frequency', op: 'eq', value: 'QUARTERLY' }], times: 1, over: 3 },
    { when: [{ field: 'billing_frequency', op: 'eq', value: 'SEMIANNUAL' }], times: 1, over: 6 },
    { when: [{ field: 'billing_frequency', op: 'eq', value: 'ANNUAL' }], times: 1, over: 12 }
  ]
});

// @i18n-keys label description
export const rentalModule: DataModule = {
  key: 'rental',
  entities: [
    {
      name: 'rental_receipts',
      model: 'RentalPayment',
      label: 'Encaissements locatifs',
      description:
        'Encaissements locatifs, dépôts de garantie compris, à leur date effective. Pour isoler les dépôts : dans rental_payments, les paiements désignés par rental_deposit_movements.payment_id avec le type COLLECT.',
      tenantPath: 'tenant_id',
      feature: 'RENTAL',
      permissions: ['RENTAL_PAYMENTS_VIEW'],
      currency: { field: 'currency' },
      where: [
        { field: 'status', op: 'eq', value: 'SUCCESS' },
        { field: 'succeeded_at', op: 'isNotNull' }
      ],
      columns: [
        { name: 'received_on', field: 'succeeded_at', type: 'date', label: 'Date d’encaissement' },
        { name: 'amount', field: 'amount', type: 'currency', label: 'Montant' },
        {
          name: 'method',
          field: 'method',
          type: 'enum',
          label: 'Mode de paiement',
          values: METHODS
        }
      ]
    },
    {
      name: 'rental_installments',
      totalFilters: ['status'],
      model: 'RentalInstallment',
      label: 'Échéances locatives',
      description:
        'Échéances de loyer non annulées : montant attendu, montant affecté et reste dû. Le statut En retard (OVERDUE) n’inclut PAS une échéance échue et payée en partie, qui reste PARTIAL. Pour « les impayés » ou « les retards », ne pas filtrer le statut : due_on < CURRENT_DATE AND outstanding_amount > 0.',
      tenantPath: 'tenant_id',
      feature: 'RENTAL',
      permissions: ['RENTAL_INSTALLMENTS_VIEW'],
      currency: { field: 'currency' },
      where: [{ field: 'status', op: 'ne', value: 'CANCELED' }],
      columns: [
        id,
        leaseId(),
        ...leaseNames('lease'),
        ...period(''),
        { name: 'due_on', field: 'due_date', type: 'date', label: 'Date d’échéance' },
        installmentStatus('status', 'Statut'),
        { name: 'gross_amount', compute: grossAmount, type: 'currency', label: 'Montant attendu' },
        { name: 'allocated_amount', field: 'amount_paid', type: 'currency', label: 'Montant affecté' },
        {
          name: 'outstanding_amount',
          compute: {
            op: 'greatest',
            args: [{ literal: 0 }, { op: 'subtract', args: [grossAmount, { field: 'amount_paid' }] }]
          },
          type: 'currency',
          label: 'Reste dû'
        }
      ],
      relations: [many('lease', 'rental_leases', 'lease_id')],
      recordPath: '/rental/installments/{id}'
    },
    {
      name: 'rental_leases',
      totalFilters: ['status'],
      model: 'RentalLease',
      label: 'Baux',
      description:
        'Baux de l’agence, brouillons, terminés et annulés compris. La référence du bien est vide quand le bien n’est plus confié à l’agence (mandat révoqué). Un taux ou un montant de pénalité vide ou à 0 signifie « non renseigné » : la règle de pénalité de l’agence s’applique.',
      tenantPath: 'tenant_id',
      feature: 'RENTAL',
      permissions: ['RENTAL_LEASES_VIEW'],
      currency: { field: 'currency' },
      columns: [
        id,
        text('lease_number', 'lease_number', 'Numéro de bail'),
        text('property_id', 'property_id', 'Identifiant du bien'),
        text('property_reference', 'property.internalReference', 'Référence du bien'),
        text('renter_client_id', 'primary_renter_client_id', 'Identifiant du locataire'),
        clientName('renter_name', 'primaryRenter', 'Locataire'),
        text('owner_client_id', 'owner_client_id', 'Identifiant du propriétaire'),
        clientName('owner_name', 'ownerClient', 'Propriétaire'),
        choice('status', 'status', 'Statut', [
          { code: 'DRAFT', label: 'Brouillon' },
          { code: 'ACTIVE', label: 'Actif' },
          { code: 'SUSPENDED', label: 'Suspendu' },
          { code: 'ENDED', label: 'Terminé' },
          { code: 'CANCELED', label: 'Annulé' }
        ]),
        day('start_date', 'start_date', 'Date de début'),
        day('end_date', 'end_date', 'Date de fin'),
        day('move_in_date', 'move_in_date', 'Date d’entrée'),
        day('move_out_date', 'move_out_date', 'Date de sortie'),
        choice('billing_frequency', 'billing_frequency', 'Périodicité de facturation', [
          { code: 'MONTHLY', label: 'Mensuel' },
          { code: 'QUARTERLY', label: 'Trimestriel' },
          { code: 'SEMIANNUAL', label: 'Semestriel' },
          { code: 'ANNUAL', label: 'Annuel' }
        ]),
        noTotal(count('due_day_of_month', 'due_day_of_month', 'Jour d’échéance dans le mois', 'Numéro de jour.')),
        within(money('rent_amount', 'rent_amount', 'Loyer'), ['billing_frequency'], 'monthly_rent_amount'),
        {
          name: 'monthly_rent_amount',
          type: 'currency',
          label: 'Loyer mensuel équivalent',
          compute: monthlyEquivalent('rent_amount')
        },
        within(
          money('service_charge_amount', 'service_charge_amount', 'Charges'),
          ['billing_frequency'],
          'monthly_service_charge_amount'
        ),
        {
          name: 'monthly_service_charge_amount',
          type: 'currency',
          label: 'Charges mensuelles équivalentes',
          compute: monthlyEquivalent('service_charge_amount')
        },
        money('security_deposit_amount', 'security_deposit_amount', 'Dépôt de garantie prévu'),
        averageOnly(count('penalty_grace_days', 'penalty_grace_days', 'Délai de grâce (jours)', 'Nombre de jours.')),
        choice('penalty_mode', 'penalty_mode', 'Mode de pénalité', PENALTY_MODES),
        averageOnly(count('penalty_rate', 'penalty_rate', 'Taux de pénalité (%)', 'Pourcentage.')),
        averageOnly(money('penalty_fixed_amount', 'penalty_fixed_amount', 'Pénalité fixe')),
        averageOnly(money('penalty_cap_amount', 'penalty_cap_amount', 'Plafond des pénalités')),
        moment('signed_at', 'signed_at', 'Date de signature électronique'),
        moment('created_at', 'created_at', 'Date de création')
      ],
      relations: [
        many('property', 'properties', 'property_id'),
        many('renter', 'clients', 'renter_client_id'),
        many('owner', 'clients', 'owner_client_id'),
        children('installments', 'rental_installments', 'lease_id'),
        children('payments', 'rental_payments', 'lease_id'),
        children('co_renters', 'rental_co_renters', 'lease_id'),
        children('events', 'rental_lease_events', 'lease_id'),
        children('inspections', 'rental_inspections', 'lease_id'),
        children('documents', 'rental_documents', 'lease_id')
      ],
      recordPath: '/rental/leases/{id}'
    },
    {
      name: 'rental_co_renters',
      model: 'RentalLeaseCoRenter',
      label: 'Colocataires',
      description: 'Colocataires rattachés à un bail, en plus du locataire principal.',
      tenantPath: 'tenant_id',
      feature: 'RENTAL',
      permissions: ['RENTAL_LEASES_VIEW'],
      columns: [
        id,
        leaseId(),
        text('lease_number', 'lease.lease_number', 'Numéro de bail'),
        text('property_reference', 'lease.property.internalReference', 'Référence du bien'),
        text('renter_client_id', 'renter_client_id', 'Identifiant du colocataire'),
        clientName('renter_name', 'renterClient', 'Colocataire'),
        moment('created_at', 'created_at', 'Date de création')
      ],
      relations: [many('lease', 'rental_leases', 'lease_id'), many('renter', 'clients', 'renter_client_id')]
    },
    {
      name: 'rental_installment_items',
      totalFilters: ['installment_status'],
      model: 'RentalInstallmentItem',
      label: 'Lignes d’échéance',
      description: 'Détail des échéances par nature de somme ; le statut de l’échéance dit si elle est annulée.',
      tenantPath: 'tenant_id',
      feature: 'RENTAL',
      permissions: ['RENTAL_INSTALLMENTS_VIEW'],
      currency: { field: 'currency' },
      columns: [
        id,
        text('installment_id', 'installment_id', 'Identifiant de l’échéance'),
        text('lease_number', 'installment.lease.lease_number', 'Numéro de bail'),
        ...period('installment.'),
        installmentStatus('installment_status', 'Statut de l’échéance', 'installment.'),
        choice('charge_type', 'charge_type', 'Nature', [
          { code: 'RENT', label: 'Loyer' },
          { code: 'SERVICE_CHARGE', label: 'Charges de service' },
          { code: 'UTILITY', label: 'Consommations' },
          { code: 'MAINTENANCE', label: 'Entretien' },
          { code: 'DOSSIER_FEE', label: 'Frais de dossier' },
          { code: 'OTHER', label: 'Autres frais' }
        ]),
        text('label', 'label', 'Libellé'),
        money('amount', 'amount', 'Montant')
      ],
      relations: [many('installment', 'rental_installments', 'installment_id')]
    },
    {
      name: 'rental_payments',
      totalFilters: ['status'],
      model: 'RentalPayment',
      label: 'Paiements de loyer',
      description: 'Tous les paiements enregistrés, quel que soit leur statut ; seuls les réussis sont encaissés.',
      tenantPath: 'tenant_id',
      feature: 'RENTAL',
      permissions: ['RENTAL_PAYMENTS_VIEW'],
      currency: { field: 'currency' },
      columns: [
        id,
        leaseId(),
        text('lease_number', 'lease.lease_number', 'Numéro de bail'),
        text('property_reference', 'lease.property.internalReference', 'Référence du bien'),
        text('renter_client_id', 'renter_client_id', 'Identifiant du locataire'),
        clientName('renter_name', 'renterClient', 'Locataire'),
        choice('method', 'method', 'Mode de paiement', METHODS),
        choice('mobile_operator', 'mm_operator', 'Opérateur mobile money', OPERATORS),
        choice('status', 'status', 'Statut', PAYMENT_STATUSES),
        money('amount', 'amount', 'Montant'),
        moment('initiated_at', 'initiated_at', 'Date d’enregistrement'),
        moment('succeeded_at', 'succeeded_at', 'Date de réussite'),
        moment('failed_at', 'failed_at', 'Date d’échec'),
        moment('canceled_at', 'canceled_at', 'Date d’annulation')
      ],
      relations: [
        many('lease', 'rental_leases', 'lease_id'),
        many('renter', 'clients', 'renter_client_id'),
        children('allocations', 'rental_allocations', 'payment_id'),
        children('refunds', 'rental_refunds', 'payment_id')
      ],
      recordPath: '/rental/payments/{id}'
    },
    {
      name: 'rental_allocations',
      totalFilters: ['payment_status'],
      model: 'RentalPaymentAllocation',
      label: 'Affectations des paiements',
      description: 'Part de chaque paiement affectée à une échéance, avec le statut du paiement.',
      tenantPath: 'tenant_id',
      feature: 'RENTAL',
      permissions: ['RENTAL_PAYMENTS_VIEW'],
      currency: { field: 'currency' },
      columns: [
        id,
        text('payment_id', 'payment_id', 'Identifiant du paiement'),
        choice('payment_status', 'payment.status', 'Statut du paiement', PAYMENT_STATUSES),
        text('installment_id', 'installment_id', 'Identifiant de l’échéance'),
        text('lease_number', 'installment.lease.lease_number', 'Numéro de bail'),
        ...period('installment.'),
        installmentStatus('installment_status', 'Statut de l’échéance', 'installment.'),
        money('amount', 'amount', 'Montant affecté'),
        moment('created_at', 'created_at', 'Date d’affectation')
      ],
      relations: [
        many('payment', 'rental_payments', 'payment_id'),
        many('installment', 'rental_installments', 'installment_id')
      ]
    },
    {
      name: 'rental_online_payments',
      totalFilters: ['status'],
      model: 'OnlinePaymentCheckout',
      label: 'Paiements de loyer en ligne',
      description: 'Tentatives de paiement en ligne, leur état et la suite donnée aux mises en vérification.',
      tenantPath: 'tenantId',
      feature: 'RENTAL',
      permissions: ['RENTAL_PAYMENTS_VIEW'],
      currency: { field: 'currency' },
      columns: [
        id,
        text('payment_id', 'paymentId', 'Identifiant du paiement'),
        leaseId('payment.lease_id'),
        ...leaseNames('payment.lease'),
        choice('mode', 'mode', 'Mode de la passerelle', [
          { code: 'SIMULATOR', label: 'Simulateur' },
          { code: 'LIVE', label: 'Réel' }
        ]),
        choice('status', 'status', 'Statut', [
          { code: 'PENDING', label: 'En attente' },
          { code: 'SUCCESS', label: 'Réussi' },
          { code: 'FAILED', label: 'Échoué' },
          { code: 'CANCELED', label: 'Annulé' },
          { code: 'EXPIRED', label: 'Expiré' },
          { code: 'REVIEW', label: 'En vérification' }
        ]),
        money('amount', 'amount', 'Montant demandé'),
        money('received_amount', 'receivedAmount', 'Montant reçu'),
        money('provider_fees', 'providerFees', 'Frais du prestataire'),
        choice('review_kind', 'reviewKind', 'Motif de vérification', [
          { code: 'AMOUNT_MISMATCH', label: 'Montant ne correspondant pas' },
          { code: 'CONTRARY_STATE', label: 'État contraire rapporté par la passerelle' },
          { code: 'DUPLICATE_TRANSACTION', label: 'Transaction fournisseur déjà enregistrée' },
          { code: 'INSTALLMENT_UNAVAILABLE', label: 'Une échéance visée n’est plus disponible' }
        ]),
        choice('resolution', 'resolution', 'Décision', [
          { code: 'ACCEPT', label: 'Accepté' },
          { code: 'REJECT', label: 'Refusé' }
        ]),
        moment('resolved_at', 'resolvedAt', 'Date de la décision'),
        moment('created_at', 'createdAt', 'Date de création'),
        moment('completed_at', 'completedAt', 'Date de clôture')
      ],
      relations: [many('payment', 'rental_payments', 'payment_id'), many('lease', 'rental_leases', 'lease_id')]
    },
    {
      name: 'rental_refunds',
      totalFilters: ['status'],
      model: 'RentalRefund',
      label: 'Remboursements de loyer',
      description: 'Remboursements rattachés à un paiement, quel que soit leur statut.',
      tenantPath: 'tenant_id',
      feature: 'RENTAL',
      permissions: ['RENTAL_PAYMENTS_VIEW'],
      currency: { field: 'currency' },
      columns: [
        id,
        text('payment_id', 'payment_id', 'Identifiant du paiement'),
        text('lease_number', 'payment.lease.lease_number', 'Numéro de bail'),
        clientName('renter_name', 'payment.renterClient', 'Locataire'),
        choice('status', 'status', 'Statut', PAYMENT_STATUSES),
        money('amount', 'amount', 'Montant remboursé'),
        moment('created_at', 'created_at', 'Date de création')
      ],
      relations: [many('payment', 'rental_payments', 'payment_id')]
    },
    {
      name: 'rental_penalties',
      totalFilters: ['installment_status'],
      model: 'RentalPenalty',
      label: 'Pénalités de retard',
      description: 'Pénalités calculées ou ajustées sur les échéances.',
      tenantPath: 'tenant_id',
      feature: 'RENTAL',
      permissions: ['RENTAL_PENALTIES_VIEW'],
      currency: { field: 'currency' },
      columns: [
        id,
        text('installment_id', 'installment_id', 'Identifiant de l’échéance'),
        leaseId('installment.lease_id'),
        ...leaseNames('installment.lease'),
        ...period('installment.'),
        installmentStatus('installment_status', 'Statut de l’échéance', 'installment.'),
        moment('calculated_at', 'calculated_at', 'Date de calcul'),
        averageOnly(count('days_late', 'days_late', 'Jours de retard')),
        choice('mode', 'mode', 'Mode de pénalité', PENALTY_MODES),
        averageOnly(count('rate', 'rate', 'Taux (%)', 'Pourcentage.')),
        averageOnly(money('fixed_amount', 'fixed_amount', 'Montant fixe appliqué')),
        money('amount', 'amount', 'Montant retenu'),
        money('calculated_amount', 'calculatedAmount', 'Montant calculé'),
        flag('is_manual_override', 'is_manual_override', 'Ajustée à la main')
      ],
      relations: [
        many('installment', 'rental_installments', 'installment_id'),
        many('lease', 'rental_leases', 'lease_id')
      ]
    },
    {
      name: 'rental_penalty_rules',
      model: 'RentalPenaltyRule',
      label: 'Règles de pénalité',
      description: 'Règles de pénalité de l’agence ; un bail peut porter ses propres conditions.',
      tenantPath: 'tenant_id',
      feature: 'RENTAL',
      permissions: ['RENTAL_PENALTIES_VIEW'],
      currency: { fixed: 'XOF', reason: 'Règle d’agence sans devise : montants saisis en francs CFA.' },
      columns: [
        id,
        flag('is_active', 'is_active', 'Active'),
        averageOnly(count('grace_days', 'grace_days', 'Délai de grâce (jours)')),
        choice('mode', 'mode', 'Mode de pénalité', PENALTY_MODES),
        averageOnly(count('rate', 'rate', 'Taux (%)', 'Pourcentage.')),
        averageOnly(money('fixed_amount', 'fixed_amount', 'Montant fixe')),
        averageOnly(money('cap_amount', 'cap_amount', 'Plafond')),
        averageOnly(money('min_balance_to_apply', 'min_balance_to_apply', 'Solde minimal pour appliquer')),
        moment('created_at', 'created_at', 'Date de création')
      ]
    },
    {
      name: 'rental_deposits',
      model: 'RentalSecurityDeposit',
      label: 'Dépôts de garantie',
      description:
        'Un dépôt par bail : montants prévu, encaissé, remboursé, retenu et solde actuel (encaissé moins remboursé et retenu), qui est le montant détenu. La part bloquée est la part gelée, pas le montant détenu.',
      tenantPath: 'tenant_id',
      feature: 'RENTAL',
      permissions: ['RENTAL_DEPOSITS_VIEW'],
      currency: { field: 'currency' },
      columns: [
        id,
        leaseId(),
        ...leaseNames('lease'),
        money('target_amount', 'target_amount', 'Montant prévu'),
        money('collected_amount', 'collected_amount', 'Montant encaissé'),
        money('held_amount', 'held_amount', 'Part bloquée (gelée)'),
        money('refunded_amount', 'refunded_amount', 'Montant remboursé'),
        money('forfeited_amount', 'forfeited_amount', 'Montant retenu'),
        {
          name: 'current_balance',
          type: 'currency',
          label: 'Solde actuel',
          // Même définition que `depositCurrentBalance` (services/rental-deposit-balance.ts).
          compute: {
            op: 'subtract',
            args: [
              { op: 'subtract', args: [{ field: 'collected_amount' }, { field: 'refunded_amount' }] },
              { field: 'forfeited_amount' }
            ]
          }
        },
        moment('created_at', 'created_at', 'Date de création')
      ],
      relations: [
        many('lease', 'rental_leases', 'lease_id'),
        children('movements', 'rental_deposit_movements', 'deposit_id')
      ]
    },
    {
      name: 'rental_deposit_movements',
      model: 'RentalDepositMovement',
      label: 'Mouvements de dépôt de garantie',
      description:
        'Encaissements, blocages, remboursements et retenues des dépôts de garantie. amount ne s’additionne que par type de mouvement ; SUM(signed_amount) donne le montant encore détenu (encaissé moins remboursé et retenu).',
      tenantPath: 'tenant_id',
      feature: 'RENTAL',
      permissions: ['RENTAL_DEPOSITS_VIEW'],
      currency: { field: 'currency' },
      columns: [
        id,
        text('deposit_id', 'deposit_id', 'Identifiant du dépôt'),
        leaseId('deposit.lease_id'),
        ...leaseNames('deposit.lease'),
        choice('movement_type', 'type', 'Type de mouvement', [
          { code: 'COLLECT', label: 'Collecte' },
          { code: 'HOLD', label: 'Blocage' },
          { code: 'RELEASE', label: 'Libération' },
          { code: 'REFUND', label: 'Remboursement' },
          { code: 'FORFEIT', label: 'Retenue définitive' },
          { code: 'ADJUSTMENT', label: 'Ajustement' }
        ]),
        within(money('amount', 'amount', 'Montant'), ['movement_type'], 'signed_amount'),
        {
          name: 'signed_amount',
          type: 'currency',
          label: 'Effet sur le dépôt détenu',
          compute: {
            op: 'weighted',
            field: 'amount',
            rules: [
              { when: [{ field: 'type', op: 'in', values: ['COLLECT', 'ADJUSTMENT'] }], times: 1 },
              { when: [{ field: 'type', op: 'in', values: ['REFUND', 'FORFEIT'] }], times: -1 },
              { when: [{ field: 'type', op: 'in', values: ['HOLD', 'RELEASE'] }], times: 0 }
            ]
          }
        },
        text('payment_id', 'payment_id', 'Identifiant du paiement'),
        text('installment_id', 'installment_id', 'Identifiant de l’échéance'),
        moment('created_at', 'created_at', 'Date du mouvement')
      ],
      relations: [
        many('deposit', 'rental_deposits', 'deposit_id'),
        many('lease', 'rental_leases', 'lease_id'),
        many('payment', 'rental_payments', 'payment_id'),
        many('installment', 'rental_installments', 'installment_id')
      ]
    },
    {
      name: 'rental_documents',
      model: 'RentalDocument',
      label: 'Documents locatifs',
      description: 'Contrats, avenants, quittances et reçus : leurs références, jamais les fichiers.',
      tenantPath: 'tenant_id',
      feature: 'RENTAL',
      permissions: ['RENTAL_DOCUMENTS_VIEW'],
      columns: [
        id,
        choice('document_type', 'type', 'Type de document', [
          { code: 'LEASE_CONTRACT', label: 'Contrat de bail' },
          { code: 'LEASE_ADDENDUM', label: 'Avenant' },
          { code: 'RENT_RECEIPT', label: 'Quittance de loyer' },
          { code: 'RENT_QUITTANCE', label: 'Quittance' },
          { code: 'DEPOSIT_RECEIPT', label: 'Reçu de dépôt' },
          { code: 'STATEMENT', label: 'Relevé' },
          { code: 'OTHER', label: 'Autre' }
        ]),
        choice('status', 'status', 'Statut', [
          { code: 'DRAFT', label: 'Brouillon' },
          { code: 'FINAL', label: 'Final' },
          { code: 'VOID', label: 'Annulé' },
          { code: 'SUPERSEDED', label: 'Remplacé' }
        ]),
        text('document_number', 'document_number', 'Numéro du document'),
        text('title', 'title', 'Titre'),
        leaseId(),
        text('lease_number', 'lease.lease_number', 'Numéro de bail'),
        text('installment_id', 'installment_id', 'Identifiant de l’échéance'),
        text('payment_id', 'payment_id', 'Identifiant du paiement'),
        moment('issued_at', 'issued_at', 'Date d’émission'),
        noTotal(count('revision', 'revision', 'Révision')),
        moment('created_at', 'created_at', 'Date de création')
      ],
      relations: [
        many('lease', 'rental_leases', 'lease_id'),
        many('installment', 'rental_installments', 'installment_id'),
        many('payment', 'rental_payments', 'payment_id')
      ]
    },
    {
      name: 'rental_reminders',
      model: 'RentalPaymentReminder',
      label: 'Relances de loyer',
      description:
        'Relances envoyées pour les échéances impayées, avec leur canal et leur résultat. Le niveau est le rang de la relance : le plus élevé d’une échéance dit où elle en est.',
      tenantPath: 'tenant_id',
      feature: 'RENTAL',
      permissions: ['RENTAL_PAYMENTS_VIEW'],
      columns: [
        id,
        text('installment_id', 'installment_id', 'Identifiant de l’échéance'),
        leaseId(),
        ...leaseNames('lease'),
        ...period('installment.'),
        averageOnly(count('level', 'level', 'Niveau de relance')),
        choice('channel', 'channel', 'Canal', [
          { code: 'EMAIL', label: 'E-mail' },
          { code: 'SMS', label: 'SMS' },
          { code: 'WHATSAPP', label: 'WhatsApp' },
          { code: 'PUSH', label: 'Notification' }
        ]),
        choice('status', 'status', 'Statut', [
          { code: 'SENT', label: 'Envoyée' },
          { code: 'DELIVERED', label: 'Distribuée' },
          { code: 'FAILED', label: 'Échouée' }
        ]),
        member('sent_by_name', 'sent_by', 'Envoyée par'),
        moment('sent_at', 'sent_at', 'Date d’envoi')
      ],
      relations: [
        many('installment', 'rental_installments', 'installment_id'),
        many('lease', 'rental_leases', 'lease_id')
      ]
    },
    {
      name: 'rental_payment_declarations',
      totalFilters: ['status'],
      model: 'RentalPaymentDeclaration',
      label: 'Déclarations de paiement',
      description: 'Paiements déclarés par les locataires, en attente, acceptés, refusés ou annulés.',
      tenantPath: 'tenant_id',
      feature: 'RENTAL',
      permissions: ['RENTAL_PAYMENTS_VIEW'],
      currency: { field: 'lease.currency' },
      columns: [
        id,
        leaseId(),
        ...leaseNames('lease'),
        text('installment_id', 'installment_id', 'Identifiant de l’échéance'),
        text('declarer_client_id', 'declared_by', 'Identifiant du déclarant'),
        clientName('declarer_name', 'declarer', 'Déclarant'),
        money('amount', 'amount', 'Montant déclaré'),
        money('accepted_amount', 'accepted_amount', 'Montant accepté'),
        day('payment_date', 'payment_date', 'Date du paiement déclaré'),
        choice('method', 'payment_method', 'Mode de paiement', METHODS),
        choice('mobile_operator', 'mobile_operator', 'Opérateur mobile money', OPERATORS),
        choice('status', 'status', 'Statut', [
          { code: 'PENDING', label: 'En attente' },
          { code: 'APPROVED', label: 'Acceptée' },
          { code: 'REJECTED', label: 'Refusée' },
          { code: 'CANCELED', label: 'Annulée' }
        ]),
        choice('reject_reason', 'reject_reason', 'Motif de refus', [
          { code: 'NOT_FOUND', label: 'Paiement introuvable' },
          { code: 'AMOUNT_MISMATCH', label: 'Montant ne correspondant pas' },
          { code: 'REFERENCE_USED', label: 'Référence déjà utilisée' },
          { code: 'WRONG_NUMBER', label: 'Numéro de réception erroné' },
          { code: 'OTHER', label: 'Autre' }
        ]),
        member('reviewed_by_name', 'reviewed_by', 'Traitée par'),
        moment('reviewed_at', 'reviewed_at', 'Date de traitement'),
        moment('created_at', 'created_at', 'Date de déclaration')
      ],
      relations: [
        many('lease', 'rental_leases', 'lease_id'),
        many('installment', 'rental_installments', 'installment_id'),
        many('declarer', 'clients', 'declarer_client_id')
      ]
    },
    {
      name: 'rental_lease_events',
      model: 'LeaseEvent',
      label: 'Événements de bail',
      description:
        'Révisions de loyer, renouvellements, avenants et résiliations. Loyers et charges sont les valeurs en vigueur avant et après l’événement : ne jamais les additionner (le loyer actuel est dans rental_leases).',
      tenantPath: 'tenantId',
      feature: 'RENTAL',
      permissions: ['RENTAL_LEASES_VIEW'],
      currency: { field: 'lease.currency' },
      columns: [
        id,
        leaseId('leaseId'),
        ...leaseNames('lease'),
        choice('event_type', 'type', 'Type d’événement', [
          { code: 'REVISION', label: 'Révision de loyer' },
          { code: 'RENEWAL', label: 'Renouvellement' },
          { code: 'AMENDMENT', label: 'Avenant' },
          { code: 'TERMINATION', label: 'Résiliation' }
        ]),
        day('effective_date', 'effectiveDate', 'Date d’effet'),
        averageOnly(money('previous_rent', 'previousRent', 'Ancien loyer')),
        averageOnly(money('new_rent', 'newRent', 'Nouveau loyer')),
        averageOnly(money('previous_charges', 'previousCharges', 'Anciennes charges')),
        averageOnly(money('new_charges', 'newCharges', 'Nouvelles charges')),
        averageOnly(count('revision_rate', 'revisionRate', 'Taux de révision (%)', 'Pourcentage.')),
        day('previous_end_date', 'previousEndDate', 'Ancienne date de fin'),
        day('new_end_date', 'newEndDate', 'Nouvelle date de fin'),
        day('notice_date', 'noticeDate', 'Date du préavis'),
        choice('initiated_by', 'initiatedBy', 'À l’initiative de', [
          { code: 'TENANT', label: 'Locataire' },
          { code: 'LANDLORD', label: 'Bailleur' },
          { code: 'MUTUAL', label: 'Accord amiable' }
        ]),
        day('move_out_date', 'moveOutDate', 'Date de sortie'),
        text('summary', 'summary', 'Motif ou observations'),
        member('created_by_name', 'createdByUserId', 'Enregistré par'),
        moment('created_at', 'createdAt', 'Date de création')
      ],
      relations: [many('lease', 'rental_leases', 'lease_id')]
    },
    {
      name: 'rental_inspections',
      model: 'LeaseInspection',
      label: 'États des lieux',
      description: 'États des lieux d’entrée et de sortie, sans photos ni détail des pièces.',
      tenantPath: 'tenantId',
      feature: 'RENTAL',
      permissions: ['RENTAL_LEASES_VIEW'],
      columns: [
        id,
        leaseId('leaseId'),
        ...leaseNames('lease'),
        choice('inspection_type', 'type', 'Type d’état des lieux', [
          { code: 'ENTRY', label: 'État des lieux d’entrée' },
          { code: 'EXIT', label: 'État des lieux de sortie' }
        ]),
        choice('status', 'status', 'Statut', [
          { code: 'DRAFT', label: 'Brouillon' },
          { code: 'FINALIZED', label: 'Finalisé' }
        ]),
        day('inspection_date', 'inspectionDate', 'Date de la visite'),
        count('keys_count', 'keysCount', 'Nombre de clés'),
        flag('tenant_present', 'tenantPresent', 'Locataire présent'),
        text('general_comment', 'generalComment', 'Commentaire général'),
        moment('finalized_at', 'finalizedAt', 'Date de finalisation'),
        member('finalized_by_name', 'finalizedByUserId', 'Finalisé par')
      ],
      relations: [many('lease', 'rental_leases', 'lease_id')]
    },
    {
      name: 'rental_management_terms',
      model: 'LeaseManagementTerms',
      label: 'Honoraires convenus par bail',
      description:
        'Conditions d’honoraires propres à un bail. Sans mode renseigné (ou avec un forfait vide ou nul), le bail reprend en bloc les conditions du mandant, puis celles de l’agence.',
      tenantPath: 'tenantId',
      feature: 'RENTAL',
      permissions: ['RENTAL_LEASES_VIEW'],
      thirdPartyManagement: true,
      currency: { field: 'lease.currency' },
      columns: [
        id,
        leaseId('leaseId'),
        ...leaseNames('lease'),
        choice('fee_mode', 'managementFeeMode', 'Mode d’honoraires', [
          { code: 'PERCENT', label: 'Pourcentage' },
          { code: 'FIXED', label: 'Montant fixe' }
        ]),
        averageOnly(count('fee_rate', 'managementFeeRate', 'Taux d’honoraires (%)', 'Pourcentage.')),
        averageOnly(money('fee_fixed_amount', 'managementFeeFixedAmount', 'Honoraires fixes')),
        choice('fee_base', 'managementFeeBase', 'Assiette des honoraires', [
          { code: 'RENT_ONLY', label: 'Le loyer seul' },
          { code: 'ALL_COLLECTED', label: 'Tout l’encaissé' }
        ]),
        member('agent_name', 'agentUserId', 'Agent chargé du bail'),
        moment('updated_at', 'updatedAt', 'Date de modification')
      ],
      relations: [many('lease', 'rental_leases', 'lease_id')]
    },
    {
      name: 'rental_withholdings',
      model: 'RentWithholding',
      label: 'Retenues sur loyers',
      description: 'Retenues fiscales sur les loyers encaissés, calculées à la mise à jour des comptes propriétaires.',
      tenantPath: 'tenantId',
      feature: 'RENTAL',
      permissions: ['FINANCE_ACCOUNTS_READ'],
      thirdPartyManagement: true,
      freshness: 'OWNER_ACCOUNTS',
      currency: {
        fixed: 'XOF',
        reason: 'Retenues arrondies et comptabilisées en francs CFA par les comptes propriétaires.'
      },
      columns: [
        id,
        text('owner_client_id', 'ownerClientId', 'Identifiant du propriétaire'),
        leaseId('leaseId'),
        text('property_id', 'propertyId', 'Identifiant du bien'),
        moment('collected_at', 'collectedAt', 'Date d’encaissement'),
        choice('tax_status', 'taxStatus', 'Statut fiscal du propriétaire', [
          { code: 'INDIVIDUAL', label: 'Personne physique' },
          { code: 'COMPANY', label: 'Société' },
          { code: 'EXEMPT', label: 'Exonéré' }
        ]),
        money('base_amount', 'baseAmount', 'Base de la retenue'),
        averageOnly(count('rate', 'rate', 'Taux (%)', 'Pourcentage.')),
        money('amount', 'amount', 'Montant retenu')
      ],
      relations: [
        many('owner', 'clients', 'owner_client_id'),
        many('lease', 'rental_leases', 'lease_id'),
        many('property', 'properties', 'property_id')
      ]
    },
    {
      name: 'billing_runs',
      model: 'RentBillingRun',
      label: 'Campagnes de facturation',
      description:
        'Historique des campagnes de facturation des loyers, une par mois. Les baux facturés ou exclus et les avances imputées ne se lisent que dans le compte rendu à l’écran ; les montants sont dans rental_installments.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['FINANCE_REPORTS_READ'],
      columns: [
        id,
        noTotal(count('period_year', 'periodYear', 'Année')),
        noTotal(count('period_month', 'periodMonth', 'Mois')),
        text('label', 'label', 'Libellé'),
        choice('status', 'status', 'Statut', [
          { code: 'RUNNING', label: 'En cours' },
          { code: 'DONE', label: 'Exécutée' },
          { code: 'FAILED', label: 'Échouée' }
        ]),
        moment('started_at', 'startedAt', 'Lancée le'),
        moment('finished_at', 'finishedAt', 'Exécutée le')
      ]
    }
  ],
  exclusions: {
    LeaseInspectionPhoto: 'Photos d’état des lieux : noms et chemins de fichiers ; l’état des lieux lui-même suffit.'
  },
  pending: []
};
