/**
 * Seed du rôle « Chef de chantier » — lot 041 (spec 041, W2, data-model §3).
 *
 * Crée le rôle global `TENANT_SITE_MANAGER` (portée `TENANT`) et lui attribue
 * ses DEUX droits : `STOCK_COUNT` (lot 040) et `FINANCE_SITE_PROGRESS_RECORD`
 * (saisie de l'avancement physique, sans aucun montant). Pas `STOCK_VIEW` : à
 * l'aveugle strict (W-D2, décision du Pilote du 04/10), le chef ne lit aucun
 * solde ni aucun montant ; il compte par WhatsApp et saisit l'avancement sur
 * l'écran web « Avancement des chantiers ». Une agence qui veut lui ouvrir le
 * stock au web lui attribue en plus un rôle qui porte `STOCK_VIEW` (spec W2-R1).
 *
 * Suppose les permissions `STOCK_*` déjà créées par `stock-permissions-seed.ts`
 * et `FINANCE_SITE_PROGRESS_RECORD` créée par `finance-permissions-seed.ts`
 * (tous deux appelés avant dans `rbac-seed.ts`).
 *
 * Les migrations de données `20261009090300_inventaire_whatsapp_role` (rôle et
 * `STOCK_COUNT`) et `20261205100000_finance_site_progress_record_permission`
 * (avancement) font la même chose pour une base qui applique les migrations.
 */
import { PrismaClient, RoleScope } from '@prisma/client';

const prisma = new PrismaClient();

const SITE_MANAGER_ROLE = {
  key: 'TENANT_SITE_MANAGER',
  name: 'Tenant Site Manager',
  description:
    'Chef de chantier : compte le stock de ses chantiers, notamment par WhatsApp, sans valider ni acceder aux valeurs',
  scope: RoleScope.TENANT
};

/** Les droits du rôle : `STOCK_COUNT` (spec W2-R1) et la saisie d'avancement. Aucun droit de lecture de montant. */
const SITE_MANAGER_PERMISSION_KEYS = ['STOCK_COUNT', 'FINANCE_SITE_PROGRESS_RECORD'] as const;

async function seedSiteManagerRole() {
  console.log('🦺 Seeding TENANT_SITE_MANAGER role...');

  const role = await prisma.role.upsert({
    where: { key: SITE_MANAGER_ROLE.key },
    update: {},
    create: SITE_MANAGER_ROLE
  });

  const permissions = await prisma.permission.findMany({
    where: { key: { in: [...SITE_MANAGER_PERMISSION_KEYS] } },
    select: { id: true, key: true }
  });
  if (permissions.length !== SITE_MANAGER_PERMISSION_KEYS.length) {
    throw new Error(
      `Spec 041 : permission absente parmi [${SITE_MANAGER_PERMISSION_KEYS.join(', ')}] — seedStockPermissions (lot 040) et seedFinancePermissions doivent tourner avant ce seed.`
    );
  }

  for (const permission of permissions) {
    await prisma.rolePermission.upsert({
      where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
      update: {},
      create: { roleId: role.id, permissionId: permission.id }
    });
  }
  console.log(`  ✓ Assigned [${SITE_MANAGER_PERMISSION_KEYS.join(', ')}] to ${SITE_MANAGER_ROLE.key}\n`);
}

// Execute if run directly
if (require.main === module) {
  seedSiteManagerRole()
    .catch(e => {
      console.error('❌ Error seeding site manager role:', e);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}

export { seedSiteManagerRole, SITE_MANAGER_ROLE, SITE_MANAGER_PERMISSION_KEYS };
