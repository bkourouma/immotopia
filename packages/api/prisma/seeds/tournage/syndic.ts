/**
 * Jeu de données du tournage — partie B : syndic de copropriété.
 *
 * Pose, dans l'agence « Horizon Immobilier » (`ctx.tenantId`), la copropriété
 * « Résidence Les Palmiers » (Cocody, 40 lots, 10 000 tantièmes) et tout ce que
 * les vidéos 6 (fin), 7, 8, 9 et 10 des Matinales de l'Immobilier Digital
 * montrent à l'écran. Spécification : `tournage/SPEC.md`, partie B.
 *
 * ── Comptes de connexion des copropriétaires (instance de démonstration ONLY) ──
 * Portail copropriétaire (rôle CO_OWNER), mot de passe commun : `Palmiers2026!`
 *
 *   ibrahim.diallo@example.ci      M. Ibrahim Diallo (lot B12 + parking P04) — vidéo 8
 *   esther.yao@example.ci          Mme Esther Yao, présidente du conseil syndical
 *                                  (lots A03 + P01, mandataire de 2 lots à l'AG) — vidéo 9
 *   mamadou.soro@example.ci        M. Mamadou Soro (A08 + P02)        — figurant
 *   fatoumata.ouattara@example.ci  Mme Fatoumata Ouattara (A06 + P06) — figurante
 *   karim.dosso@example.ci         M. Karim Dosso (B01 + P07)         — figurant
 *
 * Le gestionnaire (Aïcha Traoré, ctx.managerUserId) est créé par `common.ts`.
 *
 * ── Ce qui est écrit par l'application, ce qui est écrit directement ──
 * Tout est écrit directement en base (Prisma), en respectant les invariants des
 * services de l'application : aucun service d'écriture de l'application ne peut
 * dater ses opérations dans le passé. La seule exception est l'émission des
 * quittances, confiée à `issueQuittancesForSettledCallsTx` (numérotation
 * Q-AAAA-NNNNNN, instantané figé) pour que les « quittances manquantes » de
 * l'écran de recouvrement se générent ensuite exactement comme en production.
 * Le plan comptable est celui du modèle SYSCOHADA de l'application
 * (`SYNDIC_CHART_TEMPLATE`) ; les encaissements portent `documentType`
 * `SYNDIC_CHARGE_PAYMENT` et les reversements `SYNDIC_GATEWAY_PAYOUT`, comme les
 * écritures que l'application passera elle-même pendant le tournage.
 *
 * ── Idempotence ──
 * À chaque passage : suppression puis recréation de la seule copropriété
 * `SYNDIC_PALMIERS_ID` de l'agence et de ce qui lui appartient (la cascade
 * Prisma et les suppressions ordonnées emportent lots, appels, paiements,
 * comptabilité, AG, mandats, déclarations…). Les contacts (marqueur
 * `[seed:tournage]`), l'immeuble support, les prestataires et les comptes de
 * portail sont créés ou mis à jour. Aucune autre agence ni copropriété n'est
 * touchée. Dates relatives à `TODAY` (2026-12-01), jamais à `new Date()`.
 *
 * Aucun envoi sortant : aucune notification n'est déclenchée (rien n'appelle
 * SMTP, SMS ni WhatsApp), et l'environnement d'envoi est neutralisé avant tout
 * import dynamique d'un module de l'application.
 */

import * as path from 'path';
import * as fs from 'fs';
import { randomUUID } from 'crypto';
import bcrypt from 'bcrypt';
import { PDFDocument, PDFFont, StandardFonts, rgb } from 'pdf-lib';
import { Prisma, PrismaClient } from '@prisma/client';
import { parsePeriodBounds } from '../../../src/lib/syndics/period';
import { getUploadsRoot } from '../../../src/utils/project-root';
import { assertNotProduction } from '../assert-not-production';
import { buildSyndicFundMovements, type FundPaymentInput } from '../syndic-demo-fund-movements';

// ═══════════════════════════════════════════════════════════════ état du module

/** Renseignés en tête de `seedTournageSyndic` ; les fonctions du moteur les lisent. */
let prisma: PrismaClient;
let TENANT_ID = '';
let CHART_TEMPLATE: ChartTemplateAccount[] = [];

type ChartTemplateAccount = {
  accountNumber: string;
  accountName: string;
  accountClass: number;
  accountType: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';
  parent?: string;
};

const SEED_TAG = '[seed:tournage]';
/** Jour du tournage : toutes les dates relatives en dépendent (jamais `new Date()`). */
const TODAY = new Date('2026-12-01T00:00:00Z');
const REFERENCE_DATE = TODAY;

/** Identifiants fixes (idempotence) : la copropriété et son immeuble support. */
const SYNDIC_PALMIERS_ID = '7a1f3c2e-5b4d-4e8a-9c21-0d2e7f6a1b21';
const PROPERTY_PALMIERS_ID = '7a1f3c2e-5b4d-4e8a-9c21-0d2e7f6a1b22';

/** Mot de passe commun des comptes de portail copropriétaire (voir l'en-tête). */
const PORTAL_PASSWORD = 'Palmiers2026!';

/** Racine des fichiers déposés : `UPLOADS_DIR` a le dernier mot, comme dans l'application. */
function uploadsRoot(): string {
  return getUploadsRoot(process.env.UPLOADS_DIR || null);
}

// ═══════════════════════════════════════════════════════════════ utilitaires

function d(y: number, m: number, day: number, h = 10, mi = 0): Date {
  return new Date(Date.UTC(y, m - 1, day, h, mi));
}
function addDays(date: Date, n: number): Date {
  return new Date(date.getTime() + n * 86400000);
}
function lastDayOfMonth(y: number, m: number): Date {
  return new Date(Date.UTC(y, m, 0, 17, 0));
}
function pad(n: number, w = 2): string {
  return String(n).padStart(w, '0');
}
function fmtDate(date: Date): string {
  return `${pad(date.getUTCDate())}/${pad(date.getUTCMonth() + 1)}/${date.getUTCFullYear()}`;
}
function fcfa(n: number): string {
  const s = Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${s} F CFA`;
}
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function rint(r: () => number, min: number, max: number): number {
  return min + Math.floor(r() * (max - min + 1));
}
function sum(values: number[]): number {
  return values.reduce((a, b) => a + b, 0);
}
function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Incohérence du jeu de démonstration : ${message}`);
}
function chunk<T>(items: T[], size = 1000): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
function slug(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

// ═══════════════════════════════════════════════════════════════ types

type Profile = 'ponctuel' | 'normal' | 'lent' | 'retardataire';
type Method = 'VIREMENT' | 'CHEQUE' | 'ESPECES' | 'ORANGE' | 'ONLINE' | 'PRELEVEMENT';
type DistKey = 'GENERAL_SHARES' | 'SPECIAL_SHARES' | 'EQUAL';
type Billing = 'monthly' | 'bimonthly' | 'quarterly' | 'annual' | 'bankfees' | 'none';
/** Journaux : BQ banque (et mobile money, comme l'application), CAI caisse, ACH achats, APP appels de fonds, OD divers. */
type JournalCode = 'APP' | 'BQ' | 'CAI' | 'ACH' | 'OD';
type LotKind = 'APARTMENT' | 'PARKING' | 'CELLAR' | 'COMMERCIAL';
type Majority = 'SIMPLE' | 'ABSOLUE' | 'DOUBLE';
type PaymentOrigin = 'MANUAL' | 'ONLINE' | 'DECLARED' | 'DIRECT_DEBIT';

/** Sous-compte 5521x (rang 1) du numéro de réception Orange Money, comme `ensureSyndicReceivingAccountTx`. */
const ORANGE_ACCOUNT = '55211';
const BANK_ACCOUNT = '521';
const CASH_ACCOUNT = '571';
const GATEWAY_ACCOUNT = '5525';

const METHOD_LABEL: Record<Method, string> = {
  VIREMENT: 'Virement bancaire',
  CHEQUE: 'Chèque',
  ESPECES: 'Espèces',
  ORANGE: 'Orange Money',
  ONLINE: 'Paiement en ligne (Orange Money)',
  PRELEVEMENT: 'Prélèvement bancaire'
};
const METHOD_TREASURY: Record<Method, { account: string; journal: JournalCode }> = {
  VIREMENT: { account: BANK_ACCOUNT, journal: 'BQ' },
  CHEQUE: { account: BANK_ACCOUNT, journal: 'BQ' },
  ESPECES: { account: CASH_ACCOUNT, journal: 'CAI' },
  ORANGE: { account: ORANGE_ACCOUNT, journal: 'BQ' },
  ONLINE: { account: GATEWAY_ACCOUNT, journal: 'BQ' },
  PRELEVEMENT: { account: BANK_ACCOUNT, journal: 'BQ' }
};
const METHOD_ORIGIN: Record<Method, PaymentOrigin> = {
  VIREMENT: 'MANUAL',
  CHEQUE: 'MANUAL',
  ESPECES: 'MANUAL',
  ORANGE: 'DECLARED',
  ONLINE: 'ONLINE',
  PRELEVEMENT: 'DIRECT_DEBIT'
};
/** Libellé du procès-verbal ; le code stocké en base (`MAJORITY_CODE`) est celui que l'application lit. */
const MAJORITY_LABEL: Record<Majority, string> = {
  SIMPLE: 'Article 24 - majorité simple des tantièmes exprimés',
  ABSOLUE: 'Article 25 - majorité absolue des tantièmes de tous les lots',
  DOUBLE: 'Article 26 - double majorité (copropriétaires et 2/3 des tantièmes)'
};
const MAJORITY_CODE: Record<Majority, string> = { SIMPLE: 'ARTICLE_24', ABSOLUE: 'ARTICLE_25', DOUBLE: 'ARTICLE_26' };

interface ContactDef {
  key: string;
  company?: { legalName: string; legalForm: 'SARL' | 'SA' | 'OTHER'; rccm: string; rep: string; repRole: string };
  civility?: 'MR' | 'MRS' | 'MS' | 'DR';
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  profession?: string;
  nationality?: string;
  address?: string;
  district?: string;
  city?: string;
  channel: 'CALL' | 'WHATSAPP' | 'EMAIL' | 'SMS';
  role?: 'COOWNER' | 'TENANT';
  roleEndedAt?: Date;
  profile?: Profile;
  methods?: Method[];
  note: string;
}

interface LotOwnerDef {
  key: string;
  from: Date;
  until?: Date;
  pct?: number;
  portal?: boolean;
}
interface LotDef {
  num: string;
  type: LotKind;
  desc: string;
  surface: number;
  shares: number;
  special?: number | null;
  owners: LotOwnerDef[];
  tenants?: { key: string; from: Date; until?: Date; billed: boolean; notes?: string }[];
}

interface SupplierDef {
  key: string;
  account: string;
  name: string;
  provider?: { specialty: string; email: string; phone: string };
}

interface LineDef {
  code: string;
  category: string;
  description: string;
  account: string;
  key: DistKey;
  billing: Billing;
  variance: number;
  supplier?: string;
}

interface BudgetDef {
  year: number;
  label: string;
  status: 'APPROVED' | 'CLOSED' | 'DRAFT';
  approvedAt: Date;
  resolution?: string; // "<clé AG>#<index de résolution>"
  amounts: Record<string, number>;
  suppliers?: Record<string, string>;
  descriptions?: Record<string, string>;
  quartersIssued: number;
  /** Émission et échéance propres à un trimestre (clé 1 à 4), quand elles s'écartent de l'usage. */
  quarterDates?: Record<number, { issue: Date; due: Date }>;
}

interface ExceptionalCallDef {
  period: string;
  label: string;
  issue: Date;
  due: Date;
  amount: number;
  account: string;
}
interface RepriseCallDef {
  period: string;
  label: string;
  issue: Date;
  due: Date;
  amounts: Record<string, number>;
}

interface ResolutionDef {
  title: string;
  description: string;
  majority: Majority;
  result: 'APPROVED' | 'REJECTED' | 'DEFERRED' | null;
  against?: string[];
  abstain?: string[];
  forOnly?: string[]; // si renseigné : seuls ces copropriétaires votent pour, les autres présents contre
  noVote?: boolean;
}
interface MeetingDef {
  key: string;
  type: 'ORDINARY' | 'EXTRAORDINARY';
  date: Date;
  end?: Date;
  location: string;
  status: 'COMPLETED' | 'PLANNED';
  absent: string[];
  proxies: [string, string][];
  resolutions: ResolutionDef[];
  agendaExtra: { title: string; discussions: string[] }[];
  discussions: string[][]; // discussions par résolution (même index)
}

interface ContractDef {
  key: string;
  supplier: string;
  nature: string;
  start: Date;
  end: Date | null;
  annual: number;
  status: 'ACTIVE' | 'EXPIRED' | 'TERMINATED';
  alertDays: number;
  lineCode?: string;
}

interface IncidentCostDef {
  type: 'SYNDICATE_BUDGET' | 'INSURANCE' | 'LOT_OWNER' | 'THIRD_PARTY';
  amount: number;
  supplier?: string;
  lot?: string;
  contract?: string;
  notes: string;
  reimbursedAt?: Date;
  /** Règlement de la facture du prestataire (sinon quelques jours après la facture). */
  payDate?: Date;
}
interface IncidentDef {
  type: 'BREAKDOWN' | 'LEAK' | 'VANDALISM' | 'SAFETY' | 'OTHER';
  urgency: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  status: 'REPORTED' | 'ASSIGNED' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
  reportedAt: Date;
  resolvedAt?: Date;
  reporter: string;
  lot?: string;
  asset?: string;
  provider?: string;
  description: string;
  costs?: IncidentCostDef[];
  ticket?: {
    title: string;
    category: 'PLUMBING' | 'ELECTRICITY' | 'AC' | 'OTHER';
    priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
    status: 'DECLARED' | 'IN_PROGRESS' | 'ASSIGNED' | 'RESOLVED' | 'CANCELED';
    location: string;
    resolution?: string;
    imputation: 'SYNDICATE' | 'LOT_OWNER' | 'LOT_TENANT' | 'MIXED';
  };
}

interface SpecialInvoiceDef {
  date: Date;
  payDate?: Date;
  supplier: string;
  account: string;
  lineCode?: string;
  amount: number;
  label: string;
}

interface ScheduleDef {
  lot: string;
  period: string;
  agreedAt: Date;
  status: 'ACTIVE' | 'COMPLETED' | 'DEFAULTED';
  instalments: { due: Date; paidAt?: Date }[];
}

interface OverridePayment {
  date: Date;
  frac?: number;
  rest?: boolean;
  amount?: number;
  method?: Method;
}

/** Avance versée par un lot : paiement sans appel, laissé en avance (aucune affectation). */
interface AdvanceDef {
  lot: string;
  date: Date;
  amount: number;
  method: Method;
}

interface PaymentMeta {
  paymentId: string;
  callId: string;
  lotId: string;
  lotNum: string;
  period: string;
  method: Method;
  amount: number;
  paidAt: Date;
  reference: string;
  ownerKey: string;
}

interface DocumentDef {
  title: string;
  type: 'REGULATION' | 'GENERAL_MEETING_MINUTES' | 'DIAGNOSTIC' | 'INSURANCE' | 'BUDGET' | 'OTHER';
  date: Date;
  expiresAt?: Date;
  body: string[];
  meeting?: string;
}

interface CoproDef {
  id: string;
  code: string;
  name: string;
  address: string;
  registrationNo: string;
  cadastral: string;
  buildings: number;
  manager: string;
  managementStart: Date;
  property: {
    id: string;
    reference: string;
    title: string;
    description: string;
    address: string;
    zone: string;
    commune: string;
    surface: number;
    floors: number;
    units: number;
    parkings: number;
    elevator: boolean;
    createdAt: Date;
  };
  contacts: ContactDef[];
  lots: LotDef[];
  totalShares: number;
  suppliers: SupplierDef[];
  lines: LineDef[];
  budgets: BudgetDef[];
  exceptional: ExceptionalCallDef[];
  reprise?: RepriseCallDef;
  years: number[];
  opening: { date: Date; label: string; bank: number; roulement: number; travaux: number };
  meetings: MeetingDef[];
  contracts: ContractDef[];
  assets: { key: string; name: string; category: string; last?: Date; next?: Date; notes: string }[];
  incidents: IncidentDef[];
  specialInvoices: SpecialInvoiceDef[];
  fundTransfers: { date: Date; amount: number; label: string }[];
  schedules: ScheduleDef[];
  overrides: Record<string, OverridePayment[]>; // clé : "<lot>|<période>"
  waivers: Record<string, { date: Date; reason: string }>; // clé : "<lot>|<période>"
  waiveFirstPenalty: string[]; // clés de copropriétaires
  documents: DocumentDef[];
  bank: { name: string; iban: string };
  mobileNumbers: { orange: string };
  advances: AdvanceDef[];
  /** Remise de prélèvement (numérotation PRL-AAAA-NNNN) : lots prélevés, dans l'ordre des lignes. */
  directDebit: { year: number; sequence: number; lots: string[] };
  /** Les écritures antérieures à cette date sont verrouillées (période close). */
  lockBefore: Date;
}

// ═══════════════════════════════════════════════════════════════ contacts, prestataires, immeubles (upsert)

async function upsertContacts(defs: ContactDef[]): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  for (const c of defs) {
    const existing = await prisma.crmContact.findUnique({
      where: { tenantId_email: { tenantId: TENANT_ID, email: c.email } },
      select: { id: true, internalNotes: true }
    });
    if (existing && !(existing.internalNotes ?? '').includes(SEED_TAG)) {
      throw new Error(`Le contact ${c.email} existe déjà sans le marqueur ${SEED_TAG} : le seed refuse de l'écraser.`);
    }
    const data = {
      contactType: c.company ? ('COMPANY' as const) : ('PERSON' as const),
      civility: c.civility ?? null,
      firstName: c.firstName,
      lastName: c.lastName,
      legalName: c.company?.legalName ?? null,
      legalForm: c.company?.legalForm ?? null,
      rccm: c.company?.rccm ?? null,
      representativeName: c.company?.rep ?? null,
      representativeRole: c.company?.repRole ?? null,
      phonePrimary: c.phone,
      whatsappNumber: c.channel === 'WHATSAPP' ? c.phone : null,
      address: c.address ?? null,
      city: c.city ?? (c.address ? null : 'Abidjan'),
      district: c.district ?? null,
      country: c.address && !c.address.includes('Abidjan') ? null : "Côte d'Ivoire",
      nationality: c.nationality ?? (c.company ? null : 'Ivoirienne'),
      profession: c.profession ?? null,
      preferredLanguage: 'fr',
      preferredContactChannel: c.channel,
      status: 'ACTIVE_CLIENT' as const,
      source: 'Syndic de copropriété',
      internalNotes: c.note
    };
    const row = existing
      ? await prisma.crmContact.update({ where: { id: existing.id }, data, select: { id: true } })
      : await prisma.crmContact.create({
          data: { ...data, tenantId: TENANT_ID, email: c.email },
          select: { id: true }
        });
    ids.set(c.key, row.id);

    if (c.role) {
      const role = await prisma.crmContactRole.findFirst({
        where: { tenantId: TENANT_ID, contactId: row.id, role: c.role },
        select: { id: true }
      });
      const roleData = {
        active: !c.roleEndedAt,
        endedAt: c.roleEndedAt ?? null,
        metadata: { source: SEED_TAG }
      };
      if (role) {
        await prisma.crmContactRole.update({ where: { id: role.id }, data: roleData });
      } else {
        await prisma.crmContactRole.create({
          data: { ...roleData, tenantId: TENANT_ID, contactId: row.id, role: c.role, startedAt: d(2023, 1, 1) }
        });
      }
    }
  }
  return ids;
}

async function upsertProviders(defs: SupplierDef[]): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  for (const s of defs) {
    if (!s.provider) continue;
    const existing = await prisma.serviceProvider.findFirst({
      where: { tenantId: TENANT_ID, name: s.name },
      select: { id: true }
    });
    const row = existing
      ? await prisma.serviceProvider.update({
          where: { id: existing.id },
          data: { specialty: s.provider.specialty, email: s.provider.email, phone: s.provider.phone },
          select: { id: true }
        })
      : await prisma.serviceProvider.create({
          data: {
            tenantId: TENANT_ID,
            name: s.name,
            specialty: s.provider.specialty,
            email: s.provider.email,
            phone: s.provider.phone
          },
          select: { id: true }
        });
    ids.set(s.key, row.id);
  }
  return ids;
}

async function upsertProperty(def: CoproDef, ownerUserId: string | null) {
  const p = def.property;
  const clash = await prisma.property.findFirst({
    where: { tenantId: TENANT_ID, internalReference: p.reference, NOT: { id: p.id } },
    select: { id: true }
  });
  if (clash) throw new Error(`La référence ${p.reference} est déjà portée par un autre bien (${clash.id}).`);
  // L'upsert par id ne doit jamais emporter le bien d'une autre agence.
  const foreign = await prisma.property.findFirst({
    where: { id: p.id, NOT: { tenantId: TENANT_ID } },
    select: { tenantId: true }
  });
  if (foreign)
    throw new Error(`Le bien ${p.id} appartient à une autre agence (${foreign.tenantId}) : utiliser DEMO_ID_SALT.`);
  const data = {
    internalReference: p.reference,
    propertyType: 'IMMEUBLE' as const,
    ownershipType: 'TENANT' as const,
    tenantId: TENANT_ID,
    ownerUserId,
    title: p.title,
    description: p.description,
    address: p.address,
    locationZone: p.zone,
    surfaceArea: p.surface,
    status: 'AVAILABLE' as const,
    isPublished: false,
    availability: 'UNAVAILABLE' as const,
    typeSpecificData: {
      region: "District Autonome d'Abidjan",
      commune: p.commune,
      country: "Côte d'Ivoire",
      elevator: p.elevator,
      units_count: p.units,
      floors_count: p.floors,
      parking_spaces: p.parkings,
      copropriete: def.name,
      seed: SEED_TAG
    }
  };
  await prisma.property.upsert({
    where: { id: p.id },
    create: { id: p.id, ...data, createdAt: p.createdAt },
    update: data
  });
}

// ═══════════════════════════════════════════════════════════════ PDF

const WINANSI_EXTRA = '’‘“”–—…•œŒ€«»';
function pdfSafe(s: string): string {
  return s
    .replace(/[\u202f\u00a0]/g, ' ')
    .split('')
    .map(ch => {
      const c = ch.charCodeAt(0);
      if ((c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) || WINANSI_EXTRA.includes(ch)) return ch;
      return '-';
    })
    .join('');
}

