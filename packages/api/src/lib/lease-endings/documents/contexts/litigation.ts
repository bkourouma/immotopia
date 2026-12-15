import { AppError, BadRequestError, NotFoundError } from '../../../../middleware/error-middleware';
import { prisma } from '../../../../utils/database';
import { getStepDefinition } from '../../procedure-reference';
import { addDaysUtc } from '../../term-dates';
import { computeLeaseClaim, type ClaimBreakdownResult } from '../claim';
import {
  assertSourceOfLease,
  formatDateTime,
  formatDay,
  formatMoney,
  orDash,
  requireSourceId,
  toNumber
} from '../context-helpers';
import type { FamilyContextArgs, FamilyContextBuilder, FamilyContextResult } from '../types';

/**
 * Famille « litigation » (spec 053, partie G) : mise en demeure de payer, protocole d'accord
 * et échéancier, engagement de libérer les lieux, bordereau de transmission, fiche de suivi.
 * Toute lecture est filtrée par agence ET par bail ; aucun montant n'est inventé : tout vient
 * des échéances, de l'échéancier, du dépôt, des frais enregistrés ou des champs saisis.
 */

type Row = Record<string, any>;

/** Un mois (art. 133 de l'AUDCG) : délai par défaut de la mise en demeure d'un bail professionnel. */
const PROFESSIONAL_NOTICE_DAYS = 30;

const REASON_LABEL: Record<string, string> = {
  UNPAID_RENT: 'Loyers impayés',
  HOLDING_OVER: 'Maintien dans les lieux après la fin du bail',
  OTHER_BREACH: 'Manquement aux obligations du bail',
  ABANDONMENT: 'Abandon des lieux'
};
const PHASE_LABEL: Record<string, string> = {
  AMICABLE: 'Phase amiable',
  PRELIMINARY: 'Phase préalable',
  JUDICIAL: 'Phase judiciaire',
  ENFORCEMENT: 'Exécution',
  CLOSING: 'Clôture'
};
const STATUS_LABEL: Record<string, string> = { OPEN: 'Dossier ouvert', CLOSED: 'Dossier clos' };
const COST_NATURE_LABEL: Record<string, string> = {
  BAILIFF_FEES: 'Frais du commissaire de justice',
  LAWYER_FEES: 'Honoraires d’avocat',
  COURT_FEES: 'Frais de justice',
  STORAGE_FEES: 'Frais de garde-meuble',
  OTHER: 'Autres frais'
};
const PAYER_LABEL: Record<string, string> = { AGENCY: 'L’agence', OWNER: 'Le propriétaire' };
const PARTNER_LABEL: Record<string, string> = {
  BAILIFF: 'Commissaire de justice',
  LAWYER: 'Avocat',
  OTHER: 'Intervenant'
};
const ATTACHMENT_CATEGORY_LABEL: Record<string, string> = {
  SERVED_ACT: 'Acte signifié',
  COURT_DECISION: 'Décision de justice',
  ACKNOWLEDGMENT_OF_RECEIPT: 'Accusé de réception',
  PROOF_OF_DELIVERY: 'Preuve de remise',
  INCOMING_LETTER: 'Courrier reçu',
  PHOTO: 'Photographie',
  OWNER_CONSENT: 'Accord du propriétaire',
  COST_RECEIPT: 'Justificatif de frais',
  SIGNED_COPY: 'Copie signée',
  OTHER: 'Autre pièce'
};

// ---------------------------------------------------------------- lectures communes

/** Dossier de l'agence et du bail : absent ou d'une autre agence = 404, d'un autre bail = 400. */
async function loadLegalCase(tenantId: string, leaseId: string, legalCaseId: string): Promise<Row> {
  const row = (await prisma.legalCase.findFirst({
    where: { id: legalCaseId, tenantId },
    select: {
      id: true,
      leaseId: true,
      reference: true,
      reason: true,
      track: true,
      status: true,
      phase: true,
      currentStepCode: true,
      nextDeadline: true,
      procedureVersion: true,
      bailiffPartnerId: true,
      lawyerPartnerId: true,
      court: true,
      docketNumber: true,
      openedAt: true
    }
  })) as Row | null;
  return assertSourceOfLease(row, leaseId, {
    notFound: 'Dossier contentieux introuvable.',
    otherLease: 'Ce dossier concerne un autre bail.'
  });
}

