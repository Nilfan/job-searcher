ALTER TABLE `jobs` ADD `import_origin_json` text;--> statement-breakpoint
ALTER TABLE `jobs` ADD `source_normalized_url` text;--> statement-breakpoint
CREATE INDEX `jobs_source_url` ON `jobs` (`source_normalized_url`);