async function writePdf(filePath: string, header: string, title: string, paragraphs: string[]) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  let page = doc.addPage([595, 842]);
  let y = 790;
  const margin = 50;
  const width = 495;
  const newPage = () => {
    page = doc.addPage([595, 842]);
    y = 790;
  };
  const write = (text: string, f: PDFFont, size: number, color = rgb(0.1, 0.1, 0.15)) => {
    const words = pdfSafe(text).split(' ');
    let line = '';
    const flush = () => {
      if (y < 60) newPage();
      page.drawText(line, { x: margin, y, size, font: f, color });
      y -= size + 5;
      line = '';
    };
    for (const w of words) {
      const candidate = line ? `${line} ${w}` : w;
      if (f.widthOfTextAtSize(candidate, size) > width && line) {
        flush();
        line = w;
      } else {
        line = candidate;
      }
    }
    if (line) flush();
  };
  write(header, bold, 10, rgb(0.05, 0.2, 0.45));
  write('Syndic : Horizon Immobilier — Abidjan', font, 9, rgb(0.35, 0.35, 0.4));
  y -= 14;
  write(title, bold, 15);
  y -= 8;
  for (const p of paragraphs) {
    if (p.startsWith('## ')) {
      y -= 6;
      write(p.slice(3), bold, 11);
    } else {
      write(p, font, 10);
    }
    y -= 3;
  }
  y -= 20;
  write('Document de démonstration généré par ImmoTopia.', font, 8, rgb(0.5, 0.5, 0.55));
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, await doc.save());
}

// ═══════════════════════════════════════════════════════════════ moteur

/** Identifiants et détails que le moteur transmet à la pose des éléments hors moteur (voir `seedTournageSyndic`). */
interface EngineExtras {
  lotIdByNum: Map<string, string>;
  /** Appel par « <lot>|<période> ». */
  callByKey: Map<string, { id: string; amount: number; dueDate: Date }>;
  paymentMeta: PaymentMeta[];
  settledCalls: { callId: string; lotId: string; lotNum: string; period: string; settledAt: Date }[];
  payouts: { reference: string; date: Date; amount: number; account: string }[];
  incidentIdByIndex: Map<number, string>;
  incidentInvoices: Map<
    number,
    {
      entryId: string;
      payEntryId: string | null;
      date: Date;
      payDate: Date | null;
      supplier: string;
      amount: number;
      label: string;
    }
  >;
  providerIds: Map<string, string>;
  budgetIdByYear: Map<number, string>;
  meetingIds: Map<string, string>;
  budgetLineIds: Map<string, string>;
  fundTravauxId: string;
  fundRoulementId: string;
  contractIds: Map<string, string>;
  accountIdByNumber: Map<string, string>;
}
interface EngineResult {
  summary: Summary;
  extra: EngineExtras;
}

interface Summary {
  name: string;
  id: string;
  address: string;
  lots: number;
  years: { year: number; budget: number; called: number; collected: number; outstanding: number; meetings: number }[];
  counts: Record<string, number>;
  funds: { roulement: number; travaux: number };
  bank: number;
}

