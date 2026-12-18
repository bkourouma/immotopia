import { prisma } from '../../utils/database';
import { t } from '../../i18n';
import { BadRequestError, NotFoundError } from '../../middleware/error-middleware';
import { getPropertyForTenant, propertyTenantWhere } from '../../utils/property-tenant-guard';
import { assertBelongsToTenant } from '../../utils/tenant-ownership';
import type { DocumentDefinition, EntityKind, EntityListResponse, ResolvedEntities, ResolvedEntity } from './types';

/**
 * Générateur de documents : sélecteurs d'entités et relecture en base.
 *
 * ISOLATION MULTI-TENANT (point critique) :
 *  - chaque requête Prisma de ce fichier nomme l'agence dans son `where` (`tenantId`, `tenant_id`,
 *    ou, pour les lots de copropriété qui n'ont pas de champ d'agence, `syndicate: { tenantId }`) ;
 *  - toute entité absente OU appartenant à une autre agence lève la MÊME `NotFoundError` (même
 *    message), y compris un identifiant mal formé pour une colonne `uuid` (Prisma lèverait sinon
 *    une erreur de format qui trahirait la différence) ;
 *  - sélection de colonnes toujours explicite : jamais d'objet `User` entier (`passwordHash`).
 */

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;
const MAX_SEARCH_LENGTH = 100;
const MAX_ID_LENGTH = 100;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Erreur unique pour « n'existe pas » et « appartient à une autre agence ». */
function notFound(): NotFoundError {
  return new NotFoundError(t('Élément introuvable.'));
}

function requireTenant(tenantId: string): void {
  if (!tenantId || typeof tenantId !== 'string') {
    throw new BadRequestError(t('Contexte tenant requis pour les opérations sur les biens.'));
  }
}

/** Identifiant utilisable : chaîne non vide et de longueur raisonnable. */
function cleanId(id: unknown): string {
  if (typeof id !== 'string') throw notFound();
  const trimmed = id.trim();
  if (!trimmed || trimmed.length > MAX_ID_LENGTH) throw notFound();
  return trimmed;
}

/** Identifiant d'une colonne `@db.Uuid` : un format invalide vaut « introuvable », pas une erreur Prisma. */
function cleanUuid(id: unknown): string {
  const clean = cleanId(id);
  if (!UUID_PATTERN.test(clean)) throw notFound();
  return clean;
}

function clampLimit(limit: number | undefined): number {
  if (typeof limit !== 'number' || !Number.isFinite(limit)) return DEFAULT_LIMIT;
  return Math.min(MAX_LIMIT, Math.max(1, Math.floor(limit)));
}

function cleanSearch(search: string | undefined): string | undefined {
  if (typeof search !== 'string') return undefined;
  const trimmed = search.trim().slice(0, MAX_SEARCH_LENGTH);
  return trimmed || undefined;
}

const ci = (value: string) => ({ contains: value, mode: 'insensitive' as const });

function present(value: string | null | undefined): string | undefined {
  const text = (value ?? '').trim();
  return text || undefined;
}

function joinParts(parts: Array<string | null | undefined>, separator = ' · '): string | undefined {
  const kept = parts.map(present).filter((part): part is string => part !== undefined);
  return kept.length > 0 ? kept.join(separator) : undefined;
}

// ---------------------------------------------------------------------------
// Libellés français (partagés avec prefill.ts)
// ---------------------------------------------------------------------------

export const LEASE_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Brouillon',
  ACTIVE: 'Actif',
  SUSPENDED: 'Suspendu',
  ENDED: 'Terminé',
  CANCELED: 'Annulé'
};

export const CLIENT_TYPE_LABELS: Record<string, string> = {
  OWNER: 'Propriétaire',
  RENTER: 'Locataire',
  BUYER: 'Acquéreur',
  CO_OWNER: 'Copropriétaire'
};

export const TICKET_STATUS_LABELS: Record<string, string> = {
  DECLARED: 'Déclaré',
  IN_PROGRESS: 'En cours',
  ASSIGNED: 'Assigné',
  RESOLVED: 'Résolu',
  CANCELED: 'Annulé'
};

