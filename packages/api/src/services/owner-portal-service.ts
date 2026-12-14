/**
 * Owner Portal Service
 * Business logic for owner portal operations
 */

import { prisma } from '../utils/database';
import { logger } from '../utils/logger';
import {
  DashboardData,
  PortfolioSummary,
  RevenueMetrics,
  UpcomingPayment,
  RecentPayment,
  RecentTicket,
  PropertiesListData,
  PropertyListItem,
  PropertyDetailsData,
  PropertyRevenueStats,
  LeasesListData,
  LeaseListItem,
  LeaseDetailsData,
  LeaseBalance,
  RevenueSummaryData,
  RevenueByPropertyData,
  RevenueByMonthData,
  InstallmentsListData,
  InstallmentListItem,
  PaymentsListData,
  PaymentListItem,
  PaymentDetailsData,
  DepositsListData,
  DepositListItem,
  DepositMovementsData,
  MaintenanceTicketsListData,
  MaintenanceTicketListItem,
  MaintenanceTicketDetailsData,
  DocumentsListData
} from '../types/owner-portal-types';
import {
  PropertyStatus,
  RentalLeaseStatus,
  RentalPaymentStatus,
  RentalDepositMovementType,
  RentalPaymentMethod,
  RentalInstallmentStatus,
  MaintenanceTicketStatus,
  MaintenanceTicketCategory,
  MaintenanceTicketPriority,
  RentalDocumentType,
  RentalDocumentStatus,
  PropertyType,
  PropertyTransactionMode
} from '@prisma/client';
import {
  startOfDay,
  startOfMonth,
  endOfMonth,
  startOfYear,
  endOfYear,
  subMonths,
  subYears,
  format,
  eachMonthOfInterval
} from 'date-fns';
import {
  generateRevenueReportPDF,
  generateRevenueReportCSV,
  generateRevenueReportExcel,
  generateOccupancyReportPDF,
  generateOccupancyReportCSV,
  generateOccupancyReportExcel,
  exportData as exportDataFunction
} from '../utils/report-generator';
import { getDocumentFile } from './document-generation-service';
import { ownerPortalPropertyWhere } from '../lib/owner-portal-scope';
import { depositCurrentBalance } from './rental-deposit-balance';
import { currentLanguage, t } from '../i18n';
import { NotFoundError } from '../middleware/error-middleware';
import { isUuid } from '../lib/signature/sources/guards';
import { ownerPortalTicketWhere } from '../lib/maintenance/portal-visibility';
import { contactNameOnly, staffNameOnly } from '../lib/maintenance/portal-people';
import {
  PORTAL_ATTACHMENT_SELECT,
  PORTAL_PROPERTY_DOCUMENT_SELECT,
  PORTAL_PROPERTY_MEDIA_SELECT,
  PORTAL_RENTAL_DOCUMENT_SELECT,
  toPortalAttachment,
  toPortalRentalDocument
} from '../lib/files/portal-files';
import {
  buildOwnerDocumentsSearch,
  buildOwnerInstallmentsSearch,
  buildOwnerLeasesSearch,
  buildOwnerPaymentsSearch,
  buildOwnerTicketsSearch,
  emptyOwnerPagination,
  isOwnerListOutOfScope,
  ownerEnumClause,
  paginateOwnerList,
  type OneOrMany,
  type OwnerPortalListOptions,
  type WithOwnerPagination
} from './portal-list-filters/owner-portal-list-filters';

/** Fiche locataire pour le portail : identité et e-mail, jamais le JSON `details`. */
const PORTAL_RENTER_SELECT = {
  select: {
    id: true,
    user: { select: { fullName: true, email: true } }
  }
} as const;

/** Colonnes d'un bail montrées dans une réponse de portail (voir `getLeaseDetails`). */
const PORTAL_LEASE_SUMMARY_SELECT = {
  id: true,
  property_id: true,
  lease_number: true,
  status: true,
  start_date: true,
  end_date: true,
  currency: true,
  rent_amount: true,
  service_charge_amount: true,
  security_deposit_amount: true,
  billing_frequency: true,
  due_day_of_month: true
} as const;

const INTL_LOCALES = { fr: 'fr-FR', en: 'en-US', ar: 'ar' } as const;

/**
 * Paiements qui comptent comme REVENU du propriétaire : encaissés, et non
 * rattachés à la collecte du dépôt de garantie. Le dépôt est une somme
 * détenue pour le compte du locataire, jamais un revenu (BUG-2026-09-28-030) ;
 * il se lit dans « montant détenu » des écrans de dépôt.
 *
 * Un paiement rattaché à une collecte est écarté en entier : la collecte exige
 * que le paiement couvre le dépôt, et le cas courant est un paiement dédié.
 */
const REVENUE_PAYMENT_WHERE = {
  status: RentalPaymentStatus.SUCCESS,
  depositMovements: { none: { type: RentalDepositMovementType.COLLECT } }
};

/**
 * Statuts qui sortent un bien du portefeuille locatif : ni loue, ni a louer.
 * Un bien vendu, archive ou encore en brouillon n'a pas a gonfler le compteur
 * « Disponibles ».
 */
const OUT_OF_RENTAL_PORTFOLIO: PropertyStatus[] = [PropertyStatus.SOLD, PropertyStatus.ARCHIVED, PropertyStatus.DRAFT];

/**
 * Repartit un portefeuille en loue / en maintenance / disponible.
 *
 * Les trois compteurs se lisaient chacun a sa source : « louees » comptait les
 * baux actifs, « disponibles » exigeait en plus `status === AVAILABLE`. Un bien
 * dont la colonne `status` dit RENTED alors qu'aucun bail ne lui est rattache
 * — cas frequent des qu'un bail est resilie sans remise a jour du statut —
 * n'entrait alors dans aucune des trois cases : le proprietaire lisait
 * « 15 biens, 6 loues, 0 disponibles » et les neuf autres disparaissaient.
 *
 * Le bail fait foi pour l'occupation, et les cases sont exclusives dans cet
 * ordre : un bien loue reste loue, sinon la maintenance l'emporte, sinon il est
 * a louer. La somme des trois redonne le total, aux biens hors portefeuille
 * pres (`OUT_OF_RENTAL_PORTFOLIO`).
 */
function summarizePortfolio(properties: Array<{ status: PropertyStatus; rentalLeases?: unknown[] }>): PortfolioSummary {
  let rented = 0;
  let inMaintenance = 0;
  let available = 0;

  for (const property of properties) {
    if (property.rentalLeases && property.rentalLeases.length > 0) {
      rented += 1;
    } else if (property.status === PropertyStatus.UNDER_REVIEW) {
      inMaintenance += 1;
    } else if (!OUT_OF_RENTAL_PORTFOLIO.includes(property.status)) {
      available += 1;
    }
  }

  return { total: properties.length, rented, available, inMaintenance };
}

/**
 * Intersecte un identifiant de bien reçu dans la requête avec le périmètre du
 * propriétaire : liste vide si le bien n'en fait pas partie.
 */
function restrictToOwnerScope(propertyIds: string[], requestedPropertyId: string): string[] {
  return propertyIds.filter(id => id === requestedPropertyId);
}

/**
 * Un identifiant qui n'a pas la forme d'un UUID ne désigne rien : même réponse
 * qu'un objet hors périmètre (404 via le message), jamais une erreur de base
 * (colonnes `@db.Uuid` : Prisma lève P2023, soit un 500).
 */
function assertKnownId(id: string | undefined, message: string): string {
  if (!id || !isUuid(id)) {
    throw new NotFoundError(message);
  }
  return id;
}

export class OwnerPortalService {
  /**
   * Get dashboard data for owner portal
   * Aggregates portfolio summary, revenue metrics, occupancy rate, upcoming payments, recent payments, and recent tickets
   * @param propertyIds - Array of property IDs owned by the owner
   * @param tenantId - Tenant ID (for isolation)
   * @returns Dashboard data
   */
  async getDashboard(propertyIds: string[], tenantId: string): Promise<DashboardData> {
    try {
      if (propertyIds.length === 0) {
        // Return empty dashboard if owner has no properties
        return {
          portfolioSummary: {
            total: 0,
            rented: 0,
            available: 0,
            inMaintenance: 0
          },
          revenueMetrics: {
            currentMonth: 0,
            currentYear: 0,
            lastMonth: 0,
            lastYear: 0
          },
          occupancyRate: 0,
          upcomingPayments: [],
          recentPayments: [],
          recentTickets: []
        };
      }

      // T019: Calculate portfolio summary (total, rented, available, inMaintenance)
      const portfolioSummary = await this.calculatePortfolioSummary(propertyIds, tenantId);

      // T020: Calculate revenue metrics (current month, current year, last month, last year)
      const revenueMetrics = await this.calculateRevenueMetrics(propertyIds, tenantId);

      // T021: Calculate occupancy rate (rented/total * 100)
      const occupancyRate = portfolioSummary.total > 0 ? (portfolioSummary.rented / portfolioSummary.total) * 100 : 0;

      // T022: Get upcoming payments (next 5 installments with status DUE)
      const upcomingPayments = await this.getUpcomingPayments(propertyIds, tenantId);

      // T023: Get recent payments (last 5)
      const recentPayments = await this.getRecentPayments(propertyIds, tenantId);

      // T024: Get recent maintenance tickets (last 5)
      const recentTickets = await this.getRecentTickets(propertyIds, tenantId);

      return {
        portfolioSummary,
        revenueMetrics,
        occupancyRate,
        upcomingPayments,
        recentPayments,
        recentTickets
      };
    } catch (error) {
      logger.error('Error getting owner dashboard:', error);
      throw error;
    }
  }

