// Pausing a habit on the device (hupo-habit-pause): the vectors internal/habits runs,
// Resume with Undo, reminders, and rows an older client wrote.
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../db'
import { setDayStart } from '../dates'
import { resume } from '../habitActions'
import { habitDays, habitStats, isGraduated } from '../habits'
import { occurrenceId } from '../ids'
import { resetDeviceId } from '../ops'
import { isRecordOf, recordDate } from '../recurring'
import { dueReminders } from '../reminderWatcher'
import type { Change } from '../ops'
import type { HabitTally, Reminder, Task } from '../types'
import { undoBatch } from '../undo'
import { planHabitResume, shownHabits } from './habitPause'
import { parsePause, pauseOf } from './pauseState'
import vectors from './habitPause.vectors.json'

type Case = (typeof vectors.cases)[number] & {
  target?: number; period?: string; amount?: number; tallies?: Record<string, number>; logged?: { date: string; due: string }; error?: string; due_after?: string; skipped?: string[]; held?: boolean
  on?: { day: string; streak: number; best: number; paused: boolean }[]
  resume?: { day: string; due: string; skipped: string[]; streak: number }
}
const cases = vectors.cases as Case[]
const STAMP = 1000

const task = (over: Partial<Task>): Task => ({
  id: 'h', title: 'Run', description: '', project_id: null, parent_id: null, priority: 4, due: null, labels: [], position: 0, created_at: 1,
  completed_at: null, deleted_at: null, estimate_minutes: null, recurrence: null, series_id: null, assignee_id: null, section_id: null, ical_extra: null, _clock: {}, ...over,
})
const record = (date: string, over: Partial<Task>) =>
  task({ id: occurrenceId('h', date), series_id: 'h', occurrence_date: date, due: { date }, completed_at: 5, ...over })

const talliesOf = (c: Case): HabitTally[] => Object.entries(c.tallies ?? {}).map(([date, count]) => ({ id: date, series_id: 'h', date, device: 'd', count, created_at: 1, deleted_at: null, _clock: {} }))

/** The rows the server's pause leaves for a case. */
function pausedRows(c: Case): Task[] {
  const own = Object.entries(c.records) as [string, string][]
  return [
    task({
      habit: true, recurrence: c.rule, due: { date: c.due_after ?? c.due }, habit_target: c.target ?? 0, habit_period: c.period ?? '', habit_amount: c.amount ?? 0,
      habit_paused: c.until ? `${c.today}..${c.until} ${STAMP}` : `${c.today}..`, habit_graduated_at: c.held ? STAMP : null,
    }),
    ...own.map(([d, state]) => record(d, { skipped: state === 'skipped' })),
    ...(c.skipped ?? []).filter((d) => !(d in c.records)).map((d) => record(d, { skipped: true, completed_at: STAMP })),
  ]
}

function lay(rows: Task[], changes: Change[]): Task[] {
  const out = new Map(rows.map((r) => [r.id, r]))
  for (const c of changes) out.set(c.entityId, { ...(out.get(c.entityId) ?? task({ id: c.entityId })), ...c.patch } as Task)
  return [...out.values()]
}
const skippedDays = (rows: Task[]) => rows.filter((r) => !r.deleted_at && r.skipped && isRecordOf('h', r)).map((r) => recordDate(r)).sort()

describe('the shared vectors', () => {
  for (const c of cases.filter((x) => !x.error)) {
    it(c.name, () => {
      const tallies = talliesOf(c)
      const rows = c.logged ? lay(pausedRows(c), [{ entity: 'task', entityId: 'h', patch: { due: { date: c.logged.due } } }]).concat(record(c.logged.date, {})) : pausedRows(c)
      for (const on of c.on ?? []) {
        const seen = shownHabits(rows, on.day, tallies)
        const s = seen.find((x) => x.id === 'h')!
        expect(!!pauseOf(s, on.day), on.day).toBe(on.paused)
        expect(isGraduated(s)).toBe(false)
        expect(habitStats(s, seen, on.day, { tallies }), on.day).toMatchObject({ current: on.streak, best: on.best, ...(on.paused ? { overdue: false, atRisk: false } : {}) })
        if (on.paused) for (const d of habitDays(s, seen, c.today, on.day, on.day, { tallies })) expect(['missed', 'pending'], d.date).not.toContain(d.state)
      }
      if (!c.resume) return
      const changes = planHabitResume(rows[0], rows, 2000, c.resume.day, tallies)!
      const after = lay(rows, changes)
      expect(after[0].due?.date).toBe(c.resume.due)
      expect(skippedDays(after)).toEqual(c.resume.skipped)
      expect(habitStats(after[0], after, c.resume.day, { tallies })!.current).toBe(c.resume.streak)
      expect(isGraduated(after[0])).toBe(false)
      expect(planHabitResume(after[0], after, 2000, c.resume.day)).toBeNull()
    })
  }
})

