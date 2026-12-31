import { averageOnly, noTotal, perSnapshot } from '../types';
import { PATRIMOINE_PERSONAL_VIEW } from '../../../patrimoine/personal-permissions';
import type { DataChildLatest, DataColumn, DataModule, DataRelation, DataRowRestriction } from '../types';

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
/** Taux stocké en fraction (0,03), exposé en pourcentage (3). */
const percentOfFraction = (name: string, field: string, label: string): DataColumn => ({
  name,
  compute: { op: 'multiply', args: [{ field }, { literal: 100 }] },
  type: 'number',
  label,
  notMoney: 'Pourcentage.'
});
const id = text('id', 'id', 'Identifiant');
const propertyColumns = (field = 'propertyId'): DataColumn[] => [
  text('property_id', field, 'Identifiant du bien'),
  text('property_reference', 'property.internalReference', 'Référence du bien'),
  text('property_title', 'property.title', 'Titre du bien')
];
const assetColumn = text('asset_id', 'assetId', 'Identifiant de l’actif');
const contactName = (name: string, via: string, label: string): DataColumn => ({
  name,
  compute: { op: 'concat', args: [{ field: `${via}.firstName` }, { field: `${via}.lastName` }] },
  type: 'string',
  label
});

/** Patrimoine personnel : sans la permission, la ligne est invisible. */
const PERSONAL_ONLY: DataRowRestriction = { permission: PATRIMOINE_PERSONAL_VIEW };
/** Les lignes d'un BIEN restent sous PROPERTIES_VIEW ; les autres sont personnelles. */
const PERSONAL_UNLESS_PROPERTY: DataRowRestriction = {
  permission: PATRIMOINE_PERSONAL_VIEW,
  orWhen: [{ field: 'propertyId', op: 'isNotNull' }]
};

const PROPERTY_OWNERSHIP = choice('property_ownership', 'property.ownershipType', 'Détention du bien', [
  { code: 'TENANT', label: 'Bien de l’agence' },
  { code: 'PUBLIC', label: 'Public' },
  { code: 'CLIENT', label: 'Bien d’un client' }
]);
const PROPERTY_OWNERSHIP_TYPE = choice('ownership_type', 'ownershipType', 'Type de détention', [
  { code: 'TENANT', label: 'Détenu par l’agence' },
  { code: 'PUBLIC', label: 'Public' },
  { code: 'CLIENT', label: 'Détenu par un client' }
]);
const PROPERTY_STATUSES = [
  { code: 'DRAFT', label: 'Brouillon' },
  { code: 'UNDER_REVIEW', label: 'En vérification' },
  { code: 'AVAILABLE', label: 'Disponible' },
  { code: 'RESERVED', label: 'Réservé' },
  { code: 'UNDER_OFFER', label: 'Sous offre' },
  { code: 'RENTED', label: 'Loué' },
  { code: 'SOLD', label: 'Vendu' },
  { code: 'ARCHIVED', label: 'Archivé' }
];
const ASSET_CLASSES = [
  { code: 'REAL_ESTATE', label: 'Immobilier' },
  { code: 'BUSINESS_EQUITY', label: 'Entreprises et parts de sociétés' },
  { code: 'INVENTORY', label: 'Stocks et marchandises' },
  { code: 'VEHICLE_EQUIPMENT', label: 'Véhicules et équipements' },
  { code: 'CASH', label: 'Comptes et mobile money' },
  { code: 'SAVINGS_INVESTMENT', label: 'Épargne et placements' },
  { code: 'RECEIVABLE', label: 'Créances' },
  { code: 'AGRICULTURE', label: 'Agriculture et élevage' },
  { code: 'MOVABLE', label: 'Biens meubles de valeur' },
  { code: 'OTHER', label: 'Autre' }
];
const ASSET_STATUSES = [
  { code: 'ACTIVE', label: 'Actif' },
  { code: 'DISPOSED', label: 'Cédé' },
  { code: 'ARCHIVED', label: 'Archivé' }
];

/** Ordre de `VALUATION_ORDER_BY` (lib/patrimoine/valuation-order.ts). */
const VALUATION_ORDER = ['valuatedAt', 'createdAt'] as const;
/** Dernière valorisation d'un bien, comme l'aperçu et la fiche. */
const latestPropertyValuation = (field: string): DataChildLatest => ({
  op: 'latestOf',
  relation: 'assetValuations',
  field,
  orderBy: VALUATION_ORDER,
  // Toujours vrai ici ; dit au contrôle que ces lignes sont celles d'un bien, lisibles sous PROPERTIES_VIEW.
  where: [{ field: 'propertyId', op: 'isNotNull' }]
});
/**
 * `currentValueAt` (lib/patrimoine/assets/net-worth.ts) : dernière valorisation à ce jour. Un actif rattaché à un
 * bien prend celles du BIEN, jamais les siennes (`scopeKey`, services/patrimoine-assets-service.ts).
 */
const latestAssetValuation = (field: string): readonly DataChildLatest[] => {
  const latest = { op: 'latestOf', field, orderBy: VALUATION_ORDER } as const;
  const past = { field: 'valuatedAt', op: 'beforeNow' } as const;
  return [
    { ...latest, relation: 'property.assetValuations', where: [past] },
    { ...latest, relation: 'valuations', where: [past, { field: 'asset.propertyId', op: 'isNull' }] }
  ];
};
const VALUATION_METHODS = [
  { code: 'MANUAL', label: 'Manuelle' },
  { code: 'MARKET_ESTIMATE', label: 'Estimation de marché' },
  { code: 'EXPERT_APPRAISAL', label: 'Expertise' },
  { code: 'DEPRECIATION_LINEAR', label: 'Amortissement linéaire' },
  { code: 'DEPRECIATION_DECLINING', label: 'Amortissement dégressif' },
  { code: 'EQUITY_SHARE', label: 'Quote-part de l’entreprise' },
  { code: 'UNIT_COST', label: 'Quantité × coût unitaire' },
  { code: 'BALANCE', label: 'Solde' },
  { code: 'ACCRUED_SAVINGS', label: 'Épargne capitalisée' },
  { code: 'DISCOUNTED_CLAIM', label: 'Créance décotée' },
  { code: 'UNIT_VALUE', label: 'Quantité × valeur unitaire' }
];
const CLAIM_STATUSES = [
  { code: 'DECLARED', label: 'Déclaré' },
  { code: 'INSURER_NOTIFIED', label: 'Assureur prévenu' },
  { code: 'EXPERTISE', label: 'Expertise' },
  { code: 'SETTLED', label: 'Indemnisé' },
  { code: 'REJECTED', label: 'Rejeté' },
  { code: 'CLOSED', label: 'Clos' }
];