/** Intervenant juridique de l'agence ; inconnu ou d'une autre agence = 404. */
async function loadPartner(tenantId: string, partnerId: string): Promise<Row> {
  const row = (await prisma.legalPartner.findFirst({
    where: { id: partnerId, tenantId },
    select: { id: true, kind: true, name: true, contactName: true, phone: true, email: true, address: true }
  })) as Row | null;
  if (!row) throw new NotFoundError('Intervenant juridique introuvable.');
  return row;
}

const requireLegalCaseId = (args: FamilyContextArgs): string =>
  requireSourceId(args.source.legalCaseId, 'Choisissez le dossier contentieux.');

/** Lignes de la créance (échéances échues non soldées, puis frais à récupérer) pour un tableau. */
function claimRows(claim: ClaimBreakdownResult): Array<Record<string, string>> {
  return [
    ...claim.lines.map(line => ({
      DETTE_LIBELLE: line.label,
      DETTE_ECHEANCE: line.dueDate,
      DETTE_MONTANT: line.remaining
    })),
    ...claim.costLines.map(cost => ({
      DETTE_LIBELLE: cost.label,
      DETTE_ECHEANCE: 'Frais de procédure',
      DETTE_MONTANT: cost.remaining
    }))
  ];
}

/** « Étude Kouassi, Me Kouassi, tél. …, e-mail » ou « Non désigné ». */
function partnerLine(partner: Row | null): string {
  if (!partner) return 'Non désigné';
  const parts = [partner.name, partner.contactName, partner.phone && `tél. ${partner.phone}`, partner.email];
  return parts.filter(Boolean).join(', ');
}

// ---------------------------------------------------------------- 14. mise en demeure

/** Délai de paiement en jours : saisi, sinon un mois (professionnel) ou le réglage d'agence. */
function resolveNoticeDays(args: FamilyContextArgs, isProfessional: boolean): number {
  const given = args.source.extra?.paymentDeadlineDays;
  const fallback = isProfessional ? PROFESSIONAL_NOTICE_DAYS : args.base.formalNoticeDays;
  if (given === undefined || given === null) return fallback;
  if (!Number.isInteger(given) || given < 1 || given > 365) {
    throw new BadRequestError('Le délai de paiement doit être un nombre entier de jours compris entre 1 et 365.');
  }
  if (isProfessional && given < PROFESSIONAL_NOTICE_DAYS) {
    throw new BadRequestError(
      'Pour un bail professionnel, le délai de paiement ne peut pas être inférieur à 30 jours (un mois).'
    );
  }
  return given;
}

function regimeMentions(isProfessional: boolean): Array<{ MENTION_REGIME_TEXTE: string }> {
  if (!isProfessional) {
    return [
      {
        MENTION_REGIME_TEXTE:
          'La présente mise en demeure rappelle formellement au locataire son obligation de payer le loyer et les charges aux échéances prévues au bail.'
      }
    ];
  }
  return [
    {
      MENTION_REGIME_TEXTE:
        'Clause violée : l’obligation de payer le loyer et les charges aux échéances convenues, que le non-paiement des sommes ci-dessus méconnaît.'
    },
    {
      MENTION_REGIME_TEXTE:
        'À défaut d’exécution dans un délai d’un mois à compter de la réception de la présente mise en demeure, le bailleur saisira le juge compétent.'
    },
    { MENTION_REGIME_TEXTE: 'La présente mise en demeure est délivrée en application de l’article 133 de l’AUDCG.' }
  ];
}

