-- CreateTable
CREATE TABLE `platform_revenue_settlements` (
    `id` CHAR(36) NOT NULL,
    `amount` DECIMAL(10, 2) NOT NULL,
    `method` ENUM('BANK', 'BKASH', 'NAGAD') NOT NULL,
    `destination` VARCHAR(120) NOT NULL,
    `reference` VARCHAR(80) NULL,
    `note` VARCHAR(255) NULL,
    `settled_by_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `platform_revenue_settlements_created_at_idx`(`created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `platform_revenue_settlements` ADD CONSTRAINT `platform_revenue_settlements_settled_by_id_fkey` FOREIGN KEY (`settled_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
