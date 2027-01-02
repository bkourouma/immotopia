import { averageOnly, within } from '../types';
import type { DataChildLatest, DataColumn, DataCurrency, DataModule, DataRelation } from '../types';

const XOF: DataCurrency = { fixed: 'XOF', reason: 'Montants saisis en FCFA, sans champ de devise.' };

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
const member = (name: string, localColumn: string) => many(name, 'agency_members', localColumn, 'user_id');

/** « Prénom Nom » d'un contact atteint par `via` (vide pour le contact lui-même). */
const personName = (via = '') =>
  ({ op: 'concat', args: [{ field: `${via}firstName` }, { field: `${via}lastName` }] }) as const;

const contactColumns = (via: string): DataColumn[] => [
  { name: 'contact_name', type: 'string', label: 'Contact', compute: personName(`${via}.`) },
  { name: 'contact_company', field: `${via}.legalName`, type: 'string', label: 'Raison sociale du contact' }
];

// @i18n-keys label description
const AGREEMENT_STATUSES = [
  { code: 'DRAFT', label: 'Brouillon' },
  { code: 'SIGNED', label: 'Signé' },
  { code: 'COMPLETED', label: 'Complété' },
  { code: 'CANCELLED', label: 'Annulé' }
] as const;

// @i18n-keys label description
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

const lastOffer = (field: string, accepted = false): DataChildLatest => ({
  op: 'latestOf',
  relation: 'offers',
  field,
  orderBy: ['createdAt'],
  where: accepted ? [{ field: 'status', op: 'eq', value: 'ACCEPTED' }] : []
});

// @i18n-keys label description
const COMMISSION_PAYERS = [
  { code: 'SELLER', label: 'Vendeur' },
  { code: 'BUYER', label: 'Acquéreur' }
];

