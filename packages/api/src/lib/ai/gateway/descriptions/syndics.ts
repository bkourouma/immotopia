import {
  MeetingStatus,
  MeetingType,
  NewsletterCampaignStatus,
  NewsletterSubscriberStatus,
  OnlineCheckoutStatus,
  SyndicCheckoutOrigin
} from '@prisma/client';
import { myNotificationsQuerySchema } from '../../../notifications/schemas';
import { monthlyTrackingQuerySchema } from '../../../syndics/charge-allocation-schemas';
import { scheduleRunsQuerySchema } from '../../../syndics/charge-schedule-schemas';
import { listDeclarationsQuerySchema } from '../../../syndics/declared-payment/request-schemas';
import { fundMovementsQuerySchema, listProviderInvoicesQuerySchema } from '../../../syndics/provider-invoice-schemas';
import {
  budgetListQuerySchema,
  chargeCallBatchListQuerySchema,
  chargeCallListQuerySchema,
  incidentListQuerySchema,
  latePenaltyListQuerySchema,
  meetingsListQuerySchema,
  ownerAccountStatementQuerySchema,
  ownerAccountTransactionListQuerySchema,
  paginationQuerySchema,
  paymentReminderListQuerySchema,
  paymentScheduleListQuerySchema,
  profileLotFilterQuerySchema,
  syndicLotsQuerySchema
} from '../../../syndics/schemas';
import { bool, date, fromZod, num, oneOf, str, type RouteDescriptions } from './types';

const T = 'GET /api/tenants/:tenantId';
const S = `${T}/syndics/:syndicId`;

const NEWSLETTER_SOURCE = ['controllers/newsletter-controller.ts', 'utils/pagination-helper.ts'];
const RECEIPT_SOURCE = ['lib/syndics/charge-receipt-schemas.ts'];
const ACCOUNTING_SOURCE = ['lib/syndics/accounting-reads.ts'];

// Recherche serveur paginée : `page`/`limit` sont lus à part par parsePagination.
const paged = [num('page'), num('limit')];

const receiptListParams = [
  str('contactId'),
  str('budgetId'),
  oneOf('kind', ['RECEIPT', 'QUITTANCE']),
  date('from'),
  date('to'),
  str('search'),
  bool('backfilled'),
  ...paged
];

