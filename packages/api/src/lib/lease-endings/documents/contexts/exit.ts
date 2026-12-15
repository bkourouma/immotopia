import { AppError, BadRequestError } from '../../../../middleware/error-middleware';
import { prisma } from '../../../../utils/database';
import {
  assertSourceOfLease,
  formatDateTime,
  formatDay,
  formatMoney,
  orDash,
  requireSourceId,
  roundMoney,
  toNumber
} from '../context-helpers';
import type { FamilyContextArgs, FamilyContextBuilder, FamilyContextResult } from '../types';

/**
 * Famille « exit » (spec 053, lot 5) : convocation à l'état des lieux de sortie, procès-verbal
 * de remise des clés, décompte de sortie, lettre de restitution du dépôt, attestation de fin
 * de bail. Source : le dossier de sortie (`source.exitId`). Les montants viennent du décompte
 * ARRÊTÉ (copie figée), jamais d'un recalcul.
 */

const STEP_ORDER = 'EXIT_STEP_ORDER';
const DEFAULT_DOCUMENTS = 'Les clés du bien et toute pièce utile à l’état des lieux';

const EXIT_SELECT = {
  id: true,
  tenantId: true,
  leaseId: true,
  plannedDepartureDate: true,
  keysReturnedAt: true,
  keysCount: true,
  meters: true,
  tenantNewAddress: true,
  depositRefundDeadline: true,
  finalStatement: true,
  finalStatementLockedAt: true
} as const;

interface ExitRow {
  id: string;
  leaseId: string;
  plannedDepartureDate: Date | null;
  keysReturnedAt: Date | null;
  keysCount: number | null;
  meters: unknown;
  tenantNewAddress: string | null;
  depositRefundDeadline: Date | null;
  finalStatement: unknown;
  finalStatementLockedAt: Date | null;
}

interface Deduction {
  label: string;
  amount: unknown;
  source: string;
}

interface Statement {
  depositHeld: unknown;
  arrears: unknown;
  deductions: Deduction[];
  deductionsTotal: unknown;
  balance: unknown;
  currency?: string;
  computedAt?: string;
}

/** Dossier de sortie du bail et de l'agence : absent 400, inconnu ou d'une autre agence 404, autre bail 400. */
async function loadExit(args: FamilyContextArgs): Promise<ExitRow> {
  const exitId = requireSourceId(args.source.exitId, 'Le dossier de sortie est obligatoire pour ce document.');
  const row = (await prisma.leaseExit.findFirst({
    where: { id: exitId, tenantId: args.base.tenantId },
    select: EXIT_SELECT
  })) as ExitRow | null;
  return assertSourceOfLease(row, args.base.leaseId, {
    notFound: 'Dossier de sortie introuvable.',
    otherLease: 'Ce dossier de sortie concerne un autre bail.'
  });
}

/** Décompte arrêté (figé et verrouillé), sinon `null`. */
function lockedStatement(exit: ExitRow): Statement | null {
  const statement = exit.finalStatement as Statement | null;
  if (!statement || typeof statement !== 'object' || !exit.finalStatementLockedAt) return null;
  return { ...statement, deductions: Array.isArray(statement.deductions) ? statement.deductions : [] };
}

function requireStatement(exit: ExitRow): Statement {
  const statement = lockedStatement(exit);
  if (!statement) {
    throw new AppError('Le décompte n’est pas arrêté : arrêtez-le avant de générer le document.', 409, STEP_ORDER);
  }
  return statement;
}

const deductionOrigin = (source: string | undefined): string =>
  source === 'INSPECTION' ? 'État des lieux de sortie' : source === 'MANUAL' ? 'Saisie manuelle' : orDash(source);

