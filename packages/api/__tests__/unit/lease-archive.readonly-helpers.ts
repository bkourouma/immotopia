/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Aides de `lease-archive.readonly-routes.test.ts` (spec 053, lot 6, critère 11) :
 * un client Prisma simulé où le bail est CLOS, et l'enregistrement de toute écriture.
 *
 * Principe : toute lecture renvoie une ligne « sac » qui répond à la plupart des services
 * (`id`, `tenantId`/`tenant_id`, `leaseId`/`lease_id` du bail clos, `lease`, `installment`…),
 * que `rows` précise par modèle. Toute écriture (create, update, delete, updateMany, upsert,
 * `$executeRaw`) est consignée dans `writes` : un bail clos n'en reçoit aucune.
 *
 * L'agence propriétaire des lignes est `TENANT` : une lecture qui filtre sur une autre
 * agence (`OTHER_TENANT`) ne trouve rien, comme en base (même 404 qu'un objet inexistant).
 */

const uuid = (n: string) => `${n.repeat(8)}-${n.repeat(4)}-4${n.repeat(3)}-8${n.repeat(3)}-${n.repeat(12)}`;

export const TENANT = uuid('1');
export const OTHER_TENANT = uuid('2');
export const USER = uuid('3');
export const LEASE = uuid('a');
export const OPEN_LEASE = uuid('b');
export const NOTICE = uuid('c');
export const EXIT = uuid('d');
export const CASE = uuid('e');
export const COST = uuid('f');
export const HEARING = uuid('7');
export const PLAN = uuid('8');
export const PARTNER = uuid('9');
export const DOC = uuid('5');
export const INSPECTION = uuid('4');
export const PHOTO = uuid('6');
export const INSTALLMENT = uuid('0');
export const PENALTY = '10101010-1010-4010-8010-101010101010';
export const DEPOSIT = '20202020-2020-4020-8020-202020202020';
export const PAYMENT = '30303030-3030-4030-8030-303030303030';
export const LINK = '40404040-4040-4040-8040-404040404040';
export const OTHER_CLIENT = '60606060-6060-4060-8060-606060606060';
export const PROPERTY = uuid('9');
export const CLIENT = '50505050-5050-4050-8050-505050505050';

const CLOSED_AT = new Date('2026-12-01T00:00:00.000Z');

export type Row = Record<string, any>;

export const WRITE_OPS = ['create', 'createMany', 'update', 'updateMany', 'delete', 'deleteMany', 'upsert'] as const;
const READ_ONE = ['findFirst', 'findUnique', 'findFirstOrThrow', 'findUniqueOrThrow'];

export interface MockState {
  /** Bail ciblé : clos (par défaut) ou ouvert. */
  leaseClosed: boolean;
  /** Surcharges de ligne par modèle (fusionnées sur le « sac »). */
  rows: Record<string, Row | null>;
  /** Résultat de `findMany` par modèle. */
  lists: Record<string, Row[]>;
  /** Écritures consignées : `modèle.opération` ou `$executeRaw`. */
  writes: string[];
  /** Lectures verrouillantes ou brutes consignées (`$queryRaw`). */
  raws: number;
}

export const state: MockState = { leaseClosed: true, rows: {}, lists: {}, writes: [], raws: 0 };

export function resetState(): void {
  state.leaseClosed = true;
  state.rows = {};
  state.lists = {};
  state.writes = [];
  state.raws = 0;
}

export function leaseRow(over: Row = {}): Row {
  return {
    id: LEASE,
    tenant_id: TENANT,
    status: 'ACTIVE',
    closed_at: state.leaseClosed ? CLOSED_AT : null,
    archived_at: null,
    lease_type: 'HABITATION',
    currency: 'FCFA',
    property_id: PROPERTY,
    primary_renter_client_id: CLIENT,
    owner_client_id: CLIENT,
    start_date: new Date('2024-01-01T00:00:00.000Z'),
    end_date: new Date('2026-11-30T00:00:00.000Z'),
    rent_amount: 100000,
    lease_number: 'BAIL-0001',
    ...over
  };
}

/** Ligne « sac » : répond à presque tous les accès d'avant la garde. */
function bag(): Row {
  return {
    id: uuid('a'),
    tenantId: TENANT,
    tenant_id: TENANT,
    leaseId: LEASE,
    lease_id: LEASE,
    lease: leaseRow(),
    installment: { id: INSTALLMENT, lease_id: LEASE, currency: 'FCFA', status: 'OVERDUE', lease: leaseRow() },
    status: 'OPEN',
    currency: 'FCFA',
    amount: 1000,
    steps: [],
    hearings: [],
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    updatedAt: new Date('2026-12-01T00:00:00.000Z')
  };
}

/** Lignes par défaut des modèles dont un service lit l'état avant la garde. */
function defaultRow(model: string): Row {
  switch (model) {
    case 'leaseNotice':
      return { ...bag(), id: NOTICE, status: 'NOTIFIED', kind: 'TENANT_NOTICE', terminationEventId: null };
    case 'leaseExit':
      return { ...bag(), id: EXIT, status: 'OPEN', keysReturnedAt: null, finalStatement: null };
    case 'legalCase':
      return { ...bag(), id: CASE, status: 'OPEN', ownerConsentStatus: 'PENDING', track: 'HABITATION' };
    case 'legalCaseCost':
      return { ...bag(), id: COST, legalCaseId: CASE };
    case 'legalCaseHearing':
      return { ...bag(), id: HEARING, legalCaseId: CASE };
    case 'paymentPlan':
      return { ...bag(), id: PLAN, status: 'ACTIVE' };
    case 'rentalPenalty':
      return {
        ...bag(),
        id: PENALTY,
        override_reason: null,
        installment: { id: INSTALLMENT, lease_id: LEASE, currency: 'FCFA', status: 'OVERDUE', lease: leaseRow() }
      };
    case 'rentalInstallment':
      return {
        ...bag(),
        id: INSTALLMENT,
        lease_id: LEASE,
        status: 'OVERDUE',
        due_date: new Date('2026-10-05T00:00:00.000Z'),
        lease: leaseRow()
      };
    case 'rentalSecurityDeposit':
      return { ...bag(), id: DEPOSIT, lease_id: LEASE, held_amount: 100000, collected_amount: 100000 };
    case 'rentalDocument':
      return {
        ...bag(),
        id: DOC,
        origin: 'UPLOADED',
        type: 'OTHER',
        legal_case_id: null,
        notice_id: null,
        exit_id: null,
        lease_id: LEASE
      };
    case 'leaseInspection':
      return { ...bag(), id: INSPECTION, status: 'DRAFT', type: 'ENTRY', photos: [] };
    case 'leaseInspectionPhoto':
      return { ...bag(), id: PHOTO, inspectionId: INSPECTION };
    default:
      return bag();
  }
}

function rowFor(model: string, where?: Row): Row | null {
  const owner = where?.tenantId ?? where?.tenant_id;
  if (typeof owner === 'string' && owner !== TENANT) return null;
  // `rows[modèle] = null` : aucune ligne (lecture vide).
  if (model in state.rows && state.rows[model] === null) return null;
  // Aucune ligne de réglages : les valeurs par défaut s'appliquent.
  if (model === 'rentalLeaseEndingSettings') return null;
  if (model === 'rentalLease') {
    if (where?.id !== undefined && where.id !== LEASE && where.id !== OPEN_LEASE) return null;
    return leaseRow({
      ...(where?.id === OPEN_LEASE ? { id: OPEN_LEASE, closed_at: null } : {}),
      ...state.rows.rentalLease
    });
  }
  return { ...defaultRow(model), ...state.rows[model] };
}

function modelMock(model: string): any {
  return new Proxy(
    {},
    {
      get: (_t, op: string) => {
        if (op === 'then') return undefined;
        return async (args: Row = {}) => {
          if ((WRITE_OPS as readonly string[]).includes(op)) {
            state.writes.push(`${model}.${op}`);
            return { ...defaultRow(model), ...(args?.data ?? {}) };
          }
          if (READ_ONE.includes(op)) {
            const found = rowFor(model, args?.where);
            if (!found && op.endsWith('OrThrow')) throw new Error(`${model}: introuvable`);
            return found;
          }
          if (op === 'findMany') return state.lists[model] ?? [];
          if (op === 'count') return state.lists[model]?.length ?? 0;
          if (op === 'aggregate') return { _sum: {}, _count: 0, _max: {}, _min: {} };
          if (op === 'groupBy') return [];
          return null;
        };
      }
    }
  );
}

const models = new Map<string, any>();

/** Client Prisma simulé : à brancher par `jest.mock('../../src/utils/database', …)`. */
export const prismaMock: any = new Proxy(
  {},
  {
    get: (_t, prop: string) => {
      if (prop === 'then') return undefined;
      if (prop === '$transaction') {
        return async (arg: unknown) =>
          typeof arg === 'function' ? (arg as (tx: unknown) => unknown)(prismaMock) : Promise.all(arg as unknown[]);
      }
      if (prop === '$queryRaw' || prop === '$queryRawUnsafe') {
        return async () => {
          state.raws += 1;
          return [{ id: LEASE, tenant_id: TENANT, lease_id: LEASE, count: 0 }];
        };
      }
      if (prop === '$executeRaw' || prop === '$executeRawUnsafe') {
        return async (strings?: unknown) => {
          // Verrou consultatif de transaction : ce n'est pas une écriture de donnée.
          const sql = Array.isArray(strings) ? strings.join('') : String(strings ?? '');
          if (/pg_advisory/.test(sql)) return 0;
          state.writes.push('$executeRaw');
          return 0;
        };
      }
      if (prop.startsWith('$')) return async () => undefined;
      if (!models.has(prop)) models.set(prop, modelMock(prop));
      return models.get(prop);
    }
  }
);
