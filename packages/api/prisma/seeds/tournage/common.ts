/**
 * Jeu de données du tournage — socle commun (agence, abonnement, utilisatrice).
 *
 * Ce fichier crée (ou recrée) l'agence « Horizon Immobilier » sous son
 * identifiant FIXE, son abonnement (packs Agence + Syndic, option AG en direct
 * et visio, signatures supplémentaires), la gestionnaire Aïcha Traoré (membre
 * ACTIVE, rôle TENANT_ADMIN) et son mot de passe de test.
 *
 * Idempotent : relancé, il commence par vider les données de CETTE agence
 * (`nettoyerDonneesTournage`) puis reconstruit le socle. Il ne touche jamais
 * une autre agence : toutes les suppressions filtrent sur `TENANT_ID`.
 *
 * Contrat avec `locatif.ts` et `syndic.ts` : voir `SPEC.md` (§ Contrat).
 *
 * ⚠ Les variables d'environnement qui neutralisent les envois sortants
 * (SMTP, SMS, WhatsApp, signature) sont posées en tête de
 * `seed-demo-tournage.ts`, AVANT tout import de ce fichier.
 */

import { promises as fs } from 'fs';
import * as path from 'path';
import { MembershipStatus, Prisma, PrismaClient, SubscriptionStatus, TenantStatus, TenantType } from '@prisma/client';

import { assertNotProduction } from '../assert-not-production';
import { env } from '../../../src/config/env';
import { prisma as appPrisma } from '../../../src/utils/database';
import { getUploadsRoot } from '../../../src/utils/project-root';
import { hashPassword } from '../../../src/utils/password-utils';
import { DEFAULT_FINANCE_SETTINGS } from '../../../src/lib/settings/finance-settings';
import { ensureOperationalChartOfAccountsTx, ensureOperationalJournalTx } from '../../../src/lib/finance/accounting';
import { ensureDefaultTreasuryAccountTx } from '../../../src/lib/treasury/accounts';
import { ensureStockSettingsTx } from '../../../src/lib/finance/stock-referentiel';
import { ensureRentalAccountsTx } from '../../../src/lib/owner-account/accounts';
import { EXTENSION, PACK, packModules, withBillingAnchorDay } from '../../../src/lib/subscription';
import {
  invalidateEntitlements,
  linkExtensionsToPacksTx,
  loadCatalogByCodes,
  planInitialItems
} from '../../../src/services/subscription-v2-service';
import { provisionDefaultTemplatesBestEffort } from '../../../src/services/tenant-provisioning-service';

/** Identifiant fixe de l'agence du tournage (voir SPEC.md). */
export const TENANT_ID = '7a1f3c2e-5b4d-4e8a-9c21-0d2e7f6a1b01';

/** « Aujourd'hui » du tournage : constante, jamais `new Date()` (midi UTC). */
export const TODAY = new Date(Date.UTC(2026, 11, 1, 12, 0, 0));

export const TENANT_NAME = 'Horizon Immobilier';
export const TENANT_SLUG = 'horizon-immobilier';

export const MANAGER_EMAIL = 'aicha.traore@horizon-immobilier.example.ci';
export const MANAGER_NAME = 'Aïcha Traoré';

/**
 * Mot de passe de TOUS les comptes de connexion du tournage (gestionnaire,
 * portails). Écrit en clair dans `tournage/README.md` : instance de démo
 * uniquement, jamais en production (la garde `assertNotProduction` l'interdit).
 */
export const TOURNAGE_PASSWORD = 'Horizon@2026';

/** Contexte transmis de `common` à `locatif` puis à `syndic`. */
export interface TournageContext {
  tenantId: string;
  managerUserId: string;
}

// ---------------------------------------------------------------------------
// Nettoyage des données de l'agence
// ---------------------------------------------------------------------------

/**
 * Modèles qu'on ne supprime jamais directement : journaux immuables (déclencheur
 * SQL « ajout seul », sans lien avec l'agence) et événements de signature
 * (supprimés en cascade avec leur demande, le déclencheur refuse la
 * suppression directe).
 */
const MODELES_PRESERVES = new Set(['AuditLog', 'AuditSeal', 'SignatureEvent', 'Tenant', 'User']);

