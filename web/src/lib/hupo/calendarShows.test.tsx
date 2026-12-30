// @vitest-environment happy-dom
// Every calendar event is shown, and a delete that failed says so (OpenSpec change
// hupo-show-every-event).
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDaysISO } from '../dates'
import type { CalendarEvent } from '../types'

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

import EventEditor from '../../app/calendar/EventEditor'
import { EventBlockView } from '../../app/calendar/EventBlock'
import { EventChip, EventRow } from '../../app/CalendarEvents'
import { click, render } from '../../ui/test-utils'
import { cancelEventDelete, DELETE_DELAY_MS, discardEventEdit, editEvent, flushEventEdits, retryEventEdit } from '../calendarEventEdits'
import { cachedWindow, covers, ensureEventsFor, refreshEvents, type DayRange } from '../calendarFeeds'
import { db, setMeta, useDatabase } from '../db'
import { useVisibleCalendarEvents } from '../liveData'

const sub = { id: 's1', name: 'Work', color: '', enabled: true, lastSuccessAt: 1, managed: true, connectionId: 'c1', calendarUrl: 'https://x/cal/', editEvents: true }
const event = (id: string, date: string, o: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id, subscriptionId: 's1', uid: `u-${id}`, summary: `Event ${id}`, location: '', allDay: false, free: false, rev: 'r1',
  start: { date, time: '09:00' }, end: { date, time: '09:30' }, access: { update: true, delete: true }, ...o,
})

/** What the calendar holds; the list answers with the events that start in the asked days. */
let calendar: CalendarEvent[] = []
let holds: Promise<void>[] = []
/** Make the next list request slow; call the result to let it through. */
function slowList(): () => void {
  let release = () => {}
  holds.push(new Promise<void>((r) => { release = r }))
  return release
}

/** Make the next list request slow and then fail; call the result to fail it. */
function failingList(): () => void {
  let fail = () => {}
  server.list.mockImplementationOnce(() => new Promise((_, reject) => { fail = () => reject(new FakeApiError(500, 'internal')) }))
  return () => fail()
}

let online = true
let n = 0
beforeEach(async () => {
  useDatabase(`hupo-calendar-shows-${Date.now()}-${n++}`)
  vi.clearAllMocks()
  online = true
  vi.stubGlobal('navigator', { get onLine() { return online } })
  holds = []
  calendar = [event('a', '2026-11-12'), event('far', '2027-04-14')]
  server.list.mockImplementation(async (from: string, to: string) => {
    const events = calendar.filter((e) => e.start.date >= from && e.start.date <= to)
    await holds.shift()
    return { events, subscriptions: [sub] }
  })
  await db.calendarSubscriptions.put(sub)
})
afterEach(() => { vi.unstubAllGlobals() })

const november: DayRange = { from: '2026-11-09', to: '2026-11-15' }
const april: DayRange = { from: '2027-04-12', to: '2027-04-18' }
const cached = async () => (await db.calendarEvents.toArray()).map((e) => e.id).sort()
const asked = () => vi.waitFor(() => expect(server.list).toHaveBeenCalled())

