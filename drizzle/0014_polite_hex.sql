CREATE TABLE `group_notices` (
	`group_id` text PRIMARY KEY NOT NULL,
	`body` text NOT NULL,
	`author_id` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`group_id`) REFERENCES `groups`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `members` ADD `kicked_at` text;
--> statement-breakpoint
UPDATE groups SET owner_id = COALESCE((SELECT m.user_id FROM members m JOIN member_credentials c ON c.group_id = m.group_id AND c.user_id = m.user_id WHERE m.group_id = groups.id AND m.kicked_at IS NULL AND m.name NOT LIKE '방문자-%' ORDER BY m.joined_at, m.user_id LIMIT 1), owner_id) WHERE NOT EXISTS (SELECT 1 FROM members m WHERE m.group_id = groups.id AND m.user_id = groups.owner_id AND m.kicked_at IS NULL);
