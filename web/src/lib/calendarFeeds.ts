// Events of subscribed calendars on this device (OpenSpec change calendar-feeds,
// design D8). Server data, never ops: fetched for a window around what a calendar
// view shows (Day, Week, Plan, Month and Year, calendar-events-all-views), kept in
// Dexie for offline use, refreshed when stale, on reconnect and when the server says
// the calendars changed. A window wider than one request is fetched in pieces.
import { api } from './api'
import { addDaysISO, daysBetweenISO, logicalToday } from './dates'
import { db, getMeta, setMeta } from './db'
import { failedDeleteView, keptRanges, windowRanges, within } from './hupo/eventCache'
import type { CalendarEvent, CalendarSubscription, EventCommand } from './types'

const WINDOW_KEY = 'calendar.events.window'
const SHOW_KEY = 'calendar.showEvents'
/** A cache older than this is refreshed when a view asks for it. */
export const STALE_MS = 10 * 60 * 1000
/** Days fetched either side of the asked range. */
export const PAD_DAYS = 28
/** The server's bound on one request. */
export const MAX_DAYS = 92
/** The widest window a device fetches (a year, as the Year view shows, and a week). */
export const MAX_WINDOW_DAYS = 373

export interface EventsWindow {
  from: string
  to: string
  fetchedAt: number
  /** Other ranges held, asked for while this one was loading. */
  also?: DayRange[]
}

export interface DayRange {
  from: string
  to: string
}

export function cachedWindow(): Promise<EventsWindow | null> {
  return getMeta<EventsWindow | null>(WINDOW_KEY, null)
}

/** True when the cache holds every day of the range. */
export function covers(win: EventsWindow | null, range: DayRange): boolean {
  return within(windowRanges(win), range)
}

/**
 * The range to fetch: the asked range padded, within the server's bound; a range wider
 * than one request (stacked months, a year) is fetched as it is, up to MAX_WINDOW_DAYS.
 */
export function fetchRange(range: DayRange): DayRange {
  if (daysBetweenISO(range.from, range.to) + 1 > MAX_DAYS) {
    const last = addDaysISO(range.from, MAX_WINDOW_DAYS - 1)
    return { from: range.from, to: range.to < last ? range.to : last }
  }
  let from = addDaysISO(range.from, -PAD_DAYS)
  let to = addDaysISO(range.to, PAD_DAYS)
  if (daysBetweenISO(from, to) + 1 > MAX_DAYS) {
    const extra = Math.max(0, MAX_DAYS - (daysBetweenISO(range.from, range.to) + 1))
    from = addDaysISO(range.from, -Math.floor(extra / 2))
    to = addDaysISO(range.to, Math.ceil(extra / 2))
    if (daysBetweenISO(from, to) + 1 > MAX_DAYS) to = addDaysISO(from, MAX_DAYS - 1)
  }
  return { from, to }
}

/** A window as the requests that fetch it, each at most MAX_DAYS wide. */
export function requestRanges(win: DayRange): DayRange[] {
  const out: DayRange[] = []
  for (let from = win.from; from <= win.to; from = addDaysISO(from, MAX_DAYS)) {
    const last = addDaysISO(from, MAX_DAYS - 1)
    out.push({ from, to: last < win.to ? last : win.to })
  }
  return out
}

/**
 * The events route answers 404 feeds_disabled while both calendar feeds and calendar sync are
 * off (the default), so it is not asked then; the switches are plain 200 reads. When they
 * cannot be read the state is unknown and the events request is made anyway.
 */
async function calendarsOn(): Promise<boolean> {
  try {
    return (await api.calendarFeedsSwitch.get()).enabled || (await api.calendarSyncSwitch.get()).enabled
  } catch {
    return true // unknown: ask the events route, which fails by itself when offline
  }
}

/** The running fetch; it answers for each caller's range. */
let inflight: Promise<(range?: DayRange) => boolean> | null = null
/** Ranges asked for while the running fetch lasts, oldest first; `again` when it does not load one. */
let asked: DayRange[] = []
let again = false

// Only ranges that get fetched go on the list: a range one of them holds moves that one to the
// end. Its own padded range would be counted as held without ever being requested.
function ask(range: DayRange): void {
  const held = keptRanges(asked).find((r) => within([r], range))
  if (!held) again = true
  asked.push(held ?? fetchRange(range))
}

