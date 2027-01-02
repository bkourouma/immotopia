import { escapeLike } from '../utils/like-escape';
import { randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import * as path from 'path';
import { Prisma, type SignatureDocumentKind } from '@prisma/client';
import { env } from '../config/env';
import { currentLanguage, t } from '../i18n';
import {
  AppError,
  BadRequestError,
  ConflictError,
  NotFoundError,
  QuotaExceededError
} from '../middleware/error-middleware';
import { prisma } from '../utils/database';
import { logger } from '../utils/logger';
import { assertBelongsToTenant } from '../utils/tenant-ownership';
import { runWithTenantContext } from '../utils/tenant-context';
import { logAuditEvent, recordAuditEvent, AuditActionKey } from './audit-service';
import { countSignaturesThisMonth } from './subscription-v2-service';
import { cancelOpenRequestsForTarget, cancelRequestInternal } from '../lib/signature/cancel';
import type { CreateSignatureInput, ListSignaturesFilters, SignatureSummaryFilters } from '../lib/signature/schemas';
import { toRequestDto } from '../lib/signature/dto';
import {
  appendSignatureEvent,
  appendSignatureEventStandalone,
  listChainedEvents,
  verifyEventChain
} from '../lib/signature/events';
import { sha256Hex } from '../lib/signature/evidence';
import { readSignatureFile, removeSignatureFolder, signatureFileKey, writeSignatureFile } from '../lib/signature/files';
import {
  agencyNameOf,
  commitSignerToken,
  inviteSigner,
  languageOf,
  notifyIssuer,
  prepareSignerToken
} from '../lib/signature/notify';
import { assertSignatureProviderEnabled, getSignatureProvider } from '../lib/signature/provider';
import { getSignatureSource } from '../lib/signature/sources';
import { sourceGateOf } from '../lib/signature/view-grant';
import { auditSignatureFileServed } from '../lib/signature/file-audit';
import { privateUploadPath, privateUploadReadRoots } from '../lib/files/private-files';
import type { DefaultSigner, LoadedSource } from '../lib/signature/sources';
import { hasPermission } from './permission-service';
import { releaseSignature, reserveSignature, resolveSignatureQuotaPolicy } from '../lib/signature/quota';
import { sealRequest } from '../lib/signature/sealing';
import { isInternalSignatureProvider } from '../lib/signature/types';
import { generateToken, hashToken } from '../lib/signature/token';
import { ACTIVE_REQUEST_STATUSES, OPEN_REQUEST_STATUSES } from '../lib/signature/types';
import { normalizePhoneE164 } from '../lib/phone/e164';
import { isSmsAvailable } from '../lib/sms';
import { assertSmsBudget, contactOwnsPhone, isAllowedSmsDialCode } from '../lib/signature/sms-guard';
import { sendPrivateFile } from '../lib/files/private-files';
import type { Response } from 'express';

/**
 * Signature électronique, côté agence (spec 044, lot S1) : création d'une
 * demande pour un bail, liste, détail, annulation, relance, fichiers, jeton de
 * signature sur place, expiration. Tout est filtré par `tenantId` ; la cible
 * est vérifiée par `assertBelongsToTenant`.
 */

export const REMINDER_MIN_INTERVAL_MS = 10 * 60 * 1000;

/** Ré-exports : le module propriétaire du document annule sans importer ce service lourd. */
export { cancelOpenRequestsForTarget };

const requestSelect = {
  id: true,
  kind: true,
  targetType: true,
  targetId: true,
  title: true,
  language: true,
  status: true,
  sequential: true,
  expiresAt: true,
  createdAt: true,
  completedAt: true,
  sourceHash: true,
  signedHash: true,
  signedFileKey: true,
  signers: {
    select: {
      id: true,
      role: true,
      position: true,
      fullName: true,
      channel: true,
      contact: true,
      status: true,
      signedAt: true,
      inviteStatus: true,
      otpAttempts: true
    }
  }
} satisfies Prisma.SignatureRequestSelect;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type NormalizedSigner = {
  role: string;
  fullName: string;
  channel: 'EMAIL' | 'WHATSAPP' | 'SMS' | 'IN_PERSON';
  contact: string;
  contactId: string | null;
};

/**
 * Valide et normalise les signataires : contact conforme au canal. Deux
 * signataires peuvent partager un contact (couple, colocataires) : chacun a son
 * jeton et son code. WhatsApp exige un contact du CRM (consentement).
 */
export function normalizeSigners(signers: CreateSignatureInput['signers']): NormalizedSigner[] {
  return signers.map(signer => {
    let contact = signer.contact;
    if (signer.channel === 'EMAIL') {
      if (!EMAIL_PATTERN.test(contact)) {
        throw new BadRequestError(t('Adresse e-mail invalide pour {{name}}.', { name: signer.fullName }));
      }
      contact = contact.toLowerCase();
    } else if (signer.channel === 'WHATSAPP') {
      const phone = normalizePhoneE164(contact);
      if (!phone) throw new BadRequestError(t('Numéro WhatsApp invalide pour {{name}}.', { name: signer.fullName }));
      if (!signer.contactId) {
        throw new BadRequestError(
          t('Le canal WhatsApp exige un contact du CRM ayant consenti à WhatsApp ({{name}}).', {
            name: signer.fullName
          })
        );
      }
      contact = phone;
    } else if (signer.channel === 'SMS') {
      // Le CRM n'a pas de consentement SMS : on exige un contact de l'agence, sans consentement WhatsApp.
      // Ni le numéro ni le contenu ne figurent dans les messages d'erreur.
      const phone = normalizePhoneE164(contact);
      if (!phone) {
        throw new BadRequestError(t('Numéro de téléphone invalide pour {{name}} (SMS).', { name: signer.fullName }));
      }
      if (!signer.contactId) {
        throw new BadRequestError(t('Le canal SMS exige un contact du CRM ({{name}}).', { name: signer.fullName }));
      }
      if (!isAllowedSmsDialCode(phone)) {
        throw new BadRequestError(
          t("L'indicatif du numéro de {{name}} n'est pas autorisé pour les SMS de signature.", {
            name: signer.fullName
          })
        );
      }
      contact = phone;
    } else {
      contact = '';
    }
    return {
      role: signer.role,
      fullName: signer.fullName,
      channel: signer.channel,
      contact,
      contactId: signer.channel === 'WHATSAPP' || signer.channel === 'SMS' ? (signer.contactId ?? null) : null
    };
  });
}

/**
 * Le contact CRM désigné appartient à l'agence ; pour WhatsApp, il a de plus consenti.
 * SMS : refusé d'emblée si le transport SMS est désactivé sur ce serveur.
 */
async function assertSignerContact(tenantId: string, signer: NormalizedSigner): Promise<void> {
  if (signer.channel === 'SMS' && !isSmsAvailable()) {
    throw new BadRequestError(t("Le canal SMS n'est pas disponible sur ce serveur."));
  }
  if (!signer.contactId) return;
  await assertBelongsToTenant(prisma, 'crmContact', signer.contactId, tenantId);
  if (signer.channel === 'SMS') {
    if (!(await contactOwnsPhone(tenantId, signer.contactId, signer.contact))) {
      throw new BadRequestError(
        t("Le numéro de {{name}} n'est pas celui du contact du CRM désigné (SMS).", { name: signer.fullName })
      );
    }
    await assertSmsBudget(tenantId);
    return;
  }
  if (signer.channel !== 'WHATSAPP') return;
  const contact = await prisma.crmContact.findFirst({
    where: { id: signer.contactId, tenantId },
    select: { consentWhatsapp: true }
  });
  if (!contact?.consentWhatsapp) {
    throw new BadRequestError(
      t("Ce contact n'a pas consenti à recevoir des messages WhatsApp ({{name}}).", { name: signer.fullName })
    );
  }
}

// ------------------------------------------------------------------- quota

async function reserveQuota(tenantId: string, actorUserId: string): Promise<string> {
  const policy = await resolveSignatureQuotaPolicy(tenantId);
  const refuse = async (limit: number): Promise<never> => {
    logAuditEvent({
      tenantId,
      actorUserId,
      actionKey: AuditActionKey.SIGNATURE_QUOTA_REFUSED,
      entityType: 'SignatureUsage',
      entityId: tenantId,
      payload: { limit }
    });
    const used = await countSignaturesThisMonth(prisma, tenantId);
    throw new QuotaExceededError(
      { capacityKey: 'SIGNATURES_MENSUELLES', limit, used, requested: 1, extensible: true },
      policy.ok
        ? t(
            'Le quota mensuel de signatures électroniques de votre agence est atteint : ajoutez l’extension « Signatures électroniques — bloc de 50 » depuis votre abonnement.'
          )
        : t("Votre abonnement n'inclut pas la signature électronique.")
    );
  };
  if (!policy.ok) return refuse(0);
  const reservation = await reserveSignature(tenantId, policy.limit);
  if (!reservation.ok) return refuse(policy.limit);
  return reservation.month;
}

/**
 * Option `allowedChannels` de la source : un canal hors liste est refusé (400 traduite). Sans
 * l'option, tous les canaux sont admis (types existants). Sert aussi à l'ajout d'un signataire.
 */
export function assertChannelsAllowed(
  source: { allowedChannels?: readonly string[] },
  signers: ReadonlyArray<{ channel: string }>
): void {
  const allowed = source.allowedChannels;
  if (!allowed) return;
  for (const signer of signers) {
    if (!allowed.includes(signer.channel)) {
      throw new BadRequestError(
        signer.channel === 'IN_PERSON'
          ? t('La signature sur place n’est pas autorisée pour ce type de document : un code est obligatoire.')
          : t('Ce canal d’envoi n’est pas autorisé pour ce type de document.')
      );
    }
  }
}

// ---------------------------------------------------------------- création

type Ctx = { tenantId: string; userId: string };

/**
 * Signataires proposés, nettoyés avant d'être servis : le téléphone n'est rendu qu'à un
 * utilisateur qui peut lire les contacts CRM (sinon `contactId` seul, le consentement
 * WhatsApp se vérifie côté API) ; un signataire sans nom retombe sur son e-mail, et sans
 * nom ni e-mail il n'est pas proposé.
 */
async function visibleSigners(ctx: Ctx, signers: DefaultSigner[]) {
  const canReadContacts = await hasPermission(ctx.userId, 'CRM_CONTACTS_VIEW', ctx.tenantId);
  return signers
    .map(signer => ({
      ...signer,
      fullName: signer.fullName?.trim() || signer.email?.trim() || '',
      phone: canReadContacts ? (signer.phone ?? null) : null
    }))
    .filter(signer => signer.fullName);
}

/** E-mail masqué pour la trace (« a***@domaine ») : l'adresse complète n'a pas à s'écrire dans l'audit. */
function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  return `${local.slice(0, 1)}***@${domain}`;
}

