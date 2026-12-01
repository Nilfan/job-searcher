import type { AuthStatus } from '@contract/types'
import { onAppEvent } from '@/shared/api'
import { createStore, useStore } from '@/shared/lib'

interface SessionState {
  /** null while the first status check runs. */
  auth: AuthStatus | null
  /** Sign-in page URL while a login is in progress. */
  loginUrl: string | null
}

const store = createStore<SessionState>({ auth: null, loginUrl: null }, (s) => {
  void refreshSession()
  onAppEvent((event) => {
    if (event.type === 'login_url') s.set((cur) => ({ ...cur, loginUrl: event.url }))
  })
})

const setAuth = (auth: AuthStatus) => store.set((cur) => ({ ...cur, auth }))

export async function refreshSession(): Promise<void> {
  setAuth(await window.api.auth.status())
}

/** Opens the ChatGPT sign-in page; resolves when the login process ends. */
export async function login(): Promise<void> {
  store.set({ auth: { state: 'logging_in' }, loginUrl: null })
  const auth = await window.api.auth.login()
  store.set({ auth, loginUrl: null })
}

export function cancelLogin(): void {
  void window.api.auth.cancelLogin()
}

export async function logout(): Promise<void> {
  setAuth(await window.api.auth.logout())
}

/** Sign-in state of the app's own Codex home; shared by every component. */
export function useSession(): SessionState & { signedIn: boolean } {
  const state = useStore(store)
  return { ...state, signedIn: state.auth?.state === 'signed_in' }
}