interface ModeleAgence {
  nom: string;
  accesseur: string;
  where: Record<string, unknown>;
}

/**
 * Tous les modèles Prisma rattachés à l'agence, lus dans le schéma : ceux qui
 * portent un champ `tenantId` / `tenant_id`, puis, de proche en proche, ceux
 * qui pointent (clé étrangère) vers un modèle déjà rattaché — appels de charges,
 * comptes de lot, lignes… qui n'ont pas de `tenantId` propre. Chaque modèle
 * reçoit le filtre Prisma qui ne sélectionne que les lignes de l'agence.
 */
function modelesDeLAgence(): ModeleAgence[] {
  const modeles = Prisma.dmmf.datamodel.models;
  const filtres = new Map<string, Record<string, unknown>>([['Tenant', { id: TENANT_ID }]]);
  for (const m of modeles) {
    const champ = m.fields.find(
      f => f.kind === 'scalar' && f.type === 'String' && (f.name === 'tenantId' || f.name === 'tenant_id')
    );
    if (champ) filtres.set(m.name, { [champ.name]: TENANT_ID });
  }
  for (let profondeur = 0; profondeur < 6; profondeur += 1) {
    let ajout = false;
    for (const m of modeles) {
      if (filtres.has(m.name) || MODELES_PRESERVES.has(m.name)) continue;
      const lien = m.fields.find(
        f => f.kind === 'object' && (f.relationFromFields?.length ?? 0) > 0 && filtres.has(f.type) && f.type !== m.name
      );
      if (lien) {
        filtres.set(m.name, { [lien.name]: filtres.get(lien.type) });
        ajout = true;
      }
    }
    if (!ajout) break;
  }
  return modeles
    .filter(m => !MODELES_PRESERVES.has(m.name) && filtres.has(m.name))
    .map(m => ({
      nom: m.name,
      accesseur: m.name.charAt(0).toLowerCase() + m.name.slice(1),
      where: filtres.get(m.name) as Record<string, unknown>
    }));
}

/**
 * Supprime TOUTES les lignes de l'agence `TENANT_ID`, puis l'agence elle-même.
 *
 * Les clés étrangères en `Restrict` imposent un ordre que le schéma ne donne
 * pas directement : on boucle par passes successives, en repoussant à la passe
 * suivante tout modèle dont la suppression est refusée, jusqu'à ce qu'il n'en
 * reste plus ou qu'une passe n'avance à rien. Les utilisateurs (comptes de
 * connexion) et les données globales ne sont pas touchés.
 */
export async function nettoyerDonneesTournage(prisma: PrismaClient): Promise<{ lignes: number; passes: number }> {
  const existe = await prisma.tenant.findUnique({ where: { id: TENANT_ID }, select: { id: true } });
  if (!existe) return { lignes: 0, passes: 0 };

  const client = prisma as unknown as Record<string, { deleteMany: (args: unknown) => Promise<{ count: number }> }>;
  let restants = modelesDeLAgence();
  let lignes = 0;

  let passes = 0;

  while (restants.length > 0) {
    passes += 1;
    const echecs: ModeleAgence[] = [];
    for (const modele of restants) {
      try {
        const res = await client[modele.accesseur].deleteMany({ where: modele.where });
        lignes += res.count;
      } catch {
        echecs.push(modele);
      }
    }
    if (echecs.length === restants.length) {
      // Aucune avancée : on laisse la cascade de la suppression de l'agence finir le travail.
      break;
    }
    restants = echecs;
    if (passes > 40) break;
  }

  await prisma.tenant.delete({ where: { id: TENANT_ID } });

  // Fichiers privés de l'agence écrits par le seed (photos d'états des lieux).
  await fs
    .rm(path.join(getUploadsRoot(env.UPLOADS_DIR), 'lease-inspections', TENANT_ID), { recursive: true, force: true })
    .catch(() => undefined);
  await fs
    .rm(path.join(getUploadsRoot(env.UPLOADS_DIR), 'rental', 'direct-debit', TENANT_ID), {
      recursive: true,
      force: true
    })
    .catch(() => undefined);

  return { lignes, passes };
}

