import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { ChatErrorKind, ChatEvent } from '../../../shared/types'
import { translateError, useI18n, type MessageKey, type Translate } from '../i18n'

type Part = { kind: 'text'; id: string; text: string } | { kind: 'search'; id: string; query: string }
export type Message =
  | { role: 'user'; text: string }
  | {
      role: 'assistant'
      parts: Part[]
      error?: { kind: ChatErrorKind; message: string }
      usage?: { input: number; cachedInput: number; output: number; reasoning: number }
    }
  | { role: 'note'; text: string }

function applyEvent(messages: Message[], event: ChatEvent): Message[] {
  const last = messages.at(-1)
  if (!last || last.role !== 'assistant') return messages
  const parts = [...last.parts]
  let next: Message = { ...last, parts }
  if (event.type === 'text' || event.type === 'web_search') {
    const part: Part =
      event.type === 'text'
        ? { kind: 'text', id: event.itemId, text: event.text }
        : { kind: 'search', id: event.itemId, query: event.query }
    const i = parts.findIndex((p) => p.id === part.id)
    if (i >= 0) parts[i] = part
    else parts.push(part)
  } else if (event.type === 'error') {
    next = { ...next, error: { kind: event.kind, message: event.message } }
  } else if (event.type === 'done' && event.usage) {
    next = { ...next, usage: event.usage }
  }
  return [...messages.slice(0, -1), next]
}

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
export function ChatSection(props: { signedIn: boolean; note: string | null }) {
  const { t } = useI18n()
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const bottom = useRef<HTMLDivElement>(null)
  const { signedIn } = props

  useEffect(() => {
    const id = window.api.onEvent((event) => {
      if (event.type === 'text' || event.type === 'web_search' || event.type === 'done' || event.type === 'error')
        setMessages((m) => applyEvent(m, event))
    })
    return () => window.api.offEvent(id)
  }, [])

  // A model change or a sign-out starts a new chat.
  useEffect(() => {
    setMessages(props.note ? [{ role: 'note', text: props.note }] : [])
  }, [props.note, signedIn])

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  async function send() {
    const text = input.trim()
    if (!text || busy || !signedIn) return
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
          <p className="empty">{signedIn ? t('chat.emptySignedIn') : t('chat.emptySignedOut')}</p>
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
          <button onClick={() => void send()} disabled={!signedIn || !input.trim()}>
            {t('chat.send')}
          </button>
        )}
      </div>
    </div>
  )
}
