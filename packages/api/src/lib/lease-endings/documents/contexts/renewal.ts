import { BadRequestError } from '../../../../middleware/error-middleware';
import { prisma } from '../../../../utils/database';
import { addDaysUtc, addMonthsUtc, diffDaysUtc, startOfUtcDay } from '../../term-dates';
import { assertSourceOfLease, formatDay, formatMoney, requireSourceId, toNumber } from '../context-helpers';
import type { LeaseEndingDocumentSource } from '../generate';
import type {
  FamilyContextArgs,
  FamilyContextBuilder,
  FamilyContextResult,
  LeaseBaseRow,
  LeaseEndingBase
} from '../types';

/**
 * Famille « renewal » (spec 053, partie G) : avis d'échéance, demande d'instruction au
 * propriétaire, proposition de renouvellement, avenant de renouvellement, avenant enregistré.
 * Les variables produites sont listées en tête de `lease-ending-content/renewal.ts`.
 */

type Values = Record<string, any>;
type Amount = number | string | { toString(): string } | null | undefined;

const PLURAL = (n: number, word: string): string => `${n} ${word}${Math.abs(n) > 1 ? 's' : ''}`;

// ---------------------------------------------------------------- échéance (pur)

/** Phrase sur le terme du bail, à la suite de « …, conclu avec X, ». */
export function termSentence(end: Date | null): string {
  return end
    ? `arrive à échéance le ${formatDay(end)}.`
    : 'est conclu pour une durée indéterminée : il ne comporte pas de date d’échéance.';
}

/** Jours restants avant le terme, en phrase (jamais vide). */
export function remainingDaysSentence(end: Date | null, now: Date): string {
  if (!end) return 'Aucune échéance n’est à venir : le présent document est établi à titre d’information.';
  const days = diffDaysUtc(end, now);
  if (days > 0) return `Il reste ${PLURAL(days, 'jour')} avant ce terme.`;
  if (days === 0) return 'Ce terme est atteint aujourd’hui.';
  return `Ce terme est dépassé depuis ${PLURAL(-days, 'jour')}.`;
}

/** Date limite de notification d'un préavis de `months` mois pour un terme donné. */
export function noticeLimit(end: Date, months: number): Date {
  return addMonthsUtc(end, -months);
}

function habitationRegime(lease: LeaseBaseRow, end: Date): string {
  const term = lease.renewal_term_months ? ` pour une durée de ${lease.renewal_term_months} mois` : '';
  switch (lease.renewal_mode) {
    case 'TACIT':
      return `Votre bail prévoit sa reconduction tacite. À son terme, il est reconduit aux mêmes conditions${term}, conformément à l’article 439 du Code de la construction et de l’habitat, sauf congé motivé notifié à temps. Aucune démarche de votre part n’est nécessaire pour cette reconduction.`;
    case 'EXPRESS_AGREEMENT':
      return `Votre bail prévoit un renouvellement par accord exprès des parties : rien n’est automatique. Pour poursuivre la location après le ${formatDay(end)}, un accord écrit doit être conclu. Nous vous ferons une proposition et vous invitons à nous faire connaître votre souhait.`;
    case 'NON_RENEWABLE':
      return 'Votre bail comporte une clause excluant son renouvellement. En matière d’habitation, la loi reconduit pourtant le bail à son terme malgré cette clause (article 439 du Code de la construction et de l’habitat) : seul un congé motivé, notifié à temps par le bailleur, permet d’y mettre fin. Nous vous tiendrons informé de toute décision du bailleur.';
    default:
      return 'Le mode de reconduction de votre bail n’est pas précisé dans notre dossier : la situation à l’échéance est à confirmer. L’agence reviendra vers vous dès qu’elle l’aura établie.';
  }
}

