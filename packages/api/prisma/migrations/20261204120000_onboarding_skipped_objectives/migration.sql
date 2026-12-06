-- Spec 051 : objectifs de l'assistant de démarrage écartés par l'agence.
-- Une ligne = un objectif écarté ; le réactiver supprime la ligne.
CREATE TABLE "onboarding_skipped_objectives" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "objective_key" TEXT NOT NULL,
    "skipped_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "onboarding_skipped_objectives_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "onboarding_skipped_objectives_tenant_id_idx" ON "onboarding_skipped_objectives"("tenant_id");

CREATE UNIQUE INDEX "onboarding_skipped_objectives_tenant_id_objective_key_key" ON "onboarding_skipped_objectives"("tenant_id", "objective_key");

ALTER TABLE "onboarding_skipped_objectives" ADD CONSTRAINT "onboarding_skipped_objectives_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
