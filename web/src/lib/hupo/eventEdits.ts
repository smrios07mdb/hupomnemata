// Keeping every calendar event edit (OpenSpec change keep-every-event-edit). A move gives an
// event a new id, so it is found again by its UID; a queued command remembers the requests that
// got no answer, and the server is asked what became of them; Undo of a delete puts back what
// was on screen, and finds out by writing the event again when the delete may have arrived.
import { api } from '../api'
import { cachedWindow, MAX_DAYS, requestRanges } from '../calendarFeeds'
import { addDaysISO, eventPointIn } from '../dates'
import { db } from '../db'
import { resettable } from '../moduleState'
import { windowRanges } from './eventCache'
import type { CalendarEvent, CalendarEventPatch, CalendarWhen, EventCommand } from '../types'

export type KeptCommand = EventCommand & {
  /** Requests that got no answer, or none yet: any of them may be in the calendar. */
  tried?: EventCommand['patch'][]
  /** A queued delete: the event as it was on screen, for Undo. */
  shown?: CalendarEvent
  /** Undo was pressed on a delete that may have arrived. */
  undone?: boolean
}

/** What each version this device wrote over became, for edits made on an older copy. */
const replaced = new Map<string, CalendarEvent>()
resettable('hupoEventVersions', () => replaced.clear())

const version = (ev: CalendarEvent) => `${ev.subscriptionId}:${ev.uid}:${ev.rev}`

/** The cached rows of this event, under whatever id it has now. */
const rowsOf = (ev: CalendarEvent) =>
  db.calendarEvents.where('subscriptionId').equals(ev.subscriptionId).filter((r) => r.uid === ev.uid && r.access?.update !== false)

export async function hide(ev: CalendarEvent): Promise<void> {
  await rowsOf(ev).delete()
}

/** Draw the event once, as `ev`. */
export async function showOnly(ev: CalendarEvent): Promise<void> {
  await hide(ev)
  await db.calendarEvents.put(ev)
}

/** The event as it is now, when `ev` is a copy from before an answer or a refresh. */
export async function currentEvent(ev: CalendarEvent): Promise<CalendarEvent> {
  let current = (await db.calendarEvents.get(ev.id)) ?? (await rowsOf(ev).first()) ?? ev
  const seen = new Set<string>()
  while (!seen.has(version(current))) {
    seen.add(version(current))
    current = replaced.get(version(current)) ?? current
  }
  // The row may hold queued changes, unless an older refresh wrote it.
  const row = await db.calendarEvents.get(current.id)
  return row && !replaced.has(version(row)) ? row : current
}

/**
 * The event's queued command: under its id, or under an earlier one when a request that is out
 * has moved the event and a refresh already showed the new id.
 */
export async function commandFor(key: string, ev: CalendarEvent): Promise<KeptCommand | undefined> {
  const exact = await db.eventOutbox.get(key)
  if (exact) return exact
  for (const c of (await db.eventOutbox.toArray()) as KeptCommand[]) {
    const same = c.base.subscriptionId === ev.subscriptionId && c.base.uid === ev.uid
    if (same && (c.sending || c.tried?.length) && !(await db.calendarEvents.get(c.eventId))) return c
  }
}

/** A title as the server keeps it. */
const clean = (s: string) => s.replace(/[\p{Cc}\u2028\u2029]/gu, '').trim()
/** A start or end as something two ways of writing one time agree on. */
function moment(w: CalendarWhen): string {
  if (w.tz && w.time) {
    try {
      return JSON.stringify(eventPointIn('UTC', { date: w.date, time: w.time }, w.tz))
    } catch {
      // A zone this browser does not know: compare what is written.
    }
  }
  return JSON.stringify([w.date, w.time ?? '', w.tz ?? ''])
}

/** Does the event already hold everything `patch` names? */
function holds(ev: CalendarEvent, patch: CalendarEventPatch): boolean {
  return (patch.summary === undefined || clean(patch.summary) === clean(ev.summary))
    && (patch.allDay === undefined || patch.allDay === ev.allDay)
    && (!patch.start || moment(patch.start) === moment(ev.start))
    && (!patch.end || moment(patch.end) === moment(ev.end))
}

/** The part of `patch` the event does not hold yet. */
function unmet(ev: CalendarEvent, patch: CalendarEventPatch): CalendarEventPatch {
  const { summary, ...times } = patch
  return { ...(holds(ev, { summary }) ? {} : { summary }), ...(holds(ev, times) ? {} : times) }
}

const timesOf = (ev: CalendarEvent) => ({ start: ev.start, end: ev.end, allDay: ev.allDay })

type Fate = { at: 'unknown' } | { at: 'missing' } | { at: 'unsent' | 'arrived' | 'changed'; event: CalendarEvent }

/** Days before a known date that a wide request starts; with the days after, the route's limit. */
const BEFORE = 45

/**
 * The event as the server lists it: looked for on the days it was last known on, then as far
 * around them as one request reaches, then in what this device shows (someone may have moved it).
 */
