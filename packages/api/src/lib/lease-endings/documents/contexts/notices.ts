import { BadRequestError } from '../../../../middleware/error-middleware';
import { prisma } from '../../../../utils/database';
import { computeLeaseClaim } from '../claim';
import { assertSourceOfLease, formatDay, formatMoney, orDash, requireSourceId } from '../context-helpers';
import type { FamilyContextArgs, FamilyContextBuilder, FamilyContextResult, LeaseEndingBase } from '../types';

/**
 * Famille « notices » (spec 053, partie G) : congé pour reprise (5), notification de
 * non-renouvellement (6), accusé de réception du préavis (7), réponse à la demande de
 * renouvellement (8), lettre de demande de résiliation (15).
 *
 * Les sources sont des congés (`LeaseNotice`) ou, pour la lettre de résiliation, un dossier
 * contentieux. Toute lecture est filtrée par agence ET par bail ; une source d'une autre
 * agence ou inconnue donne 404, une source d'un autre bail ou du mauvais type donne 400.
 * Les phrases qui dépendent du régime, du mode de notification ou du motif sont calculées ici.
 */

interface NoticeRow {
  id: string;
  leaseId: string;
  kind: string;
  reason: string | null;
  reasonDetails: string | null;
  beneficiaryName: string | null;
  beneficiaryRelationship: string | null;
  deliveryMethod: string | null;
  sentAt: Date | null;
  receivedAt: Date | null;
  requestedEffectiveDate: Date | null;
  effectiveDate: Date | null;
  contestationDeadline: Date | null;
  occupyByDate: Date | null;
  notifiedAt: Date | null;
  proposedRent: unknown;
  proposedTermMonths: number | null;
  respondsToNoticeId: string | null;
}

const NOTICE_SELECT = {
  id: true,
  leaseId: true,
  kind: true,
  reason: true,
  reasonDetails: true,
  beneficiaryName: true,
  beneficiaryRelationship: true,
  deliveryMethod: true,
  sentAt: true,
  receivedAt: true,
  requestedEffectiveDate: true,
  effectiveDate: true,
  contestationDeadline: true,
  occupyByDate: true,
  notifiedAt: true,
  proposedRent: true,
  proposedTermMonths: true,
  respondsToNoticeId: true
} as const;

const NOTICE_MESSAGES = { notFound: 'Congé introuvable.', otherLease: 'Ce congé concerne un autre bail.' };

/** Congé de l'agence et du bail (404 si absent ou d'une autre agence, 400 si d'un autre bail). */
async function loadNotice(base: LeaseEndingBase, noticeId: string): Promise<NoticeRow> {
  const row = (await prisma.leaseNotice.findFirst({
    where: { id: noticeId, tenantId: base.tenantId },
    select: NOTICE_SELECT
  })) as NoticeRow | null;
  return assertSourceOfLease(row, base.leaseId, NOTICE_MESSAGES);
}

async function requireNotice(args: FamilyContextArgs, message: string): Promise<NoticeRow> {
  return loadNotice(args.base, requireSourceId(args.source.noticeId, message));
}

// ---------------------------------------------------------------- phrases communes

const DELIVERY_PHRASE: Record<string, string> = {
  BAILIFF: 'par acte de commissaire de justice',
  HAND_DELIVERY_RECEIPT: 'par remise en main propre contre décharge',
  REGISTERED_LETTER: 'par lettre recommandée avec accusé de réception',
  ACCEPTED_EMAIL: 'par courriel, mode accepté par les parties',
  PORTAL: 'par mise à disposition sur le portail de l’agence'
};

const deliveryPhrase = (method: string | null): string =>
  (method && DELIVERY_PHRASE[method]) || 'selon les modalités consignées au dossier';

/** Décharge (remise en main propre) ou date de réception consignée : jamais vide. */
function receiptLine(notice: NoticeRow): string {
  if (notice.deliveryMethod === 'HAND_DELIVERY_RECEIPT') {
    return 'Décharge : le locataire reconnaît avoir reçu en main propre le présent document, le ____ / ____ / ________. Lu et approuvé. Signature du locataire : ____________________';
  }
  if (notice.receivedAt) return `Date de réception consignée au dossier : ${formatDay(notice.receivedAt)}.`;
  return 'La date de réception est celle de l’accusé de réception, de l’acte du commissaire de justice ou du courriel accepté.';
}

