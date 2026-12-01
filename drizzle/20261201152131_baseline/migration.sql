CREATE TABLE `companies` (
	`id` integer PRIMARY KEY,
	`name` text NOT NULL,
	`normalized_name` text NOT NULL UNIQUE,
	`status` text,
	`reason` text DEFAULT '' NOT NULL,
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
	CONSTRAINT "companies_status_check" CHECK(status IS NULL OR status IN ('rejected', 'excluded', 'known', 'needs_clarification')),
	CONSTRAINT "companies_rating_check" CHECK(rating IS NULL OR rating IN (1, 2, 3, 4)),
	CONSTRAINT "companies_origin_check" CHECK(origin IN ('legacy_list', 'search', 'user'))
);
--> statement-breakpoint
CREATE TABLE `dropped_jobs` (
	`id` integer PRIMARY KEY,
	`key` text NOT NULL UNIQUE,
	`company` text NOT NULL,
	`title` text,
	`url` text,
	`reason` text NOT NULL,
	`details` text NOT NULL,
	`summary` text DEFAULT '' NOT NULL,
	`locations_json` text DEFAULT '[]' NOT NULL,
	`tech_stack_json` text DEFAULT '[]' NOT NULL,
	`finding_json` text,
	`first_seen_at` text NOT NULL,
	`last_seen_at` text NOT NULL,
	`times_seen` integer DEFAULT 1 NOT NULL,
	`last_run_id` integer,
	`restored_job_id` integer,
	`restored_at` text
);
--> statement-breakpoint
CREATE TABLE `feedback_revisions` (
	`kind` text PRIMARY KEY,
	`revision` integer DEFAULT 0 NOT NULL,
	CONSTRAINT "feedback_revisions_kind_check" CHECK(kind IN ('company', 'job'))
);
--> statement-breakpoint
CREATE TABLE `industries` (
	`id` integer PRIMARY KEY,
	`name` text NOT NULL,
	`normalized_name` text NOT NULL UNIQUE,
	`origin` text NOT NULL,
	`explanation` text DEFAULT '' NOT NULL,
	`examples_json` text DEFAULT '[]' NOT NULL,
	`selected` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "industries_origin_check" CHECK(origin IN ('model', 'user')),
	CONSTRAINT "industries_selected_check" CHECK(selected IN (0, 1))
);
--> statement-breakpoint
CREATE TABLE `job_assessments` (
	`id` integer PRIMARY KEY,
	`job_id` integer NOT NULL,
	`run_id` integer,
	`interest` text NOT NULL,
	`constraints_fit` text NOT NULL,
	`confirmation` text NOT NULL,
	`reasons_json` text DEFAULT '[]' NOT NULL,
	`components_json` text DEFAULT '{}' NOT NULL,
	`version` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT `fk_job_assessments_job_id_jobs_id_fk` FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_job_assessments_run_id_search_runs_id_fk` FOREIGN KEY (`run_id`) REFERENCES `search_runs`(`id`),
	CONSTRAINT "job_assessments_interest_check" CHECK(interest IN ('high', 'medium', 'low', 'unknown')),
	CONSTRAINT "job_assessments_fit_check" CHECK(constraints_fit IN ('fits', 'violates', 'unclear')),
	CONSTRAINT "job_assessments_confirmation_check" CHECK(confirmation IN ('confirmed', 'partial', 'unconfirmed'))
);
--> statement-breakpoint
CREATE TABLE `jobs` (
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
	`validity_reason` text,
	`validity_checked_at` text,
	`brief_json` text,
	`brief_updated_at` text,
	CONSTRAINT `fk_jobs_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`),
	CONSTRAINT "jobs_user_status_check" CHECK(user_status IS NULL OR user_status IN ('applied', 'interview', 'rejected', 'not_suitable')),
	CONSTRAINT "jobs_rating_check" CHECK(rating IS NULL OR rating IN (1, 2, 3, 4, 5)),
	CONSTRAINT "jobs_validity_check" CHECK(validity IN ('unchecked', 'open', 'unconfirmed', 'closed', 'wrong_location', 'duplicate', 'source_unavailable'))
);
--> statement-breakpoint
CREATE TABLE `preference_profiles` (
	`id` integer PRIMARY KEY,
	`kind` text NOT NULL,
	`version` integer NOT NULL,
	`content_json` text NOT NULL,
	`source_refs_json` text DEFAULT '[]' NOT NULL,
	`snapshot_json` text DEFAULT '[]' NOT NULL,
	`input_revision` integer NOT NULL,
	`model` text,
	`created_at` text NOT NULL,
	CONSTRAINT `preference_profiles_kind_version` UNIQUE(`kind`,`version`),
	CONSTRAINT "preference_profiles_kind_check" CHECK(kind IN ('company', 'job'))
);
--> statement-breakpoint
CREATE TABLE `profile` (
	`id` integer PRIMARY KEY,
	`resume_file_name` text,
	`resume_text` text,
	`resume_uploaded_at` text,
	`countries_json` text NOT NULL,
	`min_salary` real,
	`currency` text NOT NULL,
	`wishes` text NOT NULL,
	`updated_at` text NOT NULL,
	`resume_edited_at` text,
	`criteria_json` text,
	CONSTRAINT "profile_single_row" CHECK(id = 1)
);
--> statement-breakpoint
CREATE TABLE `research_series` (
	`id` integer PRIMARY KEY,
	`started_at` text NOT NULL,
	`note` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE `research_steps` (
	`id` integer PRIMARY KEY,
	`run_id` integer NOT NULL,
	`series_id` integer,
	`direction_id` integer,
	`stage` text NOT NULL,
	`status` text NOT NULL,
	`queries_json` text DEFAULT '[]' NOT NULL,
	`sources_json` text DEFAULT '[]' NOT NULL,
	`entities_json` text DEFAULT '[]' NOT NULL,
	`result_json` text,
	`error` text,
	`exhausted` integer DEFAULT false NOT NULL,
	`started_at` text NOT NULL,
	`finished_at` text,
	CONSTRAINT `fk_research_steps_run_id_search_runs_id_fk` FOREIGN KEY (`run_id`) REFERENCES `search_runs`(`id`),
	CONSTRAINT `fk_research_steps_series_id_research_series_id_fk` FOREIGN KEY (`series_id`) REFERENCES `research_series`(`id`),
	CONSTRAINT `fk_research_steps_direction_id_search_directions_id_fk` FOREIGN KEY (`direction_id`) REFERENCES `search_directions`(`id`),
	CONSTRAINT "research_steps_stage_check" CHECK(stage IN ('plan', 'discovery', 'verification', 'salary', 'ranking')),
	CONSTRAINT "research_steps_status_check" CHECK(status IN ('running', 'done', 'failed', 'cancelled')),
	CONSTRAINT "research_steps_exhausted_check" CHECK(exhausted IN (0, 1))
);
--> statement-breakpoint
CREATE TABLE `run_jobs` (
	`run_id` integer NOT NULL,
	`job_id` integer NOT NULL,
	`change` text NOT NULL,
	CONSTRAINT `run_jobs_pk` PRIMARY KEY(`run_id`, `job_id`),
	CONSTRAINT `fk_run_jobs_run_id_search_runs_id_fk` FOREIGN KEY (`run_id`) REFERENCES `search_runs`(`id`),
	CONSTRAINT `fk_run_jobs_job_id_jobs_id_fk` FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`),
	CONSTRAINT "run_jobs_change_check" CHECK(change IN ('new', 'seen'))
);
--> statement-breakpoint
CREATE TABLE `salary_facts` (
	`id` integer PRIMARY KEY,
	`job_id` integer,
	`company_id` integer,
	`kind` text NOT NULL,
	`component` text NOT NULL,
	`min` real,
	`max` real,
	`currency` text NOT NULL,
	`period` text NOT NULL,
	`country` text NOT NULL,
	`level` text,
	`sources_json` text DEFAULT '[]' NOT NULL,
	`quote` text DEFAULT '' NOT NULL,
	`checked_at` text NOT NULL,
	`confidence` text,
	`origin` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT `fk_salary_facts_job_id_jobs_id_fk` FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_salary_facts_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE CASCADE,
	CONSTRAINT "salary_facts_kind_check" CHECK(kind IN ('job_posting_range', 'company_salary_guide', 'comparable_role', 'employee_reported', 'market_reference', 'estimate')),
	CONSTRAINT "salary_facts_component_check" CHECK(component IN ('base', 'bonus', 'equity', 'total_compensation', 'b2b_rate')),
	CONSTRAINT "salary_facts_period_check" CHECK(period IN ('year', 'month', 'day', 'hour')),
	CONSTRAINT "salary_facts_confidence_check" CHECK(confidence IS NULL OR confidence IN ('high', 'medium', 'low')),
	CONSTRAINT "salary_facts_origin_check" CHECK(origin IN ('finding', 'research')),
	CONSTRAINT "salary_facts_owner_check" CHECK(job_id IS NOT NULL OR company_id IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE `schedules` (
	`id` integer PRIMARY KEY,
	`kind` text NOT NULL,
	`dates_json` text DEFAULT '[]' NOT NULL,
	`weekdays_json` text DEFAULT '[]' NOT NULL,
	`time` text NOT NULL,
	`anchor_date` text,
	`enabled` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`last_handled_at` text NOT NULL,
	`last_result` text,
	`last_result_at` text,
	`last_run_id` integer,
	`run_if_recent` integer DEFAULT false NOT NULL,
	CONSTRAINT "schedules_kind_check" CHECK(kind IN ('dates', 'weekly', 'biweekly'))
);
--> statement-breakpoint
CREATE TABLE `search_directions` (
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
	CONSTRAINT "search_directions_mode_check" CHECK(mode IN ('auto', 'choose', 'custom')),
	CONSTRAINT "search_directions_flags_check" CHECK(use_company_profile IN (0, 1) AND use_job_profile IN (0, 1) AND use_industries IN (0, 1))
);
--> statement-breakpoint
CREATE TABLE `search_runs` (
	`id` integer PRIMARY KEY,
	`status` text NOT NULL,
	`adapter` text NOT NULL,
	`model` text,
	`started_at` text NOT NULL,
	`finished_at` text,
	`error` text,
	`notes` text,
	`queries_json` text DEFAULT '[]' NOT NULL,
	`rejected_json` text DEFAULT '[]' NOT NULL,
	`raw_output` text,
	`trigger` text DEFAULT 'manual' NOT NULL,
	`prompt` text,
	`series_id` integer,
	CONSTRAINT `fk_search_runs_series_id_research_series_id_fk` FOREIGN KEY (`series_id`) REFERENCES `research_series`(`id`)
);
--> statement-breakpoint
CREATE INDEX `companies_status` ON `companies` (`status`) WHERE "companies"."status" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `job_assessments_job` ON `job_assessments` (`job_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `jobs_ats` ON `jobs` (`ats_provider`,`ats_job_id`) WHERE "jobs"."ats_job_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `jobs_company` ON `jobs` (`company_id`);--> statement-breakpoint
CREATE INDEX `research_steps_run` ON `research_steps` (`run_id`);--> statement-breakpoint
CREATE INDEX `salary_facts_job` ON `salary_facts` (`job_id`);--> statement-breakpoint
CREATE INDEX `salary_facts_company` ON `salary_facts` (`company_id`);--> statement-breakpoint
CREATE INDEX `search_directions_run` ON `search_directions` (`run_id`);--> statement-breakpoint
CREATE INDEX `search_directions_series` ON `search_directions` (`series_id`);