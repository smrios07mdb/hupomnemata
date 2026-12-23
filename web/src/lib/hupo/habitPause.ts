// A paused habit on the device (fork change hupo-habit-pause; the server's
// internal/habits/hupo_pause.go, pinned together by habitPause.vectors.json).
//
// A pause with a return date is skipped records up to it and the series due from it
// on; one without an end hides the habit with habit_graduated_at. habit_paused only
// says which: "FROM..UNTIL STAMP" or "FROM..", STAMP being the completed_at of the
// records the pause wrote. The assistant's tools pause; the app shows it and resumes.
import { OP_DEFAULTS } from '../../generated/opSchema'
import { addDaysISO } from '../dates'
import { habitRule, isGraduated, isOpenHabit, recordsByDate, scheduled } from '../habits'
import { occurrenceId } from '../ids'
import { lineageOf } from '../lineage'
import type { Change } from '../ops'
import { moveDates, occurrenceFields, recordDate } from '../recurring'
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
const shown = new WeakSet<Task>()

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

/** The first scheduled day from `from` on without a record, within five years. */
function nextFree(series: Task, records: ReadonlyMap<string, unknown>, from: string): string | null {
  const rule = habitRule(series)
  if (!rule || !series.due) return null
  for (let d = from, i = 0; i < 5 * 366; i++, d = addDaysISO(d, 1)) if (!records.has(d) && scheduled(rule, series.due.date, d)) return d
  return null
}

/** Skipped records for the scheduled days of [from, to) without one, none before the habit's first day. */
function skipDays(series: Task, records: ReadonlyMap<string, unknown>, from: string, to: string, now: number, today: string): Change[] {
  const rule = habitRule(series)
  const due = series.due?.date
  if (!rule || !due) return []
  let first = due
  for (const d of records.keys()) if (d < first) first = d
  const out: Change[] = []
  for (let d = from > first ? from : first; d < to; d = addDaysISO(d, 1)) {
    if (records.has(d) || !scheduled(rule, due, d)) continue
    out.push({ entity: 'task', entityId: occurrenceId(series.id, d), patch: { ...occurrenceFields(series, d, now, today), completed_at: now, skipped: true } })
  }
  return out
}

/** The records by date of the habit's whole lineage. */
function recordsOf(series: Task, tasks: readonly Task[]): Map<string, unknown> {
  const out = new Map<string, unknown>()
  for (const p of lineageOf(series, tasks)) for (const [d, r] of recordsByDate(p.task.id, tasks)) out.set(d, r)
  return out
}

/** The writes of a pause without an end written out to the day before `back`: its days skipped, due from `back` on. */
function fill(series: Task, tasks: readonly Task[], p: Pause, back: string, now: number, today: string): Change[] | null {
  const records = recordsOf(series, tasks)
  const next = nextFree(series, records, back)
  // A rule that ended during the pause leaves the habit where it stood.
  return next === null ? null : [
    ...skipDays(series, records, p.from, back, now, today),
    { entity: 'task', entityId: series.id, patch: series.due && series.due.date < back ? moveDates(series, next, today) : {} },
  ]
}

/**
 * Ends a pause today: the days before today stay skipped and the habit is due on its
 * first scheduled day from today on. Null for a habit that is not paused.
 */
export function planHabitResume(series: Task, tasks: readonly Task[], now: number, today: string): Change[] | null {
  const p = pauseOf(series, today)
  if (!p) return null
  if (tasks.some((x) => x.split_from?.series === series.id && !x.deleted_at)) return null
  if (p.until === null) {
    const changes = fill(series, tasks, p, today, now, today) ?? [{ entity: 'task' as const, entityId: series.id, patch: {} }]
    Object.assign(changes[changes.length - 1].patch, { habit_paused: '', habit_graduated_at: null })
    return changes
  }
  const until = p.until
  const ids = new Set(lineageOf(series, tasks).map((x) => x.task.id))
  const own = tasks.filter((x) => !x.deleted_at && x.series_id && ids.has(x.series_id) && x.skipped && x.completed_at === p.stamp)
    .map((x) => ({ id: x.id, date: recordDate(x) ?? '' })).filter((x) => x.date >= today && x.date < until && [...ids].some((id) => occurrenceId(id, x.date) === x.id))
  const first = own.map((x) => x.date).sort()[0]
  return [
    ...own.map((x): Change => ({ entity: 'task', entityId: x.id, patch: { deleted_at: now } })),
    { entity: 'task', entityId: series.id, patch: { habit_paused: '', ...(first && series.due && first < series.due.date ? moveDates(series, first, today) : {}) } },
  ]
}

/** The rows as the habit screens show them: each habit paused without an end as if written out to tomorrow. The same array when there is none. */
export function shownHabits(tasks: readonly Task[], today: string): readonly Task[] {
  const held = tasks.filter((x) => x.habit_paused && isGraduated(x) && pauseOf(x, today))
  if (held.length === 0) return tasks
  const patches = new Map<string, Record<string, unknown>>()
  for (const x of held) {
    for (const c of fill(x, tasks, pauseOf(x, today) as Pause, addDaysISO(today, 1), 1, today) ?? []) {
      patches.set(c.entityId, { ...c.patch, ...(c.entityId === x.id ? { habit_graduated_at: null } : {}) })
    }
  }
  const lay = (row: Task | undefined, id: string): Task => {
    const next = { _clock: {}, ...(row ?? OP_DEFAULTS.task), ...patches.get(id), id } as Task
    if (next.habit_paused) shown.add(next)
    patches.delete(id)
    return next
  }
  const out = tasks.map((x) => (patches.has(x.id) ? lay(x, x.id) : x))
  for (const id of [...patches.keys()]) out.push(lay(undefined, id))
  return out
}
