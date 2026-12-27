// Quick second edits, slow and lost answers, and Undo of a delete, against a made-up calendar
// server (OpenSpec change keep-every-event-edit).
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CalendarEvent, CalendarEventPatch, CalendarWhen } from '../types'

const { FakeApiError, server } = vi.hoisted(() => {
  class FakeApiError extends Error {
    serverMessage: string
    constructor(public status: number, public code: string, message = code) {
      super(message)
      this.serverMessage = message
    }
  }
  return { FakeApiError, server: { update: vi.fn(), remove: vi.fn(), list: vi.fn() } }
})
vi.mock('../api', () => ({
  ApiError: FakeApiError,
  isNetworkError: (e: unknown) => e instanceof TypeError,
  api: {
    updateCalendarEvent: (...a: unknown[]) => server.update(...a),
    deleteCalendarEvent: (...a: unknown[]) => server.remove(...a),
    calendarEvents: (...a: unknown[]) => server.list(...a),
    calendarFeedsSwitch: { get: async () => ({ enabled: false }) },
    calendarSyncSwitch: { get: async () => ({ enabled: true }) },
  },
}))

import { cancelEventDelete, DELETE_DELAY_MS, discardEventEdit, editEvent, editEventUndoable, flushEventEdits, onEventNotice, retryEventEdit } from '../calendarEventEdits'
import { refreshEvents } from '../calendarFeeds'
import { db, setMeta, useDatabase } from '../db'

const sub = { id: 's1', name: 'Work', color: '', enabled: true, lastSuccessAt: 1, managed: true, connectionId: 'c1', calendarUrl: 'https://x/cal/', editEvents: true }
const when = (time: string): CalendarWhen => ({ date: '2026-11-12', time, tz: 'Europe/Berlin' })
const at = (time: string, end: string) => ({ start: when(time), end: when(end), allDay: false })

interface Stored { summary: string; start: CalendarWhen; end: CalendarWhen; allDay: boolean; rev: string }

/**
 * What happens to the next write: it arrives and is answered, its answer is lost, the request
 * itself is lost, or the calendar takes it and its answer never reaches the server, which then
 * still holds the old version until it reads the calendar again.
 */
type Fate = 'ok' | 'lose-answer' | 'lose-request' | 'calendar-silent'

/**
 * A calendar with one event, behind a server that answers like OpenTodo's: the id comes from
 * the start, so a move changes it; every write gives a new rev; a write needs the current rev.
 */