// ---------------------------------------------------------------------------
// Socle
// ---------------------------------------------------------------------------

/** Éléments souscrits : packs Gestion locative + Syndic, option AG, signatures en plus. */
const ELEMENTS_ABONNEMENT = [
  { code: PACK.AGENCE, quantity: 1 },
  { code: PACK.SYNDIC, quantity: 1 },
  { code: EXTENSION.AG_EN_DIRECT, quantity: 1 },
  // Deux blocs de 50 signatures par mois en plus de celles incluses dans les packs.
  { code: EXTENSION.SIGNATURES_SUPPLEMENTAIRES, quantity: 2 }
];

const CINQ_ANS_MS = 5 * 365 * 24 * 60 * 60 * 1000;

/** Utilisatrice : créée ou resynchronisée (mot de passe de test, e-mail vérifié). */
async function assurerGestionnaire(prisma: PrismaClient): Promise<string> {
  const passwordHash = await hashPassword(TOURNAGE_PASSWORD);
  const existant = await prisma.user.findFirst({
    where: { email: { equals: MANAGER_EMAIL, mode: 'insensitive' } },
    select: { id: true }
  });
  if (existant) {
    await prisma.user.update({
      where: { id: existant.id },
      data: { passwordHash, fullName: MANAGER_NAME, emailVerified: true, isActive: true, preferredLanguage: 'fr' }
    });
    return existant.id;
  }
  const cree = await prisma.user.create({
    data: {
      email: MANAGER_EMAIL,
      passwordHash,
      fullName: MANAGER_NAME,
      globalRole: 'USER',
      emailVerified: true,
      isActive: true,
      preferredLanguage: 'fr'
    },
    select: { id: true }
  });
  return cree.id;
}

/**
 * Crée l'agence sous son identifiant fixe, avec tout ce que `provisionTenant`
 * pose pour une agence neuve (modules, abonnement et éléments, paramètres
 * financiers, socle comptable, trésorerie, stock). `provisionTenant` ne sait pas
 * imposer l'identifiant : on reprend ses étapes, avec les mêmes fonctions
 * (`planInitialItems`, `ensure*Tx`).
 */
