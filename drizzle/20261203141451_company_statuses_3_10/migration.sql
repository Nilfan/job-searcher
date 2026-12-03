PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_companies` (
	`id` integer PRIMARY KEY,
	`name` text NOT NULL,
	`normalized_name` text NOT NULL UNIQUE,
	`status` text DEFAULT 'known' NOT NULL,
	`reason` text DEFAULT '' NOT NULL,
	`status_source` text,
	`name_ambiguous` integer DEFAULT false NOT NULL,
	`website` text,
	`product` text,
	`industry` text,
	`product_type` text,
	`description` text,
	`basic_info_json` text,
	`facts_json` text DEFAULT '{"tasks":[],"stack":[],"hiringGeography":[],"sources":[],"unknowns":[]}' NOT NULL,
	`facts_updated_at` text,
	`note` text,
	`rating` integer,
	`feedback_updated_at` text,
	`origin` text NOT NULL,
	`is_demo` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "companies_status_check" CHECK(status IN ('known', 'applied', 'interview', 'rejected', 'excluded')),
	CONSTRAINT "companies_status_source_check" CHECK(status_source IS NULL OR status_source IN ('manual', 'jobs')),
	CONSTRAINT "companies_rating_check" CHECK(rating IS NULL OR rating IN (1, 2, 3, 4)),
	CONSTRAINT "companies_origin_check" CHECK(origin IN ('legacy_list', 'search', 'user'))
);
--> statement-breakpoint
-- Plan 3.10: five statuses Known → Applied → Interview → Rejected me → Excluded.
-- "Not on the list" (NULL) and "known" become the one initial state "known" (set by nobody: status_source NULL).
-- "needs_clarification" is no longer a status: it becomes the separate name_ambiguous mark and the company is
-- "known". Other statuses, their source, the old reasons (history only), notes, ratings, dates and ids stay.
INSERT INTO `__new_companies`(`id`, `name`, `normalized_name`, `status`, `reason`, `status_source`, `name_ambiguous`, `website`, `product`, `industry`, `product_type`, `description`, `basic_info_json`, `facts_json`, `facts_updated_at`, `note`, `rating`, `feedback_updated_at`, `origin`, `is_demo`, `created_at`, `updated_at`)
SELECT `id`, `name`, `normalized_name`,
	CASE WHEN `status` IN ('applied', 'interview', 'rejected', 'excluded') THEN `status` ELSE 'known' END,
	`reason`,
	CASE WHEN `status` IN ('applied', 'interview', 'rejected', 'excluded', 'known') THEN `status_source` ELSE NULL END,
	CASE WHEN `status` = 'needs_clarification' THEN 1 ELSE 0 END,
	`website`, `product`, `industry`, `product_type`, `description`, `basic_info_json`, `facts_json`, `facts_updated_at`, `note`, `rating`, `feedback_updated_at`, `origin`, `is_demo`, `created_at`, `updated_at` FROM `companies`;--> statement-breakpoint
DROP TABLE `companies`;--> statement-breakpoint
ALTER TABLE `__new_companies` RENAME TO `companies`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `companies_status` ON `companies` (`status`) WHERE "companies"."status" <> 'known';