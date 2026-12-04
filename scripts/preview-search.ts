/**
 * Prints the search prompt and the output JSON Schema built from default settings.
 * No Codex call, no plan usage. The real run uses the resume and preferences from the app's database.
 * Usage: npm run search:preview [-- --schema]
 */
import { DEFAULT_CRITERIA, DEFAULT_PREFERENCES } from '../src/main/search/defaults'
import { DEFAULT_MAX_BATCHES, buildSearchPrompt } from '../src/main/search/prompt'
import { searchResultJsonSchema } from '../src/shared/search/result'

if (process.argv.includes('--schema')) {
  console.log(JSON.stringify(searchResultJsonSchema(), null, 2))
} else {
  console.log(
    buildSearchPrompt({
      resume: { fileName: 'resume-example.txt', edited: false, text: '(resume text from the uploaded file goes here)' },
      preferences: DEFAULT_PREFERENCES,
      criteria: DEFAULT_CRITERIA,
      companies: [],
      seenJobs: [],
      params: {
        now: new Date().toISOString(),
        timezone: 'Asia/Yerevan',
        maxJobs: 5,
        maxRejected: 15,
        language: 'en',
        maxBatches: DEFAULT_MAX_BATCHES
      }
    })
  )
}