async function seedCopro(
  def: CoproDef,
  contactIds: Map<string, string>,
  providerIds: Map<string, string>
): Promise<EngineResult> {
  const rng = mulberry32(hash(def.code));
  const cid = (key: string): string => {
    const id = contactIds.get(key);
    assert(id, `contact inconnu ${key}`);
    return id;
  };
  const contactByKey = new Map(def.contacts.map(c => [c.key, c]));
  const supplierByKey = new Map(def.suppliers.map(s => [s.key, s]));

  // ─────────────────────────────── lots
  assert(sum(def.lots.map(l => l.shares)) === def.totalShares, `${def.name} : tantièmes ≠ ${def.totalShares}`);
  const lots = def.lots.map(l => ({ ...l, id: randomUUID() }));
  const lotByNum = new Map(lots.map(l => [l.num, l]));
  const sortedLots = [...lots].sort((a, b) => a.num.localeCompare(b.num));
  const primaryAt = (lot: LotDef, date: Date): LotOwnerDef => {
    const current = lot.owners.filter(o => o.from <= date && (!o.until || date < o.until));
    return current[0] ?? lot.owners.find(o => !o.until) ?? lot.owners[0];
  };
  const currentOwner = (lot: LotDef): LotOwnerDef =>
    lot.owners.find(o => !o.until) ?? lot.owners[lot.owners.length - 1];
  const ownerName = (key: string): string => {
    const c = contactByKey.get(key);
    if (!c) return key;
    return c.company ? c.company.legalName : `${c.firstName} ${c.lastName}`;
  };

  const lotRows: Prisma.SyndicateLotCreateManyInput[] = lots.map(l => {
    const owner = currentOwner(l);
    return {
      id: l.id,
      syndicateId: def.id,
      coownerId: cid(owner.key),
      ownerContactId: cid(owner.key),
      lotNumber: l.num,
      lotType: l.type,
      generalShares: l.shares,
      specialShares: l.special ?? null,
      ownerSince: owner.from,
      createdAt: def.managementStart
    };
  });

  const ownerProfiles: Prisma.LotOwnerProfileCreateManyInput[] = [];
  const tenantProfiles: Prisma.LotTenantProfileCreateManyInput[] = [];
  const assignments: Prisma.LotTenantAssignmentCreateManyInput[] = [];
  for (const l of lots) {
    for (const o of l.owners) {
      const c = contactByKey.get(o.key);
      ownerProfiles.push({
        lotId: l.id,
        contactId: cid(o.key),
        ownershipPercentage: o.pct ?? 100,
        ownedSince: o.from,
        ownedUntil: o.until ?? null,
        portalAccessEnabled: Boolean(o.portal) && !o.until,
        portalAccessToken: o.portal && !o.until ? randomUUID() : null,
        notificationPrefs: {
          email: true,
          sms: c?.channel === 'SMS' || c?.channel === 'CALL',
          whatsapp: c?.channel === 'WHATSAPP'
        },
        isActive: !o.until,
        createdAt: o.from > def.managementStart ? o.from : def.managementStart
      });
    }
    for (const t of l.tenants ?? []) {
      tenantProfiles.push({
        lotId: l.id,
        contactId: cid(t.key),
        tenantSince: t.from,
        tenantUntil: t.until ?? null,
        chargesBilledToTenant: t.billed,
        isCurrent: !t.until,
        createdAt: t.from > def.managementStart ? t.from : def.managementStart
      });
      assignments.push({
        lotId: l.id,
        tenantId: cid(t.key),
        startDate: t.from,
        endDate: t.until ?? null,
        isActive: !t.until,
        notes: t.notes ?? (t.billed ? 'Charges récupérables refacturées au locataire' : null),
        createdAt: t.from > def.managementStart ? t.from : def.managementStart
      });
    }
  }

  // ─────────────────────────────── plan comptable & journaux
  const accounts: Prisma.ChartOfAccountCreateManyInput[] = [];
  const accountId = new Map<string, string>();
  const addAccount = (
    num: string,
    name: string,
    cls: number,
    type: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE',
    parent?: string,
    aux = false
  ) => {
    const id = randomUUID();
    accountId.set(num, id);
    accounts.push({
      id,
      syndicateId: def.id,
      tenantId: TENANT_ID,
      scope: 'SYNDICATE',
      accountNumber: num,
      accountName: name,
      accountClass: cls,
      accountType: type,
      isAuxiliary: aux,
      parentAccountId: parent ? (accountId.get(parent) ?? null) : null,
      createdAt: def.managementStart
    });
  };
  // Plan SYSCOHADA modèle de l'application (SYNDIC_CHART_TEMPLATE), plus le sous-compte du numéro de
  // réception Orange Money (5521 + rang, parent 552) que l'application alloue à la création du numéro.
  for (const item of CHART_TEMPLATE) {
    addAccount(item.accountNumber, item.accountName, item.accountClass, item.accountType, item.parent);
  }
  addAccount(ORANGE_ACCOUNT, 'Orange Money 07 •• •• •• 90', 5, 'ASSET', '552');

  const journals: Prisma.AccountingJournalCreateManyInput[] = [];
  const journalId = new Map<string, string>();
  const journalDefs: { code: JournalCode; type: 'GENERAL' | 'BANK' | 'CASH' | 'CHARGES'; label: string }[] = [
    { code: 'ACH', type: 'CHARGES', label: 'Achats et prestataires' },
    { code: 'BQ', type: 'BANK', label: 'Banque' },
    { code: 'CAI', type: 'CASH', label: 'Caisse' },
    { code: 'APP', type: 'GENERAL', label: 'Appels de fonds' },
    { code: 'OD', type: 'GENERAL', label: 'Opérations diverses' }
  ];
  for (const y of def.years) {
    for (const j of journalDefs) {
      const id = randomUUID();
      journalId.set(`${y}:${j.code}`, id);
      journals.push({
        id,
        syndicateId: def.id,
        tenantId: TENANT_ID,
        scope: 'SYNDICATE',
        journalType: j.type,
        label: j.label,
        code: j.code,
        fiscalYear: y,
        createdAt: d(y, 1, 1, 7)
      });
    }
  }

  // Écritures : construites en mémoire, références attribuées à la fin par ordre chronologique.
  type EntryDraft = {
    row: Prisma.JournalEntryCreateManyInput & { id: string };
    journal: JournalCode;
    year: number;
    order: number;
    explicitRef?: string;
  };
  const entryDrafts: EntryDraft[] = [];
  const entryLines: Prisma.JournalEntryLineCreateManyInput[] = [];
  const accBalance = new Map<string, number>();
  /** Solde du compte 450 par lot (débit − crédit) : doit égaler le compte copropriétaire du lot. */
  const lotLedger = new Map<string, number>();
  let entryOrder = 0;
  const addEntry = (o: {
    date: Date;
    journal: JournalCode;
    description: string;
    sourceType: 'CHARGE_PAYMENT' | 'MANUAL' | 'PENALTY' | 'FUND';
    sourceId?: string;
    /** Pièce d'origine (clé d'idempotence de l'application avec `sourceId`) : encaissement, reversement… */
    documentType?: string;
    ref?: string;
    lines: { acc: string; debit?: number; credit?: number; label: string; lotId?: string }[];
  }): string => {
    const year = o.date.getUTCFullYear();
    const jid = journalId.get(`${year}:${o.journal}`);
    assert(jid, `journal ${o.journal} ${year} absent pour ${def.name}`);
    const debit = sum(o.lines.map(l => l.debit ?? 0));
    const credit = sum(o.lines.map(l => l.credit ?? 0));
    assert(debit === credit && debit > 0, `écriture déséquilibrée « ${o.description} » (${debit} / ${credit})`);
    const id = randomUUID();
    entryDrafts.push({
      row: {
        id,
        journalId: jid,
        tenantId: TENANT_ID,
        entryDate: o.date,
        reference: '',
        description: o.description,
        sourceType: o.sourceType,
        documentType: o.documentType ?? null,
        documentId: o.documentType ? (o.sourceId ?? null) : null,
        sourceId: o.sourceId ?? null,
        isLocked: o.date < def.lockBefore,
        createdAt: o.date
      },
      journal: o.journal,
      year,
      order: entryOrder++,
      explicitRef: o.ref
    });
    o.lines.forEach((l, i) => {
      const acc = accountId.get(l.acc);
      assert(acc, `compte ${l.acc} absent du plan de ${def.name}`);
      entryLines.push({
        entryId: id,
        accountId: acc,
        lotId: l.lotId ?? null,
        debit: l.debit ?? 0,
        credit: l.credit ?? 0,
        label: l.label,
        createdAt: new Date(o.date.getTime() + i)
      });
      accBalance.set(l.acc, (accBalance.get(l.acc) ?? 0) + (l.debit ?? 0) - (l.credit ?? 0));
      if (l.acc === '450' && l.lotId) {
        lotLedger.set(l.lotId, (lotLedger.get(l.lotId) ?? 0) + (l.debit ?? 0) - (l.credit ?? 0));
      }
    });
    return id;
  };

  // Soldes d'ouverture
  const openingLines: { acc: string; debit?: number; credit?: number; label: string; lotId?: string }[] = [
    { acc: BANK_ACCOUNT, debit: def.opening.bank, label: 'Solde bancaire repris' }
  ];
  if (def.reprise) {
    for (const [num, amount] of Object.entries(def.reprise.amounts)) {
      const lot = lotByNum.get(num);
      assert(lot, `lot ${num} inconnu (reprise)`);
      openingLines.push({ acc: '450', debit: amount, label: `Arriérés repris — lot ${num}`, lotId: lot.id });
    }
  }
  openingLines.push({ acc: '101', credit: def.opening.roulement, label: 'Fonds de roulement repris' });
  openingLines.push({ acc: '105', credit: def.opening.travaux, label: 'Fonds de travaux repris' });
  addEntry({
    date: def.opening.date,
    journal: 'OD',
    description: def.opening.label,
    sourceType: 'FUND',
    lines: openingLines
  });

  // ─────────────────────────────── assemblées générales
  const meetingRows: Prisma.GeneralMeetingCreateManyInput[] = [];
  const agendaRows: Prisma.GMAgendaItemCreateManyInput[] = [];
  const resolutionRows: Prisma.GMResolutionCreateManyInput[] = [];
  const voteRows: Prisma.GMVoteCreateManyInput[] = [];
  const proxyRows: Prisma.GMProxyCreateManyInput[] = [];
  const resolutionIds = new Map<string, string>();
  const meetingIds = new Map<string, string>();
  const meetingSummaries = new Map<string, string[]>();
  for (const m of def.meetings) {
    const id = randomUUID();
    meetingIds.set(m.key, id);
    const presentLots = sortedLots.filter(l => !m.absent.includes(primaryAt(l, m.date).key));
    const presentShares = sum(presentLots.map(l => l.shares));
    const quorum = m.status === 'COMPLETED' ? Math.round((presentShares / def.totalShares) * 10000) / 100 : null;
    meetingRows.push({
      id,
      syndicateId: def.id,
      type: m.type,
      scheduledAt: m.date,
      startTime: m.status === 'COMPLETED' ? m.date : null,
      endTime: m.end ?? null,
      location: m.location,
      quorum,
      status: m.status,
      minutesUrl: m.status === 'COMPLETED' ? `/uploads/syndics/${def.id}/documents/pv-${slug(m.key)}.pdf` : null,
      createdAt: addDays(m.date, -30)
    });
    const pv: string[] = [
      `${m.type === 'ORDINARY' ? 'Assemblée générale ordinaire' : 'Assemblée générale extraordinaire'} du ${fmtDate(m.date)}, ${m.location}.`,
      `Lots présents ou représentés : ${presentLots.length} sur ${lots.length}, soit ${presentShares} / ${def.totalShares} tantièmes (${quorum ?? 0} %).`
    ];
    for (const [g, r] of m.proxies) pv.push(`Pouvoir : ${ownerName(g)} représenté(e) par ${ownerName(r)}.`);
    let order = 1;
    m.resolutions.forEach((res, idx) => {
      agendaRows.push({
        meetingId: id,
        orderIndex: order++,
        title: res.title,
        discussions: m.discussions[idx] ?? [],
        createdAt: addDays(m.date, -30)
      });
      const rid = randomUUID();
      resolutionIds.set(`${m.key}#${idx}`, rid);
      let votesFor = 0;
      let votesAgainst = 0;
      let votesAbstain = 0;
      let sharesFor = 0;
      let sharesAgainst = 0;
      if (m.status === 'COMPLETED' && !res.noVote) {
        for (const l of presentLots) {
          const voter = primaryAt(l, m.date).key;
          let choice: 'FOR' | 'AGAINST' | 'ABSTAIN';
          if ((res.abstain ?? []).includes(voter)) choice = 'ABSTAIN';
          else if (res.forOnly) choice = res.forOnly.includes(voter) ? 'FOR' : 'AGAINST';
          else choice = (res.against ?? []).includes(voter) ? 'AGAINST' : 'FOR';
          voteRows.push({ resolutionId: rid, lotId: l.id, vote: choice, createdAt: m.end ?? m.date });
          if (choice === 'FOR') {
            votesFor++;
            sharesFor += l.shares;
          } else if (choice === 'AGAINST') {
            votesAgainst++;
            sharesAgainst += l.shares;
          } else votesAbstain++;
        }
        const passes =
          res.majority === 'SIMPLE'
            ? sharesFor > sharesAgainst
            : res.majority === 'ABSOLUE'
              ? sharesFor * 2 > def.totalShares
              : sharesFor * 3 >= def.totalShares * 2 && votesFor * 2 > lots.length;
        if (res.result === 'APPROVED') {
          assert(passes && votesFor > votesAgainst, `${m.key} « ${res.title} » devrait être adoptée (${sharesFor})`);
        } else if (res.result === 'REJECTED') {
          assert(!passes && votesFor < votesAgainst, `${m.key} « ${res.title} » devrait être rejetée (${sharesFor})`);
        }
      }
      resolutionRows.push({
        id: rid,
        meetingId: id,
        title: res.title,
        description: res.description,
        majorityRule: MAJORITY_CODE[res.majority],
        result: res.result,
        votesFor,
        votesAgainst,
        votesAbstain,
        sharesFor,
        createdAt: addDays(m.date, -30)
      });
      if (m.status === 'COMPLETED') {
        const verdict = res.result === 'APPROVED' ? 'ADOPTÉE' : res.result === 'REJECTED' ? 'REJETÉE' : 'AJOURNÉE';
        pv.push(`## Résolution n° ${idx + 1} — ${res.title}`);
        pv.push(res.description);
        pv.push(...(m.discussions[idx] ?? []).map(x => `Débats : ${x}`));
        pv.push(`${MAJORITY_LABEL[res.majority]}.`);
        if (!res.noVote) {
          pv.push(
            `Pour : ${votesFor} lots (${sharesFor} tantièmes) — Contre : ${votesAgainst} lots (${sharesAgainst} tantièmes) — Abstention : ${votesAbstain} lots.`
          );
        }
        pv.push(`Résolution ${verdict}.`);
      }
    });
    for (const extra of m.agendaExtra) {
      agendaRows.push({
        meetingId: id,
        orderIndex: order++,
        title: extra.title,
        discussions: extra.discussions,
        createdAt: addDays(m.date, -30)
      });
      if (m.status === 'COMPLETED' && extra.discussions.length) {
        pv.push(`## ${extra.title}`);
        pv.push(...extra.discussions);
      }
    }
    for (const [g, r] of m.proxies) {
      proxyRows.push({
        meetingId: id,
        grantorContactId: cid(g),
        representativeContactId: cid(r),
        createdAt: addDays(m.date, -3)
      });
    }
    if (m.end) pv.push(`La séance est levée à ${pad(m.end.getUTCHours())}h${pad(m.end.getUTCMinutes())}.`);
    meetingSummaries.set(m.key, pv);
  }

  // ─────────────────────────────── budgets & allocations
  const distribute = (amount: number, key: DistKey): Map<string, number> => {
    let weights = sortedLots.map(() => 1);
    if (key === 'GENERAL_SHARES') weights = sortedLots.map(l => l.shares);
    if (key === 'SPECIAL_SHARES') {
      const w = sortedLots.map(l => l.special ?? 0);
      if (w.some(x => x > 0)) weights = w;
    }
    const total = sum(weights);
    let last = -1;
    weights.forEach((w, i) => {
      if (w > 0) last = i;
    });
    const out = new Map<string, number>();
    let acc = 0;
    sortedLots.forEach((l, i) => {
      if (i === last) return;
      const v = Math.round((amount * weights[i]) / total);
      out.set(l.id, v);
      acc += v;
    });
    out.set(sortedLots[last].id, amount - acc);
    return out;
  };

  const budgetRows: Prisma.SyndicateBudgetCreateManyInput[] = [];
  const budgetLineRows: (Prisma.BudgetLineItemCreateManyInput & { id: string })[] = [];
  const allocationRows: Prisma.BudgetAllocationCreateManyInput[] = [];
  const budgetId = new Map<number, string>();
  const lineItemId = new Map<string, string>(); // "<année>:<code>"
  const lotAnnual = new Map<string, Map<string, number>>(); // année → lot → total
  const fundAnnual = new Map<number, number>();
  // Part annuelle de chaque lot au poste « Fonds de travaux » : c'est elle qui
  // fixe la fraction de ses paiements versée au fonds (année → lot → montant).
  const fundLotAnnual = new Map<number, Map<string, number>>();
  const fundRoulementId = randomUUID();
  const fundTravauxId = randomUUID();
  const budgetTotals = new Map<number, number>();
  for (const b of def.budgets) {
    const id = randomUUID();
    budgetId.set(b.year, id);
    const total = sum(Object.values(b.amounts));
    budgetTotals.set(b.year, total);
    const resolutionId = b.resolution ? (resolutionIds.get(b.resolution) ?? null) : null;
    if (b.resolution) assert(resolutionId, `résolution ${b.resolution} introuvable`);
    budgetRows.push({
      id,
      syndicateId: def.id,
      fiscalYear: b.year,
      label: b.label,
      status: b.status,
      approvedAt: b.status === 'DRAFT' ? null : b.approvedAt,
      approvedByResolutionId: resolutionId,
      totalAmount: total,
      currency: 'XOF',
      createdAt: addDays(b.approvedAt, -40)
    });
    const perLot = new Map<string, number>();
    const breakdown = new Map<
      string,
      { lineId: string; category: string; distributionKey: string; allocated: number }[]
    >();
    for (const line of def.lines) {
      const amount = b.amounts[line.code];
      if (amount === undefined) continue;
      const lid = randomUUID();
      lineItemId.set(`${b.year}:${line.code}`, lid);
      budgetLineRows.push({
        id: lid,
        budgetId: id,
        category: line.category,
        description: b.descriptions?.[line.code] ?? line.description,
        amountForecast: amount,
        amountActual: 0,
        distributionKey: line.key,
        accountId: accountId.get(line.account) ?? null,
        // Le poste « fonds de travaux » alimente le fonds de travaux : les
        // paiements affectés à ce poste (via `BudgetAllocation.breakdown`)
        // le créditent au prorata, comme `fund-credits.ts` (`budgetSharesTx`).
        fundId: line.code === 'FTRAV' ? fundTravauxId : null,
        createdAt: addDays(b.approvedAt, -40)
      });
      for (const [lotId, v] of distribute(amount, line.key)) {
        perLot.set(lotId, (perLot.get(lotId) ?? 0) + v);
        if (line.code === 'FTRAV') {
          const byLot = fundLotAnnual.get(b.year) ?? new Map<string, number>();
          byLot.set(lotId, (byLot.get(lotId) ?? 0) + v);
          fundLotAnnual.set(b.year, byLot);
        }
        const arr = breakdown.get(lotId) ?? [];
        arr.push({ lineId: lid, category: line.category, distributionKey: line.key, allocated: v });
        breakdown.set(lotId, arr);
      }
      if (line.code === 'FTRAV') fundAnnual.set(b.year, amount);
    }
    assert(sum([...perLot.values()]) === total, `${def.name} ${b.year} : allocations ≠ budget`);
    lotAnnual.set(String(b.year), perLot);
    for (const l of sortedLots) {
      allocationRows.push({
        budgetId: id,
        lotId: l.id,
        totalAllocated: perLot.get(l.id) ?? 0,
        breakdown: breakdown.get(l.id) ?? [],
        createdAt: b.approvedAt
      });
    }
  }

  // ─────────────────────────────── appels de fonds
  type CallDraft = {
    id: string;
    lot: LotDef & { id: string };
    batchId: string;
    period: string;
    amount: number;
    issue: Date;
    due: Date;
    year: number;
    kind: 'REGULAR' | 'EXCEPTIONAL' | 'REPRISE';
  };
  const batchRows: Prisma.ChargeCallBatchCreateManyInput[] = [];
  const calls: CallDraft[] = [];
  const ordinal = ['1er', '2e', '3e', '4e'];
  for (const b of def.budgets) {
    const perLot = lotAnnual.get(String(b.year));
    assert(perLot, 'allocations manquantes');
    const fundLine = fundAnnual.get(b.year) ?? 0;
    const fundQ = Math.round(fundLine / 4);
    for (let q = 1; q <= b.quartersIssued; q++) {
      const month = (q - 1) * 3 + 1;
      const custom = b.quarterDates?.[q];
      const issue = custom?.issue ?? d(b.year, month, q === 1 ? 5 : 2, 9);
      const due = custom?.due ?? d(b.year, month, 15, 23, 59);
      const period = `${b.year}-T${q}`;
      const batchId = randomUUID();
      const batchCalls: CallDraft[] = sortedLots.map(l => {
        const annual = perLot.get(l.id) ?? 0;
        const base = Math.round(annual / 4);
        const amount = q < 4 ? base : annual - 3 * base;
        return {
          id: randomUUID(),
          lot: l,
          batchId,
          period,
          amount,
          issue,
          due,
          year: b.year,
          kind: 'REGULAR' as const
        };
      });
      calls.push(...batchCalls);
      const total = sum(batchCalls.map(c => c.amount));
      batchRows.push({
        id: batchId,
        syndicateId: def.id,
        label: `Appel de fonds — ${ordinal[q - 1]} trimestre ${b.year}`,
        period,
        periodStart: parsePeriodBounds(period)?.start ?? null,
        periodEnd: parsePeriodBounds(period)?.end ?? null,
        dueDate: due,
        batchType: 'REGULAR',
        budgetId: budgetId.get(b.year) ?? null,
        totalAmount: total,
        currency: 'XOF',
        status: 'SENT',
        createdAt: issue
      });
      const fundPart = q < 4 ? fundQ : fundLine - 3 * fundQ;
      addEntry({
        date: issue,
        journal: 'APP',
        ref: `APP-${period}`,
        description: `Appel de fonds du ${ordinal[q - 1]} trimestre ${b.year} (budget prévisionnel)`,
        sourceType: 'MANUAL',
        sourceId: batchId,
        lines: [
          ...batchCalls.map(c => ({
            acc: '450',
            debit: c.amount,
            label: `Appel ${period} — lot ${c.lot.num}`,
            lotId: c.lot.id
          })),
          { acc: '701', credit: total - fundPart, label: `Provisions sur opérations courantes ${period}` },
          ...(fundPart > 0 ? [{ acc: '105', credit: fundPart, label: `Cotisation au fonds de travaux ${period}` }] : [])
        ]
      });
    }
  }
  for (const ex of def.exceptional) {
    const batchId = randomUUID();
    const alloc = distribute(ex.amount, 'GENERAL_SHARES');
    const batchCalls: CallDraft[] = sortedLots.map(l => ({
      id: randomUUID(),
      lot: l,
      batchId,
      period: ex.period,
      amount: alloc.get(l.id) ?? 0,
      issue: ex.issue,
      due: ex.due,
      year: ex.issue.getUTCFullYear(),
      kind: 'EXCEPTIONAL' as const
    }));
    calls.push(...batchCalls);
    batchRows.push({
      id: batchId,
      syndicateId: def.id,
      label: ex.label,
      period: ex.period,
      dueDate: ex.due,
      batchType: 'EXCEPTIONAL',
      budgetId: null,
      totalAmount: ex.amount,
      currency: 'XOF',
      status: 'SENT',
      createdAt: ex.issue
    });
    addEntry({
      date: ex.issue,
      journal: 'APP',
      ref: `APP-${ex.period}`,
      description: ex.label,
      sourceType: 'MANUAL',
      sourceId: batchId,
      lines: [
        ...batchCalls.map(c => ({
          acc: '450',
          debit: c.amount,
          label: `${ex.period} — lot ${c.lot.num}`,
          lotId: c.lot.id
        })),
        { acc: ex.account, credit: ex.amount, label: ex.label }
      ]
    });
  }
  if (def.reprise) {
    const rp = def.reprise;
    const batchId = randomUUID();
    const batchCalls: CallDraft[] = Object.entries(rp.amounts).map(([num, amount]) => {
      const lot = lotByNum.get(num);
      assert(lot, `lot ${num}`);
      return {
        id: randomUUID(),
        lot,
        batchId,
        period: rp.period,
        amount,
        issue: rp.issue,
        due: rp.due,
        year: 2026,
        kind: 'REPRISE' as const
      };
    });
    calls.push(...batchCalls);
    batchRows.push({
      id: batchId,
      syndicateId: def.id,
      label: rp.label,
      period: rp.period,
      dueDate: rp.due,
      batchType: 'EXCEPTIONAL',
      budgetId: null,
      totalAmount: sum(batchCalls.map(c => c.amount)),
      currency: 'XOF',
      status: 'SENT',
      createdAt: rp.issue
    });
  }

  // ─────────────────────────────── paiements, relances, pénalités, échéanciers
  const paymentRows: Prisma.ChargePaymentCreateManyInput[] = [];
  /** Détail de chaque paiement d'appel, pour ce qui se pose après la transaction (quittances, déclarations, prélèvements). */
  const paymentMeta: PaymentMeta[] = [];
  const callMeta = new Map<string, { lotId: string; lotNum: string; period: string; amount: number }>();
  /** Appels entièrement soldés, avec la date du dernier règlement (émission des quittances). */
  const settledCalls: { callId: string; lotId: string; lotNum: string; period: string; settledAt: Date }[] = [];
  // Lot S2 : chaque paiement de la demo est affecte en entier a son appel.
  const paymentAllocationRows: Prisma.ChargePaymentAllocationCreateManyInput[] = [];
  const reminderRows: Prisma.PaymentReminderCreateManyInput[] = [];
  const penaltyRows: Prisma.LatePaymentPenaltyCreateManyInput[] = [];
  const scheduleRows: Prisma.PaymentScheduleCreateManyInput[] = [];
  const instalmentRows: Prisma.PaymentScheduleInstalmentCreateManyInput[] = [];
  const callRows: Prisma.ChargeCallCreateManyInput[] = [];
  type OwnerEvent = {
    date: Date;
    type: 'CHARGE_CALL' | 'PAYMENT' | 'PENALTY' | 'WAIVER';
    debit?: number;
    credit?: number;
    label: string;
    reference?: string;
    sourceId: string;
    seq: number;
  };
  const ownerEvents = new Map<string, OwnerEvent[]>();
  let eventSeq = 0;
  const pushEvent = (lotId: string, e: Omit<OwnerEvent, 'seq'>) => {
    const arr = ownerEvents.get(lotId) ?? [];
    arr.push({ ...e, seq: eventSeq++ });
    ownerEvents.set(lotId, arr);
  };
  const treasuryByMonth = new Map<string, number>(); // "<compte>|<aaaa-mm>" → montant
  const firstPenaltyDone = new Set<string>();
  const scheduleByCall = new Map<string, ScheduleDef>();
  for (const s of def.schedules) scheduleByCall.set(`${s.lot}|${s.period}`, s);
  const collectedByCall = new Map<string, number>();

  const makeRef = (method: Method, date: Date, r: () => number, lotNum: string): string => {
    const yy = String(date.getUTCFullYear()).slice(2);
    const ymd = `${yy}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}`;
    const digits = (n: number) => Array.from({ length: n }, () => String(rint(r, 0, 9))).join('');
    const alnum = (n: number) =>
      Array.from({ length: n }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[rint(r, 0, 31)]).join('');
    switch (method) {
      case 'VIREMENT':
        return `VIR ${ymd} ${digits(6)}`;
      case 'CHEQUE':
        return `CHQ n° ${digits(7)}`;
      case 'ESPECES':
        return `Reçu caisse n° ${date.getUTCFullYear()}-${digits(4)}`;
      case 'ORANGE':
        return `CI${ymd}.${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}.A${digits(5)}`;
      case 'ONLINE':
        return `PSH${ymd}${alnum(8)}`;
      case 'PRELEVEMENT':
        return `PRL-${def.directDebit.year}-${pad(def.directDebit.sequence, 4)}-${pad(debitLineNumber(lotNum), 3)}`;
    }
  };
  const debitLineNumber = (lotNum: string): number => def.directDebit.lots.indexOf(lotNum) + 1;
  const delayFor = (profile: Profile, r: () => number): number => {
    const x = r();
    switch (profile) {
      case 'ponctuel':
        return x < 0.04 ? rint(r, 8, 20) : rint(r, -9, 2);
      case 'normal':
        return x < 0.12 ? rint(r, 18, 40) : rint(r, -6, 14);
      case 'lent':
        return x < 0.3 ? rint(r, -2, 12) : rint(r, 16, 45);
      case 'retardataire':
        return rint(r, 22, 85);
    }
  };

  for (const call of calls) {
    const lot = call.lot;
    const ownerKey = primaryAt(lot, call.issue).key;
    const owner = contactByKey.get(ownerKey);
    assert(owner, `contact ${ownerKey}`);
    const methods = owner.methods ?? ['VIREMENT'];
    const r = mulberry32(hash(`${def.code}|${ownerKey}|${call.period}`));
    const payments: { date: Date; amount: number; method: Method }[] = [];
    const key = `${lot.num}|${call.period}`;
    const schedule = scheduleByCall.get(key);
    const pickMethod = (): Method => (methods.length > 1 && r() < 0.15 ? methods[1] : methods[0]);

    // Échéancier : chaque échéance réglée devient un paiement de l'appel.
    let scheduleTotal = 0;
    const scheduleInst: { due: Date; amount: number; paidAt?: Date }[] = [];
    if (schedule) {
      scheduleTotal = call.amount;
      const n = schedule.instalments.length;
      const base = Math.round(scheduleTotal / n);
      schedule.instalments.forEach((inst, i) => {
        const amount = i < n - 1 ? base : scheduleTotal - base * (n - 1);
        scheduleInst.push({ due: inst.due, amount, paidAt: inst.paidAt });
        if (inst.paidAt) payments.push({ date: inst.paidAt, amount, method: methods[0] });
      });
    }
    const override = def.overrides[key];
    if (override) {
      for (const o of override) {
        const already = sum(payments.map(p => p.amount));
        const amount = o.amount ?? (o.rest ? call.amount - already : Math.round(call.amount * (o.frac ?? 1)));
        payments.push({ date: o.date, amount, method: o.method ?? methods[0] });
      }
    } else if (!schedule) {
      const delay = delayFor(owner.profile ?? 'normal', r);
      let date = addDays(call.due, delay);
      date = new Date(
        Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), rint(r, 8, 17), rint(r, 0, 59))
      );
      if (date <= call.issue) date = addDays(call.issue, 1);
      if (date < REFERENCE_DATE) payments.push({ date, amount: call.amount, method: pickMethod() });
    }
    payments.sort((a, b) => a.date.getTime() - b.date.getTime());
    const paidTotal = sum(payments.map(p => p.amount));
    assert(paidTotal <= call.amount, `paiements > appel pour ${key}`);
    assert(
      payments.every(p => p.date < REFERENCE_DATE),
      `paiement futur pour ${key}`
    );
    collectedByCall.set(call.id, paidTotal);

    // Même règle que `deriveChargeCallStatus` : un appel non soldé et échu est en retard.
    const status =
      paidTotal === call.amount
        ? 'PAID'
        : call.due < REFERENCE_DATE
          ? 'OVERDUE'
          : paidTotal > 0
            ? 'PARTIAL'
            : 'PENDING';
    const callBounds = parsePeriodBounds(call.period);
    callRows.push({
      id: call.id,
      syndicateId: def.id,
      lotId: lot.id,
      batchId: call.batchId,
      period: call.period,
      periodStart: callBounds?.start ?? null,
      periodEnd: callBounds?.end ?? null,
      amount: call.amount,
      currency: 'XOF',
      dueDate: call.due,
      status,
      // Avis d'appel envoyé le jour de l'émission (les envois du tournage sont tous antérieurs).
      noticeSentAt: call.issue,
      createdAt: call.issue
    });
    callMeta.set(call.id, { lotId: lot.id, lotNum: lot.num, period: call.period, amount: call.amount });
    const callLabel =
      call.kind === 'REGULAR'
        ? `Appel de fonds ${call.period}`
        : call.kind === 'REPRISE'
          ? 'Arriérés repris de la gestion antérieure'
          : `Appel exceptionnel travaux ${call.period}`;
    pushEvent(lot.id, {
      date: call.kind === 'REPRISE' ? def.opening.date : call.issue,
      type: 'CHARGE_CALL',
      debit: call.amount,
      label: callLabel,
      reference: `APP-${call.period}-${lot.num}`,
      sourceId: call.id
    });

    let cumul = 0;
    let fullyPaidAt: Date | null = null;
    for (const p of payments) {
      const pid = randomUUID();
      const ref = makeRef(p.method, p.date, r, lot.num);
      paymentRows.push({
        id: pid,
        lotId: lot.id,
        chargeCallId: call.id,
        amount: p.amount,
        paidAt: p.date,
        method: METHOD_LABEL[p.method],
        reference: ref,
        origin: METHOD_ORIGIN[p.method],
        // Paiement en ligne : clé d'idempotence et identifiant opérateur, comme le crée l'application.
        idempotencyKey: p.method === 'ONLINE' ? `PAL-${ref}` : null,
        providerTransactionId: p.method === 'ONLINE' ? `SIM-${ref}` : null,
        createdAt: p.date
      });
      paymentMeta.push({
        paymentId: pid,
        callId: call.id,
        lotId: lot.id,
        lotNum: lot.num,
        period: call.period,
        method: p.method,
        amount: p.amount,
        paidAt: p.date,
        reference: ref,
        ownerKey
      });
      paymentAllocationRows.push({
        id: pid,
        paymentId: pid,
        chargeCallId: call.id,
        amount: p.amount,
        source: 'PAYMENT'
      });
      pushEvent(lot.id, {
        date: p.date,
        type: 'PAYMENT',
        credit: p.amount,
        label: `Règlement ${call.period} (${METHOD_LABEL[p.method]})`,
        reference: ref,
        sourceId: pid
      });
      const t = METHOD_TREASURY[p.method];
      addEntry({
        date: p.date,
        journal: t.journal,
        description: `Règlement ${call.period} — lot ${lot.num} (${ownerName(ownerKey)}) — ${METHOD_LABEL[p.method]} ${ref}`,
        sourceType: 'CHARGE_PAYMENT',
        sourceId: pid,
        documentType: 'SYNDIC_CHARGE_PAYMENT',
        ref: `EC-${pid.replace(/-/g, '').slice(0, 8).toUpperCase()}`,
        lines: [
          { acc: t.account, debit: p.amount, label: `${METHOD_LABEL[p.method]} ${ref}` },
          { acc: '450', credit: p.amount, label: `Règlement ${call.period} — lot ${lot.num}`, lotId: lot.id }
        ]
      });
      if (t.account !== BANK_ACCOUNT) {
        const mk = `${t.account}|${p.date.getUTCFullYear()}-${pad(p.date.getUTCMonth() + 1)}`;
        treasuryByMonth.set(mk, (treasuryByMonth.get(mk) ?? 0) + p.amount);
      }
      cumul += p.amount;
      if (cumul === call.amount && !fullyPaidAt) fullyPaidAt = p.date;
    }

    if (fullyPaidAt) {
      settledCalls.push({
        callId: call.id,
        lotId: lot.id,
        lotNum: lot.num,
        period: call.period,
        settledAt: fullyPaidAt
      });
    }

    // Relances : J+15 (courriel ou SMS), J+30 (WhatsApp), J+50 (mise en demeure).
    const levels = [
      { level: 1, offset: 15, channel: owner.channel === 'EMAIL' ? ('EMAIL' as const) : ('SMS' as const) },
      { level: 2, offset: 30, channel: 'WHATSAPP' as const },
      { level: 3, offset: 50, channel: 'EMAIL' as const }
    ];
    const sent: { level: number; date: Date; id: string }[] = [];
    for (const lv of levels) {
      const at = new Date(
        Date.UTC(call.due.getUTCFullYear(), call.due.getUTCMonth(), call.due.getUTCDate() + lv.offset, 8, 30)
      );
      if (at >= REFERENCE_DATE) break;
      if (fullyPaidAt && fullyPaidAt <= at) break;
      if (schedule && schedule.agreedAt <= at) break;
      const id = randomUUID();
      sent.push({ level: lv.level, date: at, id });
      const failed = lv.channel === 'SMS' && r() < 0.12;
      reminderRows.push({
        id,
        chargeCallId: call.id,
        lotId: lot.id,
        reminderLevel: lv.level,
        sentAt: at,
        channel: lv.channel,
        status: failed ? 'FAILED' : lv.channel === 'EMAIL' && r() < 0.3 ? 'SENT' : 'DELIVERED',
        responseAction: failed ? 'Numéro injoignable — relance renvoyée par courriel' : null,
        createdAt: at
      });
    }
    if (sent.length) {
      const lastSent = sent[sent.length - 1];
      const row = reminderRows.find(x => x.id === lastSent.id);
      if (row && !row.responseAction) {
        if (fullyPaidAt) row.responseAction = `Règlement reçu le ${fmtDate(fullyPaidAt)}`;
        else if (schedule) row.responseAction = `Échéancier accordé le ${fmtDate(schedule.agreedAt)}`;
        else if (paidTotal > 0) row.responseAction = 'Règlement partiel reçu — solde toujours dû';
        else if (lastSent.level === 3) row.responseAction = 'Mise en demeure restée sans effet';
        else row.responseAction = 'Promesse de règlement du copropriétaire';
      }
    }

    // Pénalité de retard appliquée à la mise en demeure (1,5 %/mois, formule de l'API).
    const l3 = sent.find(s => s.level === 3);
    if (l3) {
      const paidBefore = sum(payments.filter(p => p.date <= l3.date).map(p => p.amount));
      const outstanding = call.amount - paidBefore;
      if (outstanding > 0) {
        const penaltyRate = 1.5;
        const daysLate = 50;
        const penaltyAmount = Math.round((outstanding * penaltyRate * daysLate) / 3000);
        const pid = randomUUID();
        let waiver = def.waivers[key];
        if (!waiver && def.waiveFirstPenalty.includes(ownerKey) && !firstPenaltyDone.has(ownerKey)) {
          const at = addDays(l3.date, 21);
          if (at < REFERENCE_DATE)
            waiver = { date: at, reason: 'Remise gracieuse accordée par le conseil syndical (premier retard)' };
        }
        firstPenaltyDone.add(ownerKey);
        const entryId = addEntry({
          date: l3.date,
          journal: 'OD',
          description: `Pénalité de retard ${call.period} — lot ${lot.num} (${ownerName(ownerKey)})`,
          sourceType: 'PENALTY',
          sourceId: pid,
          lines: [
            {
              acc: '450',
              debit: penaltyAmount,
              label: `Pénalité ${call.period} — lot ${lot.num}`,
              lotId: lot.id
            },
            { acc: '751', credit: penaltyAmount, label: `Pénalité de retard ${call.period}` }
          ]
        });
        penaltyRows.push({
          id: pid,
          chargeCallId: call.id,
          lotId: lot.id,
          daysLate,
          penaltyRate,
          penaltyAmount,
          currency: 'XOF',
          appliedAt: l3.date,
          waived: Boolean(waiver),
          waivedAt: waiver?.date ?? null,
          waivedReason: waiver?.reason ?? null,
          journalEntryId: entryId,
          createdAt: l3.date
        });
        pushEvent(lot.id, {
          date: l3.date,
          type: 'PENALTY',
          debit: penaltyAmount,
          label: `Pénalité de retard ${call.period}`,
          sourceId: pid
        });
        if (waiver) {
          addEntry({
            date: waiver.date,
            journal: 'OD',
            description: `Remise de pénalité ${call.period} — lot ${lot.num}`,
            sourceType: 'PENALTY',
            sourceId: pid,
            lines: [
              { acc: '751', debit: penaltyAmount, label: `Remise de pénalité ${call.period}` },
              {
                acc: '450',
                credit: penaltyAmount,
                label: `Remise de pénalité — lot ${lot.num}`,
                lotId: lot.id
              }
            ]
          });
          pushEvent(lot.id, {
            date: waiver.date,
            type: 'WAIVER',
            credit: penaltyAmount,
            label: 'Remise de pénalité',
            sourceId: pid
          });
        }
      }
    }

    if (schedule) {
      const sid = randomUUID();
      scheduleRows.push({
        id: sid,
        chargeCallId: call.id,
        lotId: lot.id,
        agreedAt: schedule.agreedAt,
        totalAmount: scheduleTotal,
        status: schedule.status,
        createdAt: schedule.agreedAt
      });
      for (const inst of scheduleInst) {
        instalmentRows.push({
          scheduleId: sid,
          dueDate: inst.due,
          amount: inst.amount,
          paidAt: inst.paidAt ?? null,
          paidAmount: inst.paidAt ? inst.amount : null,
          status: inst.paidAt ? 'PAID' : inst.due < REFERENCE_DATE ? 'LATE' : 'PENDING',
          createdAt: schedule.agreedAt
        });
      }
    }
  }
  // Avances : paiements sans appel, laissés en avance sur le lot (aucune affectation).
  for (const a of def.advances) {
    const lot = lotByNum.get(a.lot);
    assert(lot, `lot ${a.lot} inconnu (avance)`);
    assert(a.date < REFERENCE_DATE, `avance future pour ${a.lot}`);
    const ownerKey = currentOwner(lot).key;
    const r = mulberry32(hash(`${def.code}|avance|${a.lot}`));
    const pid = randomUUID();
    const ref = makeRef(a.method, a.date, r, lot.num);
    paymentRows.push({
      id: pid,
      lotId: lot.id,
      chargeCallId: null,
      amount: a.amount,
      unallocatedAmount: a.amount,
      paidAt: a.date,
      method: METHOD_LABEL[a.method],
      reference: ref,
      origin: METHOD_ORIGIN[a.method],
      createdAt: a.date
    });
    pushEvent(lot.id, {
      date: a.date,
      type: 'PAYMENT',
      credit: a.amount,
      label: `Avance sur les prochains appels (${METHOD_LABEL[a.method]})`,
      reference: ref,
      sourceId: pid
    });
    const t = METHOD_TREASURY[a.method];
    addEntry({
      date: a.date,
      journal: t.journal,
      description: `Avance sur charges — lot ${lot.num} (${ownerName(ownerKey)}) — ${METHOD_LABEL[a.method]} ${ref}`,
      sourceType: 'CHARGE_PAYMENT',
      sourceId: pid,
      documentType: 'SYNDIC_CHARGE_PAYMENT',
      ref: `EC-${pid.replace(/-/g, '').slice(0, 8).toUpperCase()}`,
      lines: [
        { acc: t.account, debit: a.amount, label: `${METHOD_LABEL[a.method]} ${ref}` },
        { acc: '450', credit: a.amount, label: `Avance sur charges — lot ${lot.num}`, lotId: lot.id }
      ]
    });
    if (t.account !== BANK_ACCOUNT) {
      const mk = `${t.account}|${a.date.getUTCFullYear()}-${pad(a.date.getUTCMonth() + 1)}`;
      treasuryByMonth.set(mk, (treasuryByMonth.get(mk) ?? 0) + a.amount);
    }
  }
  for (const s of def.schedules) {
    assert(
      calls.some(c => `${c.lot.num}|${c.period}` === `${s.lot}|${s.period}`),
      `échéancier sans appel ${s.lot}|${s.period}`
    );
  }
  // Batch clos quand tous ses appels sont soldés.
  for (const b of batchRows) {
    const batchCalls = callRows.filter(c => c.batchId === b.id);
    if (batchCalls.every(c => c.status === 'PAID')) b.status = 'CLOSED';
  }

  // Remises mensuelles des espèces en banque et reversements du mobile money vers la banque. Le dernier
  // mois écoulé reste à reverser : les comptes 571 et 5521x gardent un solde, et le reversement se refait
  // en direct. Les reversements portent la pièce SYNDIC_GATEWAY_PAYOUT (écran « Reversements »).
  const refMonthIndex = REFERENCE_DATE.getUTCFullYear() * 12 + REFERENCE_DATE.getUTCMonth();
  const payouts: { reference: string; date: Date; amount: number; account: string }[] = [];
  for (const [mk, amount] of [...treasuryByMonth.entries()].sort()) {
    const [acc, ym] = mk.split('|');
    const [y, m] = ym.split('-').map(Number);
    const at = lastDayOfMonth(y, m);
    if (y * 12 + (m - 1) >= refMonthIndex - 1) continue;
    const cash = acc === CASH_ACCOUNT;
    const reference = `REV-${acc === GATEWAY_ACCOUNT ? 'PSH' : 'OM'}-${y}${pad(m)}`;
    addEntry({
      date: at,
      journal: 'BQ',
      ref: cash ? undefined : reference,
      description: cash
        ? `Remise des espèces en banque — ${pad(m)}/${y}`
        : `Reversement mobile money vers la banque — ${pad(m)}/${y} (${reference})`,
      sourceType: 'MANUAL',
      sourceId: cash ? undefined : randomUUID(),
      documentType: cash ? undefined : 'SYNDIC_GATEWAY_PAYOUT',
      lines: [
        { acc: BANK_ACCOUNT, debit: amount, label: cash ? 'Remise d’espèces' : 'Reversement mobile money' },
        { acc, credit: amount, label: cash ? 'Sortie de caisse vers la banque' : 'Reversement vers la banque' }
      ]
    });
    if (!cash) payouts.push({ reference, date: at, amount, account: acc });
  }

  // ─────────────────────────────── comptes copropriétaires (grand livre de lot)
  const ownerAccountRows: Prisma.OwnerAccountCreateManyInput[] = [];
  const ownerTxRows: Prisma.OwnerAccountTransactionCreateManyInput[] = [];
  const ownerBalance = new Map<string, number>();
  for (const l of sortedLots) {
    const aid = randomUUID();
    const events = (ownerEvents.get(l.id) ?? []).sort((a, b) => a.date.getTime() - b.date.getTime() || a.seq - b.seq);
    let bal = 0;
    events.forEach((e, i) => {
      bal += (e.debit ?? 0) - (e.credit ?? 0);
      ownerTxRows.push({
        accountId: aid,
        transactionDate: e.date,
        type: e.type,
        debit: e.debit ?? null,
        credit: e.credit ?? null,
        balanceAfter: bal,
        label: e.label,
        reference: e.reference ?? null,
        sourceId: e.sourceId,
        createdAt: new Date(e.date.getTime() + i)
      });
    });
    ownerBalance.set(l.num, bal);
    ownerAccountRows.push({
      id: aid,
      syndicateId: def.id,
      lotId: l.id,
      contactId: cid(currentOwner(l).key),
      balance: bal,
      currency: 'XOF',
      createdAt: def.managementStart
    });
  }

  // ─────────────────────────────── contrats
  const contractRows: Prisma.MaintenanceContractCreateManyInput[] = [];
  const contractId = new Map<string, string>();
  const contractLinkRows: Prisma.SyndicateContractLinkCreateManyInput[] = [];
  for (const c of def.contracts) {
    const id = randomUUID();
    contractId.set(c.key, id);
    const providerId = providerIds.get(c.supplier);
    assert(providerId, `prestataire ${c.supplier}`);
    contractRows.push({
      id,
      syndicateId: def.id,
      providerId,
      nature: c.nature,
      startDate: c.start,
      endDate: c.end,
      annualAmount: c.annual,
      currency: 'XOF',
      renewalAlertDays: c.alertDays,
      status: c.status,
      createdAt: addDays(c.start, -20) > def.managementStart ? addDays(c.start, -20) : def.managementStart
    });
    if (c.status === 'ACTIVE' && c.lineCode) {
      contractLinkRows.push({
        syndicateId: def.id,
        maintenanceContractId: id,
        scope: 'Parties communes générales',
        budgetLineItemId: lineItemId.get(`2026:${c.lineCode}`) ?? null,
        createdAt: c.start > def.managementStart ? c.start : def.managementStart
      });
    }
  }

  // ─────────────────────────────── équipements communs
  const assetId = new Map<string, string>();
  const assetRows: Prisma.CommonAreaAssetCreateManyInput[] = def.assets.map(a => {
    const id = randomUUID();
    assetId.set(a.key, id);
    return {
      id,
      syndicateId: def.id,
      name: a.name,
      category: a.category,
      lastMaintenanceDate: a.last ?? null,
      nextMaintenanceDate: a.next ?? null,
      notes: a.notes,
      createdAt: def.managementStart
    };
  });

  // ─────────────────────────────── factures fournisseurs & dépenses
  const actual = new Map<string, number>(); // "<année>:<code>"
  const addActual = (year: number, code: string, v: number) =>
    actual.set(`${year}:${code}`, (actual.get(`${year}:${code}`) ?? 0) + v);
  const incidentInvoices = new Map<
    number,
    {
      entryId: string;
      payEntryId: string | null;
      date: Date;
      payDate: Date | null;
      supplier: string;
      amount: number;
      label: string;
    }
  >();
  const invoice = (o: {
    date: Date;
    payDate?: Date;
    supplier: string;
    account: string;
    amount: number;
    label: string;
    year: number;
    lineCode?: string;
    incident?: number;
  }): string => {
    const s = supplierByKey.get(o.supplier);
    assert(s, `fournisseur ${o.supplier}`);
    const id = addEntry({
      date: o.date,
      journal: 'ACH',
      description: `Facture ${s.name} — ${o.label}`,
      sourceType: 'MANUAL',
      lines: [
        { acc: o.account, debit: o.amount, label: o.label },
        { acc: s.account, credit: o.amount, label: `Facture ${s.name}` }
      ]
    });
    if (o.lineCode) addActual(o.year, o.lineCode, o.amount);
    const pay = o.payDate ?? addDays(o.date, rint(rng, 8, 20));
    let payEntryId: string | null = null;
    if (pay < REFERENCE_DATE) {
      payEntryId = addEntry({
        date: pay,
        journal: 'BQ',
        description: `Règlement ${s.name} — ${o.label}`,
        sourceType: 'MANUAL',
        lines: [
          { acc: s.account, debit: o.amount, label: `Règlement ${s.name}` },
          { acc: BANK_ACCOUNT, credit: o.amount, label: `Virement ${s.name}` }
        ]
      });
    }
    if (o.incident !== undefined) {
      incidentInvoices.set(o.incident, {
        entryId: id,
        payEntryId,
        date: o.date,
        payDate: payEntryId ? pay : null,
        supplier: o.supplier,
        amount: o.amount,
        label: o.label
      });
    }
    return id;
  };

  // Incidents : coûts imputés au budget (petits travaux) ou à l'assurance.
  const incidentCostByYear = new Map<number, number>();
  for (const inc of def.incidents) {
    for (const c of inc.costs ?? []) {
      if ((c.type === 'SYNDICATE_BUDGET' || c.type === 'INSURANCE') && inc.resolvedAt) {
        const y = inc.resolvedAt.getUTCFullYear();
        incidentCostByYear.set(y, (incidentCostByYear.get(y) ?? 0) + c.amount);
      }
    }
  }
  const specialTravByYear = new Map<number, number>();
  for (const s of def.specialInvoices) {
    if (s.lineCode === 'TRAV') {
      const y = s.date.getUTCFullYear();
      specialTravByYear.set(y, (specialTravByYear.get(y) ?? 0) + s.amount);
    }
  }

  const monthsFor = (billing: Billing): number[] => {
    switch (billing) {
      case 'monthly':
      case 'bankfees':
        return [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
      case 'bimonthly':
        return [2, 4, 6, 8, 10, 12];
      case 'quarterly':
        return [3, 6, 9, 12];
      case 'annual':
        return [1];
      case 'none':
        return [];
    }
  };
  for (const b of def.budgets) {
    if (!def.years.includes(b.year)) continue;
    for (const line of def.lines) {
      const forecast = b.amounts[line.code];
      if (forecast === undefined || line.billing === 'none') continue;
      const months = monthsFor(line.billing);
      let base = forecast / months.length;
      if (line.code === 'TRAV') {
        const reserved = (incidentCostByYear.get(b.year) ?? 0) + (specialTravByYear.get(b.year) ?? 0);
        base = Math.max(0, forecast - reserved) / months.length;
      }
      const supplierKey = b.suppliers?.[line.code] ?? line.supplier;
      months.forEach((m, i) => {
        const date = line.billing === 'bankfees' ? lastDayOfMonth(b.year, m) : d(b.year, m, 20, 11);
        if (date >= REFERENCE_DATE) return;
        let amount: number;
        if (line.variance === 0) {
          const rounded = Math.round(base);
          amount = i < months.length - 1 ? rounded : forecast - rounded * (months.length - 1);
        } else {
          amount = Math.round((base * (1 + (rng() * 2 - 1) * line.variance)) / 100) * 100;
        }
        if (amount <= 0) return;
        if (line.billing === 'bankfees') {
          addEntry({
            date,
            journal: 'BQ',
            description: `Frais bancaires, SMS et envois — ${pad(m)}/${b.year}`,
            sourceType: 'MANUAL',
            lines: [
              { acc: line.account, debit: amount, label: 'Frais de tenue de compte et d’envoi' },
              { acc: BANK_ACCOUNT, credit: amount, label: 'Frais bancaires prélevés' }
            ]
          });
          addActual(b.year, line.code, amount);
        } else {
          assert(supplierKey, `fournisseur manquant pour ${line.code}`);
          const period =
            line.billing === 'annual'
              ? `année ${b.year}`
              : line.billing === 'quarterly'
                ? `${ordinal[m / 3 - 1]} trimestre ${b.year}`
                : `${pad(m)}/${b.year}`;
          invoice({
            date,
            supplier: supplierKey,
            account: line.account,
            amount,
            label: `${b.descriptions?.[line.code] ?? line.description} — ${period}`,
            year: b.year,
            lineCode: line.code
          });
        }
      });
    }
  }
  for (const s of def.specialInvoices) {
    invoice({
      date: s.date,
      payDate: s.payDate,
      supplier: s.supplier,
      account: s.account,
      amount: s.amount,
      label: s.label,
      year: s.date.getUTCFullYear(),
      lineCode: s.lineCode
    });
  }
  for (const t of def.fundTransfers) {
    addEntry({
      date: t.date,
      journal: 'OD',
      description: t.label,
      sourceType: 'FUND',
      lines: [
        { acc: '105', debit: t.amount, label: 'Prélèvement sur le fonds de travaux' },
        { acc: '702', credit: t.amount, label: 'Financement des travaux votés' }
      ]
    });
  }
  // Cotisation au fonds de travaux : « réalisé » = montant appelé.
  for (const b of def.budgets) {
    if (b.quartersIssued === 0) continue;
    const fundLine = fundAnnual.get(b.year) ?? 0;
    const q = Math.round(fundLine / 4);
    const called = b.quartersIssued === 4 ? fundLine : q * b.quartersIssued;
    addActual(b.year, 'FTRAV', called);
  }

  // ─────────────────────────────── incidents, tickets de maintenance
  const incidentRows: Prisma.SyndicateIncidentCreateManyInput[] = [];
  const imputationRows: Prisma.IncidentCostImputationCreateManyInput[] = [];
  const ticketRows: Prisma.MaintenanceTicketCreateManyInput[] = [];
  const ticketHistoryRows: Prisma.MaintenanceTicketStatusHistoryCreateManyInput[] = [];
  const maintenanceLinkRows: Prisma.SyndicateMaintenanceLinkCreateManyInput[] = [];
  const incidentIdByIndex = new Map<number, string>();
  for (const [incIndex, inc] of def.incidents.entries()) {
    const id = randomUUID();
    incidentIdByIndex.set(incIndex, id);
    const lot = inc.lot ? lotByNum.get(inc.lot) : undefined;
    const providerId = inc.provider ? (providerIds.get(inc.provider) ?? null) : null;
    let ticketId: string | null = null;
    if (inc.ticket) {
      ticketId = randomUUID();
      const tk = inc.ticket;
      const resolvedAt = tk.status === 'RESOLVED' ? (inc.resolvedAt ?? null) : null;
      ticketRows.push({
        id: ticketId,
        tenant_id: TENANT_ID,
        property_id: def.property.id,
        created_by_contact_id: cid(inc.reporter),
        title: tk.title,
        category: tk.category,
        priority: tk.priority,
        description: inc.description,
        location_details: tk.location,
        status: tk.status,
        resolution_notes: tk.resolution ?? null,
        declared_at: inc.reportedAt,
        assigned_at: tk.status !== 'DECLARED' ? addDays(inc.reportedAt, 0.2) : null,
        in_progress_at: tk.status === 'IN_PROGRESS' || tk.status === 'RESOLVED' ? addDays(inc.reportedAt, 0.5) : null,
        resolved_at: resolvedAt,
        created_at: inc.reportedAt
      });
      const steps: ('DECLARED' | 'ASSIGNED' | 'IN_PROGRESS' | 'RESOLVED')[] = ['DECLARED'];
      if (tk.status !== 'DECLARED') steps.push('ASSIGNED');
      if (tk.status === 'IN_PROGRESS' || tk.status === 'RESOLVED') steps.push('IN_PROGRESS');
      if (tk.status === 'RESOLVED') steps.push('RESOLVED');
      steps.forEach((s, i) => {
        ticketHistoryRows.push({
          tenant_id: TENANT_ID,
          ticket_id: ticketId as string,
          from_status: i === 0 ? null : steps[i - 1],
          to_status: s,
          note:
            s === 'DECLARED'
              ? 'Signalement reçu par le syndic'
              : s === 'ASSIGNED'
                ? 'Prestataire missionné'
                : s === 'IN_PROGRESS'
                  ? 'Intervention en cours'
                  : 'Intervention terminée',
          changed_at: s === 'RESOLVED' && resolvedAt ? resolvedAt : addDays(inc.reportedAt, i * 0.25)
        });
      });
      maintenanceLinkRows.push({
        syndicateId: def.id,
        maintenanceRequestId: ticketId,
        lotId: lot?.id ?? null,
        isCommonArea: !lot || tk.imputation === 'SYNDICATE',
        costImputation: tk.imputation,
        imputationDetail:
          tk.imputation === 'LOT_OWNER'
            ? `Réparation privative à la charge du lot ${inc.lot}`
            : 'Parties communes — budget du syndicat',
        createdAt: inc.reportedAt
      });
    }
    incidentRows.push({
      id,
      syndicateId: def.id,
      reportedByContactId: cid(inc.reporter),
      lotId: lot?.id ?? null,
      assetId: inc.asset ? (assetId.get(inc.asset) ?? null) : null,
      incidentType: inc.type,
      description: inc.description,
      urgency: inc.urgency,
      status: inc.status,
      reportedAt: inc.reportedAt,
      resolvedAt: inc.resolvedAt ?? null,
      maintenanceWorkOrderId: ticketId,
      providerId,
      createdAt: inc.reportedAt
    });
    for (const c of inc.costs ?? []) {
      let entryId: string | null = null;
      let budgetLineId: string | null = null;
      if ((c.type === 'SYNDICATE_BUDGET' || c.type === 'INSURANCE') && inc.resolvedAt && c.amount > 0) {
        const y = inc.resolvedAt.getUTCFullYear();
        const invoiceId = invoice({
          date: addDays(inc.resolvedAt, 2),
          supplier: c.supplier ?? 'DIV',
          account: '624',
          amount: c.amount,
          payDate: c.payDate,
          incident: incIndex,
          label: `Intervention du ${fmtDate(inc.reportedAt)} — ${inc.description.slice(0, 70)}`,
          year: y,
          lineCode: 'TRAV'
        });
        budgetLineId = lineItemId.get(`${y}:TRAV`) ?? null;
        entryId = invoiceId;
        if (c.type === 'INSURANCE' && c.reimbursedAt) {
          entryId = addEntry({
            date: c.reimbursedAt,
            journal: 'BQ',
            description: `Indemnité d'assurance — sinistre du ${fmtDate(inc.reportedAt)}`,
            sourceType: 'MANUAL',
            lines: [
              { acc: BANK_ACCOUNT, debit: c.amount, label: 'Virement de l’assureur' },
              { acc: '758', credit: c.amount, label: 'Indemnité dégât des eaux' }
            ]
          });
          budgetLineId = null;
        }
      }
      imputationRows.push({
        incidentId: id,
        imputationType: c.type,
        amount: c.amount,
        currency: 'XOF',
        budgetLineId,
        lotId: c.lot ? (lotByNum.get(c.lot)?.id ?? null) : null,
        contractId: c.contract ? (contractId.get(c.contract) ?? null) : null,
        journalEntryId: entryId,
        notes: c.notes,
        createdAt: inc.resolvedAt ?? inc.reportedAt
      });
    }
  }

  for (const row of budgetLineRows) {
    const b = def.budgets.find(x => budgetId.get(x.year) === row.budgetId);
    const code = def.lines.find(l => lineItemId.get(`${b?.year}:${l.code}`) === row.id)?.code;
    row.amountActual = b && code ? (actual.get(`${b.year}:${code}`) ?? 0) : 0;
  }

  // ─────────────────────────────── textes d'AG calculés sur les données générées
  const entryTime = new Map(entryDrafts.map(e => [e.row.id, new Date(e.row.entryDate).getTime()]));
  const fundAccountId = accountId.get('105');
  const endOf = (iso: string) => new Date(`${iso}T23:59:59Z`).getTime();
  const fundAt = (iso: string): number =>
    -sum(
      entryLines
        .filter(l => l.accountId === fundAccountId && (entryTime.get(l.entryId) ?? Infinity) <= endOf(iso))
        .map(l => Number(l.debit ?? 0) - Number(l.credit ?? 0))
    );
  const soldeAt = (num: string, iso: string): number => {
    const lot = lotByNum.get(num);
    assert(lot, `lot ${num} inconnu (texte d'AG)`);
    return sum(
      (ownerEvents.get(lot.id) ?? [])
        .filter(e => e.date.getTime() <= endOf(iso))
        .map(e => (e.debit ?? 0) - (e.credit ?? 0))
    );
  };
  const chargesOf = (y: number) =>
    sum(def.lines.filter(l => l.code !== 'FTRAV').map(l => actual.get(`${y}:${l.code}`) ?? 0));
  const courantOf = (y: number) =>
    sum(
      Object.entries(def.budgets.find(b => b.year === y)?.amounts ?? {})
        .filter(([k]) => k !== 'FTRAV')
        .map(([, v]) => v)
    );
  const resolveText = (text: string): string =>
    text.replace(/\{\{(\w+):([^}]+)\}\}/g, (_m: string, kind: string, arg: string) => {
      if (kind === 'charges') return fcfa(chargesOf(Number(arg)));
      if (kind === 'budgetCourant') return fcfa(courantOf(Number(arg)));
      if (kind === 'ecart') {
        const pct = ((chargesOf(Number(arg)) - courantOf(Number(arg))) / courantOf(Number(arg))) * 100;
        return `${pct >= 0 ? '+' : ''}${pct.toFixed(1).replace('.', ',')} %`;
      }
      if (kind === 'fonds') return fcfa(fundAt(arg));
      if (kind === 'solde') {
        const [num, iso] = arg.split(':');
        return fcfa(soldeAt(num, iso));
      }
      throw new Error(`Marqueur de texte inconnu : ${kind}`);
    });
  for (const row of agendaRows) row.discussions = ((row.discussions ?? []) as string[]).map(resolveText);
  for (const [k, v] of meetingSummaries) meetingSummaries.set(k, v.map(resolveText));

  // ─────────────────────────────── références chronologiques des écritures
  entryDrafts.sort(
    (a, b) => new Date(a.row.entryDate).getTime() - new Date(b.row.entryDate).getTime() || a.order - b.order
  );
  const seq = new Map<string, number>();
  for (const e of entryDrafts) {
    if (e.explicitRef) {
      e.row.reference = e.explicitRef;
      continue;
    }
    const k = `${e.year}:${e.journal}`;
    const n = (seq.get(k) ?? 0) + 1;
    seq.set(k, n);
    e.row.reference = `${e.journal}-${e.year}-${pad(n, 4)}`;
  }

  // ─────────────────────────────── contrôles de cohérence
  for (const l of sortedLots) {
    const acc = lotLedger.get(l.id) ?? 0;
    assert(
      acc === ownerBalance.get(l.num),
      `lot ${l.num} : compte 450 (${acc}) ≠ compte copropriétaire (${ownerBalance.get(l.num)})`
    );
  }
  const totalDebit = sum(entryLines.map(x => Number(x.debit ?? 0)));
  const totalCredit = sum(entryLines.map(x => Number(x.credit ?? 0)));
  assert(totalDebit === totalCredit, 'balance générale déséquilibrée');
  // Solde comptable (provisions) des fonds, compte 103/105 : sert au texte des
  // AG (`fundAt`, marqueur {{fonds:...}}), qui reflète les cotisations APPELÉES
  // (constatées à l'émission de l'appel), pas l'argent réellement encaissé.
  // Distinct du solde de TRÉSORERIE du fonds (`fundCashRoulement`/`fundCashTravaux`
  // plus bas), qui est celui affiché à l'écran (`SyndicateFund.balance`) et qui
  // ne bouge qu'à l'encaissement d'un paiement — comme le fait l'application
  // (`lib/syndics/fund-credits.ts`, crédit au paiement, pas à l'appel). Les deux
  // soldes divergent normalement (un appel émis n'est pas forcément payé) ; ce
  // n'est pas une incohérence à corriger.
  const fundRoulement = -(accBalance.get('101') ?? 0);
  const fundTravaux = -(accBalance.get('105') ?? 0);
  assert(fundTravaux >= 0 && fundRoulement >= 0, 'fonds négatifs (comptabilité)');
  for (const acc of [BANK_ACCOUNT, CASH_ACCOUNT, ORANGE_ACCOUNT, GATEWAY_ACCOUNT]) {
    assert((accBalance.get(acc) ?? 0) >= 0, `trésorerie ${acc} négative`);
  }
  for (const b of batchRows) {
    const total = sum(callRows.filter(c => c.batchId === b.id).map(c => Number(c.amount)));
    assert(total === Number(b.totalAmount), `batch ${b.period} : total ≠ somme des appels`);
  }

  // ─────────────────────────────── documents
  const docRows: Prisma.SyndicateDocumentCreateManyInput[] = [];
  const pdfJobs: { file: string; title: string; body: string[] }[] = [];
  const docDir = path.join(uploadsRoot(), 'syndics', def.id, 'documents');
  const budgetBody = (year: number): string[] => {
    const b = def.budgets.find(x => x.year === year);
    if (!b) return [];
    const out = [
      `Budget prévisionnel ${year} : ${fcfa(sum(Object.values(b.amounts)))}, approuvé le ${fmtDate(b.approvedAt)}.`
    ];
    for (const line of def.lines) {
      const v = b.amounts[line.code];
      if (v !== undefined) out.push(`• ${b.descriptions?.[line.code] ?? line.description} : ${fcfa(v)}`);
    }
    out.push('Appels de fonds trimestriels, échéance le 15 du premier mois de chaque trimestre.');
    return out;
  };
  for (const doc of def.documents) {
    let file: string;
    let body = doc.body;
    if (doc.meeting) {
      file = `pv-${slug(doc.meeting)}.pdf`;
      body = meetingSummaries.get(doc.meeting) ?? [];
    } else {
      file = `${slug(doc.title).slice(0, 70)}.pdf`;
      if (doc.type === 'BUDGET') {
        const y = Number((doc.title.match(/(20\d\d)/) ?? [])[1]);
        body = budgetBody(y);
      }
    }
    docRows.push({
      syndicateId: def.id,
      title: doc.title,
      type: doc.type,
      fileUrl: `/uploads/syndics/${def.id}/documents/${file}`,
      expiresAt: doc.expiresAt ?? null,
      createdAt: doc.date
    });
    pdfJobs.push({ file: path.join(docDir, file), title: doc.title, body });
  }

  // ─────────────────────────────── historique des fonds (journal de trésorerie)
  // Solde repris + part « fonds de travaux » de chaque paiement encaissé sur un
  // appel régulier + dépenses votées (`def.fundTransfers`) — même journal que
  // l'application (`lib/syndics/fund-credits.ts`, `recordFundMovementTx`),
  // ici calculé par la fonction pure testée dans
  // `__tests__/unit/syndics.demo-seed-funds.test.ts`.
  const callById = new Map(calls.map(c => [c.id, c]));
  const fundPayments: FundPaymentInput[] = paymentRows.flatMap(p => {
    const call = callById.get(p.chargeCallId as string);
    if (!call) return [];
    return [
      {
        paymentId: p.id as string,
        chargeCallId: call.id,
        amount: Number(p.amount),
        paidAt: p.paidAt as Date,
        lotId: call.lot.id,
        lotNum: call.lot.num,
        period: call.period,
        year: call.year,
        kind: call.kind
      }
    ];
  });
  const { movements: fundMovementRows, balances: fundCashBalances } = buildSyndicFundMovements({
    tenantId: TENANT_ID,
    travauxFundId: fundTravauxId,
    openings: [
      { fundId: fundRoulementId, amount: def.opening.roulement, date: def.opening.date, label: def.opening.label },
      { fundId: fundTravauxId, amount: def.opening.travaux, date: def.opening.date, label: def.opening.label }
    ],
    payments: fundPayments,
    lotAnnualByYear: lotAnnual,
    fundLotAnnualByYear: fundLotAnnual,
    expenses: def.fundTransfers.map(t => ({ fundId: fundTravauxId, amount: t.amount, date: t.date, label: t.label }))
  });
  const fundCashRoulement = fundCashBalances.get(fundRoulementId) ?? 0;
  const fundCashTravaux = fundCashBalances.get(fundTravauxId) ?? 0;
  assert(fundCashRoulement >= 0 && fundCashTravaux >= 0, 'fonds négatifs (trésorerie)');
  const fundMovementSum = (fundId: string) =>
    sum(fundMovementRows.filter(m => m.fundId === fundId).map(m => (m.direction === 'CREDIT' ? m.amount : -m.amount)));
  assert(
    Math.round(fundMovementSum(fundRoulementId) * 100) === Math.round(fundCashRoulement * 100),
    'fonds de roulement : solde ≠ somme du journal'
  );
  assert(
    Math.round(fundMovementSum(fundTravauxId) * 100) === Math.round(fundCashTravaux * 100),
    'fonds de travaux : solde ≠ somme du journal'
  );

  // ─────────────────────────────── écriture en base (une transaction par copropriété)
  const fundRows: Prisma.SyndicateFundCreateManyInput[] = [
    {
      id: fundRoulementId,
      syndicateId: def.id,
      name: 'Fonds de roulement',
      balance: fundCashRoulement,
      currency: 'XOF',
      createdAt: def.managementStart
    },
    {
      id: fundTravauxId,
      syndicateId: def.id,
      name: 'Fonds de travaux',
      balance: fundCashTravaux,
      currency: 'XOF',
      createdAt: def.managementStart
    }
  ];
  const paymentMethodRows: Prisma.SyndicPaymentMethodCreateManyInput[] = [
    {
      syndicateId: def.id,
      type: 'BANK_TRANSFER',
      provider: def.bank.name,
      accountRef: def.bank.iban,
      label: 'Virement bancaire',
      isDefault: true
    },
    {
      syndicateId: def.id,
      type: 'MOBILE_MONEY',
      provider: 'Orange Money',
      accountRef: def.mobileNumbers.orange,
      label: 'Orange Money (numéro de réception du syndicat)'
    },
    {
      syndicateId: def.id,
      type: 'CHECK',
      provider: def.bank.name,
      accountRef: null,
      label: `Chèque à l'ordre du « Syndicat des copropriétaires ${def.name} »`
    },
    {
      syndicateId: def.id,
      type: 'CASH',
      provider: 'Horizon Immobilier',
      accountRef: null,
      label: 'Espèces au bureau du syndic (reçu remis)'
    }
  ];
  const reminderConfigRows: Prisma.ReminderConfigCreateManyInput[] = [
    {
      syndicateId: def.id,
      level: 1,
      delayDays: 15,
      channels: ['EMAIL', 'SMS'],
      templateSubject: 'Rappel — appel de fonds {{period}} non réglé',
      templateBody:
        'Bonjour {{ownerName}}, sauf erreur de notre part, l’appel de fonds {{period}} du lot {{lotNumber}} ({{amount}}) reste impayé. Merci de procéder au règlement par virement, chèque ou Orange Money (numéro de réception indiqué sur l’avis d’appel).',
      autoSend: true,
      penaltyRateMonthly: null
    },
    {
      syndicateId: def.id,
      level: 2,
      delayDays: 30,
      channels: ['WHATSAPP', 'EMAIL'],
      templateSubject: 'Deuxième relance — appel de fonds {{period}}',
      templateBody:
        'Bonjour {{ownerName}}, malgré notre premier rappel, le solde de {{outstanding}} du lot {{lotNumber}} reste dû. Contactez le syndic si vous souhaitez un échéancier.',
      autoSend: true,
      penaltyRateMonthly: null
    },
    {
      syndicateId: def.id,
      level: 3,
      delayDays: 50,
      channels: ['EMAIL'],
      templateSubject: 'Mise en demeure — lot {{lotNumber}}',
      templateBody:
        'Madame, Monsieur, nous vous mettons en demeure de régler sous huit jours la somme de {{outstanding}}. À défaut, une pénalité de 1,5 % par mois sera appliquée conformément au règlement de copropriété, et le dossier pourra être transmis au conseil syndical pour recouvrement.',
      autoSend: false,
      penaltyRateMonthly: 1.5
    }
  ];

  await prisma.$transaction(
    async tx => {
      await tx.maintenanceTicket.deleteMany({ where: { tenant_id: TENANT_ID, property_id: def.property.id } });
      // Relations Restrict : enfants avant parents. Lignes de remise (elles pointent
      // mandats, lots et paiements de charges), puis mandats, remises, imports de
      // retours et créanciers ; déclarations de paiement (lignes puis déclarations),
      // encaissements en ligne, paiements, appels et comptes propriétaires ; lignes
      // d'écriture puis comptes de trésorerie adossés au plan comptable de la
      // copropriété ; seulement ensuite les lots et la copropriété.
      const duSyndic = { syndicate: { id: def.id, tenantId: TENANT_ID } };
      await tx.directDebitRemittanceLine.deleteMany({
        where: { OR: [{ mandate: duSyndic }, { lot: duSyndic }, { chargePayment: { lot: duSyndic } }] }
      });
      await tx.directDebitMandate.deleteMany({ where: duSyndic });
      await tx.directDebitRemittance.deleteMany({ where: duSyndic });
      await tx.directDebitReturnImport.deleteMany({ where: duSyndic });
      await tx.directDebitCreditor.deleteMany({ where: duSyndic });
      await tx.syndicPaymentDeclarationLine.deleteMany({ where: { lot: duSyndic } });
      await tx.syndicPaymentDeclaration.deleteMany({ where: { syndicateId: def.id, tenantId: TENANT_ID } });
      await tx.syndicOnlineCheckout.deleteMany({ where: { syndicateId: def.id, tenantId: TENANT_ID } });
      await tx.syndicPaymentGatewayConfig.deleteMany({ where: { syndicateId: def.id, tenantId: TENANT_ID } });
      await tx.syndicChargeReceipt.deleteMany({ where: { syndicateId: def.id, tenantId: TENANT_ID } });
      await tx.chargePayment.deleteMany({ where: { lot: duSyndic } });
      await tx.chargeCall.deleteMany({ where: duSyndic });
      await tx.ownerAccount.deleteMany({ where: duSyndic });
      await tx.journalEntryLine.deleteMany({ where: { account: { syndicateId: def.id, tenantId: TENANT_ID } } });
      await tx.treasuryAccount.deleteMany({ where: { tenantId: TENANT_ID, chartOfAccount: { syndicateId: def.id } } });
      await tx.syndicate.deleteMany({ where: { id: def.id, tenantId: TENANT_ID } });

      await tx.syndicate.create({
        data: {
          id: def.id,
          tenantId: TENANT_ID,
          propertyId: def.property.id,
          name: def.name,
          registrationNo: def.registrationNo,
          fiscalYear: 2026,
          syndicManagerId: cid(def.manager),
          address: def.address,
          cadastralReference: def.cadastral,
          totalLots: lots.length,
          totalBuildings: def.buildings,
          totalGeneralShares: def.totalShares,
          status: 'ACTIVE',
          regulationDocUrl: docRows.find(x => x.type === 'REGULATION')?.fileUrl ?? null,
          createdAt: def.managementStart
        }
      });
      const insert = async <T>(label: string, rows: T[], fn: (data: T[]) => Promise<unknown>) => {
        for (const part of chunk(rows)) await fn(part);
        void label;
      };
      await insert('lots', lotRows, data => tx.syndicateLot.createMany({ data }));
      await insert('ownerProfiles', ownerProfiles, data => tx.lotOwnerProfile.createMany({ data }));
      await insert('tenantProfiles', tenantProfiles, data => tx.lotTenantProfile.createMany({ data }));
      await insert('assignments', assignments, data => tx.lotTenantAssignment.createMany({ data }));
      await tx.syndicPaymentMethod.createMany({ data: paymentMethodRows });
      await tx.reminderConfig.createMany({ data: reminderConfigRows });
      await tx.commonAreaAsset.createMany({ data: assetRows });
      await tx.chartOfAccount.createMany({ data: accounts });
      await tx.accountingJournal.createMany({ data: journals });
      await tx.generalMeeting.createMany({ data: meetingRows });
      await tx.gMAgendaItem.createMany({ data: agendaRows });
      await tx.gMResolution.createMany({ data: resolutionRows });
      await insert('votes', voteRows, data => tx.gMVote.createMany({ data }));
      if (proxyRows.length) await tx.gMProxy.createMany({ data: proxyRows });
      await tx.syndicateBudget.createMany({ data: budgetRows });
      // Les fonds sont créés ici (avant les postes de budget) : un poste FTRAV
      // porte `fundId` (contrainte FK) dès sa création, comme le ferait l'app.
      await tx.syndicateFund.createMany({ data: fundRows });
      await tx.budgetLineItem.createMany({ data: budgetLineRows });
      await insert('allocations', allocationRows, data => tx.budgetAllocation.createMany({ data }));
      await tx.chargeCallBatch.createMany({ data: batchRows });
      await insert('calls', callRows, data => tx.chargeCall.createMany({ data }));
      await insert('payments', paymentRows, data => tx.chargePayment.createMany({ data }));
      await insert('paymentAllocations', paymentAllocationRows, data =>
        tx.chargePaymentAllocation.createMany({ data })
      );
      await insert('reminders', reminderRows, data => tx.paymentReminder.createMany({ data }));
      await insert(
        'entries',
        entryDrafts.map(e => e.row),
        data => tx.journalEntry.createMany({ data })
      );
      await insert('lines', entryLines, data => tx.journalEntryLine.createMany({ data }));
      if (penaltyRows.length) await tx.latePaymentPenalty.createMany({ data: penaltyRows });
      if (scheduleRows.length) await tx.paymentSchedule.createMany({ data: scheduleRows });
      if (instalmentRows.length) await tx.paymentScheduleInstalment.createMany({ data: instalmentRows });
      await tx.ownerAccount.createMany({ data: ownerAccountRows });
      await insert('ownerTx', ownerTxRows, data => tx.ownerAccountTransaction.createMany({ data }));
      await tx.maintenanceContract.createMany({ data: contractRows });
      if (contractLinkRows.length) await tx.syndicateContractLink.createMany({ data: contractLinkRows });
      if (ticketRows.length) {
        await tx.maintenanceTicket.createMany({ data: ticketRows });
        await tx.maintenanceTicketStatusHistory.createMany({ data: ticketHistoryRows });
        await tx.syndicateMaintenanceLink.createMany({ data: maintenanceLinkRows });
      }
      await tx.syndicateIncident.createMany({ data: incidentRows });
      if (imputationRows.length) await tx.incidentCostImputation.createMany({ data: imputationRows });
      await insert('fundMovements', fundMovementRows, data => tx.syndicateFundMovement.createMany({ data }));
      await tx.syndicateDocument.createMany({ data: docRows });
    },
    { timeout: 600000, maxWait: 60000 }
  );

  // ─────────────────────────────── fichiers PDF (répertoire propre à la copropriété)
  fs.rmSync(docDir, { recursive: true, force: true });
  for (const job of pdfJobs) {
    await writePdf(
      job.file,
      `Syndicat des copropriétaires — ${def.name}`,
      job.title,
      job.body.length ? job.body : [job.title]
    );
  }

  // ─────────────────────────────── synthèse
  const years = [...new Set([...def.years, ...def.budgets.map(b => b.year)])].sort();
  const summaryYears = years.map(year => {
    const yearCalls = calls.filter(c => c.year === year);
    const called = sum(yearCalls.map(c => c.amount));
    const collected = sum(yearCalls.map(c => collectedByCall.get(c.id) ?? 0));
    return {
      year,
      budget: budgetTotals.get(year) ?? 0,
      called,
      collected,
      outstanding: called - collected,
      meetings: def.meetings.filter(m => m.status === 'COMPLETED' && m.date.getUTCFullYear() === year).length
    };
  });
  const summary: Summary = {
    name: def.name,
    id: def.id,
    address: def.address,
    lots: lots.length,
    years: summaryYears,
    counts: {
      lots: lotRows.length,
      lot_owner_profiles: ownerProfiles.length,
      lot_tenant_profiles: tenantProfiles.length,
      lot_tenant_assignments: assignments.length,
      payment_methods: paymentMethodRows.length,
      reminder_configs: reminderConfigRows.length,
      common_area_assets: assetRows.length,
      chart_of_accounts: accounts.length,
      accounting_journals: journals.length,
      general_meetings: meetingRows.length,
      gm_agenda_items: agendaRows.length,
      gm_resolutions: resolutionRows.length,
      gm_votes: voteRows.length,
      gm_proxies: proxyRows.length,
      syndicate_budgets: budgetRows.length,
      budget_line_items: budgetLineRows.length,
      budget_allocations: allocationRows.length,
      charge_call_batches: batchRows.length,
      charge_calls: callRows.length,
      charge_payments: paymentRows.length,
      charge_payment_allocations: paymentAllocationRows.length,
      payment_reminders: reminderRows.length,
      late_payment_penalties: penaltyRows.length,
      payment_schedules: scheduleRows.length,
      payment_schedule_instalments: instalmentRows.length,
      owner_accounts: ownerAccountRows.length,
      owner_account_transactions: ownerTxRows.length,
      journal_entries: entryDrafts.length,
      journal_entry_lines: entryLines.length,
      maintenance_contracts: contractRows.length,
      syndicate_contract_links: contractLinkRows.length,
      syndicate_incidents: incidentRows.length,
      incident_cost_imputations: imputationRows.length,
      maintenance_tickets: ticketRows.length,
      syndicate_maintenance_links: maintenanceLinkRows.length,
      syndicate_funds: fundRows.length,
      syndicate_fund_movements: fundMovementRows.length,
      syndicate_documents: docRows.length
    },
    funds: { roulement: fundCashRoulement, travaux: fundCashTravaux },
    bank: accBalance.get(BANK_ACCOUNT) ?? 0
  };
  const callByKey = new Map<string, { id: string; amount: number; dueDate: Date }>();
  for (const c of calls) callByKey.set(`${c.lot.num}|${c.period}`, { id: c.id, amount: c.amount, dueDate: c.due });
  return {
    summary,
    extra: {
      lotIdByNum: new Map(lots.map(l => [l.num, l.id])),
      callByKey,
      paymentMeta,
      settledCalls,
      payouts,
      incidentIdByIndex,
      incidentInvoices,
      providerIds,
      budgetIdByYear: budgetId,
      meetingIds,
      budgetLineIds: lineItemId,
      fundTravauxId,
      fundRoulementId,
      contractIds: contractId,
      accountIdByNumber: accountId
    }
  };
}

