/**
 * Référentiel de procédure de contentieux (spec 053, lot 0, partie F).
 *
 * Données pures et versionnées : une réforme se traduit par une NOUVELLE version
 * dans `PROCEDURE_REFERENCE_VERSIONS` ; un dossier garde la `procedureVersion`
 * posée à son ouverture. Ce n'est pas un avis juridique : voir
 * specs/053-fin-de-bail-expulsion/research.md (§2 habitation, §3 professionnel),
 * à faire relire par un commissaire de justice ou un avocat avant mise en service.
 *
 * Garde-fou (spec.md, « Décisions proposées ») : aucune étape ne propose de couper
 * l'eau, l'électricité ou de changer une serrure. L'expulsion est une décision de
 * justice exécutée par un commissaire de justice ; l'application ne rédige pas ses actes.
 *
 * Références de date (`deadline.from`, `constraints[].field/after`) :
 *  - `stepData.<champ>`            : donnée saisie de l'étape ;
 *  - `step.<CODE>.doneAt`          : date de réalisation d'une étape précédente ;
 *  - `step.<CODE>.data.<champ>`    : donnée d'une étape précédente ;
 *  - plusieurs références séparées par `|` : la première qui donne une date est retenue.
 */
import type { DocumentType, LegalCasePhase, LegalCaseTrack } from '@prisma/client';
import { z } from 'zod';
import { BadRequestError } from '../../middleware/error-middleware';

export type ProcedureTrack = LegalCaseTrack;
export type ProcedurePhase = LegalCasePhase;

/** Forme d'un délai calculé, exposée telle quelle par `GET R/legal-procedure-reference`. */
export interface StepDeadline {
  from: string;
  days?: number;
  months?: number;
  kind: 'min' | 'max' | 'exact';
}

/**
 * Contraintes appliquées à l'écriture de l'étape (`assertStepData`) ou au calcul de
 * l'échéance (`computeStepDueDate`). Les messages sont en français brut.
 */
export type StepConstraint =
  /** Valeur numérique plafonnée (ex. délai de grâce : 3 mois au plus). */
  | { kind: 'MAX_VALUE'; field: string; max: number; message: string }
  /**
   * Écart de dates : `field` doit être ≥ `after` + `minDays` / `minMonths` et
   * ≤ `after` + `maxMonths`. `asDueDate` : la date saisie devient l'échéance.
   */
  | {
      kind: 'DATE_GAP';
      field: string;
      after: string;
      minDays?: number;
      minMonths?: number;
      maxMonths?: number;
      asDueDate?: boolean;
      message: string;
    }
  /** Le nombre de jours du délai vient d'un réglage d'agence (défaut : `deadline.days`). */
  | { kind: 'DAYS_FROM_SETTING'; setting: 'formalNoticeDays' }
  /** Le nombre de mois du délai vient d'une donnée saisie (défaut : `deadline.months`). */
  | { kind: 'MONTHS_FROM_FIELD'; field: string }
  /** Rappel automatique avant chaque audience de l'étape. */
  | { kind: 'HEARING_REMINDER'; daysBefore: number };

export interface ProcedureStepDefinition {
  /** Identifiant stable (MAJUSCULES_SNAKE), unique par trame ; stocké dans `LegalCaseStep.code`. */
  code: string;
  /** Libellé français brut ; l'API le traduit. */
  label: string;
  phase: ProcedurePhase;
  /** 1, 2, 3… croissant dans la trame. */
  position: number;
  optional: boolean;
  /** Toujours renseigné : texte de loi, ou « Pratique de l'agence (aucun texte) ». */
  legalRef: string;
  deadline: StepDeadline | null;
  constraints: StepConstraint[];
  /** Schéma zod strict des données de l'étape (`LegalCaseStep.data`). */
  dataSchema: z.ZodType;
  /** Types de documents proposés (data-model.md §6). */
  documents: DocumentType[];
  /** H7 : première étape judiciaire de la trame, bloquée sans accord du propriétaire. */
  requiresOwnerConsent: boolean;
}

export interface ProcedureReferenceVersion {
  version: string;
  /** Date du texte (AAAA-MM-JJ). */
  textDate: string;
  tracks: Record<ProcedureTrack, { steps: ProcedureStepDefinition[] }>;
}

