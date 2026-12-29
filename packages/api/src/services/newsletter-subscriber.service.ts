import { escapeLike } from '../utils/like-escape';
import crypto from 'crypto';
import type { Prisma } from '@prisma/client';
import { toCsvString } from '../lib/csv';
import { restoreNeutralizedText } from '../lib/formula-guard';
import { BadRequestError, ConflictError, NotFoundError } from '../middleware/error-middleware';
import { t } from '../i18n';
import { env } from '../config/env';
import { prisma } from '../utils/database';
import { logger } from '../utils/logger';
import { emailService } from './email-service';
import { escapeHtml, resolveRecipients } from './newsletter-campaign.service';

/** Parse CSV buffer to array of { email?, name? } */
/**
 * Découpe un CSV (RFC 4180 : champs entre guillemets, virgule ou saut de ligne
 * dans un champ, guillemet doublé). Le séparateur (`,` `;` ou tabulation) est
 * deviné sur la première ligne : l'Excel français exporte avec `;`.
 */
export function splitCsvRows(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? '';
  const count = (ch: string) => firstLine.split(ch).length - 1;
  const separator = [';', '\t', ','].reduce((best, ch) => (count(ch) > count(best) ? ch : best), ',');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === separator) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some(c => c.trim())) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some(c => c.trim())) rows.push(row);
  return rows;
}

function parseCsvBuffer(buffer: Buffer): Array<{ email?: string; name?: string }> {
  const rows = splitCsvRows(buffer.toString('utf-8'));
  if (rows.length === 0) return [];
  const headers = rows[0].map(h => h.trim().toLowerCase());
  const emailIdx = headers.findIndex(h => h === 'email' || h === 'e-mail');
  const nameIdx = headers.findIndex(h => h === 'name' || h === 'nom');
  const result: Array<{ email?: string; name?: string }> = [];
  for (let i = 1; i < rows.length; i++) {
    const cols = rows[i].map(c => c.trim());
    result.push({
      email: emailIdx >= 0 ? cols[emailIdx] : cols[0],
      name: nameIdx >= 0 ? cols[nameIdx] : cols[1]
    });
  }
  return result;
}

/**
 * NewsletterSubscriberService - Gestion des abonnés (add, list, import CSV, export, remove)
 * @see specs/012-newsletter-mailing/data-model.md
 */

