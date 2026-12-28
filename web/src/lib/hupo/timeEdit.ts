// The times an edited time entry gets (fork-only, Hupomnemata). The form shows
// two clock times without a day, so a time left as shown keeps its stored
// instant, seconds included, and an entry past midnight keeps to its night.
// A running entry counts as ending now.
import { hhmmOf, todayISO } from '../dates'
import type { TimeEntry } from '../types'

const DAY_MS = 86_400_000
/** Times before this belong to the night just passed; the latest day start the app offers. */
const SMALL_HOURS_END = '06:00'
/** How far past now a typed end may lie and still be now, rounded up. */
const ROUNDING_MS = 5 * 60_000
const clockOf = (ms: number) => hhmmOf(new Date(ms))
const dayOf = (ms: number) => todayISO(new Date(ms))

/** The instant at `clock` on the local day of `ms`, `shift` days on. */
function onDay(ms: number, clock: string, shift = 0): number {
  const d = new Date(ms)
  const [h, min] = clock.split(':').map(Number)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + shift, h, min).getTime()
}

/** The last instant with that clock time that is not after `ms`. */
const latest = (ms: number, clock: string): number => (onDay(ms, clock) <= ms ? onDay(ms, clock) : onDay(ms, clock, -1))

/** The first instant with that clock time from the minute of `ms` on. */
const first = (ms: number, clock: string): number => (onDay(ms, clock) >= ms - (ms % 60_000) ? onDay(ms, clock) : onDay(ms, clock, 1))

/** The start and end that `start` and `end` (HH:MM) change; empty when they are as shown. */
export function editedTimes(entry: Pick<TimeEntry, 'started_at' | 'ended_at'>, start: string, end: string, now = Date.now()): { started_at?: number; ended_at?: number } {
  const { started_at, ended_at } = entry
  const newStart = !!start && start !== clockOf(started_at)
  const newEnd = !!end && (ended_at === null || end !== clockOf(ended_at))
  const running = ended_at === null
  const until = ended_at ?? now
  const crosses = dayOf(until) > dayOf(started_at)
  // An entry of a day or more is a timer left on: its start stays on the day it began.
  const short = until - started_at < DAY_MS

  let from = started_at
  if (newStart) {
    from = onDay(started_at, start)
    if (short && crosses && newEnd) {
      // Both typed: the next day only for two times after midnight, early in the night or inside the entry.
      // A running entry has no end of its own: the typed start has passed, and the typed end is over or in the early night.
      const next = onDay(started_at, start, 1)
      const thatNight = running ? next <= now && (onDay(next, end) <= now || end < SMALL_HOURS_END) : start < SMALL_HOURS_END || next <= until
      if (start <= end && end < clockOf(started_at) && thatNight) from = next
    } else if (short && (running || crosses)) from = latest(until, start)
  }

  let to = ended_at
  if (newEnd) {
    if (running) to = dayOf(now) > dayOf(from) ? first(from, end) : onDay(from, end)
    else if (crosses) {
      to = first(from, end)
      // An end that has passed, or is now rounded up, does not move to a time still to come: on the day the entry began it is before the start, and refused.
      if (!newStart && ended_at <= now + ROUNDING_MS && to > now + ROUNDING_MS) to = onDay(from, end)
    } else to = onDay(ended_at, end)
  }
  // Two clock times say less than a day: a timer left on until the next day is cut back.
  if (crosses && to !== null && (newStart || newEnd)) {
    while (to - from >= DAY_MS) to = onDay(to, clockOf(to), -1)
  }
  // The same minute on both ends: the seconds kept on one side do not turn the entry around.
  if (to !== null && to < from && clockOf(to) === clockOf(from) && from - to < 60_000) {
    if (newEnd) to = from
    else from = to
  }
  return { ...(newStart ? { started_at: from } : {}), ...(to !== null && to !== ended_at ? { ended_at: to } : {}) }
}
