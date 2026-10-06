CREATE TABLE `shared_checkins` (
	`goal_id` text NOT NULL,
	`user_id` text NOT NULL,
	`date` text NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`goal_id`, `user_id`, `date`),
	FOREIGN KEY (`goal_id`) REFERENCES `shared_goals`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `shared_goals` (
	`id` text PRIMARY KEY NOT NULL,
	`group_id` text NOT NULL,
	`creator_id` text NOT NULL,
	`title` text NOT NULL,
	`period` text NOT NULL,
	`target` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`group_id`) REFERENCES `groups`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_shared_goals_group_id` ON `shared_goals` (`group_id`);--> statement-breakpoint
CREATE TABLE `shared_participants` (
	`goal_id` text NOT NULL,
	`user_id` text NOT NULL,
	`joined_at` text NOT NULL,
	PRIMARY KEY(`goal_id`, `user_id`),
	FOREIGN KEY (`goal_id`) REFERENCES `shared_goals`(`id`) ON UPDATE no action ON DELETE no action
);
