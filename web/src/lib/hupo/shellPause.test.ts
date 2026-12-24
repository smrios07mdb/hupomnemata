// @vitest-environment happy-dom
// The reminders a phone schedules leave out paused and graduated habits (hupo-habit-pause).
import { describe, expect, it } from 'vitest'
import { shellReminders } from '../shellPublish'
import type { Reminder, Task } from '../types'

const at = (date: string, time = '09:00') => new Date(`${date}T${time}:00`).getTime()
const NOW = at('2026-12-05', '08:00')

const habit = (extra: Partial<Task> = {}): Task => ({ id: 'h', title: 'Run', project_id: null, habit: true, recurrence: 'every day', due: { date: '2026-12-05' }, completed_at: null, deleted_at: null, series_id: null, ...extra }) as unknown as Task
// Reminders at a fixed time, which a pause's moved due date does not move.
const fixed = (date: string): Reminder => ({ id: date, task_id: 'h', kind: 'absolute', offset_minutes: null, fire_at: at(date), delivered_at: null, dismissed_at: null, deleted_at: null }) as unknown as Reminder
const DAYS = ['2026-12-05', '2026-12-07', '2026-12-08', '2026-12-09'].map(fixed)

const handed = (task: Task, now = NOW) => shellReminders(DAYS, [task], now, { titles: true, encrypted: false }).map((r) => r.id)

describe('a phone’s reminders of a habit', () => {
  it('keeps an active habit’s', () => {
    expect(handed(habit())).toEqual(['2026-12-05', '2026-12-07', '2026-12-08', '2026-12-09'])
  })

  it('has none while paused without an end', () => {
    expect(handed(habit({ habit_paused: '2026-12-01..', habit_graduated_at: 1 }))).toEqual([])
  })

  it('has none of a graduated habit', () => {
    expect(handed(habit({ habit_graduated_at: 1 }))).toEqual([])
  })

  it('has none during a pause with a return date, and them again from that date', () => {
    const paused = habit({ habit_paused: '2026-12-01..2026-12-08 5', due: { date: '2026-12-08' } })
    expect(handed(paused)).toEqual(['2026-12-08', '2026-12-09'])
    expect(handed(paused, at('2026-12-08', '08:00'))).toEqual(['2026-12-08', '2026-12-09'])
  })

  it('keeps them after a client that does not know the pause moved the habit back into it', () => {
    expect(handed(habit({ habit_paused: '2026-12-01..2026-12-08 5' }))).toHaveLength(4)
  })
})