async function listed(base: CalendarEvent, days: string[]): Promise<CalendarEvent | undefined> {
  const around = (before: number, after: number) => days.map((d) => ({ from: addDaysISO(d, -before), to: addDaysISO(d, after) }))
  const shown = await cachedWindow()
  for (const range of [...around(1, 1), ...around(BEFORE, MAX_DAYS - 1 - BEFORE), ...windowRanges(shown).flatMap(requestRanges)]) {
    const res = await api.calendarEvents(range.from, range.to)
    const found = res.events.find((e) => e.subscriptionId === base.subscriptionId && e.uid === base.uid)
    if (found) return found
  }
}

/** Ask the server what became of a command's unanswered requests. */
export async function fateOf(cmd: KeptCommand): Promise<Fate> {
  const sent = [...(cmd.tried ?? []), cmd.patch].filter((p): p is CalendarEventPatch => !('delete' in p))
  let found: CalendarEvent | undefined
  try {
    found = await listed(cmd.base, [...new Set([cmd.base, ...sent].flatMap((p) => (p.start ? [p.start.date] : [])))])
  } catch {
    return { at: 'unknown' }
  }
  // Not listed is no proof it was deleted: it may have moved further than was looked.
  if (!found) return { at: 'missing' }
  if (found.rev === cmd.rev) return { at: 'unsent', event: found }
  const before = { summary: cmd.base.summary, ...timesOf(cmd.base) }
  const arrived = sent.some((p) => holds(found, { ...before, ...p }))
  return { at: arrived ? 'arrived' : 'changed', event: found }
}

/**
 * The calendar holds `event` now, written over `latest.rev`: queue what still has to reach it
 * (a delete, or `rest`) under its new id, and draw it.
 */
export async function carryOn(latest: KeptCommand, event: CalendarEvent, rest: CalendarEventPatch = {}): Promise<void> {
  await db.eventOutbox.delete(latest.key)
  replaced.set(version({ ...event, rev: latest.rev }), event)
  const { connectionId, undone } = latest
  const on = { key: `${connectionId}:${event.id}`, connectionId, eventId: event.id, rev: event.rev ?? '', base: event, undone }
  if ('delete' in latest.patch) {
    const cmd: KeptCommand = { ...on, patch: latest.patch, shown: latest.shown, notBefore: latest.notBefore }
    await db.eventOutbox.put(cmd)
    await hide(event)
  } else {
    const patch = unmet(event, rest)
    if (Object.keys(patch).length) {
      const cmd: KeptCommand = { ...on, patch, notBefore: Date.now() }
      await db.eventOutbox.put(cmd)
    }
    await showOnly({ ...event, ...patch })
  }
}

/** What was changed before a delete, as the screen showed it: it still has to arrive. */
export function changedBeforeDelete(cmd: KeptCommand, shown: CalendarEvent = cmd.shown ?? cmd.base): CalendarEventPatch {
  const sent = (cmd.tried ?? []).flatMap((p) => ('delete' in p ? [] : Object.keys(p)))
  const title = sent.includes('summary') || !holds(shown, { summary: cmd.base.summary })
  // The server takes start, end and all-day only together.
  const times = sent.includes('start') || !holds(shown, timesOf(cmd.base))
  return { ...(title ? { summary: shown.summary } : {}), ...(times ? timesOf(shown) : {}) }
}

/**
 * Undo of a delete (inside a transaction over the events and the outbox). 'gone': it reached the
 * calendar, which OpenTodo cannot undo. 'send': the event is back and something has to go out.
 * A claim from before `staleBefore` is a closed tab's.
 */
export async function undoDelete(ev: CalendarEvent, staleBefore: number): Promise<'back' | 'send' | 'gone'> {
  const cmd = ((await db.eventOutbox.toArray()) as KeptCommand[])
    .find((c) => c.base.subscriptionId === ev.subscriptionId && c.base.uid === ev.uid && 'delete' in c.patch)
  if (!cmd) return (await rowsOf(ev).count()) ? 'back' : 'gone'
  const shown = cmd.shown ?? cmd.base
  const pending = changedBeforeDelete(cmd, shown)
  const live = !!cmd.sending && (cmd.sentAt ?? 0) > staleBefore
  const arriving = !!cmd.tried?.some((p) => 'delete' in p)
  await showOnly(shown)
  if (!live && !cmd.tried?.length && holds(cmd.base, pending)) {
    await db.eventOutbox.delete(cmd.key)
    return 'back'
  }
  // A delete that may have arrived: writing the event again only works while it still exists.
  const rewrite = shown.summary.trim() ? { summary: shown.summary } : timesOf(shown)
  const patch = arriving ? { ...rewrite, ...pending } : pending
  const next: KeptCommand = {
    ...cmd, patch, next: live ? patch : undefined, shown: undefined, undone: arriving,
    sending: live, failed: undefined, notBefore: Date.now(),
  }
  await db.eventOutbox.put(next)
  return 'send'
}
