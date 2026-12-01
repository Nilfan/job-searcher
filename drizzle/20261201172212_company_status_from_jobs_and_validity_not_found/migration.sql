PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_companies` (
	`id` integer PRIMARY KEY,
	`name` text NOT NULL,
	`normalized_name` text NOT NULL UNIQUE,
	`status` text,
	`reason` text DEFAULT '' NOT NULL,
	`status_source` text,
	`website` text,
	`product` text,
	`industry` text,
	`product_type` text,
	`facts_json` text DEFAULT '{"tasks":[],"stack":[],"hiringGeography":[],"sources":[],"unknowns":[]}' NOT NULL,
	`facts_updated_at` text,
	`note` text,
	`rating` integer,
	`feedback_updated_at` text,
	`origin` text NOT NULL,
	`is_demo` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "companies_status_check" CHECK(status IS NULL OR status IN ('rejected', 'excluded', 'known', 'needs_clarification', 'applied', 'interview')),
	CONSTRAINT "companies_status_source_check" CHECK(status_source IS NULL OR status_source IN ('manual', 'jobs')),
	CONSTRAINT "companies_rating_check" CHECK(rating IS NULL OR rating IN (1, 2, 3, 4)),
	CONSTRAINT "companies_origin_check" CHECK(origin IN ('legacy_list', 'search', 'user'))
);
--> statement-breakpoint
INSERT INTO `__new_companies`(`id`, `name`, `normalized_name`, `status`, `reason`, `website`, `product`, `industry`, `product_type`, `facts_json`, `facts_updated_at`, `note`, `rating`, `feedback_updated_at`, `origin`, `is_demo`, `created_at`, `updated_at`) SELECT `id`, `name`, `normalized_name`, `status`, `reason`, `website`, `product`, `industry`, `product_type`, `facts_json`, `facts_updated_at`, `note`, `rating`, `feedback_updated_at`, `origin`, `is_demo`, `created_at`, `updated_at` FROM `companies`;--> statement-breakpoint
DROP TABLE `companies`;--> statement-breakpoint
ALTER TABLE `__new_companies` RENAME TO `companies`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_jobs` (
	`id` integer PRIMARY KEY,
	`company` text NOT NULL,
	`title` text NOT NULL,
	`url` text NOT NULL,
	`normalized_url` text NOT NULL UNIQUE,
	`ats_provider` text,
	`ats_job_id` text,
	`tech_stack_json` text NOT NULL,
	`finding_json` text NOT NULL,
	`user_status` text,
	`applied_at` text,
	`rejected_at` text,
	`is_demo` integer DEFAULT false NOT NULL,
	`first_seen_at` text NOT NULL,
	`last_seen_at` text NOT NULL,
	`added_manually` integer DEFAULT false NOT NULL,
	`company_id` integer,
	`rating` integer,
	`note` text,
	`feedback_updated_at` text,
	`validity` text DEFAULT 'unchecked' NOT NULL,
	`validity_source` text DEFAULT 'search' NOT NULL,
	`validity_reason` text,
	`validity_checked_at` text,
	`brief_json` text,
	`brief_updated_at` text,
	CONSTRAINT `fk_jobs_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`),
	CONSTRAINT "jobs_user_status_check" CHECK(user_status IS NULL OR user_status IN ('applied', 'interview', 'rejected', 'not_suitable')),
	CONSTRAINT "jobs_rating_check" CHECK(rating IS NULL OR rating IN (1, 2, 3, 4, 5)),
	CONSTRAINT "jobs_validity_check" CHECK(validity IN ('unchecked', 'open', 'unconfirmed', 'closed', 'wrong_location', 'duplicate', 'source_unavailable', 'not_found')),
	CONSTRAINT "jobs_validity_source_check" CHECK(validity_source IN ('search', 'user'))
);
--> statement-breakpoint
INSERT INTO `__new_jobs`(`id`, `company`, `title`, `url`, `normalized_url`, `ats_provider`, `ats_job_id`, `tech_stack_json`, `finding_json`, `user_status`, `applied_at`, `rejected_at`, `is_demo`, `first_seen_at`, `last_seen_at`, `added_manually`, `company_id`, `rating`, `note`, `feedback_updated_at`, `validity`, `validity_reason`, `validity_checked_at`, `brief_json`, `brief_updated_at`) SELECT `id`, `company`, `title`, `url`, `normalized_url`, `ats_provider`, `ats_job_id`, `tech_stack_json`, `finding_json`, `user_status`, `applied_at`, `rejected_at`, `is_demo`, `first_seen_at`, `last_seen_at`, `added_manually`, `company_id`, `rating`, `note`, `feedback_updated_at`, `validity`, `validity_reason`, `validity_checked_at`, `brief_json`, `brief_updated_at` FROM `jobs`;--> statement-breakpoint
DROP TABLE `jobs`;--> statement-breakpoint
ALTER TABLE `__new_jobs` RENAME TO `jobs`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `companies_status` ON `companies` (`status`) WHERE "companies"."status" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `jobs_ats` ON `jobs` (`ats_provider`,`ats_job_id`) WHERE "jobs"."ats_job_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `jobs_company` ON `jobs` (`company_id`);--> statement-breakpoint
-- Statuses that existed before this migration were set by hand (or came from the old list): mark them manual.
UPDATE `companies` SET `status_source` = 'manual' WHERE `status` IS NOT NULL;--> statement-breakpoint
-- Validity the user already set by hand in the app (its reason is the "set by me" label in either language).
UPDATE `jobs` SET `validity_source` = 'user' WHERE `validity_reason` IN ('Set by me', 'Указано мной');
