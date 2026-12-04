/**
 * Parcours « Patrimoine » de l'assistant de démarrage (spec 051, proposition §6) : packs
 * Patrimoine Essentiel / Pro (agences) et Particulier Gratuit / Plus (espaces PARTICULIER).
 *
 * Le bloc commun « Mon agence » (12 points) reste en tête : il se retire seul pour un
 * espace particulier par son `appliesTo` (H5). Étapes métier : « Mon patrimoine » (46),
 * « Revenus et protection » (22), « Pilotage » (20).
 *
 * Lecture seule : chaque détection est un `findFirst` + `select: { id: true }` qui nomme
 * l'espace (`tenantId`, ou `tenant_id` pour les modèles locatifs). Seul le patrimoine
 * PROPRE compte (`ownershipType: 'TENANT'`, spec 015) : un bien géré pour un tiers n'est
 * pas un bien détenu. Aucune des lignes lues n'est créée d'office à l'ouverture d'un
 * espace ; l'actif immobilier miroir d'un bien (`ensurePropertyAsset`) est exclu de
 * « un autre actif ».
 */
import { t } from '../../../i18n';
import { exists, hasFeature, tenantHref } from '../context';
import type {
  OnboardingContext,
  OnboardingObjectiveDefinition,
  OnboardingStageDefinition,
  OnboardingTrackDefinition
} from '../types';
import { agencyCommonStage } from './common';

/** Clé de mémo du premier bien détenu, lu une fois pour la détection et les liens. */
export const OWN_PROPERTY_MEMO_KEY = 'patrimoine.bien-detenu';

/** Filtre relationnel du patrimoine propre (même règle que `lib/patrimoine/queries.ts`). */
const OWN_PROPERTY = { ownershipType: 'TENANT' } as const;

/**
 * Écrans absents de la navigation d'un espace particulier (`navigation/particulier.tsx` :
 * valeur nette, actifs, projections, biens, baux) : entités, plan de trésorerie, accès tiers.
 */
const isAgencySpace = (ctx: OnboardingContext): boolean => ctx.tenantType !== 'PARTICULIER';

/** Gestion locative directe : ouverte par la fonctionnalité RENTAL des droits. */
const hasRental = (ctx: OnboardingContext): boolean => hasFeature(ctx, 'RENTAL');

/** Premier bien détenu en propre, hors archives : le plus ancien enregistré. */
function loadFirstOwnProperty(ctx: OnboardingContext): Promise<{ id: string } | null> {
  return ctx.memo(OWN_PROPERTY_MEMO_KEY, () =>
    ctx.db.property.findFirst({
      where: { tenantId: ctx.tenantId, ...OWN_PROPERTY, status: { not: 'ARCHIVED' } },
      select: { id: true },
      orderBy: { createdAt: 'asc' }
    })
  );
}

/**
 * Lien vers un onglet de la fiche du premier bien détenu (`?onglet=…&rubrique=…`), ou
 * vers `fallback` sans bien. Une lecture en échec retombe sur `fallback` : la détection
 * du même bien porte déjà l'erreur (journalisée par le moteur).
 */
function ownPropertyHref(query: string, fallback: string): (ctx: OnboardingContext) => Promise<string> {
  return async ctx => {
    const property = await loadFirstOwnProperty(ctx).catch(() => null);
    if (!property) return tenantHref(ctx, fallback);
    return tenantHref(ctx, `/properties/${encodeURIComponent(property.id)}?${query}`);
  };
}

/** Lien fixe dans l'espace. */
const at =
  (path: string) =>
  (ctx: OnboardingContext): string =>
    tenantHref(ctx, path);

// ------------------------------------------------------------------ détections

function hasOtherAsset(ctx: OnboardingContext): Promise<boolean> {
  return exists(
    ctx.db.asset.findFirst({
      where: { tenantId: ctx.tenantId, assetClass: { not: 'REAL_ESTATE' }, status: { not: 'ARCHIVED' } },
      select: { id: true }
    })
  );
}

/** Valorisation d'un actif non immobilier (`assetId`) ou d'un bien détenu (`propertyId`). */
function hasValuation(ctx: OnboardingContext): Promise<boolean> {
  return exists(
    ctx.db.assetValuation.findFirst({
      where: { tenantId: ctx.tenantId, OR: [{ assetId: { not: null } }, { property: OWN_PROPERTY }] },
      select: { id: true }
    })
  );
}

/** Prêt d'un bien détenu, d'un actif, ou dette personnelle (sans bien). */
function hasLoan(ctx: OnboardingContext): Promise<boolean> {
  return exists(
    ctx.db.propertyLoan.findFirst({
      where: { tenantId: ctx.tenantId, OR: [{ propertyId: null }, { property: OWN_PROPERTY }] },
      select: { id: true }
    })
  );
}