  /**
   * T019: Calculate portfolio summary
   */
  private async calculatePortfolioSummary(propertyIds: string[], tenantId: string): Promise<PortfolioSummary> {
    if (propertyIds.length === 0) {
      return { total: 0, rented: 0, available: 0, inMaintenance: 0 };
    }

    const properties = await prisma.property.findMany({
      where: ownerPortalPropertyWhere(propertyIds, tenantId),
      include: {
        rentalLeases: {
          where: {
            tenant_id: tenantId,
            status: RentalLeaseStatus.ACTIVE
          },
          take: 1
        }
      }
    });

    return summarizePortfolio(properties);
  }

  /**
   * T020: Calculate revenue metrics
   */
  private async calculateRevenueMetrics(propertyIds: string[], tenantId: string): Promise<RevenueMetrics> {
    if (propertyIds.length === 0) {
      return {
        currentMonth: 0,
        currentYear: 0,
        lastMonth: 0,
        lastYear: 0
      };
    }

    const now = new Date();
    const currentMonthStart = startOfMonth(now);
    const currentMonthEnd = endOfMonth(now);
    const lastMonthStart = startOfMonth(subMonths(now, 1));
    const lastMonthEnd = endOfMonth(subMonths(now, 1));
    const currentYearStart = startOfYear(now);
    const currentYearEnd = endOfYear(now);
    const lastYearStart = startOfYear(subYears(now, 1));
    const lastYearEnd = endOfYear(subYears(now, 1));

    // Current month revenue
    const currentMonthRevenue = await prisma.rentalPayment.aggregate({
      where: {
        tenant_id: tenantId,
        ...REVENUE_PAYMENT_WHERE,
        lease: {
          property_id: { in: propertyIds }
        },
        succeeded_at: {
          gte: currentMonthStart,
          lte: currentMonthEnd
        }
      },
      _sum: {
        amount: true
      }
    });

    // Last month revenue
    const lastMonthRevenue = await prisma.rentalPayment.aggregate({
      where: {
        tenant_id: tenantId,
        ...REVENUE_PAYMENT_WHERE,
        lease: {
          property_id: { in: propertyIds }
        },
        succeeded_at: {
          gte: lastMonthStart,
          lte: lastMonthEnd
        }
      },
      _sum: {
        amount: true
      }
    });

    // Current year revenue
    const currentYearRevenue = await prisma.rentalPayment.aggregate({
      where: {
        tenant_id: tenantId,
        ...REVENUE_PAYMENT_WHERE,
        lease: {
          property_id: { in: propertyIds }
        },
        succeeded_at: {
          gte: currentYearStart,
          lte: currentYearEnd
        }
      },
      _sum: {
        amount: true
      }
    });

    // Last year revenue
    const lastYearRevenue = await prisma.rentalPayment.aggregate({
      where: {
        tenant_id: tenantId,
        ...REVENUE_PAYMENT_WHERE,
        lease: {
          property_id: { in: propertyIds }
        },
        succeeded_at: {
          gte: lastYearStart,
          lte: lastYearEnd
        }
      },
      _sum: {
        amount: true
      }
    });

    return {
      currentMonth: Number(currentMonthRevenue._sum.amount || 0),
      currentYear: Number(currentYearRevenue._sum.amount || 0),
      lastMonth: Number(lastMonthRevenue._sum.amount || 0),
      lastYear: Number(lastYearRevenue._sum.amount || 0)
    };
  }

  /**
   * T022: Get upcoming payments (next 5 installments with status DUE)
   */
  private async getUpcomingPayments(propertyIds: string[], tenantId: string): Promise<UpcomingPayment[]> {
    if (propertyIds.length === 0) {
      return [];
    }

    const installments = await prisma.rentalInstallment.findMany({
      where: {
        tenant_id: tenantId,
        status: RentalInstallmentStatus.DUE,
        // Une échéance du jour, non payée, reste « à venir » : borne au début de journée.
        due_date: { gte: startOfDay(new Date()) },
        lease: {
          property_id: { in: propertyIds }
        }
      },
      orderBy: {
        due_date: 'asc'
      },
      take: 5,
      include: {
        lease: {
          include: {
            property: {
              select: {
                address: true
              }
            },
            primaryRenter: {
              include: {
                user: {
                  select: {
                    fullName: true
                  }
                }
              }
            }
          }
        }
      }
    });

    return installments.map(inst => ({
      id: inst.id,
      propertyAddress: inst.lease.property.address || 'Adresse non disponible',
      tenantName: inst.lease.primaryRenter.user?.fullName || 'Locataire inconnu',
      period: `${inst.period_year}-${String(inst.period_month).padStart(2, '0')}`,
      dueDate: inst.due_date,
      amount:
        Number(inst.amount_rent) +
        Number(inst.amount_service) +
        Number(inst.amount_other_fees) +
        Number(inst.penalty_amount || 0),
      status: inst.status
    }));
  }

  /**
   * T023: Get recent payments (last 5)
   */
  private async getRecentPayments(propertyIds: string[], tenantId: string): Promise<RecentPayment[]> {
    if (propertyIds.length === 0) {
      return [];
    }

    const payments = await prisma.rentalPayment.findMany({
      where: {
        tenant_id: tenantId,
        ...REVENUE_PAYMENT_WHERE,
        lease: {
          property_id: { in: propertyIds }
        }
      },
      orderBy: {
        succeeded_at: 'desc'
      },
      take: 5,
      include: {
        lease: {
          include: {
            property: {
              select: {
                address: true
              }
            },
            primaryRenter: {
              include: {
                user: {
                  select: {
                    fullName: true
                  }
                }
              }
            }
          }
        }
      }
    });

    return payments.map(payment => ({
      id: payment.id,
      propertyAddress: payment.lease?.property.address || 'Adresse non disponible',
      tenantName: payment.lease?.primaryRenter.user?.fullName || 'Locataire inconnu',
      amount: Number(payment.amount),
      date: payment.succeeded_at || payment.initiated_at,
      method: payment.method
    }));
  }

  /**
   * T024: Get recent maintenance tickets (last 5)
   */
  private async getRecentTickets(propertyIds: string[], tenantId: string): Promise<RecentTicket[]> {
    if (propertyIds.length === 0) {
      return [];
    }

    const tickets = await prisma.maintenanceTicket.findMany({
      where: {
        tenant_id: tenantId,
        property_id: { in: propertyIds }
      },
      orderBy: {
        created_at: 'desc'
      },
      take: 5,
      include: {
        property: {
          select: {
            address: true
          }
        }
      }
    });

    return tickets.map(ticket => ({
      id: ticket.id,
      propertyAddress: ticket.property.address || 'Adresse non disponible',
      title: ticket.title,
      status: ticket.status,
      createdAt: ticket.created_at
    }));
  }

  /**
   * T035-T036: Get properties list with filtering and portfolio summary
   */
  async getProperties(
    propertyIds: string[],
    tenantId: string,
    filters?: {
      status?: PropertyStatus;
      propertyType?: PropertyType;
      transactionMode?: PropertyTransactionMode;
    }
  ): Promise<PropertiesListData> {
    try {
      if (propertyIds.length === 0) {
        return {
          properties: [],
          summary: {
            total: 0,
            rented: 0,
            available: 0,
            inMaintenance: 0
          }
        };
      }

      // Build where clause
      const where: any = ownerPortalPropertyWhere(propertyIds, tenantId);

      // Le filtre « Loue » / « Disponible » interroge le bail, pas la colonne
      // `status` : sans cela il contredirait les compteurs juste au-dessus de
      // lui, qui comptent eux le bail (voir `summarizePortfolio`). Les autres
      // statuts — reserve, sous offre, en revision... — n'ont pas d'equivalent
      // cote bail et restent lus sur la colonne.
      if (filters?.status === PropertyStatus.RENTED) {
        where.rentalLeases = {
          some: { tenant_id: tenantId, status: RentalLeaseStatus.ACTIVE }
        };
      } else if (filters?.status === PropertyStatus.AVAILABLE) {
        where.rentalLeases = {
          none: { tenant_id: tenantId, status: RentalLeaseStatus.ACTIVE }
        };
        where.status = {
          notIn: [...OUT_OF_RENTAL_PORTFOLIO, PropertyStatus.UNDER_REVIEW]
        };
      } else if (filters?.status) {
        where.status = filters.status;
      }

      if (filters?.propertyType) {
        where.propertyType = filters.propertyType;
      }

      if (filters?.transactionMode) {
        where.transactionModes = {
          has: filters.transactionMode
        };
      }

      // Get properties with current lease
      const properties = await prisma.property.findMany({
        where,
        include: {
          rentalLeases: {
            where: {
              tenant_id: tenantId,
              status: RentalLeaseStatus.ACTIVE
            },
            take: 1,
            include: {
              primaryRenter: {
                include: {
                  user: {
                    select: {
                      fullName: true
                    }
                  }
                }
              }
            }
          }
        },
        orderBy: {
          createdAt: 'desc'
        }
      });

      // T036: Calculate portfolio summary
      const summary = summarizePortfolio(properties);

      // Map to PropertyListItem
      const propertyList: PropertyListItem[] = properties.map(property => ({
        id: property.id,
        address: property.address,
        propertyType: property.propertyType,
        status: property.status,
        transactionModes: property.transactionModes as string[],
        currentLease:
          property.rentalLeases.length > 0
            ? {
                id: property.rentalLeases[0].id,
                tenantName: property.rentalLeases[0].primaryRenter.user?.fullName || 'Locataire inconnu',
                startDate: property.rentalLeases[0].start_date,
                endDate: property.rentalLeases[0].end_date,
                monthlyRent: Number(property.rentalLeases[0].rent_amount),
                status: property.rentalLeases[0].status
              }
            : null
      }));

      return {
        properties: propertyList,
        summary
      };
    } catch (error) {
      logger.error('Error getting owner properties:', error);
      throw error;
    }
  }

