import type { DataColumn, DataModule, DataRelation } from '../types';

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
const day = (name: string, field: string, label: string): DataColumn => ({ name, field, type: 'date', label });
const moment = (name: string, field: string, label: string): DataColumn => ({ name, field, type: 'datetime', label });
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
const fullName = (name: string, relation: string, label: string): DataColumn => ({
  name,
  type: 'string',
  label,
  compute: { op: 'concat', args: [{ field: `${relation}.firstName` }, { field: `${relation}.lastName` }] }
});
const id = text('id', 'id', 'Identifiant');
const ticketKeys = [
  text('ticket_id', 'ticket_id', 'Identifiant du ticket'),
  text('ticket_title', 'ticket.title', 'Ticket')
];

const TICKET_STATUSES = [
  { code: 'DECLARED', label: 'Déclaré' },
  { code: 'IN_PROGRESS', label: 'En cours' },
  { code: 'ASSIGNED', label: 'Assigné' },
  { code: 'RESOLVED', label: 'Résolu' },
  { code: 'CANCELED', label: 'Annulé' }
];
const TICKET_CATEGORIES = [
  { code: 'PLUMBING', label: 'Plomberie' },
  { code: 'ELECTRICITY', label: 'Électricité' },
  { code: 'AC', label: 'Climatisation' },
  { code: 'OTHER', label: 'Autre' }
];
const PRIORITIES = [
  { code: 'LOW', label: 'Basse' },
  { code: 'MEDIUM', label: 'Moyenne' },
  { code: 'HIGH', label: 'Haute' },
  { code: 'URGENT', label: 'Urgente' }
];
const AUTHOR_TYPES = [
  { code: 'TENANT', label: 'Locataire' },
  { code: 'MANAGER', label: 'Gestionnaire' },
  { code: 'SYSTEM', label: 'Système' }
];
const LOG_CATEGORIES = [
  { code: 'PLUMBING', label: 'Plomberie' },
  { code: 'ELECTRICAL', label: 'Électricité' },
  { code: 'AIR_CONDITIONING', label: 'Climatisation' },
  { code: 'GENERATOR', label: 'Groupe électrogène' },
  { code: 'ROOF_WATERPROOFING', label: 'Toiture / étanchéité' },
  { code: 'PAINTING', label: 'Peinture' },
  { code: 'OTHER', label: 'Autre' }
];

