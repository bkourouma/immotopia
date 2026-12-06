import { Request, Response, NextFunction, RequestHandler } from 'express';
import multer from 'multer';
import { logger } from '../utils/logger';
import { maskSensitivePath } from '../utils/sensitive-path';
import { t } from '../i18n';
// Effet de bord : bascule le message par défaut de Zod en français (voir
// `lib/zod-error-map.ts`). Importé ici — le point d'entrée le plus
// systématiquement chargé avant qu'une erreur de validation ne soit formatée
// — pour qu'aucun appelant n'ait à s'en souvenir.
import '../lib/zod-error-map';
import { visibleIssues } from '../lib/zod-compat';

// @i18n-keys
const MESSAGE_VALEUR_HORS_LIMITES = 'Une valeur dépasse la limite autorisée.';

/**
 * Single error response shape for the whole API.
 *
 * Controllers historically returned three different shapes ({ error },
 * { message }, { error, message }), so the frontend could not rely on one key.
 * Everything that goes through `errorHandler` now emits this.
 */
export interface ErrorResponse {
  success: false;
  message: string;
  /**
   * Alias retro-compatible de `message`.
   *
   * Avant l'unification (lot 2, controleurs syndic/biens/baux), chaque
   * controleur renvoyait lui-meme `{ success: false, error: message }` a la
   * main. De nombreux lecteurs — tests de caracterisation, et le front via
   * `err.response?.data?.error` — lisent encore cette cle. Plutot que de les
   * faire tous evoluer vers `message` d'un coup, `errorHandler` porte les
   * deux : un ancien lecteur continue de fonctionner, un nouveau peut migrer
   * vers `message` a son rythme.
   */
  error?: string;
  code?: string;
  errors?: Array<{ field: string; message: string }>;
  /**
   * Charge additionnelle, propre à un site d'erreur précis — par exemple
   * `{ codePaiement, checkoutUrl }` sur le 409 « paiement en ligne déjà en
   * cours » (lot 7). Volontairement rare : la plupart des erreurs n'en ont
   * pas besoin, `errors` suffit pour la validation de formulaire.
   */
  data?: unknown;
}

