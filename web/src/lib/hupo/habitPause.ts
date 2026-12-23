// A paused habit on the device (fork change hupo-habit-pause; the server's
// internal/habits/hupo_pause.go, pinned together by habitPause.vectors.json).
//
// A pause with a return date is skipped records up to it and the series due from it
// on; one without an end hides the habit with habit_graduated_at. habit_paused only
// says which: "FROM..UNTIL STAMP" or "FROM..", STAMP being the completed_at of the
// records the pause wrote. The assistant's tools pause; the app shows it and resumes.
import { OP_DEFAULTS } from '../../generated/opSchema'
import { addDaysISO } from '../dates'
import { amountsOf, habitGoal, habitRule, isGraduated, recordsByDate, scheduled } from '../habits'
import { occurrenceId } from '../ids'
import { lineageOf } from '../lineage'
import type { Change } from '../ops'
import { moveDates, occurrenceFields, recordDate } from '../recurring'
import type { HabitTally, Task } from '../types'
import { pauseOf, shown, type Pause } from './pauseState'

type Tallies = Iterable<HabitTally> | undefined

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

/** The days of an amount habit's lineage with something logged: a partial day counts as kept, so no pause skips it. */
function loggedDays(series: Task, tasks: readonly Task[], tallies: Tallies): Map<string, number> {
  return habitGoal(series) > 0 ? amountsOf(new Set(lineageOf(series, tasks).map((p) => p.task.id)), tallies) : new Map()
}

/**
 * The writes of a pause without an end written out to the day before `back`: its days
 * skipped, due from `back` on, whatever moved the due date since. A rule with no day
 * left has its days skipped all the same and keeps its due date. The series' own
 * change is last.
 */
function fill(series: Task, tasks: readonly Task[], tallies: Tallies, p: Pause, back: string, now: number, today: string): Change[] {
  const records = recordsOf(series, tasks)
  const next = nextFree(series, records, back)
  return [
    ...skipDays(series, new Map([...loggedDays(series, tasks, tallies), ...records]), p.from, back, now, today),
    { entity: 'task', entityId: series.id, patch: next && series.due && series.due.date !== next ? moveDates(series, next, today) : {} },
  ]
}

/**
 * Ends a pause today: the days before today stay skipped and the habit is due on its
 * first scheduled day from today on. Null for a habit that is not paused.
 */
export function planHabitResume(series: Task, tasks: readonly Task[], now: number, today: string, tallies?: Tallies): Change[] | null {
  const p = pauseOf(series, today)
  if (!p) return null
  if (tasks.some((x) => x.split_from?.series === series.id && !x.deleted_at)) return null
  if (p.until === null) {
    const changes = fill(series, tasks, tallies, p, today, now, today)
    Object.assign(changes[changes.length - 1].patch, { habit_paused: '', habit_graduated_at: null })
    return changes
  }
  const until = p.until
  const ids = new Set(lineageOf(series, tasks).map((x) => x.task.id))
  const own = tasks.filter((x) => !x.deleted_at && x.series_id && ids.has(x.series_id) && x.skipped && x.completed_at === p.stamp)
    .map((x) => ({ id: x.id, date: recordDate(x) ?? '' })).filter((x) => x.date >= today && x.date < until && [...ids].some((id) => occurrenceId(id, x.date) === x.id))
  // A scheduled day with part of its amount logged was not skipped: it is due again too.
  const amount = loggedDays(series, tasks, tallies).get(today) ?? 0
  const rule = habitRule(series)
  const partial = !recordsOf(series, tasks).has(today) && amount > 0 && amount < habitGoal(series) && !!rule && !!series.due && scheduled(rule, series.due.date, today)
  const first = [...own.map((x) => x.date), ...(partial ? [today] : [])].sort()[0]
  return [
    ...own.map((x): Change => ({ entity: 'task', entityId: x.id, patch: { deleted_at: now } })),
    { entity: 'task', entityId: series.id, patch: { habit_paused: '', ...(first && series.due && first < series.due.date ? moveDates(series, first, today) : {}) } },
  ]
}

/** The rows as the habit screens show them: each habit paused without an end as if written out to tomorrow. The same array when there is none. */
export function shownHabits(tasks: readonly Task[], today: string, tallies?: Tallies): readonly Task[] {
  const held = tasks.filter((x) => x.habit_paused && isGraduated(x) && pauseOf(x, today))
  if (held.length === 0) return tasks
  const patches = new Map<string, Record<string, unknown>>()
  for (const x of held) {
    for (const c of fill(x, tasks, tallies, pauseOf(x, today) as Pause, addDaysISO(today, 1), 1, today)) {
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
