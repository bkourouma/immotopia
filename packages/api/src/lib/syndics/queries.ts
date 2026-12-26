import { LotType, Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { conflict, notFound, tenantIsolationError, unprocessableEntity } from '../errors';
import {
  computeLatePenalty,
  computeOutstanding,
  deriveChargeCallStatus,
  isJournalEntryBalanced,
  isZeroDecimalCurrency,
  roundMoney,
  roundMoneyForCurrency
} from './finance-utils';
import {
  computeMeetingAttendance,
  computeResolutionTally,
  DEFAULT_MAJORITY_RULE,
  type MajorityLot
} from './meeting-majority';
// Ecart recette (lot syndic-ecarts, T2) : votant d'un lot a la date de l'AG.
import { presentLotOwners, pickPrimaryOwnerProfile, syncLotOwnerFromProfilesTx } from './lot-owner';
import { toMajorityLotsAt, votersAt, type LotOwnerProfileForVoters } from './meeting-voters';
import {
  LOT_OWNER_PROFILE_SELECT_FOR_VOTERS,
  MEETING_CONTACT_SELECT,
  loadMeetingLots,
  normalizeOwnerProfilesForVoters
} from './meeting-lots';
import { lockMeetingTx, recomputeMeetingResultsTx } from './meeting-results';
import { assertBelongsToTenant } from '../../utils/tenant-ownership';
import { logger } from '../../utils/logger';
import { escapeLike } from '../../utils/like-escape';
import { ensureSyndicChartTemplateTx } from './syndic-chart-template';
import { attachBudgetActuals } from './budget-actuals';
// Lot S2 (audit S1) : le logo prive de la copropriete est supprime avec elle.
import { deleteBrandingImage } from '../documents/branding-storage';
// Spec 045 (R12) : les MP4 des AG partent avec la copropriete supprimee.
import { collectRecordingsForCascade, purgeCascadedRecordings } from './meeting-recording-cleanup';
// Shared client: a second `new PrismaClient()` here doubled the connection
// pool and escaped the graceful-shutdown handlers in utils/database.
import { prisma, type PrismaTransactionClient } from '../../utils/database';
// Grand livre partage avec les futurs comptes de tiers (decision D1, lot 1) :
// extrait de ce fichier vers lib/finance/ledger.ts, sans changement de comportement.
import { appendOwnerAccountTransactionTx } from '../finance/ledger';
// Lot S2 : compte de lot et role CRM extraits vers owner-account-tx.ts, partages
// avec l'affectation des paiements (charge-allocation.ts).
import { ensureCrmRoleForContact, ensureOwnerAccountForLotTx } from './owner-account-tx';
import {
  applyLotAdvanceTx,
  CHARGE_CALL_ALLOCATIONS_INCLUDE,
  compareLotIdsForLocking,
  consumeAdvancesForDebitTx,
  lockLotTx,
  sortLotIdsForLocking,
  paidFromAllocations,
  recordLotPaymentTx,
  withAllocationPayments
} from './charge-allocation';
import { toCents, fromCents } from './charge-allocation-plan';
import {
  allocateCharge,
  allocationPrecisionFor,
  ChargeAllocationError,
  parseLotTypeRates,
  type AllocationResult,
  type ChargeAllocationMethodKey
} from './charge-allocation-methods';
import {
  applyChronologicalBalances,
  chronologicalBalanceStrictlyBefore,
  type RunningBalanceMovement
} from './owner-account-running-balance';
// Lot S3 : recus et quittances emis dans la transaction, livres apres le commit.
import {
  issueQuittancesAfterAdvanceTx,
  issueReceiptsForPaymentTx,
  toDocumentRefs,
  type IssuedChargeDocument
} from './charge-receipts';
import { scheduleChargeDocumentDelivery } from './charge-receipt-delivery';
import {
  assertFundCurrency,
  assertFundOfSyndicate,
  assertFundsOfSyndicate,
  creditFundsForAllocationsTx,
  lockFundsTx,
  recordFundMovementTx,
  type FundCreditItem
} from './fund-credits';
import { recurrenceStepMonths, resolvePeriodBounds, shiftPeriodBounds, type PeriodBounds } from './period';
// Lot S4 : quote-part annuelle du budget divisee par le nombre de periodes.
import { annualShareForPeriod } from './charge-schedule-periods';
import { AppError, ConflictError, NotFoundError, QuotaExceededError } from '../../middleware/error-middleware';
import { pendingDeclarationsByCall } from './declared-payment/declaration-queries';
import { isOverdue as isDeclarationReviewOverdue } from './declared-payment/business-days';
import { getDeclaredPaymentRules } from './declared-payment/settings';
import { t } from '../../i18n';
import { logAuditEvent, recordAuditEvent } from '../../services/audit-service';
import { AuditActionKey } from '../../types/audit-types';
import {
  ACTIVE_SYNDICATE_STATUSES,
  assertCapacityTx,
  LOT_QUOTA_REACHED_REASON,
  resolveLotScope,
  syncLotActivationsTx
} from '../../services/lot-registry-service';

const isCountedSyndicateStatus = (status: string) => (ACTIVE_SYNDICATE_STATUSES as readonly string[]).includes(status);

export type PaginationInput = {
  page?: number;
  limit?: number;
};

export type DateRangeInput = {
  from?: Date;
  to?: Date;
};

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const SYNDICATE_DOCUMENT_TYPES = [
  'REGULATION',
  'GENERAL_MEETING_MINUTES',
  'DIAGNOSTIC',
  'INSURANCE',
  'BUDGET',
  'OTHER'
] as const;

/**
 * C3 — un profil proprietaire/locataire de lot pointe vers un CrmContact; sans
 * ce controle, un contact d'une autre agence pouvait etre attache a un lot
 * (IDOR silencieux: le contact n'a pas de lien direct avec la copropriete
 * dans le schema, seul ce controle applicatif l'empeche).
 */
async function assertContactBelongsToTenant(tenantId: string, contactId: string) {
  const contact = await prisma.crmContact.findFirst({
    where: { id: contactId, tenantId },
    select: { id: true }
  });
  if (!contact) {
    throw notFound('Contact introuvable ou inaccessible');
  }
}

export function buildPagination(pagination?: PaginationInput) {
  const page = Math.max(DEFAULT_PAGE, Number(pagination?.page ?? DEFAULT_PAGE));
  const limit = Math.min(MAX_LIMIT, Math.max(1, Number(pagination?.limit ?? DEFAULT_LIMIT)));
  return {
    page,
    limit,
    skip: (page - 1) * limit,
    take: limit
  };
}

export function buildDateRangeFilter(field: string, range?: DateRangeInput): Record<string, Prisma.DateTimeFilter> {
  if (!range?.from && !range?.to) {
    return {};
  }

  return {
    [field]: {
      ...(range.from ? { gte: range.from } : {}),
      ...(range.to ? { lte: range.to } : {})
    } as Prisma.DateTimeFilter
  };
}

export async function assertSyndicateTenantOwnership(tenantId: string, syndicateId: string) {
  const syndicate = await prisma.syndicate.findFirst({
    where: {
      id: syndicateId,
      tenantId,
      status: {
        not: 'IN_LIQUIDATION'
      }
    },
    select: { id: true }
  });

  if (!syndicate) {
    throw tenantIsolationError('Copropriete introuvable pour ce tenant');
  }
}

async function syncSyndicateLotCount(tx: PrismaTransactionClient, tenantId: string, syndicateId: string) {
  const totalLots = await tx.syndicateLot.count({
    where: { syndicateId }
  });

  await tx.syndicate.update({
    where: { id: syndicateId, tenantId },
    data: { totalLots }
  });
}

/**
 * Lot S1 : l'agence mandante designee doit appartenir a l'agence. Un mandant
 * d'une autre agence repond comme un mandant inexistant (404).
 */
async function assertMandatingAgencyOfTenant(tenantId: string, mandatingAgencyId: string | null | undefined) {
  await assertBelongsToTenant(prisma, 'syndicMandatingAgency', mandatingAgencyId, tenantId, {
    message: 'Agence mandante introuvable.'
  });
}

/**
 * Ecart recette (lot syndic-ecarts, T1) : `buildPagination()` etait appele
 * sans argument, tronquant silencieusement la liste a `DEFAULT_LIMIT` (20)
 * copropretes des que l'agence en avait davantage. `page`/`limit` sont
 * desormais transmis par le controleur (query string validee par
 * `paginationQuerySchema`), et la reponse porte `total`/`totalPages` — meme
 * filtre (`tenantId`, statut hors liquidation) pour la page et le compte.
 */
export async function listSyndicatesByTenant(tenantId: string, pagination?: PaginationInput) {
  const pager = buildPagination(pagination);
  const where: Prisma.SyndicateWhereInput = {
    tenantId,
    status: {
      not: 'IN_LIQUIDATION'
    }
  };

  const [items, total] = await Promise.all([
    prisma.syndicate.findMany({
      where,
      include: {
        // Le compte complet (pas seulement lots/chargeCalls) permet a la liste
        // web de savoir, sans requete supplementaire, si le bouton
        // « Supprimer » doit etre desactive (ecart recette #8 : seule une
        // copropriete vide peut etre supprimee — voir
        // `deleteEmptySyndicateByTenant`).
        // Lot S1 : resume du mandant, expose par toSyndicateResponse.
        mandatingAgency: { select: { id: true, name: true } },
        _count: {
          select: {
            lots: true,
            chargeCalls: true,
            budgets: true,
            generalMeetings: true,
            documents: true,
            serviceContracts: true,
            incidents: true
          }
        }
      },
      skip: pager.skip,
      take: pager.take,
      orderBy: { createdAt: 'desc' }
    }),
    prisma.syndicate.count({ where })
  ]);

  return {
    items,
    total,
    page: pager.page,
    limit: pager.limit,
    totalPages: Math.ceil(total / pager.limit)
  };
}

/**
 * Recherche libre sur les lots d'une copropriété (`GET …/lots?search=`) :
 * numéro du lot, bien lié (titre, adresse) et propriétaire(s) ACTUEL(S)
 * (nom, prénom, raison sociale, e-mail du contact). Le type de lot est un
 * enum : Prisma n'y applique pas `contains`.
 */
export function buildSyndicateLotsSearchWhere(search: string, now: Date = new Date()): Prisma.SyndicateLotWhereInput {
  const contains = { contains: escapeLike(search), mode: 'insensitive' as const };
  return {
    OR: [
      { lotNumber: contains },
      { property: { title: contains } },
      { property: { address: contains } },
      {
        ownerProfiles: {
          some: {
            isActive: true,
            ownedSince: { lte: now },
            AND: [{ OR: [{ ownedUntil: null }, { ownedUntil: { gt: now } }] }],
            contact: {
              OR: [{ firstName: contains }, { lastName: contains }, { legalName: contains }, { email: contains }]
            }
          }
        }
      }
    ]
  };
}

/**
 * `lotsOptions` (facultatif) restreint les lots renvoyés : sans lui, la liste
 * complète et le même ordre qu'avant. Avec `take`, un tri stable (numéro, id).
 */
export async function getSyndicateWithLotsAndStats(
  tenantId: string,
  syndicateId: string,
  lotsOptions: { where?: Prisma.SyndicateLotWhereInput; take?: number } = {}
) {
  return prisma.syndicate.findFirst({
    where: {
      id: syndicateId,
      tenantId,
      status: {
        not: 'IN_LIQUIDATION'
      }
    },
    include: {
      property: {
        include: {
          // Unités de l'immeuble : seulement celles de l'agence ou sous mandat
          // actif de l'agence (même filtre que `childAccessWhere` de
          // property-service, TEN-01), et seulement les champs d'identification :
          // jamais des lignes Property complètes d'une autre agence.
          containerChildren: {
            where: { OR: [{ tenantId }, { mandates: { some: { tenantId, isActive: true } } }] },
            select: { id: true, internalReference: true, title: true, propertyType: true }
          }
        }
      },
      lots: {
        ...(lotsOptions.where ? { where: lotsOptions.where } : {}),
        ...(lotsOptions.take
          ? { take: lotsOptions.take, orderBy: [{ lotNumber: 'asc' as const }, { id: 'asc' as const }] }
          : {}),
        include: {
          property: {
            include: {
              owner: {
                select: {
                  id: true,
                  email: true,
                  fullName: true
                }
              }
            }
          },
          coowner: true,
          // Proprietaires actuels (indivision) : lus par `presentLotOwners`, jamais exposes tels quels.
          ownerProfiles: {
            select: {
              id: true,
              contactId: true,
              ownershipPercentage: true,
              ownedSince: true,
              ownedUntil: true,
              isActive: true,
              // Acces au portail copropriétaire : meme champ que « Profils et incidents », sans requete en plus.
              portalAccessEnabled: true,
              contact: { select: { id: true, firstName: true, lastName: true, legalName: true, email: true } }
            }
          },
          tenantAssignments: {
            where: { isActive: true },
            include: {
              contact: true
            },
            orderBy: [{ createdAt: 'desc' }]
          },
          // Profils locataires actuels (QA2 lot 4) : select minimal, jamais le contact entier.
          tenantProfiles: {
            where: { isCurrent: true, OR: [{ tenantUntil: null }, { tenantUntil: { gt: new Date() } }] },
            select: {
              id: true,
              contactId: true,
              isCurrent: true,
              tenantSince: true,
              tenantUntil: true,
              contact: { select: { id: true, firstName: true, lastName: true, legalName: true } }
            },
            orderBy: [{ tenantSince: 'desc' }]
          }
        }
      },
      funds: true,
      mandatingAgency: { select: { id: true, name: true } }
    }
  });
}

export async function createSyndicateWithDefaults(
  tenantId: string,
  data: {
    propertyId?: string;
    name: string;
    address?: string;
    registrationNo?: string | null;
    fiscalYear?: number;
    syndicManagerId?: string;
    cadastralReference?: string | null;
    totalLots?: number;
    totalBuildings?: number;
    totalGeneralShares?: number;
    mandatingAgencyId?: string | null;
  }
) {
  await assertMandatingAgencyOfTenant(tenantId, data.mandatingAgencyId);

  if (data.propertyId) {
    const property = await prisma.property.findFirst({
      where: {
        id: data.propertyId,
        tenantId
      },
      select: {
        id: true,
        propertyType: true
      }
    });

    if (!property) {
      throw notFound('Immeuble introuvable ou inaccessible');
    }

    if (property.propertyType !== 'IMMEUBLE') {
      throw unprocessableEntity('La property liee au syndic doit etre de type IMMEUBLE');
    }

    const existing = await prisma.syndicate.findFirst({
      where: {
        propertyId: data.propertyId,
        tenantId
      },
      select: { id: true }
    });

    if (existing) {
      throw unprocessableEntity('Cette property est deja liee a une copropriete');
    }
  }

  if (data.syndicManagerId) {
    const manager = await prisma.crmContact.findFirst({
      where: {
        id: data.syndicManagerId,
        tenantId
      },
      select: { id: true }
    });
    if (!manager) {
      throw notFound('Syndic manager introuvable ou inaccessible');
    }
  }

  // Une copropriete ACTIVE consomme la capacite COPROPRIETES (D14) : controle
  // sous le verrou d'agence, dans la transaction de la creation.
  return prisma.$transaction(async tx => {
    await assertCapacityTx(tx, tenantId, 'COPROPRIETES');
    return tx.syndicate.create({
      data: {
        propertyId: data.propertyId ?? undefined,
        name: data.name,
        address: data.address ?? '',
        registrationNo: data.registrationNo ?? undefined,
        fiscalYear: data.fiscalYear ?? 1,
        syndicManagerId: data.syndicManagerId ?? undefined,
        cadastralReference: data.cadastralReference ?? undefined,
        totalLots: data.totalLots ?? 0,
        totalBuildings: data.totalBuildings ?? 1,
        totalGeneralShares: data.totalGeneralShares ?? undefined,
        mandatingAgencyId: data.mandatingAgencyId ?? undefined,
        tenantId
      }
    });
  });
}

export async function updateSyndicateByTenant(
  tenantId: string,
  syndicateId: string,
  data: {
    propertyId?: string;
    name?: string;
    address?: string;
    registrationNo?: string | null;
    fiscalYear?: number;
    syndicManagerId?: string | null;
    cadastralReference?: string | null;
    totalLots?: number;
    totalBuildings?: number;
    status?: 'ACTIVE' | 'IN_LIQUIDATION' | 'IN_DISPUTE';
    regulationDocUrl?: string | null;
    totalGeneralShares?: number | null;
    mandatingAgencyId?: string | null;
  }
) {
  const existing = await prisma.syndicate.findFirst({
    where: {
      id: syndicateId,
      tenantId
    },
    select: { id: true, status: true }
  });

  if (!existing) {
    throw notFound('Copropriété introuvable ou inaccessible');
  }

  if (data.propertyId) {
    const property = await prisma.property.findFirst({
      where: { id: data.propertyId, tenantId },
      select: { id: true, propertyType: true }
    });
    if (!property) {
      throw notFound('Immeuble introuvable ou inaccessible');
    }
    if (property.propertyType !== 'IMMEUBLE') {
      throw unprocessableEntity('La property liee au syndic doit etre de type IMMEUBLE');
    }
  }

  if (data.syndicManagerId) {
    const manager = await prisma.crmContact.findFirst({
      where: { id: data.syndicManagerId, tenantId },
      select: { id: true }
    });
    if (!manager) {
      throw notFound('Syndic manager introuvable ou inaccessible');
    }
  }

  await assertMandatingAgencyOfTenant(tenantId, data.mandatingAgencyId);

  const statusChanges = data.status !== undefined && data.status !== existing.status;
  if (!statusChanges) {
    return prisma.syndicate.update({
      where: { id: syndicateId, tenantId },
      data
    });
  }

  // Changement de statut : la copropriete et ses lots principaux entrent dans
  // la reserve (ACTIVE, IN_DISPUTE) ou en sortent (IN_LIQUIDATION), D2/D14.
  return prisma.$transaction(async tx => {
    if (!isCountedSyndicateStatus(existing.status) && isCountedSyndicateStatus(data.status as string)) {
      await assertCapacityTx(tx, tenantId, 'COPROPRIETES');
    }
    const updated = await tx.syndicate.update({
      where: { id: syndicateId, tenantId },
      data
    });
    await syncLotActivationsTx(tx, tenantId, { syndicateIds: [syndicateId] }, { reason: `SYNDICATE_${data.status}` });
    return updated;
  });
}

/**
 * Suppression definitive d'une copropriete — seulement si elle est vide.
 *
 * Anciennement `archiveSyndicateByTenant` : le nom promettait un archivage
 * (statut, corbeille) que le code n'a jamais fait — c'etait deja un
 * `prisma.syndicate.delete` en cascade sur les lots, appels de charges, AG,
 * documents, contrats et incidents (ecart recette #8,
 * docs/recette/SCENARIO_SYNDIC_MODULES.md). Sans migration pour ajouter un
 * statut d'archivage a `SyndicateStatus`, la seule option sure est de refuser
 * la suppression tant qu'il reste la moindre donnee liee, et de renommer la
 * fonction pour qu'elle dise ce qu'elle fait reellement.
 *
 * Garde-fou (spec 045, R12) : les enregistrements d'AG sont releves dans la
 * transaction (409 si l'un est en cours) puis leurs fichiers effaces apres le commit.
 */
export async function deleteEmptySyndicateByTenant(
  tenantId: string,
  syndicateId: string,
  actorUserId: string | null = null
) {
  const existing = await prisma.syndicate.findFirst({
    where: {
      id: syndicateId,
      tenantId
    },
    // Le logo prive (s'il existe) est releve AVANT la suppression pour
    // pouvoir supprimer le fichier une fois la ligne effacee en base.
    select: { id: true, logoPath: true }
  });

  if (!existing) {
    throw notFound('Copropriété introuvable ou inaccessible');
  }

  const [lots, budgets, chargeCalls, meetings, documents, contracts, incidents, ownerAccounts, chargePayments] =
    await Promise.all([
      prisma.syndicateLot.count({ where: { syndicateId } }),
      prisma.syndicateBudget.count({ where: { syndicateId } }),
      prisma.chargeCall.count({ where: { syndicateId } }),
      prisma.generalMeeting.count({ where: { syndicateId } }),
      prisma.syndicateDocument.count({ where: { syndicateId } }),
      prisma.maintenanceContract.count({ where: { syndicateId } }),
      prisma.syndicateIncident.count({ where: { syndicateId } }),
      // Relations Restrict (audit 2026-10) : comptes coproprietaires et paiements encaisses.
      prisma.ownerAccount.count({ where: { syndicateId } }),
      prisma.chargePayment.count({ where: { lot: { syndicateId } } })
    ]);

  // Prélèvements automatiques (relations Restrict) : créancier, remises et imports de retours rattachés à la
  // copropriété. Sans ce contrôle, la suppression finissait en erreur de clé étrangère (500) au lieu d'un 409.
  const [directDebitCreditors, directDebitRemittances, directDebitReturnImports] = await Promise.all([
    prisma.directDebitCreditor.count({ where: { syndicateId } }),
    prisma.directDebitRemittance.count({ where: { syndicateId } }),
    prisma.directDebitReturnImport.count({ where: { syndicateId } })
  ]);

  if (
    lots +
      budgets +
      chargeCalls +
      meetings +
      documents +
      contracts +
      incidents +
      ownerAccounts +
      chargePayments +
      directDebitCreditors +
      directDebitRemittances +
      directDebitReturnImports >
    0
  ) {
    throw conflict(
      'Cette copropriete a des lots, des appels de charges, des paiements, des comptes coproprietaires, des assemblees ou des documents : elle ne peut pas etre supprimee.'
    );
  }

  // Suppression : perimetre releve AVANT la suppression, comme pour toute
  // autre sortie du registre des lots (il n'y a normalement aucun lot ici
  // puisque la copropriete est vide, mais on garde la meme mecanique que les
  // autres operations de `syncLotActivationsTx` par coherence).
  const { row: deleted, recordings } = await prisma.$transaction(async tx => {
    const recordings = await collectRecordingsForCascade(
      tx,
      tenantId,
      { kind: 'SYNDICATE', syndicateId },
      'SYNDICATE_DELETED',
      actorUserId
    );
    const scope = await resolveLotScope(tx, tenantId, { syndicateIds: [syndicateId] });
    const row = await tx.syndicate.delete({
      where: { id: syndicateId, tenantId }
    });
    await syncLotActivationsTx(tx, tenantId, scope, { reason: 'SYNDICATE_DELETED' });
    return { row, recordings };
  });

  // MP4 et objets S3 des AG : effaces apres le commit, au mieux (ne leve jamais).
  await purgeCascadedRecordings(recordings);

  // Logo prive de la copropriete : supprime apres coup, jamais bloquant pour
  // la suppression elle-meme (deleteBrandingImage journalise et n'echoue
  // jamais, meme fichier deja absent).
  await deleteBrandingImage(tenantId, existing.logoPath);

  return deleted;
}

const LOT_NUMBER_DUPLICATE_MESSAGE = 'Ce numéro de lot existe déjà dans la copropriété';

/** Normalise un numéro de lot : espaces de bord retirés (la casse est ignorée à la comparaison). */
function normalizeLotNumber(value: string): string {
  return value.trim();
}

function lotNumberConflict(): ConflictError {
  return new ConflictError(LOT_NUMBER_DUPLICATE_MESSAGE, [
    { field: 'lotNumber', message: LOT_NUMBER_DUPLICATE_MESSAGE }
  ]);
}

/**
 * BUG-2026-09-30-025 : le numéro de lot est unique dans une copropriété, sans
 * égard à la casse ni aux espaces de bord (« A1 » = « a1 »). Contrôle fait
 * AVANT toute écriture dérivée (tantièmes, compte du lot, quota) ; l'index
 * unique `syndicate_lots_syndicate_lot_number_uniq` garantit la règle en base
 * face à deux requêtes concurrentes (voir `rethrowLotNumberRace`).
 */
async function assertLotNumberAvailable(
  client: Pick<PrismaTransactionClient, 'syndicateLot'>,
  syndicateId: string,
  lotNumber: string,
  excludeLotId?: string
): Promise<void> {
  const duplicate = await client.syndicateLot.findFirst({
    where: {
      syndicateId,
      lotNumber: { equals: normalizeLotNumber(lotNumber), mode: 'insensitive' },
      ...(excludeLotId ? { id: { not: excludeLotId } } : {})
    },
    select: { id: true }
  });
  if (duplicate) throw lotNumberConflict();
}

const PROPERTY_ALREADY_LINKED_MESSAGE = 'Ce bien est déjà rattaché à un lot de copropriété.';

/** P2002 sur l'unicité de `SyndicateLot.propertyId` (et non sur le numéro de lot). */
function isPropertyLinkViolation(error: unknown): boolean {
  const target = (error as { meta?: { target?: unknown } } | null)?.meta?.target;
  const text = Array.isArray(target) ? target.join(',') : typeof target === 'string' ? target : '';
  return /property_id|propertyId/.test(text);
}

function propertyLinkConflict(): ConflictError {
  return new ConflictError(PROPERTY_ALREADY_LINKED_MESSAGE, [
    { field: 'propertyId', message: PROPERTY_ALREADY_LINKED_MESSAGE }
  ]);
}

/** Une course entre deux requêtes est arrêtée par l'index unique : même réponse 409. */
function rethrowLotNumberRace(error: unknown): never {
  if ((error as { code?: string } | null)?.code === 'P2002') {
    throw isPropertyLinkViolation(error) ? propertyLinkConflict() : lotNumberConflict();
  }
  throw error;
}

/**
 * Tantiemes speciaux (ex. ascenseur) d'un lot cree. La valeur saisie
 * (`specialShares`) est enregistree telle quelle ; vide ou null = aucun
 * tantieme special (le lot pese 0 dans une repartition « tantiemes speciaux »).
 * Sans `specialShares`, l'ancien contrat `isParkingIncluded` recopie les
 * tantiemes generaux ; sinon null.
 */
function resolveCreateSpecialShares(data: {
  tantiemes: number;
  specialShares?: number | null;
  isParkingIncluded?: boolean;
}): number | null {
  if (data.specialShares !== undefined) {
    return data.specialShares === null ? null : Math.round(data.specialShares);
  }
  return data.isParkingIncluded ? Math.round(data.tantiemes) : null;
}

/**
 * Hypothese H7 : si la copropriete porte un total de reference des tantiemes
 * (`totalGeneralShares`) et que la somme des tantiemes de TOUS ses lots en
 * differe, renvoie une phrase d'avertissement (non bloquante). Sans total de
 * reference ou somme egale : tableau vide.
 */
export async function computeLotSharesWarnings(tenantId: string, syndicateId: string): Promise<string[]> {
  const syndicate = await prisma.syndicate.findFirst({
    where: { id: syndicateId, tenantId },
    select: { totalGeneralShares: true }
  });
  const reference = syndicate?.totalGeneralShares;
  if (reference === null || reference === undefined) return [];
  const aggregate = await prisma.syndicateLot.aggregate({
    where: { syndicateId, syndicate: { tenantId } },
    _sum: { generalShares: true }
  });
  const sum = aggregate._sum.generalShares ?? 0;
  if (sum === reference) return [];
  return [
    t('Le total des tantièmes des lots ({{sum}}) diffère du total de référence de la copropriété ({{reference}}).', {
      sum,
      reference
    })
  ];
}

/**
 * TEN-02 : un bien rattache a un lot appartient a l'agence (meme NotFoundError
 * qu'un bien inexistant) et n'est pas un immeuble parent. Partage par la creation
 * et la mise a jour de lot.
 */
async function assertLotPropertyAssignable(tenantId: string, propertyId: string) {
  const property = await prisma.property.findFirst({
    where: { id: propertyId, tenantId },
    select: { id: true, propertyType: true }
  });

  if (!property) {
    throw new NotFoundError('Sous-propriete introuvable ou inaccessible');
  }

  if (property.propertyType === 'IMMEUBLE') {
    throw unprocessableEntity(
      'Un lot ne peut pas etre un immeuble parent; selectionnez une unite (appartement, villa, bureau, etc.)'
    );
  }
}

/** Un bail reference par un locataire de lot appartient a l'agence (NotFoundError sinon). */
async function assertLeaseBelongsToTenant(tenantId: string, leaseId: string | null | undefined) {
  await assertBelongsToTenant(prisma, 'rentalLease', leaseId, tenantId, {
    tenantField: 'tenant_id',
    message: 'Bail introuvable ou inaccessible'
  });
}

export async function createSyndicateLot(
  tenantId: string,
  data: {
    syndicateId: string;
    propertyId?: string | null;
    coownerId?: string | null;
    lotNumber: string;
    lotType: LotType;
    tantiemes: number;
    surface?: number | null;
    floor?: number | null;
    specialShares?: number | null;
    ownerSince?: Date | null;
    isParkingIncluded?: boolean;
  }
) {
  const syndicate = await prisma.syndicate.findFirst({
    where: { id: data.syndicateId, tenantId },
    select: { id: true, propertyId: true }
  });

  if (!syndicate) {
    throw notFound('Copropriété introuvable ou inaccessible');
  }

  // Un lot de copropriete (parking, cave...) peut ne pas avoir de bien lie :
  // il est alors cree directement au niveau de la copropriete. Cf. modele
  // Prisma SyndicateLot.propertyId (optionnel) et
  // docs/recette/SCENARIO_SYNDIC_ABONNEMENT.md (lot MC1).
  if (data.propertyId) {
    await assertLotPropertyAssignable(tenantId, data.propertyId);
  }

  if (data.coownerId) {
    const coowner = await prisma.crmContact.findFirst({
      where: { id: data.coownerId, tenantId },
      select: { id: true }
    });
    if (!coowner) {
      throw notFound('Coproprietaire introuvable ou inaccessible');
    }
  }

  const lotNumber = normalizeLotNumber(data.lotNumber);

  return prisma
    .$transaction(async tx => {
      await assertLotNumberAvailable(tx, data.syndicateId, lotNumber);

      if (data.coownerId) {
        await ensureCrmRoleForContact(tx, tenantId, data.coownerId, 'COOWNER');
      }

      const lot = await tx.syndicateLot.create({
        data: {
          syndicateId: data.syndicateId,
          propertyId: data.propertyId ?? null,
          coownerId: data.coownerId ?? undefined,
          ownerContactId: data.coownerId ?? undefined,
          lotNumber,
          lotType: data.lotType,
          generalShares: Math.round(data.tantiemes),
          specialShares: resolveCreateSpecialShares(data),
          ownerSince: data.ownerSince ?? null
        }
      });

      await syncSyndicateLotCount(tx, tenantId, data.syndicateId);
      // Lot principal d'une copropriete active : compte dans la reserve (D2).
      await syncLotActivationsTx(tx, tenantId, { syndicateLotIds: [lot.id] });

      return lot;
    })
    .catch(rethrowLotNumberRace);
}

function inferLotTypeFromPropertyType(
  propertyType:
    | 'APPARTEMENT'
    | 'STUDIO'
    | 'DUPLEX_TRIPLEX'
    | 'CHAMBRE_COLOCATION'
    | 'MAISON_VILLA'
    | 'LOT_PROGRAMME_NEUF'
    | 'PARKING_BOX'
    | 'BUREAU'
    | 'BOUTIQUE_COMMERCIAL'
    | 'ENTREPOT_INDUSTRIEL'
    | 'TERRAIN'
    | 'IMMEUBLE'
): LotType {
  switch (propertyType) {
    case 'APPARTEMENT':
    case 'STUDIO':
    case 'DUPLEX_TRIPLEX':
    case 'CHAMBRE_COLOCATION':
    case 'MAISON_VILLA':
    case 'LOT_PROGRAMME_NEUF':
      return 'APARTMENT';
    case 'PARKING_BOX':
      return 'PARKING';
    case 'BUREAU':
      return 'OFFICE';
    case 'BOUTIQUE_COMMERCIAL':
      return 'COMMERCIAL';
    default:
      return 'OTHER';
  }
}

function inferLotNumberFromProperty(property: { internalReference: string; title: string; id: string }) {
  return property.internalReference || property.title || property.id;
}

export async function importLotsFromPropertiesBySyndicate(
  tenantId: string,
  syndicateId: string,
  propertyIds: string[]
) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);

  const selectedProperties = await prisma.property.findMany({
    where: {
      tenantId,
      id: { in: Array.from(new Set(propertyIds)) }
    },
    select: {
      id: true,
      propertyType: true,
      internalReference: true,
      title: true,
      owner: {
        select: {
          email: true
        }
      }
    }
  });

  const selectedIds = new Set(selectedProperties.map(property => property.id));
  const notFoundPropertyIds = propertyIds.filter(id => !selectedIds.has(id));

  const buildingIds = selectedProperties
    .filter(property => property.propertyType === 'IMMEUBLE')
    .map(property => property.id);

  const buildingChildren = buildingIds.length
    ? await prisma.property.findMany({
        where: {
          tenantId,
          containerParentId: { in: buildingIds }
        },
        select: {
          id: true,
          propertyType: true,
          internalReference: true,
          title: true,
          containerParentId: true,
          owner: {
            select: {
              email: true
            }
          }
        }
      })
    : [];

  const directProperties = selectedProperties
    .filter(property => property.propertyType !== 'IMMEUBLE')
    .map(property => ({
      ...property,
      containerParentId: null as string | null
    }));

  const candidatesById = new Map<
    string,
    {
      id: string;
      propertyType:
        | 'APPARTEMENT'
        | 'MAISON_VILLA'
        | 'STUDIO'
        | 'DUPLEX_TRIPLEX'
        | 'CHAMBRE_COLOCATION'
        | 'BUREAU'
        | 'BOUTIQUE_COMMERCIAL'
        | 'ENTREPOT_INDUSTRIEL'
        | 'TERRAIN'
        | 'IMMEUBLE'
        | 'PARKING_BOX'
        | 'LOT_PROGRAMME_NEUF';
      internalReference: string;
      title: string;
      containerParentId: string | null;
      owner: {
        email: string;
      } | null;
    }
  >();

  directProperties.forEach(property => {
    candidatesById.set(property.id, property);
  });
  buildingChildren.forEach(property => {
    candidatesById.set(property.id, property);
  });

  const candidates = Array.from(candidatesById.values()).filter(property => property.propertyType !== 'IMMEUBLE');
  if (candidates.length === 0) {
    return {
      created: [],
      skipped: [],
      notFoundPropertyIds,
      message: 'Aucune unite importable trouvee dans la selection'
    };
  }

  const ownerEmails = Array.from(
    new Set(
      candidates
        .map(property => property.owner?.email?.trim().toLowerCase())
        .filter((email): email is string => Boolean(email))
    )
  );

  const ownerContacts = ownerEmails.length
    ? await prisma.crmContact.findMany({
        where: {
          tenantId,
          email: { in: ownerEmails }
        },
        select: {
          id: true,
          email: true
        }
      })
    : [];

  const ownerContactByEmail = new Map<string, string>();
  ownerContacts.forEach(contact => {
    const email = contact.email?.trim().toLowerCase();
    if (email) {
      ownerContactByEmail.set(email, contact.id);
    }
  });

  const existingLots = await prisma.syndicateLot.findMany({
    where: {
      propertyId: {
        in: candidates.map(property => property.id)
      }
    },
    select: {
      id: true,
      syndicateId: true,
      propertyId: true,
      syndicate: {
        select: {
          status: true
        }
      }
    }
  });

  // Auto-release links coming from liquidated syndicates.
  const liquidatedLotIds = existingLots.filter(lot => lot.syndicate.status === 'IN_LIQUIDATION').map(lot => lot.id);

  if (liquidatedLotIds.length > 0) {
    await prisma.syndicateLot.updateMany({
      where: { id: { in: liquidatedLotIds } },
      data: { propertyId: null }
    });
  }

  const existingByPropertyId = new Map<string, { id: string; syndicateId: string }>();
  existingLots
    .filter(lot => lot.syndicate.status !== 'IN_LIQUIDATION')
    .forEach(lot => {
      if (lot.propertyId) {
        existingByPropertyId.set(lot.propertyId, { id: lot.id, syndicateId: lot.syndicateId });
      }
    });

  const created: Array<{ lotId: string; propertyId: string; lotNumber: string; sourceBuildingId: string | null }> = [];
  const skipped: Array<{ propertyId: string; reason: string }> = [];

  for (const property of candidates) {
    const existingLot = existingByPropertyId.get(property.id);
    if (existingLot) {
      skipped.push({
        propertyId: property.id,
        reason:
          existingLot.syndicateId === syndicateId
            ? 'Propriete deja importee dans cette copropriete'
            : 'Propriete deja liee a une autre copropriete'
      });
      continue;
    }

    const lotType = inferLotTypeFromPropertyType(property.propertyType);
    const lotNumber = normalizeLotNumber(inferLotNumberFromProperty(property));
    const tantiemes = 1;

    const ownerContactId = property.owner?.email
      ? ownerContactByEmail.get(property.owner.email.trim().toLowerCase()) || null
      : null;

    // Une transaction par ligne : en `enforce` avec la politique BLOCK, la
    // ligne qui depasserait la reserve de lots est annulee et ecartee
    // (« Quota de lots atteint ») ; les suivantes qui ne consomment rien
    // (parking, bien deja compte) passent encore. BILL_OVERAGE / WARN_ONLY :
    // tout passe.
    let lot: { id: string };
    try {
      lot = await prisma.$transaction(async tx => {
        await assertLotNumberAvailable(tx, syndicateId, lotNumber);
        if (ownerContactId) {
          await ensureCrmRoleForContact(tx, tenantId, ownerContactId, 'COOWNER');
        }

        const createdLot = await tx.syndicateLot.create({
          data: {
            syndicateId,
            propertyId: property.id,
            coownerId: ownerContactId ?? undefined,
            ownerContactId: ownerContactId ?? undefined,
            lotNumber,
            lotType,
            generalShares: tantiemes,
            specialShares: lotType === 'PARKING' ? tantiemes : null
          },
          select: {
            id: true
          }
        });
        await syncLotActivationsTx(tx, tenantId, { syndicateLotIds: [createdLot.id] });
        return createdLot;
      });
    } catch (error) {
      if ((error as { code?: string } | null)?.code === 'P2002' || error instanceof ConflictError) {
        // Numéro déjà pris dans la copropriété : le bien est écarté, pas d'échec global.
        skipped.push({
          propertyId: property.id,
          reason: t(isPropertyLinkViolation(error) ? PROPERTY_ALREADY_LINKED_MESSAGE : LOT_NUMBER_DUPLICATE_MESSAGE)
        });
        continue;
      }
      if (!(error instanceof QuotaExceededError)) throw error;
      skipped.push({ propertyId: property.id, reason: t(LOT_QUOTA_REACHED_REASON) });
      continue;
    }

    created.push({
      lotId: lot.id,
      propertyId: property.id,
      lotNumber,
      sourceBuildingId: property.containerParentId ?? null
    });
  }

  await syncSyndicateLotCount(prisma, tenantId, syndicateId);

  return {
    created,
    skipped,
    notFoundPropertyIds,
    summary: {
      requested: propertyIds.length,
      importable: candidates.length,
      created: created.length,
      skipped: skipped.length
    }
  };
}