function hasHoldingEntity(ctx: OnboardingContext): Promise<boolean> {
  return exists(
    ctx.db.holdingEntity.findFirst({
      where: { tenantId: ctx.tenantId, isActive: true },
      select: { id: true }
    })
  );
}

/**
 * Le dossier d'un bien détenu vit dans `PropertyDocument` (routes de `property-routes.ts`) ;
 * `PatrimonyDocument` ne garde que les pièces anciennes ou importées, lues en second.
 */
async function hasPatrimonyDocument(ctx: OnboardingContext): Promise<boolean> {
  const { tenantId } = ctx;
  const onOwnProperty = await exists(
    ctx.db.propertyDocument.findFirst({ where: { tenantId, property: OWN_PROPERTY }, select: { id: true } })
  );
  if (onOwnProperty) return true;
  return exists(ctx.db.patrimonyDocument.findFirst({ where: { tenantId }, select: { id: true } }));
}

/** Bail d'un bien détenu, brouillon compris (H4), hors bail annulé. */
function hasLease(ctx: OnboardingContext): Promise<boolean> {
  return exists(
    ctx.db.rentalLease.findFirst({
      where: { tenant_id: ctx.tenantId, status: { not: 'CANCELED' }, property: OWN_PROPERTY },
      select: { id: true }
    })
  );
}

/** Paiement réussi ; un paiement sans bail est accepté (saisie libre). */
function hasCollectedRent(ctx: OnboardingContext): Promise<boolean> {
  return exists(
    ctx.db.rentalPayment.findFirst({
      where: {
        tenant_id: ctx.tenantId,
        status: 'SUCCESS',
        OR: [{ lease_id: null }, { lease: { property: OWN_PROPERTY } }]
      },
      select: { id: true }
    })
  );
}

function hasInsurancePolicy(ctx: OnboardingContext): Promise<boolean> {
  return exists(
    ctx.db.insurancePolicy.findFirst({
      where: { tenantId: ctx.tenantId, property: OWN_PROPERTY },
      select: { id: true }
    })
  );
}

/** La ligne n'est créée qu'à l'enregistrement (`updateCashPlanSettings`) ; le mois peut y rester nul. */
function hasTaxDueDate(ctx: OnboardingContext): Promise<boolean> {
  return exists(
    ctx.db.patrimonyCashPlanSettings.findFirst({
      where: { tenantId: ctx.tenantId, propertyTaxDueMonth: { not: null } },
      select: { id: true }
    })
  );
}

function hasYieldAssumption(ctx: OnboardingContext): Promise<boolean> {
  return exists(
    ctx.db.propertyYieldAssumption.findFirst({
      where: { tenantId: ctx.tenantId, property: OWN_PROPERTY },
      select: { id: true }
    })
  );
}

function hasScenario(ctx: OnboardingContext): Promise<boolean> {
  return exists(ctx.db.patrimonyScenario.findFirst({ where: { tenantId: ctx.tenantId }, select: { id: true } }));
}

/** Tout accès ouvert compte (H4), même révoqué ou expiré depuis. */
function hasExternalAccess(ctx: OnboardingContext): Promise<boolean> {
  return exists(ctx.db.externalAccessGrant.findFirst({ where: { tenantId: ctx.tenantId }, select: { id: true } }));
}

// ------------------------------------------------------------------ étapes

const holdingsObjectives: OnboardingObjectiveDefinition[] = [
  {
    key: 'patrimoine.bien-detenu',
    label: () => t('Enregistrer le premier bien détenu'),
    description: () =>
      t('Chaque bien que vous possédez devient le socle de votre valeur nette, de vos loyers et de vos rendements.'),
    points: 14,
    detect: ctx => exists(loadFirstOwnProperty(ctx)),
    href: at('/properties/new')
  },
  {
    key: 'patrimoine.autre-actif',
    label: () => t('Ajouter un autre actif (placement, compte, véhicule…)'),
    description: () =>
      t('Placements, comptes, véhicules ou parts de société complètent la photographie de tout ce que vous possédez.'),
    points: 8,
    detect: hasOtherAsset,
    href: at('/patrimoine/actifs')
  },
  {
    key: 'patrimoine.valeur-actif',
    label: () => t("Renseigner la valeur d'un actif"),
    description: () =>
      t('Une valeur à jour mesure ce que vaut réellement votre patrimoine et suit son évolution dans le temps.'),
    points: 8,
    detect: hasValuation,
    href: ownPropertyHref('onglet=patrimoine&rubrique=valorisations', '/patrimoine/actifs')
  }
];