// ═══════════════════════════════════════════════════════════════ Résidence Les Palmiers

/** Lots dont le T4 est réglé par prélèvement (mandats actifs, remise du 16/11/2026), dans l'ordre des lignes. */
const DEBIT_LOTS = ['A01', 'A03', 'A04', 'A06', 'A08', 'A09', 'A10', 'B01', 'B02', 'B05'];
/** Lot au mandat encore en attente de signature (11e mandat, brouillon). */
const DRAFT_MANDATE_LOT = 'B14';
/** T4 payé hors prélèvement et SANS quittance : l'écran « Générer les quittances manquantes ». */
const NO_QUITTANCE_T4 = ['A12', 'B03', 'B08', 'B10', 'B11', 'B14', 'P01', 'P02', 'P03', 'P05'];
/** T4 non réglé (appels à venir à l'échéance du 15/12/2026) et T4 réglé à moitié. */
const T4_UNPAID = ['A05', 'A07', 'B06', 'B09', 'B12', 'B13', 'L02', 'P04'];
const T4_PARTIAL = ['A11', 'B04', 'A02', 'B07', 'L01'];

interface OwnerSpec {
  key: string;
  civ?: 'MR' | 'MRS' | 'MS' | 'DR';
  first: string;
  last: string;
  profession?: string;
  nationality?: string;
  profile: Profile;
  method: Method;
  channel: 'CALL' | 'WHATSAPP' | 'EMAIL' | 'SMS';
  portal?: boolean;
  /** Détenteur de plusieurs lots, ou personne morale : voir `company`. */
  company?: ContactDef['company'];
}