// @i18n-keys label description
export const propertiesCrmModule: DataModule = {
  key: 'properties-crm',
  entities: [
    // Vues pivot (properties, contacts, clients) : visées par les relations des autres modules.
    {
      name: 'properties',
      totalFilters: ['status'],
      model: 'Property',
      label: 'Biens',
      description:
        'Un bien par ligne (biens de l’agence et biens de clients qu’elle gère), archivés et brouillons compris. Le prix est le prix affiché, pas un montant encaissé.',
      // Le générateur remplace ce filtre par la liste des biens de l'application (README, « Biens »).
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['PROPERTIES_VIEW'],
      currency: { field: 'currency' },
      columns: [
        { name: 'id', field: 'id', type: 'string', label: 'Identifiant' },
        { name: 'reference', field: 'internalReference', type: 'string', label: 'Référence' },
        { name: 'title', field: 'title', type: 'string', label: 'Titre' },
        { name: 'description', field: 'description', type: 'string', label: 'Description' },
        {
          name: 'property_type',
          field: 'propertyType',
          type: 'enum',
          label: 'Type de bien',
          values: [
            { code: 'APPARTEMENT', label: 'Appartement' },
            { code: 'MAISON_VILLA', label: 'Maison ou villa' },
            { code: 'STUDIO', label: 'Studio' },
            { code: 'DUPLEX_TRIPLEX', label: 'Duplex ou triplex' },
            { code: 'CHAMBRE_COLOCATION', label: 'Chambre en colocation' },
            { code: 'BUREAU', label: 'Bureau' },
            { code: 'BOUTIQUE_COMMERCIAL', label: 'Boutique ou local commercial' },
            { code: 'ENTREPOT_INDUSTRIEL', label: 'Entrepôt ou local industriel' },
            { code: 'TERRAIN', label: 'Terrain' },
            { code: 'IMMEUBLE', label: 'Immeuble' },
            { code: 'PARKING_BOX', label: 'Parking ou box' },
            { code: 'LOT_PROGRAMME_NEUF', label: 'Lot de programme neuf' }
          ]
        },
        {
          name: 'ownership_type',
          field: 'ownershipType',
          type: 'enum',
          label: 'Type de détention',
          values: [
            { code: 'TENANT', label: 'Détenu par l’agence' },
            { code: 'PUBLIC', label: 'Public' },
            { code: 'CLIENT', label: 'Détenu par un client' }
          ]
        },
        { name: 'status', field: 'status', type: 'enum', label: 'Statut', values: PROPERTY_STATUSES },
        {
          name: 'availability',
          field: 'availability',
          type: 'enum',
          label: 'Disponibilité',
          values: [
            { code: 'AVAILABLE', label: 'Disponible' },
            { code: 'UNAVAILABLE', label: 'Indisponible' },
            { code: 'SOON_AVAILABLE', label: 'Bientôt disponible' }
          ]
        },
        {
          name: 'transaction_modes',
          field: 'transactionModes',
          type: 'string',
          label: 'Modes de transaction',
          description: 'SALE (vente), RENTAL (location), SHORT_TERM (courte durée), séparés par une virgule.'
        },
        {
          name: 'furnishing_status',
          field: 'furnishingStatus',
          type: 'enum',
          label: 'Ameublement',
          values: [
            { code: 'FURNISHED', label: 'Meublé' },
            { code: 'UNFURNISHED', label: 'Non meublé' },
            { code: 'PARTIALLY_FURNISHED', label: 'Partiellement meublé' }
          ]
        },
        { name: 'address', field: 'address', type: 'string', label: 'Adresse' },
        { name: 'zone', field: 'locationZone', type: 'string', label: 'Zone' },
        { name: 'latitude', field: 'latitude', type: 'number', totals: 'AVERAGE_ONLY', label: 'Latitude' },
        { name: 'longitude', field: 'longitude', type: 'number', totals: 'AVERAGE_ONLY', label: 'Longitude' },
        within({ name: 'price', field: 'price', type: 'currency', label: 'Prix' }, ['transaction_modes']),
        within({ name: 'fees', field: 'fees', type: 'currency', label: 'Frais' }, ['transaction_modes']),
        { name: 'surface_area', field: 'surfaceArea', type: 'number', label: 'Surface (m²)' },
        { name: 'surface_useful', field: 'surfaceUseful', type: 'number', label: 'Surface utile (m²)' },
        { name: 'surface_land', field: 'surfaceTerrain', type: 'number', label: 'Surface du terrain (m²)' },
        { name: 'rooms', field: 'rooms', type: 'number', label: 'Nombre de pièces' },
        { name: 'bedrooms', field: 'bedrooms', type: 'number', label: 'Chambres' },
        { name: 'bathrooms', field: 'bathrooms', type: 'number', label: 'Salles de bain' },
        { name: 'is_published', field: 'isPublished', type: 'boolean', label: 'Publié' },
        { name: 'published_at', field: 'publishedAt', type: 'datetime', label: 'Date de publication' },
        {
          name: 'quality_score',
          field: 'qualityScore',
          type: 'number',
          totals: 'AVERAGE_ONLY',
          label: 'Score de qualité',
          description: 'Valeur du dernier enregistrement, peut différer de l’écran qui la recalcule.'
        },
        { name: 'owner_name', field: 'owner.fullName', type: 'string', label: 'Propriétaire' },
        { name: 'parent_property_id', field: 'containerParentId', type: 'string', label: 'Identifiant du bien parent' },
        {
          name: 'parent_reference',
          field: 'containerParent.internalReference',
          type: 'string',
          label: 'Référence du bien parent'
        },
        { name: 'partnership_id', field: 'partnershipId', type: 'string', label: 'Identifiant de l’association' },
        { name: 'created_at', field: 'createdAt', type: 'datetime', label: 'Date de création' },
        { name: 'updated_at', field: 'updatedAt', type: 'datetime', label: 'Dernière modification' }
      ],
      relations: [
        many('parent', 'properties', 'parent_property_id'),
        children('sub_properties', 'properties', 'parent_property_id'),
        children('visits', 'property_visits', 'property_id'),
        children('mandates', 'property_mandates', 'property_id'),
        children('documents', 'property_documents', 'property_id'),
        children('media', 'property_media', 'property_id'),
        children('ownership_shares', 'property_ownership_shares', 'property_id'),
        children('sale_mandates', 'sale_mandates', 'property_id'),
        children('deal_matches', 'deal_properties', 'property_id')
      ],
      recordPath: '/properties/{id}'
    },
    {
      name: 'contacts',
      model: 'CrmContact',
      label: 'Contacts',
      description:
        'Une fiche de contact par ligne (personne ou société), prospects, clients et archivés. Revenus et salaire sont déclaratifs. Les relances se lisent dans activities.next_action_at.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['CRM_CONTACTS_VIEW'],
      currency: XOF,
      columns: [
        { name: 'id', field: 'id', type: 'string', label: 'Identifiant' },
        {
          name: 'contact_type',
          field: 'contactType',
          type: 'enum',
          label: 'Type de contact',
          values: [
            { code: 'PERSON', label: 'Personne' },
            { code: 'COMPANY', label: 'Société' }
          ]
        },
        {
          name: 'civility',
          field: 'civility',
          type: 'enum',
          label: 'Civilité',
          values: [
            { code: 'MR', label: 'M.' },
            { code: 'MRS', label: 'Mme' },
            { code: 'MS', label: 'Mlle' },
            { code: 'DR', label: 'Dr' },
            { code: 'PROF', label: 'Pr' }
          ]
        },
        { name: 'full_name', type: 'string', label: 'Nom complet', compute: personName() },
        { name: 'first_name', field: 'firstName', type: 'string', label: 'Prénom' },
        { name: 'last_name', field: 'lastName', type: 'string', label: 'Nom de famille' },
        { name: 'legal_name', field: 'legalName', type: 'string', label: 'Raison sociale' },
        {
          name: 'legal_form',
          field: 'legalForm',
          type: 'enum',
          label: 'Forme juridique',
          values: [
            { code: 'SARL', label: 'SARL' },
            { code: 'SA', label: 'SA' },
            { code: 'EI', label: 'Entreprise individuelle' },
            { code: 'EURL', label: 'EURL' },
            { code: 'SAS', label: 'SAS' },
            { code: 'ASSOCIATION', label: 'Association à but non lucratif' },
            { code: 'OTHER', label: 'Autre' }
          ]
        },
        { name: 'trade_register', field: 'rccm', type: 'string', label: 'RCCM' },
        { name: 'representative_name', field: 'representativeName', type: 'string', label: 'Représentant' },
        { name: 'representative_role', field: 'representativeRole', type: 'string', label: 'Qualité du représentant' },
        { name: 'nationality', field: 'nationality', type: 'string', label: 'Nationalité' },
        { name: 'email', field: 'email', type: 'string', label: 'E-mail' },
        { name: 'secondary_email', field: 'emailSecondary', type: 'string', label: 'E-mail secondaire' },
        { name: 'phone', field: 'phonePrimary', type: 'string', label: 'Téléphone' },
        { name: 'secondary_phone', field: 'phoneSecondary', type: 'string', label: 'Téléphone secondaire' },
        { name: 'whatsapp_number', field: 'whatsappNumber', type: 'string', label: 'Numéro WhatsApp' },
        { name: 'address', field: 'address', type: 'string', label: 'Adresse' },
        { name: 'commune_name', field: 'commune.name', type: 'string', label: 'Commune' },
        { name: 'zone', field: 'locationZone', type: 'string', label: 'Zone' },
        { name: 'preferred_language', field: 'preferredLanguage', type: 'string', label: 'Langue préférée' },
        {
          name: 'preferred_channel',
          field: 'preferredContactChannel',
          type: 'enum',
          label: 'Canal de contact préféré',
          values: [
            { code: 'CALL', label: 'Appel téléphonique' },
            { code: 'WHATSAPP', label: 'WhatsApp' },
            { code: 'EMAIL', label: 'E-mail' },
            { code: 'SMS', label: 'SMS' }
          ]
        },
        { name: 'profession', field: 'profession', type: 'string', label: 'Profession' },
        { name: 'job_title', field: 'fonction', type: 'string', label: 'Fonction' },
        { name: 'activity_sector', field: 'sectorOfActivity', type: 'string', label: 'Secteur d’activité' },
        { name: 'employer', field: 'employer', type: 'string', label: 'Employeur' },
        {
          name: 'job_stability',
          field: 'jobStability',
          type: 'enum',
          label: 'Situation professionnelle',
          values: [
            { code: 'CDI', label: 'CDI' },
            { code: 'CDD', label: 'CDD' },
            { code: 'FREELANCE', label: 'Indépendant' },
            { code: 'INFORMAL', label: 'Secteur informel' },
            { code: 'RETIRED', label: 'Retraité' },
            { code: 'STUDENT', label: 'Étudiant' },
            { code: 'UNEMPLOYED', label: 'Sans emploi' },
            { code: 'OTHER', label: 'Autre' }
          ]
        },
        {
          name: 'borrowing_capacity',
          field: 'borrowingCapacity',
          type: 'enum',
          label: 'Capacité d’emprunt',
          values: [
            { code: 'YES', label: 'Oui' },
            { code: 'NO', label: 'Non' },
            { code: 'UNKNOWN', label: 'Inconnue' }
          ]
        },
        averageOnly({ name: 'income_min', field: 'incomeMin', type: 'currency', label: 'Revenus minimum' }),
        averageOnly({ name: 'income_max', field: 'incomeMax', type: 'currency', label: 'Revenus maximum' }),
        averageOnly({ name: 'salary', field: 'salaire', type: 'currency', label: 'Salaire' }),
        {
          name: 'status',
          field: 'status',
          type: 'enum',
          label: 'Statut',
          values: [
            { code: 'LEAD', label: 'Prospect' },
            { code: 'ACTIVE_CLIENT', label: 'Client actif' },
            { code: 'ARCHIVED', label: 'Archivé' }
          ]
        },
        {
          name: 'lead_source',
          field: 'leadSource',
          type: 'enum',
          label: 'Origine',
          values: [
            { code: 'WEBSITE', label: 'Site web' },
            { code: 'SOCIAL_MEDIA', label: 'Réseaux sociaux' },
            { code: 'REFERRAL', label: 'Recommandation' },
            { code: 'CAMPAIGN', label: 'Campagne' },
            { code: 'AGENCY', label: 'Agence' },
            { code: 'WALK_IN', label: 'Visite spontanée' },
            { code: 'PHONE_CALL', label: 'Appel téléphonique' },
            { code: 'OTHER', label: 'Autre' }
          ]
        },
        { name: 'source_detail', field: 'source', type: 'string', label: 'Source (texte libre)' },
        {
          name: 'maturity_level',
          field: 'maturityLevel',
          type: 'enum',
          label: 'Maturité',
          values: [
            { code: 'COLD', label: 'Contact froid' },
            { code: 'WARM', label: 'Tiède' },
            { code: 'HOT', label: 'Chaud' }
          ]
        },
        {
          name: 'priority',
          field: 'priorityLevel',
          type: 'enum',
          label: 'Priorité',
          values: [
            { code: 'LOW', label: 'Basse' },
            { code: 'NORMAL', label: 'Normale' },
            { code: 'HIGH', label: 'Haute' }
          ]
        },
        { name: 'score', field: 'score', type: 'number', totals: 'AVERAGE_ONLY', label: 'Score' },
        { name: 'last_interaction_at', field: 'lastInteractionAt', type: 'datetime', label: 'Dernière interaction' },
        { name: 'assigned_to_user_id', field: 'assignedToUserId', type: 'string', label: 'Identifiant du responsable' },
        { name: 'assigned_to_name', memberName: 'assignedToUserId', type: 'string', label: 'Responsable' },
        { name: 'marketing_consent', field: 'consentMarketing', type: 'boolean', label: 'Consentement marketing' },
        { name: 'email_consent', field: 'consentEmail', type: 'boolean', label: 'Consentement e-mail' },
        { name: 'whatsapp_consent', field: 'consentWhatsapp', type: 'boolean', label: 'Consentement WhatsApp' },
        { name: 'consent_date', field: 'consentDate', type: 'datetime', label: 'Date du consentement' },
        { name: 'consent_source', field: 'consentSource', type: 'string', label: 'Source du consentement' },
        { name: 'internal_notes', field: 'internalNotes', type: 'string', label: 'Notes internes' },
        { name: 'created_at', field: 'createdAt', type: 'datetime', label: 'Date de création' },
        { name: 'updated_at', field: 'updatedAt', type: 'datetime', label: 'Dernière modification' }
      ],
      relations: [
        member('assignee', 'assigned_to_user_id'),
        children('roles', 'contact_roles', 'contact_id'),
        children('tags', 'contact_tags', 'contact_id'),
        children('target_zones', 'contact_target_zones', 'contact_id'),
        children('deals', 'deals', 'contact_id'),
        children('activities', 'activities', 'contact_id'),
        children('visits', 'property_visits', 'contact_id')
      ],
      recordPath: '/crm/contacts/{id}'
    },
    {
      name: 'clients',
      model: 'TenantClient',
      label: 'Comptes clients',
      description:
        'Comptes clients de l’agence, avec un seul type par personne. Distinct des fiches de contact : les rôles d’un contact sont dans contact_roles.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['CRM_CONTACTS_VIEW'],
      columns: [
        { name: 'id', field: 'id', type: 'string', label: 'Identifiant' },
        { name: 'full_name', type: 'string', label: 'Nom', compute: { op: 'clientName' } },
        {
          name: 'client_type',
          field: 'clientType',
          type: 'enum',
          label: 'Type de client',
          values: [
            { code: 'OWNER', label: 'Propriétaire' },
            { code: 'RENTER', label: 'Locataire' },
            { code: 'BUYER', label: 'Acquéreur' },
            { code: 'CO_OWNER', label: 'Copropriétaire' }
          ]
        },
        { name: 'newsletter_consent', field: 'newsletterConsent', type: 'boolean', label: 'Consentement newsletter' },
        {
          name: 'owner_tax_status',
          field: 'ownerTaxStatus',
          type: 'enum',
          label: 'Statut fiscal du propriétaire',
          values: [
            { code: 'INDIVIDUAL', label: 'Particulier' },
            { code: 'COMPANY', label: 'Société' },
            { code: 'EXEMPT', label: 'Exonéré' }
          ]
        },
        { name: 'created_at', field: 'createdAt', type: 'datetime', label: 'Date de création' }
      ],
      relations: [
        children('ownership_shares', 'property_ownership_shares', 'owner_client_id'),
        children('sale_mandates', 'sale_mandates', 'seller_client_id')
      ]
    },
    {
      name: 'contact_roles',
      model: 'CrmContactRole',
      label: 'Rôles des contacts',
      description:
        'Rôles actuels des contacts. Retirer un rôle supprime la ligne : aucun historique des anciens rôles.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['CRM_CONTACTS_VIEW'],
      where: [{ field: 'active', op: 'eq', value: true }],
      columns: [
        { name: 'id', field: 'id', type: 'string', label: 'Identifiant' },
        { name: 'contact_id', field: 'contactId', type: 'string', label: 'Identifiant du contact' },
        ...contactColumns('contact'),
        {
          name: 'role',
          field: 'role',
          type: 'enum',
          label: 'Rôle',
          values: [
            { code: 'PROPRIETAIRE', label: 'Propriétaire' },
            { code: 'LOCATAIRE', label: 'Locataire' },
            { code: 'COPROPRIETAIRE', label: 'Copropriétaire' },
            { code: 'COOWNER', label: 'Copropriétaire (syndic)' },
            { code: 'TENANT', label: 'Locataire (syndic)' },
            { code: 'ACQUEREUR', label: 'Acquéreur' }
          ]
        },
        { name: 'started_at', field: 'startedAt', type: 'datetime', label: 'Début' }
      ],
      relations: [many('contact', 'contacts', 'contact_id')]
    },
    {
      name: 'tags',
      model: 'CrmTag',
      label: 'Étiquettes',
      description: 'Étiquettes de contacts définies par l’agence.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['CRM_CONTACTS_VIEW'],
      columns: [
        { name: 'id', field: 'id', type: 'string', label: 'Identifiant' },
        { name: 'name', field: 'name', type: 'string', label: 'Nom' },
        { name: 'color', field: 'color', type: 'string', label: 'Couleur' },
        { name: 'created_at', field: 'createdAt', type: 'datetime', label: 'Date de création' }
      ],
      relations: [children('contact_tags', 'contact_tags', 'tag_id')]
    },
    {
      name: 'contact_tags',
      model: 'CrmContactTag',
      label: 'Étiquettes des contacts',
      description: 'Une ligne par étiquette posée sur un contact.',
      tenantPath: 'contact.tenantId',
      feature: 'CORE',
      permissions: ['CRM_CONTACTS_VIEW'],
      columns: [
        { name: 'id', field: 'id', type: 'string', label: 'Identifiant' },
        { name: 'contact_id', field: 'contactId', type: 'string', label: 'Identifiant du contact' },
        ...contactColumns('contact'),
        { name: 'tag_id', field: 'tagId', type: 'string', label: 'Identifiant de l’étiquette' },
        { name: 'tag_name', field: 'tag.name', type: 'string', label: 'Étiquette' },
        { name: 'created_at', field: 'createdAt', type: 'datetime', label: 'Date d’ajout' }
      ],
      relations: [many('contact', 'contacts', 'contact_id'), many('tag', 'tags', 'tag_id')]
    },
    {
      name: 'contact_target_zones',
      model: 'CrmContactTargetZone',
      label: 'Zones recherchées par les contacts',
      description: 'Communes où un contact cherche un bien, une ligne par commune.',
      tenantPath: 'contact.tenantId',
      feature: 'CORE',
      permissions: ['CRM_CONTACTS_VIEW'],
      columns: [
        { name: 'id', field: 'id', type: 'string', label: 'Identifiant' },
        { name: 'contact_id', field: 'contactId', type: 'string', label: 'Identifiant du contact' },
        ...contactColumns('contact'),
        { name: 'commune_name', field: 'commune.name', type: 'string', label: 'Commune' }
      ],
      relations: [many('contact', 'contacts', 'contact_id')]
    },
    {
      name: 'deals',
      totalFilters: ['stage'],
      model: 'CrmDeal',
      label: 'Affaires',
      description:
        'Affaires commerciales, gagnées et perdues comprises. La valeur attendue et le budget sont des prévisions, pas des encaissements.',
      tenantPath: 'tenantId',
      feature: 'CRM',
      permissions: ['CRM_DEALS_VIEW'],
      currency: XOF,
      columns: [
        { name: 'id', field: 'id', type: 'string', label: 'Identifiant' },
        { name: 'contact_id', field: 'contactId', type: 'string', label: 'Identifiant du contact' },
        ...contactColumns('contact'),
        {
          name: 'deal_type',
          field: 'type',
          type: 'enum',
          label: 'Type d’affaire',
          values: [
            { code: 'ACHAT', label: 'Achat' },
            { code: 'LOCATION', label: 'Location' },
            { code: 'VENTE', label: 'Vente' },
            { code: 'GESTION', label: 'Gestion' },
            { code: 'MANDAT', label: 'Mandat' }
          ]
        },
        {
          name: 'stage',
          field: 'stage',
          type: 'enum',
          label: 'Étape',
          values: [
            { code: 'NEW', label: 'Nouvelle' },
            { code: 'QUALIFIED', label: 'Qualifiée' },
            { code: 'VISIT', label: 'Visite' },
            { code: 'NEGOTIATION', label: 'Négociation' },
            { code: 'WON', label: 'Gagnée' },
            { code: 'LOST', label: 'Perdue' }
          ]
        },
        averageOnly({ name: 'budget_min', field: 'budgetMin', type: 'currency', label: 'Budget minimum' }),
        averageOnly({ name: 'budget_max', field: 'budgetMax', type: 'currency', label: 'Budget maximum' }),
        { name: 'expected_value', field: 'expectedValue', type: 'currency', label: 'Valeur attendue' },
        {
          name: 'probability',
          type: 'number',
          totals: 'AVERAGE_ONLY',
          label: 'Probabilité (%)',
          compute: { op: 'multiply', args: [{ field: 'probability' }, { literal: 100 }] }
        },
        { name: 'zone', field: 'locationZone', type: 'string', label: 'Zone recherchée' },
        { name: 'assigned_to_user_id', field: 'assignedToUserId', type: 'string', label: 'Identifiant du responsable' },
        { name: 'assigned_to_name', memberName: 'assignedToUserId', type: 'string', label: 'Responsable' },
        { name: 'closed_reason', field: 'closedReason', type: 'string', label: 'Motif de clôture' },
        { name: 'closed_at', field: 'closedAt', type: 'datetime', label: 'Date de clôture' },
        { name: 'created_at', field: 'createdAt', type: 'datetime', label: 'Date de création' },
        { name: 'updated_at', field: 'updatedAt', type: 'datetime', label: 'Dernière modification' },
        {
          name: 'property_count',
          type: 'number',
          label: 'Nombre de biens proposés',
          compute: { op: 'countOf', relation: 'propertyMatches' }
        }
      ],
      relations: [
        many('contact', 'contacts', 'contact_id'),
        member('assignee', 'assigned_to_user_id'),
        children('activities', 'activities', 'deal_id'),
        children('properties', 'deal_properties', 'deal_id'),
        children('visits', 'property_visits', 'deal_id'),
        children('sale_offers', 'sale_offers', 'deal_id')
      ],
      recordPath: '/crm/deals/{id}'
    },
    {
      name: 'deal_properties',
      model: 'CrmDealProperty',
      label: 'Biens proposés aux affaires',
      description: 'Biens présélectionnés pour une affaire, avec leur statut (proposé, visité, écarté, retenu).',
      tenantPath: 'tenantId',
      feature: 'CRM',
      permissions: ['CRM_DEALS_VIEW'],
      columns: [
        { name: 'id', field: 'id', type: 'string', label: 'Identifiant' },
        { name: 'deal_id', field: 'dealId', type: 'string', label: 'Identifiant de l’affaire' },
        ...contactColumns('deal.contact'),
        { name: 'property_id', field: 'propertyId', type: 'string', label: 'Identifiant du bien' },
        { name: 'property_reference', field: 'property.internalReference', type: 'string', label: 'Référence du bien' },
        { name: 'property_title', field: 'property.title', type: 'string', label: 'Titre du bien' },
        {
          name: 'status',
          field: 'status',
          type: 'enum',
          label: 'Statut',
          values: [
            { code: 'SHORTLISTED', label: 'Présélectionné' },
            { code: 'PROPOSED', label: 'Proposé' },
            { code: 'VISITED', label: 'Visité' },
            { code: 'REJECTED', label: 'Écarté' },
            { code: 'SELECTED', label: 'Retenu' }
          ]
        },
        {
          name: 'match_score',
          field: 'matchScore',
          type: 'number',
          totals: 'AVERAGE_ONLY',
          label: 'Score de correspondance'
        },
        { name: 'created_at', field: 'createdAt', type: 'datetime', label: 'Date d’ajout' }
      ],
      relations: [many('deal', 'deals', 'deal_id'), many('property', 'properties', 'property_id')]
    },
    {
      name: 'activities',
      model: 'CrmActivity',
      label: 'Activités',
      description:
        'Appels, e-mails, visites, réunions, notes et tâches du CRM avec leur prochaine action. Une ligne de type Correction rectifie une autre activité.',
      tenantPath: 'tenantId',
      feature: 'CRM',
      permissions: ['CRM_ACTIVITIES_VIEW'],
      columns: [
        { name: 'id', field: 'id', type: 'string', label: 'Identifiant' },
        { name: 'contact_id', field: 'contactId', type: 'string', label: 'Identifiant du contact' },
        ...contactColumns('contact'),
        { name: 'deal_id', field: 'dealId', type: 'string', label: 'Identifiant de l’affaire' },
        {
          name: 'activity_type',
          field: 'activityType',
          type: 'enum',
          label: 'Type d’activité',
          values: [
            { code: 'CALL', label: 'Appel téléphonique' },
            { code: 'EMAIL', label: 'E-mail' },
            { code: 'SMS', label: 'SMS' },
            { code: 'WHATSAPP', label: 'WhatsApp' },
            { code: 'VISIT', label: 'Visite' },
            { code: 'MEETING', label: 'Réunion' },
            { code: 'NOTE', label: 'Note' },
            { code: 'TASK', label: 'Tâche' },
            { code: 'CORRECTION', label: 'Correction' }
          ]
        },
        {
          name: 'direction',
          field: 'direction',
          type: 'enum',
          label: 'Sens',
          values: [
            { code: 'IN', label: 'Entrant' },
            { code: 'OUT', label: 'Sortant' },
            { code: 'INTERNAL', label: 'Interne' }
          ]
        },
        { name: 'subject', field: 'subject', type: 'string', label: 'Objet' },
        { name: 'content', field: 'content', type: 'string', label: 'Compte rendu' },
        { name: 'outcome', field: 'outcome', type: 'string', label: 'Résultat' },
        { name: 'occurred_at', field: 'occurredAt', type: 'datetime', label: 'Date de l’activité' },
        { name: 'next_action_at', field: 'nextActionAt', type: 'datetime', label: 'Prochaine action' },
        { name: 'next_action_type', field: 'nextActionType', type: 'string', label: 'Type de prochaine action' },
        { name: 'author_user_id', field: 'createdByUserId', type: 'string', label: 'Identifiant de l’auteur' },
        { name: 'author_name', memberName: 'createdByUserId', type: 'string', label: 'Auteur' },
        {
          name: 'corrected_activity_id',
          field: 'correctionOfId',
          type: 'string',
          label: 'Identifiant de l’activité corrigée'
        },
        { name: 'created_at', field: 'createdAt', type: 'datetime', label: 'Date de saisie' }
      ],
      relations: [
        many('contact', 'contacts', 'contact_id'),
        many('deal', 'deals', 'deal_id'),
        member('author', 'author_user_id'),
        many('corrected_activity', 'activities', 'corrected_activity_id')
      ]
    },
    {
      name: 'property_visits',
      model: 'PropertyVisit',
      label: 'Visites et rendez-vous',
      description: 'Visites et rendez-vous sur les biens, passés, à venir et annulés.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['PROPERTIES_VIEW'],
      columns: [
        { name: 'id', field: 'id', type: 'string', label: 'Identifiant' },
        { name: 'property_id', field: 'propertyId', type: 'string', label: 'Identifiant du bien' },
        { name: 'property_reference', field: 'property.internalReference', type: 'string', label: 'Référence du bien' },
        { name: 'property_title', field: 'property.title', type: 'string', label: 'Titre du bien' },
        { name: 'contact_id', field: 'contactId', type: 'string', label: 'Identifiant du contact' },
        ...contactColumns('contact'),
        { name: 'deal_id', field: 'dealId', type: 'string', label: 'Identifiant de l’affaire' },
        {
          name: 'visit_type',
          field: 'visitType',
          type: 'enum',
          label: 'Type',
          values: [
            { code: 'VISIT', label: 'Visite' },
            { code: 'APPOINTMENT', label: 'Rendez-vous' }
          ]
        },
        {
          name: 'goal',
          field: 'goal',
          type: 'enum',
          label: 'But de la visite',
          values: [
            { code: 'CONTACT_TAKING', label: 'Prise de contact' },
            { code: 'NETWORKING', label: 'Réseautage' },
            { code: 'EVALUATION', label: 'Évaluation' },
            { code: 'CONTRACT_SIGNING', label: 'Signature de contrat' },
            { code: 'FOLLOW_UP', label: 'Suivi' },
            { code: 'NEGOTIATION', label: 'Négociation' },
            { code: 'OTHER', label: 'Autre' }
          ]
        },
        {
          name: 'status',
          field: 'status',
          type: 'enum',
          label: 'Statut',
          values: [
            { code: 'SCHEDULED', label: 'Planifiée' },
            { code: 'CONFIRMED', label: 'Confirmée' },
            { code: 'DONE', label: 'Effectuée' },
            { code: 'NO_SHOW', label: 'Absence' },
            { code: 'CANCELED', label: 'Annulée' }
          ]
        },
        { name: 'scheduled_at', field: 'scheduledAt', type: 'datetime', label: 'Date prévue' },
        { name: 'duration_minutes', field: 'duration', type: 'number', label: 'Durée (minutes)' },
        { name: 'location', field: 'location', type: 'string', label: 'Lieu' },
        { name: 'assigned_to_user_id', field: 'assignedToUserId', type: 'string', label: 'Identifiant du responsable' },
        { name: 'assigned_to_name', memberName: 'assignedToUserId', type: 'string', label: 'Responsable' },
        { name: 'notes', field: 'notes', type: 'string', label: 'Notes' },
        { name: 'created_at', field: 'createdAt', type: 'datetime', label: 'Date de création' }
      ],
      relations: [
        many('property', 'properties', 'property_id'),
        many('contact', 'contacts', 'contact_id'),
        many('deal', 'deals', 'deal_id'),
        member('assignee', 'assigned_to_user_id'),
        children('collaborators', 'property_visit_collaborators', 'visit_id')
      ]
    },
    {
      name: 'property_visit_collaborators',
      model: 'PropertyVisitCollaborator',
      label: 'Collaborateurs des visites',
      description: 'Collaborateurs associés à une visite, en plus de son responsable.',
      tenantPath: 'visit.tenantId',
      feature: 'CORE',
      permissions: ['PROPERTIES_VIEW'],
      columns: [
        { name: 'id', field: 'id', type: 'string', label: 'Identifiant' },
        { name: 'visit_id', field: 'visitId', type: 'string', label: 'Identifiant de la visite' },
        { name: 'scheduled_at', field: 'visit.scheduledAt', type: 'datetime', label: 'Date prévue' },
        { name: 'user_id', field: 'userId', type: 'string', label: 'Identifiant du compte' },
        { name: 'member_name', memberName: 'userId', type: 'string', label: 'Collaborateur' }
      ],
      relations: [many('visit', 'property_visits', 'visit_id'), member('member', 'user_id')]
    },
    {
      name: 'property_mandates',
      model: 'PropertyMandate',
      label: 'Mandats de gestion',
      description:
        'Mandats de gestion, révoqués compris (actif à faux). Rien ne désactive un mandat à son terme : un mandat actif dont end_date est passée est échu. Les mandats de vente sont dans sale_mandates.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['PROPERTIES_VIEW'],
      columns: [
        { name: 'id', field: 'id', type: 'string', label: 'Identifiant' },
        { name: 'property_id', field: 'propertyId', type: 'string', label: 'Identifiant du bien' },
        { name: 'property_reference', field: 'property.internalReference', type: 'string', label: 'Référence du bien' },
        { name: 'owner_name', field: 'owner.fullName', type: 'string', label: 'Propriétaire' },
        { name: 'start_date', field: 'startDate', type: 'date', label: 'Date de début' },
        { name: 'end_date', field: 'endDate', type: 'date', label: 'Date de fin' },
        { name: 'is_active', field: 'isActive', type: 'boolean', label: 'Actif' },
        { name: 'revoked_at', field: 'revokedAt', type: 'datetime', label: 'Date de révocation' },
        { name: 'revoked_by_name', memberName: 'revokedByUserId', type: 'string', label: 'Révoqué par' },
        { name: 'signed_at', field: 'signedAt', type: 'datetime', label: 'Date de signature électronique' },
        { name: 'notes', field: 'notes', type: 'string', label: 'Notes' },
        { name: 'created_at', field: 'createdAt', type: 'datetime', label: 'Date de création' }
      ],
      relations: [many('property', 'properties', 'property_id')]
    },
    {
      name: 'property_documents',
      model: 'PropertyDocument',
      label: 'Documents des biens',
      description:
        'Pièces du dossier d’un bien (type, nom du fichier, échéance). Une pièce est expirée si expiration_date est passée. Le contenu du fichier n’est pas lisible.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['PROPERTIES_VIEW'],
      columns: [
        { name: 'id', field: 'id', type: 'string', label: 'Identifiant' },
        { name: 'property_id', field: 'propertyId', type: 'string', label: 'Identifiant du bien' },
        { name: 'property_reference', field: 'property.internalReference', type: 'string', label: 'Référence du bien' },
        {
          name: 'document_type',
          field: 'documentType',
          type: 'enum',
          label: 'Type de document',
          values: [
            { code: 'TITLE_DEED', label: 'Titre de propriété' },
            { code: 'MANDATE', label: 'Mandat' },
            { code: 'PLAN', label: 'Plan' },
            { code: 'TAX_DOCUMENT', label: 'Document fiscal' },
            { code: 'SYNDICATE_PV', label: 'Procès-verbal de copropriété' },
            { code: 'SYNDICATE_BUDGET', label: 'Budget de copropriété' },
            { code: 'SYNDICATE_CONTRAT', label: 'Contrat de copropriété' },
            { code: 'SYNDICATE_REGL_COPRO', label: 'Règlement de copropriété' },
            { code: 'NOTARIAL_DEED', label: 'Acte notarié' },
            { code: 'INSURANCE', label: 'Assurance' },
            { code: 'TECHNICAL_DIAGNOSIS', label: 'Diagnostic technique' },
            { code: 'BUILDING_PERMIT', label: 'Permis de construire' },
            { code: 'LAND_CONCESSION', label: 'Arrêté de concession définitive' },
            { code: 'OTHER', label: 'Autre' }
          ]
        },
        { name: 'file_name', field: 'fileName', type: 'string', label: 'Nom du fichier' },
        { name: 'file_size', field: 'fileSize', type: 'number', label: 'Taille (octets)' },
        { name: 'expiration_date', field: 'expirationDate', type: 'date', label: 'Date d’expiration' },
        { name: 'grace_period_ends_at', field: 'gracePeriodEndsAt', type: 'date', label: 'Fin du délai de grâce' },
        { name: 'warning_sent_at', field: 'warningSentAt', type: 'datetime', label: 'Alerte envoyée le' },
        { name: 'is_required', field: 'isRequired', type: 'boolean', label: 'Obligatoire' },
        { name: 'created_at', field: 'createdAt', type: 'datetime', label: 'Date d’ajout' }
      ],
      relations: [many('property', 'properties', 'property_id')]
    },
    {
      name: 'property_media',
      model: 'PropertyMedia',
      label: 'Photos et médias des biens',
      description: 'Une ligne par photo, vidéo ou visite virtuelle d’un bien. Le fichier lui-même n’est pas lisible.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['PROPERTIES_VIEW'],
      columns: [
        { name: 'id', field: 'id', type: 'string', label: 'Identifiant' },
        { name: 'property_id', field: 'propertyId', type: 'string', label: 'Identifiant du bien' },
        { name: 'property_reference', field: 'property.internalReference', type: 'string', label: 'Référence du bien' },
        {
          name: 'media_type',
          field: 'mediaType',
          type: 'enum',
          label: 'Type de média',
          values: [
            { code: 'PHOTO', label: 'Photo' },
            { code: 'VIDEO', label: 'Vidéo' },
            { code: 'TOUR_360', label: 'Visite à 360°' }
          ]
        },
        { name: 'file_name', field: 'fileName', type: 'string', label: 'Nom du fichier' },
        { name: 'is_primary', field: 'isPrimary', type: 'boolean', label: 'Photo principale' },
        { name: 'display_order', field: 'displayOrder', type: 'number', totals: 'NEVER', label: 'Ordre d’affichage' },
        { name: 'created_at', field: 'createdAt', type: 'datetime', label: 'Date d’ajout' }
      ],
      relations: [many('property', 'properties', 'property_id')]
    },
    {
      name: 'property_status_history',
      model: 'PropertyStatusHistory',
      label: 'Historique des statuts des biens',
      description: 'Un changement de statut d’un bien par ligne ; le statut initial à la création n’y figure pas.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['PROPERTIES_VIEW'],
      columns: [
        { name: 'id', field: 'id', type: 'string', label: 'Identifiant' },
        { name: 'property_id', field: 'propertyId', type: 'string', label: 'Identifiant du bien' },
        { name: 'property_reference', field: 'property.internalReference', type: 'string', label: 'Référence du bien' },
        {
          name: 'previous_status',
          field: 'previousStatus',
          type: 'enum',
          label: 'Ancien statut',
          values: PROPERTY_STATUSES
        },
        { name: 'new_status', field: 'newStatus', type: 'enum', label: 'Nouveau statut', values: PROPERTY_STATUSES },
        { name: 'changed_by_name', memberName: 'changedByUserId', type: 'string', label: 'Modifié par' },
        { name: 'notes', field: 'notes', type: 'string', label: 'Notes' },
        { name: 'changed_at', field: 'createdAt', type: 'datetime', label: 'Date du changement' }
      ],
      relations: [many('property', 'properties', 'property_id')]
    },
    {
      name: 'property_quality_scores',
      model: 'PropertyQualityScore',
      label: 'Scores de qualité des biens',
      description:
        'Scores enregistrés lors des modifications d’un bien. L’écran recalcule le score à la lecture : il peut différer du dernier enregistré.',
      tenantPath: 'property.tenantId',
      feature: 'CORE',
      permissions: ['PROPERTIES_VIEW'],
      columns: [
        { name: 'id', field: 'id', type: 'string', label: 'Identifiant' },
        { name: 'property_id', field: 'propertyId', type: 'string', label: 'Identifiant du bien' },
        { name: 'property_reference', field: 'property.internalReference', type: 'string', label: 'Référence du bien' },
        { name: 'score', field: 'score', type: 'number', totals: 'AVERAGE_ONLY', label: 'Score' },
        { name: 'calculated_at', field: 'calculatedAt', type: 'datetime', label: 'Date du calcul' }
      ],
      relations: [many('property', 'properties', 'property_id')]
    },
    {
      name: 'property_ownership_shares',
      model: 'PropertyOwnershipShare',
      label: 'Indivision des biens',
      description:
        'Quotes-parts des biens en indivision, en pourcentage. Un bien sans ligne n’est pas en indivision : son propriétaire n’est pas listé ici.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['PROPERTIES_VIEW'],
      columns: [
        { name: 'id', field: 'id', type: 'string', label: 'Identifiant' },
        { name: 'property_id', field: 'propertyId', type: 'string', label: 'Identifiant du bien' },
        { name: 'property_reference', field: 'property.internalReference', type: 'string', label: 'Référence du bien' },
        { name: 'owner_client_id', field: 'ownerClientId', type: 'string', label: 'Identifiant du propriétaire' },
        {
          name: 'owner_name',
          type: 'string',
          label: 'Propriétaire',
          compute: { op: 'clientName', client: 'ownerClient' }
        },
        {
          name: 'share_percent',
          field: 'sharePercent',
          type: 'number',
          totals: 'AVERAGE_ONLY',
          label: 'Quote-part (%)'
        }
      ],
      relations: [many('property', 'properties', 'property_id'), many('owner', 'clients', 'owner_client_id')]
    },
    {
      name: 'sale_mandates',
      totalFilters: ['status'],
      model: 'SaleMandate',
      label: 'Mandats de vente',
      description:
        'Mandats de vente, révoqués et aboutis compris. Statut Expiré : mandat actif dont la date de fin est passée (l’écran l’affiche dès le jour même). Référence MV-année-numéro sur 4 chiffres. Prix plancher confidentiel, jamais à communiquer à un acquéreur.',
      tenantPath: 'tenantId',
      feature: 'SALES',
      permissions: ['CRM_DEALS_VIEW'],
      currency: XOF,
      columns: [
        { name: 'id', field: 'id', type: 'string', label: 'Identifiant' },
        { name: 'year', field: 'year', type: 'number', totals: 'NEVER', label: 'Année' },
        { name: 'sequence', field: 'sequence', type: 'number', totals: 'NEVER', label: 'Numéro' },
        { name: 'property_id', field: 'propertyId', type: 'string', label: 'Identifiant du bien' },
        { name: 'property_reference', field: 'property.internalReference', type: 'string', label: 'Référence du bien' },
        { name: 'seller_client_id', field: 'sellerClientId', type: 'string', label: 'Identifiant du vendeur' },
        {
          name: 'seller_name',
          type: 'string',
          label: 'Vendeur',
          compute: { op: 'clientName', client: 'sellerClient' }
        },
        {
          name: 'mandate_type',
          field: 'mandateType',
          type: 'enum',
          label: 'Type de mandat',
          values: [
            { code: 'SIMPLE', label: 'Simple' },
            { code: 'EXCLUSIVE', label: 'Exclusif' }
          ]
        },
        {
          name: 'status',
          type: 'enum',
          label: 'Statut',
          values: [
            { code: 'ACTIVE', label: 'Actif' },
            { code: 'EXPIRED', label: 'Expiré' },
            { code: 'REVOKED', label: 'Révoqué' },
            { code: 'COMPLETED', label: 'Abouti' }
          ],
          compute: {
            op: 'firstMatch',
            rules: [
              {
                when: [
                  { field: 'status', op: 'eq', value: 'ACTIVE' },
                  { field: 'endDate', op: 'beforeNow' }
                ],
                then: 'EXPIRED'
              },
              { when: [{ field: 'status', op: 'eq', value: 'ACTIVE' }], then: 'ACTIVE' },
              { when: [{ field: 'status', op: 'eq', value: 'REVOKED' }], then: 'REVOKED' },
              { when: [{ field: 'status', op: 'eq', value: 'COMPLETED' }], then: 'COMPLETED' }
            ]
          }
        },
        { name: 'asking_price', field: 'askingPrice', type: 'currency', label: 'Prix demandé' },
        averageOnly({ name: 'minimum_price', field: 'minimumPrice', type: 'currency', label: 'Prix plancher' }),
        {
          name: 'commission_mode',
          field: 'commissionMode',
          type: 'enum',
          label: 'Mode de commission',
          values: [
            { code: 'PERCENT', label: 'Pourcentage' },
            { code: 'FIXED', label: 'Forfait' }
          ]
        },
        {
          name: 'commission_rate',
          field: 'commissionRate',
          type: 'number',
          totals: 'AVERAGE_ONLY',
          label: 'Taux de commission (%)',
          notMoney: 'Pourcentage.'
        },
        averageOnly({
          name: 'commission_fixed_amount',
          field: 'commissionFixedAmount',
          type: 'currency',
          label: 'Commission forfaitaire'
        }),
        {
          name: 'commission_payer',
          field: 'commissionPayer',
          type: 'enum',
          label: 'Payeur de la commission',
          values: COMMISSION_PAYERS
        },
        { name: 'agent_user_id', field: 'agentUserId', type: 'string', label: 'Identifiant du négociateur' },
        { name: 'agent_name', memberName: 'agentUserId', type: 'string', label: 'Négociateur' },
        {
          name: 'agent_share_percent',
          field: 'agentSharePercent',
          type: 'number',
          totals: 'AVERAGE_ONLY',
          label: 'Part du négociateur (%)'
        },
        { name: 'start_date', field: 'startDate', type: 'date', label: 'Date de début' },
        { name: 'end_date', field: 'endDate', type: 'date', label: 'Date de fin' },
        { name: 'signed_at', field: 'signedAt', type: 'datetime', label: 'Date de signature électronique' },
        { name: 'revoked_at', field: 'revokedAt', type: 'datetime', label: 'Date de révocation' },
        { name: 'revoke_reason', field: 'revokeReason', type: 'string', label: 'Motif de révocation' },
        { name: 'notes', field: 'notes', type: 'string', label: 'Notes' },
        { name: 'created_at', field: 'createdAt', type: 'datetime', label: 'Date de création' },
        {
          name: 'offers_count',
          type: 'number',
          label: 'Nombre d’offres',
          compute: { op: 'countOf', relation: 'offers' }
        },
        // Fiche du bien (PropertySaleCard) : l'offre acceptée, au prix convenu, sinon la dernière reçue.
        {
          name: 'last_offer_amount',
          type: 'currency',
          label: 'Offre retenue, à défaut dernière offre',
          compute: {
            op: 'coalesce',
            args: [lastOffer('counterAmount', true), lastOffer('amount', true), lastOffer('amount')]
          }
        }
      ],
      relations: [
        many('property', 'properties', 'property_id'),
        many('seller', 'clients', 'seller_client_id'),
        member('agent', 'agent_user_id'),
        children('offers', 'sale_offers', 'mandate_id'),
        children('agreements', 'sale_agreements', 'mandate_id'),
        children('commissions', 'sale_commissions', 'mandate_id')
      ],
      recordPath: '/sales/mandates/{id}'
    },
    {
      name: 'sale_offers',
      totalFilters: ['status'],
      model: 'SaleOffer',
      label: 'Offres d’achat',
      description:
        'Offres d’achat, refusées et retirées comprises ; une offre n’est pas une vente. Statut Expirée : offre déposée ou en contre-offre dont la validité est passée. Référence OA-année-numéro.',
      tenantPath: 'tenantId',
      feature: 'SALES',
      permissions: ['CRM_DEALS_VIEW'],
      currency: XOF,
      columns: [
        { name: 'id', field: 'id', type: 'string', label: 'Identifiant' },
        { name: 'year', field: 'year', type: 'number', totals: 'NEVER', label: 'Année' },
        { name: 'sequence', field: 'sequence', type: 'number', totals: 'NEVER', label: 'Numéro' },
        { name: 'mandate_id', field: 'mandateId', type: 'string', label: 'Identifiant du mandat' },
        {
          name: 'property_reference',
          field: 'mandate.property.internalReference',
          type: 'string',
          label: 'Référence du bien'
        },
        { name: 'buyer_contact_id', field: 'buyerContactId', type: 'string', label: 'Identifiant de l’acquéreur' },
        { name: 'buyer_name', type: 'string', label: 'Acquéreur', compute: personName('buyerContact.') },
        {
          name: 'buyer_company',
          field: 'buyerContact.legalName',
          type: 'string',
          label: 'Raison sociale de l’acquéreur'
        },
        { name: 'deal_id', field: 'dealId', type: 'string', label: 'Identifiant de l’affaire' },
        averageOnly({ name: 'amount', field: 'amount', type: 'currency', label: 'Montant offert' }),
        averageOnly({ name: 'counter_amount', field: 'counterAmount', type: 'currency', label: 'Contre-offre' }),
        {
          name: 'financing',
          field: 'financing',
          type: 'enum',
          label: 'Financement',
          values: [
            { code: 'CASH', label: 'Comptant' },
            { code: 'LOAN', label: 'Crédit' },
            { code: 'MIXED', label: 'Mixte' }
          ]
        },
        {
          name: 'status',
          type: 'enum',
          label: 'Statut',
          values: [
            { code: 'SUBMITTED', label: 'Déposée' },
            { code: 'COUNTERED', label: 'Contre-offre' },
            { code: 'EXPIRED', label: 'Expirée' },
            { code: 'ACCEPTED', label: 'Acceptée' },
            { code: 'REJECTED', label: 'Refusée' },
            { code: 'WITHDRAWN', label: 'Retirée' }
          ],
          compute: {
            op: 'firstMatch',
            rules: [
              {
                when: [
                  { field: 'status', op: 'in', values: ['SUBMITTED', 'COUNTERED'] },
                  { field: 'validUntil', op: 'beforeNow' }
                ],
                then: 'EXPIRED'
              },
              { when: [{ field: 'status', op: 'eq', value: 'SUBMITTED' }], then: 'SUBMITTED' },
              { when: [{ field: 'status', op: 'eq', value: 'COUNTERED' }], then: 'COUNTERED' },
              { when: [{ field: 'status', op: 'eq', value: 'ACCEPTED' }], then: 'ACCEPTED' },
              { when: [{ field: 'status', op: 'eq', value: 'REJECTED' }], then: 'REJECTED' },
              { when: [{ field: 'status', op: 'eq', value: 'WITHDRAWN' }], then: 'WITHDRAWN' }
            ]
          }
        },
        { name: 'conditions', field: 'conditions', type: 'string', label: 'Conditions' },
        { name: 'valid_until', field: 'validUntil', type: 'date', label: 'Valable jusqu’au' },
        { name: 'decided_at', field: 'decidedAt', type: 'datetime', label: 'Date de décision' },
        { name: 'decided_by_name', memberName: 'decidedByUserId', type: 'string', label: 'Décidé par' },
        { name: 'decision_reason', field: 'decisionReason', type: 'string', label: 'Motif de la décision' },
        { name: 'created_at', field: 'createdAt', type: 'datetime', label: 'Date de l’offre' }
      ],
      relations: [
        many('mandate', 'sale_mandates', 'mandate_id'),
        many('buyer', 'contacts', 'buyer_contact_id'),
        many('deal', 'deals', 'deal_id')
      ]
    },
    {
      name: 'sale_agreements',
      totalFilters: ['status'],
      model: 'SaleAgreement',
      label: 'Compromis de vente',
      description:
        'Compromis : brouillon, signé, complété (vente conclue) ou annulé. Exclure les annulés des totaux. Aucun ne périme seul : une date d’acte prévue passée sans date d’acte signale un retard. Référence CV-année-numéro.',
      tenantPath: 'tenantId',
      feature: 'SALES',
      permissions: ['CRM_DEALS_VIEW'],
      currency: XOF,
      columns: [
        { name: 'id', field: 'id', type: 'string', label: 'Identifiant' },
        { name: 'year', field: 'year', type: 'number', totals: 'NEVER', label: 'Année' },
        { name: 'sequence', field: 'sequence', type: 'number', totals: 'NEVER', label: 'Numéro' },
        { name: 'offer_id', field: 'offerId', type: 'string', label: 'Identifiant de l’offre' },
        { name: 'mandate_id', field: 'mandateId', type: 'string', label: 'Identifiant du mandat' },
        { name: 'property_id', field: 'propertyId', type: 'string', label: 'Identifiant du bien' },
        { name: 'property_reference', field: 'property.internalReference', type: 'string', label: 'Référence du bien' },
        {
          name: 'seller_name',
          type: 'string',
          label: 'Vendeur',
          compute: { op: 'clientName', client: 'mandate.sellerClient' }
        },
        { name: 'buyer_name', type: 'string', label: 'Acquéreur', compute: personName('offer.buyerContact.') },
        {
          name: 'buyer_company',
          field: 'offer.buyerContact.legalName',
          type: 'string',
          label: 'Raison sociale de l’acquéreur'
        },
        {
          name: 'status',
          field: 'status',
          type: 'enum',
          label: 'Statut',
          values: AGREEMENT_STATUSES
        },
        { name: 'price', field: 'price', type: 'currency', label: 'Prix de vente' },
        { name: 'deposit_amount', field: 'depositAmount', type: 'currency', label: 'Acompte' },
        {
          name: 'deposit_holder',
          field: 'depositHolder',
          type: 'enum',
          label: 'Détenteur de l’acompte',
          values: [
            { code: 'NOTARY', label: 'Notaire' },
            { code: 'SELLER', label: 'Vendeur' }
          ]
        },
        { name: 'notary_name', field: 'notaryName', type: 'string', label: 'Notaire' },
        { name: 'signed_at', field: 'signedAt', type: 'date', label: 'Date de signature' },
        { name: 'expected_deed_date', field: 'expectedDeedDate', type: 'date', label: 'Date d’acte prévue' },
        { name: 'deed_date', field: 'deedDate', type: 'date', label: 'Date de l’acte' },
        { name: 'cancelled_at', field: 'cancelledAt', type: 'datetime', label: 'Date d’annulation' },
        { name: 'cancel_reason', field: 'cancelReason', type: 'string', label: 'Motif d’annulation' },
        { name: 'created_at', field: 'createdAt', type: 'datetime', label: 'Date de création' }
      ],
      relations: [
        { name: 'offer', view: 'sale_offers', localColumn: 'offer_id', remoteColumn: 'id', cardinality: 'one-to-one' },
        many('mandate', 'sale_mandates', 'mandate_id'),
        many('property', 'properties', 'property_id'),
        children('conditions', 'sale_conditions', 'agreement_id'),
        children('milestones', 'sale_milestones', 'agreement_id'),
        children('commissions', 'sale_commissions', 'agreement_id')
      ],
      recordPath: '/sales/agreements/{id}'
    },
    {
      name: 'sale_conditions',
      model: 'SaleAgreementCondition',
      label: 'Conditions suspensives',
      description: 'Conditions suspensives des compromis, avec leur échéance et leur issue.',
      tenantPath: 'tenantId',
      feature: 'SALES',
      permissions: ['CRM_DEALS_VIEW'],
      columns: [
        { name: 'id', field: 'id', type: 'string', label: 'Identifiant' },
        { name: 'agreement_id', field: 'agreementId', type: 'string', label: 'Identifiant du compromis' },
        {
          name: 'property_reference',
          field: 'agreement.property.internalReference',
          type: 'string',
          label: 'Référence du bien'
        },
        { name: 'label', field: 'label', type: 'string', label: 'Condition' },
        { name: 'due_date', field: 'dueDate', type: 'date', label: 'Échéance' },
        {
          name: 'status',
          field: 'status',
          type: 'enum',
          label: 'Statut',
          values: [
            { code: 'PENDING', label: 'En attente' },
            { code: 'MET', label: 'Réalisée' },
            { code: 'FAILED', label: 'Non réalisée' },
            { code: 'WAIVED', label: 'Levée par renonciation' }
          ]
        },
        { name: 'resolved_at', field: 'resolvedAt', type: 'datetime', label: 'Date de résolution' }
      ],
      relations: [many('agreement', 'sale_agreements', 'agreement_id')]
    },
    {
      name: 'sale_milestones',
      totalFilters: ['agreement_status'],
      model: 'SalePaymentMilestone',
      label: 'Échéancier des ventes',
      description:
        'Échéances du prix d’un compromis ; une date de paiement vide signifie non payée. Ignorer celles d’un compromis annulé.',
      tenantPath: 'tenantId',
      feature: 'SALES',
      permissions: ['CRM_DEALS_VIEW'],
      currency: XOF,
      columns: [
        { name: 'id', field: 'id', type: 'string', label: 'Identifiant' },
        { name: 'agreement_id', field: 'agreementId', type: 'string', label: 'Identifiant du compromis' },
        {
          name: 'property_reference',
          field: 'agreement.property.internalReference',
          type: 'string',
          label: 'Référence du bien'
        },
        { name: 'label', field: 'label', type: 'string', label: 'Échéance' },
        { name: 'due_date', field: 'dueDate', type: 'date', label: 'Date d’échéance' },
        { name: 'amount', field: 'amount', type: 'currency', label: 'Montant' },
        { name: 'paid_at', field: 'paidAt', type: 'date', label: 'Date de paiement' },
        {
          name: 'agreement_status',
          field: 'agreement.status',
          type: 'enum',
          label: 'Statut du compromis',
          values: AGREEMENT_STATUSES
        },
        { name: 'sort_order', field: 'sortOrder', type: 'number', totals: 'NEVER', label: 'Ordre d’affichage' }
      ],
      relations: [many('agreement', 'sale_agreements', 'agreement_id')]
    },
    {
      name: 'sale_commissions',
      totalFilters: ['status'],
      model: 'SaleCommission',
      label: 'Commissions de vente',
      description:
        'Commissions dues sur les ventes conclues (HT-année-numéro). Encaissé et reste dû comptent les seuls règlements comptabilisés. Exclure les commissions annulées des totaux.',
      tenantPath: 'tenantId',
      feature: 'SALES',
      permissions: ['CRM_DEALS_VIEW'],
      currency: XOF,
      columns: [
        { name: 'id', field: 'id', type: 'string', label: 'Identifiant' },
        { name: 'year', field: 'year', type: 'number', totals: 'NEVER', label: 'Année' },
        { name: 'sequence', field: 'sequence', type: 'number', totals: 'NEVER', label: 'Numéro' },
        { name: 'agreement_id', field: 'agreementId', type: 'string', label: 'Identifiant du compromis' },
        { name: 'mandate_id', field: 'mandateId', type: 'string', label: 'Identifiant du mandat' },
        {
          name: 'property_reference',
          field: 'agreement.property.internalReference',
          type: 'string',
          label: 'Référence du bien'
        },
        { name: 'payer', field: 'payer', type: 'enum', label: 'Payeur', values: COMMISSION_PAYERS },
        {
          name: 'status',
          field: 'status',
          type: 'enum',
          label: 'Statut',
          values: [
            { code: 'DUE', label: 'À encaisser' },
            { code: 'PARTIALLY_PAID', label: 'Partiellement encaissée' },
            { code: 'PAID', label: 'Encaissée' },
            { code: 'CANCELLED', label: 'Annulée' }
          ]
        },
        { name: 'base_amount', field: 'baseAmount', type: 'currency', label: 'Prix de vente' },
        { name: 'amount_excl_tax', field: 'amountExclTax', type: 'currency', label: 'Commission HT' },
        {
          name: 'vat_rate',
          field: 'vatRate',
          type: 'number',
          totals: 'AVERAGE_ONLY',
          label: 'Taux de TVA (%)',
          notMoney: 'Pourcentage.'
        },
        { name: 'vat_amount', field: 'vatAmount', type: 'currency', label: 'TVA' },
        { name: 'amount_incl_tax', field: 'amountInclTax', type: 'currency', label: 'Commission TTC' },
        {
          name: 'paid_amount',
          type: 'currency',
          label: 'Encaissé',
          compute: {
            op: 'sumOf',
            relation: 'payments',
            field: 'amount',
            where: [{ field: 'status', op: 'eq', value: 'POSTED' }]
          }
        },
        // Reste dû : lib/sales/commissions.ts, `sumPostedPayments` (l. 82) et `commissionDto` (l. 177-179).
        {
          name: 'remaining_amount',
          type: 'currency',
          label: 'Reste dû',
          compute: {
            op: 'subtract',
            args: [
              { field: 'amountInclTax' },
              {
                op: 'sumOf',
                relation: 'payments',
                field: 'amount',
                where: [{ field: 'status', op: 'eq', value: 'POSTED' }]
              }
            ]
          }
        },
        { name: 'agent_user_id', field: 'agentUserId', type: 'string', label: 'Identifiant du négociateur' },
        { name: 'agent_name', memberName: 'agentUserId', type: 'string', label: 'Négociateur' },
        {
          name: 'agent_share_percent',
          field: 'agentSharePercent',
          type: 'number',
          totals: 'AVERAGE_ONLY',
          label: 'Part du négociateur (%)'
        },
        { name: 'issued_at', field: 'issuedAt', type: 'date', label: 'Date d’émission' }
      ],
      relations: [
        {
          name: 'agreement',
          view: 'sale_agreements',
          localColumn: 'agreement_id',
          remoteColumn: 'id',
          cardinality: 'one-to-one'
        },
        many('mandate', 'sale_mandates', 'mandate_id'),
        member('agent', 'agent_user_id'),
        children('payments', 'sale_commission_payments', 'commission_id')
      ]
    },
    {
      name: 'sale_commission_payments',
      totalFilters: ['status'],
      model: 'SaleCommissionPayment',
      label: 'Règlements de commissions de vente',
      description:
        'Encaissements des commissions de vente. Seul le statut Comptabilisé compte ; un règlement annulé reste visible.',
      tenantPath: 'tenantId',
      feature: 'SALES',
      permissions: ['CRM_DEALS_VIEW'],
      currency: XOF,
      columns: [
        { name: 'id', field: 'id', type: 'string', label: 'Identifiant' },
        { name: 'year', field: 'year', type: 'number', totals: 'NEVER', label: 'Année' },
        { name: 'sequence', field: 'sequence', type: 'number', totals: 'NEVER', label: 'Numéro' },
        { name: 'commission_id', field: 'commissionId', type: 'string', label: 'Identifiant de la commission' },
        { name: 'amount', field: 'amount', type: 'currency', label: 'Montant' },
        { name: 'paid_at', field: 'paidAt', type: 'datetime', label: 'Date d’encaissement' },
        {
          name: 'payment_method',
          field: 'paymentMethod',
          type: 'enum',
          label: 'Mode de paiement',
          values: [
            { code: 'CASH', label: 'Espèces' },
            { code: 'BANK_TRANSFER', label: 'Virement' },
            { code: 'CHECK', label: 'Chèque' },
            { code: 'MOBILE_MONEY', label: 'Mobile money' },
            { code: 'CARD', label: 'Carte' },
            { code: 'OTHER', label: 'Autre' },
            { code: 'DIRECT_DEBIT', label: 'Prélèvement' }
          ]
        },
        { name: 'reference', field: 'reference', type: 'string', label: 'Référence' },
        {
          name: 'status',
          field: 'status',
          type: 'enum',
          label: 'Statut',
          values: [
            { code: 'POSTED', label: 'Comptabilisé' },
            { code: 'VOIDED', label: 'Annulé' }
          ]
        },
        { name: 'voided_at', field: 'voidedAt', type: 'datetime', label: 'Date d’annulation' },
        { name: 'void_reason', field: 'voidReason', type: 'string', label: 'Motif d’annulation' },
        { name: 'created_by_name', memberName: 'createdByUserId', type: 'string', label: 'Saisi par' }
      ],
      relations: [many('commission', 'sale_commissions', 'commission_id')]
    },
    {
      name: 'newsletter_lists',
      model: 'NewsletterList',
      label: 'Listes de diffusion',
      description:
        'Listes de diffusion. Seule une liste Manuelle a des abonnés enregistrés : les listes Propriétaires et Locataires visent les comptes clients avec consentement newsletter, la liste Contacts CRM les contacts avec consentement e-mail.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['COMMUNICATION_VIEW'],
      columns: [
        { name: 'id', field: 'id', type: 'string', label: 'Identifiant' },
        { name: 'name', field: 'name', type: 'string', label: 'Nom' },
        {
          name: 'list_type',
          field: 'type',
          type: 'enum',
          label: 'Type de liste',
          values: [
            { code: 'MANUAL', label: 'Manuelle' },
            { code: 'FROM_OWNERS', label: 'Propriétaires' },
            { code: 'FROM_RENTERS', label: 'Locataires' },
            { code: 'FROM_CRM_CONTACTS', label: 'Contacts CRM' }
          ]
        },
        { name: 'double_opt_in', field: 'doubleOptIn', type: 'boolean', label: 'Double confirmation' },
        { name: 'created_at', field: 'createdAt', type: 'datetime', label: 'Date de création' }
      ],
      relations: [
        children('subscribers', 'newsletter_subscribers', 'list_id'),
        children('campaigns', 'newsletter_campaigns', 'list_id')
      ]
    },
    {
      name: 'newsletter_subscribers',
      model: 'NewsletterSubscriber',
      label: 'Abonnés des listes',
      description:
        'Abonnés des seules listes Manuelles, désinscrits et non confirmés compris : filtrer sur le statut. Les autres listes n’en ont aucun (voir newsletter_lists), zéro ligne ne veut pas dire zéro destinataire.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['COMMUNICATION_VIEW'],
      columns: [
        { name: 'id', field: 'id', type: 'string', label: 'Identifiant' },
        { name: 'list_id', field: 'listId', type: 'string', label: 'Identifiant de la liste' },
        { name: 'list_name', field: 'list.name', type: 'string', label: 'Liste' },
        { name: 'email', field: 'email', type: 'string', label: 'E-mail' },
        { name: 'name', field: 'name', type: 'string', label: 'Nom' },
        {
          name: 'status',
          field: 'status',
          type: 'enum',
          label: 'Statut',
          values: [
            { code: 'PENDING_CONFIRMATION', label: 'En attente de confirmation' },
            { code: 'ACTIVE', label: 'Actif' },
            { code: 'UNSUBSCRIBED', label: 'Désinscrit' }
          ]
        },
        { name: 'subscribed_at', field: 'subscribedAt', type: 'datetime', label: 'Date d’inscription' },
        { name: 'confirmed_at', field: 'confirmedAt', type: 'datetime', label: 'Date de confirmation' },
        { name: 'unsubscribed_at', field: 'unsubscribedAt', type: 'datetime', label: 'Date de désinscription' }
      ],
      relations: [many('list', 'newsletter_lists', 'list_id')]
    },
    {
      name: 'newsletter_campaigns',
      model: 'NewsletterCampaign',
      label: 'Campagnes de diffusion',
      description:
        'Campagnes (objet, liste, statut, dates). Envoyée signifie qu’au moins un destinataire a été atteint ; sent_at est aussi rempli pour une campagne échouée. Le corps du message n’est pas lisible.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['COMMUNICATION_VIEW'],
      columns: [
        { name: 'id', field: 'id', type: 'string', label: 'Identifiant' },
        { name: 'subject', field: 'subject', type: 'string', label: 'Objet' },
        { name: 'list_id', field: 'listId', type: 'string', label: 'Identifiant de la liste' },
        { name: 'list_name', field: 'list.name', type: 'string', label: 'Liste' },
        { name: 'template_id', field: 'templateId', type: 'string', label: 'Identifiant du modèle' },
        { name: 'template_name', field: 'template.name', type: 'string', label: 'Modèle de campagne' },
        {
          name: 'status',
          field: 'status',
          type: 'enum',
          label: 'Statut',
          values: [
            { code: 'DRAFT', label: 'Brouillon' },
            { code: 'SCHEDULED', label: 'Programmée' },
            { code: 'SENDING', label: 'En cours d’envoi' },
            { code: 'SENT', label: 'Envoyée' },
            { code: 'CANCELLED', label: 'Annulée' },
            { code: 'FAILED', label: 'Échouée' }
          ]
        },
        { name: 'scheduled_at', field: 'scheduledAt', type: 'datetime', label: 'Envoi programmé' },
        { name: 'sent_at', field: 'sentAt', type: 'datetime', label: 'Date d’envoi' },
        { name: 'created_by_name', memberName: 'createdById', type: 'string', label: 'Créée par' },
        { name: 'created_at', field: 'createdAt', type: 'datetime', label: 'Date de création' },
        {
          name: 'sent_count',
          type: 'number',
          label: 'Envois réussis',
          compute: { op: 'countOf', relation: 'recipients', where: [{ field: 'status', op: 'eq', value: 'SENT' }] }
        },
        {
          name: 'failed_count',
          type: 'number',
          label: 'Envois échoués',
          compute: { op: 'countOf', relation: 'recipients', where: [{ field: 'status', op: 'eq', value: 'FAILED' }] }
        },
        {
          name: 'opened_count',
          type: 'number',
          label: 'Ouvertures',
          compute: {
            op: 'countOf',
            relation: 'recipients',
            where: [
              { field: 'status', op: 'eq', value: 'SENT' },
              { field: 'openedAt', op: 'isNotNull' }
            ]
          }
        }
      ],
      relations: [
        many('list', 'newsletter_lists', 'list_id'),
        many('template', 'newsletter_templates', 'template_id'),
        children('recipients', 'newsletter_recipients', 'campaign_id')
      ]
    },
    {
      name: 'newsletter_recipients',
      model: 'NewsletterCampaignRecipient',
      label: 'Destinataires des campagnes',
      description:
        'Un envoi par destinataire et par campagne. Envoyé vaut pour l’e-mail ou son relais WhatsApp ; une date d’ouverture vide ne prouve pas que le message n’a pas été lu.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['COMMUNICATION_VIEW'],
      columns: [
        { name: 'id', field: 'id', type: 'string', label: 'Identifiant' },
        { name: 'campaign_id', field: 'campaignId', type: 'string', label: 'Identifiant de la campagne' },
        { name: 'campaign_subject', field: 'campaign.subject', type: 'string', label: 'Campagne' },
        { name: 'subscriber_id', field: 'subscriberId', type: 'string', label: 'Identifiant de l’abonné' },
        { name: 'email', field: 'email', type: 'string', label: 'E-mail' },
        {
          name: 'status',
          field: 'status',
          type: 'enum',
          label: 'Statut',
          values: [
            { code: 'SENT', label: 'Envoyé' },
            { code: 'FAILED', label: 'Échec' }
          ]
        },
        { name: 'sent_at', field: 'sentAt', type: 'datetime', label: 'Date d’envoi' },
        { name: 'opened_at', field: 'openedAt', type: 'datetime', label: 'Date d’ouverture' }
      ],
      relations: [
        many('campaign', 'newsletter_campaigns', 'campaign_id'),
        many('subscriber', 'newsletter_subscribers', 'subscriber_id')
      ]
    },
    {
      name: 'newsletter_templates',
      model: 'NewsletterTemplate',
      label: 'Modèles de campagne',
      description: 'Modèles d’e-mail enregistrés ; leur contenu n’est pas lisible ici.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['COMMUNICATION_VIEW'],
      columns: [
        { name: 'id', field: 'id', type: 'string', label: 'Identifiant' },
        { name: 'name', field: 'name', type: 'string', label: 'Nom' },
        { name: 'created_at', field: 'createdAt', type: 'datetime', label: 'Date de création' },
        { name: 'updated_at', field: 'updatedAt', type: 'datetime', label: 'Dernière modification' }
      ],
      relations: [children('campaigns', 'newsletter_campaigns', 'template_id')]
    }
  ],
  exclusions: {
    CrmNote:
      'Aucun écran ni route ne lit ces notes (seules les données de démonstration les écrivent) : les notes visibles sont les activités de type Note et les notes internes du contact.',
    Communication:
      'Registre que l’application n’alimente jamais : une vue vide ferait croire qu’aucun envoi n’a eu lieu ; les envois se lisent sur les campagnes.',
    CommunicationPreference:
      'Ligne sans aucune préférence (ni canal, ni choix) et jamais écrite : les consentements se lisent sur le contact.',
    WhatsappGroupInviteLog:
      'Journal technique de l’envoi automatique du lien de groupe (lien, empreinte, erreur) qu’aucun écran ne montre.'
  },
  pending: []
};
