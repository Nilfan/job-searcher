-- Stage 3.8: the Ukraine checkbox becomes a list of exclusion countries (ISO codes), with the same meaning:
-- on -> ["UA"], off -> []. Blacklist entries and their reasons are not touched.
UPDATE `profile`
SET `criteria_json` = json_remove(
  json_set(
    `criteria_json`,
    '$.hard.excludedCompanyCountries',
    json(CASE WHEN json_extract(`criteria_json`, '$.hard.excludeUkraineLinkedCompanies') = 1 THEN '["UA"]' ELSE '[]' END)
  ),
  '$.hard.excludeUkraineLinkedCompanies'
)
WHERE `criteria_json` IS NOT NULL
  AND json_valid(`criteria_json`)
  AND json_type(`criteria_json`, '$.hard') = 'object'
  AND json_type(`criteria_json`, '$.hard.excludedCompanyCountries') IS NULL;
--> statement-breakpoint
-- Stored findings: `ukraineTies` becomes the Ukraine entry of `countryTies`; result, summary and evidence
-- (sources with dates) are kept; the old check recorded no kind of link.
UPDATE `jobs`
SET `finding_json` = json_remove(
  json_set(
    `finding_json`,
    '$.countryTies',
    json_array(json_object(
      'country', 'UA',
      'result', json_extract(`finding_json`, '$.ukraineTies.result'),
      'links', json('[]'),
      'summary', coalesce(json_extract(`finding_json`, '$.ukraineTies.summary'), ''),
      'evidence', json(coalesce(json_extract(`finding_json`, '$.ukraineTies.evidence'), '[]'))
    ))
  ),
  '$.ukraineTies'
)
WHERE json_valid(`finding_json`)
  AND json_type(`finding_json`, '$.ukraineTies') = 'object'
  AND json_type(`finding_json`, '$.countryTies') IS NULL;
--> statement-breakpoint
UPDATE `dropped_jobs`
SET `finding_json` = json_remove(
  json_set(
    `finding_json`,
    '$.countryTies',
    json_array(json_object(
      'country', 'UA',
      'result', json_extract(`finding_json`, '$.ukraineTies.result'),
      'links', json('[]'),
      'summary', coalesce(json_extract(`finding_json`, '$.ukraineTies.summary'), ''),
      'evidence', json(coalesce(json_extract(`finding_json`, '$.ukraineTies.evidence'), '[]'))
    ))
  ),
  '$.ukraineTies'
)
WHERE `finding_json` IS NOT NULL
  AND json_valid(`finding_json`)
  AND json_type(`finding_json`, '$.ukraineTies') = 'object'
  AND json_type(`finding_json`, '$.countryTies') IS NULL;
--> statement-breakpoint
-- The drop reason is now country-neutral.
UPDATE `dropped_jobs` SET `reason` = 'company_country' WHERE `reason` = 'ukraine_ties';
--> statement-breakpoint
UPDATE `search_runs`
SET `rejected_json` = replace(`rejected_json`, '"reason":"ukraine_ties"', '"reason":"company_country"')
WHERE `rejected_json` LIKE '%"reason":"ukraine_ties"%';
