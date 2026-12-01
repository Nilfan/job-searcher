import { readFile, stat } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import { extractText } from 'unpdf'
import { appError } from '../shared/errors'
import { RESUME_MAX_CHARS } from './db'

export const RESUME_EXTENSIONS = ['pdf', 'txt', 'md']
const MAX_BYTES = 10 * 1024 * 1024

/** Collapses PDF line noise; keeps paragraphs. */
export function cleanResumeText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, RESUME_MAX_CHARS)
}

/** Reads a resume file and returns its plain text. Throws a user-readable error. */
export async function readResume(path: string): Promise<{ fileName: string; text: string }> {
  const ext = extname(path).slice(1).toLowerCase()
  if (!RESUME_EXTENSIONS.includes(ext)) throw appError('resumeType')
  if ((await stat(path)).size > MAX_BYTES) throw appError('resumeTooBig')

  const buffer = await readFile(path)
  const raw =
    ext === 'pdf' ? (await extractText(new Uint8Array(buffer), { mergePages: true })).text : buffer.toString('utf8')
  const text = cleanResumeText(raw)
  if (text.length < 50) {
    throw appError('resumeNoText')
  }
  return { fileName: basename(path), text }
}
