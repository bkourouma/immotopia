import { EXPLICIT_SENSITIVE_FIELDS, isSensitiveFieldName } from '../../../services/tenant-data-export/sensitive-fields';
import { PATRIMOINE_PERSONAL_VIEW } from '../../patrimoine/personal-permissions';
import type { SchemaField, SchemaModel } from './schema-metadata';
import type { DataFilter, DataFreshness, DataRowException } from './types';

/**
 * Ce qu'un module ne peut PAS exposer, même par erreur. Le contrôle s'applique à
 * tout champ lu : colonne, calcul, devise, filtre, jointure, restriction.
 */

/** Mots interdits dans un nom de champ : fichier, lien, charge brute, pièce d'identité, trace technique. */
const FORBIDDEN_WORDS: Readonly<Record<string, string>> = {
  path: 'chemin de fichier',
  url: 'adresse de fichier ou lien',
  link: 'lien',
  stored: 'nom de stockage',
  storage: 'clé de stockage',
  payload: 'charge brute',
  raw: 'charge brute',
  sha256: 'empreinte',
  sha: 'empreinte',
  digest: 'empreinte',
  otp: 'code à usage unique',
  ip: 'adresse IP',
  webhook: 'identifiant technique de webhook',
  sid: 'identifiant technique',
  error: 'erreur technique brute',
  idempotency: 'clé technique',
  identity: "pièce d'identité",
  passport: "pièce d'identité",
  piece: "pièce d'identité",
  cni: "pièce d'identité"
};
const FORBIDDEN_FRAGMENTS: readonly [RegExp, string][] = [
  [/(file|image|storage|object|photo|scan)_?keys?$/i, 'clé de stockage'],
  [/snapshot$/i, 'instantané brut'],
  [/provider_?(transaction|ref|state)/i, 'réponse technique du prestataire'],
  [/user_?agent|device_?info/i, "trace de l'appareil"],
  [/code_?paiement|merchant_?id|api_?key|private_?key|access_?key/i, 'identifiant de passerelle de paiement'],
  [/id_?card|id_?document|document_?identit/i, "pièce d'identité"]
];

/** Champs que les règles de nom ne voient pas (complète `EXPLICIT_SENSITIVE_FIELDS` de l'export). */
export const EXPLICIT_FORBIDDEN_FIELDS: Readonly<Record<string, readonly string[]>> = {
  // Signature dactylographiée, preuve de consentement, coordonnée qui reçoit le code.
  SignatureSigner: ['signatureTyped', 'contact', 'inPersonIssuedBy', 'declineReason'],
  SignatureRequest: ['providerId', 'providerRef'],
  // Réponses techniques de l'agrégateur de paiement.
  OnlinePaymentCheckout: ['lastProviderState', 'providerTransactionId', 'failureMessage'],
  SyndicOnlineCheckout: ['lastProviderState', 'providerTransactionId', 'failureMessage'],
  PlatformPaymentCheckout: ['lastProviderState', 'providerTransactionId', 'failureMessage'],
  RentalPayment: ['psp_transaction_id'],
  RentalRefund: ['psp_refund_id'],
  // JSON sérialisé dans un texte : chemin du justificatif privé et identifiant de collaborateur.
  RentalPenalty: ['override_reason'],
  // Identité du personnel de la plateforme : masquée aussi dans le journal montré à l'agence.
  AuditLog: ['actorLabel', 'requestId'],
  StockFieldCapture: ['metaMessageId'],
  GMRecording: ['egressId'],
  RentalPaymentReminder: ['failure_message'],
  PaymentReminder: ['failureMessage'],
  // Numéros et comptes d'encaissement de l'agence (SECURITY.md §12).
  RentalPaymentDeclaration: ['receiving_phone', 'proof_read_id'],
  SyndicPaymentDeclaration: ['receivingPhone', 'proofReadId'],
  SyndicPaymentMethod: ['accountRef'],
  WhatsappNotificationConfig: ['content_variables_json'],
  Tenant: ['customDomain', 'subdomain'],
  // Identité civile et fiscale d'un particulier : fermée tant qu'aucune décision ne l'ouvre.
  CrmContact: ['dateOfBirth', 'taxId']
};

