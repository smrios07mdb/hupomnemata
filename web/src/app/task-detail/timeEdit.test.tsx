// @vitest-environment happy-dom
// Editing a time entry (fork-only test, Hupomnemata): the form writes only what
// was changed, and an entry past midnight keeps to its night.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createTask, resetDeviceId } from '../../lib/ops'
import { db, useDatabase } from '../../lib/db'
import { setCurrentUserId } from '../../lib/sharing'
import { logTime, startTracking } from '../../lib/timeEntries'
import type { Task, TimeEntry } from '../../lib/types'
import { click, render, type, waitFor } from '../../ui/test-utils'
import { TimeTab } from './TimeTab'

let k = 0
let task: Task
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 9, 16, 12, 0))
  useDatabase(`timeedit-${Date.now()}-${k++}`)
  resetDeviceId()
  await setCurrentUserId('me')
  task = (await db.tasks.get(await createTask({ title: 'Write the report' })))!
})
afterEach(() => vi.useRealTimers())

const at = (day: number, h: number, m: number, s = 0) => new Date(2026, 9, day, h, m, s).getTime()

/** Logs an entry (running when `to` is null), edits it in the form and returns the stored row. */
async function edit(from: number, to: number | null, fields: { start?: string; end?: string; note?: string }): Promise<TimeEntry> {
  const id = to === null ? await startTracking(task.id, { now: from }) : await logTime(task.id, from, to)
  const v = await render(<TimeTab task={task} readOnly={false} />)
  await waitFor(() => !!v.container.querySelector('[data-time-entry] button[aria-haspopup]'), 'the entry with its menu')
  await click(v.container.querySelector('[data-time-entry] button[aria-haspopup]')!)
  await waitFor(() => !!document.querySelector('[data-time-entry-edit]'), 'the entry menu')
  await click(document.querySelector('[data-time-entry-edit]')!)
  await waitFor(() => !!v.container.querySelector('[data-time-edit]'), 'the form')
  for (const [name, value] of Object.entries(fields)) await type(v.container.querySelector<HTMLInputElement>(`[data-time-edit] [data-time-${name}]`)!, value)
  await click([...v.container.querySelectorAll('button')].find((b) => b.textContent === 'Save')!)
  await waitFor(() => !v.container.querySelector('[data-time-edit]') || !!v.container.querySelector('[data-time-error]'), 'saved or refused')
  await v.unmount()
  return (await db.timeEntries.get(id))!
}

it('a note alone leaves the times as they were tracked, to the second', async () => {
  const row = await edit(at(14, 9, 0, 50), at(14, 9, 2, 10), { note: 'call' })
  expect(row).toMatchObject({ started_at: at(14, 9, 0, 50), ended_at: at(14, 9, 2, 10), note: 'call' })
  expect((await db.outbox.toArray()).filter((o) => o.entityId === row.id && o.field === 'started_at')).toHaveLength(1)
})

it('past midnight: an end moved to before midnight is that evening', async () => {
  expect(await edit(at(14, 22, 0), at(15, 0, 30), { end: '23:45' })).toMatchObject({ started_at: at(14, 22, 0), ended_at: at(14, 23, 45) })
})

it('past midnight: a start moved to after midnight is that night', async () => {
  expect(await edit(at(14, 23, 50), at(15, 0, 40), { start: '00:05' })).toMatchObject({ started_at: at(15, 0, 5), ended_at: at(15, 0, 40) })
})

it('a timer forgotten until the next day is cut back to the day it started', async () => {
  expect(await edit(at(14, 9, 0), at(15, 11, 0), { end: '17:30' })).toMatchObject({ started_at: at(14, 9, 0), ended_at: at(14, 17, 30) })
})

it('an end in the minute of the start is accepted, whatever the seconds', async () => {
  expect(await edit(at(14, 9, 0, 50), at(14, 9, 20), { end: '09:00' })).toMatchObject({ started_at: at(14, 9, 0, 50), ended_at: at(14, 9, 0, 50) })
})

