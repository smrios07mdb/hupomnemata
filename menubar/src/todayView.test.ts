import { describe, expect, it } from 'vitest'

import type { OtProject, OtTask } from './ot/today'
import { applyOptimistic, buildTodayView } from './todayView'

const TODAY = '2026-12-09'
const ctx = { today: TODAY, zone: 'America/New_York', clock: `${TODAY}T12:00`, me: 'u' }
const projects: OtProject[] = [
  { id: 'work', name: 'Work', color: '#3b82f6', archived: false } as OtProject,
  { id: 'old', name: 'Old', color: '#999', archived: true } as OtProject,
]

let pos = 0
function task(id: string, extra: Partial<OtTask> = {}): OtTask {
  return {
    id,
    title: `T ${id}`,
    project_id: null,
    parent_id: null,
    priority: 4,
    position: pos++,
    due: null,
    deadline: null,
    start: null,
    evening: false,
    completed_at: null,
    deleted_at: null,
    ...extra,
  } as OtTask
}

describe('buildTodayView (Hupomnemata P6)', () => {
  it('the web rule picks the rows; habits are left out', () => {
    const tasks = [
      task('a', { due: { date: TODAY } }),
      task('c', { deadline: TODAY }),
      task('d', { start: '2026-12-08' }),
      task('f', { due: { date: '2026-12-10' } }),
      task('h', { due: { date: TODAY }, habit: true }),
      task('x', { due: { date: TODAY }, project_id: 'old' }),
    ]
    const v = buildTodayView({ tasks, projects, ctx })
    expect(v.rows.map((r) => r.id).sort()).toEqual(['a', 'c', 'd'])
  })

  it('Earlier first and flagged; the project name, or Inbox', () => {
    const tasks = [
      task('a', { due: { date: TODAY }, project_id: 'work' }),
      task('e', { due: { date: '2026-12-08' } }),
    ]
    const v = buildTodayView({ tasks, projects, ctx })
    expect(v.rows.map((r) => [r.id, r.earlier, r.listName, r.listColor])).toEqual([
      ['e', true, 'Inbox', null],
      ['a', false, 'Work', '#3b82f6'],
    ])
  })

  it('carries priority 1–3, the when-chip and minutes', () => {
    const v = buildTodayView({
      tasks: [task('b', { due: { date: TODAY, time: '09:00' }, priority: 1, estimate_minutes: 25 })],
      projects,
      ctx,
    })
    const [r] = v.rows
    expect(r.priority).toBe(1)
    expect(r.minutes).toBe(25)
    expect(r.when?.text).toBeTruthy()
  })

  it('a task completed here stays, struck, after the open ones; the tray counts open rows', () => {
    const tasks = [task('a', { due: { date: TODAY } }), task('k', { due: { date: TODAY }, completed_at: 5 })]
    const v = buildTodayView({ tasks, projects, ctx, keep: new Set(['k']) })
    expect(v.rows.map((r) => [r.id, r.done])).toEqual([
      ['a', false],
      ['k', true],
    ])
    expect(v.trayTitle).toBe('1')
    expect(buildTodayView({ tasks: [], projects, ctx }).trayTitle).toBe('')
  })

  it('applyOptimistic flips rows and recounts, order unchanged', () => {
    const v = buildTodayView({ tasks: [task('a', { due: { date: TODAY } })], projects, ctx })
    const o = applyOptimistic(v, new Map([['a', true]]))
    expect(o.rows[0].done).toBe(true)
    expect(o.trayTitle).toBe('')
    expect(applyOptimistic(v, new Map())).toBe(v)
  })
})