/** Variables du décompte arrêté, montants tels que figés. */
function statementValues(statement: Statement, fallbackCurrency: string): Record<string, unknown> {
  const money = (value: unknown): string => formatMoney(value as number, statement.currency ?? fallbackCurrency);
  const balance = roundMoney(toNumber(statement.balance as number));
  const absolute = money(Math.abs(balance));
  const label =
    balance > 0 ? 'Solde à restituer au locataire' : balance < 0 ? 'Solde dû par le locataire' : 'Solde nul';
  const phrase =
    balance > 0
      ? `Le solde de ${absolute} est à restituer au locataire.`
      : balance < 0
        ? `Le solde de ${absolute} reste dû par le locataire.`
        : 'Le solde est nul : aucune somme n’est due de part ni d’autre.';
  return {
    DECOMPTE_DEPOT: money(statement.depositHeld),
    DECOMPTE_ARRIERES: money(statement.arrears),
    DECOMPTE_RETENUES_TOTAL: money(statement.deductionsTotal),
    DECOMPTE_SOLDE: balance === 0 ? money(0) : absolute,
    DECOMPTE_SOLDE_LIBELLE: label,
    DECOMPTE_SOLDE_PHRASE: phrase,
    DECOMPTE_DATE: formatDay(statement.computedAt),
    RETENUES: statement.deductions.map(item => ({
      RETENUE_LIBELLE: orDash(item.label),
      RETENUE_ORIGINE: deductionOrigin(item.source),
      RETENUE_MONTANT: money(item.amount)
    })),
    __balance: balance,
    __absolute: absolute
  };
}

/** Variables du décompte sans les valeurs internes (préfixe `__`). */
function publicValues(values: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(values).filter(([key]) => !key.startsWith('__')));
}

function depositDelay(exit: ExitRow): string {
  return exit.depositRefundDeadline
    ? `Le dépôt de garantie sera restitué au plus tard le ${formatDay(exit.depositRefundDeadline)}, soit un mois après la remise des clés.`
    : 'Le dépôt de garantie sera restitué dans le délai d’un mois qui suit la remise des clés.';
}

function convocationContext(args: FamilyContextArgs, exit: ExitRow): FamilyContextResult {
  const extra = args.source.extra ?? {};
  if (!extra.meetingAt) throw new BadRequestError('La date du rendez-vous est obligatoire.');
  const meetingAt = new Date(extra.meetingAt);
  if (Number.isNaN(meetingAt.getTime())) throw new BadRequestError('La date du rendez-vous est invalide.');
  return {
    values: {
      RDV_DATE_HEURE: formatDateTime(meetingAt),
      RDV_LIEU: extra.meetingPlace?.trim() || orDash(args.base.common.ADRESSE_BIEN),
      RDV_DOCUMENTS: extra.documentsToBring?.trim() || DEFAULT_DOCUMENTS,
      DEPART_PREVU: exit.plannedDepartureDate ? formatDay(exit.plannedDepartureDate) : 'non communiqué'
    },
    links: { exitId: exit.id }
  };
}

function metersValue(meters: unknown, key: string): string {
  const value = meters && typeof meters === 'object' ? (meters as Record<string, unknown>)[key] : null;
  return typeof value === 'string' && value.trim()
    ? value.trim()
    : typeof value === 'number'
      ? String(value)
      : 'non relevé';
}

function keysContext(exit: ExitRow): FamilyContextResult {
  if (!exit.keysReturnedAt) {
    throw new AppError(
      'Les clés ne sont pas encore rendues : enregistrez la remise des clés avant de générer le procès-verbal.',
      409,
      STEP_ORDER
    );
  }
  return {
    values: {
      CLES_DATE_HEURE: formatDateTime(exit.keysReturnedAt),
      CLES_NOMBRE: exit.keysCount === null ? 'non renseigné' : String(exit.keysCount),
      COMPTEUR_ELECTRICITE: metersValue(exit.meters, 'electricity'),
      COMPTEUR_EAU: metersValue(exit.meters, 'water'),
      COMPTEUR_GAZ: metersValue(exit.meters, 'gas'),
      LOCATAIRE_NOUVELLE_ADRESSE: exit.tenantNewAddress?.trim() || 'non communiquée',
      DEPART_PREVU: exit.plannedDepartureDate ? formatDay(exit.plannedDepartureDate) : 'non communiqué',
      DEPOT_DELAI_PHRASE: depositDelay(exit)
    },
    links: { exitId: exit.id }
  };
}

function statementContext(args: FamilyContextArgs, exit: ExitRow): FamilyContextResult {
  const values = statementValues(requireStatement(exit), args.base.currency);
  return { values: publicValues(values), links: { exitId: exit.id } };
}

