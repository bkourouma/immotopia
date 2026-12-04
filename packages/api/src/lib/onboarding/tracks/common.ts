/**
 * Bloc commun « Mon agence » (spec 051, proposition §2) : 12 points en tête de chaque
 * parcours d'agence, retiré pour un espace particulier (H5). Lecture seule : chaque
 * détection est une requête Prisma qui nomme l'agence (`id` sur Tenant, `tenantId` ailleurs).
 */
import { t } from '../../../i18n';
import { DEFAULT_TREASURY_SPECS } from '../../treasury/accounts';
import { exists, isFilled, tenantHref } from '../context';
import type { OnboardingContext, OnboardingObjectiveDefinition, OnboardingStageDefinition } from '../types';

/** Clé de mémo de la fiche agence, lue une fois pour les quatre premiers objectifs. */
export const AGENCY_PROFILE_MEMO_KEY = 'agence.tenant';

interface AgencyProfile {
  contactPhone: string | null;
  contactEmail: string | null;
  address: string | null;
  logoUrl: string | null;
  legalName: string | null;
  documentSignaturePath: string | null;
  documentStampPath: string | null;
}

/**
 * Comptes de trésorerie créés d'office par `ensureDefaultTreasuryAccountTx` (ouverture de
 * la page Trésorerie, première caisse) : ils ne prouvent pas une déclaration de l'agence.
 */
const AUTO_CREATED_TREASURY_NUMBERS: string[] = [DEFAULT_TREASURY_SPECS.CASH, DEFAULT_TREASURY_SPECS.BANK].flatMap(
  spec => (spec.legacy ? [spec.number, spec.legacy] : [spec.number])
);

/** Un collaborateur en plus du fondateur : deux adhésions actives. */
const MIN_ACTIVE_MEMBERS = 2;

const isAgencySpace = (ctx: OnboardingContext): boolean => ctx.tenantType !== 'PARTICULIER';

function loadAgencyProfile(ctx: OnboardingContext): Promise<AgencyProfile | null> {
  return ctx.memo(AGENCY_PROFILE_MEMO_KEY, () =>
    ctx.db.tenant.findFirst({
      where: { id: ctx.tenantId },
      select: {
        contactPhone: true,
        contactEmail: true,
        address: true,
        logoUrl: true,
        legalName: true,
        documentSignaturePath: true,
        documentStampPath: true
      }
    })
  );
}

/** Détection sur la fiche agence partagée : faux si l'agence est introuvable. */
function profileCheck(check: (profile: AgencyProfile) => boolean): (ctx: OnboardingContext) => Promise<boolean> {
  return async ctx => {
    const profile = await loadAgencyProfile(ctx);
    return profile != null && check(profile);
  };
}

/**
 * Fait dès qu'un deuxième membre est actif, ou qu'une invitation encore valable a été
 * envoyée par un membre actif de l'agence. L'invitation du fondateur, émise par la
 * plateforme à la création de l'agence, ne compte donc pas.
 */
async function hasInvitedCollaborator(ctx: OnboardingContext): Promise<boolean> {
  const { tenantId } = ctx;
  const activeMembers = await ctx.db.membership.count({ where: { tenantId, status: 'ACTIVE' } });
  if (activeMembers >= MIN_ACTIVE_MEMBERS) return true;
  return exists(
    ctx.db.invitation.findFirst({
      where: {
        tenantId,
        status: 'PENDING',
        expiresAt: { gt: new Date() },
        inviter: { memberships: { some: { tenantId, status: 'ACTIVE' } } }
      },
      select: { id: true }
    })
  );
}

/**
 * Le numéro de compte contribuable (NCC) : seul champ des paramètres financiers sans
 * valeur par défaut, visible pour toute agence ; la ligne elle-même est créée à
 * l'ouverture de l'agence et le taux d'honoraires n'est montré qu'en gestion locative.
 */
async function hasFinanceSettings(ctx: OnboardingContext): Promise<boolean> {
  const settings = await ctx.db.agencyFinanceSettings.findFirst({
    where: { tenantId: ctx.tenantId },
    select: { taxpayerNumber: true }
  });
  return settings != null && isFilled(settings.taxpayerNumber);
}