export const TICKET_CATEGORY_LABELS: Record<string, string> = {
  PLUMBING: 'Plomberie',
  ELECTRICITY: 'Électricité',
  AC: 'Climatisation',
  OTHER: 'Autre'
};

export const TICKET_PRIORITY_LABELS: Record<string, string> = {
  LOW: 'Faible',
  MEDIUM: 'Moyenne',
  HIGH: 'Élevée',
  URGENT: 'Urgente'
};

const labelOf = (labels: Record<string, string>, key: string | null | undefined): string | undefined =>
  key ? (labels[key] ?? key) : undefined;

// ---------------------------------------------------------------------------
// Sélections explicites de colonnes
// ---------------------------------------------------------------------------

const USER_PUBLIC_SELECT = { id: true, fullName: true, email: true } as const;

const CRM_CONTACT_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  legalName: true,
  email: true,
  phonePrimary: true,
  phoneSecondary: true,
  whatsappNumber: true,
  address: true,
  district: true,
  city: true
} as const;

const CLIENT_SELECT = {
  id: true,
  clientType: true,
  details: true,
  user: { select: { fullName: true, email: true } }
} as const;

const PROPERTY_RESOLVE_SELECT = {
  id: true,
  title: true,
  internalReference: true,
  address: true,
  locationZone: true,
  propertyType: true,
  surfaceArea: true,
  rooms: true
} as const;

const LEASE_RESOLVE_SELECT = {
  id: true,
  lease_number: true,
  status: true,
  start_date: true,
  end_date: true,
  currency: true,
  due_day_of_month: true,
  rent_amount: true,
  service_charge_amount: true,
  security_deposit_amount: true,
  property_id: true,
  primary_renter_client_id: true,
  owner_client_id: true,
  primaryRenter: { select: CLIENT_SELECT },
  ownerClient: { select: CLIENT_SELECT },
  coRenters: { select: { renter_client_id: true } }
} as const;

const VENDOR_RESOLVE_SELECT = {
  id: true,
  name: true,
  phone: true,
  email: true,
  address: true,
  specialties: true
} as const;

const SYNDICATE_RESOLVE_SELECT = { id: true, name: true, address: true } as const;

const TICKET_RESOLVE_SELECT = {
  id: true,
  title: true,
  description: true,
  category: true,
  priority: true,
  status: true,
  property_id: true,
  lease_id: true,
  assigned_vendor_id: true
} as const;

// ---------------------------------------------------------------------------
// Libellés lisibles
// ---------------------------------------------------------------------------

interface ContactNameSource {
  firstName?: string | null;
  lastName?: string | null;
  legalName?: string | null;
}

/** Nom d'une fiche CRM : raison sociale si elle existe, sinon « Prénom Nom ». */
export function contactFullName(contact: ContactNameSource | null | undefined): string | undefined {
  if (!contact) return undefined;
  return present(contact.legalName) ?? joinParts([contact.firstName, contact.lastName], ' ');
}