it('reads a malformed value as no pause', () => {
  for (const v of ['', '2026-10-12', '2026-10-12..2026-10-19', '2026-10-19..2026-10-12 5', '2026-13-12..', '2026-02-30..', '2026-10-12.. 5', 'x..y z', null, 7]) expect(parsePause(v), String(v)).toBeNull()
  expect(parsePause('2026-10-12..')).toEqual({ from: '2026-10-12', until: null, stamp: 0 })
})

it('leaves other habits as they are stored', () => {
  const rows = pausedRows(cases[0])
  expect(shownHabits(rows, '2026-10-13')).toBe(rows)
})

it('a habit whose rule ended during a pause without an end still reads as paused, not graduated', () => {
  const rows = [task({ habit: true, recurrence: 'every day until 2026-10-14', due: { date: '2026-10-12' }, habit_paused: '2026-10-12..', habit_graduated_at: STAMP })]
  const [s] = shownHabits(rows, '2026-10-20')
  expect(pauseOf(s, '2026-10-20')).not.toBeNull()
  expect(isGraduated(s)).toBe(false)
})

describe('an older client, which knows every field but habit_paused', () => {
  it('reads a dated pause as skipped days and one without an end as graduated', () => {
    for (const c of cases.filter((x) => !x.error && x.on?.length)) {
      const rows = pausedRows(c).map(({ habit_paused: _gone, ...r }) => r as Task)
      if (c.held) expect(isGraduated(rows[0])).toBe(true)
      else expect(habitStats(rows[0], rows, c.today, { tallies: talliesOf(c) })).toMatchObject({ current: c.on![0].streak, overdue: false })
    }
  })
  it('that brought the habit back or finished it leaves no pause behind', () => {
    const [dated] = pausedRows(cases[0])
    expect(pauseOf({ ...dated, due: { date: '2026-10-13' } }, '2026-10-13')).toBeNull()
    expect(pauseOf({ ...dated, habit_graduated_at: 9 }, '2026-10-13')).toBeNull()
    const [open] = pausedRows(cases.find((x) => x.held)!)
    expect(pauseOf({ ...open, habit_graduated_at: null }, '2026-10-13')).toBeNull()
  })
})

it('a paused habit fires no reminder, one at a fixed time included', () => {
  setDayStart(0)
  const at = new Date(2026, 9, 13, 9, 0).getTime()
  const r = { id: 'r', task_id: 'h', kind: 'absolute', offset_minutes: null, fire_at: at - 1, delivered_at: null, dismissed_at: null, created_at: 1, deleted_at: null, _clock: {} } as unknown as Reminder
  const [s] = pausedRows(cases[0])
  expect(dueReminders([r], new Map([['h', s]]), at)).toEqual([])
  expect(dueReminders([r], new Map([['h', { ...s, habit_paused: '' }]]), at)).toHaveLength(1)
})

describe('Resume', () => {
  beforeEach(async () => {
    await db.delete()
    await db.open()
    await db.meta.put({ key: 'userId', value: 'u1' })
    resetDeviceId()
  })
  for (const c of [cases[0], cases.find((x) => x.held)!]) {
    it(`and its Undo: ${c.name}`, async () => {
      const rows = pausedRows(c)
      await db.tasks.bulkPut(rows)
      const r = await resume('h', 3000, c.resume!.day)
      const after = await db.tasks.toArray()
      expect(after).toHaveLength(new Set([...rows.map((x) => x.id), ...c.resume!.skipped.map((d) => occurrenceId('h', d))]).size)
      expect((await db.tasks.get('h'))!.due?.date).toBe(c.resume!.due)
      expect(skippedDays(after)).toEqual(c.resume!.skipped)
      expect(pauseOf((await db.tasks.get('h'))!, c.resume!.day)).toBeNull()
      await undoBatch(r!.entry!.id)
      const undone = await db.tasks.toArray()
      expect((await db.tasks.get('h'))!.due?.date).toBe(c.due_after)
      expect(skippedDays(undone)).toEqual(c.skipped)
      expect(pauseOf((await db.tasks.get('h'))!, c.resume!.day)).not.toBeNull()
    })
  }
})