/** Machine-readable codes clients can branch on. */
export const ErrorCode = {
  BAD_REQUEST: 'BAD_REQUEST',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  INTERNAL: 'INTERNAL',
  // Trop de requêtes en peu de temps (429), ex. plafond de la discussion de l'AG (spec 046).
  TOO_MANY_REQUESTS: 'TOO_MANY_REQUESTS',
  // Envoi d'un e-mail impossible côté transport (502) : réessayer peut suffire.
  EMAIL_SEND_FAILED: 'EMAIL_SEND_FAILED',
  // Abonnements par packs (docs/architecture/PLAN-ABONNEMENTS.md).
  MODULE_NOT_INCLUDED: 'MODULE_NOT_INCLUDED',
  MODULE_READ_ONLY: 'MODULE_READ_ONLY',
  // Option payante absente de l'abonnement (ex. AG en direct, SYNDIC_LIVE) : 403.
  OPTION_NOT_INCLUDED: 'OPTION_NOT_INCLUDED',
  SUBSCRIPTION_READ_ONLY: 'SUBSCRIPTION_READ_ONLY',
  QUOTA_EXCEEDED: 'QUOTA_EXCEEDED',
  OWN_ASSETS_ONLY: 'OWN_ASSETS_ONLY',
  // Invitations (correctif securite) : un compte existe deja pour l'email
  // invite, l'acceptation exige une session de CE compte.
  INVITATION_REQUIRES_LOGIN: 'INVITATION_REQUIRES_LOGIN',
  // Invitations : la session ouverte n'est pas celle de l'adresse invitee.
  INVITATION_FOR_ANOTHER_ACCOUNT: 'INVITATION_FOR_ANOTHER_ACCOUNT',
  // Controle du stock de chantier (spec 040, contrat `StockErrorCode`). Leves en
  // `AppError` avec, si utile, `data` (ex. `data.items`), jamais par
  // `lib/errors.conflict(message, details)` dont les details ne sortent pas.
  STOCK_INSUFFICIENT: 'STOCK_INSUFFICIENT',
  STOCK_DATE_IN_FUTURE: 'STOCK_DATE_IN_FUTURE',
  STOCK_DATE_TOO_OLD: 'STOCK_DATE_TOO_OLD',
  STOCK_REQUESTER_REQUIRED: 'STOCK_REQUESTER_REQUIRED',
  STOCK_TAKER_REQUIRED: 'STOCK_TAKER_REQUIRED',
  STOCK_TAKER_INACTIVE: 'STOCK_TAKER_INACTIVE',
  STOCK_TAKER_DUPLICATE: 'STOCK_TAKER_DUPLICATE',
  STOCK_REASON_REQUIRED: 'STOCK_REASON_REQUIRED',
  STOCK_REASON_NOT_ALLOWED: 'STOCK_REASON_NOT_ALLOWED',
  STOCK_VALUE_FIELD_FORBIDDEN: 'STOCK_VALUE_FIELD_FORBIDDEN',
  STOCK_SITE_CLOSED: 'STOCK_SITE_CLOSED',
  STOCK_LOCATION_INACTIVE: 'STOCK_LOCATION_INACTIVE',
  STOCK_ITEM_INACTIVE: 'STOCK_ITEM_INACTIVE',
  STOCK_INVOICE_NOT_VALIDATED: 'STOCK_INVOICE_NOT_VALIDATED',
  STOCK_RETURN_EXCEEDS_RECEIVED: 'STOCK_RETURN_EXCEEDS_RECEIVED',
  STOCK_RETURN_UNVALUED: 'STOCK_RETURN_UNVALUED',
  STOCK_COUNT_ALREADY_OPEN: 'STOCK_COUNT_ALREADY_OPEN',
  STOCK_OPENING_COUNT_EXISTS: 'STOCK_OPENING_COUNT_EXISTS',
  STOCK_OPENING_COUNT_NOT_ALLOWED: 'STOCK_OPENING_COUNT_NOT_ALLOWED',
  STOCK_COUNT_WRONG_STATUS: 'STOCK_COUNT_WRONG_STATUS',
  STOCK_COUNT_EMPTY: 'STOCK_COUNT_EMPTY',
  STOCK_COUNT_INCOMPLETE: 'STOCK_COUNT_INCOMPLETE',
  STOCK_COUNT_UNCOUNTED_LINES: 'STOCK_COUNT_UNCOUNTED_LINES',
  STOCK_COUNT_UNJUSTIFIED_VARIANCE: 'STOCK_COUNT_UNJUSTIFIED_VARIANCE',
  STOCK_COUNT_NEGATIVE_AFTER_MOVEMENTS: 'STOCK_COUNT_NEGATIVE_AFTER_MOVEMENTS',
  STOCK_COUNT_SELF_VALIDATION_FORBIDDEN: 'STOCK_COUNT_SELF_VALIDATION_FORBIDDEN',
  STOCK_COUNT_SELF_VALIDATION_REASON_REQUIRED: 'STOCK_COUNT_SELF_VALIDATION_REASON_REQUIRED',
  STOCK_COUNT_IN_PROGRESS: 'STOCK_COUNT_IN_PROGRESS',
  STOCK_IDEMPOTENCY_MISMATCH: 'STOCK_IDEMPOTENCY_MISMATCH',
  STOCK_ATTACHMENT_TYPE: 'STOCK_ATTACHMENT_TYPE',
  STOCK_ATTACHMENT_TOO_LARGE: 'STOCK_ATTACHMENT_TOO_LARGE',
  STOCK_ATTACHMENT_REMOVAL_FORBIDDEN: 'STOCK_ATTACHMENT_REMOVAL_FORBIDDEN',
  STOCK_ATTACHMENT_TARGET_NOT_ALLOWED: 'STOCK_ATTACHMENT_TARGET_NOT_ALLOWED',
  STOCK_ALERT_ALREADY_ACKNOWLEDGED: 'STOCK_ALERT_ALREADY_ACKNOWLEDGED',
  STOCK_EXPORT_TOO_LARGE: 'STOCK_EXPORT_TOO_LARGE',
  // Inventaire de chantier par WhatsApp (spec 041, contrat `StockWhatsappErrorCode`).
  // Leves en `AppError` avec, si utile, `data` (ex. `data.siteIds`).
  STOCK_WHATSAPP_PHONE_INVALID: 'STOCK_WHATSAPP_PHONE_INVALID',
  STOCK_WHATSAPP_PHONE_UNAVAILABLE: 'STOCK_WHATSAPP_PHONE_UNAVAILABLE',
  STOCK_WHATSAPP_MEMBER_NOT_ELIGIBLE: 'STOCK_WHATSAPP_MEMBER_NOT_ELIGIBLE',
  STOCK_WHATSAPP_MEMBER_ALREADY_REGISTERED: 'STOCK_WHATSAPP_MEMBER_ALREADY_REGISTERED',
  STOCK_WHATSAPP_SITES_REQUIRED: 'STOCK_WHATSAPP_SITES_REQUIRED',
  STOCK_WHATSAPP_SITE_NOT_ELIGIBLE: 'STOCK_WHATSAPP_SITE_NOT_ELIGIBLE',
  STOCK_WHATSAPP_REGISTRATION_WRONG_STATUS: 'STOCK_WHATSAPP_REGISTRATION_WRONG_STATUS',
  STOCK_WHATSAPP_PHOTO_ALREADY_REMOVED: 'STOCK_WHATSAPP_PHOTO_ALREADY_REMOVED',
  STOCK_WHATSAPP_PHOTO_REMOVED: 'STOCK_WHATSAPP_PHOTO_REMOVED',
  STOCK_WHATSAPP_SIMULATOR_UNAVAILABLE: 'STOCK_WHATSAPP_SIMULATOR_UNAVAILABLE',
  STOCK_WHATSAPP_SIMULATOR_FILE_TYPE: 'STOCK_WHATSAPP_SIMULATOR_FILE_TYPE',
  STOCK_WHATSAPP_FILE_TOO_LARGE: 'STOCK_WHATSAPP_FILE_TOO_LARGE',
  STOCK_WHATSAPP_CONVERSATION_FORBIDDEN: 'STOCK_WHATSAPP_CONVERSATION_FORBIDDEN',
  // Visio integree a l'AG en direct (spec 045) : LiveKit injoignable ou en erreur.
  VISIO_UNAVAILABLE: 'VISIO_UNAVAILABLE',
  // Paiement mobile des copropriétaires (spec 042, contracts §0.2).
  ONLINE_PAYMENT_UNAVAILABLE: 'ONLINE_PAYMENT_UNAVAILABLE',
  ONLINE_PAYMENT_NOTHING_DUE: 'ONLINE_PAYMENT_NOTHING_DUE',
  CHARGE_CALL_ALREADY_SETTLED: 'CHARGE_CALL_ALREADY_SETTLED',
  ONLINE_PAYMENT_CURRENCY_UNSUPPORTED: 'ONLINE_PAYMENT_CURRENCY_UNSUPPORTED',
  ONLINE_PAYMENT_IN_PROGRESS: 'ONLINE_PAYMENT_IN_PROGRESS',
  ONLINE_PAYMENT_UNDER_REVIEW: 'ONLINE_PAYMENT_UNDER_REVIEW',
  ONLINE_PAYMENT_PROVIDER_UNREACHABLE: 'ONLINE_PAYMENT_PROVIDER_UNREACHABLE',
  SYNDIC_FEATURE_DENIED: 'SYNDIC_FEATURE_DENIED',
  GATEWAY_ENCRYPTION_UNAVAILABLE: 'GATEWAY_ENCRYPTION_UNAVAILABLE',
  GATEWAY_SIMULATOR_UNAVAILABLE: 'GATEWAY_SIMULATOR_UNAVAILABLE',
  GATEWAY_CREDENTIALS_REQUIRED: 'GATEWAY_CREDENTIALS_REQUIRED',
  GATEWAY_CHECKOUTS_PENDING: 'GATEWAY_CHECKOUTS_PENDING',
  CHECKOUT_NOT_VERIFIABLE: 'CHECKOUT_NOT_VERIFIABLE',
  CHECKOUT_NOT_IN_REVIEW: 'CHECKOUT_NOT_IN_REVIEW',
  REVIEW_NOT_REJECTABLE: 'REVIEW_NOT_REJECTABLE',
  REVIEW_NOT_ACCEPTABLE: 'REVIEW_NOT_ACCEPTABLE',
  PAYOUT_EXCEEDS_COLLECTED: 'PAYOUT_EXCEEDS_COLLECTED',
  PAYOUT_DUPLICATE: 'PAYOUT_DUPLICATE',
  // Paiement mobile money déclaré (spec 047, contracts §0.2). Levés en `AppError`
  // avec le statut du tableau : 400, 409, 413 (preuve trop lourde) ou 429 (quota).
  DECLARED_PAYMENT_UNAVAILABLE: 'DECLARED_PAYMENT_UNAVAILABLE',
  RECEIVING_NUMBER_INACTIVE: 'RECEIVING_NUMBER_INACTIVE',
  RECEIVING_NUMBER_DUPLICATE: 'RECEIVING_NUMBER_DUPLICATE',
  INVALID_PHONE: 'INVALID_PHONE',
  INVALID_TRANSACTION_REFERENCE: 'INVALID_TRANSACTION_REFERENCE',
  DECLARATION_AMOUNT_MISMATCH: 'DECLARATION_AMOUNT_MISMATCH',
  DECLARATION_AMOUNT_TOO_HIGH: 'DECLARATION_AMOUNT_TOO_HIGH',
  DECLARATION_DATE_OUT_OF_RANGE: 'DECLARATION_DATE_OUT_OF_RANGE',
  DECLARATION_PROOF_REQUIRED: 'DECLARATION_PROOF_REQUIRED',
  DECLARATION_PROOF_INVALID: 'DECLARATION_PROOF_INVALID',
  DECLARATION_PROOF_TOO_LARGE: 'DECLARATION_PROOF_TOO_LARGE',
  DECLARATION_REFERENCE_USED: 'DECLARATION_REFERENCE_USED',
  DECLARATION_PENDING_LIMIT: 'DECLARATION_PENDING_LIMIT',
  DECLARATION_NOT_PENDING: 'DECLARATION_NOT_PENDING',
  CHARGE_CALL_DECLARATION_PENDING: 'CHARGE_CALL_DECLARATION_PENDING',
  CHARGE_CALL_ONLINE_PAYMENT_PENDING: 'CHARGE_CALL_ONLINE_PAYMENT_PENDING',
  RECEIVING_NUMBER_IN_USE: 'RECEIVING_NUMBER_IN_USE',
  PROOF_READ_UNAVAILABLE: 'PROOF_READ_UNAVAILABLE',
  PROOF_READ_QUOTA_EXCEEDED: 'PROOF_READ_QUOTA_EXCEEDED',
  PROOF_READ_INVALID: 'PROOF_READ_INVALID',
  // Paiement locatif, parité Syndic. Statuts visés au point de levée : 404 (NOT_FOUND),
  // 409 (DUPLICATE*, ALREADY_REVIEWED, NOT_IN_REVIEW, LEASE_TENANT_CHANGED), 422 (INACTIVE,
  // *_REQUIRED, AMOUNT_TOO_HIGH, PAYOUT_INVALID, UNAVAILABLE, DISABLED, NOT_ELIGIBLE),
  // 429 (QUOTA_EXCEEDED, REMINDER_TOO_SOON).
  RENTAL_DECLARED_PAYMENT_DISABLED: 'RENTAL_DECLARED_PAYMENT_DISABLED',
  RENTAL_RECEIVING_NUMBER_NOT_FOUND: 'RENTAL_RECEIVING_NUMBER_NOT_FOUND',
  RENTAL_RECEIVING_NUMBER_INACTIVE: 'RENTAL_RECEIVING_NUMBER_INACTIVE',
  RENTAL_RECEIVING_NUMBER_DUPLICATE: 'RENTAL_RECEIVING_NUMBER_DUPLICATE',
  RENTAL_DECLARATION_DUPLICATE_REFERENCE: 'RENTAL_DECLARATION_DUPLICATE_REFERENCE',
  RENTAL_DECLARATION_AMOUNT_TOO_HIGH: 'RENTAL_DECLARATION_AMOUNT_TOO_HIGH',
  RENTAL_DECLARATION_ALREADY_REVIEWED: 'RENTAL_DECLARATION_ALREADY_REVIEWED',
  RENTAL_DECLARATION_CORRECTION_NOTE_REQUIRED: 'RENTAL_DECLARATION_CORRECTION_NOTE_REQUIRED',
  RENTAL_DECLARATION_REJECT_REASON_REQUIRED: 'RENTAL_DECLARATION_REJECT_REASON_REQUIRED',
  RENTAL_DECLARATION_REFERENCE_REQUIRED: 'RENTAL_DECLARATION_REFERENCE_REQUIRED',
  RENTAL_PROOF_READ_DISABLED: 'RENTAL_PROOF_READ_DISABLED',
  RENTAL_PROOF_READ_QUOTA_EXCEEDED: 'RENTAL_PROOF_READ_QUOTA_EXCEEDED',
  RENTAL_ONLINE_PAYMENT_NOT_IN_REVIEW: 'RENTAL_ONLINE_PAYMENT_NOT_IN_REVIEW',
  RENTAL_ONLINE_PAYMENT_NOTE_REQUIRED: 'RENTAL_ONLINE_PAYMENT_NOTE_REQUIRED',
  RENTAL_ONLINE_PAYMENT_UNAVAILABLE: 'RENTAL_ONLINE_PAYMENT_UNAVAILABLE',
  RENTAL_ONLINE_PAYMENT_LEASE_TENANT_CHANGED: 'RENTAL_ONLINE_PAYMENT_LEASE_TENANT_CHANGED',
  RENTAL_COLLECTION_PAYOUT_INVALID: 'RENTAL_COLLECTION_PAYOUT_INVALID',
  RENTAL_REMINDER_TOO_SOON: 'RENTAL_REMINDER_TOO_SOON',
  RENTAL_REMINDER_NOT_ELIGIBLE: 'RENTAL_REMINDER_NOT_ELIGIBLE',
  RENTAL_RECEIVING_NUMBER_IN_USE: 'RENTAL_RECEIVING_NUMBER_IN_USE',
  RENTAL_DECLARATION_REFERENCE_INVALID: 'RENTAL_DECLARATION_REFERENCE_INVALID',
  RENTAL_DECLARATION_AMOUNT_INVALID: 'RENTAL_DECLARATION_AMOUNT_INVALID',
  RENTAL_DECLARATION_DATE_OUT_OF_RANGE: 'RENTAL_DECLARATION_DATE_OUT_OF_RANGE',
  RENTAL_DECLARATION_PROOF_REQUIRED: 'RENTAL_DECLARATION_PROOF_REQUIRED',
  RENTAL_DECLARATION_PROOF_INVALID: 'RENTAL_DECLARATION_PROOF_INVALID',
  RENTAL_DECLARATION_PROOF_TOO_LARGE: 'RENTAL_DECLARATION_PROOF_TOO_LARGE',
  RENTAL_DECLARATION_REJECT_NOTE_REQUIRED: 'RENTAL_DECLARATION_REJECT_NOTE_REQUIRED',
  RENTAL_DECLARATION_ACCEPTED_AMOUNT_INVALID: 'RENTAL_DECLARATION_ACCEPTED_AMOUNT_INVALID',
  RENTAL_DECLARATION_INSTALLMENT_INVALID: 'RENTAL_DECLARATION_INSTALLMENT_INVALID',
  RENTAL_PROOF_READ_INVALID: 'RENTAL_PROOF_READ_INVALID',
  RENTAL_FEATURE_DENIED: 'RENTAL_FEATURE_DENIED',
  // Comptes de réception de l'agence (spec 048, lot Q).
  RECEIVING_ACCOUNT_LIMIT: 'RECEIVING_ACCOUNT_LIMIT',
  RECEIVING_ACCOUNT_INCOMPLETE: 'RECEIVING_ACCOUNT_INCOMPLETE',
  RECEIVING_ACCOUNT_QR_INVALID: 'RECEIVING_ACCOUNT_QR_INVALID',
  RECEIVING_ACCOUNT_QR_TOO_LARGE: 'RECEIVING_ACCOUNT_QR_TOO_LARGE',
  // Formulaires paramétrables : champ obligatoire selon le réglage de l'agence (400), réglage verrouillé (403).
  FORM_FIELD_REQUIRED: 'FORM_FIELD_REQUIRED',
  FORM_FIELD_LOCKED: 'FORM_FIELD_LOCKED'
} as const;

