/*
 * The scratchpad's send (Hupomnemata P6, D5): one task per non-empty line,
 * through OpenTodo's own quick-add grammar.
 *
 * Each line: `POST /api/v1/quick-add/parse {line, today, now}`, then
 * `POST /api/v1/tasks {title, ...fields}`. Labels the parse names without
 * an id are created first; reminders, links and spent time are created
 * after the task. A line without a project lands in the Inbox.
 *
 * Every create carries an Idempotency-Key. A line's key (`hupo-sp-<uuid>`)
 * is made when Send is pressed and saved with the draft, together with the
 * body built from its parse, before anything is sent; the follow-up calls
 * use keys derived from it. A line leaves the draft only once every call
 * for it answered 2xx, and is saved after each line, so a retry after a
 * failure or a quit sends the same keys and the same bodies: the server
 * replays instead of making a second task.
 */
import { ApiError, type Client } from './client'

export const DRAFT_KEY = 'hup:mb:scratch'
export const KEYS_KEY = 'hup:mb:scratch-keys'

type Reminder =
  | { kind: 'relative'; offset_minutes: number }
  | { kind: 'absolute'; date: string; time: string }

/** `POST /api/v1/quick-add/parse` (docs/api.md, Quick-add parse). */
export type ParseResult = {
  title: string
  fields: Record<string, unknown> & {
    labels?: { id?: string; name: string }[]
    reminders?: Reminder[]
    links?: string[]
    spent_minutes?: number
  }
}

/** One line's saved state. */
export type ScratchEntry = {
  line: string
  key: string
  /** The task body, saved once the line was parsed. */
  body?: Record<string, unknown>
  labels?: { id?: string; name: string }[]
  reminders?: Reminder[]
  links?: string[]
  spentMinutes?: number
  /** When the line was first parsed, Unix ms: the end of its spent time. */
  at?: number
  /** Set once the task exists. */
  taskId?: string
}

export type ScratchResult = {
  /** What stays in the pad: the lines not sent, in order. */
  leftover: string
  sent: number
  /** The footer's result line. */
  result: string
}

export type ScratchDeps = {
  client: Pick<Client, 'create' | 'post'>
  /** The logical today and the wall time, for the parse. */
  clock: () => { today: string; now: string; ms: number }
  uuid?: () => string
}

// ---- storage ----

export function readDraft(): string {
  try {
    return localStorage.getItem(DRAFT_KEY) ?? ''
  } catch {
    return ''
  }
}

export function saveDraft(text: string): void {
  try {
    if (text) localStorage.setItem(DRAFT_KEY, text)
    else localStorage.removeItem(DRAFT_KEY)
  } catch {
    // Storage unavailable: the draft lives as long as the web view.
  }
}

export function readEntries(): ScratchEntry[] {
  try {
    const raw = localStorage.getItem(KEYS_KEY)
    const v = raw ? (JSON.parse(raw) as unknown) : []
    return Array.isArray(v) ? (v as ScratchEntry[]) : []
  } catch {
    return []
  }
}

export function saveEntries(entries: ScratchEntry[]): void {
  try {
    if (entries.length) localStorage.setItem(KEYS_KEY, JSON.stringify(entries))
    else localStorage.removeItem(KEYS_KEY)
  } catch {
    // Storage unavailable: a retry after a restart gets new keys.
  }
}

// ---- send ----

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export function nonEmptyLines(text: string): string[] {
  return text.split('\n').filter((l) => l.trim().length > 0)
}

/** The footer's count before a send. */
export function footerCount(text: string): string {
  const n = nonEmptyLines(text).length
  return n === 0 ? 'Nothing to send' : `${plural(n, 'line')} → ${plural(n, 'task')}`
}

function newUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = Array.from({ length: 16 }, () => Math.floor(Math.random() * 256))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = b.map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

/**
 * Pair each line with its saved entry (same text, first unused), or a new
 * key. Entries for lines no longer in the pad are dropped.
 */
export function assignKeys(lines: string[], saved: ScratchEntry[], uuid: () => string = newUuid): ScratchEntry[] {
  const pool = [...saved]
  return lines.map((line) => {
    const i = pool.findIndex((e) => e.line === line)
    if (i >= 0) return pool.splice(i, 1)[0]
    return { line, key: `hupo-sp-${uuid()}` }
  })
}