  /**
   * T037-T041: Get property details with all related data
   */
  async getPropertyDetails(propertyId: string, propertyIds: string[], tenantId: string): Promise<PropertyDetailsData> {
    try {
      // Validate property ownership
      if (!propertyIds.includes(propertyId)) {
        throw new Error('Propriété non trouvée ou accès non autorisé');
      }

      // T037: Fetch complete property with media and documents
      const property = await prisma.property.findUnique({
        where: {
          id: propertyId,
          OR: [{ tenantId }, { tenantId: null }]
        },
        // Select explicite : ni `ownerUserId`, ni référence interne, ni score
        // qualité, ni `typeSpecificData`, ni `version` dans une réponse de portail.
        // Jamais de `filePath` (chemin disque) ni d'URL de stockage privée :
        // voir lib/files/portal-files.ts.
        select: {
          id: true,
          title: true,
          description: true,
          address: true,
          locationZone: true,
          propertyType: true,
          status: true,
          transactionModes: true,
          currency: true,
          surfaceArea: true,
          rooms: true,
          bedrooms: true,
          bathrooms: true,
          furnishingStatus: true,
          createdAt: true,
          media: {
            select: PORTAL_PROPERTY_MEDIA_SELECT,
            orderBy: {
              displayOrder: 'asc'
            }
          },
          documents: {
            select: PORTAL_PROPERTY_DOCUMENT_SELECT,
            orderBy: {
              createdAt: 'desc'
            }
          }
        }
      });

      if (!property) {
        throw new Error('Propriété non trouvée');
      }

      // T038: Fetch current active lease
      // Select explicite : ni `notes` internes, ni `terms_json`, ni pénalités,
      // ni `created_by_user_id`, ni le JSON `details` des fiches client.
      const currentLease = await prisma.rentalLease.findFirst({
        where: {
          property_id: propertyId,
          tenant_id: tenantId,
          status: RentalLeaseStatus.ACTIVE
        },
        select: {
          ...PORTAL_LEASE_SUMMARY_SELECT,
          primaryRenter: PORTAL_RENTER_SELECT,
          coRenters: {
            select: {
              renterClient: PORTAL_RENTER_SELECT
            }
          }
        }
      });

      // T039: Fetch lease history (ended leases)
      const leaseHistory = await prisma.rentalLease.findMany({
        where: {
          property_id: propertyId,
          tenant_id: tenantId,
          status: RentalLeaseStatus.ENDED
        },
        select: {
          ...PORTAL_LEASE_SUMMARY_SELECT,
          primaryRenter: PORTAL_RENTER_SELECT
        },
        orderBy: {
          end_date: 'desc'
        }
      });

      // T040: Calculate revenue statistics
      const now = new Date();
      const currentMonthStart = startOfMonth(now);
      const currentMonthEnd = endOfMonth(now);

      // Total received (all time)
      const totalRevenue = await prisma.rentalPayment.aggregate({
        where: {
          tenant_id: tenantId,
          ...REVENUE_PAYMENT_WHERE,
          lease: {
            property_id: propertyId
          }
        },
        _sum: {
          amount: true
        }
      });

      // Current month revenue
      const currentMonthRevenue = await prisma.rentalPayment.aggregate({
        where: {
          tenant_id: tenantId,
          ...REVENUE_PAYMENT_WHERE,
          lease: {
            property_id: propertyId
          },
          succeeded_at: {
            gte: currentMonthStart,
            lte: currentMonthEnd
          }
        },
        _sum: {
          amount: true
        }
      });

      // Calculate average monthly revenue
      // Get first payment date to calculate months
      const firstPayment = await prisma.rentalPayment.findFirst({
        where: {
          tenant_id: tenantId,
          ...REVENUE_PAYMENT_WHERE,
          lease: {
            property_id: propertyId
          }
        },
        orderBy: {
          succeeded_at: 'asc'
        },
        select: {
          succeeded_at: true
        }
      });

      let averageMonthly = 0;
      if (firstPayment && totalRevenue._sum.amount) {
        const monthsDiff = Math.max(
          1,
          Math.ceil((now.getTime() - firstPayment.succeeded_at!.getTime()) / (1000 * 60 * 60 * 24 * 30))
        );
        averageMonthly = Number(totalRevenue._sum.amount) / monthsDiff;
      }

      const revenueStats: PropertyRevenueStats = {
        totalReceived: Number(totalRevenue._sum.amount || 0),
        currentMonth: Number(currentMonthRevenue._sum.amount || 0),
        averageMonthly
      };

      // T041: Fetch maintenance ticket history
      const maintenanceHistory = await prisma.maintenanceTicket.findMany({
        where: {
          property_id: propertyId,
          tenant_id: tenantId
        },
        // Ce que l'écran affiche, rien de plus (réponse de portail).
        select: {
          id: true,
          title: true,
          category: true,
          priority: true,
          status: true,
          created_at: true,
          resolved_at: true
        },
        orderBy: {
          created_at: 'desc'
        }
      });

      return {
        property: property as any,
        currentLease: currentLease
          ? ({
              ...currentLease,
              coRenters: currentLease.coRenters.map(cr => cr.renterClient)
            } as any)
          : null,
        leaseHistory: leaseHistory as any,
        revenueStats,
        maintenanceHistory: maintenanceHistory as any
      };
    } catch (error) {
      logger.error('Error getting property details:', error);
      throw error;
    }
  }

  /**
   * T054-T055: Get leases list with filtering and summary
   */
  async getLeases(
    propertyIds: string[],
    tenantId: string,
    filters?: {
      status?: OneOrMany<RentalLeaseStatus>;
      propertyId?: string;
    } & OwnerPortalListOptions
  ): Promise<WithOwnerPagination<LeasesListData>> {
    try {
      if (isOwnerListOutOfScope(propertyIds, filters)) {
        return {
          leases: [],
          summary: {
            active: 0,
            ended: 0,
            suspended: 0
          },
          pagination: emptyOwnerPagination(filters)
        };
      }

      // Build where clause
      const where: any = {
        tenant_id: tenantId,
        property_id: { in: propertyIds }
      };

      if (filters?.status) {
        where.status = ownerEnumClause(filters.status);
      }

      if (filters?.propertyId) {
        // Le filtre RESTREINT le périmètre : bien hors périmètre = liste vide.
        where.property_id = { in: restrictToOwnerScope(propertyIds, filters.propertyId) };
      }

      Object.assign(where, buildOwnerLeasesSearch(filters?.search));

      // Get leases
      const leases = await prisma.rentalLease.findMany({
        where,
        include: {
          property: {
            select: {
              id: true,
              address: true
            }
          },
          primaryRenter: {
            include: {
              user: {
                select: {
                  fullName: true
                }
              }
            }
          }
        },
        orderBy: {
          start_date: 'desc'
        }
      });

      // T055: Calculate lease summary
      const active = leases.filter(l => l.status === RentalLeaseStatus.ACTIVE).length;
      const ended = leases.filter(l => l.status === RentalLeaseStatus.ENDED).length;
      const suspended = leases.filter(l => l.status === RentalLeaseStatus.SUSPENDED).length;

      // Map to LeaseListItem
      const leaseList: LeaseListItem[] = leases.map(lease => ({
        id: lease.id,
        propertyId: lease.property.id,
        propertyAddress: lease.property.address || 'Adresse non disponible',
        tenantName: lease.primaryRenter.user?.fullName || 'Locataire inconnu',
        startDate: lease.start_date,
        endDate: lease.end_date,
        monthlyRent: Number(lease.rent_amount),
        status: lease.status
      }));

      const pageOfLeases = paginateOwnerList(leaseList, filters);

      return {
        leases: pageOfLeases.items,
        summary: { active, ended, suspended },
        pagination: pageOfLeases.pagination
      };
    } catch (error) {
      logger.error('Error getting owner leases:', error);
      throw error;
    }
  }

