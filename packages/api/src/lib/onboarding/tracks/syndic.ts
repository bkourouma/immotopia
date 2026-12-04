/**
 * Parcours « Syndic de copropriété » de l'assistant de démarrage (spec 051, proposition §3).
 *
 * Lecture seule. Détection par existence (H4) : un objectif est fait dès le premier
 * élément créé par l'agence. Chaque requête nomme l'agence : `tenantId` sur les modèles
 * qui le portent, la relation parente (`syndicate: { tenantId }`) sur les modèles enfants.
 * Rien de ce parcours n'est créé d'office à l'ouverture d'une agence ni à la création
 * d'une copropriété ; les seules valeurs par défaut écartées sont signalées sur place.
 */
import { t } from '../../../i18n';
import { MARKER_KIND } from '../../notification-markers';
import { exists, tenantHref } from '../context';
import type { OnboardingContext, OnboardingStageDefinition, OnboardingTrackDefinition } from '../types';
import { agencyCommonStage } from './common';

/** Clé de mémo de la copropriété de référence (liens « Faire maintenant », objectif de création). */
export const FOCUS_SYNDICATE_MEMO_KEY = 'syndic.copropriete-courante';

/**
 * Tantièmes posés d'office : l'import de lots depuis les biens et le formulaire de lot
 * laissé vide écrivent 1 (`DEFAULT_LOT_SHARES`). Un lot à plus d'un tantième a donc été
 * renseigné par l'agence.
 */
const DEFAULT_LOT_SHARES = 1;

type Detect = (ctx: OnboardingContext) => Promise<boolean>;
type Href = (ctx: OnboardingContext) => Promise<string>;

/**
 * Identifiant de la copropriété de référence : la plus récente active, à défaut la plus
 * récente tout court ; null si l'agence n'en a aucune. Lu une fois par calcul.
 */
export function loadFocusSyndicateId(ctx: OnboardingContext): Promise<string | null> {
  return ctx.memo(FOCUS_SYNDICATE_MEMO_KEY, async () => {
    const { tenantId } = ctx;
    const active = await ctx.db.syndicate.findFirst({
      where: { tenantId, status: 'ACTIVE' },
      orderBy: { createdAt: 'desc' },
      select: { id: true }
    });
    if (active) return active.id;
    const latest = await ctx.db.syndicate.findFirst({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
      select: { id: true }
    });
    return latest?.id ?? null;
  });
}

/** Écran d'une copropriété (`/syndics/<id><suffixe>`), repli sur la liste sans copropriété. */
function syndicHref(suffix: string): Href {
  return async ctx => {
    const syndicateId = await loadFocusSyndicateId(ctx);
    if (!syndicateId) return tenantHref(ctx, '/syndics');
    return tenantHref(ctx, `/syndics/${encodeURIComponent(syndicateId)}${suffix}`);
  };
}

const listHref: Href = async ctx => tenantHref(ctx, '/syndics');

// ------------------------------------------------------------------ La copropriété

const hasSyndicate: Detect = async ctx => (await loadFocusSyndicateId(ctx)) != null;

const hasLot: Detect = ctx =>
  exists(ctx.db.syndicateLot.findFirst({ where: { syndicate: { tenantId: ctx.tenantId } }, select: { id: true } }));

/** Total de référence saisi sur une copropriété, ou un lot au-delà du tantième posé d'office. */
const hasShares: Detect = async ctx => {
  const { tenantId } = ctx;
  const withTotal = await exists(
    ctx.db.syndicate.findFirst({ where: { tenantId, totalGeneralShares: { gt: 0 } }, select: { id: true } })
  );
  if (withTotal) return true;
  return exists(
    ctx.db.syndicateLot.findFirst({
      where: { syndicate: { tenantId }, generalShares: { gt: DEFAULT_LOT_SHARES } },
      select: { id: true }
    })
  );
};

/** Copropriétaire sur la fiche du lot (`ownerContactId` ou `coownerId`) ou profil de propriétaire actif. */
const hasLotOwner: Detect = ctx =>
  exists(
    ctx.db.syndicateLot.findFirst({
      where: {
        syndicate: { tenantId: ctx.tenantId },
        OR: [
          { ownerContactId: { not: null } },
          { coownerId: { not: null } },
          { ownerProfiles: { some: { isActive: true } } }
        ]
      },
      select: { id: true }
    })
  );

