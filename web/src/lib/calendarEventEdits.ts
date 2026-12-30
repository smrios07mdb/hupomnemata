// Edits of connected calendars' events on this device (OpenSpec change calendar-event-edits,
// design D6). Events are server data, never ops: an edit patches the cached row at once and
// queues one command per event in `eventOutbox`; commands go to the server one at a time,
// which answers with the event as the calendar now holds it. A refusal restores the event and
// says why; a failure while online stays visible with Retry and Discard (a failed delete draws
// the event again). A request that got no
// answer is checked with the server first (lib/hupo/eventEdits.ts). Loaded with the calendar
// view (and by refreshEvents when a command is queued), never on the first load.
import { useLiveQuery } from 'dexie-react-hooks'
import { api, ApiError, isNetworkError } from './api'
import { db } from './db'
import { resettable } from './moduleState'
import { refreshEvents } from './calendarFeeds'
import { failedDeleteView } from './hupo/eventCache'
import { carryOn, changedBeforeDelete, commandFor, currentEvent, fateOf, hide, showOnly, undoDelete, type KeptCommand } from './hupo/eventEdits'
import { t } from './i18n'
import type { CalendarEvent, CalendarEventAccess, CalendarEventPatch, EventCommand } from './types'

/** A delete waits this long, so the toast's Undo can cancel it. */
export const DELETE_DELAY_MS = 8_000

export type EventChange = CalendarEventPatch | { delete: true }

/** Where refusals and failures are told (the calendar view installs its toast). */
let notice: (text: string) => void = () => {}
export function onEventNotice(fn: (text: string) => void): () => void {
  notice = fn
  return () => { if (notice === fn) notice = () => {} }
}

const FIELDS = ['summary', 'start', 'end', 'allDay'] as const

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** The fields of `ev` that `patch` names, as they are now: the inverse change for Undo. */
export function inverseOf(ev: CalendarEvent, patch: CalendarEventPatch): CalendarEventPatch {
  const out: CalendarEventPatch = {}
  for (const f of FIELDS) if (f in patch) (out as Record<string, unknown>)[f] = ev[f]
  return out
}

/** Does `patch` leave `base` as it is? */
function returnsTo(base: CalendarEvent, patch: CalendarEventPatch): boolean {
  return FIELDS.every((f) => !(f in patch) || same(patch[f], base[f]))
}

export const commandKey = (connectionId: string, eventId: string) => `${connectionId}:${eventId}`

/**
 * Change or delete an event: the cached row changes at once and one command per event holds
 * the change (later edits merge, a delete replaces them, an edit back to the start removes
 * it). Returns the inverse change for Undo (null for a delete: Undo cancels it with
 * cancelEventDelete). Throws when the event cannot be changed from this device.
 */
export async function editEvent(ev: CalendarEvent, change: EventChange, now = Date.now(), settle = 0): Promise<CalendarEventPatch | null> {
  let inverse: CalendarEventPatch | null = null
  await db.transaction('rw', [db.calendarEvents, db.calendarSubscriptions, db.eventOutbox], async () => {
    const sub = await db.calendarSubscriptions.get(ev.subscriptionId)
    const current = await currentEvent(ev)
    if (!sub?.connectionId || !current.rev) throw new Error('event_not_editable')
    const existing = await commandFor(commandKey(sub.connectionId, current.id), current)
    const key = existing?.key ?? commandKey(sub.connectionId, current.id)
    const del = 'delete' in change
    if (!del) inverse = inverseOf(current, change)
    if (existing?.sending) {
      // In flight: the change waits and goes out against the id the server answers with.
      const next = del ? undefined : { ...(existing.next ?? {}), ...change }
      const cmd: KeptCommand = { ...existing, next, ...(del ? { patch: { delete: true }, shown: current, undone: false, notBefore: now + DELETE_DELAY_MS } : {}) }
      await db.eventOutbox.put(cmd)
    } else {
      const base = existing?.base ?? current
      // Over a delete that failed, what was changed before it still has to arrive.
      const unsent = existing && ('delete' in existing.patch ? changedBeforeDelete(existing) : existing.patch)
      const patch: EventChange = del ? { delete: true } : { ...unsent, ...change }
      // After an unanswered request, going back to the start is still a change to send.
      if (!del && !existing?.tried?.length && returnsTo(base, patch as CalendarEventPatch)) await db.eventOutbox.delete(key)
      else {
        const cmd: KeptCommand = { key, connectionId: sub.connectionId, eventId: existing?.eventId ?? current.id, rev: existing?.rev ?? current.rev, base, patch, tried: existing?.tried, shown: del ? current : undefined, notBefore: del ? now + DELETE_DELAY_MS : now + settle }
        await db.eventOutbox.put(cmd)
      }
    }
    if (ev.id !== current.id) await db.calendarEvents.delete(ev.id)
    if (del) await db.calendarEvents.delete(current.id)
    else await db.calendarEvents.put({ ...current, ...change })
  })
  // A delete waits for Undo; keys wait to settle, so several presses go out as one request.
  const wait = 'delete' in change ? DELETE_DELAY_MS : settle
  if (wait) setTimeout(() => void flushEventEdits(), wait + 50)
  else void flushEventEdits()
  return inverse
}