function fakeCalendar() {
  let version = 1
  const first: Stored = { summary: 'Standup', ...at('09:00', '09:30'), rev: 'r1' }
  let real: Stored | null = first
  let cache: Stored | null = first
  const fates: Fate[] = []
  const holds: Promise<void>[] = []
  const writes: string[] = []
  const id = (e: Stored) => `e@${e.start.time}`
  const served = (e: Stored): CalendarEvent => ({
    id: id(e), subscriptionId: 's1', uid: 'u1', location: '', free: false, access: { update: true, delete: true }, ...structuredClone(e),
  })
  const check = (eventId: string, rev: string): Stored => {
    if (!cache || id(cache) !== eventId) throw new FakeApiError(404, 'not_found')
    if (cache.rev !== rev) throw new FakeApiError(409, 'event_changed')
    if (!real) {
      cache = null
      throw new FakeApiError(404, 'event_gone')
    }
    if (real.rev !== rev) throw new FakeApiError(409, 'event_changed')
    return real
  }
  async function write<T>(log: string, apply: () => T, silent: () => void): Promise<T> {
    writes.push(log)
    const hold = holds.shift()
    const fate = fates.shift() ?? 'ok'
    if (fate === 'lose-request') {
      await hold
      throw new TypeError('Failed to fetch')
    }
    if (fate === 'calendar-silent') {
      silent()
      await hold
      throw new FakeApiError(502, 'calendar_unreachable')
    }
    let answer: () => T
    try {
      const value = apply()
      answer = () => value
    } catch (err) {
      answer = () => { throw err }
    }
    await hold // the write is done; only the answer is slow
    if (fate === 'lose-answer') throw new TypeError('Failed to fetch')
    return answer()
  }
  server.update.mockImplementation((_c: string, eventId: string, body: CalendarEventPatch & { rev: string }) => {
    const { rev, ...patch } = body
    return write(`PATCH ${eventId} ${patch.summary ?? ''}${patch.start?.time ?? ''}`, () => {
      const next = { ...check(eventId, rev), ...patch, rev: `r${++version}` }
      real = cache = next
      return { event: served(next), replaces: eventId }
    }, () => { real = { ...check(eventId, rev), ...patch, rev: `r${++version}` } })
  })
  server.remove.mockImplementation((_c: string, eventId: string, rev: string) =>
    write(`DELETE ${eventId}`, () => {
      check(eventId, rev)
      real = cache = null
    }, () => { check(eventId, rev); real = null }))
  server.list.mockImplementation(async (from: string, to: string) => ({
    events: cache && cache.start.date >= from && cache.start.date <= to ? [served(cache)] : [],
    subscriptions: [sub],
  }))
  return {
    writes,
    fate: (...f: Fate[]) => fates.push(...f),
    /** Make the next write's answer slow; call the result to let it through. */
    slow(): () => void {
      let release = () => {}
      holds.push(new Promise<void>((r) => { release = r }))
      return release
    },
    /** The server reads the calendar again. */
    sync: () => { cache = real },
    /** Someone changes the event in their calendar app, and the server reads it. */
    someoneElse: (change: Partial<Stored>) => { real = cache = { ...real!, ...change, rev: `r${++version}` } },
    holds: (): Stored | null => real,
    served: () => served(cache!),
  }
}

let calendar: ReturnType<typeof fakeCalendar>
let ev: CalendarEvent
const notices: string[] = []
let online = true
let n = 0

beforeEach(async () => {
  useDatabase(`hupo-event-edits-${Date.now()}-${n++}`)
  vi.clearAllMocks()
  notices.length = 0
  onEventNotice((t) => notices.push(t))
  online = true
  vi.stubGlobal('navigator', { get onLine() { return online } })
  calendar = fakeCalendar()
  ev = calendar.served()
  await db.calendarSubscriptions.put(sub)
  await db.calendarEvents.put(ev)
  await setMeta('calendar.events.window', { from: '2026-11-01', to: '2026-11-30', fetchedAt: 1 })
})
afterEach(() => { vi.unstubAllGlobals() })

const requests = (count: number) => vi.waitFor(() => expect(calendar.writes).toHaveLength(count))
/** The queue has nothing left to do, or only what waits for the person. */
const idle = () => vi.waitFor(async () => {
  await flushEventEdits()
  expect((await db.eventOutbox.toArray()).filter((c) => !c.failed)).toEqual([])
})
const shown = async () => (await db.calendarEvents.toArray()).map((e) => `${e.start.time} ${e.summary}`)
const inCalendar = () => { const e = calendar.holds(); return e && `${e.start.time} ${e.summary}` }
const row = async () => (await db.calendarEvents.toArray())[0]
/** Delete, as if the 8 seconds for Undo had already passed. */
const deleteDue = () => editEvent(ev, { delete: true }, Date.now() - DELETE_DELAY_MS)
const bothArrived = async () => {
  await idle()
  expect(inCalendar()).toBe('10:00 Planning')
  expect(await shown()).toEqual(['10:00 Planning'])
  expect(await db.eventOutbox.count()).toBe(0)
  expect(notices).toEqual([])
}