/** A floating date and time as the Mac's local instant, Unix ms. */
export function localInstant(date: string, time: string): number {
  const [y, m, d] = date.split('-').map(Number)
  const [hh, mm] = time.split(':').map(Number)
  return new Date(y, m - 1, d, hh, mm).getTime()
}

/** Every call for one line; resolves when the line can leave the pad. */
async function sendLine(entry: ScratchEntry, deps: ScratchDeps, persist: () => void): Promise<'sent' | 'kept'> {
  const { client } = deps
  if (!entry.body) {
    const clock = deps.clock()
    const parse = await client.post<ParseResult>('/api/v1/quick-add/parse', {
      line: entry.line,
      today: clock.today,
      now: clock.now,
    })
    if (!parse.title.trim()) return 'kept'
    const { labels, reminders, links, spent_minutes, ...fields } = parse.fields ?? {}
    entry.body = { title: parse.title, ...fields }
    entry.labels = labels?.length ? labels : undefined
    entry.reminders = reminders?.length ? reminders : undefined
    entry.links = links?.length ? links : undefined
    entry.spentMinutes = typeof spent_minutes === 'number' && spent_minutes > 0 ? spent_minutes : undefined
    entry.at = clock.ms
    persist()
  }
  const body = { ...entry.body }
  if (entry.labels) {
    const ids: string[] = []
    for (const [i, l] of entry.labels.entries()) {
      if (l.id) ids.push(l.id)
      else ids.push((await client.create<{ id: string }>('/api/v1/labels', { name: l.name }, `${entry.key}-l${i}`)).id)
    }
    // The REST task field is `labels`, a list of label ids (docs/api.md, Task fields).
    body.labels = ids
  }
  const task = await client.create<{ id: string }>('/api/v1/tasks', body, entry.key)
  if (entry.taskId !== task.id) {
    entry.taskId = task.id
    persist()
  }
  for (const [i, r] of (entry.reminders ?? []).entries()) {
    const reminder =
      r.kind === 'absolute'
        ? { task_id: task.id, kind: 'absolute', fire_at: localInstant(r.date, r.time) }
        : { task_id: task.id, kind: 'relative', offset_minutes: r.offset_minutes }
    await client.create('/api/v1/reminders', reminder, `${entry.key}-r${i}`)
  }
  for (const [i, url] of (entry.links ?? []).entries()) {
    await client.create(`/api/v1/tasks/${encodeURIComponent(task.id)}/attachments`, { url }, `${entry.key}-a${i}`)
  }
  if (entry.spentMinutes) {
    const endedAt = entry.at ?? deps.clock().ms
    await client.create(
      '/api/v1/time-entries',
      { taskId: task.id, startedAt: endedAt - entry.spentMinutes * 60_000, endedAt },
      `${entry.key}-t`,
    )
  }
  return 'sent'
}

/**
 * Send every non-empty line, one at a time. The pad and its keys are saved
 * before the first call and after each line. A 401 stops the send (the
 * popover goes back to sign-in) with the unsent lines kept.
 */
export async function sendScratch(text: string, deps: ScratchDeps): Promise<ScratchResult> {
  const lines = nonEmptyLines(text)
  const entries = assignKeys(lines, readEntries(), deps.uuid)
  // What is still to go, in the pad's order; saved as it shrinks.
  const pending = [...entries]
  const persist = () => {
    saveDraft(pending.map((e) => e.line).join('\n'))
    saveEntries(pending)
  }
  persist()

  let sent = 0
  let stop: unknown = null
  for (const entry of entries) {
    let outcome: 'sent' | 'kept' = 'kept'
    try {
      outcome = await sendLine(entry, deps, persist)
    } catch (e) {
      console.error('menubar: scratchpad line not sent', e instanceof Error ? e.message : e)
      if (e instanceof ApiError && e.status === 401) {
        stop = e
        break
      }
    }
    if (outcome === 'sent') {
      pending.splice(pending.indexOf(entry), 1)
      sent += 1
      persist()
    }
  }
  if (stop) throw stop

  const notSent = pending.length
  const result =
    notSent > 0 ? `Sent ${sent} · ${notSent} not sent, still here` : `Sent ${plural(sent, 'task')}`
  return { leftover: pending.map((e) => e.line).join('\n'), sent, result }
}