/** Date de notification : envoi, sinon réception. */
const notificationDay = (notice: NoticeRow): string => formatDay(notice.sentAt ?? notice.receivedAt);

/** Date d'effet : retenue, sinon demandée. */
const effectiveDay = (notice: NoticeRow): string => formatDay(notice.effectiveDate ?? notice.requestedEffectiveDate);

function addMonths(date: Date, months: number): Date {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(date.getUTCDate(), lastDay)));
}

const details = (notice: NoticeRow): string | null => notice.reasonDetails?.trim() || null;

// ---------------------------------------------------------------- 5 : congé pour reprise

async function repossessionNotice(args: FamilyContextArgs): Promise<FamilyContextResult> {
  const notice = await requireNotice(args, 'Indiquez le congé à l’origine du congé pour reprise.');
  if (notice.kind !== 'LANDLORD_NOTICE' || notice.reason !== 'REPOSSESSION_FOR_OCCUPATION') {
    throw new BadRequestError('Ce congé n’est pas un congé du bailleur pour reprise du logement.');
  }
  if (args.base.isProfessional) {
    throw new BadRequestError(
      'Le congé pour reprise vise un bail d’habitation ; utilisez la notification de non-renouvellement motivée.'
    );
  }
  const method = notice.deliveryMethod;
  const regular = method === 'BAILIFF' || method === 'HAND_DELIVERY_RECEIPT';
  const detail = details(notice);
  return {
    values: {
      CONGE_MOTIF_PHRASE: `Le bailleur reprend le logement pour l’occuper ou le faire occuper par le bénéficiaire désigné ci-dessous.${detail ? ` Précisions : ${detail}.` : ''}`,
      CONGE_BENEFICIAIRE: orDash(notice.beneficiaryName),
      CONGE_LIEN: orDash(notice.beneficiaryRelationship),
      CONGE_DATE_EFFET: effectiveDay(notice),
      CONGE_DATE_NOTIFICATION: notificationDay(notice),
      CONGE_MODE_PHRASE: `Le présent congé vous est notifié ${deliveryPhrase(method)}.`,
      CONGE_FORME_PRECISION: regular
        ? 'Cette forme est conforme à l’article 442, qui prévoit la notification par acte de commissaire de justice ou par remise contre décharge.'
        : 'L’article 442 prévoit la notification par acte de commissaire de justice ou par remise contre décharge ; le mode retenu étant différent, il est recommandé de le doubler de l’une de ces deux formes.',
      CONGE_OCCUPATION_DELAI: notice.occupyByDate
        ? `dans les trois mois de la reprise, soit au plus tard le ${formatDay(notice.occupyByDate)}`
        : 'dans les trois mois suivant la date de reprise',
      CONGE_DECHARGE: receiptLine(notice)
    },
    links: { noticeId: notice.id }
  };
}

// ---------------------------------------------------------------- 6 : non-renouvellement

interface Ground {
  label: string;
  basis: string;
}

const HAB_BASIS_ALL =
  'Le bailleur ne peut s’opposer à la reconduction du bail que dans les cas prévus par l’article 439 : reprise du logement, manquement du locataire à ses obligations, autre motif grave et légitime.';

const HAB_GROUNDS: Record<string, Ground> = {
  REPOSSESSION_FOR_OCCUPATION: {
    label:
      'reprise du logement par le bailleur pour lui-même, un ascendant, un descendant ou un allié jusqu’au troisième degré',
    basis: 'Ce motif figure parmi les cas où l’article 439 permet au bailleur de s’opposer à la reconduction du bail.'
  },
  TENANT_BREACH: {
    label: 'manquement du locataire à ses obligations',
    basis: 'Ce motif figure parmi les cas où l’article 439 permet au bailleur de s’opposer à la reconduction du bail.'
  },
  UNPAID_RENT: {
    label: 'manquement du locataire à ses obligations (loyers impayés)',
    basis: 'Ce motif figure parmi les cas où l’article 439 permet au bailleur de s’opposer à la reconduction du bail.'
  },
  SERIOUS_LEGITIMATE_REASON: {
    label: 'motif grave et légitime',
    basis: 'Ce motif figure parmi les cas où l’article 439 permet au bailleur de s’opposer à la reconduction du bail.'
  }
};

const PRO_BASIS_127 =
  'L’article 127 de l’AUDCG permet de refuser le renouvellement sans indemnité pour motif grave et légitime, lorsque les faits ont continué plus de deux mois après mise en demeure, ou en cas de démolition et de reconstruction.';