describe('a second edit made soon after the first', () => {
  it('arrives when it starts from the copy from before the answer', async () => {
    await editEvent(ev, at('10:00', '10:30'))
    await idle()
    await editEvent(ev, { summary: 'Planning' }) // ev still has the id and rev from before the move
    await bothArrived()
    expect(calendar.writes).toEqual(['PATCH e@09:00 10:00', 'PATCH e@10:00 Planning'])
  })

  it('arrives after a slow answer, also when a refresh already showed the move', async () => {
    const release = calendar.slow()
    await editEvent(ev, at('10:00', '10:30'))
    await requests(1)
    await editEvent(ev, { summary: 'Planning' })
    await refreshEvents() // the server told the devices before it answered this one
    await editEvent(await row(), { summary: 'Review' })
    release()
    await idle()
    expect(inCalendar()).toBe('10:00 Review')
    expect(await shown()).toEqual(['10:00 Review'])
    expect(calendar.writes).toEqual(['PATCH e@09:00 10:00', 'PATCH e@10:00 Review'])
    expect(notices).toEqual([])
  })

  it('arrives when an older refresh lands after the first answer', async () => {
    const old = { events: [ev], subscriptions: [sub] }
    let answer = () => {}
    server.list.mockImplementationOnce(() => new Promise((r) => { answer = () => r(old) }))
    const refresh = refreshEvents()
    await vi.waitFor(() => expect(server.list).toHaveBeenCalled())
    await editEvent(ev, at('10:00', '10:30'))
    await idle()
    answer()
    await refresh
    await editEvent(await row(), { summary: 'Planning' })
    await bothArrived()
  })
})

describe('a lost answer', () => {
  it('to a move: the move counts as saved and the next edit follows', async () => {
    const release = calendar.slow()
    calendar.fate('lose-answer')
    await editEvent(ev, at('10:00', '10:30'))
    await requests(1)
    await editEvent(ev, { summary: 'Planning' })
    release()
    await bothArrived()
    expect(calendar.writes).toEqual(['PATCH e@09:00 10:00', 'PATCH e@10:00 Planning'])
  })

  it('to a move that is then undone: the event goes back', async () => {
    const release = calendar.slow()
    calendar.fate('lose-answer')
    const undo = await editEventUndoable(ev, at('10:00', '10:30'))
    await requests(1)
    online = false
    release()
    await vi.waitFor(async () => expect((await db.eventOutbox.toArray())[0]?.sending).toBe(false))
    await undo()
    online = true
    await idle()
    expect(inCalendar()).toBe('09:00 Standup')
    expect(await shown()).toEqual(['09:00 Standup'])
    expect(notices).toEqual([])
  })

  it('to a rename: it is not taken for a failure or a refusal', async () => {
    calendar.fate('lose-answer')
    await editEvent(ev, { summary: 'Planning' })
    await idle()
    expect(await db.eventOutbox.count()).toBe(0)
    expect(await shown()).toEqual(['09:00 Planning'])
    expect(notices).toEqual([])
  })

  it('as the device goes offline: the next edit goes out after reconnecting', async () => {
    const release = calendar.slow()
    calendar.fate('lose-answer')
    await editEvent(ev, at('10:00', '10:30'))
    await requests(1)
    online = false
    release()
    await vi.waitFor(async () => expect((await db.eventOutbox.toArray())[0]?.sending).toBe(false))
    await editEvent(ev, { summary: 'Planning' })
    online = true
    await bothArrived()
  })

  it('when the request never arrived: it waits for Retry, then every change goes', async () => {
    const release = calendar.slow()
    calendar.fate('lose-request')
    await editEvent(ev, { summary: 'Planning' })
    await requests(1)
    await editEvent(ev, at('10:00', '10:30'))
    release()
    await vi.waitFor(() => expect(notices).toEqual(['Standup could not be saved to your calendar']))
    expect(inCalendar()).toBe('09:00 Standup')
    notices.length = 0
    await retryEventEdit((await db.eventOutbox.toArray())[0].key)
    await bothArrived()
  })

  it('when the request never arrived: a later edit keeps the one made while it was out', async () => {
    const release = calendar.slow()
    calendar.fate('lose-request')
    await editEvent(ev, at('11:00', '11:30'))
    await requests(1)
    await editEvent(ev, { summary: 'Planning' })
    release()
    await vi.waitFor(async () => expect((await db.eventOutbox.toArray())[0]?.failed).toBeTruthy())
    notices.length = 0
    await editEvent(ev, at('10:00', '10:30'))
    await bothArrived()
  })

  it('between the calendar and the server: never "not applied", and it settles once the server reads again', async () => {
    calendar.fate('calendar-silent')
    await editEvent(ev, at('10:00', '10:30'))
    await vi.waitFor(async () => expect((await db.eventOutbox.toArray())[0]?.failed).toBeTruthy())
    await editEvent(ev, { summary: 'Planning' })
    await vi.waitFor(async () => expect((await db.eventOutbox.toArray())[0]?.failed).toBeTruthy())
    expect(notices.join()).not.toContain('not applied')
    notices.length = 0
    calendar.sync()
    await refreshEvents()
    await bothArrived()
  })

  it('followed by a change from someone else: theirs stands, once', async () => {
    calendar.fate('lose-request')
    await editEvent(ev, at('10:00', '10:30'))
    await vi.waitFor(async () => expect((await db.eventOutbox.toArray())[0]?.failed).toBeTruthy())
    notices.length = 0
    calendar.someoneElse(at('12:00', '12:30'))
    await retryEventEdit((await db.eventOutbox.toArray())[0].key)
    await idle()
    expect(await db.eventOutbox.count()).toBe(0)
    expect(await shown()).toEqual(['12:00 Standup'])
    expect(notices).toEqual(['Standup changed in your calendar; your edit was not applied'])
  })

  it('then Discard: the event is shown once, as the calendar holds it', async () => {
    calendar.fate('calendar-silent')
    await editEvent(ev, at('10:00', '10:30'))
    await vi.waitFor(async () => expect((await db.eventOutbox.toArray())[0]?.failed).toBeTruthy())
    calendar.sync()
    await db.calendarEvents.clear() // a refresh drew the moved event under its new id
    await db.calendarEvents.put(calendar.served())
    await discardEventEdit((await db.eventOutbox.toArray())[0].key)
    await vi.waitFor(async () => expect(await shown()).toEqual(['10:00 Standup']))
  })
})

