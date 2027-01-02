import { averageOnly, noTotal, within } from '../types';
import type { DataColumn, DataEntity, DataModule, DataRelation } from '../types';

const many = (name: string, view: string, localColumn: string, remoteColumn = 'id'): DataRelation => ({
  name,
  view,
  localColumn,
  remoteColumn,
  cardinality: 'many-to-one'
});
const children = (name: string, view: string, remoteColumn: string, localColumn = 'id'): DataRelation => ({
  name,
  view,
  localColumn,
  remoteColumn,
  cardinality: 'one-to-many'
});

const text = (name: string, field: string, label: string): DataColumn => ({ name, field, type: 'string', label });
const money = (name: string, field: string, label: string): DataColumn => ({ name, field, type: 'currency', label });
const INVOICE_STATUSES = [
  { code: 'DRAFT', label: 'Brouillon' },
  { code: 'ISSUED', label: 'Émise' },
  { code: 'PAID', label: 'Payée' },
  { code: 'FAILED', label: 'Échec' },
  { code: 'CANCELED', label: 'Annulée' },
  { code: 'REFUNDED', label: 'Remboursée' },
  { code: 'OVERDUE', label: 'En retard' }
] as const;

const number = (name: string, field: string, label: string): DataColumn => ({ name, field, type: 'number', label });
const day = (name: string, field: string, label: string): DataColumn => ({ name, field, type: 'date', label });
const moment = (name: string, field: string, label: string): DataColumn => ({ name, field, type: 'datetime', label });
const flag = (name: string, field: string, label: string): DataColumn => ({ name, field, type: 'boolean', label });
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
const id = text('id', 'id', 'Identifiant');

/** Devise des montants d'abonnement sans champ propre. */
const PLATFORM_CURRENCY = {
  fixed: 'XOF',
  reason: 'Abonnement et factures ImmoTopia : émis en francs CFA, sans champ de devise sur ce modèle.'
} as const;

const PAYMENT_METHODS = [
  { code: 'ONLINE', label: 'En ligne' },
  { code: 'BANK_TRANSFER', label: 'Virement' },
  { code: 'MOBILE_MONEY', label: 'Mobile money' },
  { code: 'CHECK', label: 'Chèque' },
  { code: 'CASH', label: 'Espèces' }
];

const SIGNATURE_KINDS = [
  { code: 'LEASE_CONTRACT', label: 'Contrat de bail' },
  { code: 'MANAGEMENT_MANDATE', label: 'Mandat de gestion' },
  { code: 'SALE_MANDATE', label: 'Mandat de vente' },
  { code: 'LEASE_INSPECTION', label: 'État des lieux' },
  { code: 'SALE_AGREEMENT', label: 'Compromis de vente' },
  { code: 'DIRECT_DEBIT_MANDATE', label: 'Autorisation de prélèvement' },
  { code: 'SYNDIC_DIRECT_DEBIT_MANDATE', label: 'Autorisation de prélèvement de copropriété' }
];
const REQUEST_STATUSES = [
  { code: 'DRAFT', label: 'Brouillon' },
  { code: 'SENT', label: 'Envoyée' },
  { code: 'PARTIALLY_SIGNED', label: 'Partiellement signée' },
  { code: 'COMPLETED', label: 'Signée' },
  { code: 'DECLINED', label: 'Refusée' },
  { code: 'EXPIRED', label: 'Expirée' },
  { code: 'CANCELED', label: 'Annulée' }
];
const SIGNER_STATUSES = [
  { code: 'PENDING', label: 'En attente' },
  { code: 'OPENED', label: 'Consultée' },
  { code: 'SIGNED', label: 'Signé' },
  { code: 'DECLINED', label: 'Refusé' }
];
const CHANNELS = [
  { code: 'EMAIL', label: 'E-mail' },
  { code: 'WHATSAPP', label: 'WhatsApp' },
  { code: 'SMS', label: 'SMS' },
  { code: 'IN_PERSON', label: 'Sur place' }
];

/**
 * La permission et le module d'abonnement d'une signature dépendent du type de
 * document : une vue par groupe de types. Les autorisations de prélèvement ne
 * sont pas exposées (encaissement, SECURITY.md §12).
 */
