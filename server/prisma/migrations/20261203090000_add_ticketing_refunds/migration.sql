-- AlterTable
ALTER TABLE `ticket_order_items` ADD COLUMN `refund_id` INTEGER NULL;

-- CreateTable
CREATE TABLE `ticket_refunds` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `order_id` INTEGER NOT NULL,
    `refund_key` CHAR(36) NOT NULL,
    `status` ENUM('PENDING', 'COMPLETED', 'FAILED') NOT NULL DEFAULT 'PENDING',
    `amount_cents` INTEGER NOT NULL,
    `currency` CHAR(3) NOT NULL DEFAULT 'EUR',
    `reason` VARCHAR(255) NOT NULL,
    `mollie_refund_id` VARCHAR(64) NULL,
    `last_error` VARCHAR(255) NULL,
    `created_by_id` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `completed_at` DATETIME(3) NULL,

    UNIQUE INDEX `ticket_refunds_refund_key_key`(`refund_key`),
    INDEX `ticket_refunds_order_id_idx`(`order_id`),
    INDEX `ticket_refunds_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `ticket_order_items_refund_id_idx` ON `ticket_order_items`(`refund_id`);

-- AddForeignKey
ALTER TABLE `ticket_order_items` ADD CONSTRAINT `ticket_order_items_refund_id_fkey` FOREIGN KEY (`refund_id`) REFERENCES `ticket_refunds`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ticket_refunds` ADD CONSTRAINT `ticket_refunds_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `ticket_orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

