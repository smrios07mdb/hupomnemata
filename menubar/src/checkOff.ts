/*
 * Check off from the popover (chunk 92; OpenTodo since Hupomnemata P6, D4).
 *
 * Ticking an open row sends `PATCH /api/v1/tasks/{id} {completed_at: now}`
 * and offers Undo for 5 s, which sends `{completed_at: null}`. When the
 * account does not keep open subtasks (`/me.keep_open_subtasks` false), the
 * task's open subtasks are completed with it and reopened by the Undo, as
 * the web app does. A recurring task completes the same way (the server
 * moves the series on) and gets no Undo: reopening the record would not
 * move the series back (docs/api.md, Recurrence). Unticking a row completed
 * here reopens it, with no Undo.
 *
 * While a write is in flight the row shows its new state (`optimistic`). A
 * failed write puts the row back and shows an error toast. A plain task
 * completed here stays in the list, struck, for as long as the popover runs
 * (`kept`). No DOM, no React: the popover subscribes.
 */
import type { Client } from './ot/client'
import type { OtTask } from './ot/today'

export type CheckOffState = {
  /** id → the done state shown while its write is in flight. */
  optimistic: ReadonlyMap<string, boolean>
  /** Completed in this popover session — kept in Today until restart. */
  kept: ReadonlySet<string>
}

export type CheckOff = {
  getState: () => CheckOffState
  subscribe: (fn: () => void) => () => void
  toggle: (task: OtTask) => Promise<void>
  dispose: () => void
}

export const UNDO_MS = 5000
export const SAVE_FAILED = 'Could not save — retry'

export type CheckOffDeps = {
  client: Pick<Client, 'patch'>
  /** The last task list read, for the subtasks. */
  tasks: () => readonly OtTask[]
  keepOpenSubtasks: () => boolean
  /** Reload the list after a write; resolves when the new list is shown. */
  refresh: () => Promise<void>
  now?: () => number
  /** Offer Undo for `UNDO_MS`. */
  offerUndo: (title: string, undo: () => void) => void
  showError: (message: string) => void
}

/** Every open, live descendant of `id`, parents before children. */
export function openSubtasks(tasks: readonly OtTask[], id: string): OtTask[] {
  const out: OtTask[] = []
  const walk = (parent: string) => {
    for (const t of tasks) {
      if (t.parent_id === parent && !t.deleted_at) {
        if (!t.completed_at) out.push(t)
        walk(t.id)
      }
    }
  }
  walk(id)
  return out
}

const path = (id: string) => `/api/v1/tasks/${encodeURIComponent(id)}`

export function createCheckOff(deps: CheckOffDeps): CheckOff {
  const now = deps.now ?? Date.now
  let state: CheckOffState = { optimistic: new Map(), kept: new Set() }
  const listeners = new Set<() => void>()
  let disposed = false

  function set(patch: Partial<CheckOffState>) {
    if (disposed) return
    state = { ...state, ...patch }
    listeners.forEach((fn) => fn())
  }

  function withOptimistic(id: string, done: boolean | null) {
    const next = new Map(state.optimistic)
    if (done === null) next.delete(id)
    else next.set(id, done)
    return next
  }

  function keep(id: string, on: boolean) {
    const kept = new Set(state.kept)
    if (on) kept.add(id)
    else kept.delete(id)
    set({ kept })
  }

  async function reopen(task: OtTask, subs: OtTask[]) {
    try {
      await deps.client.patch(path(task.id), { completed_at: null })
      for (const s of subs) await deps.client.patch(path(s.id), { completed_at: null })
      keep(task.id, false)
    } catch (e) {
      console.error('menubar: undo failed', e instanceof Error ? e.message : e)
      deps.showError(SAVE_FAILED)
    }
    await deps.refresh()
  }

  return {
    getState: () => state,
    subscribe(fn) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    async toggle(task) {
      const { id } = task
      if (state.optimistic.has(id)) return
      const completing = !task.completed_at
      set({ optimistic: withOptimistic(id, completing) })
      try {
        if (completing) {
          const subs = deps.keepOpenSubtasks() ? [] : openSubtasks(deps.tasks(), id)
          const at = now()
          await deps.client.patch(path(id), { completed_at: at })
          for (const s of subs) await deps.client.patch(path(s.id), { completed_at: at })
          if (task.recurrence) {
            // The series moved on: no Undo, and nothing to keep struck.
          } else {
            keep(id, true)
            deps.offerUndo(task.title, () => void reopen(task, subs))
          }
        } else {
          await deps.client.patch(path(id), { completed_at: null })
          keep(id, false)
        }
      } catch (e) {
        console.error('menubar: check off failed', e instanceof Error ? e.message : e)
        set({ optimistic: withOptimistic(id, null) })
        deps.showError(SAVE_FAILED)
        // Part of it may have landed (a subtask failed after its parent).
        void deps.refresh()
        return
      }
      try {
        await deps.refresh()
      } finally {
        set({ optimistic: withOptimistic(id, null) })
      }
    },
    dispose() {
      disposed = true
      listeners.clear()
    },
  }
}
