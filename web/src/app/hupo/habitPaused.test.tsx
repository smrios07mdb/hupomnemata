// @vitest-environment happy-dom
// A paused habit on its page and the Habits screen (hupo-habit-pause).
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { db } from '../../lib/db'
import { setDateTime } from '../../lib/dates'
import { createTask, resetDeviceId, updateTask } from '../../lib/ops'
import type { Task } from '../../lib/types'
import { click, render, waitFor } from '../../ui/test-utils'
import { HabitPage } from '../habits/HabitPage'
import HabitsScreen from '../habits/HabitsScreen'

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 10, 11, 12, 0)) // Wednesday 11 November 2026
  await db.delete()
  await db.open()
  await db.meta.put({ key: 'userId', value: 'u1' })
  resetDeviceId()
  setDateTime({ date_format: 'day-month', time_format: '24h', week_start: 'mon' }, { order: 'DM', hour12: false, weekStart: 1 })
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })))
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

async function paused(over: Partial<Task>, due: string): Promise<string> {
  const id = await createTask({ title: 'Run', due: { date: due }, recurrence: 'every day' })
  await updateTask(id, { habit: true, ...over })
  return id
}
const line = () => document.querySelector('[data-habit-paused] p')?.textContent

it('shows Paused until the date in place of the check-in, and Resume ends it', async () => {
  const id = await paused({ habit_paused: '2026-11-10..2026-11-20 5' }, '2026-11-20')
  const r = await render(<HabitPage id={id} />)
  await waitFor(() => !!line(), 'the paused line')
  expect(line()).toBe('Paused until 20 Nov')
  expect(document.querySelector('[data-habit-log]')).toBeNull()
  await click(document.querySelector<HTMLElement>('[data-habit-paused] [data-resume]')!)
  await waitFor(() => !line() && !!document.querySelector('[data-habit-log]'), 'the check-in is back')
  expect((await db.tasks.get(id))!.habit_paused).toBe('')
  await r.unmount()
})

it('shows Paused without an end, and keeps the habit out of Graduated', async () => {
  const id = await paused({ habit_paused: '2026-11-09..', habit_graduated_at: 5 }, '2026-11-09')
  const page = await render(<HabitPage id={id} />)
  await waitFor(() => !!line(), 'the paused line')
  expect(line()).toBe('Paused')
  expect(document.querySelector('[data-habit-graduated]')).toBeNull()
  await page.unmount()
  const screen = await render(<HabitsScreen />)
  await waitFor(() => !!document.querySelector(`[data-habit-row="${id}"]`), 'the row')
  expect(document.querySelector('[data-habit-group="graduated"]')).toBeNull()
  await screen.unmount()
  const again = await render(<HabitPage id={id} />)
  await waitFor(() => !!line(), 'the paused line')
  await click(document.querySelector<HTMLElement>('[data-habit-paused] [data-resume]')!)
  await waitFor(async () => (await db.tasks.get(id))!.habit_graduated_at === null, 'resumed')
  expect((await db.tasks.get(id))!.due?.date).toBe('2026-11-11')
  await again.unmount()
})
