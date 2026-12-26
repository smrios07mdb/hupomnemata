// Hupomnemata P6 (OpenSpec change hupo-menubar-client, D2): the shared Today vector,
// run against the web app's own functions. menubar/src/ot/today.test.ts runs the same
// file against the menu bar's port, so a change to the rule upstream fails here first.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { logicalDay, refreshViewerZone } from '../dates'
import { groupToday, todayList, withoutArchived } from '../dayLists'
import { advanceStartClock } from '../startClock'
import type { Project, Task } from '../types'
import { readDayStart } from '../userPrefs'
import vectors from './today.cases.json'

type Case = (typeof vectors.cases)[number] & { me?: string; projects?: unknown[]; evening?: string[]; today?: string; clock?: string; now_local?: string; day_start?: string }

/** A local wall time `YYYY-MM-DDTHH:MM` as an instant in the process's zone. */
function localMs(wall: string): number {
  const [d, t] = wall.split('T')
  const [y, m, day] = d.split('-').map(Number)
  const [hh, mm] = t.split(':').map(Number)
  return new Date(y, m - 1, day, hh, mm).getTime()
}

function useZone(zone: string) {
  const real = Intl.DateTimeFormat.prototype.resolvedOptions
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (this: Intl.DateTimeFormat) {
    return { ...real.call(this), timeZone: zone }
  })
  refreshViewerZone()
}

function tasksOf(c: Case): Task[] {
  return c.tasks.map((t, i) => ({ project_id: null, priority: 4, position: i, due: null, deadline: null, start: null, completed_at: null, ...t }) as unknown as Task)
}

describe('Hupomnemata Today vector (web functions)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    refreshViewerZone()
    advanceStartClock([])
  })

  it.each(vectors.day_start)('logical day at $now_local with day start "$day_start"', (v) => {
    expect(logicalDay(localMs(v.now_local), readDayStart({ day_start: v.day_start }))).toBe(v.today)
  })

  it('has at least 20 Today cases', () => {
    expect(vectors.cases.length).toBeGreaterThanOrEqual(20)
  })

  it.each(vectors.cases as Case[])('$name', (c) => {
    useZone(c.zone)
    if (c.clock) advanceStartClock([], localMs(c.clock))
    const today = c.today ?? logicalDay(localMs(c.now_local!), readDayStart({ day_start: c.day_start }))
    const projects = (c.projects ?? []) as Project[]
    const live = withoutArchived(tasksOf(c).filter((t) => !t.deleted_at), projects)
    const list = todayList(live, today, c.me ?? null)
    expect(list.map((t) => t.id)).toEqual(c.today_ids)
    const groups = groupToday(list, today)
    expect(groups.overdue.map((t) => t.id)).toEqual(c.earlier)
    expect(groups.evening.map((t) => t.id)).toEqual(c.evening ?? [])
  })
})
