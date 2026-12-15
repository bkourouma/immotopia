import { BadRequestError, NotFoundError } from '../../../middleware/error-middleware';
import { prisma } from '../../../utils/database';
import { computeLegalClaimDetail } from '../legal/claim';

/**
 * Aides de mise en forme et de contrôle des sources pour les contextes des documents de
 * fin de bail (spec 053, partie G). Seul accès à la base : la créance (`loadDocumentClaim`).
 */

/** Valeur affichée quand une donnée manque : jamais une chaîne vide (le moteur la remplacerait par `{{NOM}}`). */
export const DASH = '—';

type AmountInput = number | string | null | undefined | { toString(): string };

const pad = (n: number): string => String(n).padStart(2, '0');

function toDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** « JJ/MM/AAAA » (jour UTC : les colonnes `@db.Date` sont à minuit UTC), « — » si absent. */
export function formatDay(value: Date | string | null | undefined): string {
  const date = toDate(value);
  return date ? `${pad(date.getUTCDate())}/${pad(date.getUTCMonth() + 1)}/${date.getUTCFullYear()}` : DASH;
}

/** « JJ/MM/AAAA à HHhMM » (UTC), « — » si absent. */
export function formatDateTime(value: Date | string | null | undefined): string {
  const date = toDate(value);
  return date ? `${formatDay(date)} à ${pad(date.getUTCHours())}h${pad(date.getUTCMinutes())}` : DASH;
}

/** Libellé de devise tel qu'on l'écrit en Côte d'Ivoire (XOF, CFA, XAF → FCFA). */
export function currencyLabel(currency: string | null | undefined): string {
  const code = (currency || '').toUpperCase();
  return !code || code === 'XOF' || code === 'CFA' || code === 'XAF' ? 'FCFA' : code;
}

/** Nombre entier avec séparateur de milliers français, sans unité. */
export function formatNumber(value: AmountInput): string {
  if (value === null || value === undefined) return '0';
  const num = typeof value === 'number' ? value : parseFloat(value.toString());
  return Number.isNaN(num) ? '0' : Math.round(num).toLocaleString('fr-FR');
}

/** « 150 000 FCFA ». */
export function formatMoney(value: AmountInput, currency?: string | null): string {
  return `${formatNumber(value)} ${currencyLabel(currency)}`;
}

/** Montant en nombre (Decimal Prisma, chaîne ou nombre), 0 si illisible. */
export function toNumber(value: AmountInput): number {
  if (value === null || value === undefined) return 0;
  const num = typeof value === 'number' ? value : parseFloat(value.toString());
  return Number.isNaN(num) ? 0 : num;
}

/** Arrondi au franc (deux décimales évitent les erreurs de flottant sur les sommes). */
export const roundMoney = (value: number): number => Math.round(value * 100) / 100;

/** Texte, ou « — » s'il est vide. */
export function orDash(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return DASH;
  const text = String(value).trim();
  return text ? text : DASH;
}

/** « 1 mois », « 3 mois ». */
export const monthsLabel = (months: number): string => `${months} mois`;

/** Jours entiers de `from` à `to` (UTC, minuit à minuit). */
export function daysBetween(from: Date, to: Date): number {
  const start = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate());
  const end = Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
  return Math.round((end - start) / 86_400_000);
}

/**
 * Remplace toute valeur de texte vide par « — » (le moteur de rendu afficherait `{{NOM}}`),
 * y compris dans les éléments des listes. Les clés d'identité de l'émetteur (`EMETTEUR_*`,
 * `COPROPRIETE_*`), les images (`__images`), la date et la référence du document restent telles quelles.
 */