/**
 * Types « code avant consultation » (mandats de prélèvement) : le signataire e-mail proposé par la
 * source est le débiteur. Un autre destinataire est permis (ne bloque pas) mais est tracé : renvoie
 * les adresses concernées, masquées.
 */
async function findSignerOverrides(
  source: { codeBeforeView?: boolean; defaultSigners?: (ctx: Ctx, targetId: string) => Promise<DefaultSigner[]> },
  ctx: Ctx,
  targetId: string,
  signers: ReadonlyArray<{ channel: string; contact: string }>
): Promise<string[]> {
  if (!source.codeBeforeView || !source.defaultSigners) return [];
  const defaults = (await source.defaultSigners(ctx, targetId))
    .map(signer => signer.email?.trim().toLowerCase())
    .filter((email): email is string => Boolean(email));
  return signers
    .filter(signer => signer.channel === 'EMAIL' && !defaults.includes(signer.contact.trim().toLowerCase()))
    .map(signer => maskEmail(signer.contact.trim()));
}

async function persistRequest(args: {
  ctx: Ctx;
  requestId: string;
  input: CreateSignatureInput;
  signers: NormalizedSigner[];
  tokens: string[];
  source: LoadedSource;
  targetType: string;
  sourceFileKey: string;
  sourceHash: string;
  expiresAt: Date;
  providerId: string;
  providerRef?: string;
  providerSignerRefs?: string[];
  /** Passerelle externe : le prestataire n'invite personne, l'invitation part d'ImmoTopia ensuite. */
  gateway?: boolean;
  /** Destinataires e-mail différents du signataire proposé par la source (masqués), tracés à l'audit. */
  signerOverrides?: string[];
  now: Date;
}): Promise<void> {
  const { ctx, requestId } = args;
  try {
    await prisma.$transaction(async tx => {
      await tx.signatureRequest.create({
        data: {
          id: requestId,
          tenantId: ctx.tenantId,
          kind: args.input.kind,
          targetType: args.targetType,
          targetId: args.input.targetId,
          title: args.source.title,
          language: languageOf(currentLanguage()),
          status: 'SENT',
          providerId: args.providerId,
          providerRef: args.providerRef ?? null,
          sourceDocumentId: args.source.documentId ?? null,
          sourceDocHash: args.source.documentHash ?? null,
          sourceFileKey: args.sourceFileKey,
          sourceHash: args.sourceHash,
          sequential: args.input.sequential ?? false,
          expiresAt: args.expiresAt,
          createdByUserId: ctx.userId
        }
      });
      await tx.signatureSigner.createMany({
        data: args.signers.map((signer, position) => ({
          tenantId: ctx.tenantId,
          requestId,
          role: signer.role,
          position,
          fullName: signer.fullName,
          channel: signer.channel,
          contact: signer.contact,
          contactId: signer.contactId,
          tokenHash: hashToken(args.tokens[position]),
          tokenExpiresAt:
            signer.channel === 'IN_PERSON'
              ? new Date(Math.min(args.expiresAt.getTime(), args.now.getTime() + 24 * 60 * 60 * 1000))
              : args.expiresAt,
          inviteStatus:
            signer.channel === 'IN_PERSON'
              ? 'NOT_APPLICABLE'
              : args.providerSignerRefs && !args.gateway
                ? 'SENT'
                : 'WAITING',
          inPersonIssuedBy: signer.channel === 'IN_PERSON' ? ctx.userId : null
        }))
      });
      await appendSignatureEvent(tx, {
        tenantId: ctx.tenantId,
        requestId,
        type: 'CREATED',
        payload: {
          kind: args.input.kind,
          signers: args.signers.length,
          sequential: args.input.sequential ?? false,
          sourceHash: args.sourceHash,
          byUserId: ctx.userId,
          ...(args.providerSignerRefs ? { providerSignerRefs: args.providerSignerRefs } : {})
        },
        now: args.now
      });
      await recordAuditEvent(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        actionKey: AuditActionKey.SIGNATURE_REQUEST_SENT,
        entityType: 'SignatureRequest',
        entityId: requestId,
        payload: {
          requestId,
          kind: args.input.kind,
          targetType: args.targetType,
          targetId: args.input.targetId,
          signerCount: args.signers.length,
          channels: args.signers.map(s => s.channel),
          sequential: args.input.sequential ?? false,
          sourceHash: args.sourceHash,
          ...(args.signerOverrides?.length ? { signerOverride: true, overriddenSigners: args.signerOverrides } : {})
        }
      });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ConflictError(
        t('Une demande de signature est déjà en cours pour ce document : annulez-la avant d’en créer une autre.')
      );
    }
    throw error;
  }
}

