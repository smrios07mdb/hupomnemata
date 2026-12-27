// A title being saved is noted on this device until its write is done (OpenSpec change
// save-title-on-leave). A page that closes never finishes the write, which is a chain of
// database reads; the note is made at once, and the next start does what is left of it.
import { db } from '../db'
import { readJSON, removeItem, writeJSON } from '../deviceStorage'
import { hlcNow } from '../hlc'
import { resettable } from '../moduleState'
import type { EditPlan } from '../nlp/edit'
import { platform } from '../platform'
import { onSyncStatus, syncSnapshot } from '../sync'
import type { Task } from '../types'

/** Holds the account's text: sign-out removes it (app/signOut.ts). */
export const UNSAVED_TITLES_KEY = 'opentodo.hupo.unsavedTitles'
/** How long a start waits for the first sync before it saves anyway. */
export const REPLAY_WAIT = { ms: 10_000 }

/** An edit under way, as of when it was typed. The build before noted `was` in place of `at`. */
export interface Unsaved { id: string; plan: EditPlan; at?: number; was?: string }

const read = () => readJSON<Unsaved[]>(UNSAVED_TITLES_KEY, [], (v) => (Array.isArray(v) ? (v as Unsaved[]) : null))
const write = (list: Unsaved[]) => { if (list.length) writeJSON(UNSAVED_TITLES_KEY, list); else removeItem(UNSAVED_TITLES_KEY) }
const forget = (id: string) => write(read().filter((e) => e.id !== id))

/** Runs the write of a title edit, noted until it is done or refused. */
export async function whileNoted<T>(task: Task, plan: EditPlan, save: () => Promise<T>): Promise<T> {
  write([...read().filter((e) => e.id !== task.id), { id: task.id, plan, at: hlcNow() }])
  try {
    return await save()
  } finally {
    forget(task.id)
  }
}

type Commit = (task: Task, plan: EditPlan, labels: { id: string; name: string }[]) => Promise<unknown>

/** The first sync of this page brings changes from other devices. Offline, or past the limit, there is none. */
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

let running: Promise<void> | null = null
resettable('hupoNotedTitles', () => { running = null })

async function replay(load: () => Promise<{ commitTitleEdit: Commit }>): Promise<void> {
  // The notes a closed page left; an edit made while this waits writes itself.
  const left = read()
  if (!left.length) return
  await firstSync()
  for (const note of read().filter((e) => left.some((l) => l.id === e.id && l.at === e.at))) {
    const [{ commitTitleEdit }, { whatIsLeft }] = await Promise.all([load(), import('./titleLeft')])
    const due = await whatIsLeft(note)
    const labels = (await db.labels.toArray()).filter((l) => !l.deleted_at)
    write(read().filter((e) => e.id !== note.id || e.at !== note.at))
    // The commit notes itself again before it first waits.
    if (due) await commitTitleEdit(due.task, due.plan, labels)
  }
}

/** At start: does the writes a closing page cut off, unless the task changed since. */
export function saveNotedTitles(load: () => Promise<{ commitTitleEdit: Commit }>): Promise<void> {
  running ??= replay(load).finally(() => { running = null })
  return running
}