// @i18n-keys label description
export const patrimoineModule: DataModule = {
  key: 'patrimoine',
  entities: [
    {
      name: 'assets',
      totalFilters: ['status'],
      model: 'Asset',
      label: 'Actifs du patrimoine',
      description:
        'Actifs du patrimoine personnel (immobilier, comptes, véhicules, parts…). La valeur actuelle est dans asset_current_values, pas ici.',
      tenantPath: 'tenantId',
      feature: 'PATRIMOINE',
      permissions: [PATRIMOINE_PERSONAL_VIEW],
      rowRestriction: PERSONAL_ONLY,
      currency: { field: 'currency' },
      columns: [
        id,
        text('name', 'name', 'Nom'),
        choice('asset_class', 'assetClass', 'Catégorie', ASSET_CLASSES),
        choice('status', 'status', 'Statut', ASSET_STATUSES),
        averageOnly(count('exchange_rate_to_xof', 'exchangeRateToXof', 'Taux de change vers XOF', 'Taux de change.')),
        money('acquisition_cost', 'acquisitionCost', 'Coût d’acquisition'),
        day('acquisition_date', 'acquisitionDate', 'Date d’acquisition'),
        day('disposed_at', 'disposedAt', 'Date de cession'),
        text('holding_entity_id', 'holdingEntityId', 'Identifiant de l’entité détentrice'),
        text('holding_entity_name', 'holdingEntity.name', 'Entité détentrice'),
        ...propertyColumns(),
        text('notes', 'notes', 'Notes'),
        member('created_by_name', 'createdByUserId', 'Créé par'),
        moment('created_at', 'createdAt', 'Date de création')
      ],
      relations: [
        many('property', 'properties', 'property_id'),
        many('holding_entity', 'holding_entities', 'holding_entity_id'),
        {
          name: 'current_value',
          view: 'asset_current_values',
          localColumn: 'id',
          remoteColumn: 'id',
          cardinality: 'one-to-one'
        },
        children('valuations', 'asset_valuations', 'asset_id'),
        children('loans', 'property_loans', 'asset_id'),
        children('documents', 'patrimony_documents', 'asset_id'),
        children('holdings', 'property_holdings', 'asset_id')
      ]
    },
    {
      name: 'asset_current_values',
      totalFilters: ['status'],
      model: 'Asset',
      label: 'Valeur actuelle des actifs',
      description:
        'Une ligne par actif du patrimoine personnel, avec sa valeur actuelle : la dernière valorisation à ce jour, dans la devise de cette valorisation ; vide si l’actif n’a jamais été estimé, ou si son bien n’est plus confié à l’agence (mandat révoqué). Total du patrimoine comme à l’écran : SUM(current_value) par devise, avec status = ACTIVE, ou DISPOSED si disposed_at est à venir. L’écran convertit en francs CFA avec exchange_rate_to_xof et laisse de côté un actif sans taux. Dettes non déduites (property_loans). Ne pas ajouter property_current_values : un actif immobilier y est déjà.',
      tenantPath: 'tenantId',
      feature: 'PATRIMOINE',
      permissions: [PATRIMOINE_PERSONAL_VIEW, 'PROPERTIES_VIEW'],
      rowRestriction: PERSONAL_ONLY,
      currency: { field: 'currency', latest: true },
      columns: [
        id,
        text('name', 'name', 'Nom'),
        choice('asset_class', 'assetClass', 'Catégorie', ASSET_CLASSES),
        choice('status', 'status', 'Statut', ASSET_STATUSES),
        day('disposed_at', 'disposedAt', 'Date de cession'),
        text('holding_entity_id', 'holdingEntityId', 'Identifiant de l’entité détentrice'),
        text('holding_entity_name', 'holdingEntity.name', 'Entité détentrice'),
        ...propertyColumns(),
        {
          name: 'current_value',
          type: 'currency',
          label: 'Valeur actuelle',
          compute: { op: 'coalesce', args: latestAssetValuation('estimatedValue') }
        },
        {
          name: 'valued_on',
          type: 'date',
          label: 'Date de la dernière valorisation',
          compute: { op: 'coalesce', args: latestAssetValuation('valuatedAt') }
        },
        {
          name: 'method',
          type: 'enum',
          label: 'Méthode',
          values: VALUATION_METHODS,
          compute: { op: 'coalesce', args: latestAssetValuation('method') }
        },
        averageOnly(count('exchange_rate_to_xof', 'exchangeRateToXof', 'Taux de change vers XOF', 'Taux de change.'))
      ],
      relations: [
        { name: 'asset', view: 'assets', localColumn: 'id', remoteColumn: 'id', cardinality: 'one-to-one' },
        many('property', 'properties', 'property_id'),
        many('holding_entity', 'holding_entities', 'holding_entity_id'),
        children('valuations', 'asset_valuations', 'asset_id')
      ]
    },
    {
      name: 'property_current_values',
      totalFilters: ['in_portfolio'],
      model: 'Property',
      label: 'Valeur actuelle des biens',
      description:
        "Une ligne par bien, avec sa valeur actuelle : sa dernière valorisation, dans la devise de celle-ci ; vide si le bien n’a jamais été estimé. Valeur du portefeuille de l’agence : SUM(current_value) par devise, avec in_portfolio = 'YES' dans WHERE, comme l’écran : bien de l’agence, ni vendu ni archivé, dont l’actif n’est ni cédé ni archivé.",
      // Remplacé par la règle des biens, comme pour la vue properties.
      tenantPath: 'tenantId',
      feature: 'PATRIMOINE',
      permissions: ['PROPERTIES_VIEW'],
      currency: { field: 'currency', latest: true },
      columns: [
        id,
        text('reference', 'internalReference', 'Référence'),
        text('title', 'title', 'Titre'),
        PROPERTY_OWNERSHIP_TYPE,
        choice('status', 'status', 'Statut', PROPERTY_STATUSES),
        {
          name: 'current_value',
          type: 'currency',
          label: 'Valeur actuelle',
          compute: latestPropertyValuation('estimatedValue')
        },
        {
          name: 'in_portfolio',
          type: 'enum',
          label: 'Compté dans la valeur du portefeuille',
          values: [
            { code: 'YES', label: 'Oui' },
            { code: 'NO', label: 'Non' }
          ],
          // Comme HELD_PROPERTY_FILTER (lib/patrimoine/held-property.ts), sans montrer l'actif.
          compute: {
            op: 'firstMatch',
            rules: [
              {
                when: [
                  { field: 'ownershipType', op: 'eq', value: 'TENANT' },
                  { field: 'status', op: 'notIn', values: ['SOLD', 'ARCHIVED'] },
                  { op: 'notExists', relation: 'asset', where: [{ field: 'status', op: 'ne', value: 'ACTIVE' }] }
                ],
                then: 'YES'
              },
              { when: [{ field: 'status', op: 'isNotNull' }], then: 'NO' }
            ]
          }
        },
        {
          name: 'valued_on',
          type: 'date',
          label: 'Date de la dernière valorisation',
          compute: latestPropertyValuation('valuatedAt')
        },
        {
          name: 'method',
          type: 'enum',
          label: 'Méthode',
          values: VALUATION_METHODS,
          compute: latestPropertyValuation('method')
        }
      ],
      relations: [
        { name: 'property', view: 'properties', localColumn: 'id', remoteColumn: 'id', cardinality: 'one-to-one' },
        children('valuations', 'asset_valuations', 'property_id')
      ]
    },
    {
      name: 'asset_valuations',
      model: 'AssetValuation',
      label: 'Valorisations',
      description:
        'Historique des estimations de valeur d’un bien ou d’un actif. Un même bien peut y figurer plusieurs fois, même à une seule date. Valeur actuelle et total du patrimoine : asset_current_values ; valeur actuelle des biens : property_current_values.',
      tenantPath: 'tenantId',
      feature: 'PATRIMOINE',
      permissions: ['PROPERTIES_VIEW'],
      rowRestriction: PERSONAL_UNLESS_PROPERTY,
      currency: { field: 'currency' },
      snapshot: { columns: ['id'], current: 'property_current_values.current_value' },
      columns: [
        id,
        ...propertyColumns(),
        PROPERTY_OWNERSHIP,
        assetColumn,
        day('valuated_at', 'valuatedAt', 'Date de valorisation'),
        perSnapshot(money('estimated_value', 'estimatedValue', 'Valeur estimée')),
        perSnapshot(money('acquisition_cost', 'acquisitionCost', 'Coût d’acquisition')),
        day('acquisition_date', 'acquisitionDate', 'Date d’acquisition'),
        choice('method', 'method', 'Méthode', VALUATION_METHODS),
        text('source', 'source', 'Source'),
        choice('reliability', 'reliability', 'Fiabilité', [
          { code: 'HIGH', label: 'Élevée' },
          { code: 'MEDIUM', label: 'Moyenne' },
          { code: 'LOW', label: 'Faible' }
        ]),
        text('notes', 'notes', 'Notes'),
        moment('created_at', 'createdAt', 'Date de saisie')
      ],
      relations: [many('property', 'properties', 'property_id'), many('asset', 'assets', 'asset_id')]
    },
    {
      name: 'property_loans',
      totalFilters: ['status'],
      model: 'PropertyLoan',
      label: 'Prêts et dettes',
      description:
        'Prêts d’un bien, ou dettes personnelles quand le bien est vide. Le capital restant dû est la valeur saisie, non recalculée ; une dette est due si elle est active ou défaillante.',
      tenantPath: 'tenantId',
      feature: 'PATRIMOINE',
      permissions: ['PROPERTIES_VIEW'],
      rowRestriction: PERSONAL_UNLESS_PROPERTY,
      currency: { field: 'currency' },
      columns: [
        id,
        ...propertyColumns(),
        PROPERTY_OWNERSHIP,
        assetColumn,
        text('lender', 'lender', 'Prêteur'),
        money('capital_amount', 'capitalAmount', 'Capital emprunté'),
        money('remaining_capital', 'remainingCapital', 'Capital restant dû'),
        averageOnly(count('interest_rate', 'interestRate', 'Taux d’intérêt (%)', 'Pourcentage.')),
        money('monthly_payment', 'monthlyPayment', 'Mensualité'),
        day('start_date', 'startDate', 'Date de début'),
        day('end_date', 'endDate', 'Date de fin'),
        choice('status', 'status', 'Statut', [
          { code: 'ACTIVE', label: 'Actif' },
          { code: 'CLOSED', label: 'Clôturé' },
          { code: 'DEFAULTED', label: 'Défaillant' }
        ]),
        moment('created_at', 'createdAt', 'Date de création')
      ],
      relations: [many('property', 'properties', 'property_id'), many('asset', 'assets', 'asset_id')]
    },
    {
      name: 'property_expenses',
      model: 'PropertyExpense',
      label: 'Dépenses des biens',
      description:
        'Dépenses payées sur les biens. Chaque ligne est un paiement réel, quelle que soit sa périodicité : SUM(amount) les additionne, comme l’écran. Les dépenses capitalisées relèvent du coût de revient, pas des charges courantes ; une dépense périodique n’a qu’une ligne.',
      tenantPath: 'tenantId',
      feature: 'PATRIMOINE',
      permissions: ['PROPERTIES_VIEW'],
      currency: { field: 'currency' },
      columns: [
        id,
        ...propertyColumns(),
        PROPERTY_OWNERSHIP,
        choice('category', 'category', 'Catégorie', [
          { code: 'PROPERTY_TAX', label: 'Taxe foncière' },
          { code: 'CONDO_FEES', label: 'Charges de copropriété' },
          { code: 'INSURANCE', label: 'Assurance' },
          { code: 'ROUTINE_MAINTENANCE', label: 'Entretien courant' },
          { code: 'RENOVATION', label: 'Rénovation' },
          { code: 'MANAGEMENT_FEES', label: 'Honoraires de gestion' },
          { code: 'UTILITIES', label: 'Charges communes' },
          { code: 'OTHER', label: 'Autre' }
        ]),
        text('label', 'label', 'Libellé'),
        money('amount', 'amount', 'Montant'),
        day('paid_at', 'paidAt', 'Date de paiement'),
        flag('is_capitalized', 'isCapitalized', 'Capitalisée'),
        choice('payment_method', 'paymentMethod', 'Mode de paiement', [
          { code: 'MOBILE_MONEY', label: 'Mobile money' },
          { code: 'BANK_TRANSFER', label: 'Virement' },
          { code: 'CASH', label: 'Espèces' },
          { code: 'CHECK', label: 'Chèque' },
          { code: 'CARD', label: 'Carte bancaire' },
          { code: 'OTHER', label: 'Autre' }
        ]),
        flag('agency_is_buyer', 'agencyIsBuyer', 'Commandée par l’agence'),
        text('supplier_name', 'supplierName', 'Fournisseur'),
        choice('recurrence', 'recurrence', 'Périodicité', [
          { code: 'ONE_OFF', label: 'Ponctuelle' },
          { code: 'MONTHLY', label: 'Mensuelle' },
          { code: 'QUARTERLY', label: 'Trimestrielle' },
          { code: 'ANNUAL', label: 'Annuelle' }
        ]),
        day('recurrence_end_date', 'recurrenceEndDate', 'Fin de la périodicité'),
        text('notes', 'notes', 'Notes'),
        moment('created_at', 'createdAt', 'Date de saisie')
      ],
      relations: [
        many('property', 'properties', 'property_id'),
        children('insurance_claims', 'insurance_claims', 'expense_id')
      ]
    },
    {
      name: 'work_programs',
      totalFilters: ['status'],
      model: 'WorkProgram',
      label: 'Programmes de travaux',
      description:
        'Travaux planifiés sur les biens, coût estimé et coût réel ; avec un chantier rattaché, le coût réel vient du chantier. Les annulés restent listés.',
      tenantPath: 'tenantId',
      feature: 'PATRIMOINE',
      permissions: ['PROPERTIES_VIEW'],
      currency: { field: 'currency' },
      columns: [
        id,
        ...propertyColumns(),
        text('title', 'title', 'Titre'),
        text('description', 'description', 'Description'),
        choice('status', 'status', 'Statut', [
          { code: 'PLANNED', label: 'Prévu' },
          { code: 'IN_PROGRESS', label: 'En cours' },
          { code: 'COMPLETED', label: 'Terminé' },
          { code: 'CANCELLED', label: 'Annulé' }
        ]),
        money('estimated_cost', 'estimatedCost', 'Coût estimé'),
        money('actual_cost', 'actualCost', 'Coût réel'),
        day('planned_date', 'plannedDate', 'Date prévue'),
        day('completed_date', 'completedDate', 'Date d’achèvement'),
        flag('is_capitalized', 'isCapitalized', 'Capitalisé'),
        text('construction_site_id', 'constructionSiteId', 'Identifiant du chantier'),
        text('construction_site_name', 'site.name', 'Chantier'),
        moment('created_at', 'createdAt', 'Date de création')
      ],
      relations: [
        many('property', 'properties', 'property_id'),
        many('construction_site', 'construction_sites', 'construction_site_id')
      ]
    },
    {
      name: 'patrimony_documents',
      model: 'PatrimonyDocument',
      label: 'Documents du patrimoine',
      description:
        'Titres, actes et autres pièces du patrimoine avec leur échéance, sans les fichiers. Les documents rattachés aux biens eux-mêmes sont une autre liste.',
      tenantPath: 'tenantId',
      feature: 'PATRIMOINE',
      permissions: ['PROPERTIES_VIEW'],
      rowRestriction: PERSONAL_UNLESS_PROPERTY,
      columns: [
        id,
        text('title', 'title', 'Titre'),
        choice('document_type', 'type', 'Type de document', [
          { code: 'TITLE_DEED', label: 'Titre de propriété' },
          { code: 'NOTARIAL_DEED', label: 'Acte notarié' },
          { code: 'TAX_DOCUMENT', label: 'Document fiscal' },
          { code: 'INSURANCE', label: 'Assurance' },
          { code: 'TECHNICAL_DIAGNOSIS', label: 'Diagnostic technique' },
          { code: 'FLOOR_PLAN', label: 'Plan' },
          { code: 'BUILDING_PERMIT', label: 'Permis de construire' },
          { code: 'OTHER', label: 'Autre' }
        ]),
        ...propertyColumns(),
        assetColumn,
        day('expires_at', 'expiresAt', 'Date d’expiration'),
        moment('created_at', 'createdAt', 'Date d’ajout')
      ],
      relations: [many('property', 'properties', 'property_id'), many('asset', 'assets', 'asset_id')]
    },
    {
      name: 'holding_entities',
      model: 'HoldingEntity',
      label: 'Entités détentrices',
      description: 'Sociétés, SCI et personnes qui détiennent le patrimoine, avec leur entité mère.',
      tenantPath: 'tenantId',
      feature: 'PATRIMOINE',
      permissions: [PATRIMOINE_PERSONAL_VIEW],
      rowRestriction: PERSONAL_ONLY,
      columns: [
        id,
        text('name', 'name', 'Nom'),
        choice('legal_form', 'legalForm', 'Forme juridique', [
          { code: 'SCI', label: 'SCI' },
          { code: 'HOLDING', label: 'Holding' },
          { code: 'COMPANY', label: 'Société' },
          { code: 'INDIVIDUAL', label: 'Personne physique' },
          { code: 'OTHER', label: 'Autre' }
        ]),
        choice('country', 'country', 'Pays fiscal', [
          { code: 'CI', label: 'Côte d’Ivoire' },
          { code: 'ML', label: 'Mali' }
        ]),
        text('rccm', 'rccm', 'RCCM'),
        text('contact_id', 'contactId', 'Identifiant du contact'),
        contactName('contact_name', 'contact', 'Contact'),
        text('parent_entity_id', 'parentEntityId', 'Identifiant de l’entité mère'),
        text('parent_entity_name', 'parentEntity.name', 'Entité mère'),
        choice('fiscal_owner_kind', 'fiscalOwnerKind', 'Type de redevable', [
          { code: 'ANY', label: 'Tous' },
          { code: 'INDIVIDUAL', label: 'Personne physique' },
          { code: 'COMPANY', label: 'Personne morale' }
        ]),
        {
          name: 'property_count',
          type: 'number',
          label: 'Nombre de biens',
          compute: { op: 'countOf', relation: 'holdings', where: [{ field: 'propertyId', op: 'isNotNull' }] }
        },
        flag('is_active', 'isActive', 'Active'),
        text('notes', 'notes', 'Notes'),
        moment('created_at', 'createdAt', 'Date de création')
      ],
      relations: [
        many('contact', 'contacts', 'contact_id'),
        many('parent', 'holding_entities', 'parent_entity_id'),
        children('holdings', 'property_holdings', 'entity_id'),
        children('assets', 'assets', 'holding_entity_id')
      ]
    },
    {
      name: 'property_holdings',
      model: 'PropertyHolding',
      label: 'Quotes-parts de détention',
      description:
        'Part de chaque entité détentrice dans un bien ou un actif. Une quote-part dont la date d’effet est future est exclue de la consolidation.',
      tenantPath: 'tenantId',
      feature: 'PATRIMOINE',
      permissions: [PATRIMOINE_PERSONAL_VIEW],
      rowRestriction: PERSONAL_ONLY,
      columns: [
        id,
        text('entity_id', 'entityId', 'Identifiant de l’entité'),
        text('entity_name', 'entity.name', 'Entité détentrice'),
        ...propertyColumns(),
        assetColumn,
        text('asset_name', 'asset.name', 'Nom de l’actif'),
        averageOnly(count('share_percent', 'sharePercent', 'Quote-part (%)', 'Pourcentage.')),
        day('effective_from', 'effectiveFrom', 'Depuis le'),
        text('notes', 'notes', 'Notes')
      ],
      relations: [
        many('entity', 'holding_entities', 'entity_id'),
        many('property', 'properties', 'property_id'),
        many('asset', 'assets', 'asset_id')
      ]
    },
    {
      name: 'patrimony_scenarios',
      model: 'PatrimonyScenario',
      label: 'Scénarios de projection',
      description: 'Scénarios de projection enregistrés ; leurs hypothèses et résultats se consultent à l’écran.',
      tenantPath: 'tenantId',
      feature: 'PATRIMOINE',
      permissions: [PATRIMOINE_PERSONAL_VIEW],
      rowRestriction: PERSONAL_ONLY,
      columns: [
        id,
        text('name', 'name', 'Nom'),
        averageOnly(count('horizon_years', 'horizonYears', 'Horizon (années)')),
        choice('base_scenario', 'baseScenario', 'Scénario de base', [
          { code: 'PRUDENT', label: 'Prudent' },
          { code: 'CENTRAL', label: 'Central' },
          { code: 'OPTIMISTIC', label: 'Optimiste' }
        ]),
        member('created_by_name', 'createdByUserId', 'Créé par'),
        moment('created_at', 'createdAt', 'Date de création'),
        moment('updated_at', 'updatedAt', 'Date de modification')
      ]
    },
    {
      name: 'property_tax_profiles',
      model: 'PropertyTaxProfile',
      label: 'Profils fiscaux des biens',
      description: 'Données fiscales saisies par bien ; l’impôt estimé se calcule à l’écran, il n’est pas stocké.',
      tenantPath: 'tenantId',
      feature: 'PATRIMOINE',
      permissions: ['PROPERTIES_VIEW'],
      currency: { fixed: 'XOF', reason: 'Valeur locative saisie en francs CFA (Côte d’Ivoire et Mali).' },
      columns: [
        id,
        ...propertyColumns(),
        choice('country', 'country', 'Pays fiscal', [
          { code: 'CI', label: 'Côte d’Ivoire' },
          { code: 'ML', label: 'Mali' }
        ]),
        choice('built_status', 'builtStatus', 'Bâti ou non bâti', [
          { code: 'ANY', label: 'Tous' },
          { code: 'BUILT', label: 'Bâti' },
          { code: 'UNBUILT', label: 'Non bâti' }
        ]),
        choice('occupancy', 'occupancy', 'Occupation', [
          { code: 'ANY', label: 'Tous' },
          { code: 'MAIN_RESIDENCE', label: 'Habitation principale' },
          { code: 'OWNER_OCCUPIED', label: 'Occupé par le propriétaire' },
          { code: 'RENTED', label: 'Loué' },
          { code: 'VACANT', label: 'Vacant' }
        ]),
        money('declared_rental_value', 'declaredRentalValue', 'Valeur locative déclarée'),
        noTotal(count('exempt_until_year', 'exemptUntilYear', 'Exonéré jusqu’en (année)')),
        text('exemption_reason', 'exemptionReason', 'Motif d’exonération'),
        text('notes', 'notes', 'Notes'),
        moment('updated_at', 'updatedAt', 'Date de modification')
      ],
      relations: [many('property', 'properties', 'property_id')]
    },
    {
      name: 'property_yield_assumptions',
      model: 'PropertyYieldAssumption',
      label: 'Hypothèses de rendement',
      description: 'Hypothèses de projection du rendement saisies par bien ; le rendement n’est pas stocké.',
      tenantPath: 'tenantId',
      feature: 'PATRIMOINE',
      permissions: ['PROPERTIES_VIEW'],
      columns: [
        id,
        ...propertyColumns(),
        averageOnly(count('years', 'years', 'Horizon (années)')),
        averageOnly(percentOfFraction('value_growth_rate', 'valueGrowthRate', 'Évolution de la valeur (%)')),
        averageOnly(percentOfFraction('rent_growth_rate', 'rentGrowthRate', 'Évolution des loyers (%)')),
        averageOnly(percentOfFraction('expense_growth_rate', 'expenseGrowthRate', 'Évolution des charges (%)')),
        averageOnly(percentOfFraction('vacancy_rate', 'vacancyRate', 'Vacance locative (%)')),
        moment('updated_at', 'updatedAt', 'Date de modification')
      ],
      relations: [many('property', 'properties', 'property_id')]
    },
    {
      name: 'insurance_policies',
      totalFilters: ['expiry_status'],
      model: 'InsurancePolicy',
      label: 'Contrats d’assurance',
      description:
        'Contrats d’assurance des biens. Une police non expirée peut être à venir : elle est en cours si la date du jour est entre son début et sa fin.',
      tenantPath: 'tenantId',
      feature: 'PATRIMOINE',
      permissions: ['PROPERTIES_VIEW'],
      currency: { field: 'currency' },
      columns: [
        id,
        ...propertyColumns(),
        text('insurer', 'insurer', 'Assureur'),
        text('policy_number', 'policyNumber', 'Numéro de police'),
        choice('coverage_type', 'coverageType', 'Couverture', [
          { code: 'MULTIRISK_HOME', label: 'Multirisque habitation' },
          { code: 'MULTIRISK_BUILDING', label: 'Multirisque immeuble' },
          { code: 'OWNER_LIABILITY', label: 'Responsabilité du propriétaire' },
          { code: 'OTHER', label: 'Autre' }
        ]),
        day('start_date', 'startDate', 'Date de début'),
        day('end_date', 'endDate', 'Date de fin'),
        money('annual_premium', 'annualPremium', 'Prime annuelle'),
        {
          name: 'claim_count',
          type: 'number',
          label: 'Nombre de sinistres',
          compute: { op: 'countOf', relation: 'claims' }
        },
        {
          name: 'expiry_status',
          type: 'enum',
          label: 'Expiration',
          values: [
            { code: 'EXPIRED', label: 'Expirée' },
            { code: 'NOT_EXPIRED', label: 'Non expirée' }
          ],
          compute: {
            op: 'firstMatch',
            rules: [
              { when: [{ field: 'endDate', op: 'beforeToday' }], then: 'EXPIRED' },
              { when: [{ field: 'endDate', op: 'isNotNull' }], then: 'NOT_EXPIRED' }
            ]
          }
        },
        text('notes', 'notes', 'Notes'),
        member('created_by_name', 'createdByUserId', 'Créé par'),
        moment('created_at', 'createdAt', 'Date de création')
      ],
      relations: [many('property', 'properties', 'property_id'), children('claims', 'insurance_claims', 'policy_id')]
    },
    {
      name: 'insurance_claims',
      totalFilters: ['status'],
      model: 'InsuranceClaim',
      label: 'Sinistres',
      description:
        'Sinistres déclarés aux assureurs : montant réclamé, indemnisé et franchise. Un sinistre rejeté n’est pas indemnisé.',
      tenantPath: 'tenantId',
      feature: 'PATRIMOINE',
      permissions: ['PROPERTIES_VIEW'],
      currency: { field: 'currency' },
      columns: [
        id,
        ...propertyColumns(),
        text('policy_id', 'policyId', 'Identifiant du contrat'),
        text('insurer', 'policy.insurer', 'Assureur'),
        text('policy_number', 'policy.policyNumber', 'Numéro de police'),
        text('ticket_id', 'ticketId', 'Identifiant du ticket'),
        text('expense_id', 'expenseId', 'Identifiant de la dépense'),
        day('occurred_at', 'occurredAt', 'Date du sinistre'),
        day('declared_at', 'declaredAt', 'Date de déclaration'),
        choice('cause', 'cause', 'Cause', [
          { code: 'WATER_DAMAGE', label: 'Dégât des eaux' },
          { code: 'FIRE', label: 'Incendie' },
          { code: 'THEFT', label: 'Vol' },
          { code: 'STRUCTURAL', label: 'Dommage structurel' },
          { code: 'STORM', label: 'Tempête' },
          { code: 'OTHER', label: 'Autre' }
        ]),
        text('description', 'description', 'Description'),
        choice('status', 'status', 'Statut', CLAIM_STATUSES),
        money('claimed_amount', 'claimedAmount', 'Montant réclamé'),
        money('indemnified_amount', 'indemnifiedAmount', 'Montant indemnisé'),
        averageOnly(money('deductible', 'deductible', 'Franchise')),
        text('rejection_reason', 'rejectionReason', 'Motif de rejet'),
        day('insurer_notified_at', 'insurerNotifiedAt', 'Assureur prévenu le'),
        day('expertise_at', 'expertiseAt', 'Date d’expertise'),
        day('settled_at', 'settledAt', 'Date d’indemnisation'),
        day('rejected_at', 'rejectedAt', 'Date de rejet'),
        day('closed_at', 'closedAt', 'Date de clôture'),
        {
          name: 'document_count',
          type: 'number',
          label: 'Nombre de documents',
          compute: { op: 'countOf', relation: 'documents' }
        },
        member('created_by_name', 'createdByUserId', 'Créé par')
      ],
      relations: [
        many('property', 'properties', 'property_id'),
        many('policy', 'insurance_policies', 'policy_id'),
        many('expense', 'property_expenses', 'expense_id'),
        children('documents', 'insurance_claim_documents', 'claim_id'),
        children('history', 'insurance_claim_history', 'claim_id')
      ]
    },
    {
      name: 'insurance_claim_documents',
      model: 'InsuranceClaimDocument',
      label: 'Pièces des sinistres',
      description: 'Pièces jointes à un sinistre : nature et nom, sans les fichiers.',
      tenantPath: 'tenantId',
      feature: 'PATRIMOINE',
      permissions: ['PROPERTIES_VIEW'],
      columns: [
        id,
        text('claim_id', 'claimId', 'Identifiant du sinistre'),
        text('property_reference', 'claim.property.internalReference', 'Référence du bien'),
        choice('kind', 'kind', 'Nature de la pièce', [
          { code: 'PHOTO_BEFORE', label: 'Photo avant' },
          { code: 'PHOTO_AFTER', label: 'Photo après' },
          { code: 'QUOTE', label: 'Devis' },
          { code: 'EXPERT_REPORT', label: 'Rapport d’expert' },
          { code: 'INSURER_LETTER', label: 'Courrier de l’assureur' },
          { code: 'INVOICE', label: 'Facture' }
        ]),
        text('document_name', 'document.fileName', 'Nom du document'),
        moment('created_at', 'createdAt', 'Date d’ajout')
      ],
      relations: [many('claim', 'insurance_claims', 'claim_id')]
    },
    {
      name: 'insurance_claim_history',
      model: 'InsuranceClaimStatusHistory',
      label: 'Suivi des sinistres',
      description: 'Changements de statut des sinistres, avec la note et l’auteur.',
      tenantPath: 'tenantId',
      feature: 'PATRIMOINE',
      permissions: ['PROPERTIES_VIEW'],
      columns: [
        id,
        text('claim_id', 'claimId', 'Identifiant du sinistre'),
        text('property_reference', 'claim.property.internalReference', 'Référence du bien'),
        choice('from_status', 'fromStatus', 'Ancien statut', CLAIM_STATUSES),
        choice('to_status', 'toStatus', 'Nouveau statut', CLAIM_STATUSES),
        text('note', 'note', 'Note'),
        member('changed_by_name', 'changedByUserId', 'Modifié par'),
        moment('changed_at', 'changedAt', 'Date du changement')
      ],
      relations: [many('claim', 'insurance_claims', 'claim_id')]
    },
    {
      name: 'land_regularizations',
      totalFilters: ['status'],
      model: 'LandRegularization',
      label: 'Régularisations foncières',
      description: 'Dossiers de régularisation foncière par bien ; l’avancement se lit sur leurs étapes.',
      tenantPath: 'tenantId',
      feature: 'PATRIMOINE',
      permissions: ['PROPERTIES_VIEW'],
      currency: { fixed: 'XOF', reason: 'Les coûts des étapes sont saisis en francs CFA.' },
      columns: [
        id,
        ...propertyColumns(),
        choice('track', 'track', 'Filière', [
          { code: 'CI_ACD', label: 'Côte d’Ivoire — de l’attestation villageoise au titre foncier' },
          { code: 'PERSONNALISEE', label: 'Personnalisée' }
        ]),
        choice('status', 'status', 'Statut', [
          { code: 'EN_COURS', label: 'En cours' },
          { code: 'TERMINEE', label: 'Terminé' },
          { code: 'ABANDONNEE', label: 'Abandonné' }
        ]),
        day('start_date', 'startDate', 'Date de début'),
        day('ended_at', 'endedAt', 'Date de fin'),
        { name: 'step_count', type: 'number', label: 'Nombre d’étapes', compute: { op: 'countOf', relation: 'steps' } },
        {
          name: 'completed_step_count',
          type: 'number',
          label: 'Étapes terminées',
          compute: { op: 'countOf', relation: 'steps', where: [{ field: 'status', op: 'eq', value: 'TERMINEE' }] }
        },
        {
          name: 'required_step_count',
          type: 'number',
          label: 'Étapes obligatoires',
          compute: { op: 'countOf', relation: 'steps', where: [{ field: 'required', op: 'eq', value: true }] }
        },
        {
          name: 'total_cost',
          type: 'currency',
          label: 'Coût total',
          compute: { op: 'sumOf', relation: 'steps', field: 'costXof' }
        },
        text('notes', 'notes', 'Notes'),
        member('created_by_name', 'createdByUserId', 'Créé par'),
        moment('created_at', 'createdAt', 'Date de création')
      ],
      relations: [
        many('property', 'properties', 'property_id'),
        children('steps', 'land_regularization_steps', 'regularization_id')
      ]
    },
    {
      name: 'land_regularization_steps',
      totalFilters: ['status'],
      model: 'LandRegularizationStep',
      label: 'Étapes de régularisation',
      description: 'Étapes d’un dossier foncier : statut, échéance et coût en francs CFA.',
      tenantPath: 'tenantId',
      feature: 'PATRIMOINE',
      permissions: ['PROPERTIES_VIEW'],
      currency: { fixed: 'XOF', reason: 'Le coût d’une étape est saisi en francs CFA.' },
      columns: [
        id,
        text('regularization_id', 'regularizationId', 'Identifiant du dossier'),
        text('property_reference', 'regularization.property.internalReference', 'Référence du bien'),
        noTotal(count('sort_order', 'sortOrder', 'Ordre d’affichage')),
        text('label', 'label', 'Libellé'),
        flag('required', 'required', 'Obligatoire'),
        choice('status', 'status', 'Statut', [
          { code: 'A_FAIRE', label: 'À faire' },
          { code: 'EN_COURS', label: 'En cours' },
          { code: 'TERMINEE', label: 'Terminée' },
          { code: 'BLOQUEE', label: 'Bloquée' }
        ]),
        day('started_at', 'startedAt', 'Date de début'),
        day('completed_at', 'completedAt', 'Date de fin'),
        day('due_date', 'dueDate', 'Échéance'),
        money('cost', 'costXof', 'Coût'),
        text('notes', 'notes', 'Notes')
      ],
      relations: [many('regularization', 'land_regularizations', 'regularization_id')]
    },
    {
      name: 'external_access_grants',
      model: 'ExternalAccessGrant',
      label: 'Accès externes',
      description:
        'Accès en lecture accordés à des tiers (notaire, comptable, banquier). Actif tant qu’il n’est ni révoqué ni expiré.',
      tenantPath: 'tenantId',
      feature: 'PATRIMOINE',
      permissions: ['PROPERTIES_VIEW'],
      columns: [
        id,
        choice('access_type', 'type', 'Type de tiers', [
          { code: 'NOTARY', label: 'Notaire' },
          { code: 'ACCOUNTANT', label: 'Expert-comptable' },
          { code: 'BANKER', label: 'Banquier' }
        ]),
        text('recipient_name', 'recipientName', 'Destinataire'),
        text('recipient_email', 'recipientEmail', 'E-mail du destinataire'),
        text('owner_client_id', 'ownerClientId', 'Identifiant du propriétaire'),
        {
          name: 'owner_name',
          type: 'string',
          label: 'Propriétaire',
          compute: { op: 'clientName', client: 'ownerClient' }
        },
        {
          name: 'property_count',
          type: 'number',
          label: 'Nombre de biens',
          compute: { op: 'countOf', relation: 'properties' }
        },
        {
          name: 'document_count',
          type: 'number',
          label: 'Nombre de documents',
          compute: { op: 'countOf', relation: 'documents' }
        },
        // Codes des rubriques (VALUATIONS, LOANS, EXPENSES, RENTS…), séparés par une virgule.
        text('sections', 'sections', 'Rubriques partagées'),
        moment('expires_at', 'expiresAt', 'Expire le'),
        moment('revoked_at', 'revokedAt', 'Révoqué le'),
        count('view_count', 'viewCount', 'Nombre de consultations'),
        moment('last_viewed_at', 'lastViewedAt', 'Dernière consultation'),
        member('created_by_name', 'createdByUserId', 'Créé par'),
        moment('created_at', 'createdAt', 'Date de création')
      ],
      relations: [
        many('owner', 'clients', 'owner_client_id'),
        children('properties', 'external_access_properties', 'grant_id'),
        children('entities', 'external_access_entities', 'grant_id'),
        children('documents', 'external_access_documents', 'grant_id')
      ]
    },
    {
      name: 'external_access_properties',
      model: 'ExternalAccessGrantProperty',
      label: 'Biens partagés avec des tiers',
      description: 'Biens couverts par un accès externe ; vérifier sur l’accès s’il est encore actif.',
      tenantPath: 'tenantId',
      feature: 'PATRIMOINE',
      permissions: ['PROPERTIES_VIEW'],
      columns: [
        id,
        text('grant_id', 'grantId', 'Identifiant de l’accès'),
        text('recipient_name', 'grant.recipientName', 'Destinataire'),
        ...propertyColumns()
      ],
      relations: [many('grant', 'external_access_grants', 'grant_id'), many('property', 'properties', 'property_id')]
    },
    {
      name: 'external_access_entities',
      model: 'ExternalAccessGrantEntity',
      label: 'Entités partagées avec des tiers',
      description: 'Entités détentrices couvertes par un accès externe.',
      tenantPath: 'tenantId',
      feature: 'PATRIMOINE',
      permissions: [PATRIMOINE_PERSONAL_VIEW],
      rowRestriction: PERSONAL_ONLY,
      columns: [
        id,
        text('grant_id', 'grantId', 'Identifiant de l’accès'),
        text('recipient_name', 'grant.recipientName', 'Destinataire'),
        text('entity_id', 'entityId', 'Identifiant de l’entité'),
        text('entity_name', 'entity.name', 'Entité détentrice')
      ],
      relations: [many('grant', 'external_access_grants', 'grant_id'), many('entity', 'holding_entities', 'entity_id')]
    },
    {
      name: 'external_access_documents',
      model: 'ExternalAccessGrantDocument',
      label: 'Documents partagés avec des tiers',
      description: 'Documents cochés dans un accès externe : leur nom, jamais le fichier.',
      tenantPath: 'tenantId',
      feature: 'PATRIMOINE',
      permissions: ['PROPERTIES_VIEW'],
      columns: [
        id,
        text('grant_id', 'grantId', 'Identifiant de l’accès'),
        text('recipient_name', 'grant.recipientName', 'Destinataire'),
        ...propertyColumns(),
        text('document_name', 'document.fileName', 'Nom du document')
      ],
      relations: [many('grant', 'external_access_grants', 'grant_id'), many('property', 'properties', 'property_id')]
    },
    {
      name: 'owner_portal_settings',
      model: 'OwnerPortalSettings',
      label: 'Réglages du portail propriétaire',
      description:
        'Ce que le portail propriétaire montre du patrimoine. Aucune ligne signifie les réglages par défaut, tout affiché.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['TENANT_SETTINGS_VIEW'],
      columns: [
        id,
        flag('patrimony_enabled', 'patrimonyEnabled', 'Patrimoine visible'),
        flag('show_valuation', 'patrimonyShowValuation', 'Valeur visible'),
        flag('show_yield', 'patrimonyShowYield', 'Rendement visible'),
        flag('show_loans', 'patrimonyShowLoans', 'Prêts visibles'),
        flag('show_works', 'patrimonyShowWorks', 'Travaux visibles'),
        flag('show_documents', 'patrimonyShowDocuments', 'Documents visibles'),
        member('updated_by_name', 'updatedByUserId', 'Modifié par'),
        moment('updated_at', 'updatedAt', 'Date de modification')
      ]
    },
    {
      name: 'patrimony_cash_plan_settings',
      model: 'PatrimonyCashPlanSettings',
      label: 'Réglages du plan de trésorerie',
      description: 'Jour et mois d’échéance de la taxe foncière retenus dans le plan de trésorerie.',
      tenantPath: 'tenantId',
      feature: 'PATRIMOINE',
      permissions: ['PROPERTIES_VIEW'],
      columns: [
        id,
        noTotal(
          count(
            'property_tax_due_month',
            'propertyTaxDueMonth',
            'Mois d’échéance de la taxe foncière',
            'Numéro de mois.'
          )
        ),
        noTotal(
          count('property_tax_due_day', 'propertyTaxDueDay', 'Jour d’échéance de la taxe foncière', 'Numéro de jour.')
        ),
        member('updated_by_name', 'updatedByUserId', 'Modifié par'),
        moment('updated_at', 'updatedAt', 'Date de modification')
      ]
    }
  ],
  exclusions: {},
  pending: []
};