/**
 * Crée la demande de signature d'un bail et envoie les liens. Étapes :
 * fournisseur actif, bail de l'agence, signataires, quota RÉSERVÉ (avant la
 * conversion LibreOffice, coûteuse), contrat source (PDF) figé par son SHA-256,
 * persistance, envois. Toute erreur après la réservation la restitue. Si AUCUN
 * lien n'a pu partir (et aucun signataire n'est sur place), la demande est
 * annulée et le quota rendu.
 */
export async function createSignatureRequest(ctx: Ctx, input: CreateSignatureInput) {
  const provider = assertSignatureProviderEnabled();

  // Le type de document dit comment retrouver, figer et marquer sa cible (lib/signature/sources).
  const source = getSignatureSource(input.kind);
  // Liste d'autorisation (SG-R1) : seul un fournisseur déclaré qualifié signe un type qui exige un prestataire.
  if (isProviderRequiredForSource(source) && !provider.qualified) {
    throw new BadRequestError(t('Ce document exige un prestataire de signature qualifié ; contactez le support.'));
  }
  await source.assertTarget(ctx, input.targetId);
  // Canaux admis par le type (spec 042 §10, SIG-S2) : `IN_PERSON` (sans code) n'en fait pas partie pour un mandat.
  assertChannelsAllowed(source, input.signers);
  const signers = normalizeSigners(input.signers);
  for (const signer of signers) await assertSignerContact(ctx.tenantId, signer);
  const signerOverrides = await findSignerOverrides(source, ctx, input.targetId, signers);
  // Prestataire externe (S6) : il invite par e-mail ; ni WhatsApp, ni SMS, ni signature sur place.
  if (provider.external && signers.some(signer => signer.channel !== 'EMAIL')) {
    throw new BadRequestError(t('Ce prestataire de signature n’accepte que des signataires joignables par e-mail.'));
  }
  const open = await prisma.signatureRequest.findFirst({
    where: {
      tenantId: ctx.tenantId,
      targetType: source.targetType,
      targetId: input.targetId,
      kind: input.kind,
      status: { in: [...OPEN_REQUEST_STATUSES] }
    },
    select: { id: true }
  });
  if (open) {
    throw new ConflictError(
      t('Une demande de signature est déjà en cours pour ce document : annulez-la avant d’en créer une autre.')
    );
  }

  const month = await reserveQuota(ctx.tenantId, ctx.userId);
  const requestId = randomUUID();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + (input.expiresInDays ?? env.SIGNATURE_TOKEN_TTL_DAYS) * 86_400_000);
  const tokens = signers.map(() => generateToken());
  let created: { providerRef?: string; signerRefs?: string[] } | null = null;
  // Passerelle externe (SIG-S6) : la demande part chez le prestataire SANS envoi de sa part.
  const gateway = Boolean(provider.external) && Boolean(source.externalGateway);
  try {
    const fetched = await source.loadSource(ctx, input.targetId);
    // Document généré à la volée : l'empreinte des données sert de repère (isSourceIntact).
    const loaded: LoadedSource = {
      ...fetched,
      documentHash: fetched.documentHash ?? (await source.snapshotHash?.(ctx, input.targetId)) ?? null
    };
    const sourceHash = sha256Hex(loaded.pdf);
    created = await provider.createRequest({
      tenantId: ctx.tenantId,
      requestId,
      kind: input.kind,
      signerCount: signers.length,
      ...(provider.external
        ? {
            external: {
              title: loaded.title,
              pdf: loaded.pdf,
              language: languageOf(currentLanguage()),
              sequential: input.sequential ?? false,
              expiresAt,
              signers: signers.map((signer, position) => ({
                position,
                fullName: signer.fullName,
                email: signer.contact,
                role: signer.role
              })),
              ...(gateway ? { deliveryMode: 'none' as const } : {})
            }
          }
        : {})
    });
    const sourceFileKey = await writeSignatureFile(ctx.tenantId, requestId, 'source.pdf', loaded.pdf);
    await persistRequest({
      ctx,
      requestId,
      input,
      signers,
      tokens,
      source: loaded,
      targetType: source.targetType,
      sourceFileKey,
      sourceHash,
      expiresAt,
      providerId: provider.id,
      providerRef: created.providerRef,
      providerSignerRefs: created.signerRefs,
      gateway,
      signerOverrides,
      now
    });
  } catch (error) {
    // Créée chez le prestataire mais non persistée : annulation au mieux, sans masquer l'erreur d'origine.
    if (created?.providerRef) {
      await provider
        .cancel(requestId, { tenantId: ctx.tenantId, providerRef: created.providerRef })
        .catch(() => undefined);
    }
    await releaseSignature(ctx.tenantId, month);
    await removeSignatureFolder(ctx.tenantId, requestId);
    throw error;
  }

  return finalizeCreation({ ctx, requestId, signers, tokens, month, external: Boolean(provider.external), gateway });
}

