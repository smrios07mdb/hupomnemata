// @vitest-environment happy-dom
// Editing a time entry (fork-only test, Hupomnemata): the form writes only what
// was changed, and an entry past midnight keeps to its night.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createTask, resetDeviceId } from '../../lib/ops'
import { db, useDatabase } from '../../lib/db'
import { setCurrentUserId } from '../../lib/sharing'
import { logTime } from '../../lib/timeEntries'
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

/** Logs an entry, edits it in the form and returns the stored row. */
async function edit(from: number, to: number, fields: { start?: string; end?: string; note?: string }): Promise<TimeEntry> {
  const id = await logTime(task.id, from, to)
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
