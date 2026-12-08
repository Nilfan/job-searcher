import type { CompanyListStatus } from '@contract/search/request'
import type { BasicValues } from '@contract/search/company-info-constants'
import type { CompanyRecord } from '@contract/types'
import { onAppEvent } from '@/shared/api'
import { createStore, useStore } from '@/shared/lib'

interface CompaniesState {
  companies: CompanyRecord[]
  /** Raw error from the last load; translate it where it is shown. */
  error: unknown
}

const store = createStore<CompaniesState>({ companies: [], error: null }, (s) => {
  const load = () =>
    window.api.companies.list().then(
      (companies) => s.set({ companies, error: null }),
      (error: unknown) => s.set((cur) => ({ ...cur, error }))
    )
  void load()
  onAppEvent((e) => {
    // A search or a restored job may create company cards; job counts change with them.
    if (e.type === 'companies_changed' || e.type === 'jobs_changed' || e.type === 'search_finished') void load()
  })
})

/** Every company card, shared by all screens. */
export function useCompanies(): CompaniesState {
  return useStore(store)
}

const apply = (companies: CompanyRecord[]) => store.set({ companies, error: null })

/** Adds a company by name only and returns the new card. Throws E:companyExists when the name matches a card. */
export async function addCompany(name: string): Promise<CompanyRecord | null> {
  const before = new Set(store.get().companies.map((c) => c.id))
  const companies = await window.api.companies.add(name)
  apply(companies)
  return companies.find((c) => !before.has(c.id)) ?? null
}

export async function setCompanyRating(id: number, rating: number | null): Promise<void> {
  apply(await window.api.companies.setRating(id, rating))
}

export async function setCompanyNote(id: number, note: string | null): Promise<void> {
  apply(await window.api.companies.setNote(id, note))
}

export async function setCompanyListStatus(id: number, status: CompanyListStatus): Promise<void> {
  apply(await window.api.companies.setListStatus(id, status))
}

export async function setCompanyNameAmbiguous(id: number, ambiguous: boolean): Promise<void> {
  apply(await window.api.companies.setNameAmbiguous(id, ambiguous))
}

/** Plan 7.17: the organisation an ambiguous name means, by its index among the last lookup's candidates. */
export async function chooseCompanyCandidate(id: number, index: number): Promise<void> {
  apply(await window.api.companies.chooseCandidate(id, index))
}

/** Basic information typed in by the user; an empty value clears the field. */
export async function setCompanyBasicInfo(id: number, values: Partial<BasicValues>): Promise<void> {
  apply(await window.api.companies.setBasicInfo(id, values))
}