/**
 * Change an event and return its Undo: the inverse change on the event as it is then (found by
 * its UID, since a move gives it a new id once the server answers), or the delete cancelled.
 */
export async function editEventUndoable(ev: CalendarEvent, change: EventChange, settle = 0): Promise<() => Promise<unknown>> {
  if ('delete' in change) {
    await editEvent(ev, change)
    return () => cancelEventDelete(ev)
  }
  const inverse = await editEvent(ev, change, Date.now(), settle)
  return async () => {
    const now = await db.calendarEvents.where('subscriptionId').equals(ev.subscriptionId).filter((r) => r.uid === ev.uid).first()
    if (now && inverse) await editEvent(now, inverse)
  }
}

/** Undo an assistant's change (calendar-event-edits D12): the server restores it; the row is swapped. */
export async function undoAssistantEdit(ev: CalendarEvent): Promise<void> {
  const sub = await db.calendarSubscriptions.get(ev.subscriptionId)
  if (!sub?.connectionId) return
  const res = await api.undoCalendarEvent(sub.connectionId, ev.id)
  await db.transaction('rw', [db.calendarEvents], async () => {
    await db.calendarEvents.delete(res.replaces)
    await db.calendarEvents.put(res.event)
  })
}

/** Undo of a delete: the event comes back, or a message says why it cannot. */
export async function cancelEventDelete(ev: CalendarEvent): Promise<boolean> {
  const state = await db.transaction('rw', [db.calendarEvents, db.eventOutbox], () => undoDelete(ev, Date.now() - STALE_SEND_MS))
  if (state === 'gone') notice(deletedText(ev))
  if (state === 'send') void flushEventEdits()
  return state !== 'gone'
}

const titleOf = (ev: CalendarEvent) => ev.summary || t('Busy')
const changedText = (ev: CalendarEvent) => t('{title} changed in your calendar; your edit was not applied', { title: titleOf(ev) })
const goneText = (ev: CalendarEvent) => t('{title} is no longer in your calendar', { title: titleOf(ev) })
const deletedText = (ev: CalendarEvent) =>
  t('{title} is already deleted from your calendar. Undo cannot bring it back; add it again in your calendar app.', { title: titleOf(ev) })

/** Refusals that drop the command and restore the event, with what the toast says. */
export function refusalText(err: ApiError, ev: CalendarEvent): string {
  switch (err.code) {
    case 'event_changed': return changedText(ev)
    case 'event_gone': return goneText(ev)
    case 'event_edits_off': return t('Editing events is off for this connection')
    case 'calendar_read_only': return t('This calendar is read-only')
    case 'event_not_editable': return eventAccessText(err.serverMessage.split(': ').pop() as CalendarEventAccess['reason'])
  }
  return err.message
}

const REFUSED = new Set([400, 403, 404, 409, 422])

let flushing: Promise<void> | null = null

/**
 * Send what is due, one command at a time, oldest first. Offline, everything waits; a command
 * that fails while online is marked failed and waits for Retry or Discard.
 */
export function flushEventEdits(): Promise<void> {
  if (flushing) {
    again = true // asked while running: look once more when this run ends
    return flushing
  }
  flushing = (async () => {
    try {
      do {
        again = false
        await sendDue()
      } while (again)
    } finally {
      flushing = null
    }
  })()
  return flushing
}

let again = false
resettable('calendarEventEdits', () => { flushing = null; again = false; notice = () => {} })

/** A claim older than this was left by a closed tab or a crash, and is taken again. */
export const STALE_SEND_MS = 2 * 60_000

async function sendDue(): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return
  await settleFailed()
  for (;;) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return
    const cmd = await claimDue()
    if (!cmd) return
    if (!(await sendOne(cmd))) return
  }
}

/**
 * Take the oldest due command for this tab: checked and marked in one transaction, so two
 * tabs never send the same command (IndexedDB runs read-write transactions on a store one at
 * a time, across tabs). A command marked sending long ago is due again.
 */
