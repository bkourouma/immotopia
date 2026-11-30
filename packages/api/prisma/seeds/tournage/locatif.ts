/**
 * Jeu de données du tournage — partie A : gestion locative (vidéos 2 à 6).
 *
 * Tout ce qui a un service dans l'application passe par ce service (baux,
 * échéances, paiements, dépôts, états des lieux et leurs photos, mandats de
 * gestion, honoraires, relevés et reversements, accès partagés, signatures,
 * liens de paiement, créancier / mandats / remises de prélèvement et retour
 * banque). Le Prisma direct est limité aux contacts, aux biens, aux comptes de
 * connexion, à la règle de pénalité, au réglage du paiement en ligne et à
 * l'antidatage des conditions d'honoraires.
 *
 * Dates relatives à `TODAY` (2026-12-01). Aucun envoi sortant : les variables
 * d'environnement sont neutralisées en tête de `seed-demo-tournage.ts`.
 */

import { promises as fs } from 'fs';
import * as path from 'path';
import { deflateSync } from 'zlib';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { Prisma, PrismaClient, PropertyType } from '@prisma/client';

import { TODAY, TOURNAGE_PASSWORD, type TournageContext } from './common';
import { env } from '../../../src/config/env';
import { prisma as appPrisma } from '../../../src/utils/database';
import { getUploadsRoot } from '../../../src/utils/project-root';
import { hashPassword } from '../../../src/utils/password-utils';
import { runWithTenantContext } from '../../../src/utils/tenant-context';
import { getOrCreateTenantClientFromContact } from '../../../src/services/tenant-service';
import { createLease } from '../../../src/services/rental-lease-service';
import { generateInstallments, recalculateInstallmentStatuses } from '../../../src/services/rental-installment-service';
import { allocatePayment, createPayment } from '../../../src/services/rental-payment-service';
import { createDeposit, createDepositMovement } from '../../../src/services/rental-deposit-service';
import { calculatePenalty } from '../../../src/services/rental-penalty-service';
import { createMandate as createPropertyMandate } from '../../../src/services/property-mandate-service';
import { generateDocument, resolveLeaseDocumentType } from '../../../src/services/document-generation-service';
import {
  addInspectionPhoto,
  createInspection,
  finalizeInspection,
  updateInspection,
  type InspectionRoom,
  type LeaseInspectionDto
} from '../../../src/lib/lease-inspections/service';
import { setOwnerFeeTerms } from '../../../src/lib/rental-fees/terms-service';
import { updateOwnerPortalSettings } from '../../../src/lib/settings/owner-portal-settings';
import { syncOwnerAccount } from '../../../src/lib/owner-account/sync';
import { createOwnerPayout } from '../../../src/lib/owner-account/service';
import { generateOwnerStatement, updateOwnerStatement } from '../../../src/lib/patrimoine/queries';
import {
  createExternalAccessGrant,
  createGrantSchema,
  getExternalAccessViewByToken
} from '../../../src/lib/external-access';
import { createInstallmentPaymentLink } from '../../../src/lib/payment-gateway/installment-payment-link';
import { ensureCollectionAccountTx } from '../../../src/lib/payment-gateway/config';
import { ensureDefaultTreasuryAccountTx } from '../../../src/lib/treasury/accounts';
import { createCreditor } from '../../../src/lib/direct-debit/creditors';
import {
  activateMandate,
  createMandate as createDebitMandate,
  uploadSignedScan
} from '../../../src/lib/direct-debit/mandates';
import { isIbanEncryptionAvailable } from '../../../src/lib/direct-debit/iban-crypto';
import { expectedRibKey } from '../../../src/lib/direct-debit/iban';
import {
  createRemittance,
  exportRemittance,
  submitRemittance,
  validateRemittance
} from '../../../src/lib/direct-debit/remittances';
import { settleAllLines } from '../../../src/lib/direct-debit/returns/batch';
import {
  cancelSignatureRequest as _unused,
  createSignatureRequest,
  getSignatureTargetContext
} from '../../../src/services/signature-service';
import {
  declinePublic as _unusedDecline,
  sendPublicOtp,
  signPublic
} from '../../../src/services/signature-public-service';
import { resolveSignatureQuotaPolicy } from '../../../src/lib/signature/quota';
import { countSignaturesThisMonth } from '../../../src/services/subscription-v2-service';
import { takeLoggedSignatureMessages } from '../../../src/lib/signature/provider/log';
import { isDocxPdfConversionAvailable } from '../../../src/lib/pdf-convert';

void _unused;
void _unusedDecline;

// ---------------------------------------------------------------------------
// Constantes et utilitaires
// ---------------------------------------------------------------------------

const MARQUEUR = '[seed:tournage]';
const OPERATEURS = ['ORANGE', 'MTN', 'WAVE', 'MOOV'] as const;
const DERNIER_JOUR_ENCAISSE = '2026-11-30';

let TENANT = '';
let ACTEUR = '';
let prisma: PrismaClient;

const say = (m: string) => console.log(m);
const msg = (e: unknown) => (e instanceof Error ? e.message.split('\n').filter(Boolean).slice(-1)[0] : String(e));
const fcfa = (n: number) =>
  `${Math.round(n)
    .toLocaleString('fr-FR')
    .replace(/[\u00a0\u202f]/g, ' ')} F`;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const jour = (a: number, m: number, j: number) => new Date(a, m - 1, j);
const pad = (n: number) => String(n).padStart(2, '0');

/** Date de règlement : jamais dans le futur du serveur, jamais après le 30/11/2026. */
function dateReglement(due: Date, decalage: number): string {
  const d = new Date(due);
  d.setUTCDate(d.getUTCDate() + decalage);
  const plafond = iso(new Date(Math.min(Date.now(), Date.parse(`${DERNIER_JOUR_ENCAISSE}T12:00:00Z`))));
  const s = iso(d);
  return s > plafond ? plafond : s;
}

const echecs: string[] = [];
async function etape(nom: string, fn: () => Promise<void>, critique = false): Promise<void> {
  say(`\n── ${nom}`);
  try {
    await fn();
  } catch (e) {
    if (critique) throw e;
    say(`  ⨯ étape interrompue : ${msg(e)}`);
    echecs.push(`${nom} : ${msg(e)}`);
  }
}
async function essaie<T>(libelle: string, fn: () => Promise<T>): Promise<T | null> {
  try {
    const r = await fn();
    say(`  + ${libelle}`);
    return r;
  } catch (e) {
    say(`  ⨯ ${libelle} — ${msg(e)}`);
    echecs.push(`${libelle} : ${msg(e)}`);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Images générées (PNG sans dépendance)
// ---------------------------------------------------------------------------

type RGB = [number, number, number];

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    let c = (crc ^ buf[i]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, sum]);
}

class Toile {
  readonly data: Buffer;
  constructor(
    readonly w: number,
    readonly h: number,
    fond: RGB
  ) {
    this.data = Buffer.alloc(w * h * 3);
    this.rect(0, 0, w, h, fond);
  }
  pixel(x: number, y: number, c: RGB): void {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 3;
    this.data[i] = c[0];
    this.data[i + 1] = c[1];
    this.data[i + 2] = c[2];
  }
  rect(x: number, y: number, w: number, h: number, c: RGB): void {
    for (let yy = Math.round(y); yy < Math.round(y + h); yy++)
      for (let xx = Math.round(x); xx < Math.round(x + w); xx++) this.pixel(xx, yy, c);
  }
  degrade(x: number, y: number, w: number, h: number, c1: RGB, c2: RGB): void {
    for (let yy = 0; yy < h; yy++) {
      const t = yy / Math.max(1, h - 1);
      const c: RGB = [0, 1, 2].map(k => Math.round(c1[k] + (c2[k] - c1[k]) * t)) as RGB;
      this.rect(x, y + yy, w, 1, c);
    }
  }
  ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB): void {
    for (let yy = Math.floor(cy - ry); yy <= Math.ceil(cy + ry); yy++)
      for (let xx = Math.floor(cx - rx); xx <= Math.ceil(cx + rx); xx++)
        if (((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2 <= 1) this.pixel(xx, yy, c);
  }
  poly(pts: Array<[number, number]>, c: RGB): void {
    const ys = pts.map(p => p[1]);
    for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y++) {
      const xs: number[] = [];
      for (let i = 0; i < pts.length; i++) {
        const [x1, y1] = pts[i];
        const [x2, y2] = pts[(i + 1) % pts.length];
        if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) this.rect(xs[k], y, xs[k + 1] - xs[k], 1, c);
    }
  }
  png(): Buffer {
    const stride = this.w * 3 + 1;
    const raw = Buffer.alloc(stride * this.h);
    for (let y = 0; y < this.h; y++) this.data.copy(raw, y * stride + 1, y * this.w * 3, (y + 1) * this.w * 3);
    const head = Buffer.alloc(13);
    head.writeUInt32BE(this.w, 0);
    head.writeUInt32BE(this.h, 4);
    head[8] = 8;
    head[9] = 2;
    return Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', head),
      chunk('IDAT', deflateSync(raw)),
      chunk('IEND', Buffer.alloc(0))
    ]);
  }
}

