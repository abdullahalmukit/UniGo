-- CreateTable
CREATE TABLE `wallets` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `balance` DECIMAL(10, 2) NOT NULL DEFAULT 0,
    `total_recharged` DECIMAL(10, 2) NOT NULL DEFAULT 0,
    `total_fees_paid` DECIMAL(10, 2) NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `wallets_user_id_key`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `wallet_transactions` (
    `id` CHAR(36) NOT NULL,
    `wallet_id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `type` ENUM('TOPUP', 'DEMO_ADD', 'DEMO_SUBTRACT', 'PLATFORM_FEE', 'PENALTY', 'COMPENSATION', 'ADMIN_ADJUST') NOT NULL,
    `amount` DECIMAL(10, 2) NOT NULL,
    `balance_before` DECIMAL(10, 2) NOT NULL,
    `balance_after` DECIMAL(10, 2) NOT NULL,
    `activity_id` CHAR(36) NULL,
    `sector` VARCHAR(20) NULL,
    `note` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `wallet_transactions_wallet_id_created_at_idx`(`wallet_id`, `created_at`),
    INDEX `wallet_transactions_user_id_created_at_idx`(`user_id`, `created_at`),
    INDEX `wallet_transactions_activity_id_type_idx`(`activity_id`, `type`),
    INDEX `wallet_transactions_type_created_at_idx`(`type`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `wallet_topup_requests` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `method` ENUM('CASH', 'BKASH', 'NAGAD') NOT NULL,
    `amount` DECIMAL(10, 2) NOT NULL,
    `sender_phone` VARCHAR(20) NOT NULL,
    `trx_id` VARCHAR(64) NOT NULL,
    `status` ENUM('PENDING', 'APPROVED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
    `reviewed_by_id` CHAR(36) NULL,
    `reviewed_at` DATETIME(3) NULL,
    `reject_reason` VARCHAR(300) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `wallet_topup_requests_trx_id_key`(`trx_id`),
    INDEX `wallet_topup_requests_status_created_at_idx`(`status`, `created_at`),
    INDEX `wallet_topup_requests_user_id_created_at_idx`(`user_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `wallet_settings` (
    `id` CHAR(36) NOT NULL,
    `min_balance` DECIMAL(10, 2) NOT NULL DEFAULT 50,
    `ride_fee_percent` DECIMAL(5, 2) NOT NULL DEFAULT 8,
    `ride_fee_min` DECIMAL(8, 2) NOT NULL DEFAULT 5,
    `ride_fee_max` DECIMAL(8, 2) NOT NULL DEFAULT 15,
    `carpool_lock_fee` DECIMAL(8, 2) NOT NULL DEFAULT 30,
    `carpool_monthly_percent` DECIMAL(5, 2) NOT NULL DEFAULT 5,
    `food_fee_percent` DECIMAL(5, 2) NOT NULL DEFAULT 10,
    `food_fee_min` DECIMAL(8, 2) NOT NULL DEFAULT 5,
    `service_fee_percent` DECIMAL(5, 2) NOT NULL DEFAULT 10,
    `service_fee_min` DECIMAL(8, 2) NOT NULL DEFAULT 5,
    `service_fee_max` DECIMAL(8, 2) NOT NULL DEFAULT 20,
    `late_cancel_penalty` DECIMAL(8, 2) NOT NULL DEFAULT 20,
    `late_cancel_user_share` DECIMAL(8, 2) NOT NULL DEFAULT 10,
    `demo_enabled` BOOLEAN NOT NULL DEFAULT true,
    `updated_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `wallet_settings_created_at_idx`(`created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `wallets` ADD CONSTRAINT `wallets_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `wallet_transactions` ADD CONSTRAINT `wallet_transactions_wallet_id_fkey` FOREIGN KEY (`wallet_id`) REFERENCES `wallets`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `wallet_transactions` ADD CONSTRAINT `wallet_transactions_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `wallet_transactions` ADD CONSTRAINT `wallet_transactions_activity_id_fkey` FOREIGN KEY (`activity_id`) REFERENCES `activities`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `wallet_topup_requests` ADD CONSTRAINT `wallet_topup_requests_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `wallet_topup_requests` ADD CONSTRAINT `wallet_topup_requests_reviewed_by_id_fkey` FOREIGN KEY (`reviewed_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `wallet_settings` ADD CONSTRAINT `wallet_settings_updated_by_id_fkey` FOREIGN KEY (`updated_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