/** Forme exposée par la route `legal-procedure-reference`. */
export interface ProcedureReferenceStepView {
  code: string;
  label: string;
  phase: ProcedurePhase;
  optional: boolean;
  legalRef: string;
  deadline: StepDeadline | null;
  suggestedDocTypes: DocumentType[];
  requiresOwnerConsent: boolean;
}

export interface ProcedureReferenceView {
  version: string;
  textDate: string;
  tracks: Record<ProcedureTrack, ProcedureReferenceStepView[]>;
}

const NO_TEXT = "Pratique de l'agence (aucun texte)";
const CCH = 'CCH (loi n° 2019-576 du 26 juin 2019)';
const LOI_2025 = 'loi n° 2025-221 du 28 mars 2025';
const AUDCG = 'AUDCG (OHADA)';

// ---------------------------------------------------------------------------
// Schémas de données (stricts : une clé inconnue est refusée)
// ---------------------------------------------------------------------------

const day = z.iso.date({ error: 'Date attendue au format AAAA-MM-JJ.' });
const money = z.string().regex(/^\d+(\.\d{1,2})?$/, 'Montant attendu (ex. 150000 ou 150000.50).');
const shortText = (max: number) => z.string().trim().min(1).max(max);

const remindersSchema = z.strictObject({
  lastReminderOn: day.optional(),
  remindersCount: z.number().int().min(0).max(100).optional()
});

const formalNoticeSchema = z.strictObject({
  sentOn: day.optional(),
  receivedOn: day.optional(),
  claimedAmount: money.optional()
});

const paymentPlanSchema = z.strictObject({
  signedOn: day.optional(),
  paymentPlanId: z.uuid().optional()
});

const ownerConsentProvisionSchema = z.strictObject({
  requestedOn: day.optional(),
  grantedOn: day.optional(),
  provisionReceivedOn: day.optional()
});

const terminationLetterSchema = z.strictObject({
  sentOn: day.optional(),
  receivedOn: day.optional(),
  deliveryProof: z.enum(['BAILIFF', 'REGISTERED_MAIL', 'SIGNED_RECEIPT', 'EMAIL_ACCEPTED']).optional()
});

const clauseRouteSchema = z.strictObject({
  resolutoryClause: z.boolean(),
  route: z.enum(['INTERIM_JUDGE', 'MERITS_JUDGE'])
});

const transmissionSchema = z.strictObject({
  transmittedOn: day,
  recipient: z.enum(['BAILIFF', 'LAWYER']).optional()
});

const summonsSchema = z.strictObject({
  filedOn: day.optional(),
  court: shortText(200).optional(),
  docketNumber: shortText(80).optional()
});

const creditorsSchema = z.strictObject({
  notifiedOn: day,
  creditorsCount: z.number().int().min(0).max(100).optional()
});

const decisionSchema = z.strictObject({
  decidedOn: day,
  result: z.enum(['EVICTION_ORDERED', 'DELAY_GRANTED', 'REJECTED']),
  appealFiledOn: day.optional()
});

const gracePeriodSchema = z.strictObject({
  /** Durée accordée. Le plafond (3 mois) est une contrainte, pour un message clair. */
  months: z.number().int().min(1),
  startOn: day.optional(),
  until: day.optional()
});

const commandToVacateSchema = z.strictObject({
  servedOn: day,
  /** Défaut : signification + 8 jours (valeur normalisée par `assertStepData`). */
  vacateBy: day.optional()
});

const executionSchema = z.strictObject({
  mode: z.enum(['VOLUNTARY_DEPARTURE', 'EVICTION']),
  executedOn: day,
  reportOn: day.optional(),
  operationsEndedOn: day.optional()
});

const leftBelongingsSchema = z.strictObject({
  inventoriedOn: day,
  storagePlace: shortText(300).optional(),
  summonedOn: day.optional(),
  /** Défaut : sommation + 2 mois, non renouvelables. */
  withdrawBy: day.optional()
});

const closingSchema = z.strictObject({
  repossessedOn: day.optional(),
  finalStatementOn: day.optional(),
  remainingClaim: money.optional(),
  archivedOn: day.optional()
});

