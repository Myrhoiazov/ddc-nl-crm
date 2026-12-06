-- CreateTable
CREATE TABLE `ticket_check_in_attempts` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `ticket_id` INTEGER NULL,
    `session_id` INTEGER NOT NULL,
    `result` ENUM('OK', 'ALREADY_USED', 'VOID', 'WRONG_SESSION', 'NOT_FOUND') NOT NULL,
    `scanned_by_id` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ticket_check_in_attempts_session_id_created_at_idx`(`session_id`, `created_at`),
    INDEX `ticket_check_in_attempts_ticket_id_idx`(`ticket_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `ticket_check_in_attempts` ADD CONSTRAINT `ticket_check_in_attempts_ticket_id_fkey` FOREIGN KEY (`ticket_id`) REFERENCES `tickets`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ticket_check_in_attempts` ADD CONSTRAINT `ticket_check_in_attempts_session_id_fkey` FOREIGN KEY (`session_id`) REFERENCES `ticket_sessions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

