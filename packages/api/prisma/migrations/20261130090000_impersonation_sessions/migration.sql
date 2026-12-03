-- Spec 050 : accès support du super-administrateur au compte d'un client.
-- Table de niveau plateforme, sans clé étrangère (la trace survit aux comptes).
CREATE TABLE "impersonation_sessions" (
    "id" UUID NOT NULL,
    "impersonator_user_id" TEXT NOT NULL,
    "target_user_id" TEXT NOT NULL,
    "origin_tenant_id" TEXT,
    "reason" TEXT NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "ended_at" TIMESTAMP(3),
    "end_reason" TEXT,
    "ip_address" TEXT,
    "user_agent" TEXT,

    CONSTRAINT "impersonation_sessions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "impersonation_sessions_impersonator_user_id_started_at_idx" ON "impersonation_sessions"("impersonator_user_id", "started_at" DESC);
CREATE INDEX "impersonation_sessions_target_user_id_started_at_idx" ON "impersonation_sessions"("target_user_id", "started_at" DESC);
CREATE INDEX "impersonation_sessions_ended_at_expires_at_idx" ON "impersonation_sessions"("ended_at", "expires_at");