const abandonmentReportSchema = z.strictObject({
  reportedOn: day,
  bailiffName: shortText(200).optional()
});

const doorOpeningSchema = z.strictObject({
  filedOn: day.optional(),
  orderedOn: day.optional()
});

const entryInventorySchema = z.strictObject({
  openedOn: day,
  inventoriedOn: day.optional(),
  storagePlace: shortText(300).optional()
});

const publicSaleSchema = z.strictObject({
  saleOn: day.optional(),
  proceeds: money.optional()
});

// ---------------------------------------------------------------------------
// Définitions d'étapes (la position est posée par `numbered`)
// ---------------------------------------------------------------------------

type StepInput = Omit<ProcedureStepDefinition, 'position' | 'requiresOwnerConsent'> & {
  requiresOwnerConsent?: boolean;
};

function numbered(steps: StepInput[]): ProcedureStepDefinition[] {
  return steps.map((s, index) => ({
    ...s,
    position: index + 1,
    requiresOwnerConsent: s.requiresOwnerConsent ?? false
  }));
}

const REMINDERS: StepInput = {
  code: 'REMINDERS',
  label: "Relances amiables (reprises de l'existant)",
  phase: 'AMICABLE',
  optional: true,
  legalRef: NO_TEXT,
  deadline: null,
  constraints: [],
  dataSchema: remindersSchema,
  documents: []
};

const PAYMENT_PLAN: StepInput = {
  code: 'PAYMENT_PLAN',
  label: "Protocole d'accord et échéancier de règlement (facultatif)",
  phase: 'AMICABLE',
  optional: true,
  legalRef: NO_TEXT,
  deadline: null,
  constraints: [],
  dataSchema: paymentPlanSchema,
  documents: ['PAYMENT_PLAN_AGREEMENT']
};

const OWNER_CONSENT_PROVISION: StepInput = {
  code: 'OWNER_CONSENT_PROVISION',
  label: 'Accord du propriétaire et provision pour les frais',
  phase: 'PRELIMINARY',
  optional: false,
  legalRef: NO_TEXT,
  deadline: null,
  constraints: [],
  dataSchema: ownerConsentProvisionSchema,
  documents: ['LEGAL_CASE_FOLLOWUP_SHEET']
};

const TRANSMISSION: StepInput = {
  code: 'TRANSMISSION_TO_BAILIFF_OR_LAWYER',
  label: "Transmission du dossier au commissaire de justice ou à l'avocat (bordereau et pièces)",
  phase: 'PRELIMINARY',
  optional: false,
  legalRef: NO_TEXT,
  deadline: null,
  constraints: [],
  dataSchema: transmissionSchema,
  documents: ['LEGAL_TRANSMITTAL_SLIP']
};

const DECISION: StepInput = {
  code: 'DECISION',
  label: 'Décision : expulsion ordonnée, délai accordé ou demande rejetée (appel éventuel)',
  phase: 'JUDICIAL',
  optional: false,
  legalRef: `${LOI_2025}, art. 1 et 2 (décision dans les 15 jours de l'appel de la cause ; appel jugé dans le mois)`,
  deadline: null,
  constraints: [],
  dataSchema: decisionSchema,
  documents: []
};

const COMMAND_TO_VACATE: StepInput = {
  code: 'COMMAND_TO_VACATE',
  label: "Signification de la décision et commandement d'avoir à libérer les locaux",
  phase: 'ENFORCEMENT',
  optional: false,
  legalRef: `${LOI_2025}, art. 4 (8 jours au moins après la signification)`,
  deadline: { from: 'stepData.servedOn', days: 8, kind: 'min' },
  constraints: [
    {
      kind: 'DATE_GAP',
      field: 'vacateBy',
      after: 'stepData.servedOn',
      minDays: 8,
      asDueDate: true,
      message:
        'La date de libération doit être au moins 8 jours après la signification du commandement (loi n° 2025-221, art. 4).'
    }
  ],
  dataSchema: commandToVacateSchema,
  documents: []
};