describe('two ranges asked at once', () => {
  it('loads both, and each caller waits for its own', async () => {
    const release = slowList()
    const first = ensureEventsFor(november)
    await asked()
    const second = ensureEventsFor(april)
    release()
    await second
    expect(await cached()).toEqual(['a', 'far'])
    const win = await cachedWindow()
    expect(covers(win, november)).toBe(true)
    expect(covers(win, april)).toBe(true)
    await first
  })

  it('loads both when they are years apart, without the days between', async () => {
    calendar = [event('a', '2026-11-12'), event('far', '2029-04-14'), event('between', '2028-01-10')]
    const release = slowList()
    const first = ensureEventsFor(november)
    await asked()
    const second = ensureEventsFor({ from: '2029-04-09', to: '2029-04-15' })
    release()
    await Promise.all([first, second])
    expect(await cached()).toEqual(['a', 'far'])
    expect(covers(await cachedWindow(), { from: '2028-01-10', to: '2028-01-10' })).toBe(false)
  })

  it('loads the last of many weeks stepped through while one loads', async () => {
    calendar = [event('w12', '2027-02-04')]
    await ensureEventsFor(november)
    server.list.mockClear()
    const release = slowList()
    const weeks = Array.from({ length: 12 }, (_, i) => ({ from: addDaysISO(november.from, 7 * (i + 1)), to: addDaysISO(november.to, 7 * (i + 1)) }))
    // The first weeks are cached; step until one is being fetched, then on while it is out.
    const steps = weeks.slice(0, 5).map((week) => ensureEventsFor(week))
    await asked()
    for (const week of weeks.slice(5)) steps.push(ensureEventsFor(week))
    // Each step reads the cached window before it asks: a later read ends after theirs.
    await cachedWindow()
    release()
    await Promise.all(steps)
    expect(covers(await cachedWindow(), weeks[11])).toBe(true)
    expect(await cached()).toEqual(['w12'])
  })

  it('keeps a range that was cached when it is shown again while another loads', async () => {
    await ensureEventsFor(november)
    const release = slowList()
    server.list.mockClear()
    const away = ensureEventsFor(april)
    await asked()
    const back = ensureEventsFor(november)
    release()
    await Promise.all([away, back])
    expect(await cached()).toEqual(['a', 'far'])
  })

  it('a refresh keeps every range held, and the next range alone replaces them', async () => {
    const release = slowList()
    const first = ensureEventsFor(november)
    await asked()
    const second = ensureEventsFor(april)
    release()
    await Promise.all([first, second])
    calendar.push(event('new', '2026-11-13'))
    expect(await refreshEvents()).toBe(true)
    expect(await cached()).toEqual(['a', 'far', 'new'])
    await ensureEventsFor({ from: '2028-06-01', to: '2028-06-07' })
    expect(covers(await cachedWindow(), november)).toBe(false)
  })
})

describe('a range asked while a request fails', () => {
  it('is still loaded when the first request fails, and each caller hears about its own', async () => {
    const fail = failingList()
    const first = refreshEvents(november)
    await asked()
    const second = refreshEvents(april)
    fail()
    expect(await second).toBe(true)
    expect(await first).toBe(false)
    expect(await cached()).toEqual(['far'])
    expect(covers(await cachedWindow(), april)).toBe(true)
  })

  it('is kept when fetching the first range again fails', async () => {
    const release = slowList()
    const first = refreshEvents(november)
    await asked()
    const second = refreshEvents(april)
    const list = server.list.getMockImplementation()!
    server.list.mockImplementation(async (from: string, to: string) => {
      if (from < '2027') throw new FakeApiError(500, 'internal')
      return list(from, to)
    })
    release()
    expect(await second).toBe(true)
    expect(await first).toBe(true) // November was fetched before its second request failed
    expect(await cached()).toEqual(['far'])
    expect(covers(await cachedWindow(), april)).toBe(true)
  })

  it('loads a waiting range asked for again while a newer one is tried alone', async () => {
    const september: DayRange = { from: '2027-09-06', to: '2027-09-12' }
    calendar.push(event('sep', '2027-09-08'))
    const fail = failingList()
    const first = refreshEvents(november)
    await asked()
    const second = refreshEvents(april)
    const third = refreshEvents(september)
    const release = slowList()
    fail()
    await vi.waitFor(() => expect(server.list).toHaveBeenCalledTimes(2))
    const back = refreshEvents(april)
    release()
    expect(await Promise.all([first, second, third, back])).toEqual([false, true, true, true])
    expect(await cached()).toEqual(['far', 'sep'])
    expect(covers(await cachedWindow(), april)).toBe(true)
  })

  it('loads a fetched range again when it is asked for while another is tried alone', async () => {
    const release = slowList()
    const first = refreshEvents(november)
    await asked()
    const second = refreshEvents(april)
    // November loads; asking for April and November together then fails.
    server.list.mockImplementationOnce(async () => { throw new FakeApiError(500, 'internal') })
    const releaseAlone = slowList()
    release()
    await vi.waitFor(() => expect(server.list).toHaveBeenCalledTimes(3))
    const back = refreshEvents(november)
    releaseAlone()
    expect(await Promise.all([first, second, back])).toEqual([true, true, true])
    expect(await cached()).toEqual(['a', 'far'])
    expect(covers(await cachedWindow(), november)).toBe(true)
  })

  it('gives up when its own request fails too, and leaves the cache alone', async () => {
    await ensureEventsFor(november)
    server.list.mockClear()
    server.list.mockRejectedValue(new FakeApiError(500, 'internal'))
    const first = refreshEvents(april)
    const second = refreshEvents({ from: '2027-09-06', to: '2027-09-12' })
    expect(await Promise.all([first, second])).toEqual([false, false])
    expect(await cached()).toEqual(['a'])
    // Both at once, then each on its own, once.
    expect(server.list).toHaveBeenCalledTimes(3)
  })

  it('asks once when a refresh of what the device holds fails', async () => {
    await ensureEventsFor(november)
    server.list.mockClear()
    server.list.mockRejectedValue(new FakeApiError(500, 'internal'))
    expect(await refreshEvents()).toBe(false)
    expect(server.list).toHaveBeenCalledTimes(1)
    expect(await cached()).toEqual(['a'])
  })
})