function professionalRegime(lease: LeaseBaseRow, end: Date): string {
  const demand = formatDay(noticeLimit(end, 3));
  switch (lease.renewal_mode) {
    case 'TACIT':
      return 'Votre bail prévoit sa reconduction tacite à l’échéance, aux conditions prévues au contrat. Aucune démarche de votre part n’est nécessaire pour cette reconduction.';
    case 'EXPRESS_AGREEMENT':
      return `Votre bail prévoit un renouvellement par accord exprès des parties : rien n’est automatique. Pour poursuivre l’occupation après le ${formatDay(end)}, un accord écrit doit être conclu. Nous vous ferons une proposition et vous invitons à nous faire connaître votre souhait.`;
    case 'NON_RENEWABLE':
      return `Pour un bail professionnel à durée déterminée, il appartient au preneur de demander le renouvellement au plus tard trois mois avant l’expiration, soit avant le ${demand}, à défaut de quoi il est déchu de ce droit (article 124 de l’Acte uniforme relatif au droit commercial général). Votre bail est présenté comme non renouvelable : la situation est à confirmer avec nous.`;
    default:
      return `Le mode de reconduction de votre bail n’est pas précisé dans notre dossier : la situation à l’échéance est à confirmer. Pour mémoire, le preneur d’un bail professionnel qui souhaite son renouvellement doit le demander au plus tard trois mois avant l’expiration, soit avant le ${demand} (article 124 de l’Acte uniforme relatif au droit commercial général).`;
  }
}

/** Texte « ce que prévoit le bail » selon le mode de reconduction et le type de bail. */
export function regimeSentence(base: LeaseEndingBase): string {
  const end = base.lease.end_date;
  if (!end) {
    return 'Un bail à durée indéterminée ne se renouvelle pas : il se poursuit jusqu’à ce que l’une des parties y mette fin par un congé ou un préavis donné dans les formes légales.';
  }
  return base.isProfessional ? professionalRegime(base.lease, end) : habitationRegime(base.lease, end);
}

/** Texte sur les préavis, avec les dates limites quand le bail a un terme. */
export function noticeSentence(base: LeaseEndingBase, now: Date): string {
  const { landlord, tenant } = base.noticeMonths;
  const head = `Le préavis est de ${landlord} mois pour le bailleur et de ${tenant} mois pour le locataire.`;
  const end = base.lease.end_date;
  if (!end) return head;
  const limit = noticeLimit(end, tenant);
  const tail =
    diffDaysUtc(limit, now) >= 0
      ? `Si vous souhaitez quitter les lieux au terme du bail, votre préavis doit nous être notifié par écrit au plus tard le ${formatDay(limit)}.`
      : `La date du ${formatDay(limit)}, qui permettait de quitter les lieux au terme du bail, est dépassée : tout préavis courra désormais à compter de sa notification.`;
  return `${head} ${tail}`;
}

function leaseEndNoticeValues(base: LeaseEndingBase, now: Date): Values {
  return {
    ECHEANCE_TERME_TEXTE: termSentence(base.lease.end_date),
    ECHEANCE_DELAI_TEXTE: remainingDaysSentence(base.lease.end_date, now),
    ECHEANCE_REGIME_TEXTE: regimeSentence(base),
    ECHEANCE_PREAVIS_TEXTE: noticeSentence(base, now)
  };
}

// ---------------------------------------------------------------- instruction du propriétaire

const INSTRUCTION_LABEL: Record<string, string> = {
  RENEW: 'renouveler le bail',
  REPOSSESS: 'reprendre le bien',
  AGENCY_DECIDES: 'laisser l’agence décider'
};

interface OwnerInstructionRow {
  owner_instruction: string | null;
  owner_instruction_end_date: Date | null;
  owner_instruction_at: Date | null;
  owner_instruction_note: string | null;
}