async function finalizeCreation(args: {
  ctx: Ctx;
  requestId: string;
  signers: NormalizedSigner[];
  tokens: string[];
  month: string;
  external?: boolean;
  /** Passerelle externe : ImmoTopia envoie SES invitations (le prestataire n'envoie rien). */
  gateway?: boolean;
}) {
  const { ctx, requestId } = args;
  const rows = await prisma.signatureRequest.findFirst({
    where: { id: requestId, tenantId: ctx.tenantId },
    select: requestSelect
  });
  if (!rows) throw new NotFoundError(t('Demande de signature introuvable.'));
  // Prestataire externe : il invite lui-même les signataires, aucun lien interne n'est envoyé.
  if (args.external && !args.gateway) return toRequestDto(rows, { inPersonTokens: new Map<string, string>() });
  const agencyName = await agencyNameOf(ctx.tenantId);
  const inPersonTokens = new Map<string, string>();
  const ordered = [...rows.signers].sort((a, b) => a.position - b.position);
  let delivered = 0;
  let inPerson = 0;
  for (const signer of ordered) {
    const token = args.tokens[signer.position];
    if (signer.channel === 'IN_PERSON') {
      inPersonTokens.set(signer.id, token);
      inPerson += 1;
      continue;
    }
    // Séquentiel : seul le premier signataire reçoit son lien maintenant. Passerelle externe : tous le
    // reçoivent, l'ordre est imposé par le prestataire (aucun relais de webhook ne rouvre un tour ici).
    if (rows.sequential && signer.position > 0 && !args.gateway) continue;
    const planned = args.signers[signer.position];
    const status = await inviteSigner({
      request: {
        id: requestId,
        tenantId: ctx.tenantId,
        title: rows.title,
        language: rows.language,
        expiresAt: rows.expiresAt
      },
      signer: {
        id: signer.id,
        fullName: signer.fullName,
        channel: signer.channel,
        contact: signer.contact,
        contactId: planned.contactId
      },
      token,
      agencyName
    });
    if (status === 'SENT') delivered += 1;
  }
  if (delivered === 0 && inPerson === 0) {
    await cancelRequestInternal(ctx, requestId, 'SEND_FAILED', { refundMonth: args.month });
    throw new AppError(
      t("Aucun lien de signature n'a pu être envoyé : vérifiez les coordonnées et la configuration d'envoi."),
      503,
      'SERVICE_UNAVAILABLE'
    );
  }
  const fresh = await prisma.signatureRequest.findFirst({
    where: { id: requestId, tenantId: ctx.tenantId },
    select: requestSelect
  });
  if (!fresh) throw new NotFoundError(t('Demande de signature introuvable.'));
  return toRequestDto(fresh, { inPersonTokens });
}

