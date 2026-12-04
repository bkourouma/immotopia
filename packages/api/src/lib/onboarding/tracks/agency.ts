/**
 * Parcours « Gestion locative » (pack Agence) de l'assistant de démarrage (spec 051,
 * proposition §4) : le bloc commun « Mon agence » (12 points) puis quatre étapes métier
 * (36 + 30 + 17 + 5). Lecture seule : chaque détection est un `findFirst` léger qui nomme
 * l'agence (`tenantId`, ou `tenant_id` sur les modèles de la gestion locative et des
 * modèles de documents). Détection par existence (H4) : « fait » dès le premier élément
 * créé par l'agence, jamais sur une donnée posée d'office à l'ouverture de l'agence.
 * Modèle de document, paiement en ligne, prélèvement et contact CRM suivent les règles
 * communes de `shared-detections.ts`.
 */
import { t } from '../../../i18n';
import { exists, tenantHref } from '../context';
import {
  hasCrmContact,
  hasCustomDocumentTemplate,
  hasDirectDebitSetup,
  hasLiveAgencyGateway
} from '../shared-detections';
import type {
  OnboardingContext,
  OnboardingObjectiveDefinition,
  OnboardingStageDefinition,
  OnboardingTrackDefinition
} from '../types';
import { agencyCommonStage } from './common';

/** Clé de mémo du dernier bail : détection « premier bail » et liens vers sa fiche. */
export const LATEST_LEASE_MEMO_KEY = 'locatif.bail.dernier';
/** Clé de mémo du bien de client à mettre sous mandat : lien vers l'onglet « Mandat de gestion ». */
export const MANDATE_PROPERTY_MEMO_KEY = 'locatif.bien.sous-mandat';
/** Clé de mémo du bien à publier : lien vers sa page de modification (publication). */
export const PUBLISH_PROPERTY_MEMO_KEY = 'locatif.bien.a-publier';

/** Encaissements réellement reçus, même remboursés ensuite. */
const RECEIVED_PAYMENT_STATUSES = ['SUCCESS', 'PARTIALLY_REFUNDED', 'REFUNDED'] as const;
/** Bail qui a été activé (signé ou mis en vigueur), même suspendu ou terminé depuis. */
const ACTIVATED_LEASE_STATUSES = ['ACTIVE', 'SUSPENDED', 'ENDED'] as const;

const ID_ONLY = { id: true } as const;

type Detect = (ctx: OnboardingContext) => Promise<boolean>;

// ------------------------------------------------------------------ lectures partagées

function loadLatestLease(ctx: OnboardingContext): Promise<{ id: string } | null> {
  return ctx.memo(LATEST_LEASE_MEMO_KEY, () =>
    ctx.db.rentalLease.findFirst({
      where: { tenant_id: ctx.tenantId },
      orderBy: { created_at: 'desc' },
      select: ID_ONLY
    })
  );
}

/**
 * Le bien de client à ouvrir pour créer un mandat : de préférence le plus récent SANS mandat
 * (même révoqué), sinon le plus récent. Seuls les biens de client portent l'onglet « Mandat de gestion ».
 */
function loadMandateProperty(ctx: OnboardingContext): Promise<{ id: string } | null> {
  return ctx.memo(MANDATE_PROPERTY_MEMO_KEY, async () => {
    const where = { tenantId: ctx.tenantId, ownershipType: 'CLIENT' as const };
    const withoutMandate = await ctx.db.property.findFirst({
      where: { ...where, mandates: { none: {} } },
      orderBy: { createdAt: 'desc' },
      select: ID_ONLY
    });
    if (withoutMandate) return withoutMandate;
    return ctx.db.property.findFirst({ where, orderBy: { createdAt: 'desc' }, select: ID_ONLY });
  });
}

/** Le bien le plus récent non publié (sinon le plus récent) : la publication se règle dans sa modification. */
function loadPropertyToPublish(ctx: OnboardingContext): Promise<{ id: string } | null> {
  return ctx.memo(PUBLISH_PROPERTY_MEMO_KEY, async () => {
    const where = { tenantId: ctx.tenantId };
    const unpublished = await ctx.db.property.findFirst({
      where: { ...where, isPublished: false },
      orderBy: { createdAt: 'desc' },
      select: ID_ONLY
    });
    if (unpublished) return unpublished;
    return ctx.db.property.findFirst({ where, orderBy: { createdAt: 'desc' }, select: ID_ONLY });
  });
}