type ErrorCodeValue = (typeof ErrorCode)[keyof typeof ErrorCode];

/** Codes d'erreur de l'inventaire par WhatsApp (spec 041) : sous-ensemble de `ErrorCode`. */
export type StockWhatsappErrorCode = Extract<ErrorCodeValue, `STOCK_WHATSAPP_${string}`>;

/**
 * Codes d'erreur du controle du stock (spec 040) : sous-ensemble de `ErrorCode`.
 * Les codes du lot 041 (`STOCK_WHATSAPP_*`) en sont exclus : ils ont leur type.
 */
export type StockErrorCode = Exclude<Extract<ErrorCodeValue, `STOCK_${string}`>, StockWhatsappErrorCode>;

/**
 * Base application error.
 *
 * Services should throw these instead of bare `new Error(...)`, so controllers
 * stop guessing the HTTP status by matching words in the message
 * (`error.message.includes('not found')`).
 */
export class AppError extends Error {
  statusCode: number;
  code?: string;
  errors?: Array<{ field: string; message: string }>;
  data?: unknown;

  constructor(
    message: string,
    statusCode: number = 500,
    code?: string,
    errors?: Array<{ field: string; message: string }>,
    data?: unknown
  ) {
    super(message);
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.code = code;
    this.errors = errors;
    this.data = data;
    Error.captureStackTrace(this, this.constructor);
  }
}

