PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_search_directions` (
	`id` integer PRIMARY KEY,
	`run_id` integer,
	`series_id` integer,
	`mode` text NOT NULL,
	`use_company_profile` integer NOT NULL,
	`company_profile_id` integer,
	`use_job_profile` integer NOT NULL,
	`job_profile_id` integer,
	`use_industries` integer NOT NULL,
	`industries_json` text DEFAULT '[]' NOT NULL,
	`custom_text` text DEFAULT '' NOT NULL,
	`brief_json` text,
	`plan_json` text,
	`created_at` text NOT NULL,
	CONSTRAINT `fk_search_directions_run_id_search_runs_id_fk` FOREIGN KEY (`run_id`) REFERENCES `search_runs`(`id`),
	CONSTRAINT `fk_search_directions_series_id_research_series_id_fk` FOREIGN KEY (`series_id`) REFERENCES `research_series`(`id`),
	CONSTRAINT `fk_search_directions_company_profile_id_preference_profiles_id_fk` FOREIGN KEY (`company_profile_id`) REFERENCES `preference_profiles`(`id`),
	CONSTRAINT `fk_search_directions_job_profile_id_preference_profiles_id_fk` FOREIGN KEY (`job_profile_id`) REFERENCES `preference_profiles`(`id`),
	CONSTRAINT "search_directions_mode_check" CHECK(mode IN ('auto', 'choose', 'custom', 'free')),
	CONSTRAINT "search_directions_flags_check" CHECK(use_company_profile IN (0, 1) AND use_job_profile IN (0, 1) AND use_industries IN (0, 1))
);
--> statement-breakpoint
INSERT INTO `__new_search_directions`(`id`, `run_id`, `series_id`, `mode`, `use_company_profile`, `company_profile_id`, `use_job_profile`, `job_profile_id`, `use_industries`, `industries_json`, `custom_text`, `brief_json`, `plan_json`, `created_at`) SELECT `id`, `run_id`, `series_id`, `mode`, `use_company_profile`, `company_profile_id`, `use_job_profile`, `job_profile_id`, `use_industries`, `industries_json`, `custom_text`, `brief_json`, `plan_json`, `created_at` FROM `search_directions`;--> statement-breakpoint
DROP TABLE `search_directions`;--> statement-breakpoint
ALTER TABLE `__new_search_directions` RENAME TO `search_directions`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `search_directions_run` ON `search_directions` (`run_id`);--> statement-breakpoint
CREATE INDEX `search_directions_series` ON `search_directions` (`series_id`);