/** Lien vers un onglet de la fiche du dernier bail, sinon vers la liste des baux. */
function leaseTabHref(tab: string | null): (ctx: OnboardingContext) => Promise<string> {
  return async ctx => {
    const lease = await loadLatestLease(ctx);
    if (!lease) return tenantHref(ctx, '/rental/leases');
    const path = `/rental/leases/${encodeURIComponent(lease.id)}`;
    return tenantHref(ctx, tab ? `${path}?onglet=${tab}` : path);
  };
}

async function mandateHref(ctx: OnboardingContext): Promise<string> {
  const property = await loadMandateProperty(ctx);
  if (!property) return tenantHref(ctx, '/properties');
  return tenantHref(ctx, `/properties/${encodeURIComponent(property.id)}?onglet=mandat`);
}

async function publishHref(ctx: OnboardingContext): Promise<string> {
  const property = await loadPropertyToPublish(ctx);
  if (!property) return tenantHref(ctx, '/properties');
  return tenantHref(ctx, `/properties/${encodeURIComponent(property.id)}/edit`);
}

/** Lien fixe dans l'espace de l'agence. */
const linkTo =
  (path: string) =>
  (ctx: OnboardingContext): string =>
    tenantHref(ctx, path);

// ------------------------------------------------------------------ détections : portefeuille

const hasProperty: Detect = ctx =>
  exists(ctx.db.property.findFirst({ where: { tenantId: ctx.tenantId }, select: ID_ONLY }));

const hasPublishedProperty: Detect = ctx =>
  exists(ctx.db.property.findFirst({ where: { tenantId: ctx.tenantId, isPublished: true }, select: ID_ONLY }));

/** Mandat créé, même révoqué depuis (H4 : le premier élément suffit). */
const hasMandate: Detect = ctx =>
  exists(ctx.db.propertyMandate.findFirst({ where: { tenantId: ctx.tenantId }, select: ID_ONLY }));

/** Client de l'agence du type donné, ou contact CRM portant le rôle actif équivalent. */
function clientOrRole(clientType: 'OWNER' | 'RENTER', role: 'PROPRIETAIRE' | 'LOCATAIRE'): Detect {
  return async ctx => {
    const { tenantId } = ctx;
    const client = await exists(ctx.db.tenantClient.findFirst({ where: { tenantId, clientType }, select: ID_ONLY }));
    if (client) return true;
    return exists(ctx.db.crmContactRole.findFirst({ where: { tenantId, role, active: true }, select: ID_ONLY }));
  };
}

/**
 * Honoraires fixés pour un propriétaire, ou taux / forfait par défaut de l'agence. La ligne
 * des paramètres financiers est créée d'office, sans taux ni forfait : elle ne compte pas seule.
 */
const hasManagementFees: Detect = async ctx => {
  const { tenantId } = ctx;
  const feeSet = [{ managementFeeRate: { not: null } }, { managementFeeFixedAmount: { not: null } }];
  const ownerTerms = await exists(
    ctx.db.ownerManagementTerms.findFirst({ where: { tenantId, OR: feeSet }, select: ID_ONLY })
  );
  if (ownerTerms) return true;
  return exists(ctx.db.agencyFinanceSettings.findFirst({ where: { tenantId, OR: feeSet }, select: ID_ONLY }));
};

// ------------------------------------------------------------------ détections : baux

const hasLease: Detect = async ctx => (await loadLatestLease(ctx)) != null;

const hasActivatedLease: Detect = ctx =>
  exists(
    ctx.db.rentalLease.findFirst({
      where: {
        tenant_id: ctx.tenantId,
        OR: [{ status: { in: [...ACTIVATED_LEASE_STATUSES] } }, { signed_at: { not: null } }]
      },
      select: ID_ONLY
    })
  );

const hasCollectedDeposit: Detect = ctx =>
  exists(
    ctx.db.rentalSecurityDeposit.findFirst({
      where: { tenant_id: ctx.tenantId, collected_amount: { gt: 0 } },
      select: ID_ONLY
    })
  );

const hasFinalizedEntryInspection: Detect = ctx =>
  exists(
    ctx.db.leaseInspection.findFirst({
      where: { tenantId: ctx.tenantId, type: 'ENTRY', status: 'FINALIZED' },
      select: ID_ONLY
    })
  );

// ------------------------------------------------------------------ détections : encaissements

const hasIssuedInstallment: Detect = ctx =>
  exists(
    ctx.db.rentalInstallment.findFirst({
      where: { tenant_id: ctx.tenantId, status: { not: 'DRAFT' } },
      select: ID_ONLY
    })
  );

const hasReceivedPayment: Detect = ctx =>
  exists(
    ctx.db.rentalPayment.findFirst({
      where: { tenant_id: ctx.tenantId, status: { in: [...RECEIVED_PAYMENT_STATUSES] } },
      select: ID_ONLY
    })
  );

