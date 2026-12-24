import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { LedgerRow } from './native'
import { createClient } from './ot/client'
import { OWNER_KEY } from './ot/drain'
import { fakeOpenTodo } from './ot/fakeOpenTodo'
import type { LiveSnapshot } from './ot/live'
import { PREFS_KEY } from './ot/prefs'
import { createSessionSync, SETTLE_MS } from './sessionSync'

const S = 1_800_000_000_000
const IDLE: LiveSnapshot = { phase: 'idle', paused: false, startedAt: null, endsAt: null, remainingMs: 0, task: null }

let clock = S

function setup(rows: LedgerRow[] = [], shared?: ReturnType<typeof fakeOpenTodo>) {
  const fake = shared ?? fakeOpenTodo({ now: () => clock })
  if (!shared) fake.addTask({ title: 'Write', id: 't1' } as never)
  const client = createClient('https://hupomnemata.fly.dev', 'tok', fake.fetchImpl)
  const held = [...rows]
  const order: string[] = []
  const ledger = {
    pending: vi.fn(async () => {
      order.push('pending')
      return [...held]
    }),
    ack: vi.fn(async (seqs: number[]) => {
      order.push(`ack ${seqs}`)
      return []
    }),
    clear: vi.fn(async () => {
      order.push('clear')
      held.length = 0
    }),
  }
  let snapshot = IDLE
  const listeners = new Set<() => void>()
  const pomodoro = {
    subscribe: (l: () => void) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    getState: () => ({ snapshot }),
    refresh: vi.fn(async () => {
      for (const l of listeners) l()
    }),
    emit(s: LiveSnapshot) {
      snapshot = s
      for (const l of listeners) l()
    },
  }
  const sessionsEvent = new Set<() => void>()
  const popover = new Set<(shown: boolean) => void>()
  const sync = createSessionSync({
    client,
    pomodoro,
    ledger,
    watchSessions: (on) => (sessionsEvent.add(on), () => sessionsEvent.delete(on)),
    watchPopover: (on) => (popover.add(on), () => popover.delete(on)),
    notify: vi.fn(),
    now: () => clock,
  })
  return { fake, ledger, order, pomodoro, sync, sessionsEvent, popover, listeners }
}

const settle = () => new Promise((r) => setTimeout(r, 0))

