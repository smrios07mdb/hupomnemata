// What the device cache of calendar events holds (OpenSpec change hupo-show-every-event).
// In the first load with calendarFeeds.ts: import nothing heavy here.
import type { DayRange, EventsWindow } from '../calendarFeeds'
import type { CalendarEvent, EventCommand } from '../types'
import type { KeptCommand } from './eventEdits'

/** Every range a cached window holds, the one asked for last at the end. */
export function windowRanges(win: EventsWindow | null): DayRange[] {
  return win ? [...(win.also ?? []), { from: win.from, to: win.to }] : []
}

/** True when one of the ranges holds every day of `range`. */
export const within = (ranges: readonly DayRange[], range: DayRange) => ranges.some((r) => r.from <= range.from && r.to >= range.to)

/**
 * The ranges to fetch for what was asked, oldest ask first: the three asked for last,
 * leaving out one that a later one holds. The newest comes first.
 */
export function keptRanges(asked: readonly DayRange[]): DayRange[] {
  const kept: DayRange[] = []
  for (let i = asked.length; i-- && kept.length < 3;) if (!within(kept, asked[i])) kept.push(asked[i])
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