/** Reversement validé (un reversement annulé ne compte pas). */
const hasOwnerPayout: Detect = ctx =>
  exists(ctx.db.ownerPayout.findFirst({ where: { tenantId: ctx.tenantId, status: 'VALIDATED' }, select: ID_ONLY }));

const hasOwnerStatement: Detect = ctx =>
  exists(ctx.db.ownerStatement.findFirst({ where: { tenantId: ctx.tenantId }, select: ID_ONLY }));

// ------------------------------------------------------------------ détections : en ligne et portails

/**
 * Lien : paramètres de l'agence (carte « Portail propriétaire », seul écran du portail côté agence).
 * Le portail propriétaire n'a pas d'interrupteur dans l'application : tout propriétaire
 * client reçoit un compte. Il est « ouvert » quand un propriétaire s'y est connecté (ou que
 * le témoin `ownerPortalEnabled` est posé) ; un collaborateur de l'agence, aussi
 * propriétaire, ne compte pas.
 */
const hasOpenedOwnerPortal: Detect = ctx => {
  const { tenantId } = ctx;
  return exists(
    ctx.db.tenantClient.findFirst({
      where: {
        tenantId,
        clientType: 'OWNER',
        OR: [
          { ownerPortalEnabled: true },
          { user: { lastLoginAt: { not: null }, memberships: { none: { tenantId } } } }
        ]
      },
      select: ID_ONLY
    })
  );
};

const hasSentSignatureRequest: Detect = ctx =>
  exists(
    ctx.db.signatureRequest.findFirst({ where: { tenantId: ctx.tenantId, status: { not: 'DRAFT' } }, select: ID_ONLY })
  );

// ------------------------------------------------------------------ étapes

const portfolioObjectives: OnboardingObjectiveDefinition[] = [
  {
    key: 'locatif.bien.cree',
    label: () => t('Enregistrer le premier bien'),
    description: () => t('Chaque bien géré est le point de départ de ses baux, de ses loyers et de ses documents.'),
    points: 10,
    detect: hasProperty,
    href: linkTo('/properties/new')
  },
  {
    key: 'locatif.proprietaire.enregistre',
    label: () => t('Enregistrer un propriétaire'),
    description: () => t('Le propriétaire reçoit ses relevés de gérance et les loyers qui lui reviennent.'),
    points: 8,
    detect: clientOrRole('OWNER', 'PROPRIETAIRE'),
    href: linkTo('/crm/contacts/new')
  },
  {
    key: 'locatif.mandat.cree',
    label: () => t('Créer un mandat de gestion'),
    description: () => t('Le mandat vous autorise à louer le bien et à encaisser les loyers pour son propriétaire.'),
    points: 8,
    detect: hasMandate,
    href: mandateHref
  },
  {
    key: 'locatif.honoraires.definis',
    label: () => t('Définir les honoraires de gestion'),
    description: () => t('Vos honoraires sont déduits automatiquement des loyers reversés aux propriétaires.'),
    points: 4,
    detect: hasManagementFees,
    href: linkTo('/settings/finance')
  },
  {
    key: 'locatif.bien.publie',
    label: () => t('Publier un bien'),
    description: () => t('Un bien publié est visible des futurs locataires sur vos annonces en ligne.'),
    points: 2,
    detect: hasPublishedProperty,
    href: publishHref
  },
  {
    key: 'locatif.contact.ajoute',
    label: () => t('Ajouter un contact au CRM'),
    description: () => t('Retrouvez vos prospects, locataires et propriétaires au même endroit, avec leur historique.'),
    points: 4,
    detect: hasCrmContact,
    href: linkTo('/crm/contacts/new')
  }
];