const OWNER_SPECS: OwnerSpec[] = [
  {
    key: 'kouadio',
    civ: 'MR',
    first: 'Jean-Marc',
    last: 'Kouadio',
    profession: 'Ingénieur BTP',
    profile: 'ponctuel',
    method: 'VIREMENT',
    channel: 'EMAIL'
  },
  {
    key: 'konan',
    civ: 'MRS',
    first: 'Rosine',
    last: 'Konan',
    profession: 'Infirmière',
    profile: 'normal',
    method: 'VIREMENT',
    channel: 'SMS'
  },
  {
    key: 'yao',
    civ: 'MRS',
    first: 'Esther',
    last: 'Yao',
    profession: "Directrice d'école",
    profile: 'ponctuel',
    method: 'VIREMENT',
    channel: 'EMAIL',
    portal: true
  },
  {
    key: 'bamba',
    civ: 'MR',
    first: 'Seydou',
    last: 'Bamba',
    profession: 'Commerçant',
    profile: 'normal',
    method: 'CHEQUE',
    channel: 'CALL'
  },
  {
    key: 'gnagne',
    civ: 'MR',
    first: 'Armand',
    last: 'Gnagne',
    profession: 'Chauffeur de direction',
    profile: 'retardataire',
    method: 'ESPECES',
    channel: 'CALL'
  },
  {
    key: 'ouattara',
    civ: 'MRS',
    first: 'Fatoumata',
    last: 'Ouattara',
    profession: 'Pharmacienne',
    profile: 'ponctuel',
    method: 'VIREMENT',
    channel: 'WHATSAPP',
    portal: true
  },
  {
    key: 'ndri',
    civ: 'MR',
    first: 'Constant',
    last: "N'Dri",
    profession: 'Comptable',
    profile: 'normal',
    method: 'VIREMENT',
    channel: 'EMAIL'
  },
  {
    key: 'soro',
    civ: 'MR',
    first: 'Mamadou',
    last: 'Soro',
    profession: 'Chef de projet',
    profile: 'normal',
    method: 'VIREMENT',
    channel: 'WHATSAPP',
    portal: true
  },
  {
    key: 'aka',
    civ: 'MR',
    first: 'Laurent',
    last: 'Aka',
    profession: 'Avocat',
    profile: 'ponctuel',
    method: 'VIREMENT',
    channel: 'EMAIL'
  },
  {
    key: 'coulibaly',
    civ: 'MRS',
    first: 'Aminata',
    last: 'Coulibaly',
    profession: 'Cadre bancaire',
    profile: 'ponctuel',
    method: 'VIREMENT',
    channel: 'EMAIL'
  },
  {
    key: 'zadi',
    civ: 'MR',
    first: 'Hervé',
    last: 'Zadi',
    profession: 'Entrepreneur',
    profile: 'lent',
    method: 'CHEQUE',
    channel: 'CALL'
  },
  {
    key: 'tano',
    civ: 'MRS',
    first: 'Béatrice',
    last: 'Tano',
    profession: 'Enseignante',
    profile: 'normal',
    method: 'VIREMENT',
    channel: 'SMS'
  },
  {
    key: 'dosso',
    civ: 'MR',
    first: 'Karim',
    last: 'Dosso',
    profession: 'Développeur',
    profile: 'ponctuel',
    method: 'VIREMENT',
    channel: 'WHATSAPP',
    portal: true
  },
  {
    key: 'assi',
    civ: 'MRS',
    first: 'Valérie',
    last: 'Assi',
    profession: 'Responsable RH',
    profile: 'normal',
    method: 'VIREMENT',
    channel: 'EMAIL'
  },
  {
    key: 'traore',
    civ: 'MR',
    first: 'Issouf',
    last: 'Traoré',
    profession: 'Transporteur',
    profile: 'normal',
    method: 'VIREMENT',
    channel: 'CALL'
  },
  {
    key: 'diomande',
    civ: 'MRS',
    first: 'Salimata',
    last: 'Diomandé',
    profession: 'Commerçante',
    profile: 'lent',
    method: 'ESPECES',
    channel: 'CALL'
  },
  {
    key: 'gbane',
    civ: 'MR',
    first: 'Jules',
    last: 'Gbané',
    profession: 'Technicien',
    profile: 'normal',
    method: 'VIREMENT',
    channel: 'SMS'
  },
  {
    key: 'kra',
    civ: 'MRS',
    first: 'Marie-Laure',
    last: 'Kra',
    profession: 'Clerc de notaire',
    profile: 'normal',
    method: 'VIREMENT',
    channel: 'EMAIL'
  },
  {
    key: 'seka',
    civ: 'MR',
    first: 'Théodore',
    last: 'Séka',
    profession: 'Médecin',
    profile: 'ponctuel',
    method: 'VIREMENT',
    channel: 'EMAIL'
  },
  {
    key: 'doumbia',
    civ: 'MR',
    first: 'Lassina',
    last: 'Doumbia',
    profession: 'Gérant de société',
    profile: 'normal',
    method: 'CHEQUE',
    channel: 'CALL'
  },
  {
    key: 'fofana',
    civ: 'MR',
    first: 'Adama',
    last: 'Fofana',
    profession: 'Transitaire',
    profile: 'retardataire',
    method: 'ESPECES',
    channel: 'CALL'
  },
  {
    key: 'ahoua',
    civ: 'MRS',
    first: 'Sandrine',
    last: 'Ahoua',
    profession: 'Styliste',
    profile: 'normal',
    method: 'VIREMENT',
    channel: 'WHATSAPP'
  },
  {
    key: 'mensah',
    civ: 'MR',
    first: 'Kofi',
    last: 'Mensah',
    profession: 'Ingénieur',
    nationality: 'Ghanéenne',
    profile: 'normal',
    method: 'VIREMENT',
    channel: 'EMAIL'
  },
  {
    key: 'diallo',
    civ: 'MR',
    first: 'Ibrahim',
    last: 'Diallo',
    profession: 'Cadre',
    profile: 'normal',
    method: 'VIREMENT',
    channel: 'WHATSAPP',
    portal: true
  },
  {
    key: 'bakayoko',
    civ: 'MRS',
    first: 'Mariam',
    last: 'Bakayoko',
    profession: 'Esthéticienne',
    profile: 'retardataire',
    method: 'ESPECES',
    channel: 'SMS'
  },
  {
    key: 'lago',
    civ: 'MRS',
    first: 'Prisca',
    last: 'Lago',
    profession: 'Juriste',
    profile: 'ponctuel',
    method: 'VIREMENT',
    channel: 'EMAIL'
  },
  {
    key: 'flamboyants',
    first: 'SCI',
    last: 'Les Flamboyants',
    profile: 'lent',
    method: 'VIREMENT',
    channel: 'EMAIL',
    company: {
      legalName: 'SCI Les Flamboyants',
      legalForm: 'OTHER',
      rccm: 'CI-ABJ-2017-B-14802',
      rep: 'Maxime Kouassi Aka',
      repRole: 'Gérant'
    }
  },
  {
    key: 'palmiersante',
    first: 'Palmier',
    last: 'Santé',
    profile: 'retardataire',
    method: 'CHEQUE',
    channel: 'CALL',
    company: {
      legalName: 'Palmier Santé SARL',
      legalForm: 'SARL',
      rccm: 'CI-ABJ-2020-B-31155',
      rep: 'Dr Awa Sanogo',
      repRole: 'Gérante'
    }
  }
];