const PRO_GROUNDS: Record<string, Ground> = {
  REFUSAL_WITH_EVICTION_INDEMNITY: {
    label: 'refus de renouvellement avec paiement d’une indemnité d’éviction',
    basis:
      'Le refus est opposé dans les conditions de l’article 126 de l’AUDCG ; à défaut d’accord entre les parties, l’indemnité d’éviction est fixée par le juge.'
  },
  SERIOUS_LEGITIMATE_REASON: { label: 'motif grave et légitime', basis: PRO_BASIS_127 },
  TENANT_BREACH: { label: 'manquement du locataire à ses obligations (motif grave et légitime)', basis: PRO_BASIS_127 },
  UNPAID_RENT: { label: 'loyers impayés (motif grave et légitime)', basis: PRO_BASIS_127 },
  DEMOLITION_RECONSTRUCTION: { label: 'démolition et reconstruction de l’immeuble', basis: PRO_BASIS_127 }
};

function nonRenewalGround(reason: string | null, isProfessional: boolean): Ground {
  const known = reason ? (isProfessional ? PRO_GROUNDS : HAB_GROUNDS)[reason] : undefined;
  if (known) return known;
  return {
    label: reason === 'OTHER' ? 'autre motif, précisé ci-dessous' : 'motif précisé ci-dessous',
    basis: isProfessional
      ? 'Le refus de renouvellement relève des articles 126 (avec indemnité d’éviction) et 127 (sans indemnité) de l’AUDCG.'
      : HAB_BASIS_ALL
  };
}

async function nonRenewalNotice(args: FamilyContextArgs): Promise<FamilyContextResult> {
  const notice = await requireNotice(args, 'Indiquez le congé à l’origine de la notification de non-renouvellement.');
  if (notice.kind !== 'LANDLORD_NOTICE') {
    throw new BadRequestError(
      'Ce congé n’est pas un congé du bailleur : la notification de non-renouvellement n’est pas applicable.'
    );
  }
  const { isProfessional } = args.base;
  if (notice.reason === 'SALE') {
    throw new BadRequestError(
      isProfessional
        ? 'La vente du bien ne figure pas parmi les motifs de refus de renouvellement (art. 126 et 127 de l’AUDCG).'
        : 'La vente du bien n’est pas un motif de refus de reconduction (art. 439).'
    );
  }
  const ground = nonRenewalGround(notice.reason, isProfessional);
  const detail = details(notice);
  return {
    values: {
      NR_MOTIF: ground.label,
      NR_PRECISIONS: detail ? `Précisions : ${detail}.` : 'Aucune précision complémentaire n’est consignée au dossier.',
      NR_FONDEMENT: ground.basis,
      NR_DATE_EFFET: effectiveDay(notice),
      NR_DATE_NOTIFICATION: notificationDay(notice),
      NR_MODE_PHRASE: `La présente notification vous est faite ${deliveryPhrase(notice.deliveryMethod)}.`,
      NR_RECEPTION: receiptLine(notice)
    },
    links: { noticeId: notice.id }
  };
}

// ---------------------------------------------------------------- 7 : accusé de réception du préavis

function noticeEndPhrase(notice: NoticeRow, months: number): string {
  const received = notice.receivedAt ?? notice.sentAt;
  if (!received) return 'La date de fin du préavis ne peut être calculée : la date de réception n’est pas consignée.';
  const end = addMonths(received, months);
  const departure = notice.effectiveDate ?? notice.requestedEffectiveDate;
  const early = departure && departure.getTime() < end.getTime();
  return `Calculé à compter de la réception, le préavis de ${months} mois s’achève le ${formatDay(end)}. ${
    early
      ? 'La date de départ retenue est antérieure à cette échéance.'
      : 'La date de départ retenue respecte ce délai.'
  }`;
}

const RESTITUTION_HABITATION =
  'Il est restitué dans le mois qui suit la remise des clés, déduction faite des sommes dues dûment justifiées (article 416).';
const RESTITUTION_PROFESSIONAL =
  'Sa restitution et l’état des lieux de sortie sont régis par les stipulations du bail.';

