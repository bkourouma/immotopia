/**
 * Clés des notifications email implémentées en dur.
 * Chaque clé correspond à un type d'email envoyé par l'application.
 */
export const EMAIL_NOTIFICATION_KEYS = [
  // Maintenance
  'MAINTENANCE_TICKET_CREATED_AGENCY',
  'MAINTENANCE_TICKET_CREATED_TENANT',
  'MAINTENANCE_TICKET_CREATED_OWNER',
  'MAINTENANCE_TICKET_STATUS_CHANGED_TENANT',
  'MAINTENANCE_TICKET_STATUS_CHANGED_OWNER',
  // Paiements
  'PAYMENT_DECLARATION_AGENCY',
  'PAYMENT_APPROVED_TENANT',
  'PAYMENT_APPROVED_OWNER',
  'PAYMENT_REJECTED_TENANT',
  'PAYMENT_REJECTED_OWNER',
  'PAYMENT_ALLOCATED_TENANT',
  'PAYMENT_ALLOCATED_OWNER',
  'PAYMENT_RECEIVED',
  'PAYMENT_CONFIRMED',
  'INSTALLMENT_DUE_REMINDER',
  'INSTALLMENT_OVERDUE',
  // Baux
  'LEASE_ACTIVATED',
  'LEASE_ENDING_SOON',
  'LEASE_ENDING_WEEKLY_DIGEST',
  'LEASE_ENDING_TENANT_NOTICE',
  'LEASE_NOTICE_DEADLINE_ALERT',
  'LEASE_DEPOSIT_REFUND_DUE',
  'LEGAL_CASE_DEADLINE_REMINDER',
  'DEPOSIT_MOVEMENT_TENANT',
  'DEPOSIT_MOVEMENT_OWNER',
  // CRM
  'DEAL_CREATED',
  'DEAL_STAGE_CHANGED',
  'APPOINTMENT_REMINDER',
  // Propriétés & documents
  'PROPERTY_PUBLISHED',
  'DOCUMENT_EXPIRING',
  // Autres
  'INVITATION',
  'PASSWORD_RESET',
  'CUSTOM',
  // Syndic – appels de charges & AG & contrats
  'CHARGE_CALL_ISSUED',
  'CHARGE_CALL_REMINDER',
  'CHARGE_PAYMENT_RECEIPT',
  'CHARGE_CALL_SETTLED',
  'GENERAL_MEETING_CONVOCATION',
  'GENERAL_MEETING_MINUTES',
  'CONTRACT_RENEWAL_ALERT',
  'COMMON_AREA_INCIDENT',
  // Patrimoine
  'OWNER_STATEMENT_SENT',
  'LOAN_MATURITY_ALERT',
  'INSURANCE_DEADLINE_ALERT',
  'DOCUMENT_EXPIRY_ALERT',
  'WORK_PROGRAM_REMINDER',
  'LAND_STEP_OVERDUE_ALERT',
  'OWNER_MONTHLY_REPORT_SENT',
  'RENTER_PAYMENT_LINK_SENT',
  // Location – prénotification d'un prélèvement bancaire (spec 042, P2)
  'DIRECT_DEBIT_PRENOTIFICATION',
  // Location – rejet d'un prélèvement bancaire (spec 042, P3)
  'DIRECT_DEBIT_REJECTED',
  // Syndic – prénotification et rejet d'un prélèvement de charges (spec 042, P4)
  'SYNDIC_DIRECT_DEBIT_PRENOTIFICATION',
  'SYNDIC_DIRECT_DEBIT_REJECTED',
  // Syndic – lien « Payer cet appel » envoyé au copropriétaire (spec 042)
  'CHARGE_CALL_PAYMENT_LINK_SENT',
  // Syndic – paiement mobile money déclaré par le copropriétaire (spec 047)
  'SYNDIC_PAYMENT_DECLARATION_RECEIVED',
  'SYNDIC_PAYMENT_DECLARATION_APPROVED',
  'SYNDIC_PAYMENT_DECLARATION_REJECTED',
  'SYNDIC_PAYMENT_DECLARATION_TO_REVIEW',
  'SYNDIC_RECEIVING_NUMBER_CHANGED',
  // Location – paiement déclaré par le locataire (parité Syndic)
  'RENTAL_PAYMENT_DECLARATION_TO_REVIEW',
  'RENTAL_PAYMENT_DECLARATION_OVERDUE_ALERT',
  'RENTAL_RECEIVING_NUMBER_CHANGED',
  // Comptes de réception de l'agence (spec 048, lot Q)
  'RECEIVING_ACCOUNT_CHANGED',
  // Patrimoine – accès en lecture seule des tiers de confiance (lot B3)
  'EXTERNAL_ACCESS_LINK_SENT',
  // Chantiers – contrôle du stock (lot 040, B7-R6)
  'STOCK_ALERT_AGENCY'
] as const;

