-- AlterTable: replace single rate_per_km with two-tier distance-based fare settings
ALTER TABLE `fare_settings`
    ADD COLUMN `distance_threshold_km` DECIMAL(8, 2) NOT NULL DEFAULT 5.00,
    ADD COLUMN `rate_above_threshold` DECIMAL(8, 2) NULL;

-- Preserve existing single-rate behavior for historical rows
UPDATE `fare_settings`
SET `rate_above_threshold` = `rate_per_km`
WHERE `rate_above_threshold` IS NULL;