/** Rappel de l'instruction déjà enregistrée, ou constat qu'il n'y en a pas. */
export function recordedInstructionSentence(row: OwnerInstructionRow | null, end: Date | null): string {
  if (!row?.owner_instruction) return 'Aucune instruction de votre part n’est enregistrée à ce jour.';
  const label = INSTRUCTION_LABEL[row.owner_instruction] ?? row.owner_instruction;
  const on = row.owner_instruction_at ? ` du ${formatDay(row.owner_instruction_at)}` : '';
  const forTerm = row.owner_instruction_end_date
    ? ` pour le terme du ${formatDay(row.owner_instruction_end_date)}`
    : '';
  const note = row.owner_instruction_note?.trim() ? ` Votre remarque : « ${row.owner_instruction_note.trim()} ».` : '';
  const stale =
    row.owner_instruction_end_date && (!end || formatDay(row.owner_instruction_end_date) !== formatDay(end))
      ? ' Cette instruction ne porte pas sur l’échéance actuelle : nous vous remercions de la confirmer ou de la modifier.'
      : ' Nous vous remercions de la confirmer ou de la modifier.';
  return `Votre instruction${on} est enregistrée : ${label}${forTerm}.${note}${stale}`;
}

/** Date limite de réponse : terme moins préavis du bailleur ; « dès que possible » si passée ou sans terme. */
export function responseDeadlineSentence(base: LeaseEndingBase, now: Date): string {
  const end = base.lease.end_date;
  const asap = 'Nous vous remercions de nous répondre dès que possible.';
  if (!end) return asap;
  const limit = noticeLimit(end, base.noticeMonths.landlord);
  if (diffDaysUtc(limit, now) < 0) {
    return `La date limite pour notifier un congé au locataire (le ${formatDay(limit)}) est dépassée. ${asap}`;
  }
  return `Nous vous remercions de nous répondre au plus tard le ${formatDay(limit)}, date limite pour notifier un congé au locataire dans le respect du préavis de ${base.noticeMonths.landlord} mois.`;
}

async function ownerInstructionValues(base: LeaseEndingBase, now: Date): Promise<Values> {
  const row = (await prisma.rentalLease.findFirst({
    where: { id: base.leaseId, tenant_id: base.tenantId },
    select: {
      owner_instruction: true,
      owner_instruction_end_date: true,
      owner_instruction_at: true,
      owner_instruction_note: true
    }
  })) as OwnerInstructionRow | null;
  return {
    ...leaseEndNoticeValues(base, now),
    INSTRUCTION_ENREGISTREE_TEXTE: recordedInstructionSentence(row, base.lease.end_date),
    DATE_LIMITE_REPONSE_TEXTE: responseDeadlineSentence(base, now)
  };
}

// ---------------------------------------------------------------- proposition de renouvellement

function parseProposedRent(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null;
  const amount = typeof value === 'number' ? value : Number(String(value).replace(/\s/g, '').replace(',', '.'));
  if (!Number.isFinite(amount) || amount <= 0)
    throw new BadRequestError('Le loyer proposé doit être un montant positif.');
  return amount;
}

function parseProposedTerm(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new BadRequestError('La durée proposée doit être un nombre entier de mois, supérieur à zéro.');
  }
  return value;
}

/** Cadre légal de la proposition, selon le régime du bail. */
export function proposalFrame(base: LeaseEndingBase, termMonths: number | null): string {
  if (!base.isProfessional) {
    return 'Conformément à l’article 439 du Code de la construction et de l’habitat, le bail arrivé à son terme est renouvelé aux mêmes conditions au profit du locataire de bonne foi. La présente proposition porte sur les conditions du renouvellement : toute modification du bail suppose votre accord.';
  }
  const short =
    termMonths !== null && termMonths < 36
      ? ' La durée proposée étant inférieure à trois ans, elle ne vaut qu’avec votre accord écrit.'
      : '';
  return `Pour un bail professionnel, le droit au renouvellement est acquis après deux ans d’exploitation, et le bail renouvelé l’est pour trois ans au moins (article 123 de l’Acte uniforme relatif au droit commercial général).${short}`;
}

function proposalReply(end: Date | null, now: Date): string {
  if (end && diffDaysUtc(end, now) > 0) {
    return `Nous vous remercions de nous faire connaître votre réponse par écrit avant l’échéance du bail, le ${formatDay(end)}.`;
  }
  return 'Nous vous remercions de nous faire connaître votre réponse par écrit dans les meilleurs délais.';
}

