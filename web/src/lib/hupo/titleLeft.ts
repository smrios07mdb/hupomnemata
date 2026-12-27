// What a cut-off title edit still has to write (save-title-on-leave). The database says
// which parts landed, however late the page closed: every write stamps its fields.
// Loaded only when there is a note to judge.
import { sameValue } from '../assistant'
import { db } from '../db'
import { findLabel } from '../nlp'
import { dueOnTaskDay, type EditPlan } from '../nlp/edit'
import type { Task } from '../types'
import type { Unsaved } from './titleJournal'

/**
 * The task to go on with and what to write to it. Null when nothing is left, or when a
 * field the edit writes was changed after the title was typed, here or on another device.
 */
export async function whatIsLeft({ id, plan, at, was }: Unsaved): Promise<{ task: Task; plan: EditPlan } | null> {
  const { project_id: target, recurrence, ...fields } = plan.patch
  let task = await db.tasks.get(id)
  // A note of the build before this one has no time, only what the task then held.
  if (at === undefined) return task && !task.deleted_at && held(task, plan) === was ? { task, plan } : null
  let since = at
  // A move across sharing trashes the task and makes its copy under one stamp: go on with the copy.
  const moved = task?._clock?.deleted_at?.ts ?? 0
  if (task?.deleted_at && target && moved > at) {
    // The copy's `deleted_at` keeps that stamp, whatever was written to it since.
    task = await db.tasks.filter((c) => !c.deleted_at && !c.parent_id && c.project_id === target && c._clock?.deleted_at?.ts === moved).first()
    since = moved
  }
  if (!task || task.deleted_at) return null
  const found = task
  const later = (f: string) => (found._clock?.[f]?.ts ?? 0) > since
  const patch = { ...plan.patch }
  if (target) {
    if (task.project_id === target) delete patch.project_id
    else if (later('project_id')) return null
  }
  // The repeat rule is written last: once it has been, nothing is left.
  if (recurrence && later('recurrence')) return null

  const labels = plan.labels.length ? (await db.labels.toArray()).filter((l) => !l.deleted_at) : []
  const tagged = plan.labels.every((name) => found.labels.includes(findLabel(name, labels)?.id ?? ''))
  // Labels the task already holds are not written again, so their field gets no new stamp.
  const names = [...Object.keys(fields), ...(!tagged || (plan.labels.length && later('labels')) ? ['labels'] : [])]
  const written = names.filter(later)
  if (written.length) {
    const holds = (f: string) => {
      if (f === 'labels') return tagged
      const wanted = f === 'due' && fields.due
        ? dueOnTaskDay(fields.due, found.due, { timeOnly: plan.timeOnly, deadline: fields.deadline })
        : fields[f as keyof typeof fields]
      return sameValue(found[f as keyof Task], wanted)
    }
    if (!written.every(holds)) return null
    // All of them are there, and the labels, reminders and links went in the same write.
    if (written.length === names.length) return recurrence ? { task, plan: { patch: { recurrence }, labels: [], reminders: [] } } : null
  }
  return { task, plan: { ...plan, patch } }
}

/** What the task holds of what the plan changes. */
function held(task: Task, plan: EditPlan): string {
  const fields = new Set(['title', ...Object.keys(plan.patch), ...(plan.labels.length ? ['labels'] : [])])
  return JSON.stringify([...fields].map((f) => task[f as keyof Task] ?? null))
}