async function tenantAcknowledgment(args: FamilyContextArgs): Promise<FamilyContextResult> {
  const notice = await requireNotice(args, 'Indiquez le préavis du locataire à accuser réception.');
  if (notice.kind !== 'TENANT_NOTICE') {
    throw new BadRequestError('Ce congé n’est pas un préavis du locataire.');
  }
  const months = args.base.noticeMonths.tenant;
  const detail = details(notice);
  return {
    values: {
      AR_DATE_RECEPTION: formatDay(notice.receivedAt ?? notice.sentAt),
      AR_DATE_DEPART: effectiveDay(notice),
      AR_PREAVIS: `${months} mois`,
      AR_MOTIF: detail ? `Motif indiqué : ${detail}.` : 'Le motif du départ n’est pas précisé au dossier.',
      AR_FIN_PREAVIS: noticeEndPhrase(notice, months),
      AR_RESTITUTION: args.base.isProfessional ? RESTITUTION_PROFESSIONAL : RESTITUTION_HABITATION
    },
    links: { noticeId: notice.id }
  };
}

// ---------------------------------------------------------------- 8 : réponse à la demande de renouvellement

const RESPONSE_REASONS = ['RENEWAL_ACCEPTED', 'RENEWAL_ACCEPTED_NEW_TERMS', 'RENEWAL_REFUSED'];

/** Résout la paire (demande, réponse) à partir du congé indiqué. */
async function resolveRenewalPair(
  args: FamilyContextArgs
): Promise<{ request: NoticeRow | null; response: NoticeRow; sourceId: string }> {
  const source = await requireNotice(args, 'Indiquez la demande de renouvellement ou sa réponse.');
  if (source.kind === 'RENEWAL_RESPONSE') {
    const request = source.respondsToNoticeId ? await loadNotice(args.base, source.respondsToNoticeId) : null;
    return { request, response: source, sourceId: source.id };
  }
  if (source.kind !== 'RENEWAL_REQUEST') {
    throw new BadRequestError('Ce congé n’est ni une demande de renouvellement ni la réponse à une demande.');
  }
  const response = (await prisma.leaseNotice.findFirst({
    where: {
      tenantId: args.base.tenantId,
      leaseId: args.base.leaseId,
      kind: 'RENEWAL_RESPONSE',
      respondsToNoticeId: source.id
    },
    select: NOTICE_SELECT
  })) as NoticeRow | null;
  if (!response) throw new BadRequestError('Enregistrez d’abord la réponse à la demande de renouvellement.');
  return { request: source, response, sourceId: source.id };
}

function renewalDecision(response: NoticeRow, rent: string, currency: string): { decision: string; details: string } {
  const detail = details(response);
  if (response.reason === 'RENEWAL_ACCEPTED') {
    return {
      decision: 'Le bailleur accepte le renouvellement du bail aux conditions actuelles.',
      details: detail ? `Précisions : ${detail}.` : `Le loyer mensuel reste de ${rent}.`
    };
  }
  if (response.reason === 'RENEWAL_ACCEPTED_NEW_TERMS') return acceptedWithNewTerms(response, detail, currency);
  return {
    decision: 'Le bailleur refuse le renouvellement du bail.',
    details: detail ? `Motif du refus : ${detail}.` : 'Aucun motif de refus n’est consigné au dossier.'
  };
}

function acceptedWithNewTerms(
  response: NoticeRow,
  detail: string | null,
  currency: string
): { decision: string; details: string } {
  const terms: string[] = [];
  if (response.proposedRent !== null && response.proposedRent !== undefined) {
    terms.push(`un loyer mensuel de ${formatMoney(response.proposedRent as number, currency)}`);
  }
  if (response.proposedTermMonths) terms.push(`une durée de ${response.proposedTermMonths} mois`);
  return {
    decision: 'Le bailleur accepte le renouvellement du bail à de nouvelles conditions.',
    details: `${terms.length ? `Conditions proposées : ${terms.join(' et ')}.` : 'Les nouvelles conditions sont précisées par le bailleur.'}${detail ? ` Précisions : ${detail}.` : ''}`
  };
}

const RR_LEGAL_PROFESSIONAL =
  'Conformément à l’article 124 de l’AUDCG, le bailleur répond au plus tard un mois avant l’expiration du bail ; à défaut de réponse, il est réputé avoir accepté le principe du renouvellement. En cas de refus, les articles 126 (avec indemnité d’éviction) et 127 (sans indemnité) de l’AUDCG s’appliquent.';
