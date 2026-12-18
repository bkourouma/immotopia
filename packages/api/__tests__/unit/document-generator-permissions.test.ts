/**
 * Droit DOCUMENT_GENERATOR_USE (générateur de documents, lot 0) : le seed et la
 * migration disent la même chose — tous les rôles d'agence (scope TENANT), jamais
 * PLATFORM_SUPER_ADMIN (qui reçoit « toutes les permissions » par rbac-seed) ; la migration de table crée bien `generated_documents`.
 */
import * as fs from 'fs';
import * as path from 'path';
import {
  DOCUMENT_GENERATOR_ALL_KEYS,
  documentGeneratorPermissions
} from '../../prisma/seeds/document-generator-permissions-seed';
import { PermissionKeys } from '../../src/types/rbac-types';
import { RESERVED_ROLE_KEYS } from '../../src/lib/patrimoine/personal-permissions';

const MIGRATIONS = path.resolve(__dirname, '../../prisma/migrations');
const PERMISSION_MIGRATION = path.join(MIGRATIONS, '20261215090100_document_generator_permission/migration.sql');
const TABLE_MIGRATION = path.join(MIGRATIONS, '20261215090000_generated_documents/migration.sql');

describe('droit du générateur de documents', () => {
  it('est une permission connue du code', () => {
    expect(PermissionKeys.DOCUMENT_GENERATOR_USE).toBe('DOCUMENT_GENERATOR_USE');
    expect(DOCUMENT_GENERATOR_ALL_KEYS).toEqual(['DOCUMENT_GENERATOR_USE']);
    expect(documentGeneratorPermissions[0].description).toBe('Utiliser le generateur de documents');
  });

  it('le seed : tous les rôles scope TENANT, sans attribution propre au super-admin', () => {
    const seed = fs.readFileSync(
      path.resolve(__dirname, '../../prisma/seeds/document-generator-permissions-seed.ts'),
      'utf8'
    );
    expect(seed).toMatch(/scope: RoleScope\.TENANT, key: \{ notIn: RESERVED_ROLE_KEYS \}/);
    expect(seed).not.toMatch(/PLATFORM_SUPER_ADMIN\s*'|'PLATFORM_SUPER_ADMIN/);
  });

  it('la migration attribue les mêmes rôles, de façon idempotente', () => {
    const sql = fs.readFileSync(PERMISSION_MIGRATION, 'utf8');
    expect(sql).toMatch(
      /WHERE r\."scope" = 'TENANT'[\s\S]*AND r\."key" NOT IN \('PERSONAL_SPACE_OWNER'\)\s*ON CONFLICT/
    );
    // La liste SQL en dur reste alignée sur RESERVED_ROLE_KEYS.
    expect(RESERVED_ROLE_KEYS).toEqual(['PERSONAL_SPACE_OWNER']);
    expect(sql).not.toMatch(/r\."key" = |OR r\./);
    expect(sql).toContain("'DOCUMENT_GENERATOR_USE', 'Utiliser le generateur de documents'");
    expect(sql).toMatch(/ON CONFLICT \("key"\) DO NOTHING/);
    expect(sql).toMatch(/ON CONFLICT \("role_id", "permission_id"\) DO NOTHING/);
    expect(sql).not.toMatch(/DELETE|DROP|UPDATE /);
  });

  it('rbac-seed l’appelle après les rôles Magasinier / Chef de chantier et avant le « tout » du super-admin', () => {
    const seed = fs.readFileSync(path.resolve(__dirname, '../../prisma/seeds/rbac-seed.ts'), 'utf8');
    const call = seed.indexOf('await seedDocumentGeneratorPermissions()');
    expect(call).toBeGreaterThan(seed.indexOf('await seedSiteManagerRole()'));
    expect(call).toBeGreaterThan(seed.indexOf('await seedStockPermissions()'));
    expect(call).toBeLessThan(seed.indexOf('Assign all permissions to PLATFORM_SUPER_ADMIN'));
  });

  it('la migration de table crée generated_documents, tenant_id obligatoire et unique (tenant_id, number)', () => {
    const sql = fs.readFileSync(TABLE_MIGRATION, 'utf8');
    expect(sql).toContain("CREATE TYPE \"GeneratedDocumentStatus\" AS ENUM ('FINAL', 'VOID')");
    expect(sql).toContain('CREATE TABLE "generated_documents"');
    expect(sql).toMatch(/"tenant_id" TEXT NOT NULL/);
    expect(sql).toMatch(
      /CREATE UNIQUE INDEX "generated_documents_tenant_id_number_key" ON "generated_documents"\("tenant_id", "number"\)/
    );
    expect(sql).toMatch(/FOREIGN KEY \("tenant_id"\) REFERENCES "tenants"\("id"\) ON DELETE CASCADE/);
    // Migration additive : aucune autre table n'est touchée.
    expect(sql).not.toMatch(/DROP |ALTER TABLE "(?!generated_documents)/);
  });
});
