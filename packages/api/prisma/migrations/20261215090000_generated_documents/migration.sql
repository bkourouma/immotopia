-- Generateur de documents (lot 0) : index unifie des documents generes par
-- l'agence (catalogue de definitions en code, rendu PDF/DOCX). Migration additive :
-- une enum, une table `generated_documents` isolee par `tenant_id`, ses index et
-- ses deux cles etrangeres. Aucune table existante n'est modifiee.

-- CreateEnum
CREATE TYPE "GeneratedDocumentStatus" AS ENUM ('FINAL', 'VOID');

-- CreateTable
CREATE TABLE "generated_documents" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "type_key" TEXT NOT NULL,
    "category_key" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "file_path" TEXT,
    "file_key" TEXT,
    "file_hash" TEXT,
    "file_size" INTEGER,
    "property_id" TEXT,
    "lease_id" TEXT,
    "contact_id" TEXT,
    "owner_id" TEXT,
    "rental_document_id" TEXT,
    "entities" JSONB NOT NULL,
    "values" JSONB NOT NULL,
    "status" "GeneratedDocumentStatus" NOT NULL DEFAULT 'FINAL',
    "voided_at" TIMESTAMP(3),
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "generated_documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "generated_documents_tenant_id_created_at_idx" ON "generated_documents"("tenant_id", "created_at");

-- CreateIndex
CREATE INDEX "generated_documents_tenant_id_type_key_idx" ON "generated_documents"("tenant_id", "type_key");

-- CreateIndex
CREATE INDEX "generated_documents_tenant_id_property_id_idx" ON "generated_documents"("tenant_id", "property_id");

-- CreateIndex
CREATE INDEX "generated_documents_tenant_id_lease_id_idx" ON "generated_documents"("tenant_id", "lease_id");

-- CreateIndex
CREATE UNIQUE INDEX "generated_documents_tenant_id_number_key" ON "generated_documents"("tenant_id", "number");

-- AddForeignKey
ALTER TABLE "generated_documents" ADD CONSTRAINT "generated_documents_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generated_documents" ADD CONSTRAINT "generated_documents_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