const MURS: RGB[] = [
  [236, 222, 196],
  [214, 226, 232],
  [240, 206, 190],
  [225, 230, 210],
  [232, 215, 225]
];

/** Illustration d'un bien (pas une photo réelle). */
function imageBien(graine: number, type: PropertyType): Buffer {
  const t = new Toile(800, 500, [150, 200, 240]);
  t.degrade(0, 0, 800, 340, [110, 170, 230], [210, 232, 248]);
  t.rect(0, 340, 800, 160, [112, 152, 96]);
  t.rect(0, 430, 800, 70, [92, 92, 98]);
  const mur = MURS[graine % MURS.length];
  const immeuble = ['APPARTEMENT', 'IMMEUBLE', 'BUREAU', 'BOUTIQUE_COMMERCIAL', 'STUDIO'].includes(type);
  if (immeuble) {
    t.rect(230, 70, 340, 300, mur);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) t.rect(262 + c * 100, 100 + r * 62, 56, 40, [90, 130, 170]);
    t.rect(370, 320, 60, 50, [120, 80, 50]);
    t.rect(230, 60, 340, 10, [140, 140, 145]);
  } else {
    t.rect(190, 190, 420, 180, mur);
    t.poly(
      [
        [170, 192],
        [400, 90],
        [630, 192]
      ],
      [150 + (graine % 3) * 12, 70, 55]
    );
    t.rect(370, 280, 60, 90, [120, 80, 50]);
    t.rect(235, 240, 80, 60, [90, 130, 170]);
    t.rect(485, 240, 80, 60, [90, 130, 170]);
  }
  t.ellipse(110, 330, 55, 70, [60, 120, 70]);
  t.ellipse(700, 335, 50, 65, [50, 110, 65]);
  return t.png();
}

type Defaut = 'tache' | 'placard' | null;
/** Illustration d'une pièce pour l'état des lieux (pas une photo réelle). */
function imagePiece(piece: string, defaut: Defaut = null): Buffer {
  const mur: RGB = piece === 'Cuisine' ? [226, 232, 238] : piece === "Salle d'eau" ? [200, 224, 230] : MURS[0];
  const t = new Toile(640, 480, mur);
  t.rect(0, 340, 640, 140, [168, 138, 108]);
  t.rect(0, 336, 640, 6, [120, 100, 80]);
  t.rect(470, 70, 120, 150, [150, 200, 235]);
  t.rect(468, 68, 124, 4, [240, 240, 240]);
  if (piece === 'Salon') {
    t.rect(70, 250, 300, 100, [110, 80, 70]);
    t.rect(70, 215, 300, 45, [130, 95, 85]);
  } else if (piece === 'Cuisine') {
    t.rect(40, 250, 360, 90, [235, 235, 235]);
    t.rect(40, 90, 300, 70, [190, 150, 110]);
    t.rect(180, 235, 70, 16, [170, 175, 180]);
  } else if (piece === 'Chambre') {
    t.rect(60, 240, 250, 110, [200, 190, 220]);
    t.rect(60, 200, 30, 150, [120, 85, 60]);
    t.rect(380, 110, 210, 240, [140, 100, 70]);
    t.rect(484, 112, 4, 236, [60, 40, 30]);
    if (defaut === 'placard') {
      t.rect(386, 118, 94, 226, [40, 28, 22]);
      t.poly(
        [
          [490, 116],
          [584, 150],
          [584, 360],
          [490, 330]
        ],
        [160, 118, 84]
      );
      t.rect(500, 240, 8, 30, [200, 200, 200]);
    }
  } else {
    for (let x = 0; x < 640; x += 64) t.rect(x, 0, 2, 336, [170, 200, 208]);
    t.rect(80, 230, 140, 110, [250, 250, 250]);
    t.rect(260, 120, 110, 120, [210, 225, 235]);
  }
  if (defaut === 'tache') {
    t.ellipse(220, 150, 70, 52, [150, 120, 80]);
    t.ellipse(240, 170, 38, 30, [118, 88, 56]);
  }
  return t.png();
}

function fichierFactice(buffer: Buffer, nom: string): Parameters<typeof addInspectionPhoto>[3] {
  return { buffer, mimetype: 'image/png', size: buffer.length, originalname: nom } as unknown as Parameters<
    typeof addInspectionPhoto
  >[3];
}

async function pdfSimple(titre: string, lignes: string[]): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const gras = await pdf.embedFont(StandardFonts.HelveticaBold);
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  page.drawText(titre, { x: 56, y: 760, size: 18, font: gras, color: rgb(0.1, 0.2, 0.5) });
  let y = 710;
  for (const l of lignes) {
    page.drawText(l, { x: 56, y, size: 11, font: normal, color: rgb(0.15, 0.15, 0.15) });
    y -= 22;
  }
  page.drawText('Document fictif - jeu de donnees du tournage.', { x: 56, y: 60, size: 9, font: normal });
  return Buffer.from(await pdf.save());
}

// ---------------------------------------------------------------------------
// Plan des données
// ---------------------------------------------------------------------------

interface PlanProprietaire {
  cle: string;
  prenom: string;
  nom: string;
  email: string;
  tel: string;
  taux: number;
  base: 'RENT_ONLY' | 'ALL_COLLECTED';
  statut: 'INDIVIDUAL' | 'COMPANY' | 'EXEMPT';
  portail: boolean;
}

const PROPRIETAIRES: PlanProprietaire[] = [
  {
    cle: 'kone',
    prenom: 'Mariam',
    nom: 'Koné',
    email: 'mariam.kone@example.ci',
    tel: '+225 07 00 00 00 11',
    taux: 8,
    base: 'RENT_ONLY',
    statut: 'INDIVIDUAL',
    portail: true
  },
  {
    cle: 'ouattara',
    prenom: 'Adama',
    nom: 'Ouattara',
    email: 'adama.ouattara@example.ci',
    tel: '+225 07 00 00 00 12',
    taux: 7,
    base: 'RENT_ONLY',
    statut: 'INDIVIDUAL',
    portail: false
  },
  {
    cle: 'gnamien',
    prenom: 'Rose-Marie',
    nom: 'Gnamien',
    email: 'rosemarie.gnamien@example.ci',
    tel: '+225 07 00 00 00 13',
    taux: 10,
    base: 'ALL_COLLECTED',
    statut: 'EXEMPT',
    portail: false
  },
  {
    cle: 'kacou',
    prenom: 'Théodore',
    nom: 'Kacou',
    email: 'theodore.kacou@example.ci',
    tel: '+225 07 00 00 00 14',
    taux: 9,
    base: 'RENT_ONLY',
    statut: 'COMPANY',
    portail: false
  }
];

type Scenario = 'a_jour' | 'retard' | 'partiel';

interface PlanBien {
  ref: number;
  proprio: string;
  titre: string;
  type: PropertyType;
  adresse: string;
  zone: string;
  pieces: number;
  chambres: number;
  sdb: number;
  surface: number;
  meuble?: boolean;
  bail?: {
    locataire: string;
    debut: [number, number];
    loyer: number;
    charges: number;
    jour: number;
    scenario: Scenario;
    dd?: boolean;
  };
}

const NOMS_LOCATAIRES: Record<string, [string, string, string]> = {
  yao: ['Koffi', 'Yao', 'Comptable'],
  zadi: ['Arnaud', 'Zadi', 'Ingénieur'],
  soro: ['Kader', 'Soro', 'Commerçant'],
  cisse: ['Aminata', 'Cissé', 'Pharmacienne'],
  gbane: ['Yves', 'Gbané', 'Enseignant'],
  traore: ['Salimata', 'Bamba', 'Infirmière'],
  tano: ['Jean-Marc', 'Tano', 'Consultant'],
  coulibaly: ['Fanta', 'Coulibaly', 'Styliste'],
  ble: ['Désiré', 'Blé', 'Cadre bancaire'],
  diomande: ['Mariam', 'Diomandé', 'Avocate'],
  nguessan: ['Hervé', "N'Dri", 'Technicien'],
  aka: ['Estelle', 'Aka', 'Architecte'],
  fofana: ['Moussa', 'Fofana', 'Transporteur'],
  kone2: ['Awa', 'Sangaré', 'Chargée de clientèle'],
  boni: ['Patrick', 'Boni', 'Médecin'],
  assi: ['Carine', 'Assi', 'Juriste'],
  dje: ['Lassina', 'Djé', 'Gérant']
};