function proposalPeriod(end: Date | null, months: number): string {
  const duration = `pour une durée de ${months} mois`;
  return end
    ? `${duration} à compter du ${formatDay(addDaysUtc(end, 1))}, au loyer indiqué ci-dessous.`
    : `${duration} à compter de la date convenue entre les parties, au loyer indiqué ci-dessous.`;
}

export function renewalProposalValues(base: LeaseEndingBase, source: LeaseEndingDocumentSource, now: Date): Values {
  const rent = parseProposedRent(source.extra?.proposedRent);
  const term = parseProposedTerm(source.extra?.proposedTermMonths);
  const { lease } = base;
  const currentRent = toNumber(lease.rent_amount as Amount);
  const months = term ?? lease.renewal_term_months ?? lease.duration_months;
  const rentUnchanged = rent === null || rent === currentRent;
  return {
    PROPOSITION_LOYER: formatMoney(rent ?? (lease.rent_amount as Amount), base.currency),
    PROPOSITION_LOYER_ORIGINE:
      rent === null
        ? 'Loyer actuel repris du bail'
        : rentUnchanged
          ? 'Loyer proposé, identique au loyer actuel'
          : 'Loyer proposé par le bailleur',
    PROPOSITION_DUREE: months ? `${months} mois` : 'À convenir entre les parties',
    PROPOSITION_DUREE_ORIGINE:
      term !== null
        ? 'Durée proposée par le bailleur'
        : months
          ? 'Durée de reconduction reprise du bail'
          : 'Non précisée au bail',
    PROPOSITION_PERIODE_TEXTE: months
      ? proposalPeriod(lease.end_date, months)
      : 'pour une durée à convenir entre les parties, au loyer indiqué ci-dessous.',
    PROPOSITION_CADRE_TEXTE: proposalFrame(base, months ?? null),
    PROPOSITION_REPONSE_TEXTE: proposalReply(lease.end_date, now)
  };
}

// ---------------------------------------------------------------- avenants

interface EventRow {
  id: string;
  leaseId: string;
  type: string;
  effectiveDate: Date;
  previousRent: Amount;
  newRent: Amount;
  previousCharges: Amount;
  newCharges: Amount;
  previousEndDate: Date | null;
  newEndDate: Date | null;
  summary: string | null;
}

const EVENT_SELECT = {
  id: true,
  leaseId: true,
  type: true,
  effectiveDate: true,
  previousRent: true,
  newRent: true,
  previousCharges: true,
  newCharges: true,
  previousEndDate: true,
  newEndDate: true,
  summary: true
} as const;

const EVENT_WRONG_TYPE: Record<string, string> = {
  RENEWAL: 'L’événement indiqué n’est pas un renouvellement.',
  AMENDMENT: 'L’événement indiqué n’est pas un avenant.'
};

async function loadEvent(
  base: LeaseEndingBase,
  source: LeaseEndingDocumentSource,
  type: 'RENEWAL' | 'AMENDMENT'
): Promise<EventRow> {
  const noun = type === 'RENEWAL' ? 'le renouvellement' : 'l’avenant';
  const id = requireSourceId(source.leaseEventId, `Précisez ${noun} concerné (événement du bail).`);
  const row = (await prisma.leaseEvent.findFirst({
    where: { id, tenantId: base.tenantId },
    select: EVENT_SELECT
  })) as EventRow | null;
  const found = assertSourceOfLease(row, base.leaseId, {
    notFound: 'Événement du bail introuvable.',
    otherLease: 'Cet événement appartient à un autre bail.'
  });
  if (found.type !== type) throw new BadRequestError(EVENT_WRONG_TYPE[type]);
  return found;
}

function moneySentence(label: string, previous: Amount, next: Amount, currency: string): string {
  const prev = previous === null || previous === undefined ? null : toNumber(previous);
  const nxt = next === null || next === undefined ? null : toNumber(next);
  if (nxt === null) return `${label} est inchangé.`;
  if (prev === null) return `${label} est fixé à ${formatMoney(nxt, currency)}.`;
  if (prev === nxt) return `${label} est maintenu à ${formatMoney(nxt, currency)}.`;
  return `${label} est porté de ${formatMoney(prev, currency)} à ${formatMoney(nxt, currency)}.`;
}

