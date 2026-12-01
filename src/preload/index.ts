import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { AppApi, AppEvent } from '../shared/types'

const listeners = new Map<number, (event: AppEvent) => void>()
let nextId = 1
ipcRenderer.on('app:event', (_: IpcRendererEvent, event: AppEvent) => {
  for (const listener of listeners.values()) listener(event)
})

const api: AppApi = {
  app: {
    info: () => ipcRenderer.invoke('app:info')
  },
  auth: {
    status: () => ipcRenderer.invoke('auth:status'),
    login: () => ipcRenderer.invoke('auth:login'),
    cancelLogin: () => ipcRenderer.invoke('auth:cancel'),
    logout: () => ipcRenderer.invoke('auth:logout')
  },
  models: {
    list: () => ipcRenderer.invoke('models:list')
  },
  limits: {
    get: (refresh) => ipcRenderer.invoke('limits:get', refresh === true)
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    set: (settings) => ipcRenderer.invoke('settings:set', settings),
    getLanguage: () => ipcRenderer.invoke('settings:getLanguage'),
    setLanguage: (language) => ipcRenderer.invoke('settings:setLanguage', language),
    getTheme: () => ipcRenderer.invoke('settings:getTheme'),
    setTheme: (theme) => ipcRenderer.invoke('settings:setTheme', theme)
  },
  profile: {
    get: () => ipcRenderer.invoke('profile:get'),
    pickResume: () => ipcRenderer.invoke('profile:pickResume'),
    removeResume: () => ipcRenderer.invoke('profile:removeResume'),
    saveResumeText: (text) => ipcRenderer.invoke('profile:saveResumeText', text),
    savePreferences: (preferences) => ipcRenderer.invoke('profile:savePreferences', preferences),
    saveCriteria: (criteria) => ipcRenderer.invoke('profile:saveCriteria', criteria)
  },
  search: {
    preview: () => ipcRenderer.invoke('search:preview'),
    start: (previewId) => ipcRenderer.invoke('search:start', previewId),
    cancel: () => ipcRenderer.invoke('search:cancel'),
    isRunning: () => ipcRenderer.invoke('search:isRunning'),
    lastRun: () => ipcRenderer.invoke('search:lastRun')
  },
  dropped: {
    list: () => ipcRenderer.invoke('dropped:list'),
    restore: (id) => ipcRenderer.invoke('dropped:restore', id)
  },
  schedules: {
    list: () => ipcRenderer.invoke('schedules:list'),
    create: (input) => ipcRenderer.invoke('schedules:create', input),
    update: (id, input) => ipcRenderer.invoke('schedules:update', id, input),
    remove: (id) => ipcRenderer.invoke('schedules:remove', id)
  },
  jobs: {
    list: () => ipcRenderer.invoke('jobs:list'),
    setStatus: (id, status) => ipcRenderer.invoke('jobs:setStatus', id, status),
    setDate: (id, field, date) => ipcRenderer.invoke('jobs:setDate', id, field, date),
    setRating: (id, rating) => ipcRenderer.invoke('jobs:setRating', id, rating),
    setNote: (id, note) => ipcRenderer.invoke('jobs:setNote', id, note),
    setValidity: (id, validity, reason) => ipcRenderer.invoke('jobs:setValidity', id, validity, reason)
  },
  preferences: {
    state: () => ipcRenderer.invoke('preferences:state'),
    build: (kind) => ipcRenderer.invoke('preferences:build', kind),
    cancel: () => ipcRenderer.invoke('preferences:cancel')
  },
  companies: {
    list: () => ipcRenderer.invoke('companies:list'),
    add: (name) => ipcRenderer.invoke('companies:add', name),
    setRating: (id, rating) => ipcRenderer.invoke('companies:setRating', id, rating),
    setNote: (id, note) => ipcRenderer.invoke('companies:setNote', id, note),
    setListStatus: (id, status, reason) => ipcRenderer.invoke('companies:setListStatus', id, status, reason)
  },
  chat: {
    send: (text) => ipcRenderer.invoke('chat:send', text),
    abort: () => ipcRenderer.invoke('chat:abort'),
    reset: () => ipcRenderer.invoke('chat:reset')
  },
  onEvent: (listener) => {
    const id = nextId++
    listeners.set(id, listener)
    return id
  },
  offEvent: (id) => {
    listeners.delete(id)
  }
}

contextBridge.exposeInMainWorld('api', api)