const RR_LEGAL_HABITATION =
  'Pour un bail d’habitation, le renouvellement résulte de la reconduction tacite prévue à l’article 439 du Code de la construction et de l’habitat.';

async function renewalResponse(args: FamilyContextArgs): Promise<FamilyContextResult> {
  const { request, response, sourceId } = await resolveRenewalPair(args);
  if (!response.reason || !RESPONSE_REASONS.includes(response.reason)) {
    throw new BadRequestError(
      'La réponse enregistrée n’indique pas sa décision (acceptation, nouvelles conditions ou refus).'
    );
  }
  const rent = String(args.base.common.BAIL_LOYER_MENSUEL ?? '');
  const { decision, details: decisionDetails } = renewalDecision(response, rent, args.base.currency);
  const requestDay = request ? (request.receivedAt ?? request.sentAt) : null;
  return {
    values: {
      RR_DEMANDE_PHRASE: requestDay
        ? `Par votre demande reçue le ${formatDay(requestDay)}, vous avez sollicité le renouvellement du bail.`
        : 'Vous avez sollicité le renouvellement du bail.',
      RR_DECISION: decision,
      RR_PRECISIONS: decisionDetails,
      RR_DATE_REPONSE: formatDay(response.sentAt ?? response.notifiedAt),
      RR_RAPPEL_LEGAL: args.base.isProfessional ? RR_LEGAL_PROFESSIONAL : RR_LEGAL_HABITATION,
      RR_MODE_PHRASE: `La présente réponse vous est notifiée ${deliveryPhrase(response.deliveryMethod)}.`
    },
    links: { noticeId: sourceId }
  };
}

// ---------------------------------------------------------------- 15 : lettre de demande de résiliation

interface LegalCaseRow {
  id: string;
  leaseId: string;
  reference: string;
  reason: string;
}

const MODES_443 =
  'par commissaire de justice, par lettre recommandée avec accusé de réception, par remise contre décharge ou par courriel lorsque ce mode a été accepté';

const CASE_REASON: Record<string, string> = {
  UNPAID_RENT: 'loyers impayés',
  HOLDING_OVER: 'maintien dans les lieux après la fin du bail',
  OTHER_BREACH: 'manquement du locataire à ses obligations',
  ABANDONMENT: 'abandon des lieux'
};

const NOTICE_REASON: Record<string, string> = {
  UNPAID_RENT: 'loyers impayés',
  TENANT_BREACH: 'manquement du locataire à ses obligations',
  SERIOUS_LEGITIMATE_REASON: 'motif grave et légitime',
  OTHER: 'autre motif, précisé ci-dessous'
};

interface TerminationParts {
  motif: string;
  detail: string;
  isUnpaid: boolean;
  mode: string;
  contestation: string;
  decharge: string;
  /** Dossier : détail de la dette ; congé : absent. */
  claim?: Awaited<ReturnType<typeof computeLeaseClaim>>;
}

const CONTESTATION =
  'Vous disposez de trente jours calendaires à compter de la réception de la présente lettre pour la contester, à peine de forclusion (article 444).';

async function terminationFromCase(base: LeaseEndingBase, caseId: string): Promise<TerminationParts> {
  const row = (await prisma.legalCase.findFirst({
    where: { id: caseId, tenantId: base.tenantId },
    select: { id: true, leaseId: true, reference: true, reason: true }
  })) as LegalCaseRow | null;
  const legalCase = assertSourceOfLease(row, base.leaseId, {
    notFound: 'Dossier contentieux introuvable.',
    otherLease: 'Ce dossier concerne un autre bail.'
  });
  const isUnpaid = legalCase.reason === 'UNPAID_RENT';
  return {
    motif: CASE_REASON[legalCase.reason] ?? 'manquement du locataire à ses obligations',
    detail: `Les faits à l’origine de cette demande sont ceux consignés au dossier contentieux n° ${legalCase.reference}.`,
    isUnpaid,
    mode: `La présente lettre vous est notifiée selon l’un des modes prévus à l’article 443 : ${MODES_443}.`,
    contestation: CONTESTATION,
    decharge:
      'La date de réception est celle de l’accusé de réception, de l’acte du commissaire de justice, de la décharge ou du courriel accepté.',
    claim: isUnpaid ? await computeLeaseClaim(base.tenantId, base.leaseId, { legalCaseId: legalCase.id }) : undefined
  };
}

