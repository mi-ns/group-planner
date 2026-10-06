CREATE TABLE `activity_media` (
	`scope` text NOT NULL,
	`goal_id` text NOT NULL,
	`user_id` text NOT NULL,
	`date` text NOT NULL,
	`photo_key` text NOT NULL,
	`uploaded_by` text NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`scope`, `goal_id`, `user_id`, `date`)
);
--> statement-breakpoint
CREATE INDEX `idx_activity_media_goal` ON `activity_media` (`goal_id`);