async function creerAgence(managerUserId: string): Promise<void> {
  const maintenant = new Date();
  const finPeriode = new Date(maintenant.getTime() + CINQ_ANS_MS);

  // Slug unique : repris tel quel sauf s'il appartient déjà à une autre agence.
  const slugPris = await appPrisma.tenant.findFirst({
    where: { slug: TENANT_SLUG, NOT: { id: TENANT_ID } },
    select: { id: true }
  });
  const slug = slugPris ? `${TENANT_SLUG}-tournage` : TENANT_SLUG;

  await appPrisma.$transaction(
    async tx => {
      const catalogue = await loadCatalogByCodes(
        tx,
        ELEMENTS_ABONNEMENT.map(e => e.code)
      );
      const prevus = planInitialItems(ELEMENTS_ABONNEMENT, catalogue);
      const modules = packModules(prevus.map(p => ({ kind: p.catalog.kind, modules: p.catalog.modules })));

      await tx.tenant.create({
        data: {
          id: TENANT_ID,
          name: TENANT_NAME,
          slug,
          type: TenantType.AGENCY,
          status: TenantStatus.ACTIVE,
          isActive: true,
          legalName: 'Horizon Immobilier SARL',
          contactEmail: 'contact@horizon-immobilier.example.ci',
          contactPhone: '+225 07 00 00 00 01',
          country: "Côte d'Ivoire",
          city: 'Abidjan',
          address: 'Cocody Riviera 3, Abidjan',
          timeZone: 'Africa/Abidjan'
        }
      });

      await tx.tenantModule.createMany({
        data: modules.map(moduleKey => ({
          tenantId: TENANT_ID,
          moduleKey: moduleKey as never,
          enabled: true,
          enabledAt: maintenant,
          enabledBy: managerUserId,
          source: 'PACK' as const
        }))
      });

      // Abonnement actif d'emblée, période repoussée à +5 ans : jamais de lecture seule en tournage.
      const ancre = withBillingAnchorDay(null, maintenant.getUTCDate());
      const abonnement = await tx.subscription.create({
        data: {
          tenantId: TENANT_ID,
          planKey: null,
          billingCycle: 'MONTHLY',
          status: SubscriptionStatus.ACTIVE,
          startAt: maintenant,
          currentPeriodStart: maintenant,
          currentPeriodEnd: finPeriode,
          nextBillingAt: finPeriode,
          ...(ancre ? { metadata: ancre as Prisma.InputJsonObject } : {})
        }
      });
      await tx.subscriptionItem.createMany({
        data: prevus.map(p => ({
          subscriptionId: abonnement.id,
          tenantId: TENANT_ID,
          catalogItemId: p.catalog.id,
          quantity: p.quantity,
          unitMonthlyPrice: p.unitMonthlyPrice,
          unitSetupPrice: p.unitSetupPrice,
          status: 'ACTIVE' as const,
          startsAt: maintenant,
          addedByUserId: managerUserId
        }))
      });
      await linkExtensionsToPacksTx(tx, TENANT_ID);

      await tx.agencyFinanceSettings.create({ data: { tenantId: TENANT_ID } });

      await ensureOperationalChartOfAccountsTx(tx, TENANT_ID);
      await ensureOperationalJournalTx(tx, TENANT_ID, TODAY.getUTCFullYear(), 'GENERAL');
      await ensureDefaultTreasuryAccountTx(tx, TENANT_ID, 'CASH');
      await ensureRentalAccountsTx(tx, TENANT_ID, DEFAULT_FINANCE_SETTINGS);
      await ensureStockSettingsTx(tx, TENANT_ID);

      const role = await tx.role.findFirst({ where: { key: 'TENANT_ADMIN', scope: 'TENANT' }, select: { id: true } });
      if (!role) throw new Error('Le rôle TENANT_ADMIN est introuvable : lancer les seeds RBAC (rbac-seed.ts).');

      await tx.membership.create({
        data: {
          userId: managerUserId,
          tenantId: TENANT_ID,
          status: MembershipStatus.ACTIVE,
          invitedAt: maintenant,
          acceptedAt: maintenant
        }
      });
      await tx.userRole.create({ data: { userId: managerUserId, roleId: role.id, tenantId: TENANT_ID } });
    },
    { maxWait: 10_000, timeout: 60_000 }
  );

  invalidateEntitlements(TENANT_ID);
}

/**
 * Point d'entrée du socle : vérifie les prérequis, vide l'agence si elle existe,
 * la recrée, rend la gestionnaire utilisable et prépare les modèles de documents.
 */
export async function seedTournageCommon(prisma: PrismaClient): Promise<TournageContext> {
  assertNotProduction('seed-demo-tournage.ts');

  // Prérequis : catalogue des offres et rôles RBAC déjà amorcés sur l'instance.
  const codes = ELEMENTS_ABONNEMENT.map(e => e.code);
  const presents = await prisma.catalogItem.findMany({ where: { code: { in: codes } }, select: { code: true } });
  const manquants = codes.filter(c => !presents.some(p => p.code === c));
  if (manquants.length > 0) {
    throw new Error(
      `Catalogue des offres incomplet (${manquants.join(', ')}) : lancer « npm run db:seed:catalog » sur cette base.`
    );
  }
  const role = await prisma.role.findFirst({ where: { key: 'TENANT_ADMIN', scope: 'TENANT' }, select: { id: true } });
  if (!role) throw new Error('Le rôle TENANT_ADMIN est introuvable : lancer les seeds RBAC sur cette base.');

  const nettoyage = await nettoyerDonneesTournage(prisma);
  if (nettoyage.lignes > 0) {
    console.log(`Agence existante vidée : ${nettoyage.lignes} ligne(s), ${nettoyage.passes} passe(s).`);
  }

  const managerUserId = await assurerGestionnaire(prisma);
  await creerAgence(managerUserId);
  await provisionDefaultTemplatesBestEffort(TENANT_ID, managerUserId);

  console.log(`Agence « ${TENANT_NAME} » prête (${TENANT_ID}), gestionnaire ${MANAGER_EMAIL}.`);
  return { tenantId: TENANT_ID, managerUserId };
}