async function buildFormalNotice(args: FamilyContextArgs): Promise<FamilyContextResult> {
  const { base } = args;
  const legalCase = await loadLegalCase(base.tenantId, base.leaseId, requireLegalCaseId(args));
  const isProfessional = legalCase.track === 'PROFESSIONAL' || base.isProfessional;
  const days = resolveNoticeDays(args, isProfessional);
  const claim = await computeLeaseClaim(base.tenantId, base.leaseId, { legalCaseId: legalCase.id });
  if (claim.total <= 0) {
    throw new BadRequestError('Aucune somme échue et impayée : la mise en demeure n’a pas d’objet.');
  }
  return {
    values: {
      DOSSIER_REFERENCE: legalCase.reference,
      DETTE_LIGNES: claimRows(claim),
      DETTE_TOTAL: formatMoney(claim.total, claim.currency),
      DELAI_JOURS: String(days),
      DELAI_TEXTE: `${days} jour${days > 1 ? 's' : ''}`,
      DATE_LIMITE_PAIEMENT: formatDay(addDaysUtc(new Date(), days)),
      MENTIONS_REGIME: regimeMentions(isProfessional)
    },
    links: { legalCaseId: legalCase.id }
  };
}

// ---------------------------------------------------------------- 16. protocole d'accord

async function loadPlan(args: FamilyContextArgs): Promise<Row> {
  const { base, source } = args;
  const planId = requireSourceId(source.paymentPlanId, 'Choisissez l’échéancier.');
  const plan = (await prisma.rentalPaymentPlan.findFirst({
    where: { id: planId, tenantId: base.tenantId },
    select: {
      id: true,
      leaseId: true,
      legalCaseId: true,
      totalAmount: true,
      currency: true,
      startDate: true,
      graceDays: true
    }
  })) as Row | null;
  return assertSourceOfLease(plan, base.leaseId, {
    notFound: 'Échéancier introuvable.',
    otherLease: 'Cet échéancier concerne un autre bail.'
  });
}

async function buildPaymentPlan(args: FamilyContextArgs): Promise<FamilyContextResult> {
  const { base } = args;
  const plan = await loadPlan(args);
  const lines = (
    (await prisma.rentalPaymentPlanLine.findMany({
      where: { tenantId: base.tenantId, planId: plan.id },
      select: { sequence: true, dueDate: true, amount: true }
    })) as Row[]
  ).sort((a, b) => a.sequence - b.sequence);
  if (lines.length === 0) throw new BadRequestError('L’échéancier ne comporte aucune échéance.');
  const legalCase = plan.legalCaseId ? await loadLegalCase(base.tenantId, base.leaseId, plan.legalCaseId) : null;
  const grace = Number(plan.graceDays) || 0;
  return {
    values: {
      PLAN_DETTE_RECONNUE: formatMoney(plan.totalAmount, plan.currency),
      PLAN_DATE_DEBUT: formatDay(plan.startDate),
      PLAN_TOLERANCE: grace > 0 ? `${grace} jour${grace > 1 ? 's' : ''}` : 'aucun jour',
      PLAN_NOMBRE_ECHEANCES: String(lines.length),
      PLAN_CADRE: legalCase ? `dans le cadre du dossier contentieux ${legalCase.reference}` : 'à titre amiable',
      PLAN_LIGNES: lines.map(line => ({
        ECHEANCE_NUMERO: String(line.sequence),
        ECHEANCE_DATE: formatDay(line.dueDate),
        ECHEANCE_MONTANT: formatMoney(line.amount, plan.currency)
      }))
    },
    links: { paymentPlanId: plan.id, legalCaseId: plan.legalCaseId ?? null }
  };
}

// ---------------------------------------------------------------- 17. engagement de libérer les lieux

/** Date AAAA-MM-JJ valide, sinon 400. */
function requireVacateDate(value: unknown): Date {
  const text = typeof value === 'string' ? value.trim() : '';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(`${text}T00:00:00.000Z`) : null;
  if (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) {
    throw new BadRequestError('La date de départ est obligatoire.');
  }
  return date;
}

