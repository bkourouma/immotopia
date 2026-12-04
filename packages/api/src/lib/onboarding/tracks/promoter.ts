/**
 * Parcours « Promotion et chantiers » de l'assistant de démarrage (spec 051, proposition §5) :
 * le bloc commun « Mon agence » (12 points), puis chantiers et lots (38), achats (14),
 * stock (18) et commercialisation (18).
 *
 * Lecture seule : chaque détection est un `findFirst` minimal qui nomme l'agence
 * (`tenantId`, ou `tenant_id` pour les modèles de documents). Les données créées d'office
 * (réglages du stock à l'ouverture de l'agence, lieu de chantier créé au passage au stock,
 * modèles de documents copiés pour l'agence) ne rendent aucun objectif « fait ».
 */
import { t } from '../../../i18n';
import { EXTENSION } from '../../subscription/catalog';
import { exists, hasPack, tenantHref } from '../context';
import type {
  OnboardingContext,
  OnboardingObjectiveDefinition,
  OnboardingStageDefinition,
  OnboardingTrackDefinition
} from '../types';
import { agencyCommonStage } from './common';

/** Clé de mémo du chantier le plus récent, partagé par la détection et les liens. */
export const LATEST_SITE_MEMO_KEY = 'promotion.chantier-recent';

type Detect = (ctx: OnboardingContext) => Promise<boolean>;
type Href = (ctx: OnboardingContext) => Promise<string>;

/** Détection par existence : vrai dès que la lecture renvoie une ligne. */
function found(query: (ctx: OnboardingContext) => Promise<unknown>): Detect {
  return ctx => exists(query(ctx));
}

/** Identifiant du chantier le plus récent de l'agence, ou null ; lu une fois par calcul. */
function loadLatestSiteId(ctx: OnboardingContext): Promise<string | null> {
  return ctx.memo(LATEST_SITE_MEMO_KEY, async () => {
    const site = await ctx.db.constructionSite.findFirst({
      where: { tenantId: ctx.tenantId },
      orderBy: { createdAt: 'desc' },
      select: { id: true }
    });
    return site?.id ?? null;
  });
}

/** Écran du chantier le plus récent (`suffix` après son identifiant), sinon `fallback`. */
function latestSiteHref(suffix: string, fallback = '/finance/chantiers'): Href {
  return async ctx => {
    const siteId = await loadLatestSiteId(ctx);
    if (siteId == null) return tenantHref(ctx, fallback);
    return tenantHref(ctx, `/finance/chantiers/${encodeURIComponent(siteId)}${suffix}`);
  };
}

const hasSite: Detect = async ctx => (await loadLatestSiteId(ctx)) != null;

/**
 * Le stock est activé quand un chantier y est passé (geste explicite et irréversible),
 * ou paramétré quand l'agence a arrêté sa méthode de valorisation (motif exigé) ou ses
 * contrôles. La ligne de réglages créée à l'ouverture de l'agence (`ensureStockSettingsTx`,
 * motif nul, contrôles jamais modifiés) ne compte pas.
 */
async function hasStockEnabled(ctx: OnboardingContext): Promise<boolean> {
  const { tenantId } = ctx;
  const enabledSite = await ctx.db.constructionSite.findFirst({
    where: { tenantId, stockEnabledAt: { not: null } },
    select: { id: true }
  });
  if (enabledSite != null) return true;
  return exists(
    ctx.db.stockSettings.findFirst({
      where: { tenantId, OR: [{ decisionNote: { not: null } }, { controlsUpdatedAt: { not: null } }] },
      select: { id: true }
    })
  );
}

/**
 * Une vente signée : compromis signé ou acte passé, ou bien de l'agence déclaré vendu.
 * Un compromis en brouillon ou annulé, comme un bien seulement réservé, ne compte pas.
 */
async function hasFirstSale(ctx: OnboardingContext): Promise<boolean> {
  const { tenantId } = ctx;
  const agreement = await ctx.db.saleAgreement.findFirst({
    where: { tenantId, status: { in: ['SIGNED', 'COMPLETED'] } },
    select: { id: true }
  });
  if (agreement != null) return true;
  return exists(ctx.db.property.findFirst({ where: { tenantId, status: 'SOLD' }, select: { id: true } }));
}

/**
 * Modèle actif déposé par un membre de l'agence. Les modèles livrés copiés d'office
 * (`ensureTenantDefaultDocumentTemplates`, à l'ouverture ou au premier document) sont
 * déposés au nom d'un super-administrateur de la plateforme, qui n'est pas membre.
 */
const hasCustomTemplate: Detect = found(ctx =>
  ctx.db.documentTemplate.findFirst({
    where: {
      tenant_id: ctx.tenantId,
      status: 'ACTIVE',
      createdBy: { memberships: { some: { tenantId: ctx.tenantId } } }
    },
    select: { id: true }
  })
);

