/**
 * Calcul des délais d'un dossier de contentieux (spec 053, lot 0, data-model.md §8).
 * Pur : aucun accès base. Les dates sont des JOURS UTC (minuit UTC).
 *
 *  - `computeStepDueDate` : échéance d'une étape selon le référentiel ;
 *  - `assertStepData`     : valide et normalise les données d'une étape, applique ses
 *                           contraintes (400 `BadRequestError` en français) ;
 *  - `nextDeadlineOf`     : prochaine date utile d'un dossier.
 */
import { BadRequestError } from '../../middleware/error-middleware';
import type { ProcedureStepDefinition, StepConstraint } from './procedure-reference';

const DAY_MS = 86_400_000;

/** Étape déjà enregistrée du dossier, telle que l'utilise le calcul. */
export interface CaseStepFact {
  doneAt?: Date | string | null;
  data?: Record<string, unknown> | null;
}

/** Ce que le calcul sait du dossier. */
export interface LegalCaseFacts {
  /** Données saisies de l'étape en cours de calcul. */
  stepData?: Record<string, unknown> | null;
  /** Étapes déjà enregistrées, par code (dates de réalisation et données). */
  steps?: Record<string, CaseStepFact | undefined>;
  /** Réglages d'agence utiles. */
  settings?: { formalNoticeDays?: number | null };
}

// ---------------------------------------------------------------------------
// Dates (jours UTC)
// ---------------------------------------------------------------------------

/** Jour UTC d'une date, d'une chaîne AAAA-MM-JJ ou ISO ; `null` si invalide. */
export function parseDay(value: unknown): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : startOfUtcDay(value);
  }
  if (typeof value !== 'string' || value === '') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (m) {
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return d.getUTCMonth() === Number(m[2]) - 1 ? d : null;
  }
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : startOfUtcDay(d);
}

function startOfUtcDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function addDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * DAY_MS);
}

/** Mois calendaires ; jour ramené au dernier du mois si besoin (31 mai + 1 mois = 30 juin). */
function addMonths(d: Date, months: number): Date {
  const total = d.getUTCFullYear() * 12 + d.getUTCMonth() + months;
  const year = Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(d.getUTCDate(), last)));
}

