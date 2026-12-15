-- Migration de DONNEES : droit d'utiliser le generateur de documents (lot 0).
-- Additive et idempotente. Equivalent de
-- prisma/seeds/document-generator-permissions-seed.ts, pour que toute base qui
-- applique les migrations (prisma migrate deploy) donne le droit par defaut a
-- tout le personnel d'agence : tous les roles `scope = 'TENANT'` (standards et
-- profils personnalises existants). PLATFORM_SUPER_ADMIN n'est pas liste ici :
-- rbac-seed lui donne deja toutes les permissions par ailleurs.

INSERT INTO "permissions" ("id", "key", "description", "created_at", "updated_at")
VALUES
  (gen_random_uuid()::text, 'DOCUMENT_GENERATOR_USE', 'Utiliser le generateur de documents', NOW(), NOW())
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "role_permissions" ("id", "role_id", "permission_id", "created_at")
SELECT gen_random_uuid()::text, r."id", p."id", NOW()
FROM "roles" r
JOIN "permissions" p ON p."key" = 'DOCUMENT_GENERATOR_USE'
WHERE r."scope" = 'TENANT'
  -- Roles reserves (RESERVED_ROLE_KEYS de src/lib/patrimoine/personal-permissions.ts) : poses par le systeme, jamais assignables.
  AND r."key" NOT IN ('PERSONAL_SPACE_OWNER')
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