// Ni espace, ni virgule/point-virgule (CSV mal découpé), ni guillemet ou chevron dans l'adresse.
const EMAIL_REGEX = /^[^\s@,;<>()"]+@[^\s@,;<>()"]+\.[^\s@,;<>()"]+$/;

function isValidEmail(email: string): boolean {
  return EMAIL_REGEX.test(String(email).trim().toLowerCase());
}

export async function addSubscriber(tenantId: string, listId: string, data: { email: string; name?: string }) {
  const list = await prisma.newsletterList.findFirst({ where: { id: listId, tenantId } });
  if (!list) throw new NotFoundError(t('Liste non trouvée.'));
  if (list.type !== 'MANUAL')
    throw new BadRequestError(t("Les listes dérivées ne peuvent pas recevoir d'ajout manuel."));

  const email = data.email.trim().toLowerCase();
  if (!isValidEmail(email)) throw new BadRequestError(t('Adresse email invalide.'));

  const existing = await prisma.newsletterSubscriber.findUnique({
    where: { listId_email: { listId, email } }
  });
  if (existing) throw new ConflictError(t('Cet email est déjà inscrit à cette liste.'));

  const created = await prisma.newsletterSubscriber.create({
    data: {
      tenantId,
      listId,
      email,
      name: data.name?.trim() || null,
      status: 'ACTIVE'
    }
  });
  const { confirmationToken: _token, confirmationTokenExpiresAt: _expires, ...safe } = created;
  return safe;
}

export async function listSubscribers(
  tenantId: string,
  listId: string,
  options: { status?: string | string[]; search?: string; page?: number; limit?: number }
) {
  // La liste doit appartenir à l'agence : une liste d'une autre agence est
  // indiscernable d'une liste inexistante (même 404).
  const list = await prisma.newsletterList.findFirst({ where: { id: listId, tenantId } });
  if (!list) throw new NotFoundError(t('Liste non trouvée.'));

  const page = Math.max(1, options.page ?? 1);
  const limit = Math.min(100, Math.max(1, options.limit ?? 50));
  const skip = (page - 1) * limit;

  const statuses = (Array.isArray(options.status) ? options.status : (options.status ?? '').split(','))
    .map(value => value.trim())
    .filter(Boolean);
  const search = options.search?.trim();

  // Liste dérivée (propriétaires, locataires, contacts CRM) : aucun abonné
  // n'est stocké, on renvoie les destinataires résolus à la volée, avec la
  // même logique que l'envoi de campagne et l'export. Ils sont tous actifs.
  if (list.type !== 'MANUAL') {
    const allRecipients =
      statuses.length > 0 && !statuses.includes('ACTIVE') ? [] : await resolveRecipients(tenantId, listId);
    const needle = search?.toLowerCase();
    const recipients = needle
      ? allRecipients.filter(r =>
          [r.email, r.prenom, r.nom, [r.prenom, r.nom].filter(Boolean).join(' ')].some(value =>
            String(value ?? '')
              .toLowerCase()
              .includes(needle)
          )
        )
      : allRecipients;
    const total = recipients.length;
    const subscribers = recipients.slice(skip, skip + limit).map(r => ({
      id: `derived:${r.email.toLowerCase()}`,
      tenantId,
      listId,
      email: r.email,
      name: [r.prenom, r.nom].filter(Boolean).join(' ').trim() || null,
      status: 'ACTIVE' as const,
      subscribedAt: null,
      confirmedAt: null,
      unsubscribedAt: null,
      derived: true
    }));
    return {
      subscribers,
      pagination: { total, page, limit, totalPages: Math.ceil(total / limit) }
    };
  }

  const where: Prisma.NewsletterSubscriberWhereInput = { listId, tenantId };
  type SubscriberStatus = 'PENDING_CONFIRMATION' | 'ACTIVE' | 'UNSUBSCRIBED';
  if (statuses.length === 1) where.status = statuses[0] as SubscriberStatus;
  else if (statuses.length > 1) where.status = { in: statuses as SubscriberStatus[] };
  if (search) {
    where.OR = [
      { email: { contains: escapeLike(search), mode: 'insensitive' } },
      { name: { contains: escapeLike(search), mode: 'insensitive' } }
    ];
  }

  const [subscribers, total] = await Promise.all([
    prisma.newsletterSubscriber.findMany({
      where,
      orderBy: { subscribedAt: 'desc' },
      skip,
      take: limit
    }),
    prisma.newsletterSubscriber.count({ where })
  ]);

  return {
    // Le jeton de confirmation ne quitte jamais le serveur : qui le lit confirme l'inscription à la place de l'abonné.
    subscribers: subscribers.map(
      ({ confirmationToken: _token, confirmationTokenExpiresAt: _expires, ...rest }) => rest
    ),
    pagination: { total, page, limit, totalPages: Math.ceil(total / limit) }
  };
}

export interface ImportResult {
  accepted: number;
  rejected: number;
  duplicateCount: number;
  /** Les 100 premières erreurs seulement ; `errorCount` donne le total. */
  errors: string[];
  errorCount?: number;
}

export const IMPORT_MAX_ROWS = 5000;
export const IMPORT_MAX_ERRORS = 100;

export async function importFromCsv(tenantId: string, listId: string, buffer: Buffer): Promise<ImportResult> {
  const list = await prisma.newsletterList.findFirst({ where: { id: listId, tenantId } });
  if (!list) throw new NotFoundError(t('Liste non trouvée.'));
  if (list.type !== 'MANUAL') throw new BadRequestError(t('Les listes dérivées ne peuvent pas être importées.'));

  const result: ImportResult = { accepted: 0, rejected: 0, duplicateCount: 0, errors: [], errorCount: 0 };
  const records = parseCsvBuffer(buffer);
  if (records.length > IMPORT_MAX_ROWS) {
    throw new BadRequestError(t('Le fichier dépasse la limite de {{max}} lignes.', { max: IMPORT_MAX_ROWS }));
  }

  for (const row of records) {
    // Un fichier exporté par ImmoTopia porte l'apostrophe anti-formule : on la retire.
    const email = restoreNeutralizedText((row.email ?? '').trim()).toLowerCase();
    if (!email) {
      result.rejected++;
      result.errorCount = (result.errorCount ?? 0) + 1;
      if (result.errors.length < IMPORT_MAX_ERRORS) result.errors.push(t('Adresse e-mail manquante'));
      continue;
    }
    if (!isValidEmail(email)) {
      result.rejected++;
      result.errorCount = (result.errorCount ?? 0) + 1;
      if (result.errors.length < IMPORT_MAX_ERRORS) result.errors.push(`Email invalide: ${email}`);
      continue;
    }

    const existing = await prisma.newsletterSubscriber.findUnique({
      where: { listId_email: { listId, email } }
    });
    if (existing) {
      result.duplicateCount++;
      continue;
    }

    try {
      await prisma.newsletterSubscriber.create({
        data: { tenantId, listId, email, name: restoreNeutralizedText(row.name ?? '').trim() || null, status: 'ACTIVE' }
      });
      result.accepted++;
    } catch {
      result.rejected++;
    }
  }

  return result;
}

export async function exportToCsv(tenantId: string, listId: string): Promise<string> {
  const list = await prisma.newsletterList.findFirst({ where: { id: listId, tenantId } });
  if (!list) throw new NotFoundError(t('Liste non trouvée.'));

  const headers = ['email', 'name', 'status', 'subscribed_at', 'confirmed_at', 'unsubscribed_at'];

  if (list.type === 'MANUAL') {
    const subscribers = await prisma.newsletterSubscriber.findMany({
      where: { listId, tenantId },
      orderBy: { subscribedAt: 'asc' }
    });
    const rows = subscribers.map(s => [
      s.email,
      s.name ?? '',
      s.status,
      s.subscribedAt?.toISOString() ?? '',
      s.confirmedAt?.toISOString() ?? '',
      s.unsubscribedAt?.toISOString() ?? ''
    ]);
    return toCsvString([headers, ...rows]);
  }

  const recipients = await resolveRecipients(tenantId, listId);
  const rows = recipients.map(r => [
    r.email,
    [r.prenom, r.nom].filter(Boolean).join(' ').trim() || '',
    'DESTINATAIRE',
    '',
    '',
    ''
  ]);
  return toCsvString([headers, ...rows]);
}

/**
 * Add multiple subscribers from CRM contact IDs (for manual lists only).
 * Each contact's email (and name) is added; duplicates are skipped.
 */
export async function addSubscribersFromContactIds(
  tenantId: string,
  listId: string,
  contactIds: string[]
): Promise<{ added: number; skipped: number; errors: string[] }> {
  const list = await prisma.newsletterList.findFirst({ where: { id: listId, tenantId } });
  if (!list) throw new NotFoundError(t('Liste non trouvée.'));
  if (list.type !== 'MANUAL')
    throw new BadRequestError(t("Les listes dérivées ne peuvent pas recevoir d'ajout manuel."));

  const contacts = await prisma.crmContact.findMany({
    where: { id: { in: contactIds }, tenantId },
    select: { id: true, email: true, firstName: true, lastName: true }
  });

  const result = { added: 0, skipped: 0, errors: [] as string[] };

  for (const c of contacts) {
    const email = c.email.trim().toLowerCase();
    if (!isValidEmail(email)) {
      result.errors.push(`Email invalide pour ${c.firstName} ${c.lastName}: ${email}`);
      result.skipped++;
      continue;
    }

    const existing = await prisma.newsletterSubscriber.findUnique({
      where: { listId_email: { listId, email } }
    });
    if (existing) {
      result.skipped++;
      continue;
    }

    try {
      await prisma.newsletterSubscriber.create({
        data: {
          tenantId,
          listId,
          email,
          name: [c.firstName, c.lastName].filter(Boolean).join(' ').trim() || null,
          status: 'ACTIVE'
        }
      });
      result.added++;
    } catch {
      result.skipped++;
      result.errors.push(`Impossible d'ajouter: ${email}`);
    }
  }

  return result;
}

export async function removeSubscriber(tenantId: string, subscriberId: string) {
  const sub = await prisma.newsletterSubscriber.findFirst({
    where: { id: subscriberId, tenantId },
    include: { list: true }
  });
  if (!sub) throw new NotFoundError(t('Abonné non trouvé.'));
  if (sub.list.type !== 'MANUAL') throw new BadRequestError(t("Impossible de retirer un abonné d'une liste dérivée."));

  await prisma.newsletterSubscriber.delete({ where: { id: subscriberId, tenantId } });
  return { success: true };
}

const CONFIRMATION_TOKEN_EXPIRY_DAYS = 7;

export function generateConfirmationToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

function getBaseUrl(): string {
  return env.FRONTEND_URL || env.CLIENT_URL || 'http://localhost:3000';
}

export interface SubscribePublicInput {
  listToken?: string;
  listId?: string;
  email: string;
  name?: string;
}

export interface SubscribePublicResult {
  success: boolean;
  message: string;
  pendingConfirmation?: boolean;
}

/** Même corps dans tous les cas (adresse active, en attente ou nouvelle). */
function neutralSubscribeResult(): SubscribePublicResult {
  return {
    success: true,
    message: t('Si cette adresse est valide, un e-mail de confirmation vous a été envoyé.'),
    pendingConfirmation: true
  };
}

/**
 * Inscription publique à une newsletter (double opt-in).
 * Utilise listToken (public_subscribe_token) ou listId pour identifier la liste.
 */
export async function subscribePublic(input: SubscribePublicInput): Promise<SubscribePublicResult> {
  let list;
  if (input.listToken) {
    list = await prisma.newsletterList.findFirst({
      where: { publicSubscribeToken: input.listToken, type: 'MANUAL' }
    });
  } else if (input.listId) {
    list = await prisma.newsletterList.findFirst({
      where: { id: input.listId, type: 'MANUAL' }
    });
  }
  if (!list) {
    return { success: false, message: t('Liste non trouvée ou non accessible.') };
  }
  if (!list.publicSubscribeToken) {
    return { success: false, message: t("Cette liste n'accepte pas les inscriptions publiques.") };
  }

  const email = input.email.trim().toLowerCase();
  if (!isValidEmail(email)) {
    return { success: false, message: t('Adresse email invalide.') };
  }

  const existing = await prisma.newsletterSubscriber.findUnique({
    where: { listId_email: { listId: list.id, email } }
  });
  if (existing) {
    // ACTIVE / PENDING : rien à envoyer, mais la réponse reste identique (pas d'oracle d'inscription).
    const pendingExpired =
      existing.status === 'PENDING_CONFIRMATION' &&
      (!existing.confirmationToken ||
        (existing.confirmationTokenExpiresAt != null && existing.confirmationTokenExpiresAt < new Date()));
    if (existing.status === 'ACTIVE' || (existing.status === 'PENDING_CONFIRMATION' && !pendingExpired)) {
      return neutralSubscribeResult();
    }
    // Lien expiré : sans nouveau jeton l'adresse resterait bloquée (la page de confirmation invite
    // pourtant à se réinscrire). Un lien encore valide n'est pas renvoyé (pas d'envoi en rafale).
    if (existing.status === 'UNSUBSCRIBED' || pendingExpired) {
      // Ré-inscription : on met à jour au lieu de créer
      const token = generateConfirmationToken();
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + CONFIRMATION_TOKEN_EXPIRY_DAYS);
      await prisma.newsletterSubscriber.update({
        where: { id: existing.id },
        data: {
          status: 'PENDING_CONFIRMATION',
          confirmationToken: token,
          confirmationTokenExpiresAt: expiresAt,
          subscribedAt: new Date(),
          confirmedAt: null,
          unsubscribedAt: null,
          name: input.name?.trim() || existing.name
        }
      });
      sendConfirmationEmailDetached(email, token, input.name);
      return neutralSubscribeResult();
    }
  }

  const token = generateConfirmationToken();
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + CONFIRMATION_TOKEN_EXPIRY_DAYS);

  await prisma.newsletterSubscriber.create({
    data: {
      tenantId: list.tenantId,
      listId: list.id,
      email,
      name: input.name?.trim() || null,
      status: 'PENDING_CONFIRMATION',
      confirmationToken: token,
      confirmationTokenExpiresAt: expiresAt
    }
  });

  sendConfirmationEmailDetached(email, token, input.name);
  return neutralSubscribeResult();
}