const EXECUTION: StepInput = {
  code: 'VACATING_OR_EVICTION',
  label:
    'Libération des lieux : départ volontaire (procès-verbal de reprise des lieux) ou expulsion (procès-verbal), décision de justice exécutée par un commissaire de justice',
  phase: 'ENFORCEMENT',
  optional: false,
  legalRef: `${LOI_2025}, art. 5, 6, 11, 12 et 13 (contestation des opérations : 8 jours)`,
  deadline: {
    from: 'stepData.operationsEndedOn|stepData.executedOn',
    days: 8,
    kind: 'max'
  },
  constraints: [],
  dataSchema: executionSchema,
  documents: ['VACATE_COMMITMENT']
};

const LEFT_BELONGINGS: StepInput = {
  code: 'LEFT_BELONGINGS',
  label: 'Biens laissés : inventaire, lieu de garde, sommation de les retirer',
  phase: 'ENFORCEMENT',
  optional: true,
  legalRef: `${LOI_2025}, art. 7 à 10 (2 mois, non renouvelables)`,
  deadline: { from: 'stepData.summonedOn', months: 2, kind: 'max' },
  constraints: [
    {
      kind: 'DATE_GAP',
      field: 'withdrawBy',
      after: 'stepData.summonedOn',
      maxMonths: 2,
      asDueDate: true,
      message:
        'Le délai pour retirer les biens est de 2 mois au plus après la sommation, non renouvelable (loi n° 2025-221, art. 7 à 10).'
    }
  ],
  dataSchema: leftBelongingsSchema,
  documents: []
};

const CASE_CLOSING: StepInput = {
  code: 'CASE_CLOSING',
  label: 'Clôture : reprise du bien, décompte final, créance restante, archivage',
  phase: 'CLOSING',
  optional: false,
  legalRef: NO_TEXT,
  deadline: null,
  constraints: [],
  dataSchema: closingSchema,
  documents: ['EXIT_FINAL_STATEMENT', 'LEGAL_CASE_FOLLOWUP_SHEET']
};

const GRACE_PERIOD: StepInput = {
  code: 'GRACE_PERIOD',
  label: 'Délai de grâce accordé par le juge (facultatif, 3 mois au plus)',
  phase: 'JUDICIAL',
  optional: true,
  legalRef: `CCH art. 446 et 447 ; ${LOI_2025}, art. 3 (3 mois au plus, sans prorogation ni recours)`,
  deadline: {
    from: 'stepData.startOn|step.DECISION.data.decidedOn',
    months: 3,
    kind: 'max'
  },
  constraints: [
    {
      kind: 'MAX_VALUE',
      field: 'months',
      max: 3,
      message: 'Le délai de grâce ne peut pas dépasser 3 mois, sans prorogation (CCH art. 446 et 447).'
    },
    { kind: 'MONTHS_FROM_FIELD', field: 'months' },
    {
      kind: 'DATE_GAP',
      field: 'until',
      after: 'stepData.startOn|step.DECISION.data.decidedOn',
      maxMonths: 3,
      asDueDate: true,
      message: 'Le délai de grâce ne peut pas dépasser 3 mois à compter de la décision (CCH art. 446 et 447).'
    }
  ],
  dataSchema: gracePeriodSchema,
  documents: []
};

// ---------------------------------------------------------------------------
// Trames de la version CI-2026-12-14
// ---------------------------------------------------------------------------