// 20 biens : 3 à Mme Koné, 17 aux trois autres propriétaires. 17 baux actifs.
const PLAN: PlanBien[] = [
  {
    ref: 1,
    proprio: 'kone',
    titre: 'F3 Riviera 3 — app. 204',
    type: PropertyType.APPARTEMENT,
    adresse: 'Riviera 3, Cocody, Abidjan',
    zone: 'Cocody',
    pieces: 3,
    chambres: 2,
    sdb: 2,
    surface: 82
  },
  {
    ref: 2,
    proprio: 'kone',
    titre: 'F2 Cocody Danga — app. 12',
    type: PropertyType.APPARTEMENT,
    adresse: 'Danga, Cocody, Abidjan',
    zone: 'Cocody',
    pieces: 2,
    chambres: 1,
    sdb: 1,
    surface: 55,
    bail: { locataire: 'yao', debut: [2026, 6], loyer: 200000, charges: 30000, jour: 5, scenario: 'a_jour' }
  },
  {
    ref: 3,
    proprio: 'kone',
    titre: 'F4 Deux-Plateaux — villa 7',
    type: PropertyType.MAISON_VILLA,
    adresse: 'Deux-Plateaux Vallons, Cocody, Abidjan',
    zone: 'Cocody',
    pieces: 4,
    chambres: 3,
    sdb: 2,
    surface: 160,
    bail: { locataire: 'zadi', debut: [2026, 6], loyer: 430000, charges: 60000, jour: 5, scenario: 'a_jour' }
  },
  {
    ref: 4,
    proprio: 'ouattara',
    titre: 'F3 Marcory Résidentiel',
    type: PropertyType.APPARTEMENT,
    adresse: 'Marcory Résidentiel, Abidjan',
    zone: 'Marcory',
    pieces: 3,
    chambres: 2,
    sdb: 1,
    surface: 75,
    bail: { locataire: 'soro', debut: [2026, 5], loyer: 180000, charges: 20000, jour: 13, scenario: 'retard' }
  },
  {
    ref: 5,
    proprio: 'ouattara',
    titre: 'Studio Marcory Zone 4',
    type: PropertyType.STUDIO,
    adresse: 'Zone 4, Marcory, Abidjan',
    zone: 'Marcory',
    pieces: 1,
    chambres: 1,
    sdb: 1,
    surface: 30,
    bail: { locataire: 'cisse', debut: [2026, 4], loyer: 95000, charges: 8000, jour: 5, scenario: 'retard' }
  },
  {
    ref: 6,
    proprio: 'ouattara',
    titre: 'F2 Treichville Avenue 16',
    type: PropertyType.APPARTEMENT,
    adresse: 'Avenue 16, Treichville, Abidjan',
    zone: 'Treichville',
    pieces: 2,
    chambres: 1,
    sdb: 1,
    surface: 50,
    bail: { locataire: 'gbane', debut: [2026, 5], loyer: 140000, charges: 12000, jour: 5, scenario: 'partiel' }
  },
  {
    ref: 7,
    proprio: 'ouattara',
    titre: 'Bureau Plateau — Immeuble Alpha 3e',
    type: PropertyType.BUREAU,
    adresse: 'Rue du Commerce, Plateau, Abidjan',
    zone: 'Plateau',
    pieces: 4,
    chambres: 0,
    sdb: 1,
    surface: 90,
    bail: {
      locataire: 'traore',
      debut: [2026, 7],
      loyer: 520000,
      charges: 60000,
      jour: 5,
      scenario: 'a_jour',
      dd: true
    }
  },
  {
    ref: 8,
    proprio: 'ouattara',
    titre: 'Boutique Adjamé Liberté',
    type: PropertyType.BOUTIQUE_COMMERCIAL,
    adresse: 'Boulevard Nangui Abrogoua, Adjamé, Abidjan',
    zone: 'Adjamé',
    pieces: 2,
    chambres: 0,
    sdb: 1,
    surface: 45,
    bail: { locataire: 'tano', debut: [2026, 7], loyer: 250000, charges: 15000, jour: 5, scenario: 'a_jour', dd: true }
  },
  {
    ref: 9,
    proprio: 'ouattara',
    titre: 'F3 Angré 8e tranche',
    type: PropertyType.APPARTEMENT,
    adresse: 'Angré 8e tranche, Cocody, Abidjan',
    zone: 'Cocody',
    pieces: 3,
    chambres: 2,
    sdb: 2,
    surface: 78,
    bail: {
      locataire: 'coulibaly',
      debut: [2026, 6],
      loyer: 230000,
      charges: 25000,
      jour: 5,
      scenario: 'a_jour',
      dd: true
    }
  },
  {
    ref: 10,
    proprio: 'gnamien',
    titre: 'F4 Cocody Les Vallons',
    type: PropertyType.APPARTEMENT,
    adresse: 'Les Vallons, Cocody, Abidjan',
    zone: 'Cocody',
    pieces: 4,
    chambres: 3,
    sdb: 2,
    surface: 120,
    bail: { locataire: 'ble', debut: [2026, 3], loyer: 380000, charges: 40000, jour: 5, scenario: 'a_jour', dd: true }
  },
  {
    ref: 11,
    proprio: 'gnamien',
    titre: 'Studio Yopougon Millionnaire',
    type: PropertyType.STUDIO,
    adresse: 'Millionnaire, Yopougon, Abidjan',
    zone: 'Yopougon',
    pieces: 1,
    chambres: 1,
    sdb: 1,
    surface: 28,
    bail: {
      locataire: 'diomande',
      debut: [2026, 7],
      loyer: 70000,
      charges: 5000,
      jour: 5,
      scenario: 'a_jour',
      dd: true
    }
  },
  {
    ref: 12,
    proprio: 'gnamien',
    titre: 'F2 Bingerville Cité des Arts',
    type: PropertyType.APPARTEMENT,
    adresse: 'Cité des Arts, Bingerville',
    zone: 'Bingerville',
    pieces: 2,
    chambres: 1,
    sdb: 1,
    surface: 52,
    bail: {
      locataire: 'nguessan',
      debut: [2026, 5],
      loyer: 120000,
      charges: 10000,
      jour: 5,
      scenario: 'a_jour',
      dd: true
    }
  },
  {
    ref: 13,
    proprio: 'gnamien',
    titre: 'F3 Abobo Anador',
    type: PropertyType.APPARTEMENT,
    adresse: 'Anador, Abobo, Abidjan',
    zone: 'Abobo',
    pieces: 3,
    chambres: 2,
    sdb: 1,
    surface: 70,
    bail: { locataire: 'aka', debut: [2026, 6], loyer: 110000, charges: 10000, jour: 5, scenario: 'a_jour', dd: true }
  },
  {
    ref: 14,
    proprio: 'gnamien',
    titre: 'F2 Koumassi Remblais',
    type: PropertyType.APPARTEMENT,
    adresse: 'Remblais, Koumassi, Abidjan',
    zone: 'Koumassi',
    pieces: 2,
    chambres: 1,
    sdb: 1,
    surface: 48,
    bail: { locataire: 'fofana', debut: [2026, 4], loyer: 100000, charges: 8000, jour: 5, scenario: 'a_jour', dd: true }
  },
  {
    ref: 15,
    proprio: 'kacou',
    titre: 'Duplex Riviera Palmeraie',
    type: PropertyType.DUPLEX_TRIPLEX,
    adresse: 'Riviera Palmeraie, Cocody, Abidjan',
    zone: 'Cocody',
    pieces: 5,
    chambres: 4,
    sdb: 3,
    surface: 190,
    bail: { locataire: 'kone2', debut: [2026, 7], loyer: 650000, charges: 70000, jour: 5, scenario: 'a_jour', dd: true }
  },
  {
    ref: 16,
    proprio: 'kacou',
    titre: 'Villa Bassam',
    type: PropertyType.MAISON_VILLA,
    adresse: 'Grand-Bassam',
    zone: 'Grand-Bassam',
    pieces: 5,
    chambres: 4,
    sdb: 3,
    surface: 210,
    bail: { locataire: 'boni', debut: [2026, 3], loyer: 480000, charges: 50000, jour: 5, scenario: 'a_jour', dd: true }
  },
  {
    ref: 17,
    proprio: 'kacou',
    titre: 'F3 Port-Bouët Vridi',
    type: PropertyType.APPARTEMENT,
    adresse: 'Vridi, Port-Bouët, Abidjan',
    zone: 'Port-Bouët',
    pieces: 3,
    chambres: 2,
    sdb: 1,
    surface: 72,
    bail: { locataire: 'assi', debut: [2026, 5], loyer: 150000, charges: 15000, jour: 5, scenario: 'a_jour', dd: true }
  },
  {
    ref: 18,
    proprio: 'kacou',
    titre: 'Studio Cocody Riviera 2',
    type: PropertyType.STUDIO,
    adresse: 'Riviera 2, Cocody, Abidjan',
    zone: 'Cocody',
    pieces: 1,
    chambres: 1,
    sdb: 1,
    surface: 32,
    bail: { locataire: 'dje', debut: [2026, 6], loyer: 85000, charges: 7000, jour: 5, scenario: 'a_jour', dd: true }
  },
  {
    ref: 19,
    proprio: 'kacou',
    titre: 'F2 Yopougon Niangon',
    type: PropertyType.APPARTEMENT,
    adresse: 'Niangon, Yopougon, Abidjan',
    zone: 'Yopougon',
    pieces: 2,
    chambres: 1,
    sdb: 1,
    surface: 46
  },
  {
    ref: 20,
    proprio: 'kacou',
    titre: 'Bureau Marcory Biétry',
    type: PropertyType.BUREAU,
    adresse: 'Biétry, Marcory, Abidjan',
    zone: 'Marcory',
    pieces: 3,
    chambres: 0,
    sdb: 1,
    surface: 60
  }
];

