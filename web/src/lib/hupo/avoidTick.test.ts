// Hupomnemata: ticking a habit to avoid like a task (a list row, the task panel,
// the calendar, a key) leaves its date and records alone, so its clean days stay.
import { beforeEach, describe, expect, it } from 'vitest'
import { addDaysISO, logicalToday } from '../dates'
import { db, useDatabase } from '../db'
import { habitStats } from '../habits'
import { lineageRows } from '../lineageRows'
import { createTask, getDeviceId, resetDeviceId, setTaskCompleted, updateTask } from '../ops'
import { completeUndoable } from '../undoActions'

let n = 0

beforeEach(async () => {
  useDatabase(`avoid-tick-${Date.now()}-${n++}`)
  resetDeviceId()
  await getDeviceId()
})

const ticks: [string, (id: string) => Promise<unknown>][] = [
  ['the tick with Undo', (id) => completeUndoable(id, true)],
  ['the plain tick', (id) => setTaskCompleted(id, true)],
]

describe('ticking a habit to avoid as a task', () => {
  it.each(ticks)('%s keeps the date, the records and the clean streak', async (_name, tick) => {
    const today = logicalToday()
    const start = addDaysISO(today, -4)
    const id = await createTask({ title: 'No sweets', due: { date: start }, recurrence: 'every day' })
    await updateTask(id, { habit: true, habit_mode: 'avoid' })
    const stats = async () => habitStats((await db.tasks.get(id))!, await lineageRows(id), today)
    const before = await stats()
    expect(before?.current).toBeGreaterThanOrEqual(4)

    await tick(id)

    expect(await stats()).toEqual(before)
    const series = (await db.tasks.get(id))!
    expect(series.due?.date).toBe(start)
    expect(series.completed_at).toBeNull()
    expect((await lineageRows(id)).filter((x) => x.series_id === id)).toEqual([])
  })
})
