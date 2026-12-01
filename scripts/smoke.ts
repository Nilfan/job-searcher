/**
 * Real end-to-end check without the GUI, using the same classes and the SAME Codex home as the app.
 * It works only after you signed in through the app ("Войти через ChatGPT"); it never uses ~/.codex.
 * Spends a small amount of your ChatGPT plan usage.
 *
 * Usage: npm run smoke -- [--model <slug>] "your question"
 */
import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { Codex } from '@openai/codex-sdk'
import { CodexAuth } from '../src/main/auth'
import { CodexChat } from '../src/main/codex-chat'
import { codexEnv } from '../src/main/codex-cli'

// Electron's userData on macOS for an app named "job-searcher".
const dataDir = process.env.JOB_SEARCHER_DATA_DIR ?? join(homedir(), 'Library', 'Application Support', 'job-searcher')
const codexHome = join(dataDir, 'codex-home')
mkdirSync(codexHome, { recursive: true, mode: 0o700 })

const status = await new CodexAuth(codexHome).status()
console.log('auth:', JSON.stringify(status))
if (status.state !== 'signed_in') {
  console.error(
    'Not signed in with ChatGPT through the app. Open the app (npm run dev) and press "Войти через ChatGPT".'
  )
  process.exit(1)
}

const args = process.argv.slice(2)
let model: string | undefined
const modelFlag = args.indexOf('--model')
if (modelFlag >= 0) {
  model = args[modelFlag + 1]
  args.splice(modelFlag, 2)
}

const workDir = join(dataDir, 'codex-work')
mkdirSync(workDir, { recursive: true })
const chat = new CodexChat(
  {
    workingDirectory: workDir,
    skipGitRepoCheck: true,
    sandboxMode: 'read-only',
    approvalPolicy: 'never',
    webSearchMode: 'live',
    model
  },
  new Codex({ env: codexEnv(codexHome) })
)

const questions = args.length
  ? [args.join(' ')]
  : ['Ответь одним словом: столица Армении?', 'А какое было моё предыдущее сообщение? Процитируй.']

let failed = false
for (const q of questions) {
  console.log(`\n> ${q}`)
  const texts = new Map<string, string>()
  await chat.send(q, (e) => {
    if (e.type === 'text') texts.set(e.itemId, e.text)
    else if (e.type === 'web_search') console.log(`  [web search] ${e.query}`)
    else if (e.type === 'error') {
      failed = true
      console.log(`  [error:${e.kind}] ${e.message}`)
    } else if (e.type === 'done') console.log(`  [done] usage=${JSON.stringify(e.usage)}`)
  })
  console.log([...texts.values()].join('\n'))
}
process.exit(failed ? 1 : 0)