/** Champs lisibles du compte d'une personne ; tout le reste de `User` est refusé. */
const USER_FIELDS = new Set(['fullName', 'email']);

/** Motif de refus d'un champ, ou `undefined` s'il peut être lu. */
export function forbiddenFieldReason(model: SchemaModel, field: SchemaField): string | undefined {
  if (model.name === 'User' && !USER_FIELDS.has(field.name)) return 'donnée du compte utilisateur';
  // Un document JSON ou binaire n'a pas de contenu déclaré : impossible d'en faire une liste blanche.
  if (field.type === 'Json' || field.type === 'Bytes') return 'contenu brut non typé';
  if (EXPLICIT_SENSITIVE_FIELDS[model.name]?.includes(field.name)) return 'champ sensible (liste de l’export)';
  if (EXPLICIT_FORBIDDEN_FIELDS[model.name]?.includes(field.name)) return 'champ sensible (liste de l’assistant)';
  // Le nom Prisma ET le nom de colonne : un renommage par @map ne masque rien.
  for (const name of [field.name, field.dbName ?? field.name]) {
    if (isSensitiveFieldName(name)) return 'secret';
    const words = name
      .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
      .toLowerCase()
      .split('_');
    const word = words.find(candidate => Object.prototype.hasOwnProperty.call(FORBIDDEN_WORDS, candidate));
    if (word) return FORBIDDEN_WORDS[word];
    const fragment = FORBIDDEN_FRAGMENTS.find(([pattern]) => pattern.test(name));
    if (fragment) return fragment[1];
  }
  return undefined;
}

/**
 * Modèles exclus que d'autres entités peuvent tout de même citer par une
 * relation : référentiels publics, sans donnée d'agence.
 */
export const REFERENCE_MODELS: ReadonlySet<string> = new Set(['Country', 'Region', 'Commune', 'CatalogItem']);

/**
 * Lignes réservées, dans l'application, à certains utilisateurs. Toute entité
 * bâtie sur le modèle doit porter cette restriction (ou une plus stricte :
 * même permission, moins d'exceptions). Lire le modèle par une relation exige la
 * restriction SANS exception.
 */
export const ROW_GUARDS: Readonly<Record<string, { permission: string; orWhen?: readonly DataRowException[] }>> = {
  // Patrimoine personnel (middleware/patrimoine-rbac-middleware.ts). Les lignes d'un BIEN restent sous PROPERTIES_*.
  Asset: { permission: PATRIMOINE_PERSONAL_VIEW },
  HoldingEntity: { permission: PATRIMOINE_PERSONAL_VIEW },
  PatrimonyScenario: { permission: PATRIMOINE_PERSONAL_VIEW },
  ExternalAccessGrantEntity: { permission: PATRIMOINE_PERSONAL_VIEW },
  // Toujours fermé, même pour un bien : la ligne désigne l'entité détentrice.
  PropertyHolding: { permission: PATRIMOINE_PERSONAL_VIEW },
  AssetValuation: { permission: PATRIMOINE_PERSONAL_VIEW, orWhen: [{ field: 'propertyId', op: 'isNotNull' }] },
  PropertyLoan: { permission: PATRIMOINE_PERSONAL_VIEW, orWhen: [{ field: 'propertyId', op: 'isNotNull' }] },
  PatrimonyDocument: { permission: PATRIMOINE_PERSONAL_VIEW, orWhen: [{ field: 'propertyId', op: 'isNotNull' }] },
  // Un caissier ne voit que sa caisse (lib/cash-sessions/service.ts, getSession).
  CashSession: { permission: 'FINANCE_ACCOUNTS_READ', orWhen: [{ field: 'cashierUserId', op: 'isCurrentUser' }] },
  // « Mes demandes » (middleware/maintenance-requester-scope-middleware.ts).
  MaintenanceTicket: {
    permission: 'MAINTENANCE_ADMIN',
    orWhen: [{ field: 'created_by_user_id', op: 'isCurrentUser' }]
  },
  MaintenanceTicketComment: { permission: 'MAINTENANCE_ADMIN' },
  MaintenanceTicketAttachment: { permission: 'MAINTENANCE_ADMIN' },
  MaintenanceTicketStatusHistory: { permission: 'MAINTENANCE_ADMIN' },
  SyndicateMaintenanceLink: { permission: 'MAINTENANCE_ADMIN' }
};