/** Fetch these ranges and replace the cache with them. */
async function load(ranges: DayRange[]): Promise<void> {
  // One request per piece, in order; an event in two pieces is kept once (by id).
  const events = new Map<string, CalendarEvent>()
  const subs = new Map<string, CalendarSubscription>()
  for (const piece of ranges.flatMap(requestRanges)) {
    const res = await api.calendarEvents(piece.from, piece.to)
    for (const ev of res.events) events.set(ev.id, ev)
    for (const sub of res.subscriptions) subs.set(sub.id, sub)
  }
  let queued = 0
  await db.transaction('rw', [db.calendarEvents, db.calendarSubscriptions, db.meta, db.eventOutbox], async () => {
    const commands = await db.eventOutbox.toArray()
    queued = commands.length
    applyQueued(events, commands)
    await db.calendarEvents.clear()
    await db.calendarSubscriptions.clear()
    await db.calendarEvents.bulkPut([...events.values()])
    await db.calendarSubscriptions.bulkPut([...subs.values()])
    const [main, ...also] = ranges
    await setMeta(WINDOW_KEY, { from: main.from, to: main.to, fetchedAt: Date.now(), ...(also.length ? { also } : {}) } satisfies EventsWindow)
  })
  // Queued edits go out after a refresh; the outbox code loads only when there is one.
  if (queued) void import('./calendarEventEdits').then((m) => m.flushEventEdits())
}

/**
 * Fetch events for a range (padded) and replace the cache. Without a range, the
 * cached window is refreshed. A range asked for while a fetch runs is loaded after it,
 * with what that one loads, and every caller waits for the last. A request that fails does
 * not drop another range: the newest one the device does not hold is then tried on its own.
 * Failures (offline, an older server) keep the cache and resolve false, for each caller whose
 * own range was not fetched. While calendars are off nothing is asked, the cache is emptied
 * (no window is kept, so turning them on is picked up by the next call) and it resolves false.
 */
export async function refreshEvents(range?: DayRange): Promise<boolean> {
  if (range) ask(range)
  inflight ??= fetchAsked(!range)
  return (await inflight)(range)
}

async function fetchAsked(refresh: boolean): Promise<(range?: DayRange) => boolean> {
  const none = () => false
  try {
    const win = await cachedWindow()
    if (refresh) asked = [...windowRanges(win), ...asked]
    if (!asked.length) return none
    // Nothing is asked while calendars are off: the cache is emptied and no window kept, so
    // turning them on is picked up by the next call.
    if (!(await calendarsOn())) {
      await db.transaction('rw', [db.calendarEvents, db.calendarSubscriptions, db.meta], async () => {
        await db.calendarEvents.clear()
        await db.calendarSubscriptions.clear()
        await db.meta.delete(WINDOW_KEY)
      })
      return none
    }
    const fetched: DayRange[] = []
    const failed: DayRange[] = []
    let ok = true
    let next = keptRanges(asked)
    while (next.length) {
      again = false
      try {
        await load(next)
        fetched.push(...next)
        next = again ? keptRanges(asked) : []
      } catch {
        ok = false
        if (next.length === 1) failed.push(...next)
        const held = await cachedWindow()
        next = keptRanges(asked).filter((r) => !covers(held, r) && !within(failed, r)).slice(0, 1)
      }
    }
    return (range) => ok || (!!range && within(fetched, range))
  } catch {
    return none
  } finally {
    inflight = null
    asked = []
  }
}

/**
 * Draws the user's queued edits over fetched events (calendar-event-edits D6), so a refresh in
 * the middle of an offline edit does not undo it: a queued delete hides the event, unless it
 * failed: that event is shown again.
 */
export function applyQueued(events: Map<string, CalendarEvent>, commands: readonly EventCommand[]): void {
  for (const c of commands) {
    const ev = events.get(c.eventId)
    if (!ev) continue
    if ('delete' in c.patch) {
      if (c.failed) events.set(c.eventId, failedDeleteView(c))
      else events.delete(c.eventId)
    } else events.set(c.eventId, { ...ev, ...c.patch, ...c.next })
  }
}

/**
 * After the user changed their subscriptions (Settings): refresh the cached window, or
 * today when the device has none yet, so Today learns about a first calendar (today-agenda D3).
 */
export async function refreshAfterChange(): Promise<boolean> {
  const today = logicalToday()
  return refreshEvents((await cachedWindow()) ? undefined : { from: today, to: today })
}

/** Make sure the cache holds a fresh copy of the range (the calendar views call this on navigation). */
export async function ensureEventsFor(range: DayRange, now = Date.now()): Promise<void> {
  if (await isFresh(range, now)) return
  await refreshEvents(range)
}

/** True when the range needs no request: cached, recent, and no running fetch is about to replace it. */
export async function isFresh(range: DayRange, now = Date.now()): Promise<boolean> {
  const win = await cachedWindow()
  return !inflight && covers(win, range) && now - win!.fetchedAt < STALE_MS
}

/** How the cached events relate to what is on screen, for the toolbar's status text. */
export function eventsStatus(win: EventsWindow | null, range: DayRange, now = Date.now()): 'fresh' | 'stale' | 'missing' {
  if (!covers(win, range)) return 'missing'
  return now - win!.fetchedAt < STALE_MS ? 'fresh' : 'stale'
}

/** The "Calendars" toggle (per device, on by default). */
export function showEvents(): Promise<boolean> {
  return getMeta<boolean>(SHOW_KEY, true)
}

export function setShowEvents(on: boolean): Promise<void> {
  return setMeta(SHOW_KEY, on)
}
