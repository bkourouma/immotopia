import { averageOnly, noTotal, within } from '../types';
import type { DataColumn, DataEntity, DataModule, DataRelation } from '../types';

type Values = readonly { code: string; label: string }[];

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
const choice = (name: string, field: string, label: string, values: Values): DataColumn => ({
  name,
  field,
  type: 'enum',
  label,
  values
});
const member = (name: string, memberName: string, label: string): DataColumn => ({
  name,
  memberName,
  type: 'string',
  label
});
/** Prénom et nom d'un contact atteint par `via` ; la raison sociale d'une société est à part. */
const person = (name: string, via: string, label: string): DataColumn => ({
  name,
  type: 'string',
  label,
  compute: { op: 'concat', args: [{ field: `${via}.firstName` }, { field: `${via}.lastName` }] }
});
const id = text('id', 'id', 'Identifiant');

/** Copropriété d'une ligne : `via` est le chemin vers elle, `field` la clé portée par le modèle. */
const syndicateRef = (field = 'syndicateId', via = 'syndicate'): DataColumn[] => [
  text('syndicate_id', field, 'Identifiant de la copropriété'),
  text('syndicate_name', `${via}.name`, 'Copropriété')
];
/** Lot d'une ligne et son propriétaire actuel (fiche du lot). */
const lotRef = (field = 'lotId', via = 'lot'): DataColumn[] => [
  text('lot_id', field, 'Identifiant du lot'),
  text('lot_number', `${via}.lotNumber`, 'Numéro de lot'),
  person('owner_name', `${via}.owner`, 'Propriétaire du lot'),
  text('owner_company', `${via}.owner.legalName`, 'Société propriétaire')
];

const inSyndicate = many('syndicate', 'syndicates', 'syndicate_id');
const onLot = many('lot', 'syndicate_lots', 'lot_id');

/**
 * Vue ouverte à qui consulte le syndic. Comme l'application, qui rend
 * introuvable une copropriété en liquidation, toute ligne rattachée à une
 * copropriété (colonne `syndicate_name`) écarte la liquidation.
 */
const view = (entity: Omit<DataEntity, 'feature' | 'permissions'>): DataEntity => {
  const syndicate = entity.columns.find(column => column.name === 'syndicate_name')?.field;
  const status = entity.model === 'Syndicate' ? 'status' : syndicate?.replace(/name$/, 'status');
  return {
    ...entity,
    ...(status && {
      where: [...(entity.where ?? []), { field: status, op: 'ne' as const, value: 'IN_LIQUIDATION' }]
    }),
    feature: 'SYNDIC',
    permissions: ['SYNDIC_VIEW']
  };
};

/**
 * Réglé d'un appel : somme de ses affectations (charge-allocation.ts:861-870). Le total reprend le filtre
 * « hors liquidation » de la vue détail.
 */
const settled = {
  op: 'sumOf',
  relation: 'allocations',
  field: 'amount',
  where: [{ field: 'chargeCall.syndicate.status', op: 'ne', value: 'IN_LIQUIDATION' }]
} as const;

const XOF = (reason: string) => ({ fixed: 'XOF', reason }) as const;

const BUDGET_STATUSES = [
  { code: 'DRAFT', label: 'Brouillon' },
  { code: 'APPROVED', label: 'Approuvé' },
  { code: 'REVISED', label: 'Révisé' },
  { code: 'CLOSED', label: 'Clôturé' }
];
const OPERATORS = [
  { code: 'ORANGE', label: 'Orange' },
  { code: 'MTN', label: 'MTN' },
  { code: 'MOOV', label: 'Moov' },
  { code: 'WAVE', label: 'Wave' },
  { code: 'OTHER', label: 'Autre' }
];
const CALL_STATUSES = [
  { code: 'PENDING', label: 'En attente' },
  { code: 'PARTIAL', label: 'Partiellement payé' },
  { code: 'PAID', label: 'Payé' },
  { code: 'OVERDUE', label: 'En retard' }
];
const ALLOCATION_METHODS = [
  { code: 'SHARES', label: 'Aux tantièmes' },
  { code: 'BY_LOT_TYPE', label: 'Par type de lot' },
  { code: 'EQUAL', label: 'À parts égales' }
];
const PAYMENT_METHODS = [
  { code: 'MOBILE_MONEY', label: 'Mobile money' },
  { code: 'BANK_TRANSFER', label: 'Virement' },
  { code: 'CASH', label: 'Espèces' },
  { code: 'CHECK', label: 'Chèque' },
  { code: 'CARD', label: 'Carte bancaire' },
  { code: 'OTHER', label: 'Autre' }
];
const PAYMENT_ORIGINS = [
  { code: 'MANUAL', label: 'Saisie manuelle' },
  { code: 'ONLINE', label: 'Paiement en ligne' },
  { code: 'DECLARED', label: 'Paiement déclaré' },
  { code: 'DIRECT_DEBIT', label: 'Prélèvement' }
];
const DECLARATION_STATUSES = [
  { code: 'PENDING', label: 'En attente' },
  { code: 'APPROVED', label: 'Acceptée' },
  { code: 'REJECTED', label: 'Refusée' },
  { code: 'CANCELED', label: 'Annulée' }
];
const INVOICE_STATUSES = [
  { code: 'RECORDED', label: 'Enregistrée' },
  { code: 'PARTIALLY_PAID', label: 'Partiellement payée' },
  { code: 'PAID', label: 'Payée' },
  { code: 'CANCELLED', label: 'Annulée' }
];
const MEETING_TYPES = [
  { code: 'ORDINARY', label: 'Ordinaire' },
  { code: 'EXTRAORDINARY', label: 'Extraordinaire' }
];
const MEETING_STATUSES = [
  { code: 'PLANNED', label: 'Planifiée' },
  { code: 'IN_PROGRESS', label: 'En cours' },
  { code: 'COMPLETED', label: 'Terminée' },
  { code: 'CANCELLED', label: 'Annulée' }
];

const meetingRef = (via = 'meeting'): DataColumn[] => [
  text('meeting_id', 'meetingId', 'Identifiant de l’assemblée'),
  ...syndicateRef(`${via}.syndicateId`, `${via}.syndicate`),
  moment('meeting_date', `${via}.scheduledAt`, 'Date de l’assemblée')
];
const inMeeting = many('meeting', 'syndic_meetings', 'meeting_id');

const invoiceColumns: DataColumn[] = [
  id,
  ...syndicateRef(),
  text('provider_id', 'providerId', 'Identifiant du prestataire'),
  text('provider_name', 'provider.name', 'Prestataire'),
  text('contract_id', 'contractId', 'Identifiant du contrat'),
  text('incident_id', 'incidentId', 'Identifiant de l’incident'),
  text('budget_line_id', 'budgetLineItemId', 'Identifiant du poste budgétaire'),
  text('fund_id', 'fundId', 'Identifiant du fonds'),
  text('number', 'number', 'Numéro de facture'),
  text('label', 'label', 'Libellé'),
  day('invoice_date', 'invoiceDate', 'Date de facture'),
  day('due_date', 'dueDate', 'Date d’échéance'),
  choice('status', 'status', 'Statut', INVOICE_STATUSES),
  money('amount_ht', 'amountHT', 'Montant HT'),
  money('vat_amount', 'vatAmount', 'TVA'),
  money('amount_ttc', 'amountTTC', 'Montant TTC'),
  money('amount_paid', 'amountPaid', 'Montant payé')
];
const invoiceRelations = [
  inSyndicate,
  many('provider', 'syndic_providers', 'provider_id'),
  many('contract', 'syndic_contracts', 'contract_id'),
  many('incident', 'syndic_incidents', 'incident_id'),
  many('budget_line', 'syndic_budget_lines', 'budget_line_id'),
  many('fund', 'syndic_funds', 'fund_id')
];

const invoicedTotal = {
  op: 'sumOf',
  relation: 'invoices',
  field: 'amountTTC',
  where: [
    { field: 'status', op: 'ne', value: 'CANCELLED' },
    { field: 'syndicate.status', op: 'ne', value: 'IN_LIQUIDATION' }
  ],
  currencyReason: 'Comme les soldes prestataires de l’écran, dans la devise des factures (francs CFA).'
} as const;
const paidTotal = {
  op: 'sumOf',
  relation: 'invoices',
  field: 'amountPaid',
  where: [
    { field: 'status', op: 'ne', value: 'CANCELLED' },
    { field: 'syndicate.status', op: 'ne', value: 'IN_LIQUIDATION' }
  ],
  currencyReason: 'Comme les soldes prestataires de l’écran, dans la devise des factures (francs CFA).'
} as const;