/**
 * Lieu « en comptage » : il porte un inventaire DRAFT. Même règle que
 * `loadBlindLocationIds` (lib/finance/stock-controles.ts) ; un inventaire COUNTED
 * a révélé ses écarts et n'aveugle plus rien.
 */
const NO_COUNT_IN_PROGRESS: DataRowException = {
  op: 'notExists',
  relation: 'location.counts',
  where: [{ field: 'status', op: 'eq', value: 'DRAFT' }]
};

export interface FieldPermission {
  fields: readonly string[];
  permission: string;
  /**
   * La permission peut aussi être portée par la restriction de lignes de la vue :
   * même permission, et ces seules exceptions. Vaut pour les lignes de la vue
   * elle-même, jamais pour un modèle lu par une relation, une somme ou un compte.
   */
  orWhen?: readonly DataRowException[];
}

/** Champs masqués par l'application sans une permission de plus : l'entité doit l'exiger. */
export const FIELD_PERMISSIONS: Readonly<Record<string, readonly FieldPermission[]>> = {
  // Compte d'un collègue : l'adresse n'est montrée qu'à qui gère les collaborateurs.
  User: [{ fields: ['email'], permission: 'USERS_VIEW' }],
  // Valeurs et personnes (STOCK_VALUES_VIEW), quantités d'un lieu en comptage (STOCK_COUNT_VALIDATE) :
  // lib/finance/stock-controles.ts, maskBalanceView et maskMovementView.
  StockBalance: [
    { fields: ['value'], permission: 'STOCK_VALUES_VIEW' },
    { fields: ['quantity', 'value'], permission: 'STOCK_COUNT_VALIDATE', orWhen: [NO_COUNT_IN_PROGRESS] }
  ],
  StockMovement: [
    {
      fields: [
        'unitCost',
        'totalValue',
        'valueAfter',
        'supplierCreditValue',
        'valuationSource',
        'takerId',
        'requestedBy',
        'createdByUserId'
      ],
      permission: 'STOCK_VALUES_VIEW'
    },
    {
      fields: ['quantityAfter', 'valueAfter', 'unitCost'],
      permission: 'STOCK_COUNT_VALIDATE',
      orWhen: [NO_COUNT_IN_PROGRESS]
    }
  ],
  StockCount: [
    {
      fields: ['countedValue', 'varianceValueGross', 'varianceValueNet', 'setAsideVarianceValue'],
      permission: 'STOCK_VALUES_VIEW'
    }
  ],
  StockCountLine: [{ fields: ['unitCostAtValidation'], permission: 'STOCK_VALUES_VIEW' }],
  StockAlert: [{ fields: ['amount', 'threshold'], permission: 'STOCK_VALUES_VIEW' }],
  StockSettings: [
    {
      fields: ['issueAlertAmount', 'countVarianceAlertAmount', 'countVarianceAlertPercent', 'cashMaterialAlertAmount'],
      permission: 'STOCK_VALUES_VIEW'
    }
  ],
  StockSlip: [{ fields: ['takerId', 'requestedBy', 'createdByUserId'], permission: 'STOCK_VALUES_VIEW' }],
  StockFieldCapture: [
    { fields: ['proposedTotal', 'confirmedQuantity', 'lineQuantityAfter'], permission: 'STOCK_COUNT_VALIDATE' }
  ]
};

