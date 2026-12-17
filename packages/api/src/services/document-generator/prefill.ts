import { prisma } from '../../utils/database';
import { t } from '../../i18n';
import { BadRequestError } from '../../middleware/error-middleware';
import { TENANT_IDENTITY_SELECT, issuerFromTenant } from '../../lib/documents/document-branding';
import { NON_RENSEIGNE, joinPresent, propertyTypeLabel } from '../document-context-helpers';
import {
  LEASE_STATUS_LABELS,
  TICKET_CATEGORY_LABELS,
  TICKET_PRIORITY_LABELS,
  TICKET_STATUS_LABELS,
  contactFullName,
  resolveEntities
} from './entity-resolvers';
import type {
  DocumentDefinition,
  EntityKind,
  FieldDef,
  GeneratorActor,
  GeneratorContext,
  PrefillResponse,
  ResolvedEntities,
  ResolvedEntity
} from './types';

/**
 * Chemins de préremplissage supportés (`FieldDef.prefill`, variables `{{...}}` des gabarits).
 * Une racine absente (étape facultative non renseignée) n'existe pas : `getPath` rend `undefined`.
 * Un champ vide est ABSENT de l'arbre (jamais `null`, jamais « undefined » affiché).
 *
 * - today                    : date du jour ISO (YYYY-MM-DD).
 * - agency.*                 : identité de l'agence (Tenant). `rccm` : l'agence n'a pas encore de
 *                              champ RCCM, donc toujours absent ; `taxId` : n° de contribuable des
 *                              paramètres financiers (absent s'il n'est pas saisi).
 * - property.*               : bien (`surface` = surface habitable ; `type` = libellé français).
 * - lease.*                  : bail (montants en nombres, dates ISO, `status` en français ;
 *                              `renter*` = locataire principal, `owner*` = bailleur client du bail,
 *                              absents si le bail n'en a pas).
 * - contact.*                : fiche CRM.
 * - owner.* / tenantClient.* : client de l'agence (propriétaire / locataire…) ; nom, téléphone et
 *                              adresse viennent de sa fiche CRM liée, à défaut de ses coordonnées.
 * - vendor.*                 : prestataire de maintenance. `contactName` : le modèle n'a pas de
 *                              champ « interlocuteur » -> toujours absent.
 * - maintenanceTicket.*      : ticket de maintenance. `reference` = « T- » + 8 premiers caractères
 *                              de l'identifiant (le modèle n'a pas de numéro).
 * - user.*                   : utilisateur DÉSIGNÉ à l'étape `user` (membre actif de l'agence).
 * - actor.*                  : utilisateur qui génère le document.
 * - syndicate.*              : copropriété.
 * - coOwner.*                : copropriétaire = fiche CRM propriétaire d'un lot ; `lotLabel` liste
 *                              ses lots (« Lot A12 (Résidence X), ... »).
 */
export const SUPPORTED_PREFILL_PATHS: readonly string[] = [
  'today',
  'agency.name',
  'agency.legalName',
  'agency.address',
  'agency.city',
  'agency.phone',
  'agency.email',
  'agency.rccm',
  'agency.taxId',
  'property.id',
  'property.title',
  'property.reference',
  'property.address',
  'property.zone',
  'property.type',
  'property.surface',
  'property.rooms',
  'lease.id',
  'lease.number',
  'lease.status',
  'lease.startDate',
  'lease.endDate',
  'lease.rentAmount',
  'lease.serviceChargeAmount',
  'lease.securityDepositAmount',
  'lease.currency',
  'lease.dueDay',
  'lease.renterName',
  'lease.renterPhone',
  'lease.renterEmail',
  'lease.renterAddress',
  'lease.ownerName',
  'lease.ownerPhone',
  'lease.ownerEmail',
  'contact.id',
  'contact.fullName',
  'contact.phone',
  'contact.email',
  'contact.address',
  'owner.id',
  'owner.fullName',
  'owner.phone',
  'owner.email',
  'owner.address',
  'tenantClient.id',
  'tenantClient.fullName',
  'tenantClient.phone',
  'tenantClient.email',
  'tenantClient.address',
  'vendor.id',
  'vendor.name',
  'vendor.contactName',
  'vendor.phone',
  'vendor.email',
  'vendor.address',
  'vendor.specialty',
  'maintenanceTicket.id',
  'maintenanceTicket.reference',
  'maintenanceTicket.title',
  'maintenanceTicket.description',
  'maintenanceTicket.category',
  'maintenanceTicket.priority',
  'maintenanceTicket.status',
  'user.id',
  'user.fullName',
  'user.email',
  'actor.fullName',
  'actor.email',
  'syndicate.id',
  'syndicate.name',
  'syndicate.address',
  'coOwner.id',
  'coOwner.fullName',
  'coOwner.phone',
  'coOwner.email',
  'coOwner.lotLabel'
];

