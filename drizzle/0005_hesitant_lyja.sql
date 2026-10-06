ALTER TABLE `checkins` ADD `amount` real DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `goals` ADD `target_value` real;--> statement-breakpoint
ALTER TABLE `goals` ADD `unit` text DEFAULT '회' NOT NULL;--> statement-breakpoint
ALTER TABLE `shared_checkins` ADD `amount` real DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `shared_goals` ADD `target_value` real;--> statement-breakpoint
ALTER TABLE `shared_goals` ADD `unit` text DEFAULT '회' NOT NULL;--> statement-breakpoint
ALTER TABLE `shared_participants` ADD `target_value` real;