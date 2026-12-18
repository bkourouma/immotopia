/**
 * Retourne le groupe d'événement pour un key (ex: MAINTENANCE_TICKET_CREATED_AGENCY -> MAINTENANCE_TICKET_CREATED).
 * Permet de grouper les configs par événement et d'appliquer un template à plusieurs destinataires.
 */
export function getEventGroupKey(key: string): string {
  if (key.endsWith('_AGENCY')) return key.slice(0, -7);
  if (key.endsWith('_TENANT')) return key.slice(0, -7);
  if (key.endsWith('_OWNER')) return key.slice(0, -6);
  return key;
}

/**
 * Variables suggérées par type d'événement pour les notifications email.
 * Les noms correspondent à la syntaxe {{nomVariable}} utilisée dans les templates.
 */
export const VARIABLES_BY_EVENT_KEY: Record<string, string[]> = {
  MAINTENANCE_TICKET_CREATED_AGENCY: [
    'agencyUserName',
    'renterName',
    'agencyName',
    'ticketTitle',
    'ticketId',
    'propertyReference',
    'ticketCreatedAt',
    'validationUrl'
  ],
  MAINTENANCE_TICKET_CREATED_TENANT: [
    'tenantName',
    'agencyName',
    'ticketTitle',
    'ticketId',
    'propertyReference',
    'ticketCreatedAt',
    'portalUrl'
  ],
  MAINTENANCE_TICKET_CREATED_OWNER: [
    'ownerName',
    'agencyName',
    'renterName',
    'ticketTitle',
    'ticketId',
    'propertyReference',
    'ticketCreatedAt'
  ],
  MAINTENANCE_TICKET_STATUS_CHANGED_TENANT: [
    'tenantName',
    'agencyName',
    'ticketTitle',
    'newStatusLabel',
    'ticketCreatedAt',
    'ticketUpdatedAt',
    'portalUrl'
  ],
  MAINTENANCE_TICKET_STATUS_CHANGED_OWNER: [
    'ownerName',
    'agencyName',
    'ticketTitle',
    'oldStatusLabel',
    'newStatusLabel',
    'ticketCreatedAt',
    'ticketUpdatedAt'
  ],
  PAYMENT_DECLARATION_AGENCY: ['agencyUserName', 'agencyName', 'declarerName', 'leaseLabel', 'validationUrl'],
  PAYMENT_APPROVED_TENANT: ['tenantName', 'agencyName', 'amount', 'leaseLabel', 'portalUrl'],
  PAYMENT_APPROVED_OWNER: ['ownerName', 'agencyName', 'renterName', 'amount', 'leaseLabel'],
  PAYMENT_REJECTED_TENANT: ['tenantName', 'agencyName', 'leaseLabel', 'amount', 'reviewNotes', 'portalUrl'],
  PAYMENT_REJECTED_OWNER: ['ownerName', 'agencyName', 'renterName', 'leaseLabel', 'amount', 'reviewNotes'],
  PAYMENT_ALLOCATED_TENANT: [
    'tenantName',
    'agencyName',
    'amountAllocated',
    'installmentPeriods',
    'leaseLabel',
    'portalUrl'
  ],
  PAYMENT_ALLOCATED_OWNER: [
    'ownerName',
    'agencyName',
    'renterName',
    'amountAllocated',
    'installmentPeriods',
    'leaseLabel'
  ],
  DEPOSIT_MOVEMENT_TENANT: [
    'tenantName',
    'agencyName',
    'movementTypeLabel',
    'amount',
    'currency',
    'leaseLabel',
    'portalUrl'
  ],
  DEPOSIT_MOVEMENT_OWNER: [
    'ownerName',
    'agencyName',
    'renterName',
    'movementTypeLabel',
    'amount',
    'currency',
    'leaseLabel'
  ],
  PAYMENT_RECEIVED: ['contactName', 'amount', 'leaseLabel', 'agencyName'],
  PAYMENT_CONFIRMED: ['contactName', 'agencyName', 'amount', 'leaseLabel'],
  INSTALLMENT_DUE_REMINDER: [
    'contactName',
    'dueDate',
    'dueAmount',
    'leaseLabel',
    'agencyName',
    'paymentBlock',
    'paymentUrl'
  ],
  INSTALLMENT_OVERDUE: [
    'contactName',
    'dueDate',
    'dueAmount',
    'leaseLabel',
    'agencyName',
    'paymentBlock',
    'paymentUrl'
  ],
  LEASE_ACTIVATED: [
    'contactName',
    'leaseLabel',
    'propertyAddress',
    'leaseStartDate',
    'leaseEndDate',
    'rentAmount',
    'agencyName'
  ],
  LEASE_ENDING_SOON: ['contactName', 'leaseLabel', 'leaseEndDate', 'agencyName'],
  DEAL_CREATED: ['contactName', 'agencyName', 'dealId', 'dealValue', 'dealStage'],
  DEAL_STAGE_CHANGED: ['contactName', 'agencyName', 'dealId', 'dealStage', 'dealValue'],
  APPOINTMENT_REMINDER: ['contactName', 'agencyName', 'appointmentDate', 'appointmentTime'],
  PROPERTY_PUBLISHED: ['agencyName', 'propertyAddress', 'propertyType', 'propertyCity'],
  DOCUMENT_EXPIRING: ['contactName', 'agencyName'],
  INVITATION: ['agencyName', 'invitationUrl'],
  PASSWORD_RESET: ['resetUrl'],
  CUSTOM: ['contactName', 'agencyName', 'subject', 'body'],
  // Lot 040 (spec B7-R6, ecrans §10.7) : récapitulatif des alertes de stock,
  // sans aucun nom de personne. Le libellé de l'événement, « Alertes de stock
  // (récapitulatif) », vient du serveur avec la liste des événements.
  STOCK_ALERT_AGENCY: ['agencyName', 'alertsCount', 'alertsSummary', 'controlUrl'],
  // Syndic, patrimoine, prélèvements, paiement mobile, accès externes : variables relevées dans les
  // modèles par défaut (COM-05) ; sans elles le panneau « Variables pour cet événement » restait vide.
  CHARGE_CALL_ISSUED: [
    'period',
    'ownerName',
    'syndicateName',
    'lotLabel',
    'amount',
    'currency',
    'dueDate',
    'paymentBlock'
  ],
  CHARGE_CALL_REMINDER: ['period', 'ownerName', 'lotLabel', 'remainingAmount', 'currency', 'dueDate', 'paymentBlock'],
  CHARGE_PAYMENT_RECEIPT: [
    'number',
    'syndicateName',
    'ownerName',
    'amount',
    'paidAt',
    'lotLabel',
    'outstanding',
    'advance'
  ],
  CHARGE_CALL_SETTLED: ['number', 'period', 'ownerName', 'lotLabel', 'syndicateName', 'amount'],
  GENERAL_MEETING_CONVOCATION: [
    'meetingDate',
    'ownerName',
    'syndicateName',
    'meetingTime',
    'meetingLocation',
    'meetingLink',
    'recordingNotice'
  ],
  GENERAL_MEETING_MINUTES: ['meetingDate', 'ownerName', 'syndicateName', 'minutesUrl'],
  CONTRACT_RENEWAL_ALERT: ['contractNature', 'managerName', 'providerName', 'syndicateName', 'contractEndDate'],
  COMMON_AREA_INCIDENT: ['assetName', 'managerName', 'syndicateName', 'incidentDescription'],
  OWNER_STATEMENT_SENT: [
    'period',
    'ownerName',
    'totalRentDue',
    'currency',
    'totalRevenue',
    'totalArrears',
    'managementFees',
    'managementFeesVat',
    'totalExpenses',
    'netAmount',
    'statementLines'
  ],
  LOAN_MATURITY_ALERT: ['propertyReference', 'loanEndDate'],
  INSURANCE_DEADLINE_ALERT: ['alertTitle', 'propertyReference', 'itemLabel', 'dueDate'],
  DOCUMENT_EXPIRY_ALERT: ['documentTitle', 'ownerName', 'documentType', 'expiresAt', 'propertyReference'],
  WORK_PROGRAM_REMINDER: ['propertyReference', 'workProgramTitle', 'plannedDate'],
  LAND_STEP_OVERDUE_ALERT: [
    'propertyReference',
    'stepLabel',
    'trackLabel',
    'dueDate',
    'daysOverdue',
    'regularizationUrl',
    'agencyName'
  ],
  OWNER_MONTHLY_REPORT_SENT: ['period', 'ownerName', 'reportUrl', 'expiresAt', 'agencyName'],
  RENTER_PAYMENT_LINK_SENT: ['period', 'agencyName', 'renterName', 'amountDue', 'paymentUrl', 'expiresAt'],
  DIRECT_DEBIT_PRENOTIFICATION: [
    'collectionDate',
    'agencyName',
    'debtorName',
    'amount',
    'period',
    'leaseNumber',
    'ibanMasked',
    'mandateReference',
    'creditorIdentifier'
  ],
  DIRECT_DEBIT_REJECTED: [
    'agencyName',
    'debtorName',
    'amount',
    'collectionDate',
    'ibanMasked',
    'mandateReference',
    'reason',
    'rejectFee',
    'suspensionNotice'
  ],
  SYNDIC_DIRECT_DEBIT_PRENOTIFICATION: [
    'collectionDate',
    'syndicateName',
    'debtorName',
    'agencyName',
    'amount',
    'lotNumber',
    'ibanMasked',
    'mandateReference',
    'creditorIdentifier'
  ],
  SYNDIC_DIRECT_DEBIT_REJECTED: [
    'syndicateName',
    'debtorName',
    'amount',
    'collectionDate',
    'agencyName',
    'lotNumber',
    'ibanMasked',
    'mandateReference',
    'reason',
    'rejectFee',
    'suspensionNotice'
  ],
  CHARGE_CALL_PAYMENT_LINK_SENT: [
    'period',
    'syndicateName',
    'ownerName',
    'lotLabel',
    'amountDue',
    'dueDate',
    'paymentUrl',
    'expiresAt'
  ],
  SYNDIC_PAYMENT_DECLARATION_RECEIVED: ['syndicName', 'ownerName', 'amount', 'referenceClause', 'paidAt'],
  SYNDIC_PAYMENT_DECLARATION_APPROVED: [
    'syndicName',
    'ownerName',
    'referenceClause',
    'paidAt',
    'acceptedAmount',
    'corrected',
    'reviewNote'
  ],
  SYNDIC_PAYMENT_DECLARATION_REJECTED: [
    'syndicName',
    'ownerName',
    'amount',
    'referenceClause',
    'paidAt',
    'rejectReasonLabel',
    'reviewNote'
  ],
  SYNDIC_PAYMENT_DECLARATION_TO_REVIEW: ['syndicName', 'pendingCount', 'overdueCount', 'link'],
  SYNDIC_RECEIVING_NUMBER_CHANGED: ['syndicName', 'actorName', 'previousPhone', 'newPhone'],
  RENTAL_PAYMENT_DECLARATION_TO_REVIEW: ['agencyName', 'count', 'lines', 'reviewUrl'],
  RENTAL_PAYMENT_DECLARATION_OVERDUE_ALERT: ['agencyName', 'count', 'days', 'lines', 'reviewUrl'],
  RENTAL_RECEIVING_NUMBER_CHANGED: ['agencyName', 'changedBy', 'action', 'operator', 'phone'],
  RECEIVING_ACCOUNT_CHANGED: [
    'scopeLabel',
    'actorName',
    'institution',
    'changeLabel',
    'previousAlias',
    'newAlias',
    'previousQr',
    'newQr',
    'holderLine'
  ],
  EXTERNAL_ACCESS_LINK_SENT: ['agencyName', 'recipientName', 'accessType', 'accessUrl', 'expiresAt']
};

// Le sujet par défaut de ces événements contient {{leaseNumber}} (COM-05) : à proposer comme variable.
for (const key of [
  'PAYMENT_DECLARATION_AGENCY',
  'PAYMENT_APPROVED_TENANT',
  'PAYMENT_APPROVED_OWNER',
  'PAYMENT_REJECTED_TENANT',
  'PAYMENT_REJECTED_OWNER',
  'PAYMENT_ALLOCATED_TENANT',
  'PAYMENT_ALLOCATED_OWNER',
  'DEPOSIT_MOVEMENT_TENANT',
  'DEPOSIT_MOVEMENT_OWNER',
  'PAYMENT_RECEIVED',
  'PAYMENT_CONFIRMED',
  'INSTALLMENT_OVERDUE'
]) {
  const variables = VARIABLES_BY_EVENT_KEY[key];
  if (variables && !variables.includes('leaseNumber')) variables.push('leaseNumber');
}
