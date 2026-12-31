/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Agence témoin des tests « qui voit quoi » sur la fiche d'une agence : chaque
 * donnée qui ne doit pas sortir porte une valeur reconnaissable en majuscules
 * (SIGNATURE, CACHET, SECRET, META-INTERNE, NOTE-INTERNE, EMPREINTE, ACTIVEUR).
 */
import { matchesWhere } from './fake-prisma';

/** Projection fidèle à Prisma, filtres des relations imbriquées compris. */
export function read(value: any, args: any): any {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    let rows = value.filter(row => matchesWhere(row, args.where));
    if (args.orderBy?.issueDate === 'desc') rows = rows.sort((a, b) => b.issueDate - a.issueDate);
    if (args.take) rows = rows.slice(0, args.take);
    return rows.map(row => read(row, { ...args, where: undefined, take: undefined }));
  }
  const relations = args?.select ?? args?.include;
  if (!relations) return Object.fromEntries(Object.entries(value).filter(([key, v]) => !isRelation(key, v)));
  const base = args.select ? {} : read(value, {});
  for (const [key, wanted] of Object.entries(relations)) {
    if (wanted)
      base[key] =
        wanted === true && !isRelation(key, value[key]) ? value[key] : read(value[key], wanted === true ? {} : wanted);
  }
  return base;
}
const JSON_COLUMNS = ['details', 'metadata'];
const isRelation = (key: string, v: unknown) =>
  !JSON_COLUMNS.includes(key) && typeof v === 'object' && v !== null && !(v instanceof Date);

export const person = (id: string) => ({
  id,
  email: `${id}@agence.test`,
  fullName: `Nom ${id}`,
  passwordHash: 'EMPREINTE',
  lastLoginAt: new Date('2026-12-01')
});

const invoice = (id: string, status: string, day: number, extra: object = {}) => ({
  id,
  invoiceNumber: id,
  kind: 'PLATFORM',
  status,
  issueDate: new Date(Date.UTC(2026, 10, day)),
  amountTotal: '1000',
  notes: 'NOTE-INTERNE',
  ...extra
});

export const agency = (id: string) => ({
  id,
  name: `Agence ${id}`,
  slug: id,
  type: 'AGENCY',
  status: 'ACTIVE',
  isActive: true,
  legalName: `${id} SARL`,
  contactEmail: `${id}@contact.test`,
  contactPhone: '+2250102030405',
  timeZone: 'Africa/Abidjan',
  logoUrl: '/uploads/logos/x.png',
  documentSignaturePath: 'branding/SIGNATURE',
  documentStampPath: 'branding/CACHET',
  modules: [{ id: 'mod1', moduleKey: 'MODULE_AGENCY', enabled: true, enabledBy: 'ACTIVEUR' }],
  clients: [
    { id: 'cl1', userId: 'client1', clientType: 'OWNER', details: { note: 'SECRET' }, user: person('client1') }
  ],
  memberships: [{ id: 'm1', userId: 'admin', status: 'ACTIVE', invitedBy: 'root', user: person('admin') }],
  subscription: {
    id: 'sub1',
    status: 'ACTIVE',
    billingCycle: 'MONTHLY',
    comboDiscountPercent: '10',
    nextBillingAt: new Date('2027-01-01'),
    metadata: { interne: 'META-INTERNE' },
    invoices: [
      invoice('FA-BROUILLON', 'DRAFT', 28),
      invoice('FA-LOYER', 'ISSUED', 27, { kind: 'RENTAL' }),
      ...Array.from({ length: 12 }, (_, i) => invoice(`FA-${i + 1}`, i % 2 ? 'PAID' : 'ISSUED', i + 1))
    ]
  }
});

/** Rattache un membre ACTIF à une agence, avec un rôle portant ces permissions. */
export function joinAgency(db: any, userId: string, tenantId: string, permissions: string[]) {
  db.membership.rows.push({ id: `m-${userId}`, userId, tenantId, status: 'ACTIVE' });
  db.userRole.rows.push({
    id: `r-${userId}`,
    userId,
    tenantId,
    role: { scope: 'TENANT', tenantId: null, permissions: permissions.map(key => ({ permission: { key } })) }
  });
}

/** Délégué de plateforme : rôle PLATFORM portant ces permissions, sans appartenance à une agence. */
export function delegatePlatform(db: any, userId: string, permissions: string[]) {
  db.userRole.rows.push({
    id: `p-${userId}`,
    userId,
    tenantId: null,
    role: { scope: 'PLATFORM', tenantId: null, permissions: permissions.map(key => ({ permission: { key } })) }
  });
}
