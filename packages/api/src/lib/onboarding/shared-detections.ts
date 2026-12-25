/**
 * Détections partagées par plusieurs parcours de l'assistant de démarrage (spec 051).
 *
 * Un même objectif (« Personnaliser un modèle de document », « Activer le paiement en
 * ligne », « Configurer le prélèvement bancaire », contact CRM) suit ici UNE règle, pour
 * qu'il ne soit jamais « fait » dans un parcours et « à faire » dans l'autre. Les clés,
 * libellés et poids restent dans chaque parcours.
 *
 * Lecture seule : chaque requête est un `findFirst` + `select: { id: true }` qui nomme
 * l'agence (`tenantId`, ou `tenant_id` pour les modèles de documents). Aucun import de
 * service lourd : ce module ne dépend que du contexte.
 */
import { exists } from './context';
import type { OnboardingContext } from './types';

type Detect = (ctx: OnboardingContext) => Promise<boolean>;

const ID_ONLY = { id: true } as const;

// ------------------------------------------------------------------ modèles de documents

/**
 * Suffixe du nom des modèles livrés (`DEFAULT_TEMPLATES` de
 * `services/default-document-templates-seeding.ts`, ex. « Quittance de loyer (Par défaut) »).
 * Recopié ici pour ne pas charger ce service (fichiers, DOCX) dans l'assistant ; un test
 * vérifie que chaque modèle livré porte bien ce suffixe.
 */
export const SHIPPED_TEMPLATE_NAME_SUFFIX = '(Par défaut)';

/**
 * Modèle de document actif propre à l'agence, déposé par l'un de ses membres (présent ou
 * passé), sous un autre nom que celui d'un modèle livré.
 *
 * Les copies des modèles livrés (`ensureTenantDefaultDocumentTemplates`, appelée à
 * l'ouverture de l'agence et par le filet de `resolveTemplate`) sont déposées au nom de
 * l'acteur de la plateforme (`creatorUserId`) ou du plus ancien SUPER_ADMIN
 * (`findCreatorId`), qui n'est normalement pas membre de l'agence, et sous le nom livré
 * « … (Par défaut) ». Les deux critères sont exigés ensemble : si l'acteur de la plateforme
 * est aussi membre de l'agence (agence de démonstration, support), le nom suffit encore à
 * écarter la copie. Règle à revoir si ces copies changent de nom ou d'auteur.
 * `is_default` ne sert à rien ici : les copies le portent, et un modèle déposé par
 * l'agence le prend aussi dès qu'il est le premier de son type ou choisi par défaut.
 * Les modèles globaux (`tenant_id` nul) sont exclus par le filtre d'agence.
 */
export const hasCustomDocumentTemplate: Detect = ctx =>
  exists(
    ctx.db.documentTemplate.findFirst({
      where: {
        tenant_id: ctx.tenantId,
        status: 'ACTIVE',
        createdBy: { memberships: { some: { tenantId: ctx.tenantId } } },
        NOT: { name: { endsWith: SHIPPED_TEMPLATE_NAME_SUFFIX } }
      },
      select: ID_ONLY
    })
  );

// ------------------------------------------------------------------ paiement en ligne

/**
 * Compte marchand qui encaisse réellement : actif, en mode réel, identifiant marchand et
 * clé enregistrés (même règle que `isConfigUsable` des deux configurations, hors
 * simulateur). Un test de connexion crée la ligne inactive ; le simulateur ne reçoit aucun
 * paiement réel.
 */
export const LIVE_GATEWAY_WHERE = {
  isActive: true,
  mode: 'LIVE',
  merchantId: { not: null },
  apiKeyEncrypted: { not: null }
} as const;

/**
 * Compte marchand de l'agence (`PaymentGatewayConfig`, un par agence) : loyers, ventes,
 * factures de l'agence. Parcours Gestion locative et Promotion.
 */
export const hasLiveAgencyGateway: Detect = ctx =>
  exists(
    ctx.db.paymentGatewayConfig.findFirst({ where: { tenantId: ctx.tenantId, ...LIVE_GATEWAY_WHERE }, select: ID_ONLY })
  );

/**
 * Compte marchand d'une copropriété (`SyndicPaymentGatewayConfig`, un par copropriété,
 * spec 042) : seul compte qui encaisse les charges en ligne, sans repli sur celui de
 * l'agence. Parcours Syndic. Même critère que `hasLiveAgencyGateway`, autre table.
 */
export const hasLiveSyndicateGateway: Detect = ctx =>
  exists(
    ctx.db.syndicPaymentGatewayConfig.findFirst({
      where: { tenantId: ctx.tenantId, ...LIVE_GATEWAY_WHERE },
      select: ID_ONLY
    })
  );

// ------------------------------------------------------------------ prélèvement bancaire

/** Portée d'un prélèvement : loyers d'un bail, ou charges d'un lot de copropriété. */
export type DirectDebitScope = 'RENTAL_LEASE' | 'SYNDIC_LOT';

/**
 * Prélèvement configuré pour la portée donnée : créancier actif déclaré (un par compte de
 * trésorerie en gestion locative, un par copropriété en syndic), ou à défaut un premier
 * mandat de prélèvement de cette portée (H4 : le premier élément suffit, même si le
 * créancier a été désactivé depuis). La portée sépare les loyers des charges.
 */
export function hasDirectDebitSetup(scope: DirectDebitScope): Detect {
  return async ctx => {
    const { tenantId } = ctx;
    const creditor = await exists(
      ctx.db.directDebitCreditor.findFirst({ where: { tenantId, scope, isActive: true }, select: ID_ONLY })
    );
    if (creditor) return true;
    return exists(ctx.db.directDebitMandate.findFirst({ where: { tenantId, scope }, select: ID_ONLY }));
  };
}

// ------------------------------------------------------------------ CRM

/** Premier contact du CRM de l'agence, quel que soit son rôle (prospect, client…). */
export const hasCrmContact: Detect = ctx =>
  exists(ctx.db.crmContact.findFirst({ where: { tenantId: ctx.tenantId }, select: ID_ONLY }));
