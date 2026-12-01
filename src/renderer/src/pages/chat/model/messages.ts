import type { ChatErrorKind, ChatEvent } from '@contract/types'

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

/** Folds a streamed chat event into the last assistant message. */
export function applyEvent(messages: Message[], event: ChatEvent): Message[] {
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