export type EmailNotificationKey = (typeof EMAIL_NOTIFICATION_KEYS)[number];

export interface EmailNotificationMeta {
  key: EmailNotificationKey;
  label: string;
  description: string;
  recipientLabel: string;
}

export const EMAIL_NOTIFICATION_META: Record<EmailNotificationKey, EmailNotificationMeta> = {
  MAINTENANCE_TICKET_CREATED_AGENCY: {
    key: 'MAINTENANCE_TICKET_CREATED_AGENCY',
    label: 'Nouveau ticket de maintenance (agence)',
    description: "Envoyé à l'agence lorsqu'un locataire crée un ticket de maintenance.",
    recipientLabel: 'Agence (admins)'
  },
  MAINTENANCE_TICKET_CREATED_TENANT: {
    key: 'MAINTENANCE_TICKET_CREATED_TENANT',
    label: 'Nouveau ticket de maintenance (locataire)',
    description: 'Accusé de réception envoyé au locataire après création de son ticket.',
    recipientLabel: 'Locataire'
  },
  MAINTENANCE_TICKET_CREATED_OWNER: {
    key: 'MAINTENANCE_TICKET_CREATED_OWNER',
    label: 'Nouveau ticket de maintenance (propriétaire)',
    description: "Envoyé au propriétaire lorsqu'un ticket est créé sur son bien.",
    recipientLabel: 'Propriétaire'
  },
  MAINTENANCE_TICKET_STATUS_CHANGED_TENANT: {
    key: 'MAINTENANCE_TICKET_STATUS_CHANGED_TENANT',
    label: 'Changement de statut du ticket (locataire)',
    description: 'Envoyé au locataire lorsque le statut de son ticket de maintenance change.',
    recipientLabel: 'Locataire'
  },
  MAINTENANCE_TICKET_STATUS_CHANGED_OWNER: {
    key: 'MAINTENANCE_TICKET_STATUS_CHANGED_OWNER',
    label: 'Changement de statut du ticket (propriétaire)',
    description: "Envoyé au propriétaire lorsque le statut d'un ticket concernant son bien change.",
    recipientLabel: 'Propriétaire'
  },
  PAYMENT_DECLARATION_AGENCY: {
    key: 'PAYMENT_DECLARATION_AGENCY',
    label: 'Déclaration de paiement',
    description: "Envoyé à l'agence (et au propriétaire) lorsqu'un locataire déclare un paiement.",
    recipientLabel: 'Agence + Propriétaire'
  },
  PAYMENT_APPROVED_TENANT: {
    key: 'PAYMENT_APPROVED_TENANT',
    label: 'Paiement approuvé (locataire)',
    description: "Envoyé au locataire lorsque l'agence approuve sa déclaration de paiement.",
    recipientLabel: 'Locataire'
  },
  PAYMENT_APPROVED_OWNER: {
    key: 'PAYMENT_APPROVED_OWNER',
    label: 'Paiement approuvé (propriétaire)',
    description: 'Envoyé au propriétaire lorsque la déclaration de paiement de son locataire est approuvée.',
    recipientLabel: 'Propriétaire'
  },
  PAYMENT_REJECTED_TENANT: {
    key: 'PAYMENT_REJECTED_TENANT',
    label: 'Paiement rejeté (locataire)',
    description: "Envoyé au locataire lorsque l'agence rejette sa déclaration de paiement.",
    recipientLabel: 'Locataire'
  },
  PAYMENT_REJECTED_OWNER: {
    key: 'PAYMENT_REJECTED_OWNER',
    label: 'Paiement rejeté (propriétaire)',
    description: 'Envoyé au propriétaire lorsque la déclaration de paiement de son locataire est rejetée.',
    recipientLabel: 'Propriétaire'
  },
  PAYMENT_ALLOCATED_TENANT: {
    key: 'PAYMENT_ALLOCATED_TENANT',
    label: 'Paiement alloué aux échéances (locataire)',
    description: "Envoyé au locataire lorsque l'agence alloue son paiement à des échéances.",
    recipientLabel: 'Locataire'
  },
  PAYMENT_ALLOCATED_OWNER: {
    key: 'PAYMENT_ALLOCATED_OWNER',
    label: 'Paiement alloué aux échéances (propriétaire)',
    description: "Envoyé au propriétaire lorsque l'agence alloue le paiement du locataire aux échéances.",
    recipientLabel: 'Propriétaire'
  },
  DEPOSIT_MOVEMENT_TENANT: {
    key: 'DEPOSIT_MOVEMENT_TENANT',
    label: 'Mouvement sur le dépôt de garantie (locataire)',
    description:
      "Envoyé au locataire lorsqu'un mouvement est enregistré sur le dépôt de garantie (collecte, remboursement, blocage, etc.).",
    recipientLabel: 'Locataire'
  },
  DEPOSIT_MOVEMENT_OWNER: {
    key: 'DEPOSIT_MOVEMENT_OWNER',
    label: 'Mouvement sur le dépôt de garantie (propriétaire)',
    description: "Envoyé au propriétaire lorsqu'un mouvement est enregistré sur le dépôt de garantie du bail.",
    recipientLabel: 'Propriétaire'
  },
  PAYMENT_RECEIVED: {
    key: 'PAYMENT_RECEIVED',
    label: 'Paiement reçu',
    description: "Confirmation d'un paiement reçu (locataire ou propriétaire).",
    recipientLabel: 'Locataire / Propriétaire'
  },
  PAYMENT_CONFIRMED: {
    key: 'PAYMENT_CONFIRMED',
    label: 'Paiement confirmé',
    description: 'Notification de confirmation de paiement.',
    recipientLabel: 'Destinataire concerné'
  },
  INSTALLMENT_DUE_REMINDER: {
    key: 'INSTALLMENT_DUE_REMINDER',
    label: "Rappel d'échéance (loyer)",
    description: "Rappel envoyé avant l'échéance du loyer.",
    recipientLabel: 'Locataire'
  },
  INSTALLMENT_OVERDUE: {
    key: 'INSTALLMENT_OVERDUE',
    label: 'Échéance dépassée (impayé)',
    description: "Notification d'échéance en retard.",
    recipientLabel: 'Locataire'
  },
  LEASE_ACTIVATED: {
    key: 'LEASE_ACTIVATED',
    label: 'Bail activé',
    description: 'Envoyé lorsque le bail est activé.',
    recipientLabel: 'Locataire / Propriétaire'
  },
  LEASE_ENDING_SOON: {
    key: 'LEASE_ENDING_SOON',
    label: 'Fin de bail prochaine',
    description:
      "Envoyé au propriétaire lorsqu'un bail de son bien atteint un palier avant son terme, avec ce que l'agence prévoit ensuite. Le message au locataire est configuré avec l'événement « Fin de bail prochaine (locataire) ».",
    recipientLabel: 'Propriétaire'
  },
  LEASE_ENDING_TENANT_NOTICE: {
    key: 'LEASE_ENDING_TENANT_NOTICE',
    label: 'Fin de bail prochaine (locataire)',
    description:
      "Envoyé au locataire lorsque son bail atteint un palier avant son terme : reconduction prévue ou démarche attendue de sa part. Le canal WhatsApp utilise l'événement WhatsApp « Fin de bail prochaine ».",
    recipientLabel: 'Locataire'
  },
  LEASE_ENDING_WEEKLY_DIGEST: {
    key: 'LEASE_ENDING_WEEKLY_DIGEST',
    label: 'Récapitulatif hebdomadaire des fins de bail',
    description:
      'Récapitulatif envoyé chaque semaine aux gestionnaires : baux arrivant à échéance et baux échus à traiter.',
    recipientLabel: 'Gestionnaires'
  },
  LEASE_NOTICE_DEADLINE_ALERT: {
    key: 'LEASE_NOTICE_DEADLINE_ALERT',
    label: 'Date limite de congé proche',
    description: "Alerte envoyée au gestionnaire quelques jours avant la date limite pour donner congé d'un bail.",
    recipientLabel: 'Gestionnaire'
  },
  LEASE_DEPOSIT_REFUND_DUE: {
    key: 'LEASE_DEPOSIT_REFUND_DUE',
    label: 'Restitution du dépôt de garantie à échéance',
    description:
      "Alerte envoyée au gestionnaire quelques jours avant la date limite de restitution du dépôt de garantie, tant que le dépôt n'est pas soldé.",
    recipientLabel: 'Gestionnaire'
  },
  LEGAL_CASE_DEADLINE_REMINDER: {
    key: 'LEGAL_CASE_DEADLINE_REMINDER',
    label: "Échéance d'un dossier contentieux",
    description:
      "Rappel au gestionnaire d'une échéance d'un dossier de recouvrement ou d'expulsion : audience, fin de délai de grâce, date de libération des lieux, fin de garde des biens.",
    recipientLabel: 'Gestionnaire'
  },
  DEAL_CREATED: {
    key: 'DEAL_CREATED',
    label: 'Affaire créée',
    description: "Notification de création d'une affaire CRM.",
    recipientLabel: 'Contact CRM / Agence'
  },
  DEAL_STAGE_CHANGED: {
    key: 'DEAL_STAGE_CHANGED',
    label: 'Étape affaire modifiée',
    description: "Changement d'étape d'une affaire CRM.",
    recipientLabel: 'Contact CRM / Agence'
  },
  APPOINTMENT_REMINDER: {
    key: 'APPOINTMENT_REMINDER',
    label: 'Rappel rendez-vous',
    description: 'Rappel de rendez-vous CRM.',
    recipientLabel: 'Contact'
  },
  PROPERTY_PUBLISHED: {
    key: 'PROPERTY_PUBLISHED',
    label: 'Propriété publiée',
    description: "Notification de publication d'une propriété.",
    recipientLabel: 'Agence / Contact'
  },
  DOCUMENT_EXPIRING: {
    key: 'DOCUMENT_EXPIRING',
    label: 'Document expirant',
    description: "Alerte d'expiration de document.",
    recipientLabel: 'Destinataire concerné'
  },
  CHARGE_CALL_ISSUED: {
    key: 'CHARGE_CALL_ISSUED',
    label: 'Appel de charges émis',
    description: 'Envoyé au copropriétaire lorsqu’un nouvel appel de charges est émis pour son lot.',
    recipientLabel: 'Copropriétaire'
  },
  CHARGE_CALL_REMINDER: {
    key: 'CHARGE_CALL_REMINDER',
    label: 'Rappel appel de charges',
    description: 'Rappel d’appel de charges proche de l’échéance ou en retard.',
    recipientLabel: 'Copropriétaire'
  },
  CHARGE_PAYMENT_RECEIPT: {
    key: 'CHARGE_PAYMENT_RECEIPT',
    label: 'Reçu de paiement de charges',
    description:
      'Envoyé au copropriétaire, avec le reçu PDF, quand un paiement laisse un reste dû ou est conservé en avance.',
    recipientLabel: 'Copropriétaire'
  },
  CHARGE_CALL_SETTLED: {
    key: 'CHARGE_CALL_SETTLED',
    label: 'Quittance de charges',
    description:
      'Envoyé au copropriétaire, avec la quittance PDF, quand un appel de charges est entièrement réglé (paiement ou avance).',
    recipientLabel: 'Copropriétaire'
  },
  GENERAL_MEETING_CONVOCATION: {
    key: 'GENERAL_MEETING_CONVOCATION',
    label: 'Convocation Assemblée Générale',
    description: 'Convocation à une Assemblée Générale de copropriété.',
    recipientLabel: 'Copropriétaire'
  },
  GENERAL_MEETING_MINUTES: {
    key: 'GENERAL_MEETING_MINUTES',
    label: 'Procès-verbal d’AG',
    description: 'Envoi du procès-verbal d’Assemblée Générale aux copropriétaires.',
    recipientLabel: 'Copropriétaire'
  },
  CONTRACT_RENEWAL_ALERT: {
    key: 'CONTRACT_RENEWAL_ALERT',
    label: 'Alerte renouvellement contrat prestataire',
    description: 'Alerte envoyée à l’agence pour un contrat prestataire de copropriété arrivant à échéance.',
    recipientLabel: 'Agence / Gestionnaire'
  },
  COMMON_AREA_INCIDENT: {
    key: 'COMMON_AREA_INCIDENT',
    label: 'Incident sur partie commune',
    description: 'Notification d’incident déclaré sur une partie commune (ascenseur, portail, etc.).',
    recipientLabel: 'Agence / Gestionnaire'
  },
  OWNER_STATEMENT_SENT: {
    key: 'OWNER_STATEMENT_SENT',
    label: 'Relevé de gérance envoyé',
    description: "Notification d'envoi d'un relevé de gérance au propriétaire.",
    recipientLabel: 'Propriétaire'
  },
  LOAN_MATURITY_ALERT: {
    key: 'LOAN_MATURITY_ALERT',
    label: 'Alerte fin de prêt',
    description: 'Alerte de prêt immobilier arrivant à son terme.',
    recipientLabel: 'Agence / Gestionnaire'
  },
  INSURANCE_DEADLINE_ALERT: {
    key: 'INSURANCE_DEADLINE_ALERT',
    label: 'Alerte échéance assurance et entretien',
    description: "Alerte d'échéance d'une police d'assurance, d'une prochaine intervention ou d'une fin de garantie.",
    recipientLabel: 'Agence / Gestionnaire'
  },
  DOCUMENT_EXPIRY_ALERT: {
    key: 'DOCUMENT_EXPIRY_ALERT',
    label: 'Alerte expiration document patrimoine',
    description: 'Alerte document patrimoine expirant prochainement.',
    recipientLabel: 'Propriétaire / Gestionnaire'
  },
  WORK_PROGRAM_REMINDER: {
    key: 'WORK_PROGRAM_REMINDER',
    label: 'Rappel programme de travaux',
    description: 'Rappel sur un programme de travaux planifié.',
    recipientLabel: 'Gestionnaire'
  },
  LAND_STEP_OVERDUE_ALERT: {
    key: 'LAND_STEP_OVERDUE_ALERT',
    label: 'Relance étape de régularisation foncière en retard',
    description:
      "Alerte envoyée aux administrateurs de l'agence lorsqu'une étape d'un dossier de régularisation foncière en cours a dépassé son échéance (une seule fois par échéance).",
    recipientLabel: 'Agence / Gestionnaire'
  },
  OWNER_MONTHLY_REPORT_SENT: {
    key: 'OWNER_MONTHLY_REPORT_SENT',
    label: 'Rapport mensuel du propriétaire',
    description:
      'Envoi au propriétaire du lien sécurisé vers son rapport mensuel (lecture seule, durée limitée), lorsque le canal e-mail est retenu.',
    recipientLabel: 'Propriétaire'
  },
  RENTER_PAYMENT_LINK_SENT: {
    key: 'RENTER_PAYMENT_LINK_SENT',
    label: 'Lien de paiement du loyer',
    description:
      "Envoi au locataire d'un lien sécurisé pour régler son loyer en ligne par Mobile Money (durée limitée, révocable), lorsque le canal e-mail est retenu.",
    recipientLabel: 'Locataire'
  },
  DIRECT_DEBIT_PRENOTIFICATION: {
    key: 'DIRECT_DEBIT_PRENOTIFICATION',
    label: "Prénotification d'un prélèvement bancaire",
    description:
      "Envoi au locataire, avant la date de prélèvement, du montant, de la date, de la référence du mandat et de l'IBAN masqué du compte qui sera débité (remise de prélèvements validée par l'agence).",
    recipientLabel: 'Locataire (débiteur)'
  },
  DIRECT_DEBIT_REJECTED: {
    key: 'DIRECT_DEBIT_REJECTED',
    label: "Rejet d'un prélèvement bancaire",
    description:
      "Envoi au locataire, lorsque l'agence constate le rejet d'un prélèvement, du montant, de la date, de la référence du mandat, de l'IBAN masqué, du motif du rejet, des frais éventuellement refacturés et, le cas échéant, de la suspension du mandat.",
    recipientLabel: 'Locataire (débiteur)'
  },
  SYNDIC_DIRECT_DEBIT_PRENOTIFICATION: {
    key: 'SYNDIC_DIRECT_DEBIT_PRENOTIFICATION',
    label: "Prénotification d'un prélèvement de charges",
    description:
      "Envoi au copropriétaire, avant la date de prélèvement, du montant, de la date, de la référence du mandat et de l'IBAN masqué du compte qui sera débité pour les appels de charges de son lot (remise de prélèvements validée par le gestionnaire).",
    recipientLabel: 'Copropriétaire (débiteur)'
  },
  SYNDIC_DIRECT_DEBIT_REJECTED: {
    key: 'SYNDIC_DIRECT_DEBIT_REJECTED',
    label: "Rejet d'un prélèvement de charges",
    description:
      "Envoi au copropriétaire, lorsque le gestionnaire constate le rejet d'un prélèvement d'appels de charges, du montant, de la date, de la référence du mandat, de l'IBAN masqué, du motif du rejet et, le cas échéant, de la suspension du mandat.",
    recipientLabel: 'Copropriétaire (débiteur)'
  },
  CHARGE_CALL_PAYMENT_LINK_SENT: {
    key: 'CHARGE_CALL_PAYMENT_LINK_SENT',
    label: "Lien de paiement d'un appel de charges",
    description:
      "Envoi au copropriétaire d'un lien sécurisé pour régler un appel de charges en ligne par Mobile Money (durée limitée, révocable), à la demande du gestionnaire, lorsque le canal e-mail est retenu.",
    recipientLabel: 'Copropriétaire'
  },
  SYNDIC_PAYMENT_DECLARATION_RECEIVED: {
    key: 'SYNDIC_PAYMENT_DECLARATION_RECEIVED',
    label: 'Paiement déclaré reçu (accusé de réception)',
    description:
      'Envoyé au copropriétaire pour accuser réception de sa déclaration de paiement mobile money, en attente de vérification par le gestionnaire.',
    recipientLabel: 'Copropriétaire'
  },
  SYNDIC_PAYMENT_DECLARATION_APPROVED: {
    key: 'SYNDIC_PAYMENT_DECLARATION_APPROVED',
    label: 'Paiement déclaré validé',
    description:
      'Envoyé au copropriétaire quand le gestionnaire valide sa déclaration de paiement mobile money (avec le montant retenu et la note de correction éventuelle). Les reçus et quittances partent dans leurs propres messages.',
    recipientLabel: 'Copropriétaire'
  },
  SYNDIC_PAYMENT_DECLARATION_REJECTED: {
    key: 'SYNDIC_PAYMENT_DECLARATION_REJECTED',
    label: 'Paiement déclaré rejeté',
    description:
      'Envoyé au copropriétaire quand le gestionnaire rejette sa déclaration de paiement mobile money, avec le motif et la note du gestionnaire.',
    recipientLabel: 'Copropriétaire'
  },
  SYNDIC_PAYMENT_DECLARATION_TO_REVIEW: {
    key: 'SYNDIC_PAYMENT_DECLARATION_TO_REVIEW',
    label: 'Paiements déclarés à vérifier (récapitulatif)',
    description:
      'Récapitulatif envoyé chaque heure aux gestionnaires de la copropriété (droit de modification du syndic) quand de nouveaux paiements mobile money déclarés attendent leur vérification, et chaque matin à 8 h pour ceux qui sont en retard.',
    recipientLabel: 'Gestionnaires de la copropriété'
  },
  SYNDIC_RECEIVING_NUMBER_CHANGED: {
    key: 'SYNDIC_RECEIVING_NUMBER_CHANGED',
    label: 'Numéro de réception mobile money changé',
    description:
      'Envoyé aux autres gestionnaires de la copropriété (droit de modification du syndic) quand le numéro qui reçoit les paiements mobile money est changé : seuls les numéros masqués sont indiqués.',
    recipientLabel: 'Gestionnaires de la copropriété'
  },
  RENTAL_PAYMENT_DECLARATION_TO_REVIEW: {
    key: 'RENTAL_PAYMENT_DECLARATION_TO_REVIEW',
    label: 'Paiements de loyer déclarés à vérifier (récapitulatif)',
    description:
      'Récapitulatif envoyé chaque heure aux gestionnaires de l’agence (droit de modification de la gestion locative) quand de nouveaux paiements de loyer déclarés par des locataires attendent leur vérification.',
    recipientLabel: 'Gestionnaires de l’agence'
  },
  RENTAL_PAYMENT_DECLARATION_OVERDUE_ALERT: {
    key: 'RENTAL_PAYMENT_DECLARATION_OVERDUE_ALERT',
    label: 'Paiements de loyer déclarés en retard de vérification (alerte)',
    description:
      'Alerte envoyée chaque matin aux gestionnaires de l’agence quand des paiements de loyer déclarés attendent leur vérification depuis trop longtemps.',
    recipientLabel: 'Gestionnaires de l’agence'
  },
  RENTAL_RECEIVING_NUMBER_CHANGED: {
    key: 'RENTAL_RECEIVING_NUMBER_CHANGED',
    label: 'Numéro de réception des loyers changé',
    description:
      'Envoyé aux autres gestionnaires de l’agence (droit de modification de la gestion locative) quand un numéro mobile money qui reçoit les loyers est créé, modifié ou désactivé : seuls les numéros masqués sont indiqués.',
    recipientLabel: 'Gestionnaires de l’agence'
  },
  RECEIVING_ACCOUNT_CHANGED: {
    key: 'RECEIVING_ACCOUNT_CHANGED',
    label: 'Compte de réception de paiement modifié',
    description:
      "Alerte de sécurité, toujours envoyée (ne peut être désactivée ni réécrite) aux administrateurs de l'agence quand un compte de réception (alias ou QR de paiement) est ajouté, modifié, désactivé, réactivé ou supprimé : un détournement est ainsi vu par un second regard.",
    recipientLabel: "Administrateurs de l'agence"
  },
  EXTERNAL_ACCESS_LINK_SENT: {
    key: 'EXTERNAL_ACCESS_LINK_SENT',
    label: 'Accès partagé à un tiers de confiance',
    description:
      "Envoi au notaire, à l'expert-comptable ou au banquier du lien sécurisé d'accès en lecture seule à une sélection de biens (durée limitée, révocable).",
    recipientLabel: 'Tiers de confiance'
  },
  STOCK_ALERT_AGENCY: {
    key: 'STOCK_ALERT_AGENCY',
    label: 'Alertes de stock (récapitulatif)',
    description:
      "Récapitulatif envoyé aux responsables du stock de l'agence quand de nouvelles alertes de stock sont à traiter (écart d'inventaire, sortie importante, rebut, réception, achat de matériaux en espèces).",
    recipientLabel: 'Responsables du stock'
  },
  INVITATION: {
    key: 'INVITATION',
    label: 'Invitation',
    description: "Email d'invitation (collaborateur, portail, etc.).",
    recipientLabel: 'Invité'
  },
  PASSWORD_RESET: {
    key: 'PASSWORD_RESET',
    label: 'Réinitialisation mot de passe',
    description: 'Lien de réinitialisation du mot de passe.',
    recipientLabel: 'Utilisateur'
  },
  CUSTOM: {
    key: 'CUSTOM',
    label: 'Personnalisé',
    description: 'Événement personnalisé (template libre).',
    recipientLabel: 'Selon règle'
  }
};