const COORD: Record<string, [number, number]> = {
  Cocody: [5.36, -3.99],
  Marcory: [5.3, -3.98],
  Treichville: [5.29, -4.01],
  Plateau: [5.32, -4.02],
  Adjamé: [5.35, -4.03],
  Yopougon: [5.34, -4.09],
  Bingerville: [5.35, -3.89],
  Abobo: [5.42, -4.02],
  Koumassi: [5.3, -3.94],
  'Grand-Bassam': [5.2, -3.74],
  'Port-Bouët': [5.25, -3.93]
};

// ---------------------------------------------------------------------------
// État partagé entre étapes
// ---------------------------------------------------------------------------

interface ProprioCree extends PlanProprietaire {
  contactId: string;
  clientId: string;
  userId: string;
}
interface BailCree {
  plan: PlanBien;
  leaseId: string;
  numero: string;
  renterClientId: string;
  contactEmail: string;
  nomLocataire: string;
  paiementsNov: Array<{ paymentId: string; installmentId: string }>;
}
const proprios = new Map<string, ProprioCree>();
const biens = new Map<number, string>();
const contactsLoc = new Map<string, { id: string; email: string; nom: string }>();
const baux = new Map<number, BailCree>();

// ---------------------------------------------------------------------------
// 1. Propriétaires, honoraires, portail
// ---------------------------------------------------------------------------

async function antidater(id: string): Promise<void> {
  const debut = new Date(Date.UTC(2026, 0, 1, 9));
  await prisma.$executeRaw`UPDATE owner_management_terms SET updated_at = ${debut}, created_at = ${debut} WHERE id = ${id}::uuid AND tenant_id = ${TENANT}`;
}

async function etapeProprietaires(): Promise<void> {
  const hash = await hashPassword(TOURNAGE_PASSWORD);
  for (const p of PROPRIETAIRES) {
    const contact = await prisma.crmContact.create({
      data: {
        tenantId: TENANT,
        contactType: 'PERSON',
        firstName: p.prenom,
        lastName: p.nom,
        email: p.email,
        phonePrimary: p.tel,
        whatsappNumber: p.tel,
        profession: 'Propriétaire bailleur',
        country: "Côte d'Ivoire",
        city: 'Abidjan',
        preferredLanguage: 'fr',
        status: 'ACTIVE_CLIENT',
        source: MARQUEUR
      },
      select: { id: true }
    });
    await prisma.crmContactRole.create({
      data: {
        tenantId: TENANT,
        contactId: contact.id,
        role: 'PROPRIETAIRE',
        active: true,
        startedAt: new Date(Date.UTC(2026, 0, 1))
      }
    });
    const r = await getOrCreateTenantClientFromContact(TENANT, contact.id, 'OWNER', { notify: false });
    const userId = r.user.id;
    if (p.portail) {
      await prisma.user.update({
        where: { id: userId },
        data: { passwordHash: hash, emailVerified: true, isActive: true, preferredLanguage: 'fr' }
      });
      await prisma.tenantClient.updateMany({
        where: { id: r.tenantClient.id, tenantId: TENANT },
        data: { ownerPortalEnabled: true }
      });
    }
    await setOwnerFeeTerms(
      TENANT,
      r.tenantClient.id,
      { managementFeeMode: 'PERCENT', managementFeeRate: p.taux, managementFeeBase: p.base, ownerTaxStatus: p.statut },
      ACTEUR
    );
    const ligne = await prisma.ownerManagementTerms.findFirstOrThrow({
      where: { tenantId: TENANT, ownerClientId: r.tenantClient.id },
      select: { id: true }
    });
    await antidater(ligne.id);
    proprios.set(p.cle, { ...p, contactId: contact.id, clientId: r.tenantClient.id, userId });
    say(`  + propriétaire ${p.prenom} ${p.nom} — honoraires ${p.taux} %${p.portail ? ', portail ouvert' : ''}`);
  }
  await updateOwnerPortalSettings(
    TENANT,
    {
      patrimonyEnabled: true,
      patrimonyShowValuation: true,
      patrimonyShowYield: true,
      patrimonyShowLoans: false,
      patrimonyShowWorks: true,
      patrimonyShowDocuments: true
    } as never,
    ACTEUR
  );
}

// ---------------------------------------------------------------------------
// 2. Locataires (contacts)
// ---------------------------------------------------------------------------

async function etapeLocataires(): Promise<void> {
  let n = 0;
  const hash = await hashPassword(TOURNAGE_PASSWORD);
  for (const [cle, [prenom, nom, profession]] of Object.entries(NOMS_LOCATAIRES)) {
    n += 1;
    const email =
      `${prenom}.${nom}`
        .toLowerCase()
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z.]/g, '') + '@example.ci';
    const tel = `+225 07 00 00 01 ${pad(n)}`;
    const c = await prisma.crmContact.create({
      data: {
        tenantId: TENANT,
        contactType: 'PERSON',
        firstName: prenom,
        lastName: nom,
        email,
        phonePrimary: tel,
        whatsappNumber: tel,
        profession,
        country: "Côte d'Ivoire",
        city: 'Abidjan',
        preferredLanguage: 'fr',
        status: 'ACTIVE_CLIENT',
        source: MARQUEUR
      },
      select: { id: true }
    });
    await prisma.crmContactRole.create({
      data: { tenantId: TENANT, contactId: c.id, role: 'LOCATAIRE', active: true, startedAt: jour(2026, 1, 1) }
    });
    contactsLoc.set(cle, { id: c.id, email, nom: `${prenom} ${nom}` });
  }
  say(`  + ${n} contacts locataires`);

  // Pré-requis de la vidéo 2 : M. et Mme Kouassi existent, sans bail ; le compte de M. Kouassi est
  // créé d'avance (mot de passe connu) pour que son portail marche dès la création du bail en direct.
  const kouassi: Array<[string, string, string, string]> = [
    ['Serge', 'Kouassi', 'serge.kouassi@example.ci', '+225 07 00 00 02 01'],
    ['Adjoua', 'Kouassi', 'adjoua.kouassi@example.ci', '+225 07 00 00 02 02']
  ];
  for (const [prenom, nom, email, tel] of kouassi) {
    const c = await prisma.crmContact.create({
      data: {
        tenantId: TENANT,
        contactType: 'PERSON',
        firstName: prenom,
        lastName: nom,
        email,
        phonePrimary: tel,
        whatsappNumber: tel,
        profession: prenom === 'Serge' ? 'Cadre commercial' : 'Enseignante',
        country: "Côte d'Ivoire",
        city: 'Abidjan',
        preferredLanguage: 'fr',
        status: 'LEAD',
        source: MARQUEUR
      },
      select: { id: true }
    });
    await prisma.crmContactRole.create({
      data: { tenantId: TENANT, contactId: c.id, role: 'LOCATAIRE', active: true, startedAt: TODAY }
    });
    if (prenom === 'Serge') {
      const u = await prisma.user.findFirst({
        where: { email: { equals: email, mode: 'insensitive' } },
        select: { id: true }
      });
      if (u)
        await prisma.user.update({
          where: { id: u.id },
          data: { passwordHash: hash, emailVerified: true, isActive: true }
        });
      else
        await prisma.user.create({
          data: {
            email,
            fullName: `${prenom} ${nom}`,
            passwordHash: hash,
            emailVerified: true,
            isActive: true,
            globalRole: 'USER',
            preferredLanguage: 'fr'
          }
        });
    }
  }
  const notaire = await prisma.crmContact.create({
    data: {
      tenantId: TENANT,
      contactType: 'PERSON',
      firstName: 'Kouamé',
      lastName: "N'Guessan",
      email: 'etude.nguessan@example.ci',
      phonePrimary: '+225 07 00 00 03 01',
      profession: 'Notaire',
      country: "Côte d'Ivoire",
      city: 'Abidjan',
      preferredLanguage: 'fr',
      source: MARQUEUR
    },
    select: { id: true }
  });
  void notaire;
  say("  + M. et Mme Kouassi (sans bail), Me Kouamé N'Guessan (notaire)");
}

// ---------------------------------------------------------------------------
// 3. Biens, photos, mandats de gestion
// ---------------------------------------------------------------------------

