import { CashSessionStatus, TreasuryDocumentStatus } from '@prisma/client';

import {
  accountsQuerySchema,
  generalLedgerQuerySchema,
  journalQuerySchema,
  mandantSubledgerQuerySchema,
  mandantTrialBalanceQuerySchema,
  trialBalanceQuerySchema
} from '../../../accounting-exports/schemas';
import {
  accountStatementQuerySchema,
  billingRunListQuerySchema,
  clientsAgingBalanceQuerySchema,
  clientsBalanceQuerySchema,
  printAccountStatementQuerySchema
} from '../../../finance/schemas';
import { listContractorContractsQuerySchema, listContractorsQuerySchema } from '../../../finance/schemas-contractors';
import { listLandLeasesQuerySchema } from '../../../finance/schemas-land-leases';
import { getPartnerStatementQuerySchema, listPartnershipsQuerySchema } from '../../../finance/schemas-partnerships';
import { sitesDashboardQuerySchema } from '../../../finance/schemas-pilotage';
import { listPurchaseOrdersQuerySchema } from '../../../finance/schemas-purchase-orders';
import { listRetentionsQuerySchema, retentionSummaryQuerySchema } from '../../../finance/schemas-retentions';
import { listEmployeesQuerySchema, listSalaryNotesQuerySchema } from '../../../finance/schemas-salaries';
import { listConstructionSitesQuerySchema, validationQueueQuerySchema } from '../../../finance/schemas-sites';
import { listStockCountsQuerySchema } from '../../../finance/schemas-stock-inventaire';
import {
  exportStockMovementsQuerySchema,
  listReceivableInvoicesQuerySchema,
  listStockMovementsQuerySchema
} from '../../../finance/schemas-stock-journal';
import { listStockBalancesQuerySchema } from '../../../finance/schemas-stock-mouvements';
import { listStockAlertsQuerySchema, stockIndicatorsQuerySchema } from '../../../finance/schemas-stock-pilotage';
import { listStockTakersQuerySchema } from '../../../finance/schemas-stock-preneurs';
import { listStockAttachmentsQuerySchema } from '../../../finance/schemas-stock-preuves';
import { listStockItemsQuerySchema, listStockLocationsQuerySchema } from '../../../finance/schemas-stock-referentiel';
import {
  listSupplierPaymentsQuerySchema,
  listSuppliersQuerySchema,
  suppliersBalanceQuerySchema
} from '../../../finance/schemas-suppliers';
import {
  capturesQuerySchema,
  fieldCountsQuerySchema,
  overviewQuerySchema
} from '../../../stock-whatsapp/admin/schemas';
import { bool, date, fromZod, num, oneOf, RouteDescriptions, str } from './types';

const T = 'GET /api/tenants/:tenantId';
const F = `${T}/finance`;
const S = `${F}/stock`;

/** Alias de bornes (periodStart/periodEnd, asOf, skip/take) et `format` d'export : non proposés au modèle. */
const RANGE_ALIASES = ['periodStart', 'periodEnd'] as const;

const TREASURY_SOURCE = ['lib/treasury/service.ts'];