export class BadRequestError extends AppError {
  constructor(message = 'Requête invalide.', errors?: Array<{ field: string; message: string }>) {
    super(message, 400, ErrorCode.BAD_REQUEST, errors);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Authentification requise.') {
    super(message, 401, ErrorCode.UNAUTHORIZED);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "Vous n'avez pas accès à cette ressource.") {
    super(message, 403, ErrorCode.FORBIDDEN);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Ressource introuvable.') {
    super(message, 404, ErrorCode.NOT_FOUND);
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Cette ressource existe déjà.', errors?: Array<{ field: string; message: string }>) {
    super(message, 409, ErrorCode.CONFLICT, errors);
  }
}

/** Trop de requetes en peu de temps (429). */
export class TooManyRequestsError extends AppError {
  constructor(message = 'Trop de requêtes, réessayez dans un instant.') {
    super(message, 429, ErrorCode.TOO_MANY_REQUESTS);
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Les données fournies sont invalides.', errors?: Array<{ field: string; message: string }>) {
    super(message, 422, ErrorCode.VALIDATION_ERROR, errors);
  }
}

/**
 * Un compte existe deja pour l'e-mail invite : l'acceptation exige une
 * session authentifiee de CE compte, jamais le seul jeton d'invitation
 * (403). Le front distingue ce cas via `code` pour proposer un lien de
 * connexion plutot qu'un simple message d'erreur.
 */
