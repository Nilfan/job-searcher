CREATE TABLE `custom_preferences` (
	`id` integer PRIMARY KEY,
	`kind` text NOT NULL,
	`text` text NOT NULL,
	`direction` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "custom_preferences_kind_check" CHECK(kind IN ('company', 'job')),
	CONSTRAINT "custom_preferences_direction_check" CHECK(direction IN ('more', 'less')),
	CONSTRAINT "custom_preferences_enabled_check" CHECK(enabled IN (0, 1))
);
--> statement-breakpoint
CREATE TABLE `dismissed_preferences` (
	`id` integer PRIMARY KEY,
	`kind` text NOT NULL,
	`title_key` text NOT NULL,
	`title` text NOT NULL,
	`conclusion` text NOT NULL,
	`dismissed_at` text NOT NULL,
	CONSTRAINT `dismissed_preferences_kind_key` UNIQUE(`kind`,`title_key`),
	CONSTRAINT "dismissed_preferences_kind_check" CHECK(kind IN ('company', 'job'))
);
--> statement-breakpoint
ALTER TABLE `feedback_revisions` ADD `set_revision` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX `custom_preferences_kind` ON `custom_preferences` (`kind`);