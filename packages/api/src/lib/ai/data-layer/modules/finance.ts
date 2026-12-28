import { averageOnly, noTotal, perSnapshot, within } from '../types';
import type { DataChildLatest, DataColumn, DataEntity, DataFilter, DataModule, DataRelation } from '../types';

type Values = readonly { code: string; label: string }[];

const many = (name: string, view: string, localColumn: string): DataRelation => ({
  name,
  view,
  localColumn,
  remoteColumn: 'id',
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
const count = (name: string, field: string, label: string): DataColumn => ({ name, field, type: 'number', label });
const rate = (name: string, field: string, label: string): DataColumn => ({
  name,
  field,
  type: 'number',
  totals: 'AVERAGE_ONLY',
  label,
  notMoney: 'Pourcentage, pas un montant.'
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
const contactName = (name: string, via: string, label: string): DataColumn => ({
  name,
  compute: { op: 'concat', args: [{ field: `${via}.firstName` }, { field: `${via}.lastName` }] },
  type: 'string',
  label
});
const id = text('id', 'id', 'Identifiant');
const xof = (reason: string) => ({ fixed: 'XOF', reason }) as const;
const NO_CURRENCY = 'Montants tenus en francs CFA : le modèle ne porte pas de devise.';

const PAYMENT_METHODS: Values = [
  { code: 'CASH', label: 'Espèces' },
  { code: 'BANK_TRANSFER', label: 'Virement' },
  { code: 'CHECK', label: 'Chèque' },
  { code: 'MOBILE_MONEY', label: 'Mobile money' },
  { code: 'CARD', label: 'Carte bancaire' },
  { code: 'OTHER', label: 'Autre' }
];
const PIECE_STATUSES: Values = [
  { code: 'DRAFT', label: 'Brouillon' },
  { code: 'VALIDATED', label: 'Validée' },
  { code: 'VOIDED', label: 'Annulée' }
];
const TREASURY_STATUSES: Values = [
  { code: 'VALIDATED', label: 'Validé' },
  { code: 'VOIDED', label: 'Annulé' }
];
const FEE_MODES: Values = [
  { code: 'PERCENT', label: 'Pourcentage' },
  { code: 'FIXED', label: 'Forfait' }
];
const FEE_BASES: Values = [
  { code: 'RENT_ONLY', label: 'Loyer seul' },
  { code: 'ALL_COLLECTED', label: 'Tout l’encaissé' }
];
const THIRD_PARTY_KINDS: Values = [
  { code: 'TENANT', label: 'Locataire' },
  { code: 'SUPPLIER', label: 'Fournisseur' },
  { code: 'LANDLORD', label: 'Bailleur de terrain' },
  { code: 'CONTRACTOR', label: 'Tâcheron' },
  { code: 'PARTNER', label: 'Associé' },
  { code: 'EMPLOYEE', label: 'Employé' },
  { code: 'OWNER', label: 'Propriétaire' }
];
const MOVEMENT_TYPES: Values = [
  { code: 'INSTALLMENT', label: 'Échéance' },
  { code: 'PAYMENT', label: 'Paiement' },
  { code: 'ADVANCE_RECEIVED', label: 'Avance reçue' },
  { code: 'ADVANCE_APPLIED', label: 'Avance imputée' },
  { code: 'PENALTY', label: 'Pénalité' },
  { code: 'WAIVER', label: 'Remise' },
  { code: 'ADJUSTMENT', label: 'Ajustement' },
  { code: 'OPENING_BALANCE', label: 'Solde d’ouverture' },
  { code: 'VOID', label: 'Annulation' },
  { code: 'RENT_COLLECTED', label: 'Loyer encaissé' },
  { code: 'MANAGEMENT_FEE', label: 'Honoraires de gestion' },
  { code: 'MANAGEMENT_FEE_VAT', label: 'TVA sur honoraires' },
  { code: 'EXPENSE', label: 'Dépense' },
  { code: 'PAYOUT', label: 'Reversement' },
  { code: 'WITHHOLDING_TAX', label: 'Retenue à la source' },
  { code: 'DEPOSIT_RETAINED', label: 'Dépôt de garantie retenu' }
];
const STATEMENT_STATUSES: Values = [
  { code: 'DRAFT', label: 'Brouillon' },
  { code: 'SENT', label: 'Envoyé' },
  { code: 'PAID', label: 'Réglé' }
];
const SOURCE_TYPES: Values = [
  { code: 'CHARGE_PAYMENT', label: 'Paiement de charges' },
  { code: 'MANUAL', label: 'Saisie manuelle' },
  { code: 'PENALTY', label: 'Pénalité' },
  { code: 'FUND', label: 'Fonds' },
  { code: 'SUPPLIER_INVOICE', label: 'Facture fournisseur' },
  { code: 'SUPPLIER_PAYMENT', label: 'Règlement fournisseur' },
  { code: 'CASH_VOUCHER', label: 'Pièce de caisse' },
  { code: 'VOID', label: 'Annulation' },
  { code: 'LAND_LEASE_PAYMENT', label: 'Paiement de bail de terrain' },
  { code: 'LAND_LEASE_ACCRUAL', label: 'Loyer de terrain constaté' },
  { code: 'SALARY_NOTE', label: 'Note de salaire' },
  { code: 'SALARY_PAYMENT', label: 'Paiement de salaire' },
  { code: 'PROGRESS_STATEMENT', label: 'Situation de travaux' },
  { code: 'CONTRACTOR_PAYMENT', label: 'Paiement de tâcheron' },
  { code: 'RETENTION_HELD', label: 'Retenue de garantie' },
  { code: 'RETENTION_RELEASED', label: 'Retenue libérée' },
  { code: 'STOCK_RECEIPT', label: 'Réception de stock' },
  { code: 'STOCK_ISSUE', label: 'Sortie de stock' },
  { code: 'STOCK_ADJUSTMENT', label: 'Ajustement de stock' },
  { code: 'STOCK_SUPPLIER_RETURN', label: 'Retour fournisseur' },
  { code: 'STOCK_SCRAP', label: 'Mise au rebut' },
  { code: 'OWNER_RENT_COLLECTED', label: 'Loyer encaissé pour un propriétaire' },
  { code: 'OWNER_MANAGEMENT_FEE', label: 'Honoraires sur un propriétaire' },
  { code: 'OWNER_EXPENSE', label: 'Dépense pour un propriétaire' },
  { code: 'OWNER_PAYOUT', label: 'Reversement au propriétaire' },
  { code: 'CASH_SESSION_DIFFERENCE', label: 'Écart de caisse' },
  { code: 'OWNER_UNALLOCATED', label: 'Fonds propriétaire non affectés' },
  { code: 'OWNER_AUX_REALLOC', label: 'Reclassement de compte propriétaire' },
  { code: 'OWNER_WITHHOLDING', label: 'Retenue à la source sur loyer' },
  { code: 'OWNER_DEPOSIT', label: 'Dépôt de garantie de mandant' },
  { code: 'TREASURY_TRANSFER', label: 'Virement de trésorerie' },
  { code: 'TAX_REMITTANCE', label: 'Reversement d’impôt' },
  { code: 'SALE_COMMISSION_PAYMENT', label: 'Paiement de commission de vente' },
  { code: 'PROVIDER_INVOICE', label: 'Facture de prestataire' },
  { code: 'PROVIDER_PAYMENT', label: 'Règlement de prestataire' }
];

const CORE_ACCOUNTS = { feature: 'CORE', permissions: ['FINANCE_ACCOUNTS_READ'] } as const;
const SITE_ACCOUNTS = { feature: 'CONSTRUCTION', permissions: ['FINANCE_ACCOUNTS_READ'] } as const;

/** Dernier reversement non annulé, même ordre que `listOwnerAccounts` (lib/owner-account/service.ts). */
const lastPayout = (field: string): DataChildLatest => ({
  op: 'latestOf',
  relation: 'tenantClient.ownerPayouts',
  field,
  orderBy: ['paidAt', 'createdAt', 'year', 'sequence'],
  where: [{ field: 'status', op: 'eq', value: 'VALIDATED' }],
  currencyReason: 'Un reversement solde le compte du propriétaire, dans la devise de ce compte.'
});
const LAST_PAYOUT: readonly DataColumn[] = [
  { name: 'last_payout_on', type: 'date', label: 'Date du dernier reversement', compute: lastPayout('paidAt') },
  {
    name: 'last_payout_amount',
    type: 'currency',
    label: 'Montant du dernier reversement',
    compute: lastPayout('amount')
  }
];

/** Comptes de tiers : les comptes de propriétaires (gestion pour autrui) ont leur propre vue. */
/** Les comptes des propriétaires ne mêlent pas de types : la vue n'en contient qu'un. */
const byKind = (column: DataColumn, owner: boolean): DataColumn => (owner ? column : within(column, ['kind']));

const thirdPartyAccounts = (name: string, label: string, description: string, owner: boolean): DataEntity => ({
  name,
  model: 'ThirdPartyAccount',
  label,
  description,
  tenantPath: 'tenantId',
  ...(owner ? { freshness: 'OWNER_ACCOUNTS' as const } : {}),
  feature: owner ? 'RENTAL' : 'CORE',
  permissions: ['FINANCE_ACCOUNTS_READ'],
  ...(owner ? { thirdPartyManagement: true as const } : {}),
  currency: { field: 'currency' },
  where: [{ field: 'kind', op: owner ? 'eq' : 'ne', value: 'OWNER' }],
  columns: [
    id,
    choice('kind', 'kind', 'Type de tiers', THIRD_PARTY_KINDS),
    text('label', 'label', 'Tiers'),
    text('client_id', 'tenantClientId', 'Identifiant du client'),
    byKind(money('balance', 'balance', 'Solde'), owner),
    {
      name: 'last_movement_on',
      type: 'date',
      label: 'Date du dernier mouvement',
      compute: {
        op: 'latestOf',
        relation: 'movements',
        field: 'movementDate',
        orderBy: ['movementDate', 'createdAt'],
        where: [{ field: 'account.kind', op: owner ? 'eq' : 'ne', value: 'OWNER' }]
      }
    },
    ...(owner ? LAST_PAYOUT : []),
    flag('is_active', 'isActive', 'Actif')
  ],
  relations: [
    many('client', 'clients', 'client_id'),
    children('movements', owner ? 'owner_account_movements' : 'third_party_movements', 'account_id'),
    ...(owner ? [] : [children('retentions', 'retention_guarantees', 'third_party_account_id')])
  ]
});

const thirdPartyMovements = (name: string, label: string, description: string, owner: boolean): DataEntity => ({
  name,
  model: 'ThirdPartyMovement',
  label,
  description,
  tenantPath: 'tenantId',
  ...(owner ? { freshness: 'OWNER_ACCOUNTS' as const } : {}),
  feature: owner ? 'RENTAL' : 'CORE',
  permissions: ['FINANCE_ACCOUNTS_READ'],
  ...(owner ? { thirdPartyManagement: true as const } : {}),
  currency: { field: 'account.currency' },
  where: [{ field: 'account.kind', op: owner ? 'eq' : 'ne', value: 'OWNER' }],
  columns: [
    id,
    text('account_id', 'accountId', 'Identifiant du compte'),
    text('account_label', 'account.label', 'Tiers'),
    choice('kind', 'account.kind', 'Type de tiers', THIRD_PARTY_KINDS),
    day('moved_on', 'movementDate', 'Date du mouvement'),
    choice('type', 'type', 'Nature', MOVEMENT_TYPES),
    text('label', 'label', 'Libellé'),
    byKind(money('debit', 'debit', 'Débit'), owner),
    byKind(money('credit', 'credit', 'Crédit'), owner),
    noTotal(money('balance_after', 'balanceAfter', 'Solde après mouvement')),
    text('lease_id', 'leaseId', 'Identifiant du bail'),
    text('lease_number', 'lease.lease_number', 'Numéro de bail')
  ],
  relations: [
    many('account', owner ? 'owner_accounts' : 'third_party_accounts', 'account_id'),
    many('lease', 'rental_leases', 'lease_id')
  ]
});

/** Comptabilité : la tenue de l'agence (OPERATIONS) et celle des copropriétés (SYNDICATE) ont des droits distincts. */
function accounting(syndic: boolean): DataEntity[] {
  const scope = syndic ? 'SYNDICATE' : 'OPERATIONS';
  const access = syndic
    ? ({ feature: 'SYNDIC', permissions: ['SYNDIC_VIEW'] } as const)
    : ({ feature: 'CORE', permissions: ['FINANCE_REPORTS_READ'] } as const);
  const prefix = syndic ? 'syndic_' : '';
  const accounts = syndic ? 'syndic_chart_accounts' : 'accounting_accounts';
  const journals = syndic ? 'syndic_journals' : 'accounting_journals';
  const entries = `${prefix}journal_entries`;
  const lines = `${prefix}journal_entry_lines`;
  const of = syndic ? ' de copropriété' : ' de l’agence';
  const syndicate = (via: string): DataColumn[] =>
    syndic
      ? [
          text('syndicate_id', `${via}syndicateId`, 'Identifiant de la copropriété'),
          text('syndicate_name', `${via}syndicate.name`, 'Copropriété')
        ]
      : [];

  const toSyndicate = syndic ? [many('syndicate', 'syndicates', 'syndicate_id')] : [];
  // L'écran de comptabilité d'une copropriété en liquidation répond « introuvable » (assertSyndicateTenantOwnership).
  const kept = (via = ''): DataFilter[] => [
    { field: `${via}scope`, op: 'eq', value: scope },
    ...(syndic ? [{ field: `${via}syndicate.status`, op: 'ne', value: 'IN_LIQUIDATION' } as const] : [])
  ];
  // `syncAllOwnerAccounts` n'écrit que dans la comptabilité de l'agence.
  const updated = syndic ? {} : ({ freshness: 'OWNER_ACCOUNTS' } as const);

  return [
    {
      name: accounts,
      model: 'ChartOfAccount',
      label: syndic ? 'Plan comptable de copropriété' : 'Plan comptable de l’agence',
      description: `Comptes du plan comptable${of} : numéro, intitulé, classe et type. Aucun solde : le sommer sur les lignes d’écriture.`,
      tenantPath: 'tenantId',
      ...access,
      where: kept(),
      columns: [
        id,
        ...syndicate(''),
        text('account_number', 'accountNumber', 'Numéro de compte'),
        text('account_name', 'accountName', 'Intitulé'),
        noTotal(count('account_class', 'accountClass', 'Classe')),
        choice('account_type', 'accountType', 'Type de compte', [
          { code: 'ASSET', label: 'Compte d’actif' },
          { code: 'LIABILITY', label: 'Passif' },
          { code: 'EQUITY', label: 'Capitaux propres' },
          { code: 'INCOME', label: 'Produit' },
          { code: 'EXPENSE', label: 'Charge' }
        ]),
        flag('is_auxiliary', 'isAuxiliary', 'Compte auxiliaire'),
        flag('is_active', 'isActive', 'Actif')
      ],
      relations: [...toSyndicate, children('lines', lines, 'account_id')]
    },
    {
      name: journals,
      model: 'AccountingJournal',
      label: syndic ? 'Journaux de copropriété' : 'Journaux comptables de l’agence',
      description: `Journaux comptables${of}, un par code et par exercice.`,
      tenantPath: 'tenantId',
      ...access,
      where: kept(),
      columns: [
        id,
        ...syndicate(''),
        text('code', 'code', 'Code'),
        text('label', 'label', 'Libellé'),
        choice('journal_type', 'journalType', 'Type de journal', [
          { code: 'GENERAL', label: 'Opérations diverses' },
          { code: 'BANK', label: 'Banque' },
          { code: 'CASH', label: 'Caisse' },
          { code: 'CHARGES', label: 'Charges' }
        ]),
        noTotal(count('fiscal_year', 'fiscalYear', 'Exercice'))
      ],
      relations: [...toSyndicate, children('entries', entries, 'journal_id')]
    },
    {
      name: entries,
      ...updated,
      model: 'JournalEntry',
      label: syndic ? 'Écritures de copropriété' : 'Écritures comptables de l’agence',
      description: `En-têtes d’écritures${of}, avec leur total (détail sur les lignes). Une annulation ajoute une écriture inverse et les deux se compensent ; le lien est porté tantôt par l’annulée, tantôt par l’inverse.`,
      tenantPath: 'tenantId',
      ...access,
      currency: xof(NO_CURRENCY),
      where: kept('journal.'),
      columns: [
        id,
        text('journal_id', 'journalId', 'Identifiant du journal'),
        text('journal_code', 'journal.code', 'Code du journal'),
        ...syndicate('journal.'),
        day('entry_date', 'entryDate', 'Date de l’écriture'),
        text('reference', 'reference', 'Référence'),
        text('description', 'description', 'Description'),
        choice('source_type', 'sourceType', 'Origine', SOURCE_TYPES),
        flag('is_locked', 'isLocked', 'Verrouillée'),
        text('void_linked_entry_id', 'voidedByEntryId', 'Identifiant de l’écriture liée par une annulation'),
        {
          name: 'total_debit',
          type: 'currency',
          label: 'Total au débit',
          compute: {
            op: 'sumOf',
            relation: 'lines',
            field: 'debit',
            where: kept('entry.journal.'),
            currencyReason: 'Écritures tenues en francs CFA.'
          }
        }
      ],
      relations: [...toSyndicate, many('journal', journals, 'journal_id'), children('lines', lines, 'entry_id')]
    },
    {
      name: lines,
      ...updated,
      model: 'JournalEntryLine',
      label: syndic ? 'Lignes d’écriture de copropriété' : 'Lignes d’écriture de l’agence',
      description: `Débits et crédits${of}, une ligne par compte mouvementé. Solde d’un compte = somme des débits moins somme des crédits ; ne pas additionner les deux colonnes.`,
      tenantPath: 'entry.tenantId',
      ...access,
      currency: xof(NO_CURRENCY),
      where: kept('entry.journal.'),
      columns: [
        id,
        text('entry_id', 'entryId', 'Identifiant de l’écriture'),
        day('entry_date', 'entry.entryDate', 'Date de l’écriture'),
        text('reference', 'entry.reference', 'Référence'),
        choice('source_type', 'entry.sourceType', 'Origine', SOURCE_TYPES),
        text('journal_code', 'entry.journal.code', 'Code du journal'),
        ...syndicate('entry.journal.'),
        text('account_id', 'accountId', 'Identifiant du compte'),
        text('account_number', 'account.accountNumber', 'Numéro de compte'),
        text('account_name', 'account.accountName', 'Intitulé du compte'),
        text('label', 'label', 'Libellé'),
        money('debit', 'debit', 'Débit'),
        money('credit', 'credit', 'Crédit'),
        flag('is_lettered', 'isLettered', 'Lettrée'),
        text('letter_ref', 'letterRef', 'Lettrage'),
        ...(syndic
          ? [text('lot_id', 'lotId', 'Identifiant du lot'), text('lot_number', 'lot.lotNumber', 'Numéro de lot')]
          : [
              text('third_party_account_id', 'thirdPartyAccountId', 'Identifiant du compte de tiers'),
              text('third_party_name', 'thirdParty.label', 'Tiers'),
              choice('funds_nature', 'fundsNature', 'Nature des fonds de mandant', [
                { code: 'CURRENT', label: 'Fonds courants' },
                { code: 'DEPOSIT', label: 'Dépôt de garantie' },
                { code: 'UNALLOCATED', label: 'Non affectés' }
              ])
            ])
      ],
      relations: [...toSyndicate, many('entry', entries, 'entry_id'), many('account', accounts, 'account_id')]
    }
  ];
}

const STATEMENT_TYPES = [
  { code: 'RENT_COLLECTED', label: 'Loyer encaissé' },
  { code: 'EXPENSE_DEDUCTED', label: 'Dépense déduite' },
  { code: 'MANAGEMENT_FEE', label: 'Honoraires de gestion' },
  { code: 'MANAGEMENT_FEE_VAT', label: 'TVA sur honoraires' },
  { code: 'ADVANCE', label: 'Avance' },
  { code: 'OTHER', label: 'Autre' }
] as const;
/** La nature `OTHER` mêle la retenue à la source (déduite) et le dépôt conservé (ajouté). */
const STATEMENT_NATURES = [
  ...STATEMENT_TYPES,
  { code: 'WITHHOLDING_TAX', label: 'Retenue à la source' },
  { code: 'DEPOSIT_RETAINED', label: 'Dépôt de garantie conservé' }
] as const;
/** Libellés écrits par lib/patrimoine/owner-statement-computation.ts. */
const withheld = { field: 'label', op: 'startsWith', value: 'Retenue à la source' } as const;
const depositKept = { field: 'label', op: 'startsWith', value: 'Dépôt de garantie conservé' } as const;

// @i18n-keys label description
export const financeModule: DataModule = {
  key: 'finance',
  entities: [
    {
      name: 'owner_management_terms',
      model: 'OwnerManagementTerms',
      label: 'Honoraires par mandant',
      description:
        'Conditions d’honoraires de gestion propres à un propriétaire. Un propriétaire absent suit le réglage de l’agence.',
      tenantPath: 'tenantId',
      feature: 'RENTAL',
      permissions: ['TENANT_SETTINGS_VIEW'],
      thirdPartyManagement: true,
      currency: xof(NO_CURRENCY),
      columns: [
        id,
        text('owner_client_id', 'ownerClientId', 'Identifiant du propriétaire'),
        {
          name: 'owner_name',
          type: 'string',
          label: 'Propriétaire',
          compute: { op: 'clientName', client: 'ownerClient' }
        },
        choice('fee_mode', 'managementFeeMode', 'Mode d’honoraires', FEE_MODES),
        rate('fee_rate_percent', 'managementFeeRate', 'Taux d’honoraires (%)'),
        averageOnly(money('fee_fixed_amount', 'managementFeeFixedAmount', 'Forfait par échéance')),
        choice('fee_base', 'managementFeeBase', 'Assiette', FEE_BASES)
      ],
      relations: [many('owner', 'clients', 'owner_client_id')]
    },
    {
      name: 'agent_commission_rates',
      model: 'AgentCommissionRate',
      label: 'Parts des gestionnaires',
      description: 'Part des honoraires de gestion revenant à chaque gestionnaire, en pourcentage.',
      tenantPath: 'tenantId',
      feature: 'RENTAL',
      permissions: ['TENANT_SETTINGS_VIEW'],
      thirdPartyManagement: true,
      columns: [
        id,
        text('agent_user_id', 'userId', 'Identifiant du gestionnaire'),
        member('agent_name', 'userId', 'Gestionnaire'),
        rate('share_percent', 'sharePercent', 'Part (%)')
      ]
    },
    {
      name: 'management_fees',
      model: 'ManagementFee',
      label: 'Honoraires de gestion',
      description:
        'Honoraires calculés sur chaque encaissement de loyer : montant hors taxe, TVA et part du gestionnaire. Le total facturé est honoraires plus TVA.',
      freshness: 'OWNER_ACCOUNTS',
      tenantPath: 'tenantId',
      feature: 'RENTAL',
      permissions: ['FINANCE_REPORTS_READ'],
      thirdPartyManagement: true,
      currency: xof(NO_CURRENCY),
      columns: [
        id,
        day('collected_on', 'collectedAt', 'Date d’encaissement'),
        text('lease_id', 'leaseId', 'Identifiant du bail'),
        text('lease_number', 'allocation.installment.lease.lease_number', 'Numéro de bail'),
        text('property_id', 'propertyId', 'Identifiant du bien'),
        text('property_reference', 'allocation.installment.lease.property.internalReference', 'Référence du bien'),
        text('owner_client_id', 'ownerClientId', 'Identifiant du propriétaire'),
        money('collected_amount', 'collectedAmount', 'Montant encaissé'),
        money('base_amount', 'baseAmount', 'Assiette'),
        choice('source', 'source', 'Condition appliquée', [
          { code: 'LEASE', label: 'Bail' },
          { code: 'OWNER', label: 'Propriétaire' },
          { code: 'AGENCY', label: 'Agence' }
        ]),
        choice('fee_mode', 'mode', 'Mode d’honoraires', FEE_MODES),
        rate('fee_rate_percent', 'rate', 'Taux d’honoraires (%)'),
        money('fee_amount', 'feeAmount', 'Honoraires hors taxe'),
        money('vat_amount', 'vatAmount', 'TVA'),
        member('agent_name', 'agentUserId', 'Gestionnaire'),
        money('agent_share_amount', 'agentShareAmount', 'Part du gestionnaire')
      ],
      relations: [many('lease', 'rental_leases', 'lease_id'), many('owner', 'clients', 'owner_client_id')]
    },
    {
      name: 'agency_finance_settings',
      model: 'AgencyFinanceSettings',
      label: 'Réglages financiers de l’agence',
      description:
        'Réglages enregistrés (une ligne au plus). SANS LIGNE, les valeurs par défaut s’appliquent : non assujettie à la TVA (taux 18 %), honoraires en pourcentage sur le loyer seul sans taux d’agence, pénalités au propriétaire, retenue à la source désactivée (particulier 12 %, société 15 %).',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['TENANT_SETTINGS_VIEW'],
      currency: xof(NO_CURRENCY),
      columns: [
        id,
        flag('vat_registered', 'vatRegistered', 'Assujettie à la TVA'),
        rate('vat_rate_percent', 'vatRate', 'Taux de TVA (%)'),
        text('taxpayer_number', 'taxpayerNumber', 'Numéro de compte contribuable'),
        choice('fee_mode', 'managementFeeMode', 'Mode d’honoraires', FEE_MODES),
        rate('fee_rate_percent', 'managementFeeRate', 'Taux d’honoraires (%)'),
        averageOnly(money('fee_fixed_amount', 'managementFeeFixedAmount', 'Forfait par échéance')),
        choice('fee_base', 'managementFeeBase', 'Assiette', FEE_BASES),
        choice('penalty_beneficiary', 'penaltyBeneficiary', 'Bénéficiaire des pénalités', [
          { code: 'OWNER', label: 'Propriétaire' },
          { code: 'AGENCY', label: 'Agence' }
        ]),
        flag('withholding_enabled', 'withholdingEnabled', 'Retenue à la source activée'),
        day('withholding_starts_on', 'withholdingStartsOn', 'Début de la retenue'),
        rate('withholding_rate_individual', 'withholdingRateIndividual', 'Taux de retenue, particulier (%)'),
        rate('withholding_rate_company', 'withholdingRateCompany', 'Taux de retenue, société (%)')
      ]
    },
    {
      name: 'owner_statements',
      totalFilters: ['status'],
      model: 'OwnerStatement',
      label: 'Relevés de gérance',
      description:
        'Relevé mensuel d’un propriétaire. Brouillon : pas définitif. Version de calcul inférieure à 4 et relevé non réglé : montants non fiables, à recalculer ; ne pas les additionner ni les citer sans le dire. total_arrears est le solde impayé cumulé depuis l’origine à la fin du mois : l’additionner entre propriétaires pour UN mois (period), jamais d’un mois à l’autre.',
      tenantPath: 'tenantId',
      feature: 'RENTAL',
      permissions: ['OWNER_STATEMENTS_VIEW'],
      thirdPartyManagement: true,
      currency: { field: 'currency' },
      snapshot: { columns: ['period'] },
      columns: [
        id,
        text('owner_contact_id', 'ownerContactId', 'Identifiant du contact propriétaire'),
        contactName('owner_name', 'owner', 'Propriétaire'),
        text('period', 'period', 'Période'),
        noTotal(count('computation_version', 'computationVersion', 'Version de calcul')),
        choice('status', 'status', 'Statut', STATEMENT_STATUSES),
        money('total_revenue', 'totalRevenue', 'Total des revenus'),
        money('total_expenses', 'totalExpenses', 'Total des dépenses'),
        money('net_amount', 'netAmount', 'Net à reverser'),
        money('total_rent_due', 'totalRentDue', 'Loyers appelés'),
        perSnapshot(money('total_arrears', 'totalArrears', 'Arriérés')),
        money('management_fees', 'totalManagementFees', 'Honoraires de gestion'),
        money('management_fees_vat', 'totalManagementFeesVat', 'TVA sur honoraires'),
        moment('sent_at', 'sentAt', 'Envoyé le'),
        moment('paid_at', 'paidAt', 'Réglé le')
      ],
      relations: [
        many('owner', 'contacts', 'owner_contact_id'),
        children('items', 'owner_statement_items', 'statement_id')
      ],
      recordPath: '/owner-statements/{id}'
    },
    {
      name: 'owner_statement_items',
      totalFilters: ['statement_status'],
      model: 'OwnerStatementItem',
      label: 'Lignes de relevé de gérance',
      description:
        'Détail d’un relevé par bien. Les montants sont tous positifs : amount ne s’additionne que par nature ; SUM(signed_amount) donne le net revenant au propriétaire. Filtrer statement_status : un relevé en brouillon n’est pas arrêté. Version de calcul inférieure à 4 et relevé non réglé : montants non fiables, à recalculer ; ne pas les additionner ni les citer sans le dire.',
      tenantPath: 'statement.tenantId',
      feature: 'RENTAL',
      permissions: ['OWNER_STATEMENTS_VIEW'],
      thirdPartyManagement: true,
      currency: { field: 'statement.currency' },
      columns: [
        id,
        text('statement_id', 'statementId', 'Identifiant du relevé'),
        text('period', 'statement.period', 'Période'),
        noTotal(count('computation_version', 'statement.computationVersion', 'Version de calcul')),
        choice('statement_status', 'statement.status', 'Statut du relevé', STATEMENT_STATUSES),
        text('property_id', 'propertyId', 'Identifiant du bien'),
        text('property_reference', 'property.internalReference', 'Référence du bien'),
        text('label', 'label', 'Libellé'),
        choice('type', 'type', 'Nature', STATEMENT_TYPES),
        {
          name: 'nature',
          type: 'enum',
          label: 'Nature détaillée',
          values: STATEMENT_NATURES,
          compute: {
            op: 'firstMatch',
            rules: [
              { when: [withheld], then: 'WITHHOLDING_TAX' },
              { when: [depositKept], then: 'DEPOSIT_RETAINED' },
              ...STATEMENT_TYPES.map(({ code }) => ({
                when: [{ field: 'type', op: 'eq' as const, value: code }] as const,
                then: code
              }))
            ]
          }
        },
        within(money('amount', 'amount', 'Montant'), ['nature'], 'signed_amount'),
        {
          name: 'signed_amount',
          type: 'currency',
          label: 'Effet sur le net du propriétaire',
          compute: {
            op: 'weighted',
            field: 'amount',
            rules: [
              { when: [{ field: 'type', op: 'eq', value: 'RENT_COLLECTED' }], times: 1 },
              {
                when: [{ field: 'type', op: 'in', values: ['MANAGEMENT_FEE', 'MANAGEMENT_FEE_VAT'] }],
                times: -1
              },
              { when: [{ field: 'type', op: 'in', values: ['EXPENSE_DEDUCTED', 'ADVANCE'] }], times: -1 },
              { when: [withheld], times: -1 },
              { when: [depositKept], times: 1 }
            ]
          }
        }
      ],
      relations: [many('statement', 'owner_statements', 'statement_id'), many('property', 'properties', 'property_id')]
    },
    {
      name: 'owner_payouts',
      totalFilters: ['status'],
      model: 'OwnerPayout',
      label: 'Reversements aux propriétaires',
      description: 'Sommes reversées aux propriétaires. Un reversement annulé reste listé : filtrer sur le statut.',
      tenantPath: 'tenantId',
      feature: 'RENTAL',
      permissions: ['FINANCE_ACCOUNTS_READ'],
      thirdPartyManagement: true,
      currency: xof(NO_CURRENCY),
      columns: [
        id,
        noTotal(count('year', 'year', 'Année')),
        noTotal(count('sequence', 'sequence', 'Numéro d’ordre')),
        text('owner_client_id', 'ownerClientId', 'Identifiant du propriétaire'),
        {
          name: 'owner_name',
          type: 'string',
          label: 'Propriétaire',
          compute: { op: 'clientName', client: 'ownerClient' }
        },
        text('account_id', 'accountId', 'Identifiant du compte'),
        day('paid_on', 'paidAt', 'Date du reversement'),
        money('amount', 'amount', 'Montant'),
        choice('method', 'method', 'Mode de paiement', PAYMENT_METHODS),
        text('reference', 'reference', 'Référence'),
        text('notes', 'notes', 'Notes'),
        text('statement_id', 'statementId', 'Identifiant du relevé réglé'),
        choice('status', 'status', 'Statut', TREASURY_STATUSES),
        text('void_reason', 'voidReason', 'Motif d’annulation'),
        moment('voided_at', 'voidedAt', 'Annulé le')
      ],
      relations: [
        many('owner', 'clients', 'owner_client_id'),
        many('account', 'owner_accounts', 'account_id'),
        many('statement', 'owner_statements', 'statement_id')
      ]
    },
    thirdPartyAccounts(
      'third_party_accounts',
      'Comptes de tiers',
      'Comptes de tiers hors propriétaires. Le sens du solde dépend du type. Locataire : positif = le locataire doit à l’agence. Fournisseur, employé, bailleur, tâcheron, associé : positif = l’AGENCE doit au tiers ; négatif = acompte ou avance versé. Ne jamais additionner des types différents.',
      false
    ),
    thirdPartyMovements(
      'third_party_movements',
      'Mouvements de comptes de tiers',
      'Relevé des comptes de tiers hors propriétaires. Débit = facturé ou dû (augmente le solde), crédit = réglé (le diminue). Locataire : solde positif = il doit à l’agence. Fournisseur, employé, bailleur, tâcheron, associé : solde positif = l’agence doit au tiers, négatif = avance versée.',
      false
    ),
    thirdPartyAccounts(
      'owner_accounts',
      'Comptes des propriétaires',
      'Compte courant de chaque propriétaire mandant. Solde négatif : l’agence doit cette somme au propriétaire.',
      true
    ),
    thirdPartyMovements(
      'owner_account_movements',
      'Mouvements des comptes propriétaires',
      'Relevé des comptes propriétaires : un crédit (loyer encaissé) augmente ce que l’agence doit, un débit (honoraires, reversement) le réduit.',
      true
    ),
    {
      name: 'voided_documents',
      model: 'VoidDocument',
      label: 'Pièces annulées',
      description:
        'Annulations de factures, règlements fournisseurs et pièces de caisse. Une pièce présente ici ne compte plus, même si elle porte une date de validation.',
      tenantPath: 'tenantId',
      ...CORE_ACCOUNTS,
      columns: [
        id,
        choice('document_type', 'documentType', 'Type de pièce', [
          { code: 'SUPPLIER_INVOICE', label: 'Facture fournisseur' },
          { code: 'SUPPLIER_PAYMENT', label: 'Règlement fournisseur' },
          { code: 'CASH_VOUCHER', label: 'Pièce de caisse' }
        ]),
        text('document_id', 'documentId', 'Identifiant de la pièce'),
        text('reason', 'reason', 'Motif'),
        moment('voided_at', 'voidedAt', 'Annulée le'),
        member('voided_by_name', 'voidedByUserId', 'Annulée par')
      ]
    },
    {
      name: 'suppliers',
      model: 'Supplier',
      label: 'Fournisseurs',
      description:
        'Fournisseurs de l’agence et solde de leur compte. Solde positif : l’agence doit au fournisseur ; négatif : acompte versé. Utiliser « Dû par l’agence » et « Avance versée ».',
      tenantPath: 'tenantId',
      ...CORE_ACCOUNTS,
      currency: { field: 'thirdPartyAccount.currency' },
      columns: [
        id,
        text('name', 'name', 'Fournisseur'),
        choice('kind', 'kind', 'Type', [
          { code: 'MATERIALS', label: 'Matériaux' },
          { code: 'SERVICES', label: 'Services' },
          { code: 'MIXED', label: 'Mixte' }
        ]),
        text('contact_name', 'contactName', 'Interlocuteur'),
        text('contact_phone', 'contactPhone', 'Téléphone'),
        text('contact_email', 'contactEmail', 'E-mail'),
        text('account_id', 'thirdPartyAccountId', 'Identifiant du compte'),
        money('balance', 'thirdPartyAccount.balance', 'Solde'),
        {
          name: 'agency_owes',
          type: 'currency',
          label: 'Dû par l’agence',
          compute: { op: 'greatest', args: [{ literal: 0 }, { field: 'thirdPartyAccount.balance' }] }
        },
        {
          name: 'advance_paid',
          type: 'currency',
          label: 'Avance versée par l’agence',
          compute: {
            op: 'greatest',
            args: [{ literal: 0 }, { op: 'subtract', args: [{ literal: 0 }, { field: 'thirdPartyAccount.balance' }] }]
          }
        },
        flag('is_active', 'isActive', 'Actif')
      ],
      relations: [
        many('account', 'third_party_accounts', 'account_id'),
        children('invoices', 'supplier_invoices', 'supplier_id'),
        children('payments', 'supplier_payments', 'supplier_id'),
        children('purchase_orders', 'purchase_orders', 'supplier_id')
      ]
    },
    {
      name: 'supplier_invoices',
      totalFilters: ['status'],
      model: 'SupplierInvoice',
      label: 'Factures fournisseurs',
      description:
        "Factures reçues (i), sans date d’échéance : aucune n’est « en retard ». Seules les VALIDÉES sont des dettes : impayées = status = 'VALIDATED' et reste dû > 0 (retenue déduite, voir ci-dessous), réglées en partie comprises. outstanding_before_retention retranche les règlements validés non annulés, PAS la retenue de garantie encore détenue, que l’écran retranche : ce n’est donc pas le reste à payer. Reste dû de l’écran : LEFT JOIN (SELECT source_id, currency, SUM(amount) AS held FROM retention_guarantees WHERE source_type = 'SUPPLIER_INVOICE' AND status = 'HELD' GROUP BY source_id, currency) r ON r.source_id = i.id AND r.currency = i.currency, puis i.outstanding_before_retention - COALESCE(r.held, 0), jamais sous 0.",
      tenantPath: 'tenantId',
      ...CORE_ACCOUNTS,
      currency: { field: 'currency' },
      columns: [
        id,
        text('reference', 'reference', 'Référence'),
        text('supplier_id', 'supplierId', 'Identifiant du fournisseur'),
        text('supplier_name', 'supplier.name', 'Fournisseur'),
        text('site_id', 'siteId', 'Identifiant du chantier'),
        text('site_name', 'site.name', 'Chantier'),
        text('purchase_order_id', 'purchaseOrderId', 'Identifiant du bon de commande'),
        day('invoice_date', 'invoiceDate', 'Date de facture'),
        money('amount', 'amount', 'Montant'),
        {
          name: 'paid_amount',
          type: 'currency',
          label: 'Total réglé',
          compute: {
            op: 'sumOf',
            relation: 'paymentAllocations',
            field: 'amount',
            where: [
              { field: 'payment.validatedAt', op: 'isNotNull' },
              { op: 'notExists', relation: 'payment.journalEntry.voidsEntries' }
            ],
            currencyReason: 'Un règlement est dans la devise de la facture qu’il solde.'
          }
        },
        {
          name: 'outstanding_before_retention',
          type: 'currency',
          label: 'Reste dû avant retenue de garantie',
          compute: {
            op: 'greatest',
            args: [
              { literal: 0 },
              {
                op: 'subtract',
                args: [
                  { field: 'amount' },
                  {
                    op: 'sumOf',
                    relation: 'paymentAllocations',
                    field: 'amount',
                    where: [
                      { field: 'payment.validatedAt', op: 'isNotNull' },
                      { op: 'notExists', relation: 'payment.journalEntry.voidsEntries' }
                    ],
                    currencyReason: 'Un règlement est dans la devise de la facture qu’il solde.'
                  }
                ]
              }
            ]
          }
        },
        choice('status', 'status', 'Statut', PIECE_STATUSES),
        moment('validated_at', 'validatedAt', 'Validée le'),
        member('created_by_name', 'createdByUserId', 'Saisie par')
      ],
      relations: [
        many('supplier', 'suppliers', 'supplier_id'),
        children('lines', 'supplier_invoice_lines', 'invoice_id'),
        children('allocations', 'supplier_payment_allocations', 'invoice_id'),
        many('site', 'construction_sites', 'site_id'),
        many('purchase_order', 'purchase_orders', 'purchase_order_id'),
        children('retentions', 'retention_guarantees', 'source_id')
      ]
    },
    {
      name: 'supplier_invoice_lines',
      totalFilters: ['invoice_status'],
      model: 'SupplierInvoiceLine',
      label: 'Lignes de factures fournisseurs',
      description: 'Détail des factures, brouillons et annulées compris : filtrer sur le statut de la facture.',
      tenantPath: 'invoice.tenantId',
      ...CORE_ACCOUNTS,
      currency: { field: 'invoice.currency' },
      columns: [
        id,
        text('invoice_id', 'invoiceId', 'Identifiant de la facture'),
        text('invoice_reference', 'invoice.reference', 'Référence de la facture'),
        text('supplier_name', 'invoice.supplier.name', 'Fournisseur'),
        choice('invoice_status', 'invoice.status', 'Statut de la facture', PIECE_STATUSES),
        day('invoice_date', 'invoice.invoiceDate', 'Date de facture'),
        text('label', 'label', 'Désignation'),
        within(count('quantity', 'quantity', 'Quantité'), ['label']),
        averageOnly(money('unit_price', 'unitPrice', 'Prix unitaire')),
        money('amount', 'amount', 'Montant')
      ],
      relations: [many('invoice', 'supplier_invoices', 'invoice_id')]
    },
    {
      name: 'supplier_payments',
      totalFilters: [],
      model: 'SupplierPayment',
      label: 'Règlements fournisseurs',
      description:
        'Règlements faits aux fournisseurs. Sans date de validation c’est un brouillon ; un règlement présent dans les pièces annulées ne compte plus.',
      tenantPath: 'tenantId',
      ...CORE_ACCOUNTS,
      currency: { field: 'currency' },
      columns: [
        id,
        text('supplier_id', 'supplierId', 'Identifiant du fournisseur'),
        text('supplier_name', 'supplier.name', 'Fournisseur'),
        day('paid_on', 'paymentDate', 'Date du règlement'),
        money('amount', 'amount', 'Montant'),
        {
          name: 'allocated_amount',
          type: 'currency',
          label: 'Montant affecté aux factures',
          compute: {
            op: 'sumOf',
            relation: 'allocations',
            field: 'amount',
            currencyReason: 'Une affectation est dans la devise de son règlement.'
          }
        },
        {
          name: 'method',
          type: 'enum',
          label: 'Mode de paiement',
          values: PAYMENT_METHODS,
          compute: { op: 'before', field: 'method', separator: '@' }
        },
        moment('validated_at', 'validatedAt', 'Validé le'),
        member('created_by_name', 'createdByUserId', 'Saisi par')
      ],
      relations: [
        many('supplier', 'suppliers', 'supplier_id'),
        children('allocations', 'supplier_payment_allocations', 'payment_id'),
        children('voids', 'voided_documents', 'document_id')
      ]
    },
    {
      name: 'supplier_payment_allocations',
      totalFilters: [],
      model: 'SupplierPaymentAllocation',
      label: 'Affectations de règlements fournisseurs',
      description:
        'Part d’un règlement affectée à une facture. Ne compter que les règlements validés et absents des pièces annulées.',
      tenantPath: 'invoice.tenantId',
      ...CORE_ACCOUNTS,
      currency: { field: 'invoice.currency' },
      columns: [
        id,
        text('payment_id', 'paymentId', 'Identifiant du règlement'),
        text('invoice_id', 'invoiceId', 'Identifiant de la facture'),
        text('invoice_reference', 'invoice.reference', 'Référence de la facture'),
        text('supplier_name', 'invoice.supplier.name', 'Fournisseur'),
        day('paid_on', 'payment.paymentDate', 'Date du règlement'),
        moment('payment_validated_at', 'payment.validatedAt', 'Règlement validé le'),
        money('amount', 'amount', 'Montant affecté')
      ],
      relations: [
        many('payment', 'supplier_payments', 'payment_id'),
        many('invoice', 'supplier_invoices', 'invoice_id')
      ]
    },
    {
      name: 'cost_categories',
      model: 'CostCategory',
      label: 'Postes de dépense',
      description: 'Postes de dépense de l’agence et compte de charge rattaché.',
      tenantPath: 'tenantId',
      ...CORE_ACCOUNTS,
      columns: [
        id,
        text('label', 'label', 'Poste'),
        noTotal(count('position', 'position', 'Ordre d’affichage')),
        flag('is_active', 'isActive', 'Actif'),
        text('account_number', 'chartOfAccount.accountNumber', 'Compte de charge')
      ],
      relations: [children('allocations', 'cost_allocations', 'cost_category_id')]
    },
    {
      name: 'cost_allocations',
      totalFilters: [],
      model: 'CostAllocation',
      label: 'Imputations de coûts de chantier',
      description:
        'Coûts imputés aux chantiers par poste. Ne compter que les lignes validées (date de validation présente) et non annulées (date d’annulation vide).',
      tenantPath: 'tenantId',
      ...SITE_ACCOUNTS,
      currency: xof(NO_CURRENCY),
      columns: [
        id,
        text('site_id', 'siteId', 'Identifiant du chantier'),
        text('site_name', 'site.name', 'Chantier'),
        text('cost_category_id', 'costCategoryId', 'Identifiant du poste'),
        text('cost_category', 'costCategory.label', 'Poste'),
        choice('source_type', 'sourceType', 'Origine', [
          { code: 'SUPPLIER_INVOICE', label: 'Facture fournisseur' },
          { code: 'CASH_VOUCHER', label: 'Pièce de caisse' },
          { code: 'STOCK_ISSUE', label: 'Sortie de stock' },
          { code: 'PROGRESS_STATEMENT', label: 'Situation de travaux' },
          { code: 'SALARY_NOTE', label: 'Note de salaire' },
          { code: 'LAND_LEASE_ACCRUAL', label: 'Loyer de terrain constaté' }
        ]),
        text('source_id', 'sourceId', 'Identifiant de la pièce'),
        money('amount', 'amount', 'Montant'),
        moment('validated_at', 'validatedAt', 'Validée le'),
        moment('voided_at', 'voidedAt', 'Annulée le')
      ],
      relations: [
        many('cost_category', 'cost_categories', 'cost_category_id'),
        many('site', 'construction_sites', 'site_id')
      ]
    },
    {
      name: 'cash_vouchers',
      totalFilters: [],
      model: 'CashVoucher',
      label: 'Pièces de caisse de chantier',
      description:
        'Dépenses de chantier payées en caisse. Sans date de validation c’est un brouillon sans numéro ; une pièce présente dans les pièces annulées ne compte plus.',
      tenantPath: 'tenantId',
      ...SITE_ACCOUNTS,
      currency: { field: 'currency' },
      columns: [
        id,
        noTotal(count('voucher_year', 'voucherYear', 'Année')),
        noTotal(count('voucher_number', 'voucherNumber', 'Numéro de pièce')),
        text('site_id', 'siteId', 'Identifiant du chantier'),
        text('site_name', 'site.name', 'Chantier'),
        text('cost_category', 'costCategory.label', 'Poste'),
        text('beneficiary_name', 'beneficiaryName', 'Bénéficiaire'),
        text('reason', 'reason', 'Motif'),
        day('voucher_date', 'voucherDate', 'Date de la pièce'),
        money('amount', 'amount', 'Montant'),
        moment('validated_at', 'validatedAt', 'Validée le'),
        member('created_by_name', 'createdByUserId', 'Saisie par')
      ],
      relations: [many('site', 'construction_sites', 'site_id'), children('voids', 'voided_documents', 'document_id')]
    },
    {
      name: 'land_leases',
      model: 'LandLease',
      label: 'Baux de terrain',
      description:
        "Terrains pris à bail : bailleur, loyer annuel et solde de son compte. Solde positif : l’agence doit au bailleur ; négatif : loyer payé d’avance. Le compte est celui du bailleur, commun à tous ses baux : solde, dû et avance ne s’additionnent pas ici. Total dû aux bailleurs : SUM(balance) sur third_party_accounts avec kind = 'LANDLORD' AND balance > 0 ; avances : balance < 0.",
      tenantPath: 'tenantId',
      ...SITE_ACCOUNTS,
      currency: { field: 'currency' },
      columns: [
        id,
        text('land_label', 'landLabel', 'Terrain'),
        text('landlord_name', 'landlordName', 'Bailleur'),
        text('account_id', 'landlordAccountId', 'Identifiant du compte'),
        noTotal(money('account_balance', 'landlordAccount.balance', 'Solde du bailleur')),
        {
          name: 'agency_owes',
          type: 'currency',
          totals: 'NEVER',
          label: 'Dû par l’agence',
          compute: { op: 'greatest', args: [{ literal: 0 }, { field: 'landlordAccount.balance' }] }
        },
        {
          name: 'advance_paid',
          type: 'currency',
          totals: 'NEVER',
          label: 'Avance versée par l’agence',
          compute: {
            op: 'greatest',
            args: [{ literal: 0 }, { op: 'subtract', args: [{ literal: 0 }, { field: 'landlordAccount.balance' }] }]
          }
        },
        money('annual_amount', 'annualAmount', 'Loyer annuel'),
        {
          name: 'total_paid',
          type: 'currency',
          label: 'Total payé',
          compute: {
            op: 'sumOf',
            relation: 'payments',
            field: 'amount',
            where: [{ field: 'validatedAt', op: 'isNotNull' }],
            currencyReason: 'Les paiements sont dans la devise du bail.'
          }
        },
        {
          name: 'total_accrued',
          type: 'currency',
          label: 'Loyer consommé',
          compute: {
            op: 'sumOf',
            relation: 'accruals',
            field: 'amount',
            currencyReason: 'Les constatations sont dans la devise du bail.'
          }
        },
        text('cost_category', 'costCategory.label', 'Poste de dépense'),
        day('start_date', 'startDate', 'Date de début'),
        day('end_date', 'endDate', 'Date de fin'),
        flag('is_active', 'isActive', 'Actif')
      ],
      relations: [
        children('payments', 'land_lease_payments', 'land_lease_id'),
        children('accruals', 'land_lease_accruals', 'land_lease_id'),
        children('sites', 'construction_sites', 'land_lease_id')
      ]
    },
    {
      name: 'land_lease_payments',
      totalFilters: [],
      model: 'LandLeasePayment',
      label: 'Paiements de baux de terrain',
      description: 'Paiements au bailleur, avec la période couverte. Sans date de validation c’est un brouillon.',
      tenantPath: 'tenantId',
      ...SITE_ACCOUNTS,
      currency: { field: 'currency' },
      columns: [
        id,
        text('land_lease_id', 'landLeaseId', 'Identifiant du bail de terrain'),
        text('land_label', 'landLease.landLabel', 'Terrain'),
        text('landlord_name', 'landLease.landlordName', 'Bailleur'),
        day('paid_on', 'paymentDate', 'Date du paiement'),
        money('amount', 'amount', 'Montant'),
        day('coverage_start', 'coverageStartDate', 'Début de la période couverte'),
        day('coverage_end', 'coverageEndDate', 'Fin de la période couverte'),
        moment('validated_at', 'validatedAt', 'Validé le')
      ],
      relations: [many('land_lease', 'land_leases', 'land_lease_id')]
    },
    {
      name: 'land_lease_accruals',
      model: 'LandLeaseAccrual',
      label: 'Loyers de terrain constatés',
      description: 'Charge de loyer constatée chaque mois (le douzième du loyer annuel) : une charge, pas un paiement.',
      tenantPath: 'tenantId',
      ...SITE_ACCOUNTS,
      currency: { field: 'currency' },
      columns: [
        id,
        text('land_lease_id', 'landLeaseId', 'Identifiant du bail de terrain'),
        text('land_label', 'landLease.landLabel', 'Terrain'),
        noTotal(count('period_year', 'periodYear', 'Année de la période')),
        noTotal(count('period_month', 'periodMonth', 'Mois de la période')),
        money('amount', 'amount', 'Montant')
      ],
      relations: [many('land_lease', 'land_leases', 'land_lease_id')]
    },
    {
      name: 'partnerships',
      model: 'Partnership',
      label: 'Associations',
      description:
        'Associations de partage des loyers entre l’entreprise et des associés. Ce que l’agence doit à un associé se lit sur son compte (solde positif : dû à l’associé).',
      tenantPath: 'tenantId',
      ...SITE_ACCOUNTS,
      columns: [
        id,
        text('label', 'label', 'Association'),
        flag('is_active', 'isActive', 'Active'),
        {
          name: 'total_share_percent',
          type: 'number',
          totals: 'AVERAGE_ONLY',
          label: 'Total des quotes-parts (%)',
          notMoney: 'Pourcentage, pas un montant.',
          compute: { op: 'sumOf', relation: 'shares', field: 'sharePercent' }
        },
        {
          name: 'company_share_percent',
          type: 'number',
          totals: 'AVERAGE_ONLY',
          label: 'Part de l’entreprise (%)',
          notMoney: 'Pourcentage, pas un montant.',
          compute: {
            op: 'subtract',
            args: [{ literal: 100 }, { op: 'sumOf', relation: 'shares', field: 'sharePercent' }]
          }
        }
      ],
      relations: [children('shares', 'partnership_shares', 'partnership_id')]
    },
    {
      name: 'partnership_shares',
      model: 'PartnershipShare',
      label: 'Parts d’associés',
      description:
        "Part de chaque associé, en pourcentage ; ce qui manque pour 100 % revient à l’entreprise. Solde du compte associé positif : l’agence lui doit ; négatif : avance versée. Le compte est commun à toutes les associations de l’associé : solde et reversé ne s’additionnent pas ici. Total dû aux associés : SUM(balance) sur third_party_accounts avec kind = 'PARTNER' AND balance > 0 ; total reversé : SUM(credit) sur third_party_movements avec kind = 'PARTNER'.",
      tenantPath: 'partnership.tenantId',
      ...SITE_ACCOUNTS,
      currency: { field: 'partnerAccount.currency' },
      columns: [
        id,
        text('partnership_id', 'partnershipId', 'Identifiant de l’association'),
        text('partnership_label', 'partnership.label', 'Association'),
        text('partner_name', 'partnerName', 'Associé'),
        text('account_id', 'partnerAccountId', 'Identifiant du compte'),
        rate('share_percent', 'sharePercent', 'Part (%)'),
        noTotal(money('account_balance', 'partnerAccount.balance', 'Solde du compte associé')),
        {
          name: 'paid_out',
          type: 'currency',
          totals: 'NEVER',
          label: 'Déjà reversé (toutes périodes)',
          compute: {
            op: 'sumOf',
            relation: 'partnerAccount.movements',
            field: 'credit',
            where: [{ field: 'account.kind', op: 'ne', value: 'OWNER' }],
            currencyReason: 'Le compte de l’associé est tenu dans la devise de l’agence.'
          }
        }
      ],
      relations: [
        many('partnership', 'partnerships', 'partnership_id'),
        many('account', 'third_party_accounts', 'account_id')
      ]
    },
    {
      name: 'partnership_distributions',
      totalFilters: ['installment_status'],
      model: 'PartnershipDistribution',
      label: 'Répartitions aux associés',
      description:
        'Part de chaque associé sur une échéance : un droit porté à son compte, pas un versement. Annuler l’échéance ne retire ni la répartition ni le mouvement : regarder le statut de l’échéance.',
      tenantPath: 'tenantId',
      feature: 'CONSTRUCTION',
      permissions: ['FINANCE_REPORTS_READ'],
      currency: { field: 'currency' },
      columns: [
        id,
        text('partnership_id', 'partnershipId', 'Identifiant de l’association'),
        text('partnership_label', 'partnership.label', 'Association'),
        text('share_id', 'partnershipShareId', 'Identifiant de la part'),
        text('partner_name', 'partnershipShare.partnerName', 'Associé'),
        text('installment_id', 'rentalInstallmentId', 'Identifiant de l’échéance'),
        text('property_reference', 'rentalInstallment.lease.property.internalReference', 'Référence du bien'),
        choice('installment_status', 'rentalInstallment.status', 'Statut de l’échéance', [
          { code: 'DRAFT', label: 'Brouillon' },
          { code: 'DUE', label: 'À payer' },
          { code: 'PARTIAL', label: 'Partiellement payée' },
          { code: 'PAID', label: 'Payée' },
          { code: 'OVERDUE', label: 'En retard' },
          { code: 'CANCELED', label: 'Annulée' }
        ]),
        noTotal(count('period_year', 'periodYear', 'Année de la période')),
        noTotal(count('period_month', 'periodMonth', 'Mois de la période')),
        money('amount', 'amount', 'Montant')
      ],
      relations: [
        many('partnership', 'partnerships', 'partnership_id'),
        many('share', 'partnership_shares', 'share_id'),
        many('installment', 'rental_installments', 'installment_id')
      ]
    },
    {
      name: 'employees',
      model: 'Employee',
      label: 'Employés',
      description:
        "Personnel salarié et solde de son compte. Solde positif : l’agence doit du salaire au salarié ; négatif : avance sur salaire versée. Un compte peut servir à plusieurs fiches : solde, dû et avance ne s’additionnent pas ici. Total dû aux employés : SUM(balance) sur third_party_accounts avec kind = 'EMPLOYEE' AND balance > 0 ; avances : balance < 0.",
      tenantPath: 'tenantId',
      ...SITE_ACCOUNTS,
      currency: { field: 'thirdPartyAccount.currency' },
      columns: [
        id,
        text('full_name', 'fullName', 'Employé'),
        text('job_title', 'role', 'Fonction'),
        text('account_id', 'thirdPartyAccountId', 'Identifiant du compte'),
        noTotal(money('balance', 'thirdPartyAccount.balance', 'Solde')),
        {
          name: 'agency_owes',
          type: 'currency',
          totals: 'NEVER',
          label: 'Dû par l’agence',
          compute: { op: 'greatest', args: [{ literal: 0 }, { field: 'thirdPartyAccount.balance' }] }
        },
        {
          name: 'advance_paid',
          type: 'currency',
          totals: 'NEVER',
          label: 'Avance versée par l’agence',
          compute: {
            op: 'greatest',
            args: [{ literal: 0 }, { op: 'subtract', args: [{ literal: 0 }, { field: 'thirdPartyAccount.balance' }] }]
          }
        },
        flag('is_active', 'isActive', 'Actif')
      ],
      relations: [
        many('account', 'third_party_accounts', 'account_id'),
        children('salary_notes', 'salary_notes', 'employee_id'),
        children('salary_payments', 'salary_payments', 'employee_id')
      ]
    },
    {
      name: 'salary_notes',
      totalFilters: ['status'],
      model: 'SalaryNote',
      label: 'Notes de salaire',
      description: 'Salaire dû par employé et par mois ; seules les notes VALIDÉES sont des dettes.',
      tenantPath: 'tenantId',
      ...SITE_ACCOUNTS,
      currency: { field: 'currency' },
      columns: [
        id,
        text('employee_id', 'employeeId', 'Identifiant de l’employé'),
        text('employee_name', 'employee.fullName', 'Employé'),
        noTotal(count('period_year', 'periodYear', 'Année de la période')),
        noTotal(count('period_month', 'periodMonth', 'Mois de la période')),
        money('amount', 'amount', 'Montant'),
        choice('status', 'status', 'Statut', PIECE_STATUSES),
        text('site_id', 'siteId', 'Identifiant du chantier'),
        text('site_name', 'site.name', 'Chantier'),
        text('cost_category', 'costCategory.label', 'Poste'),
        moment('validated_at', 'validatedAt', 'Validée le')
      ],
      relations: [many('employee', 'employees', 'employee_id'), many('site', 'construction_sites', 'site_id')]
    },
    {
      name: 'salary_payments',
      totalFilters: ['status'],
      model: 'SalaryPayment',
      label: 'Paiements de salaires',
      description: 'Salaires versés ; seuls les paiements VALIDÉS sont sortis de la trésorerie.',
      tenantPath: 'tenantId',
      ...SITE_ACCOUNTS,
      currency: { field: 'currency' },
      columns: [
        id,
        text('employee_id', 'employeeId', 'Identifiant de l’employé'),
        text('employee_name', 'employee.fullName', 'Employé'),
        day('paid_on', 'paymentDate', 'Date du paiement'),
        money('amount', 'amount', 'Montant'),
        choice('status', 'status', 'Statut', PIECE_STATUSES),
        text('treasury_account_id', 'treasuryAccountId', 'Identifiant du compte de trésorerie'),
        text('treasury_account', 'treasuryAccount.label', 'Compte de trésorerie'),
        moment('validated_at', 'validatedAt', 'Validé le')
      ],
      relations: [
        many('employee', 'employees', 'employee_id'),
        many('treasury_account', 'treasury_accounts', 'treasury_account_id')
      ]
    },
    // Sessions de caisse : la liste de l'application (FINANCE_ACCOUNTS_READ) voit tout ;
    // un caissier sans ce droit ne voit que la sienne (seconde vue).
    ...[
      {
        name: 'cash_sessions',
        label: 'Sessions de caisse',
        description:
          'Toutes les sessions de caisse : fond, attendu, compté et écart (négatif : manquant). Attendu et écart ne sont connus qu’à la clôture. Fond, attendu et compté sont le contenu de la caisse à un moment, repris d’une session à la suivante : lire la dernière, ne jamais additionner. L’écart s’additionne.',
        permission: 'FINANCE_ACCOUNTS_READ'
      },
      {
        name: 'cashier_sessions',
        label: 'Mes sessions de caisse',
        description:
          'Sessions de caisse tenues par l’utilisateur (toutes, s’il lit les comptes) : à utiliser pour un caissier qui interroge sa propre caisse. Fond, attendu et compté sont le contenu de la caisse à un moment : ne jamais les additionner. L’écart s’additionne.',
        permission: 'FINANCE_DOCUMENTS_CREATE'
      }
    ].map((view): DataEntity => ({
      name: view.name,
      model: 'CashSession',
      label: view.label,
      description: view.description,
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: [view.permission],
      rowRestriction: {
        permission: 'FINANCE_ACCOUNTS_READ',
        orWhen: [{ field: 'cashierUserId', op: 'isCurrentUser' }]
      },
      currency: xof(NO_CURRENCY),
      columns: [
        id,
        noTotal(count('year', 'year', 'Année')),
        noTotal(count('sequence', 'sequence', 'Numéro d’ordre')),
        member('cashier_name', 'cashierUserId', 'Caissier'),
        text('treasury_account_id', 'treasuryAccountId', 'Identifiant de la caisse'),
        choice('status', 'status', 'Statut', [
          { code: 'OPEN', label: 'Ouverte' },
          { code: 'CLOSED', label: 'Clôturée' },
          { code: 'VALIDATED', label: 'Validée' }
        ]),
        moment('opened_at', 'openedAt', 'Ouverte le'),
        moment('closed_at', 'closedAt', 'Clôturée le'),
        averageOnly(money('opening_float', 'openingFloat', 'Fond de caisse')),
        averageOnly(money('expected_amount', 'expectedAmount', 'Montant attendu')),
        averageOnly(money('counted_amount', 'countedAmount', 'Montant compté')),
        money('difference', 'difference', 'Écart de caisse'),
        text('difference_reason', 'differenceReason', 'Motif de l’écart'),
        text('opening_note', 'openingNote', 'Note d’ouverture'),
        moment('validated_at', 'validatedAt', 'Validée le'),
        member('validated_by_name', 'validatedByUserId', 'Validée par'),
        text('validation_comment', 'validationComment', 'Commentaire de validation')
      ]
    })),
    {
      name: 'treasury_accounts',
      model: 'TreasuryAccount',
      label: 'Comptes de trésorerie',
      description: 'Caisses, banques et comptes mobile money, avec leur solde comptable (débits moins crédits).',
      freshness: 'OWNER_ACCOUNTS',
      tenantPath: 'tenantId',
      ...CORE_ACCOUNTS,
      currency: xof(NO_CURRENCY),
      columns: [
        id,
        text('label', 'label', 'Libellé'),
        choice('kind', 'kind', 'Type', [
          { code: 'CASH', label: 'Caisse' },
          { code: 'BANK', label: 'Banque' },
          { code: 'MOBILE_MONEY', label: 'Mobile money' },
          { code: 'CHECKS_TO_CASH', label: 'Chèques à encaisser' },
          { code: 'CARDS_TO_CASH', label: 'Cartes à encaisser' }
        ]),
        text('account_number', 'accountNumber', 'Numéro de compte comptable'),
        choice('mm_operator', 'mmOperator', 'Opérateur', [
          { code: 'ORANGE', label: 'Orange' },
          { code: 'MTN', label: 'MTN' },
          { code: 'MOOV', label: 'Moov' },
          { code: 'WAVE', label: 'Wave' },
          { code: 'OTHER', label: 'Autre' }
        ]),
        text('bank_name', 'bankName', 'Banque'),
        text('bank_account_ref', 'bankAccountRef', 'Référence du compte bancaire'),
        {
          name: 'balance',
          type: 'currency',
          label: 'Solde',
          compute: {
            op: 'subtract',
            args: [
              {
                op: 'sumOf',
                relation: 'chartOfAccount.journalLines',
                field: 'debit',
                currencyReason: 'Écritures tenues en francs CFA.'
              },
              {
                op: 'sumOf',
                relation: 'chartOfAccount.journalLines',
                field: 'credit',
                currencyReason: 'Écritures tenues en francs CFA.'
              }
            ]
          }
        },
        flag('is_default', 'isDefault', 'Par défaut'),
        flag('is_active', 'isActive', 'Actif')
      ]
    },
    {
      name: 'treasury_transfers',
      totalFilters: ['status'],
      model: 'TreasuryTransfer',
      label: 'Virements de trésorerie',
      description: 'Mouvements entre comptes de l’agence : ni recette ni dépense. Exclure les annulés.',
      tenantPath: 'tenantId',
      ...CORE_ACCOUNTS,
      currency: xof(NO_CURRENCY),
      columns: [
        id,
        noTotal(count('year', 'year', 'Année')),
        noTotal(count('sequence', 'sequence', 'Numéro d’ordre')),
        text('from_account_id', 'fromTreasuryAccountId', 'Identifiant du compte débité'),
        text('to_account_id', 'toTreasuryAccountId', 'Identifiant du compte crédité'),
        day('transferred_on', 'transferredAt', 'Date du virement'),
        money('amount', 'amount', 'Montant'),
        text('reference', 'reference', 'Référence'),
        text('notes', 'notes', 'Notes'),
        choice('status', 'status', 'Statut', TREASURY_STATUSES),
        text('void_reason', 'voidReason', 'Motif d’annulation')
      ],
      relations: [
        many('from_account', 'treasury_accounts', 'from_account_id'),
        many('to_account', 'treasury_accounts', 'to_account_id')
      ]
    },
    {
      name: 'tax_remittances',
      totalFilters: ['status'],
      model: 'TaxRemittance',
      label: 'Reversements d’impôts',
      description: 'Impôts retenus puis reversés à l’administration. Exclure les annulés.',
      tenantPath: 'tenantId',
      ...CORE_ACCOUNTS,
      currency: xof(NO_CURRENCY),
      columns: [
        id,
        noTotal(count('year', 'year', 'Année')),
        noTotal(count('sequence', 'sequence', 'Numéro d’ordre')),
        text('period_label', 'periodLabel', 'Période'),
        day('paid_on', 'paidAt', 'Date du reversement'),
        money('amount', 'amount', 'Montant'),
        text('treasury_account_id', 'treasuryAccountId', 'Identifiant du compte de trésorerie'),
        text('reference', 'reference', 'Référence'),
        choice('status', 'status', 'Statut', TREASURY_STATUSES),
        text('void_reason', 'voidReason', 'Motif d’annulation')
      ],
      relations: [many('treasury_account', 'treasury_accounts', 'treasury_account_id')]
    },
    ...accounting(false),
    ...accounting(true)
  ],
  exclusions: {},
  pending: []
};