/** Occupants : locataires de lots, avec le lot et le bailleur (propriétaire du lot). */
interface TenantSpec {
  key: string;
  civ?: 'MR' | 'MRS' | 'MS' | 'DR';
  first: string;
  last: string;
  profession: string;
  lot: string;
  billed: boolean;
  company?: ContactDef['company'];
}
const TENANT_SPECS: TenantSpec[] = [
  {
    key: 't_adou',
    civ: 'MS',
    first: 'Prisca',
    last: 'Adou',
    profession: 'Cadre commerciale',
    lot: 'A02',
    billed: true
  },
  { key: 't_eba', civ: 'MR', first: 'Hervé', last: 'Eba', profession: 'Analyste', lot: 'A07', billed: true },
  { key: 't_kassi', civ: 'MR', first: 'Franck', last: 'Kassi', profession: 'Consultant', lot: 'B05', billed: false },
  { key: 't_ble', civ: 'MRS', first: 'Nathalie', last: 'Blé', profession: 'Pharmacienne', lot: 'B11', billed: true },
  {
    key: 't_fournil',
    civ: undefined,
    first: 'Boulangerie',
    last: 'Le Fournil',
    profession: 'Boulangerie-pâtisserie',
    lot: 'L01',
    billed: false,
    company: {
      legalName: 'Boulangerie Le Fournil SARL',
      legalForm: 'SARL',
      rccm: 'CI-ABJ-2021-B-08877',
      rep: 'Souleymane Cissé',
      repRole: 'Gérant'
    }
  }
];

/** Surface (m²) des appartements : elle fixe les tantièmes (8 380 sur 26 appartements). */
const APARTMENT_SURFACE: Record<string, number> = {
  A01: 62,
  A02: 78,
  A03: 105,
  A04: 78,
  A05: 78,
  A06: 62,
  A07: 105,
  A08: 78,
  A09: 78,
  A10: 62,
  A11: 105,
  A12: 78,
  B01: 62,
  B02: 78,
  B03: 78,
  B04: 62,
  B05: 78,
  B06: 105,
  B07: 78,
  B08: 62,
  B09: 78,
  B10: 78,
  B11: 105,
  B12: 105,
  B13: 62,
  B14: 78
};
const APARTMENT_OWNER: Record<string, string> = {
  A01: 'kouadio',
  A02: 'konan',
  A03: 'yao',
  A04: 'bamba',
  A05: 'gnagne',
  A06: 'ouattara',
  A07: 'ndri',
  A08: 'soro',
  A09: 'aka',
  A10: 'coulibaly',
  A11: 'zadi',
  A12: 'tano',
  B01: 'dosso',
  B02: 'assi',
  B03: 'traore',
  B04: 'diomande',
  B05: 'gbane',
  B06: 'kra',
  B07: 'seka',
  B08: 'doumbia',
  B09: 'fofana',
  B10: 'ahoua',
  B11: 'mensah',
  B12: 'diallo',
  B13: 'bakayoko',
  B14: 'lago'
};
const PARKING_OWNER: Record<string, string> = {
  P01: 'yao',
  P02: 'soro',
  P03: 'seka',
  P04: 'diallo',
  P05: 'kouadio',
  P06: 'ouattara',
  P07: 'dosso',
  P08: 'aka',
  P09: 'mensah',
  P10: 'coulibaly',
  P11: 'bamba',
  P12: 'gbane'
};

function phoneNumber(index: number): string {
  return `+22507000000${String(10 + index).padStart(2, '0')}`;
}

/** IBAN `CI` valide (clé RIB et chiffres de contrôle calculés) : seul le chiffrement de l'application les relit. */
async function buildIban(bankCode: string, branch: string, account: string): Promise<string> {
  const iban = await import('../../../src/lib/direct-debit/iban');
  const body = `${bankCode}${branch}${account}`;
  const rib = body + iban.expectedRibKey(`${body}00`);
  return `CI${iban.computeIbanCheckDigits(rib)}${rib}`;
}