function terminationFromNotice(notice: NoticeRow): TerminationParts {
  const detail = details(notice);
  const deadline = notice.contestationDeadline
    ? ` Pour la présente notification, ce délai expire le ${formatDay(notice.contestationDeadline)}.`
    : '';
  return {
    motif: (notice.reason && NOTICE_REASON[notice.reason]) || 'motif précisé ci-dessous',
    detail: detail ? `Précisions : ${detail}.` : 'Aucune précision complémentaire n’est consignée au dossier.',
    isUnpaid: notice.reason === 'UNPAID_RENT',
    mode: `La présente lettre vous est notifiée ${deliveryPhrase(notice.deliveryMethod)} ; l’article 443 admet ${MODES_443}.`,
    contestation: `${CONTESTATION}${deadline}`,
    decharge: receiptLine(notice)
  };
}

function claimValues(parts: TerminationParts): Record<string, unknown> {
  const { claim } = parts;
  if (!claim) {
    return {
      RES_SOMMES_INTRO: parts.isUnpaid
        ? 'Le décompte des sommes dues est tenu à votre disposition à l’agence.'
        : 'La présente demande ne porte pas sur le paiement d’une somme déterminée.',
      RES_LIGNES: [],
      RES_TOTAL_PHRASE: 'Aucun décompte de sommes n’est joint à la présente lettre.'
    };
  }
  const rows = [
    ...claim.lines.map(line => ({ label: line.label, due: line.dueDate, amount: line.remaining })),
    ...claim.costLines.map(line => ({
      label: `Frais de procédure : ${line.label}`,
      due: 'frais engagés',
      amount: line.remaining
    }))
  ];
  return {
    RES_SOMMES_INTRO: rows.length
      ? 'Le détail des sommes dues à la date de la présente lettre est le suivant :'
      : 'Aucune somme n’apparaît due à la date de la présente lettre.',
    RES_LIGNES: rows.map(row => ({
      RES_LIGNE_LIBELLE: row.label,
      RES_LIGNE_ECHEANCE: row.due,
      RES_LIGNE_MONTANT: row.amount
    })),
    RES_TOTAL_PHRASE: `Total dû à ce jour : ${formatMoney(claim.total, claim.currency)}.`
  };
}

async function terminationRequest(args: FamilyContextArgs): Promise<FamilyContextResult> {
  const { base, source } = args;
  if (!source.legalCaseId && !source.noticeId) {
    throw new BadRequestError(
      'Indiquez le dossier contentieux ou le congé à l’origine de la lettre de demande de résiliation.'
    );
  }
  let parts: TerminationParts;
  let links: FamilyContextResult['links'];
  if (source.legalCaseId) {
    parts = await terminationFromCase(base, source.legalCaseId);
    links = { legalCaseId: source.legalCaseId };
  } else {
    const notice = await loadNotice(base, source.noticeId as string);
    if (notice.kind !== 'TERMINATION_REQUEST') {
      throw new BadRequestError('Ce congé n’est pas une demande de résiliation.');
    }
    parts = terminationFromNotice(notice);
    links = { noticeId: notice.id };
  }
  return {
    values: {
      RES_REGIME: base.isProfessional
        ? 'S’agissant d’un bail à usage professionnel, la résiliation pour inexécution suppose en outre la mise en demeure préalable de l’article 133 de l’AUDCG, distincte de la présente lettre.'
        : 'Le bail est un bail à usage d’habitation, soumis au Code de la construction et de l’habitat.',
      RES_MOTIF: parts.motif,
      RES_DETAIL: parts.detail,
      RES_MODE_PHRASE: parts.mode,
      RES_DELAI_CONTESTATION: parts.contestation,
      RES_DECHARGE: parts.decharge,
      ...claimValues(parts)
    },
    links
  };
}

export const buildNoticesContext: FamilyContextBuilder = async args => {
  switch (args.docType) {
    case 'LANDLORD_REPOSSESSION_NOTICE':
      return repossessionNotice(args);
    case 'NON_RENEWAL_NOTICE':
      return nonRenewalNotice(args);
    case 'TENANT_NOTICE_ACKNOWLEDGMENT':
      return tenantAcknowledgment(args);
    case 'RENEWAL_REQUEST_RESPONSE':
      return renewalResponse(args);
    case 'TERMINATION_REQUEST_LETTER':
      return terminationRequest(args);
    default:
      throw new BadRequestError('Ce type de document n’est pas un congé ou une lettre de résiliation.');
  }
};
