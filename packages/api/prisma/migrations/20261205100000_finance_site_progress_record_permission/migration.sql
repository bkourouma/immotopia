-- Migration de DONNEES : droit FINANCE_SITE_PROGRESS_RECORD (saisie de
-- l'avancement physique d'un chantier, sans aucun montant). Additive et
-- idempotente, aucun changement de schema. Equivalent de
-- prisma/seeds/finance-permissions-seed.ts et site-manager-role-seed.ts.
--
-- Detenu par TENANT_ADMIN, TENANT_SITE_MANAGER et PLATFORM_SUPER_ADMIN. Ni le
-- comptable, ni le gestionnaire, ni l'agent. Le Chef de chantier reste aveugle :
-- ce droit n'ouvre que l'avancement, jamais un budget, un cout ou un solde.

-- 1. La permission.
INSERT INTO "permissions" ("id", "key", "description", "created_at", "updated_at")
VALUES (gen_random_uuid()::text, 'FINANCE_SITE_PROGRESS_RECORD', 'Saisir l''avancement physique d''un chantier', NOW(), NOW())
ON CONFLICT ("key") DO NOTHING;

-- 2. Attribution aux roles par defaut (sans echec si un role n'existe pas).
INSERT INTO "role_permissions" ("id", "role_id", "permission_id", "created_at")
SELECT gen_random_uuid()::text, r."id", p."id", NOW()
FROM "roles" r
JOIN "permissions" p ON p."key" = 'FINANCE_SITE_PROGRESS_RECORD'
WHERE r."key" IN ('TENANT_ADMIN', 'TENANT_SITE_MANAGER', 'PLATFORM_SUPER_ADMIN')
ON CONFLICT ("role_id", "permission_id") DO NOTHING;

DO $$
BEGIN
  IF (SELECT COUNT(*) FROM "permissions" WHERE "key" = 'FINANCE_SITE_PROGRESS_RECORD') <> 1 THEN
    RAISE EXCEPTION 'Permission FINANCE_SITE_PROGRESS_RECORD absente apres la migration.';
  END IF;
END $$;