/**
 * Un lot désactivé, supprimé ou dont les tantièmes changent ne doit plus
 * figurer dans la répartition déjà calculée des budgets non clôturés : sans
 * cela, le prochain appel budgétaire réutilise l'ancienne répartition (le lot
 * y est encore appelé et la somme des parts ne vaut plus le budget).
 */
async function refreshOpenBudgetAllocations(tenantId: string, syndicateId: string) {
  const budgets = await prisma.syndicateBudget.findMany({
    where: { syndicateId, status: { not: 'CLOSED' }, allocations: { some: {} } },
    select: { id: true }
  });
  for (const budget of budgets) {
    try {
      await recomputeBudgetAllocationsByBudget(tenantId, syndicateId, budget.id);
    } catch (error) {
      // Plus aucun lot, budget clôturé entre-temps : rien à répartir.
      if (!(error instanceof AppError)) throw error;
      logger.warn('Budget allocations not refreshed after lot change', { tenantId, syndicateId, budgetId: budget.id });
    }
  }
}

export async function updateSyndicateLotByTenant(
  tenantId: string,
  syndicateId: string,
  lotId: string,
  data: {
    propertyId?: string | null;
    coownerId?: string | null;
    lotNumber?: string;
    lotType?: LotType;
    tantiemes?: number;
    surface?: number | null;
    floor?: number | null;
    specialShares?: number | null;
    ownerSince?: Date | null;
    isParkingIncluded?: boolean;
  }
) {
  const existing = await prisma.syndicateLot.findFirst({
    where: { id: lotId, syndicateId, syndicate: { tenantId } },
    select: { id: true, propertyId: true }
  });

  if (!existing) {
    throw notFound('Lot introuvable ou inaccessible');
  }

  if (data.lotNumber !== undefined) {
    data = { ...data, lotNumber: normalizeLotNumber(data.lotNumber) };
  }

  // TEN-02 : meme controle d'agence et meme regle IMMEUBLE que la creation.
  if (data.propertyId) {
    await assertLotPropertyAssignable(tenantId, data.propertyId);
  }

  if (data.coownerId) {
    const contact = await prisma.crmContact.findFirst({
      where: { id: data.coownerId, tenantId },
      select: { id: true }
    });
    if (!contact) {
      throw notFound('Coproprietaire introuvable ou inaccessible');
    }
  }

  const updated = await prisma
    .$transaction(async tx => {
      if (data.lotNumber !== undefined) {
        await assertLotNumberAvailable(tx, syndicateId, data.lotNumber, lotId);
      }
      if (data.coownerId) {
        await ensureCrmRoleForContact(tx, tenantId, data.coownerId, 'COOWNER');
      }

      const updatedLot = await tx.syndicateLot.update({
        where: { id: lotId },
        data: {
          ...(Object.prototype.hasOwnProperty.call(data, 'propertyId') ? { propertyId: data.propertyId ?? null } : {}),
          ...(Object.prototype.hasOwnProperty.call(data, 'coownerId')
            ? { coownerId: data.coownerId ?? null, ownerContactId: data.coownerId ?? null }
            : {}),
          ...(Object.prototype.hasOwnProperty.call(data, 'lotNumber') ? { lotNumber: data.lotNumber } : {}),
          ...(Object.prototype.hasOwnProperty.call(data, 'lotType') ? { lotType: data.lotType } : {}),
          ...(Object.prototype.hasOwnProperty.call(data, 'tantiemes')
            ? { generalShares: data.tantiemes !== undefined ? Math.round(data.tantiemes) : undefined }
            : {}),
          // La valeur saisie l'emporte ; absente, l'ancien `isParkingIncluded` s'applique.
          ...(Object.prototype.hasOwnProperty.call(data, 'specialShares')
            ? { specialShares: data.specialShares === null ? null : Math.round(data.specialShares ?? 0) }
            : Object.prototype.hasOwnProperty.call(data, 'isParkingIncluded')
              ? { specialShares: data.isParkingIncluded ? Math.round(data.tantiemes ?? 0) : null }
              : {}),
          ...(Object.prototype.hasOwnProperty.call(data, 'ownerSince') ? { ownerSince: data.ownerSince ?? null } : {})
        }
      });
      // Type de lot ou bien rattache modifies : le lot entre, sort ou change de cle (D2).
      // Tantiemes modifies : un lot ramene a 0 sort de la reserve (et y revient s'il retrouve des tantiemes).
      if (
        data.lotType !== undefined ||
        data.tantiemes !== undefined ||
        Object.prototype.hasOwnProperty.call(data, 'propertyId')
      ) {
        await syncLotActivationsTx(tx, tenantId, {
          syndicateLotIds: [lotId],
          propertyIds: [existing.propertyId, updatedLot.propertyId]
        });
      }
      return updatedLot;
    })
    .catch(rethrowLotNumberRace);
  if (data.tantiemes !== undefined) {
    await refreshOpenBudgetAllocations(tenantId, syndicateId);
  }
  return updated;
}

/**
 * BUG-2026-09-30-078 : suppression d'un lot saisi par erreur. Refusee (409) des
 * qu'il porte un mouvement — appel de charges, paiement, recu, ecriture, vote,
 * incident, relance... — car l'historique doit rester intact : on propose alors
 * de le DESACTIVER (tantiemes a 0 : exclu de la cle de repartition, de la
 * reserve de lots et des appels futurs, mais conserve). Sans mouvement, le lot
 * et ses rattachements vides sont supprimes et la place est liberee dans la
 * jauge LOTS (`syncLotActivationsTx`).
 */
export async function deleteSyndicateLotByTenant(tenantId: string, syndicateId: string, lotId: string) {
  const existing = await prisma.syndicateLot.findFirst({
    where: { id: lotId, syndicateId, syndicate: { tenantId } },
    select: { id: true, propertyId: true, lotNumber: true }
  });
  if (!existing) {
    throw notFound('Lot introuvable ou inaccessible');
  }

  const deleted = await prisma.$transaction(async tx => {
    await lockLotTx(tx, lotId);
    const counts = await Promise.all([
      tx.chargeCall.count({ where: { lotId } }),
      tx.chargePayment.count({ where: { lotId } }),
      tx.syndicChargeReceipt.count({ where: { lotId } }),
      tx.journalEntryLine.count({ where: { lotId } }),
      tx.gMVote.count({ where: { lotId } }),
      tx.syndicateIncident.count({ where: { lotId } }),
      tx.incidentCostImputation.count({ where: { lotId } }),
      tx.paymentReminder.count({ where: { lotId } }),
      tx.latePaymentPenalty.count({ where: { lotId } }),
      tx.paymentSchedule.count({ where: { lotId } }),
      tx.ownerAccountTransaction.count({ where: { account: { lotId } } }),
      // Relations Restrict : sans ce controle, la suppression finirait en P2003 generique.
      tx.syndicOnlineCheckout.count({ where: { lotId } }),
      tx.syndicPaymentDeclarationLine.count({ where: { lotId } }),
      tx.directDebitMandate.count({ where: { lotId } }),
      tx.directDebitRemittanceLine.count({ where: { lotId } }),
      tx.gMAttendance.count({ where: { lotId } }),
      // Compte coproprietaire au solde non nul : l'argent du lot ne disparait pas avec lui.
      tx.ownerAccount.count({ where: { lotId, NOT: { balance: 0 } } })
    ]);
    if (counts.some(count => count > 0)) {
      const message = t(
        "Le lot {{lot}} a des mouvements (appels de charges, paiements, reçus, mandats de prélèvement, déclarations de paiement, pointage…) : il ne peut pas être supprimé. Désactivez-le pour l'exclure de la clé de répartition et des appels futurs.",
        { lot: existing.lotNumber }
      );
      throw new ConflictError(message, [{ field: 'lotId', message }]);
    }

    // Aucun mouvement : les rattachements restants (repartitions de budget,
    // profils, compte vide du lot) partent avec lui.
    await tx.budgetAllocation.deleteMany({ where: { lotId } });
    await tx.lotOwnerProfile.deleteMany({ where: { lotId } });
    await tx.lotTenantProfile.deleteMany({ where: { lotId } });
    await tx.lotTenantAssignment.deleteMany({ where: { lotId } });
    await tx.ownerAccount.deleteMany({ where: { lotId } });
    await tx.syndicateLot.delete({ where: { id: lotId } });

    await syncSyndicateLotCount(tx, tenantId, syndicateId);
    await syncLotActivationsTx(
      tx,
      tenantId,
      { syndicateLotIds: [lotId], propertyIds: existing.propertyId ? [existing.propertyId] : [] },
      { reason: 'LOT_DELETED' }
    );
    return { id: lotId };
  });
  await refreshOpenBudgetAllocations(tenantId, syndicateId);
  return deleted;
}

export async function addLotTenantBySyndicate(
  tenantId: string,
  syndicateId: string,
  lotId: string,
  data: {
    tenantId: string;
    startDate: Date;
    endDate?: Date;
    leaseId?: string;
    notes?: string;
  }
) {
  const [lot, tenantContact] = await Promise.all([
    prisma.syndicateLot.findFirst({
      where: {
        id: lotId,
        syndicateId,
        syndicate: { tenantId }
      },
      select: { id: true }
    }),
    prisma.crmContact.findFirst({
      where: {
        id: data.tenantId,
        tenantId
      },
      select: { id: true }
    })
  ]);

  if (!lot) {
    throw notFound('Lot introuvable ou inaccessible');
  }
  if (!tenantContact) {
    throw notFound('Contact locataire introuvable ou inaccessible');
  }
  await assertLeaseBelongsToTenant(tenantId, data.leaseId);

  return prisma.$transaction(async tx => {
    // Le nouveau locataire remplace l'actuel : l'ancienne affectation est close, et son historique garde une date
    // de fin (celle d'entrée du nouveau) au lieu d'une affectation « terminée » sans fin.
    await tx.lotTenantAssignment.updateMany({
      where: {
        lotId,
        isActive: true,
        endDate: null,
        startDate: { lte: data.startDate }
      },
      data: {
        isActive: false,
        endDate: data.startDate
      }
    });
    await tx.lotTenantAssignment.updateMany({
      where: {
        lotId,
        isActive: true
      },
      data: {
        isActive: false
      }
    });

    await ensureCrmRoleForContact(tx, tenantId, data.tenantId, 'TENANT');

    return tx.lotTenantAssignment.create({
      data: {
        lotId,
        tenantId: data.tenantId,
        leaseId: data.leaseId,
        startDate: data.startDate,
        endDate: data.endDate,
        notes: data.notes,
        isActive: true
      },
      include: {
        contact: true,
        lot: true
      }
    });
  });
}

export async function deactivateLotTenantAssignmentBySyndicate(
  tenantId: string,
  syndicateId: string,
  lotId: string,
  assignmentId: string
) {
  const assignment = await prisma.lotTenantAssignment.findFirst({
    where: {
      id: assignmentId,
      lotId,
      lot: {
        syndicateId,
        syndicate: {
          tenantId
        }
      }
    },
    select: { id: true, isActive: true, endDate: true }
  });

  if (!assignment) {
    throw notFound('Assignation locataire introuvable ou inaccessible');
  }

  // Affectation déjà terminée (remplacée par un autre locataire, ou fin déjà saisie) : sa date de fin est
  // conservée, on ne la réécrit pas à « aujourd'hui ».
  return prisma.lotTenantAssignment.update({
    where: { id: assignmentId },
    data: {
      isActive: false,
      ...(assignment.endDate ? {} : { endDate: new Date() })
    }
  });
}

type ChargeCallStatusFilter = 'PENDING' | 'PARTIAL' | 'PAID' | 'OVERDUE';

type ChargeCallListFilters = {
  period?: string;
  /** Seuls les appels des lots d'appels rattachés à ce budget (un appel sans lot d'appels n'a pas de budget). */
  budgetId?: string;
  /**
   * Appels qui alimentent ce fonds : affectés au fonds en entier (`ChargeCall.fundId`), ou issus d'un budget dont un
   * poste l'alimente (part au prorata de la répartition du lot).
   */
  fundId?: string;
  /** Un statut ou plusieurs (liste « OU »). */
  status?: ChargeCallStatusFilter | ChargeCallStatusFilter[];
  range?: DateRangeInput;
  search?: string;
  lotId?: string;
  pagination?: PaginationInput;
};

const insensitiveContains = (value: string) => ({ contains: escapeLike(value), mode: 'insensitive' as const });

/** Recherche libre sur le lot (numero) et son copropriétaire (nom, raison sociale, e-mail, téléphone). */
function lotOwnerSearchClauses(search: string): { lot: Prisma.SyndicateLotWhereInput }[] {
  const match = insensitiveContains(search);
  return [
    { lot: { lotNumber: match } },
    {
      lot: {
        owner: {
          OR: [
            { firstName: match },
            { lastName: match },
            { legalName: match },
            { email: match },
            { phonePrimary: match }
          ]
        }
      }
    }
  ];
}

/**
 * Filtre commun de la liste des appels de charges et de sa synthese : la
 * synthese (cartes de l'ecran) doit porter sur le MEME ensemble que la liste,
 * toutes pages confondues, jamais sur la page courante.
 */
function buildChargeCallListWhere(
  tenantId: string,
  syndicateId: string,
  filters: ChargeCallListFilters | undefined,
  now: Date
): Prisma.ChargeCallWhereInput {
  // Le statut OVERDUE n'est jamais stocke (voir deriveChargeCallStatus,
  // finance-utils.ts) : un filtre demandant ce statut doit donc reprendre la
  // meme regle (echeance passee, solde non solde) plutot que de chercher une
  // valeur qui n'existe jamais en base ; a l'inverse, un filtre PENDING/PARTIAL
  // exclut ce qui serait maintenant derive OVERDUE, pour rester coherent avec
  // ce que l'ecran affichera.
  const statuses = filters?.status === undefined ? [] : [filters.status].flat();
  const statusClauses: Prisma.ChargeCallWhereInput[] = [];
  for (const status of statuses) {
    if (status === 'OVERDUE') {
      statusClauses.push({ status: { in: ['PENDING', 'PARTIAL'] }, dueDate: { lt: now } });
    } else if (status === 'PENDING' || status === 'PARTIAL') {
      statusClauses.push({ status, dueDate: { gte: now } });
    } else if (status === 'PAID') {
      statusClauses.push({ status: 'PAID' });
    }
  }
  const statusWhere: Prisma.ChargeCallWhereInput =
    statusClauses.length === 0 ? {} : statusClauses.length === 1 ? statusClauses[0] : { OR: statusClauses };

  const rangeWhere = buildDateRangeFilter('dueDate', filters?.range);
  const combinedConditions: Prisma.ChargeCallWhereInput[] = [];
  if (Object.keys(statusWhere).length > 0) combinedConditions.push(statusWhere);
  if (Object.keys(rangeWhere).length > 0) combinedConditions.push(rangeWhere);
  if (filters?.search) {
    combinedConditions.push({
      OR: [
        { period: insensitiveContains(filters.search) },
        { batch: { label: insensitiveContains(filters.search) } },
        ...lotOwnerSearchClauses(filters.search)
      ]
    });
  }

  return {
    syndicateId,
    syndicate: {
      tenantId
    },
    // Un lot d'une autre copropriété ou agence reste dans le where : aucun résultat.
    ...(filters?.lotId ? { lotId: filters.lotId } : {}),
    ...(filters?.period ? { period: filters.period } : {}),
    ...(filters?.budgetId ? { batch: { budgetId: filters.budgetId } } : {}),
    ...(filters?.fundId
      ? {
          OR: [{ fundId: filters.fundId }, { batch: { budget: { lines: { some: { fundId: filters.fundId } } } } }]
        }
      : {}),
    ...(combinedConditions.length > 0 ? { AND: combinedConditions } : {})
  };
}