/** Contenu JSON `details` d'un `TenantClient`, ou objet vide. */
function parseDetails(details: unknown): Record<string, unknown> {
  if (typeof details === 'string') {
    try {
      const parsed: unknown = JSON.parse(details);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return details && typeof details === 'object' && !Array.isArray(details) ? (details as Record<string, unknown>) : {};
}

/**
 * Fiche CRM rattachée à un client (`details.crmContactId`), relue DANS l'agence : un
 * `crmContactId` pointant vers une autre agence est ignoré (jamais lu).
 */
async function loadClientCrm(tenantId: string, details: unknown): Promise<Record<string, unknown> | null> {
  const crmContactId = parseDetails(details).crmContactId;
  if (typeof crmContactId !== 'string' || !crmContactId.trim() || crmContactId.length > MAX_ID_LENGTH) return null;
  return prisma.crmContact.findFirst({
    where: { id: crmContactId, tenantId },
    select: CRM_CONTACT_SELECT
  });
}

// ---------------------------------------------------------------------------
// listEntities
// ---------------------------------------------------------------------------

export interface EntityListQuery {
  search?: string;
  propertyId?: string;
  leaseId?: string;
  limit?: number;
}

/**
 * Sélecteurs d'entités d'une agence. `propertyId` et `leaseId` (filtres) sont eux-mêmes vérifiés
 * comme appartenant à l'agence. Ils filtrent : `lease` (par bien), `maintenanceTicket` (par bien
 * et/ou bail). Ignorés pour les autres types.
 */
export async function listEntities(
  tenantId: string,
  kind: EntityKind,
  query: EntityListQuery
): Promise<EntityListResponse> {
  requireTenant(tenantId);
  const take = clampLimit(query?.limit);
  const search = cleanSearch(query?.search);

  // Filtres de rattachement : vérifiés avant toute lecture.
  let propertyId: string | undefined;
  let leaseId: string | undefined;
  if (query?.propertyId) {
    const id = cleanId(query.propertyId);
    try {
      await getPropertyForTenant(id, tenantId);
    } catch (error) {
      // Même erreur que `resolveEntity` : rien ne distingue un bien inexistant d'un bien d'une autre agence.
      if (error instanceof NotFoundError) throw new NotFoundError(t('Élément introuvable.'));
      throw error;
    }
    propertyId = id;
  }
  if (query?.leaseId) {
    const id = cleanUuid(query.leaseId);
    await assertBelongsToTenant(prisma, 'rentalLease', id, tenantId, {
      tenantField: 'tenant_id',
      message: t('Élément introuvable.')
    });
    leaseId = id;
  }

  switch (kind) {
    case 'property': {
      const rows = await prisma.property.findMany({
        where: {
          ...propertyTenantWhere(tenantId),
          ...(search
            ? {
                OR: [
                  { title: ci(search) },
                  { internalReference: ci(search) },
                  { address: ci(search) },
                  { locationZone: ci(search) }
                ]
              }
            : {})
        },
        select: { id: true, title: true, internalReference: true, address: true },
        orderBy: { updatedAt: 'desc' },
        take
      });
      return {
        items: rows.map(row => ({
          id: row.id,
          label: row.title,
          sublabel: joinParts([row.internalReference, row.address])
        }))
      };
    }

    case 'lease': {
      const rows = await prisma.rentalLease.findMany({
        where: {
          tenant_id: tenantId,
          ...(propertyId ? { property_id: propertyId } : {}),
          ...(search
            ? {
                OR: [
                  { lease_number: ci(search) },
                  { primaryRenter: { user: { fullName: ci(search) } } },
                  { property: { title: ci(search) } }
                ]
              }
            : {})
        },
        select: {
          id: true,
          lease_number: true,
          status: true,
          primaryRenter: { select: { user: { select: { fullName: true, email: true } } } },
          property: { select: { title: true } }
        },
        orderBy: { created_at: 'desc' },
        take
      });
      return {
        items: rows.map(row => ({
          id: row.id,
          label:
            joinParts([row.lease_number, row.primaryRenter?.user?.fullName ?? row.primaryRenter?.user?.email], ' — ') ??
            row.id,
          sublabel: joinParts([row.property?.title, labelOf(LEASE_STATUS_LABELS, row.status)])
        }))
      };
    }

    case 'contact': {
      const rows = await prisma.crmContact.findMany({
        where: { tenantId, ...(search ? { OR: contactSearch(search) } : {}) },
        select: CRM_CONTACT_SELECT,
        orderBy: { updatedAt: 'desc' },
        take
      });
      return { items: rows.map(contactItem) };
    }

    case 'owner':
    case 'tenantClient': {
      // Filtre par bail (étape qui en dépend) : seules les parties du bail, comme `areLinked`.
      let partyIds: string[] | undefined;
      if (leaseId) {
        const lease = await prisma.rentalLease.findFirst({
          where: { id: leaseId, tenant_id: tenantId },
          select: {
            primary_renter_client_id: true,
            owner_client_id: true,
            coRenters: { select: { renter_client_id: true } }
          }
        });
        if (lease) {
          const ids =
            kind === 'owner'
              ? [lease.owner_client_id]
              : [
                  lease.primary_renter_client_id,
                  lease.owner_client_id,
                  ...lease.coRenters.map(c => c.renter_client_id)
                ];
          const found = ids.filter((id): id is string => typeof id === 'string' && id.length > 0);
          // Un bail sans bailleur enregistré ne restreint pas la liste des propriétaires.
          if (kind !== 'owner' || found.length > 0) partyIds = found;
        }
      }
      const rows = await prisma.tenantClient.findMany({
        where: {
          tenantId,
          ...(partyIds ? { id: { in: partyIds } } : {}),
          ...(kind === 'owner' ? { clientType: 'OWNER' as const } : {}),
          ...(search ? { user: { OR: [{ fullName: ci(search) }, { email: ci(search) }] } } : {})
        },
        select: { id: true, clientType: true, user: { select: { fullName: true, email: true } } },
        orderBy: { updatedAt: 'desc' },
        take
      });
      return {
        items: rows.map(row => ({
          id: row.id,
          label: present(row.user?.fullName) ?? present(row.user?.email) ?? row.id,
          sublabel: joinParts([labelOf(CLIENT_TYPE_LABELS, row.clientType), row.user?.email])
        }))
      };
    }

    case 'vendor': {
      const rows = await prisma.maintenanceVendor.findMany({
        where: {
          tenant_id: tenantId,
          is_active: true,
          ...(search ? { OR: [{ name: ci(search) }, { email: ci(search) }, { phone: ci(search) }] } : {})
        },
        select: { id: true, name: true, phone: true, email: true, specialties: true },
        orderBy: { name: 'asc' },
        take
      });
      return {
        items: rows.map(row => ({
          id: row.id,
          label: row.name,
          sublabel: joinParts([row.specialties?.join(', '), row.phone, row.email])
        }))
      };
    }

    case 'syndicate': {
      const rows = await prisma.syndicate.findMany({
        where: {
          tenantId,
          ...(search ? { OR: [{ name: ci(search) }, { address: ci(search) }] } : {})
        },
        select: { id: true, name: true, address: true },
        orderBy: { name: 'asc' },
        take
      });
      return { items: rows.map(row => ({ id: row.id, label: row.name, sublabel: present(row.address) })) };
    }

    case 'coOwner': {
      // Copropriétaire = fiche CRM de l'agence propriétaire (ou co-propriétaire) d'un lot d'une
      // copropriété de l'agence.
      const rows = await prisma.crmContact.findMany({
        where: {
          tenantId,
          AND: [
            {
              OR: [
                { syndicateLotsAsOwner: { some: { syndicate: { tenantId } } } },
                { lotCoownerships: { some: { syndicate: { tenantId } } } }
              ]
            },
            ...(search ? [{ OR: contactSearch(search) }] : [])
          ]
        },
        select: CRM_CONTACT_SELECT,
        orderBy: { updatedAt: 'desc' },
        take
      });
      return { items: rows.map(contactItem) };
    }

    case 'maintenanceTicket': {
      const rows = await prisma.maintenanceTicket.findMany({
        where: {
          tenant_id: tenantId,
          ...(propertyId ? { property_id: propertyId } : {}),
          ...(leaseId ? { lease_id: leaseId } : {}),
          ...(search ? { OR: [{ title: ci(search) }, { description: ci(search) }] } : {})
        },
        select: { id: true, title: true, status: true, property: { select: { title: true } } },
        orderBy: { created_at: 'desc' },
        take
      });
      return {
        items: rows.map(row => ({
          id: row.id,
          label: row.title,
          sublabel: joinParts([row.property?.title, labelOf(TICKET_STATUS_LABELS, row.status)])
        }))
      };
    }

    case 'user': {
      // Membres ACTIFS de l'agence uniquement. `select` explicite sur User : jamais `passwordHash`.
      const rows = await prisma.membership.findMany({
        where: {
          tenantId,
          status: 'ACTIVE',
          ...(search ? { user: { OR: [{ fullName: ci(search) }, { email: ci(search) }] } } : {})
        },
        select: { user: { select: USER_PUBLIC_SELECT } },
        orderBy: { createdAt: 'asc' },
        take
      });
      return {
        items: rows.map(row => ({
          id: row.user.id,
          label: present(row.user.fullName) ?? row.user.email,
          sublabel: present(row.user.fullName) ? row.user.email : undefined
        }))
      };
    }

    default:
      throw new BadRequestError(t('Type d’élément inconnu.'));
  }
}

function contactSearch(search: string) {
  return [
    { firstName: ci(search) },
    { lastName: ci(search) },
    { legalName: ci(search) },
    { email: ci(search) },
    { phonePrimary: ci(search) }
  ];
}

function contactItem(row: {
  id: string;
  firstName: string | null;
  lastName: string | null;
  legalName: string | null;
  email: string | null;
  phonePrimary: string | null;
}) {
  return {
    id: row.id,
    label: contactFullName(row) ?? present(row.email) ?? row.id,
    sublabel: joinParts([row.email, row.phonePrimary])
  };
}

// ---------------------------------------------------------------------------
// resolveEntity
// ---------------------------------------------------------------------------

/** Relit une entité EN BASE, dans l'agence. Absente ou d'une autre agence : même `NotFoundError`. */
export async function resolveEntity(tenantId: string, kind: EntityKind, id: string): Promise<ResolvedEntity> {
  requireTenant(tenantId);
  const record = await loadRecord(tenantId, kind, id);
  if (!record) throw notFound();
  return { kind, id: String(record.id), record };
}

async function loadRecord(tenantId: string, kind: EntityKind, rawId: string): Promise<Record<string, unknown> | null> {
  switch (kind) {
    case 'property': {
      const id = cleanId(rawId);
      return prisma.property.findFirst({
        where: { id, ...propertyTenantWhere(tenantId) },
        select: PROPERTY_RESOLVE_SELECT
      });
    }

    case 'lease': {
      const id = cleanUuid(rawId);
      const lease = await prisma.rentalLease.findFirst({
        where: { id, tenant_id: tenantId },
        select: LEASE_RESOLVE_SELECT
      });
      if (!lease) return null;
      const [renterCrm, ownerCrm] = await Promise.all([
        loadClientCrm(tenantId, lease.primaryRenter?.details),
        loadClientCrm(tenantId, lease.ownerClient?.details)
      ]);
      return { ...lease, renterCrm, ownerCrm };
    }

    case 'contact': {
      const id = cleanId(rawId);
      return prisma.crmContact.findFirst({ where: { id, tenantId }, select: CRM_CONTACT_SELECT });
    }

    case 'owner':
    case 'tenantClient': {
      const id = cleanId(rawId);
      const client = await prisma.tenantClient.findFirst({
        where: { id, tenantId, ...(kind === 'owner' ? { clientType: 'OWNER' as const } : {}) },
        select: CLIENT_SELECT
      });
      if (!client) return null;
      const crm = await loadClientCrm(tenantId, client.details);
      return { ...client, crm };
    }

    case 'vendor': {
      const id = cleanUuid(rawId);
      return prisma.maintenanceVendor.findFirst({
        where: { id, tenant_id: tenantId },
        select: VENDOR_RESOLVE_SELECT
      });
    }

    case 'syndicate': {
      const id = cleanUuid(rawId);
      return prisma.syndicate.findFirst({ where: { id, tenantId }, select: SYNDICATE_RESOLVE_SELECT });
    }

    case 'coOwner': {
      const id = cleanId(rawId);
      const [contact, lots] = await Promise.all([
        prisma.crmContact.findFirst({ where: { id, tenantId }, select: CRM_CONTACT_SELECT }),
        // Lots de la copropriété de l'agence uniquement (pas de champ d'agence sur le lot : filtre relationnel).
        prisma.syndicateLot.findMany({
          where: { syndicate: { tenantId }, OR: [{ ownerContactId: id }, { coownerId: id }] },
          select: { lotNumber: true, syndicateId: true, syndicate: { select: { name: true } } },
          orderBy: { lotNumber: 'asc' },
          take: MAX_LIMIT
        })
      ]);
      // Un contact qui ne possède aucun lot n'est pas un « copropriétaire » : même erreur.
      if (!contact || lots.length === 0) return null;
      return { ...contact, lots };
    }

    case 'maintenanceTicket': {
      const id = cleanUuid(rawId);
      return prisma.maintenanceTicket.findFirst({
        where: { id, tenant_id: tenantId },
        select: TICKET_RESOLVE_SELECT
      });
    }

    case 'user': {
      const id = cleanId(rawId);
      // L'utilisateur désigné doit être membre ACTIF de l'agence (select explicite : pas de passwordHash).
      const membership = await prisma.membership.findFirst({
        where: { tenantId, userId: id, status: 'ACTIVE' },
        select: { user: { select: USER_PUBLIC_SELECT } }
      });
      return membership?.user ?? null;
    }

    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// resolveEntities
// ---------------------------------------------------------------------------

/**
 * Résout chaque étape `entity` renseignée (clé d'étape → identifiant), puis contrôle la cohérence
 * des étapes qui dépendent d'une autre (`dependsOn`). Les clés qui ne correspondent à aucune étape
 * de la définition sont ignorées (jamais résolues). Les étapes facultatives vides sont sautées ;
 * l'exigence des étapes obligatoires est contrôlée à la génération, pas ici.
 */
export async function resolveEntities(
  tenantId: string,
  def: DocumentDefinition,
  entities: Record<string, string>
): Promise<ResolvedEntities> {
  requireTenant(tenantId);
  const input = entities ?? {};

  const wanted: Array<{ stepKey: string; kind: EntityKind; id: unknown }> = [];
  for (const step of def.steps) {
    if (step.kind !== 'entity') continue;
    const id = Object.prototype.hasOwnProperty.call(input, step.key) ? input[step.key] : undefined;
    if (id === undefined || id === null || (typeof id === 'string' && id.trim() === '')) continue;
    wanted.push({ stepKey: step.key, kind: step.entity, id });
  }

  const resolvedList = await Promise.all(wanted.map(item => resolveEntity(tenantId, item.kind, item.id as string)));

  const resolved: ResolvedEntities = {};
  wanted.forEach((item, index) => {
    resolved[item.stepKey] = resolvedList[index];
  });

  for (const step of def.steps) {
    if (step.kind !== 'entity' || !step.dependsOn) continue;
    const parent = resolved[step.dependsOn];
    const child = resolved[step.key];
    if (parent && child && !areLinked(parent, child)) {
      throw new BadRequestError(t('Ces éléments ne sont pas liés entre eux.'));
    }
  }

  return resolved;
}

/** `true` / `false` si une règle de rattachement existe pour (a, b), `null` sinon. */
function linkedOneWay(a: ResolvedEntity, b: ResolvedEntity): boolean | null {
  const ra = a.record;
  const rb = b.record;

  if (a.kind === 'lease') {
    if (b.kind === 'property') return ra.property_id === b.id;
    if (b.kind === 'maintenanceTicket') return rb.lease_id === a.id;
    if (b.kind === 'tenantClient') {
      const coRenters = Array.isArray(ra.coRenters) ? (ra.coRenters as Array<{ renter_client_id?: string }>) : [];
      return (
        ra.primary_renter_client_id === b.id ||
        ra.owner_client_id === b.id ||
        coRenters.some(coRenter => coRenter.renter_client_id === b.id)
      );
    }
    // Un bail sans bailleur client enregistré ne contredit aucun propriétaire : pas de rejet.
    if (b.kind === 'owner') return ra.owner_client_id ? ra.owner_client_id === b.id : true;
  }

  if (a.kind === 'property') {
    if (b.kind === 'maintenanceTicket') return rb.property_id === a.id;
  }

  if (a.kind === 'maintenanceTicket' && b.kind === 'vendor') {
    return ra.assigned_vendor_id === b.id;
  }

  if (a.kind === 'syndicate' && b.kind === 'coOwner') {
    const lots = Array.isArray(rb.lots) ? (rb.lots as Array<{ syndicateId?: string }>) : [];
    return lots.some(lot => lot.syndicateId === a.id);
  }

  return null;
}

function areLinked(parent: ResolvedEntity, child: ResolvedEntity): boolean {
  return linkedOneWay(parent, child) ?? linkedOneWay(child, parent) ?? true;
}
