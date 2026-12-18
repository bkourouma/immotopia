-- Profils d'utilisateurs crees par l'agence (lot 0).
--
-- 1. Schema : `roles.tenant_id` (nullable). NULL = profil standard de la
--    plateforme (TENANT_ADMIN, TENANT_AGENT..., roles PLATFORM), commun a toutes
--    les agences ; renseigne = profil personnalise de CETTE agence, supprime avec
--    elle (ON DELETE CASCADE). Les lignes existantes gardent tenant_id NULL :
--    elles restent des profils standards, comportement inchange.
-- 2. Donnees : permission TENANT_ROLES_MANAGE (gerer les profils d'utilisateurs
--    de l'agence), accordee a TENANT_ADMIN et PLATFORM_SUPER_ADMIN, comme les
--    migrations de permissions recentes. Equivalent de prisma/seeds/rbac-seed.ts.
--
-- Additive et idempotente (rejouable sans erreur).

-- 1. Colonne, index, cle etrangere.
ALTER TABLE "roles" ADD COLUMN IF NOT EXISTS "tenant_id" TEXT;

CREATE INDEX IF NOT EXISTS "roles_tenant_id_idx" ON "roles"("tenant_id");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'roles_tenant_id_fkey') THEN
    ALTER TABLE "roles" ADD CONSTRAINT "roles_tenant_id_fkey"
      FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END
$$;

-- 2. La permission.
INSERT INTO "permissions" ("id", "key", "description", "created_at", "updated_at")
VALUES (gen_random_uuid()::text, 'TENANT_ROLES_MANAGE', 'Gerer les profils d''utilisateurs de l''agence', NOW(), NOW())
ON CONFLICT ("key") DO NOTHING;

-- 3. Attribution aux roles standards (sans echec si un role n'existe pas).
INSERT INTO "role_permissions" ("id", "role_id", "permission_id", "created_at")
SELECT gen_random_uuid()::text, r."id", p."id", NOW()
FROM "roles" r
JOIN "permissions" p ON p."key" = 'TENANT_ROLES_MANAGE'
WHERE r."key" IN ('TENANT_ADMIN', 'PLATFORM_SUPER_ADMIN')
  AND r."tenant_id" IS NULL
ON CONFLICT ("role_id", "permission_id") DO NOTHING;

DO $$
BEGIN
  IF (SELECT COUNT(*) FROM "permissions" WHERE "key" = 'TENANT_ROLES_MANAGE') <> 1 THEN
    RAISE EXCEPTION 'Permission TENANT_ROLES_MANAGE absente apres la migration.';
  END IF;
END $$;