  /**
   * T056-T061: Get lease details with all related data
   */
  async getLeaseDetails(leaseId: string, propertyIds: string[], tenantId: string): Promise<LeaseDetailsData> {
    try {
      assertKnownId(leaseId, 'Bail non trouvé ou accès non autorisé');
      // Get lease and validate property ownership
      const lease = await prisma.rentalLease.findFirst({
        where: {
          id: leaseId,
          tenant_id: tenantId,
          property_id: { in: propertyIds }
        },
        // Select explicite : ni notes internes, ni terms_json, ni created_by_user_id,
        // ni le JSON `details` des fiches client.
        select: {
          id: true,
          property_id: true,
          lease_number: true,
          status: true,
          start_date: true,
          end_date: true,
          move_in_date: true,
          move_out_date: true,
          billing_frequency: true,
          due_day_of_month: true,
          currency: true,
          rent_amount: true,
          service_charge_amount: true,
          security_deposit_amount: true,
          signed_at: true,
          created_at: true,
          property: { select: { id: true, address: true, title: true } },
          primaryRenter: {
            select: {
              id: true,
              user: {
                select: {
                  fullName: true,
                  email: true
                }
              }
            }
          },
          ownerClient: {
            select: {
              id: true,
              user: {
                select: {
                  fullName: true,
                  email: true
                }
              }
            }
          }
        }
      });

      if (!lease) {
        throw new Error('Bail non trouvé ou accès non autorisé');
      }

      // T057: Fetch all renters (primary and co-renters)
      const coRenters = await prisma.rentalLeaseCoRenter.findMany({
        where: {
          lease_id: leaseId,
          tenant_id: tenantId
        },
        select: {
          renterClient: {
            select: {
              id: true,
              user: {
                select: {
                  fullName: true,
                  email: true
                }
              }
            }
          }
        }
      });

      // T058: Fetch installment schedule
      const installments = await prisma.rentalInstallment.findMany({
        where: {
          lease_id: leaseId,
          tenant_id: tenantId
        },
        select: {
          id: true,
          period_year: true,
          period_month: true,
          due_date: true,
          status: true,
          currency: true,
          amount_rent: true,
          amount_service: true,
          amount_other_fees: true,
          penalty_amount: true,
          amount_paid: true,
          paid_at: true
        },
        orderBy: [{ period_year: 'desc' }, { period_month: 'desc' }]
      });

      // T059: Fetch payment history
      const paymentHistory = await prisma.rentalPayment.findMany({
        where: {
          lease_id: leaseId,
          tenant_id: tenantId,
          status: RentalPaymentStatus.SUCCESS
        },
        select: {
          id: true,
          amount: true,
          currency: true,
          method: true,
          status: true,
          succeeded_at: true,
          psp_reference: true,
          allocations: {
            select: {
              id: true,
              amount: true,
              currency: true,
              installment: { select: { id: true, period_year: true, period_month: true } }
            }
          }
        },
        orderBy: {
          succeeded_at: 'desc'
        }
      });

      // T060: Calculate balance (total due, total paid, remaining)
      //
      // Le total dû reprend TOUTES les échéances exigibles du calendrier, y
      // compris celles déjà soldées (PAID) ou partiellement payées : ne compter
      // que DUE/OVERDUE donnait « total dû 0 » sur un bail dont le loyer venait
      // d'être payé, et un reste à payer négatif. Une échéance annulée n'est
      // pas due ; un brouillon non payé n'est pas encore exigible.
      //
      // BUG-2026-11-04-006 : le « reste à payer » ne compte que les échéances
      // EXIGIBLES (date d'échéance <= aujourd'hui) non soldées, comme la Balance
      // clients de l'agence. Les échéances à venir sont totalisées à part
      // (`upcoming`), jamais mêlées à ce qui est réellement dû.
      let totalDue = 0;
      let remainingDue = 0;
      let upcoming = 0;
      const now = new Date();
      for (const inst of installments) {
        if (inst.status === RentalInstallmentStatus.CANCELED) continue;
        if (inst.status === RentalInstallmentStatus.DRAFT && Number(inst.amount_paid || 0) <= 0) continue;
        const instTotal =
          Number(inst.amount_rent) +
          Number(inst.amount_service) +
          Number(inst.amount_other_fees) +
          Number(inst.penalty_amount || 0);
        totalDue += instTotal;
        const unpaid = Math.max(0, instTotal - Number(inst.amount_paid || 0));
        if (inst.due_date.getTime() <= now.getTime()) {
          remainingDue += unpaid;
        } else {
          upcoming += unpaid;
        }
      }

      // Tous les reglements encaisses sur ce bail, quel que soit le statut
      // actuel de l'echeance qu'ils ont soldee.
      //
      // Le filtre precedent ne comptait que les allocations portant sur une
      // echeance encore DUE ou OVERDUE. Or une echeance passe PAID
      // precisement parce qu'elle a ete reglee : son allocation sortait donc
      // du calcul au moment meme ou elle aurait du y entrer. Le proprietaire
      // lisait « Total paye : 0 » sur un bail dont l'onglet voisin listait
      // trois paiements.
      const allocatedPayments = await prisma.rentalPaymentAllocation.aggregate({
        where: {
          tenant_id: tenantId,
          installment: {
            lease_id: leaseId
          },
          payment: {
            status: RentalPaymentStatus.SUCCESS
          }
        },
        _sum: {
          amount: true
        }
      });

      const totalPaid = Number(allocatedPayments._sum.amount || 0);
      const remaining = remainingDue;

      const balance: LeaseBalance = {
        totalDue,
        totalPaid,
        remaining,
        upcoming
      };

      // T061: Fetch security deposit information
      const deposit = await prisma.rentalSecurityDeposit.findUnique({
        where: {
          lease_id: leaseId
        },
        include: {
          movements: {
            select: {
              id: true,
              type: true,
              amount: true,
              currency: true,
              note: true,
              created_at: true
            },
            orderBy: {
              created_at: 'desc'
            }
          }
        }
      });

      return {
        lease: {
          ...lease,
          coRenters: coRenters.map(cr => cr.renterClient)
        } as any,
        installments: installments as any,
        paymentHistory: paymentHistory as any,
        balance,
        deposit: deposit
          ? ({
              ...deposit,
              // Montant détenu : solde actuel du dépôt (collecté - remboursé -
              // confisqué), et non `held_amount` qui ne compte que les retenues.
              current_balance: depositCurrentBalance(deposit),
              movements: deposit.movements as any
            } as any)
          : (null as any)
      };
    } catch (error) {
      logger.error('Error getting lease details:', error);
      throw error;
    }
  }

  /**
   * T074: Get revenues with filtering
   */
  async getRevenues(
    propertyIds: string[],
    tenantId: string,
    filters?: {
      startDate?: Date;
      endDate?: Date;
      propertyId?: string;
      groupBy?: 'month' | 'year' | 'property';
    }
  ): Promise<any> {
    try {
      if (propertyIds.length === 0) {
        return [];
      }

      const where: any = {
        tenant_id: tenantId,
        ...REVENUE_PAYMENT_WHERE,
        lease: {
          property_id: { in: propertyIds }
        }
      };

      if (filters?.startDate) {
        where.succeeded_at = { ...where.succeeded_at, gte: filters.startDate };
      }

      if (filters?.endDate) {
        where.succeeded_at = { ...where.succeeded_at, lte: filters.endDate };
      }

      if (filters?.propertyId) {
        // Verify that the filtered propertyId is in the allowed list
        if (propertyIds.includes(filters.propertyId)) {
          // Replace the lease clause with the specific propertyId filter
          where.lease = { property_id: filters.propertyId };
        } else {
          // If propertyId is not in allowed list, return empty result
          return [];
        }
      }

      // Select explicite : pas de raw_event_payload, mm_phone, treasury_account_id,
      // idempotency_key ni created_by_user_id dans la réponse du portail.
      const payments = await prisma.rentalPayment.findMany({
        where,
        select: {
          id: true,
          lease_id: true,
          amount: true,
          currency: true,
          method: true,
          status: true,
          initiated_at: true,
          succeeded_at: true,
          psp_reference: true,
          lease: {
            select: {
              id: true,
              lease_number: true,
              property: {
                select: {
                  id: true,
                  address: true
                }
              }
            }
          }
        },
        orderBy: {
          succeeded_at: 'desc'
        }
      });

      return payments;
    } catch (error) {
      logger.error('Error getting owner revenues:', error);
      throw error;
    }
  }

  /**
   * T075: Get revenue summary
   */
  async getRevenueSummary(propertyIds: string[], tenantId: string): Promise<RevenueSummaryData> {
    try {
      if (propertyIds.length === 0) {
        return {
          currentMonth: 0,
          lastMonth: 0,
          currentYear: 0,
          lastYear: 0,
          allTime: 0,
          averageMonthly: 0
        };
      }

      const now = new Date();
      const currentMonthStart = startOfMonth(now);
      const currentMonthEnd = endOfMonth(now);
      const lastMonthStart = startOfMonth(subMonths(now, 1));
      const lastMonthEnd = endOfMonth(subMonths(now, 1));
      const currentYearStart = startOfYear(now);
      const currentYearEnd = endOfYear(now);
      const lastYearStart = startOfYear(subYears(now, 1));
      const lastYearEnd = endOfYear(subYears(now, 1));

      // Current month
      const currentMonthRevenue = await prisma.rentalPayment.aggregate({
        where: {
          tenant_id: tenantId,
          ...REVENUE_PAYMENT_WHERE,
          lease: {
            property_id: { in: propertyIds }
          },
          succeeded_at: {
            gte: currentMonthStart,
            lte: currentMonthEnd
          }
        },
        _sum: { amount: true }
      });

      // Last month
      const lastMonthRevenue = await prisma.rentalPayment.aggregate({
        where: {
          tenant_id: tenantId,
          ...REVENUE_PAYMENT_WHERE,
          lease: {
            property_id: { in: propertyIds }
          },
          succeeded_at: {
            gte: lastMonthStart,
            lte: lastMonthEnd
          }
        },
        _sum: { amount: true }
      });

      // Current year
      const currentYearRevenue = await prisma.rentalPayment.aggregate({
        where: {
          tenant_id: tenantId,
          ...REVENUE_PAYMENT_WHERE,
          lease: {
            property_id: { in: propertyIds }
          },
          succeeded_at: {
            gte: currentYearStart,
            lte: currentYearEnd
          }
        },
        _sum: { amount: true }
      });

      // Last year
      const lastYearRevenue = await prisma.rentalPayment.aggregate({
        where: {
          tenant_id: tenantId,
          ...REVENUE_PAYMENT_WHERE,
          lease: {
            property_id: { in: propertyIds }
          },
          succeeded_at: {
            gte: lastYearStart,
            lte: lastYearEnd
          }
        },
        _sum: { amount: true }
      });

      // All time
      const allTimeRevenue = await prisma.rentalPayment.aggregate({
        where: {
          tenant_id: tenantId,
          ...REVENUE_PAYMENT_WHERE,
          lease: {
            property_id: { in: propertyIds }
          }
        },
        _sum: { amount: true }
      });

      // Get first payment date to calculate average monthly
      const firstPayment = await prisma.rentalPayment.findFirst({
        where: {
          tenant_id: tenantId,
          ...REVENUE_PAYMENT_WHERE,
          lease: {
            property_id: { in: propertyIds }
          }
        },
        orderBy: {
          succeeded_at: 'asc'
        },
        select: {
          succeeded_at: true
        }
      });

      let averageMonthly = 0;
      if (firstPayment && allTimeRevenue._sum.amount) {
        const monthsDiff = Math.max(
          1,
          Math.ceil((now.getTime() - firstPayment.succeeded_at!.getTime()) / (1000 * 60 * 60 * 24 * 30))
        );
        averageMonthly = Number(allTimeRevenue._sum.amount) / monthsDiff;
      }

      return {
        currentMonth: Number(currentMonthRevenue._sum.amount || 0),
        lastMonth: Number(lastMonthRevenue._sum.amount || 0),
        currentYear: Number(currentYearRevenue._sum.amount || 0),
        lastYear: Number(lastYearRevenue._sum.amount || 0),
        allTime: Number(allTimeRevenue._sum.amount || 0),
        averageMonthly
      };
    } catch (error) {
      logger.error('Error getting revenue summary:', error);
      throw error;
    }
  }