function defPalmiers(directDebit: { year: number; sequence: number; lots: string[] }): CoproDef {
  const tag = `${SEED_TAG} Résidence Les Palmiers`;

  // ───────── contacts
  const contacts: ContactDef[] = [
    {
      key: 'gestionnaire',
      civility: 'MRS',
      firstName: 'Aïcha',
      lastName: 'Traoré (gestionnaire de syndic)',
      email: 'syndic.palmiers@horizon-immobilier.example.ci',
      phone: '+2250700000001',
      profession: 'Gestionnaire de copropriété — Horizon Immobilier',
      district: 'Cocody',
      channel: 'EMAIL',
      note: `${tag} — gestionnaire de la copropriété`
    }
  ];
  OWNER_SPECS.forEach((o, i) => {
    contacts.push({
      key: o.key,
      company: o.company,
      civility: o.company ? undefined : o.civ,
      firstName: o.first,
      lastName: o.last,
      email: `${slug(o.first)}.${slug(o.last)}@example.ci`,
      phone: phoneNumber(i),
      profession: o.profession,
      nationality: o.nationality,
      district: 'Abidjan',
      channel: o.channel,
      role: 'COOWNER',
      profile: o.profile,
      methods: [o.method],
      note: `${tag} — copropriétaire${o.portal ? ' (compte portail)' : ''}`
    });
  });
  TENANT_SPECS.forEach((t, i) => {
    contacts.push({
      key: t.key,
      company: t.company,
      civility: t.company ? undefined : t.civ,
      firstName: t.first,
      lastName: t.last,
      email: `${slug(t.first)}.${slug(t.last)}@example.ci`,
      phone: phoneNumber(40 + i),
      profession: t.profession,
      district: 'Abidjan',
      channel: 'CALL',
      role: 'TENANT',
      note: `${tag} — locataire du lot ${t.lot}`
    });
  });

  // ───────── lots et tantièmes (total 10 000)
  const totalSurface = Object.values(APARTMENT_SURFACE).reduce((a, b) => a + b, 0);
  const apartmentShares: Record<string, number> = {};
  for (const [num, surface] of Object.entries(APARTMENT_SURFACE)) {
    apartmentShares[num] = Math.round((8380 * surface) / totalSurface);
  }
  apartmentShares.A01 += 8380 - Object.values(apartmentShares).reduce((a, b) => a + b, 0);

  const since = d(2019, 6, 1);
  const lots: LotDef[] = [];
  const typeLabel = (s: number) => (s <= 62 ? 'F2' : s <= 78 ? 'F3' : 'F4');
  for (const num of Object.keys(APARTMENT_SURFACE)) {
    const surface = APARTMENT_SURFACE[num];
    const owner = APARTMENT_OWNER[num];
    const tenant = TENANT_SPECS.find(t => t.lot === num);
    lots.push({
      num,
      type: 'APARTMENT',
      desc: `Appartement ${typeLabel(surface)} — bâtiment ${num[0]}`,
      surface,
      shares: apartmentShares[num],
      owners: [
        {
          key: owner,
          from: num === 'B06' ? d(2023, 3, 1) : since,
          portal: OWNER_SPECS.find(o => o.key === owner)?.portal
        }
      ],
      tenants: tenant ? [{ key: tenant.key, from: d(2024, 2, 1), billed: tenant.billed }] : undefined
    });
  }
  lots.push(
    {
      num: 'L01',
      type: 'COMMERCIAL',
      desc: 'Local commercial en rez-de-chaussée — bâtiment A',
      surface: 85,
      shares: 540,
      owners: [{ key: 'flamboyants', from: since }],
      tenants: [{ key: 't_fournil', from: d(2022, 9, 1), billed: false }]
    },
    {
      num: 'L02',
      type: 'COMMERCIAL',
      desc: 'Local commercial en rez-de-chaussée — bâtiment B',
      surface: 55,
      shares: 360,
      owners: [{ key: 'palmiersante', from: d(2021, 1, 1) }]
    }
  );
  for (const [num, owner] of Object.entries(PARKING_OWNER)) {
    lots.push({
      num,
      type: 'PARKING',
      desc: 'Place de parking couverte',
      surface: 12,
      shares: 60,
      owners: [{ key: owner, from: since, portal: OWNER_SPECS.find(o => o.key === owner)?.portal }]
    });
  }

  // ───────── fournisseurs, postes de budget, budgets 2026 et 2027
  const suppliers: SupplierDef[] = [
    {
      key: 'GARD',
      account: '401',
      name: 'Sécurité Plus Côte d’Ivoire',
      provider: { specialty: 'Gardiennage', email: 'contact@securite-plus.example.ci', phone: '+2252722411890' }
    },
    {
      key: 'ASC',
      account: '401',
      name: 'Ascenseurs Ivoire Service',
      provider: { specialty: 'Ascenseurs', email: 'sav@ascenseurs-ivoire.example.ci', phone: '+2252722508844' }
    },
    {
      key: 'NETT',
      account: '401',
      name: 'Éclat Propreté SARL',
      provider: {
        specialty: 'Nettoyage des parties communes',
        email: 'devis@eclat-proprete.example.ci',
        phone: '+2250707550312'
      }
    },
    {
      key: 'VERT',
      account: '401',
      name: 'Jardins d’Abidjan',
      provider: { specialty: 'Espaces verts', email: 'contact@jardins-abidjan.example.ci', phone: '+2250505210946' }
    },
    {
      key: 'PLOMB',
      account: '401',
      name: 'Plomberie Générale d’Abidjan',
      provider: {
        specialty: 'Plomberie et colonnes montantes',
        email: 'urgence@plomberie-generale.example.ci',
        phone: '+2252721350077'
      }
    },
    {
      key: 'DIV',
      account: '401',
      name: 'Établissements Konan Électricité et Dépannage',
      provider: { specialty: 'Électricité et petits travaux', email: 'konan.elec@example.ci', phone: '+2250707843221' }
    },
    { key: 'CIE', account: '401', name: 'CIE — Compagnie Ivoirienne d’Électricité' },
    { key: 'SODECI', account: '401', name: 'SODECI — Société de distribution d’eau de Côte d’Ivoire' },
    { key: 'ASSUR', account: '401', name: 'NSIA Assurances — police multirisque immeuble' },
    { key: 'SYND', account: '401', name: 'Horizon Immobilier — honoraires de syndic' }
  ];
  const lines: LineDef[] = [
    {
      code: 'GARD',
      category: 'Gardiennage',
      description: 'Gardiennage et sécurité 24h/24',
      account: '621',
      key: 'GENERAL_SHARES',
      billing: 'monthly',
      variance: 0,
      supplier: 'GARD'
    },
    {
      code: 'ELEC',
      category: 'Énergie',
      description: 'Électricité des parties communes',
      account: '6051',
      key: 'GENERAL_SHARES',
      billing: 'bimonthly',
      variance: 0.06,
      supplier: 'CIE'
    },
    {
      code: 'EAU',
      category: 'Énergie',
      description: 'Eau des parties communes',
      account: '605',
      key: 'GENERAL_SHARES',
      billing: 'bimonthly',
      variance: 0.05,
      supplier: 'SODECI'
    },
    {
      code: 'ASC',
      category: 'Équipements',
      description: 'Maintenance de l’ascenseur',
      account: '625',
      key: 'GENERAL_SHARES',
      billing: 'quarterly',
      variance: 0,
      supplier: 'ASC'
    },
    {
      code: 'NETT',
      category: 'Entretien',
      description: 'Nettoyage des parties communes',
      account: '622',
      key: 'GENERAL_SHARES',
      billing: 'monthly',
      variance: 0,
      supplier: 'NETT'
    },
    {
      code: 'VERT',
      category: 'Entretien',
      description: 'Entretien des espaces verts',
      account: '623',
      key: 'GENERAL_SHARES',
      billing: 'monthly',
      variance: 0,
      supplier: 'VERT'
    },
    {
      code: 'TRAV',
      category: 'Entretien',
      description: 'Entretien et petites réparations',
      account: '624',
      key: 'GENERAL_SHARES',
      billing: 'quarterly',
      variance: 0.3,
      supplier: 'DIV'
    },
    {
      code: 'ASSUR',
      category: 'Assurances',
      description: 'Assurance multirisque de l’immeuble',
      account: '626',
      key: 'GENERAL_SHARES',
      billing: 'annual',
      variance: 0,
      supplier: 'ASSUR'
    },
    {
      code: 'SYND',
      category: 'Gestion',
      description: 'Honoraires du syndic',
      account: '627',
      key: 'GENERAL_SHARES',
      billing: 'monthly',
      variance: 0,
      supplier: 'SYND'
    },
    {
      code: 'FRAIS',
      category: 'Gestion',
      description: 'Frais bancaires et d’envoi',
      account: '631',
      key: 'GENERAL_SHARES',
      billing: 'bankfees',
      variance: 0.15
    },
    {
      code: 'FTRAV',
      category: 'Travaux',
      description: 'Cotisation annuelle au fonds de travaux',
      account: '105',
      key: 'GENERAL_SHARES',
      billing: 'none',
      variance: 0
    }
  ];
  const budgets: BudgetDef[] = [
    {
      year: 2026,
      label: 'Budget prévisionnel 2026',
      status: 'APPROVED',
      approvedAt: d(2026, 2, 21, 12),
      resolution: 'ago2026#3',
      amounts: {
        GARD: 12000000,
        ELEC: 5400000,
        EAU: 2400000,
        ASC: 4800000,
        NETT: 3600000,
        VERT: 1200000,
        TRAV: 3500000,
        ASSUR: 2800000,
        SYND: 4200000,
        FRAIS: 300000,
        FTRAV: 3800000
      },
      quartersIssued: 4,
      // T4 : émis le 2 octobre, échéance repoussée au 15 décembre par le conseil syndical (fêtes de fin d'année).
      quarterDates: { 4: { issue: d(2026, 10, 2, 9), due: d(2026, 12, 15, 23, 59) } }
    },
    {
      year: 2027,
      label: 'Budget prévisionnel 2027 (projet)',
      status: 'DRAFT',
      approvedAt: d(2026, 11, 20, 10),
      amounts: {
        GARD: 13200000,
        ELEC: 6000000,
        EAU: 2600000,
        ASC: 5400000,
        NETT: 3900000,
        VERT: 1300000,
        TRAV: 3800000,
        ASSUR: 3000000,
        SYND: 4600000,
        FRAIS: 300000,
        FTRAV: 3900000
      },
      quartersIssued: 0
    }
  ];

  // ───────── assemblées générales
  const meetings: MeetingDef[] = [
    {
      key: 'ago2026',
      type: 'ORDINARY',
      date: d(2026, 2, 21, 9),
      end: d(2026, 2, 21, 12, 30),
      location: 'Salle polyvalente de la Résidence Les Palmiers, Cocody',
      status: 'COMPLETED',
      absent: ['fofana', 'gnagne', 'bakayoko', 'palmiersante'],
      proxies: [
        ['lago', 'yao'],
        ['ahoua', 'soro']
      ],
      resolutions: [
        {
          title: 'Désignation du président de séance',
          description: 'Mme Esther Yao, présidente du conseil syndical, est désignée présidente de séance.',
          majority: 'SIMPLE',
          result: 'APPROVED'
        },
        {
          title: "Approbation des comptes de l'exercice 2025",
          description:
            "Comptes de l'exercice 2025 présentés par le syndic, après lecture du rapport du conseil syndical.",
          majority: 'SIMPLE',
          result: 'APPROVED'
        },
        {
          title: 'Quitus au syndic pour sa gestion 2025',
          description: 'Quitus donné à Horizon Immobilier pour sa gestion de l’exercice 2025.',
          majority: 'SIMPLE',
          result: 'APPROVED',
          against: ['zadi']
        },
        {
          title: 'Vote du budget prévisionnel 2026 — 44 000 000 FCFA',
          description:
            'Budget prévisionnel 2026 de 44 000 000 FCFA, dont 3 800 000 FCFA de cotisation au fonds de travaux, appelé par trimestres.',
          majority: 'SIMPLE',
          result: 'APPROVED',
          against: ['diomande', 'zadi']
        },
        {
          title: 'Renouvellement du contrat de gardiennage',
          description:
            'Contrat Sécurité Plus Côte d’Ivoire du 01/01/2026 au 31/12/2026 : 4 agents, rondes de nuit, 12 000 000 FCFA TTC par an.',
          majority: 'SIMPLE',
          result: 'APPROVED'
        },
        {
          title: 'Élection du conseil syndical',
          description: 'Élection de Mme Esther Yao (présidente), M. Mamadou Soro et M. Karim Dosso pour un an.',
          majority: 'SIMPLE',
          result: 'APPROVED'
        }
      ],
      agendaExtra: [
        {
          title: 'Questions diverses',
          discussions: [
            "Le conseil syndical demande un diagnostic de l'ascenseur du bâtiment A (pannes à répétition en 2025) ; le syndic présentera un devis à la prochaine assemblée."
          ]
        }
      ],
      discussions: [
        ['Mme Yao ouvre la séance à 9 h 15 ; le quorum est atteint.'],
        [
          'Le syndic présente les comptes 2025 : charges maîtrisées, fonds de travaux alimenté. Le conseil syndical n’a pas de réserve.'
        ],
        ['Un copropriétaire s’oppose au quitus en raison des pannes de l’ascenseur.'],
        ['Le budget intègre +9 % sur le gardiennage (4e agent de nuit) ; deux copropriétaires votent contre.'],
        ['Trois sociétés consultées ; l’offre de Sécurité Plus est retenue.'],
        ['Trois candidatures, aucune opposition.']
      ]
    },
    {
      key: 'ago2027',
      type: 'ORDINARY',
      date: d(2027, 1, 15, 9),
      location: 'Salle polyvalente de la Résidence Les Palmiers, Cocody',
      status: 'PLANNED',
      absent: [],
      proxies: [
        ['lago', 'yao'],
        ['doumbia', 'yao'],
        ['ahoua', 'soro']
      ],
      resolutions: [
        {
          title: 'Approbation des comptes 2026',
          description: 'Approbation des comptes de l’exercice 2026 et du quitus au syndic (article 24).',
          majority: 'SIMPLE',
          result: null
        },
        {
          title: "Rénovation de l'ascenseur, 18 000 000 FCFA",
          description:
            'Remplacement de la machinerie et de la cabine de l’ascenseur du bâtiment A pour 18 000 000 FCFA, financé en partie par le fonds de travaux (article 25).',
          majority: 'ABSOLUE',
          result: null
        }
      ],
      agendaExtra: [
        { title: 'Présentation du budget prévisionnel 2027 — 48 000 000 FCFA', discussions: [] },
        { title: 'Questions diverses', discussions: [] }
      ],
      discussions: [[], []]
    }
  ];

  // ───────── contrats, équipements, incidents
  const contracts: ContractDef[] = [
    {
      key: 'c_gard',
      supplier: 'GARD',
      nature: 'Gardiennage 24h/24 — 4 agents et rondes de nuit',
      start: d(2026, 1, 1),
      end: d(2026, 12, 31),
      annual: 12000000,
      status: 'ACTIVE',
      alertDays: 60,
      lineCode: 'GARD'
    },
    {
      key: 'c_asc',
      supplier: 'ASC',
      nature: "Maintenance complète de l'ascenseur du bâtiment A",
      start: d(2024, 7, 1),
      end: d(2027, 6, 30),
      annual: 4800000,
      status: 'ACTIVE',
      alertDays: 90,
      lineCode: 'ASC'
    },
    {
      key: 'c_nett',
      supplier: 'NETT',
      nature: 'Nettoyage des parties communes, 6 jours sur 7',
      start: d(2025, 1, 1),
      end: d(2027, 12, 31),
      annual: 3600000,
      status: 'ACTIVE',
      alertDays: 45,
      lineCode: 'NETT'
    },
    {
      key: 'c_vert',
      supplier: 'VERT',
      nature: 'Entretien des espaces verts, 2 passages par semaine',
      start: d(2025, 4, 1),
      end: d(2027, 3, 31),
      annual: 1200000,
      status: 'ACTIVE',
      alertDays: 45,
      lineCode: 'VERT'
    }
  ];
  const assets = [
    {
      key: 'asc',
      name: 'Ascenseur 630 kg — bâtiment A (R+6)',
      category: 'Ascenseur',
      last: d(2026, 10, 14),
      next: d(2027, 1, 14),
      notes: 'Contrat de maintenance complète ; diagnostic de modernisation en cours (voir AG du 15/01/2027).'
    },
    {
      key: 'colonne',
      name: "Colonne montante d'eau froide — bâtiment B",
      category: 'Plomberie',
      last: d(2026, 11, 13),
      notes: 'Tronçon du 3e étage remplacé en novembre 2026.'
    },
    {
      key: 'portail',
      name: 'Portail automatique et interphone',
      category: 'Accès',
      last: d(2026, 8, 20),
      next: d(2027, 2, 20),
      notes: 'Moteur remplacé en 2023.'
    },
    {
      key: 'surpresseur',
      name: 'Surpresseur et bâche à eau',
      category: 'Eau',
      last: d(2026, 9, 5),
      next: d(2027, 3, 5),
      notes: 'Contrôle semestriel des pompes.'
    }
  ];
  const incidents: IncidentDef[] = [
    {
      type: 'LEAK',
      urgency: 'HIGH',
      status: 'RESOLVED',
      reportedAt: d(2026, 11, 9, 7, 40),
      resolvedAt: d(2026, 11, 13, 16),
      reporter: 'diallo',
      asset: 'colonne',
      provider: 'PLOMB',
      description:
        "Fuite colonne d'eau, bâtiment B : fuite sur la colonne montante d'eau froide (gaine palière du 3e étage), signalée par M. Diallo ; coupure d'eau partielle puis remplacement d'un tronçon de 6 mètres.",
      costs: [
        {
          type: 'SYNDICATE_BUDGET',
          amount: 350000,
          supplier: 'PLOMB',
          notes:
            'Remplacement du tronçon de colonne et remise en état de la gaine, imputé au poste « Entretien et petites réparations » du budget 2026.',
          payDate: d(2026, 11, 26, 10)
        }
      ],
      ticket: {
        title: "Fuite colonne d'eau, bâtiment B",
        category: 'PLUMBING',
        priority: 'URGENT',
        status: 'RESOLVED',
        location: 'Bâtiment B — gaine palière du 3e étage',
        resolution: 'Tronçon de colonne remplacé, pression rétablie le 13/11/2026.',
        imputation: 'SYNDICATE'
      }
    },
    {
      type: 'BREAKDOWN',
      urgency: 'MEDIUM',
      status: 'CLOSED',
      reportedAt: d(2026, 6, 12, 19, 10),
      resolvedAt: d(2026, 6, 14, 11),
      reporter: 'yao',
      provider: 'DIV',
      description: 'Éclairage du parking couvert en panne (disjoncteur et deux luminaires).',
      costs: [
        {
          type: 'SYNDICATE_BUDGET',
          amount: 85000,
          supplier: 'DIV',
          notes: 'Remplacement du disjoncteur et de deux luminaires LED.'
        }
      ]
    },
    {
      type: 'BREAKDOWN',
      urgency: 'MEDIUM',
      status: 'IN_PROGRESS',
      reportedAt: d(2026, 11, 25, 8, 20),
      reporter: 'soro',
      asset: 'portail',
      provider: 'DIV',
      description: 'Portail automatique qui se bloque à mi-course ; intervention de l’électricien programmée.'
    }
  ];

  // ───────── paiements : état au 01/12/2026
  const overrides: Record<string, OverridePayment[]> = {};
  const methodOf = (lot: string): Method => {
    const ownerKey = lot.startsWith('P')
      ? PARKING_OWNER[lot]
      : lot.startsWith('L')
        ? lot === 'L01'
          ? 'flamboyants'
          : 'palmiersante'
        : APARTMENT_OWNER[lot];
    return OWNER_SPECS.find(o => o.key === ownerKey)?.method ?? 'VIREMENT';
  };
  const allLots = lots.map(l => l.num);
  for (const lot of allLots) {
    const h = hash(`t4|${lot}`);
    const at = (dayFrom: number, span: number) => d(2026, 10, 3 + dayFrom + (h % span), 8 + (h % 9), (h >> 3) % 60);
    if (DEBIT_LOTS.includes(lot))
      overrides[`${lot}|2026-T4`] = [{ date: d(2026, 11, 16, 10), rest: true, method: 'PRELEVEMENT' }];
    else if (T4_UNPAID.includes(lot)) overrides[`${lot}|2026-T4`] = [];
    else if (T4_PARTIAL.includes(lot))
      overrides[`${lot}|2026-T4`] = [{ date: at(30, 20), frac: 0.5, method: methodOf(lot) }];
    else overrides[`${lot}|2026-T4`] = [{ date: at(0, 55), frac: 1, method: methodOf(lot) }];
  }
  // Retards des trimestres échus : les 8 appels en retard de l'écran de recouvrement.
  overrides['B09|2026-T2'] = [{ date: d(2026, 8, 20, 11), frac: 0.5 }];
  overrides['B09|2026-T3'] = [];
  overrides['L02|2026-T2'] = [];
  overrides['L02|2026-T3'] = [];
  overrides['A05|2026-T3'] = [];
  overrides['B13|2026-T3'] = [];
  overrides['A11|2026-T3'] = [{ date: d(2026, 10, 12, 9), frac: 0.4 }];
  // Paiement en ligne (A06, T2) et paiement mobile money déclaré puis validé (A08, T3).
  overrides['A06|2026-T2'] = [{ date: d(2026, 5, 6, 14, 10), frac: 1, method: 'ONLINE' }];
  overrides['A08|2026-T3'] = [{ date: d(2026, 8, 12, 10, 30), frac: 1, method: 'ORANGE' }];

  const documents: DocumentDef[] = [
    {
      title: 'Règlement de copropriété et état descriptif de division',
      type: 'REGULATION',
      date: d(2019, 5, 20),
      body: [
        'Règlement de copropriété établi le 20/05/2019 par Maître Kouamé N’Guessan, notaire à Abidjan.',
        'État descriptif de division : 40 lots (26 appartements dans les bâtiments A et B, 12 parkings, 2 locaux commerciaux), 10 000 tantièmes généraux.',
        'Pénalité de retard : 1,5 % par mois après mise en demeure restée sans effet.'
      ]
    },
    {
      title: 'Procès-verbal de l’assemblée générale ordinaire du 21/02/2026',
      type: 'GENERAL_MEETING_MINUTES',
      date: d(2026, 2, 28),
      body: [],
      meeting: 'ago2026'
    },
    { title: 'Budget prévisionnel 2026', type: 'BUDGET', date: d(2026, 2, 21), body: [] },
    {
      title: 'Police multirisque immeuble — NSIA Assurances',
      type: 'INSURANCE',
      date: d(2026, 1, 10),
      expiresAt: d(2026, 12, 31),
      body: [
        'Police multirisque immeuble : incendie, dégâts des eaux, responsabilité civile du syndicat.',
        'Prime annuelle 2026 : 2 800 000 F CFA ; franchise dégât des eaux : 150 000 F CFA.'
      ]
    },
    {
      title: 'Diagnostic de l’ascenseur du bâtiment A',
      type: 'DIAGNOSTIC',
      date: d(2026, 10, 14),
      body: [
        'Diagnostic réalisé par Ascenseurs Ivoire Service le 14/10/2026.',
        'Conclusion : machinerie en fin de vie, remplacement recommandé (devis de 18 000 000 F CFA).'
      ]
    }
  ];

  return {
    id: SYNDIC_PALMIERS_ID,
    code: 'palmiers',
    name: 'Résidence Les Palmiers',
    address: 'Rue des Palmiers, Cocody Riviera Palmeraie, Abidjan, Côte d’Ivoire',
    registrationNo: 'CO-ABJ-2019-0142',
    cadastral: 'Lot 142, îlot 12, Cocody Riviera Palmeraie',
    buildings: 2,
    manager: 'gestionnaire',
    managementStart: d(2025, 1, 1, 8),
    property: {
      id: PROPERTY_PALMIERS_ID,
      reference: 'IMM-PALMIERS',
      title: 'Résidence Les Palmiers',
      description:
        'Résidence de deux bâtiments (A et B), 26 appartements, 12 parkings couverts et 2 locaux commerciaux.',
      address: 'Rue des Palmiers, Cocody Riviera Palmeraie, Abidjan',
      zone: 'Cocody Riviera Palmeraie',
      commune: 'Cocody',
      surface: 4200,
      floors: 7,
      units: 40,
      parkings: 12,
      elevator: true,
      createdAt: d(2025, 1, 1, 8)
    },
    contacts,
    lots,
    totalShares: 10000,
    suppliers,
    lines,
    budgets,
    exceptional: [],
    years: [2026],
    opening: {
      date: d(2026, 1, 1, 8),
      label: 'Reprise des soldes au 01/01/2026 (clôture de l’exercice 2025)',
      bank: 15000000,
      roulement: 6000000,
      travaux: 9000000
    },
    meetings,
    contracts,
    assets,
    incidents,
    specialInvoices: [],
    fundTransfers: [
      {
        date: d(2026, 9, 18, 10),
        amount: 900000,
        label: "Étude de faisabilité de la rénovation de l'ascenseur (financée par le fonds de travaux)"
      }
    ],
    schedules: [
      {
        lot: 'B04',
        period: '2026-T3',
        agreedAt: d(2026, 8, 20, 10),
        status: 'ACTIVE',
        instalments: [
          { due: d(2026, 9, 20), paidAt: d(2026, 9, 19, 10) },
          { due: d(2026, 10, 20), paidAt: d(2026, 10, 21, 15) },
          { due: d(2026, 11, 20) }
        ]
      }
    ],
    overrides,
    waivers: {},
    waiveFirstPenalty: ['zadi'],
    documents,
    bank: { name: 'Société Générale Côte d’Ivoire — agence Cocody', iban: '' },
    mobileNumbers: { orange: '+225 07 00 00 00 90' },
    advances: [{ lot: 'B03', date: d(2026, 11, 19, 11), amount: 400000, method: 'VIREMENT' }],
    directDebit,
    lockBefore: d(2026, 4, 1, 0)
  };
}

// ═══════════════════════════════════════════════════════════════ éléments posés après le moteur

/** Clé de `TenantClient.details` : contacts CRM ouverts au portail copropriétaire (`lib/syndics/coowner-portal.ts`). */
const COOWNER_CONTACT_IDS_KEY = 'syndicCoOwnerContactIds';

/** Image du SMS Orange Money de M. Diallo, générée une fois pour toutes (voir `fichiers/syndic/`). */
const DIALLO_SMS_FILE = path.resolve(__dirname, 'fichiers', 'syndic', 'sms-orange-money-diallo.png');

interface ExtrasInput {
  def: CoproDef;
  extra: EngineExtras;
  contactIds: Map<string, string>;
  managerUserId: string;
}

async function portalAccounts(input: ExtrasInput): Promise<Map<string, string>> {
  const passwordHash = await bcrypt.hash(PORTAL_PASSWORD, 10);
  const clientIds = new Map<string, string>();
  for (const spec of OWNER_SPECS.filter(o => o.portal)) {
    const contactId = input.contactIds.get(spec.key);
    assert(contactId, `contact ${spec.key}`);
    const email = `${slug(spec.first)}.${slug(spec.last)}@example.ci`;
    const user = await prisma.user.upsert({
      where: { email },
      create: {
        email,
        passwordHash,
        fullName: `${spec.first} ${spec.last}`,
        globalRole: 'USER',
        emailVerified: true,
        isActive: true,
        preferredLanguage: 'fr'
      },
      update: { passwordHash, fullName: `${spec.first} ${spec.last}`, emailVerified: true, isActive: true },
      select: { id: true }
    });
    const details = {
      crmContactId: contactId,
      [COOWNER_CONTACT_IDS_KEY]: [contactId],
      source: 'syndic_coowner_portal_invite'
    };
    const existing = await prisma.tenantClient.findFirst({
      where: { userId: user.id, tenantId: TENANT_ID },
      select: { id: true }
    });
    const client = existing
      ? await prisma.tenantClient.update({ where: { id: existing.id }, data: { details }, select: { id: true } })
      : await prisma.tenantClient.create({
          data: { userId: user.id, tenantId: TENANT_ID, clientType: 'CO_OWNER', details },
          select: { id: true }
        });
    clientIds.set(spec.key, client.id);
  }
  return clientIds;
}

/** Paiement en ligne passé : compte marchand (simulateur) et tentative aboutie de Mme Ouattara (lot A06, T2). */
async function onlinePayment(input: ExtrasInput, clientIds: Map<string, string>): Promise<void> {
  const { def, extra } = input;
  const config = await prisma.syndicPaymentGatewayConfig.create({
    data: {
      tenantId: TENANT_ID,
      syndicateId: def.id,
      provider: 'PAYSECUREHUB',
      mode: 'SIMULATOR',
      isActive: true,
      merchantId: 'PALMIERS-DEMO',
      lastTestAt: d(2026, 3, 2, 10),
      lastTestOk: true,
      lastTestMessage: 'Connexion au simulateur réussie.'
    },
    select: { id: true }
  });
  for (const p of extra.paymentMeta.filter(x => x.method === 'ONLINE')) {
    await prisma.syndicOnlineCheckout.create({
      data: {
        tenantId: TENANT_ID,
        syndicateId: def.id,
        lotId: p.lotId,
        configId: config.id,
        origin: 'PORTAL',
        tenantClientId: clientIds.get(p.ownerKey) ?? null,
        contactId: input.contactIds.get(p.ownerKey) ?? null,
        codePaiement: `PAL-${p.reference}`,
        amount: p.amount,
        currency: 'FCFA',
        chargeCallIds: [p.callId],
        checkoutUrl: null,
        providerToken: `sim-${p.reference}`,
        providerTransactionId: `SIM-${p.reference}`,
        providerServiceName: 'Orange Money',
        providerFees: 0,
        receivedAmount: p.amount,
        mmOperator: 'ORANGE',
        status: 'SUCCESS',
        lastProviderState: 'SUCCESS',
        lastCheckedAt: p.paidAt,
        checkAttempts: 1,
        simulatedOutcome: 'SUCCESS',
        chargePaymentId: p.paymentId,
        completedAt: p.paidAt,
        createdAt: new Date(p.paidAt.getTime() - 4 * 60000)
      }
    });
  }
}

/** Paiement déclaré : réglages activés, numéro Orange Money, déclarations validée, rejetée et en attente (Diallo). */
async function declaredPayments(input: ExtrasInput): Promise<{ pendingId: string }> {
  const { def, extra, managerUserId } = input;
  await prisma.syndicDeclaredPaymentSettings.create({
    data: {
      tenantId: TENANT_ID,
      syndicateId: def.id,
      enabled: true,
      reviewAlertBusinessDays: 3,
      proofRequired: false,
      payerInstructions:
        'Envoyez le montant sur le numéro Orange Money du syndicat, puis déclarez le paiement avec la référence reçue par SMS.',
      aiPrefillEnabled: false,
      updatedById: managerUserId
    }
  });
  const receiving = await prisma.syndicReceivingNumber.create({
    data: {
      tenantId: TENANT_ID,
      syndicateId: def.id,
      operator: 'ORANGE',
      phoneNumber: '+2250700000090',
      holderName: 'SYNDICAT RESIDENCE LES PALMIERS',
      label: 'Orange Money — compte du syndicat',
      treasuryAccountNumber: ORANGE_ACCOUNT,
      isActive: true,
      sortOrder: 1
    },
    select: { id: true }
  });
  const snapshot = {
    receivingNumberId: receiving.id,
    receivingOperator: 'ORANGE' as const,
    receivingPhone: '+2250700000090',
    receivingHolderName: 'SYNDICAT RESIDENCE LES PALMIERS'
  };
  const contact = (key: string) => {
    const id = input.contactIds.get(key);
    assert(id, `contact ${key}`);
    return id;
  };
  const phoneOf = (key: string) => phoneNumber(OWNER_SPECS.findIndex(o => o.key === key));
  // Le SMS joint à la déclaration de M. Diallo affiche ce numéro : ne pas réordonner OWNER_SPECS sans refaire l'image.
  assert(phoneOf('diallo') === '+2250700000033', 'numéro de M. Diallo modifié : régénérer sms-orange-money-diallo.png');
  const normalizeRef = (ref: string) => ref.trim().replace(/\s+/g, '').toUpperCase();

  // 1. Validée : M. Soro (A08, T3), paiement Orange Money déjà encaissé.
  const soro = extra.paymentMeta.find(p => p.method === 'ORANGE');
  assert(soro, 'paiement Orange Money déclaré introuvable');
  const approved = await prisma.syndicPaymentDeclaration.create({
    data: {
      tenantId: TENANT_ID,
      syndicateId: def.id,
      ...snapshot,
      declaredByContactId: contact(soro.ownerKey),
      payerPhone: phoneOf(soro.ownerKey),
      amount: soro.amount,
      paidAt: soro.paidAt,
      transactionReference: normalizeRef(soro.reference),
      comment: 'Charges du 3e trimestre 2026, lot A08.',
      status: 'APPROVED',
      acceptedAmount: soro.amount,
      acceptedPaidAt: soro.paidAt,
      reviewNote: 'Transaction retrouvée sur le compte Orange Money du syndicat.',
      reviewedByUserId: managerUserId,
      reviewedAt: addDays(soro.paidAt, 1),
      createdAt: new Date(soro.paidAt.getTime() + 12 * 60000)
    },
    select: { id: true }
  });
  await prisma.syndicPaymentDeclarationLine.create({
    data: {
      tenantId: TENANT_ID,
      declarationId: approved.id,
      lotId: soro.lotId,
      amount: soro.amount,
      acceptedAmount: soro.amount,
      chargeCallIds: [soro.callId],
      chargePaymentId: soro.paymentId
    }
  });

  // 2. Rejetée : Mme Bakayoko (B13), référence introuvable sur le compte.
  const b13Call = extra.callByKey.get('B13|2026-T3');
  const b13Lot = extra.lotIdByNum.get('B13');
  assert(b13Call && b13Lot, 'appel B13 T3 introuvable');
  const rejected = await prisma.syndicPaymentDeclaration.create({
    data: {
      tenantId: TENANT_ID,
      syndicateId: def.id,
      ...snapshot,
      declaredByContactId: contact('bakayoko'),
      payerPhone: phoneOf('bakayoko'),
      amount: 80000,
      paidAt: d(2026, 10, 26, 9, 11),
      transactionReference: 'CI261026.0911.A77310',
      comment: 'Acompte sur le 3e trimestre.',
      status: 'REJECTED',
      rejectReason: 'NOT_FOUND',
      reviewNote: 'Aucune transaction avec cette référence sur le compte du syndicat.',
      reviewedByUserId: managerUserId,
      reviewedAt: d(2026, 10, 29, 10),
      createdAt: d(2026, 10, 26, 9, 30)
    },
    select: { id: true }
  });
  await prisma.syndicPaymentDeclarationLine.create({
    data: {
      tenantId: TENANT_ID,
      declarationId: rejected.id,
      lotId: b13Lot,
      amount: 80000,
      chargeCallIds: [b13Call.id]
    }
  });

  // 3. En attente : M. Diallo (B12), 150 000 FCFA, capture du SMS Orange Money jointe.
  const b12Call = extra.callByKey.get('B12|2026-T4');
  const b12Lot = extra.lotIdByNum.get('B12');
  assert(b12Call && b12Lot, 'appel B12 T4 introuvable');
  const pendingId = randomUUID();
  const proofDir = path.join(uploadsRoot(), 'syndics', 'payment-proofs', TENANT_ID, def.id);
  fs.rmSync(proofDir, { recursive: true, force: true });
  fs.mkdirSync(proofDir, { recursive: true });
  const proofSource = fs.readFileSync(DIALLO_SMS_FILE);
  fs.writeFileSync(path.join(proofDir, `${pendingId}.png`), proofSource);
  const { createHash } = await import('crypto');
  await prisma.syndicPaymentDeclaration.create({
    data: {
      id: pendingId,
      tenantId: TENANT_ID,
      syndicateId: def.id,
      ...snapshot,
      declaredByContactId: contact('diallo'),
      payerPhone: phoneOf('diallo'),
      amount: 150000,
      paidAt: d(2026, 11, 27, 16, 42),
      transactionReference: 'CI261127.1642.A48213',
      comment: 'Acompte sur le 4e trimestre, le solde suivra avant le 15 décembre.',
      proofFileUrl: `/uploads/syndics/payment-proofs/${TENANT_ID}/${def.id}/${pendingId}.png`,
      proofSha256: createHash('sha256').update(proofSource).digest('hex'),
      status: 'PENDING',
      createdAt: d(2026, 11, 27, 16, 55)
    }
  });
  await prisma.syndicPaymentDeclarationLine.create({
    data: {
      tenantId: TENANT_ID,
      declarationId: pendingId,
      lotId: b12Lot,
      amount: 150000,
      chargeCallIds: [b12Call.id]
    }
  });
  return { pendingId };
}