describe('Undo of a delete, before it arrived', () => {
  it('brings the event back with the move made just before, which still arrives', async () => {
    online = false
    await editEvent(ev, at('10:00', '10:30'))
    await editEvent(ev, { delete: true })
    expect(await cancelEventDelete(ev)).toBe(true)
    expect(await shown()).toEqual(['10:00 Standup'])
    online = true
    await idle()
    expect(inCalendar()).toBe('10:00 Standup')
    expect(calendar.writes).toEqual(['PATCH e@09:00 10:00'])
  })

  it('works while the move is still being sent', async () => {
    const release = calendar.slow()
    await editEvent(ev, at('10:00', '10:30'))
    await requests(1)
    await editEvent(ev, { delete: true })
    expect(await cancelEventDelete(ev)).toBe(true)
    release()
    await idle()
    expect(inCalendar()).toBe('10:00 Standup')
    expect(await shown()).toEqual(['10:00 Standup'])
    expect(calendar.writes).toHaveLength(1)
  })

  it('works after the move was answered, and the delete kept its 8 seconds', async () => {
    const release = calendar.slow()
    await editEvent(ev, at('10:00', '10:30'))
    await requests(1)
    await editEvent(ev, { delete: true })
    release()
    await vi.waitFor(async () => expect((await db.eventOutbox.toArray())[0]?.eventId).toBe('e@10:00'))
    await flushEventEdits()
    expect(calendar.writes).toHaveLength(1)
    expect(await cancelEventDelete(ev)).toBe(true)
    await idle()
    expect(inCalendar()).toBe('10:00 Standup')
    expect(await shown()).toEqual(['10:00 Standup'])
    expect(calendar.writes).toHaveLength(1)
  })

  it('brings it back when the request for the delete was lost', async () => {
    calendar.fate('lose-request')
    await deleteDue()
    await vi.waitFor(async () => { await flushEventEdits(); expect((await db.eventOutbox.toArray())[0]?.failed).toBeTruthy() })
    notices.length = 0
    expect(await cancelEventDelete(ev)).toBe(true)
    await idle()
    expect(await shown()).toEqual(['09:00 Standup'])
    expect(inCalendar()).toBe('09:00 Standup')
    expect(notices).toEqual([])
  })

  it('brings it back when the delete was on its way and never arrived', async () => {
    const release = calendar.slow()
    calendar.fate('lose-request')
    await deleteDue()
    void flushEventEdits()
    await requests(1)
    expect(await cancelEventDelete(ev)).toBe(true)
    release()
    await idle()
    expect(await shown()).toEqual(['09:00 Standup'])
    expect(inCalendar()).toBe('09:00 Standup')
    expect(await db.eventOutbox.count()).toBe(0)
  })
})