const hasDocument: Detect = ctx =>
  exists(
    ctx.db.syndicateDocument.findFirst({ where: { syndicate: { tenantId: ctx.tenantId } }, select: { id: true } })
  );

const hasProvider: Detect = ctx =>
  exists(ctx.db.serviceProvider.findFirst({ where: { tenantId: ctx.tenantId }, select: { id: true } }));

const coproprieteStage: OnboardingStageDefinition = {
  key: 'syndic.copropriete',
  label: () => t('La copropriété'),
  objectives: [
    {
      key: 'syndic.copropriete.creee',
      label: () => t('Créer la première copropriété'),
      description: () => t("La copropriété regroupe l'immeuble, ses lots, ses comptes et ses assemblées."),
      points: 10,
      detect: hasSyndicate,
      href: listHref
    },
    {
      key: 'syndic.copropriete.lots',
      label: () => t('Ajouter les lots'),
      description: () => t('Chaque appartement, bureau, commerce ou parking devient un lot qui reçoit ses charges.'),
      points: 10,
      detect: hasLot,
      href: syndicHref('/lots')
    },
    {
      key: 'syndic.copropriete.tantiemes',
      label: () => t('Renseigner les tantièmes'),
      description: () => t('Les tantièmes répartissent les charges et pèsent les votes en assemblée.'),
      points: 6,
      detect: hasShares,
      href: syndicHref('/lots')
    },
    {
      key: 'syndic.copropriete.coproprietaires',
      label: () => t('Rattacher les copropriétaires aux lots'),
      description: () => t('Chaque copropriétaire reçoit ses appels de fonds, ses quittances et ses convocations.'),
      points: 10,
      detect: hasLotOwner,
      href: syndicHref('/lots')
    },
    {
      key: 'syndic.copropriete.document',
      label: () => t('Déposer un document de la copropriété'),
      description: () => t('Règlement, procès-verbaux et contrats restent classés et consultables à tout moment.'),
      points: 2,
      detect: hasDocument,
      href: syndicHref('/documents')
    },
    {
      key: 'syndic.copropriete.prestataire',
      label: () => t('Enregistrer un prestataire'),
      description: () => t('Gardiennage, nettoyage, ascenseur : suivez vos prestataires et leurs factures.'),
      points: 2,
      detect: hasProvider,
      href: syndicHref('/prestataires')
    }
  ]
};

// ------------------------------------------------------- Budget et appels de fonds

const hasBudget: Detect = ctx =>
  exists(ctx.db.syndicateBudget.findFirst({ where: { syndicate: { tenantId: ctx.tenantId } }, select: { id: true } }));

/** Budget approuvé (ou révisé après approbation), ou portant une date d'approbation. */
const hasApprovedBudget: Detect = ctx =>
  exists(
    ctx.db.syndicateBudget.findFirst({
      where: {
        syndicate: { tenantId: ctx.tenantId },
        OR: [{ status: { in: ['APPROVED', 'REVISED'] } }, { approvedAt: { not: null } }]
      },
      select: { id: true }
    })
  );

/** Appel émis : hors d'un lot d'appels encore en brouillon. */
const hasIssuedChargeCall: Detect = ctx =>
  exists(
    ctx.db.chargeCall.findFirst({
      where: {
        syndicate: { tenantId: ctx.tenantId },
        OR: [{ batchId: null }, { batch: { status: { not: 'DRAFT' } } }]
      },
      select: { id: true }
    })
  );

const hasActiveSchedule: Detect = ctx =>
  exists(
    ctx.db.syndicChargeSchedule.findFirst({ where: { tenantId: ctx.tenantId, active: true }, select: { id: true } })
  );

const hasFund: Detect = ctx =>
  exists(ctx.db.syndicateFund.findFirst({ where: { syndicate: { tenantId: ctx.tenantId } }, select: { id: true } }));

/** Paiement de charges enregistré, quelle qu'en soit l'origine (saisie, en ligne, déclaré, prélèvement). */
const hasChargePayment: Detect = ctx =>
  exists(
    ctx.db.chargePayment.findFirst({
      where: { lot: { syndicate: { tenantId: ctx.tenantId } } },
      select: { id: true }
    })
  );

