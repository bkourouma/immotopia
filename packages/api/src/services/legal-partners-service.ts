/**
 * Annuaire des intervenants juridiques (spec 053, lot 3, contracts.md §4) :
 * commissaires de justice (huissiers), avocats et autres.
 *
 * Aucune suppression : un intervenant se désactive (`isActive = false`), le
 * journal des dossiers qui le citent doit rester lisible. Les coordonnées
 * (téléphone, e-mail, adresse, notes) ne sortent que par ces fonctions, c'est-à-dire
 * par des routes `RENTAL_LITIGATION_VIEW`.
 */
import type { Prisma } from '@prisma/client';
import { NotFoundError } from '../middleware/error-middleware';
import type { ListLegalPartnersQuery, LegalPartnerInput } from '../lib/lease-endings/legal/legal-schemas';
import { prisma, type PrismaTransactionClient } from '../utils/database';
import { AuditActionKey } from '../types/audit-types';
import { recordAuditEvent } from './audit-service';

export interface Pagination {
  page: number;
  limit: number;
}

export interface LegalPartnerView {
  id: string;
  kind: 'BAILIFF' | 'LAWYER' | 'OTHER';
  name: string;
  contactName: string | null;
  jurisdiction: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  isActive: boolean;
  /** Dossiers OPEN où l'intervenant est commissaire de justice ou avocat. */
  openCasesCount: number;
}

const PARTNER_SELECT = {
  id: true,
  kind: true,
  name: true,
  contactName: true,
  jurisdiction: true,
  phone: true,
  email: true,
  address: true,
  notes: true,
  isActive: true
} as const;

type PartnerRow = Prisma.LegalPartnerGetPayload<{ select: typeof PARTNER_SELECT }>;

function toView(row: PartnerRow, openCasesCount: number): LegalPartnerView {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    contactName: row.contactName,
    jurisdiction: row.jurisdiction,
    phone: row.phone,
    email: row.email,
    address: row.address,
    notes: row.notes,
    isActive: row.isActive,
    openCasesCount
  };
}

/** Texte optionnel : espaces retirés, chaîne vide = absence. */
function textOrNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/**
 * Nombre de dossiers OPEN par intervenant, en UNE requête (pas de N+1) :
 * un dossier compte une fois pour chaque intervenant qui y figure.
 */