/**
 * Filtre fixe imposé à toute entité bâtie sur le modèle ; avec `fields`,
 * seulement si l'entité lit l'un de ces champs.
 */
export const REQUIRED_FILTERS: Readonly<
  Record<string, { fields?: readonly string[]; filters: readonly DataFilter[] }>
> = {
  // services/audit-read-service.ts : jamais une ligne de la plateforme, ni l'identité de son personnel.
  AuditLog: {
    filters: [
      { field: 'visibility', op: 'eq', value: 'TENANT' },
      { field: 'actorType', op: 'ne', value: 'SUPER_ADMIN' }
    ]
  },
  // Comptage à l'aveugle, pour tous (lib/finance/stock-inventaire.ts, isBlindStatus).
  StockCount: {
    fields: ['countedValue', 'varianceValueGross', 'varianceValueNet', 'setAsideVarianceValue'],
    filters: [{ field: 'status', op: 'in', values: ['COUNTED', 'VALIDATED'] }]
  },
  StockCountLine: {
    fields: ['expectedQuantity', 'movementsSinceCapture', 'unitCostAtValidation'],
    filters: [{ field: 'count.status', op: 'in', values: ['COUNTED', 'VALIDATED'] }]
  }
};

/**
 * Permission selon la valeur d'un champ (middleware/signature-access-middleware.ts).
 * L'entité filtre ce champ et exige la permission de chaque valeur retenue ;
 * une valeur absente de la table est refusée.
 */
export const PERMISSIONS_BY_VALUE: Readonly<
  Record<string, { field: string; permissions: Readonly<Record<string, string>> }>
> = {
  SignatureRequest: {
    field: 'kind',
    permissions: {
      LEASE_CONTRACT: 'RENTAL_LEASES_VIEW',
      LEASE_INSPECTION: 'RENTAL_LEASES_VIEW',
      MANAGEMENT_MANDATE: 'PROPERTIES_VIEW',
      SALE_MANDATE: 'CRM_DEALS_VIEW',
      SALE_AGREEMENT: 'CRM_DEALS_VIEW'
    }
  },
  SignatureSigner: {
    field: 'request.kind',
    permissions: {
      LEASE_CONTRACT: 'RENTAL_LEASES_VIEW',
      LEASE_INSPECTION: 'RENTAL_LEASES_VIEW',
      MANAGEMENT_MANDATE: 'PROPERTIES_VIEW',
      SALE_MANDATE: 'CRM_DEALS_VIEW',
      SALE_AGREEMENT: 'CRM_DEALS_VIEW'
    }
  }
};

/** Lectures fermées à une agence « biens propres seulement » (services/own-assets-barrier-service.ts). */
export const THIRD_PARTY_MODELS: ReadonlySet<string> = new Set([
  'OwnerStatement',
  'OwnerStatementItem',
  'OwnerPayout',
  'OwnerManagementTerms',
  'AgentCommissionRate',
  'ManagementFee'
]);

/**
 * Biens lisibles par une agence : les trois branches de `listProperties`
 * (services/property-service.ts), sans les annonces PUBLIC, qui ne sont à
 * personne. Écrite ici et dans le générateur : un module ne peut ni la poser
 * sur un autre modèle, ni la lever. Un bien lu par une relation la suit aussi.
 */
export const PROPERTY_RULE = {
  model: 'Property',
  ownership: 'ownershipType',
  ownedByAgency: 'TENANT',
  ownedByClient: 'CLIENT',
  mandates: 'mandates',
  activeMandate: 'isActive',
  /**
   * Ce qui désigne un bien sans rien en dire de plus. Lisible depuis une ligne de
   * l'agence tant que le bien porte son `tenantId`, même hors de la liste (mandat
   * révoqué) : un ancien bail garde la référence de son bien. La détention et la
   * devise en font partie, sinon un montant de la ligne perdrait son sens.
   */
  labelFields: ['internalReference', 'title', 'ownershipType', 'currency']
} as const;

