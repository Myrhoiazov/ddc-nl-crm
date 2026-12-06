-- Ссылка на политику возвратов события: витрина показывает её у оформления заказа.
ALTER TABLE `ticket_events` ADD COLUMN `refund_policy_url` VARCHAR(500) NULL;