function claimDue(): Promise<KeptCommand | null> {
  return db.transaction('rw', [db.eventOutbox], async () => {
    const now = Date.now()
    const due = ((await db.eventOutbox.where('notBefore').belowOrEqual(now).toArray()) as KeptCommand[])
      .filter((c) => !c.failed && (!c.sending || (c.sentAt ?? 0) <= now - STALE_SEND_MS))
    if (!due.length) return null
    const patch = 'delete' in due[0].patch ? due[0].patch : { ...due[0].patch, ...due[0].next }
    // Written down before it goes out: with no answer, it may still have arrived.
    const cmd: KeptCommand = { ...due[0], patch, next: undefined, sending: true, sentAt: now, tried: [...(due[0].tried ?? []), patch] }
    await db.eventOutbox.put(cmd)
    return cmd
  })
}

/** Is the command still this send's? Not after Discard, sign-out, or another tab taking it over. */
async function claimed(cmd: KeptCommand): Promise<KeptCommand | undefined> {
  const latest: KeptCommand | undefined = await db.eventOutbox.get(cmd.key)
  return latest?.sentAt === cmd.sentAt ? latest : undefined
}

/** One command this tab claimed; false stops the loop (offline). */
async function sendOne(cmd: KeptCommand): Promise<boolean> {
  try {
    if ('delete' in cmd.patch) {
      await api.deleteCalendarEvent(cmd.connectionId, cmd.eventId, cmd.rev)
      const undone = await db.transaction('rw', [db.calendarEvents, db.eventOutbox], async () => {
        const latest = await claimed(cmd)
        if (!latest) return false
        await db.eventOutbox.delete(cmd.key)
        if (latest.undone) await hide(cmd.base)
        return latest.undone
      })
      if (undone) notice(deletedText(cmd.base))
      return true
    }
    const res = await api.updateCalendarEvent(cmd.connectionId, cmd.eventId, { ...cmd.patch, rev: cmd.rev })
    await db.transaction('rw', [db.calendarEvents, db.eventOutbox], async () => {
      const latest = await claimed(cmd)
      if (!latest) return
      await db.calendarEvents.delete(res.replaces)
      await carryOn(latest, res.event, latest.next)
    })
    return true
  } catch (err) {
    const latest = await claimed(cmd)
    if (!latest) return true
    // A 4xx says this request changed nothing; no answer, or a server fault, leaves it open.
    const answered = err instanceof ApiError && err.status < 500
    const tried = answered ? cmd.tried!.slice(0, -1) : cmd.tried!
    const offline = isNetworkError(err) && typeof navigator !== 'undefined' && navigator.onLine === false
    // Offline it waits. So does a delete Undo was pressed on: the rewrite that follows finds out.
    if (offline || (latest.undone && 'delete' in cmd.patch)) {
      await hold(cmd.key, tried)
      return !offline
    }
    const refused = err instanceof ApiError && REFUSED.has(err.status)
    if (refused && !tried.length) await refuse(cmd, err)
    else if (answered && !refused) await fail(cmd, err, tried)
    else await settle({ ...cmd, tried }, err)
    return true
  }
}

/** A request ended without success: keep the command, with what waited behind it. */
async function hold(key: string, tried: KeptCommand['tried'], failed?: string): Promise<void> {
  await db.transaction('rw', [db.calendarEvents, db.eventOutbox], async () => {
    const latest: KeptCommand | undefined = await db.eventOutbox.get(key)
    if (!latest) return
    const patch = 'delete' in latest.patch ? latest.patch : { ...latest.patch, ...latest.next }
    const cmd: KeptCommand = { ...latest, patch, next: undefined, tried, sending: false, failed }
    await db.eventOutbox.put(cmd)
    if (failed && 'delete' in patch) await showOnly(failedDeleteView(cmd))
  })
}

/** A failure while online is not retried alone: Retry or Discard (review fixes). */
async function fail(cmd: KeptCommand, err: unknown, tried: KeptCommand['tried']): Promise<void> {
  await hold(cmd.key, tried, err instanceof ApiError ? err.code : 'unreachable')
  notice(t('{title} could not be saved to your calendar', { title: titleOf(cmd.base) }))
}

/** The server said no: the command goes, the event is as it was and the message says why. */
async function refuse(cmd: KeptCommand, err: ApiError): Promise<void> {
  if (cmd.undone && err.status === 404) {
    await db.transaction('rw', [db.calendarEvents, db.eventOutbox], async () => {
      await db.eventOutbox.delete(cmd.key)
      await hide(cmd.base)
    })
    notice(deletedText(cmd.base))
  } else {
    await restore(cmd)
    notice(refusalText(err, cmd.base))
  }
  void refreshEvents()
}

/** Was Undo pressed on this delete during the lookup? Then its rewrite has not gone out yet. */
async function undoneMeanwhile(cmd: KeptCommand): Promise<boolean> {
  return 'delete' in cmd.patch && !!(await claimed(cmd))?.undone
}

