-- Migration de DONNEES : droit FINANCE_TREASURY_FUNDING (enregistrer et annuler
-- un apport de l'associe, un appel de fonds ou un solde d'ouverture sur un
-- compte de tresorerie). Additive et idempotente, aucun changement de schema.
-- Equivalent de prisma/seeds/finance-permissions-seed.ts.
--
-- Detenu par TENANT_ADMIN, TENANT_ACCOUNTANT et PLATFORM_SUPER_ADMIN. Ni le
-- gestionnaire, ni l'agent, ni le Chef de chantier, ni le Magasinier. La
-- lecture de la liste des apports reste sous FINANCE_ACCOUNTS_READ.

-- 1. La permission.
INSERT INTO "permissions" ("id", "key", "description", "created_at", "updated_at")
VALUES (gen_random_uuid()::text, 'FINANCE_TREASURY_FUNDING', 'Enregistrer et annuler un apport ou un solde d''ouverture de tresorerie', NOW(), NOW())
ON CONFLICT ("key") DO NOTHING;

-- 2. Attribution aux roles par defaut (sans echec si un role n'existe pas).
INSERT INTO "role_permissions" ("id", "role_id", "permission_id", "created_at")
SELECT gen_random_uuid()::text, r."id", p."id", NOW()
FROM "roles" r
JOIN "permissions" p ON p."key" = 'FINANCE_TREASURY_FUNDING'
WHERE r."key" IN ('TENANT_ADMIN', 'TENANT_ACCOUNTANT', 'PLATFORM_SUPER_ADMIN')
ON CONFLICT ("role_id", "permission_id") DO NOTHING;

DO $$
BEGIN
  IF (SELECT COUNT(*) FROM "permissions" WHERE "key" = 'FINANCE_TREASURY_FUNDING') <> 1 THEN
    RAISE EXCEPTION 'Permission FINANCE_TREASURY_FUNDING absente apres la migration.';
  END IF;
END $$;
