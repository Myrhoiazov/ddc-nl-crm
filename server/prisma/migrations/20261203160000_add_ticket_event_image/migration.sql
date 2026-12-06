-- Картинка для билета события: имя файла в закрытом каталоге загрузок.
ALTER TABLE `ticket_events` ADD COLUMN `ticket_image_file` VARCHAR(64) NULL;
