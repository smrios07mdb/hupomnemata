// A title being saved is noted on this device until its write is done (OpenSpec change
// save-title-on-leave). A page that closes never finishes the write, which is a chain of
// database reads; the note is made at once, and the next start does the write.
import { db } from '../db'
import { readJSON, removeItem, writeJSON } from '../deviceStorage'
import { resettable } from '../moduleState'
import type { EditPlan } from '../nlp/edit'
import type { Task } from '../types'

/** Holds the account's text: sign-out removes it (app/signOut.ts). */
export const UNSAVED_TITLES_KEY = 'opentodo.hupo.unsavedTitles'

interface Unsaved { id: string; plan: EditPlan; was: string }

const read = () => readJSON<Unsaved[]>(UNSAVED_TITLES_KEY, [], (v) => (Array.isArray(v) ? (v as Unsaved[]) : null))
const write = (list: Unsaved[]) => { if (list.length) writeJSON(UNSAVED_TITLES_KEY, list); else removeItem(UNSAVED_TITLES_KEY) }
const forget = (id: string) => write(read().filter((e) => e.id !== id))

/** What the task holds of what the plan changes. */
function held(task: Task, plan: EditPlan): string {
  const fields = new Set(['title', ...Object.keys(plan.patch), ...(plan.labels.length ? ['labels'] : [])])
  return JSON.stringify([...fields].map((f) => task[f as keyof Task] ?? null))
}

/** Runs the write of a title edit, noted until it is done or refused. */
export async function whileNoted<T>(task: Task, plan: EditPlan, save: () => Promise<T>): Promise<T> {
  write([...read().filter((e) => e.id !== task.id), { id: task.id, plan, was: held(task, plan) }])
  try {
    return await save()
  } finally {
    forget(task.id)
  }
}

type Commit = (task: Task, plan: EditPlan, labels: { id: string; name: string }[]) => Promise<unknown>

let running: Promise<void> | null = null
resettable('hupoNotedTitles', () => { running = null })

/** At start: does the writes a closing page cut off, unless the task changed since. */
export function saveNotedTitles(load: () => Promise<{ commitTitleEdit: Commit }>): Promise<void> {
  running ??= (async () => {
    for (const { id, plan, was } of read()) {
      const task = await db.tasks.get(id)
      if (task && !task.deleted_at && held(task, plan) === was) {
        const { commitTitleEdit } = await load()
        await commitTitleEdit(task, plan, (await db.labels.toArray()).filter((l) => !l.deleted_at))
      } else {
        forget(id)
      }
    }
  })().finally(() => { running = null })
  return running
}
