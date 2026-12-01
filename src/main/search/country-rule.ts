import { countryCode, countryName } from '../../shared/search/countries'
import type { CountryTie, JobFinding } from '../../shared/search/result'

/**
 * The company-country hard rule (Stage 3.8), applied by the app on top of the model: a job is excluded only for a
 * CONFIRMED link to one of the user's countries, with at least one kind of link and evidence. "unverified",
 * "no_evidence_found", a confirmation without evidence, or a country outside the list never exclude. The result
 * changes nothing about the company itself (stars, notes, list status).
 */
export function confirmedCountryTie(job: JobFinding, countries: readonly string[]): CountryTie | null {
  if (countries.length === 0) return null
  return (
    job.countryTies.find((t) => {
      const code = countryCode(t.country)
      return (
        code !== null &&
        countries.includes(code) &&
        t.result === 'confirmed' &&
        t.links.length > 0 &&
        t.evidence.length > 0
      )
    }) ?? null
  )
}

/** Plain explanation of why the rule applies, e.g. "confirmed office in Ukraine (UA): <summary>". */
export function countryTieReason(tie: CountryTie): string {
  const code = countryCode(tie.country) ?? tie.country
  const links = tie.links.map((l) => l.replace('_', ' ')).join(', ')
  return `confirmed ${links} in ${countryName(code, 'en')} (${code})${tie.summary ? `: ${tie.summary}` : ''}`
}