// @i18n-keys label description
export const maintenanceModule: DataModule = {
  key: 'maintenance',
  entities: [
    {
      name: 'maintenance_tickets',
      model: 'MaintenanceTicket',
      label: 'Tickets de maintenance',
      description:
        'Une demande d’intervention par ligne. Ouvert = Déclaré, Assigné ou En cours ; en retard = ouvert avec une échéance contractuelle antérieure à aujourd’hui. Sans le droit de gérer tous les tickets, seuls ceux que vous avez créés sont visibles.',
      tenantPath: 'tenant_id',
      feature: 'CORE',
      permissions: ['MAINTENANCE_TENANT'],
      rowRestriction: {
        permission: 'MAINTENANCE_ADMIN',
        orWhen: [{ field: 'created_by_user_id', op: 'isCurrentUser' }]
      },
      columns: [
        id,
        text('title', 'title', 'Objet'),
        choice('status', 'status', 'Statut', TICKET_STATUSES),
        choice('category', 'category', 'Catégorie', TICKET_CATEGORIES),
        choice('priority', 'priority', 'Priorité', PRIORITIES),
        text('description', 'description', 'Description'),
        text('location_details', 'location_details', 'Emplacement'),
        text('resolution_notes', 'resolution_notes', 'Notes de résolution'),
        text('property_id', 'property_id', 'Identifiant du bien'),
        text('property_reference', 'property.internalReference', 'Référence du bien'),
        text('property_title', 'property.title', 'Bien'),
        text('lease_id', 'lease_id', 'Identifiant du bail'),
        text('lease_number', 'lease.lease_number', 'Numéro de bail'),
        text('tenant_contact_id', 'tenant_contact_id', 'Identifiant du locataire'),
        fullName('tenant_name', 'tenantContact', 'Locataire'),
        text('created_by_contact_id', 'created_by_contact_id', 'Identifiant du contact demandeur'),
        fullName('created_by_contact_name', 'createdByContact', 'Contact demandeur'),
        text('created_by_user_id', 'created_by_user_id', 'Identifiant du créateur'),
        member('created_by_name', 'created_by_user_id', 'Créé par'),
        text('vendor_id', 'assigned_vendor_id', 'Identifiant du prestataire'),
        text('vendor_name', 'assignedVendor.name', 'Prestataire'),
        text('assigned_user_id', 'assigned_to_user_id', 'Identifiant du responsable'),
        member('assigned_user_name', 'assigned_to_user_id', 'Responsable'),
        day('contract_due_on', 'contract_due_date', 'Échéance contractuelle'),
        moment('declared_at', 'declared_at', 'Déclaré le'),
        moment('in_progress_at', 'in_progress_at', 'Pris en charge le'),
        moment('assigned_at', 'assigned_at', 'Assigné le'),
        moment('resolved_at', 'resolved_at', 'Résolu le'),
        moment('canceled_at', 'canceled_at', 'Annulé le')
      ],
      relations: [
        many('property', 'properties', 'property_id'),
        many('lease', 'rental_leases', 'lease_id'),
        many('tenant_contact', 'contacts', 'tenant_contact_id'),
        many('vendor', 'maintenance_vendors', 'vendor_id'),
        many('assigned_user', 'agency_members', 'assigned_user_id', 'user_id'),
        children('comments', 'maintenance_ticket_comments', 'ticket_id'),
        children('history', 'maintenance_status_history', 'ticket_id'),
        children('attachments', 'maintenance_attachments', 'ticket_id')
      ],
      recordPath: '/admin/maintenance/tickets/{id}'
    },
    {
      name: 'maintenance_ticket_comments',
      model: 'MaintenanceTicketComment',
      label: 'Commentaires de tickets',
      description: 'Messages échangés sur un ticket, par le locataire, le gestionnaire ou le système.',
      tenantPath: 'tenant_id',
      feature: 'CORE',
      permissions: ['MAINTENANCE_ADMIN'],
      rowRestriction: { permission: 'MAINTENANCE_ADMIN' },
      columns: [
        id,
        ...ticketKeys,
        choice('author_type', 'author_type', 'Type d’auteur', AUTHOR_TYPES),
        member('author_user_name', 'author_user_id', 'Auteur (collaborateur)'),
        fullName('author_contact_name', 'authorContact', 'Auteur (contact)'),
        text('content', 'content', 'Commentaire'),
        moment('created_at', 'created_at', 'Écrit le')
      ],
      relations: [many('ticket', 'maintenance_tickets', 'ticket_id')]
    },
    {
      name: 'maintenance_status_history',
      model: 'MaintenanceTicketStatusHistory',
      label: 'Historique des tickets',
      description: 'Un changement de statut d’un ticket par ligne, avec sa note et son auteur.',
      tenantPath: 'tenant_id',
      feature: 'CORE',
      permissions: ['MAINTENANCE_ADMIN'],
      rowRestriction: { permission: 'MAINTENANCE_ADMIN' },
      columns: [
        id,
        ...ticketKeys,
        choice('from_status', 'from_status', 'Ancien statut', TICKET_STATUSES),
        choice('to_status', 'to_status', 'Nouveau statut', TICKET_STATUSES),
        text('note', 'note', 'Note'),
        member('changed_by_name', 'changed_by_user_id', 'Modifié par'),
        moment('changed_at', 'changed_at', 'Modifié le')
      ],
      relations: [many('ticket', 'maintenance_tickets', 'ticket_id')]
    },
    {
      name: 'maintenance_attachments',
      model: 'MaintenanceTicketAttachment',
      label: 'Pièces jointes des tickets',
      description: 'Nom, type et taille des fichiers joints à un ticket. Le contenu s’ouvre depuis la fiche du ticket.',
      tenantPath: 'tenant_id',
      feature: 'CORE',
      permissions: ['MAINTENANCE_ADMIN'],
      rowRestriction: { permission: 'MAINTENANCE_ADMIN' },
      columns: [
        id,
        ...ticketKeys,
        text('file_name', 'file_name', 'Nom du fichier'),
        text('mime_type', 'mime_type', 'Type de fichier'),
        { name: 'size_bytes', field: 'file_size', type: 'number', label: 'Taille (octets)' },
        member('uploaded_by_name', 'uploaded_by_user_id', 'Ajouté par (collaborateur)'),
        fullName('uploaded_by_contact_name', 'uploadedByContact', 'Ajouté par (contact)'),
        moment('created_at', 'created_at', 'Ajouté le')
      ],
      relations: [many('ticket', 'maintenance_tickets', 'ticket_id')]
    },
    {
      name: 'maintenance_vendors',
      model: 'MaintenanceVendor',
      label: 'Prestataires de maintenance',
      description: 'Prestataires de l’agence, désactivés compris, avec leurs spécialités et coordonnées.',
      tenantPath: 'tenant_id',
      feature: 'CORE',
      permissions: ['MAINTENANCE_ADMIN'],
      columns: [
        id,
        text('name', 'name', 'Nom'),
        text('phone', 'phone', 'Téléphone'),
        text('email', 'email', 'E-mail'),
        text('address', 'address', 'Adresse'),
        text('specialties', 'specialties', 'Spécialités'),
        { name: 'is_active', field: 'is_active', type: 'boolean', label: 'Actif' },
        moment('created_at', 'created_at', 'Créé le')
      ],
      relations: [
        children('tickets', 'maintenance_tickets', 'vendor_id'),
        children('log_entries', 'maintenance_log_entries', 'vendor_id')
      ]
    },
    {
      name: 'maintenance_log_entries',
      model: 'MaintenanceLogEntry',
      label: 'Carnet d’entretien',
      description:
        'Interventions réalisées sur un bien, avec coût (parfois absent) et prochaine échéance. La réalisation de la prochaine intervention n’est pas suivie.',
      tenantPath: 'tenantId',
      feature: 'PATRIMOINE',
      permissions: ['PROPERTIES_VIEW'],
      currency: { field: 'currency' },
      columns: [
        id,
        text('property_id', 'propertyId', 'Identifiant du bien'),
        text('property_reference', 'property.internalReference', 'Référence du bien'),
        text('property_title', 'property.title', 'Bien'),
        choice('category', 'category', 'Catégorie', LOG_CATEGORIES),
        day('performed_on', 'performedAt', 'Date d’intervention'),
        text('vendor_id', 'vendorId', 'Identifiant du prestataire'),
        text('vendor_name', 'vendor.name', 'Prestataire'),
        { name: 'cost', field: 'cost', type: 'currency', label: 'Coût' },
        text('description', 'description', 'Description'),
        day('next_due_on', 'nextDueDate', 'Prochaine échéance'),
        day('warranty_end_on', 'warrantyEndDate', 'Fin de garantie'),
        member('created_by_name', 'createdByUserId', 'Saisi par')
      ],
      relations: [many('property', 'properties', 'property_id'), many('vendor', 'maintenance_vendors', 'vendor_id')]
    }
  ],
  exclusions: {},
  pending: []
};
