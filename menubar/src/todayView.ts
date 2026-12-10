/*
 * Menu bar Today view — OpenTodo tasks in, rows + counts + tray title out
 * (Hupomnemata P6). Pure.
 *
 * Membership, the Earlier group and the order are the web app's Today rule,
 * ported in `ot/today.ts` and pinned by the shared vector. Habits are left
 * out (D3). A task completed in this popover session stays in the list,
 * struck, until the next start (`keep`), as the web app keeps a completion
 * on screen. Each row is labelled with its project's name, or Inbox.
 */
import { dueLabel, type WhenLabel } from './lib/whenLabel'
import {
  localDueOf,
  menubarToday,
  type OtProject,
  type OtTask,
  type TodayContext,
} from './ot/today'

export type TodayViewInput = {
  tasks: OtTask[]
  projects: OtProject[]
  ctx: TodayContext
  /** Completed in this session: stay in Today, struck. */
  keep?: ReadonlySet<string>
}

export type TodayViewRow = {
  id: string
  /** The source task — what a check-off and its Undo act on. */
  task: OtTask
  title: string
  /** The project's name, or `Inbox`. */
  listName: string
  /** The project's colour, or null for the Inbox. */
  listColor: string | null
  priority: 1 | 2 | 3 | null
  when: WhenLabel | null
  minutes: number | null
  done: boolean
  /** In the Earlier group. */
  earlier: boolean
}

export type TodayView = {
  rows: TodayViewRow[]
  done: number
  total: number
  open: number
  /** The tray title: the open count, `''` at zero. */
  trayTitle: string
}

export const EMPTY_TODAY_VIEW: TodayView = {
  rows: [],
  done: 0,
  total: 0,
  open: 0,
  trayTitle: '',
}

function priorityOf(task: OtTask): 1 | 2 | 3 | null {
  return task.priority === 1 || task.priority === 2 || task.priority === 3
    ? task.priority
    : null
}

export function buildTodayView(input: TodayViewInput): TodayView {
  const { tasks, projects, ctx } = input
  const byProject = new Map(projects.map((p) => [p.id, p]))
  const groups = menubarToday(tasks, projects, ctx)
  const listed = new Set([...groups.earlier, ...groups.day, ...groups.evening].map((t) => t.id))
  // Completed here this session: shown struck in their own place at the end.
  const kept = tasks.filter(
    (t) => input.keep?.has(t.id) && !listed.has(t.id) && !t.deleted_at && !t.habit,
  )
  const earlier = new Set(groups.earlier.map((t) => t.id))

  const rows = [...groups.earlier, ...groups.day, ...groups.evening, ...kept].map(
    (task): TodayViewRow => {
      const project = task.project_id ? byProject.get(task.project_id) : undefined
      const done = !!task.completed_at
      const due = task.due ? localDueOf(task.due, ctx.zone) : null
      return {
        id: task.id,
        task,
        title: task.title,
        listName: project?.name ?? 'Inbox',
        listColor: project?.color || null,
        priority: priorityOf(task),
        when: !done && due ? dueLabel(due, ctx.today) : null,
        minutes: task.estimate_minutes ?? null,
        done,
        earlier: earlier.has(task.id),
      }
    },
  )
  return withCounts(rows)
}

function withCounts(rows: TodayViewRow[]): TodayView {
  const done = rows.filter((r) => r.done).length
  const open = rows.length - done
  return {
    rows,
    done,
    total: rows.length,
    open,
    trayTitle: open > 0 ? String(open) : '',
  }
}

/**
 * Show in-flight check-offs: each id in `optimistic` takes the done state
 * given. Order is left alone — the refresh after the write re-sorts.
 */
export function applyOptimistic(
  view: TodayView,
  optimistic: ReadonlyMap<string, boolean>,
): TodayView {
  if (optimistic.size === 0) return view
  const rows = view.rows.map((r) => {
    const done = optimistic.get(r.id)
    if (done === undefined || done === r.done) return r
    return { ...r, done, when: done ? null : r.when }
  })
  return withCounts(rows)
}