export class InvitationRequiresLoginError extends AppError {
  constructor(
    message = 'Un compte existe déjà avec cette adresse e-mail. Connectez-vous avec ce compte pour accepter cette invitation.'
  ) {
    super(message, 403, ErrorCode.INVITATION_REQUIRES_LOGIN);
  }
}

/**
 * La requete porte une session, mais ce n'est pas celle de l'adresse invitee
 * (compte inexistant pour cette adresse, ou compte different de la session)
 * (409). Le front propose alors de se deconnecter pour continuer. `data.maskedEmail`
 * porte l'adresse MASQUEE (premiere lettre + domaine), jamais l'adresse complete.
 */
export class InvitationForAnotherAccountError extends AppError {
  constructor(message: string, maskedEmail: string) {
    super(message, 409, ErrorCode.INVITATION_FOR_ANOTHER_ACCOUNT, undefined, { maskedEmail });
  }
}

/**
 * Le module demande n'est pas compris dans l'abonnement de l'agence (403).
 * `data.moduleKey` porte le module, pour que le front propose le bon pack.
 */
export class ModuleNotIncludedError extends AppError {
  constructor(moduleKey: string, message = "Ce module n'est pas compris dans l'abonnement de votre agence.") {
    super(message, 403, ErrorCode.MODULE_NOT_INCLUDED, undefined, { moduleKey });
  }
}