  /**
   * T076: Get revenues by property
   */
  async getRevenuesByProperty(
    propertyIds: string[],
    tenantId: string,
    filters?: {
      startDate?: Date;
      endDate?: Date;
    }
  ): Promise<RevenueByPropertyData[]> {
    try {
      if (propertyIds.length === 0) {
        return [];
      }

      const where: any = {
        tenant_id: tenantId,
        ...REVENUE_PAYMENT_WHERE,
        lease: {
          property_id: { in: propertyIds }
        }
      };

      if (filters?.startDate) {
        where.succeeded_at = { ...where.succeeded_at, gte: filters.startDate };
      }

      if (filters?.endDate) {
        where.succeeded_at = { ...where.succeeded_at, lte: filters.endDate };
      }

      // Group by property using Prisma groupBy
      const payments = await prisma.rentalPayment.findMany({
        where,
        include: {
          lease: {
            include: {
              property: {
                select: {
                  id: true,
                  address: true
                }
              }
            }
          }
        }
      });

      // Group and aggregate manually
      const revenueByProperty = new Map<string, { revenue: number; paymentCount: number; address: string }>();

      for (const payment of payments) {
        const propertyId = payment.lease?.property_id || '';
        const address = payment.lease?.property?.address || 'Adresse non disponible';

        if (!revenueByProperty.has(propertyId)) {
          revenueByProperty.set(propertyId, { revenue: 0, paymentCount: 0, address });
        }

        const current = revenueByProperty.get(propertyId)!;
        current.revenue += Number(payment.amount);
        current.paymentCount += 1;
      }

      return Array.from(revenueByProperty.entries()).map(([propertyId, data]) => ({
        propertyId,
        propertyAddress: data.address,
        revenue: data.revenue,
        paymentCount: data.paymentCount
      }));
    } catch (error) {
      logger.error('Error getting revenues by property:', error);
      throw error;
    }
  }

  /**
   * T077: Get revenues by month for a year
   */
  async getRevenuesByMonth(propertyIds: string[], tenantId: string, year: number): Promise<RevenueByMonthData[]> {
    try {
      if (propertyIds.length === 0) {
        return [];
      }

      const yearStart = new Date(year, 0, 1);
      const yearEnd = new Date(year, 11, 31, 23, 59, 59);

      // Get all payments for the year
      const payments = await prisma.rentalPayment.findMany({
        where: {
          tenant_id: tenantId,
          ...REVENUE_PAYMENT_WHERE,
          lease: {
            property_id: { in: propertyIds }
          },
          succeeded_at: {
            gte: yearStart,
            lte: yearEnd
          }
        }
      });

      // Group by month
      const revenueByMonth = new Map<string, { revenue: number; paymentCount: number }>();

      for (const payment of payments) {
        if (!payment.succeeded_at) continue;
        const paymentDate = new Date(payment.succeeded_at);
        const monthKey = format(paymentDate, 'yyyy-MM');
        if (!revenueByMonth.has(monthKey)) {
          revenueByMonth.set(monthKey, { revenue: 0, paymentCount: 0 });
        }

        const current = revenueByMonth.get(monthKey)!;
        current.revenue += Number(payment.amount);
        current.paymentCount += 1;
      }

      // Libellé du mois dans la langue de la requête (jamais l'anglais par défaut de date-fns).
      const monthLabel = new Intl.DateTimeFormat(INTL_LOCALES[currentLanguage()], { month: 'long', year: 'numeric' });

      // Ensure all months of the year are included (even with 0 revenue)
      const allMonths = eachMonthOfInterval({ start: yearStart, end: yearEnd });
      const result: RevenueByMonthData[] = allMonths.map(month => {
        const monthKey = format(month, 'yyyy-MM');
        const monthName = monthLabel.format(month);
        const data = revenueByMonth.get(monthKey) || { revenue: 0, paymentCount: 0 };

        return {
          month: monthKey,
          monthName,
          revenue: data.revenue,
          paymentCount: data.paymentCount
        };
      });

      return result;
    } catch (error) {
      logger.error('Error getting revenues by month:', error);
      throw error;
    }
  }

  /**
   * T091-T092: Get installments with filtering and summary
   */
  async getInstallments(
    propertyIds: string[],
    tenantId: string,
    filters?: {
      status?: OneOrMany<RentalInstallmentStatus>;
      propertyId?: string;
      startDate?: Date;
      endDate?: Date;
    } & OwnerPortalListOptions
  ): Promise<WithOwnerPagination<InstallmentsListData>> {
    try {
      if (propertyIds.length === 0) {
        return {
          installments: [],
          summary: {
            total: 0,
            due: 0,
            overdue: 0,
            paid: 0,
            totalAmount: 0,
            dueAmount: 0
          },
          pagination: emptyOwnerPagination(filters)
        };
      }

      const where: any = {
        tenant_id: tenantId,
        lease: {
          property_id: { in: propertyIds }
        }
      };

      if (filters?.status) {
        where.status = ownerEnumClause(filters.status);
      }

      if (filters?.propertyId) {
        // Verify that the filtered propertyId is in the allowed list
        if (propertyIds.includes(filters.propertyId)) {
          // Replace the lease clause with the specific propertyId filter
          where.lease = { property_id: filters.propertyId };
        } else {
          // If propertyId is not in allowed list, return empty result
          return {
            installments: [],
            summary: {
              total: 0,
              due: 0,
              overdue: 0,
              paid: 0,
              totalAmount: 0,
              dueAmount: 0
            },
            pagination: emptyOwnerPagination(filters)
          };
        }
      }

      Object.assign(where, buildOwnerInstallmentsSearch(filters?.search));

      if (filters?.startDate || filters?.endDate) {
        where.due_date = {};
        if (filters?.startDate) {
          where.due_date.gte = filters.startDate;
        }
        if (filters?.endDate) {
          where.due_date.lte = filters.endDate;
        }
      }

      // Get installments
      const installments = await prisma.rentalInstallment.findMany({
        where,
        include: {
          // La relation s'appelle `payments` sur `RentalInstallment` —
          // `allocations` est son nom vu depuis `RentalPayment`. L'`include`
          // etait donc rejete par Prisma avant meme d'atteindre la base :
          // l'ecran des echeances du proprietaire repondait 500 a chaque
          // appel, depuis l'import initial du depot.
          payments: {
            include: {
              payment: {
                select: {
                  status: true
                }
              }
            }
          },
          penalties: {
            select: {
              amount: true
            }
          },
          lease: {
            include: {
              property: {
                select: {
                  id: true,
                  address: true,
                  title: true,
                  internalReference: true
                }
              },
              primaryRenter: {
                include: {
                  user: {
                    select: {
                      fullName: true
                    }
                  }
                }
              }
            }
          }
        },
        orderBy: {
          due_date: 'desc'
        }
      });

      // Transform to InstallmentListItem
      const installmentList: InstallmentListItem[] = installments.map(inst => {
        const paidAmount = Number(
          (inst.payments || []).reduce(
            (sum, alloc) =>
              alloc.payment?.status === RentalPaymentStatus.SUCCESS ? sum + Number(alloc.amount || 0) : sum,
            0
          )
        );
        const penaltiesTotalFromRows = (inst.penalties || []).reduce((sum, p) => sum + Number(p.amount || 0), 0);
        const penaltyAmount = Number(inst.penalty_amount || 0) || penaltiesTotalFromRows;
        const totalAmount =
          Number(inst.amount_rent) + Number(inst.amount_service) + Number(inst.amount_other_fees) + penaltyAmount;
        const computedStatus =
          paidAmount >= totalAmount && totalAmount > 0
            ? RentalInstallmentStatus.PAID
            : paidAmount > 0
              ? RentalInstallmentStatus.PARTIAL
              : inst.status;
        const propertyAddress =
          inst.lease?.property?.title?.trim() ||
          inst.lease?.property?.address?.trim() ||
          inst.lease?.property?.internalReference?.trim() ||
          'Adresse non disponible';
        const tenantName = inst.lease?.primaryRenter?.user?.fullName || 'Locataire inconnu';
        const period = `${inst.period_month.toString().padStart(2, '0')}/${inst.period_year}`;

        return {
          id: inst.id,
          propertyAddress,
          tenantName,
          period,
          dueDate: inst.due_date,
          penaltyAmount,
          paidAmount,
          amount: totalAmount,
          status: computedStatus
        };
      });

      // Calculate summary
      const now = new Date();
      const total = installmentList.length;
      const due = installmentList.filter(
        inst => inst.status === RentalInstallmentStatus.DUE && new Date(inst.dueDate) >= now
      ).length;
      const overdue = installmentList.filter(
        inst =>
          inst.status === RentalInstallmentStatus.OVERDUE ||
          (inst.status === RentalInstallmentStatus.DUE && new Date(inst.dueDate) < now)
      ).length;
      const paid = installmentList.filter(inst => inst.status === RentalInstallmentStatus.PAID).length;

      // Une échéance annulée n'est pas due : elle reste listée mais hors du total
      // (même règle que le solde du détail d'un bail).
      const totalAmount = installmentList
        .filter(inst => inst.status !== RentalInstallmentStatus.CANCELED)
        .reduce((sum, inst) => sum + Number(inst.amount || 0), 0);

      const dueAmount = installmentList
        .filter(
          inst =>
            inst.status === RentalInstallmentStatus.DUE ||
            inst.status === RentalInstallmentStatus.OVERDUE ||
            inst.status === RentalInstallmentStatus.PARTIAL
        )
        .reduce((sum, inst) => sum + (Number(inst.amount || 0) - Number(inst.paidAmount || 0)), 0);

      const pageOfInstallments = paginateOwnerList(installmentList, filters);

      return {
        installments: pageOfInstallments.items,
        summary: {
          total,
          due,
          overdue,
          paid,
          totalAmount,
          dueAmount
        },
        pagination: pageOfInstallments.pagination
      };
    } catch (error) {
      logger.error('Error getting owner installments:', error);
      throw error;
    }
  }