const leaseObjectives: OnboardingObjectiveDefinition[] = [
  {
    key: 'locatif.locataire.enregistre',
    label: () => t('Enregistrer un locataire'),
    description: () => t('Le locataire est rattaché à son bail et retrouve ses échéances et ses quittances.'),
    points: 6,
    detect: clientOrRole('RENTER', 'LOCATAIRE'),
    href: linkTo('/crm/contacts/new')
  },
  {
    key: 'locatif.bail.cree',
    label: () => t('Créer le premier bail'),
    description: () => t('Le bail fixe le loyer, les charges et les dates : les échéances en découlent.'),
    points: 12,
    detect: hasLease,
    href: linkTo('/rental/leases/new')
  },
  {
    key: 'locatif.bail.active',
    label: () => t('Activer le bail signé'),
    description: () => t('Un bail actif lance le calendrier des loyers et le suivi des paiements.'),
    points: 4,
    detect: hasActivatedLease,
    href: leaseTabHref(null)
  },
  {
    key: 'locatif.depot-garantie.encaisse',
    label: () => t('Enregistrer le dépôt de garantie'),
    description: () => t("Le dépôt encaissé est suivi jusqu'à sa restitution en fin de bail."),
    points: 3,
    detect: hasCollectedDeposit,
    href: leaseTabHref('deposit')
  },
  {
    key: 'locatif.etat-des-lieux.entree',
    label: () => t("Réaliser l'état des lieux d'entrée"),
    description: () => t("Il décrit le logement à l'arrivée du locataire et sert de référence à sa sortie."),
    points: 3,
    detect: hasFinalizedEntryInspection,
    href: leaseTabHref('inspections')
  },
  {
    key: 'locatif.modele-document.personnalise',
    label: () => t('Personnaliser un modèle de document'),
    description: () => t('Vos baux, quittances et relevés sont édités à vos couleurs et avec vos clauses.'),
    points: 2,
    detect: hasCustomDocumentTemplate,
    href: linkTo('/documents/templates')
  }
];

const cashObjectives: OnboardingObjectiveDefinition[] = [
  {
    key: 'locatif.echeances.generees',
    label: () => t('Générer les premières échéances'),
    description: () => t("Les échéances indiquent à chaque locataire ce qu'il doit payer et quand."),
    points: 4,
    detect: hasIssuedInstallment,
    href: linkTo('/rental/installments')
  },
  {
    key: 'locatif.encaissement.enregistre',
    label: () => t('Enregistrer un premier encaissement'),
    description: () => t('Chaque loyer encaissé produit sa quittance et met à jour le compte du propriétaire.'),
    points: 6,
    detect: hasReceivedPayment,
    href: linkTo('/rental/payments')
  },
  {
    key: 'locatif.reversement.effectue',
    label: () => t('Effectuer un premier reversement au propriétaire'),
    description: () => t('Le propriétaire reçoit les loyers encaissés pour lui, déduction faite de vos honoraires.'),
    points: 5,
    detect: hasOwnerPayout,
    href: linkTo('/finance/owner-accounts')
  },
  {
    key: 'locatif.releve-gerance.edite',
    label: () => t('Éditer un relevé de gérance'),
    description: () => t('Le relevé de gérance rend compte au propriétaire des loyers, des charges et des honoraires.'),
    points: 2,
    detect: hasOwnerStatement,
    href: linkTo('/patrimoine/statements')
  }
];

const onlineObjectives: OnboardingObjectiveDefinition[] = [
  {
    key: 'locatif.paiement-en-ligne.active',
    label: () => t('Activer le paiement en ligne'),
    description: () => t('Vos locataires règlent leur loyer en ligne et le paiement est rapproché tout seul.'),
    points: 2,
    detect: hasLiveAgencyGateway,
    href: linkTo('/settings/finance')
  },
  {
    key: 'locatif.portail-proprietaire.ouvert',
    label: () => t('Ouvrir le portail propriétaire'),
    description: () => t('Vos propriétaires suivent en ligne leurs biens, leurs loyers et leurs relevés.'),
    points: 2,
    detect: hasOpenedOwnerPortal,
    href: linkTo('/settings')
  },
  {
    key: 'locatif.prelevement.configure',
    label: () => t('Configurer le prélèvement bancaire'),
    description: () => t('Les loyers sont prélevés à chaque échéance sur le compte du locataire.'),
    points: 0.5,
    detect: hasDirectDebitSetup('RENTAL_LEASE'),
    href: linkTo('/settings/finance')
  },
  {
    key: 'locatif.signature.envoyee',
    label: () => t('Envoyer un document en signature électronique'),
    description: () => t('Faites signer baux et mandats à distance, sans impression ni déplacement.'),
    points: 0.5,
    detect: hasSentSignatureRequest,
    href: linkTo('/signatures')
  }
];

export const agencyBusinessStages: OnboardingStageDefinition[] = [
  { key: 'portefeuille', label: () => t('Le portefeuille'), objectives: portfolioObjectives },
  { key: 'baux', label: () => t('Les baux'), objectives: leaseObjectives },
  { key: 'encaissements', label: () => t('Encaissements et reversements'), objectives: cashObjectives },
  { key: 'en-ligne', label: () => t('Paiement en ligne et portails'), objectives: onlineObjectives }
];

export const agencyTrack: OnboardingTrackDefinition = {
  key: 'AGENCY',
  label: () => t('Gestion locative'),
  stages: [agencyCommonStage, ...agencyBusinessStages]
};