/**
 * Option payante non comprise dans l'abonnement de l'agence (403). `data.option` porte la
 * fonctionnalite (SYNDIC_LIVE) et `data.extensionCode` l'extension du catalogue qui l'ouvre,
 * pour que le front propose la souscription.
 */
export class OptionNotIncludedError extends AppError {
  constructor(
    option: string,
    extensionCode: string | null,
    message = "L'option « AG en direct » n'est pas comprise dans votre abonnement. Souscrivez-la pour utiliser l'AG en direct et la visio."
  ) {
    super(message, 403, ErrorCode.OPTION_NOT_INCLUDED, undefined, { option, extensionCode });
  }
}

/** Module retire de l'abonnement : ses donnees restent consultables et exportables, pas modifiables (D11, 403). */
export class ModuleReadOnlyError extends AppError {
  constructor(
    moduleKey: string,
    message = "Ce module a été retiré de l'abonnement : ses données restent consultables, mais ne peuvent plus être modifiées."
  ) {
    super(message, 403, ErrorCode.MODULE_READ_ONLY, undefined, { moduleKey });
  }
}

/** Abonnement echu (fin d'essai ou impaye au-dela de la grace, D8) : lecture seule (403). */
export class SubscriptionReadOnlyError extends AppError {
  constructor(
    reason: string | null,
    message = "L'abonnement de votre agence est en lecture seule : régularisez-le pour enregistrer des modifications."
  ) {
    super(message, 403, ErrorCode.SUBSCRIPTION_READ_ONLY, undefined, { reason });
  }
}

/** Operation de gestion pour un tiers refusee par la barriere « detenu en propre » (pack Patrimoine seul). */
export type ThirdPartyAction =
  'MANDATE' | 'THIRD_PARTY_OWNER' | 'OWNER_STATEMENT' | 'OWNER_ACCOUNT' | 'OWNER_FEE_TERMS' | 'AGENT_COMMISSION';

// Cles dynamiques : ces messages sont traduits ailleurs par `t(variable)` (docs/architecture/i18n.md).
// @i18n-keys
const OWN_ASSETS_ONLY_MESSAGES: Record<ThirdPartyAction, string> = {
  MANDATE: 'Le pack Patrimoine couvre les biens détenus en propre : la création d’un mandat exige le pack Agence.',
  THIRD_PARTY_OWNER:
    'Le pack Patrimoine couvre les biens détenus en propre : rattacher un propriétaire tiers exige le pack Agence.',
  OWNER_STATEMENT:
    'Le pack Patrimoine couvre les biens détenus en propre : les relevés de gérance pour un propriétaire tiers exigent le pack Agence.',
  OWNER_ACCOUNT:
    'Le pack Patrimoine couvre les biens détenus en propre : les comptes et reversements de propriétaires tiers exigent le pack Agence.',
  OWNER_FEE_TERMS:
    'Le pack Patrimoine couvre les biens détenus en propre : les honoraires de gestion par propriétaire exigent le pack Agence.',
  AGENT_COMMISSION:
    'Le pack Patrimoine couvre les biens détenus en propre : les commissions de négociateurs sur mandat exigent le pack Agence.'
};