function refundContext(args: FamilyContextArgs, exit: ExitRow): FamilyContextResult {
  const values = statementValues(requireStatement(exit), args.base.currency);
  const balance = values.__balance as number;
  const absolute = values.__absolute as string;
  const phrase =
    balance > 0
      ? `Le montant à vous restituer s’élève à ${absolute}, somme du décompte arrêté.`
      : balance < 0
        ? `Aucune somme n’est à restituer : les retenues et arriérés dépassent le dépôt de garantie. Le montant restant dû par vous s’élève à ${absolute}.`
        : 'Aucune somme n’est à restituer : le dépôt de garantie est entièrement couvert par les arriérés et les retenues justifiées.';
  return {
    values: {
      ...publicValues(values),
      RESTITUTION_PHRASE: phrase,
      DEPOT_DELAI_PHRASE:
        balance > 0 ? depositDelay(exit) : 'Aucun versement n’est à effectuer au titre du dépôt de garantie.'
    },
    links: { exitId: exit.id }
  };
}

const CERTIFICATE_CODE = 'LEASE_END_CERTIFICATE_BALANCE';

/** Étape « restitution du dépôt » de la sortie, lue avec l'agence : faite (`DONE`) ou non. */
async function isDepositRefunded(args: FamilyContextArgs, exit: ExitRow): Promise<boolean> {
  const step = (await prisma.leaseExitStep.findFirst({
    where: { exitId: exit.id, tenantId: args.base.tenantId, code: 'DEPOSIT_REFUND' },
    select: { status: true }
  })) as { status: string } | null;
  return step?.status === 'DONE';
}

/**
 * Attestation : décompte arrêté ET locataire qui ne doit plus rien (solde arrondi `>= 0`). Un solde
 * à restituer (`> 0`) exige que l'étape de restitution du dépôt soit faite : l'attestation
 * vient APRÈS la restitution. Un solde nul n'exige rien de plus.
 */
async function assertCertificateAllowed(
  args: FamilyContextArgs,
  exit: ExitRow,
  statement: Statement | null
): Promise<Statement> {
  if (!statement) {
    throw new AppError(
      'Le décompte n’est pas arrêté : arrêtez-le avant de générer l’attestation.',
      409,
      CERTIFICATE_CODE
    );
  }
  const balance = roundMoney(toNumber(statement.balance as number));
  if (balance < 0) {
    const owed = formatMoney(Math.abs(balance), statement.currency ?? args.base.currency);
    throw new AppError(
      `Le locataire doit encore ${owed} : l’attestation ne peut être délivrée tant que ce solde n’est pas réglé.`,
      409,
      CERTIFICATE_CODE
    );
  }
  if (balance > 0 && !(await isDepositRefunded(args, exit))) {
    throw new AppError(
      'Restituez d’abord le dépôt de garantie : l’attestation est délivrée une fois la restitution faite.',
      409,
      CERTIFICATE_CODE
    );
  }
  return statement;
}

/** Phrase de l'attestation, vraie dans les deux cas : solde nul, ou solde restitué au locataire. */
function certificateBalancePhrase(balance: number, amount: string): string {
  return balance > 0
    ? `Le décompte de sortie, arrêté, présentait un solde de ${amount} en faveur du locataire ; la restitution du dépôt de garantie a été enregistrée comme effectuée. Le locataire ne doit plus aucune somme au titre de ce bail.`
    : 'Le décompte de sortie, arrêté, présente un solde nul. Aucune somme n’est due de part ni d’autre au titre de ce bail.';
}

async function certificateContext(args: FamilyContextArgs, exit: ExitRow): Promise<FamilyContextResult> {
  const statement = await assertCertificateAllowed(args, exit, lockedStatement(exit));
  const start = formatDay(args.base.lease.start_date);
  const end = exit.keysReturnedAt ?? exit.plannedDepartureDate;
  const all = statementValues(statement, args.base.currency);
  return {
    values: {
      ...publicValues(all),
      ATTESTATION_SOLDE_PHRASE: certificateBalancePhrase(all.__balance as number, all.__absolute as string),
      OCCUPATION_PHRASE: end ? `du ${start} au ${formatDay(end)}` : `à compter du ${start}`
    },
    links: { exitId: exit.id }
  };
}

export const buildExitContext: FamilyContextBuilder = async args => {
  const exit = await loadExit(args);
  switch (args.docType) {
    case 'EXIT_INSPECTION_CONVOCATION':
      return convocationContext(args, exit);
    case 'KEYS_HANDOVER_REPORT':
      return keysContext(exit);
    case 'EXIT_FINAL_STATEMENT':
      return statementContext(args, exit);
    case 'DEPOSIT_REFUND_LETTER':
      return refundContext(args, exit);
    case 'LEASE_END_CERTIFICATE':
      return certificateContext(args, exit);
    default:
      throw new BadRequestError('Type de document inconnu pour un dossier de sortie.');
  }
};
