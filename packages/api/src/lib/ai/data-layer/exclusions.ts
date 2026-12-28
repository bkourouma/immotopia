/**
 * Modèles que l'assistant ne lit JAMAIS, avec le motif. Une exclusion propre à
 * un module s'écrit dans le fichier du module (`exclusions`), pas ici.
 * Retirer une ligne de cette liste est une décision de sécurité.
 */
const SECRET = 'Sécurité des comptes : jeton ou empreinte à usage unique, sans valeur pour une question métier.';
const PLATFORM = 'Donnée de la plateforme, sans rattachement à une agence.';
const REFERENCE = 'Référentiel commun à toutes les agences : cité par une relation, jamais lu seul.';
const TECHNICAL = "Trace technique interne (compteur, clé, marqueur), sans valeur pour l'agence.";
const PRIVATE_MESSAGES = 'Messagerie privée : le contenu et les participants ne regardent que les personnes du fil.';
const PRIVATE_ASSISTANT = "Fil privé de l'assistant : questions, réponses et réglages réservés à leur auteur.";
const PRIVATE_PERSON = "Donnée personnelle d'un collaborateur, réservée à lui seul.";
const GATEWAY = "Configuration d'une passerelle de paiement : identifiants et clés du compte marchand.";
const RECEIVING =
  "Coordonnées et réglages d'encaissement ou de prélèvement : fermés à l'assistant (docs/governance/SECURITY.md §12).";
const WHATSAPP = "Numéro et échanges WhatsApp d'un collaborateur : fermés à l'assistant (SECURITY.md §12).";
const MEETING =
  'Séance en direct : présence, propos ou enregistrement privé ; la feuille de présence officielle suffit.';
const PROOF = 'Lecture technique d’une preuve de paiement privée : fichier temporaire, empreinte, réponse brute.';

export const CENTRAL_EXCLUSIONS: Readonly<Record<string, string>> = {
  User: "Compte partagé entre agences : nom et adresse lus seulement à travers l'appartenance (Membership) ou la fiche client.",
  RefreshToken: SECRET,
  PasswordResetToken: SECRET,
  EmailVerificationToken: SECRET,
  SecureLink: 'Lien public à jeton : donne accès à un document sans connexion.',
  Invitation: "Invitation à jeton : l'état d'un collaborateur invité se lit sur son appartenance (Membership).",
  SignupAttempt: SECRET,
  ImpersonationSession: "Trace de l'accès support de la plateforme, jamais montrée à l'agence.",
  AuditSeal: PLATFORM,
  JobLock: PLATFORM,
  PlatformAiSettings: PLATFORM,
  PlatformInvoiceSequence: PLATFORM,
  CapacityOverride:
    "Dérogation de quota accordée par la plateforme : son motif est une note interne, jamais montrée à l'agence.",
  WhatsappCloudEvent: PLATFORM,
  Permission: REFERENCE,
  RolePermission: REFERENCE,
  Country: REFERENCE,
  Region: REFERENCE,
  Commune: REFERENCE,
  PropertyTypeTemplate: REFERENCE,
  CatalogItem: REFERENCE,
  CatalogCapacity: REFERENCE,
  TaxParameter: REFERENCE,
  TenantDataExport: "Archives complètes de l'agence : chemins de fichiers internes.",
  NotificationMarker: TECHNICAL,
  DocumentCounter: TECHNICAL,
  SyndicReceiptSequence: TECHNICAL,
  StockClientRequest: TECHNICAL,
  SignatureEvent: 'Chaîne de preuve de la signature : empreintes et charges brutes.',
  PaymentGatewayConfig: GATEWAY,
  SyndicPaymentGatewayConfig: GATEWAY,
  RentalReceivingNumber: RECEIVING,
  SyndicReceivingNumber: RECEIVING,
  ReceivingAccount: RECEIVING,
  RentalDeclaredPaymentSettings: RECEIVING,
  SyndicDeclaredPaymentSettings: RECEIVING,
  DirectDebitCreditor: RECEIVING,
  DirectDebitMandate: RECEIVING,
  DirectDebitRemittance: RECEIVING,
  DirectDebitRemittanceLine: RECEIVING,
  DirectDebitReturnImport: RECEIVING,
  RentalPaymentProofRead: PROOF,
  SyndicPaymentProofRead: PROOF,
  Conversation: PRIVATE_MESSAGES,
  ConversationParticipant: PRIVATE_MESSAGES,
  Message: PRIVATE_MESSAGES,
  UserNotification: 'Notification adressée à une personne : elle peut reprendre un message privé.',
  NotificationDelivery: 'Envoi d’une notification personnelle : adresse du destinataire et charge brute.',
  GMChatMessage: MEETING,
  GMParticipant: MEETING,
  GMRecording: MEETING,
  StockWhatsappRegistration: WHATSAPP,
  StockWhatsappRegistrationSite: WHATSAPP,
  StockWhatsappSession: WHATSAPP,
  StockWhatsappMessage: WHATSAPP,
  AssistantConversation: PRIVATE_ASSISTANT,
  AssistantTurn: PRIVATE_ASSISTANT,
  AssistantResponseFeedback: PRIVATE_ASSISTANT,
  AssistantProviderUsage: PRIVATE_ASSISTANT,
  AssistantAttachment: PRIVATE_ASSISTANT,
  AssistantArtifactVersion: PRIVATE_ASSISTANT,
  AssistantSavedAnalysis: PRIVATE_ASSISTANT,
  AssistantAnalysisShare: PRIVATE_ASSISTANT,
  AssistantScheduledReport: PRIVATE_ASSISTANT,
  AssistantReportDelivery: PRIVATE_ASSISTANT,
  AssistantTask: PRIVATE_ASSISTANT,
  AssistantNotificationRequest: PRIVATE_ASSISTANT,
  AssistantFollowUp: PRIVATE_ASSISTANT,
  AssistantRentalAlert: PRIVATE_ASSISTANT,
  SavedContactSearch: PRIVATE_PERSON,
  OnboardingSkippedObjective: PRIVATE_PERSON,
  HelpFeedback: "Question saisie par un collaborateur dans l'aide : contenu personnel.",
  GeneratedDocument:
    "Le droit de lecture dépend du type de document et se calcule dans l'application, pas dans la base : l'historique du générateur reste la seule voie."
};