/** Phrases sur le loyer et les charges portées par un événement. */
export function eventMoneySentences(event: EventRow, currency: string): { rent: string; charges: string } {
  return {
    rent: moneySentence('Le loyer mensuel', event.previousRent, event.newRent, currency),
    charges: moneySentence('Le montant des charges', event.previousCharges, event.newCharges, currency)
  };
}

/** Phrase sur la durée d'un renouvellement. */
export function renewalDurationSentence(event: EventRow): string {
  const from = `à compter du ${formatDay(event.effectiveDate)}`;
  const before = event.previousEndDate ? ` Le bail arrivait à échéance le ${formatDay(event.previousEndDate)}.` : '';
  if (!event.newEndDate)
    return `Les parties conviennent de renouveler le bail ${from}, pour la durée qu’elles ont arrêtée.${before}`;
  return `Les parties conviennent de renouveler le bail ${from}, jusqu’au ${formatDay(event.newEndDate)}.${before}`;
}

/** Effets d'un avenant enregistré sur le loyer, les charges et le terme. */
export function amendmentEffectsSentence(event: EventRow, currency: string): string {
  const parts: string[] = [];
  const { rent, charges } = eventMoneySentences(event, currency);
  if (event.newRent !== null && event.newRent !== undefined) parts.push(rent);
  if (event.newCharges !== null && event.newCharges !== undefined) parts.push(charges);
  if (event.newEndDate) parts.push(`La date de fin du bail est fixée au ${formatDay(event.newEndDate)}.`);
  return parts.length ? parts.join(' ') : 'Cet avenant ne modifie ni le loyer, ni les charges, ni la durée du bail.';
}

const OBJECT_FALLBACK = 'Modification du bail convenue entre les parties, dont le détail figure au dossier du bail.';

async function renewalAddendumResult(
  base: LeaseEndingBase,
  source: LeaseEndingDocumentSource
): Promise<FamilyContextResult> {
  const event = await loadEvent(base, source, 'RENEWAL');
  const money = eventMoneySentences(event, base.currency);
  return {
    values: {
      AVENANT_DATE_EFFET: formatDay(event.effectiveDate),
      AVENANT_OBJET: event.summary?.trim() || 'Renouvellement du bail.',
      AVENANT_DUREE_TEXTE: renewalDurationSentence(event),
      AVENANT_LOYER_TEXTE: money.rent,
      AVENANT_CHARGES_TEXTE: money.charges
    },
    metadata: { leaseEventId: event.id }
  };
}

async function amendmentResult(base: LeaseEndingBase, source: LeaseEndingDocumentSource): Promise<FamilyContextResult> {
  const event = await loadEvent(base, source, 'AMENDMENT');
  return {
    values: {
      AVENANT_DATE_EFFET: formatDay(event.effectiveDate),
      AVENANT_OBJET: event.summary?.trim() || OBJECT_FALLBACK,
      AVENANT_EFFETS_TEXTE: amendmentEffectsSentence(event, base.currency)
    },
    metadata: { leaseEventId: event.id }
  };
}

// ---------------------------------------------------------------- point d'entrée

export const buildRenewalContext: FamilyContextBuilder = async ({
  docType,
  base,
  source
}: FamilyContextArgs): Promise<FamilyContextResult> => {
  const now = startOfUtcDay(new Date());
  switch (docType) {
    case 'LEASE_END_NOTICE':
      return { values: leaseEndNoticeValues(base, now) };
    case 'OWNER_END_INSTRUCTION_REQUEST':
      return { values: await ownerInstructionValues(base, now) };
    case 'RENEWAL_PROPOSAL':
      return { values: renewalProposalValues(base, source, now) };
    case 'RENEWAL_ADDENDUM':
      return renewalAddendumResult(base, source);
    case 'LEASE_AMENDMENT':
      return amendmentResult(base, source);
    default:
      throw new BadRequestError(`Ce type de document n’appartient pas à la famille du renouvellement (${docType}).`);
  }
};