/**
 * Envoi détaché (même motif que `sendDetached` d'auth-service) : la réponse
 * publique n'attend jamais le serveur d'e-mails, donc son délai ne distingue
 * pas une adresse inconnue d'une adresse déjà inscrite. Un échec est journalisé
 * sans l'adresse, jamais exposé.
 */
function sendConfirmationEmailDetached(to: string, token: string, name?: string): void {
  let pending: Promise<unknown>;
  try {
    pending = Promise.resolve(sendConfirmationEmail(to, token, name));
  } catch (error) {
    pending = Promise.reject(error);
  }
  void pending.catch(error => {
    logger.error('Newsletter confirmation email failed', {
      errorName: error instanceof Error ? error.name : 'UnknownError'
    });
  });
}

async function sendConfirmationEmail(to: string, token: string, name?: string): Promise<boolean> {
  // Toute valeur du gabarit est échappée : le prénom vient d'un formulaire public
  // (hameçonnage depuis notre domaine), l'URL est échappée par principe.
  const confirmUrl = escapeHtml(`${getBaseUrl()}/newsletter/confirm?token=${encodeURIComponent(token)}`);
  const prenom = escapeHtml(name?.trim().split(/\s+/)[0] || 'Cher abonné');
  const result = await emailService.sendEmail({
    to,
    subject: 'Confirmez votre inscription à notre newsletter',
    html: `
      <p>Bonjour ${prenom},</p>
      <p>Vous avez demandé à vous inscrire à notre newsletter. Pour confirmer votre inscription, cliquez sur le lien ci-dessous :</p>
      <p><a href="${confirmUrl}">${confirmUrl}</a></p>
      <p>Ce lien expire sous 7 jours.</p>
      <p>Si vous n'êtes pas à l'origine de cette demande, ignorez cet email.</p>
      <p>— L'équipe ImmoTopia</p>
    `
  });
  if (result?.sent === false) {
    // Adresse refusée (FRI-08) : la réponse publique reste identique (pas d'énumération), l'échec est journalisé.
    logger.warn('Newsletter confirmation email not sent', { reason: result.reason });
    return false;
  }
  return true;
}