function toDayString(d: Date): string {
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Résolution des références de date
// ---------------------------------------------------------------------------

function resolveOne(ref: string, stepData: Record<string, unknown>, facts: LegalCaseFacts): Date | null {
  const parts = ref.trim().split('.');
  if (parts[0] === 'stepData' && parts.length === 2) {
    return parseDay(stepData[parts[1]]);
  }
  if (parts[0] === 'step' && parts.length >= 3) {
    const step = facts.steps?.[parts[1]];
    if (!step) return null;
    if (parts[2] === 'doneAt' && parts.length === 3) return parseDay(step.doneAt);
    if (parts[2] === 'data' && parts.length === 4) return parseDay(step.data?.[parts[3]]);
  }
  return null;
}

/** Première référence (séparées par `|`) qui donne une date. */
function resolveRef(ref: string, stepData: Record<string, unknown>, facts: LegalCaseFacts): Date | null {
  for (const candidate of ref.split('|')) {
    const d = resolveOne(candidate, stepData, facts);
    if (d) return d;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Échéance d'une étape
// ---------------------------------------------------------------------------

/**
 * Échéance d'une étape, ou `null` (étape sans délai, ou date de départ inconnue).
 * Une date saisie qui fait foi (`asDueDate` : libération, retrait des biens, fin du
 * délai de grâce) l'emporte sur le calcul ; sinon départ + mois + jours.
 */
export function computeStepDueDate(stepDef: ProcedureStepDefinition, caseFacts: LegalCaseFacts): Date | null {
  const data = caseFacts.stepData ?? {};

  for (const c of stepDef.constraints) {
    if (c.kind === 'DATE_GAP' && c.asDueDate) {
      const entered = parseDay(data[c.field]);
      if (entered) return entered;
    }
  }

  const deadline = stepDef.deadline;
  if (!deadline) return null;
  const start = resolveRef(deadline.from, data, caseFacts);
  if (!start) return null;

  let days = deadline.days;
  let months = deadline.months;
  for (const c of stepDef.constraints) {
    if (c.kind === 'DAYS_FROM_SETTING') {
      const v = caseFacts.settings?.[c.setting];
      if (typeof v === 'number' && Number.isInteger(v) && v > 0) days = v;
    } else if (c.kind === 'MONTHS_FROM_FIELD') {
      const v = data[c.field];
      if (typeof v === 'number' && Number.isInteger(v) && v > 0) months = v;
    }
  }

  let due = start;
  if (months) due = addMonths(due, months);
  if (days) due = addDays(due, days);
  return due;
}

// ---------------------------------------------------------------------------
// Validation des données d'une étape
// ---------------------------------------------------------------------------

function checkConstraint(c: StepConstraint, data: Record<string, unknown>, facts: LegalCaseFacts): void {
  if (c.kind === 'MAX_VALUE') {
    const v = data[c.field];
    if (typeof v === 'number' && v > c.max) throw new BadRequestError(c.message);
    return;
  }
  if (c.kind === 'DATE_GAP') {
    const value = parseDay(data[c.field]);
    const after = resolveRef(c.after, data, facts);
    if (!value || !after) return;
    if (c.minDays !== undefined && value < addDays(after, c.minDays)) {
      throw new BadRequestError(c.message);
    }
    if (c.minMonths !== undefined && value < addMonths(after, c.minMonths)) {
      throw new BadRequestError(c.message);
    }
    if (c.maxMonths !== undefined && value > addMonths(after, c.maxMonths)) {
      throw new BadRequestError(c.message);
    }
  }
}

/**
 * Valide `data` par le `dataSchema` de l'étape, applique ses contraintes et renvoie les
 * données normalisées (ex. commandement : `vacateBy` absent = signification + 8 jours).
 * `caseFacts` (facultatif) permet les contrôles qui dépendent d'une étape précédente
 * (délai de grâce compté depuis la décision, décision après notification aux créanciers).
 */
export function assertStepData(
  stepDef: ProcedureStepDefinition,
  data: unknown,
  caseFacts: LegalCaseFacts = {}
): Record<string, unknown> {
  const parsed = stepDef.dataSchema.safeParse(data ?? {});
  if (!parsed.success) {
    throw new BadRequestError(
      `Données invalides pour l'étape « ${stepDef.label} ».`,
      parsed.error.issues.map(i => ({ field: i.path.join('.'), message: i.message }))
    );
  }
  const normalized: Record<string, unknown> = { ...(parsed.data as Record<string, unknown>) };

  // Valeur par défaut d'une date saisie qui fait foi : départ + délai minimal.
  for (const c of stepDef.constraints) {
    if (c.kind === 'DATE_GAP' && c.minDays !== undefined && normalized[c.field] === undefined) {
      const after = resolveRef(c.after, normalized, caseFacts);
      if (after) normalized[c.field] = toDayString(addDays(after, c.minDays));
    }
  }

  const ctx: LegalCaseFacts = { ...caseFacts, stepData: normalized };
  for (const c of stepDef.constraints) checkConstraint(c, normalized, ctx);
  return normalized;
}

// ---------------------------------------------------------------------------
// Prochaine échéance d'un dossier
// ---------------------------------------------------------------------------

export interface CaseDeadlineInput {
  status?: 'OPEN' | 'CLOSED' | string;
  steps: Array<{ status: string; dueDate?: Date | string | null }>;
  hearings?: Array<{ scheduledAt: Date | string; result: string }>;
}

/**
 * Prochaine date utile : minimum des échéances d'étapes non terminées (`TODO` ou
 * `IN_PROGRESS`, même dépassées) et des audiences à venir (`PENDING`, aujourd'hui ou
 * après). `null` si aucune, ou si le dossier est clos.
 */
export function nextDeadlineOf(legalCase: CaseDeadlineInput, today: Date = new Date()): Date | null {
  if (legalCase.status === 'CLOSED') return null;
  const todayDay = startOfUtcDay(today);
  const candidates: Date[] = [];

  for (const s of legalCase.steps) {
    if (s.status !== 'TODO' && s.status !== 'IN_PROGRESS') continue;
    const d = parseDay(s.dueDate);
    if (d) candidates.push(d);
  }
  for (const h of legalCase.hearings ?? []) {
    if (h.result !== 'PENDING') continue;
    const d = parseDay(h.scheduledAt);
    if (d && d >= todayDay) candidates.push(d);
  }

  if (candidates.length === 0) return null;
  return candidates.reduce((min, d) => (d < min ? d : min));
}