// ---------------------------------------------------------------------------
// getPath
// ---------------------------------------------------------------------------

/**
 * Valeur d'un chemin pointé (`lease.rentAmount`, `values.items.0.name`) dans un arbre d'objets /
 * tableaux. `undefined` si un maillon manque. Seules les propriétés PROPRES sont lues (jamais
 * `__proto__`, `constructor`, ni une méthode héritée). `null` est rendu comme `undefined`.
 */
export function getPath(ctx: unknown, path: string): unknown {
  if (typeof path !== 'string' || path === '') return undefined;
  let current: unknown = ctx;
  for (const segment of path.split('.')) {
    if (segment === '' || current === null || current === undefined || typeof current !== 'object') return undefined;
    if (!Object.prototype.hasOwnProperty.call(current, segment)) return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current === null ? undefined : current;
}

// ---------------------------------------------------------------------------
// Conversions « prêtes à afficher »
// ---------------------------------------------------------------------------

function text(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

/** `joinPresent` rend « — » quand tout est vide : ici, un champ vide est absent. */
function joined(parts: Array<string | null | undefined>, separator = ', '): string | undefined {
  const result = joinPresent(parts, separator);
  return result === NON_RENSEIGNE ? undefined : result;
}

function isoDate(value: unknown): string | undefined {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value.toISOString().slice(0, 10);
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  return undefined;
}

/** Decimal Prisma, nombre ou chaîne numérique -> nombre fini, sinon `undefined`. */
function toNumber(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const parsed = typeof value === 'number' ? value : Number(String(value));
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** Retire les clés vides : un champ vide n'existe pas dans le contexte. */
/**
 * Devise affichée : le franc CFA s'écrit « FCFA » quel que soit son code (XOF, CFA, F CFA), comme dans
 * les écrans locatifs ; toute autre devise (GNF, EUR…) est conservée telle quelle.
 */
export function displayCurrency(code: string | undefined): string | undefined {
  if (!code) return undefined;
  const normalized = code.replace(/\s/g, '').toUpperCase();
  return normalized === 'XOF' || normalized === 'CFA' || normalized === 'FCFA' ? 'FCFA' : code;
}

function compact(source: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined || value === null) continue;
    if (typeof value === 'string' && value.trim() === '') continue;
    result[key] = value;
  }
  return result;
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

function parseDetails(details: unknown): Record<string, unknown> {
  if (typeof details === 'string') {
    try {
      return asRecord(JSON.parse(details)) ?? {};
    } catch {
      return {};
    }
  }
  return asRecord(details) ?? {};
}

interface PersonIdentity {
  fullName?: string;
  phone?: string;
  email?: string;
  address?: string;
}

/** Coordonnées d'une fiche CRM. */
function identityFromContact(contact: Record<string, unknown> | null): PersonIdentity {
  if (!contact) return {};
  return {
    fullName: contactFullName({
      firstName: text(contact.firstName),
      lastName: text(contact.lastName),
      legalName: text(contact.legalName)
    }),
    phone: text(contact.phonePrimary) ?? text(contact.phoneSecondary) ?? text(contact.whatsappNumber),
    email: text(contact.email),
    address: joined([text(contact.address), text(contact.district), text(contact.city)])
  };
}

/**
 * Coordonnées d'un client de l'agence : la fiche CRM liée prime, puis l'utilisateur
 * (nom, e-mail), puis le JSON `details` du client.
 */
function identityFromClient(
  client: Record<string, unknown> | null,
  crm: Record<string, unknown> | null
): PersonIdentity {
  const fromCrm = identityFromContact(crm);
  const user = asRecord(client?.user);
  const details = parseDetails(client?.details);
  return {
    fullName: fromCrm.fullName ?? text(user?.fullName) ?? text(details.fullName) ?? text(details.name),
    phone: fromCrm.phone ?? text(details.phone) ?? text(details.telephone) ?? text(details.mobile),
    email: fromCrm.email ?? text(user?.email) ?? text(details.email),
    address: fromCrm.address ?? text(details.address)
  };
}

function personContext(identity: PersonIdentity, id: string): Record<string, unknown> {
  return compact({ id, ...identity });
}

// ---------------------------------------------------------------------------
// buildGeneratorContext
// ---------------------------------------------------------------------------

function buildEntityContext(entity: ResolvedEntity): Record<string, unknown> {
  const record = entity.record;
  switch (entity.kind) {
    case 'property':
      return compact({
        id: entity.id,
        title: text(record.title),
        reference: text(record.internalReference),
        address: text(record.address),
        zone: text(record.locationZone),
        type: typeof record.propertyType === 'string' ? propertyTypeLabel(record.propertyType) : undefined,
        surface: toNumber(record.surfaceArea),
        rooms: toNumber(record.rooms)
      });

    case 'lease': {
      const renter = identityFromClient(asRecord(record.primaryRenter), asRecord(record.renterCrm));
      const owner = identityFromClient(asRecord(record.ownerClient), asRecord(record.ownerCrm));
      const status = typeof record.status === 'string' ? record.status : undefined;
      return compact({
        id: entity.id,
        number: text(record.lease_number),
        status: status ? (LEASE_STATUS_LABELS[status] ?? status) : undefined,
        startDate: isoDate(record.start_date),
        endDate: isoDate(record.end_date),
        rentAmount: toNumber(record.rent_amount),
        serviceChargeAmount: toNumber(record.service_charge_amount),
        securityDepositAmount: toNumber(record.security_deposit_amount),
        currency: displayCurrency(text(record.currency)),
        dueDay: toNumber(record.due_day_of_month),
        renterName: renter.fullName,
        renterPhone: renter.phone,
        renterEmail: renter.email,
        renterAddress: renter.address,
        ownerName: owner.fullName,
        ownerPhone: owner.phone,
        ownerEmail: owner.email
      });
    }

    case 'contact':
      return personContext(identityFromContact(record), entity.id);

    case 'owner':
    case 'tenantClient':
      return personContext(identityFromClient(record, asRecord(record.crm)), entity.id);

    case 'coOwner': {
      const lots = Array.isArray(record.lots) ? (record.lots as Array<Record<string, unknown>>) : [];
      const lotLabel = joined(
        lots.map(lot => {
          const number = text(lot.lotNumber);
          const syndicateName = text(asRecord(lot.syndicate)?.name);
          if (!number) return undefined;
          return syndicateName ? `Lot ${number} (${syndicateName})` : `Lot ${number}`;
        })
      );
      return compact({ ...personContext(identityFromContact(record), entity.id), lotLabel });
    }

    case 'vendor': {
      const specialties = Array.isArray(record.specialties)
        ? (record.specialties as unknown[]).map(text).filter((item): item is string => item !== undefined)
        : [];
      return compact({
        id: entity.id,
        name: text(record.name),
        phone: text(record.phone),
        email: text(record.email),
        address: text(record.address),
        specialty: specialties.length > 0 ? specialties.join(', ') : undefined
      });
    }

    case 'syndicate':
      return compact({ id: entity.id, name: text(record.name), address: text(record.address) });

    case 'maintenanceTicket': {
      const category = typeof record.category === 'string' ? record.category : undefined;
      const priority = typeof record.priority === 'string' ? record.priority : undefined;
      const status = typeof record.status === 'string' ? record.status : undefined;
      return compact({
        id: entity.id,
        reference: `T-${entity.id.replace(/-/g, '').slice(0, 8).toUpperCase()}`,
        title: text(record.title),
        description: text(record.description),
        category: category ? (TICKET_CATEGORY_LABELS[category] ?? category) : undefined,
        priority: priority ? (TICKET_PRIORITY_LABELS[priority] ?? priority) : undefined,
        status: status ? (TICKET_STATUS_LABELS[status] ?? status) : undefined
      });
    }

    case 'user':
      return compact({ id: entity.id, fullName: text(record.fullName), email: text(record.email) });

    default:
      return {};
  }
}

/**
 * Contexte de préremplissage ET de rendu : `today`, `agency`, `actor`, puis une racine par
 * `EntityKind` présent dans `resolved` (si deux étapes portent le même kind, la PREMIÈRE dans
 * l'ordre des étapes l'emporte). Aucun objet Prisma brut n'y figure.
 */
export async function buildGeneratorContext(
  tenantId: string,
  resolved: ResolvedEntities,
  actor: GeneratorActor
): Promise<GeneratorContext> {
  if (!tenantId || actor?.tenantId !== tenantId) {
    throw new BadRequestError(t('Contexte tenant requis pour les opérations sur les biens.'));
  }

  const [tenant, actorUser] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId }, select: TENANT_IDENTITY_SELECT }),
    // L'acteur vient de la requête authentifiée, jamais du corps : lecture par identifiant, colonnes explicites.
    prisma.user.findUnique({ where: { id: actor.userId }, select: { fullName: true, email: true } })
  ]);

  const issuer = issuerFromTenant(tenant);
  const context: GeneratorContext = {
    today: new Date().toISOString().slice(0, 10),
    agency: compact({
      name: issuer.name,
      legalName: issuer.legalName ?? undefined,
      address: issuer.address ?? undefined,
      city: text(tenant?.city),
      phone: issuer.phone ?? undefined,
      email: issuer.email ?? undefined,
      rccm: issuer.rccm ?? undefined,
      taxId: issuer.taxId ?? undefined
    }),
    actor: compact({ fullName: text(actorUser?.fullName), email: text(actorUser?.email) })
  };

  const seen = new Set<EntityKind>();
  for (const entity of Object.values(resolved ?? {})) {
    if (seen.has(entity.kind)) continue;
    seen.add(entity.kind);
    context[entity.kind] = buildEntityContext(entity);
  }
  return context;
}