/**
 * Synthese des appels de charges filtres (agregat serveur sur TOUS les appels,
 * pas sur la page courante) : montant appele, dossiers en attente (en attente
 * ou partiels, echeance non depassee) et dossiers en retard (non soldes,
 * echeance passee) — memes definitions que `deriveChargeCallStatus`.
 */
export async function summarizeChargeCallsBySyndicate(
  tenantId: string,
  syndicateId: string,
  filters?: Omit<ChargeCallListFilters, 'pagination'>
) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);
  const now = new Date();
  const where = buildChargeCallListWhere(tenantId, syndicateId, filters, now);

  const [totals, pendingCount, overdueCount] = await Promise.all([
    prisma.chargeCall.aggregate({ where, _sum: { amount: true }, _count: { _all: true } }),
    prisma.chargeCall.count({
      where: { AND: [where, { status: { in: ['PENDING', 'PARTIAL'] }, dueDate: { gte: now }, amount: { gt: 0 } }] }
    }),
    prisma.chargeCall.count({
      where: { AND: [where, { status: { not: 'PAID' }, dueDate: { lt: now }, amount: { gt: 0 } }] }
    })
  ]);

  return {
    totalCount: totals._count._all,
    totalAmount: roundMoney(Number(totals._sum.amount ?? 0)),
    pendingCount,
    overdueCount
  };
}

export async function listChargeCallsBySyndicate(
  tenantId: string,
  syndicateId: string,
  filters?: ChargeCallListFilters
) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);
  const pager = buildPagination(filters?.pagination);
  const now = new Date();

  const calls = await prisma.chargeCall.findMany({
    where: buildChargeCallListWhere(tenantId, syndicateId, filters, now),
    include: {
      lot: {
        include: {
          owner: true,
          property: {
            include: {
              owner: {
                select: {
                  id: true,
                  email: true,
                  fullName: true
                }
              }
            }
          }
        }
      },
      ...CHARGE_CALL_ALLOCATIONS_INCLUDE
    },
    skip: pager.skip,
    take: pager.take,
    orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }, { id: 'asc' }]
  });

  // Lot S2 : `payments` est reconstitue a partir des affectations (voir withAllocationPayments).
  return calls.map(call => ({
    ...withAllocationPayments(call),
    status: deriveChargeCallStatus(call.status, call.dueDate, now)
  }));
}

export async function getChargeCallByTenant(tenantId: string, syndicateId: string, chargeCallId: string) {
  const call = await prisma.chargeCall.findFirst({
    where: {
      id: chargeCallId,
      syndicateId,
      syndicate: {
        tenantId
      }
    },
    include: {
      lot: {
        include: {
          owner: true
        }
      },
      ...CHARGE_CALL_ALLOCATIONS_INCLUDE,
      syndicate: true
    }
  });

  if (!call) {
    return call;
  }

  return { ...withAllocationPayments(call), status: deriveChargeCallStatus(call.status, call.dueDate) };
}

/**
 * Lot S2 : cree UN appel de charges pour un lot, dans la transaction de
 * l'appelant : bornes de periode, debit au grand livre du lot, puis
 * imputation de l'avance du lot (aucun mouvement de grand livre). L'appel est
 * relu si l'avance l'a touche, pour que son statut soit a jour AVANT toute
 * notification.
 *
 * Le verrou du lot est pris avant le debit : meme ordre (lot, puis compte)
 * que `recordLotPaymentTx`, donc pas d'interblocage avec un paiement
 * concurrent sur le meme lot.
 *
 * Lot S3 : chaque appel que l'avance vient de solder recoit sa quittance,
 * dans la meme transaction ; les documents emis sont ajoutes a `issued`,
 * que l'appelant livre (PDF, e-mail) apres le commit.
 *
 * Fonds : les parts de l'avance imputee sont AJOUTEES a `fundCredits`, sans
 * crediter ; l'appelant appelle `creditFundsForAllocationsTx` une seule fois,
 * apres le dernier verrou de lot de sa transaction (voir `fund-credits.ts`).
 */
async function createLotChargeCallTx(
  tx: PrismaTransactionClient,
  tenantId: string,
  data: {
    syndicateId: string;
    lotId: string;
    batchId?: string;
    period: string;
    bounds: PeriodBounds | null;
    amount: number;
    currency: string;
    dueDate: Date;
    /** Fonds qui recoit en entier ce qui est paye sur l'appel (verifie par l'appelant). */
    fundId?: string | null;
  },
  issued: IssuedChargeDocument[],
  fundCredits: FundCreditItem[]
) {
  await lockLotTx(tx, data.lotId);
  const chargeCall = await tx.chargeCall.create({
    data: {
      syndicateId: data.syndicateId,
      lotId: data.lotId,
      ...(data.batchId ? { batchId: data.batchId } : {}),
      ...(data.fundId ? { fundId: data.fundId } : {}),
      period: data.period,
      periodStart: data.bounds?.start ?? null,
      periodEnd: data.bounds?.end ?? null,
      amount: data.amount,
      currency: data.currency,
      dueDate: data.dueDate
    }
  });

  const account = await ensureOwnerAccountForLotTx(tx, tenantId, data.syndicateId, data.lotId);
  if (account) {
    await appendOwnerAccountTransactionTx(tx, {
      accountId: account.id,
      type: 'CHARGE_CALL',
      debit: Number(data.amount),
      label: `Appel de charges ${data.period}`,
      sourceId: chargeCall.id,
      transactionDate: data.dueDate
    });
  }

  const application = await applyLotAdvanceTx(tx, data.lotId);
  fundCredits.push(...application.fundCredits);
  issued.push(
    ...(await issueQuittancesAfterAdvanceTx(tx, {
      tenantId,
      syndicateId: data.syndicateId,
      lotId: data.lotId,
      imputedCallIds: application.imputations.map(imputation => imputation.chargeCallId)
    }))
  );
  if (application.imputations.some(imputation => imputation.chargeCallId === chargeCall.id)) {
    return (await tx.chargeCall.findUnique({ where: { id: chargeCall.id } })) ?? chargeCall;
  }
  return chargeCall;
}

/**
 * Echeance de la `index`-ieme occurrence d'un appel recurrent, en mois calendaires : le jour est ramene au
 * dernier jour du mois cible (31 janvier + 1 mois = 28/29 fevrier, et non le 3 mars que donne `setMonth` seul).
 */
export function shiftChargeDueDate(baseDate: Date, frequency: 'MONTHLY' | 'QUARTERLY' | 'ANNUAL', index: number): Date {
  const next = new Date(baseDate);
  if (index <= 0) {
    return next;
  }
  const months = frequency === 'MONTHLY' ? index : frequency === 'QUARTERLY' ? index * 3 : index * 12;
  const day = next.getDate();
  next.setDate(1);
  next.setMonth(next.getMonth() + months);
  const lastDayOfTarget = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
  next.setDate(Math.min(day, lastDayOfTarget));
  return next;
}

export async function createChargeCallAndUpdateStatus(
  tenantId: string,
  data: {
    syndicateId: string;
    lotId?: string;
    lotIds?: string[];
    applyToAllLots?: boolean;
    period: string;
    periodStart?: Date | null;
    periodEnd?: Date | null;
    /**
     * Sans `allocationMethod` : montant PAR LOT (historique). Avec SHARES ou
     * EQUAL : TOTAL a repartir. Avec BY_LOT_TYPE : ignore (total issu du bareme).
     */
    amount?: number;
    /** Mode de repartition entre les lots (menu lot 2) ; absent = montant identique par lot. */
    allocationMethod?: ChargeAllocationMethodKey;
    currency: string;
    dueDate: Date;
    /** Appel verse en entier a ce fonds (appel de fonds travaux). */
    fundId?: string | null;
    /** Auteur des credits de fonds nes de l'imputation d'avance. */
    actorUserId?: string | null;
    isRecurring?: boolean;
    recurrenceFrequency?: 'MONTHLY' | 'QUARTERLY' | 'ANNUAL';
    recurrenceCount?: number;
  }
): Promise<any> {
  if (data.fundId) {
    const fund = await assertFundOfSyndicate(prisma, tenantId, data.syndicateId, data.fundId);
    assertFundCurrency(fund, data.currency);
  }
  if (!data.allocationMethod && data.amount === undefined) {
    throw unprocessableEntity('Le montant est obligatoire');
  }
  const isSimpleSingleCall =
    !data.allocationMethod &&
    !data.applyToAllLots &&
    (!data.lotIds || data.lotIds.length === 0) &&
    Boolean(data.lotId) &&
    (!data.isRecurring || (data.recurrenceCount ?? 1) <= 1);
  // Lot S2 : bornes fournies, sinon deduites du libelle (meme analyseur que la migration).
  const baseBounds = resolvePeriodBounds(data);

  if (isSimpleSingleCall && data.lotId) {
    const lot = await prisma.syndicateLot.findFirst({
      where: {
        id: data.lotId,
        syndicateId: data.syndicateId,
        syndicate: {
          tenantId
        }
      },
      select: { id: true }
    });

    if (!lot) {
      throw notFound('Lot introuvable ou inaccessible pour cette copropriete');
    }

    const issued: IssuedChargeDocument[] = [];
    const chargeCall = await prisma.$transaction(async tx => {
      const fundCredits: FundCreditItem[] = [];
      const created = await createLotChargeCallTx(
        tx,
        tenantId,
        {
          syndicateId: data.syndicateId,
          lotId: data.lotId!,
          period: data.period,
          bounds: baseBounds,
          amount: data.amount as number,
          currency: data.currency,
          dueDate: data.dueDate,
          fundId: data.fundId ?? null
        },
        issued,
        fundCredits
      );
      await creditFundsForAllocationsTx(tx, { items: fundCredits, actorUserId: data.actorUserId ?? null });
      return created;
    });
    scheduleChargeDocumentDelivery(tenantId, issued);
    return chargeCall;
  }

  await assertSyndicateTenantOwnership(tenantId, data.syndicateId);

  const targetLotIds = data.applyToAllLots
    ? (
        await prisma.syndicateLot.findMany({
          where: {
            syndicateId: data.syndicateId,
            syndicate: { tenantId },
            // Lot sans tantieme (desactive) : pas d'appel futur (BUG-078).
            generalShares: { gt: 0 }
          },
          select: { id: true }
        })
      ).map(lot => lot.id)
    : Array.from(new Set([data.lotId, ...(data.lotIds ?? [])].filter(Boolean) as string[]));

  if (targetLotIds.length === 0) {
    throw unprocessableEntity('Aucun lot cible pour cet appel de charges');
  }

  const existingLots = await prisma.syndicateLot.findMany({
    where: {
      id: { in: targetLotIds },
      syndicateId: data.syndicateId,
      syndicate: { tenantId }
    },
    select: data.allocationMethod ? { id: true, lotNumber: true, lotType: true, generalShares: true } : { id: true }
  });

  if (existingLots.length !== targetLotIds.length) {
    throw notFound('Un ou plusieurs lots sont introuvables pour cette copropriete');
  }

  // Menu lot 2 : repartition calculee UNE fois, reutilisee par chaque occurrence.
  let allocation: AllocationResult | null = null;
  if (data.allocationMethod) {
    allocation = await computeManualAllocation(tenantId, data, existingLots as unknown as ManualAllocationLot[]);
  }
  const amountByLotId = allocation ? new Map(allocation.lots.map(line => [line.lotId, line.amount])) : null;

  // Verrous consultatifs par lot pris dans un ordre GLOBAL (identifiant croissant) :
  // deux creations concurrentes sur [L7, L3] et [L3, L7] s'interbloqueraient sinon.
  // Un lot sans part (hors repartition) n'est ni appele ni verrouille.
  const lotIdsInLockOrder = sortLotIdsForLocking(
    amountByLotId ? targetLotIds.filter(lotId => amountByLotId.has(lotId)) : targetLotIds
  );

  const recurrenceCount = data.isRecurring ? Math.max(1, data.recurrenceCount ?? 1) : 1;
  const recurrenceFrequency = data.recurrenceFrequency ?? 'MONTHLY';

  const addRecurrence = (baseDate: Date, index: number) => shiftChargeDueDate(baseDate, recurrenceFrequency, index);

  const resolvePeriodLabel = (index: number) => {
    if (recurrenceCount <= 1) {
      return data.period;
    }
    return `${data.period}-R${index + 1}`;
  };

  // Lot S2 : chaque occurrence decale les bornes de la periode de base.
  const resolveBounds = (index: number) =>
    baseBounds ? shiftPeriodBounds(baseBounds, index * recurrenceStepMonths(recurrenceFrequency)) : null;

  type CreatedChargeCall = Awaited<ReturnType<typeof createLotChargeCallTx>>;
  const createdChargeCalls: CreatedChargeCall[] = [];

  for (let occurrenceIndex = 0; occurrenceIndex < recurrenceCount; occurrenceIndex += 1) {
    const dueDate = addRecurrence(data.dueDate, occurrenceIndex);
    const period = resolvePeriodLabel(occurrenceIndex);
    const bounds = resolveBounds(occurrenceIndex);

    const issued: IssuedChargeDocument[] = [];
    await prisma.$transaction(async tx => {
      const fundCredits: FundCreditItem[] = [];
      for (const lotId of lotIdsInLockOrder) {
        const chargeCall = await createLotChargeCallTx(
          tx,
          tenantId,
          {
            syndicateId: data.syndicateId,
            lotId,
            period,
            bounds,
            amount: amountByLotId ? (amountByLotId.get(lotId) as number) : (data.amount as number),
            currency: data.currency,
            dueDate,
            fundId: data.fundId ?? null
          },
          issued,
          fundCredits
        );
        createdChargeCalls.push(chargeCall);
      }
      // Tous les lots sont verrouilles : les fonds se prennent maintenant, en une vague.
      await creditFundsForAllocationsTx(tx, { items: fundCredits, actorUserId: data.actorUserId ?? null });
    });
    scheduleChargeDocumentDelivery(tenantId, issued);
  }

  return {
    chargeCalls: createdChargeCalls,
    generatedLots: lotIdsInLockOrder.length,
    occurrences: recurrenceCount,
    totalCreated: createdChargeCalls.length,
    ...(allocation ? { allocationMethod: allocation.method, totalAmount: allocation.totalAmount } : {})
  };
}

type ManualAllocationLot = { id: string; lotNumber: string; lotType: string; generalShares: unknown };

/**
 * Menu lot 2 : repartit un appel manuel entre ses lots cibles. Les erreurs de
 * saisie ou de bareme deviennent un 422 au meme message ; la somme des parts
 * (SHARES, EQUAL) doit valoir exactement le total, sinon c'est un bug.
 */
async function computeManualAllocation(
  tenantId: string,
  data: { syndicateId: string; allocationMethod?: ChargeAllocationMethodKey; amount?: number; currency: string },
  lots: ManualAllocationLot[]
): Promise<AllocationResult> {
  const method = data.allocationMethod as ChargeAllocationMethodKey;
  const precision = allocationPrecisionFor(data.currency);
  let lotTypeRates: ReturnType<typeof parseLotTypeRates> | null = null;
  if (method === 'BY_LOT_TYPE') {
    const syndicate = await prisma.syndicate.findFirst({
      where: { id: data.syndicateId, tenantId },
      select: { lotTypeRates: true }
    });
    if (!syndicate) throw notFound('Copropriete introuvable ou inaccessible');
    lotTypeRates = parseLotTypeRates(syndicate.lotTypeRates);
  }
  let allocation: AllocationResult;
  try {
    allocation = allocateCharge({
      method,
      lots: lots.map(lot => ({
        id: lot.id,
        lotNumber: String(lot.lotNumber ?? ''),
        lotType: String(lot.lotType ?? ''),
        generalShares: Number(lot.generalShares ?? 0)
      })),
      totalAmount: data.amount ?? null,
      lotTypeRates,
      precision
    });
  } catch (error) {
    if (error instanceof ChargeAllocationError) throw unprocessableEntity(error.message);
    throw error;
  }
  if (method !== 'BY_LOT_TYPE') {
    const scale = precision === 'UNIT' ? 1 : 100;
    const expected = Math.round(Number(((data.amount ?? 0) * scale).toFixed(6)));
    const distributed = allocation.lots.reduce(
      (sum, line) => sum + Math.round(Number((line.amount * scale).toFixed(6))),
      0
    );
    if (distributed !== expected) {
      throw new Error(`Repartition incoherente : somme des parts ${distributed} differente du total ${expected}`);
    }
  }
  return allocation;
}

/**
 * Paiement d'un appel designe (route historique `.../charges/:chargeId/pay`).
 *
 * Lot S2 : passe par `recordLotPaymentTx` avec cet appel en premier ; le
 * trop-percu n'est plus refuse (ancien 422) : l'excedent s'impute sur les
 * autres appels ouverts du lot, les plus anciens d'abord, puis reste en
 * avance du lot. La reponse garde les champs du paiement et ajoute
 * `allocations`, `advance` et `lotAdvanceBalance`.
 */
export async function recordChargePaymentWithStatusUpdate(
  tenantId: string,
  data: {
    chargeCallId: string;
    amount: number;
    paidAt: Date;
    method?: string | null;
    reference?: string | null;
    syndicateId?: string;
    actorUserId?: string | null;
  }
) {
  const { response, documents } = await prisma.$transaction(async tx => {
    const call = await tx.chargeCall.findFirst({
      where: {
        id: data.chargeCallId,
        ...(data.syndicateId ? { syndicateId: data.syndicateId } : {}),
        syndicate: {
          tenantId
        }
      },
      select: { id: true, lotId: true, syndicateId: true }
    });

    if (!call) {
      throw notFound('Appel de charges introuvable ou inaccessible');
    }

    const { record, result } = await recordLotPaymentTx(tx, {
      tenantId,
      syndicateId: call.syndicateId,
      lotId: call.lotId,
      amount: data.amount,
      paidAt: data.paidAt,
      method: data.method ?? null,
      reference: data.reference ?? null,
      chargeCallIds: [call.id],
      actorUserId: data.actorUserId ?? null
    });

    // Lot S3 : recu et quittances de ce paiement, dans la meme transaction.
    const issued = await issueReceiptsForPaymentTx(tx, {
      tenantId,
      syndicateId: call.syndicateId,
      lotId: call.lotId,
      paymentId: record.id,
      result,
      actorUserId: data.actorUserId ?? null
    });

    return {
      documents: issued,
      response: {
        ...record,
        allocations: result.allocations,
        advance: result.advance,
        lotAdvanceBalance: result.lotAdvanceBalance,
        documents: toDocumentRefs(issued)
      }
    };
  });
  scheduleChargeDocumentDelivery(tenantId, documents);
  return response;
}

export async function listMeetingsBySyndicate(
  tenantId: string,
  syndicateId: string,
  filters?: {
    status?: 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
    range?: DateRangeInput;
    pagination?: PaginationInput;
  }
) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);
  const pager = buildPagination(filters?.pagination);

  return prisma.generalMeeting.findMany({
    where: {
      syndicateId,
      syndicate: {
        tenantId
      },
      ...(filters?.status ? { status: filters.status } : {}),
      ...buildDateRangeFilter('scheduledAt', filters?.range)
    },
    include: {
      agendaItems: {
        orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }]
      },
      resolutions: true,
      proxies: true
    },
    skip: pager.skip,
    take: pager.take,
    orderBy: [{ scheduledAt: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }]
  });
}

/**
 * Une assemblee cloturee ou annulee est figee : plus de vote, de resolution ni
 * de pouvoir. Messages fixes (le texte francais sert de cle de traduction).
 */
function assertMeetingOpenForChanges(status: string, messages: { COMPLETED: string; CANCELLED: string }) {
  if (status === 'COMPLETED' || status === 'CANCELLED') {
    throw conflict(messages[status]);
  }
}

/**
 * Transitions de statut autorisees (data-model, GeneralMeeting) :
 * planifiee -> en cours -> cloturee, et planifiee -> annulee. Toute autre
 * transition leve un 409 avec la raison.
 */
const MEETING_STATUS_TRANSITIONS: Record<string, string[]> = {
  PLANNED: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: []
};

function meetingTransitionErrorMessage(from: string, to: string): string {
  if (from === 'COMPLETED') return 'Assemblee cloturee : son statut ne peut plus changer';
  if (from === 'CANCELLED') return 'Assemblee annulee : son statut ne peut plus changer';
  if (from === 'PLANNED' && to === 'COMPLETED') return "La seance doit etre ouverte avant d'etre cloturee";
  if (from === 'IN_PROGRESS' && to === 'CANCELLED') {
    return 'Une seance en cours ne peut pas etre annulee : cloturez-la';
  }
  if (from === 'IN_PROGRESS' && to === 'PLANNED') return 'Une seance ouverte ne peut pas redevenir planifiee';
  return "Transition de statut d'assemblee impossible";
}

export async function getMeetingByTenant(tenantId: string, syndicateId: string, meetingId: string) {
  const meeting = await prisma.generalMeeting.findFirst({
    where: {
      id: meetingId,
      syndicateId,
      syndicate: {
        tenantId
      }
    },
    include: {
      syndicate: {
        include: {
          lots: {
            include: {
              // Champs de contact minimaux : le detail n'a besoin que du nom et de l'e-mail du proprietaire.
              owner: { select: MEETING_CONTACT_SELECT },
              ownerProfiles: { select: LOT_OWNER_PROFILE_SELECT_FOR_VOTERS }
            }
          }
        }
      },
      agendaItems: {
        orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }]
      },
      resolutions: {
        orderBy: { createdAt: 'asc' },
        include: {
          // Aucun lot ni proprietaire joint aux votes : l'ecran les retrouve par `lotId`
          // dans `syndicate.lots` (le detail relisait chaque lot et son contact complet).
          votes: true
        }
      },
      proxies: {
        orderBy: { createdAt: 'asc' },
        include: {
          grantor: { select: MEETING_CONTACT_SELECT },
          representative: { select: MEETING_CONTACT_SELECT }
        }
      },
      attendances: {
        select: {
          lotId: true,
          status: true,
          mode: true,
          recordedBy: true,
          attendeeContactId: true,
          representedByContactId: true,
          updatedAt: true
        }
      }
    }
  });

  if (!meeting) {
    return meeting;
  }

  // Ecart recette (lot syndic-ecarts, T2) : le votant d'un lot est son
  // proprietaire A LA DATE DE L'AG (`scheduledAt`), pas le proprietaire
  // actuel — voir `lib/syndics/meeting-voters.ts`. Les lots transformes
  // (cle du coproprietaire a la date) alimentent le decompte en tantiemes
  // (article 26 notamment), tandis que `voters` (expose sur chaque lot) est
  // la liste nommee, pour l'affichage et le compte-rendu.
  const rawLots = meeting.syndicate?.lots ?? [];
  const profilesByLotId = new Map<string, LotOwnerProfileForVoters[]>(
    rawLots.map(lot => [lot.id, normalizeOwnerProfilesForVoters(lot.ownerProfiles ?? [])])
  );
  const lots: MajorityLot[] = toMajorityLotsAt(rawLots, profilesByLotId, meeting.scheduledAt);
  const lotsWithVoters = rawLots.map(lot => {
    // Retire du champ expose (jamais `portalAccessToken`) : remplace par `voters` ci-dessous.
    const { ownerProfiles: _ownerProfiles, ...lotFields } = lot;
    return {
      ...lotFields,
      voters: votersAt(lot, profilesByLotId.get(lot.id) ?? [], meeting.scheduledAt)
    };
  });

  // Spec 043 : noms de ceux qui sont la (ou qui representent), pour la feuille de presence.
  const attendanceContactIds = Array.from(
    new Set(
      (meeting.attendances ?? [])
        .flatMap(row => [row.attendeeContactId, row.representedByContactId])
        .filter((contactId): contactId is string => Boolean(contactId))
    )
  );
  const attendeeContacts =
    attendanceContactIds.length === 0
      ? []
      : await prisma.crmContact.findMany({
          where: { tenantId, id: { in: attendanceContactIds } },
          select: MEETING_CONTACT_SELECT
        });
  const attendeeNames = new Map(
    attendeeContacts.map(contact => [
      contact.id,
      contact.legalName?.trim() || [contact.firstName, contact.lastName].filter(Boolean).join(' ').trim()
    ])
  );

  return {
    ...meeting,
    attendances: (meeting.attendances ?? []).map(row => ({
      ...row,
      attendeeName: row.attendeeContactId ? (attendeeNames.get(row.attendeeContactId) ?? null) : null,
      representedByName: row.representedByContactId ? (attendeeNames.get(row.representedByContactId) ?? null) : null
    })),
    syndicate: meeting.syndicate ? { ...meeting.syndicate, lots: lotsWithVoters } : meeting.syndicate,
    attendance: computeMeetingAttendance(
      lots,
      meeting.resolutions.flatMap(resolution => resolution.votes),
      meeting.attendances ?? []
    ),
    resolutions: meeting.resolutions.map(resolution => ({
      ...resolution,
      tally: computeResolutionTally(resolution.majorityRule, lots, resolution.votes, meeting.attendances ?? [])
    }))
  };
}

/** Assemblee de l'agence, ou 404 identique a une assemblee inexistante. */
async function findMeetingForTenant(
  client: PrismaTransactionClient,
  tenantId: string,
  syndicateId: string,
  meetingId: string
) {
  const meeting = await client.generalMeeting.findFirst({
    where: {
      id: meetingId,
      syndicateId,
      syndicate: {
        tenantId
      }
    },
    select: { id: true, status: true, startTime: true, endTime: true, scheduledAt: true }
  });

  if (!meeting) {
    throw notFound('Assemblee generale introuvable ou inaccessible');
  }

  return meeting;
}

export async function updateMeetingByTenant(
  tenantId: string,
  syndicateId: string,
  meetingId: string,
  data: {
    startTime?: Date | null;
    endTime?: Date | null;
    location?: string | null;
    videoConferenceUrl?: string | null;
    status?: 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  }
) {
  const has = (key: keyof typeof data) => Object.prototype.hasOwnProperty.call(data, key);

  return prisma.$transaction(async tx => {
    const existing = await findMeetingForTenant(tx, tenantId, syndicateId, meetingId);
    // Meme garde qu'a la creation : les heures saisies doivent rester dans l'ordre.
    if (has('startTime') || has('endTime')) {
      const start = has('startTime') ? data.startTime : existing.startTime;
      const end = has('endTime') ? data.endTime : existing.endTime;
      if (start && end && start > end) {
        throw unprocessableEntity("L'heure de debut doit etre inferieure a l'heure de fin");
      }
    }
    // Verrou de l'AG : un vote ou un emargement simultane ne se perd pas dans le recalcul de cloture.
    await lockMeetingTx(tx, meetingId);

    const statusChange: Record<string, unknown> = {};
    if (data.status && data.status !== existing.status) {
      if (!MEETING_STATUS_TRANSITIONS[existing.status]?.includes(data.status)) {
        throw conflict(meetingTransitionErrorMessage(existing.status, data.status));
      }
      statusChange.status = data.status;
      // L'ouverture et la cloture horodatent la seance si l'heure n'a pas ete saisie.
      const now = new Date();
      if (data.status === 'IN_PROGRESS' && !existing.startTime && !has('startTime')) {
        statusChange.startTime = now;
      }
      if (data.status === 'COMPLETED' && !existing.endTime && !has('endTime')) {
        statusChange.endTime = now;
      }
      // A la cloture, les resultats sont recalcules une derniere fois puis figes.
      if (data.status === 'COMPLETED') {
        // Spec 043 : la cloture de l'AG clot les votes encore ouverts.
        await tx.gMResolution.updateMany({
          where: { meetingId, voteStatus: 'OPEN' },
          data: { voteStatus: 'CLOSED', voteClosedAt: now }
        });
        await recomputeMeetingResultsTx(tx, syndicateId, meetingId, existing.scheduledAt);
      }
    }

    return tx.generalMeeting.update({
      where: { id: meetingId },
      data: {
        ...(has('startTime') ? { startTime: data.startTime ?? null } : {}),
        ...(has('endTime') ? { endTime: data.endTime ?? null } : {}),
        ...(has('location') ? { location: data.location ?? null } : {}),
        ...(has('videoConferenceUrl') ? { videoConferenceUrl: data.videoConferenceUrl ?? null } : {}),
        ...statusChange
      }
    });
  });
}