/** Compte de prélèvement du syndicat, mandats de lots et remise du T4 réglée (fin de la vidéo 6). */
async function directDebit(input: ExtrasInput): Promise<{ mandates: number; lines: number; total: number }> {
  const { def, extra, managerUserId } = input;
  const cryptoMod = await import('../../../src/lib/direct-debit/iban-crypto');
  if (!cryptoMod.isIbanEncryptionAvailable()) {
    throw new Error(
      "DIRECT_DEBIT_IBAN_KEY absente ou invalide : les IBAN des mandats ne peuvent pas être chiffrés (voir env.example). Le seed s'arrête avant d'écrire des mandats sans IBAN lisible."
    );
  }
  const creditor = await prisma.directDebitCreditor.create({
    data: {
      tenantId: TENANT_ID,
      scope: 'SYNDIC_LOT',
      syndicateId: def.id,
      bankName: 'Société Générale Côte d’Ivoire',
      bankAccountRef: 'Compte syndicat — agence Cocody',
      label: 'Prélèvement des charges — Résidence Les Palmiers',
      creditorIdentifier: 'CI-SD-024517',
      fileFormat: 'GENERIC_CSV',
      collectionDay: 16,
      prenotificationBusinessDays: 5,
      rejectFeeAmount: 5000,
      maxConsecutiveRejects: 2,
      isActive: true,
      createdByUserId: managerUserId,
      createdAt: d(2026, 9, 14, 9)
    },
    select: { id: true }
  });

  const banks = [
    ['CI008', '01112'],
    ['CI059', '01001'],
    ['CI041', '00205'],
    ['CI010', '01303'],
    ['CI008', '01112'],
    ['CI093', '00104'],
    ['CI059', '01001'],
    ['CI000', '00502'],
    ['CI041', '00205'],
    ['CI010', '01303'],
    ['CI008', '01112']
  ];
  const mandateLots = [...DEBIT_LOTS, DRAFT_MANDATE_LOT];
  const mandateIds = new Map<string, string>();
  const existing = await prisma.directDebitMandate.aggregate({
    // Tous les mandats de l'agence (location comprise : syndicateId NULL) partagent la numérotation.
    where: { tenantId: TENANT_ID, year: def.directDebit.year },
    _max: { sequence: true }
  });
  let mandateSeq = (existing._max.sequence ?? 0) + 1;
  for (const [i, lotNum] of mandateLots.entries()) {
    const lotId = extra.lotIdByNum.get(lotNum);
    assert(lotId, `lot ${lotNum}`);
    const lotDef = def.lots.find(l => l.num === lotNum);
    assert(lotDef, `lot ${lotNum}`);
    const ownerKey = lotDef.owners[0].key;
    const owner = def.contacts.find(c => c.key === ownerKey);
    assert(owner, `propriétaire ${ownerKey}`);
    const contactId = input.contactIds.get(ownerKey);
    assert(contactId, `contact ${ownerKey}`);
    const [bankCode, branch] = banks[i];
    const iban = await buildIban(
      bankCode,
      branch,
      String(412000000000 + (hash(lotNum) % 99999999))
        .padStart(12, '0')
        .slice(0, 12)
    );
    const active = lotNum !== DRAFT_MANDATE_LOT;
    const signedAt = d(2026, 9, 18 + (i % 6), 10);
    const row = await prisma.directDebitMandate.create({
      data: {
        tenantId: TENANT_ID,
        year: def.directDebit.year,
        sequence: mandateSeq++,
        scope: 'SYNDIC_LOT',
        creditorId: creditor.id,
        syndicateId: def.id,
        lotId,
        debtorContactId: contactId,
        status: active ? 'ACTIVE' : 'DRAFT',
        ibanEncrypted: cryptoMod.encryptIban(iban),
        ibanBankCode: iban.slice(4, 9),
        ibanLast4: iban.slice(-4),
        holderName: owner.company ? owner.company.legalName : `${owner.firstName} ${owner.lastName}`.toUpperCase(),
        maxAmount: 3000000,
        signedAt: active ? signedAt : null,
        activatedAt: active ? addDays(signedAt, 2) : null,
        openSlotKey: `lot:${lotId}:${creditor.id}`,
        notes: active ? null : 'Mandat saisi au bureau du syndic, en attente de la signature du copropriétaire.',
        createdByUserId: managerUserId,
        createdAt: d(2026, 9, 15 + (i % 3), 11)
      },
      select: { id: true }
    });
    mandateIds.set(lotNum, row.id);
  }

  // Remise T4 : prélèvement du 16/11/2026, 10 lignes réglées (paiements d'origine DIRECT_DEBIT).
  const remitted = await prisma.directDebitRemittance.aggregate({
    // Tous les mandats de l'agence (location comprise : syndicateId NULL) partagent la numérotation.
    where: { tenantId: TENANT_ID, year: def.directDebit.year },
    _max: { sequence: true }
  });
  assert(
    def.directDebit.sequence > (remitted._max.sequence ?? 0),
    `séquence de remise ${def.directDebit.sequence} déjà prise`
  );
  const debitPayments = new Map(
    extra.paymentMeta.filter(p => p.method === 'PRELEVEMENT').map(p => [p.lotNum, p] as const)
  );
  const total = DEBIT_LOTS.reduce((acc, lot) => acc + (debitPayments.get(lot)?.amount ?? 0), 0);
  const remittance = await prisma.directDebitRemittance.create({
    data: {
      tenantId: TENANT_ID,
      year: def.directDebit.year,
      sequence: def.directDebit.sequence,
      scope: 'SYNDIC_LOT',
      creditorId: creditor.id,
      syndicateId: def.id,
      status: 'SUBMITTED',
      collectionDate: new Date('2026-11-16T00:00:00Z'),
      prenotificationDeadline: new Date('2026-11-09T00:00:00Z'),
      periodYear: 2026,
      periodMonth: 11,
      lineCount: DEBIT_LOTS.length,
      totalAmount: total,
      fileFormat: 'GENERIC_CSV',
      creditorLabelSnapshot: 'Prélèvement des charges — Résidence Les Palmiers',
      creditorIdentifierSnapshot: 'CI-SD-024517',
      validatedAt: d(2026, 11, 3, 9),
      validatedByUserId: managerUserId,
      firstExportedAt: d(2026, 11, 12, 9),
      lastExportedAt: d(2026, 11, 12, 9),
      exportCount: 1,
      submittedAt: d(2026, 11, 12, 11),
      submittedByUserId: managerUserId,
      notes: 'Remise des charges du 4e trimestre 2026.',
      createdByUserId: managerUserId,
      createdAt: d(2026, 11, 2, 15)
    },
    select: { id: true }
  });
  for (const [i, lotNum] of DEBIT_LOTS.entries()) {
    const payment = debitPayments.get(lotNum);
    assert(payment, `paiement par prélèvement du lot ${lotNum}`);
    const mandateId = mandateIds.get(lotNum);
    assert(mandateId, `mandat du lot ${lotNum}`);
    const ownerKey = def.lots.find(l => l.num === lotNum)?.owners[0].key ?? '';
    await prisma.directDebitRemittanceLine.create({
      data: {
        tenantId: TENANT_ID,
        remittanceId: remittance.id,
        lineNumber: i + 1,
        mandateId,
        lotId: payment.lotId,
        debtorContactId: input.contactIds.get(ownerKey) ?? null,
        chargeCallIds: [payment.callId],
        status: 'SETTLED',
        amount: payment.amount,
        remainingDueAtSelection: payment.amount,
        capped: false,
        prenotificationStatus: 'SENT',
        prenotifiedAt: d(2026, 11, 3, 9, 30),
        prenotificationRecipientMasked: `${slug(ownerKey).slice(0, 1)}***@example.ci`,
        prenotificationRecipientSource: 'CONTACT',
        settledAt: new Date('2026-11-16T00:00:00Z'),
        returnSource: 'MANUAL',
        returnRecordedAt: d(2026, 11, 17, 10),
        returnRecordedByUserId: managerUserId,
        chargePaymentId: payment.paymentId
      }
    });
  }
  return { mandates: mandateLots.length, lines: DEBIT_LOTS.length, total };
}

/** Programmation trimestrielle 2026 et journal de ses quatre exécutions (écran « Programmation »). */
async function chargeSchedule(input: ExtrasInput): Promise<void> {
  const { def, extra } = input;
  const budgetId = extra.budgetIdByYear.get(2026);
  assert(budgetId, 'budget 2026');
  const schedule = await prisma.syndicChargeSchedule.create({
    data: {
      tenantId: TENANT_ID,
      syndicateId: def.id,
      label: 'Appels de charges trimestriels 2026',
      frequency: 'QUARTERLY',
      issueDay: 2,
      dueOffsetDays: 13,
      amountSource: 'BUDGET',
      budgetId,
      allocationMethod: 'SHARES',
      includeAnnexLots: true,
      currency: 'XOF',
      startDate: new Date('2026-01-01T00:00:00Z'),
      endDate: new Date('2026-12-31T00:00:00Z'),
      active: true,
      nextRunAt: null,
      lastRunAt: d(2026, 10, 2, 3),
      createdById: input.managerUserId,
      createdAt: d(2025, 12, 20, 10)
    },
    select: { id: true }
  });
  const batches = await prisma.chargeCallBatch.findMany({
    where: { syndicateId: def.id },
    select: { id: true, period: true }
  });
  for (let q = 1; q <= 4; q++) {
    const month = (q - 1) * 3;
    const period = `2026-T${q}`;
    const issue = d(2026, month + 1, 2, 3);
    await prisma.syndicChargeScheduleRun.create({
      data: {
        tenantId: TENANT_ID,
        scheduleId: schedule.id,
        periodStart: new Date(Date.UTC(2026, month, 1)),
        periodEnd: new Date(Date.UTC(2026, month + 3, 0)),
        periodLabel: period,
        status: 'SUCCESS',
        trigger: 'CRON',
        batchId: batches.find(b => b.period === period)?.id ?? null,
        callsCreated: def.lots.length,
        callsCovered: 0,
        notificationsSent: def.lots.length,
        notificationsSkipped: 0,
        notes: q === 4 ? 'Échéance repoussée au 15/12/2026 sur décision du conseil syndical.' : null,
        createdAt: issue,
        finishedAt: new Date(issue.getTime() + 40000)
      }
    });
  }
}

/** Factures et paiements des prestataires liés aux incidents (la comptabilité est déjà posée par le moteur). */
async function providerInvoices(input: ExtrasInput): Promise<void> {
  const { def, extra } = input;
  const lineId = extra.budgetLineIds.get('2026:TRAV') ?? null;
  const accountId = extra.accountIdByNumber.get('624') ?? null;
  let n = 417;
  for (const [index, inv] of [...extra.incidentInvoices.entries()].sort(
    (a, b) => a[1].date.getTime() - b[1].date.getTime()
  )) {
    const providerId = extra.providerIds.get(inv.supplier);
    const incidentId = extra.incidentIdByIndex.get(index);
    if (!providerId || !incidentId) continue;
    const paid = inv.payDate !== null;
    const invoice = await prisma.syndicProviderInvoice.create({
      data: {
        tenantId: TENANT_ID,
        syndicateId: def.id,
        providerId,
        incidentId,
        budgetLineItemId: lineId,
        number: `FAC-${inv.supplier}-2026-${String(n++).padStart(4, '0')}`,
        label: inv.label.slice(0, 240),
        invoiceDate: inv.date,
        dueDate: addDays(inv.date, 30),
        amountHT: inv.amount,
        vatAmount: 0,
        amountTTC: inv.amount,
        amountPaid: paid ? inv.amount : 0,
        expenseAccountId: accountId,
        status: paid ? 'PAID' : 'RECORDED',
        journalEntryId: inv.entryId,
        createdAt: inv.date
      },
      select: { id: true }
    });
    if (paid && inv.payDate) {
      await prisma.syndicProviderPayment.create({
        data: {
          tenantId: TENANT_ID,
          invoiceId: invoice.id,
          amount: inv.amount,
          paidAt: inv.payDate,
          method: 'BANK_TRANSFER',
          reference: `VIR ${inv.payDate.toISOString().slice(2, 10).replace(/-/g, '')} ${hash(inv.label) % 1000000}`,
          journalEntryId: inv.payEntryId,
          createdAt: inv.payDate
        }
      });
    }
  }
}

/**
 * Quittances de tous les appels soldés, sauf `NO_QUITTANCE_T4` : elles sont émises par l'application
 * (`issueQuittancesForSettledCallsTx`), dans l'ordre chronologique des règlements. Les appels laissés sans
 * quittance sont ceux que « Générer les quittances manquantes » rattrape pendant la vidéo 8.
 */
async function quittances(input: ExtrasInput): Promise<{ issued: number; missing: number }> {
  const { def, extra } = input;
  const receipts = await import('../../../src/lib/syndics/charge-receipts');
  // Numérotation repartant de 1 à chaque passage, sauf si l'agence porte des quittances d'une autre copropriété.
  const others = await prisma.syndicChargeReceipt.count({
    where: { tenantId: TENANT_ID, NOT: { syndicateId: def.id } }
  });
  if (others === 0) await prisma.syndicReceiptSequence.deleteMany({ where: { tenantId: TENANT_ID } });

  const missing = new Set(NO_QUITTANCE_T4.map(lot => `${lot}|2026-T4`));
  const todo = extra.settledCalls
    .filter(c => !missing.has(`${c.lotNum}|${c.period}`))
    .sort((a, b) => a.settledAt.getTime() - b.settledAt.getTime() || a.lotNum.localeCompare(b.lotNum));
  let issued = 0;
  for (const call of todo) {
    const docs = await prisma.$transaction(tx =>
      receipts.issueQuittancesForSettledCallsTx(
        tx as unknown as Parameters<typeof receipts.issueQuittancesForSettledCallsTx>[0],
        {
          tenantId: TENANT_ID,
          syndicateId: def.id,
          lotId: call.lotId,
          chargeCallIds: [call.callId],
          actorUserId: input.managerUserId,
          issuedAt: new Date(call.settledAt.getTime() + 3600000)
        }
      )
    );
    issued += docs.length;
  }
  return { issued, missing: missing.size };
}

// ═══════════════════════════════════════════════════════════════ point d'entrée

export async function seedTournageSyndic(
  client: PrismaClient,
  ctx: { tenantId: string; managerUserId: string }
): Promise<void> {
  assertNotProduction('tournage/syndic.ts');
  // Aucun envoi sortant : neutralisé avant tout import dynamique d'un module de l'application.
  process.env.EMAIL_SMTP_HOST = '127.0.0.1';
  process.env.EMAIL_SMTP_PORT = '1';
  process.env.EMAIL_SMTP_USER = '';
  process.env.EMAIL_SMTP_PASS = '';
  delete process.env.SENDGRID_API_KEY;
  delete process.env.TWILIO_ACCOUNT_SID;
  delete process.env.TWILIO_AUTH_TOKEN;

  prisma = client;
  TENANT_ID = ctx.tenantId;
  const tenant = await prisma.tenant.findUnique({ where: { id: TENANT_ID }, select: { name: true } });
  if (!tenant) throw new Error(`Agence ${TENANT_ID} introuvable : lancer d'abord seedTournageCommon.`);
  console.log(`\n── Syndic : ${tenant.name} — Résidence Les Palmiers (date de référence ${fmtDate(TODAY)})`);

  // Une autre copropriété du même nom (hors celle du seed) fausserait les écrans : on s'arrête plutôt que de la toucher.
  const homonyme = await prisma.syndicate.findFirst({
    where: { tenantId: TENANT_ID, name: 'Résidence Les Palmiers', NOT: { id: SYNDIC_PALMIERS_ID } },
    select: { id: true }
  });
  if (homonyme) throw new Error(`Une autre copropriété « Résidence Les Palmiers » existe déjà (${homonyme.id}).`);

  const chart = await import('../../../src/lib/syndics/syndic-chart-template');
  CHART_TEMPLATE = chart.SYNDIC_CHART_TEMPLATE as ChartTemplateAccount[];

  // Numéro de la remise de prélèvement : celui qui suit les remises d'autres copropriétés / de la gestion locative.
  const lastRemittance = await prisma.directDebitRemittance.aggregate({
    // syndicateId NULL (gestion locative) : un NOT seul l'exclurait (sémantique SQL de NULL).
    where: {
      tenantId: TENANT_ID,
      year: 2026,
      OR: [{ syndicateId: null }, { NOT: { syndicateId: SYNDIC_PALMIERS_ID } }]
    },
    _max: { sequence: true }
  });
  const def = defPalmiers({ year: 2026, sequence: (lastRemittance._max.sequence ?? 0) + 1, lots: DEBIT_LOTS });
  def.bank.iban = formatIban(await buildIban('CI008', '01112', '012457896300'));

  const contactIds = await upsertContacts(def.contacts);
  const providerIds = await upsertProviders(def.suppliers);
  await upsertProperty(def, null);
  const { summary, extra } = await seedCopro(def, contactIds, providerIds);

  const input: ExtrasInput = { def, extra, contactIds, managerUserId: ctx.managerUserId };
  const clientIds = await portalAccounts(input);
  await onlinePayment(input, clientIds);
  const declared = await declaredPayments(input);
  const debit = await directDebit(input);
  await chargeSchedule(input);
  await providerInvoices(input);
  const receipts = await quittances(input);

  // ───────── résumé
  const y = summary.years[0];
  const t4 = [...extra.callByKey.entries()].filter(([k]) => k.endsWith('|2026-T4'));
  const t4Paid = t4.filter(
    ([k]) => !T4_UNPAID.includes(k.split('|')[0]) && !T4_PARTIAL.includes(k.split('|')[0])
  ).length;
  const overdue = [...extra.callByKey.entries()].filter(([k, c]) => !k.endsWith('|2026-T4') && c.dueDate < TODAY);
  const overdueUnpaid = overdue.filter(([, c]) => {
    const paid = extra.paymentMeta.filter(p => p.callId === c.id).reduce((a, p) => a + p.amount, 0);
    return paid < c.amount;
  });
  console.log(`   ${summary.name} — ${summary.lots} lots, ${def.totalShares} tantièmes`);
  console.log(
    `   2026 : budget ${fcfa(y.budget)} | appelé ${fcfa(y.called)} | encaissé ${fcfa(y.collected)} (${Math.round((y.collected / y.called) * 100)} %) | reste dû ${fcfa(y.outstanding)}`
  );
  console.log(
    `   T4 : ${t4Paid}/${t4.length} appels soldés (${Math.round((t4Paid / t4.length) * 100)} %) — appels échus en retard : ${overdueUnpaid.length}`
  );
  console.log(
    `   Fonds de roulement ${fcfa(summary.funds.roulement)} — fonds de travaux ${fcfa(summary.funds.travaux)} — banque ${fcfa(summary.bank)}`
  );
  console.log(
    `   Quittances émises : ${receipts.issued} — appels soldés sans quittance : ${receipts.missing} — déclaration en attente ${declared.pendingId.slice(0, 8)}…`
  );
  console.log(
    `   Prélèvement : ${debit.mandates} mandats, remise T4 ${fcfa(debit.total)} sur ${debit.lines} lignes réglées — reversements mobile money : ${extra.payouts.length}`
  );
  console.log(
    `   Comptes portail copropriétaire : ${clientIds.size} (mot de passe commun : voir l'en-tête de syndic.ts)`
  );
}

function formatIban(iban: string): string {
  return iban.replace(/(.{4})/g, '$1 ').trim();
}
