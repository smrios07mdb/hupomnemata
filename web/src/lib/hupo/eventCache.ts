// What the device cache of calendar events holds (OpenSpec change hupo-show-every-event).
// In the first load with calendarFeeds.ts: import nothing heavy here.
import type { DayRange, EventsWindow } from '../calendarFeeds'
import { addDaysISO, daysBetweenISO } from '../dates'
import type { CalendarEvent, EventCommand } from '../types'
import type { KeptCommand } from './eventEdits'

/** Every range a cached window holds, the one asked for last at the end. */
export function windowRanges(win: EventsWindow | null): DayRange[] {
  return win ? [...(win.also ?? []), { from: win.from, to: win.to }] : []
}

const touch = (a: DayRange, b: DayRange) => a.from <= addDaysISO(b.to, 1) && b.from <= addDaysISO(a.to, 1)

/** `list` with `range` joined to every range it overlaps or borders. */
function joined(list: readonly DayRange[], range: DayRange): DayRange[] {
  const at = list.findIndex((r) => touch(r, range))
  if (at < 0) return [...list, range]
  const hit = [...list.filter((r) => touch(r, range)), range]
  const one = {
    from: hit.reduce((min, r) => (r.from < min ? r.from : min), range.from),
    to: hit.reduce((max, r) => (r.to > max ? r.to : max), range.to),
  }
  return [...list.slice(0, at), one, ...list.slice(at + 1).filter((r) => !touch(r, range))]
}

const daysIn = (list: readonly DayRange[]) => list.reduce((n, r) => n + daysBetweenISO(r.from, r.to) + 1, 0)

/**
 * The ranges to fetch for what was asked, oldest ask first: newest first, older ones while
 * they fit in `maxDays`. The newest is always kept, and is in the first range returned.
 */
export function keptRanges(asked: readonly DayRange[], maxDays: number): DayRange[] {
  let kept: DayRange[] = []
  for (let i = asked.length - 1; i >= 0; i--) {
    const next = joined(kept, asked[i])
    if (!kept.length || daysIn(next) <= maxDays) kept = next
  }
  return kept
}

/**
 * The event of a delete that did not reach the calendar, to draw again: under the id and
 * version the command will be sent for, with the title and times it had on screen.
 */
export function failedDeleteView(cmd: EventCommand): CalendarEvent {
  const { summary, start, end, allDay } = (cmd as KeptCommand).shown ?? cmd.base
  return { ...cmd.base, id: cmd.eventId, rev: cmd.rev, summary, start, end, allDay }
}
