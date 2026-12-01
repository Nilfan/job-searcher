import type { Schedule, ScheduleInput } from '@contract/types'
import { onAppEvent } from '@/shared/api'
import { createStore, useStore } from '@/shared/lib'

const store = createStore<Schedule[]>([], (s) => {
  const load = async () => s.set(await window.api.schedules.list())
  void load()
  onAppEvent((e) => {
    if (e.type === 'schedules_changed' || e.type === 'search_finished') void load()
  })
  // Keeps "next launch" times fresh.
  setInterval(() => void load(), 60_000)
})

export function useSchedules(): Schedule[] {
  return useStore(store)
}

export async function createSchedule(input: ScheduleInput): Promise<void> {
  store.set(await window.api.schedules.create(input))
}

export async function updateSchedule(id: number, input: ScheduleInput): Promise<void> {
  store.set(await window.api.schedules.update(id, input))
}

export async function removeSchedule(id: number): Promise<void> {
  store.set(await window.api.schedules.remove(id))
}