/**
 * Nom d'un client sans nom de compte : celui de sa fiche CRM, comme sur la fiche du bail
 * (services/rental-lease-service.ts). Le lien n'est pas une clé étrangère mais une
 * clé du JSON `details`, que rien n'oblige à rester dans l'agence : le générateur la
 * lit seul et filtre le contact sur l'agence. Un module ne peut ni lire `details`,
 * ni choisir la clé, ni demander un autre champ du contact.
 */
export const CLIENT_NAME_RULE = {
  model: 'TenantClient',
  account: 'user',
  accountName: 'fullName',
  link: 'details',
  linkKey: 'crmContactId',
  contact: 'CrmContact',
  contactType: 'contactType',
  company: 'COMPANY',
  companyName: 'legalName',
  personNames: ['firstName', 'lastName']
} as const;

/**
 * Tables écrites par `syncAllOwnerAccounts` (lib/owner-account/service.ts), que l'application lance avant de
 * les lire : toute vue qui en lit une, même par une jointure ou un total, déclare `freshness`.
 */
export const FRESHNESS_MODELS: Readonly<Record<string, DataFreshness>> = {
  ManagementFee: 'OWNER_ACCOUNTS',
  RentWithholding: 'OWNER_ACCOUNTS',
  ThirdPartyAccount: 'OWNER_ACCOUNTS',
  ThirdPartyMovement: 'OWNER_ACCOUNTS',
  JournalEntry: 'OWNER_ACCOUNTS',
  JournalEntryLine: 'OWNER_ACCOUNTS'
};

/**
 * Ce que `syncAllOwnerAccounts` n'écrit jamais dans ces tables : elle ne tient que des comptes de tiers OWNER
 * et leurs mouvements, et ne passe ses écritures que dans des journaux OPERATIONS (lib/owner-account/sync.ts,
 * getOrCreateOwnerAccountTx et journalResolver).
 *
 * `rows` : une vue du modèle filtrée ainsi n'attend rien. `relations` : une ligne lue par cette relation non
 * plus. Une exemption porte sur un FAIT du code, jamais sur un nom de vue.
 */
export const FRESHNESS_EXEMPTIONS: {
  rows: Readonly<Record<string, DataFilter>>;
  relations: Readonly<Record<string, string>>;
} = {
  rows: {
    ThirdPartyAccount: { field: 'kind', op: 'ne', value: 'OWNER' },
    ThirdPartyMovement: { field: 'account.kind', op: 'ne', value: 'OWNER' },
    JournalEntry: { field: 'journal.scope', op: 'eq', value: 'SYNDICATE' },
    JournalEntryLine: { field: 'entry.journal.scope', op: 'eq', value: 'SYNDICATE' }
  },
  relations: {
    // Comptes ouverts et mouvementés par le module qui tient le tiers, dans la transaction de sa pièce.
    'Supplier.thirdPartyAccount': 'Compte SUPPLIER, tenu par lib/finance/suppliers.ts.',
    'Employee.thirdPartyAccount': 'Compte EMPLOYEE, tenu par lib/finance/salaries.ts.',
    'LandLease.landlordAccount': 'Compte LANDLORD, tenu par lib/finance/land-leases.ts.',
    'Contractor.thirdPartyAccount': 'Compte CONTRACTOR, tenu par lib/finance/contractors.ts.',
    'PartnershipShare.partnerAccount': 'Compte PARTNER, tenu par lib/finance/partnerships.ts.',
    'RetentionGuarantee.thirdPartyAccount': 'Compte du fournisseur ou du tâcheron retenu, jamais d’un propriétaire.',
    'SupplierPayment.journalEntry': 'Écriture passée à la validation du règlement (lib/finance/accounting.ts).',
    // Même pièce que la ligne de départ, qui est elle-même contrôlée.
    'ThirdPartyAccount.movements': 'Mouvements du compte lu.',
    'ThirdPartyMovement.account': 'Compte du mouvement lu.',
    'JournalEntry.lines': 'Lignes de l’écriture lue.',
    'JournalEntry.voidsEntries': 'Annulation de l’écriture lue, passée par le même module.',
    'JournalEntryLine.entry': 'Écriture de la ligne lue.'
  }
};