// ---------------------------------------------------------------------------
// computePrefill
// ---------------------------------------------------------------------------

/** Valeur du contexte convertie au type du champ ; `undefined` si elle n'est pas utilisable. */
function coerceForField(field: FieldDef, raw: unknown): unknown {
  switch (field.type) {
    case 'money':
    case 'number':
      return toNumber(raw);
    case 'date':
      return isoDate(raw);
    case 'checkbox':
      return typeof raw === 'boolean' ? raw : undefined;
    case 'multiselect': {
      const items = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
      const strings = items
        .map(item => (typeof item === 'number' ? String(item) : text(item)))
        .filter(x => x !== undefined);
      return strings.length > 0 ? strings : undefined;
    }
    case 'select': {
      const value = typeof raw === 'number' ? String(raw) : text(raw);
      if (value === undefined) return undefined;
      if (field.options && !field.options.some(option => option.value === value)) return undefined;
      return value;
    }
    default:
      return typeof raw === 'number' ? String(raw) : text(raw);
  }
}

const frNumber = (value: number) =>
  value.toLocaleString('fr-FR', { maximumFractionDigits: 2 }).replace(/[\u202f\u00a0]/g, ' ');

function formatDateFr(iso: string): string {
  const [year, month, day] = iso.split('-');
  return `${day}/${month}/${year}`;
}

