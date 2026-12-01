import { useSyncExternalStore } from 'react'

/** A tiny shared state container: every component reading it sees the same value. */
export interface Store<T> {
  get(): T
  set(next: T | ((prev: T) => T)): void
  subscribe(listener: () => void): () => void
}

/** `start` runs once, on the first subscription: load data and subscribe to main-process events there. */
export function createStore<T>(initial: T, start?: (store: Store<T>) => void): Store<T> {
  let value = initial
  let started = false
  const listeners = new Set<() => void>()
  const store: Store<T> = {
    get: () => value,
    set(next) {
      value = typeof next === 'function' ? (next as (prev: T) => T)(value) : next
      for (const listener of listeners) listener()
    },
    subscribe(listener) {
      listeners.add(listener)
      if (!started) {
        started = true
        start?.(store)
      }
      return () => {
        listeners.delete(listener)
      }
    }
  }
  return store
}

export function useStore<T>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get)
}