/** Dépôt de garantie détenu : versé moins restitué moins retenu (jamais négatif). */
async function heldDeposit(tenantId: string, leaseId: string): Promise<{ held: number; currency: string | null }> {
  const deposit = (await prisma.rentalSecurityDeposit.findFirst({
    where: { tenant_id: tenantId, lease_id: leaseId },
    select: { collected_amount: true, refunded_amount: true, forfeited_amount: true, currency: true }
  })) as Row | null;
  if (!deposit) return { held: 0, currency: null };
  const held =
    toNumber(deposit.collected_amount) - toNumber(deposit.refunded_amount) - toNumber(deposit.forfeited_amount);
  return { held: Math.max(held, 0), currency: deposit.currency };
}

/** Rattachement et cadre de l'engagement : la sortie si elle est donnée, sinon le dossier contentieux. */
async function vacateFrame(args: FamilyContextArgs): Promise<{ links: FamilyContextResult['links']; cadre: string }> {
  const { base, source } = args;
  if (source.exitId) {
    const exit = assertSourceOfLease(
      (await prisma.leaseExit.findFirst({
        where: { id: source.exitId, tenantId: base.tenantId },
        select: { id: true, leaseId: true }
      })) as Row | null,
      base.leaseId,
      { notFound: 'Dossier de sortie introuvable.', otherLease: 'Ce dossier de sortie concerne un autre bail.' }
    );
    return { links: { exitId: exit.id }, cadre: 'dans le cadre de la sortie du bail' };
  }
  const legalCase = await loadLegalCase(
    base.tenantId,
    base.leaseId,
    requireSourceId(source.legalCaseId, 'Choisissez le dossier de sortie ou le dossier contentieux.')
  );
  return {
    links: { legalCaseId: legalCase.id },
    cadre: `dans le cadre du dossier contentieux ${legalCase.reference}`
  };
}

async function buildVacateCommitment(args: FamilyContextArgs): Promise<FamilyContextResult> {
  const { base } = args;
  const vacateBy = requireVacateDate(args.source.extra?.vacateBy);
  const { links, cadre } = await vacateFrame(args);
  const { held, currency } = await heldDeposit(base.tenantId, base.leaseId);
  return {
    values: {
      DEPART_DATE: formatDay(vacateBy),
      ENGAGEMENT_CADRE: cadre,
      DEPOT_PHRASE:
        held > 0
          ? `Le dépôt de garantie détenu à ce jour s’élève à ${formatMoney(held, currency ?? base.currency)}.`
          : 'Aucun dépôt de garantie n’est détenu à ce jour.'
    },
    links
  };
}

// ---------------------------------------------------------------- 18. bordereau de transmission

async function resolveRecipient(args: FamilyContextArgs, legalCase: Row): Promise<Row> {
  const id = args.source.extra?.recipientPartnerId || legalCase.bailiffPartnerId || legalCase.lawyerPartnerId;
  if (!id) throw new BadRequestError('Choisissez le destinataire du bordereau.');
  return loadPartner(args.base.tenantId, String(id));
}

/** Pièces choisies : de l'agence (sinon 404) et du bail (sinon 400), dans l'ordre choisi. */
async function loadAttachments(args: FamilyContextArgs): Promise<Row[]> {
  const raw = args.source.extra?.attachmentIds;
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.some(id => typeof id !== 'string' || !id)) {
    throw new BadRequestError('La liste des pièces à joindre est invalide.');
  }
  const ids = [...new Set(raw as string[])];
  if (ids.length === 0) return [];
  const rows = (await prisma.rentalDocument.findMany({
    where: { id: { in: ids }, tenant_id: args.base.tenantId },
    select: { id: true, lease_id: true, title: true, category: true, document_date: true }
  })) as Row[];
  if (rows.length < ids.length) throw new NotFoundError('Pièce à joindre introuvable.');
  if (rows.some(row => row.lease_id !== args.base.leaseId)) {
    throw new BadRequestError('Une pièce choisie concerne un autre bail.');
  }
  return ids.map(id => rows.find(row => row.id === id) as Row);
}