const budgetStage: OnboardingStageDefinition = {
  key: 'syndic.budget',
  label: () => t('Budget et appels de fonds'),
  objectives: [
    {
      key: 'syndic.budget.cree',
      label: () => t("Créer le budget de l'exercice"),
      description: () => t("Le budget prévisionnel fixe les dépenses de l'année et le montant des appels de fonds."),
      points: 5,
      detect: hasBudget,
      href: syndicHref('/budgets')
    },
    {
      key: 'syndic.budget.approuve',
      label: () => t('Faire approuver le budget'),
      description: () => t("Une fois voté en assemblée, le budget sert de base aux appels de fonds de l'exercice."),
      points: 4,
      detect: hasApprovedBudget,
      href: syndicHref('/budgets')
    },
    {
      key: 'syndic.budget.appel-fonds',
      label: () => t('Émettre le premier appel de fonds'),
      description: () => t('Chaque copropriétaire reçoit le montant à payer pour son lot, avec son échéance.'),
      points: 10,
      detect: hasIssuedChargeCall,
      href: syndicHref('/charges')
    },
    {
      key: 'syndic.budget.programmation',
      label: () => t('Programmer les appels de fonds automatiques'),
      description: () => t('Les appels partent seuls à chaque période, sans ressaisie.'),
      points: 3,
      detect: hasActiveSchedule,
      href: syndicHref('/programmation')
    },
    {
      key: 'syndic.budget.fonds',
      label: () => t('Créer un fonds (travaux, réserve)'),
      description: () => t('Un fonds met de côté les sommes destinées aux travaux ou aux imprévus.'),
      points: 2,
      detect: hasFund,
      href: syndicHref('/finances')
    },
    {
      key: 'syndic.budget.encaissement',
      label: () => t('Enregistrer un premier encaissement'),
      description: () => t('Chaque paiement reçu solde les appels du copropriétaire et alimente la trésorerie.'),
      points: 3,
      detect: hasChargePayment,
      href: syndicHref('/charges')
    }
  ]
};

// --------------------------------------------------------------- Moyens de paiement

/**
 * Compte de réception propre à une copropriété (coordonnées bancaires, alias, QR), ou
 * moyen de paiement de la copropriété (`SyndicPaymentMethod`, sans écran d'écriture).
 */
const hasSyndicatePaymentAccount: Detect = async ctx => {
  const { tenantId } = ctx;
  const receivingAccount = await exists(
    ctx.db.receivingAccount.findFirst({
      where: { tenantId, scope: 'SYNDICATE', isActive: true },
      select: { id: true }
    })
  );
  if (receivingAccount) return true;
  return exists(
    ctx.db.syndicPaymentMethod.findFirst({ where: { syndicate: { tenantId }, isActive: true }, select: { id: true } })
  );
};

const hasReceivingNumber: Detect = ctx =>
  exists(
    ctx.db.syndicReceivingNumber.findFirst({ where: { tenantId: ctx.tenantId, isActive: true }, select: { id: true } })
  );

/**
 * Compte marchand actif en mode réel. Un simple test de connexion crée la ligne inactive,
 * et le mode simulateur ne reçoit aucun paiement réel.
 */
const hasLiveGateway: Detect = ctx =>
  exists(
    ctx.db.syndicPaymentGatewayConfig.findFirst({
      where: { tenantId: ctx.tenantId, isActive: true, mode: 'LIVE' },
      select: { id: true }
    })
  );

const hasDirectDebitCreditor: Detect = ctx =>
  exists(
    ctx.db.directDebitCreditor.findFirst({
      where: { tenantId: ctx.tenantId, scope: 'SYNDIC_LOT', syndicateId: { not: null }, isActive: true },
      select: { id: true }
    })
  );