/**
 * Copropriétés en liquidation : aucun écran ne montre leurs données (lib/syndics/queries.ts,
 * assertSyndicateTenantOwnership répond « introuvable »). Toute vue rattachée à une copropriété les écarte,
 * sauf celles-ci. Une vue filtrée sur la comptabilité de l'agence (`scope` = OPERATIONS) n'en contient pas.
 */
export const LIQUIDATION_RULE = {
  model: 'Syndicate',
  status: { field: 'status', op: 'ne', value: 'IN_LIQUIDATION' },
  scope: { field: 'scope', value: 'OPERATIONS' }
} as const;
/** Modèles rattachés à la comptabilité, mais jamais à une copropriété. */
export const LIQUIDATION_FREE_MODELS: Readonly<Record<string, string>> = {
  TreasuryAccount: 'Banques et caisses de l’agence : toujours un compte OPERATIONS (lib/treasury/accounts.ts).'
};
/** Vues qui gardent leurs lignes. */
export const LIQUIDATION_EXEMPTIONS: Readonly<Record<string, string>> = {
  syndic_mandating_agencies: 'Carnet de l’agence : une agence mandante existe sans copropriété.',
  syndic_providers: 'Carnet de l’agence : un prestataire sert plusieurs copropriétés, et l’écran le garde.'
};

/**
 * Colonnes `vue.colonne` lues sur un parent partagé, mais qui s'additionnent quand même : la ligne est
 * unique pour ce parent dans le groupe où le total a un sens. Toute autre porte `totals: 'NEVER'`.
 */
export const ADDITIVE_PARENT_VALUES: Readonly<Record<string, string>> = {
  'syndic_votes.general_shares': 'Un vote par lot et par résolution : la somme par résolution est le poids du vote.',
  'owner_accounts.last_payout_amount':
    'Un seul compte propriétaire par client (tenantId, kind, tenantClientId) : chaque reversement ne sert qu’une fois.',
  'syndic_attendances.general_shares': 'Une présence par lot et par assemblée : la somme par assemblée est le quorum.'
};

/**
 * Sommes que l'application montre déjà avec un droit plus faible que le détail.
 * Sans ligne ici, une somme exige qu'une vue ouverte aux mêmes droits montre les
 * lignes elles-mêmes. Le solde seulement (`balance` : ce qui s'ajoute, puis ce qui se
 * retranche) : ni l'une des sommes seule, que l'application ne montre pas à ce droit, ni
 * aucun filtre, qui permettrait de reconstituer le détail.
 */
export const CHILD_SUM_GRANTS: readonly {
  model: string;
  relation: string;
  balance: readonly [string, string];
  permission: string;
}[] = [
  // GET /treasury/accounts ne rend que le solde ; débits et crédits sont dans le journal, sous FINANCE_REPORTS_READ.
  {
    model: 'TreasuryAccount',
    relation: 'chartOfAccount.journalLines',
    balance: ['debit', 'credit'],
    permission: 'FINANCE_ACCOUNTS_READ'
  }
];

/**
 * Profils standards, communs à toutes les agences (`tenantId` nul) : leur nom
 * peut être lu par une relation. En lecture directe, ils restent invisibles.
 */
export const SHARED_ROWS: Readonly<Record<string, { filter: DataFilter; fields: readonly string[] }>> = {
  Role: { filter: { field: 'scope', op: 'eq', value: 'TENANT' }, fields: ['name'] }
};
