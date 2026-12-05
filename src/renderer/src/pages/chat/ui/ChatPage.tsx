import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { ChatErrorKind } from '@contract/types'
import { useAiProvider } from '@/entities/ai-provider'
import { findModel, useChatSettings, useModels } from '@/entities/codex-model'
import { useSession } from '@/entities/session'
import { useAppEvent } from '@/shared/api'
import { translateError, useI18n, type MessageKey, type Translate } from '@/shared/i18n'
import { applyEvent, type Message } from '../model/messages'
import { useAiBusy } from '@/entities/ai-activity'

const HINTS: Partial<Record<ChatErrorKind, MessageKey>> = {
  not_logged_in: 'chat.hint.not_logged_in',
  usage_limit: 'chat.hint.usage_limit',
  network: 'chat.hint.network',
  busy: 'chat.hint.busy'
}

/** Plan 8.2: the hints that name the account. */
const CLAUDE_HINTS: Partial<Record<ChatErrorKind, MessageKey>> = {
  not_logged_in: 'chat.hint.claude.not_logged_in',
  usage_limit: 'chat.hint.claude.usage_limit'
}

function errorLine(t: Translate, error: { kind: ChatErrorKind; message: string }, claude: boolean): string {
  const detail = translateError(t, error.message)
  const hint = (claude && CLAUDE_HINTS[error.kind]) || HINTS[error.kind]
  return hint ? `${t(hint)} (${detail})` : detail
}

/**
 * Test chat: checks that the chosen account works (plan 8.2): ChatGPT through Codex, or Claude through the user's
 * Claude Code and claude.ai subscription, with the model and reasoning level picked in the menu. Not used by the search.
 */
export function ChatPage() {
  const { t } = useI18n()
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const bottom = useRef<HTMLDivElement>(null)
  const { signedIn: openaiReady } = useSession()
  const { models: openaiModels } = useModels(openaiReady)
  const { settings: openaiSettings, changes: openaiChanges } = useChatSettings()
  const ai = useAiProvider()
  const claude = ai.provider === 'claude'
  /** The chosen account is ready to answer. */
  const signedIn = claude ? ai.claudeReady : openaiReady
  const models = claude ? ai.claudeModels : openaiModels
  const settings = claude ? ai.claudeSettings : openaiSettings
  const changes = openaiChanges + ai.changes
  const providerName = t(claude ? 'provider.claude' : 'provider.openai')

  useAppEvent((event) => {
    if (event.type === 'text' || event.type === 'web_search' || event.type === 'done' || event.type === 'error')
      setMessages((m) => applyEvent(m, event))
  })

  // A model change or a sign-out starts a new chat; after a model change the chat says which model it uses.
  useEffect(() => {
    if (changes === 0) {
      setMessages([])
      return
    }
    const name = findModel(models, settings.model)?.displayName ?? t(claude ? 'models.claudeDefault' : 'models.default')
    const effort = settings.reasoningEffort ?? t('models.effortDefault')
    setMessages([{ role: 'note', text: t('models.changedWith', { provider: providerName, name, effort }) }])
    // Only a new change or a sign-in change resets the chat, not a later catalog or language update.
  }, [changes, signedIn])

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const busyAi = useAiBusy('chat')

  async function send() {
    const text = input.trim()
    if (!text || busy || !signedIn || busyAi.blocked) return
    setInput('')
    setBusy(true)
    setMessages((m) => [...m, { role: 'user', text }, { role: 'assistant', parts: [] }])
    try {
      await window.api.chat.send(text)
    } finally {
      setBusy(false)
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void send()
    }
  }

  async function newChat() {
    await window.api.chat.reset()
    setMessages([])
  }

  return (
    <div className="section chat">
      <div className="chat-head">
        <h2>{t('chat.title')}</h2>
        <span className="badge" title={t('chat.providerHint')}>
          {t('chat.provider', { provider: providerName })}
        </span>
        <button onClick={() => void newChat()} disabled={busy || !signedIn}>
          {t('chat.newChat')}
        </button>
      </div>
      <div className="messages">
        {/* Also under a note (e.g. after a switch): the hint says whether the chosen account can answer. */}
        {messages.every((m) => m.role === 'note') && (
          <p className="empty-state">
            {signedIn
              ? t(claude ? 'chat.emptyClaude' : 'chat.emptySignedIn')
              : t(claude ? 'chat.emptyClaudeUnavailable' : 'chat.emptySignedOut')}
          </p>
        )}
        {messages.map((m, i) => {
          if (m.role === 'user')
            return (
              <div key={i} className="msg user">
                {m.text}
              </div>
            )
          if (m.role === 'note')
            return (
              <div key={i} className="note">
                {m.text}
              </div>
            )
          return (
            <div key={i} className="msg assistant">
              {m.parts.map((p) =>
                p.kind === 'text' ? (
                  <div key={p.id} className="text">
                    {p.text}
                  </div>
                ) : (
                  <div key={p.id} className="search">
                    {t('chat.webSearch', { query: p.query || '…' })}
                  </div>
                )
              )}
              {m.parts.length === 0 && !m.error && busy && i === messages.length - 1 && (
                <div className="pending">{t('chat.thinking')}</div>
              )}
              {m.error && <div className="error">{errorLine(t, m.error, claude)}</div>}
              {m.usage && (
                <div className="usage">
                  {t(claude ? 'chat.usageClaude' : 'chat.usage', {
                    input: m.usage.input,
                    cached: m.usage.cachedInput,
                    output: m.usage.output,
                    reasoning: m.usage.reasoning
                  })}
                </div>
              )}
            </div>
          )
        })}
        <div ref={bottom} />
      </div>
      <div className="composer">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKeyDown}
          disabled={!signedIn}
          placeholder={
            signedIn ? t('chat.placeholder') : t(claude ? 'chat.placeholderClaude' : 'chat.placeholderSignedOut')
          }
          rows={3}
        />
        {busy ? (
          <button onClick={() => void window.api.chat.abort()}>{t('chat.stop')}</button>
        ) : (
          <button
            onClick={() => void send()}
            disabled={!signedIn || !input.trim() || busyAi.blocked}
            title={busyAi.reason}
          >
            {t('chat.send')}
          </button>
        )}
      </div>
    </div>
  )
}