export async function addAgendaItemToMeeting(
  tenantId: string,
  syndicateId: string,
  data: { meetingId: string; title: string; orderIndex?: number; discussions: string[] }
) {
  const meeting = await prisma.generalMeeting.findFirst({
    where: {
      id: data.meetingId,
      syndicateId,
      syndicate: {
        tenantId
      }
    },
    select: { id: true }
  });

  if (!meeting) {
    throw notFound('Assemblee generale introuvable ou inaccessible');
  }

  const currentCount = await prisma.gMAgendaItem.count({
    where: { meetingId: data.meetingId }
  });

  const orderIndex = data.orderIndex ?? currentCount + 1;

  return prisma.gMAgendaItem.create({
    data: {
      meetingId: data.meetingId,
      title: data.title,
      orderIndex,
      discussions: data.discussions
    }
  });
}

export async function updateAgendaItemByTenant(
  tenantId: string,
  syndicateId: string,
  agendaItemId: string,
  data: { title?: string; orderIndex?: number; discussions?: string[] }
) {
  const existing = await prisma.gMAgendaItem.findFirst({
    where: {
      id: agendaItemId,
      meeting: {
        syndicateId,
        syndicate: {
          tenantId
        }
      }
    },
    select: { id: true }
  });

  if (!existing) {
    throw notFound("Point d'ordre du jour introuvable ou inaccessible");
  }

  return prisma.gMAgendaItem.update({
    where: { id: agendaItemId },
    data
  });
}

export async function deleteAgendaItemByTenant(tenantId: string, syndicateId: string, agendaItemId: string) {
  const existing = await prisma.gMAgendaItem.findFirst({
    where: {
      id: agendaItemId,
      meeting: {
        syndicateId,
        syndicate: {
          tenantId
        }
      }
    },
    select: { id: true }
  });

  if (!existing) {
    throw notFound("Point d'ordre du jour introuvable ou inaccessible");
  }

  return prisma.gMAgendaItem.delete({
    where: { id: agendaItemId }
  });
}

/** Fenetre dans laquelle deux resolutions identiques (titre + description) sont prises pour un doublon. */
const RESOLUTION_DUPLICATE_WINDOW_MS = 2 * 60 * 1000;

function normalizeResolutionText(value: string | null | undefined): string {
  return (value ?? '').trim();
}

export async function addResolutionToMeeting(
  tenantId: string,
  syndicateId: string,
  data: { meetingId: string; title: string; description?: string | null; majorityRule?: string | null }
) {
  return prisma.$transaction(async tx => {
    const found = await findMeetingForTenant(tx, tenantId, syndicateId, data.meetingId);
    // Verrou d'AG puis statut relu sous le verrou : deux ajouts simultanes se
    // serialisent et voient la resolution de l'autre (anti-doublon ci-dessous).
    await lockMeetingTx(tx, found.id);
    const meeting = (await tx.generalMeeting.findFirst({ where: { id: found.id }, select: { status: true } })) ?? found;
    assertMeetingOpenForChanges(meeting.status, {
      COMPLETED: "Assemblee cloturee : impossible d'ajouter une resolution",
      CANCELLED: "Assemblee annulee : impossible d'ajouter une resolution"
    });

    // Anti-doublon (double clic, reessai sans cle d'idempotence) : meme titre et
    // meme description creees il y a moins de 2 minutes -> la resolution existante.
    const title = normalizeResolutionText(data.title);
    const description = normalizeResolutionText(data.description);
    const recent = await tx.gMResolution.findMany({
      where: { meetingId: found.id, createdAt: { gte: new Date(Date.now() - RESOLUTION_DUPLICATE_WINDOW_MS) } },
      orderBy: { createdAt: 'asc' }
    });
    const duplicate = recent.find(
      resolution =>
        normalizeResolutionText(resolution.title) === title &&
        normalizeResolutionText(resolution.description) === description
    );
    if (duplicate) {
      return duplicate;
    }

    return tx.gMResolution.create({
      data: {
        ...data,
        // Code de regle stable (ARTICLE_24…) ; un texte libre reste accepte et vaut l'article 24.
        majorityRule: data.majorityRule?.trim() || DEFAULT_MAJORITY_RULE
      }
    });
  });
}

/**
 * Supprime une resolution d'une AG encore modifiable. Refus (409) si l'AG est
 * cloturee ou annulee, si le vote de la resolution n'est plus PENDING ou si des
 * votes existent deja. Transaction sous verrou d'AG, resultats recalcules.
 */
export async function deleteResolutionFromMeeting(
  tenantId: string,
  syndicateId: string,
  meetingId: string,
  resolutionId: string
) {
  return prisma.$transaction(async tx => {
    const found = await findMeetingForTenant(tx, tenantId, syndicateId, meetingId);
    await lockMeetingTx(tx, found.id);
    const meeting =
      (await tx.generalMeeting.findFirst({
        where: { id: found.id },
        select: { id: true, status: true, scheduledAt: true }
      })) ?? found;
    assertMeetingOpenForChanges(meeting.status, {
      COMPLETED: 'Assemblee cloturee : impossible de supprimer une resolution',
      CANCELLED: 'Assemblee annulee : impossible de supprimer une resolution'
    });

    const resolution = await tx.gMResolution.findFirst({
      where: { id: resolutionId, meetingId: found.id },
      select: { id: true, voteStatus: true }
    });
    if (!resolution) {
      throw notFound('Resolution introuvable ou inaccessible');
    }
    if (resolution.voteStatus !== 'PENDING') {
      throw conflict(t('Le vote de cette résolution est déjà ouvert ou clos : elle ne peut plus être supprimée.'));
    }
    const voteCount = await tx.gMVote.count({ where: { resolutionId: resolution.id } });
    if (voteCount > 0) {
      throw conflict(t('Des votes ont été enregistrés pour cette résolution : elle ne peut plus être supprimée.'));
    }

    await tx.gMResolution.delete({ where: { id: resolution.id } });
    await recomputeMeetingResultsTx(tx, syndicateId, found.id, meeting.scheduledAt);
    return { id: resolution.id };
  });
}

/**
 * Vote du gestionnaire (SYNDIC_EDIT) pour un lot, quel que soit l'etat de vote
 * de la resolution (D5) tant que l'AG n'est ni cloturee ni annulee. Exception :
 * un vote emis par le coproprietaire lui-meme (`CO_OWNER`) ne se remplace pas
 * (409). L'origine
 * `MANAGER` et l'auteur sont gardes. Si le lot n'a pas d'emargement, il est
 * emarge PRESENT / IN_PERSON (spec 043). Transaction sous verrou d'AG.
 */
export async function castVoteAndRecomputeResolutionCounters(
  tenantId: string,
  syndicateId: string,
  resolutionId: string,
  lotId: string,
  vote: 'FOR' | 'AGAINST' | 'ABSTAIN',
  actor?: { userId?: string | null }
) {
  const meetingId = await prisma.$transaction(async tx => {
    const resolution = await tx.gMResolution.findFirst({
      where: {
        id: resolutionId,
        meeting: {
          syndicateId,
          syndicate: {
            tenantId
          }
        }
      },
      include: {
        meeting: { select: { id: true, status: true, scheduledAt: true } }
      }
    });

    if (!resolution) {
      throw notFound('Resolution introuvable ou inaccessible');
    }

    // Verrou de l'AG, puis relecture du statut sous le verrou : une cloture
    // simultanee ne laisse pas passer un vote.
    await lockMeetingTx(tx, resolution.meeting.id);
    const meeting =
      (await tx.generalMeeting.findFirst({
        where: { id: resolution.meeting.id },
        select: { id: true, status: true, scheduledAt: true }
      })) ?? resolution.meeting;

    assertMeetingOpenForChanges(meeting.status, {
      COMPLETED: 'Assemblee cloturee : les votes sont figes',
      CANCELLED: 'Assemblee annulee : aucun vote possible'
    });

    const lot = await tx.syndicateLot.findFirst({
      where: {
        id: lotId,
        syndicateId,
        syndicate: {
          tenantId
        }
      },
      select: { id: true }
    });

    if (!lot) {
      throw notFound('Lot introuvable ou inaccessible');
    }

    // Un lot emarge absent ne vote pas : refus avant toute ecriture du vote.
    const attendance = await tx.gMAttendance.findFirst({
      where: { meetingId: meeting.id, lotId },
      select: { id: true, status: true }
    });
    if (attendance?.status === 'ABSENT') {
      const message = t("Ce lot est émargé absent : modifiez son émargement avant d'enregistrer son vote.");
      throw new ConflictError(message, [{ field: 'lotId', message }]);
    }

    // Le vote que le coproprietaire a emis lui-meme ne se remplace pas, meme par
    // le gestionnaire. Lu sous le verrou d'AG : un vote en ligne simultane est vu.
    const existingVote = await tx.gMVote.findFirst({
      where: { resolutionId, lotId },
      select: { source: true }
    });
    if (existingVote?.source === 'CO_OWNER') {
      const message = t('Le copropriétaire de ce lot a déjà voté lui-même : son vote ne peut pas être remplacé.');
      throw new ConflictError(message, [{ field: 'lotId', message }]);
    }

    await tx.gMVote.upsert({
      where: {
        resolutionId_lotId: {
          resolutionId,
          lotId
        }
      },
      update: { vote, source: 'MANAGER', castByUserId: actor?.userId ?? null, castByContactId: null },
      create: {
        resolutionId,
        lotId,
        vote,
        source: 'MANAGER',
        castByUserId: actor?.userId ?? null
      }
    });

    // Un lot qui vote est present : emargement cree s'il manque (jamais ecrase).
    // Upsert sur (meetingId, lotId) : deux votes simultanes ne se heurtent pas.
    await tx.gMAttendance.upsert({
      where: { meetingId_lotId: { meetingId: meeting.id, lotId } },
      update: {},
      create: {
        tenantId,
        meetingId: meeting.id,
        lotId,
        status: 'PRESENT',
        mode: 'IN_PERSON',
        recordedBy: 'MANAGER',
        recordedByUserId: actor?.userId ?? null
      }
    });

    // Resultat recalcule a chaque vote, en tantiemes, selon la regle de la
    // resolution (voir meeting-majority.ts) ; quorum recalcule sur l'assemblee.
    await recomputeMeetingResultsTx(tx, syndicateId, meeting.id, meeting.scheduledAt);

    return meeting.id;
  });

  // Relu apres la validation de la transaction : lu depuis le client global a
  // l'interieur, le detail ne voyait pas encore le vote qui venait d'etre saisi.
  return getMeetingByTenant(tenantId, syndicateId, meetingId);
}

export async function listMeetingProxiesByTenant(tenantId: string, syndicateId: string, meetingId: string) {
  await findMeetingForTenant(prisma, tenantId, syndicateId, meetingId);

  return prisma.gMProxy.findMany({
    where: { meetingId },
    orderBy: { createdAt: 'asc' },
    include: {
      grantor: { select: MEETING_CONTACT_SELECT },
      representative: { select: MEETING_CONTACT_SELECT }
    }
  });
}

/**
 * Pouvoir (mandat) d'AG. Regles :
 * - mandant et mandataire sont des contacts CRM de l'agence ;
 * - le mandant est coproprietaire d'au moins un lot de la copropriete ;
 * - le mandataire n'est pas le mandant ;
 * - un seul pouvoir par mandant et par assemblee (controle applicatif, aucun
 *   index unique en base) ;
 * - assemblee ni cloturee ni annulee.
 */
export async function createMeetingProxyByTenant(
  tenantId: string,
  syndicateId: string,
  data: { meetingId: string; grantorContactId: string; representativeContactId: string }
) {
  return prisma.$transaction(async tx => {
    const found = await findMeetingForTenant(tx, tenantId, syndicateId, data.meetingId);
    // Verrou d'AG, statut relu sous le verrou : le pouvoir et l'emargement qu'il
    // entraine restent coherents avec une ouverture ou une cloture simultanee.
    await lockMeetingTx(tx, found.id);
    const meeting = (await findMeetingForTenant(tx, tenantId, syndicateId, data.meetingId)) ?? found;
    assertMeetingOpenForChanges(meeting.status, {
      COMPLETED: 'Assemblee cloturee : les pouvoirs ne peuvent plus etre modifies',
      CANCELLED: 'Assemblee annulee : les pouvoirs ne peuvent plus etre modifies'
    });

    if (data.grantorContactId === data.representativeContactId) {
      throw unprocessableEntity('Le mandataire ne peut pas etre le mandant');
    }

    // Un contact d'une autre agence leve la meme 404 qu'un contact inexistant.
    await assertBelongsToTenant(tx, 'crmContact', data.grantorContactId, tenantId, {
      message: 'Contact introuvable ou inaccessible'
    });
    await assertBelongsToTenant(tx, 'crmContact', data.representativeContactId, tenantId, {
      message: 'Contact introuvable ou inaccessible'
    });

    const grantorLot = await tx.syndicateLot.findFirst({
      where: {
        syndicateId,
        syndicate: { tenantId },
        OR: [{ coownerId: data.grantorContactId }, { ownerContactId: data.grantorContactId }]
      },
      select: { id: true }
    });
    if (!grantorLot) {
      throw unprocessableEntity("Le mandant doit etre coproprietaire d'au moins un lot de la copropriete");
    }

    const duplicate = await tx.gMProxy.findFirst({
      where: { meetingId: data.meetingId, grantorContactId: data.grantorContactId },
      select: { id: true }
    });
    if (duplicate) {
      throw conflict('Ce coproprietaire a deja donne un pouvoir pour cette assemblee');
    }

    const proxy = await tx.gMProxy.create({
      data: {
        meetingId: data.meetingId,
        grantorContactId: data.grantorContactId,
        representativeContactId: data.representativeContactId
      },
      include: {
        grantor: { select: MEETING_CONTACT_SELECT },
        representative: { select: MEETING_CONTACT_SELECT }
      }
    });

    // Seance ouverte : les lots du mandant sont emarges REPRESENTES par le
    // mandataire (jamais par-dessus un emargement PRESENT), quorum recalcule.
    if (meeting.status === 'IN_PROGRESS') {
      const lotIds = await grantorLotIdsAtMeeting(tx, syndicateId, meeting.scheduledAt, data.grantorContactId);
      if (lotIds.length > 0) {
        const present = await tx.gMAttendance.findMany({
          where: { meetingId: meeting.id, lotId: { in: lotIds }, status: 'PRESENT' },
          select: { lotId: true }
        });
        const presentLotIds = new Set(present.map(row => row.lotId));
        const lotIdsToRepresent = lotIds.filter(id => !presentLotIds.has(id));
        // Meme regle que l'emargement (setLotAttendances) : un votant du lot ne peut pas
        // en etre le mandataire. Appliquee a l'ecriture de l'emargement REPRESENTED, donc
        // seance ouverte ; avant l'AG aucun emargement n'est ecrit (un pouvoir donne a un
        // coindivisaire reste accepte et est tranche a l'ouverture).
        if (lotIdsToRepresent.length > 0) {
          const { lots: meetingLots } = await loadMeetingLots(tx, syndicateId, meeting.scheduledAt);
          const representedLots = new Set(lotIdsToRepresent);
          const representativeIsVoter = meetingLots.some(
            lot =>
              representedLots.has(lot.id) && lot.voters.some(voter => voter.contactId === data.representativeContactId)
          );
          if (representativeIsVoter) {
            throw unprocessableEntity(t("Le mandataire ne peut pas être un propriétaire du lot qu'il représente."));
          }
        }
        for (const lotId of lotIdsToRepresent) {
          const attendance = {
            status: 'REPRESENTED' as const,
            mode: 'IN_PERSON' as const,
            attendeeContactId: data.representativeContactId,
            representedByContactId: data.representativeContactId,
            recordedBy: 'MANAGER' as const
          };
          await tx.gMAttendance.upsert({
            where: { meetingId_lotId: { meetingId: meeting.id, lotId } },
            update: attendance,
            create: { tenantId, meetingId: meeting.id, lotId, ...attendance }
          });
        }
        await recomputeMeetingResultsTx(tx, syndicateId, meeting.id, meeting.scheduledAt);
      }
    }

    return proxy;
  });
}

/** Lots dont le contact est votant a la date de l'AG (propriete a cette date, repli sur le proprietaire actuel). */
async function grantorLotIdsAtMeeting(
  tx: PrismaTransactionClient,
  syndicateId: string,
  scheduledAt: Date,
  contactId: string
): Promise<string[]> {
  const { lots } = await loadMeetingLots(tx, syndicateId, scheduledAt);
  return lots.filter(lot => lot.voters.some(voter => voter.contactId === contactId)).map(lot => lot.id);
}

export async function deleteMeetingProxyByTenant(
  tenantId: string,
  syndicateId: string,
  meetingId: string,
  proxyId: string
) {
  return prisma.$transaction(async tx => {
    const found = await findMeetingForTenant(tx, tenantId, syndicateId, meetingId);
    await lockMeetingTx(tx, found.id);
    const meeting = (await findMeetingForTenant(tx, tenantId, syndicateId, meetingId)) ?? found;

    const proxy = await tx.gMProxy.findFirst({
      where: { id: proxyId, meetingId: meeting.id },
      select: { id: true, grantorContactId: true, representativeContactId: true }
    });
    if (!proxy) {
      throw notFound('Pouvoir introuvable ou inaccessible');
    }

    assertMeetingOpenForChanges(meeting.status, {
      COMPLETED: 'Assemblee cloturee : les pouvoirs ne peuvent plus etre modifies',
      CANCELLED: 'Assemblee annulee : les pouvoirs ne peuvent plus etre modifies'
    });

    const deleted = await tx.gMProxy.delete({ where: { id: proxy.id } });

    // Seance ouverte : les lots du mandant representes par ce mandataire repassent absents.
    if (meeting.status === 'IN_PROGRESS') {
      const lotIds = await grantorLotIdsAtMeeting(tx, syndicateId, meeting.scheduledAt, proxy.grantorContactId);
      if (lotIds.length > 0) {
        await tx.gMAttendance.updateMany({
          where: {
            meetingId: meeting.id,
            lotId: { in: lotIds },
            status: 'REPRESENTED',
            representedByContactId: proxy.representativeContactId
          },
          data: { status: 'ABSENT', representedByContactId: null, attendeeContactId: null }
        });
        await recomputeMeetingResultsTx(tx, syndicateId, meeting.id, meeting.scheduledAt);
      }
    }

    return deleted;
  });
}

export async function linkMaintenanceRequestBySyndicate(
  tenantId: string,
  syndicateId: string,
  data: {
    maintenanceRequestId: string;
    lotId?: string;
    isCommonArea?: boolean;
    costImputation?: 'SYNDICATE' | 'LOT_OWNER' | 'LOT_TENANT' | 'MIXED';
    imputationDetail?: string;
  }
) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);

  const request = await prisma.maintenanceTicket.findFirst({
    where: {
      id: data.maintenanceRequestId,
      tenant_id: tenantId
    },
    select: { id: true }
  });
  if (!request) {
    throw notFound('MaintenanceRequest introuvable ou inaccessible');
  }

  if (data.lotId) {
    const lot = await prisma.syndicateLot.findFirst({
      where: {
        id: data.lotId,
        syndicateId,
        syndicate: { tenantId }
      },
      select: { id: true }
    });
    if (!lot) {
      throw notFound('Lot introuvable pour cette copropriete');
    }
  }

  return prisma.syndicateMaintenanceLink.create({
    data: {
      syndicateId,
      maintenanceRequestId: data.maintenanceRequestId,
      lotId: data.lotId,
      isCommonArea: data.isCommonArea ?? false,
      costImputation: (data.costImputation ?? 'SYNDICATE') as any,
      imputationDetail: data.imputationDetail
    },
    include: {
      request: true,
      lot: true
    }
  });
}

export async function listLinkedMaintenanceRequestsBySyndicate(tenantId: string, syndicateId: string) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);
  return prisma.syndicateMaintenanceLink.findMany({
    where: { syndicateId },
    include: {
      request: true,
      lot: true
    },
    orderBy: [{ createdAt: 'desc' }]
  });
}

export async function linkMaintenanceContractBySyndicate(
  tenantId: string,
  syndicateId: string,
  data: { maintenanceContractId: string; scope?: string; budgetLineItemId?: string }
) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);

  const contract = await prisma.maintenanceContract.findFirst({
    where: {
      id: data.maintenanceContractId,
      syndicate: {
        tenantId
      }
    },
    select: { id: true }
  });
  if (!contract) {
    throw notFound('MaintenanceContract introuvable ou inaccessible');
  }

  // La ligne de budget doit appartenir a cette copropriete et a cette agence :
  // meme erreur qu'un identifiant inexistant, sans rien reveler.
  if (data.budgetLineItemId != null) {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.budgetLineItemId);
    const line = isUuid
      ? await prisma.budgetLineItem.findFirst({
          where: { id: data.budgetLineItemId, budget: { syndicateId, syndicate: { tenantId } } },
          select: { id: true }
        })
      : null;
    if (!line) {
      throw notFound('Ligne de budget introuvable ou inaccessible');
    }
  }

  return prisma.syndicateContractLink.create({
    data: {
      syndicateId,
      maintenanceContractId: data.maintenanceContractId,
      scope: data.scope,
      budgetLineItemId: data.budgetLineItemId
    },
    include: {
      contract: {
        include: {
          provider: true
        }
      }
    }
  });
}

export async function listLinkedMaintenanceContractsBySyndicate(tenantId: string, syndicateId: string) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);
  return prisma.syndicateContractLink.findMany({
    where: { syndicateId },
    include: {
      contract: {
        include: {
          provider: true,
          syndicate: true
        }
      }
    },
    orderBy: [{ createdAt: 'desc' }]
  });
}

export async function listServiceProvidersBySyndicate(tenantId: string, syndicateId: string) {
  return prisma.serviceProvider.findMany({
    where: {
      tenantId
    },
    include: {
      contracts: {
        where: { syndicateId },
        include: {
          syndicate: true
        }
      }
    },
    orderBy: { name: 'asc' }
  });
}

/**
 * Creation d'un prestataire, rattache a l'agence (ecart recette #2, FR-010).
 * `ServiceProvider` n'est pas lie a une copropriete : le prestataire cree ici
 * est visible depuis n'importe quelle copropriete de l'agence, comme
 * `listServiceProvidersBySyndicate` (au-dessus) le fait deja pour la lecture.
 */
function providerNameConflict(name: string): ConflictError {
  const message = `Un prestataire nommé « ${name} » existe déjà dans votre agence.`;
  return new ConflictError(message, [{ field: 'name', message }]);
}

/**
 * BUG-2026-09-30-059 : le nom d'un prestataire est unique dans l'agence, sans
 * égard à la casse ni aux espaces de bord — comme pour les prestataires de
 * maintenance (même table `service_providers`). L'index unique
 * `service_providers_tenant_name_uniq` tient la règle face à deux requêtes
 * concurrentes (P2002, même réponse 409).
 */
async function assertProviderNameAvailable(tenantId: string, name: string, excludeProviderId?: string) {
  const duplicate = await prisma.serviceProvider.findFirst({
    where: {
      tenantId,
      name: { equals: name, mode: 'insensitive' },
      ...(excludeProviderId ? { id: { not: excludeProviderId } } : {})
    },
    select: { id: true }
  });
  if (duplicate) throw providerNameConflict(name);
}

export async function createServiceProvider(
  tenantId: string,
  data: { name: string; specialty?: string; email?: string; phone?: string }
) {
  const name = data.name.trim();
  await assertProviderNameAvailable(tenantId, name);
  try {
    return await prisma.serviceProvider.create({
      data: {
        tenantId,
        name,
        specialty: data.specialty,
        email: data.email,
        phone: data.phone
      }
    });
  } catch (error) {
    if ((error as { code?: string } | null)?.code === 'P2002') throw providerNameConflict(name);
    throw error;
  }
}

export async function updateServiceProviderByTenant(
  tenantId: string,
  providerId: string,
  data: { name?: string; specialty?: string | null; email?: string | null; phone?: string | null }
) {
  const existing = await prisma.serviceProvider.findFirst({
    where: { id: providerId, tenantId },
    select: { id: true }
  });

  if (!existing) {
    throw notFound('Prestataire introuvable ou inaccessible');
  }

  const name = data.name?.trim();
  if (name !== undefined) await assertProviderNameAvailable(tenantId, name, providerId);

  try {
    return await prisma.serviceProvider.update({
      where: { id: providerId },
      data: { ...data, ...(name !== undefined ? { name } : {}) }
    });
  } catch (error) {
    if (name !== undefined && (error as { code?: string } | null)?.code === 'P2002') throw providerNameConflict(name);
    throw error;
  }
}

/**
 * Refuse la suppression d'un prestataire encore lie a un contrat ou un
 * incident (ecart recette #2) : le supprimer aurait laisse ces lignes
 * pointer vers un prestataire disparu sans le dire.
 */
export async function deleteServiceProviderByTenant(tenantId: string, providerId: string) {
  const existing = await prisma.serviceProvider.findFirst({
    where: { id: providerId, tenantId },
    select: { id: true }
  });

  if (!existing) {
    throw notFound('Prestataire introuvable ou inaccessible');
  }

  const [contractsCount, incidentsCount] = await Promise.all([
    prisma.maintenanceContract.count({ where: { providerId } }),
    prisma.syndicateIncident.count({ where: { providerId } })
  ]);

  if (contractsCount > 0 || incidentsCount > 0) {
    throw conflict('Ce prestataire a des contrats ou des incidents lies : il ne peut pas etre supprime.');
  }

  return prisma.serviceProvider.delete({
    where: { id: providerId }
  });
}

export async function listMaintenanceContractsBySyndicate(
  tenantId: string,
  syndicateId: string,
  filters?: { status?: 'ACTIVE' | 'EXPIRED' | 'TERMINATED' }
) {
  return prisma.maintenanceContract.findMany({
    where: {
      syndicateId,
      syndicate: {
        tenantId
      },
      ...(filters?.status ? { status: filters.status } : {})
    },
    include: {
      provider: true,
      syndicate: true
    },
    orderBy: [{ endDate: 'asc' }, { createdAt: 'desc' }]
  });
}

/**
 * BUG-2026-09-30-059 : un contrat ACTIF du meme prestataire, de la meme nature
 * (casse et espaces ignores) et de periode qui chevauche celle d'un contrat
 * existant de la copropriete est un doublon : refus 409 explicite.
 */
async function assertNoOverlappingContract(
  syndicateId: string,
  contract: { providerId: string; nature: string; startDate: Date; endDate: Date | null },
  excludeContractId?: string
) {
  const nature = contract.nature.trim();
  const duplicate = await prisma.maintenanceContract.findFirst({
    where: {
      syndicateId,
      ...(excludeContractId ? { id: { not: excludeContractId } } : {}),
      providerId: contract.providerId,
      status: 'ACTIVE',
      nature: { equals: nature, mode: 'insensitive' },
      // Chevauchement : l'existant commence avant la fin du nouveau (ou sans fin) et finit apres son debut (ou sans fin).
      ...(contract.endDate ? { startDate: { lte: contract.endDate } } : {}),
      OR: [{ endDate: null }, { endDate: { gte: contract.startDate } }]
    },
    select: { id: true }
  });
  if (duplicate) {
    const message = `Un contrat « ${nature} » est déjà actif avec ce prestataire sur cette période.`;
    throw new ConflictError(message, [{ field: 'nature', message }]);
  }
}