async function countOpenCases(tenantId: string, partnerIds: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (partnerIds.length === 0) return counts;
  const cases = await prisma.legalCase.findMany({
    where: {
      tenantId,
      status: 'OPEN',
      OR: [{ bailiffPartnerId: { in: partnerIds } }, { lawyerPartnerId: { in: partnerIds } }]
    },
    select: { id: true, bailiffPartnerId: true, lawyerPartnerId: true }
  });
  const wanted = new Set(partnerIds);
  for (const legalCase of cases) {
    const involved = new Set([legalCase.bailiffPartnerId, legalCase.lawyerPartnerId]);
    for (const id of involved) {
      if (id && wanted.has(id)) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return counts;
}

export async function listLegalPartners(
  tenantId: string,
  query: ListLegalPartnersQuery,
  p: Pagination
): Promise<{
  items: LegalPartnerView[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}> {
  const where: Prisma.LegalPartnerWhereInput = { tenantId };
  if (query.kind) where.kind = query.kind;
  const active = query.active ?? 'true';
  if (active !== 'all') where.isActive = active === 'true';
  const search = query.search?.trim();
  if (search) {
    where.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { contactName: { contains: search, mode: 'insensitive' } },
      { jurisdiction: { contains: search, mode: 'insensitive' } }
    ];
  }

  const [total, rows] = await Promise.all([
    prisma.legalPartner.count({ where }),
    prisma.legalPartner.findMany({
      where,
      select: PARTNER_SELECT,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      skip: (p.page - 1) * p.limit,
      take: p.limit
    })
  ]);

  const counts = await countOpenCases(
    tenantId,
    rows.map(row => row.id)
  );
  return {
    items: rows.map(row => toView(row, counts.get(row.id) ?? 0)),
    pagination: { page: p.page, limit: p.limit, total, totalPages: Math.ceil(total / p.limit) }
  };
}

/**
 * Événement d'audit, dans la transaction de l'écriture. Charge utile : identifiant, type,
 * état actif et noms des champs modifiés ; jamais le nom, les coordonnées ni les notes.
 */
function auditPartner(
  tx: PrismaTransactionClient,
  tenantId: string,
  actionKey: AuditActionKey,
  partnerId: string,
  payload: Record<string, unknown>
): Promise<void> {
  return recordAuditEvent(tx, {
    tenantId,
    actionKey,
    entityType: 'LEGAL_PARTNER',
    entityId: partnerId,
    payload: { partnerId, ...payload }
  });
}

export async function createLegalPartner(tenantId: string, input: LegalPartnerInput): Promise<LegalPartnerView> {
  const created = await prisma.$transaction(async client => {
    const tx = client as PrismaTransactionClient;
    const row = await tx.legalPartner.create({
      data: {
        tenantId,
        kind: input.kind,
        name: input.name.trim(),
        contactName: textOrNull(input.contactName),
        jurisdiction: textOrNull(input.jurisdiction),
        phone: textOrNull(input.phone),
        email: textOrNull(input.email),
        address: textOrNull(input.address),
        notes: textOrNull(input.notes),
        isActive: input.isActive ?? true
      },
      select: PARTNER_SELECT
    });
    await auditPartner(tx, tenantId, AuditActionKey.LEGAL_PARTNER_CREATED, row.id, {
      kind: row.kind,
      isActive: row.isActive
    });
    return row;
  });
  return toView(created, 0);
}

/** `PATCH` : seuls les champs fournis (≠ `undefined`) sont modifiés. */
export async function updateLegalPartner(
  tenantId: string,
  partnerId: string,
  input: LegalPartnerInput
): Promise<LegalPartnerView> {
  const existing = await prisma.legalPartner.findFirst({
    where: { id: partnerId, tenantId },
    select: { id: true, isActive: true }
  });
  if (!existing) throw new NotFoundError('Intervenant introuvable.');

  const data: Prisma.LegalPartnerUncheckedUpdateInput = {};
  if (input.kind !== undefined) data.kind = input.kind;
  if (input.name !== undefined) data.name = input.name.trim();
  if (input.contactName !== undefined) data.contactName = textOrNull(input.contactName);
  if (input.jurisdiction !== undefined) data.jurisdiction = textOrNull(input.jurisdiction);
  if (input.phone !== undefined) data.phone = textOrNull(input.phone);
  if (input.email !== undefined) data.email = textOrNull(input.email);
  if (input.address !== undefined) data.address = textOrNull(input.address);
  if (input.notes !== undefined) data.notes = textOrNull(input.notes);
  if (input.isActive !== undefined) data.isActive = input.isActive;

  const updated = await prisma.$transaction(async client => {
    const tx = client as PrismaTransactionClient;
    const row = await tx.legalPartner.update({
      where: { id: partnerId, tenantId },
      data,
      select: PARTNER_SELECT
    });
    // Passage en inactif : cette clé seule, sans UPDATED en plus.
    const deactivated = existing.isActive && !row.isActive;
    await auditPartner(
      tx,
      tenantId,
      deactivated ? AuditActionKey.LEGAL_PARTNER_DEACTIVATED : AuditActionKey.LEGAL_PARTNER_UPDATED,
      partnerId,
      deactivated
        ? { kind: row.kind, isActive: false }
        : { kind: row.kind, isActive: row.isActive, fields: Object.keys(data) }
    );
    return row;
  });
  const counts = await countOpenCases(tenantId, [partnerId]);
  return toView(updated, counts.get(partnerId) ?? 0);
}