function formatValue(field: FieldDef, value: unknown, ctx: GeneratorContext): string {
  if (typeof value === 'number') {
    if (field.type === 'money') {
      const currency = text(getPath(ctx, 'lease.currency'));
      return currency ? `${frNumber(value)} ${currency}` : frNumber(value);
    }
    return frNumber(value);
  }
  if (typeof value === 'boolean') return value ? t('Oui') : t('Non');
  if (Array.isArray(value)) return value.map(item => formatValue(field, item, ctx)).join(', ');
  if (typeof value === 'string') {
    if (field.type === 'date') return formatDateFr(value);
    const option = field.options?.find(candidate => candidate.value === value);
    return option ? option.label : value;
  }
  return String(value);
}

/** Nom lisible de l'entité d'une racine du contexte. */
function entityDisplay(kind: EntityKind, ctx: GeneratorContext): string | undefined {
  const get = (path: string) => text(getPath(ctx, `${kind}.${path}`));
  switch (kind) {
    case 'property':
    case 'maintenanceTicket':
      return get('title');
    case 'lease':
      return joined([get('number'), get('renterName')], ' — ');
    case 'vendor':
    case 'syndicate':
      return get('name');
    default:
      return get('fullName');
  }
}

/**
 * Valeurs préremplies des champs portant `prefill` (types convertis, clé absente si la donnée
 * manque et qu'il n'y a pas de `default`) + résumé lisible (entités choisies, puis valeurs).
 */
export function computePrefill(def: DocumentDefinition, ctx: GeneratorContext): PrefillResponse {
  const values: Record<string, unknown> = {};
  const summary: PrefillResponse['summary'] = [];

  for (const step of def.steps) {
    if (step.kind !== 'entity') continue;
    if (!asRecord(ctx[step.entity])) continue;
    const value = entityDisplay(step.entity, ctx);
    if (value) summary.push({ label: t(step.label), value });
  }

  for (const step of def.steps) {
    if (step.kind !== 'form') continue;
    for (const field of step.fields) {
      if (!field.prefill) continue;
      let value = coerceForField(field, getPath(ctx, field.prefill));
      if (value === undefined && field.default !== undefined) value = field.default;
      if (value === undefined) continue;
      values[field.key] = value;
      summary.push({ label: t(field.label), value: formatValue(field, value, ctx) });
    }
  }

  const currency = text(getPath(ctx, 'lease.currency'));
  return currency ? { values, summary, currency } : { values, summary };
}

// ---------------------------------------------------------------------------
// prefillFor
// ---------------------------------------------------------------------------

/** Point d'entrée du contrôleur : résout les entités (dans l'agence), construit le contexte, préremplit. */
export async function prefillFor(
  tenantId: string,
  def: DocumentDefinition,
  entities: Record<string, string>,
  actor: GeneratorActor
): Promise<PrefillResponse> {
  const resolved = await resolveEntities(tenantId, def, entities);
  const ctx = await buildGeneratorContext(tenantId, resolved, actor);
  return computePrefill(def, ctx);
}
