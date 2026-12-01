import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { ChatErrorKind } from '@contract/types'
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

function errorLine(t: Translate, error: { kind: ChatErrorKind; message: string }): string {
  const detail = translateError(t, error.message)
  const hint = HINTS[error.kind]
  return hint ? `${t(hint)} (${detail})` : detail
}

/** Test chat: checks that the ChatGPT subscription works. Not used by the search. */
export function ChatPage() {
  const { t } = useI18n()
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const bottom = useRef<HTMLDivElement>(null)
  const { signedIn } = useSession()
  const { models } = useModels(signedIn)
  const { settings, changes } = useChatSettings()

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
    const name = findModel(models, settings.model)?.displayName ?? t('models.default')
    const effort = settings.reasoningEffort ?? t('models.effortDefault')
    setMessages([{ role: 'note', text: t('models.changed', { name, effort }) }])
    // Only a new change or a sign-in change resets the chat, not a later catalog or language update.
  }, [changes, signedIn])

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const ai = useAiBusy('chat')

  async function send() {
    const text = input.trim()
    if (!text || busy || !signedIn || ai.blocked) return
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
        <button onClick={() => void newChat()} disabled={busy || !signedIn}>
          {t('chat.newChat')}
        </button>
      </div>
      <div className="messages">
        {messages.length === 0 && (
          <p className="empty-state">{signedIn ? t('chat.emptySignedIn') : t('chat.emptySignedOut')}</p>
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
              {m.error && <div className="error">{errorLine(t, m.error)}</div>}
              {m.usage && (
                <div className="usage">
                  {t('chat.usage', {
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
          placeholder={signedIn ? t('chat.placeholder') : t('chat.placeholderSignedOut')}
          rows={3}
        />
        {busy ? (
          <button onClick={() => void window.api.chat.abort()}>{t('chat.stop')}</button>
        ) : (
          <button onClick={() => void send()} disabled={!signedIn || !input.trim() || ai.blocked} title={ai.reason}>
            {t('chat.send')}
          </button>
        )}
      </div>
    </div>
  )
}
