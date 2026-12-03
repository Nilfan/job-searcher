-- The "Preferred role type" choice (IC / manager, plan 7.5) is removed from About me and from the search prompt:
-- its stored value goes too, with the "titles without Senior are fine" flag it replaced (not read since 7.5).
-- Preferred roles and all other rules stay.
UPDATE `profile`
SET `criteria_json` = json_remove(`criteria_json`, '$.soft.preferredRoleType', '$.soft.allowNonSeniorTitles')
WHERE `criteria_json` IS NOT NULL
  AND json_valid(`criteria_json`)
  AND json_type(`criteria_json`, '$.soft') = 'object';
