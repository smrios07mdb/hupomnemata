// @vitest-environment happy-dom
// The phones' own Today and Upcoming say when an event's change did not reach the calendar
// (OpenSpec change hupo-show-every-event).
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ShellListView } from '../../generated/bridge'
import { setDateTime } from '../../lib/dates'
import { db, setMeta, useDatabase } from '../../lib/db'
import { createTask, resetDeviceId } from '../../lib/ops'
import type { CalendarEvent } from '../../lib/types'
import { setTodayEventsShown, setUpcomingEventsShown } from '../../lib/userPrefs'
import { mockFetch, noPublicLinks, render, waitFor } from '../../ui/test-utils'
import { useListView } from '../surfaces/useListView'
import { useTodayView } from '../surfaces/useTodayView'

const sub = { id: 's1', name: 'Work', color: '', enabled: true, lastSuccessAt: 1, managed: true, connectionId: 'c1', calendarUrl: 'https://x/cal/', editEvents: true }
const event = (id: string, date: string, allDay = false): CalendarEvent => ({
  id, subscriptionId: 's1', uid: `u-${id}`, summary: `Event ${id}`, location: '', allDay, free: false, rev: 'r1',
  start: { date, ...(allDay ? {} : { time: '09:00' }) }, end: { date, ...(allDay ? {} : { time: '09:30' }) },
})

let n = 0
let today: ShellListView | null = null
let upcoming: ShellListView | null = null

function Probe() {
  today = useTodayView(Date.now()).view
  upcoming = useListView('/upcoming').view
  return null
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 9, 30, 8, 0))
  useDatabase(`hupo-native-not-saved-${Date.now()}-${n++}`)
  resetDeviceId()
  mockFetch(noPublicLinks)
  setDateTime({ date_format: 'day-month', time_format: '24h', week_start: 'mon' }, { order: 'MD', hour12: false, weekStart: 1 })
  today = upcoming = null
  // Upcoming shows events through its last listed day.
  await createTask({ title: 'Call Ada', due: { date: '2026-11-02' } })
  await setTodayEventsShown(true)
  await setUpcomingEventsShown(true)
  const events = [event('timed', '2026-10-30'), event('allday', '2026-10-30', true), event('fine', '2026-10-30'), event('next', '2026-10-31')]
  await db.calendarSubscriptions.put(sub)
  await db.calendarEvents.bulkPut(events)
  // Held and recent, so neither view asks the server.
  await setMeta('calendar.events.window', { from: '2026-10-01', to: '2027-03-01', fetchedAt: Date.now() })
  await db.eventOutbox.bulkPut(events.filter((e) => e.id !== 'fine').map((base) => ({
    key: base.id, eventId: base.id, connectionId: 'c1', rev: 'r1', patch: { delete: true as const }, base, failed: 'calendar_unreachable', createdAt: 1, notBefore: 0,
  })))
})

const mounted: { unmount: () => Promise<void> }[] = []
afterEach(async () => {
  for (const r of mounted.splice(0)) await r.unmount()
  vi.useRealTimers()
  setDateTime({ date_format: 'system', time_format: 'system', week_start: 'system' })
})

const cards = () => (today?.cards ?? []).filter((c) => c.kind === 'event').map((c) => [c.title, c.summary])
const rows = () => (upcoming?.sections ?? []).flatMap((s) => s.events ?? []).map((e) => [e.title, e.when])

describe('an event whose change failed, in the phone lists', () => {
  it('says so on Today’s cards and Upcoming’s days, until it is discarded', async () => {
    mounted.push(await render(<Probe />))
    await waitFor(() => cards().length === 3 && rows().length === 1, 'both views with their events')
    await waitFor(() => !!cards().find(([title, when]) => title === 'Event timed' && when!.startsWith('Not saved')), 'the mark')
    expect(cards()).toEqual(expect.arrayContaining([
      ['Event timed', 'Not saved to your calendar · 09:00–09:30'],
      ['Event allday', 'Not saved to your calendar · All day'],
      ['Event fine', '09:00–09:30'],
    ]))
    expect(rows()).toEqual([['Event next', 'Not saved to your calendar · 09:00–09:30']])
    await db.eventOutbox.clear()
    await waitFor(() => cards().every(([, when]) => !when!.startsWith('Not saved')) && rows()[0]?.[1] === '09:00–09:30', 'the mark gone')
  })
})
