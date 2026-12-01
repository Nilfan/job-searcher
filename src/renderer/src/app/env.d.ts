import type { AppApi } from '@contract/types'

declare global {
  interface Window {
    api: AppApi
  }
}
