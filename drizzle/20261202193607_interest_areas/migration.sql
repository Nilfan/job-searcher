ALTER TABLE `industries` ADD `description` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `industries` ADD `suggestion_json` text;--> statement-breakpoint
ALTER TABLE `industries` ADD `edited_at` text;