async function etapeBiens(): Promise<void> {
  const racine = getUploadsRoot(env.UPLOADS_DIR);
  for (const b of PLAN) {
    const po = proprios.get(b.proprio)!;
    const [lat, lng] = COORD[b.zone] ?? [5.34, -4.02];
    const loyer = b.bail?.loyer ?? 150000 + b.ref * 5000;
    const bien = await prisma.property.create({
      data: {
        internalReference: `HOR-${pad(b.ref)}`,
        propertyType: b.type,
        ownershipType: 'CLIENT',
        tenantId: TENANT,
        ownerUserId: po.userId,
        title: b.titre,
        description: `${b.titre} — ${b.adresse}. Bien confié en gestion à Horizon Immobilier.`,
        address: b.adresse,
        locationZone: b.zone,
        latitude: lat + (b.ref % 7) / 400,
        longitude: lng - (b.ref % 5) / 400,
        transactionModes: ['RENTAL'],
        price: loyer,
        fees: b.bail?.charges ?? null,
        currency: 'XOF',
        surfaceArea: b.surface,
        surfaceUseful: Math.round(b.surface * 0.9),
        rooms: b.pieces,
        bedrooms: b.chambres,
        bathrooms: b.sdb,
        furnishingStatus: b.meuble ? 'FURNISHED' : 'UNFURNISHED',
        status: 'AVAILABLE',
        availability: 'AVAILABLE',
        isPublished: !b.bail,
        publishedAt: b.bail ? null : TODAY,
        qualityScore: 70 + (b.ref % 25)
      },
      select: { id: true }
    });
    biens.set(b.ref, bien.id);

    const dossier = path.join(racine, 'properties', bien.id);
    await fs.mkdir(dossier, { recursive: true });
    const buf = imageBien(b.ref, b.type);
    const nom = 'photo-1.png';
    await fs.writeFile(path.join(dossier, nom), buf);
    await prisma.propertyMedia.create({
      data: {
        propertyId: bien.id,
        tenantId: TENANT,
        mediaType: 'PHOTO',
        filePath: path.join(dossier, nom),
        fileUrl: `/uploads/properties/${bien.id}/${nom}`,
        fileName: nom,
        fileSize: buf.length,
        mimeType: 'image/png',
        displayOrder: 0,
        isPrimary: true
      }
    });

    const mandat = await createPropertyMandate(
      TENANT,
      {
        propertyId: bien.id,
        startDate: new Date(Date.UTC(2026, 0, 1)),
        endDate: new Date(Date.UTC(2028, 11, 31)),
        notes: MARQUEUR
      } as never,
      ACTEUR
    );
    if (b.ref !== 19 && b.ref !== 20) {
      await prisma.propertyMandate.update({
        where: { id: mandat.id },
        data: { signedAt: new Date(Date.UTC(2026, 0, 6, 10)) }
      });
    }
  }
  say(`  + ${PLAN.length} biens avec illustration et mandat de gestion`);
}

// ---------------------------------------------------------------------------
// 4. Baux, échéances, dépôts, paiements, retards
// ---------------------------------------------------------------------------

const METHODES = ['MOBILE_MONEY', 'MOBILE_MONEY', 'BANK_TRANSFER', 'MOBILE_MONEY', 'CASH', 'BANK_TRANSFER'] as const;

async function etapeBaux(): Promise<void> {
  await prisma.rentalPenaltyRule.create({
    data: {
      tenant_id: TENANT,
      is_active: true,
      grace_days: 5,
      mode: 'PERCENT_OF_BALANCE',
      fixed_amount: 0,
      rate: 5,
      cap_amount: 250000,
      min_balance_to_apply: 5000
    }
  });

  let cptPay = 0;
  for (const b of PLAN.filter(x => x.bail)) {
    const pl = b.bail!;
    const loc = contactsLoc.get(pl.locataire)!;
    const po = proprios.get(b.proprio)!;
    const debut = jour(pl.debut[0], pl.debut[1], 1);
    const fin = jour(pl.debut[0] + 1, pl.debut[1], 0);
    const bail = await createLease(
      TENANT,
      {
        leaseNumber: `BAIL-2026-${String(b.ref).padStart(4, '0')}`,
        propertyId: biens.get(b.ref)!,
        primaryRenterContactId: loc.id,
        ownerContactId: po.contactId,
        startDate: debut,
        endDate: fin,
        billingFrequency: 'MONTHLY',
        dueDayOfMonth: pl.jour,
        currency: 'XOF',
        rentAmount: pl.loyer,
        serviceChargeAmount: pl.charges,
        securityDepositAmount: pl.loyer * 2,
        penaltyGraceDays: 5,
        penaltyMode: 'PERCENT_OF_BALANCE',
        penaltyRate: 5,
        penaltyCapAmount: 250000,
        moveInDate: debut,
        ...(b.ref === 2 ? { moveOutDate: jour(2026, 12, 15) } : {}),
        notes: `${MARQUEUR} ${b.titre}`
      } as never,
      ACTEUR
    );
    const clientId = (bail as unknown as { primary_renter_client_id: string }).primary_renter_client_id;
    const echeances = await generateInstallments(TENANT, bail.id, ACTEUR);
    const cree: BailCree = {
      plan: b,
      leaseId: bail.id,
      numero: bail.lease_number,
      renterClientId: clientId,
      contactEmail: loc.email,
      nomLocataire: loc.nom,
      paiementsNov: []
    };
    baux.set(b.ref, cree);

    // Dépôt de garantie : collecté quelques jours avant l'entrée.
    const depot = await createDeposit(TENANT, bail.id, ACTEUR);
    const caution = pl.loyer * 2;
    const payCaution = await createPayment(
      TENANT,
      {
        paidAt: dateReglement(debut, -3),
        leaseId: bail.id,
        renterClientId: clientId,
        method: 'MOBILE_MONEY',
        amount: caution,
        currency: 'XOF',
        mmOperator: OPERATEURS[b.ref % 4],
        mmPhone: `0700000${pad(b.ref)}0`,
        pspName: 'CinetPay',
        pspTransactionId: `TRN-CAUTION-${bail.id.slice(0, 8)}`,
        pspReference: `REF-CAUTION-${bail.id.slice(0, 8)}`,
        idempotencyKey: `caution-${bail.id}`
      },
      ACTEUR
    );
    await createDepositMovement(
      TENANT,
      depot.id,
      'COLLECT',
      caution,
      payCaution.id,
      undefined,
      "Dépôt de garantie encaissé à l'entrée dans les lieux",
      ACTEUR
    );

    const echues = echeances
      .filter(e => iso(new Date(e.due_date)) < iso(TODAY))
      .sort((x, y) => new Date(x.due_date).getTime() - new Date(y.due_date).getTime());
    for (let i = 0; i < echues.length; i++) {
      const e = echues[i];
      const periode = `${e.period_year}-${pad(e.period_month)}`;
      if (pl.dd && (periode === '2026-10' || periode === '2026-11')) continue; // réglés par remise de prélèvement
      if (pl.scenario === 'retard' && periode === '2026-11') continue;
      const du =
        Number(e.amount_rent) +
        Number(e.amount_service) +
        Number(e.amount_other_fees) +
        Number(e.penalty_amount) -
        Number(e.amount_paid);
      const montant = pl.scenario === 'partiel' && periode === '2026-11' ? Math.round(du / 2 / 1000) * 1000 : du;
      const methode = METHODES[(b.ref + i) % METHODES.length];
      const mm = methode === 'MOBILE_MONEY';
      cptPay += 1;
      const p = await createPayment(
        TENANT,
        {
          paidAt: dateReglement(new Date(e.due_date), (b.ref + i) % 4),
          leaseId: bail.id,
          renterClientId: clientId,
          method: methode,
          amount: montant,
          currency: 'XOF',
          mmOperator: mm ? OPERATEURS[(b.ref + i) % 4] : undefined,
          mmPhone: mm ? `0700000${pad(b.ref)}${i % 10}` : undefined,
          pspName: mm ? 'CinetPay' : undefined,
          pspTransactionId: mm ? `TRN-${bail.id.slice(0, 8)}-${i + 1}` : undefined,
          pspReference: `REF-${bail.id.slice(0, 8)}-${i + 1}`,
          idempotencyKey: `reglement-${e.id}`
        },
        ACTEUR
      );
      await allocatePayment(TENANT, p.id, { installmentIds: [e.id] }, ACTEUR);
      if (periode === '2026-11') cree.paiementsNov.push({ paymentId: p.id, installmentId: e.id });
    }
    await recalculateInstallmentStatuses(TENANT, bail.id);
    say(
      `  + ${bail.lease_number} ${b.titre} — ${echeances.length} échéances, loyer ${fcfa(pl.loyer + pl.charges)}${pl.scenario !== 'a_jour' ? ` (${pl.scenario})` : ''}`
    );
  }
  say(`  ${baux.size} baux actifs, ${cptPay} règlements d'échéances`);
}