/** A cached November, ready to edit. */
async function loaded(): Promise<CalendarEvent> {
  const ev = calendar[0]
  await db.calendarEvents.put(ev)
  await setMeta('calendar.events.window', { from: '2026-11-01', to: '2026-11-30', fetchedAt: 1 })
  return ev
}
const refusal = () => new FakeApiError(502, 'calendar_unreachable')
/** Delete, as if the 8 seconds for Undo had already passed. */
const deleteDue = (ev: CalendarEvent) => editEvent(ev, { delete: true }, Date.now() - DELETE_DELAY_MS)
const failed = () => vi.waitFor(async () => {
  await flushEventEdits()
  expect((await db.eventOutbox.toArray())[0]?.failed).toBeTruthy()
})
const gone = () => vi.waitFor(async () => {
  expect(await db.eventOutbox.count()).toBe(0)
  expect(await cached()).toEqual([])
})

describe('a delete the calendar refuses', () => {
  it('shows the event again, also after a refresh', async () => {
    const ev = await loaded()
    server.remove.mockRejectedValue(refusal())
    await deleteDue(ev)
    await failed()
    expect(await cached()).toEqual(['a'])
    await refreshEvents()
    expect(await cached()).toEqual(['a'])
    expect((await db.eventOutbox.toArray())[0].patch).toEqual({ delete: true })
  })

  it('Retry hides it again and sends the delete', async () => {
    const ev = await loaded()
    server.remove.mockRejectedValueOnce(refusal())
    await deleteDue(ev)
    await failed()
    let answer = () => {}
    server.remove.mockImplementationOnce(() => new Promise<void>((r) => { answer = r }))
    const retried = retryEventEdit((await db.eventOutbox.toArray())[0].key)
    await vi.waitFor(() => expect(server.remove).toHaveBeenCalledTimes(2))
    expect(await cached()).toEqual([])
    answer()
    await retried
    await gone()
  })

  it('Retry offline waits hidden', async () => {
    const ev = await loaded()
    server.remove.mockRejectedValueOnce(refusal())
    await deleteDue(ev)
    await failed()
    online = false
    await retryEventEdit((await db.eventOutbox.toArray())[0].key)
    await refreshEvents()
    expect(await cached()).toEqual([])
  })

  it('Discard keeps the event and sends nothing more', async () => {
    const ev = await loaded()
    server.remove.mockRejectedValue(refusal())
    await deleteDue(ev)
    await failed()
    await discardEventEdit((await db.eventOutbox.toArray())[0].key)
    expect(await cached()).toEqual(['a'])
    expect(await db.eventOutbox.count()).toBe(0)
    expect(server.remove).toHaveBeenCalledTimes(1)
  })

  it('a rename of the event shown again keeps the move made before the delete', async () => {
    const ev = await loaded()
    online = false
    const at = { start: { date: '2026-11-12', time: '10:00' }, end: { date: '2026-11-12', time: '10:30' }, allDay: false }
    await editEvent(ev, at)
    await deleteDue(ev)
    online = true
    server.remove.mockRejectedValue(refusal())
    await failed()
    expect((await db.calendarEvents.get('a'))!.start.time).toBe('10:00')
    await refreshEvents()
    expect((await db.calendarEvents.get('a'))!.start.time).toBe('10:00')
    server.update.mockImplementation(async () => ({ event: { ...ev, ...at, summary: 'Planning', rev: 'r2' }, replaces: 'a' }))
    await editEvent((await db.calendarEvents.get('a'))!, { summary: 'Planning' })
    await vi.waitFor(() => expect(server.update).toHaveBeenCalledWith('c1', 'a', { ...at, summary: 'Planning', rev: 'r1' }))
  })

  it('Delete pressed again on the event shown again hides it and sends once more', async () => {
    const ev = await loaded()
    server.remove.mockRejectedValueOnce(refusal())
    await deleteDue(ev)
    await failed()
    server.remove.mockResolvedValue(undefined)
    await deleteDue((await db.calendarEvents.get('a'))!)
    expect(await cached()).toEqual([])
    await flushEventEdits()
    await gone()
    expect(server.remove).toHaveBeenCalledTimes(2)
  })

  it('Undo pressed after the refusal keeps the event', async () => {
    const ev = await loaded()
    server.remove.mockRejectedValue(refusal())
    await deleteDue(ev)
    await failed()
    server.update.mockImplementation(async () => ({ event: { ...ev, rev: 'r2' }, replaces: 'a' }))
    expect(await cancelEventDelete(ev)).toBe(true)
    await vi.waitFor(async () => expect(await db.eventOutbox.count()).toBe(0))
    expect(await cached()).toEqual(['a'])
  })
})

