-- Lot 041 (spec W15) : seuil de correction d'un total propose par photo, en %.
-- Nul = alerte desactivee. Les agences existantes recoivent le defaut (10 %).

-- AlterTable
ALTER TABLE "stock_settings" ADD COLUMN IF NOT EXISTS "field_correction_alert_percent" DECIMAL(5,2) DEFAULT 10;