export const SYNDIC_DESCRIPTIONS: RouteDescriptions = {
  [`${T}/email-notifications`]: {
    summary:
      'Réglages des notifications par e-mail de l’agence : chaque type, son activation et les surcharges d’objet et de corps.',
    query: []
  },
  [`${T}/newsletter/campaigns`]: {
    summary: 'Liste paginée des campagnes de newsletter (e-mailing) de l’agence, avec leur statut et leur liste visée.',
    query: [
      oneOf('status', NewsletterCampaignStatus),
      str('search'),
      str('listId'),
      date('from'),
      date('to'),
      ...paged
    ],
    source: NEWSLETTER_SOURCE
  },
  [`${T}/newsletter/campaigns/:campaignId`]: {
    summary:
      'Fiche d’une campagne de newsletter ({campaignId}) : contenu, liste visée et compteurs d’envois, d’échecs, d’ouvertures et de désinscriptions.',
    query: []
  },
  [`${T}/newsletter/campaigns/:campaignId/preview`]: {
    summary: 'Aperçu (objet et HTML avec variables d’exemple) de la campagne de newsletter {campaignId}.',
    query: []
  },
  [`${T}/newsletter/campaigns/:campaignId/recipients`]: {
    summary:
      'Liste paginée des destinataires de la campagne {campaignId} : e-mail, statut d’envoi, date d’envoi, d’ouverture et motif d’échec.',
    query: paged,
    source: NEWSLETTER_SOURCE
  },
  [`${T}/newsletter/lists`]: {
    summary: 'Listes de diffusion de la newsletter de l’agence avec leurs effectifs d’abonnés.',
    query: []
  },
  [`${T}/newsletter/lists/:listId`]: {
    summary: 'Fiche d’une liste de diffusion ({listId}).',
    query: []
  },
  [`${T}/newsletter/lists/:listId/export`]: {
    summary: 'Export CSV des abonnés de la liste de diffusion {listId} (e-mail, nom, statut et dates).',
    query: []
  },
  [`${T}/newsletter/lists/:listId/subscribers`]: {
    summary: 'Liste paginée des abonnés de la liste de diffusion {listId} (e-mail, nom, statut d’inscription).',
    query: [oneOf('status', NewsletterSubscriberStatus), str('search'), ...paged],
    source: NEWSLETTER_SOURCE
  },
  [`${T}/newsletter/templates`]: {
    summary: 'Liste des modèles HTML de newsletter de l’agence, triés par nom.',
    query: [str('search')],
    source: NEWSLETTER_SOURCE
  },
  [`${T}/newsletter/templates/:templateId`]: {
    summary: 'Fiche d’un modèle de newsletter ({templateId}) avec son HTML.',
    query: []
  },
  [`${T}/notifications`]: {
    summary:
      'Liste paginée des notifications de l’utilisateur connecté dans l’agence, filtrable par non lues, texte et période.',
    query: fromZod(myNotificationsQuerySchema)
  },
  [`${T}/notifications/unread-count`]: {
    summary: 'Nombre de notifications non lues de l’utilisateur connecté.',
    query: []
  },
  [`${T}/syndic-mandating-agencies`]: {
    summary: 'Liste des agences mandantes du cabinet de syndic, avec le nombre de copropriétés rattachées à chacune.',
    query: []
  },
  [`${T}/syndic-mandating-agencies/:agencyId`]: {
    summary: 'Fiche d’une agence mandante ({agencyId}) et les copropriétés qu’elle confie.',
    query: []
  },
  [`${T}/syndic-mandating-agencies/:agencyId/images/:kind`]: {
    summary:
      'Fichier image de l’agence mandante {agencyId} ; {kind} vaut logo, signature ou stamp (cachet) pour les documents.',
    query: []
  },
  [`${T}/syndics`]: {
    summary: 'Copropriétés (syndicats) gérées, sauf celles en liquidation ; 20 par page (100 max) avec total.',
    query: fromZod(paginationQuerySchema)
  },
  [`${T}/syndics/:syndicId`]: {
    summary: 'Fiche de la copropriété {syndicId} avec ses lots, leurs copropriétaires actuels et les statistiques.',
    query: []
  },
  [`${S}/assemblees`]: {
    summary:
      'Assemblées générales, tous statuts sauf filtre, 20 par page. status et type : liste séparée par des virgules ; from/to : AAAA-MM-JJ. paginated=true ajoute le total.',
    query: [
      ...fromZod(meetingsListQuerySchema, ['status', 'type', 'from', 'to']),
      oneOf('status', MeetingStatus),
      oneOf('type', MeetingType),
      date('from'),
      date('to')
    ],
    source: ['lib/syndics/schemas.ts']
  },
  [`${S}/assemblees/:meetingId`]: {
    summary:
      'Fiche de l’assemblée générale {meetingId} (ordre du jour, résolutions) avec l’état d’envoi de la convocation.',
    query: []
  },
  [`${S}/assemblees/:meetingId/direct`]: {
    summary:
      'Console de l’assemblée {meetingId} en direct : présences des lots, résolutions et votes, pour le gestionnaire.',
    query: []
  },
  [`${S}/assemblees/:meetingId/enregistrements`]: {
    summary: 'Liste des enregistrements vidéo de la visio de l’assemblée générale {meetingId}.',
    query: []
  },
  [`${S}/assemblees/:meetingId/lots/:lotId/convocation.docx`]: {
    summary: 'Convocation Word du copropriétaire du lot {lotId} à l’assemblée générale {meetingId}, avec pouvoir.',
    query: [date('dateLimitePouvoir')],
    source: ['lib/syndics/word-documents.ts']
  },
  [`${S}/assemblees/:meetingId/participants`]: {
    summary:
      'Participants de l’assemblée {meetingId} : copropriétaires et mandataires, leurs lots et leurs liens d’accès actifs.',
    query: []
  },
  [`${S}/assemblees/:meetingId/pouvoirs`]: {
    summary: 'Liste des pouvoirs (procurations mandant vers mandataire) de l’assemblée générale {meetingId}.',
    query: []
  },
  [`${S}/assemblees/:meetingId/visio`]: {
    summary: 'État de la visioconférence intégrée de l’assemblée {meetingId}, vu par le gestionnaire.',
    query: []
  },
  [`${S}/bareme-types-lots`]: {
    summary: 'Barème de charges par type de lot (appartement, parking, commerce…) de la copropriété.',
    query: []
  },
  [`${S}/budgets`]: {
    summary:
      'Tous les budgets prévisionnels de la copropriété, brouillons compris, tous exercices sauf fiscalYear ; statut à vérifier.',
    query: fromZod(budgetListQuerySchema)
  },
  [`${S}/charges`]: {
    summary:
      'Appels de charges (20 par page, toutes périodes) ; summary couvre tout le filtre : nombre, montant appelé, en attente, en retard (pas de total réglé). status : liste à virgules.',
    query: [...fromZod(chargeCallListQuerySchema), ...paged],
    source: ['controllers/syndic-controller.ts', 'utils/pagination-helper.ts']
  },
  [`${S}/charges/:chargeId`]: {
    summary: 'Détail de l’appel de charges {chargeId} de la copropriété.',
    query: []
  },
  [`${S}/charges/:chargeId/avis`]: {
    summary: 'PDF de l’avis d’appel de charges {chargeId} à remettre au copropriétaire.',
    query: []
  },
  [`${S}/charges/:chargeId/avis.docx`]: {
    summary: 'Version Word de l’avis d’appel de charges {chargeId}.',
    query: []
  },
  [`${S}/charges/:chargeId/liens-paiement`]: {
    summary:
      'Liens de paiement en ligne émis pour l’appel de charges {chargeId} : dates, statut, consultations et dernier paiement.',
    query: []
  },
  [`${S}/charges/batch`]: {
    summary:
      'Tous les lots d’appels de charges (émissions groupées), brouillons compris, par statut ou période exacte.',
    query: fromZod(chargeCallBatchListQuerySchema)
  },
  [`${S}/comptabilite/balance`]: {
    summary: 'Balance comptable du syndicat : débits, crédits et soldes par compte sur la période.',
    query: [date('from'), date('to'), num('accountClass'), bool('hideZero'), str('search')],
    source: ACCOUNTING_SOURCE
  },
  [`${S}/comptabilite/comptes`]: {
    summary: 'Plan comptable de la copropriété (comptes du syndicat), recherche par texte ou classe.',
    query: [bool('onlyActive'), str('search'), num('accountClass'), num('limit')],
    source: ACCOUNTING_SOURCE
  },
  [`${S}/comptabilite/ecritures`]: {
    summary: 'Liste paginée des écritures comptables du syndicat avec leurs lignes, verrouillées ou non.',
    query: [
      ...paged,
      str('journalId'),
      str('accountId'),
      str('search'),
      oneOf('status', ['locked', 'open']),
      date('from'),
      date('to')
    ],
    source: ACCOUNTING_SOURCE
  },
  [`${S}/comptabilite/grand-livre`]: {
    summary:
      'Grand livre d’un compte du syndicat (accountId obligatoire) : mouvements et soldes sur la période, paginés.',
    query: [str('accountId'), date('from'), date('to'), str('search'), ...paged],
    source: ACCOUNTING_SOURCE
  },
  [`${S}/comptabilite/journaux`]: {
    summary: 'Liste des journaux comptables de la copropriété, éventuellement pour un exercice.',
    query: [num('fiscalYear')],
    source: ['controllers/syndic-controller.ts']
  },
  [`${S}/contrats`]: {
    summary:
      'Seulement les contrats de maintenance liés à la copropriété par un rattachement ; tous les contrats de la copropriété sont rendus par « prestataires ».',
    query: []
  },
  [`${S}/contrats/:contractId`]: {
    summary: 'Fiche du contrat prestataire {contractId} de la copropriété.',
    query: []
  },
  [`${S}/documents`]: {
    summary: 'Liste des documents de la copropriété (règlement, PV d’assemblée, diagnostics, assurance, budget).',
    query: [oneOf('type', ['REGULATION', 'GENERAL_MEETING_MINUTES', 'DIAGNOSTIC', 'INSURANCE', 'BUDGET', 'OTHER'])],
    source: ['controllers/syndic-controller.ts']
  },
  [`${S}/documents/:documentId/fichier`]: {
    summary: 'Téléchargement du fichier du document {documentId} de la copropriété.',
    query: []
  },
  [`${S}/echeanciers`]: {
    summary:
      'Échéanciers de paiement, tous statuts sauf filtre (ACTIVE, COMPLETED, DEFAULTED, liste à virgules) ; 20 par page avec total.',
    query: [...fromZod(paymentScheduleListQuerySchema), ...paged],
    source: ['controllers/syndic-controller.ts', 'utils/pagination-helper.ts']
  },
  [`${S}/factures-prestataires`]: {
    summary:
      'Factures de prestataires, annulées comprises sauf filtre status (liste à virgules) ; from/to AAAA-MM-JJ sur la date de facture ; 20 par page avec total.',
    query: fromZod(listProviderInvoicesQuerySchema)
  },
  [`${S}/factures-prestataires/:invoiceId`]: {
    summary: 'Fiche de la facture prestataire {invoiceId} de la copropriété.',
    query: []
  },
  [`${S}/factures-prestataires/:invoiceId/fichier`]: {
    summary: 'Téléchargement de la pièce jointe de la facture prestataire {invoiceId}.',
    query: []
  },
  [`${S}/finances`]: {
    summary:
      'Synthèse financière, tous exercices : soldes des fonds, totaux appelés, réglés, restant dus, en retard, et avances non affectées.',
    query: []
  },
  [`${S}/fonds`]: {
    summary: 'Liste des fonds financiers de la copropriété (trésorerie, travaux…) et leurs soldes.',
    query: []
  },
  [`${S}/fonds/:fundId/mouvements`]: {
    summary: 'Mouvements paginés du fonds {fundId} de la copropriété.',
    query: fromZod(fundMovementsQuerySchema)
  },
  [`${S}/incidents`]: {
    summary: 'Tous les incidents signalés dans la copropriété, clos compris sauf filtre de statut.',
    query: fromZod(incidentListQuerySchema)
  },
  [`${S}/logo`]: {
    summary: 'Image du logo de la copropriété utilisée sur ses documents.',
    query: []
  },
  [`${S}/lots`]: {
    summary:
      'Tous les lots de la copropriété (tantièmes, copropriétaires actuels, accès au portail) ; avec limit (50 max), liste tronquée sans pagination.',
    query: fromZod(syndicLotsQuerySchema)
  },
  [`${S}/lots/:lotId/appels-ouverts`]: {
    summary: 'Appels de charges non soldés du lot {lotId} : montant, réglé, reste dû et échéance de chacun.',
    query: []
  },
  [`${S}/lots/:lotId/avance`]: {
    summary: 'Avance (trop-perçu non encore affecté) disponible sur le lot {lotId}.',
    query: []
  },
  [`${S}/lots/:lotId/compte`]: {
    summary: 'Compte copropriétaire du lot {lotId} : solde et informations du titulaire.',
    query: []
  },
  [`${S}/lots/:lotId/compte/releve`]: {
    summary: 'Relevé de compte PDF du lot {lotId} : solde d’ouverture, mouvements et solde de clôture sur la période.',
    query: fromZod(ownerAccountStatementQuerySchema)
  },
  [`${S}/lots/:lotId/compte/transactions`]: {
    summary: 'Transactions paginées du compte du lot {lotId} : appels, paiements, pénalités, remises et ajustements.',
    query: [...fromZod(ownerAccountTransactionListQuerySchema), ...paged],
    source: ['controllers/syndic-controller.ts', 'utils/pagination-helper.ts']
  },
  [`${S}/lots/:lotId/quittances`]: {
    summary: 'Quittances et reçus de paiement de charges du lot {lotId}, paginés.',
    query: receiptListParams,
    source: RECEIPT_SOURCE
  },
  [`${S}/paiements`]: {
    summary:
      'Une ligne par affectation d’un paiement à un appel (avances non affectées exclues), 20 par page ; total = nombre de lignes, pas une somme. paidFrom/paidTo : dates.',
    query: [
      ...paged,
      str('search'),
      str('method'),
      date('paidFrom'),
      date('paidTo'),
      num('amountMin'),
      num('amountMax'),
      oneOf('sort', ['paidAt:asc', 'paidAt:desc', 'amount:asc', 'amount:desc'])
    ],
    source: ['controllers/syndic-payment-read-controller.ts']
  },
  [`${S}/paiements-declares`]: {
    summary:
      'Paiements déclarés par les copropriétaires : par défaut seulement ceux en attente (PENDING) ; status=ALL pour tous ; 20 par page.',
    query: fromZod(listDeclarationsQuerySchema)
  },
  [`${S}/paiements-declares/:declarationId`]: {
    summary: 'Détail du paiement déclaré {declarationId} : déclarant, montant, référence et décision.',
    query: []
  },
  [`${S}/paiements-en-ligne`]: {
    summary:
      'Paiements en ligne de charges, tous statuts sauf filtre, 20 par page avec total ; compteurs par statut sur toute la copropriété.',
    query: [
      oneOf('status', OnlineCheckoutStatus),
      oneOf('origin', SyndicCheckoutOrigin),
      str('lotId'),
      date('from'),
      date('to'),
      str('search'),
      ...paged
    ],
    source: ['controllers/syndic-online-payment-controller.ts']
  },
  [`${S}/penalites`]: {
    summary: 'Pénalités de retard, remisées comprises sauf filtre waived ; 20 par page avec total.',
    query: [...fromZod(latePenaltyListQuerySchema), ...paged],
    source: ['controllers/syndic-controller.ts', 'utils/pagination-helper.ts']
  },
  [`${S}/prestataires`]: {
    summary:
      'Prestataires de l’agence avec leurs contrats sur la copropriété, les contrats et les équipements communs.',
    query: []
  },
  [`${S}/prestataires/soldes`]: {
    summary:
      'Soldes par prestataire de la copropriété : facturé, réglé, restant dû et part échue ; factures annulées exclues, toutes périodes.',
    query: []
  },
  [`${S}/profils/locataires`]: {
    summary: 'Profils des locataires des lots, anciens compris, éventuellement pour un seul lot.',
    query: fromZod(profileLotFilterQuerySchema)
  },
  [`${S}/profils/proprietaires`]: {
    summary:
      'Profils des copropriétaires (lot, quote-part), anciens compris, et lots dont les parts actuelles font moins de 100 %.',
    query: fromZod(profileLotFilterQuerySchema)
  },
  [`${S}/programmations`]: {
    summary: 'Liste des programmations d’appels de charges récurrents de la copropriété.',
    query: []
  },
  [`${S}/programmations/:scheduleId`]: {
    summary: 'Fiche de la programmation d’appels de charges {scheduleId}.',
    query: []
  },
  [`${S}/programmations/:scheduleId/apercu`]: {
    summary: 'Aperçu des trois prochaines périodes que la programmation {scheduleId} émettra, sans rien créer.',
    query: []
  },
  [`${S}/programmations/:scheduleId/executions`]: {
    summary: 'Historique des exécutions de la programmation d’appels de charges {scheduleId}.',
    query: fromZod(scheduleRunsQuerySchema)
  },
  [`${S}/quittances`]: {
    summary:
      'Quittances et reçus de paiement de charges de la copropriété (les deux sauf filtre kind), 20 par page avec total.',
    query: [str('lotId'), ...receiptListParams],
    source: RECEIPT_SOURCE
  },
  [`${S}/quittances/:receiptId/fichier`]: {
    summary: 'PDF de la quittance ou du reçu de charges {receiptId} (copie traduite en arabe sur demande).',
    query: [oneOf('translation', ['ar'])],
    source: ['controllers/syndic-receipts-controller.ts']
  },
  [`${S}/quittances/:receiptId/fichier.docx`]: {
    summary: 'Version Word de la quittance ou du reçu de charges {receiptId}.',
    query: []
  },
  [`${S}/quittances/impression`]: {
    summary:
      'PDF d’impression groupée des quittances ou reçus entre deux dates (from et to obligatoires), en grille par page.',
    query: [
      date('from'),
      date('to'),
      oneOf('kind', ['QUITTANCE', 'RECEIPT', 'ALL']),
      str('lotId'),
      str('contactId'),
      num('cols'),
      num('rows')
    ],
    source: RECEIPT_SOURCE
  },
  [`${S}/relances`]: {
    summary:
      'Relances de paiement enregistrées, échecs compris (status, channel : listes à virgules) ; 20 par page avec total.',
    query: [...fromZod(paymentReminderListQuerySchema), ...paged],
    source: ['controllers/syndic-controller.ts', 'utils/pagination-helper.ts']
  },
  [`${S}/relances/batch/preview`]: {
    summary:
      'Aperçu d’une relance groupée : appels en retard éligibles et exclus avec leurs totaux, sans rien envoyer.',
    query: []
  },
  [`${S}/retards`]: {
    summary:
      'Tous les appels de charges échus non soldés (avec lot, copropriétaire, relances) et totaux : nombre d’appels, de lots et montant dû.',
    query: []
  },
  [`${S}/suivi-mensuel`]: {
    summary:
      'Suivi mois par mois des appels et règlements de charges par lot ; année en cours (ou celle du budget) par défaut.',
    query: fromZod(monthlyTrackingQuerySchema)
  },
  [`${T}/whatsapp-notifications`]: {
    summary: 'Réglages des notifications WhatsApp de l’agence : chaque type, son activation et le texte surchargé.',
    query: []
  }
};