/** Banque ou caisse active déclarée par l'agence : hors comptes créés d'office, sauf complétés. */
function hasDeclaredTreasuryAccount(ctx: OnboardingContext): Promise<boolean> {
  return exists(
    ctx.db.treasuryAccount.findFirst({
      where: {
        tenantId: ctx.tenantId,
        isActive: true,
        kind: { in: ['BANK', 'CASH'] },
        OR: [
          { accountNumber: { notIn: AUTO_CREATED_TREASURY_NUMBERS } },
          { bankName: { not: null } },
          { bankAccountRef: { not: null } }
        ]
      },
      select: { id: true }
    })
  );
}

function hasAgencyReceivingAccount(ctx: OnboardingContext): Promise<boolean> {
  return exists(
    ctx.db.receivingAccount.findFirst({
      where: { tenantId: ctx.tenantId, scope: 'AGENCY', isActive: true },
      select: { id: true }
    })
  );
}

const profileObjectives: OnboardingObjectiveDefinition[] = [
  {
    key: 'agence.coordonnees',
    label: () => t("Compléter les coordonnées de l'agence"),
    description: () =>
      t("Le téléphone, l'e-mail et l'adresse figurent sur vos quittances, vos courriers et vos portails."),
    points: 3,
    detect: profileCheck(p => isFilled(p.contactPhone) && isFilled(p.contactEmail) && isFilled(p.address)),
    href: ctx => tenantHref(ctx, '/settings'),
    appliesTo: isAgencySpace
  },
  {
    key: 'agence.logo',
    label: () => t("Ajouter le logo de l'agence"),
    description: () => t('Votre logo apparaît sur les documents émis et sur les portails de vos clients.'),
    points: 2,
    detect: profileCheck(p => isFilled(p.logoUrl)),
    href: ctx => tenantHref(ctx, '/settings'),
    appliesTo: isAgencySpace
  },
  {
    key: 'agence.raison-sociale',
    label: () => t('Renseigner la raison sociale'),
    description: () => t('La raison sociale identifie légalement votre agence sur les contrats et les factures.'),
    points: 1,
    detect: profileCheck(p => isFilled(p.legalName)),
    href: ctx => tenantHref(ctx, '/settings'),
    appliesTo: isAgencySpace
  },
  {
    key: 'agence.signature-cachet',
    label: () => t('Déposer la signature et le cachet des documents'),
    description: () => t('Ils sont apposés automatiquement sur les documents que vous émettez.'),
    points: 1,
    detect: profileCheck(p => isFilled(p.documentSignaturePath) && isFilled(p.documentStampPath)),
    href: ctx => tenantHref(ctx, '/settings'),
    appliesTo: isAgencySpace
  }
];

const teamAndMoneyObjectives: OnboardingObjectiveDefinition[] = [
  {
    key: 'agence.collaborateur',
    label: () => t('Inviter un premier collaborateur'),
    description: () => t('Travaillez à plusieurs : chaque collaborateur reçoit ses propres accès et ses droits.'),
    points: 2.5,
    detect: hasInvitedCollaborator,
    href: ctx => tenantHref(ctx, '/invite'),
    appliesTo: isAgencySpace
  },
  {
    key: 'agence.parametres-financiers',
    label: () => t('Renseigner les paramètres financiers'),
    description: () =>
      t('Le numéro de compte contribuable, la TVA et les honoraires servent au calcul de vos factures et relevés.'),
    points: 1.5,
    detect: hasFinanceSettings,
    href: ctx => tenantHref(ctx, '/settings/finance'),
    appliesTo: isAgencySpace
  },
  {
    key: 'agence.compte-tresorerie',
    label: () => t('Déclarer un compte bancaire ou une caisse'),
    description: () => t('Vos encaissements et vos dépenses sont rattachés au bon compte de trésorerie.'),
    points: 0.5,
    detect: hasDeclaredTreasuryAccount,
    href: ctx => tenantHref(ctx, '/finance/tresorerie'),
    appliesTo: isAgencySpace
  },
  {
    key: 'agence.compte-reception',
    label: () => t('Ajouter un compte de réception des paiements'),
    description: () =>
      t("Vos clients voient où payer : alias de paiement mobile, QR ou coordonnées bancaires de l'agence."),
    points: 0.5,
    detect: hasAgencyReceivingAccount,
    href: ctx => tenantHref(ctx, '/settings/finance'),
    appliesTo: isAgencySpace
  }
];

export const agencyCommonStage: OnboardingStageDefinition = {
  key: 'agence',
  label: () => t('Mon agence'),
  objectives: [...profileObjectives, ...teamAndMoneyObjectives]
};