it('on one day an end before the start is still refused', async () => {
  expect(await edit(at(14, 9, 0), at(14, 10, 0), { end: '08:00' })).toMatchObject({ started_at: at(14, 9, 0), ended_at: at(14, 10, 0) })
})

it('past midnight: a start moved back by more than 12 hours stays on the day the entry began', async () => {
  expect(await edit(at(14, 22, 0), at(15, 0, 30), { start: '09:00' })).toMatchObject({ started_at: at(14, 9, 0), ended_at: at(15, 0, 30) })
})

it('past midnight: a morning start and end are on the day the entry began', async () => {
  expect(await edit(at(14, 22, 0), at(15, 0, 30), { start: '09:00', end: '10:00' })).toMatchObject({ started_at: at(14, 9, 0), ended_at: at(14, 10, 0) })
})

it('past midnight: a start and end both after midnight are that night', async () => {
  expect(await edit(at(14, 22, 0), at(15, 0, 30), { start: '00:45', end: '01:30' })).toMatchObject({ started_at: at(15, 0, 45), ended_at: at(15, 1, 30) })
})

it('past midnight: an early start with an evening end is on the day the entry began', async () => {
  expect(await edit(at(14, 22, 0), at(15, 0, 30), { start: '05:00', end: '23:00' })).toMatchObject({ started_at: at(14, 5, 0), ended_at: at(14, 23, 0) })
})

it('a timer forgotten until the next day keeps its day when the start is moved', async () => {
  expect(await edit(at(14, 9, 0), at(15, 11, 0), { start: '10:00' })).toMatchObject({ started_at: at(14, 10, 0), ended_at: at(14, 11, 0) })
})

it('a running timer past midnight: a start moved to after midnight is that night', async () => {
  vi.setSystemTime(new Date(2026, 9, 15, 0, 40))
  expect(await edit(at(14, 23, 50), null, { start: '00:05' })).toMatchObject({ started_at: at(15, 0, 5), ended_at: null })
})

it('a running timer past midnight: an end after midnight is that night', async () => {
  vi.setSystemTime(new Date(2026, 9, 15, 0, 40))
  expect(await edit(at(14, 23, 50), null, { end: '00:30' })).toMatchObject({ started_at: at(14, 23, 50), ended_at: at(15, 0, 30) })
})

it('a running timer begun after midnight: a start before midnight is the evening before', async () => {
  vi.setSystemTime(new Date(2026, 9, 15, 0, 40))
  expect(await edit(at(15, 0, 10), null, { start: '23:50' })).toMatchObject({ started_at: at(14, 23, 50), ended_at: null })
})

it('a running timer past midnight: a new start and end stay on their night', async () => {
  vi.setSystemTime(new Date(2026, 9, 15, 0, 40))
  expect(await edit(at(15, 0, 10), null, { start: '23:50', end: '00:30' })).toMatchObject({ started_at: at(14, 23, 50), ended_at: at(15, 0, 30) })
})

it('a running timer begun today still refuses an end before its start', async () => {
  expect(await edit(at(16, 9, 0), null, { end: '08:00' })).toMatchObject({ started_at: at(16, 9, 0), ended_at: null })
})

it('a running timer left on since yesterday: an end is on the day it started', async () => {
  expect(await edit(at(15, 9, 0), null, { end: '17:30' })).toMatchObject({ started_at: at(15, 9, 0), ended_at: at(15, 17, 30) })
})

it('a timer left running overnight: a morning start and later end are on the day it started', async () => {
  vi.setSystemTime(new Date(2026, 9, 16, 10, 0))
  expect(await edit(at(15, 14, 0), null, { start: '09:00', end: '15:00' })).toMatchObject({ started_at: at(15, 9, 0), ended_at: at(15, 15, 0) })
})

it('a timer left running overnight: a morning pair that is not over yet is on the day it started', async () => {
  vi.setSystemTime(new Date(2026, 9, 16, 10, 0))
  expect(await edit(at(15, 14, 0), null, { start: '09:00', end: '11:00' })).toMatchObject({ started_at: at(15, 9, 0), ended_at: at(15, 11, 0) })
})