const debtsAndPapersObjectives: OnboardingObjectiveDefinition[] = [
  {
    key: 'patrimoine.pret',
    label: () => t('Déclarer un prêt'),
    description: () =>
      t('Vos crédits en cours sont déduits de vos actifs pour calculer votre valeur nette et suivre vos mensualités.'),
    points: 6,
    detect: hasLoan,
    href: ownPropertyHref('onglet=patrimoine&rubrique=credits', '/patrimoine/valeur-nette')
  },
  {
    key: 'patrimoine.entite-detentrice',
    label: () => t('Créer une entité détentrice (SCI, holding)'),
    description: () =>
      t("Une SCI ou une holding regroupe les biens qu'elle détient et répartit les parts entre ses associés."),
    points: 4,
    detect: hasHoldingEntity,
    href: at('/patrimoine/entities'),
    appliesTo: isAgencySpace
  },
  {
    key: 'patrimoine.document',
    label: () => t('Déposer un document patrimonial'),
    description: () =>
      t('Titres de propriété, actes notariés et diagnostics sont rangés au même endroit et retrouvés en un instant.'),
    points: 6,
    detect: hasPatrimonyDocument,
    href: ownPropertyHref('onglet=patrimoine&rubrique=documents', '/properties')
  }
];

const incomeAndProtectionObjectives: OnboardingObjectiveDefinition[] = [
  {
    key: 'patrimoine.location',
    label: () => t('Mettre un bien en location'),
    description: () =>
      t("Un bail enregistré génère les échéances de loyer et suit l'arrivée et le départ de vos locataires."),
    points: 8,
    detect: hasLease,
    href: at('/rental/leases'),
    appliesTo: hasRental
  },
  {
    key: 'patrimoine.loyer-encaisse',
    label: () => t('Enregistrer un loyer encaissé'),
    description: () => t('Chaque loyer reçu alimente vos revenus, vos quittances et le rendement réel de vos biens.'),
    points: 4,
    detect: hasCollectedRent,
    href: at('/rental/payments'),
    appliesTo: hasRental
  },
  {
    key: 'patrimoine.assurance',
    label: () => t("Déclarer une police d'assurance"),
    description: () =>
      t('Vos contrats et leurs échéances restent sous vos yeux, et un sinistre se déclare en quelques instants.'),
    points: 6,
    detect: hasInsurancePolicy,
    href: ownPropertyHref('onglet=assurances', '/properties')
  },
  {
    key: 'patrimoine.echeances-fiscales',
    label: () => t('Renseigner les échéances fiscales (plan de trésorerie)'),
    description: () =>
      t("La date de l'impôt foncier place vos impôts dans le plan de trésorerie, pour anticiper vos sorties d'argent."),
    points: 4,
    detect: hasTaxDueDate,
    href: at('/patrimoine/plan-tresorerie'),
    appliesTo: isAgencySpace
  }
];

const steeringObjectives: OnboardingObjectiveDefinition[] = [
  {
    key: 'patrimoine.hypotheses-rendement',
    label: () => t('Renseigner les hypothèses de rendement'),
    description: () =>
      t(
        'Évolution des loyers et des charges, vacance : vos hypothèses rendent les projections fidèles à votre situation.'
      ),
    points: 6,
    detect: hasYieldAssumption,
    href: ownPropertyHref('onglet=patrimoine&rubrique=synthese', '/properties')
  },
  {
    key: 'patrimoine.scenario',
    label: () => t('Créer un scénario de projection'),
    description: () =>
      t("Simulez une vente, un achat ou un emprunt pour voir l'effet sur votre patrimoine dans les années à venir."),
    points: 8,
    detect: hasScenario,
    href: at('/patrimoine/projections')
  },
  {
    key: 'patrimoine.acces-tiers',
    label: () => t('Ouvrir un accès à un tiers de confiance'),
    description: () =>
      t(
        'Votre notaire, votre comptable ou votre banquier consultent en lecture seule les seuls éléments que vous choisissez.'
      ),
    points: 6,
    detect: hasExternalAccess,
    href: at('/patrimoine/external-access'),
    appliesTo: isAgencySpace
  }
];

const holdingsStage: OnboardingStageDefinition = {
  key: 'patrimoine.mon-patrimoine',
  label: () => t('Mon patrimoine'),
  objectives: [...holdingsObjectives, ...debtsAndPapersObjectives]
};

const incomeAndProtectionStage: OnboardingStageDefinition = {
  key: 'patrimoine.revenus-protection',
  label: () => t('Revenus et protection'),
  objectives: incomeAndProtectionObjectives
};

const steeringStage: OnboardingStageDefinition = {
  key: 'patrimoine.pilotage',
  label: () => t('Pilotage'),
  objectives: steeringObjectives
};

export const patrimoineTrack: OnboardingTrackDefinition = {
  key: 'PATRIMOINE',
  label: () => t('Patrimoine'),
  stages: [agencyCommonStage, holdingsStage, incomeAndProtectionStage, steeringStage]
};