describe('an offline delete', () => {
  it('stays hidden while it waits, also after a refresh', async () => {
    const ev = await loaded()
    online = false
    await deleteDue(ev)
    await flushEventEdits()
    await refreshEvents()
    expect(await cached()).toEqual([])
    expect(server.remove).not.toHaveBeenCalled()
  })
})

const button = (root: ParentNode, name: string) => [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === name)

/** Every way a view draws one event, from the rows the views read. */
function Views() {
  const { events, subMap } = useVisibleCalendarEvents()
  return (
    <div>
      {events.map((ev) => (
        <div key={ev.id}>
          <EventBlockView block={{ id: `event:${ev.id}`, event: ev, start: 540, end: 570 }} date={ev.start.date} lane={0} lanes={1} overlap={false} pxPerMinute={1} minHeight={20} sub={subMap.get(ev.subscriptionId)} />
          <EventChip ev={ev} />
          <EventRow ev={ev} start={540} end={570} />
        </div>
      ))}
    </div>
  )
}

describe('the refused delete on screen', () => {
  async function refused() {
    const ev = await loaded()
    server.remove.mockRejectedValueOnce(refusal())
    await deleteDue(ev)
    await failed()
  }

  it('is marked not saved on the block, the chip and the row', async () => {
    await refused()
    const r = await render(<Views />)
    await vi.waitFor(() => expect(r.container.querySelectorAll('[role="img"][aria-label="Not saved to your calendar"]')).toHaveLength(3))
    expect(r.container.querySelector('[data-event-chip]')!.getAttribute('aria-label')).toContain('Not saved to your calendar')
    await discardEventEdit((await db.eventOutbox.toArray())[0].key)
    await vi.waitFor(() => expect(r.container.querySelector('[role="img"][aria-label="Not saved to your calendar"]')).toBeNull())
    expect(r.container.querySelector('[data-event-chip]')).not.toBeNull()
    await r.unmount()
  })

  it.each(['Retry', 'Discard'])('%s works in the event popover', async (name) => {
    await refused()
    server.remove.mockResolvedValue(undefined)
    const r = await render(<EventEditor ev={(await db.calendarEvents.get('a'))!} />)
    await vi.waitFor(() => expect(button(r.container, name)).toBeDefined())
    expect(r.container.querySelector('[data-event-failed]')!.textContent).toContain('Not saved to your calendar')
    await click(button(r.container, name)!)
    await vi.waitFor(() => expect(r.container.querySelector('[data-event-failed]')).toBeNull())
    if (name === 'Retry') await gone()
    else expect(await cached()).toEqual(['a'])
    expect(server.remove).toHaveBeenCalledTimes(name === 'Retry' ? 2 : 1)
    await r.unmount()
  })
})