export async function confirmSubscription(token: string) {
  const sub = await prisma.newsletterSubscriber.findFirst({
    where: { confirmationToken: token }
  });
  if (!sub) return { success: false, alreadyActive: false };
  // Idempotent : un second clic (ou un antivirus de messagerie qui ouvre le lien avant le
  // destinataire) retrouve l'abonné actif, il ne doit pas voir « lien invalide ». Le jeton
  // reste donc en base après confirmation.
  if (sub.status === 'ACTIVE') return { success: true, alreadyActive: true };
  // Un abonné désinscrit ne se réactive jamais par un ancien lien de confirmation.
  if (sub.status !== 'PENDING_CONFIRMATION') return { success: false, alreadyActive: false };
  if (sub.confirmationTokenExpiresAt && sub.confirmationTokenExpiresAt < new Date()) {
    return { success: false, alreadyActive: false };
  }

  await prisma.newsletterSubscriber.update({
    where: { id: sub.id },
    data: { status: 'ACTIVE', confirmedAt: new Date() }
  });
  return { success: true, alreadyActive: false };
}

type DerivedListType = 'FROM_OWNERS' | 'FROM_RENTERS' | 'FROM_CRM_CONTACTS';
const DERIVED_LIST_TYPES: DerivedListType[] = ['FROM_OWNERS', 'FROM_RENTERS', 'FROM_CRM_CONTACTS'];