const entities: DataEntity[] = [
  view({
    name: 'syndicates',
    model: 'Syndicate',
    label: 'Copropriétés',
    description: 'Copropriétés gérées par l’agence, hors liquidation, avec leur mandant et leur syndic désigné.',
    tenantPath: 'tenantId',
    columns: [
      id,
      text('name', 'name', 'Nom'),
      text('registration_no', 'registrationNo', 'Numéro d’immatriculation'),
      text('address', 'address', 'Adresse'),
      text('cadastral_reference', 'cadastralReference', 'Référence cadastrale'),
      choice('status', 'status', 'Statut', [
        { code: 'ACTIVE', label: 'Active' },
        // Écartée par le filtre de la vue ; l'énumération doit rester complète.
        { code: 'IN_LIQUIDATION', label: 'En liquidation' },
        { code: 'IN_DISPUTE', label: 'En litige' }
      ]),
      noTotal(count('fiscal_year', 'fiscalYear', 'Exercice')),
      count('total_lots', 'totalLots', 'Nombre de lots déclaré', 'Nombre de lots.'),
      count('total_buildings', 'totalBuildings', 'Nombre de bâtiments', 'Nombre de bâtiments.'),
      averageOnly(
        count(
          'total_general_shares',
          'totalGeneralShares',
          'Total des tantièmes généraux',
          'Tantièmes, pas un montant.'
        )
      ),
      text('property_id', 'propertyId', 'Identifiant du bien'),
      text('property_reference', 'property.internalReference', 'Référence du bien'),
      text('mandating_agency_id', 'mandatingAgencyId', 'Identifiant du mandant'),
      text('mandating_agency_name', 'mandatingAgency.name', 'Mandant'),
      text('manager_contact_id', 'syndicManagerId', 'Identifiant du syndic désigné'),
      person('manager_name', 'syndicManager', 'Syndic désigné'),
      moment('created_at', 'createdAt', 'Date de création')
    ],
    relations: [
      many('property', 'properties', 'property_id'),
      many('mandating_agency', 'syndic_mandating_agencies', 'mandating_agency_id'),
      many('manager', 'contacts', 'manager_contact_id'),
      children('lots', 'syndicate_lots', 'syndicate_id'),
      children('charge_calls', 'syndic_charge_calls', 'syndicate_id'),
      children('meetings', 'syndic_meetings', 'syndicate_id'),
      children('budgets', 'syndic_budgets', 'syndicate_id'),
      children('funds', 'syndic_funds', 'syndicate_id'),
      children('incidents', 'syndic_incidents', 'syndicate_id')
    ],
    recordPath: '/syndics/{id}'
  }),
  view({
    name: 'syndic_mandating_agencies',
    model: 'SyndicMandatingAgency',
    label: 'Agences mandantes',
    description: 'Mandants pour le compte desquels l’agence gère des copropriétés.',
    tenantPath: 'tenantId',
    columns: [
      id,
      text('name', 'name', 'Nom'),
      text('legal_name', 'legalName', 'Raison sociale'),
      text('address', 'address', 'Adresse'),
      text('phone', 'phone', 'Téléphone'),
      text('email', 'email', 'E-mail'),
      text('rccm', 'rccm', 'RCCM'),
      text('tax_number', 'taxId', 'Numéro de contribuable'),
      moment('created_at', 'createdAt', 'Date de création')
    ],
    relations: [children('syndicates', 'syndicates', 'mandating_agency_id')]
  }),
  view({
    name: 'syndicate_lots',
    model: 'SyndicateLot',
    label: 'Lots de copropriété',
    description:
      'Lots, tantièmes et propriétaire indiqué sur la fiche du lot ; en indivision ou sans nom ici, lire syndic_owner_profiles.',
    tenantPath: 'syndicate.tenantId',
    currency: XOF('Avance issue de paiements de charges, sans devise : francs CFA.'),
    columns: [
      id,
      ...syndicateRef(),
      text('lot_number', 'lotNumber', 'Numéro de lot'),
      choice('lot_type', 'lotType', 'Type de lot', [
        { code: 'APARTMENT', label: 'Appartement' },
        { code: 'PARKING', label: 'Parking' },
        { code: 'CELLAR', label: 'Cave' },
        { code: 'OFFICE', label: 'Bureau' },
        { code: 'COMMERCIAL', label: 'Local commercial' },
        { code: 'OTHER', label: 'Autre' }
      ]),
      within(count('general_shares', 'generalShares', 'Tantièmes généraux'), ['syndicate_id']),
      within(count('special_shares', 'specialShares', 'Tantièmes spéciaux'), ['syndicate_id']),
      text('property_id', 'propertyId', 'Identifiant du bien'),
      text('property_reference', 'property.internalReference', 'Référence du bien'),
      text('owner_contact_id', 'ownerContactId', 'Identifiant du propriétaire'),
      person('owner_name', 'owner', 'Propriétaire du lot'),
      text('owner_company', 'owner.legalName', 'Société propriétaire'),
      text('coowner_contact_id', 'coownerId', 'Identifiant du copropriétaire'),
      person('coowner_name', 'coowner', 'Copropriétaire'),
      day('owner_since', 'ownerSince', 'Propriétaire depuis'),
      {
        name: 'advance_amount',
        type: 'currency',
        label: 'Avance disponible',
        compute: {
          op: 'sumOf',
          relation: 'chargePayments',
          field: 'unallocatedAmount',
          where: [{ field: 'lot.syndicate.status', op: 'ne', value: 'IN_LIQUIDATION' }]
        }
      }
    ],
    relations: [
      inSyndicate,
      many('property', 'properties', 'property_id'),
      many('owner', 'contacts', 'owner_contact_id'),
      children('owner_profiles', 'syndic_owner_profiles', 'lot_id'),
      children('occupants', 'syndic_tenant_profiles', 'lot_id'),
      children('charge_calls', 'syndic_charge_calls', 'lot_id'),
      children('payments', 'syndic_charge_payments', 'lot_id'),
      children('account', 'syndic_owner_accounts', 'lot_id')
    ]
  }),
  view({
    name: 'syndic_owner_profiles',
    model: 'LotOwnerProfile',
    label: 'Copropriétaires des lots',
    description:
      'Propriétaires successifs et indivisaires d’un lot avec leur quote-part ; actuels : actifs sans date de fin passée.',
    tenantPath: 'lot.syndicate.tenantId',
    columns: [
      id,
      text('lot_id', 'lotId', 'Identifiant du lot'),
      text('lot_number', 'lot.lotNumber', 'Numéro de lot'),
      ...syndicateRef('lot.syndicateId', 'lot.syndicate'),
      text('contact_id', 'contactId', 'Identifiant du contact'),
      person('owner_name', 'contact', 'Copropriétaire'),
      text('owner_company', 'contact.legalName', 'Société'),
      averageOnly(count('ownership_percentage', 'ownershipPercentage', 'Quote-part (%)', 'Pourcentage.')),
      day('owned_since', 'ownedSince', 'Propriétaire depuis'),
      day('owned_until', 'ownedUntil', 'Propriétaire jusqu’au'),
      flag('is_active', 'isActive', 'Actif'),
      flag('portal_access', 'portalAccessEnabled', 'Accès au portail activé')
    ],
    relations: [onLot, inSyndicate, many('contact', 'contacts', 'contact_id')]
  }),
  view({
    name: 'syndic_tenant_profiles',
    model: 'LotTenantProfile',
    label: 'Locataires des lots',
    description: 'Fiches locataire d’un lot et imputation des charges ; voir aussi syndic_lot_occupancies.',
    tenantPath: 'lot.syndicate.tenantId',
    columns: [
      id,
      text('lot_id', 'lotId', 'Identifiant du lot'),
      text('lot_number', 'lot.lotNumber', 'Numéro de lot'),
      ...syndicateRef('lot.syndicateId', 'lot.syndicate'),
      text('contact_id', 'contactId', 'Identifiant du contact'),
      person('renter_name', 'contact', 'Locataire'),
      text('renter_company', 'contact.legalName', 'Société'),
      text('lease_id', 'leaseId', 'Identifiant du bail'),
      day('tenant_since', 'tenantSince', 'Locataire depuis'),
      day('tenant_until', 'tenantUntil', 'Locataire jusqu’au'),
      flag('is_current', 'isCurrent', 'Occupant actuel'),
      flag('charges_billed_to_tenant', 'chargesBilledToTenant', 'Charges facturées au locataire')
    ],
    relations: [
      onLot,
      inSyndicate,
      many('contact', 'contacts', 'contact_id'),
      many('lease', 'rental_leases', 'lease_id')
    ]
  }),
  view({
    name: 'syndic_lot_occupancies',
    model: 'LotTenantAssignment',
    label: 'Occupations des lots',
    description: 'Locataires affectés à un lot depuis la fiche du lot, anciens compris.',
    tenantPath: 'lot.syndicate.tenantId',
    columns: [
      id,
      text('lot_id', 'lotId', 'Identifiant du lot'),
      text('lot_number', 'lot.lotNumber', 'Numéro de lot'),
      ...syndicateRef('lot.syndicateId', 'lot.syndicate'),
      // `tenantId` désigne ici le locataire, pas l'agence.
      text('renter_contact_id', 'tenantId', 'Identifiant du locataire'),
      person('renter_name', 'contact', 'Locataire'),
      text('renter_company', 'contact.legalName', 'Société'),
      text('lease_id', 'leaseId', 'Identifiant du bail'),
      day('start_date', 'startDate', 'Date de début'),
      day('end_date', 'endDate', 'Date de fin'),
      flag('is_active', 'isActive', 'Active'),
      text('notes', 'notes', 'Notes')
    ],
    relations: [
      onLot,
      inSyndicate,
      many('contact', 'contacts', 'renter_contact_id'),
      many('lease', 'rental_leases', 'lease_id')
    ]
  }),
  view({
    name: 'syndic_maintenance_links',
    model: 'SyndicateMaintenanceLink',
    label: 'Demandes de maintenance de copropriété',
    description: 'Demandes de maintenance rattachées à une copropriété, et qui en supporte le coût.',
    tenantPath: 'syndicate.tenantId',
    rowRestriction: { permission: 'MAINTENANCE_ADMIN' },
    columns: [
      id,
      ...syndicateRef(),
      text('lot_id', 'lotId', 'Identifiant du lot'),
      text('lot_number', 'lot.lotNumber', 'Numéro de lot'),
      text('ticket_id', 'maintenanceRequestId', 'Identifiant de la demande'),
      text('ticket_title', 'request.title', 'Demande'),
      flag('is_common_area', 'isCommonArea', 'Partie commune'),
      choice('cost_imputation', 'costImputation', 'Imputation du coût', [
        { code: 'SYNDICATE', label: 'Copropriété' },
        { code: 'LOT_OWNER', label: 'Propriétaire du lot' },
        { code: 'LOT_TENANT', label: 'Locataire du lot' },
        { code: 'MIXED', label: 'Partagée' }
      ]),
      text('imputation_detail', 'imputationDetail', 'Détail de l’imputation'),
      moment('created_at', 'createdAt', 'Date de rattachement')
    ],
    relations: [inSyndicate, onLot]
  }),
  view({
    name: 'syndic_contract_links',
    model: 'SyndicateContractLink',
    label: 'Contrats rattachés',
    description: 'Contrats de maintenance rattachés à une copropriété et leur périmètre.',
    tenantPath: 'syndicate.tenantId',
    columns: [
      id,
      ...syndicateRef(),
      text('contract_id', 'maintenanceContractId', 'Identifiant du contrat'),
      text('contract_nature', 'contract.nature', 'Objet du contrat'),
      text('provider_name', 'contract.provider.name', 'Prestataire'),
      text('scope', 'scope', 'Périmètre'),
      text('budget_line_id', 'budgetLineItemId', 'Identifiant du poste budgétaire'),
      moment('created_at', 'createdAt', 'Date de rattachement')
    ],
    relations: [
      inSyndicate,
      many('contract', 'syndic_contracts', 'contract_id'),
      many('budget_line', 'syndic_budget_lines', 'budget_line_id')
    ]
  }),
  view({
    name: 'syndic_charge_call_batches',
    totalFilters: ['status'],
    model: 'ChargeCallBatch',
    label: 'Campagnes d’appels de charges',
    description:
      'Campagnes d’appels de fonds, courantes ou exceptionnelles. Le total est la somme de leurs appels, ou le total déclaré si aucun appel n’existe.',
    tenantPath: 'syndicate.tenantId',
    currency: { field: 'currency' },
    columns: [
      id,
      ...syndicateRef(),
      text('label', 'label', 'Libellé'),
      text('period', 'period', 'Période'),
      day('period_start', 'periodStart', 'Début de période'),
      day('period_end', 'periodEnd', 'Fin de période'),
      day('due_date', 'dueDate', 'Date d’échéance'),
      choice('batch_type', 'batchType', 'Type d’appel', [
        { code: 'REGULAR', label: 'Courant' },
        { code: 'EXCEPTIONAL', label: 'Exceptionnel' }
      ]),
      choice('status', 'status', 'Statut', [
        { code: 'DRAFT', label: 'Brouillon' },
        { code: 'SENT', label: 'Envoyée' },
        { code: 'CLOSED', label: 'Clôturée' }
      ]),
      choice('allocation_method', 'allocationMethod', 'Répartition', ALLOCATION_METHODS),
      text('budget_id', 'budgetId', 'Identifiant du budget'),
      // queries.ts:5364-5377 : somme des appels, ou total déclaré d'une campagne sans appel.
      {
        name: 'total_amount',
        type: 'currency',
        label: 'Montant total',
        compute: {
          op: 'add',
          args: [
            {
              op: 'sumOf',
              relation: 'chargeCalls',
              field: 'amount',
              where: [{ field: 'syndicate.status', op: 'ne', value: 'IN_LIQUIDATION' }],
              currencyReason: 'Les appels d’une campagne sont émis dans sa devise.'
            },
            {
              op: 'multiply',
              args: [
                { field: 'totalAmount' },
                {
                  op: 'subtract',
                  args: [
                    { literal: 1 },
                    {
                      op: 'least',
                      args: [
                        { literal: 1 },
                        {
                          op: 'countOf',
                          relation: 'chargeCalls',
                          where: [{ field: 'syndicate.status', op: 'ne', value: 'IN_LIQUIDATION' }]
                        }
                      ]
                    }
                  ]
                }
              ]
            }
          ]
        }
      },
      {
        name: 'call_count',
        type: 'number',
        label: 'Nombre d’appels',
        compute: {
          op: 'countOf',
          relation: 'chargeCalls',
          where: [{ field: 'syndicate.status', op: 'ne', value: 'IN_LIQUIDATION' }]
        }
      },
      moment('created_at', 'createdAt', 'Date de création')
    ],
    relations: [
      inSyndicate,
      many('budget', 'syndic_budgets', 'budget_id'),
      children('charge_calls', 'syndic_charge_calls', 'batch_id')
    ]
  }),
  view({
    name: 'syndic_charge_calls',
    totalFilters: ['status'],
    model: 'ChargeCall',
    label: 'Appels de charges',
    description:
      "Un appel par lot, avec réglé, reste dû et statut à jour. En retard = échéance passée et non soldé, y compris payé en partie ; Partiellement payé ne vise que les appels pas encore échus. Pour « les impayés » ou « les retards » : status = 'OVERDUE' AND outstanding_amount > 0. Les décomptes de l’écran ignorent les appels de montant nul.",
    tenantPath: 'syndicate.tenantId',
    currency: { field: 'currency' },
    columns: [
      id,
      ...syndicateRef(),
      ...lotRef(),
      text('batch_id', 'batchId', 'Identifiant de la campagne'),
      text('batch_label', 'batch.label', 'Campagne'),
      text('fund_id', 'fundId', 'Identifiant du fonds'),
      text('fund_name', 'fund.name', 'Fonds'),
      text('period', 'period', 'Période'),
      day('period_start', 'periodStart', 'Début de période'),
      day('period_end', 'periodEnd', 'Fin de période'),
      day('due_date', 'dueDate', 'Date d’échéance'),
      // finance-utils.ts, deriveChargeCallStatus : payé reste payé ; sinon en retard dès l'instant de l'échéance.
      {
        name: 'status',
        type: 'enum',
        label: 'Statut',
        values: CALL_STATUSES,
        compute: {
          op: 'firstMatch',
          rules: [
            { when: [{ field: 'status', op: 'eq', value: 'PAID' }], then: 'PAID' },
            { when: [{ field: 'dueDate', op: 'beforeNow' }], then: 'OVERDUE' },
            { when: [{ field: 'status', op: 'eq', value: 'PENDING' }], then: 'PENDING' },
            { when: [{ field: 'status', op: 'eq', value: 'PARTIAL' }], then: 'PARTIAL' },
            { when: [{ field: 'status', op: 'eq', value: 'OVERDUE' }], then: 'OVERDUE' }
          ]
        }
      },
      money('amount', 'amount', 'Montant appelé'),
      { name: 'paid_amount', type: 'currency', label: 'Réglé', compute: settled },
      // finance-utils.ts:29-31 (computeOutstanding).
      {
        name: 'outstanding_amount',
        type: 'currency',
        label: 'Reste dû',
        compute: {
          op: 'greatest',
          args: [{ literal: 0 }, { op: 'subtract', args: [{ field: 'amount' }, settled] }]
        }
      },
      moment('notice_sent_at', 'noticeSentAt', 'Date d’envoi de l’avis'),
      moment('created_at', 'createdAt', 'Date de création')
    ],
    relations: [
      inSyndicate,
      onLot,
      many('batch', 'syndic_charge_call_batches', 'batch_id'),
      many('fund', 'syndic_funds', 'fund_id'),
      children('allocations', 'syndic_charge_allocations', 'charge_call_id'),
      children('reminders', 'syndic_reminders', 'charge_call_id'),
      children('penalties', 'syndic_penalties', 'charge_call_id')
    ]
  }),
  view({
    name: 'syndic_charge_payments',
    model: 'ChargePayment',
    label: 'Paiements de charges',
    description:
      'Paiements encaissés des copropriétaires. L’avance non affectée est la part pas encore imputée sur un appel ; la part imputée se lit dans les affectations.',
    tenantPath: 'lot.syndicate.tenantId',
    currency: XOF('Paiement enregistré sans devise : francs CFA, comme les appels de charges.'),
    columns: [
      id,
      ...syndicateRef('lot.syndicateId', 'lot.syndicate'),
      ...lotRef(),
      text('charge_call_id', 'chargeCallId', 'Identifiant de l’appel visé'),
      moment('paid_at', 'paidAt', 'Date de paiement'),
      text('method', 'method', 'Mode de paiement'),
      text('reference', 'reference', 'Référence'),
      choice('origin', 'origin', 'Origine', PAYMENT_ORIGINS),
      money('amount', 'amount', 'Montant'),
      money('unallocated_amount', 'unallocatedAmount', 'Avance non affectée'),
      member('created_by_name', 'createdById', 'Enregistré par'),
      moment('created_at', 'createdAt', 'Date de saisie')
    ],
    relations: [
      onLot,
      inSyndicate,
      children('allocations', 'syndic_charge_allocations', 'payment_id'),
      children('receipts', 'syndic_receipts', 'payment_id')
    ]
  }),
  view({
    name: 'syndic_charge_allocations',
    model: 'ChargePaymentAllocation',
    label: 'Affectations des paiements de charges',
    description: 'Part de chaque paiement imputée sur un appel de charges, y compris depuis une avance.',
    tenantPath: 'chargeCall.syndicate.tenantId',
    currency: { field: 'chargeCall.currency' },
    columns: [
      id,
      text('payment_id', 'paymentId', 'Identifiant du paiement'),
      text('charge_call_id', 'chargeCallId', 'Identifiant de l’appel'),
      ...syndicateRef('chargeCall.syndicateId', 'chargeCall.syndicate'),
      text('lot_id', 'chargeCall.lotId', 'Identifiant du lot'),
      text('lot_number', 'chargeCall.lot.lotNumber', 'Numéro de lot'),
      text('period', 'chargeCall.period', 'Période'),
      moment('paid_at', 'payment.paidAt', 'Date de paiement'),
      choice('source', 'source', 'Origine de l’imputation', [
        { code: 'PAYMENT', label: 'Paiement' },
        { code: 'ADVANCE', label: 'Avance' }
      ]),
      money('amount', 'amount', 'Montant imputé'),
      moment('created_at', 'createdAt', 'Date d’imputation')
    ],
    relations: [
      many('payment', 'syndic_charge_payments', 'payment_id'),
      many('charge_call', 'syndic_charge_calls', 'charge_call_id'),
      onLot
    ]
  }),
  view({
    name: 'syndic_receipts',
    model: 'SyndicChargeReceipt',
    label: 'Reçus et quittances de charges',
    description: 'Reçus (paiement partiel ou avance) et quittances (appel soldé) numérotés ; jamais le fichier.',
    tenantPath: 'tenantId',
    currency: { field: 'currency' },
    columns: [
      id,
      ...syndicateRef(),
      ...lotRef(),
      text('contact_id', 'contactId', 'Identifiant du destinataire'),
      person('recipient_name', 'contact', 'Destinataire'),
      choice('kind', 'kind', 'Type', [
        { code: 'RECEIPT', label: 'Reçu' },
        { code: 'QUITTANCE', label: 'Quittance' }
      ]),
      text('number', 'number', 'Numéro'),
      text('payment_id', 'chargePaymentId', 'Identifiant du paiement'),
      text('charge_call_id', 'chargeCallId', 'Identifiant de l’appel'),
      text('period_label', 'periodLabel', 'Période'),
      day('period_start', 'periodStart', 'Début de période'),
      day('period_end', 'periodEnd', 'Fin de période'),
      within(money('amount', 'amount', 'Montant'), ['kind']),
      moment('issued_at', 'issuedAt', 'Date d’émission'),
      moment('emailed_at', 'emailedAt', 'Date d’envoi par e-mail')
    ],
    relations: [
      inSyndicate,
      onLot,
      many('contact', 'contacts', 'contact_id'),
      many('payment', 'syndic_charge_payments', 'payment_id'),
      many('charge_call', 'syndic_charge_calls', 'charge_call_id')
    ]
  }),
  view({
    name: 'syndic_charge_schedules',
    model: 'SyndicChargeSchedule',
    label: 'Programmations des appels de charges',
    description: 'Appels de fonds automatiques : périodicité, jour d’émission et prochaine exécution.',
    tenantPath: 'tenantId',
    currency: { field: 'currency' },
    columns: [
      id,
      ...syndicateRef(),
      text('label', 'label', 'Libellé'),
      choice('frequency', 'frequency', 'Périodicité', [
        { code: 'MONTHLY', label: 'Mensuel' },
        { code: 'QUARTERLY', label: 'Trimestriel' },
        { code: 'SEMIANNUAL', label: 'Semestriel' },
        { code: 'ANNUAL', label: 'Annuel' }
      ]),
      noTotal(count('issue_day', 'issueDay', 'Jour d’émission', 'Numéro de jour.')),
      averageOnly(count('due_offset_days', 'dueOffsetDays', 'Délai d’échéance (jours)', 'Nombre de jours.')),
      choice('amount_source', 'amountSource', 'Origine du montant', [
        { code: 'BUDGET', label: 'Budget' },
        { code: 'FIXED', label: 'Montant fixe' }
      ]),
      text('budget_id', 'budgetId', 'Identifiant du budget'),
      averageOnly(money('fixed_amount', 'fixedAmount', 'Montant fixe')),
      choice('allocation_method', 'allocationMethod', 'Répartition', ALLOCATION_METHODS),
      flag('include_annex_lots', 'includeAnnexLots', 'Lots annexes inclus'),
      day('start_date', 'startDate', 'Date de début'),
      day('end_date', 'endDate', 'Date de fin'),
      flag('is_active', 'active', 'Active'),
      moment('next_run_at', 'nextRunAt', 'Prochaine exécution'),
      moment('last_run_at', 'lastRunAt', 'Dernière exécution'),
      member('created_by_name', 'createdById', 'Créée par')
    ],
    relations: [
      inSyndicate,
      many('budget', 'syndic_budgets', 'budget_id'),
      children('runs', 'syndic_charge_schedule_runs', 'schedule_id')
    ]
  }),
  view({
    name: 'syndic_charge_schedule_runs',
    model: 'SyndicChargeScheduleRun',
    label: 'Exécutions des programmations',
    description: 'Résultat de chaque exécution d’une programmation : appels créés et avis envoyés.',
    tenantPath: 'tenantId',
    columns: [
      id,
      text('schedule_id', 'scheduleId', 'Identifiant de la programmation'),
      text('schedule_label', 'schedule.label', 'Programmation'),
      ...syndicateRef('schedule.syndicateId', 'schedule.syndicate'),
      day('period_start', 'periodStart', 'Début de période'),
      day('period_end', 'periodEnd', 'Fin de période'),
      text('period_label', 'periodLabel', 'Période'),
      choice('status', 'status', 'Statut', [
        { code: 'SUCCESS', label: 'Réussie' },
        { code: 'FAILED', label: 'Échouée' },
        { code: 'SKIPPED', label: 'Ignorée' }
      ]),
      text('batch_id', 'batchId', 'Identifiant de la campagne'),
      count('calls_created', 'callsCreated', 'Appels créés'),
      count('calls_covered', 'callsCovered', 'Appels couverts par une avance'),
      count('notifications_sent', 'notificationsSent', 'Avis envoyés'),
      count('notifications_skipped', 'notificationsSkipped', 'Avis non envoyés'),
      text('notes', 'notes', 'Notes'),
      moment('created_at', 'createdAt', 'Date de lancement'),
      moment('finished_at', 'finishedAt', 'Date de fin')
    ],
    relations: [
      many('schedule', 'syndic_charge_schedules', 'schedule_id'),
      many('batch', 'syndic_charge_call_batches', 'batch_id')
    ]
  }),
  view({
    name: 'syndic_payment_methods',
    model: 'SyndicPaymentMethod',
    label: 'Moyens de paiement de la copropriété',
    description: 'Moyens de paiement actifs imprimés sur les avis d’appel, sans numéro ni compte.',
    where: [{ field: 'isActive', op: 'eq', value: true }],
    tenantPath: 'syndicate.tenantId',
    columns: [
      id,
      ...syndicateRef(),
      choice(
        'method_type',
        'type',
        'Type',
        PAYMENT_METHODS.filter(method => method.code !== 'OTHER')
      ),
      text('provider', 'provider', 'Prestataire'),
      text('label', 'label', 'Libellé'),
      flag('is_default', 'isDefault', 'Par défaut')
    ],
    relations: [inSyndicate]
  }),
  view({
    name: 'syndic_reminders',
    model: 'PaymentReminder',
    label: 'Relances de charges',
    description:
      'Relances envoyées pour les appels de charges impayés, avec leur canal et leur résultat. Le niveau est le rang de la relance : en prendre le plus élevé, ne jamais l’additionner.',
    tenantPath: 'chargeCall.syndicate.tenantId',
    columns: [
      id,
      text('charge_call_id', 'chargeCallId', 'Identifiant de l’appel'),
      ...syndicateRef('chargeCall.syndicateId', 'chargeCall.syndicate'),
      ...lotRef(),
      text('period', 'chargeCall.period', 'Période'),
      averageOnly(count('level', 'reminderLevel', 'Niveau de relance')),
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
      text('response_action', 'responseAction', 'Suite donnée'),
      moment('sent_at', 'sentAt', 'Date d’envoi')
    ],
    relations: [many('charge_call', 'syndic_charge_calls', 'charge_call_id'), onLot]
  }),
  view({
    name: 'syndic_reminder_settings',
    model: 'ReminderConfig',
    label: 'Réglages des relances',
    description: 'Niveaux de relance d’une copropriété : délai, objet, message et taux de pénalité.',
    tenantPath: 'syndicate.tenantId',
    columns: [
      id,
      ...syndicateRef(),
      averageOnly(count('level', 'level', 'Niveau')),
      averageOnly(count('delay_days', 'delayDays', 'Délai (jours)')),
      text('subject', 'templateSubject', 'Objet'),
      text('message', 'templateBody', 'Message'),
      flag('auto_send', 'autoSend', 'Envoi automatique'),
      averageOnly(count('penalty_rate_monthly', 'penaltyRateMonthly', 'Pénalité mensuelle (%)', 'Pourcentage.'))
    ],
    relations: [inSyndicate]
  }),
  view({
    name: 'syndic_penalties',
    totalFilters: ['is_waived'],
    model: 'LatePaymentPenalty',
    label: 'Pénalités de retard de charges',
    description:
      'Pénalités appliquées aux appels de charges ; une pénalité annulée (waived) n’est plus due. Les jours de retard se comptent depuis l’échéance de l’appel : ne jamais les additionner.',
    tenantPath: 'chargeCall.syndicate.tenantId',
    currency: { field: 'currency' },
    columns: [
      id,
      text('charge_call_id', 'chargeCallId', 'Identifiant de l’appel'),
      ...syndicateRef('chargeCall.syndicateId', 'chargeCall.syndicate'),
      ...lotRef(),
      text('period', 'chargeCall.period', 'Période'),
      averageOnly(count('days_late', 'daysLate', 'Jours de retard')),
      averageOnly(count('penalty_rate', 'penaltyRate', 'Taux mensuel (%)', 'Pourcentage.')),
      money('amount', 'penaltyAmount', 'Montant de la pénalité'),
      moment('applied_at', 'appliedAt', 'Date d’application'),
      flag('is_waived', 'waived', 'Annulée'),
      moment('waived_at', 'waivedAt', 'Date d’annulation'),
      text('waived_reason', 'waivedReason', 'Motif d’annulation')
    ],
    relations: [many('charge_call', 'syndic_charge_calls', 'charge_call_id'), onLot]
  }),
  view({
    name: 'syndic_payment_plans',
    model: 'PaymentSchedule',
    label: 'Échéanciers de paiement',
    description:
      'Accords de paiement échelonné sur un appel de charges. C’est un accord : ce qui est réglé se lit sur les appels et leurs affectations.',
    tenantPath: 'chargeCall.syndicate.tenantId',
    currency: { field: 'chargeCall.currency' },
    columns: [
      id,
      text('charge_call_id', 'chargeCallId', 'Identifiant de l’appel'),
      ...syndicateRef('chargeCall.syndicateId', 'chargeCall.syndicate'),
      ...lotRef(),
      text('period', 'chargeCall.period', 'Période'),
      day('agreed_at', 'agreedAt', 'Date de l’accord'),
      money('total_amount', 'totalAmount', 'Montant total')
    ],
    relations: [
      many('charge_call', 'syndic_charge_calls', 'charge_call_id'),
      onLot,
      children('instalments', 'syndic_payment_plan_instalments', 'plan_id')
    ]
  }),
  view({
    name: 'syndic_payment_plan_instalments',
    model: 'PaymentScheduleInstalment',
    label: 'Tranches des échéanciers',
    description:
      'Dates et montants convenus d’un échéancier. Ce qui est réglé se lit sur les appels et leurs affectations.',
    tenantPath: 'schedule.chargeCall.syndicate.tenantId',
    currency: { field: 'schedule.chargeCall.currency' },
    columns: [
      id,
      text('plan_id', 'scheduleId', 'Identifiant de l’échéancier'),
      ...syndicateRef('schedule.chargeCall.syndicateId', 'schedule.chargeCall.syndicate'),
      text('lot_id', 'schedule.lotId', 'Identifiant du lot'),
      text('lot_number', 'schedule.lot.lotNumber', 'Numéro de lot'),
      day('due_date', 'dueDate', 'Date d’échéance'),
      money('amount', 'amount', 'Montant prévu')
    ],
    relations: [many('plan', 'syndic_payment_plans', 'plan_id')]
  }),
  view({
    name: 'syndic_online_payments',
    totalFilters: ['status'],
    model: 'SyndicOnlineCheckout',
    label: 'Paiements de charges en ligne',
    description: 'Tentatives de paiement en ligne ; seules les réussies ont produit un paiement de charges.',
    tenantPath: 'tenantId',
    currency: { field: 'currency' },
    columns: [
      id,
      ...syndicateRef(),
      ...lotRef(),
      choice('origin', 'origin', 'Origine', [
        { code: 'PORTAL', label: 'Portail copropriétaire' },
        { code: 'SECURE_LINK', label: 'Lien de paiement' }
      ]),
      text('contact_id', 'contactId', 'Identifiant du contact'),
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
      choice('mobile_operator', 'mmOperator', 'Opérateur mobile money', OPERATORS),
      choice('review_kind', 'reviewKind', 'Motif de vérification', [
        { code: 'AMOUNT_MISMATCH', label: 'Montant ne correspondant pas' },
        { code: 'FISCAL_YEAR_CLOSED', label: 'Exercice clôturé' },
        { code: 'CALLS_UNAVAILABLE', label: 'Appels visés indisponibles' },
        { code: 'DUPLICATE_TRANSACTION', label: 'Transaction fournisseur déjà enregistrée' },
        { code: 'CONTRARY_STATE', label: 'État contraire rapporté par la passerelle' }
      ]),
      choice('resolution', 'resolution', 'Décision', [
        { code: 'ACCEPTED', label: 'Accepté' },
        { code: 'REJECTED', label: 'Refusé' }
      ]),
      text('resolution_note', 'resolutionNote', 'Note de la décision'),
      member('resolved_by_name', 'resolvedByUserId', 'Décidé par'),
      moment('resolved_at', 'resolvedAt', 'Date de la décision'),
      text('payment_id', 'chargePaymentId', 'Identifiant du paiement'),
      moment('created_at', 'createdAt', 'Date de création'),
      moment('completed_at', 'completedAt', 'Date de clôture')
    ],
    relations: [
      inSyndicate,
      onLot,
      many('contact', 'contacts', 'contact_id'),
      many('payment', 'syndic_charge_payments', 'payment_id')
    ]
  }),
  view({
    name: 'syndic_payment_declarations',
    totalFilters: ['status'],
    model: 'SyndicPaymentDeclaration',
    label: 'Paiements de charges déclarés',
    description:
      'Paiements déclarés par les copropriétaires, à valider ou déjà traités ; la répartition par lot est dans les lignes.',
    tenantPath: 'tenantId',
    currency: XOF('Déclaration de paiement mobile money sans devise : francs CFA.'),
    columns: [
      id,
      ...syndicateRef(),
      text('declarer_contact_id', 'declaredByContactId', 'Identifiant du déclarant'),
      money('amount', 'amount', 'Montant déclaré'),
      money('accepted_amount', 'acceptedAmount', 'Montant accepté'),
      moment('paid_at', 'paidAt', 'Date de paiement déclarée'),
      moment('accepted_paid_at', 'acceptedPaidAt', 'Date de paiement retenue'),
      text('transaction_reference', 'transactionReference', 'Référence de la transaction'),
      text('comment', 'comment', 'Commentaire'),
      choice('status', 'status', 'Statut', DECLARATION_STATUSES),
      choice('reject_reason', 'rejectReason', 'Motif de refus', [
        { code: 'NOT_FOUND', label: 'Paiement introuvable' },
        { code: 'AMOUNT_MISMATCH', label: 'Montant ne correspondant pas' },
        { code: 'REFERENCE_USED', label: 'Référence déjà utilisée' },
        { code: 'WRONG_NUMBER', label: 'Numéro de réception erroné' },
        { code: 'OTHER', label: 'Autre' }
      ]),
      text('review_note', 'reviewNote', 'Note de traitement'),
      member('reviewed_by_name', 'reviewedByUserId', 'Traitée par'),
      moment('reviewed_at', 'reviewedAt', 'Date de traitement'),
      moment('canceled_at', 'canceledAt', 'Date d’annulation'),
      moment('created_at', 'createdAt', 'Date de déclaration')
    ],
    relations: [
      inSyndicate,
      many('declarer', 'contacts', 'declarer_contact_id'),
      children('lines', 'syndic_payment_declaration_lines', 'declaration_id')
    ]
  }),
  view({
    name: 'syndic_payment_declaration_lines',
    totalFilters: ['declaration_status'],
    model: 'SyndicPaymentDeclarationLine',
    label: 'Lignes des paiements déclarés',
    description: 'Part d’une déclaration attribuée à chaque lot ; le statut est celui de la déclaration.',
    tenantPath: 'tenantId',
    currency: XOF('Déclaration de paiement mobile money sans devise : francs CFA.'),
    columns: [
      id,
      text('declaration_id', 'declarationId', 'Identifiant de la déclaration'),
      choice('declaration_status', 'declaration.status', 'Statut de la déclaration', DECLARATION_STATUSES),
      ...syndicateRef('declaration.syndicateId', 'declaration.syndicate'),
      ...lotRef(),
      money('amount', 'amount', 'Montant déclaré'),
      money('accepted_amount', 'acceptedAmount', 'Montant accepté'),
      text('payment_id', 'chargePaymentId', 'Identifiant du paiement')
    ],
    relations: [
      many('declaration', 'syndic_payment_declarations', 'declaration_id'),
      onLot,
      many('payment', 'syndic_charge_payments', 'payment_id')
    ]
  }),
  view({
    name: 'syndic_owner_accounts',
    model: 'OwnerAccount',
    label: 'Comptes des copropriétaires',
    description:
      'Un compte par lot. Solde positif : le copropriétaire doit ; négatif : avance. Le compte n’est rapproché qu’à son ouverture dans l’application et peut être en retard : le reste dû exact se lit sur syndic_charge_calls.',
    tenantPath: 'syndicate.tenantId',
    currency: { field: 'currency' },
    columns: [
      id,
      ...syndicateRef(),
      text('lot_id', 'lotId', 'Identifiant du lot'),
      text('lot_number', 'lot.lotNumber', 'Numéro de lot'),
      text('contact_id', 'contactId', 'Identifiant du contact'),
      person('owner_name', 'contact', 'Copropriétaire'),
      text('owner_company', 'contact.legalName', 'Société'),
      money('balance', 'balance', 'Solde'),
      moment('updated_at', 'lastUpdatedAt', 'Dernier mouvement'),
      moment('created_at', 'createdAt', 'Date d’ouverture')
    ],
    relations: [
      inSyndicate,
      onLot,
      many('contact', 'contacts', 'contact_id'),
      children('transactions', 'syndic_owner_account_entries', 'account_id')
    ],
    recordPath: '/syndics/{syndicate_id}/lots/{lot_id}/compte'
  }),
  view({
    name: 'syndic_owner_account_entries',
    model: 'OwnerAccountTransaction',
    label: 'Mouvements des comptes copropriétaires',
    description:
      'Mouvements d’un compte de lot : le débit augmente la dette, le crédit la réduit. D’anciens appels ou paiements peuvent manquer jusqu’au rapprochement : le reste dû exact se lit sur syndic_charge_calls.',
    tenantPath: 'account.syndicate.tenantId',
    currency: { field: 'account.currency' },
    columns: [
      id,
      text('account_id', 'accountId', 'Identifiant du compte'),
      ...syndicateRef('account.syndicateId', 'account.syndicate'),
      text('lot_id', 'account.lotId', 'Identifiant du lot'),
      text('lot_number', 'account.lot.lotNumber', 'Numéro de lot'),
      person('owner_name', 'account.contact', 'Copropriétaire'),
      day('transaction_date', 'transactionDate', 'Date du mouvement'),
      choice('transaction_type', 'type', 'Type de mouvement', [
        { code: 'CHARGE_CALL', label: 'Appel de charges' },
        { code: 'PAYMENT', label: 'Paiement' },
        { code: 'PENALTY', label: 'Pénalité' },
        { code: 'WAIVER', label: 'Annulation de pénalité' },
        { code: 'ADJUSTMENT', label: 'Ajustement' },
        { code: 'FUND_TRANSFER', label: 'Transfert de fonds' }
      ]),
      money('debit', 'debit', 'Débit'),
      money('credit', 'credit', 'Crédit'),
      text('label', 'label', 'Libellé'),
      text('reference', 'reference', 'Référence')
    ],
    relations: [many('account', 'syndic_owner_accounts', 'account_id')]
  }),
  view({
    name: 'syndic_funds',
    model: 'SyndicateFund',
    label: 'Fonds de copropriété',
    description: 'Fonds d’une copropriété et leur solde actuel.',
    tenantPath: 'syndicate.tenantId',
    currency: { field: 'currency' },
    columns: [
      id,
      ...syndicateRef(),
      text('name', 'name', 'Nom'),
      money('balance', 'balance', 'Solde'),
      moment('updated_at', 'updatedAt', 'Date de mise à jour'),
      moment('created_at', 'createdAt', 'Date de création')
    ],
    relations: [inSyndicate, children('movements', 'syndic_fund_movements', 'fund_id')]
  }),
  view({
    name: 'syndic_fund_movements',
    model: 'SyndicateFundMovement',
    label: 'Mouvements des fonds',
    description:
      'Entrées et sorties des fonds de copropriété, avec le solde après mouvement. amount ne s’additionne que par sens ; variation d’un fonds : SUM(signed_amount).',
    tenantPath: 'tenantId',
    currency: { field: 'fund.currency' },
    columns: [
      id,
      text('fund_id', 'fundId', 'Identifiant du fonds'),
      text('fund_name', 'fund.name', 'Fonds'),
      ...syndicateRef('fund.syndicateId', 'fund.syndicate'),
      choice('direction', 'direction', 'Sens', [
        { code: 'CREDIT', label: 'Entrée de fonds' },
        { code: 'DEBIT', label: 'Sortie de fonds' }
      ]),
      within(money('amount', 'amount', 'Montant'), ['direction'], 'signed_amount'),
      {
        name: 'signed_amount',
        type: 'currency',
        label: 'Effet sur le fonds',
        compute: {
          op: 'weighted',
          field: 'amount',
          rules: [
            { when: [{ field: 'direction', op: 'eq', value: 'CREDIT' }], times: 1 },
            { when: [{ field: 'direction', op: 'eq', value: 'DEBIT' }], times: -1 }
          ]
        }
      },
      noTotal(money('balance_after', 'balanceAfter', 'Solde après mouvement')),
      text('label', 'label', 'Libellé'),
      choice('source_type', 'sourceType', 'Origine', [
        { code: 'MANUAL_ADJUSTMENT', label: 'Ajustement manuel' },
        { code: 'PROVIDER_PAYMENT', label: 'Paiement prestataire' },
        { code: 'PROVIDER_PAYMENT_REVERSAL', label: 'Annulation d’un paiement prestataire' },
        { code: 'OPENING', label: 'Solde initial' },
        { code: 'CHARGE_PAYMENT', label: 'Paiement de charges' },
        { code: 'MANUAL_EXPENSE', label: 'Dépense manuelle' }
      ]),
      member('created_by_name', 'createdById', 'Enregistré par'),
      moment('created_at', 'createdAt', 'Date du mouvement')
    ],
    relations: [many('fund', 'syndic_funds', 'fund_id')]
  }),
  view({
    name: 'syndic_budgets',
    totalFilters: ['status'],
    model: 'SyndicateBudget',
    label: 'Budgets de copropriété',
    description:
      'Budgets par exercice, toutes versions comprises. Budget voté : status IN (APPROVED, CLOSED) ; un brouillon (DRAFT) ou un budget repassé en révision (REVISED) n’engage rien. Total des budgets en vigueur : SUM(total_amount) avec status = APPROVED pour UN exercice (fiscal_year). Si une copropriété a deux budgets approuvés le même exercice, l’application retient celui dont approved_at est le plus récent. Le réalisé complet (incidents compris) est la somme de actual_total_amount des postes.',
    tenantPath: 'syndicate.tenantId',
    currency: { field: 'currency' },
    columns: [
      id,
      ...syndicateRef(),
      noTotal(count('fiscal_year', 'fiscalYear', 'Exercice')),
      text('label', 'label', 'Libellé'),
      choice('status', 'status', 'Statut', BUDGET_STATUSES),
      money('total_amount', 'totalAmount', 'Montant total'),
      {
        name: 'forecast_amount',
        type: 'currency',
        label: 'Prévu des postes',
        compute: {
          op: 'sumOf',
          relation: 'lines',
          field: 'amountForecast',
          where: [{ field: 'budget.syndicate.status', op: 'ne', value: 'IN_LIQUIDATION' }],
          currencyReason: 'Postes du budget.'
        }
      },
      {
        name: 'invoiced_actual_amount',
        type: 'currency',
        label: 'Réalisé sur factures',
        compute: {
          op: 'sumOf',
          relation: 'lines',
          field: 'amountActual',
          where: [{ field: 'budget.syndicate.status', op: 'ne', value: 'IN_LIQUIDATION' }],
          currencyReason: 'Postes du budget.'
        }
      },
      day('approved_at', 'approvedAt', 'Date d’approbation'),
      text('resolution_id', 'approvedByResolutionId', 'Identifiant de la résolution'),
      text('resolution_title', 'approvedByResolution.title', 'Résolution d’approbation'),
      moment('created_at', 'createdAt', 'Date de création')
    ],
    relations: [
      inSyndicate,
      many('resolution', 'syndic_resolutions', 'resolution_id'),
      children('lines', 'syndic_budget_lines', 'budget_id'),
      children('allocations', 'syndic_budget_allocations', 'budget_id')
    ]
  }),
  view({
    name: 'syndic_budget_lines',
    totalFilters: ['budget_status'],
    model: 'BudgetLineItem',
    label: 'Postes budgétaires',
    description:
      'Prévu et réalisé par poste, toutes versions de budget comprises : pour le budget voté, budget_status IN (APPROVED, CLOSED) et un seul fiscal_year. Le réalisé total ajoute aux factures les imputations d’incidents du poste sans écriture comptable, comme l’écran.',
    tenantPath: 'budget.syndicate.tenantId',
    currency: { field: 'budget.currency' },
    columns: [
      id,
      text('budget_id', 'budgetId', 'Identifiant du budget'),
      text('budget_label', 'budget.label', 'Budget'),
      choice('budget_status', 'budget.status', 'Statut du budget', BUDGET_STATUSES),
      noTotal(count('fiscal_year', 'budget.fiscalYear', 'Exercice')),
      ...syndicateRef('budget.syndicateId', 'budget.syndicate'),
      text('category', 'category', 'Catégorie'),
      text('description', 'description', 'Description'),
      money('amount_forecast', 'amountForecast', 'Montant prévu'),
      money('amount_actual', 'amountActual', 'Réalisé sur factures'),
      // budget-actuals.ts:110-115 : factures + imputations d'incidents sans écriture.
      {
        name: 'actual_total_amount',
        type: 'currency',
        label: 'Réalisé total',
        compute: {
          op: 'add',
          args: [
            { field: 'amountActual' },
            {
              op: 'sumOf',
              relation: 'incidentImputations',
              field: 'amount',
              where: [
                { field: 'journalEntryId', op: 'isNull' },
                { field: 'incident.syndicate.status', op: 'ne', value: 'IN_LIQUIDATION' }
              ],
              currencyReason: 'L’écran additionne ces imputations au réalisé du budget.'
            }
          ]
        }
      },
      choice('distribution_key', 'distributionKey', 'Clé de répartition', [
        { code: 'GENERAL_SHARES', label: 'Tantièmes généraux' },
        { code: 'SPECIAL_SHARES', label: 'Tantièmes spéciaux' },
        { code: 'EQUAL', label: 'À parts égales' },
        { code: 'MANUAL', label: 'Manuelle' }
      ]),
      text('fund_id', 'fundId', 'Identifiant du fonds'),
      text('fund_name', 'fund.name', 'Fonds')
    ],
    relations: [many('budget', 'syndic_budgets', 'budget_id'), many('fund', 'syndic_funds', 'fund_id')]
  }),
  view({
    name: 'syndic_budget_allocations',
    totalFilters: ['budget_status'],
    model: 'BudgetAllocation',
    label: 'Répartition du budget par lot',
    description:
      'Quote-part de chaque lot dans un budget, toutes versions comprises : pour le budget voté, budget_status IN (APPROVED, CLOSED) et un seul fiscal_year.',
    tenantPath: 'budget.syndicate.tenantId',
    currency: { field: 'budget.currency' },
    columns: [
      id,
      text('budget_id', 'budgetId', 'Identifiant du budget'),
      text('budget_label', 'budget.label', 'Budget'),
      choice('budget_status', 'budget.status', 'Statut du budget', BUDGET_STATUSES),
      noTotal(count('fiscal_year', 'budget.fiscalYear', 'Exercice')),
      ...syndicateRef('budget.syndicateId', 'budget.syndicate'),
      ...lotRef(),
      money('total_allocated', 'totalAllocated', 'Montant réparti')
    ],
    relations: [many('budget', 'syndic_budgets', 'budget_id'), onLot]
  }),
  view({
    name: 'syndic_meetings',
    model: 'GeneralMeeting',
    label: 'Assemblées générales',
    description: 'Assemblées planifiées, en cours, terminées ou annulées.',
    tenantPath: 'syndicate.tenantId',
    columns: [
      id,
      ...syndicateRef(),
      choice('meeting_type', 'type', 'Type d’assemblée', MEETING_TYPES),
      choice('status', 'status', 'Statut', MEETING_STATUSES),
      moment('scheduled_at', 'scheduledAt', 'Date prévue'),
      moment('start_time', 'startTime', 'Heure de début'),
      moment('end_time', 'endTime', 'Heure de fin'),
      text('location', 'location', 'Lieu'),
      averageOnly(count('quorum', 'quorum', 'Quorum (%)', 'Pourcentage.')),
      moment('created_at', 'createdAt', 'Date de création')
    ],
    relations: [
      inSyndicate,
      children('agenda', 'syndic_agenda_items', 'meeting_id'),
      children('resolutions', 'syndic_resolutions', 'meeting_id'),
      children('proxies', 'syndic_proxies', 'meeting_id'),
      children('attendances', 'syndic_attendances', 'meeting_id')
    ],
    recordPath: '/syndics/{syndicate_id}/assemblees/{id}'
  }),
  view({
    name: 'syndic_agenda_items',
    model: 'GMAgendaItem',
    label: 'Points à l’ordre du jour',
    description: 'Ordre du jour des assemblées, sans les échanges.',
    tenantPath: 'meeting.syndicate.tenantId',
    columns: [
      id,
      ...meetingRef(),
      noTotal(count('order_index', 'orderIndex', 'Rang')),
      text('title', 'title', 'Point')
    ],
    relations: [inMeeting]
  }),
  view({
    name: 'syndic_resolutions',
    model: 'GMResolution',
    label: 'Résolutions d’assemblée',
    description:
      'Résolutions et décompte des lots pour, contre et abstention. Le résultat bouge tant que le vote est ouvert et que l’assemblée n’est ni terminée ni annulée.',
    tenantPath: 'meeting.syndicate.tenantId',
    columns: [
      id,
      ...meetingRef(),
      text('title', 'title', 'Résolution'),
      text('description', 'description', 'Description'),
      text('majority_rule', 'majorityRule', 'Règle de majorité'),
      choice('vote_status', 'voteStatus', 'État du vote', [
        { code: 'PENDING', label: 'Non ouvert' },
        { code: 'OPEN', label: 'Vote en cours' },
        { code: 'CLOSED', label: 'Clos' }
      ]),
      choice('result', 'result', 'Résultat', [
        { code: 'APPROVED', label: 'Approuvée' },
        { code: 'REJECTED', label: 'Rejetée' },
        { code: 'DEFERRED', label: 'Reportée' }
      ]),
      within(count('votes_for', 'votesFor', 'Lots pour'), ['id']),
      within(count('votes_against', 'votesAgainst', 'Lots contre'), ['id']),
      within(count('votes_abstain', 'votesAbstain', 'Abstentions'), ['id']),
      within(count('shares_for', 'sharesFor', 'Tantièmes pour'), ['id']),
      moment('vote_opened_at', 'voteOpenedAt', 'Ouverture du vote'),
      moment('vote_closed_at', 'voteClosedAt', 'Clôture du vote')
    ],
    relations: [inMeeting, children('votes', 'syndic_votes', 'resolution_id')]
  }),
  view({
    name: 'syndic_votes',
    model: 'GMVote',
    label: 'Votes par lot',
    description:
      'Vote de chaque lot sur une résolution, tel que l’écran de l’assemblée le montre. N’additionner les tantièmes que par résolution.',
    tenantPath: 'resolution.meeting.syndicate.tenantId',
    columns: [
      id,
      text('resolution_id', 'resolutionId', 'Identifiant de la résolution'),
      text('resolution_title', 'resolution.title', 'Résolution'),
      text('meeting_id', 'resolution.meetingId', 'Identifiant de l’assemblée'),
      ...syndicateRef('resolution.meeting.syndicateId', 'resolution.meeting.syndicate'),
      ...lotRef(),
      within(count('general_shares', 'lot.generalShares', 'Tantièmes du lot'), ['resolution_id']),
      choice('vote', 'vote', 'Vote', [
        { code: 'FOR', label: 'Pour' },
        { code: 'AGAINST', label: 'Contre' },
        { code: 'ABSTAIN', label: 'Abstention' }
      ]),
      choice('source', 'source', 'Saisi par', [
        { code: 'MANAGER', label: 'Gestionnaire' },
        { code: 'CO_OWNER', label: 'Copropriétaire' },
        { code: 'PROXY_HOLDER', label: 'Mandataire' }
      ]),
      text('cast_by_contact_id', 'castByContactId', 'Identifiant du votant'),
      member('cast_by_member_name', 'castByUserId', 'Collaborateur saisisseur'),
      moment('updated_at', 'updatedAt', 'Date du vote')
    ],
    relations: [
      many('resolution', 'syndic_resolutions', 'resolution_id'),
      onLot,
      many('voter', 'contacts', 'cast_by_contact_id')
    ]
  }),
  view({
    name: 'syndic_attendances',
    model: 'GMAttendance',
    label: 'Feuille de présence',
    description:
      'Présence de chaque lot à une assemblée : présent, représenté ou absent. N’additionner les tantièmes que par assemblée.',
    tenantPath: 'tenantId',
    columns: [
      id,
      ...meetingRef(),
      ...lotRef(),
      within(count('general_shares', 'lot.generalShares', 'Tantièmes du lot'), ['meeting_id']),
      choice('status', 'status', 'Présence', [
        { code: 'PRESENT', label: 'Présent' },
        { code: 'REPRESENTED', label: 'Représenté' },
        { code: 'ABSENT', label: 'Absent' }
      ]),
      choice('mode', 'mode', 'Mode', [
        { code: 'ONLINE', label: 'En ligne' },
        { code: 'IN_PERSON', label: 'Sur place' }
      ]),
      text('attendee_contact_id', 'attendeeContactId', 'Identifiant du participant'),
      text('representative_contact_id', 'representedByContactId', 'Identifiant du mandataire'),
      choice('recorded_by', 'recordedBy', 'Enregistré par', [
        { code: 'SELF', label: 'Le participant' },
        { code: 'MANAGER', label: 'Gestionnaire' }
      ])
    ],
    relations: [
      inMeeting,
      onLot,
      many('attendee', 'contacts', 'attendee_contact_id'),
      many('representative', 'contacts', 'representative_contact_id')
    ]
  }),
  view({
    name: 'syndic_proxies',
    model: 'GMProxy',
    label: 'Pouvoirs d’assemblée',
    description: 'Pouvoirs donnés par un copropriétaire à un mandataire pour une assemblée.',
    tenantPath: 'meeting.syndicate.tenantId',
    columns: [
      id,
      ...meetingRef(),
      text('grantor_contact_id', 'grantorContactId', 'Identifiant du mandant'),
      person('grantor_name', 'grantor', 'Mandant'),
      text('grantor_company', 'grantor.legalName', 'Société mandante'),
      text('representative_contact_id', 'representativeContactId', 'Identifiant du mandataire'),
      person('representative_name', 'representative', 'Mandataire'),
      text('representative_company', 'representative.legalName', 'Société mandataire'),
      moment('created_at', 'createdAt', 'Date du pouvoir')
    ],
    relations: [
      inMeeting,
      many('grantor', 'contacts', 'grantor_contact_id'),
      many('representative', 'contacts', 'representative_contact_id')
    ]
  }),
  view({
    name: 'syndic_providers',
    model: 'ServiceProvider',
    label: 'Prestataires de copropriété',
    description:
      'Annuaire des prestataires avec totaux facturé, payé et dû, factures non annulées de toutes les copropriétés actives.',
    tenantPath: 'tenantId',
    currency: XOF('Annuaire sans devise : factures en francs CFA.'),
    columns: [
      id,
      text('name', 'name', 'Nom'),
      text('specialty', 'specialty', 'Spécialité'),
      text('email', 'email', 'E-mail'),
      text('phone', 'phone', 'Téléphone'),
      moment('created_at', 'createdAt', 'Date de création'),
      { name: 'invoiced_amount', type: 'currency', label: 'Total facturé', compute: invoicedTotal },
      { name: 'paid_amount', type: 'currency', label: 'Montant payé', compute: paidTotal },
      // provider-invoices.ts:1022-1062 ; un paiement ne dépasse jamais le dû d'une facture.
      {
        name: 'outstanding_amount',
        type: 'currency',
        label: 'Reste dû',
        compute: { op: 'subtract', args: [invoicedTotal, paidTotal] }
      }
    ],
    relations: [
      children('contracts', 'syndic_contracts', 'provider_id'),
      children('invoices', 'syndic_provider_invoices', 'provider_id')
    ]
  }),
  view({
    name: 'syndic_contracts',
    totalFilters: ['status'],
    model: 'MaintenanceContract',
    label: 'Contrats de maintenance',
    description: 'Contrats avec les prestataires, expirés et résiliés compris.',
    tenantPath: 'syndicate.tenantId',
    currency: { field: 'currency' },
    columns: [
      id,
      ...syndicateRef(),
      text('provider_id', 'providerId', 'Identifiant du prestataire'),
      text('provider_name', 'provider.name', 'Prestataire'),
      text('nature', 'nature', 'Objet'),
      day('start_date', 'startDate', 'Date de début'),
      day('end_date', 'endDate', 'Date de fin'),
      choice('status', 'status', 'Statut', [
        { code: 'ACTIVE', label: 'Actif' },
        { code: 'EXPIRED', label: 'Expiré' },
        { code: 'TERMINATED', label: 'Résilié' }
      ]),
      money('annual_amount', 'annualAmount', 'Montant annuel'),
      averageOnly(count('renewal_alert_days', 'renewalAlertDays', 'Alerte de renouvellement (jours)'))
    ],
    relations: [inSyndicate, many('provider', 'syndic_providers', 'provider_id')]
  }),
  view({
    name: 'syndic_common_assets',
    model: 'CommonAreaAsset',
    label: 'Équipements communs',
    description: 'Équipements des parties communes et leurs dates d’entretien.',
    tenantPath: 'syndicate.tenantId',
    columns: [
      id,
      ...syndicateRef(),
      text('name', 'name', 'Nom'),
      text('category', 'category', 'Catégorie'),
      day('last_maintenance_date', 'lastMaintenanceDate', 'Dernier entretien'),
      day('next_maintenance_date', 'nextMaintenanceDate', 'Prochain entretien'),
      text('notes', 'notes', 'Notes')
    ],
    relations: [inSyndicate]
  }),
  view({
    name: 'syndic_documents',
    model: 'SyndicateDocument',
    label: 'Documents de copropriété',
    description: 'Titres, types et échéances des documents ; jamais les fichiers.',
    tenantPath: 'syndicate.tenantId',
    columns: [
      id,
      ...syndicateRef(),
      text('title', 'title', 'Titre'),
      choice('document_type', 'type', 'Type de document', [
        { code: 'REGULATION', label: 'Règlement de copropriété' },
        { code: 'GENERAL_MEETING_MINUTES', label: 'Procès-verbal d’assemblée' },
        { code: 'DIAGNOSTIC', label: 'Diagnostic' },
        { code: 'INSURANCE', label: 'Assurance' },
        { code: 'BUDGET', label: 'Budget' },
        { code: 'OTHER', label: 'Autre' }
      ]),
      day('expires_at', 'expiresAt', 'Date d’expiration'),
      flag('visible_to_co_owners', 'visibleToCoOwners', 'Visible par les copropriétaires'),
      moment('created_at', 'createdAt', 'Date d’ajout')
    ],
    relations: [inSyndicate]
  }),
  view({
    name: 'syndic_incidents',
    model: 'SyndicateIncident',
    label: 'Incidents de copropriété',
    description: 'Incidents signalés, leur urgence, leur état et le prestataire saisi.',
    tenantPath: 'syndicate.tenantId',
    columns: [
      id,
      ...syndicateRef(),
      text('lot_id', 'lotId', 'Identifiant du lot'),
      text('lot_number', 'lot.lotNumber', 'Numéro de lot'),
      text('asset_id', 'assetId', 'Identifiant de l’équipement'),
      text('asset_name', 'asset.name', 'Équipement'),
      text('reporter_contact_id', 'reportedByContactId', 'Identifiant du déclarant'),
      person('reporter_name', 'reportedByContact', 'Déclarant'),
      choice('incident_type', 'incidentType', 'Type d’incident', [
        { code: 'BREAKDOWN', label: 'Panne' },
        { code: 'LEAK', label: 'Fuite' },
        { code: 'VANDALISM', label: 'Vandalisme' },
        { code: 'SAFETY', label: 'Sécurité' },
        { code: 'OTHER', label: 'Autre' }
      ]),
      choice('urgency', 'urgency', 'Niveau d’urgence', [
        { code: 'LOW', label: 'Faible' },
        { code: 'MEDIUM', label: 'Moyenne' },
        { code: 'HIGH', label: 'Élevée' },
        { code: 'CRITICAL', label: 'Critique' }
      ]),
      choice('status', 'status', 'Statut', [
        { code: 'REPORTED', label: 'Signalé' },
        { code: 'ASSIGNED', label: 'Assigné' },
        { code: 'IN_PROGRESS', label: 'En cours' },
        { code: 'RESOLVED', label: 'Résolu' },
        { code: 'CLOSED', label: 'Clôturé' }
      ]),
      text('description', 'description', 'Description'),
      text('provider_id', 'providerId', 'Identifiant du prestataire'),
      text('provider_name', 'provider.name', 'Prestataire'),
      moment('reported_at', 'reportedAt', 'Date du signalement'),
      moment('resolved_at', 'resolvedAt', 'Date de résolution')
    ],
    relations: [
      inSyndicate,
      onLot,
      many('asset', 'syndic_common_assets', 'asset_id'),
      many('reporter', 'contacts', 'reporter_contact_id'),
      many('provider', 'syndic_providers', 'provider_id'),
      children('cost_imputations', 'syndic_incident_costs', 'incident_id')
    ]
  }),
  view({
    name: 'syndic_incident_costs',
    model: 'IncidentCostImputation',
    label: 'Coûts d’incidents imputés',
    description: 'Montants imputés pour un incident : budget, assurance, copropriétaire ou tiers.',
    tenantPath: 'incident.syndicate.tenantId',
    currency: { field: 'currency' },
    columns: [
      id,
      text('incident_id', 'incidentId', 'Identifiant de l’incident'),
      ...syndicateRef('incident.syndicateId', 'incident.syndicate'),
      choice('imputation_type', 'imputationType', 'Imputation', [
        { code: 'SYNDICATE_BUDGET', label: 'Budget de copropriété' },
        { code: 'INSURANCE', label: 'Assurance' },
        { code: 'LOT_OWNER', label: 'Propriétaire du lot' },
        { code: 'THIRD_PARTY', label: 'Tiers' }
      ]),
      money('amount', 'amount', 'Montant'),
      text('budget_line_id', 'budgetLineId', 'Identifiant du poste budgétaire'),
      text('lot_id', 'lotId', 'Identifiant du lot'),
      text('lot_number', 'lot.lotNumber', 'Numéro de lot'),
      text('contract_id', 'contractId', 'Identifiant du contrat'),
      text('notes', 'notes', 'Notes'),
      moment('created_at', 'createdAt', 'Date d’imputation')
    ],
    relations: [
      many('incident', 'syndic_incidents', 'incident_id'),
      many('budget_line', 'syndic_budget_lines', 'budget_line_id'),
      onLot,
      many('contract', 'syndic_contracts', 'contract_id')
    ]
  }),
  view({
    name: 'syndic_provider_invoices',
    totalFilters: ['status'],
    model: 'SyndicProviderInvoice',
    label: 'Factures prestataires',
    description:
      'Toutes les factures, annulées comprises (à exclure des totaux) ; reste dû et retards dans syndic_provider_open_invoices.',
    tenantPath: 'tenantId',
    currency: { field: 'currency' },
    columns: [
      ...invoiceColumns,
      moment('cancelled_at', 'cancelledAt', 'Date d’annulation'),
      text('cancel_reason', 'cancelReason', 'Motif d’annulation'),
      member('created_by_name', 'createdById', 'Enregistrée par')
    ],
    relations: [...invoiceRelations, children('payments', 'syndic_provider_payments', 'invoice_id')]
  }),
  view({
    name: 'syndic_provider_open_invoices',
    model: 'SyndicProviderInvoice',
    label: 'Factures prestataires non annulées',
    description:
      'Factures non annulées avec leur reste dû ; à utiliser pour ce que l’on doit aux prestataires. Le statut ne dit jamais le retard. Impayées : outstanding_amount > 0, payées en partie comprises ; en retard : outstanding_amount > 0 AND due_date <= CURRENT_DATE (échéance du jour comprise, comme l’écran).',
    tenantPath: 'tenantId',
    currency: { field: 'currency' },
    where: [{ field: 'status', op: 'ne', value: 'CANCELLED' }],
    columns: [
      ...invoiceColumns,
      {
        name: 'outstanding_amount',
        type: 'currency',
        label: 'Reste dû',
        compute: {
          op: 'greatest',
          args: [{ literal: 0 }, { op: 'subtract', args: [{ field: 'amountTTC' }, { field: 'amountPaid' }] }]
        }
      }
    ],
    relations: invoiceRelations
  }),
  view({
    name: 'syndic_provider_payments',
    totalFilters: [],
    model: 'SyndicProviderPayment',
    label: 'Paiements aux prestataires',
    description: 'Règlements de factures prestataires ; un paiement avec une date d’annulation ne compte pas.',
    tenantPath: 'tenantId',
    currency: { field: 'invoice.currency' },
    columns: [
      id,
      text('invoice_id', 'invoiceId', 'Identifiant de la facture'),
      text('invoice_number', 'invoice.number', 'Numéro de facture'),
      text('provider_name', 'invoice.provider.name', 'Prestataire'),
      ...syndicateRef('invoice.syndicateId', 'invoice.syndicate'),
      text('fund_id', 'fundId', 'Identifiant du fonds'),
      moment('paid_at', 'paidAt', 'Date de paiement'),
      choice('method', 'method', 'Mode de paiement', PAYMENT_METHODS),
      text('reference', 'reference', 'Référence'),
      money('amount', 'amount', 'Montant'),
      moment('cancelled_at', 'cancelledAt', 'Date d’annulation'),
      text('cancel_reason', 'cancelReason', 'Motif d’annulation'),
      member('created_by_name', 'createdById', 'Enregistré par')
    ],
    relations: [many('invoice', 'syndic_provider_invoices', 'invoice_id'), many('fund', 'syndic_funds', 'fund_id')]
  })
];

// @i18n-keys label description
export const syndicModule: DataModule = {
  key: 'syndic',
  entities,
  exclusions: {},
  pending: []
};