function recipientValues(recipient: Row): Record<string, string> {
  return {
    DESTINATAIRE_TYPE: PARTNER_LABEL[recipient.kind] ?? 'Intervenant',
    DESTINATAIRE_NOM: orDash(recipient.name),
    DESTINATAIRE_CONTACT: orDash(recipient.contactName),
    DESTINATAIRE_ADRESSE: orDash(recipient.address),
    DESTINATAIRE_TELEPHONE: orDash(recipient.phone),
    DESTINATAIRE_EMAIL: orDash(recipient.email)
  };
}

async function buildTransmittalSlip(args: FamilyContextArgs): Promise<FamilyContextResult> {
  const { base } = args;
  const legalCase = await loadLegalCase(base.tenantId, base.leaseId, requireLegalCaseId(args));
  const recipient = await resolveRecipient(args, legalCase);
  const attachments = await loadAttachments(args);
  const claim = await computeLeaseClaim(base.tenantId, base.leaseId, { legalCaseId: legalCase.id });
  return {
    values: {
      DOSSIER_REFERENCE: legalCase.reference,
      DOSSIER_MOTIF: REASON_LABEL[legalCase.reason] ?? orDash(legalCase.reason),
      ...recipientValues(recipient),
      PIECES_NOMBRE: String(attachments.length),
      PIECES: attachments.map((row, index) => ({
        PIECE_NUMERO: String(index + 1),
        PIECE_TITRE: orDash(row.title),
        PIECE_CATEGORIE: ATTACHMENT_CATEGORY_LABEL[row.category] ?? 'Autre pièce',
        PIECE_DATE: formatDay(row.document_date)
      })),
      DETTE_LIGNES: claimRows(claim),
      DETTE_TOTAL: formatMoney(claim.total, claim.currency)
    },
    links: { legalCaseId: legalCase.id },
    // Identifiants relus dans l'agence et le bail ci-dessus : seuls ceux-là sont gardés sur le document.
    metadata: { attachmentIds: attachments.map(row => row.id), recipientPartnerId: recipient.id }
  };
}

// ---------------------------------------------------------------- 19. fiche de suivi

/** Libellé français de l'étape (référentiel de la version du dossier), à défaut son code. */
function stepLabel(legalCase: Row): string {
  const code = legalCase.currentStepCode;
  if (!code) return 'Aucune étape en cours';
  try {
    return getStepDefinition(legalCase.procedureVersion, legalCase.track, code)?.label ?? code;
  } catch {
    return code;
  }
}

function ventilation(claim: ClaimBreakdownResult): Array<Record<string, string>> {
  const rows: Array<[string, number]> = [
    ['Loyers', claim.rent],
    ['Charges', claim.charges],
    ['Pénalités', claim.penalties],
    ['Indemnités d’occupation', claim.occupancyIndemnities],
    ['Frais de procédure à récupérer', claim.costs]
  ];
  return rows
    .filter(([, amount]) => amount > 0)
    .map(([label, amount]) => ({
      VENTILATION_LIBELLE: label,
      VENTILATION_MONTANT: formatMoney(amount, claim.currency)
    }));
}

/** Audiences à venir (en attente de résultat, de la plus proche à la plus lointaine). */
async function upcomingHearings(
  tenantId: string,
  legalCaseId: string,
  now: Date
): Promise<Array<Record<string, string>>> {
  const rows = (await prisma.legalCaseHearing.findMany({
    where: { tenantId, legalCaseId },
    select: { scheduledAt: true, court: true, chamber: true, purpose: true, result: true }
  })) as Row[];
  return rows
    .filter(h => h.result === 'PENDING' && new Date(h.scheduledAt).getTime() >= now.getTime())
    .sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime())
    .map(h => ({
      AUDIENCE_DATE: formatDateTime(h.scheduledAt),
      AUDIENCE_LIEU: orDash([h.court, h.chamber].filter(Boolean).join(', ')),
      AUDIENCE_OBJET: orDash(h.purpose)
    }));
}

