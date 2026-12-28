-- Lot 041 (spec W15) : nature d'alerte « comptage par photo corrige ».
-- Migration separee : une valeur ajoutee par ALTER TYPE ... ADD VALUE ne peut
-- pas servir dans la meme transaction. Irreversible : le retour arriere est un
-- correctif en avant.

-- AlterEnum
ALTER TYPE "StockAlertKind" ADD VALUE IF NOT EXISTS 'FIELD_COUNT_CORRECTED';