  /**
   * T099-T100: Get payments with filtering and summary
   */
  async getPayments(
    propertyIds: string[],
    tenantId: string,
    filters?: {
      startDate?: Date;
      endDate?: Date;
      propertyId?: string;
      method?: OneOrMany<RentalPaymentMethod>;
    } & OwnerPortalListOptions
  ): Promise<WithOwnerPagination<PaymentsListData>> {
    try {
      if (propertyIds.length === 0) {
        return {
          payments: [],
          summary: {
            total: 0,
            totalAmount: 0,
            thisMonth: 0,
            thisYear: 0
          },
          pagination: emptyOwnerPagination(filters)
        };
      }

      const where: any = {
        tenant_id: tenantId,
        ...REVENUE_PAYMENT_WHERE,
        lease_id: { not: null }, // Only include payments with a lease
        lease: {
          property_id: { in: propertyIds }
        }
      };

      if (filters?.startDate || filters?.endDate) {
        const range: { gte?: Date; lte?: Date } = {};
        if (filters?.startDate) range.gte = filters.startDate;
        if (filters?.endDate) range.lte = filters.endDate;

        where.OR = [
          { succeeded_at: range },
          {
            AND: [{ succeeded_at: null }, { initiated_at: range }]
          }
        ];
      }

      if (filters?.propertyId) {
        // Verify that the filtered propertyId is in the allowed list
        if (propertyIds.includes(filters.propertyId)) {
          // Replace the lease clause with the specific propertyId filter
          where.lease = { property_id: filters.propertyId };
        } else {
          // If propertyId is not in allowed list, return empty result
          return {
            payments: [],
            summary: {
              total: 0,
              totalAmount: 0,
              thisMonth: 0,
              thisYear: 0
            },
            pagination: emptyOwnerPagination(filters)
          };
        }
      }

      if (filters?.method) {
        where.method = ownerEnumClause(filters.method);
      }

      Object.assign(where, buildOwnerPaymentsSearch(filters?.search));

      // Get payments
      const payments = await prisma.rentalPayment.findMany({
        where,
        include: {
          lease: {
            include: {
              property: {
                select: {
                  id: true,
                  address: true,
                  title: true,
                  internalReference: true
                }
              },
              primaryRenter: {
                include: {
                  user: {
                    select: {
                      fullName: true
                    }
                  }
                }
              }
            }
          }
        },
        orderBy: [{ succeeded_at: 'desc' }, { initiated_at: 'desc' }]
      });

      // Transform to PaymentListItem
      const paymentList: PaymentListItem[] = payments.map(payment => {
        const propertyAddress =
          payment.lease?.property?.title?.trim() ||
          payment.lease?.property?.address?.trim() ||
          payment.lease?.property?.internalReference?.trim() ||
          'Adresse non disponible';
        const tenantName = payment.lease?.primaryRenter?.user?.fullName || 'Locataire inconnu';

        return {
          id: payment.id,
          propertyAddress,
          tenantName,
          amount: Number(payment.amount),
          date: payment.succeeded_at || payment.initiated_at,
          method: payment.method,
          status: payment.status
        };
      });

      // Calculate summary
      const now = new Date();
      const currentMonthStart = startOfMonth(now);
      const currentMonthEnd = endOfMonth(now);
      const currentYearStart = startOfYear(now);
      const currentYearEnd = endOfYear(now);

      const total = paymentList.length;
      const totalAmount = paymentList.reduce((sum, p) => sum + p.amount, 0);

      const thisMonth = paymentList.filter(p => {
        const paymentDate = new Date(p.date);
        return paymentDate >= currentMonthStart && paymentDate <= currentMonthEnd;
      }).length;

      const thisYear = paymentList.filter(p => {
        const paymentDate = new Date(p.date);
        return paymentDate >= currentYearStart && paymentDate <= currentYearEnd;
      }).length;

      const pageOfPayments = paginateOwnerList(paymentList, filters);

      return {
        payments: pageOfPayments.items,
        summary: {
          total,
          totalAmount,
          thisMonth,
          thisYear
        },
        pagination: pageOfPayments.pagination
      };
    } catch (error) {
      logger.error('Error getting owner payments:', error);
      throw error;
    }
  }