/** Frais engagés du dossier (tous, qu'ils soient récupérables ou non), du plus ancien au plus récent. */
async function caseCosts(tenantId: string, legalCaseId: string, currency: string) {
  const rows = (
    (await prisma.legalCaseCost.findMany({
      where: { tenantId, legalCaseId },
      select: { nature: true, label: true, amount: true, currency: true, incurredOn: true, advancedBy: true }
    })) as Row[]
  ).sort((a, b) => new Date(a.incurredOn).getTime() - new Date(b.incurredOn).getTime());
  return {
    list: rows.map(c => ({
      FRAIS_DATE: formatDay(c.incurredOn),
      FRAIS_LIBELLE: orDash(c.label),
      FRAIS_NATURE: COST_NATURE_LABEL[c.nature] ?? 'Autres frais',
      FRAIS_MONTANT: formatMoney(c.amount, c.currency),
      FRAIS_AVANCE_PAR: PAYER_LABEL[c.advancedBy] ?? '—'
    })),
    total: formatMoney(
      rows.reduce((sum, c) => sum + toNumber(c.amount), 0),
      currency
    )
  };
}

async function buildFollowupSheet(args: FamilyContextArgs): Promise<FamilyContextResult> {
  const { base } = args;
  const legalCase = await loadLegalCase(base.tenantId, base.leaseId, requireLegalCaseId(args));
  const costs = await caseCosts(base.tenantId, legalCase.id, base.currency);
  const claim = await computeLeaseClaim(base.tenantId, base.leaseId, { legalCaseId: legalCase.id });
  const bailiff = legalCase.bailiffPartnerId ? await loadPartner(base.tenantId, legalCase.bailiffPartnerId) : null;
  const lawyer = legalCase.lawyerPartnerId ? await loadPartner(base.tenantId, legalCase.lawyerPartnerId) : null;
  return {
    values: {
      DOSSIER_REFERENCE: legalCase.reference,
      DOSSIER_MOTIF: REASON_LABEL[legalCase.reason] ?? orDash(legalCase.reason),
      DOSSIER_STATUT: STATUS_LABEL[legalCase.status] ?? orDash(legalCase.status),
      DOSSIER_ETAPE: stepLabel(legalCase),
      DOSSIER_PHASE: PHASE_LABEL[legalCase.phase] ?? orDash(legalCase.phase),
      DOSSIER_PROCHAINE_DATE: formatDay(legalCase.nextDeadline),
      DOSSIER_OUVERTURE: formatDay(legalCase.openedAt),
      DOSSIER_JURIDICTION: orDash(legalCase.court),
      DOSSIER_NUMERO_ROLE: orDash(legalCase.docketNumber),
      AUDIENCES: await upcomingHearings(base.tenantId, legalCase.id, new Date()),
      FRAIS: costs.list,
      FRAIS_TOTAL: costs.total,
      DETTE_LIGNES: claimRows(claim),
      DETTE_TOTAL: formatMoney(claim.total, claim.currency),
      VENTILATION: ventilation(claim),
      INTERVENANT_COMMISSAIRE: partnerLine(bailiff),
      INTERVENANT_AVOCAT: partnerLine(lawyer)
    },
    links: { legalCaseId: legalCase.id }
  };
}

// ---------------------------------------------------------------- point d'entrée

export const buildLitigationContext: FamilyContextBuilder = async args => {
  switch (args.docType) {
    case 'PAYMENT_FORMAL_NOTICE':
      return buildFormalNotice(args);
    case 'PAYMENT_PLAN_AGREEMENT':
      return buildPaymentPlan(args);
    case 'VACATE_COMMITMENT':
      return buildVacateCommitment(args);
    case 'LEGAL_TRANSMITTAL_SLIP':
      return buildTransmittalSlip(args);
    case 'LEGAL_CASE_FOLLOWUP_SHEET':
      return buildFollowupSheet(args);
    default:
      throw new AppError('Ce type de document n’appartient pas à la famille contentieux.', 500, 'INTERNAL_ERROR');
  }
};