/**
 * Unanswered requests: ask the server what became of them before saying anything. `err` is the
 * failure just met; without it a command that already failed is looked at again, quietly.
 */
async function settle(cmd: KeptCommand, err?: unknown): Promise<void> {
  const fate = await fateOf(cmd)
  const status = err instanceof ApiError ? err.status : 0
  // A 409 while the server still lists the old version: it has not read the calendar again.
  if (fate.at === 'unknown' || (fate.at === 'unsent' && (status === 409 || !REFUSED.has(status)))) {
    // In one transaction, so Undo cannot land between the look and the mark.
    await db.transaction('rw', [db.calendarEvents, db.eventOutbox], async () => {
      if (await undoneMeanwhile(cmd)) await hold(cmd.key, cmd.tried)
      else if (err !== undefined) await fail(cmd, err, cmd.tried)
    })
    return
  }
  if (fate.at === 'unsent') return refuse(cmd, err as ApiError)
  // Only a write answered with a 404 says the event is gone.
  const gone = status === 404 || cmd.failed === 'not_found' || cmd.failed === 'event_gone'
  let text = ''
  let dropped = false
  await db.transaction('rw', [db.calendarEvents, db.eventOutbox], async () => {
    const latest = await claimed(cmd)
    if (!latest) return
    if (fate.at === 'arrived') {
      await carryOn(latest, fate.event, 'delete' in latest.patch ? undefined : { ...latest.patch, ...latest.next })
      return
    }
    // Not found proves nothing yet: the rewrite Undo queued goes out, and its answer does.
    if (fate.at === 'missing' && !gone && (await undoneMeanwhile(cmd))) {
      await hold(cmd.key, cmd.tried)
      return
    }
    await db.eventOutbox.delete(cmd.key)
    dropped = true
    if (fate.at === 'changed') {
      await showOnly(fate.event)
      text = changedText(cmd.base)
    } else {
      await hide(cmd.base)
      if (latest.undone) text = gone ? deletedText(cmd.base) : changedText(cmd.base)
      else if (!('delete' in latest.patch)) text = gone ? goneText(cmd.base) : changedText(cmd.base)
    }
  })
  if (text) notice(text)
  // A delete goes without a word, but the event may be somewhere else: fetch the list again.
  if (dropped) void refreshEvents()
}

/** Failed commands whose request may have arrived: what the server lists now can settle them. */
async function settleFailed(): Promise<void> {
  const open = ((await db.eventOutbox.toArray()) as KeptCommand[]).filter((c) => c.failed && c.tried?.length)
  for (const cmd of open) await settle(cmd)
}

async function restore(cmd: EventCommand): Promise<void> {
  await db.transaction('rw', [db.calendarEvents, db.eventOutbox], async () => {
    await db.eventOutbox.delete(cmd.key)
    await showOnly(cmd.base)
  })
}

/** Send a failed command again. */
export async function retryEventEdit(key: string): Promise<void> {
  await db.transaction('rw', [db.calendarEvents, db.eventOutbox], async () => {
    const cmd = await db.eventOutbox.get(key)
    if (!cmd) return
    await db.eventOutbox.update(key, { failed: undefined, sending: false, notBefore: Date.now() })
    // A delete on its way is not on screen.
    if ('delete' in cmd.patch) {
      await hide(cmd.base)
      await db.calendarEvents.delete(cmd.eventId)
    }
  })
  await flushEventEdits()
}

/** Drop a failed command and show the event as it was. */
export async function discardEventEdit(key: string): Promise<void> {
  const cmd: KeptCommand | undefined = await db.eventOutbox.get(key)
  if (!cmd) return
  await restore(cmd)
  // It may have arrived: show what the calendar holds.
  if (cmd.tried?.length) void refreshEvents()
}

/** The queued commands by event id, live. */
export function useEventCommands(): Map<string, EventCommand> {
  const rows = useLiveQuery(() => db.eventOutbox.toArray(), [], [])
  return new Map(rows.map((c) => [c.eventId, c]))
}

/** Why an event cannot be changed, for its tooltip and popover. */
export function eventAccessText(reason: CalendarEventAccess['reason'] | undefined): string {
  switch (reason) {
    case 'edits_off': return t('Editing events is off for this connection')
    case 'calendar_read_only': return t('This calendar is read-only')
    case 'recurring': return t('Repeating events are read-only for now')
    case 'has_guests': return t('This event has guests')
    case 'not_organizer': return t('Someone else organised this event')
    case 'no_etag':
    case 'refresh_pending': return t('This event can be changed after the next sync')
  }
  return t('From a subscribed calendar. Edit it in its own app.')
}

if (typeof window !== 'undefined') window.addEventListener('online', () => void flushEventEdits())
