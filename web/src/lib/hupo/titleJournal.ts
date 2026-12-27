// A title being saved is noted on this device until its write is done (OpenSpec change
// save-title-on-leave). A page that closes never finishes the write, which is a chain of
// database reads; the note is made at once, and the next start does what is left of it.
import { db } from '../db'
import { readJSON, removeItem, writeJSON } from '../deviceStorage'
import { hlcNow } from '../hlc'
import { uuid } from '../ids'
import { resettable } from '../moduleState'
import type { EditPlan } from '../nlp/edit'
import { platform } from '../platform'
import { onSyncStatus, syncSnapshot } from '../sync'
import type { Task } from '../types'

/** Holds the account's text: sign-out removes it (app/signOut.ts). */
export const UNSAVED_TITLES_KEY = 'opentodo.hupo.unsavedTitles'
/** How long a start waits for the first sync before it saves anyway. */
export const REPLAY_WAIT = { ms: 10_000 }

/** One edit under way: the task it writes now, what is left to write, and as of when. */
interface Unsaved { key: string; id: string; plan: EditPlan; at: number }

const read = () => readJSON<Unsaved[]>(UNSAVED_TITLES_KEY, [], (v) => (Array.isArray(v) ? (v as Unsaved[]) : null))
const write = (list: Unsaved[]) => { if (list.length) writeJSON(UNSAVED_TITLES_KEY, list); else removeItem(UNSAVED_TITLES_KEY) }
const forget = (key: string) => write(read().filter((e) => e.key !== key))

/** A finished write removes its own note. A later edit of the task does not count it as a change. */
function finished(key: string): void {
  const list = read()
  const i = list.findIndex((e) => e.key === key)
  if (i < 0) return
  const { id } = list[i]
  write(list.flatMap((e, j) => (j === i ? [] : [j > i && e.id === id ? { ...e, at: hlcNow() } : e])))
}

/** A step of the edit is written: the task it goes on with, and what is left. */
export type StepDone = (id: string, left: EditPlan) => void

/** Runs the write of a title edit, noted until it is done or refused. */
export async function whileNoted<T>(task: Task, plan: EditPlan, save: (done: StepDone) => Promise<T>): Promise<T> {
  const key = uuid()
  write([...read(), { key, id: task.id, plan, at: hlcNow() }])
  try {
    return await save((id, left) => write(read().map((e) => (e.key === key ? { key, id, plan: left, at: hlcNow() } : e))))
  } finally {
    finished(key)
  }
}

/** Whether a field the note still has to write was written after it, here or on another device. */
function changedSince(task: Task, { plan, at }: Unsaved): boolean {
  const fields = ['title', ...Object.keys(plan.patch), ...(plan.labels.length ? ['labels'] : [])]
  return fields.some((f) => (task._clock?.[f]?.ts ?? 0) > at)
}

/** The first sync of this page brings renames from other devices. Offline, or past the limit, there is none. */
function firstSync(): Promise<void> {
  const synced = () => syncSnapshot().lastSyncedAt !== null
  if (synced() || !platform.network.online()) return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer)
      off()
      resolve()
    }
    const off = onSyncStatus(() => { if (synced()) done() })
    const timer = setTimeout(done, REPLAY_WAIT.ms)
  })
}

type Commit = (task: Task, plan: EditPlan, labels: { id: string; name: string }[]) => Promise<unknown>

let running: Promise<void> | null = null
resettable('hupoNotedTitles', () => { running = null })

async function replay(load: () => Promise<{ commitTitleEdit: Commit }>): Promise<void> {
  // The notes a closed page left; an edit made while this waits writes itself.
  const keys = new Set(read().map((e) => e.key))
  if (!keys.size) return
  await firstSync()
  // All judged before any is written, so that one does not count as a change to the next.
  const due: Unsaved[] = []
  for (const note of read().filter((e) => keys.has(e.key))) {
    const task = await db.tasks.get(note.id)
    if (task && !task.deleted_at && !changedSince(task, note)) due.push(note)
    else forget(note.key)
  }
  for (const { key, id, plan } of due) {
    const { commitTitleEdit } = await load()
    const task = await db.tasks.get(id)
    if (!task) continue
    const labels = (await db.labels.toArray()).filter((l) => !l.deleted_at)
    // The commit notes itself before it first waits; only then is the old note dropped.
    const saving = commitTitleEdit(task, plan, labels)
    forget(key)
    await saving
  }
}

/** At start: does the writes a closing page cut off, unless the task changed since. */
export function saveNotedTitles(load: () => Promise<{ commitTitleEdit: Commit }>): Promise<void> {
  running ??= replay(load).finally(() => { running = null })
  return running
}
