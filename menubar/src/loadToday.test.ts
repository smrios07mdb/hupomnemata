import { beforeEach, describe, expect, it, vi } from 'vitest'

import { loadToday, type TodaySource } from './loadToday'
import { ApiError, createClient } from './ot/client'
import { fakeServer } from './ot/fakeServer'
import { CACHE_KEY } from './ot/prefs'

const NOW = new Date(2026, 11, 9, 10, 0).getTime()

const TASKS = [
  { id: 'a', title: 'Due today', due: { date: '2026-12-09' }, priority: 4, position: 0 },
  { id: 'h', title: 'Habit', due: { date: '2026-12-09' }, priority: 4, position: 1, habit: true },
  { id: 'f', title: 'Tomorrow', due: { date: '2026-12-10' }, priority: 4, position: 2 },
  { id: 'e', title: 'Late', due: { date: '2026-12-08' }, priority: 4, position: 3, project_id: 'p' },
]

function source(down = { v: false }, account = { keep: false, me: 200 }): { src: TodaySource; calls: { path: string }[] } {
  const { calls, fetchImpl } = fakeServer((c) => {
    if (down.v) return { status: 503, body: { error: { code: 'unavailable', message: 'down' } } }
    if (c.path === '/api/v1/me') {
      if (account.me !== 200) return { status: account.me, body: { error: { code: 'unavailable', message: 'down' } } }
      return { body: { user: { id: 'u' }, auth: { scope: 'full' }, keep_open_subtasks: account.keep } }
    }
    if (c.path === '/api/v1/export') return { body: { user_prefs: [{ day_start: '00:00' }] } }
    if (c.path === '/api/v1/tasks') return { body: { tasks: TASKS } }
    if (c.path === '/api/v1/projects') return { body: { projects: [{ id: 'p', name: 'Home', color: '#f00' }] } }
    return undefined
  })
  return {
    calls,
    src: { client: createClient('https://hupomnemata.fly.dev', 't', fetchImpl), me: null, now: () => NOW, zone: () => 'America/New_York' },
  }
}

beforeEach(() => {
  localStorage.clear()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('loadToday (Hupomnemata P6)', () => {
  it('builds Today on the Mac: Earlier first, habits out, project name or Inbox', async () => {
    const { src } = source()
    const r = await loadToday(src)
    expect(r.offline).toBe(false)
    expect(r.view.rows.map((x) => [x.id, x.listName, x.earlier])).toEqual([
      ['e', 'Home', true],
      ['a', 'Inbox', false],
    ])
    expect(r.view.trayTitle).toBe('2')
    expect(r.me).toEqual({ id: 'u', keepOpenSubtasks: false })
  })

  it('reads the export at most once a day', async () => {
    const { src, calls } = source()
    await loadToday(src)
    await loadToday(src)
    expect(calls.filter((c) => c.path === '/api/v1/export')).toHaveLength(1)
  })

  it('a change of "keep open subtasks" elsewhere is read with the next list', async () => {
    const account = { keep: false, me: 200 }
    const { src } = source({ v: false }, account)
    expect((await loadToday(src)).me.keepOpenSubtasks).toBe(false)
    account.keep = true
    expect((await loadToday(src)).me.keepOpenSubtasks).toBe(true)
    // Only /me fails: the list is still fresh, with the last setting read.
    account.me = 503
    const r = await loadToday(src)
    expect(r.offline).toBe(false)
    expect(r.me).toEqual({ id: 'u', keepOpenSubtasks: true })
  })

  it('offline: the last good list, marked offline', async () => {
    const down = { v: false }
    const { src } = source(down)
    await loadToday(src)
    expect(localStorage.getItem(CACHE_KEY)).not.toBeNull()
    down.v = true
    const r = await loadToday(src)
    expect(r.offline).toBe(true)
    expect(r.view.rows.map((x) => x.id)).toEqual(['e', 'a'])
  })

  it('offline: a timed start stays out until its time, then shows', async () => {
    const down = { v: false }
    const { src } = source(down)
    TASKS.push({ id: 't', title: 'At three', start: '2026-12-09', start_time: '15:00', priority: 4, position: 4 } as never)
    try {
      expect((await loadToday(src)).view.rows.map((x) => x.id)).toEqual(['e', 'a'])
      down.v = true
      src.now = () => new Date(2026, 11, 9, 15, 0).getTime()
      expect((await loadToday(src)).view.rows.map((x) => x.id)).toEqual(['e', 'a', 't'])
    } finally {
      TASKS.pop()
    }
  })

  it('a 401 is not offline: it throws', async () => {
    const { fetchImpl } = fakeServer(() => ({ status: 401, body: { error: { code: 'unauthorized', message: 'x' } } }))
    const src: TodaySource = { client: createClient('https://hupomnemata.fly.dev', 't', fetchImpl), me: null, now: () => NOW }
    await expect(loadToday(src)).rejects.toBeInstanceOf(ApiError)
  })
})