export async function createMaintenanceContract(
  tenantId: string,
  data: {
    syndicateId: string;
    providerId: string;
    nature: string;
    startDate: Date;
    endDate?: Date | null;
    annualAmount?: number;
    currency: string;
    renewalAlertDays: number;
  }
) {
  const [syndicate, provider] = await Promise.all([
    prisma.syndicate.findFirst({
      where: {
        id: data.syndicateId,
        tenantId
      },
      select: { id: true }
    }),
    prisma.serviceProvider.findFirst({
      where: {
        id: data.providerId,
        tenantId
      },
      select: { id: true }
    })
  ]);

  if (!syndicate) {
    throw notFound('Copropriété introuvable ou inaccessible');
  }

  if (!provider) {
    throw notFound('Prestataire introuvable ou inaccessible');
  }

  if (data.endDate && data.endDate < data.startDate) {
    throw unprocessableEntity('La date de fin du contrat doit etre posterieure a sa date de debut');
  }

  await assertNoOverlappingContract(data.syndicateId, {
    providerId: data.providerId,
    nature: data.nature,
    startDate: data.startDate,
    endDate: data.endDate ?? null
  });

  return prisma.maintenanceContract.create({
    data
  });
}

export async function getMaintenanceContractByTenant(tenantId: string, syndicateId: string, contractId: string) {
  return prisma.maintenanceContract.findFirst({
    where: {
      id: contractId,
      syndicateId,
      syndicate: {
        tenantId
      }
    },
    include: {
      provider: true,
      syndicate: true
    }
  });
}

type ContractTerms = {
  providerId: string;
  nature: string;
  startDate: Date;
  endDate: Date | null;
  status: string;
};

/** Vrai si la modification change les dates, le statut ou le perimetre (prestataire, nature). */
function contractTermsChanged(before: ContractTerms, after: ContractTerms) {
  const key = (c: ContractTerms) =>
    JSON.stringify([c.providerId, c.nature?.trim().toLowerCase(), c.startDate, c.endDate, c.status]);
  return key(before) !== key(after);
}

export async function updateMaintenanceContractByTenant(
  tenantId: string,
  syndicateId: string,
  contractId: string,
  data: {
    providerId?: string;
    nature?: string;
    startDate?: Date;
    endDate?: Date | null;
    annualAmount?: number | null;
    currency?: string;
    renewalAlertDays?: number;
    status?: 'ACTIVE' | 'EXPIRED' | 'TERMINATED';
  },
  assertRequiredFields?: () => Promise<void>
) {
  const existing = await prisma.maintenanceContract.findFirst({
    where: {
      id: contractId,
      syndicateId,
      syndicate: {
        tenantId
      }
    },
    select: { id: true, providerId: true, nature: true, startDate: true, endDate: true, status: true }
  });

  if (!existing) {
    throw notFound('Contrat introuvable ou inaccessible');
  }

  // Un prestataire d'une autre agence ne peut pas etre rattache au contrat (meme 404 qu'un inexistant).
  if (data.providerId) {
    const provider = await prisma.serviceProvider.findFirst({
      where: { id: data.providerId, tenantId },
      select: { id: true }
    });
    if (!provider) {
      throw notFound('Prestataire introuvable ou inaccessible');
    }
  }

  // La fin ne precede jamais le debut, sur les valeurs finales (saisies ou deja enregistrees).
  const finalStart = data.startDate ?? existing.startDate;
  const finalEnd = data.endDate === undefined ? existing.endDate : data.endDate;
  if (finalStart && finalEnd && finalEnd < finalStart) {
    throw unprocessableEntity('La date de fin du contrat doit etre posterieure a sa date de debut');
  }

  // Memes regles qu'a la creation, seulement si les dates, le statut ou le perimetre changent.
  const next: ContractTerms = {
    providerId: data.providerId ?? existing.providerId,
    nature: data.nature ?? existing.nature,
    startDate: finalStart,
    endDate: finalEnd,
    status: data.status ?? existing.status
  };
  if (contractTermsChanged(existing, next)) {
    await assertRequiredFields?.();
    if (next.status === 'ACTIVE') await assertNoOverlappingContract(syndicateId, next, contractId);
  }

  return prisma.maintenanceContract.update({
    where: { id: contractId },
    data
  });
}

export async function deleteMaintenanceContractByTenant(tenantId: string, syndicateId: string, contractId: string) {
  const existing = await prisma.maintenanceContract.findFirst({
    where: {
      id: contractId,
      syndicateId,
      syndicate: {
        tenantId
      }
    },
    select: { id: true }
  });

  if (!existing) {
    throw notFound('Contrat introuvable ou inaccessible');
  }

  return prisma.maintenanceContract.delete({
    where: { id: contractId }
  });
}

export async function listDocumentsBySyndicate(
  tenantId: string,
  syndicateId: string,
  filters?: { type?: (typeof SYNDICATE_DOCUMENT_TYPES)[number] }
) {
  const syndicate = await prisma.syndicate.findFirst({
    where: {
      id: syndicateId,
      tenantId
    },
    select: {
      id: true
    }
  });

  // Copropriété d'une autre agence ou inexistante : 404, comme les autres lectures (et non une liste vide
  // qui laissait croire à un coffre sans document).
  if (!syndicate?.id) {
    throw notFound('Copropriété introuvable ou inaccessible');
  }

  return prisma.syndicateDocument.findMany({
    where: {
      syndicateId: syndicate.id,
      type: filters?.type ? filters.type : { in: [...SYNDICATE_DOCUMENT_TYPES] }
    },
    orderBy: [{ expiresAt: 'asc' }, { createdAt: 'desc' }]
  });
}

export async function createDocumentForSyndicate(
  tenantId: string,
  data: {
    syndicateId: string;
    title: string;
    type: 'REGULATION' | 'GENERAL_MEETING_MINUTES' | 'DIAGNOSTIC' | 'INSURANCE' | 'BUDGET' | 'OTHER';
    fileUrl: string;
    expiresAt?: Date;
    visibleToCoOwners?: boolean;
  }
) {
  const syndicate = await prisma.syndicate.findFirst({
    where: {
      id: data.syndicateId,
      tenantId
    },
    select: { id: true }
  });

  if (!syndicate) {
    throw notFound('Copropriété introuvable ou inaccessible');
  }

  return prisma.syndicateDocument.create({
    data: {
      syndicateId: data.syndicateId,
      title: data.title,
      type: data.type,
      fileUrl: data.fileUrl,
      expiresAt: data.expiresAt,
      // Défaut fermé sauf règlement et PV d'AG (communicables à tout copropriétaire).
      visibleToCoOwners:
        data.visibleToCoOwners ?? (data.type === 'REGULATION' || data.type === 'GENERAL_MEETING_MINUTES')
    }
  });
}

export async function updateDocumentForSyndicate(
  tenantId: string,
  syndicateId: string,
  documentId: string,
  data: {
    title?: string;
    type?: 'REGULATION' | 'GENERAL_MEETING_MINUTES' | 'DIAGNOSTIC' | 'INSURANCE' | 'BUDGET' | 'OTHER';
    visibleToCoOwners?: boolean;
  }
) {
  // Le document doit appartenir au syndicat de l'URL ET à une copropriété de
  // l'agence : sinon la même 404 qu'un document inexistant.
  const syndicate = await prisma.syndicate.findFirst({ where: { id: syndicateId, tenantId }, select: { id: true } });
  const existing = syndicate
    ? await prisma.syndicateDocument.findFirst({
        where: { id: documentId, syndicateId: syndicate.id },
        select: { id: true }
      })
    : null;
  if (!existing) {
    throw notFound('Document introuvable ou inaccessible');
  }

  return prisma.syndicateDocument.update({
    where: { id: existing.id },
    data: {
      ...(data.title !== undefined ? { title: data.title } : {}),
      ...(data.type !== undefined ? { type: data.type } : {}),
      ...(data.visibleToCoOwners !== undefined ? { visibleToCoOwners: data.visibleToCoOwners } : {})
    }
  });
}

export async function listFundsBySyndicate(tenantId: string, syndicateId: string) {
  // Copropriete d'une autre agence ou inexistante : 404, comme les autres lectures (et non une liste vide).
  const syndicate = await prisma.syndicate.findFirst({
    where: { id: syndicateId, tenantId },
    select: { id: true }
  });
  if (!syndicate?.id) {
    throw notFound('Copropriété introuvable ou inaccessible');
  }
  return prisma.syndicateFund.findMany({
    where: {
      syndicateId,
      syndicate: {
        tenantId
      }
    },
    orderBy: { name: 'asc' }
  });
}

export async function listCommonAssetsBySyndicate(tenantId: string, syndicateId: string) {
  return prisma.commonAreaAsset.findMany({
    where: {
      syndicateId,
      syndicate: {
        tenantId
      }
    },
    orderBy: [{ nextMaintenanceDate: 'asc' }, { createdAt: 'desc' }]
  });
}

export async function getFinanceSummaryBySyndicate(tenantId: string, syndicateId: string) {
  const [funds, charges, advances] = await Promise.all([
    listFundsBySyndicate(tenantId, syndicateId),
    prisma.chargeCall.findMany({
      where: {
        syndicateId,
        syndicate: {
          tenantId
        }
      },
      include: {
        allocations: { select: { amount: true } }
      }
    }),
    prisma.chargePayment.findMany({
      where: { lot: { syndicateId, syndicate: { tenantId } }, unallocatedAmount: { gt: 0 } },
      select: { unallocatedAmount: true }
    })
  ]);

  // Un appel de montant nul n'est ni du ni en retard (BUG-050).
  const overdueCharges = charges.filter(
    charge => Number(charge.amount) > 0 && deriveChargeCallStatus(charge.status, charge.dueDate) === 'OVERDUE'
  );
  const totalCalled = roundMoney(charges.reduce((sum: number, charge) => sum + Number(charge.amount), 0));
  // Lot S2 : le regle d'un appel se lit dans ses affectations ; l'avance
  // (paiements non encore affectes) est rapportee a part.
  const totalPaid = roundMoney(
    charges.reduce((sum: number, charge) => sum + paidFromAllocations(charge.allocations), 0)
  );
  const totalAdvance = fromCents(advances.reduce((sum, payment) => sum + toCents(payment.unallocatedAmount), 0));

  return {
    funds,
    totals: {
      totalFundsBalance: roundMoney(funds.reduce((sum: number, fund) => sum + Number(fund.balance), 0)),
      totalCalled,
      totalPaid,
      totalOutstanding: computeOutstanding(totalCalled, totalPaid),
      totalAdvance,
      overdueCount: overdueCharges.length,
      overdueAmount: roundMoney(
        overdueCharges.reduce((sum: number, charge) => {
          const paid = paidFromAllocations(charge.allocations);
          return sum + computeOutstanding(Number(charge.amount), paid);
        }, 0)
      )
    }
  };
}

/** Proprietaire affiche au recouvrement : celui du lot, sinon le proprietaire principal de ses profils actuels. */
function overdueOwner(lot: {
  owner?: { id: string; firstName: string | null; lastName: string | null; email: string | null } | null;
  ownerProfiles?: Array<Parameters<typeof pickPrimaryOwnerProfile>[0][number] & { contact?: any }>;
}) {
  const primary = lot.owner ?? pickPrimaryOwnerProfile(lot.ownerProfiles ?? [])?.contact ?? null;
  return primary
    ? { id: primary.id, firstName: primary.firstName, lastName: primary.lastName, email: primary.email }
    : null;
}

export async function listOverdueDashboardBySyndicate(tenantId: string, syndicateId: string) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);

  const now = new Date();
  const calls = await prisma.chargeCall.findMany({
    where: {
      syndicateId,
      syndicate: { tenantId },
      dueDate: { lt: now },
      // Un appel de montant nul n'est ni du ni en retard (BUG-050).
      amount: { gt: 0 },
      status: { in: ['PENDING', 'PARTIAL', 'OVERDUE'] }
    },
    include: {
      lot: {
        include: {
          owner: true,
          // Proprietaire = profils actuels du lot (meme regle que la liste et le compte, BUG-087).
          ownerProfiles: {
            select: {
              id: true,
              contactId: true,
              ownershipPercentage: true,
              ownedSince: true,
              ownedUntil: true,
              isActive: true,
              contact: { select: { id: true, firstName: true, lastName: true, legalName: true, email: true } }
            }
          },
          property: {
            select: {
              id: true,
              title: true,
              address: true,
              internalReference: true
            }
          }
        }
      },
      allocations: { select: { amount: true } }
    },
    orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }]
  });

  // Nombre de relances par appel (compte serveur, sans plafond), borne a l'agence et a la copropriete.
  const reminderGroups = calls.length
    ? await prisma.paymentReminder.groupBy({
        by: ['chargeCallId'],
        where: {
          chargeCallId: { in: calls.map(call => call.id) },
          chargeCall: { syndicateId, syndicate: { tenantId } }
        },
        _count: { _all: true }
      })
    : [];
  const remindersByCall = new Map<string, number>(reminderGroups.map(group => [group.chargeCallId, group._count._all]));

  const items = calls.flatMap(call => {
    const paid = paidFromAllocations(call.allocations);
    const amount = Number(call.amount);
    const outstanding = computeOutstanding(amount, paid);
    // Solde deja couvert (paiement ou avance imputee) : plus rien de du, donc pas de retard.
    if (outstanding <= 0) return [];
    const lateMs = now.getTime() - call.dueDate.getTime();
    const daysLate = Math.max(0, Math.floor(lateMs / (24 * 60 * 60 * 1000)));

    return {
      chargeCallId: call.id,
      lotId: call.lotId,
      lotNumber: call.lot.lotNumber,
      property: call.lot.property
        ? {
            id: call.lot.property.id,
            title: call.lot.property.title,
            address: call.lot.property.address,
            internalReference: call.lot.property.internalReference
          }
        : null,
      owner: overdueOwner(call.lot),
      ...presentLotOwners(call.lot.ownerProfiles ?? []),
      dueDate: call.dueDate,
      status: deriveChargeCallStatus(call.status, call.dueDate, now),
      amount,
      paid,
      outstanding,
      daysLate,
      remindersCount: remindersByCall.get(call.id) ?? 0
    };
  });

  const totals = items.reduce(
    (acc, item) => {
      acc.count += 1;
      acc.outstanding += item.outstanding;
      acc.lotIds.add(item.lotId);
      return acc;
    },
    { count: 0, outstanding: 0, lotIds: new Set<string>() }
  );

  return {
    items,
    totals: {
      overdueCount: totals.count,
      // « Lots en retard » : un lot compte une fois, quel que soit le nombre de ses appels impayes.
      overdueLotCount: totals.lotIds.size,
      overdueAmount: roundMoney(totals.outstanding)
    }
  };
}

export type PaymentReminderListFilters = PaginationInput & {
  search?: string;
  status?: ('SENT' | 'DELIVERED' | 'FAILED')[];
  channel?: ('EMAIL' | 'SMS' | 'WHATSAPP' | 'PUSH')[];
  level?: number;
  from?: Date;
  to?: Date;
  lotId?: string;
};

function buildPaymentReminderListWhere(
  tenantId: string,
  syndicateId: string,
  filters?: PaymentReminderListFilters
): Prisma.PaymentReminderWhereInput {
  return {
    chargeCall: {
      syndicateId,
      syndicate: { tenantId }
    },
    ...(filters?.lotId ? { lotId: filters.lotId } : {}),
    ...(filters?.status?.length ? { status: { in: filters.status } } : {}),
    ...(filters?.channel?.length ? { channel: { in: filters.channel } } : {}),
    ...(filters?.level ? { reminderLevel: filters.level } : {}),
    ...buildDateRangeFilter('sentAt', { from: filters?.from, to: filters?.to }),
    ...(filters?.search
      ? {
          OR: [
            ...lotOwnerSearchClauses(filters.search),
            { chargeCall: { period: insensitiveContains(filters.search) } }
          ]
        }
      : {})
  };
}

export async function countPaymentRemindersBySyndicate(
  tenantId: string,
  syndicateId: string,
  filters?: PaymentReminderListFilters
) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);
  return prisma.paymentReminder.count({ where: buildPaymentReminderListWhere(tenantId, syndicateId, filters) });
}

export async function listPaymentRemindersBySyndicate(
  tenantId: string,
  syndicateId: string,
  filters?: PaymentReminderListFilters
) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);
  const pager = buildPagination(filters);

  return prisma.paymentReminder.findMany({
    where: buildPaymentReminderListWhere(tenantId, syndicateId, filters),
    include: {
      chargeCall: true,
      lot: {
        include: { owner: true }
      }
    },
    skip: pager.skip,
    take: pager.take,
    orderBy: [{ sentAt: 'desc' }, { createdAt: 'desc' }]
  });
}

export async function createManualReminderForChargeCall(
  tenantId: string,
  syndicateId: string,
  chargeCallId: string,
  data: {
    reminderLevel?: number;
    channel?: 'EMAIL' | 'SMS' | 'WHATSAPP' | 'PUSH';
    sentAt?: Date;
    status?: 'SENT' | 'DELIVERED' | 'FAILED';
    responseAction?: string;
  }
) {
  const call = await prisma.chargeCall.findFirst({
    where: {
      id: chargeCallId,
      syndicateId,
      syndicate: { tenantId }
    },
    include: { allocations: { select: { amount: true } } }
  });

  if (!call) {
    throw notFound('Appel de charges introuvable ou inaccessible');
  }

  const paid = paidFromAllocations(call.allocations);
  const outstanding = computeOutstanding(Number(call.amount), paid);
  if (outstanding <= 0) {
    throw unprocessableEntity('Aucune relance possible: appel deja solde');
  }

  // Spec 047 (D7) : la relance manuelle reste permise, mais l'écran est prévenu qu'un paiement
  // mobile money déclaré attend déjà sa vérification pour cet appel.
  const declared = (await pendingDeclarationsByCall(tenantId, [call.lotId])).get(call.id);

  const reminder = await prisma.paymentReminder.create({
    data: {
      chargeCallId,
      lotId: call.lotId,
      reminderLevel: data.reminderLevel ?? 1,
      channel: data.channel ?? 'EMAIL',
      sentAt: data.sentAt ?? new Date(),
      status: data.status ?? 'SENT',
      responseAction: data.responseAction
    }
  });
  return {
    ...reminder,
    pendingDeclaration: declared
      ? { declarationId: declared.declarationId, createdAt: declared.createdAt.toISOString() }
      : null
  };
}

export type ReminderBatchExclusionReason = 'PAYMENT_PLAN_ACTIVE' | 'REMINDER_TOO_RECENT' | 'DECLARED_PAYMENT_PENDING';

/** Délai par défaut (jours) entre deux relances non échouées quand la copropriété n'a pas de ReminderConfig. */
const DEFAULT_REMINDER_DELAY_DAYS = 7;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

function reminderExclusionLabel(reason: ReminderBatchExclusionReason): string {
  switch (reason) {
    case 'PAYMENT_PLAN_ACTIVE':
      return t('plan de paiement actif');
    case 'REMINDER_TOO_RECENT':
      return t('relance trop récente');
    case 'DECLARED_PAYMENT_PENDING':
      return t('paiement déclaré en cours de vérification');
  }
}

/**
 * Sélection commune de l'aperçu et de l'exécution des relances groupées : les deux
 * donnent exactement les mêmes appels éligibles et les mêmes exclusions.
 * Ne crée rien. Les appels déjà soldés sont ignorés sans motif (comme avant).
 */
async function selectReminderBatch(tenantId: string, syndicateId: string, now: Date) {
  const dueCalls = await prisma.chargeCall.findMany({
    where: {
      syndicateId,
      syndicate: { tenantId },
      dueDate: { lt: now },
      amount: { gt: 0 },
      status: { in: ['PENDING', 'PARTIAL', 'OVERDUE'] }
    },
    include: {
      allocations: { select: { amount: true } },
      lot: { select: { lotNumber: true } }
    }
  });

  const callIds = dueCalls.map(call => call.id);
  const lotIds = Array.from(new Set(dueCalls.map(call => call.lotId)));

  // Spec 047 (D7) : un appel visé par une déclaration de paiement mobile money en attente depuis
  // moins de N jours ouvrés n'est pas relancé (le copropriétaire a déjà payé, la vérification suit).
  const declaredByCall = await pendingDeclarationsByCall(tenantId, lotIds);
  const reviewDays =
    declaredByCall.size > 0
      ? (await getDeclaredPaymentRules(prisma, tenantId, syndicateId)).reviewAlertBusinessDays
      : 0;

  const [reminders, activeSchedules, configs] =
    dueCalls.length === 0
      ? [[], [], []]
      : await Promise.all([
          prisma.paymentReminder.findMany({
            where: { chargeCallId: { in: callIds } },
            select: { chargeCallId: true, status: true, sentAt: true }
          }),
          prisma.paymentSchedule.findMany({
            where: { lotId: { in: lotIds }, status: 'ACTIVE', lot: { syndicate: { tenantId } } },
            select: { lotId: true }
          }),
          prisma.reminderConfig.findMany({
            where: { syndicateId, syndicate: { tenantId } },
            select: { level: true, delayDays: true }
          })
        ]);

  const lotsWithPlan = new Set(activeSchedules.map(schedule => schedule.lotId));
  const delayByLevel = new Map(configs.map(config => [config.level, config.delayDays]));
  const remindersByCall = new Map<string, Array<{ status: string; sentAt: Date }>>();
  for (const reminder of reminders) {
    const list = remindersByCall.get(reminder.chargeCallId) ?? [];
    list.push({ status: reminder.status, sentAt: reminder.sentAt });
    remindersByCall.set(reminder.chargeCallId, list);
  }

  const eligible: Array<{
    chargeCallId: string;
    lotId: string;
    lotNumber: string;
    period: string;
    dueDate: Date;
    outstanding: number;
    currency: string;
    currentLevel: number;
    nextLevel: number;
    lastReminderAt: Date | null;
  }> = [];
  const excluded: Array<{
    chargeCallId: string;
    lotNumber: string;
    period: string;
    reason: ReminderBatchExclusionReason;
    reasonLabel: string;
  }> = [];

  for (const call of dueCalls) {
    // Un appel entierement couvert (paiement ou avance imputee) n'est jamais relance.
    const outstanding = computeOutstanding(Number(call.amount), paidFromAllocations(call.allocations));
    if (outstanding <= 0) continue;

    const exclude = (reason: ReminderBatchExclusionReason) =>
      excluded.push({
        chargeCallId: call.id,
        lotNumber: call.lot.lotNumber,
        period: call.period,
        reason,
        reasonLabel: reminderExclusionLabel(reason)
      });

    if (lotsWithPlan.has(call.lotId)) {
      exclude('PAYMENT_PLAN_ACTIVE');
      continue;
    }
    const declared = declaredByCall.get(call.id);
    if (declared && !isDeclarationReviewOverdue(declared.createdAt, reviewDays, now)) {
      exclude('DECLARED_PAYMENT_PENDING');
      continue;
    }

    const existing = remindersByCall.get(call.id) ?? [];
    const nextLevel = Math.min(existing.length + 1, 4);
    // Une relance FAILED n'est pas arrivée : elle ne retarde pas la suivante.
    const delivered = existing.filter(reminder => reminder.status !== 'FAILED');
    const lastReminderAt = delivered.reduce<Date | null>(
      (latest, reminder) => (!latest || reminder.sentAt > latest ? reminder.sentAt : latest),
      null
    );
    if (lastReminderAt) {
      const delayDays = delayByLevel.get(nextLevel) ?? DEFAULT_REMINDER_DELAY_DAYS;
      if (now.getTime() - lastReminderAt.getTime() < delayDays * MS_PER_DAY) {
        exclude('REMINDER_TOO_RECENT');
        continue;
      }
    }

    eligible.push({
      chargeCallId: call.id,
      lotId: call.lotId,
      lotNumber: call.lot.lotNumber,
      period: call.period,
      dueDate: call.dueDate,
      outstanding,
      currency: call.currency,
      currentLevel: Math.min(existing.length, 4),
      nextLevel,
      lastReminderAt
    });
  }

  return { processedCalls: dueCalls.length, eligible, excluded };
}

function countExclusionsByReason(excluded: Array<{ reason: ReminderBatchExclusionReason }>) {
  const byReason: Record<string, number> = {};
  for (const item of excluded) byReason[item.reason] = (byReason[item.reason] ?? 0) + 1;
  return byReason;
}

/** Aperçu des relances groupées : mêmes règles que l'exécution, ne crée rien. */
export async function previewReminderBatchForSyndicate(tenantId: string, syndicateId: string) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);
  const { eligible, excluded } = await selectReminderBatch(tenantId, syndicateId, new Date());
  return {
    eligible: eligible.map(({ lotId: _lotId, ...item }) => item),
    excluded,
    totals: { eligible: eligible.length, excluded: excluded.length }
  };
}

export async function runReminderBatchForSyndicate(tenantId: string, syndicateId: string) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);

  const now = new Date();
  const { processedCalls, eligible, excluded } = await selectReminderBatch(tenantId, syndicateId, now);

  return prisma.$transaction(async tx => {
    const createdReminderIds: string[] = [];

    for (const item of eligible) {
      const reminder = await tx.paymentReminder.create({
        data: {
          chargeCallId: item.chargeCallId,
          lotId: item.lotId,
          reminderLevel: item.nextLevel,
          channel: 'EMAIL',
          sentAt: now,
          status: 'SENT'
        }
      });
      createdReminderIds.push(reminder.id);
    }

    return {
      processedCalls,
      remindersCreated: createdReminderIds.length,
      createdReminderIds,
      excluded,
      excludedByReason: countExclusionsByReason(excluded)
    };
  });
}

export type LatePenaltyListFilters = PaginationInput & {
  search?: string;
  waived?: boolean;
  lotId?: string;
};

function buildLatePenaltyListWhere(
  tenantId: string,
  syndicateId: string,
  filters?: LatePenaltyListFilters
): Prisma.LatePaymentPenaltyWhereInput {
  return {
    chargeCall: {
      syndicateId,
      syndicate: { tenantId }
    },
    ...(filters?.lotId ? { lotId: filters.lotId } : {}),
    ...(filters?.waived !== undefined ? { waived: filters.waived } : {}),
    ...(filters?.search ? { OR: lotOwnerSearchClauses(filters.search) } : {})
  };
}

export async function countLatePaymentPenaltiesBySyndicate(
  tenantId: string,
  syndicateId: string,
  filters?: LatePenaltyListFilters
) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);
  return prisma.latePaymentPenalty.count({ where: buildLatePenaltyListWhere(tenantId, syndicateId, filters) });
}

export async function listLatePaymentPenaltiesBySyndicate(
  tenantId: string,
  syndicateId: string,
  filters?: LatePenaltyListFilters
) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);
  const pager = buildPagination(filters);

  return prisma.latePaymentPenalty.findMany({
    where: buildLatePenaltyListWhere(tenantId, syndicateId, filters),
    include: {
      chargeCall: true,
      lot: {
        include: {
          owner: true,
          property: {
            select: {
              id: true,
              title: true,
              address: true,
              internalReference: true
            }
          }
        }
      }
    },
    skip: pager.skip,
    take: pager.take,
    orderBy: [{ appliedAt: 'desc' }, { createdAt: 'desc' }]
  });
}