/**
 * Listes dérivées (CRM, propriétaires, locataires) : pas de NewsletterSubscriber, le
 * consentement vit sur la fiche. On le retire par e-mail, dans l'agence du destinataire
 * uniquement. Renvoie le nombre de fiches trouvées (consentement déjà retiré compris).
 */
async function withdrawDerivedConsent(
  tx: Pick<typeof prisma, 'crmContact' | 'tenantClient'>,
  tenantId: string,
  email: string,
  listTypes: DerivedListType[]
): Promise<number> {
  const emailFilter = { equals: email, mode: 'insensitive' as const };
  let found = 0;
  for (const listType of listTypes) {
    if (listType === 'FROM_CRM_CONTACTS') {
      const where = { tenantId, email: emailFilter };
      found += await tx.crmContact.count({ where });
      await tx.crmContact.updateMany({ where: { ...where, consentEmail: true }, data: { consentEmail: false } });
    } else {
      const clientType = listType === 'FROM_OWNERS' ? 'OWNER' : 'RENTER';
      const where = { tenantId, clientType, user: { email: emailFilter } } as const;
      found += await tx.tenantClient.count({ where });
      await tx.tenantClient.updateMany({
        where: { ...where, newsletterConsent: true },
        data: { newsletterConsent: false }
      });
    }
  }
  return found;
}