const HABITATION_STEPS = numbered([
  REMINDERS,
  {
    code: 'FORMAL_NOTICE',
    label: 'Mise en demeure de payer',
    phase: 'AMICABLE',
    optional: false,
    legalRef: NO_TEXT,
    // Délai fixé par l'agence (réglage `formalNoticeDays`), 8 jours par défaut.
    deadline: { from: 'stepData.receivedOn|stepData.sentOn', days: 8, kind: 'min' },
    constraints: [{ kind: 'DAYS_FROM_SETTING', setting: 'formalNoticeDays' }],
    dataSchema: formalNoticeSchema,
    documents: ['PAYMENT_FORMAL_NOTICE']
  },
  PAYMENT_PLAN,
  OWNER_CONSENT_PROVISION,
  {
    code: 'TERMINATION_REQUEST_LETTER',
    label: 'Lettre de demande de résiliation motivée, avec preuve de remise',
    phase: 'PRELIMINARY',
    optional: false,
    legalRef: `${CCH}, art. 443 et 444 (contestation : 30 jours à compter de la réception)`,
    deadline: { from: 'stepData.receivedOn', days: 30, kind: 'exact' },
    constraints: [],
    dataSchema: terminationLetterSchema,
    documents: ['TERMINATION_REQUEST_LETTER']
  },
  TRANSMISSION,
  {
    code: 'SUMMONS_INTERIM_JUDGE',
    label: 'Saisine du juge des référés et audiences',
    phase: 'JUDICIAL',
    optional: false,
    legalRef: `${CCH}, art. 445 ; ${LOI_2025}, art. 1 et 2`,
    deadline: null,
    constraints: [{ kind: 'HEARING_REMINDER', daysBefore: 3 }],
    dataSchema: summonsSchema,
    documents: [],
    requiresOwnerConsent: true
  },
  DECISION,
  GRACE_PERIOD,
  COMMAND_TO_VACATE,
  EXECUTION,
  LEFT_BELONGINGS,
  CASE_CLOSING
]);

const PROFESSIONAL_STEPS = numbered([
  REMINDERS,
  {
    code: 'FORMAL_NOTICE',
    label:
      "Mise en demeure préalable de l'article 133 de l'AUDCG (mentions obligatoires, délai d'un mois à compter de la réception)",
    phase: 'AMICABLE',
    optional: false,
    legalRef: `${AUDCG}, art. 133 (mise en demeure préalable à peine de nullité ; saisine du juge à défaut d'exécution dans 1 mois à compter de la réception)`,
    deadline: { from: 'stepData.receivedOn', months: 1, kind: 'min' },
    constraints: [],
    dataSchema: formalNoticeSchema,
    documents: ['PAYMENT_FORMAL_NOTICE']
  },
  PAYMENT_PLAN,
  OWNER_CONSENT_PROVISION,
  {
    code: 'RESOLUTORY_CLAUSE_ROUTE',
    label: 'Choix de la voie selon la clause résolutoire du bail (référé ou juge du fond)',
    phase: 'PRELIMINARY',
    optional: false,
    legalRef:
      'Jurisprudence (le juge des référés suppose une vraie clause résolutoire de plein droit) : à faire valider',
    deadline: null,
    constraints: [],
    dataSchema: clauseRouteSchema,
    documents: []
  },
  TRANSMISSION,
  {
    code: 'SUMMONS_COURT',
    label: 'Saisine de la juridiction compétente et audiences',
    phase: 'JUDICIAL',
    optional: false,
    legalRef: `${AUDCG}, art. 133 ; juridiction compétente : jurisprudence (à faire valider)`,
    deadline: null,
    constraints: [{ kind: 'HEARING_REMINDER', daysBefore: 3 }],
    dataSchema: summonsSchema,
    documents: [],
    requiresOwnerConsent: true
  },
  {
    code: 'NOTIFY_REGISTERED_CREDITORS',
    label:
      "Notification aux créanciers inscrits (copie de l'acte introductif d'instance ; pas de décision avant 1 mois)",
    phase: 'JUDICIAL',
    optional: false,
    legalRef: `${AUDCG}, art. 133 (pas de décision avant 1 mois)`,
    deadline: { from: 'stepData.notifiedOn', months: 1, kind: 'min' },
    constraints: [],
    dataSchema: creditorsSchema,
    documents: []
  },
  {
    ...DECISION,
    legalRef: `${AUDCG}, art. 133 (pas de décision avant 1 mois après la notification aux créanciers inscrits)`,
    constraints: [
      {
        kind: 'DATE_GAP',
        field: 'decidedOn',
        after: 'step.NOTIFY_REGISTERED_CREDITORS.data.notifiedOn',
        minMonths: 1,
        message:
          'La décision ne peut pas être antérieure à 1 mois après la notification aux créanciers inscrits (AUDCG, art. 133).'
      }
    ]
  },
  {
    ...COMMAND_TO_VACATE,
    legalRef: `${LOI_2025}, art. 4 et 14 (8 jours au moins après la signification)`
  },
  { ...EXECUTION, legalRef: `${LOI_2025}, art. 5, 6, 11 à 13 et 14 (contestation des opérations : 8 jours)` },
  { ...LEFT_BELONGINGS, legalRef: `${LOI_2025}, art. 7 à 10 et 14 (2 mois, non renouvelables)` },
  CASE_CLOSING
]);