/** Pénalité calculée sur UN retard (M. Soro reste à calculer en direct) + lien de paiement actif. */
async function etapePenalitesEtLiens(): Promise<void> {
  const cisse = baux.get(5);
  if (cisse) {
    const ech = await prisma.rentalInstallment.findFirst({
      where: { tenant_id: TENANT, lease_id: cisse.leaseId, period_year: 2026, period_month: 11 },
      select: { id: true }
    });
    if (ech)
      await essaie('pénalité calculée sur le retard de Mme Cissé', () =>
        calculatePenalty(TENANT, ech.id, undefined, ACTEUR)
      );
  }

  await appPrisma.$transaction(async tx => {
    const compte = await ensureCollectionAccountTx(tx, TENANT);
    await tx.paymentGatewayConfig.create({
      data: {
        tenantId: TENANT,
        provider: 'PAYSECUREHUB',
        mode: 'SIMULATOR',
        isActive: true,
        treasuryAccountId: compte,
        feesPaidBy: 'CLIENT'
      }
    });
  });
  const gbane = baux.get(6);
  if (gbane) {
    const ech = await prisma.rentalInstallment.findFirst({
      where: { tenant_id: TENANT, lease_id: gbane.leaseId, period_year: 2026, period_month: 11 },
      select: { id: true }
    });
    if (ech)
      await essaie('lien de paiement en ligne actif (échéance de novembre de M. Gbané)', () =>
        createInstallmentPaymentLink(TENANT, ech.id, ACTEUR)
      );
  }
}

// ---------------------------------------------------------------------------
// 5. États des lieux (vidéo 3)
// ---------------------------------------------------------------------------

type Cond = 'NEW' | 'GOOD' | 'FAIR' | 'POOR' | 'BROKEN';

function renommerPieces(rooms: InspectionRoom[]): InspectionRoom[] {
  const noms: Record<string, string> = {
    'Entrée/Séjour': 'Salon',
    'Chambre 1': 'Chambre',
    'Salle de bain': "Salle d'eau"
  };
  return rooms.filter(r => r.name !== 'WC').map(r => ({ ...r, name: noms[r.name] ?? r.name }));
}

function evaluer(
  rooms: InspectionRoom[],
  f: (piece: string, element: string, i: number) => { c: Cond; note?: string }
): InspectionRoom[] {
  return rooms.map(r => ({
    ...r,
    items: r.items.map((it, i) => {
      const e = f(r.name, it.label, i);
      return { ...it, condition: e.c, comment: e.note ?? null };
    })
  }));
}

async function edlSimple(b: BailCree): Promise<LeaseInspectionDto> {
  const creee = await createInspection(
    TENANT,
    b.leaseId,
    { type: 'ENTRY', inspectionDate: '2026-07-01', template: 'STANDARD' },
    ACTEUR
  );
  await updateInspection(TENANT, b.leaseId, creee.id, {
    inspectionDate: '2026-07-01',
    rooms: evaluer(creee.rooms, () => ({ c: 'GOOD' })),
    meters: { electricity: '4120', water: '88', gas: null },
    keysCount: 2,
    generalComment: 'Logement remis en bon état.',
    tenantPresent: true,
    tenantSignatoryName: b.nomLocataire,
    agentSignatoryName: 'Aïcha Traoré',
    deductions: []
  });
  return finalizeInspection(TENANT, b.leaseId, creee.id, ACTEUR);
}

async function etapeEdl(): Promise<void> {
  const yao = baux.get(2)!;
  const entree = await createInspection(
    TENANT,
    yao.leaseId,
    { type: 'ENTRY', inspectionDate: '2026-06-01', template: 'STANDARD' },
    ACTEUR
  );
  const pieces = renommerPieces(entree.rooms);
  const evalEntree = (p: string, el: string) =>
    p === 'Cuisine' && el === 'Évier et robinetterie'
      ? { c: 'FAIR' as Cond, note: 'Léger calcaire sur la robinetterie.' }
      : el === 'Murs' || el === 'Plafond'
        ? { c: 'NEW' as Cond, note: 'Peinture refaite avant l’entrée.' }
        : { c: 'GOOD' as Cond };
  const roomsEntree = evaluer(pieces, evalEntree);
  await updateInspection(TENANT, yao.leaseId, entree.id, {
    inspectionDate: '2026-06-01',
    rooms: roomsEntree,
    meters: { electricity: '12458', water: '231', gas: null },
    keysCount: 3,
    generalComment: 'Appartement remis propre. Trois clés remises (porte, portail, boîte aux lettres).',
    tenantPresent: true,
    tenantSignatoryName: yao.nomLocataire,
    agentSignatoryName: 'Aïcha Traoré',
    deductions: []
  });
  for (const r of roomsEntree) {
    await addInspectionPhoto(
      TENANT,
      yao.leaseId,
      entree.id,
      fichierFactice(imagePiece(r.name), `${r.name}-entree.png`),
      { roomId: r.id, caption: `${r.name} à l’entrée` },
      ACTEUR
    );
  }
  await finalizeInspection(TENANT, yao.leaseId, entree.id, ACTEUR);
  say('  + EDL d’entrée de M. Yao Koffi finalisé (4 pièces, 4 photos générées)');

  const sortie = await createInspection(
    TENANT,
    yao.leaseId,
    { type: 'EXIT', inspectionDate: '2026-11-29', template: 'STANDARD' },
    ACTEUR
  );
  const etatEntree = new Map<string, { c: Cond; note?: string }>();
  for (const r of roomsEntree)
    for (const it of r.items) etatEntree.set(`${r.name}|${it.label}`, { c: (it.condition as Cond) ?? 'GOOD' });
  const roomsSortie = evaluer(sortie.rooms, (p, el) => {
    if (p === 'Chambre' && el === 'Placards')
      return { c: 'BROKEN', note: 'Porte de placard cassée, charnière arrachée.' };
    if (p === 'Salon' && el === 'Murs') return { c: 'POOR', note: 'Mur taché : traces de graisse et d’humidité.' };
    const avant = etatEntree.get(`${p}|${el}`)?.c ?? 'GOOD';
    return { c: avant === 'NEW' ? 'GOOD' : avant };
  });
  await updateInspection(TENANT, yao.leaseId, sortie.id, {
    inspectionDate: '2026-11-29',
    rooms: roomsSortie,
    meters: { electricity: '14108', water: '263', gas: null },
    keysCount: 2,
    generalComment: 'Sortie constatée avec le locataire : deux dégradations et une clé non restituée.',
    tenantPresent: true,
    tenantSignatoryName: yao.nomLocataire,
    agentSignatoryName: 'Aïcha Traoré',
    deductions: []
  });
  const chambre = roomsSortie.find(r => r.name === 'Chambre')!;
  const salon = roomsSortie.find(r => r.name === 'Salon')!;
  await addInspectionPhoto(
    TENANT,
    yao.leaseId,
    sortie.id,
    fichierFactice(imagePiece('Chambre', 'placard'), 'placard-casse.png'),
    {
      roomId: chambre.id,
      itemId: chambre.items.find(i => i.label === 'Placards')!.id,
      caption: 'Porte de placard cassée'
    },
    ACTEUR
  );
  await addInspectionPhoto(
    TENANT,
    yao.leaseId,
    sortie.id,
    fichierFactice(imagePiece('Salon', 'tache'), 'mur-tache.png'),
    { roomId: salon.id, itemId: salon.items.find(i => i.label === 'Murs')!.id, caption: 'Mur taché' },
    ACTEUR
  );
  say(
    '  + EDL de sortie en brouillon : 2 dégradations, 1 clé manquante, 2 photos (prêt pour « Comparer » et « Proposer les retenues »)'
  );
}

// ---------------------------------------------------------------------------
// 6. Signatures électroniques
// ---------------------------------------------------------------------------

function signatureDessinee(nom: string): string {
  const t = new Toile(320, 110, [255, 255, 255]);
  const g = [...nom].reduce((s, c) => (s * 31 + c.charCodeAt(0)) % 997, 7);
  for (let s = 0; s <= 1; s += 0.003)
    t.ellipse(14 + s * 290, 52 + Math.sin(s * (7 + (g % 5))) * 26, 1.8, 1.8, [20, 45, 120]);
  return `data:image/png;base64,${t.png().toString('base64')}`;
}