export function fillBlanks<T extends Record<string, any>>(context: T): T {
  const keep = (key: string): boolean =>
    key.startsWith('EMETTEUR_') ||
    key.startsWith('COPROPRIETE_') ||
    key.startsWith('LOGO_') ||
    key === '__images' ||
    key === 'SIGNATURE_EMETTEUR' ||
    key === 'CACHET_EMETTEUR' ||
    key === 'DATE_EMISSION_DOCUMENT' ||
    key === 'REFERENCE_DOCUMENT';
  const fill = (value: unknown): unknown => {
    if (value === null || value === undefined) return DASH;
    if (typeof value === 'string') return value.trim() ? value : DASH;
    if (Array.isArray(value))
      return value.map(item => (item && typeof item === 'object' ? fillObject(item) : fill(item)));
    if (typeof value === 'object') return fillObject(value as Record<string, any>);
    return value;
  };
  const fillObject = (object: Record<string, any>): Record<string, any> => {
    const out: Record<string, any> = {};
    for (const [key, value] of Object.entries(object)) out[key] = keep(key) ? value : fill(value);
    return out;
  };
  return fillObject(context) as T;
}

// ---------------------------------------------------------------- sources

/**
 * Identifiant de source obligatoire pour ce type de document : absent = 400.
 * `label` : « le congé », « le dossier de sortie »…
 */
export function requireSourceId(id: string | null | undefined, message: string): string {
  if (!id) throw new BadRequestError(message);
  return id;
}

/**
 * Contrôle d'une source lue par `{ id, tenantId }` (jamais par l'identifiant seul) :
 * - ligne absente (inexistante ou d'une autre agence, indiscernables) : 404 ;
 * - ligne d'un AUTRE bail de la même agence : 400.
 */
export function assertSourceOfLease<T extends { leaseId?: string; lease_id?: string | null }>(
  row: T | null | undefined,
  leaseId: string,
  messages: { notFound: string; otherLease: string }
): T {
  if (!row) throw new NotFoundError(messages.notFound);
  const rowLeaseId = row.leaseId ?? row.lease_id ?? null;
  if (rowLeaseId !== leaseId) throw new BadRequestError(messages.otherLease);
  return row;
}

// ---------------------------------------------------------------- créance

export interface ClaimLine {
  /** « Loyer et charges de septembre 2026 », « Indemnité d’occupation de janvier 2027 »… */
  label: string;
  /** Échéance, « JJ/MM/AAAA ». */
  dueDate: string;
  /** Restant dû sur l'échéance, « 150 000 FCFA ». */
  remaining: string;
}

export interface ClaimBreakdownResult {
  rent: number;
  charges: number;
  penalties: number;
  occupancyIndemnities: number;
  costs: number;
  total: number;
  currency: string;
  /** Une ligne par échéance non soldée, de la plus ancienne à la plus récente. */
  lines: ClaimLine[];
  /** Frais de procédure à récupérer, non récupérés. */
  costLines: Array<{ label: string; remaining: string }>;
}

const MONTHS = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre'
];

/**
 * Créance du bail pour un document (mise en demeure, congé pour impayé…). Aucun calcul ici :
 * c'est `computeLegalClaimDetail` (lot 3) qui fait foi, ce contexte n'en met en forme que le résultat
 * (montants en nombres, libellés français, dates JJ/MM/AAAA).
 */
export async function loadDocumentClaim(
  tenantId: string,
  leaseId: string,
  options: { legalCaseId?: string | null; asOf?: Date } = {}
): Promise<ClaimBreakdownResult> {
  const detail = await computeLegalClaimDetail(prisma, tenantId, leaseId, options);
  const currency = currencyLabel(detail.currency);
  return {
    rent: detail.rentCents / 100,
    charges: detail.chargesCents / 100,
    penalties: detail.penaltiesCents / 100,
    occupancyIndemnities: detail.occupancyIndemnitiesCents / 100,
    costs: detail.costsCents / 100,
    total: detail.totalCents / 100,
    currency,
    lines: detail.lines.map(line => {
      const period = `${MONTHS[(line.periodMonth || 1) - 1]} ${line.periodYear}`;
      return {
        label: `${line.kind === 'OCCUPANCY_INDEMNITY' ? 'Indemnité d’occupation' : 'Loyer et charges'} de ${period}`,
        dueDate: formatDay(line.dueDate),
        remaining: formatMoney(line.remainingCents / 100, line.currency)
      };
    }),
    costLines: detail.costLines.map(cost => ({
      label: cost.label,
      remaining: formatMoney(cost.remainingCents / 100, cost.currency)
    }))
  };
}
