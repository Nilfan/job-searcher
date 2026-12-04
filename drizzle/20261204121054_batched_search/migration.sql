ALTER TABLE `run_jobs` ADD `updates_json` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `search_runs` ADD `stop_reason` text;