interface Demande {
  id: string;
  tokens: string[];
  parties: Array<{ role: string; nom: string; email: string | null }>;
}
type Genre = 'LEASE_CONTRACT' | 'LEASE_INSPECTION';
const META = { ip: '203.0.113.20', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130 Safari/537.36' };

async function envoyerSignature(
  genre: Genre,
  cible: string,
  roles: string[],
  canal: 'EMAIL' | 'IN_PERSON'
): Promise<Demande> {
  const pol = await resolveSignatureQuotaPolicy(TENANT);
  if (pol.ok && pol.limit - (await countSignaturesThisMonth(appPrisma, TENANT)) < 3)
    throw new Error('quota de signatures presque atteint');
  const ctx = await getSignatureTargetContext({ tenantId: TENANT, userId: ACTEUR }, genre, cible);
  const parties = roles
    .map(r => ctx.signers.find(s => s.role === r && s.email))
    .filter((s): s is NonNullable<typeof s> => Boolean(s))
    .map(s => ({ role: s.role, nom: s.fullName, email: s.email ?? null }));
  if (parties.length === 0) throw new Error('aucun signataire proposé');
  takeLoggedSignatureMessages();
  const dto = await createSignatureRequest({ tenantId: TENANT, userId: ACTEUR }, {
    kind: genre,
    targetId: cible,
    signers: parties.map(p => ({
      role: p.role,
      fullName: p.nom,
      channel: canal,
      contact: canal === 'EMAIL' ? (p.email as string) : ''
    }))
  } as never);
  const messages = takeLoggedSignatureMessages();
  const tokens = [...dto.signers]
    .sort((a, b) => a.position - b.position)
    .map((s, i) => {
      if (canal === 'IN_PERSON') return s.inPersonUrlToken ?? '';
      const m = messages.find(
        x => x.to.toLowerCase() === (parties[i].email as string).toLowerCase() && x.text.includes('/signer/')
      );
      return (m ? /\/signer\/([A-Za-z0-9_-]{20,})/.exec(m.text)?.[1] : '') ?? '';
    });
  if (tokens.some(t => !t)) throw new Error('lien de signature introuvable');
  return { id: dto.id, tokens, parties };
}

async function signerParCode(d: Demande, i: number): Promise<void> {
  takeLoggedSignatureMessages();
  await sendPublicOtp(d.tokens[i]);
  const m = takeLoggedSignatureMessages().find(
    x => x.to.toLowerCase() === (d.parties[i].email as string).toLowerCase()
  );
  const code = m ? /\b(\d{6})\b/.exec(m.text)?.[1] : undefined;
  if (!code) throw new Error('code de confirmation introuvable');
  await signPublic(
    d.tokens[i],
    { code, consent: true, signature: { mode: 'TYPED', value: d.parties[i].nom } } as never,
    META
  );
}

/** Cible de signature d'un bail : le contrat (si la conversion PDF existe), sinon l'EDL d'entrée. */
async function cibleSignature(b: BailCree): Promise<{ genre: Genre; id: string; roles: string[]; libelle: string }> {
  if (isDocxPdfConversionAvailable()) {
    try {
      const type = await resolveLeaseDocumentType(TENANT, b.leaseId);
      await generateDocument(TENANT, type, b.leaseId, undefined, undefined, ACTEUR);
      return {
        genre: 'LEASE_CONTRACT',
        id: b.leaseId,
        roles: ['LOCATAIRE', 'BAILLEUR'],
        libelle: `contrat ${b.numero}`
      };
    } catch (e) {
      say(`    (contrat ${b.numero} indisponible : ${msg(e)} — repli sur l'état des lieux)`);
    }
  }
  const edl = await edlSimple(b);
  return { genre: 'LEASE_INSPECTION', id: edl.id, roles: ['LOCATAIRE', 'AGENT'], libelle: `EDL d'entrée ${b.numero}` };
}

async function etapeSignatures(): Promise<void> {
  // EDL d'entrée de M. Yao : signé par les deux parties (scellé).
  const yaoEdl = await prisma.leaseInspection.findFirst({
    where: { tenantId: TENANT, leaseId: baux.get(2)!.leaseId, type: 'ENTRY' },
    select: { id: true }
  });
  if (yaoEdl) {
    await essaie('EDL d’entrée de M. Yao : signé par les deux parties', async () => {
      const d = await envoyerSignature('LEASE_INSPECTION', yaoEdl.id, ['LOCATAIRE', 'AGENT'], 'EMAIL');
      for (let i = 0; i < d.parties.length; i++) await signerParCode(d, i);
    });
  }
  const plan: Array<{ ref: number; stade: 'COMPLETE' | 'PARTIELLE' | 'ENVOYEE' }> = [
    { ref: 7, stade: 'COMPLETE' },
    { ref: 8, stade: 'PARTIELLE' },
    { ref: 9, stade: 'ENVOYEE' }
  ];
  for (const p of plan) {
    const b = baux.get(p.ref);
    if (!b) continue;
    await essaie(`signature ${p.stade} sur le bail ${b.numero}`, async () => {
      const c = await cibleSignature(b);
      const d = await envoyerSignature(c.genre, c.id, c.roles, 'EMAIL');
      if (p.stade === 'COMPLETE') for (let i = 0; i < d.parties.length; i++) await signerParCode(d, i);
      if (p.stade === 'PARTIELLE') await signerParCode(d, 0);
      say(`      cible : ${c.libelle}`);
    });
  }
  void signatureDessinee;
}

// ---------------------------------------------------------------------------
// 7. Prélèvement (vidéo 6)
// ---------------------------------------------------------------------------

const BANQUES = ['CI008', 'CI059', 'CI093', 'CI162', 'CI042'];
function ribDe(n: number): string {
  const base = `${BANQUES[n % BANQUES.length]}0${1000 + n}${String(100000000000 + n * 7919).slice(0, 12)}`.slice(0, 22);
  return base + expectedRibKey(`${base}00`);
}

async function etapePrelevement(): Promise<void> {
  if (!isIbanEncryptionAvailable()) {
    throw new Error('DIRECT_DEBIT_IBAN_KEY absente ou invalide sur cette instance : mandats de prélèvement non créés.');
  }
  const banque = await appPrisma.$transaction(tx => ensureDefaultTreasuryAccountTx(tx, TENANT, 'BANK'));
  await prisma.treasuryAccount.update({
    where: { id: banque.treasuryAccountId },
    data: { bankName: 'Société Générale Côte d’Ivoire', bankAccountRef: 'CI93 0108 0000 1234' }
  });
  const creancier = await createCreditor(
    TENANT,
    {
      treasuryAccountId: banque.treasuryAccountId,
      label: 'Horizon Immobilier — loyers',
      creditorIdentifier: 'CI-HOR-0426',
      collectionDay: 5,
      prenotificationBusinessDays: 5,
      rejectFeeAmount: 2000,
      maxConsecutiveRejects: 2
    },
    ACTEUR
  );

  let n = 0;
  for (const b of baux.values()) {
    const actif = Boolean(b.plan.bail?.dd);
    if (!actif && b.plan.ref !== 6) continue; // le bail de M. Gbané porte le mandat en attente de signature
    n += 1;
    const { mandate } = await createDebitMandate(
      TENANT,
      {
        creditorId: creancier.id,
        leaseId: b.leaseId,
        debtorClientId: b.renterClientId,
        iban: ribDe(n),
        holderName: b.nomLocataire.toUpperCase(),
        maxAmount: null,
        collectionDay: null,
        notes: MARQUEUR
      },
      ACTEUR
    );
    if (!actif) continue;
    const scan = await pdfSimple(`Autorisation de prélèvement ${mandate.id.slice(0, 8)}`, [
      `Titulaire : ${b.nomLocataire}`,
      `Bail : ${b.numero}`,
      'Signé le 15/09/2026 (exemple).'
    ]);
    await uploadSignedScan(TENANT, mandate.id, { buffer: scan, originalname: 'autorisation-signee.pdf' }, ACTEUR);
    await activateMandate(TENANT, mandate.id, { signedAt: new Date(Date.UTC(2026, 8, 5 + (n % 12), 10)) }, ACTEUR);
  }
  say(`  + créancier configuré, ${n - 1} mandats actifs, 1 mandat en attente de signature`);

  const campagnes: Array<{ collecte: string; maintenant: string }> = [
    { collecte: '2026-10-05', maintenant: '2026-09-21T09:00:00Z' },
    { collecte: '2026-11-05', maintenant: '2026-10-21T09:00:00Z' }
  ];
  for (const c of campagnes) {
    const now = new Date(c.maintenant);
    const { remittance } = await createRemittance(
      TENANT,
      { creditorId: creancier.id, collectionDate: new Date(`${c.collecte}T00:00:00Z`), notes: MARQUEUR } as never,
      ACTEUR,
      now
    );
    await validateRemittance(TENANT, remittance.id, ACTEUR, now);
    await exportRemittance(TENANT, remittance.id, ACTEUR, now);
    await submitRemittance(TENANT, remittance.id, ACTEUR, now);
    const res = await settleAllLines(TENANT, { scope: 'RENTAL_LEASE' }, remittance.id, c.collecte, ACTEUR, new Date());
    say(
      `  + remise du ${c.collecte} : ${res.settled} ligne(s) réglée(s)${res.failed.length ? `, ${res.failed.length} échec(s) : ${res.failed[0].error}` : ''}`
    );
  }
}

/**
 * Fichier de retour banque d'exemple pour la remise de DÉCEMBRE (créée en direct) : 11 réglés, 1 rejet.
 * Les références PRL-AAAA-NNNN-RRR dépendent du numéro de la remise et de l'ordre des mandats : on les
 * calcule d'après l'état de la base APRÈS tous les seeds, en supposant que la remise de décembre est la
 * prochaine créée. À régénérer (relancer le seed) si d'autres remises sont créées avant.
 */
export async function ecrireFichierRetourBanque(client: PrismaClient): Promise<string | null> {
  const mandats = await client.directDebitMandate.findMany({
    where: { tenantId: TENANT_ID_LOCAL(), scope: 'RENTAL_LEASE', status: 'ACTIVE' },
    orderBy: [{ year: 'asc' }, { sequence: 'asc' }],
    select: { leaseId: true }
  });
  if (mandats.length === 0) return null;
  const derniere = await client.directDebitRemittance.aggregate({
    where: { tenantId: TENANT_ID_LOCAL(), year: 2026 },
    _max: { sequence: true }
  });
  const seq = (derniere._max.sequence ?? 0) + 1;
  const lignes = ['reference_operation;statut;date;montant;code_rejet;motif'];
  for (let i = 0; i < mandats.length; i++) {
    const ech = await client.rentalInstallment.findFirst({
      where: {
        tenant_id: TENANT_ID_LOCAL(),
        lease_id: mandats[i].leaseId as string,
        period_year: 2026,
        period_month: 12
      },
      select: { amount_rent: true, amount_service: true, amount_other_fees: true, amount_paid: true }
    });
    if (!ech) continue;
    const montant =
      Number(ech.amount_rent) + Number(ech.amount_service) + Number(ech.amount_other_fees) - Number(ech.amount_paid);
    const ref = `PRL-2026-${String(seq).padStart(4, '0')}-${String(i + 1).padStart(3, '0')}`;
    lignes.push(
      i === 4
        ? `${ref};REJETE;2026-12-17;${montant};PROV;Provision insuffisante`
        : `${ref};REGLE;2026-12-17;${montant};;`
    );
  }
  const dossier = path.join(__dirname, 'fichiers');
  await fs.mkdir(dossier, { recursive: true });
  const fichier = path.join(dossier, 'retour-banque-decembre-2026.csv');
  await fs.writeFile(fichier, `\ufeff${lignes.join('\r\n')}\r\n`, 'utf8');
  return fichier;
}

function TENANT_ID_LOCAL(): string {
  return TENANT;
}

// ---------------------------------------------------------------------------
// 8. Relevés et reversements de Mme Koné (vidéo 5), accès partagé
// ---------------------------------------------------------------------------

async function etapeReleves(): Promise<void> {
  for (const p of proprios.values()) await syncOwnerAccount(TENANT, p.clientId);
  const k = proprios.get('kone')!;
  const ids = [biens.get(1)!, biens.get(2)!, biens.get(3)!];
  for (const periode of ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10']) {
    await essaie(`relevé ${periode} de Mme Koné : généré, envoyé, reversé`, async () => {
      await generateOwnerStatement(TENANT, { ownerContactId: k.contactId, period: periode, propertyIds: ids } as never);
      const rel = await prisma.ownerStatement.findUniqueOrThrow({
        where: { tenantId_ownerContactId_period: { tenantId: TENANT, ownerContactId: k.contactId, period: periode } },
        select: { id: true, netAmount: true }
      });
      await updateOwnerStatement(TENANT, rel.id, { status: 'SENT' } as never);
      const [a, m] = periode.split('-').map(Number);
      await prisma.ownerStatement.updateMany({
        where: { id: rel.id, tenantId: TENANT },
        data: { sentAt: new Date(Date.UTC(a, m, 2, 10)) }
      });
      const net = Number(rel.netAmount);
      if (net > 0) {
        await createOwnerPayout(
          TENANT,
          k.clientId,
          {
            amount: net,
            paidAt: `${a}-${pad(m + 1)}-08`,
            method: 'MOBILE_MONEY',
            treasuryAccountId: null,
            reference: `MM-${a}${pad(m)}-MK`,
            notes: `Reversement du relevé de gérance ${periode}.`,
            statementId: rel.id
          },
          ACTEUR
        );
      }
    });
  }
  const nov = await prisma.ownerStatement.count({
    where: { tenantId: TENANT, ownerContactId: k.contactId, period: '2026-11' }
  });
  say(`  relevé de novembre : ${nov === 0 ? 'non généré (prêt à générer en direct)' : 'ATTENTION déjà généré'}`);
}

async function etapeAccesPartage(): Promise<void> {
  const k = proprios.get('kone')!;
  const saisie = createGrantSchema.parse({
    type: 'NOTARY',
    recipientName: "Me Kouamé N'Guessan — Étude N'Guessan",
    recipientEmail: 'etude.nguessan@example.ci',
    ownerClientId: k.clientId,
    propertyIds: [biens.get(1)!, biens.get(2)!, biens.get(3)!],
    sections: ['TITLES_OWNERSHIP', 'DOCUMENTS', 'VALUATIONS'],
    documentIds: [],
    expiresAt: new Date(Date.now() + 90 * 24 * 3600 * 1000).toISOString(),
    linkTtlDays: 30,
    sendEmail: false
  });
  const res = await createExternalAccessGrant(TENANT, ACTEUR, saisie);
  const token = res.link.url.split('#')[1] ?? '';
  for (const ua of ['Chrome 130 — Abidjan', 'Safari — Abidjan', 'Chrome 130 — Étude N’Guessan']) {
    await getExternalAccessViewByToken(token, { userAgent: ua });
  }
  say('  + accès partagé en lecture seule pour Me N’Guessan, 3 consultations au journal');
}

// ---------------------------------------------------------------------------
// 9. Quittances
// ---------------------------------------------------------------------------

async function etapeQuittances(): Promise<void> {
  let n = 0;
  for (const ref of [2, 3, 4, 5, 6]) {
    for (const p of baux.get(ref)?.paiementsNov ?? []) {
      try {
        await generateDocument(
          TENANT,
          'RENT_RECEIPT' as never,
          p.paymentId,
          undefined,
          { installmentId: p.installmentId },
          ACTEUR
        );
        n += 1;
      } catch (e) {
        say(`  (quittance non générée : ${msg(e)})`);
        return;
      }
    }
  }
  say(`  + ${n} quittances de novembre`);
}

// ---------------------------------------------------------------------------
// Point d'entrée
// ---------------------------------------------------------------------------

export async function seedTournageLocatif(client: PrismaClient, ctx: TournageContext): Promise<void> {
  prisma = client;
  TENANT = ctx.tenantId;
  ACTEUR = ctx.managerUserId;
  await runWithTenantContext({ tenantId: TENANT, userId: ACTEUR }, async () => {
    await etape('Propriétaires, honoraires, portail', etapeProprietaires, true);
    await etape('Locataires', etapeLocataires, true);
    await etape('Biens, illustrations, mandats de gestion', etapeBiens, true);
    await etape('Baux, échéances, dépôts, règlements', etapeBaux, true);
    await etape('États des lieux de M. Yao Koffi', etapeEdl);
    await etape('Pénalité, lien de paiement en ligne', etapePenalitesEtLiens);
    await etape('Prélèvement : créancier, mandats, remises Octobre et Novembre', etapePrelevement);
    await etape('Signatures électroniques', etapeSignatures);
    await etape('Relevés et reversements de Mme Koné', etapeReleves);
    await etape('Accès partagé du notaire', etapeAccesPartage);
    await etape('Quittances de novembre', etapeQuittances);
  });
  if (echecs.length > 0) {
    say(`\nLocatif : ${echecs.length} étape(s) ou action(s) en échec :`);
    for (const e of echecs) say(`  - ${e}`);
  }
}

/** Compteurs affichés au résumé final. */
export async function compteursLocatif(client: PrismaClient): Promise<Record<string, number>> {
  const t = TENANT;
  const [biensN, baux, ech, pay, edl, sig, rel, men, rem, pen, gr] = await Promise.all([
    client.property.count({ where: { tenantId: t } }),
    client.rentalLease.count({ where: { tenant_id: t, status: 'ACTIVE' } }),
    client.rentalInstallment.count({ where: { tenant_id: t } }),
    client.rentalPayment.count({ where: { tenant_id: t } }),
    client.leaseInspection.count({ where: { tenantId: t } }),
    client.signatureRequest.count({ where: { tenantId: t } }),
    client.ownerStatement.count({ where: { tenantId: t } }),
    client.directDebitMandate.count({ where: { tenantId: t, scope: 'RENTAL_LEASE' } }),
    client.directDebitRemittance.count({ where: { tenantId: t, scope: 'RENTAL_LEASE' } }),
    client.rentalPenalty.count({ where: { tenant_id: t } }),
    client.externalAccessGrant.count({ where: { tenantId: t } })
  ]);
  return {
    biens: biensN,
    'baux actifs': baux,
    échéances: ech,
    règlements: pay,
    'états des lieux': edl,
    'demandes de signature': sig,
    'relevés propriétaire': rel,
    'mandats de prélèvement': men,
    'remises de prélèvement': rem,
    pénalités: pen,
    'accès partagés': gr
  };
}

void Prisma;