const sitesStage: OnboardingStageDefinition = {
  key: 'promotion.chantiers',
  label: () => t('Chantiers et lots'),
  objectives: [
    {
      key: 'promotion.chantier.cree',
      label: () => t('Créer le premier chantier'),
      description: () =>
        t('Le chantier rassemble le budget, les achats, les dépenses et l’avancement de votre programme.'),
      points: 12,
      detect: hasSite,
      href: ctx => tenantHref(ctx, '/finance/chantiers')
    },
    {
      key: 'promotion.chantier.lots',
      label: () => t('Ajouter les lots du programme'),
      description: () =>
        t('Chaque lot (appartement, villa, local) reçoit sa part du coût du chantier, base de son prix de revient.'),
      points: 10,
      detect: found(ctx => ctx.db.siteLot.findFirst({ where: { tenantId: ctx.tenantId }, select: { id: true } })),
      href: latestSiteHref('/cloture')
    },
    {
      key: 'promotion.chantier.budget',
      label: () => t('Établir le budget du chantier'),
      description: () =>
        t(
          'Le budget fixe, poste par poste, ce que vous prévoyez de dépenser, pour suivre les écarts en cours de travaux.'
        ),
      points: 6,
      detect: found(ctx => ctx.db.siteBudget.findFirst({ where: { tenantId: ctx.tenantId }, select: { id: true } })),
      href: latestSiteHref('/budget')
    },
    {
      key: 'promotion.chantier.budget-valide',
      label: () => t('Valider le budget'),
      description: () =>
        t('Le budget validé devient la référence : chaque dépense engagée est comparée à ce qui était prévu.'),
      points: 4,
      detect: found(ctx =>
        ctx.db.siteBudget.findFirst({ where: { tenantId: ctx.tenantId, status: 'VALIDATED' }, select: { id: true } })
      ),
      href: latestSiteHref('/budget')
    },
    {
      key: 'promotion.chantier.avancement',
      label: () => t('Saisir un premier avancement'),
      description: () =>
        t('L’avancement daté des travaux montre où en est le chantier au regard des dépenses déjà engagées.'),
      points: 6,
      detect: found(ctx =>
        ctx.db.siteProgressEntry.findFirst({ where: { tenantId: ctx.tenantId }, select: { id: true } })
      ),
      href: latestSiteHref('')
    }
  ]
};

const purchasingStage: OnboardingStageDefinition = {
  key: 'promotion.achats',
  label: () => t('Achats et fournisseurs'),
  objectives: [
    {
      key: 'promotion.achats.fournisseur',
      label: () => t('Enregistrer un fournisseur'),
      description: () =>
        t('Vos fournisseurs et prestataires sont repris sur les bons de commande, les factures et les paiements.'),
      points: 6,
      detect: found(ctx =>
        ctx.db.supplier.findFirst({ where: { tenantId: ctx.tenantId, isActive: true }, select: { id: true } })
      ),
      href: ctx => tenantHref(ctx, '/finance/fournisseurs')
    },
    {
      key: 'promotion.achats.bon-commande',
      label: () => t('Émettre un bon de commande'),
      description: () =>
        t('Le bon de commande engage la dépense auprès du fournisseur et la rattache au bon chantier.'),
      points: 8,
      // `issuedAt` est posé à l'émission et conservé si le bon est annulé ensuite.
      detect: found(ctx =>
        ctx.db.purchaseOrder.findFirst({
          where: { tenantId: ctx.tenantId, issuedAt: { not: null } },
          select: { id: true }
        })
      ),
      href: ctx => tenantHref(ctx, '/finance/bons-de-commande')
    }
  ]
};