/**
 * Barriere « detenu en propre » (pack Patrimoine, 28/09, 403) : une agence
 * dont le seul module est MODULE_PATRIMOINE ne cree pas de mandat et ne
 * rattache pas de proprietaire tiers a un bien, a un bail ou a une indivision.
 */
export class OwnAssetsOnlyError extends AppError {
  constructor(action: ThirdPartyAction, message = OWN_ASSETS_ONLY_MESSAGES[action]) {
    super(message, 403, ErrorCode.OWN_ASSETS_ONLY, undefined, { action });
  }
}

/** Capacite depassee sous la politique BLOCK (D4, 409). */
export class QuotaExceededError extends AppError {
  constructor(
    detail: { capacityKey: string; limit: number; used: number; requested: number; extensible?: boolean },
    message = 'La capacité de votre abonnement est atteinte : ajoutez une extension pour continuer.'
  ) {
    super(message, 409, ErrorCode.QUOTA_EXCEEDED, undefined, detail);
  }
}

/**
 * Wrap an async route handler so rejections reach `errorHandler`.
 *
 * Express 4 does not await handlers: without this (or a try/catch in every
 * handler) a rejected promise leaves the request hanging forever.
 *
 *   router.get('/x', asyncHandler(async (req, res) => { ... }))
 */
export function asyncHandler(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>
): RequestHandler {
  return (req, res, next) => {
    return Promise.resolve(handler(req, res, next)).catch(next);
  };
}