export async function unsubscribeByToken(token: string, unsubscribeAll = false) {
  const recipient = await prisma.newsletterCampaignRecipient.findFirst({
    where: { unsubscribeToken: token },
    include: { subscriber: true, campaign: { select: { list: { select: { type: true } } } } }
  });

  if (!recipient) return { success: false };

  if (recipient.subscriberId && recipient.subscriber) {
    if (unsubscribeAll) {
      await prisma.newsletterSubscriber.updateMany({
        where: {
          tenantId: recipient.tenantId,
          email: recipient.subscriber.email
        },
        data: { status: 'UNSUBSCRIBED', unsubscribedAt: new Date() }
      });
    } else {
      await prisma.newsletterSubscriber.update({
        where: { id: recipient.subscriberId!, tenantId: recipient.tenantId },
        data: { status: 'UNSUBSCRIBED', unsubscribedAt: new Date() }
      });
    }
    return { success: true };
  }

  // Destinataire d'une liste dérivée : retirer le consentement à la source, sinon la
  // campagne suivante repartirait alors que la page annonce « désabonné ».
  const listType = recipient.campaign?.list?.type as string | undefined;
  const isDerived = (DERIVED_LIST_TYPES as string[]).includes(listType ?? '');
  const listTypes = unsubscribeAll || !isDerived ? DERIVED_LIST_TYPES : [listType as DerivedListType];
  const found = await prisma.$transaction(tx =>
    withdrawDerivedConsent(tx, recipient.tenantId, recipient.email, listTypes)
  );
  if (found === 0) {
    throw new NotFoundError(t("Aucun consentement n'a été trouvé pour cette adresse. Contactez l'agence."));
  }
  return { success: true };
}