export const FINANCE_DESCRIPTIONS: RouteDescriptions = {
  [`${T}/cash-sessions`]: {
    summary:
      'Sessions de caisse (tous statuts sauf filtre) avec caissier, statut et écart. Sans page ni limit : toutes ; sinon 20 par page (100 max). from/to (AAAA-MM-JJ) portent sur l’ouverture.',
    query: [
      oneOf('status', CashSessionStatus),
      str('cashierUserId'),
      str('treasuryAccountId'),
      date('from'),
      date('to'),
      str('search'),
      bool('hasDifference'),
      num('page'),
      num('limit')
    ],
    source: ['lib/cash-sessions/service.ts']
  },
  [`${T}/cash-sessions/:sessionId`]: {
    summary: "Fiche d'une session de caisse ({sessionId}) : caissier, fond de caisse, mouvements, clôture et écart.",
    query: []
  },
  [`${T}/cash-sessions/current`]: {
    summary:
      "Session de caisse actuellement ouverte par l'utilisateur connecté, ou rien s'il n'a pas de caisse ouverte.",
    query: []
  },

  [`${F}/accounting/accounts`]: {
    summary:
      'Recherche de comptes du plan comptable de l’agence, au choix mouvementés sur la période. 20 résultats par défaut, 50 au plus, sans pagination : préciser la recherche.',
    query: fromZod(accountsQuerySchema, ['format'])
  },
  [`${F}/accounting/general-ledger`]: {
    summary:
      "Grand livre : synthèse par compte sur la période, ou détail des écritures d'un compte si « account » est fourni.",
    query: fromZod(generalLedgerQuerySchema, ['format'])
  },
  [`${F}/accounting/journal`]: {
    summary: 'Journal comptable : écritures de la période, filtrables par code journal, compte ou texte.',
    query: fromZod(journalQuerySchema, ['format'])
  },
  [`${F}/accounting/mandant-subledger`]: {
    summary:
      "Grand livre auxiliaire des mandants (propriétaires) sur la période, ou détail d'un propriétaire si « owner » est fourni.",
    query: fromZod(mandantSubledgerQuerySchema, ['format'])
  },
  [`${F}/accounting/mandant-trial-balance`]: {
    summary: 'Balance auxiliaire des mandants : sommes détenues pour chaque propriétaire à une date donnée.',
    query: fromZod(mandantTrialBalanceQuerySchema, ['format'])
  },
  [`${F}/accounting/meta`]: {
    summary:
      'Repères de la comptabilité : journaux disponibles, dates des première et dernière écritures, années couvertes.',
    query: []
  },
  [`${F}/accounting/trial-balance`]: {
    summary: 'Balance générale des comptes (débits, crédits, soldes) sur la période, filtrable par classe de comptes.',
    query: fromZod(trialBalanceQuerySchema, ['format'])
  },

  [`${F}/accounts/:accountId/statement`]: {
    summary: "Relevé d'un compte de tiers ({accountId}) : solde d'ouverture, mouvements paginés et solde de clôture.",
    query: fromZod(accountStatementQuerySchema, [...RANGE_ALIASES, 'asOf', 'skip', 'take'])
  },
  [`${F}/accounts/:accountId/statement.pdf`]: {
    summary: "PDF imprimable du relevé d'un compte de tiers ({accountId}) sur la période demandée.",
    query: fromZod(printAccountStatementQuerySchema, RANGE_ALIASES)
  },
  [`${F}/agent-commissions`]: {
    summary:
      "Commissions des agents commerciaux sur les honoraires de gestion encaissés d'un mois (period au format AAAA-MM, obligatoire).",
    query: [str('period')],
    source: ['controllers/management-fee-controller.ts']
  },
  [`${F}/billing-runs`]: {
    summary:
      'Toutes les campagnes de facturation des loyers, par mois (plus récentes d’abord), avec leur statut ; filtrable par statut.',
    query: fromZod(billingRunListQuerySchema)
  },
  [`${F}/billing-runs/:runId`]: {
    summary: "Détail d'une campagne de facturation des loyers ({runId}) : période, statut et résultats.",
    query: []
  },
  [`${F}/budget-alerts`]: {
    summary: 'Alertes de dépassement de budget encore ouvertes sur les chantiers.',
    query: []
  },
  [`${F}/cash-vouchers/:voucherId.pdf`]: {
    summary: "PDF d'un bon de caisse (pièce de caisse {voucherId}) : bénéficiaire, montant, motif, chantier et poste.",
    query: []
  },
  [`${F}/clients/balance`]: {
    summary:
      'Balance des locataires : facturé, encaissé sur la période et solde à sa fin (loyers futurs exclus), avec total des soldes. Seuls les comptes mouvementés sur la période figurent.',
    query: fromZod(clientsBalanceQuerySchema, [...RANGE_ALIASES, 'format'])
  },
  [`${F}/clients/balance-agee`]: {
    summary:
      'Balance âgée des locataires : reste dû par ancienneté à la date de référence. Le total inclut le « à échoir » (pas encore en retard) ; avances non affectées à part.',
    query: fromZod(clientsAgingBalanceQuerySchema, [...RANGE_ALIASES, 'asOf'])
  },
  [`${F}/clients/properties`]: {
    summary: 'Biens ayant au moins un bail (identifiant et titre), pour filtrer les balances clients.',
    query: []
  },

  [`${F}/contractor-contracts`]: {
    summary: 'Tous les marchés de tâcherons, avec montant statué ; filtrable par tâcheron ou chantier.',
    query: fromZod(listContractorContractsQuerySchema)
  },
  [`${F}/contractor-contracts/:contractId`]: {
    summary:
      "Fiche d'un marché de tâcheron ({contractId}) : chantier, montant convenu, total des situations et dépassement éventuel.",
    query: []
  },
  [`${F}/contractor-contracts/:contractId/statements`]: {
    summary: 'Situations de travaux facturées sur un marché de tâcheron ({contractId}).',
    query: []
  },
  [`${F}/contractors`]: {
    summary: 'Tous les tâcherons de l’agence (inactifs compris sauf onlyActive) avec leur corps de métier.',
    query: fromZod(listContractorsQuerySchema)
  },
  [`${F}/contractors/:contractorId/payments`]: {
    summary:
      'Règlements saisis pour un tâcheron ({contractorId}), brouillons compris (voir le statut : seuls les validés sont payés).',
    query: []
  },
  [`${F}/cost-categories`]: {
    summary: 'Tous les postes de dépense utilisés pour imputer les coûts des chantiers.',
    query: []
  },

  [`${F}/employees`]: {
    summary: 'Tous les employés (inactifs compris sauf onlyActive) avec leur poste.',
    query: fromZod(listEmployeesQuerySchema)
  },
  [`${F}/employees/:employeeId`]: {
    summary: "Fiche d'un employé ({employeeId}).",
    query: []
  },
  [`${F}/employees/:employeeId/salary-payments`]: {
    summary:
      'Règlements de salaire saisis pour un employé ({employeeId}), brouillons compris (voir le statut : seuls les validés sont payés).',
    query: []
  },
  [`${F}/salary-notes`]: {
    summary:
      'Notes de salaire de tous les employés, brouillons compris (voir le statut), sans filtre de période par défaut ; filtrables par employé, chantier, année et mois.',
    query: fromZod(listSalaryNotesQuerySchema)
  },

  [`${F}/land-leases`]: {
    summary:
      'Tous les baux de terrain (inactifs compris sauf onlyActive) avec chantiers rattachés et solde dû au bailleur.',
    query: fromZod(listLandLeasesQuerySchema)
  },
  [`${F}/land-leases/:landLeaseId`]: {
    summary:
      "Fiche d'un bail de terrain ({landLeaseId}) : terrain, bailleur, loyer annuel et mensuel, poste d’imputation.",
    query: []
  },
  [`${F}/land-leases/:landLeaseId/accruals`]: {
    summary: 'Échéances de loyer constatées (dues) sur un bail de terrain ({landLeaseId}).',
    query: []
  },
  [`${F}/land-leases/:landLeaseId/payments`]: {
    summary:
      'Règlements saisis sur un bail de terrain ({landLeaseId}), brouillons compris (voir le statut : seuls les validés sont payés).',
    query: []
  },

  [`${F}/partnership-shares/:shareId/statement`]: {
    summary: "Relevé d'un associé pour sa part ({shareId}) dans un partenariat, sur une période.",
    query: fromZod(getPartnerStatementQuerySchema)
  },
  [`${F}/partnerships`]: {
    summary: 'Tous les partenariats (inactifs compris sauf onlyActive) avec les parts des associés.',
    query: fromZod(listPartnershipsQuerySchema)
  },
  [`${F}/partnerships/:partnershipId`]: {
    summary: "Fiche d'un partenariat ({partnershipId}) : associés, quotes-parts et part restant à l’entreprise.",
    query: []
  },

  [`${F}/purchase-orders`]: {
    summary:
      'Tous les bons de commande fournisseurs, brouillons et annulés compris sauf filtre de statut ; filtrable par chantier et fournisseur.',
    query: fromZod(listPurchaseOrdersQuerySchema)
  },
  [`${F}/purchase-orders/:orderId`]: {
    summary: "Fiche d'un bon de commande ({orderId}) : fournisseur, chantier, lignes et montants.",
    query: []
  },
  [`${F}/retentions`]: {
    summary:
      'Retenues de garantie, détenues et libérées sauf filtre de statut ; filtrable par chantier, tiers et échéance.',
    query: fromZod(listRetentionsQuerySchema)
  },
  [`${F}/retentions/:retentionId`]: {
    summary: "Fiche d'une retenue de garantie ({retentionId}) : pièce d'origine, taux, montant et libération.",
    query: []
  },
  [`${F}/retentions/summary`]: {
    summary:
      'Totaux des retenues de garantie (agence ou chantier) : détenues, libérées, et détenues dont la date de libération prévue est dépassée.',
    query: fromZod(retentionSummaryQuerySchema)
  },

  [`${F}/site-budgets/:budgetId/amendments`]: {
    summary: 'Avenants apportés à un budget de chantier ({budgetId}).',
    query: []
  },
  [`${F}/sites`]: {
    summary: 'Tous les chantiers de construction (clôturés compris sauf filtre de statut) avec statut et coût réel.',
    query: fromZod(listConstructionSitesQuerySchema)
  },
  [`${F}/sites-progress`]: {
    summary: 'Avancement physique de tous les chantiers, avec la date du dernier relevé.',
    query: []
  },
  [`${F}/sites/:siteId`]: {
    summary: "Fiche d'un chantier ({siteId}) : zone, statut, dates, avancement, coût réel et passage au stock.",
    query: []
  },
  [`${F}/sites/:siteId/budget`]: {
    summary: "Budget validé d'un chantier ({siteId}) par poste de dépense (erreur s'il n'y en a pas).",
    query: []
  },
  [`${F}/sites/:siteId/budget-alert-threshold`]: {
    summary: "Seuil d'alerte budgétaire réglé pour un chantier ({siteId}).",
    query: []
  },
  [`${F}/sites/:siteId/budgets`]: {
    summary: "Toutes les versions du budget d'un chantier ({siteId}), brouillons et validés.",
    query: []
  },
  [`${F}/sites/:siteId/closure-blockers`]: {
    summary: "Éléments qui empêchent encore la clôture d'un chantier ({siteId}).",
    query: []
  },
  [`${F}/sites/:siteId/cost-breakdown`]: {
    summary: "Ventilation du coût d'un chantier ({siteId}), utilisée pour sa clôture et la répartition entre lots.",
    query: []
  },
  [`${F}/sites/:siteId/detail`]: {
    summary:
      "Détail d'un chantier ({siteId}) : coût réel et liste des dépenses imputées (factures, caisse, salaires…).",
    query: []
  },
  [`${F}/sites/:siteId/engagement`]: {
    summary: "Engagements d'un chantier ({siteId}) : montants commandés par bons de commande face au budget.",
    query: []
  },
  [`${F}/sites/:siteId/lots`]: {
    summary: "Lots (biens à vendre ou à louer) issus d'un chantier ({siteId}).",
    query: []
  },
  [`${F}/sites/:siteId/progress`]: {
    summary: "Relevés d'avancement saisis sur un chantier ({siteId}).",
    query: []
  },
  [`${F}/sites/:siteId/stock/reconciliation`]: {
    summary:
      "Rapprochement des matériaux d'un chantier ({siteId}) : reçus, sortis, retournés, rebuts, restant et écarts.",
    query: []
  },
  [`${F}/sites/:siteId/stock/status`]: {
    summary: 'Indique depuis quand le suivi de stock est activé sur un chantier ({siteId}) et son lieu de stockage.',
    query: []
  },
  [`${F}/sites/dashboard`]: {
    summary:
      'Tableau de bord de tous les chantiers : budget validé révisé (vide sinon), montant engagé, coût réel et écart ; onlyOverBudget garde les dépassements.',
    query: fromZod(sitesDashboardQuerySchema)
  },

  [`${S}/alerts`]: {
    summary:
      'Alertes de contrôle du stock (écarts, grosses sorties, réceptions suspectes…), ouvertes et traitées sauf filtre status ; 50 par page, par curseur.',
    query: fromZod(listStockAlertsQuerySchema)
  },
  [`${S}/attachments`]: {
    summary: "Pièces jointes (photos, bons de livraison) d'un mouvement, d'un bon ou d'une ligne d'inventaire.",
    query: fromZod(listStockAttachmentsQuerySchema)
  },
  [`${S}/attachments/:attachmentId/file`]: {
    summary: "Fichier (photo ou document) d'une pièce jointe de stock ({attachmentId}).",
    query: []
  },
  [`${S}/balances`]: {
    summary:
      'État du stock : quantités et valeurs par article et lieu, soldes nuls compris sauf onlyInStock. Valeurs masquées selon les droits et pendant un comptage.',
    query: fromZod(listStockBalancesQuerySchema)
  },
  [`${S}/counts`]: {
    summary:
      'Tous les inventaires (tous statuts sauf filtre) avec lieu, statut et nature ; lignes seulement avec withLines=true.',
    query: fromZod(listStockCountsQuerySchema)
  },
  [`${S}/counts/:countId`]: {
    summary: "Fiche d'un inventaire ({countId}) : lignes comptées, écarts et motifs.",
    query: []
  },
  [`${S}/counts/:countId/report.pdf`]: {
    summary: "PDF du procès-verbal d'un inventaire ({countId}).",
    query: []
  },
  [`${S}/field-context`]: {
    summary: 'Données de saisie terrain : lieux, chantiers, postes, articles, preneurs et factures à réceptionner.',
    query: []
  },
  [`${S}/indicators`]: {
    summary: 'Indicateurs de stock par mois entre « from » et « to » (AAAA-MM, obligatoires), par lieu.',
    query: fromZod(stockIndicatorsQuerySchema)
  },
  [`${S}/items`]: {
    summary:
      'Articles de stock (matériaux), inactifs compris sauf isActive/onlyActive ; 20 par page (100 max) avec total.',
    query: fromZod(listStockItemsQuerySchema)
  },
  [`${S}/items/:itemId`]: {
    summary: "Fiche d'un article de stock ({itemId}).",
    query: []
  },
  [`${S}/locations`]: {
    summary: 'Tous les lieux de stockage (dépôts et chantiers), inactifs compris sauf onlyActive.',
    query: fromZod(listStockLocationsQuerySchema)
  },
  [`${S}/movements`]: {
    summary:
      'Journal des mouvements de stock (entrées, sorties, transferts, ajustements), 50 par page (200 max), par curseur : la première page n’est pas tout le journal.',
    query: fromZod(listStockMovementsQuerySchema)
  },
  [`${S}/movements/authors`]: {
    summary: 'Liste des utilisateurs ayant saisi des mouvements de stock, pour filtrer le journal.',
    query: []
  },
  [`${S}/movements/export.csv`]: {
    summary: 'Export CSV du journal des mouvements de stock, avec les mêmes filtres que la liste.',
    query: fromZod(exportStockMovementsQuerySchema)
  },
  [`${S}/receivable-invoices`]: {
    summary: 'Factures fournisseurs dont la marchandise peut encore être réceptionnée en stock.',
    query: fromZod(listReceivableInvoicesQuerySchema)
  },
  [`${S}/settings`]: {
    summary: 'Réglages du stock : méthode de valorisation et motif de la décision.',
    query: []
  },
  [`${S}/settings/controls`]: {
    summary: 'Réglages des contrôles de stock : seuils qui déclenchent les alertes.',
    query: []
  },
  [`${S}/slips/:slipId`]: {
    summary: "Fiche d'un bon de stock ({slipId}) : mouvements qu'il regroupe.",
    query: []
  },
  [`${S}/slips/:slipId/pdf`]: {
    summary: "PDF imprimable d'un bon de stock ({slipId}).",
    query: []
  },
  [`${S}/supplier-invoices/:invoiceId/receipts`]: {
    summary: 'Réceptions en stock rattachées à une facture fournisseur ({invoiceId}).',
    query: []
  },
  [`${S}/takers`]: {
    summary: 'Preneurs (personnes qui retirent du matériel), actifs seulement par défaut ; onlyActive=false pour tous.',
    query: fromZod(listStockTakersQuerySchema)
  },

  [`${S}/whatsapp/captures`]: {
    summary: 'Photos et messages de comptage reçus par WhatsApp, avec leur résultat de traitement.',
    query: fromZod(capturesQuerySchema)
  },
  [`${S}/whatsapp/captures/:captureId`]: {
    summary: "Détail d'une capture de comptage WhatsApp ({captureId}).",
    query: []
  },
  [`${S}/whatsapp/captures/:captureId/file`]: {
    summary: 'Photo envoyée par WhatsApp pour une capture de comptage ({captureId}).',
    query: []
  },
  [`${S}/whatsapp/counts/:countId/captures`]: {
    summary: 'Captures WhatsApp rattachées à un inventaire ({countId}).',
    query: []
  },
  [`${S}/whatsapp/eligible-members`]: {
    summary: "Membres de l'agence pouvant être inscrits comme chefs de chantier à l'inventaire par WhatsApp.",
    query: []
  },
  [`${S}/whatsapp/eligible-sites`]: {
    summary: "Chantiers pouvant être attribués à une inscription d'inventaire par WhatsApp.",
    query: []
  },
  [`${S}/whatsapp/field-counts`]: {
    summary: 'Comptages terrain saisis par WhatsApp ou sur le web, par article et lieu.',
    query: fromZod(fieldCountsQuerySchema)
  },
  [`${S}/whatsapp/overview`]: {
    summary: "Vue d'ensemble de l'inventaire par WhatsApp : état de la passerelle, quota du mois et mesures.",
    query: fromZod(overviewQuerySchema)
  },

  [`${F}/supplier-invoices/:invoiceId`]: {
    summary: "Fiche d'une facture fournisseur ({invoiceId}) : lignes, montant et imputations sur les chantiers.",
    query: []
  },
  [`${F}/suppliers`]: {
    summary:
      'Fournisseurs avec leur solde, inactifs compris sauf isActive ; 20 par page (100 max) avec total. kind : MATERIALS, SERVICES, MIXED (liste séparée par des virgules).',
    query: [...fromZod(listSuppliersQuerySchema, ['kind']), oneOf('kind', ['MATERIALS', 'SERVICES', 'MIXED'])],
    source: ['lib/finance/schemas-suppliers.ts']
  },
  [`${F}/suppliers/:supplierId`]: {
    summary: "Fiche d'un fournisseur ({supplierId}) avec coordonnées et solde.",
    query: []
  },
  [`${F}/suppliers/:supplierId/invoices`]: {
    summary:
      'Toutes les factures d’un fournisseur ({supplierId}), brouillons et annulées comprises (voir le statut) ; reste à payer seulement sur les validées.',
    query: []
  },
  [`${F}/suppliers/:supplierId/payments`]: {
    summary:
      'Règlements d’un fournisseur ({supplierId}), brouillons et annulés compris (voir le statut : seuls les validés comptent), avec factures soldées, mode et compte.',
    query: fromZod(listSupplierPaymentsQuerySchema)
  },
  [`${F}/suppliers/balance`]: {
    summary:
      'Balance fournisseurs : facturé et réglé sur la période (brouillons et annulés exclus), reste dû = solde actuel. Seuls les fournisseurs mouvementés sur la période figurent.',
    query: fromZod(suppliersBalanceQuerySchema, RANGE_ALIASES)
  },
  [`${F}/validation-queue`]: {
    summary:
      'Brouillons en attente de validation : factures et règlements fournisseurs, bons de caisse (pas les salaires, tâcherons ni baux de terrain).',
    query: fromZod(validationQueueQuerySchema)
  },

  [`${T}/treasury/accounts`]: {
    summary:
      'Tous les comptes de trésorerie (caisses, banques, mobile money), inactifs compris, avec leur solde actuel ; pas de total global.',
    query: []
  },
  [`${T}/treasury/fundings`]: {
    summary:
      'Approvisionnements de trésorerie, annulés compris sauf status=VALIDATED. Dates AAAA-MM-JJ. Sans page ni limit : tous ; sinon 20 par page.',
    query: [
      date('from'),
      date('to'),
      str('accountId'),
      oneOf('status', TreasuryDocumentStatus),
      num('page'),
      num('limit')
    ],
    source: ['lib/treasury/funding.ts']
  },
  [`${T}/treasury/tax-remittances`]: {
    summary:
      'Reversements au fisc des retenues à la source, annulés compris sauf status=VALIDATED. Sans page ni limit : tous ; sinon 20 par page.',
    query: [
      date('from'),
      date('to'),
      oneOf('status', TreasuryDocumentStatus),
      str('treasuryAccountId'),
      str('search'),
      num('page'),
      num('limit')
    ],
    source: TREASURY_SOURCE
  },
  [`${T}/treasury/transfers`]: {
    summary:
      'Virements internes entre comptes de trésorerie, annulés compris sauf status=VALIDATED. Sans page ni limit : tous ; sinon 20 par page.',
    query: [
      date('from'),
      date('to'),
      str('accountId'),
      oneOf('status', TreasuryDocumentStatus),
      str('search'),
      num('minAmount'),
      num('maxAmount'),
      num('page'),
      num('limit')
    ],
    source: TREASURY_SOURCE
  },
  [`${T}/treasury/withholding`]: {
    summary:
      'Retenue à la source, toutes périodes : collecté, déjà reversé (versements annulés exclus) et restant dû au fisc.',
    query: []
  }
};