/** Map a thrown value to the response we should send. */
function toErrorResponse(err: unknown): { status: number; body: ErrorResponse } {
  if (err instanceof AppError) {
    return {
      status: err.statusCode,
      body: {
        success: false,
        message: err.message,
        ...(err.code ? { code: err.code } : {}),
        ...(err.errors ? { errors: err.errors } : {}),
        ...(err.data !== undefined ? { data: err.data } : {})
      }
    };
  }

  // Multer (LIMIT_FILE_SIZE, champ inattendu…) : ce sont des erreurs de
  // validation de la requête, jamais des pannes serveur. `LIMIT_FILE_SIZE`
  // recoit son propre code 413 ; les autres (LIMIT_UNEXPECTED_FILE,
  // LIMIT_FILE_COUNT…) restent en 400. La limite configurée n'est pas portée
  // par l'erreur multer elle-même : le message reste générique plutôt que
  // d'inventer un chiffre.
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return {
        status: 413,
        body: {
          success: false,
          message: 'Le fichier envoyé dépasse la taille maximale autorisée.',
          code: ErrorCode.BAD_REQUEST
        }
      };
    }
    return {
      status: 400,
      body: {
        success: false,
        message: "Le fichier envoyé n'a pas pu être traité. Vérifiez son format et réessayez.",
        code: ErrorCode.BAD_REQUEST
      }
    };
  }

  const anyErr = err as any;

  // Zod
  if (anyErr?.name === 'ZodError') {
    return {
      status: 400,
      body: {
        success: false,
        message: 'Les données fournies sont invalides.',
        code: ErrorCode.VALIDATION_ERROR,
        errors: visibleIssues(anyErr.issues ?? []).map((e: any) => ({
          field: Array.isArray(e.path) ? e.path.join('.') : String(e.path ?? ''),
          message: e.message
        }))
      }
    };
  }

  // Errors carrying a status, from the syndic/patrimoine helpers in lib/errors.
  const carriedStatus = Number(anyErr?.statusCode ?? anyErr?.status);
  if (Number.isInteger(carriedStatus) && carriedStatus >= 400 && carriedStatus < 600) {
    return {
      status: carriedStatus,
      body: {
        success: false,
        // Un statut 5xx porte par une erreur non typee ne livre pas son message.
        message:
          carriedStatus >= 500
            ? 'Une erreur est survenue. Veuillez réessayer plus tard.'
            : anyErr?.message || 'Une erreur est survenue.',
        ...(anyErr?.code ? { code: String(anyErr.code) } : {})
      }
    };
  }

  // Prisma known request errors
  if (anyErr?.name === 'PrismaClientKnownRequestError') {
    switch (anyErr.code) {
      case 'P2002':
        return {
          status: 409,
          body: { success: false, message: 'Cette ressource existe déjà.', code: ErrorCode.CONFLICT }
        };
      case 'P2025':
        return {
          status: 404,
          body: { success: false, message: 'Ressource introuvable.', code: ErrorCode.NOT_FOUND }
        };
      case 'P2003':
        return {
          status: 409,
          body: {
            success: false,
            message: 'Opération impossible : cette ressource est référencée ailleurs.',
            code: ErrorCode.CONFLICT
          }
        };
      case 'P2023':
        // Valeur d'identifiant illisible pour la colonne (UUID mal formé dans
        // l'URL : `/syndics/mandants`) : aucune ligne ne peut correspondre.
        // Même réponse qu'un objet inexistant.
        return {
          status: 404,
          body: { success: false, message: 'Ressource introuvable.', code: ErrorCode.NOT_FOUND }
        };
      case 'P2020':
        // Valeur hors limites pour la colonne (Decimal(12, 2) dépassé) : entrée
        // inexploitable, pas une panne. Le détail (colonne, valeur) reste dans
        // les journaux.
        return {
          status: 400,
          body: {
            success: false,
            message: MESSAGE_VALEUR_HORS_LIMITES,
            code: ErrorCode.VALIDATION_ERROR
          }
        };
      default:
        break;
    }
  }

  // Requête Prisma rejetée avant l'envoi (type de filtre ou d'enum invalide,
  // argument manquant) : l'appelant a fourni une entrée inexploitable. Le
  // message d'origine porte le chemin du source, le code et les noms de
  // colonnes : il reste dans les journaux, jamais dans la réponse.
  if (anyErr?.name === 'PrismaClientValidationError') {
    return {
      status: 400,
      body: {
        success: false,
        message: 'Les données fournies sont invalides.',
        code: ErrorCode.VALIDATION_ERROR
      }
    };
  }

  // Une erreur Prisma non reconnue ci-dessus ne sort jamais telle quelle, meme
  // en developpement : son message porte le chemin absolu du fichier source du
  // serveur, le numero de ligne, un extrait de code et le nom technique des
  // colonnes. En recette, cette trace s'est affichee dans le navigateur d'un
  // utilisateur d'agence. Le detail reste entier dans les journaux, juste
  // en dessous.
  const nomErreur = String(anyErr?.name ?? '');
  if (nomErreur.startsWith('PrismaClient')) {
    return {
      status: 500,
      body: {
        success: false,
        message: "L'opération n'a pas pu être enregistrée. Réessayez, et signalez-le si cela se reproduit.",
        code: ErrorCode.INTERNAL
      }
    };
  }

  return {
    status: 500,
    body: {
      success: false,
      // Une erreur non typee ne sort JAMAIS avec son message (chemin disque,
      // nom de table, requete, pile) : ni en production ni en developpement.
      // Le detail complet reste dans les journaux (voir `errorHandler`).
      message: 'Une erreur est survenue. Veuillez réessayer plus tard.',
      code: ErrorCode.INTERNAL
    }
  };
}

/**
 * Global error handling middleware. Must be registered after all routes.
 */
export function errorHandler(err: Error | AppError, req: Request, res: Response, next: NextFunction): void {
  // Delegate to Express if the response has already started streaming.
  if (res.headersSent) {
    next(err);
    return;
  }

  const { status, body } = toErrorResponse(err);

  // Les messages sont traduits ICI, et nulle part ailleurs.
  //
  // Les services levent leurs erreurs en francais, sans rien savoir de la
  // langue de l'appelant : la traduire au fond du code aurait voulu dire
  // transporter une langue a travers 87 sites de levee. La mise en forme finale
  // est le dernier endroit ou le message existe encore comme texte, et le seul
  // ou la langue de la requete est connue a coup sur.
  body.message = t(body.message);
  if (body.errors) {
    body.errors = body.errors.map(entry => ({ ...entry, message: t(entry.message) }));
  }
  // Voir le commentaire sur `ErrorResponse.error` : alias retro-compatible,
  // toujours pose ici, une fois le message traduit.
  body.error = body.message;

  // 4xx are expected client mistakes; only 5xx deserve error level.
  const log = status >= 500 ? logger.error.bind(logger) : logger.warn.bind(logger);
  log('Request failed', {
    message: (err as Error)?.message,
    statusCode: status,
    code: body.code,
    method: req.method,
    // Avoid the query string: it carries one-time tokens (verify-email,
    // newsletter confirm/unsubscribe).
    path: maskSensitivePath(req.path),
    ip: req.ip,
    ...(status >= 500 ? { stack: (err as Error)?.stack } : {})
  });

  res.status(status).json(body);
}
