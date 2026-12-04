ALTER TABLE `profile` ADD `retired_domains_json` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `profile` ADD `domains_to_offer_json` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
-- Plan 7.10. The soft group of the search rules is removed.
-- 1) "Interesting product domains" are kept as history and offered as interest areas (never added silently).
UPDATE `profile`
SET `retired_domains_json` = json_extract(`criteria_json`, '$.soft.interestingDomains'),
    `domains_to_offer_json` = json_extract(`criteria_json`, '$.soft.interestingDomains')
WHERE `criteria_json` IS NOT NULL
  AND json_valid(`criteria_json`)
  AND json_type(`criteria_json`, '$.soft.interestingDomains') = 'array';
--> statement-breakpoint
-- 2) "Preferred roles" become the target roles of the role rules (kept as they were, now a required match),
--    unless target roles are already set.
UPDATE `profile`
SET `criteria_json` = json_set(`criteria_json`, '$.hard.targetRoles', json_extract(`criteria_json`, '$.soft.preferredRoles'))
WHERE `criteria_json` IS NOT NULL
  AND json_valid(`criteria_json`)
  AND json_type(`criteria_json`, '$.hard') = 'object'
  AND json_type(`criteria_json`, '$.hard.targetRoles') IS NULL
  AND json_type(`criteria_json`, '$.soft.preferredRoles') = 'array';
--> statement-breakpoint
-- 3) The soft group itself goes.
UPDATE `profile`
SET `criteria_json` = json_remove(`criteria_json`, '$.soft')
WHERE `criteria_json` IS NOT NULL
  AND json_valid(`criteria_json`)
  AND json_type(`criteria_json`, '$.soft') IS NOT NULL;