  /**
   * T101: Get payment details with allocations
   */
  async getPaymentDetails(paymentId: string, propertyIds: string[], tenantId: string): Promise<PaymentDetailsData> {
    try {
      assertKnownId(paymentId, 'Paiement non trouvé ou accès non autorisé');
      // Get payment with all relations
      const payment = await prisma.rentalPayment.findFirst({
        where: {
          id: paymentId,
          tenant_id: tenantId,
          lease: {
            property_id: { in: propertyIds }
          }
        },
        // Select explicite : pas de raw_event_payload, mm_phone (téléphone du
        // locataire), treasury_account_id, idempotency_key ni created_by_user_id.
        select: {
          id: true,
          amount: true,
          currency: true,
          method: true,
          status: true,
          initiated_at: true,
          succeeded_at: true,
          failed_at: true,
          canceled_at: true,
          psp_transaction_id: true,
          psp_reference: true,
          mm_operator: true,
          lease: {
            select: {
              id: true,
              lease_number: true,
              property: { select: { id: true, address: true, title: true } },
              primaryRenter: {
                select: {
                  id: true,
                  user: { select: { fullName: true } }
                }
              }
            }
          },
          allocations: {
            select: {
              id: true,
              amount: true,
              currency: true,
              installment: {
                select: {
                  id: true,
                  period_year: true,
                  period_month: true,
                  lease: {
                    select: {
                      id: true,
                      property: {
                        select: {
                          id: true,
                          address: true
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      });

      if (!payment) {
        throw new Error('Paiement non trouvé ou accès non autorisé');
      }

      return {
        payment: payment as any
      };
    } catch (error) {
      logger.error('Error getting payment details:', error);
      throw error;
    }
  }

  /**
   * T110-T111: Get deposits with summary
   */
  async getDeposits(propertyIds: string[], tenantId: string): Promise<DepositsListData> {
    try {
      if (propertyIds.length === 0) {
        return {
          deposits: [],
          summary: {
            total: 0,
            totalHeld: 0,
            totalReleased: 0,
            totalWithheld: 0
          }
        };
      }

      // Get deposits for owner's properties
      const deposits = await prisma.rentalSecurityDeposit.findMany({
        where: {
          tenant_id: tenantId,
          lease: {
            property_id: { in: propertyIds }
          }
        },
        include: {
          lease: {
            include: {
              property: {
                select: {
                  id: true,
                  address: true
                }
              },
              primaryRenter: {
                include: {
                  user: {
                    select: {
                      fullName: true
                    }
                  }
                }
              }
            }
          }
        }
      });

      // Transform to DepositListItem
      const depositList: DepositListItem[] = deposits.map(deposit => {
        const propertyAddress = deposit.lease?.property?.address || 'Adresse non disponible';
        const tenantName = deposit.lease?.primaryRenter?.user?.fullName || 'Locataire inconnu';

        // Determine status based on amounts
        let status = 'PENDING';
        if (Number(deposit.collected_amount) > 0) {
          if (Number(deposit.held_amount) > 0) {
            status = 'HELD';
          } else if (Number(deposit.refunded_amount) > 0) {
            status = 'REFUNDED';
          } else if (Number(deposit.forfeited_amount) > 0) {
            status = 'FORFEITED';
          } else {
            status = 'COLLECTED';
          }
        }

        return {
          id: deposit.id,
          propertyAddress,
          tenantName,
          depositAmount: Number(deposit.target_amount),
          // Détenu : ce que l'agence garde pour le locataire (collecté - rendu - confisqué).
          currentHeldAmount: depositCurrentBalance(deposit),
          // Retenu (BUG-2026-11-04-011) : retenues réelles de l'agence — mises
          // en retenue en cours + confiscations. Zéro pour un dépôt intact.
          withheldAmount: Number(deposit.held_amount) + Number(deposit.forfeited_amount),
          status
        };
      });

      // Calculate summary
      const total = depositList.length;
      const totalWithheld = depositList.reduce((sum, d) => sum + d.withheldAmount, 0);
      const totalHeld = depositList.reduce((sum, d) => sum + d.currentHeldAmount, 0);
      const totalReleased = depositList.reduce((sum, d) => {
        if (d.status === 'REFUNDED' || d.status === 'FORFEITED') {
          return sum + (d.depositAmount - d.currentHeldAmount);
        }
        return sum;
      }, 0);

      return {
        deposits: depositList,
        summary: {
          total,
          totalHeld,
          totalReleased,
          totalWithheld
        }
      };
    } catch (error) {
      logger.error('Error getting owner deposits:', error);
      throw error;
    }
  }

  /**
   * T112: Get deposit movements
   */
  async getDepositMovements(depositId: string, propertyIds: string[], tenantId: string): Promise<DepositMovementsData> {
    try {
      assertKnownId(depositId, 'Dépôt de garantie non trouvé ou accès non autorisé');
      // First verify the deposit belongs to owner's properties
      const deposit = await prisma.rentalSecurityDeposit.findFirst({
        where: {
          id: depositId,
          tenant_id: tenantId,
          lease: {
            property_id: { in: propertyIds }
          }
        }
      });

      if (!deposit) {
        throw new Error('Dépôt de garantie non trouvé ou accès non autorisé');
      }

      // Get movements
      const movements = await prisma.rentalDepositMovement.findMany({
        where: {
          deposit_id: depositId,
          tenant_id: tenantId
        },
        include: {
          payment: {
            select: {
              id: true,
              amount: true,
              method: true,
              succeeded_at: true
            }
          },
          installment: {
            select: {
              id: true,
              period_year: true,
              period_month: true,
              due_date: true
            }
          },
          createdBy: {
            select: {
              fullName: true
            }
          }
        },
        orderBy: {
          created_at: 'desc'
        }
      });

      return {
        movements: movements.map(m => ({
          id: m.id,
          type: m.type,
          amount: Number(m.amount),
          currency: m.currency,
          note: m.note,
          createdAt: m.created_at,
          payment: m.payment,
          installment: m.installment
            ? {
                id: m.installment.id,
                period: `${m.installment.period_month.toString().padStart(2, '0')}/${m.installment.period_year}`,
                dueDate: m.installment.due_date
              }
            : null,
          createdBy: m.createdBy?.fullName || null
        }))
      };
    } catch (error) {
      logger.error('Error getting deposit movements:', error);
      throw error;
    }
  }

  /**
   * T120-T121: Get maintenance tickets with filtering and summary
   */
  async getMaintenanceTickets(
    propertyIds: string[],
    tenantId: string,
    filters?: {
      status?: OneOrMany<MaintenanceTicketStatus>;
      propertyId?: string;
      category?: OneOrMany<MaintenanceTicketCategory>;
      priority?: OneOrMany<MaintenanceTicketPriority>;
    } & OwnerPortalListOptions
  ): Promise<WithOwnerPagination<MaintenanceTicketsListData>> {
    try {
      if (isOwnerListOutOfScope(propertyIds, filters)) {
        return {
          tickets: [],
          summary: {
            total: 0,
            open: 0,
            inProgress: 0,
            resolved: 0,
            totalCost: 0
          },
          pagination: emptyOwnerPagination(filters)
        };
      }

      const where: any = {
        tenant_id: tenantId,
        property_id: { in: propertyIds }
      };

      if (filters?.status) {
        where.status = ownerEnumClause(filters.status);
      }

      if (filters?.propertyId) {
        // Le filtre RESTREINT le périmètre : bien hors périmètre = liste vide.
        where.property_id = { in: restrictToOwnerScope(propertyIds, filters.propertyId) };
      }

      if (filters?.category) {
        where.category = ownerEnumClause(filters.category);
      }

      if (filters?.priority) {
        where.priority = ownerEnumClause(filters.priority);
      }

      Object.assign(where, buildOwnerTicketsSearch(filters?.search));

      // Get tickets
      const tickets = await prisma.maintenanceTicket.findMany({
        where,
        include: {
          property: {
            select: {
              id: true,
              address: true
            }
          }
        },
        orderBy: {
          created_at: 'desc'
        }
      });

      // Transform to MaintenanceTicketListItem
      const ticketList: MaintenanceTicketListItem[] = tickets.map(ticket => ({
        id: ticket.id,
        propertyAddress: ticket.property?.address || 'Adresse non disponible',
        category: ticket.category,
        priority: ticket.priority,
        title: ticket.title,
        status: ticket.status,
        createdAt: ticket.created_at
      }));

      // Calculate summary
      const total = ticketList.length;
      const open = ticketList.filter(t => t.status === MaintenanceTicketStatus.DECLARED).length;
      const inProgress = ticketList.filter(
        t => t.status === MaintenanceTicketStatus.IN_PROGRESS || t.status === MaintenanceTicketStatus.ASSIGNED
      ).length;
      const resolved = ticketList.filter(t => t.status === MaintenanceTicketStatus.RESOLVED).length;

      // Note: totalCost calculation would require a MaintenanceTicketCost model
      // For now, we set it to 0 as there's no cost tracking in the schema
      const totalCost = 0;

      const pageOfTickets = paginateOwnerList(ticketList, filters);

      return {
        tickets: pageOfTickets.items,
        summary: {
          total,
          open,
          inProgress,
          resolved,
          totalCost
        },
        pagination: pageOfTickets.pagination
      };
    } catch (error) {
      logger.error('Error getting owner maintenance tickets:', error);
      throw error;
    }
  }

  /**
   * T122: Get maintenance ticket details
   */
  async getMaintenanceTicketDetails(
    ticketId: string,
    propertyIds: string[],
    tenantId: string
  ): Promise<MaintenanceTicketDetailsData> {
    try {
      assertKnownId(ticketId, 'Ticket de maintenance non trouvé ou accès non autorisé');
      // Get ticket with all relations
      // Même règle que les pièces jointes du portail
      // (lib/maintenance/portal-visibility.ts) : une seule source.
      const ticket = await prisma.maintenanceTicket.findFirst({
        where: {
          ...ownerPortalTicketWhere({ tenantId, propertyIds }),
          id: ticketId
        },
        // Select explicite : ni la ligne complète du bien, ni le bail (notes
        // internes, `terms_json`), ni la fiche locataire (JSON `details`), ni
        // les notes de résolution internes, ni les identifiants de contacts CRM.
        select: {
          id: true,
          title: true,
          category: true,
          priority: true,
          status: true,
          description: true,
          location_details: true,
          created_at: true,
          resolved_at: true,
          property: { select: { id: true, address: true, title: true } },
          attachments: {
            select: PORTAL_ATTACHMENT_SELECT,
            orderBy: {
              created_at: 'asc'
            }
          },
          comments: {
            select: {
              id: true,
              content: true,
              author_type: true,
              created_at: true,
              authorUser: { select: { fullName: true } },
              authorContact: { select: { firstName: true, lastName: true } }
            },
            orderBy: {
              created_at: 'asc'
            }
          },
          statusHistory: {
            select: {
              id: true,
              from_status: true,
              to_status: true,
              note: true,
              changed_at: true,
              changedByUser: { select: { fullName: true } }
            },
            orderBy: {
              changed_at: 'asc'
            }
          },
          // Prestataire : nom et téléphone (affichés par l'écran), ni e-mail ni identifiant.
          assignedVendor: { select: { name: true, phone: true } },
          assignedToUser: { select: { fullName: true } }
        }
      });

      if (!ticket) {
        throw new Error('Ticket de maintenance non trouvé ou accès non autorisé');
      }

      return {
        ticket: {
          ...ticket,
          // Même réducteur que côté locataire : un nom, jamais d'identifiant ni d'e-mail.
          comments: (ticket.comments ?? []).map(comment => ({
            ...comment,
            authorUser: staffNameOnly(comment.authorUser),
            authorContact: contactNameOnly(comment.authorContact)
          })),
          statusHistory: (ticket.statusHistory ?? []).map(entry => ({
            ...entry,
            changedByUser: staffNameOnly(entry.changedByUser)
          })),
          assignedToUser: staffNameOnly(ticket.assignedToUser),
          assignedVendor: ticket.assignedVendor
            ? { name: ticket.assignedVendor.name, phone: ticket.assignedVendor.phone ?? null }
            : null,
          attachments: (ticket.attachments ?? []).map(attachment => toPortalAttachment(attachment, ticket.id, 'owner'))
        } as any
      };
    } catch (error) {
      logger.error('Error getting maintenance ticket details:', error);
      throw error;
    }
  }

  /**
   * T130-T131-T132: Get documents with filtering and grouping
   */
  async getDocuments(
    propertyIds: string[],
    tenantId: string,
    filters?: {
      documentType?: OneOrMany<RentalDocumentType>;
      propertyId?: string;
      leaseId?: string;
    } & OwnerPortalListOptions
  ): Promise<WithOwnerPagination<DocumentsListData>> {
    try {
      if (isOwnerListOutOfScope(propertyIds, filters)) {
        return {
          documents: [],
          groupedByType: {},
          pagination: emptyOwnerPagination(filters)
        };
      }

      const where: any = {
        tenant_id: tenantId,
        // Documents finaux seuls : ni brouillon, ni remplacé, ni annulé (H4).
        // Lot 7 : les pièces déposées (UPLOADED) n'ont pas encore de téléchargement portail.
        origin: 'GENERATED',
        visible_to_owner: true,
        status: RentalDocumentStatus.FINAL,
        OR: [
          {
            lease: {
              property_id: { in: propertyIds }
            }
          },
          {
            // Documents can also be linked to installments or payments which are linked to leases
            installment: {
              lease: {
                property_id: { in: propertyIds }
              }
            }
          },
          {
            payment: {
              lease: {
                property_id: { in: propertyIds }
              }
            }
          }
        ]
      };

      if (filters?.documentType) {
        where.type = ownerEnumClause(filters.documentType);
      }

      if (filters?.propertyId) {
        // Restriction (jamais remplacement) du périmètre du propriétaire.
        const scoped = restrictToOwnerScope(propertyIds, filters.propertyId);
        where.OR = [
          { lease: { property_id: { in: scoped } } },
          { installment: { lease: { property_id: { in: scoped } } } },
          { payment: { lease: { property_id: { in: scoped } } } }
        ];
      }

      if (filters?.leaseId) {
        where.lease_id = filters.leaseId;
      }

      Object.assign(where, buildOwnerDocumentsSearch(filters?.search));

      // Get documents
      const rows = await prisma.rentalDocument.findMany({
        where,
        select: {
          ...PORTAL_RENTAL_DOCUMENT_SELECT,
          lease: {
            select: {
              id: true,
              lease_number: true,
              property: {
                select: {
                  id: true,
                  address: true
                }
              }
            }
          }
        },
        orderBy: {
          issued_at: 'desc'
        }
      });
      // Sans chemin disque ni URL de stockage : le fichier se télécharge par
      // `downloadPath` (GET /portal/owner/documents/:id/download).
      const documents = rows.map(document => toPortalRentalDocument(document, 'owner'));

      // Group by type
      const groupedByType: Record<string, any[]> = {};
      for (const doc of documents) {
        const type = doc.type;
        if (!groupedByType[type]) {
          groupedByType[type] = [];
        }
        groupedByType[type].push(doc);
      }

      const pageOfDocuments = paginateOwnerList(documents as any[], filters);

      return {
        documents: pageOfDocuments.items,
        groupedByType,
        pagination: pageOfDocuments.pagination
      };
    } catch (error) {
      logger.error('Error getting owner documents:', error);
      throw error;
    }
  }

  /**
   * T132: Download document
   */
  async downloadDocument(
    documentId: string,
    propertyIds: string[],
    tenantId: string
  ): Promise<{ buffer: Buffer; fileName: string; mimeType: string }> {
    try {
      assertKnownId(documentId, 'Document non trouvé ou accès non autorisé');
      // Verify document belongs to owner's properties
      const document = await prisma.rentalDocument.findFirst({
        where: {
          id: documentId,
          tenant_id: tenantId,
          // Lot 7 : pièces déposées exclues ; document non visible au propriétaire = 404.
          origin: 'GENERATED',
          visible_to_owner: true,
          status: RentalDocumentStatus.FINAL,
          OR: [
            {
              lease: {
                property_id: { in: propertyIds }
              }
            },
            {
              installment: {
                lease: {
                  property_id: { in: propertyIds }
                }
              }
            },
            {
              payment: {
                lease: {
                  property_id: { in: propertyIds }
                }
              }
            }
          ]
        }
      });

      if (!document) {
        throw new Error('Document non trouvé ou accès non autorisé');
      }

      // Get document file
      const buffer = await getDocumentFile(tenantId, documentId, { ignoreLitigationScope: true });

      // Determine file name
      const fileExtension = document.file_path ? document.file_path.split('.').pop() : 'pdf';
      const fileName = document.document_number
        ? `${document.document_number}.${fileExtension}`
        : `document-${documentId}.${fileExtension}`;

      return {
        buffer,
        fileName,
        mimeType: document.mime_type || 'application/pdf'
      };
    } catch (error) {
      logger.error('Error downloading document:', error);
      throw error;
    }
  }

  /**
   * Generate revenue report
   */
  async generateRevenueReport(
    propertyIds: string[],
    tenantId: string,
    params: {
      startDate: Date;
      endDate: Date;
      propertyId?: string;
      format: 'pdf' | 'csv' | 'excel';
    }
  ): Promise<Buffer> {
    try {
      if (propertyIds.length === 0) {
        throw new NotFoundError('Bien introuvable.');
      }

      // Get revenue data
      const where: any = {
        tenant_id: tenantId,
        ...REVENUE_PAYMENT_WHERE,
        lease: {
          property_id: { in: propertyIds }
        },
        succeeded_at: {
          gte: params.startDate,
          lte: params.endDate
        }
      };

      if (params.propertyId) {
        // BUG-2026-11-04-005 : un bien hors périmètre se comporte comme un bien
        // inexistant (404), jamais comme une erreur serveur.
        const scoped = restrictToOwnerScope(propertyIds, params.propertyId);
        if (scoped.length === 0) {
          throw new NotFoundError('Bien introuvable.');
        }
        where.lease = { property_id: { in: scoped } };
      }

      const payments = await prisma.rentalPayment.findMany({
        where,
        include: {
          lease: {
            include: {
              property: {
                select: {
                  id: true,
                  address: true
                }
              }
            }
          }
        }
      });

      // Calculate totals
      const totalRevenue = payments.reduce((sum, p) => sum + Number(p.amount), 0);
      const paymentCount = payments.length;

      // Group by property
      const revenuesByPropertyMap = new Map<string, { revenue: number; paymentCount: number; address: string }>();
      for (const payment of payments) {
        const propertyId = payment.lease?.property_id || '';
        const address = payment.lease?.property?.address || 'Adresse non disponible';
        if (!revenuesByPropertyMap.has(propertyId)) {
          revenuesByPropertyMap.set(propertyId, { revenue: 0, paymentCount: 0, address });
        }
        const current = revenuesByPropertyMap.get(propertyId)!;
        current.revenue += Number(payment.amount);
        current.paymentCount += 1;
      }

      const revenuesByProperty = Array.from(revenuesByPropertyMap.entries()).map(([_id, data]) => ({
        propertyAddress: data.address,
        revenue: data.revenue,
        paymentCount: data.paymentCount
      }));

      // Group by month
      const revenuesByMonthMap = new Map<string, { month: string; revenue: number }>();
      // Mois dans la langue de l'utilisateur (BUG-2026-11-04-009), jamais l'anglais de date-fns.
      const monthLabel = new Intl.DateTimeFormat(INTL_LOCALES[currentLanguage()], { month: 'long', year: 'numeric' });
      for (const payment of payments) {
        if (!payment.succeeded_at) continue;
        const monthKey = format(payment.succeeded_at, 'yyyy-MM');
        const monthName = monthLabel.format(payment.succeeded_at);
        if (!revenuesByMonthMap.has(monthKey)) {
          revenuesByMonthMap.set(monthKey, { month: monthName, revenue: 0 });
        }
        const current = revenuesByMonthMap.get(monthKey)!;
        current.revenue += Number(payment.amount);
      }

      const revenuesByMonth = Array.from(revenuesByMonthMap.values());

      const reportData = {
        startDate: params.startDate,
        endDate: params.endDate,
        propertyId: params.propertyId,
        totalRevenue,
        paymentCount,
        revenuesByProperty,
        revenuesByMonth
      };

      // Generate report based on format
      if (params.format === 'pdf') {
        return await generateRevenueReportPDF(reportData, tenantId);
      } else if (params.format === 'csv') {
        return await generateRevenueReportCSV(reportData, tenantId);
      } else {
        return await generateRevenueReportExcel(reportData, tenantId);
      }
    } catch (error) {
      logger.error('Error generating revenue report:', error);
      throw error;
    }
  }

  /**
   * Generate occupancy report
   */
  async generateOccupancyReport(
    propertyIds: string[],
    tenantId: string,
    params: {
      asOfDate: Date;
      format: 'pdf' | 'csv' | 'excel';
    }
  ): Promise<Buffer> {
    try {
      if (propertyIds.length === 0) {
        throw new NotFoundError('Bien introuvable.');
      }

      // Get properties
      const properties = await prisma.property.findMany({
        where: ownerPortalPropertyWhere(propertyIds, tenantId),
        include: {
          rentalLeases: {
            where: {
              // Jamais un bail d'une autre agence (bien CLIENT sous mandat de plusieurs agences).
              tenant_id: tenantId,
              // Un bail terminé depuis couvrait bien la date passée demandée.
              status: { in: [RentalLeaseStatus.ACTIVE, RentalLeaseStatus.ENDED] },
              start_date: { lte: params.asOfDate },
              OR: [{ end_date: null }, { end_date: { gte: params.asOfDate } }]
            },
            include: {
              primaryRenter: {
                include: {
                  user: {
                    select: {
                      fullName: true
                    }
                  }
                }
              }
            },
            take: 1,
            orderBy: {
              start_date: 'desc'
            }
          }
        }
      });

      const totalProperties = properties.length;
      const occupiedProperties = properties.filter(p => p.rentalLeases.length > 0).length;
      const availableProperties = totalProperties - occupiedProperties;
      const occupancyRate = totalProperties > 0 ? (occupiedProperties / totalProperties) * 100 : 0;

      const propertiesData = properties.map(prop => ({
        address: prop.address,
        // Occupation À LA DATE demandée (bail actif couvrant la date), et non
        // la colonne `status` du bien qui dit l'état d'aujourd'hui (BUG-2026-11-04-008).
        status: prop.rentalLeases.length > 0 ? t('Loué') : t('Disponible'),
        currentLease: prop.rentalLeases[0]
          ? {
              leaseNumber: prop.rentalLeases[0].lease_number || '-',
              tenantName: prop.rentalLeases[0].primaryRenter?.user?.fullName || '-',
              startDate: prop.rentalLeases[0].start_date,
              endDate: prop.rentalLeases[0].end_date
            }
          : undefined
      }));

      const reportData = {
        asOfDate: params.asOfDate,
        totalProperties,
        occupiedProperties,
        availableProperties,
        occupancyRate,
        properties: propertiesData
      };

      // Generate report based on format
      if (params.format === 'pdf') {
        return await generateOccupancyReportPDF(reportData, tenantId);
      } else if (params.format === 'csv') {
        return await generateOccupancyReportCSV(reportData, tenantId);
      } else {
        return await generateOccupancyReportExcel(reportData, tenantId);
      }
    } catch (error) {
      logger.error('Error generating occupancy report:', error);
      throw error;
    }
  }

  /**
   * Export data
   */
  async exportData(
    propertyIds: string[],
    tenantId: string,
    params: {
      entityType: 'payments' | 'installments' | 'leases';
      startDate?: Date;
      endDate?: Date;
      propertyId?: string;
      format: 'csv' | 'excel';
    }
  ): Promise<Buffer> {
    try {
      if (propertyIds.length === 0) {
        throw new NotFoundError('Bien introuvable.');
      }

      return await exportDataFunction(
        params.entityType,
        propertyIds,
        tenantId,
        {
          // `report-generator` n'applique la période que si les DEUX bornes sont
          // présentes : une seule borne était ignorée en silence (export complet).
          startDate: params.startDate ?? (params.endDate ? new Date(0) : undefined),
          endDate: params.endDate ?? (params.startDate ? new Date('9999-12-31T23:59:59.999Z') : undefined),
          propertyId: params.propertyId
        },
        params.format
      );
    } catch (error) {
      logger.error('Error exporting data:', error);
      throw error;
    }
  }

  /**
   * Get owner preferences (newsletter consent)
   */
  async getPreferences(tenantClientId: string): Promise<{ newsletterConsent: boolean }> {
    const tc = await prisma.tenantClient.findFirst({
      where: { id: tenantClientId },
      select: { newsletterConsent: true }
    });
    if (!tc) throw new Error('Profil non trouvé.');
    return { newsletterConsent: tc.newsletterConsent };
  }

  /**
   * Update owner preferences (newsletter consent)
   */
  async updatePreferences(
    tenantClientId: string,
    data: { newsletterConsent?: boolean }
  ): Promise<{ newsletterConsent: boolean }> {
    const updated = await prisma.tenantClient.update({
      where: { id: tenantClientId },
      data: { ...(data.newsletterConsent != null && { newsletterConsent: data.newsletterConsent }) },
      select: { newsletterConsent: true }
    });
    return { newsletterConsent: updated.newsletterConsent };
  }
}