// ------------------------------------------------------------ lecture

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** Fenêtre sur `createdAt` ; `to` en jour seul est inclusif jusqu'à la fin de la journée (UTC). */
function createdAtRange(from?: string, to?: string): Prisma.DateTimeFilter | undefined {
  if (!from && !to) return undefined;
  const range: Prisma.DateTimeFilter = {};
  if (from) range.gte = new Date(from);
  if (to) range.lte = DATE_ONLY.test(to) ? new Date(`${to}T23:59:59.999Z`) : new Date(to);
  return range;
}

/**
 * Types lisibles combinés au type demandé : un type demandé hors périmètre ne
 * l'élargit jamais (liste vide). `undefined` = aucun filtre de type.
 */
function kindFilter(kinds: readonly string[] | undefined, kind?: SignatureDocumentKind) {
  if (kind) return !kinds || kinds.includes(kind) ? { equals: kind } : { in: [] as SignatureDocumentKind[] };
  return kinds ? { in: [...kinds] as SignatureDocumentKind[] } : undefined;
}

/** Recherche libre (titre ou nom d'un signataire, insensible à la casse), commune à la liste et au résumé. */
function searchFilter(q?: string): Prisma.SignatureRequestWhereInput {
  if (!q) return {};
  return {
    OR: [
      { title: { contains: escapeLike(q), mode: 'insensitive' } },
      { signers: { some: { fullName: { contains: escapeLike(q), mode: 'insensitive' } } } }
    ]
  };
}