export async function createLatePaymentPenaltyForChargeCall(
  tenantId: string,
  syndicateId: string,
  chargeCallId: string,
  data: {
    daysLate?: number;
    penaltyRate: number;
    penaltyAmount?: number;
    appliedAt?: Date;
    waived?: boolean;
    waivedReason?: string;
  }
) {
  const call = await prisma.chargeCall.findFirst({
    where: {
      id: chargeCallId,
      syndicateId,
      syndicate: { tenantId }
    },
    include: { allocations: { select: { amount: true } } }
  });

  if (!call) {
    throw notFound('Appel de charges introuvable ou inaccessible');
  }

  const paid = paidFromAllocations(call.allocations);
  const outstanding = computeOutstanding(Number(call.amount), paid);
  if (outstanding <= 0) {
    throw unprocessableEntity('Aucune penalite possible: appel deja solde');
  }

  const appliedAt = data.appliedAt ?? new Date();
  const dueDate = call.dueDate;
  const computedDaysLate = Math.max(0, Math.floor((appliedAt.getTime() - dueDate.getTime()) / (24 * 60 * 60 * 1000)));
  const daysLate = data.daysLate ?? computedDaysLate;

  // Devise de l'appel : en FCFA (XOF, XAF...) la penalite est un nombre entier de francs.
  const callCurrency = (call as { currency?: string | null }).currency;
  const computedPenalty = computeLatePenalty(outstanding, data.penaltyRate, daysLate, callCurrency);
  // Un montant saisi est plafonné au reste dû, comme le calcul (computeLatePenalty).
  const penaltyAmount = Math.min(
    roundMoneyForCurrency(data.penaltyAmount ?? computedPenalty, callCurrency),
    roundMoneyForCurrency(outstanding, callCurrency)
  );

  // Une penalite creee deja remise ne debite rien : sinon le compte du lot porterait un
  // debit sans credit de remise (et la remise, refusee sur une penalite deja remise,
  // ne pourrait jamais le compenser).
  const createdWaived = data.waived === true;

  return prisma.$transaction(async tx => {
    const penalty = await tx.latePaymentPenalty.create({
      data: {
        chargeCallId: call.id,
        lotId: call.lotId,
        daysLate,
        penaltyRate: data.penaltyRate,
        penaltyAmount,
        appliedAt,
        waived: createdWaived,
        ...(createdWaived ? { waivedAt: appliedAt } : {}),
        waivedReason: data.waivedReason
      }
    });

    const account = createdWaived ? null : await ensureOwnerAccountForLotTx(tx, tenantId, syndicateId, call.lotId);
    if (account) {
      await appendOwnerAccountTransactionTx(tx, {
        accountId: account.id,
        type: 'PENALTY',
        debit: penaltyAmount,
        label: 'Pénalité de retard',
        sourceId: penalty.id,
        transactionDate: appliedAt
      });
    }

    return penalty;
  });
}

export async function waiveLatePaymentPenaltyByTenant(
  tenantId: string,
  syndicateId: string,
  penaltyId: string,
  waivedReason: string
) {
  const penalty = await prisma.latePaymentPenalty.findFirst({
    where: {
      id: penaltyId,
      chargeCall: {
        syndicateId,
        syndicate: { tenantId }
      }
    },
    select: {
      id: true,
      penaltyAmount: true,
      lotId: true,
      waived: true
    }
  });

  if (!penalty) {
    throw notFound('Penalite introuvable ou inaccessible');
  }

  // Une remise ne se rejoue pas : sinon chaque appel recredite le compte du lot.
  if (penalty.waived) {
    throw conflict('Cette penalite a deja ete remise');
  }

  return prisma.$transaction(async tx => {
    // Bascule atomique : sous deux requetes simultanees, une seule passe de `waived: false` a `true`.
    const switched = await tx.latePaymentPenalty.updateMany({
      where: { id: penaltyId, waived: false },
      data: { waived: true }
    });
    if (switched.count === 0) {
      throw conflict('Cette penalite a deja ete remise');
    }

    const updated = await tx.latePaymentPenalty.update({
      where: { id: penaltyId },
      data: {
        waived: true,
        waivedAt: new Date(),
        waivedReason
      }
    });

    const account = await ensureOwnerAccountForLotTx(tx, tenantId, syndicateId, penalty.lotId);
    if (account) {
      await appendOwnerAccountTransactionTx(tx, {
        accountId: account.id,
        type: 'WAIVER',
        credit: Number(penalty.penaltyAmount),
        label: 'Remise de pénalité',
        sourceId: penalty.id,
        transactionDate: new Date()
      });
    }

    return updated;
  });
}

export async function createPaymentScheduleForChargeCall(
  tenantId: string,
  syndicateId: string,
  chargeCallId: string,
  data: {
    agreedAt?: Date;
    totalAmount: number;
    instalments: Array<{ dueDate: Date; amount: number }>;
  }
) {
  const call = await prisma.chargeCall.findFirst({
    where: {
      id: chargeCallId,
      syndicateId,
      syndicate: { tenantId }
    },
    include: { allocations: { select: { amount: true } } }
  });

  if (!call) {
    throw notFound('Appel de charges introuvable ou inaccessible');
  }

  const paid = paidFromAllocations(call.allocations);
  const outstanding = computeOutstanding(Number(call.amount), paid);
  if (outstanding <= 0) {
    throw unprocessableEntity('Aucun echeancier possible: appel deja solde');
  }

  const instalmentsTotal = roundMoney(data.instalments.reduce((sum, i) => sum + i.amount, 0));
  if (roundMoney(data.totalAmount) !== instalmentsTotal) {
    throw unprocessableEntity("Le total de l'echeancier doit correspondre a la somme des echeances");
  }

  return prisma.$transaction(async tx => {
    const schedule = await tx.paymentSchedule.create({
      data: {
        chargeCallId: call.id,
        lotId: call.lotId,
        agreedAt: data.agreedAt ?? new Date(),
        totalAmount: data.totalAmount,
        status: 'ACTIVE'
      }
    });

    await tx.paymentScheduleInstalment.createMany({
      data: data.instalments.map(instalment => ({
        scheduleId: schedule.id,
        dueDate: instalment.dueDate,
        amount: instalment.amount,
        status: 'PENDING'
      }))
    });

    return tx.paymentSchedule.findUnique({
      where: { id: schedule.id },
      include: { instalments: true }
    });
  });
}

export type PaymentScheduleListFilters = PaginationInput & {
  search?: string;
  status?: ('ACTIVE' | 'COMPLETED' | 'DEFAULTED')[];
  lotId?: string;
};

function buildPaymentScheduleListWhere(
  tenantId: string,
  syndicateId: string,
  filters?: PaymentScheduleListFilters
): Prisma.PaymentScheduleWhereInput {
  return {
    chargeCall: {
      syndicateId,
      syndicate: { tenantId }
    },
    ...(filters?.lotId ? { lotId: filters.lotId } : {}),
    ...(filters?.status?.length ? { status: { in: filters.status } } : {}),
    ...(filters?.search
      ? {
          OR: [
            ...lotOwnerSearchClauses(filters.search),
            { chargeCall: { period: insensitiveContains(filters.search) } }
          ]
        }
      : {})
  };
}

export async function countPaymentSchedulesBySyndicate(
  tenantId: string,
  syndicateId: string,
  filters?: PaymentScheduleListFilters
) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);
  return prisma.paymentSchedule.count({ where: buildPaymentScheduleListWhere(tenantId, syndicateId, filters) });
}

export async function listPaymentSchedulesBySyndicate(
  tenantId: string,
  syndicateId: string,
  filters?: PaymentScheduleListFilters
) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);
  const pager = buildPagination(filters);

  return prisma.paymentSchedule.findMany({
    where: buildPaymentScheduleListWhere(tenantId, syndicateId, filters),
    include: {
      chargeCall: true,
      lot: {
        include: {
          owner: true,
          property: {
            select: {
              id: true,
              title: true,
              address: true,
              internalReference: true
            }
          }
        }
      },
      instalments: {
        orderBy: [{ dueDate: 'asc' }]
      }
    },
    skip: pager.skip,
    take: pager.take,
    orderBy: [{ createdAt: 'desc' }]
  });
}

async function getOrCreateOwnerAccountForLot(tenantId: string, syndicateId: string, lotId: string) {
  return prisma.$transaction(async tx => {
    return ensureOwnerAccountForLotTx(tx, tenantId, syndicateId, lotId);
  });
}

/**
 * Rapproche le compte d'un lot avec l'historique reel de ses appels de
 * charges et de ses paiements.
 *
 * Constat de recette : seuls les appels crees par la creation directe
 * debitaient le compte ; ceux generes depuis une campagne budgetaire
 * (`generateChargeCallsFromBudget`) passaient par un `createMany` qui ne
 * touchait jamais le grand livre — corrige a la source ci-dessus, mais les
 * appels deja generes avant ce correctif restent orphelins de toute
 * ecriture. Ce rapprochement les rattrape sans migration ni script a lancer
 * a la main : chaque `ChargeCall`/`ChargePayment` du lot sans
 * `OwnerAccountTransaction` correspondante (identifiee par `sourceId`) se
 * voit ajouter l'ecriture manquante.
 *
 * Declenchement choisi : automatique, a chaque ouverture du compte du lot
 * (`getOwnerAccountByLot`, donc `/compte` et `/compte/transactions`), plutot
 * qu'un bouton dedie « Rapprocher le compte ». Un rattrapage automatique est
 * plus sur qu'une action que quelqu'un doit penser a declencher, et le cout
 * (parcourir les appels et paiements d'UN lot) reste negligeable a chaque
 * lecture.
 *
 * Idempotence sous concurrence : `OwnerAccountTransaction` n'a pas de
 * contrainte unique sur `sourceId` (aucune migration autorisee pour ce lot),
 * donc un simple "verifier puis inserer" pourrait dupliquer une ecriture si
 * deux requetes rapprochent le meme compte en meme temps (ex. deux onglets
 * ouverts sur la meme page). Un verrou consultatif Postgres scope au compte
 * — meme idiome que `lib/finance/cash.ts` et `lot-registry-service.ts` —
 * serialise ces deux requetes : la seconde attend que la premiere ait
 * committe, puis relit un etat ou les ecritures qu'elle s'appretait a creer
 * existent deja, et ne les recree pas.
 */