describe('session sync (Hupomnemata P7)', () => {
  beforeEach(() => {
    localStorage.clear()
    clock = S
  })
  afterEach(() => vi.useRealTimers())

  it('start drains once the account is known, then follows the pomodoro', async () => {
    const { fake, ledger, pomodoro, sync, listeners } = setup()
    const stop = sync.start()
    await vi.waitFor(() => expect(ledger.pending).toHaveBeenCalled())
    expect(fake.log()[0]).toBe('GET /api/v1/me')
    await vi.waitFor(() => expect(listeners.size).toBe(1))
    expect(pomodoro.refresh).toHaveBeenCalled()
    pomodoro.emit({ ...IDLE, phase: 'focus', startedAt: S, endsAt: S + 60_000, task: { id: 't1', title: 'Write' } })
    await vi.waitFor(() => expect(fake.running()?.taskId).toBe('t1'))
    stop()
    expect(listeners.size).toBe(0)
  })

  it('another account: the ledger is cleared before the live focus writes', async () => {
    localStorage.setItem(OWNER_KEY, 'other')
    const { fake, order, pomodoro, sync, listeners } = setup()
    sync.start()
    await vi.waitFor(() => expect(listeners.size).toBe(1))
    pomodoro.emit({ ...IDLE, phase: 'focus', startedAt: S, endsAt: S + 60_000, task: { id: 't1', title: 'Write' } })
    await vi.waitFor(() => expect(fake.running()).not.toBeNull())
    expect(order[0]).toBe('clear')
    const firstWrite = fake.calls.findIndex((c) => c.method !== 'GET')
    expect(fake.calls.slice(0, firstWrite).map((c) => c.path)).toContain('/api/v1/me')
  })

  it('drains on the sessions event, on each show and every 5 minutes', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const { ledger, sync, sessionsEvent, popover } = setup()
    const stop = sync.start()
    await vi.waitFor(() => expect(ledger.pending).toHaveBeenCalledTimes(1))
    for (const on of sessionsEvent) on()
    await vi.waitFor(() => expect(ledger.pending).toHaveBeenCalledTimes(2))
    for (const on of popover) on(false)
    await settle()
    expect(ledger.pending).toHaveBeenCalledTimes(2)
    for (const on of popover) on(true)
    await vi.waitFor(() => expect(ledger.pending).toHaveBeenCalledTimes(3))
    vi.advanceTimersByTime(5 * 60 * 1000)
    await vi.waitFor(() => expect(ledger.pending).toHaveBeenCalledTimes(4))
    stop()
    vi.advanceTimersByTime(5 * 60 * 1000)
    await settle()
    expect(ledger.pending).toHaveBeenCalledTimes(4)
  })

  it('the first session after midnight: Breathe is made due on the logical day, so the day counts', async () => {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ fetchedAt: 1, dayStart: 180 }))
    clock = new Date(2026, 11, 9, 0, 40).getTime()
    const startedAt = new Date(2026, 11, 9, 0, 30).getTime()
    const { fake, sync, ledger } = setup([
      { seq: 1, kind: 'meditation', startedAt, endedAt: startedAt + 300_000, plannedMs: 300_000, activeMs: 300_000, outcome: 'completed', taskId: null, taskTitle: null },
    ])
    await sync.drain()
    const made = fake.calls.find((c) => c.method === 'POST' && c.path === '/api/v1/tasks')!
    expect(made.body).toMatchObject({ title: 'Breathe', due: { date: '2026-12-08' } })
    expect(fake.calls.find((c) => c.path.endsWith('/log'))!.body).toMatchObject({ date: '2026-12-08' })
    expect(ledger.ack).toHaveBeenCalledWith([1])
  })

  it('settle waits for the live steps and a drain, at most the limit', async () => {
    const { fake, ledger, sync } = setup()
    sync.start()
    await vi.waitFor(() => expect(ledger.pending).toHaveBeenCalledTimes(1))
    await sync.settle(1000)
    expect(ledger.pending).toHaveBeenCalledTimes(2)
    // A server that never answers: settle gives up at the limit.
    ledger.pending.mockImplementation(() => new Promise(() => {}))
    fake.setIntercept(() => new Promise(() => {}))
    const t0 = Date.now()
    await sync.settle(50)
    expect(Date.now() - t0).toBeLessThan(1000)
  })

  describe('quit mid-focus (P7 deviation 2: Quit waits up to 5 s)', () => {
    const FOCUS: LiveSnapshot = { ...IDLE, phase: 'focus', startedAt: S, endsAt: S + 25 * 60_000, task: { id: 't1', title: 'Write' } }

    it('the stop closes our own segment with one PATCH before the app goes', async () => {
      const { fake, pomodoro, sync, listeners } = setup()
      sync.start()
      await vi.waitFor(() => expect(listeners.size).toBe(1))
      pomodoro.emit(FOCUS)
      await vi.waitFor(() => expect(fake.running()?.taskId).toBe('t1'))
      const id = fake.running()!.id
      // App.quit: stopRunning (the shell goes idle), then settle, then quit.
      clock = S + 7 * 60_000
      pomodoro.emit(IDLE)
      await sync.settle(SETTLE_MS)
      const patches = fake.calls.filter((c) => c.method === 'PATCH')
      expect(patches.map((c) => [c.path, c.body])).toEqual([[`/api/v1/time-entries/${id}`, { endedAt: S + 7 * 60_000 }]])
      expect(fake.running()).toBeNull()
      expect(fake.log().filter((l) => l.includes('/stop'))).toEqual([])
    })

    it('a server that does not answer: quit goes ahead after 5 s; the next launch closes the segment', async () => {
      const { fake, pomodoro, sync, listeners } = setup()
      sync.start()
      await vi.waitFor(() => expect(listeners.size).toBe(1))
      pomodoro.emit(FOCUS)
      await vi.waitFor(() => expect(fake.running()?.taskId).toBe('t1'))
      const id = fake.running()!.id
      fake.setIntercept(() => new Promise(() => {}))
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      clock = S + 7 * 60_000
      pomodoro.emit(IDLE)
      let quit = false
      const settled = sync.settle(SETTLE_MS).then(() => (quit = true))
      await vi.advanceTimersByTimeAsync(SETTLE_MS - 1)
      expect(quit).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      await settled
      expect(quit).toBe(true)
      vi.useRealTimers()
      expect(fake.running()?.id).toBe(id)
      // Relaunch: a fresh sync on the same storage and server, the shell idle.
      fake.setIntercept(null)
      clock = S + 60 * 60_000
      const next = setup([], fake)
      next.sync.start()
      await vi.waitFor(() => expect(fake.running()).toBeNull())
      // The stop's close was recorded before the request, so the retry keeps the quit time.
      expect(fake.onTask('t1')[0].endedAt).toBe(S + 7 * 60_000)
      expect(fake.log().filter((l) => l.includes('/stop'))).toEqual([])
    })
  })
})