const CANNOT = 'Standup is already deleted from your calendar. Undo cannot bring it back; add it again in your calendar app.'
const gone = async () => {
  await idle()
  expect(notices).toEqual([CANNOT])
  expect(await shown()).toEqual([])
  expect(await db.eventOutbox.count()).toBe(0)
}

describe('Undo of a delete, after it arrived', () => {
  it('says it cannot', async () => {
    await deleteDue()
    await idle()
    expect(await cancelEventDelete(ev)).toBe(false)
    await gone()
  })

  it('says so when the delete was on its way', async () => {
    const release = calendar.slow()
    await deleteDue()
    void flushEventEdits()
    await requests(1)
    await cancelEventDelete(ev)
    release()
    await gone()
  })

  it('says so when the answer to the delete was lost', async () => {
    calendar.fate('lose-answer')
    await deleteDue()
    await idle()
    expect(notices).toEqual([])
    expect(await cancelEventDelete(ev)).toBe(false)
    await gone()
  })

  it('says so when only the calendar knows yet that it is deleted', async () => {
    calendar.fate('calendar-silent')
    await deleteDue()
    await vi.waitFor(async () => { await flushEventEdits(); expect((await db.eventOutbox.toArray())[0]?.failed).toBeTruthy() })
    notices.length = 0
    await cancelEventDelete(ev)
    await gone()
  })

  it('offline after a lost answer: shows the event, then says so once it can check', async () => {
    const release = calendar.slow()
    calendar.fate('lose-answer')
    await deleteDue()
    void flushEventEdits()
    await requests(1)
    online = false
    release()
    await vi.waitFor(async () => expect((await db.eventOutbox.toArray())[0]?.sending).toBe(false))
    expect(await cancelEventDelete(ev)).toBe(true)
    expect(await shown()).toEqual(['09:00 Standup'])
    online = true
    await gone()
  })
})

/** Hold the next event list request; `release` lets it through, or loses its answer. */
function slowLookup() {
  const list = server.list.getMockImplementation()!
  let release: (lost?: boolean) => void = () => {}
  const held = new Promise<boolean | undefined>((r) => { release = r })
  let asked = false
  server.list.mockImplementationOnce(async (from: string, to: string) => {
    asked = true
    if (await held) throw new TypeError('Failed to fetch')
    return list(from, to)
  })
  return { asked: () => vi.waitFor(() => expect(asked).toBe(true)), release }
}
/** Press Undo while the device asks what became of a delete, then let the question through. */
async function undoDuring(lookup: ReturnType<typeof slowLookup>, lost = false) {
  await lookup.asked()
  expect(await cancelEventDelete(ev)).toBe(true)
  lookup.release(lost)
}

describe('Undo while the device looks up a delete that arrived', () => {
  it('says so when the answer was just lost', async () => {
    const lookup = slowLookup()
    calendar.fate('lose-answer')
    await deleteDue()
    void flushEventEdits()
    await undoDuring(lookup)
    await gone()
    expect(calendar.writes).toHaveLength(2)
  })

  it('says so when the delete had already failed', async () => {
    calendar.fate('lose-answer')
    server.list.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await deleteDue()
    await vi.waitFor(async () => { await flushEventEdits(); expect((await db.eventOutbox.toArray())[0]?.failed).toBeTruthy() })
    notices.length = 0
    const lookup = slowLookup()
    void flushEventEdits()
    await undoDuring(lookup)
    await gone()
  })

  it('says so when that lookup gets no answer either', async () => {
    const lookup = slowLookup()
    calendar.fate('lose-answer')
    await deleteDue()
    void flushEventEdits()
    await undoDuring(lookup, true)
    await gone()
  })

  it('says so when only the calendar knows yet that it is deleted', async () => {
    const lookup = slowLookup()
    calendar.fate('calendar-silent')
    await deleteDue()
    void flushEventEdits()
    await undoDuring(lookup)
    await gone()
  })
})

