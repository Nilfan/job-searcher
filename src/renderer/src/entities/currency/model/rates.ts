import type { RatesState } from '@contract/search/currencies'
import { createStore, useStore } from '@/shared/lib'

/**
 * Plan 7.16: exchange rates, asked once per app session (the main process caches them until the source's next
 * update). Typing a salary only converts with what is here: no request per keystroke.
 */
const ratesStore = createStore<RatesState>({ status: 'loading', rates: null, failed: false }, (store) => {
  void window.api.rates
    .get()
    .then((state) => store.set(state))
    .catch(() => store.set({ status: 'unavailable', rates: null, failed: true }))
})

export function useExchangeRates(): RatesState {
  return useStore(ratesStore)
}

/** Asks again (after a failure or for outdated rates). */
export async function retryExchangeRates(): Promise<void> {
  const prev = ratesStore.get()
  ratesStore.set({ ...prev, status: prev.rates ? prev.status : 'loading' })
  try {
    ratesStore.set(await window.api.rates.get(true))
  } catch {
    ratesStore.set({ ...prev, failed: true })
  }
}