const paiementStage: OnboardingStageDefinition = {
  key: 'syndic.paiement',
  label: () => t('Moyens de paiement'),
  objectives: [
    {
      key: 'syndic.paiement.compte',
      label: () => t('Déclarer le compte bancaire ou moyen de paiement de la copropriété'),
      description: () => t('Les copropriétaires voient où régler leurs charges, sur leurs avis et sur leur portail.'),
      points: 2,
      detect: hasSyndicatePaymentAccount,
      href: syndicHref('/paiements-en-ligne')
    },
    {
      key: 'syndic.paiement.mobile',
      label: () => t('Déclarer un numéro de paiement mobile'),
      description: () => t('Les copropriétaires paient par mobile money et déclarent leur paiement en ligne.'),
      points: 1.5,
      detect: hasReceivingNumber,
      href: syndicHref('/paiements-en-ligne')
    },
    {
      key: 'syndic.paiement.en-ligne',
      label: () => t('Activer le paiement en ligne (compte marchand)'),
      description: () => t('Les copropriétaires règlent leurs charges en ligne, et le paiement est rapproché seul.'),
      points: 1,
      detect: hasLiveGateway,
      href: syndicHref('/paiements-en-ligne?tab=en-ligne')
    },
    {
      key: 'syndic.paiement.prelevement',
      label: () => t('Configurer le prélèvement bancaire'),
      description: () =>
        t('Les charges sont prélevées à date fixe sur le compte des copropriétaires qui le souhaitent.'),
      points: 0.5,
      detect: hasDirectDebitCreditor,
      href: syndicHref('/prelevements')
    }
  ]
};

// ---------------------------------------------------- Assemblée générale et portail

const hasMeeting: Detect = ctx =>
  exists(ctx.db.generalMeeting.findFirst({ where: { syndicate: { tenantId: ctx.tenantId } }, select: { id: true } }));

const hasResolution: Detect = ctx =>
  exists(
    ctx.db.gMResolution.findFirst({
      where: { meeting: { syndicate: { tenantId: ctx.tenantId } } },
      select: { id: true }
    })
  );

/** Même source que `hasMeetingConvocationBeenSent` (`lib/syndics/meeting-convocation-status.ts`). */
const hasSentConvocation: Detect = ctx =>
  exists(
    ctx.db.notificationMarker.findFirst({
      where: { tenantId: ctx.tenantId, kind: MARKER_KIND.convocationDelivery, entityType: 'GeneralMeeting' },
      select: { id: true }
    })
  );

/** Copropriétaire invité au portail (compte client), ou accès ouvert sur un profil de lot. */
const hasCoOwnerPortalAccess: Detect = async ctx => {
  const { tenantId } = ctx;
  const invited = await exists(
    ctx.db.tenantClient.findFirst({ where: { tenantId, clientType: 'CO_OWNER' }, select: { id: true } })
  );
  if (invited) return true;
  return exists(
    ctx.db.lotOwnerProfile.findFirst({
      where: { lot: { syndicate: { tenantId } }, portalAccessEnabled: true },
      select: { id: true }
    })
  );
};

const assembleeStage: OnboardingStageDefinition = {
  key: 'syndic.assemblee',
  label: () => t('Assemblée générale et portail'),
  objectives: [
    {
      key: 'syndic.assemblee.planifiee',
      label: () => t('Planifier une assemblée générale'),
      description: () =>
        t("L'assemblée réunit les copropriétaires pour voter le budget et les décisions de l'immeuble."),
      points: 6,
      detect: hasMeeting,
      href: syndicHref('/assemblees')
    },
    {
      key: 'syndic.assemblee.resolutions',
      label: () => t("Inscrire les résolutions à l'ordre du jour"),
      description: () => t('Chaque résolution est soumise au vote, avec la majorité qui lui correspond.'),
      points: 3,
      detect: hasResolution,
      href: syndicHref('/assemblees')
    },
    {
      key: 'syndic.assemblee.convocation',
      label: () => t('Envoyer la convocation'),
      description: () => t("Les copropriétaires reçoivent la date, le lieu et l'ordre du jour de l'assemblée."),
      points: 3,
      detect: hasSentConvocation,
      href: syndicHref('/assemblees')
    },
    {
      key: 'syndic.assemblee.portail',
      label: () => t('Ouvrir le portail aux copropriétaires'),
      description: () =>
        t('Chaque copropriétaire consulte ses appels de fonds, ses documents et ses assemblées en ligne.'),
      points: 4,
      detect: hasCoOwnerPortalAccess,
      href: syndicHref('/profils-incidents')
    }
  ]
};

export const syndicTrack: OnboardingTrackDefinition = {
  key: 'SYNDIC',
  label: () => t('Syndic de copropriété'),
  stages: [agencyCommonStage, coproprieteStage, budgetStage, paiementStage, assembleeStage]
};