interface SignatureGroup {
  suffix: string;
  label: string;
  signerLabel: string;
  kinds: readonly string[];
  feature: DataEntity['feature'];
  permission: string;
}

const SIGNATURE_GROUPS: readonly SignatureGroup[] = [
  {
    suffix: 'leases',
    label: 'Signatures des baux',
    signerLabel: 'Signataires des baux',
    kinds: ['LEASE_CONTRACT', 'LEASE_INSPECTION'],
    feature: 'RENTAL',
    permission: 'RENTAL_LEASES_VIEW'
  },
  {
    suffix: 'mandates',
    label: 'Signatures des mandats de gestion',
    signerLabel: 'Signataires des mandats de gestion',
    kinds: ['MANAGEMENT_MANDATE'],
    feature: 'CORE',
    permission: 'PROPERTIES_VIEW'
  },
  {
    suffix: 'sales',
    label: 'Signatures des ventes',
    signerLabel: 'Signataires des ventes',
    kinds: ['SALE_MANDATE', 'SALE_AGREEMENT'],
    feature: 'SALES',
    permission: 'CRM_DEALS_VIEW'
  }
];

const signatureViews: DataEntity[] = SIGNATURE_GROUPS.flatMap(group => [
  {
    name: `signature_requests_${group.suffix}`,
    model: 'SignatureRequest',
    label: group.label,
    description:
      'Une demande de signature électronique par ligne. Une demande annulée, expirée ou refusée n’est pas signée.',
    tenantPath: 'tenantId',
    feature: group.feature,
    permissions: [group.permission],
    where: [{ field: 'kind', op: 'in', values: group.kinds }],
    columns: [
      id,
      text('title', 'title', 'Document'),
      choice('kind', 'kind', 'Type de document', SIGNATURE_KINDS),
      choice('status', 'status', 'Statut', REQUEST_STATUSES),
      text('target_id', 'targetId', 'Identifiant de l’objet signé'),
      text('language', 'language', 'Langue'),
      flag('sequential', 'sequential', 'Signature dans l’ordre'),
      moment('created_at', 'createdAt', 'Créée le'),
      moment('expires_at', 'expiresAt', 'Expire le'),
      moment('completed_at', 'completedAt', 'Terminée le'),
      moment('canceled_at', 'canceledAt', 'Annulée le'),
      moment('last_reminder_at', 'lastReminderAt', 'Dernière relance le'),
      member('created_by_name', 'createdByUserId', 'Créée par')
    ],
    relations: [children('signers', `signature_signers_${group.suffix}`, 'request_id')]
  },
  {
    name: `signature_signers_${group.suffix}`,
    model: 'SignatureSigner',
    label: group.signerLabel,
    description:
      'Un signataire d’une demande de signature par ligne, avec son rôle, son statut et sa date de signature.',
    tenantPath: 'tenantId',
    feature: group.feature,
    permissions: [group.permission],
    where: [{ field: 'request.kind', op: 'in', values: group.kinds }],
    columns: [
      id,
      text('request_id', 'requestId', 'Identifiant de la demande'),
      text('document_title', 'request.title', 'Document'),
      choice('request_status', 'request.status', 'Statut de la demande', REQUEST_STATUSES),
      text('full_name', 'fullName', 'Signataire'),
      text('role', 'role', 'Rôle'),
      noTotal(number('position', 'position', 'Ordre d’affichage')),
      text('contact_id', 'contactId', 'Identifiant du contact'),
      choice('channel', 'channel', 'Canal d’envoi', CHANNELS),
      choice('status', 'status', 'Statut', SIGNER_STATUSES),
      moment('opened_at', 'openedAt', 'Consulté le'),
      moment('signed_at', 'signedAt', 'Signé le')
    ],
    relations: [
      many('request', `signature_requests_${group.suffix}`, 'request_id'),
      many('contact', 'contacts', 'contact_id')
    ]
  }
]);

