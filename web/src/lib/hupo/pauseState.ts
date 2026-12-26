// Whether a habit is paused (fork change hupo-habit-pause; see habitPause.ts for how a
// pause is stored). On its own because the reminder watcher reads it on the first load,
// which the planner stays out of (web/bundle-budget.json).
import { addDaysISO } from '../dates'
import { isGraduated, isOpenHabit } from '../habits'
import type { Task } from '../types'

export interface Pause {
  from: string
  /** The day the habit is back; null for no end. */
  until: string | null
  stamp: number
}

const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && addDaysISO(s, 0) === s

/** Reads a stored habit_paused; "" and any malformed value read as no pause. */
export function parsePause(v: unknown): Pause | null {
  const m = typeof v === 'string' ? /^(\d{4}-\d{2}-\d{2})\.\.(?:(\d{4}-\d{2}-\d{2}) (\d+))?$/.exec(v) : null
  if (!m || !isDay(m[1]) || (m[2] !== undefined && (!isDay(m[2]) || m[2] <= m[1]))) return null
  return { from: m[1], until: m[2] ?? null, stamp: Number(m[3] ?? 0) }
}

/** Rows of `shownHabit`: paused without an end, their graduated flag taken off for showing. */
export const shown = new WeakSet<Task>()

/**
 * The pause that holds for a habit today. The field alone is not enough: a client that
 * does not know it may have resumed, graduated or moved the habit since.
 */
export function pauseOf(task: Task, today: string): Pause | null {
  const p = task.habit_paused ? parsePause(task.habit_paused) : null
  if (!p || !isOpenHabit(task)) return null
  if (p.until === null) return isGraduated(task) || shown.has(task) ? p : null
  return !isGraduated(task) && today < p.until && (task.due?.date ?? '') >= p.until ? p : null
}