const stockObjectives: OnboardingObjectiveDefinition[] = [
  {
    key: 'promotion.stock.active',
    label: () => t('Activer et paramétrer le stock'),
    description: () =>
      t('Passez un chantier au stock ou arrêtez votre méthode de valorisation pour suivre vos matériaux.'),
    points: 4,
    detect: hasStockEnabled,
    href: latestSiteHref('/stock', '/finance/stock/parametrage?onglet=valorisation')
  },
  {
    key: 'promotion.stock.magasin',
    label: () => t('Créer un magasin ou un emplacement'),
    description: () =>
      t(
        'Un magasin reçoit vos livraisons avant leur envoi sur les chantiers ; chaque chantier a son lieu dès son passage au stock.'
      ),
    points: 3,
    // Seul un magasin prouve une création : le lieu d'un chantier naît d'office à sa bascule.
    detect: found(ctx =>
      ctx.db.stockLocation.findFirst({ where: { tenantId: ctx.tenantId, kind: 'WAREHOUSE' }, select: { id: true } })
    ),
    href: ctx => tenantHref(ctx, '/finance/stock/parametrage?onglet=lieux')
  },
  {
    key: 'promotion.stock.articles',
    label: () => t('Créer les articles'),
    description: () =>
      t('Ciment, fer, sable : chaque article a sa référence et son unité pour suivre les entrées et les sorties.'),
    points: 5,
    detect: found(ctx =>
      ctx.db.stockItem.findFirst({ where: { tenantId: ctx.tenantId, isActive: true }, select: { id: true } })
    ),
    href: ctx => tenantHref(ctx, '/finance/stock/parametrage?onglet=articles')
  },
  {
    key: 'promotion.stock.inventaire',
    label: () => t('Réaliser un premier inventaire'),
    description: () =>
      t('Le comptage physique confirme les quantités réelles et révèle les écarts avec le stock attendu.'),
    points: 5,
    // Comptage clos (COUNTED) ou validé : un inventaire ouvert ou abandonné n'est pas réalisé.
    detect: found(ctx =>
      ctx.db.stockCount.findFirst({
        where: { tenantId: ctx.tenantId, status: { in: ['COUNTED', 'VALIDATED'] } },
        select: { id: true }
      })
    ),
    href: ctx => tenantHref(ctx, '/finance/stock/inventaire?onglet=inventaire')
  },
  {
    key: 'promotion.stock.whatsapp',
    label: () => t('Inscrire un compteur à l’inventaire WhatsApp'),
    description: () => t('Vos chefs de chantier comptent le stock en envoyant de simples photos par WhatsApp.'),
    points: 1,
    detect: found(ctx =>
      ctx.db.stockWhatsappRegistration.findFirst({ where: { tenantId: ctx.tenantId }, select: { id: true } })
    ),
    href: ctx => tenantHref(ctx, '/finance/stock/whatsapp'),
    appliesTo: ctx => hasPack(ctx, EXTENSION.INVENTAIRE_WHATSAPP)
  }
];

const salesObjectives: OnboardingObjectiveDefinition[] = [
  {
    key: 'promotion.vente.prospect',
    label: () => t('Ajouter un prospect au CRM'),
    description: () => t('Suivez vos acquéreurs potentiels, leur projet et vos échanges jusqu’à la vente.'),
    points: 4,
    detect: found(ctx => ctx.db.crmContact.findFirst({ where: { tenantId: ctx.tenantId }, select: { id: true } })),
    href: ctx => tenantHref(ctx, '/crm/contacts')
  },
  {
    key: 'promotion.vente.publication',
    label: () => t('Publier un bien à la vente'),
    description: () => t('Un bien publié à la vente devient visible et peut être proposé à vos prospects.'),
    points: 3,
    detect: found(ctx =>
      ctx.db.property.findFirst({
        where: { tenantId: ctx.tenantId, isPublished: true, transactionModes: { has: 'SALE' } },
        select: { id: true }
      })
    ),
    href: ctx => tenantHref(ctx, '/properties')
  },
  {
    key: 'promotion.vente.premiere',
    label: () => t('Enregistrer une première vente'),
    description: () =>
      t('La vente signée suit ses conditions suspensives et ses échéances de paiement jusqu’à l’acte authentique.'),
    points: 8,
    detect: hasFirstSale,
    href: ctx => tenantHref(ctx, '/sales')
  },
  {
    key: 'promotion.vente.paiement-en-ligne',
    label: () => t('Activer le paiement en ligne (compte marchand)'),
    description: () => t('Vos clients règlent en ligne et chaque paiement reçu est rapproché automatiquement.'),
    points: 1.5,
    detect: found(ctx =>
      ctx.db.paymentGatewayConfig.findFirst({ where: { tenantId: ctx.tenantId, isActive: true }, select: { id: true } })
    ),
    href: ctx => tenantHref(ctx, '/settings/finance')
  },
  {
    key: 'promotion.vente.modele-document',
    label: () => t('Personnaliser un modèle de document'),
    description: () => t('Vos contrats et vos reçus reprennent votre présentation et vos clauses.'),
    points: 1.5,
    detect: hasCustomTemplate,
    href: ctx => tenantHref(ctx, '/documents/templates')
  }
];

export const promoterTrack: OnboardingTrackDefinition = {
  key: 'PROMOTER',
  label: () => t('Promotion et chantiers'),
  stages: [
    agencyCommonStage,
    sitesStage,
    purchasingStage,
    { key: 'promotion.stock', label: () => t('Stock'), objectives: stockObjectives },
    { key: 'promotion.commercialisation', label: () => t('Commercialisation'), objectives: salesObjectives }
  ]
};