/** The event at 12:00 on another day, as someone moved it in their calendar app. */
const movedTo = (date: string) => ({ start: { ...when('12:00'), date }, end: { ...when('12:30'), date } })
const CHANGED = 'Standup changed in your calendar; your edit was not applied'
/** Send what is due, lose it on the way, and let someone move the event before that is noticed. */
async function lostAndMoved(date: string, send: () => Promise<unknown>) {
  const release = calendar.slow()
  calendar.fate('lose-request')
  await send()
  void flushEventEdits()
  await requests(1)
  calendar.someoneElse(movedTo(date))
  release()
}

describe('someone else moves the event while a request is lost', () => {
  it('a week away after an edit: it is found, not called gone', async () => {
    await lostAndMoved('2026-11-19', () => editEvent(ev, at('10:00', '10:30')))
    await idle()
    expect(notices).toEqual([CHANGED])
    await vi.waitFor(async () => expect(await shown()).toEqual(['12:00 Standup']))
    expect(await db.eventOutbox.count()).toBe(0)
  })

  it('a week away after a delete: the event is shown and the message says why', async () => {
    await lostAndMoved('2026-11-19', deleteDue)
    await idle()
    expect(notices).toEqual([CHANGED])
    await vi.waitFor(async () => expect(await shown()).toEqual(['12:00 Standup']))
    expect(await db.eventOutbox.count()).toBe(0)
  })

  it('a week away after a delete that was undone: never "already deleted"', async () => {
    await lostAndMoved('2026-11-19', async () => { await deleteDue() })
    expect(await cancelEventDelete(ev)).toBe(true)
    await idle()
    expect(notices).toEqual([CHANGED])
    await vi.waitFor(async () => expect(await shown()).toEqual(['12:00 Standup']))
  })

  it('out of reach after an edit: says it changed, not that it is gone', async () => {
    await lostAndMoved('2027-06-01', () => editEvent(ev, at('10:00', '10:30')))
    await idle()
    expect(notices).toEqual([CHANGED])
    expect(await db.eventOutbox.count()).toBe(0)
  })

  it('out of reach after a delete: the list is fetched again', async () => {
    await lostAndMoved('2027-06-01', deleteDue)
    await idle()
    expect(notices).toEqual([])
    await vi.waitFor(() => expect(server.list).toHaveBeenLastCalledWith('2026-11-01', '2026-11-30'))
    expect(await db.eventOutbox.count()).toBe(0)
  })
})

describe('an event in a zone this browser does not know', () => {
  const odd = (time: string): CalendarWhen => ({ date: '2026-11-12', time, tz: 'Mars/Olympus' })
  beforeEach(async () => {
    calendar.someoneElse({ start: odd('09:00'), end: odd('09:30') })
    ev = calendar.served()
    await db.calendarEvents.clear()
    await db.calendarEvents.put(ev)
  })

  it('comes back with Undo, and the delete is not sent', async () => {
    await editEvent(ev, { delete: true })
    expect(await cancelEventDelete(ev)).toBe(true)
    expect(await shown()).toEqual(['09:00 Standup'])
    expect(await db.eventOutbox.count()).toBe(0)
    expect(calendar.writes).toEqual([])
  })

  it('counts an edit whose answer was lost as saved', async () => {
    calendar.fate('lose-answer')
    await editEvent(ev, { start: odd('10:00'), end: odd('10:30'), allDay: false })
    await idle()
    expect(inCalendar()).toBe('10:00 Standup')
    expect(await shown()).toEqual(['10:00 Standup'])
    expect(await db.eventOutbox.count()).toBe(0)
    expect(notices).toEqual([])
  })
})