it('a timer left running overnight: a morning pair already over is this morning', async () => {
  vi.setSystemTime(new Date(2026, 9, 16, 10, 0))
  expect(await edit(at(15, 14, 0), null, { start: '08:00', end: '09:00' })).toMatchObject({ started_at: at(16, 8, 0), ended_at: at(16, 9, 0) })
})

it('a running timer past midnight: two times just after midnight are that night, even rounded ahead', async () => {
  vi.setSystemTime(new Date(2026, 9, 15, 0, 40))
  expect(await edit(at(14, 23, 50), null, { start: '00:05', end: '00:45' })).toMatchObject({ started_at: at(15, 0, 5), ended_at: at(15, 0, 45) })
})

it('a running timer past midnight: two early times still to come are on the day it started', async () => {
  vi.setSystemTime(new Date(2026, 9, 15, 0, 40))
  expect(await edit(at(14, 5, 30), null, { start: '04:30', end: '05:15' })).toMatchObject({ started_at: at(14, 4, 30), ended_at: at(14, 5, 15) })
})

it('past midnight: an end moved on by more than 12 hours is on the day after the entry began', async () => {
  expect(await edit(at(14, 22, 0), at(15, 0, 30), { end: '14:00' })).toMatchObject({ started_at: at(14, 22, 0), ended_at: at(15, 14, 0) })
})

it('past midnight: an end moved on by less than 12 hours stays on its morning', async () => {
  expect(await edit(at(14, 22, 0), at(15, 0, 30), { end: '01:15' })).toMatchObject({ started_at: at(14, 22, 0), ended_at: at(15, 1, 15) })
})

it('past midnight: an end just before the start is almost a day later', async () => {
  expect(await edit(at(14, 22, 0), at(15, 0, 30), { end: '21:59' })).toMatchObject({ started_at: at(14, 22, 0), ended_at: at(15, 21, 59) })
})

it('past midnight: an end just before the start is refused while that time is still to come', async () => {
  vi.setSystemTime(new Date(2026, 9, 15, 10, 0))
  expect(await edit(at(14, 22, 0), at(15, 0, 30), { end: '21:50' })).toMatchObject({ started_at: at(14, 22, 0), ended_at: at(15, 0, 30) })
})

it('past midnight: the morning after, an end that has passed is saved', async () => {
  vi.setSystemTime(new Date(2026, 9, 15, 10, 0))
  expect(await edit(at(14, 22, 0), at(15, 0, 30), { end: '09:30' })).toMatchObject({ started_at: at(14, 22, 0), ended_at: at(15, 9, 30) })
})

it('past midnight: an end up to five minutes ahead is now, rounded up', async () => {
  vi.setSystemTime(new Date(2026, 9, 15, 0, 40))
  expect(await edit(at(14, 22, 0), at(15, 0, 30), { end: '00:45' })).toMatchObject({ started_at: at(14, 22, 0), ended_at: at(15, 0, 45) })
})

it('past midnight: an end six minutes ahead is refused', async () => {
  vi.setSystemTime(new Date(2026, 9, 15, 0, 40))
  expect(await edit(at(14, 22, 0), at(15, 0, 30), { end: '00:46' })).toMatchObject({ started_at: at(14, 22, 0), ended_at: at(15, 0, 30) })
})

it('past midnight: an entry logged ahead can still move its end', async () => {
  vi.setSystemTime(new Date(2026, 9, 14, 21, 0))
  expect(await edit(at(14, 22, 0), at(15, 0, 30), { end: '01:15' })).toMatchObject({ started_at: at(14, 22, 0), ended_at: at(15, 1, 15) })
})

it('past midnight: an old end rounded up to five minutes ahead counts as passed', async () => {
  vi.setSystemTime(new Date(2026, 9, 15, 0, 40))
  expect(await edit(at(14, 22, 0), at(15, 0, 45), { end: '21:50' })).toMatchObject({ started_at: at(14, 22, 0), ended_at: at(15, 0, 45) })
})
