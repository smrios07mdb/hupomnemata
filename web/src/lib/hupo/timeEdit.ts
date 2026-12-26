// The times an edited time entry gets (fork-only, Hupomnemata). The form shows
// two clock times without a day, so a time left as shown keeps its stored
// instant, seconds included, and an entry past midnight keeps to its night.
import { hhmmOf, todayISO } from '../dates'
import type { TimeEntry } from '../types'

const DAY_MS = 86_400_000
const clockOf = (ms: number) => hhmmOf(new Date(ms))
const dayOf = (ms: number) => todayISO(new Date(ms))

/** The instant at `clock` on the local day of `ms`, `shift` days on. */
function onDay(ms: number, clock: string, shift = 0): number {
  const d = new Date(ms)
  const [h, min] = clock.split(':').map(Number)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + shift, h, min).getTime()
}

/** The instant with that clock time closest to `ms`: 23:45 next to 00:30 is the evening before. */
const nearest = (ms: number, clock: string): number =>
  [-1, 0, 1].map((k) => onDay(ms, clock, k)).reduce((a, b) => (Math.abs(b - ms) < Math.abs(a - ms) ? b : a))

/** The start and end that `start` and `end` (HH:MM) change; empty when they are as shown. */
export function editedTimes(entry: Pick<TimeEntry, 'started_at' | 'ended_at'>, start: string, end: string): { started_at?: number; ended_at?: number } {
  const { started_at, ended_at } = entry
  const newStart = !!start && start !== clockOf(started_at)
  const newEnd = !!end && (ended_at === null || end !== clockOf(ended_at))
  const crosses = ended_at !== null && dayOf(ended_at) > dayOf(started_at)
  const move = crosses ? nearest : onDay
  let from = newStart ? move(started_at, start) : started_at
  let to = newEnd ? move(ended_at ?? started_at, end) : ended_at
  // Two clock times say less than a day: a timer left on until the next day is cut back.
  if (crosses && (newStart || newEnd)) {
    while (to! - from >= DAY_MS) to = onDay(to!, clockOf(to!), -1)
  }
  // The same minute on both ends: the seconds kept on one side do not turn the entry around.
  if (to !== null && to < from && clockOf(to) === clockOf(from) && from - to < 60_000) {
    if (newEnd) to = from
    else from = to
  }
  return { ...(newStart ? { started_at: from } : {}), ...(to !== null && to !== ended_at ? { ended_at: to } : {}) }
}