export async function reconcileOwnerAccountLedgerForLot(
  tenantId: string,
  syndicateId: string,
  lotId: string
): Promise<{ accountId: string | null; created: number }> {
  return prisma.$transaction(async tx => {
    const account = await ensureOwnerAccountForLotTx(tx, tenantId, syndicateId, lotId);
    if (!account) {
      return { accountId: null, created: 0 };
    }

    const lockKey = `owner-account-ledger:${account.id}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;

    const [charges, payments, existingEntries] = await Promise.all([
      tx.chargeCall.findMany({
        where: { lotId, syndicateId, syndicate: { tenantId } },
        select: { id: true, amount: true, period: true, dueDate: true }
      }),
      tx.chargePayment.findMany({
        // Lot S2 : un paiement appartient a un lot, avec ou sans appel (avance pure).
        where: { lotId, lot: { syndicateId, syndicate: { tenantId } } },
        select: { id: true, amount: true, paidAt: true, reference: true }
      }),
      tx.ownerAccountTransaction.findMany({
        where: { accountId: account.id, sourceId: { not: null } },
        select: { sourceId: true, type: true }
      })
    ]);

    const covered = new Set(existingEntries.map(entry => `${entry.type}:${entry.sourceId}`));

    interface PendingEntry {
      date: Date;
      apply: () => Promise<unknown>;
    }
    const pending: PendingEntry[] = [];

    for (const charge of charges) {
      if (covered.has(`CHARGE_CALL:${charge.id}`)) continue;
      pending.push({
        date: charge.dueDate,
        apply: () =>
          appendOwnerAccountTransactionTx(tx, {
            accountId: account.id,
            type: 'CHARGE_CALL',
            debit: Number(charge.amount),
            label: `Appel de charges ${charge.period}`,
            sourceId: charge.id,
            transactionDate: charge.dueDate
          })
      });
    }

    for (const payment of payments) {
      if (covered.has(`PAYMENT:${payment.id}`)) continue;
      pending.push({
        date: payment.paidAt,
        apply: () =>
          appendOwnerAccountTransactionTx(tx, {
            accountId: account.id,
            type: 'PAYMENT',
            credit: Number(payment.amount),
            label: 'Paiement appel de charges',
            reference: payment.reference,
            sourceId: payment.id,
            transactionDate: payment.paidAt
          })
      });
    }

    // Ordre chronologique : ce lot d'ecritures manquantes reconstitue un
    // solde courant coherent entre elles (le grand livre existant, lui, ne
    // rejoue jamais sa propre chronologie une fois ecrit).
    pending.sort((a, b) => a.date.getTime() - b.date.getTime());

    for (const entry of pending) {
      await entry.apply();
    }

    return { accountId: account.id, created: pending.length };
  });
}

export async function getOwnerAccountByLot(tenantId: string, syndicateId: string, lotId: string) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);

  await getOrCreateOwnerAccountForLot(tenantId, syndicateId, lotId);
  await reconcileOwnerAccountLedgerForLot(tenantId, syndicateId, lotId);

  const account = await prisma.ownerAccount.findFirst({
    where: {
      lotId,
      syndicateId,
      syndicate: { tenantId }
    },
    include: {
      syndicate: true,
      lot: {
        include: { owner: true }
      },
      contact: true
    }
  });

  if (!account) {
    throw notFound('Compte lot introuvable ou lot sans proprietaire');
  }

  return account;
}

export type OwnerAccountTransactionListFilters = {
  range?: DateRangeInput;
  type?: ('CHARGE_CALL' | 'PAYMENT' | 'PENALTY' | 'WAIVER' | 'ADJUSTMENT' | 'FUND_TRANSFER')[];
  search?: string;
};

function buildOwnerAccountTransactionWhere(
  accountId: string,
  filters?: OwnerAccountTransactionListFilters
): Prisma.OwnerAccountTransactionWhereInput {
  return {
    accountId,
    ...buildDateRangeFilter('transactionDate', filters?.range),
    ...(filters?.type?.length ? { type: { in: filters.type } } : {}),
    ...(filters?.search ? { label: insensitiveContains(filters.search) } : {})
  };
}

export async function listOwnerAccountTransactionsByLot(
  tenantId: string,
  syndicateId: string,
  lotId: string,
  filters?: OwnerAccountTransactionListFilters & { pagination?: PaginationInput }
) {
  const account = await getOwnerAccountByLot(tenantId, syndicateId, lotId);
  const pager = buildPagination(filters?.pagination);

  const [rows, movements] = await Promise.all([
    prisma.ownerAccountTransaction.findMany({
      where: buildOwnerAccountTransactionWhere(account.id, filters),
      skip: pager.skip,
      take: pager.take,
      // Plus récent d'abord ; même critère secondaire (création) que le cumul.
      orderBy: [{ transactionDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }]
    }),
    loadOwnerAccountMovements(account.id)
  ]);

  // BUG-006 : solde cumulé recalculé dans l'ordre chronologique affiché.
  return applyChronologicalBalances(rows, movements);
}

/**
 * Nombre total de transactions du compte d'un lot (meme filtre de periode que
 * la liste) : la carte « Transactions » ne doit pas compter la seule page
 * renvoyee par `listOwnerAccountTransactionsByLot`.
 */
export async function countOwnerAccountTransactionsByLot(
  tenantId: string,
  syndicateId: string,
  lotId: string,
  filters?: OwnerAccountTransactionListFilters
) {
  const account = await getOwnerAccountByLot(tenantId, syndicateId, lotId);
  return prisma.ownerAccountTransaction.count({
    where: buildOwnerAccountTransactionWhere(account.id, filters)
  });
}

/** Tous les mouvements d'un compte de lot, réduits à ce qu'exige le calcul du solde cumulé. */
async function loadOwnerAccountMovements(accountId: string): Promise<RunningBalanceMovement[]> {
  return prisma.ownerAccountTransaction.findMany({
    where: { accountId },
    select: { id: true, transactionDate: true, createdAt: true, debit: true, credit: true, balanceAfter: true }
  });
}

export async function createOwnerAccountAdjustmentByLot(
  tenantId: string,
  syndicateId: string,
  lotId: string,
  data: {
    direction: 'DEBIT' | 'CREDIT';
    amount: number;
    label: string;
    reference?: string | null;
    transactionDate?: Date;
  }
) {
  const account = await getOwnerAccountByLot(tenantId, syndicateId, lotId);

  return prisma.$transaction(async tx => {
    if (data.direction === 'DEBIT') {
      // Un debit consomme d'abord l'avance disponible du lot (FIFO), sous verrou.
      await lockLotTx(tx, lotId);
      await consumeAdvancesForDebitTx(tx, lotId, toCents(data.amount));
    }
    const transaction = await appendOwnerAccountTransactionTx(tx, {
      accountId: account.id,
      type: 'ADJUSTMENT',
      debit: data.direction === 'DEBIT' ? data.amount : 0,
      credit: data.direction === 'CREDIT' ? data.amount : 0,
      label: data.label,
      reference: data.reference ?? undefined,
      transactionDate: data.transactionDate ?? new Date()
    });

    if (!transaction) {
      throw unprocessableEntity('Impossible de creer la transaction de compte lot');
    }

    return transaction;
  });
}

/**
 * Solde du compte de lot juste avant `before`, lu sur le dernier mouvement
 * strictement anterieur a cette borne.
 *
 * Sans borne, la periode part de la genese du compte : rien ne la precede,
 * l'ouverture est nulle. Jamais le solde courant — c'est tout l'objet du
 * defaut n°3. Meme regle et meme calcul que `getBalanceStrictlyBefore` du
 * grand livre des comptes de tiers (`lib/finance/reports.ts`), auquel ce
 * releve s'aligne.
 */
function getOwnerBalanceStrictlyBefore(movements: RunningBalanceMovement[], before?: Date): number {
  if (!before) {
    return 0;
  }

  // BUG-006 : somme des mouvements antérieurs, et non plus le `balanceAfter`
  // stocké (figé dans l'ordre de création).
  return chronologicalBalanceStrictlyBefore(movements, before);
}

/**
 * Releve du compte de lot sur une periode.
 *
 * **Le solde d'ouverture ne se replie jamais sur le solde courant.** C'est la
 * correction du defaut n°3 du §6.1 bis du plan : quand la periode demandee ne
 * contenait aucun mouvement, ce releve renvoyait `account.balance`, c'est-a-dire
 * le solde du jour. Un releve de 2025 d'un compte mouvemente en 2026 affichait
 * donc le solde de 2026, en ouverture comme en cloture — un chiffre juste, mais
 * a la mauvaise date, ce qui est pire qu'un chiffre absent.
 *
 * Le releve s'ancre desormais sur la chaine des mouvements, jamais sur le solde
 * courant, exactement comme le lot 1 l'a fait pour le compte de tiers
 * (`getBalanceStrictlyBefore` / `getBalanceAtOrBefore`, `lib/finance/reports.ts`).
 * Sur une periode vide, ouverture et cloture valent le solde atteint avant la
 * borne de debut : rien ne s'est passe entre les deux bornes, donc rien n'a
 * bouge.
 */
export async function getOwnerAccountStatementByLot(
  tenantId: string,
  syndicateId: string,
  lotId: string,
  range?: DateRangeInput
) {
  const account = await getOwnerAccountByLot(tenantId, syndicateId, lotId);

  const [rows, movements] = await Promise.all([
    prisma.ownerAccountTransaction.findMany({
      where: {
        accountId: account.id,
        ...buildDateRangeFilter('transactionDate', range)
      },
      orderBy: [{ transactionDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }]
    }),
    loadOwnerAccountMovements(account.id)
  ]);
  // BUG-006 : solde cumulé dans l'ordre chronologique, cohérent avec l'ordre du relevé.
  const transactions = applyChronologicalBalances(rows, movements);

  // Periode mouvementee : le premier mouvement porte deja l'ouverture, par
  // soustraction de son propre montant. Une lecture de moins, et un resultat
  // identique a la remontee de la chaine.
  const openingBalance =
    transactions.length > 0
      ? roundMoney(
          Number(transactions[0].balanceAfter) -
            Number(transactions[0].debit ?? 0) +
            Number(transactions[0].credit ?? 0)
        )
      : getOwnerBalanceStrictlyBefore(movements, range?.from);

  const closingBalance =
    transactions.length > 0 ? roundMoney(Number(transactions[transactions.length - 1].balanceAfter)) : openingBalance;

  return {
    account,
    transactions,
    summary: {
      openingBalance,
      closingBalance
    }
  };
}

export async function createChartOfAccountBySyndicate(
  tenantId: string,
  syndicateId: string,
  data: {
    accountNumber: string;
    accountName: string;
    accountClass: number;
    accountType: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';
    isAuxiliary?: boolean;
    parentAccountId?: string | null;
  }
) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);

  if (data.parentAccountId) {
    const parent = await prisma.chartOfAccount.findFirst({
      where: { id: data.parentAccountId, syndicateId },
      select: { id: true }
    });
    if (!parent) {
      throw notFound('Compte parent introuvable pour cette copropriete');
    }
  }

  try {
    return await prisma.chartOfAccount.create({
      data: {
        syndicateId,
        // Le tenant devient une colonne au lot 2. La portee reste SYNDICATE par
        // defaut : ce chemin est celui de la copropriete, et il ne change pas.
        tenantId,
        accountNumber: data.accountNumber,
        accountName: data.accountName,
        accountClass: data.accountClass,
        accountType: data.accountType as any,
        isAuxiliary: data.isAuxiliary ?? false,
        parentAccountId: data.parentAccountId ?? undefined
      }
    });
  } catch (error: any) {
    // Defaut n°5 du §6.1 bis : la violation d'unicite du numero de compte
    // remontait telle quelle, avec le message technique de Prisma, en 400. Une
    // gestionnaire lisait « Unique constraint failed on the fields... » la ou
    // il fallait lui dire que ce numero est deja pris.
    //
    // **Ce rattrapage est sur, ici, parce qu'on n'est pas dans une
    // transaction.** En PostgreSQL une commande qui echoue annule toute la
    // transaction en cours, et toute commande suivante est refusee jusqu'au
    // rollback : le motif « tenter puis rattraper » ne vaut que pour une
    // commande isolee, ce qu'est cette creation. Le chemin operationnel du
    // lot 2, lui, ecrit dans une transaction et lit donc avant d'ecrire.
    // Voir l'en-tete de `appendThirdPartyMovementTx` (`lib/finance/ledger.ts`).
    if (error?.code === 'P2002') {
      throw conflict(`Le numero de compte ${data.accountNumber} existe deja pour cette copropriete`);
    }
    throw error;
  }
}

/** Charge le plan comptable modele SYSCOHADA de la copropriete (idempotent : ne cree que les comptes manquants). */
export async function loadSyndicChartTemplateBySyndicate(tenantId: string, syndicateId: string) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);

  const result = await prisma.$transaction(tx => ensureSyndicChartTemplateTx(tx, tenantId, syndicateId));
  logger.info('Audit: syndic chart template loaded', { tenantId, syndicateId, ...result });
  return result;
}

export async function listAccountingJournalsBySyndicate(tenantId: string, syndicateId: string, fiscalYear?: number) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);

  return prisma.accountingJournal.findMany({
    where: {
      syndicateId,
      ...(fiscalYear ? { fiscalYear } : {})
    },
    orderBy: [{ fiscalYear: 'desc' }, { code: 'asc' }]
  });
}

export async function createAccountingJournalBySyndicate(
  tenantId: string,
  syndicateId: string,
  data: {
    journalType: 'GENERAL' | 'BANK' | 'CASH' | 'CHARGES';
    label: string;
    code: string;
    fiscalYear: number;
  }
) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);

  return prisma.accountingJournal.create({
    data: {
      syndicateId,
      tenantId,
      journalType: data.journalType as any,
      label: data.label,
      code: data.code,
      fiscalYear: data.fiscalYear
    }
  });
}

export async function createJournalEntryBySyndicate(
  tenantId: string,
  syndicateId: string,
  data: {
    journalId: string;
    entryDate: Date;
    reference: string;
    description: string;
    sourceType: 'CHARGE_PAYMENT' | 'MANUAL' | 'PENALTY' | 'FUND';
    sourceId?: string;
    lines: Array<{
      accountId: string;
      lotId?: string;
      debit?: number;
      credit?: number;
      label: string;
    }>;
  }
) {
  logger.info('Audit: create journal entry requested', {
    tenantId,
    syndicateId,
    journalId: data.journalId,
    reference: data.reference,
    sourceType: data.sourceType,
    linesCount: data.lines.length
  });
  await assertSyndicateTenantOwnership(tenantId, syndicateId);

  if (!isJournalEntryBalanced(data.lines)) {
    throw unprocessableEntity('Écriture non équilibrée : le total des débits doit être égal au total des crédits');
  }

  const journal = await prisma.accountingJournal.findFirst({
    where: {
      id: data.journalId,
      syndicateId
    },
    select: { id: true, fiscalYear: true }
  });

  if (!journal) {
    throw notFound('Journal comptable introuvable pour cette copropriete');
  }

  const accountIds = Array.from(new Set(data.lines.map(line => line.accountId)));
  const accountsCount = await prisma.chartOfAccount.count({
    where: {
      syndicateId,
      id: { in: accountIds }
    }
  });

  if (accountsCount !== accountIds.length) {
    throw unprocessableEntity('Au moins un compte comptable est invalide pour cette copropriete');
  }

  // Chaque ligne peut porter un lotId (IDOR sinon: un lot d'une autre
  // copropriete/agence attache a une ecriture qui n'est pas la sienne).
  const lotIds = Array.from(new Set(data.lines.map(line => line.lotId).filter((id): id is string => Boolean(id))));
  if (lotIds.length > 0) {
    const lotsCount = await prisma.syndicateLot.count({
      where: {
        syndicateId,
        id: { in: lotIds }
      }
    });
    if (lotsCount !== lotIds.length) {
      throw unprocessableEntity('Au moins un lot est invalide pour cette copropriete');
    }
  }

  return prisma.$transaction(async tx => {
    const entry = await tx.journalEntry.create({
      data: {
        journalId: data.journalId,
        tenantId,
        entryDate: data.entryDate,
        reference: data.reference,
        description: data.description,
        sourceType: data.sourceType as any,
        sourceId: data.sourceId ?? undefined
      }
    });

    await tx.journalEntryLine.createMany({
      data: data.lines.map(line => ({
        entryId: entry.id,
        accountId: line.accountId,
        lotId: line.lotId ?? undefined,
        debit: roundMoney(Number(line.debit ?? 0)),
        credit: roundMoney(Number(line.credit ?? 0)),
        label: line.label
      }))
    });

    logger.info('Audit: journal entry created', {
      tenantId,
      syndicateId,
      journalId: data.journalId,
      entryId: entry.id,
      reference: data.reference
    });

    return tx.journalEntry.findUnique({
      where: { id: entry.id, tenantId },
      include: {
        journal: true,
        lines: {
          include: {
            account: true,
            lot: true
          }
        }
      }
    });
  });
}

export async function lockJournalEntryBySyndicate(tenantId: string, syndicateId: string, entryId: string) {
  logger.info('Audit: lock journal entry requested', { tenantId, syndicateId, entryId });
  await assertSyndicateTenantOwnership(tenantId, syndicateId);

  const entry = await prisma.journalEntry.findFirst({
    where: {
      id: entryId,
      tenantId,
      journal: { syndicateId }
    },
    select: { id: true, isLocked: true }
  });

  if (!entry) {
    throw notFound('Écriture comptable introuvable');
  }

  if (entry.isLocked) {
    return prisma.journalEntry.findUnique({ where: { id: entryId, tenantId } });
  }

  return prisma.journalEntry.update({
    where: { id: entryId, tenantId },
    data: { isLocked: true }
  });
}

type BudgetLineDistributionInput = {
  id: string;
  category: string;
  amountForecast: number;
  distributionKey: 'GENERAL_SHARES' | 'SPECIAL_SHARES' | 'EQUAL' | 'MANUAL';
};

type LotDistributionInput = {
  id: string;
  lotNumber: string;
  generalShares: number;
  specialShares: number | null;
};

/**
 * Repartit un poste entre les lots. Devise sans sous-unite (FCFA) : parts en
 * francs entiers ; sinon au centime. Le dernier lot absorbe le reste, donc la
 * somme des parts egale toujours le montant du poste arrondi selon la devise.
 */
function distributeLineAmount(
  amount: number,
  lots: LotDistributionInput[],
  key: BudgetLineDistributionInput['distributionKey'],
  currency?: string | null
) {
  if (lots.length === 0) return [];
  const round = (value: number) => roundMoneyForCurrency(value, currency);
  const total = round(amount);
  if (lots.length === 1) {
    return [{ lotId: lots[0].id, allocated: total }];
  }

  let weights = lots.map(() => 1);
  if (key === 'GENERAL_SHARES') {
    const totalGeneral = lots.reduce((acc, lot) => acc + Number(lot.generalShares || 0), 0);
    if (totalGeneral > 0) {
      weights = lots.map(lot => Number(lot.generalShares || 0));
    }
  } else if (key === 'SPECIAL_SHARES') {
    const totalSpecial = lots.reduce((acc, lot) => acc + Number(lot.specialShares || 0), 0);
    if (totalSpecial > 0) {
      weights = lots.map(lot => Number(lot.specialShares || 0));
    }
  }

  const totalWeight = weights.reduce((acc, value) => acc + value, 0) || lots.length;
  // Devise entiere : plancher par lot, le dernier lot absorbe un reste toujours
  // positif (jamais de part negative). Sinon arrondi au centime par lot.
  const integerCurrency = isZeroDecimalCurrency(currency);
  const out = lots.map((lot, index) => {
    if (index === lots.length - 1) {
      return { lotId: lot.id, allocated: 0 };
    }
    const raw = (total * weights[index]) / totalWeight;
    const allocated = integerCurrency ? Math.floor(raw) : round(raw);
    return { lotId: lot.id, allocated };
  });

  const partial = out.reduce((acc, item) => acc + item.allocated, 0);
  out[out.length - 1].allocated = round(total - partial);
  return out;
}

export async function listBudgetsBySyndicate(
  tenantId: string,
  syndicateId: string,
  filters?: { fiscalYear?: number; status?: 'DRAFT' | 'APPROVED' | 'REVISED' | 'CLOSED' }
) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);
  const budgets = await prisma.syndicateBudget.findMany({
    where: {
      syndicateId,
      ...(filters?.fiscalYear ? { fiscalYear: filters.fiscalYear } : {}),
      ...(filters?.status ? { status: filters.status as any } : {})
    },
    include: {
      lines: true,
      allocations: true
    },
    orderBy: [{ fiscalYear: 'desc' }, { createdAt: 'desc' }]
  });
  // Realise a la lecture : factures prestataires (amountActual) + imputations
  // d'incident rattachees a un poste ; voir lib/syndics/budget-actuals.ts.
  return attachBudgetActuals(tenantId, syndicateId, budgets);
}

/**
 * Un total saisi n'est qu'une verification : il doit egaler la somme des
 * lignes, a l'arrondi de la devise pres. Sinon 422 (jamais de total libre).
 */
function assertBudgetTotalMatchesLines(provided: number | undefined, linesTotal: number, currency: string) {
  if (provided === undefined || provided === null) return;
  if (roundMoneyForCurrency(provided, currency) !== linesTotal) {
    throw unprocessableEntity(
      `Le total du budget (${provided}) doit être égal à la somme des lignes budgétaires (${linesTotal}).`
    );
  }
}

export async function createBudgetBySyndicate(
  tenantId: string,
  syndicateId: string,
  data: {
    fiscalYear: number;
    label: string;
    /** Optionnel : le total enregistre est toujours la somme des lignes (un total fourni doit lui etre egal). */
    totalAmount?: number;
    currency?: string;
    lines: Array<{
      category: string;
      description: string;
      amountForecast: number;
      distributionKey: 'GENERAL_SHARES' | 'SPECIAL_SHARES' | 'EQUAL' | 'MANUAL';
      accountId?: string;
      /** Fonds alimente par ce poste (part du poste dans chaque paiement). */
      fundId?: string | null;
    }>;
  }
) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);
  const lineFunds = await assertFundsOfSyndicate(
    prisma,
    tenantId,
    syndicateId,
    data.lines.map(line => line.fundId)
  );
  lineFunds.forEach(fund => assertFundCurrency(fund, data.currency || 'XOF'));

  if (data.lines.some(line => line.accountId)) {
    const accountIds = Array.from(new Set(data.lines.map(line => line.accountId).filter(Boolean) as string[]));
    const count = await prisma.chartOfAccount.count({
      where: {
        syndicateId,
        id: { in: accountIds }
      }
    });
    if (count !== accountIds.length) {
      throw unprocessableEntity('Au moins un compte comptable de ligne budgetaire est invalide');
    }
  }

  // Le total d'un budget est la somme de ses lignes (lignes arrondies selon la devise).
  const budgetCurrency = data.currency || 'XOF';
  const roundedLineAmounts = data.lines.map(line => roundMoneyForCurrency(line.amountForecast, budgetCurrency));
  const linesTotal = roundMoneyForCurrency(
    roundedLineAmounts.reduce((sum, amount) => sum + amount, 0),
    budgetCurrency
  );
  assertBudgetTotalMatchesLines(data.totalAmount, linesTotal, budgetCurrency);

  const budget = await prisma.syndicateBudget.create({
    data: {
      syndicateId,
      fiscalYear: data.fiscalYear,
      label: data.label,
      totalAmount: linesTotal,
      currency: budgetCurrency,
      lines: {
        create: data.lines.map((line, index) => ({
          category: line.category,
          description: line.description,
          amountForecast: roundedLineAmounts[index],
          distributionKey: line.distributionKey as any,
          accountId: line.accountId ?? undefined,
          fundId: line.fundId ?? undefined
        }))
      }
    }
  });

  try {
    await recomputeBudgetAllocationsByBudget(tenantId, syndicateId, budget.id);
  } catch (error) {
    // Repartition impossible (ex. copropriete sans lot) : on ne laisse pas un budget orphelin,
    // sans allocations, alors que l'appelant recoit une erreur.
    try {
      await prisma.syndicateBudget.delete({ where: { id: budget.id } });
    } catch {
      // Le nettoyage est au mieux : l'erreur d'origine reste celle que l'appelant doit voir.
    }
    throw error;
  }

  return prisma.syndicateBudget.findUnique({
    where: { id: budget.id },
    include: {
      lines: true,
      allocations: {
        include: {
          lot: true
        }
      }
    }
  });
}

/**
 * Anomalie de recette N.8-2 : la clôture d'un budget voté n'était pas
 * atteignable (statuts REVISED/CLOSED presents en base mais aucun controle
 * de transition ne les autorisait depuis l'API). Transitions autorisees :
 * DRAFT -> APPROVED, APPROVED <-> REVISED, APPROVED|REVISED -> CLOSED.
 * CLOSED est terminal (aucun retour arriere depuis cette route).
 */
const BUDGET_STATUS_TRANSITIONS: Record<string, string[]> = {
  DRAFT: ['APPROVED'],
  APPROVED: ['REVISED', 'CLOSED'],
  REVISED: ['APPROVED', 'CLOSED'],
  CLOSED: []
};

function startOfUtcDay(value: Date): Date {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
}

const BUDGET_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Brouillon',
  APPROVED: 'Approuvé',
  REVISED: 'Révisé',
  CLOSED: 'Clôturé'
};

export async function updateBudgetBySyndicate(
  tenantId: string,
  syndicateId: string,
  budgetId: string,
  data: {
    label?: string;
    status?: 'DRAFT' | 'APPROVED' | 'REVISED' | 'CLOSED';
    approvedByResolutionId?: string | null;
    totalAmount?: number;
  }
) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);

  const budget = await prisma.syndicateBudget.findFirst({
    where: { id: budgetId, syndicateId },
    select: { id: true, status: true, currency: true, lines: { select: { amountForecast: true } } }
  });

  if (!budget) {
    throw notFound('Budget introuvable pour cette copropriete');
  }

  if (budget.status === 'CLOSED') {
    throw conflict('Budget clôturé : il ne peut plus être modifié.');
  }

  if (data.totalAmount !== undefined) {
    // Le total n'est pas modifiable librement : il doit egaler la somme des lignes existantes.
    const existingLinesTotal = roundMoneyForCurrency(
      budget.lines.reduce((sum, line) => sum + Number(line.amountForecast), 0),
      budget.currency
    );
    assertBudgetTotalMatchesLines(data.totalAmount, existingLinesTotal, budget.currency);
  }

  if (data.status && data.status !== budget.status) {
    const allowedTargets = BUDGET_STATUS_TRANSITIONS[budget.status] || [];
    if (!allowedTargets.includes(data.status)) {
      throw conflict(
        `Transition de statut interdite : de ${BUDGET_STATUS_LABELS[budget.status] || budget.status} vers ${
          BUDGET_STATUS_LABELS[data.status] || data.status
        }.`
      );
    }

    if (data.status === 'CLOSED') {
      const activeSchedule = await prisma.syndicChargeSchedule.findFirst({
        // Une programmation arrivée à sa date de fin n'émet plus rien : elle
        // ne bloque pas la clôture, même si personne ne l'a mise en pause.
        where: {
          tenantId,
          budgetId,
          active: true,
          OR: [{ endDate: null }, { endDate: { gte: startOfUtcDay(new Date()) } }]
        },
        select: { id: true }
      });
      if (activeSchedule) {
        throw conflict(
          "Des programmations d'appels actives utilisent ce budget : mettez-les en pause ou terminez-les d'abord."
        );
      }
    }
  }

  if (data.approvedByResolutionId) {
    const resolution = await prisma.gMResolution.findFirst({
      where: {
        id: data.approvedByResolutionId,
        meeting: { syndicateId, syndicate: { tenantId } }
      },
      select: { id: true }
    });
    if (!resolution) {
      throw notFound('Resolution introuvable pour cette copropriete');
    }
  }

  return prisma.syndicateBudget.update({
    where: { id: budgetId },
    data: {
      label: data.label,
      status: data.status as any,
      approvedByResolutionId: data.approvedByResolutionId,
      // La date d'approbation ne se reecrit que lors d'un passage a APPROVED (pas a chaque modification).
      approvedAt: data.status === 'APPROVED' && budget.status !== 'APPROVED' ? new Date() : undefined
      // Jamais de total libre : un total fourni a ete valide egal a la somme des lignes (deja stockee).
    },
    include: {
      lines: true,
      allocations: true
    }
  });
}

export async function recomputeBudgetAllocationsByBudget(tenantId: string, syndicateId: string, budgetId: string) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);

  const budget = await prisma.syndicateBudget.findFirst({
    where: {
      id: budgetId,
      syndicateId
    },
    include: {
      lines: {
        select: {
          id: true,
          category: true,
          amountForecast: true,
          distributionKey: true
        }
      }
    }
  });

  if (!budget) {
    throw notFound('Budget introuvable pour cette copropriete');
  }

  if (budget.status === 'CLOSED') {
    throw conflict('Budget clôturé : il ne peut plus être modifié.');
  }
  const budgetCurrency = budget.currency;

  const lots = await prisma.syndicateLot.findMany({
    where: { syndicateId },
    select: {
      id: true,
      lotNumber: true,
      generalShares: true,
      specialShares: true
    },
    orderBy: { lotNumber: 'asc' }
  });

  if (lots.length === 0) {
    throw unprocessableEntity('Aucun lot disponible pour calculer les allocations budgetaires');
  }
  // Cle de repartition : un lot sans tantieme (desactive) n'y figure pas ; s'il n'y en a aucun
  // avec des tantiemes, tous les lots restent (parts egales) — jamais de division par zero (BUG-078).
  const distributionLots = lots.some(lot => lot.generalShares > 0) ? lots.filter(lot => lot.generalShares > 0) : lots;

  const allocationsByLot = new Map<
    string,
    {
      totalAllocated: number;
      breakdown: Array<{ lineId: string; category: string; distributionKey: string; allocated: number }>;
    }
  >();

  for (const lot of lots) {
    allocationsByLot.set(lot.id, {
      totalAllocated: 0,
      breakdown: []
    });
  }

  for (const line of budget.lines as unknown as BudgetLineDistributionInput[]) {
    const distributed = distributeLineAmount(
      Number(line.amountForecast),
      distributionLots as LotDistributionInput[],
      line.distributionKey,
      budgetCurrency
    );
    for (const lineAllocation of distributed) {
      const lotAllocation = allocationsByLot.get(lineAllocation.lotId);
      if (!lotAllocation) continue;
      lotAllocation.totalAllocated = roundMoneyForCurrency(
        lotAllocation.totalAllocated + lineAllocation.allocated,
        budgetCurrency
      );
      lotAllocation.breakdown.push({
        lineId: line.id,
        category: line.category,
        distributionKey: line.distributionKey,
        allocated: lineAllocation.allocated
      });
    }
  }

  await prisma.$transaction(async tx => {
    await tx.budgetAllocation.deleteMany({ where: { budgetId } });
    await tx.budgetAllocation.createMany({
      data: Array.from(allocationsByLot.entries()).map(([lotId, value]) => ({
        budgetId,
        lotId,
        totalAllocated: roundMoneyForCurrency(value.totalAllocated, budgetCurrency),
        breakdown: value.breakdown as any
      }))
    });
  });

  return prisma.budgetAllocation.findMany({
    where: { budgetId },
    include: { lot: true },
    orderBy: [{ lot: { lotNumber: 'asc' } }]
  });
}

export async function listChargeCallBatchesBySyndicate(
  tenantId: string,
  syndicateId: string,
  filters?: { status?: 'DRAFT' | 'SENT' | 'CLOSED'; period?: string }
) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);
  const batches = await prisma.chargeCallBatch.findMany({
    where: {
      syndicateId,
      ...(filters?.status ? { status: filters.status as any } : {}),
      ...(filters?.period ? { period: filters.period } : {})
    },
    include: {
      budget: true,
      chargeCalls: true
    },
    orderBy: [{ createdAt: 'desc' }]
  });
  // Affichage toujours coherent, meme sur des donnees historiques : un lot qui
  // porte des appels affiche la somme de ces appels. Un lot sans appel (campagne
  // declarative) garde son total declare.
  return batches.map(batch =>
    batch.chargeCalls.length > 0
      ? {
          ...batch,
          totalAmount: roundMoneyForCurrency(
            batch.chargeCalls.reduce((sum, call) => sum + Number(call.amount), 0),
            batch.currency
          )
        }
      : batch
  );
}

export async function createChargeCallBatchBySyndicate(
  tenantId: string,
  syndicateId: string,
  data: {
    label: string;
    period: string;
    periodStart?: Date | null;
    periodEnd?: Date | null;
    dueDate: Date;
    batchType: 'REGULAR' | 'EXCEPTIONAL';
    budgetId?: string;
    totalAmount: number;
    currency?: string;
  }
) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);

  if (data.budgetId) {
    const budget = await prisma.syndicateBudget.findFirst({
      where: {
        id: data.budgetId,
        syndicateId
      },
      select: { id: true }
    });
    if (!budget) {
      throw notFound('Budget introuvable pour le batch');
    }
  }

  const bounds = resolvePeriodBounds(data);
  // Meme regle que la generation depuis le budget : un seul lot d'appels ordinaire par periode.
  if (data.batchType === 'REGULAR') {
    await assertNoRegularBatchForPeriodTx(prisma as unknown as PrismaTransactionClient, syndicateId, bounds);
  }
  return prisma.chargeCallBatch.create({
    data: {
      syndicateId,
      label: data.label,
      period: data.period,
      periodStart: bounds?.start ?? null,
      periodEnd: bounds?.end ?? null,
      dueDate: data.dueDate,
      batchType: data.batchType as any,
      budgetId: data.budgetId ?? undefined,
      // Campagne sans appel : le total est declare (pas une somme d'appels), arrondi selon la devise.
      totalAmount: roundMoneyForCurrency(data.totalAmount, data.currency || 'XOF'),
      currency: data.currency || 'XOF',
      status: 'SENT'
    },
    include: {
      budget: true
    }
  });
}

/** Lot S4 : montant a appeler pour un lot dans un lot d'appels. */
export interface LotCallAmount {
  lotId: string;
  amount: number;
}

/**
 * Lot S4 (audit) : un seul lot d'appels ORDINAIRE par copropriete et par
 * periode (memes bornes), qu'il vienne d'une programmation ou de la
 * generation manuelle depuis le budget. Un appel exceptionnel reste possible,
 * et une periode sans bornes n'est pas controlee. 409 sinon.
 */
export async function assertNoRegularBatchForPeriodTx(
  tx: PrismaTransactionClient,
  syndicateId: string,
  bounds: PeriodBounds | null
): Promise<void> {
  if (!bounds) return;
  const duplicate = await tx.chargeCallBatch.findFirst({
    where: { syndicateId, batchType: 'REGULAR', periodStart: bounds.start, periodEnd: bounds.end },
    select: { id: true }
  });
  if (duplicate) {
    throw new ConflictError(
      "Un lot d'appels ordinaire existe déjà pour cette copropriété sur cette période : aucun appel émis."
    );
  }
}

/**
 * Lot S4 : cree un lot d'appels (`ChargeCallBatch`) et un appel par lot, dans
 * la transaction de l'appelant, par le chemin commun `createLotChargeCallTx`
 * (debit du compte du lot, imputation de l'avance, quittances S3 ajoutees a
 * `issued`). Verrous des lots pris dans l'ordre global des identifiants.
 * Partage par la generation depuis le budget et par la programmation
 * automatique (`charge-schedules.ts`).
 *
 * Fonds : credites en UNE fois, apres la boucle (tous les lots verrouilles).
 * L'appelant ne doit plus verrouiller de lot ensuite dans la meme
 * transaction (c'est le cas des deux appelants : une transaction par lot
 * d'appels).
 */
export async function createChargeCallBatchWithCallsTx(
  tx: PrismaTransactionClient,
  tenantId: string,
  data: {
    syndicateId: string;
    label: string;
    period: string;
    bounds: PeriodBounds | null;
    dueDate: Date;
    batchType: 'REGULAR' | 'EXCEPTIONAL';
    budgetId?: string | null;
    currency: string;
    lots: LotCallAmount[];
    /** Mode de repartition ecrit sur le lot d'appels (defaut SHARES). */
    allocationMethod?: ChargeAllocationMethodKey;
    /** Auteur des credits de fonds nes de l'imputation d'avance (null : automatique). */
    actorUserId?: string | null;
  },
  issued: IssuedChargeDocument[] = []
) {
  if (data.batchType === 'REGULAR') await assertNoRegularBatchForPeriodTx(tx, data.syndicateId, data.bounds);
  // Montants des appels a creer : arrondis selon la devise, lots a montant nul exclus.
  const callAmounts = data.lots
    .map(lot => ({ lotId: lot.lotId, amount: roundMoneyForCurrency(lot.amount, data.currency) }))
    .filter(lot => lot.amount > 0);
  const batchTotal = roundMoneyForCurrency(
    callAmounts.reduce((sum, lot) => sum + lot.amount, 0),
    data.currency
  );
  const batch = await tx.chargeCallBatch.create({
    data: {
      syndicateId: data.syndicateId,
      label: data.label,
      period: data.period,
      periodStart: data.bounds?.start ?? null,
      periodEnd: data.bounds?.end ?? null,
      dueDate: data.dueDate,
      batchType: data.batchType,
      ...(data.budgetId ? { budgetId: data.budgetId } : {}),
      totalAmount: batchTotal,
      currency: data.currency,
      allocationMethod: data.allocationMethod ?? 'SHARES',
      status: 'SENT'
    }
  });

  // Un lot dont la quote-part est nulle (ex. sans tantiemes speciaux) n'a rien a payer : ni appel,
  // ni debit, ni avis, ni relance possible (BUG-050).
  const lotsInLockOrder = callAmounts.sort((a, b) => compareLotIdsForLocking(a.lotId, b.lotId));
  const chargeCalls: Array<Awaited<ReturnType<typeof createLotChargeCallTx>>> = [];
  const fundCredits: FundCreditItem[] = [];
  for (const lot of lotsInLockOrder) {
    chargeCalls.push(
      await createLotChargeCallTx(
        tx,
        tenantId,
        {
          syndicateId: data.syndicateId,
          lotId: lot.lotId,
          batchId: batch.id,
          period: data.period,
          bounds: data.bounds,
          amount: lot.amount,
          currency: data.currency,
          dueDate: data.dueDate
        },
        issued,
        fundCredits
      )
    );
  }
  await creditFundsForAllocationsTx(tx, { items: fundCredits, actorUserId: data.actorUserId ?? null });
  return { batch, chargeCalls };
}

export async function generateChargeCallsFromBudget(
  tenantId: string,
  syndicateId: string,
  budgetId: string,
  data: {
    label: string;
    period: string;
    periodStart?: Date | null;
    periodEnd?: Date | null;
    dueDate: Date;
    batchType: 'REGULAR' | 'EXCEPTIONAL';
    currency?: string;
    /**
     * Lot S4 : nombre de periodes par an (1, 2, 4 ou 12). Chaque appel porte
     * la quote-part annuelle du lot divisee par ce nombre ; la derniere
     * periode de l'annee (`periodIndex` = `periodsPerYear`) absorbe
     * l'arrondi. Defaut 1 : la quote-part annuelle entiere (comportement
     * historique de la route manuelle).
     */
    periodsPerYear?: number;
    /** Rang de la periode dans l'annee (1 a `periodsPerYear`), defaut 1. */
    periodIndex?: number;
    /** Auteur des credits de fonds nes de l'imputation d'avance. */
    actorUserId?: string | null;
  }
) {
  logger.info('Audit: generate charge calls from budget requested', {
    tenantId,
    syndicateId,
    budgetId,
    period: data.period,
    batchType: data.batchType
  });
  await assertSyndicateTenantOwnership(tenantId, syndicateId);

  const budget = await prisma.syndicateBudget.findFirst({
    where: {
      id: budgetId,
      syndicateId
    },
    include: {
      allocations: true
    }
  });

  if (!budget) {
    throw notFound('Budget introuvable pour cette copropriete');
  }

  if (budget.status !== 'APPROVED') {
    throw unprocessableEntity('Le budget doit etre approuve avant generation des appels');
  }

  // Les appels (et les fonds alimentes par les postes) sont dans la devise du budget.
  if (data.currency && data.currency !== budget.currency) {
    throw unprocessableEntity('La devise des appels doit être celle du budget');
  }

  // Un lot sans tantième (désactivé) n'est jamais appelé (BUG-078) : si la
  // répartition enregistrée le porte encore, elle est recalculée avant émission.
  const lotShares = await prisma.syndicateLot.findMany({
    where: { syndicateId },
    select: { id: true, generalShares: true }
  });
  const hasShares = lotShares.some(lot => lot.generalShares > 0);
  const activeLotIds = new Set(lotShares.filter(lot => !hasShares || lot.generalShares > 0).map(lot => lot.id));
  const stale = budget.allocations.some(allocation => !activeLotIds.has(allocation.lotId));
  const allocations = (
    budget.allocations.length && !stale
      ? budget.allocations
      : await recomputeBudgetAllocationsByBudget(tenantId, syndicateId, budgetId)
  ).filter(allocation => activeLotIds.has(allocation.lotId));

  if (allocations.length === 0) {
    throw unprocessableEntity('Aucune allocation disponible pour generer les appels');
  }

  const bounds = resolvePeriodBounds(data);
  const periodsPerYear = data.periodsPerYear ?? 1;
  const periodIndex = data.periodIndex ?? 1;
  const lots = allocations.map(allocation => ({
    lotId: allocation.lotId,
    amount:
      periodsPerYear === 1
        ? roundMoneyForCurrency(Number(allocation.totalAllocated), budget.currency)
        : annualShareForPeriod(Number(allocation.totalAllocated), periodsPerYear, periodIndex, budget.currency)
  }));
  // Annee entiere et budget entierement reparti : si l'arrondi des parts fait deriver la somme
  // du total du budget (arrondi selon la devise), le dernier lot absorbe l'ecart. Le total du
  // lot d'appels reste, lui, la somme des appels crees (calculee a l'ecriture).
  if (periodsPerYear === 1 && lots.length > 0) {
    const allocatedTotal = roundMoneyForCurrency(
      allocations.reduce((sum, allocation) => sum + Number(allocation.totalAllocated), 0),
      budget.currency
    );
    const budgetTotal = roundMoneyForCurrency(Number(budget.totalAmount), budget.currency);
    if (allocatedTotal === budgetTotal) {
      const drift = roundMoneyForCurrency(
        budgetTotal - lots.reduce((sum, lot) => sum + lot.amount, 0),
        budget.currency
      );
      if (drift !== 0) {
        const last = lots[lots.length - 1];
        last.amount = roundMoneyForCurrency(last.amount + drift, budget.currency);
      }
    }
  }
  const issued: IssuedChargeDocument[] = [];
  const generated = await prisma.$transaction(async tx => {
    // Constat de recette : `createMany` (avant ce correctif) ne renvoie que
    // le nombre de lignes inserees, jamais leurs identifiants — impossible
    // d'y accrocher une ecriture de grand livre. Chaque appel est donc cree
    // un par un (createChargeCallBatchWithCallsTx -> createLotChargeCallTx),
    // qui debite le compte du lot et impute aussitot son avance (lot S2).
    const { batch } = await createChargeCallBatchWithCallsTx(
      tx,
      tenantId,
      {
        syndicateId,
        label: data.label,
        period: data.period,
        bounds,
        dueDate: data.dueDate,
        batchType: data.batchType,
        budgetId,
        currency: budget.currency,
        lots,
        actorUserId: data.actorUserId ?? null
      },
      issued
    );

    logger.info('Audit: charge calls batch generated from budget', {
      tenantId,
      syndicateId,
      budgetId,
      batchId: batch.id,
      generatedCalls: allocations.length
    });

    return tx.chargeCallBatch.findUnique({
      where: { id: batch.id },
      include: {
        budget: true,
        chargeCalls: true
      }
    });
  });
  scheduleChargeDocumentDelivery(tenantId, issued);
  return generated;
}

async function assertLotOwnershipForSyndicate(tenantId: string, syndicateId: string, lotId: string) {
  const lot = await prisma.syndicateLot.findFirst({
    where: {
      id: lotId,
      syndicateId,
      syndicate: { tenantId }
    },
    select: { id: true }
  });
  if (!lot) {
    throw notFound('Lot introuvable pour cette copropriete');
  }
}

export async function listLotOwnerProfilesBySyndicate(tenantId: string, syndicateId: string, lotId?: string) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);
  return prisma.lotOwnerProfile.findMany({
    where: {
      lot: {
        syndicateId
      },
      ...(lotId ? { lotId } : {})
    },
    include: {
      lot: true,
      contact: true
    },
    orderBy: [{ createdAt: 'desc' }]
  });
}

/** Total des parts d'un lot : 100 %, compte en centiemes de pourcent (entiers : aucune derive flottante). */
const OWNER_SHARE_TOTAL_HUNDREDTHS = 10000;

function toShareHundredths(value: number | string | { toString(): string }): number {
  return Math.round(Number(value.toString()) * 100);
}

function formatShareHundredths(hundredths: number): string {
  return String(Number((hundredths / 100).toFixed(2)));
}

/** Profil proprietaire qui compte dans le total des parts : actif et non termine. */
function currentOwnerProfileWhere(now: Date): Prisma.LotOwnerProfileWhereInput {
  return { isActive: true, ownedSince: { lte: now }, OR: [{ ownedUntil: null }, { ownedUntil: { gt: now } }] };
}

/** Profil proprietaire non clos : actif, ni termine ni a terme passe (actuel ou futur). */
function openOwnerProfileWhere(now: Date): Prisma.LotOwnerProfileWhereInput {
  return { isActive: true, OR: [{ ownedUntil: null }, { ownedUntil: { gt: now } }] };
}

/**
 * Un contact ne detient qu'un profil non clos par lot : un second profil
 * (actif ou date dans le futur) est refuse, il faut modifier l'existant.
 * Appele sous le verrou du lot, dans la transaction d'ecriture.
 */
async function assertNoOpenOwnerProfileForContact(
  tx: PrismaTransactionClient,
  lotId: string,
  contactId: string,
  excludeProfileId?: string
): Promise<void> {
  const duplicate = await tx.lotOwnerProfile.findFirst({
    where: {
      lotId,
      contactId,
      ...openOwnerProfileWhere(new Date()),
      ...(excludeProfileId ? { id: { not: excludeProfileId } } : {})
    },
    select: { id: true }
  });
  if (duplicate) {
    const message = t(
      "Ce contact est déjà propriétaire de ce lot : modifiez son profil existant au lieu d'en créer un second."
    );
    throw new ConflictError(message, [{ field: 'contactId', message }]);
  }
}

/**
 * BUG-2026-09-30-069 : la somme des parts des proprietaires d'un lot ne
 * depasse jamais 100 % (indivision). `addHundredths` est la part du profil
 * ecrit, `excludeProfileId` le profil modifie (deja compte dans la base). Le
 * lot est verrouille par l'appelant : deux ecritures concurrentes ne peuvent
 * pas depasser ensemble le plafond.
 */
async function assertOwnerSharesWithinLimit(
  tx: PrismaTransactionClient,
  lotId: string,
  addHundredths: number,
  period: { ownedSince: Date; ownedUntil?: Date | null },
  excludeProfileId?: string
): Promise<void> {
  // Profils non clos (actuels ou futurs) dont l'intervalle recoupe celui du profil ecrit.
  const overlap: Prisma.LotOwnerProfileWhereInput[] = [
    { OR: [{ ownedUntil: null }, { ownedUntil: { gt: period.ownedSince } }] },
    ...(period.ownedUntil ? [{ ownedSince: { lt: period.ownedUntil } }] : [])
  ];
  const [lot, others] = await Promise.all([
    tx.syndicateLot.findFirst({ where: { id: lotId }, select: { lotNumber: true } }),
    tx.lotOwnerProfile.findMany({
      where: {
        lotId,
        AND: [openOwnerProfileWhere(new Date()), ...overlap],
        ...(excludeProfileId ? { id: { not: excludeProfileId } } : {})
      },
      select: { ownershipPercentage: true }
    })
  ]);
  const existing = others.reduce((sum, profile) => sum + toShareHundredths(profile.ownershipPercentage), 0);
  if (existing + addHundredths > OWNER_SHARE_TOTAL_HUNDREDTHS) {
    const message = t(
      'Les parts du lot {{lot}} dépassent 100 % ({{existing}} % déjà attribués, {{requested}} % demandés).',
      {
        lot: lot?.lotNumber ?? '?',
        existing: formatShareHundredths(existing),
        requested: formatShareHundredths(addHundredths)
      }
    );
    throw new ConflictError(message, [{ field: 'ownershipPercentage', message }]);
  }
}

/**
 * Lots dont le total des parts actuelles est inferieur a 100 % (agregat serveur
 * sur tous les profils de la copropriete) : alimente le bandeau
 * « quotes-parts incomplètes ». Un lot sans aucun profil n'est pas signale.
 */
export async function listIncompleteOwnerSharesBySyndicate(tenantId: string, syndicateId: string) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);
  const profiles = await prisma.lotOwnerProfile.findMany({
    where: { lot: { syndicateId, syndicate: { tenantId } }, ...currentOwnerProfileWhere(new Date()) },
    select: { lotId: true, ownershipPercentage: true, lot: { select: { lotNumber: true } } }
  });
  const byLot = new Map<string, { lotNumber: string; hundredths: number }>();
  for (const profile of profiles) {
    const entry = byLot.get(profile.lotId) ?? { lotNumber: profile.lot.lotNumber, hundredths: 0 };
    entry.hundredths += toShareHundredths(profile.ownershipPercentage);
    byLot.set(profile.lotId, entry);
  }
  return [...byLot.entries()]
    .filter(([, entry]) => entry.hundredths < OWNER_SHARE_TOTAL_HUNDREDTHS)
    .map(([lotId, entry]) => ({
      lotId,
      lotNumber: entry.lotNumber,
      totalPercentage: entry.hundredths / 100
    }))
    .sort((a, b) => a.lotNumber.localeCompare(b.lotNumber));
}

/**
 * Revente ou indivision : un nouveau profil sur un lot qui a deja un autre
 * proprietaire non clos exige un choix explicite (`previousOwnersHandling`).
 * Sans lui, un acquereur serait pris pour un co-indivisaire et verrait
 * l'historique du vendeur. `CLOSE` clot les profils concernes a la date
 * d'acquisition ; `KEEP` les laisse (indivision, plafond des parts inchange).
 * Appele sous le verrou du lot, dans la transaction d'ecriture. Retourne le
 * nombre de profils clos.
 */
async function resolvePreviousOwnersTx(
  tx: PrismaTransactionClient,
  data: { lotId: string; contactId: string; ownedSince: Date },
  handling: 'CLOSE' | 'KEEP' | undefined
): Promise<number> {
  if (handling === 'KEEP') return 0;
  const others = await tx.lotOwnerProfile.findMany({
    where: {
      lotId: data.lotId,
      contactId: { not: data.contactId },
      isActive: true,
      OR: [{ ownedUntil: null }, { ownedUntil: { gt: data.ownedSince } }]
    },
    select: {
      id: true,
      ownedSince: true,
      contact: { select: { firstName: true, lastName: true, legalName: true } }
    }
  });
  if (others.length === 0) return 0;
  if (!handling) {
    const message = t(
      "Ce lot a déjà un propriétaire en cours. Indiquez s'il s'agit d'une revente ou d'une indivision."
    );
    const owners = others.map(other => ({
      profileId: other.id,
      contactName:
        other.contact?.legalName?.trim() ||
        [other.contact?.firstName, other.contact?.lastName].filter(Boolean).join(' ').trim()
    }));
    const error = new ConflictError(message, [
      { field: 'previousOwnersHandling', message, reason: 'OPEN_OWNERS', owners } as any
    ]);
    error.data = { reason: 'OPEN_OWNERS', owners };
    throw error;
  }
  for (const other of others) {
    // Jamais de fin avant le debut du profil clos.
    const endsAt = other.ownedSince > data.ownedSince ? other.ownedSince : data.ownedSince;
    await tx.lotOwnerProfile.update({ where: { id: other.id }, data: { ownedUntil: endsAt } });
  }
  return others.length;
}

export async function createLotOwnerProfileBySyndicate(
  tenantId: string,
  syndicateId: string,
  data: {
    lotId: string;
    contactId: string;
    ownershipPercentage: number;
    ownedSince: Date;
    ownedUntil?: Date;
    portalAccessEnabled?: boolean;
    notificationPrefs?: any;
    isActive?: boolean;
    previousOwnersHandling?: 'CLOSE' | 'KEEP';
  }
) {
  logger.info('Audit: create owner profile requested', {
    tenantId,
    syndicateId,
    lotId: data.lotId,
    contactId: data.contactId
  });
  await assertSyndicateTenantOwnership(tenantId, syndicateId);
  await assertLotOwnershipForSyndicate(tenantId, syndicateId, data.lotId);
  await assertContactBelongsToTenant(tenantId, data.contactId);

  const ownershipPercentage = roundMoney(data.ownershipPercentage);
  const isCurrent = (data.isActive ?? true) && (!data.ownedUntil || data.ownedUntil > new Date());

  return prisma.$transaction(async tx => {
    if (isCurrent) {
      await lockLotTx(tx, data.lotId);
      await assertNoOpenOwnerProfileForContact(tx, data.lotId, data.contactId);
      const closed = await resolvePreviousOwnersTx(tx, data, data.previousOwnersHandling);
      if (closed > 0) {
        logger.info('Audit: previous owner profiles closed on resale', {
          tenantId,
          syndicateId,
          lotId: data.lotId,
          closedProfiles: closed
        });
      }
      await assertOwnerSharesWithinLimit(tx, data.lotId, toShareHundredths(ownershipPercentage), {
        ownedSince: data.ownedSince,
        ownedUntil: data.ownedUntil
      });
    }
    const created = await tx.lotOwnerProfile.create({
      data: {
        lotId: data.lotId,
        contactId: data.contactId,
        ownershipPercentage,
        ownedSince: data.ownedSince,
        ownedUntil: data.ownedUntil ?? undefined,
        portalAccessEnabled: data.portalAccessEnabled ?? false,
        portalAccessToken: data.portalAccessEnabled ? randomUUID() : undefined,
        notificationPrefs: data.notificationPrefs ?? undefined,
        isActive: data.isActive ?? true
      },
      include: {
        lot: true,
        contact: true
      }
    });
    // Le proprietaire du lot (compte, recouvrement, liste) suit ses profils actuels (BUG-087).
    await syncLotOwnerFromProfilesTx(tx, data.lotId);
    return created;
  });
}

export async function updateLotOwnerProfileBySyndicate(
  tenantId: string,
  syndicateId: string,
  profileId: string,
  data: {
    ownershipPercentage?: number;
    ownedSince?: Date;
    ownedUntil?: Date | null;
    portalAccessEnabled?: boolean;
    notificationPrefs?: any;
    isActive?: boolean;
  }
) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);
  const profile = await prisma.lotOwnerProfile.findFirst({
    where: {
      id: profileId,
      lot: { syndicateId }
    },
    select: {
      id: true,
      lotId: true,
      contactId: true,
      portalAccessToken: true,
      ownershipPercentage: true,
      ownedSince: true,
      ownedUntil: true,
      isActive: true
    }
  });
  if (!profile) {
    throw notFound('Profil proprietaire introuvable');
  }

  const nextPercentage =
    data.ownershipPercentage !== undefined ? roundMoney(data.ownershipPercentage) : Number(profile.ownershipPercentage);
  const nextUntil = data.ownedUntil === undefined ? profile.ownedUntil : data.ownedUntil;
  const nextActive = data.isActive ?? profile.isActive;
  const willCount = nextActive && (!nextUntil || nextUntil > new Date());
  // Même règle qu'à la création : on ne cesse pas d'être propriétaire avant de l'être devenu.
  if (nextUntil && nextUntil < (data.ownedSince ?? profile.ownedSince)) {
    const message = t('La date de fin de propriété doit être postérieure ou égale à la date de début.');
    throw unprocessableEntity(message);
  }

  return prisma.$transaction(async tx => {
    if (willCount) {
      await lockLotTx(tx, profile.lotId);
      await assertNoOpenOwnerProfileForContact(tx, profile.lotId, profile.contactId, profileId);
      await assertOwnerSharesWithinLimit(
        tx,
        profile.lotId,
        toShareHundredths(nextPercentage),
        { ownedSince: data.ownedSince ?? profile.ownedSince, ownedUntil: nextUntil },
        profileId
      );
    }
    const updated = await updateLotOwnerProfileRow(tx, profileId, profile, data);
    await syncLotOwnerFromProfilesTx(tx, profile.lotId);
    return updated;
  });
}

async function updateLotOwnerProfileRow(
  tx: PrismaTransactionClient,
  profileId: string,
  profile: { portalAccessToken: string | null },
  data: {
    ownershipPercentage?: number;
    ownedSince?: Date;
    ownedUntil?: Date | null;
    portalAccessEnabled?: boolean;
    notificationPrefs?: any;
    isActive?: boolean;
  }
) {
  return tx.lotOwnerProfile.update({
    where: { id: profileId },
    data: {
      ownershipPercentage: data.ownershipPercentage !== undefined ? roundMoney(data.ownershipPercentage) : undefined,
      ownedSince: data.ownedSince,
      ownedUntil: data.ownedUntil === null ? null : data.ownedUntil,
      portalAccessEnabled: data.portalAccessEnabled,
      portalAccessToken:
        data.portalAccessEnabled === true && !profile.portalAccessToken
          ? randomUUID()
          : data.portalAccessEnabled === false
            ? null
            : undefined,
      notificationPrefs: data.notificationPrefs ?? undefined,
      isActive: data.isActive
    },
    include: {
      lot: true,
      contact: true
    }
  });
}

export async function listLotTenantProfilesBySyndicate(tenantId: string, syndicateId: string, lotId?: string) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);
  return prisma.lotTenantProfile.findMany({
    where: {
      lot: { syndicateId },
      ...(lotId ? { lotId } : {})
    },
    include: {
      lot: true,
      contact: true
    },
    orderBy: [{ createdAt: 'desc' }]
  });
}

export async function createLotTenantProfileBySyndicate(
  tenantId: string,
  syndicateId: string,
  data: {
    lotId: string;
    contactId: string;
    leaseId?: string;
    tenantSince: Date;
    tenantUntil?: Date;
    chargesBilledToTenant?: boolean;
    isCurrent?: boolean;
  }
) {
  logger.info('Audit: create tenant profile requested', {
    tenantId,
    syndicateId,
    lotId: data.lotId,
    contactId: data.contactId
  });
  await assertSyndicateTenantOwnership(tenantId, syndicateId);
  await assertLotOwnershipForSyndicate(tenantId, syndicateId, data.lotId);
  await assertContactBelongsToTenant(tenantId, data.contactId);
  await assertLeaseBelongsToTenant(tenantId, data.leaseId);

  return prisma.lotTenantProfile.create({
    data: {
      lotId: data.lotId,
      contactId: data.contactId,
      leaseId: data.leaseId ?? undefined,
      tenantSince: data.tenantSince,
      tenantUntil: data.tenantUntil ?? undefined,
      chargesBilledToTenant: data.chargesBilledToTenant ?? false,
      isCurrent: data.isCurrent ?? true
    },
    include: {
      lot: true,
      contact: true
    }
  });
}

export async function updateLotTenantProfileBySyndicate(
  tenantId: string,
  syndicateId: string,
  profileId: string,
  data: {
    leaseId?: string | null;
    tenantSince?: Date;
    tenantUntil?: Date | null;
    chargesBilledToTenant?: boolean;
    isCurrent?: boolean;
  }
) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);
  const profile = await prisma.lotTenantProfile.findFirst({
    where: {
      id: profileId,
      lot: { syndicateId }
    },
    select: { id: true }
  });
  if (!profile) {
    throw notFound('Profil locataire introuvable');
  }
  await assertLeaseBelongsToTenant(tenantId, data.leaseId);

  return prisma.lotTenantProfile.update({
    where: { id: profileId },
    data: {
      leaseId: data.leaseId === null ? null : data.leaseId,
      tenantSince: data.tenantSince,
      tenantUntil: data.tenantUntil === null ? null : data.tenantUntil,
      chargesBilledToTenant: data.chargesBilledToTenant,
      isCurrent: data.isCurrent
    },
    include: {
      lot: true,
      contact: true
    }
  });
}

export async function listIncidentsBySyndicate(
  tenantId: string,
  syndicateId: string,
  filters?: { status?: 'REPORTED' | 'ASSIGNED' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED' }
) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);
  return prisma.syndicateIncident.findMany({
    where: {
      syndicateId,
      ...(filters?.status ? { status: filters.status as any } : {})
    },
    include: {
      reportedByContact: true,
      lot: true,
      asset: true,
      provider: true,
      imputations: true
    },
    orderBy: [{ reportedAt: 'desc' }]
  });
}

export async function createIncidentBySyndicate(
  tenantId: string,
  syndicateId: string,
  data: {
    reportedByContactId: string;
    lotId?: string;
    assetId?: string;
    incidentType: 'BREAKDOWN' | 'LEAK' | 'VANDALISM' | 'SAFETY' | 'OTHER';
    description: string;
    urgency: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    reportedAt?: Date;
  }
) {
  logger.info('Audit: create incident requested', {
    tenantId,
    syndicateId,
    incidentType: data.incidentType,
    urgency: data.urgency,
    lotId: data.lotId ?? null
  });
  await assertSyndicateTenantOwnership(tenantId, syndicateId);
  if (data.lotId) {
    await assertLotOwnershipForSyndicate(tenantId, syndicateId, data.lotId);
  }
  await assertContactBelongsToTenant(tenantId, data.reportedByContactId);
  if (data.assetId) {
    const asset = await prisma.commonAreaAsset.findFirst({
      where: { id: data.assetId, syndicateId },
      select: { id: true }
    });
    if (!asset) {
      throw notFound('Actif commun introuvable pour cette copropriete');
    }
  }

  return prisma.syndicateIncident.create({
    data: {
      syndicateId,
      reportedByContactId: data.reportedByContactId,
      lotId: data.lotId ?? undefined,
      assetId: data.assetId ?? undefined,
      incidentType: data.incidentType as any,
      description: data.description,
      urgency: data.urgency as any,
      reportedAt: data.reportedAt ?? new Date()
    },
    include: {
      reportedByContact: true,
      lot: true,
      asset: true,
      provider: true,
      imputations: true
    }
  });
}

export async function updateIncidentBySyndicate(
  tenantId: string,
  syndicateId: string,
  incidentId: string,
  data: {
    status?: 'REPORTED' | 'ASSIGNED' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
    providerId?: string | null;
    resolvedAt?: Date | null;
    description?: string;
  }
) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);
  const incident = await prisma.syndicateIncident.findFirst({
    where: { id: incidentId, syndicateId },
    select: { id: true, resolvedAt: true }
  });
  if (!incident) {
    throw notFound('Incident introuvable');
  }

  if (data.providerId) {
    const provider = await prisma.serviceProvider.findFirst({
      where: { id: data.providerId, tenantId },
      select: { id: true }
    });
    if (!provider) {
      throw notFound('Prestataire introuvable ou inaccessible');
    }
  }

  // La date de résolution suit le statut quand l'appelant ne la fixe pas : « Résolu » / « Clôturé » la posent à
  // aujourd'hui (si elle est vide), et rouvrir l'incident l'efface.
  let resolvedAt: Date | null | undefined = data.resolvedAt;
  if (resolvedAt === undefined && data.status !== undefined) {
    const closing = data.status === 'RESOLVED' || data.status === 'CLOSED';
    if (closing && !incident.resolvedAt) resolvedAt = new Date();
    else if (!closing && incident.resolvedAt) resolvedAt = null;
  }

  return prisma.syndicateIncident.update({
    where: { id: incidentId },
    data: {
      status: data.status as any,
      providerId: data.providerId === null ? null : data.providerId,
      resolvedAt: resolvedAt === null ? null : resolvedAt,
      description: data.description
    },
    include: {
      reportedByContact: true,
      lot: true,
      asset: true,
      provider: true,
      imputations: true
    }
  });
}

export async function addIncidentImputationBySyndicate(
  tenantId: string,
  syndicateId: string,
  incidentId: string,
  data: {
    imputationType: 'SYNDICATE_BUDGET' | 'INSURANCE' | 'LOT_OWNER' | 'THIRD_PARTY';
    amount: number;
    currency?: string;
    budgetLineId?: string;
    lotId?: string;
    contractId?: string;
    notes?: string;
  }
) {
  logger.info('Audit: create incident imputation requested', {
    tenantId,
    syndicateId,
    incidentId,
    imputationType: data.imputationType,
    amount: data.amount
  });
  await assertSyndicateTenantOwnership(tenantId, syndicateId);
  const incident = await prisma.syndicateIncident.findFirst({
    where: { id: incidentId, syndicateId },
    select: { id: true }
  });
  if (!incident) {
    throw notFound('Incident introuvable');
  }

  if (data.lotId) {
    await assertLotOwnershipForSyndicate(tenantId, syndicateId, data.lotId);
  }

  if (data.budgetLineId) {
    const budgetLine = await prisma.budgetLineItem.findFirst({
      where: {
        id: data.budgetLineId,
        budget: { syndicateId }
      },
      select: { id: true }
    });
    if (!budgetLine) {
      throw notFound('Ligne budgetaire introuvable pour cette copropriete');
    }
  }

  if (data.contractId) {
    const contract = await prisma.maintenanceContract.findFirst({
      where: { id: data.contractId, syndicateId },
      select: { id: true }
    });
    if (!contract) {
      throw notFound('Contrat introuvable pour cette copropriete');
    }
  }

  return prisma.incidentCostImputation.create({
    data: {
      incidentId,
      imputationType: data.imputationType as any,
      amount: roundMoney(data.amount),
      currency: data.currency || 'XOF',
      budgetLineId: data.budgetLineId ?? undefined,
      lotId: data.lotId ?? undefined,
      contractId: data.contractId ?? undefined,
      notes: data.notes
    },
    include: {
      incident: true,
      lot: true,
      budgetLine: true,
      contract: true
    }
  });
}

// =============================================================
// SYNDIC MODULE - FONDS FINANCIERS DE LA COPROPRIETE (FR-013)
// =============================================================
// Le modele SyndicateFund existait deja (utilise en lecture seule par
// getFinanceSummaryBySyndicate) mais n'avait ni route de creation ni de
// modification — voir docs/recette/SCENARIO_SYNDIC_MODULES.md, annexe #4.

async function findSyndicateFundOrThrow(tenantId: string, syndicateId: string, fundId: string) {
  const fund = await prisma.syndicateFund.findFirst({
    where: {
      id: fundId,
      syndicateId,
      syndicate: { tenantId }
    }
  });

  if (!fund) {
    throw notFound('Fonds introuvable ou inaccessible pour cette copropriete');
  }

  return fund;
}

export async function createSyndicateFundBySyndicate(
  tenantId: string,
  syndicateId: string,
  data: { name: string; initialBalance?: number; currency?: string },
  actorUserId?: string | null
) {
  await assertSyndicateTenantOwnership(tenantId, syndicateId);

  // Le solde d'un fonds est la somme de son journal : le solde initial est
  // son mouvement d'ouverture, ecrit dans la meme transaction.
  const initialBalance = roundMoney(data.initialBalance ?? 0);
  const fund = await prisma.$transaction(async tx => {
    const created = await tx.syndicateFund.create({
      data: { syndicateId, name: data.name, balance: 0, currency: data.currency || 'XOF' }
    });
    if (initialBalance <= 0) return created;
    const { fund: opened } = await recordFundMovementTx(tx, {
      tenantId,
      fundId: created.id,
      direction: 'CREDIT',
      amount: initialBalance,
      label: "Solde d'ouverture",
      sourceType: 'OPENING',
      actorUserId: actorUserId ?? null
    });
    return opened;
  });

  if (actorUserId) {
    logAuditEvent({
      actorUserId,
      tenantId,
      actionKey: AuditActionKey.SYNDICATE_FUND_CREATED,
      entityType: 'SYNDICATE_FUND',
      entityId: fund.id,
      payload: { syndicateId, name: fund.name, initialBalance: Number(fund.balance), currency: fund.currency }
    });
  }

  return fund;
}

export async function renameSyndicateFundByTenant(
  tenantId: string,
  syndicateId: string,
  fundId: string,
  data: { name: string },
  actorUserId?: string | null
) {
  const fund = await findSyndicateFundOrThrow(tenantId, syndicateId, fundId);

  const updated = await prisma.syndicateFund.update({
    where: { id: fund.id },
    data: { name: data.name }
  });

  if (actorUserId) {
    logAuditEvent({
      actorUserId,
      tenantId,
      actionKey: AuditActionKey.SYNDICATE_FUND_RENAMED,
      entityType: 'SYNDICATE_FUND',
      entityId: fund.id,
      payload: { syndicateId, previousName: fund.name, newName: updated.name }
    });
  }

  return updated;
}

export async function adjustSyndicateFundBalanceByTenant(
  tenantId: string,
  syndicateId: string,
  fundId: string,
  data: { direction: 'CREDIT' | 'DEBIT'; amount: number; reason: string; kind?: 'ADJUSTMENT' | 'EXPENSE' },
  actorUserId?: string | null
) {
  const fund = await findSyndicateFundOrThrow(tenantId, syndicateId, fundId);
  // Une depense payee par le fonds le diminue toujours ; un ajustement va
  // dans un sens comme dans l'autre.
  const isExpense = data.kind === 'EXPENSE';
  if (isExpense && data.direction !== 'DEBIT') {
    throw unprocessableEntity('Une dépense diminue le fonds : choisissez un débit');
  }

  const amount = roundMoney(data.amount);

  // Le solde d'un fonds (compte courant, fonds de travaux...) peut legitimement
  // devenir negatif (avance de tresorerie de l'agence, decouvert temporaire) :
  // contrairement aux montants d'appels ou de paiements, aucune regle metier
  // de la spec (FR-013, data-model.md) n'impose un plancher a zero.
  //
  // S6 : l'ajustement est un mouvement du fonds comme un autre. Increment
  // atomique (verrou de ligne jusqu'a la fin de la transaction, comme les
  // paiements de prestataires) puis trace dans `SyndicateFundMovement`, avec
  // le solde apres mouvement.
  const updated = await prisma.$transaction(async tx => {
    await lockFundsTx(tx, [fund.id]);
    const { fund: row } = await recordFundMovementTx(tx, {
      tenantId,
      fundId: fund.id,
      direction: data.direction,
      amount,
      label: data.reason,
      sourceType: isExpense ? 'MANUAL_EXPENSE' : 'MANUAL_ADJUSTMENT',
      actorUserId: actorUserId ?? null
    });
    // Critical action: audit trail written in the same transaction.
    if (actorUserId) {
      const balanceAfter = roundMoney(Number(row.balance));
      await recordAuditEvent(tx, {
        actorUserId,
        tenantId,
        actionKey: AuditActionKey.SYNDICATE_FUND_BALANCE_ADJUSTED,
        entityType: 'SYNDICATE_FUND',
        entityId: fund.id,
        payload: {
          syndicateId,
          kind: isExpense ? 'EXPENSE' : 'ADJUSTMENT',
          direction: data.direction,
          amount,
          reason: data.reason,
          previousBalance:
            data.direction === 'CREDIT' ? roundMoney(balanceAfter - amount) : roundMoney(balanceAfter + amount),
          newBalance: balanceAfter
        }
      });
    }
    return row;
  });
  const nextBalance = roundMoney(Number(updated.balance));

  // Permis (avance de tresorerie), mais signale a l'ecran.
  return { ...updated, negativeBalance: nextBalance < 0 };
}
