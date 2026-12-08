import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { AppApi, AppEvent } from '../shared/types'

const listeners = new Map<number, (event: AppEvent) => void>()
let nextId = 1
ipcRenderer.on('app:event', (_: IpcRendererEvent, event: AppEvent) => {
  for (const listener of listeners.values()) listener(event)
})

const api: AppApi = {
  app: {
    info: () => ipcRenderer.invoke('app:info'),
    setUnsavedChanges: (unsaved) => ipcRenderer.send('app:unsavedChanges', unsaved === true)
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
  rates: {
    get: (force) => ipcRenderer.invoke('rates:get', force === true)
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    set: (settings) => ipcRenderer.invoke('settings:set', settings),
    getLanguage: () => ipcRenderer.invoke('settings:getLanguage'),
    setLanguage: (language) => ipcRenderer.invoke('settings:setLanguage', language),
    getProvider: () => ipcRenderer.invoke('settings:getProvider'),
    setProvider: (provider) => ipcRenderer.invoke('settings:setProvider', provider),
    getClaudeChat: () => ipcRenderer.invoke('settings:getClaudeChat'),
    setClaudeChat: (settings) => ipcRenderer.invoke('settings:setClaudeChat', settings),
    getTheme: () => ipcRenderer.invoke('settings:getTheme'),
    setTheme: (theme) => ipcRenderer.invoke('settings:setTheme', theme)
  },
  profile: {
    get: () => ipcRenderer.invoke('profile:get'),
    pickResume: () => ipcRenderer.invoke('profile:pickResume'),
    removeResume: () => ipcRenderer.invoke('profile:removeResume'),
    saveResumeText: (text) => ipcRenderer.invoke('profile:saveResumeText', text),
    summarizeResume: (choice) => ipcRenderer.invoke('profile:summarizeResume', choice),
    cancelSummary: () => ipcRenderer.invoke('profile:cancelSummary'),
    markSummaryCurrent: () => ipcRenderer.invoke('profile:markSummaryCurrent'),
    importRoles: () => ipcRenderer.invoke('profile:importRoles'),
    cancelImportRoles: () => ipcRenderer.invoke('profile:cancelImportRoles'),
    savePreferences: (preferences) => ipcRenderer.invoke('profile:savePreferences', preferences),
    saveCriteria: (criteria) => ipcRenderer.invoke('profile:saveCriteria', criteria),
    save: (changes) => ipcRenderer.invoke('profile:save', changes),
    adoptRetiredDomain: (domain) => ipcRenderer.invoke('profile:adoptRetiredDomain', domain),
    dismissRetiredDomains: () => ipcRenderer.invoke('profile:dismissRetiredDomains')
  },
  search: {
    launchState: () => ipcRenderer.invoke('search:launchState'),
    preview: (draft, fingerprint) => ipcRenderer.invoke('search:preview', draft, fingerprint),
    suggestDirections: (draft) => ipcRenderer.invoke('search:suggestDirections', draft),
    cancelDirections: () => ipcRenderer.invoke('search:cancelDirections'),
    saveBlock: (block, draft) => ipcRenderer.invoke('search:saveBlock', block, draft),
    start: (previewId) => ipcRenderer.invoke('search:start', previewId),
    cancel: () => ipcRenderer.invoke('search:cancel'),
    isRunning: () => ipcRenderer.invoke('search:isRunning'),
    lastRun: () => ipcRenderer.invoke('search:lastRun')
  },
  data: {
    summary: () => ipcRenderer.invoke('data:summary'),
    clear: (part) => ipcRenderer.invoke('data:clear', part)
  },
  dropped: {
    list: () => ipcRenderer.invoke('dropped:list'),
    restore: (id) => ipcRenderer.invoke('dropped:restore', id),
    liftCompanyExclusion: (companyId, droppedIds) =>
      ipcRenderer.invoke('dropped:liftCompanyExclusion', companyId, droppedIds)
  },
  schedules: {
    list: () => ipcRenderer.invoke('schedules:list'),
    create: (input) => ipcRenderer.invoke('schedules:create', input),
    update: (id, input) => ipcRenderer.invoke('schedules:update', id, input),
    remove: (id) => ipcRenderer.invoke('schedules:remove', id)
  },
  jobs: {
    delete: (id) => ipcRenderer.invoke('jobs:delete', id),
    list: () => ipcRenderer.invoke('jobs:list'),
    setStatus: (id, status) => ipcRenderer.invoke('jobs:setStatus', id, status),
    setDate: (id, field, date) => ipcRenderer.invoke('jobs:setDate', id, field, date),
    setRating: (id, rating) => ipcRenderer.invoke('jobs:setRating', id, rating),
    setNote: (id, note) => ipcRenderer.invoke('jobs:setNote', id, note),
    setValidity: (id, validity, reason) => ipcRenderer.invoke('jobs:setValidity', id, validity, reason),
    verify: (id) => ipcRenderer.invoke('jobs:verify', id),
    verifyState: () => ipcRenderer.invoke('jobs:verifyState'),
    cancelVerify: () => ipcRenderer.invoke('jobs:cancelVerify'),
    checkImport: (url) => ipcRenderer.invoke('jobs:checkImport', url),
    import: (url, choice) => ipcRenderer.invoke('jobs:import', url, choice),
    importState: () => ipcRenderer.invoke('jobs:importState'),
    cancelImport: () => ipcRenderer.invoke('jobs:cancelImport')
  },
  preferences: {
    state: () => ipcRenderer.invoke('preferences:state'),
    build: (kind) => ipcRenderer.invoke('preferences:build', kind),
    cancel: () => ipcRenderer.invoke('preferences:cancel'),
    clear: (kind) => ipcRenderer.invoke('preferences:clear', kind),
    setEnabled: (profileId, index, enabled) => ipcRenderer.invoke('preferences:setEnabled', profileId, index, enabled),
    dismiss: (profileId, index) => ipcRenderer.invoke('preferences:dismiss', profileId, index),
    addCustom: (kind, text, direction) => ipcRenderer.invoke('preferences:addCustom', kind, text, direction),
    updateCustom: (id, text, direction) => ipcRenderer.invoke('preferences:updateCustom', id, text, direction),
    setCustomEnabled: (id, enabled) => ipcRenderer.invoke('preferences:setCustomEnabled', id, enabled),
    deleteCustom: (id) => ipcRenderer.invoke('preferences:deleteCustom', id)
  },
  interestAreas: {
    list: () => ipcRenderer.invoke('interestAreas:list'),
    add: (input) => ipcRenderer.invoke('interestAreas:add', input),
    update: (id, input) => ipcRenderer.invoke('interestAreas:update', id, input),
    setActive: (id, active) => ipcRenderer.invoke('interestAreas:setActive', id, active),
    remove: (id) => ipcRenderer.invoke('interestAreas:remove', id),
    suggestState: () => ipcRenderer.invoke('interestAreas:suggestState'),
    suggest: () => ipcRenderer.invoke('interestAreas:suggest'),
    cancelSuggest: () => ipcRenderer.invoke('interestAreas:cancelSuggest'),
    pickSuggestions: (at, indexes) => ipcRenderer.invoke('interestAreas:pickSuggestions', at, indexes),
    dismissSuggestions: () => ipcRenderer.invoke('interestAreas:dismissSuggestions')
  },
  companies: {
    delete: (id) => ipcRenderer.invoke('companies:delete', id),
    list: () => ipcRenderer.invoke('companies:list'),
    add: (name) => ipcRenderer.invoke('companies:add', name),
    setRating: (id, rating) => ipcRenderer.invoke('companies:setRating', id, rating),
    setNote: (id, note) => ipcRenderer.invoke('companies:setNote', id, note),
    setListStatus: (id, status) => ipcRenderer.invoke('companies:setListStatus', id, status),
    setNameAmbiguous: (id, ambiguous) => ipcRenderer.invoke('companies:setNameAmbiguous', id, ambiguous),
    chooseCandidate: (id, index) => ipcRenderer.invoke('companies:chooseCandidate', id, index),
    setBasicInfo: (id, values) => ipcRenderer.invoke('companies:setBasicInfo', id, values)
  },
  notifications: {
    list: () => ipcRenderer.invoke('notifications:list'),
    dismiss: (id) => ipcRenderer.invoke('notifications:dismiss', id)
  },
  ai: {
    current: () => ipcRenderer.invoke('ai:current')
  },
  companyInfo: {
    plan: (ids, updateExisting) => ipcRenderer.invoke('companyInfo:plan', ids, updateExisting),
    fill: (ids, model, effort, updateExisting, provider) =>
      ipcRenderer.invoke('companyInfo:fill', ids, model, effort, updateExisting, provider),
    state: () => ipcRenderer.invoke('companyInfo:state'),
    cancel: () => ipcRenderer.invoke('companyInfo:cancel')
  },
  salary: {
    plan: (ids, refresh) => ipcRenderer.invoke('salary:plan', ids, refresh),
    fill: (ids, model, effort, refresh, provider) =>
      ipcRenderer.invoke('salary:fill', ids, model, effort, refresh, provider),
    state: () => ipcRenderer.invoke('salary:state'),
    cancel: () => ipcRenderer.invoke('salary:cancel')
  },
  claude: {
    status: (refresh) => ipcRenderer.invoke('claude:status', refresh),
    login: () => ipcRenderer.invoke('claude:login'),
    cancelLogin: () => ipcRenderer.invoke('claude:cancelLogin'),
    setConnected: (connected) => ipcRenderer.invoke('claude:setConnected', connected),
    models: () => ipcRenderer.invoke('claude:models'),
    limits: () => ipcRenderer.invoke('claude:limits')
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