// @i18n-keys label description
export const administrationModule: DataModule = {
  key: 'administration',
  entities: [
    // Vue pivot : visée par les colonnes `…_user_id` des autres modules.
    {
      name: 'agency_members',
      model: 'Membership',
      label: 'Collaborateurs',
      description: 'Membres de l’agence et statut de leur appartenance.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['USERS_VIEW'],
      columns: [
        id,
        text('user_id', 'userId', 'Identifiant du compte'),
        text('full_name', 'user.fullName', 'Nom'),
        text('email', 'user.email', 'E-mail'),
        choice('status', 'status', 'Statut', [
          { code: 'PENDING_INVITE', label: 'Invitation en attente' },
          { code: 'ACTIVE', label: 'Actif' },
          { code: 'DISABLED', label: 'Désactivé' }
        ]),
        moment('joined_at', 'acceptedAt', 'Date d’arrivée')
      ],
      relations: [children('roles', 'member_roles', 'user_id', 'user_id')],
      recordPath: '/collaborators/{user_id}'
    },
    {
      name: 'member_roles',
      model: 'UserRole',
      label: 'Profils des collaborateurs',
      description:
        'Un profil attribué à un collaborateur par ligne. Vérifier le statut du collaborateur : un membre désactivé peut garder ses profils.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['USERS_VIEW'],
      columns: [
        id,
        text('user_id', 'userId', 'Identifiant du compte'),
        member('member_name', 'userId', 'Collaborateur'),
        text('role_id', 'roleId', 'Identifiant du profil'),
        text('role_name', 'role.name', "Profil d'accès"),
        moment('created_at', 'createdAt', 'Attribué le')
      ],
      relations: [many('member', 'agency_members', 'user_id', 'user_id')]
    },
    {
      name: 'agency_roles',
      model: 'Role',
      label: 'Profils créés par l’agence',
      description:
        'Profils d’utilisateurs propres à l’agence. Les profils standards n’y figurent pas : leur nom se lit sur les profils des collaborateurs.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['USERS_VIEW'],
      where: [{ field: 'scope', op: 'eq', value: 'TENANT' }],
      columns: [
        id,
        text('name', 'name', 'Nom'),
        text('description', 'description', 'Description'),
        moment('created_at', 'createdAt', 'Créé le')
      ]
    },
    {
      name: 'agency_profile',
      model: 'Tenant',
      label: 'Fiche de l’agence',
      description: 'La fiche de l’agence courante : identité, contacts et statut.',
      tenantPath: 'id',
      feature: 'CORE',
      permissions: ['TENANT_SETTINGS_VIEW'],
      columns: [
        id,
        text('name', 'name', 'Nom'),
        text('legal_name', 'legalName', 'Raison sociale'),
        choice('type', 'type', 'Type', [
          { code: 'AGENCY', label: 'Agence' },
          { code: 'OPERATOR', label: 'Opérateur' },
          { code: 'PARTICULIER', label: 'Particulier' }
        ]),
        choice('status', 'status', 'Statut', [
          { code: 'PENDING', label: 'En attente' },
          { code: 'ACTIVE', label: 'Actif' },
          { code: 'SUSPENDED', label: 'Suspendu' }
        ]),
        text('contact_email', 'contactEmail', 'E-mail de contact'),
        text('contact_phone', 'contactPhone', 'Téléphone de contact'),
        text('address', 'address', 'Adresse'),
        text('city', 'city', 'Ville'),
        text('country', 'country', 'Pays'),
        text('website', 'website', 'Site web'),
        text('time_zone', 'timeZone', 'Fuseau horaire'),
        moment('created_at', 'createdAt', 'Créée le')
      ]
    },
    {
      name: 'agency_modules',
      model: 'TenantModule',
      label: 'Modules de l’agence',
      description:
        'Modules de l’agence. Un module retiré (désactivé) garde ses données en lecture seule ; une activation forcée peut expirer.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['TENANT_SETTINGS_VIEW'],
      columns: [
        id,
        choice('module_key', 'moduleKey', 'Module', [
          { code: 'MODULE_AGENCY', label: 'Agence immobilière' },
          { code: 'MODULE_SYNDIC', label: 'Syndic' },
          { code: 'MODULE_PROMOTER', label: 'Promotion immobilière' },
          { code: 'MODULE_PATRIMOINE', label: 'Patrimoine' }
        ]),
        flag('enabled', 'enabled', 'Activé'),
        choice('source', 'source', 'Origine', [
          { code: 'PACK', label: 'Pack' },
          { code: 'OVERRIDE', label: 'Activation forcée' }
        ]),
        moment('enabled_at', 'enabledAt', 'Activé le'),
        moment('expires_at', 'expiresAt', 'Expire le'),
        moment('disabled_at', 'disabledAt', 'Retiré le')
      ]
    },
    {
      name: 'audit_events',
      model: 'AuditLog',
      label: 'Journal d’activité',
      description:
        'Qui a fait quelle action sur quel objet, et quand. Les actions du support de la plateforme ne sont pas listées.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['TENANT_AUDIT_VIEW'],
      where: [
        { field: 'visibility', op: 'eq', value: 'TENANT' },
        { field: 'actorType', op: 'ne', value: 'SUPER_ADMIN' }
      ],
      columns: [
        id,
        moment('occurred_at', 'createdAt', 'Date'),
        text('actor_user_id', 'actorUserId', 'Identifiant de l’auteur'),
        member('actor_name', 'actorUserId', 'Auteur'),
        choice('actor_type', 'actorType', 'Type d’auteur', [
          { code: 'USER', label: 'Collaborateur' },
          { code: 'SUPER_ADMIN', label: 'Support de la plateforme' },
          { code: 'PORTAL', label: 'Portail en ligne' },
          { code: 'SYSTEM', label: 'Système' },
          { code: 'AI', label: 'Assistant' }
        ]),
        text('action', 'actionKey', 'Action'),
        text('object_type', 'entityType', 'Type d’objet'),
        text('object_id', 'entityId', 'Identifiant de l’objet'),
        choice('category', 'category', 'Catégorie', [
          { code: 'AUTH', label: 'Connexion' },
          { code: 'DATA', label: 'Données' },
          { code: 'ADMIN', label: 'Administration' },
          { code: 'SECURITY', label: 'Sécurité' },
          { code: 'BILLING', label: 'Facturation' },
          { code: 'EXPORT', label: 'Export' },
          { code: 'AI', label: 'Assistant' },
          { code: 'SYSTEM', label: 'Système' }
        ]),
        choice('outcome', 'outcome', 'Résultat', [
          { code: 'SUCCESS', label: 'Réussie' },
          { code: 'FAILURE', label: 'Échouée' },
          { code: 'DENIED', label: 'Refusée' }
        ])
      ],
      relations: [many('actor', 'agency_members', 'actor_user_id', 'user_id')]
    },
    {
      name: 'subscriptions',
      model: 'Subscription',
      label: 'Abonnement',
      description:
        'L’abonnement de l’agence. Le statut seul ne dit pas si l’agence est bloquée. Lecture seule : manuelle posée, ou statut Suspendu, ou Résilié après la date de résiliation (à défaut, la fin de période), ou délai de grâce (jours de grâce) écoulé depuis la fin de période si Actif, depuis la fin de l’essai si Essai, depuis la date d’impayé (à défaut, la fin de période) si Impayé. Seule la lecture seule manuelle est en colonne : calculer les autres cas avec la date du jour.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['TENANT_SETTINGS_VIEW'],
      columns: [
        id,
        choice('status', 'status', 'Statut', [
          { code: 'TRIALING', label: 'Essai' },
          { code: 'ACTIVE', label: 'Actif' },
          { code: 'PAST_DUE', label: 'Impayé' },
          { code: 'CANCELED', label: 'Résilié' },
          { code: 'SUSPENDED', label: 'Suspendu' }
        ]),
        choice('billing_cycle', 'billingCycle', 'Périodicité', [
          { code: 'MONTHLY', label: 'Mensuelle' },
          { code: 'ANNUAL', label: 'Annuelle' }
        ]),
        moment('started_at', 'startAt', 'Début'),
        moment('period_start_at', 'currentPeriodStart', 'Début de la période en cours'),
        moment('period_end_at', 'currentPeriodEnd', 'Fin de la période en cours'),
        moment('trial_ends_at', 'trialEndsAt', 'Fin de l’essai'),
        moment('past_due_at', 'pastDueAt', 'Impayé depuis'),
        averageOnly(number('grace_days', 'graceDays', 'Jours de grâce')),
        choice('quota_policy', 'quotaPolicy', 'Dépassement de capacité', [
          { code: 'BLOCK', label: 'Bloquer' },
          { code: 'BILL_OVERAGE', label: 'Facturer' },
          { code: 'WARN_ONLY', label: 'Avertir' }
        ]),
        averageOnly(number('combo_discount_percent', 'comboDiscountPercent', 'Remise de combinaison (%)')),
        moment('next_billing_at', 'nextBillingAt', 'Prochaine facturation'),
        moment('cancel_at', 'cancelAt', 'Résiliation prévue le'),
        moment('canceled_at', 'canceledAt', 'Résilié le'),
        moment('read_only_since', 'manualReadOnlyAt', 'Lecture seule manuelle depuis'),
        text('read_only_reason', 'manualReadOnlyReason', 'Motif de la lecture seule manuelle')
      ],
      relations: [children('items', 'subscription_items', 'subscription_id')]
    },
    {
      name: 'subscription_items',
      totalFilters: ['status'],
      model: 'SubscriptionItem',
      label: 'Packs et options de l’abonnement',
      description:
        'Un élément de l’abonnement par ligne, terminés compris : filtrer le statut pour ce qui est en cours. Prix mensuel HT unitaire avant remise.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['TENANT_SETTINGS_VIEW'],
      currency: PLATFORM_CURRENCY,
      columns: [
        id,
        text('subscription_id', 'subscriptionId', 'Identifiant de l’abonnement'),
        text('item_name', 'catalogItem.name', 'Élément'),
        text('item_code', 'catalogItem.code', 'Code'),
        within(number('quantity', 'quantity', 'Quantité'), ['item_code']),
        averageOnly(money('unit_monthly_price', 'unitMonthlyPrice', 'Prix mensuel unitaire HT')),
        averageOnly(money('unit_setup_price', 'unitSetupPrice', 'Frais de mise en route unitaires HT')),
        averageOnly(number('discount_percent', 'discountPercent', 'Remise (%)')),
        choice('status', 'status', 'Statut', [
          { code: 'SCHEDULED', label: 'Programmé' },
          { code: 'ACTIVE', label: 'Actif' },
          { code: 'ENDED', label: 'Terminé' }
        ]),
        moment('starts_at', 'startsAt', 'Début'),
        moment('ends_at', 'endsAt', 'Fin')
      ],
      relations: [many('subscription', 'subscriptions', 'subscription_id')]
    },
    {
      name: 'subscription_requests',
      model: 'SubscriptionExtensionRequest',
      label: 'Demandes d’extension',
      description: 'Demandes d’extension d’abonnement envoyées par l’agence et leur traitement.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['TENANT_SETTINGS_VIEW'],
      columns: [
        id,
        text('catalog_code', 'catalogCode', 'Extension demandée'),
        within(number('quantity', 'quantity', 'Quantité'), ['catalog_code']),
        text('message', 'message', 'Message'),
        choice('status', 'status', 'Statut', [
          { code: 'OPEN', label: 'En attente' },
          { code: 'HANDLED', label: 'Traitée' },
          { code: 'DECLINED', label: 'Refusée' }
        ]),
        text('requested_by_user_id', 'requestedByUserId', 'Identifiant du demandeur'),
        member('requested_by_name', 'requestedByUserId', 'Demandée par'),
        moment('created_at', 'createdAt', 'Demandée le'),
        moment('handled_at', 'handledAt', 'Traitée le'),
        text('handled_note', 'handledNote', 'Réponse')
      ]
    },
    {
      name: 'platform_invoices',
      totalFilters: ['status'],
      model: 'Invoice',
      label: 'Factures d’abonnement',
      description:
        'Factures ImmoTopia adressées à l’agence, sans les brouillons. Une facture annulée (statut Annulée) a un avoir à montant négatif, de nature Avoir : pour un total, écarter les deux. Un mode « Remboursement dû » signifie une somme due à l’agence, pas un règlement, même si l’avoir est au statut Payée.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['TENANT_SETTINGS_VIEW'],
      currency: { field: 'currency' },
      where: [
        { field: 'kind', op: 'eq', value: 'PLATFORM' },
        { field: 'status', op: 'ne', value: 'DRAFT' }
      ],
      columns: [
        id,
        text('invoice_number', 'invoiceNumber', 'Numéro de facture'),
        choice('status', 'status', 'Statut', INVOICE_STATUSES),
        choice('nature', 'billingNature', 'Nature', [
          { code: 'PERIOD', label: 'Période' },
          { code: 'OVERAGE', label: 'Dépassement' },
          { code: 'CREDIT_NOTE', label: 'Avoir' }
        ]),
        day('issued_on', 'issueDate', 'Date d’émission'),
        day('due_on', 'dueDate', 'Date d’échéance'),
        day('period_start_on', 'periodStart', 'Début de période'),
        day('period_end_on', 'periodEnd', 'Fin de période'),
        money('amount_excl_tax', 'amountExclTax', 'Montant HT'),
        money('tax_amount', 'taxAmount', 'Taxe'),
        {
          name: 'tax_rate',
          field: 'taxRate',
          type: 'number',
          totals: 'AVERAGE_ONLY',
          label: 'Taux de taxe (%)',
          notMoney: 'Pourcentage de taxe, pas un montant.'
        },
        money('amount_total', 'amountTotal', 'Montant TTC'),
        moment('paid_at', 'paidAt', 'Payée le'),
        {
          name: 'payment_method',
          field: 'paymentMethod',
          type: 'enum',
          label: 'Mode de règlement',
          unlisted: 'NULL',
          values: [
            ...PAYMENT_METHODS,
            { code: 'NONE', label: 'Aucun règlement (facture à zéro)' },
            { code: 'COMPENSATION', label: 'Avoir imputé, sans versement' },
            { code: 'REFUND_DUE', label: 'Remboursement dû (pas un règlement)' }
          ]
        },
        text('payment_reference', 'paymentReference', 'Référence du règlement'),
        moment('sent_at', 'sentAt', 'Envoyée le'),
        moment('canceled_at', 'canceledAt', 'Annulée le'),
        text('cancel_reason', 'cancelReason', 'Motif d’annulation'),
        text('credited_invoice_id', 'creditedInvoiceId', 'Identifiant de la facture annulée par cet avoir'),
        text('notes', 'notes', 'Notes')
      ],
      relations: [
        children('lines', 'platform_invoice_lines', 'invoice_id'),
        many('credited_invoice', 'platform_invoices', 'credited_invoice_id')
      ]
    },
    {
      name: 'platform_invoices_due',
      model: 'Invoice',
      label: 'Factures d’abonnement à régler',
      description:
        'Reste dû à ImmoTopia : factures émises, en retard ou en échec de paiement. Il n’y a pas de règlement partiel : le reste dû est le montant TTC. En retard : due_on < CURRENT_DATE quel que soit le statut, car une facture échue reste Émise jusqu’au passage quotidien, et Échec après un paiement refusé.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['TENANT_SETTINGS_VIEW'],
      currency: { field: 'currency' },
      where: [
        { field: 'kind', op: 'eq', value: 'PLATFORM' },
        { field: 'status', op: 'in', values: ['ISSUED', 'OVERDUE', 'FAILED'] }
      ],
      columns: [
        id,
        text('invoice_number', 'invoiceNumber', 'Numéro de facture'),
        day('due_on', 'dueDate', 'Date d’échéance'),
        money('amount_due', 'amountTotal', 'Reste dû')
      ],
      relations: [many('invoice', 'platform_invoices', 'id')]
    },
    {
      name: 'platform_invoice_lines',
      totalFilters: ['invoice_status'],
      model: 'InvoiceLine',
      label: 'Lignes des factures d’abonnement',
      description:
        'Détail HT des factures d’abonnement émises ; remises et avoirs sont négatifs. Les lignes d’une facture annulée restent listées : filtrer le statut de la facture.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['TENANT_SETTINGS_VIEW'],
      currency: PLATFORM_CURRENCY,
      where: [
        { field: 'invoice.kind', op: 'eq', value: 'PLATFORM' },
        { field: 'invoice.status', op: 'ne', value: 'DRAFT' }
      ],
      columns: [
        id,
        text('invoice_id', 'invoiceId', 'Identifiant de la facture'),
        text('invoice_number', 'invoice.invoiceNumber', 'Numéro de facture'),
        choice('kind', 'kind', 'Type de ligne', [
          { code: 'PACK', label: 'Pack' },
          { code: 'EXTENSION', label: 'Extension' },
          { code: 'PRORATA', label: 'Prorata' },
          { code: 'DISCOUNT', label: 'Remise commerciale' },
          { code: 'SETUP', label: 'Mise en route' },
          { code: 'OVERAGE', label: 'Dépassement' },
          { code: 'CREDIT', label: 'Avoir' },
          { code: 'USAGE', label: 'Consommation' },
          { code: 'TAX', label: 'Taxe' }
        ]),
        choice('invoice_status', 'invoice.status', 'Statut de la facture', INVOICE_STATUSES),
        text('line_label', 'label', 'Libellé'),
        within(number('quantity', 'quantity', 'Quantité'), ['line_label']),
        averageOnly(money('unit_price', 'unitPrice', 'Prix unitaire HT')),
        money('amount', 'amount', 'Montant HT'),
        day('period_start_on', 'periodStart', 'Début de période'),
        day('period_end_on', 'periodEnd', 'Fin de période')
      ],
      relations: [many('invoice', 'platform_invoices', 'invoice_id')]
    },
    {
      name: 'platform_invoice_payments',
      model: 'PlatformInvoicePayment',
      label: 'Règlements des factures d’abonnement',
      description: 'Le règlement constaté d’une facture d’abonnement, un au plus par facture.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['TENANT_SETTINGS_VIEW'],
      currency: { field: 'currency' },
      columns: [
        id,
        text('invoice_id', 'invoiceId', 'Identifiant de la facture'),
        choice('method', 'method', 'Mode de règlement', PAYMENT_METHODS),
        money('amount', 'amount', 'Montant'),
        day('paid_on', 'paidAt', 'Date de règlement'),
        text('reference', 'reference', 'Référence')
      ],
      relations: [many('invoice', 'platform_invoices', 'invoice_id')]
    },
    {
      name: 'subscription_checkouts',
      totalFilters: ['status'],
      model: 'PlatformPaymentCheckout',
      label: 'Paiements en ligne de l’abonnement',
      description:
        'Tentatives de paiement en ligne des factures d’abonnement : seule une tentative Réussie vaut paiement ; le mode Simulateur est fictif.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['TENANT_SETTINGS_VIEW'],
      currency: { field: 'currency' },
      columns: [
        id,
        text('invoice_id', 'invoiceId', 'Identifiant de la facture'),
        choice('status', 'status', 'Statut', [
          { code: 'PENDING', label: 'En attente' },
          { code: 'SUCCESS', label: 'Réussi' },
          { code: 'FAILED', label: 'Échoué' },
          { code: 'CANCELED', label: 'Annulé' },
          { code: 'EXPIRED', label: 'Expiré' },
          { code: 'REVIEW', label: 'À vérifier' }
        ]),
        choice('mode', 'mode', 'Mode', [
          { code: 'SIMULATOR', label: 'Simulateur' },
          { code: 'LIVE', label: 'Réel' }
        ]),
        money('amount', 'amount', 'Montant'),
        moment('created_at', 'createdAt', 'Lancé le'),
        moment('completed_at', 'completedAt', 'Terminé le')
      ],
      relations: [many('invoice', 'platform_invoices', 'invoice_id')]
    },
    {
      name: 'signature_usage',
      model: 'SignatureUsage',
      label: 'Signatures consommées par mois',
      description: 'Nombre de demandes de signature envoyées par mois (AAAA-MM).',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['TENANT_SETTINGS_VIEW'],
      columns: [id, text('month', 'month', 'Mois'), number('used', 'used', 'Demandes envoyées')]
    },
    ...signatureViews,
    {
      name: 'document_templates',
      model: 'DocumentTemplate',
      label: 'Modèles de documents',
      description:
        'Modèles de documents propres à l’agence, supprimés exclus ; les modèles standards n’y figurent pas.',
      tenantPath: 'tenant_id',
      feature: 'CORE',
      permissions: ['RENTAL_DOCUMENTS_VIEW'],
      where: [{ field: 'status', op: 'ne', value: 'DELETED' }],
      columns: [
        id,
        text('name', 'name', 'Nom'),
        choice('doc_type', 'doc_type', 'Type de document', [
          { code: 'LEASE_HABITATION', label: 'Bail d’habitation' },
          { code: 'LEASE_COMMERCIAL', label: 'Bail commercial' },
          { code: 'RENT_RECEIPT', label: 'Quittance de loyer' },
          { code: 'RENT_STATEMENT', label: 'Relevé de compte locataire' }
        ]),
        choice('status', 'status', 'Statut', [
          { code: 'ACTIVE', label: 'Actif' },
          { code: 'INACTIVE', label: 'Inactif' },
          { code: 'DELETED', label: 'Supprimé' }
        ]),
        flag('is_default', 'is_default', 'Modèle par défaut'),
        noTotal(number('version', 'version', 'Version')),
        member('created_by_name', 'created_by_user_id', 'Ajouté par'),
        moment('created_at', 'created_at', 'Ajouté le')
      ]
    },
    {
      name: 'email_notification_settings',
      model: 'EmailNotificationConfig',
      label: 'Réglages des e-mails automatiques',
      description:
        'Une ligne par notification personnalisée par l’agence. Une notification absente garde le réglage d’origine (activée).',
      tenantPath: 'tenant_id',
      feature: 'CORE',
      permissions: ['COMMUNICATION_VIEW'],
      columns: [
        id,
        text('notification_key', 'notification_key', 'Notification'),
        flag('enabled', 'enabled', 'Activée'),
        text('subject', 'subject_override', 'Objet personnalisé'),
        moment('updated_at', 'updated_at', 'Modifié le')
      ]
    },
    {
      name: 'whatsapp_notification_settings',
      model: 'WhatsappNotificationConfig',
      label: 'Réglages des messages WhatsApp automatiques',
      description:
        'Une ligne par notification WhatsApp personnalisée par l’agence. Une notification absente garde le réglage d’origine.',
      tenantPath: 'tenant_id',
      feature: 'CORE',
      permissions: ['COMMUNICATION_VIEW'],
      columns: [
        id,
        text('notification_key', 'notification_key', 'Notification'),
        flag('enabled', 'enabled', 'Activée'),
        text('message', 'body_override', 'Message personnalisé'),
        moment('updated_at', 'updated_at', 'Modifié le')
      ]
    },
    {
      name: 'form_field_settings',
      model: 'TenantFormFieldSetting',
      label: 'Réglages des formulaires',
      description: 'Champs de formulaires dont l’agence a changé le mode ; les autres gardent le mode d’origine.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['TENANT_SETTINGS_VIEW'],
      columns: [
        id,
        text('form_key', 'formKey', 'Formulaire'),
        text('field_key', 'fieldKey', 'Champ'),
        text('mode', 'mode', 'Mode'),
        member('updated_by_name', 'updatedById', 'Modifié par'),
        moment('updated_at', 'updatedAt', 'Modifié le')
      ]
    },
    {
      name: 'form_field_unlocks',
      model: 'TenantFormFieldUnlock',
      label: 'Champs déverrouillés',
      description: 'Champs de formulaires que la plateforme a déverrouillés pour l’agence.',
      tenantPath: 'tenantId',
      feature: 'CORE',
      permissions: ['TENANT_SETTINGS_VIEW'],
      columns: [
        id,
        text('form_key', 'formKey', 'Formulaire'),
        text('field_key', 'fieldKey', 'Champ'),
        moment('created_at', 'createdAt', 'Déverrouillé le')
      ]
    }
  ],
  exclusions: {
    LotActivation:
      'Aucun écran d’agence ne la montre : l’agence voit ses capacités et sa consommation courante dans son abonnement.',
    UsageSnapshot:
      'Aucun écran d’agence ne la montre : l’agence voit ses capacités et sa consommation courante dans son abonnement.',
    QuotaAlert:
      'Aucun écran d’agence ne la montre : l’agence voit ses capacités et sa consommation courante dans son abonnement.',
    RoleMenuAccess:
      'Menus affichés par profil, réglés depuis la console de la plateforme : l’agence voit le résultat dans son menu.'
  },
  pending: []
};