export async function listSignatureRequests(
  tenantId: string,
  filters: Partial<ListSignaturesFilters>,
  /** Types que l'utilisateur peut lire (permission du type) ; absent = tous. */
  kinds?: readonly string[]
) {
  const page = filters.page ?? 1;
  const pageSize = filters.pageSize ?? 25;
  const kind = kindFilter(kinds, filters.kind);
  const createdAt = createdAtRange(filters.from, filters.to);
  const where: Prisma.SignatureRequestWhereInput = {
    tenantId,
    ...(kind ? { kind } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.targetType ? { targetType: filters.targetType } : {}),
    ...(filters.targetId ? { targetId: filters.targetId } : {}),
    ...(createdAt ? { createdAt } : {}),
    ...searchFilter(filters.q)
  };
  const sortBy = filters.sortBy ?? 'createdAt';
  const sortDir = filters.sortDir ?? 'desc';
  const [rows, total] = await Promise.all([
    prisma.signatureRequest.findMany({
      where,
      orderBy: [{ [sortBy]: sortDir }, { id: 'asc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: requestSelect
    }),
    prisma.signatureRequest.count({ where })
  ]);
  return { items: rows.map(row => toRequestDto(row)), total };
}

const SUMMARY_STATUSES = ['DRAFT', 'SENT', 'PARTIALLY_SIGNED', 'COMPLETED', 'DECLINED', 'EXPIRED', 'CANCELED'] as const;

/** Compteurs par statut de l'agence, limités aux types lisibles (même règle que la liste). */
export async function getSignatureSummary(
  tenantId: string,
  filters: Partial<SignatureSummaryFilters>,
  kinds?: readonly string[]
) {
  const kind = kindFilter(kinds, filters.kind);
  const createdAt = createdAtRange(filters.from, filters.to);
  const groups = await prisma.signatureRequest.groupBy({
    by: ['status'],
    where: { tenantId, ...(kind ? { kind } : {}), ...(createdAt ? { createdAt } : {}), ...searchFilter(filters.q) },
    _count: { _all: true }
  });
  const byStatus = Object.fromEntries(SUMMARY_STATUSES.map(status => [status, 0])) as Record<
    (typeof SUMMARY_STATUSES)[number],
    number
  >;
  for (const group of groups) byStatus[group.status as keyof typeof byStatus] = group._count._all;
  const total = Object.values(byStatus).reduce((sum, count) => sum + count, 0);
  return { total, byStatus };
}

async function findRequest(tenantId: string, id: string) {
  const row = await prisma.signatureRequest.findFirst({ where: { id, tenantId }, select: requestSelect });
  if (!row) throw new NotFoundError(t('Demande de signature introuvable.'));
  return row;
}

/** Détail avec historique ; `chainIntact` dit si la piste de preuve est intacte (SG-R8). */
/** Présence du dossier de preuve, sans le lire ni tracer de lecture. */
async function evidenceFileExists(tenantId: string, id: string): Promise<boolean> {
  const relative = privateUploadPath(signatureFileKey(tenantId, id, 'evidence.pdf'), ['signatures', tenantId, id]);
  if (!relative) return false;
  for (const root of privateUploadReadRoots()) {
    try {
      if ((await fs.stat(path.resolve(root, relative))).isFile()) return true;
    } catch {
      // Essayer la racine suivante.
    }
  }
  return false;
}

export async function getSignatureRequest(tenantId: string, id: string) {
  const row = await findRequest(tenantId, id);
  const events = await listChainedEvents(tenantId, id);
  const dto = toRequestDto(row, { events });
  // Même condition que le téléchargement (sendSignatureFile) : PDF scellé ET fichier présent.
  const hasEvidenceFile = row.signedFileKey ? await evidenceFileExists(tenantId, id) : false;
  return { ...dto, chainIntact: verifyEventChain(events).ok, hasEvidenceFile };
}

/**
 * SG-R1 : le type exige-t-il un prestataire qualifié ? Vrai si la source le déclare
 * ou si le type figure dans `SIGNATURE_PROVIDER_REQUIRED_KINDS` (tous les types).
 */
export function isProviderRequiredForSource(source: { kind: SignatureDocumentKind; providerRequired?: boolean }) {
  return Boolean(source.providerRequired) || env.SIGNATURE_PROVIDER_REQUIRED_KINDS.includes(source.kind);
}

/**
 * Contexte d'une cible pour l'écran « Envoyer pour signature » : type de cible,
 * exigence de prestataire et signataires proposés par la source. La cible est
 * vérifiée (agence, statut) comme à la création.
 */
export async function getSignatureTargetContext(ctx: Ctx, kind: string, targetId: string) {
  const source = getSignatureSource(kind);
  // Cible déjà signée (409) : le panneau reste consultable (demandes, PDF), seul l'envoi est fermé.
  // Introuvable (404) ou autre agence : l'erreur reste levée. L'envoi (POST) garde son 409.
  let sendBlockedReason: string | null = null;
  try {
    await source.assertTarget(ctx, targetId);
  } catch (err) {
    if (!(err instanceof ConflictError)) throw err;
    sendBlockedReason = err.message;
  }
  return {
    kind: source.kind,
    targetType: source.targetType,
    canSend: sendBlockedReason === null,
    reason: sendBlockedReason,
    // Vrai seulement si le fournisseur actif ne peut pas signer ce type (R-2).
    providerRequired: isProviderRequiredForSource(source) && !getSignatureProvider().qualified,
    // Le fournisseur actif est un prestataire externe : signataires par e-mail uniquement.
    externalProvider: Boolean(getSignatureProvider().external),
    smsAvailable: isSmsAvailable(),
    // Canaux admis par le type (absent : tous) et code demandé avant consultation (spec 042 §10).
    allowedChannels: source.allowedChannels ?? null,
    codeBeforeView: Boolean(source.codeBeforeView),
    signers: sendBlockedReason
      ? []
      : await visibleSigners(ctx, source.defaultSigners ? await source.defaultSigners(ctx, targetId) : [])
  };
}

// ------------------------------------------------------------ annulation

export async function cancelSignatureRequest(ctx: Ctx, id: string) {
  await findRequest(ctx.tenantId, id);
  const canceled = await cancelRequestInternal(ctx, id, 'USER');
  if (!canceled) throw new ConflictError(t('Cette demande de signature n’est plus en cours.'));
  return getSignatureRequest(ctx.tenantId, id);
}

// -------------------------------------------------------------- relance

/**
 * Relance les signataires qui n'ont encore RIEN ouvert (statut `PENDING`), hors
 * mode sur place. Chaque relance émet un nouveau jeton, posé seulement après un
 * envoi réussi (un échec garde le lien déjà reçu). L'intervalle minimal est
 * réservé atomiquement (`lastReminderAt`). Rend `{ reminded, failed }`.
 */
export async function remindSignatureRequest(ctx: Ctx, id: string) {
  const request = await prisma.signatureRequest.findFirst({
    where: { id, tenantId: ctx.tenantId },
    select: {
      id: true,
      tenantId: true,
      kind: true,
      title: true,
      language: true,
      status: true,
      providerId: true,
      sequential: true,
      expiresAt: true,
      signers: {
        orderBy: { position: 'asc' },
        select: {
          id: true,
          fullName: true,
          channel: true,
          contact: true,
          contactId: true,
          status: true,
          position: true
        }
      }
    }
  });
  if (!request) throw new NotFoundError(t('Demande de signature introuvable.'));
  if (!(ACTIVE_REQUEST_STATUSES as readonly string[]).includes(request.status)) {
    throw new ConflictError(t('Cette demande de signature n’est plus en cours.'));
  }
  // Demande confiée à un prestataire externe : lui seul peut relancer (jamais de lien interne),
  // sauf passerelle externe (SIG-S6) où ImmoTopia envoie ses propres invitations.
  if (!isInternalSignatureProvider(request.providerId) && !sourceGateOf(request.kind).externalGateway) {
    throw new ConflictError(
      t('Ce document est géré par le prestataire de signature : relancez-le depuis le prestataire.')
    );
  }
  const now = new Date();
  const claimed = await prisma.signatureRequest.updateMany({
    where: {
      id,
      tenantId: ctx.tenantId,
      status: { in: [...ACTIVE_REQUEST_STATUSES] },
      OR: [{ lastReminderAt: null }, { lastReminderAt: { lt: new Date(now.getTime() - REMINDER_MIN_INTERVAL_MS) } }]
    },
    data: { lastReminderAt: now }
  });
  if (claimed.count !== 1) {
    throw new AppError(t('Une relance vient d’être envoyée : réessayez dans quelques minutes.'), 429, 'RATE_LIMITED');
  }

  const unsigned = request.signers.filter(s => s.status === 'PENDING' || s.status === 'OPENED');
  const candidates = request.sequential ? unsigned.slice(0, 1) : unsigned;
  const targets = candidates.filter(s => s.status === 'PENDING' && s.channel !== 'IN_PERSON');
  const agencyName = await agencyNameOf(ctx.tenantId);
  let reminded = 0;
  let failed = 0;
  for (const signer of targets) {
    const prepared = prepareSignerToken(request.expiresAt, false, now);
    const status = await inviteSigner({ request, signer, token: prepared.token, agencyName, reminder: true });
    if (status === 'SENT' && (await commitSignerToken(ctx.tenantId, signer.id, prepared))) reminded += 1;
    else failed += 1;
  }
  await appendSignatureEventStandalone({
    tenantId: ctx.tenantId,
    requestId: id,
    type: 'REMINDER_SENT',
    payload: { reminded, failed, byUserId: ctx.userId },
    now
  });
  return { reminded, failed };
}

/**
 * Nouveau jeton de signature sur place (l'ancien cesse d'agir), remis UNE seule
 * fois. Tracé : événement `IN_PERSON_TOKEN_ISSUED` (utilisateur) + audit critique
 * dans la même transaction, et `inPersonIssuedBy` désigne l'agent qui assiste le
 * signataire (consigné à la signature).
 */
export async function reissueInPersonToken(ctx: Ctx, id: string, signerId: string) {
  const request = await findRequest(ctx.tenantId, id);
  if (!(ACTIVE_REQUEST_STATUSES as readonly string[]).includes(request.status)) {
    throw new ConflictError(t('Cette demande de signature n’est plus en cours.'));
  }
  const signer = request.signers.find(s => s.id === signerId);
  if (!signer || signer.channel !== 'IN_PERSON') throw new NotFoundError(t('Signataire introuvable.'));
  // Aucun jeton « sur place » (sans code) pour un type qui n'admet pas ce canal.
  assertChannelsAllowed(getSignatureSource(request.kind), [signer]);
  const now = new Date();
  const prepared = prepareSignerToken(request.expiresAt, true, now);
  await prisma.$transaction(async tx => {
    const updated = await tx.signatureSigner.updateMany({
      where: { id: signerId, tenantId: ctx.tenantId, status: { in: ['PENDING', 'OPENED'] }, channel: 'IN_PERSON' },
      data: { tokenHash: prepared.tokenHash, tokenExpiresAt: prepared.tokenExpiresAt, inPersonIssuedBy: ctx.userId }
    });
    if (updated.count !== 1) throw new ConflictError(t('Ce signataire a déjà signé ou refusé.'));
    await appendSignatureEvent(tx, {
      tenantId: ctx.tenantId,
      requestId: id,
      signerId,
      type: 'IN_PERSON_TOKEN_ISSUED',
      payload: { byUserId: ctx.userId },
      now
    });
    await recordAuditEvent(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      actionKey: AuditActionKey.SIGNATURE_IN_PERSON_TOKEN_ISSUED,
      entityType: 'SignatureRequest',
      entityId: id,
      payload: { requestId: id, signerId }
    });
  });
  return { inPersonUrlToken: prepared.token };
}

// -------------------------------------------------------------- fichiers

/** PDF source ou scellé d'une demande de l'agence, en flux, sans cache. */
export async function sendSignatureFile(
  tenantId: string,
  id: string,
  variant: 'source' | 'signed' | 'evidence',
  res: Response,
  /** Utilisateur de l'agence qui lit le fichier (audit des lectures, spec 042 §10.7). */
  actorUserId?: string | null
) {
  const request = await prisma.signatureRequest.findFirst({
    where: { id, tenantId },
    select: { id: true, kind: true, targetId: true, title: true, sourceFileKey: true, signedFileKey: true }
  });
  if (!request) throw new NotFoundError(t('Demande de signature introuvable.'));
  // Dossier de preuve du prestataire : clé déduite (fichier privé de la demande), 404 s'il n'existe pas.
  const key =
    variant === 'evidence'
      ? request.signedFileKey
        ? signatureFileKey(tenantId, id, 'evidence.pdf')
        : null
      : variant === 'signed'
        ? request.signedFileKey
        : request.sourceFileKey;
  if (!key) throw new NotFoundError(t("Le PDF scellé n'est pas encore disponible."));
  const file = await readSignatureFile(tenantId, id, key);
  // Type à PDF sensible (codeBeforeView) : lecture tracée AVANT l'envoi, un échec d'audit bloque l'envoi.
  await auditSignatureFileServed({
    tenantId,
    requestId: id,
    kind: request.kind,
    targetId: request.targetId,
    channel: 'AGENCY',
    variant,
    actorUserId: actorUserId ?? null
  });
  sendPrivateFile(res, {
    ...file,
    fileName: `${request.title.replace(/[^\p{L}\p{N} ._-]/gu, '')}${variant === 'signed' ? ' - signé' : variant === 'evidence' ? ' - preuve' : ''}.pdf`
  });
}

// ----------------------------------------------------- expiration (tâche)

/**
 * Marque `EXPIRED` les demandes échues et prévient l'émetteur (SG-R11). Les
 * demandes dont TOUS les signataires ont signé ne s'expirent pas : elles
 * attendent leur scellement (`sealPendingSignatureRequests`, joué avant). Mise
 * à jour conditionnelle : plusieurs instances ne doublent rien.
 */
export async function expireDueSignatureRequests(now: Date = new Date(), batch = 100): Promise<number> {
  const stillWaiting = { signers: { some: { status: { not: 'SIGNED' as const } } } };
  const due = await prisma.signatureRequest.findMany({
    where: { status: { in: ['SENT', 'PARTIALLY_SIGNED'] }, expiresAt: { lt: now }, ...stillWaiting },
    take: batch,
    select: { id: true, tenantId: true, title: true, language: true, createdByUserId: true }
  });
  let expired = 0;
  for (const request of due) {
    const done = await runWithTenantContext({ tenantId: request.tenantId }, () =>
      prisma.$transaction(async tx => {
        const updated = await tx.signatureRequest.updateMany({
          where: {
            id: request.id,
            tenantId: request.tenantId,
            status: { in: ['SENT', 'PARTIALLY_SIGNED'] },
            expiresAt: { lt: now },
            ...stillWaiting
          },
          data: { status: 'EXPIRED' }
        });
        if (updated.count !== 1) return false;
        await appendSignatureEvent(tx, { tenantId: request.tenantId, requestId: request.id, type: 'EXPIRED', now });
        await recordAuditEvent(tx, {
          tenantId: request.tenantId,
          actorUserId: null,
          actorType: 'SYSTEM',
          actionKey: AuditActionKey.SIGNATURE_EXPIRED,
          entityType: 'SignatureRequest',
          entityId: request.id,
          payload: { requestId: request.id }
        });
        return true;
      })
    ).catch(error => {
      logger.error('Signature : expiration en échec', {
        requestId: request.id,
        error: error instanceof Error ? error.name : 'inconnue'
      });
      return false;
    });
    if (!done) continue;
    expired += 1;
    const language = languageOf(request.language);
    await notifyIssuer({
      tenantId: request.tenantId,
      userId: request.createdByUserId,
      language,
      subject: t('Demande de signature expirée — {{title}}', { title: request.title }, language),
      text: t(
        'La demande de signature de « {{title}} » a expiré avant que toutes les parties aient signé.',
        { title: request.title },
        language
      )
    });
  }
  return expired;
}

/** Rejoue le scellement des demandes entièrement signées mais non scellées (échec antérieur). */
export async function sealPendingSignatureRequests(now: Date = new Date(), batch = 50): Promise<number> {
  const pending = await prisma.signatureRequest.findMany({
    where: {
      status: { in: ['SENT', 'PARTIALLY_SIGNED'] },
      signedFileKey: null,
      signers: { some: {}, none: { status: { not: 'SIGNED' } } }
    },
    take: batch,
    select: { id: true, tenantId: true }
  });
  let sealed = 0;
  for (const request of pending) {
    const outcome = await runWithTenantContext({ tenantId: request.tenantId }, () =>
      sealRequest(request.tenantId, request.id, now)
    );
    if (outcome === 'SEALED') sealed += 1;
  }
  return sealed;
}