const ABANDONMENT_STEPS = numbered([
  OWNER_CONSENT_PROVISION,
  {
    code: 'ABANDONMENT_REPORT',
    label: "Constat d'abandon des lieux par un commissaire de justice",
    phase: 'PRELIMINARY',
    optional: false,
    legalRef: 'CCH art. 451',
    deadline: null,
    constraints: [],
    dataSchema: abandonmentReportSchema,
    documents: []
  },
  {
    code: 'DOOR_OPENING_ORDER',
    label: "Ordonnance du juge des référés autorisant l'ouverture des portes",
    phase: 'JUDICIAL',
    optional: false,
    legalRef: 'CCH art. 451',
    deadline: null,
    constraints: [],
    dataSchema: doorOpeningSchema,
    documents: [],
    requiresOwnerConsent: true
  },
  {
    code: 'ENTRY_AND_INVENTORY',
    label: 'Ouverture des lieux et inventaire des biens, décision de justice exécutée par un commissaire de justice',
    phase: 'ENFORCEMENT',
    optional: false,
    legalRef: 'CCH art. 451',
    deadline: null,
    constraints: [],
    dataSchema: entryInventorySchema,
    documents: []
  },
  {
    code: 'PUBLIC_SALE',
    label: 'Vente publique des biens (facultatif)',
    phase: 'ENFORCEMENT',
    optional: true,
    legalRef: 'CCH art. 451',
    deadline: null,
    constraints: [],
    dataSchema: publicSaleSchema,
    documents: []
  },
  CASE_CLOSING
]);

export const CURRENT_PROCEDURE_VERSION = 'CI-2026-12-14';

export const PROCEDURE_REFERENCE_VERSIONS: Record<string, ProcedureReferenceVersion> = {
  'CI-2026-12-14': {
    version: 'CI-2026-12-14',
    textDate: '2026-12-14',
    tracks: {
      HABITATION: { steps: HABITATION_STEPS },
      PROFESSIONAL: { steps: PROFESSIONAL_STEPS },
      ABANDONMENT: { steps: ABANDONMENT_STEPS }
    }
  }
};

function requireVersion(version: string): ProcedureReferenceVersion {
  const found = PROCEDURE_REFERENCE_VERSIONS[version];
  if (!found) {
    throw new BadRequestError(`Version du référentiel de procédure inconnue : ${version}.`);
  }
  return found;
}

/** Étapes d'une trame, dans l'ordre. */
export function stepsOf(version: string, track: ProcedureTrack): ProcedureStepDefinition[] {
  return requireVersion(version).tracks[track].steps;
}

/** Définition d'une étape, ou `undefined` si le code n'appartient pas à la trame. */
export function getStepDefinition(
  version: string,
  track: ProcedureTrack,
  code: string
): ProcedureStepDefinition | undefined {
  return stepsOf(version, track).find(s => s.code === code);
}

/** Forme exposée par `GET R/legal-procedure-reference` (version courante par défaut). */
export function getProcedureReference(version: string = CURRENT_PROCEDURE_VERSION): ProcedureReferenceView {
  const ref = requireVersion(version);
  const view = (steps: ProcedureStepDefinition[]): ProcedureReferenceStepView[] =>
    steps.map(s => ({
      code: s.code,
      label: s.label,
      phase: s.phase,
      optional: s.optional,
      legalRef: s.legalRef,
      deadline: s.deadline,
      suggestedDocTypes: [...s.documents],
      requiresOwnerConsent: s.requiresOwnerConsent
    }));
  return {
    version: ref.version,
    textDate: ref.textDate,
    tracks: {
      HABITATION: view(ref.tracks.HABITATION.steps),
      PROFESSIONAL: view(ref.tracks.PROFESSIONAL.steps),
      ABANDONMENT: view(ref.tracks.ABANDONMENT.steps)
    }
  };
}
