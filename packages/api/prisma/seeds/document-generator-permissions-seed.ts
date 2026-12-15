/**
 * Seed du droit d'utiliser le generateur de documents (lot 0 du chantier
 * « Generateur de documents »).
 *
 * Le generateur produit un document (PDF ou DOCX) a partir d'un modele du
 * catalogue et des donnees de l'agence. Chaque type du catalogue reste aussi
 * soumis au droit de son module (baux, finance...) ; ce droit-ci ouvre
 * seulement l'ecran et les routes du generateur.
 *
 * Repartition : par defaut, TOUT le personnel d'agence l'a :
 *  - tous les roles `scope = TENANT` existants (standards et profils
 *    personnalises crees par les agences), SAUF les roles reserves
 *    (`RESERVED_ROLE_KEYS`, ex. PERSONAL_SPACE_OWNER).
 * PLATFORM_SUPER_ADMIN n'est pas liste ici : `rbac-seed.ts` lui attribue deja
 * toutes les permissions par ailleurs.
 * Les portails (locataire, proprietaire, coproprietaire) sont hors perimetre.
 *
 * Idempotent : upsert de la permission et des affectations ; ne retire rien.
 * `rbac-seed.ts` l'appelle apres la creation de tous les roles (y compris
 * Magasinier et Chef de chantier). Meme motif que `audit-permissions-seed.ts`,
 * et la migration `20261215090100_document_generator_permission` fait la meme
 * chose pour toute base qui applique les migrations sans rejouer le seed.
 */
import { PrismaClient, RoleScope } from '@prisma/client';
import { RESERVED_ROLE_KEYS } from '../../src/lib/patrimoine/personal-permissions';

const prisma = new PrismaClient();

export const documentGeneratorPermissions = [
  { key: 'DOCUMENT_GENERATOR_USE', description: 'Utiliser le generateur de documents' }
];

export const DOCUMENT_GENERATOR_ALL_KEYS = documentGeneratorPermissions.map(p => p.key);

async function seedDocumentGeneratorPermissions() {
  console.log('📄 Seeding document generator permissions...\n');

  for (const perm of documentGeneratorPermissions) {
    await prisma.permission.upsert({
      where: { key: perm.key },
      update: { description: perm.description },
      create: perm
    });
  }
  console.log(`  ✓ ${documentGeneratorPermissions.length} document generator permission(s)`);

  const permissions = await prisma.permission.findMany({ where: { key: { in: DOCUMENT_GENERATOR_ALL_KEYS } } });

  // Les roles reserves (ex. PERSONAL_SPACE_OWNER) sont poses par le systeme : exclus.
  const roles = await prisma.role.findMany({
    where: { scope: RoleScope.TENANT, key: { notIn: RESERVED_ROLE_KEYS } }
  });

  for (const role of roles) {
    for (const permission of permissions) {
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
        update: {},
        create: { roleId: role.id, permissionId: permission.id }
      });
    }
  }
  console.log(`  ✓ Assigned [${DOCUMENT_GENERATOR_ALL_KEYS.join(', ')}] to ${roles.length} role(s)`);
  console.log('\n✅ Document generator permissions seeding completed!\n');
}

if (require.main === module) {
  seedDocumentGeneratorPermissions()
    .catch(e => {
      console.error('❌ Error seeding document generator permissions:', e);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}

export { seedDocumentGeneratorPermissions };
