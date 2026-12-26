/*
 * The shared Today vector (Hupomnemata P6, D2) against the menu bar's port.
 * web/src/lib/hupo/today.cases.test.ts runs the same file against the web
 * app's own functions.
 */
import vectors from '../../../web/src/lib/hupo/today.cases.json'

import {
  groupToday,
  logicalDay,
  menubarToday,
  readDayStart,
  todayList,
  type OtProject,
  type OtTask,
} from './today'

type Case = (typeof vectors.cases)[number] & {
  me?: string
  projects?: unknown[]
  evening?: string[]
  today?: string
  clock?: string
  now_local?: string
  day_start?: string
}

function localMs(wall: string): number {
  const [d, t] = wall.split('T')
  const [y, m, day] = d.split('-').map(Number)
  const [hh, mm] = t.split(':').map(Number)
  return new Date(y, m - 1, day, hh, mm).getTime()
}

function tasksOf(c: Case): OtTask[] {
  return c.tasks.map(
    (t, i) =>
      ({
        title: t.id,
        project_id: null,
        priority: 4,
        position: i,
        due: null,
        deadline: null,
        start: null,
        completed_at: null,
        ...t,
      }) as OtTask,
  )
}

function ctxOf(c: Case) {
  const today =
    c.today ?? logicalDay(localMs(c.now_local!), readDayStart(c.day_start))
  return { today, zone: c.zone, clock: c.clock ?? `${today}T12:00`, me: c.me ?? null }
}

describe('Hupomnemata Today vector (menu bar port)', () => {
  it.each(vectors.day_start)(
    'logical day at $now_local with day start "$day_start"',
    (v) => {
      expect(logicalDay(localMs(v.now_local), readDayStart(v.day_start))).toBe(
        v.today,
      )
    },
  )

  it('has at least 20 Today cases', () => {
    expect(vectors.cases.length).toBeGreaterThanOrEqual(20)
  })

  it.each(vectors.cases as Case[])('$name', (c) => {
    const ctx = ctxOf(c)
    const projects = (c.projects ?? []) as OtProject[]
    const list = todayList(tasksOf(c), projects, ctx)
    expect(list.map((t) => t.id)).toEqual(c.today_ids)
    const groups = groupToday(list, ctx)
    expect(groups.earlier.map((t) => t.id)).toEqual(c.earlier)
    expect(groups.evening.map((t) => t.id)).toEqual(c.evening ?? [])
  })

  it.each(vectors.cases as Case[])('$name: the menu bar leaves habits out', (c) => {
    const ctx = ctxOf(c)
    const tasks = tasksOf(c)
    const habits = new Set(tasks.filter((t) => t.habit).map((t) => t.id))
    const g = menubarToday(tasks, (c.projects ?? []) as OtProject[], ctx)
    const shown = [...g.earlier, ...g.day, ...g.evening].map((t) => t.id)
    const expected = c.today_ids.filter((id) => !habits.has(id))
    // Earlier first, then the day, then the evening, each in list order.
    const earlier = expected.filter((id) => (c.earlier as string[]).includes(id))
    const evening = expected.filter((id) => (c.evening ?? []).includes(id))
    const day = expected.filter((id) => !earlier.includes(id) && !evening.includes(id))
    expect(shown).toEqual([...earlier, ...day, ...evening])
  })
})
