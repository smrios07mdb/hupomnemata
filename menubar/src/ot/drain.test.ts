import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { LedgerRow } from '../native'
import { createClient, onUnauthorized } from './client'
import { createDrain, entryKey, OWNER_KEY } from './drain'
import { fakeOpenTodo } from './fakeOpenTodo'
import { createHosts } from './hosts'
import { createLive, type LiveSnapshot } from './live'
import { PREFS_KEY } from './prefs'
import { todayISO } from './today'

const MIN = 60_000
let clock = 0
const now = () => clock

/** Noon-ish local times on 2026-12-09, the same calendar day in every zone. */
const at = (h: number, m = 0) => new Date(2026, 11, 9, h, m).getTime()

function ledgerOf(rows: LedgerRow[]) {
  const held = [...rows]
  const order: string[] = []
  return {
    held,
    order,
    pending: vi.fn(async () => [...held]),
    ack: vi.fn(async (seqs: number[]) => {
      order.push(`ack ${seqs.join(',')}`)
      for (const s of seqs) {
        const i = held.findIndex((r) => r.seq === s)
        if (i >= 0) held.splice(i, 1)
      }
      return [...held]
    }),
    clear: vi.fn(async () => {
      order.push('clear')
      held.length = 0
    }),
  }
}

function focusRow(seq: number, startedAt: number, over: Partial<LedgerRow> = {}): LedgerRow {
  return {
    seq,
    kind: 'focus',
    startedAt,
    endedAt: startedAt + 25 * MIN,
    plannedMs: 25 * MIN,
    activeMs: 25 * MIN,
    outcome: 'completed',
    taskId: 't1',
    taskTitle: 'Write',
    ...over,
  }
}

function medRow(seq: number, startedAt: number, over: Partial<LedgerRow> = {}): LedgerRow {
  return {
    seq,
    kind: 'meditation',
    startedAt,
    endedAt: startedAt + 5 * MIN,
    plannedMs: 5 * MIN,
    activeMs: 5 * MIN,
    outcome: 'completed',
    taskId: null,
    taskTitle: null,
    ...over,
  }
}

let fakes: ReturnType<typeof fakeOpenTodo>[] = []

function server() {
  const fake = fakeOpenTodo({ now })
  fakes.push(fake)
  fake.addTask({ title: 'Write', id: 't1' } as never)
  return fake
}

/** A fresh set of modules (as after a relaunch) on the same storage. */
function modules(fake: ReturnType<typeof fakeOpenTodo>, ledger: ReturnType<typeof ledgerOf>) {
  const client = createClient('https://hupomnemata.fly.dev', 'tok', fake.fetchImpl)
  const hosts = createHosts({ client, today: () => todayISO(new Date(now())), now })
  const live = createLive({ client, hosts, notify: vi.fn(), now })
  const drain = createDrain({ client, ledger, live, hosts, zone: () => 'America/New_York' })
  return { client, hosts, live, drain }
}

const entryPosts = (fake: ReturnType<typeof fakeOpenTodo>) =>
  fake.calls.filter((c) => c.method === 'POST' && c.path === '/api/v1/time-entries')
const hostId = (fake: ReturnType<typeof fakeOpenTodo>, title: string) =>
  [...fake.tasks.values()].find((t) => t.title === title && !t.deleted_at)!.id

beforeEach(() => {
  localStorage.clear()
  clock = at(18)
  fakes = []
})
afterEach(() => {
  for (const f of fakes) expect(f.log().filter((l) => l.includes('/stop'))).toEqual([])
})

describe('ledger drain (Hupomnemata P7)', () => {
  it('a segment-less focus row is one closed entry: startedAt + activeMs, the derived key, the note', async () => {
    const fake = server()
    const ledger = ledgerOf([focusRow(1, at(11), { endedAt: at(11, 20), activeMs: 15 * MIN, outcome: 'stopped' })])
    await modules(fake, ledger).drain.drain()
    const [post] = entryPosts(fake)
    expect(post.headers['Idempotency-Key']).toBe(`hupo-te-focus-${at(11)}`)
    expect(post.body).toEqual({ taskId: 't1', startedAt: at(11), endedAt: at(11, 15), note: 'pomodoro · stopped' })
    expect(ledger.ack).toHaveBeenCalledWith([1])
    expect(ledger.held).toEqual([])
  })

  it('a focus row with segments writes no entry and closes the open segment at the row’s end', async () => {
    const fake = server()
    const ledger = ledgerOf([])
    const m = modules(fake, ledger)
    clock = at(10)
    const snap: LiveSnapshot = {
      phase: 'focus', paused: false, startedAt: at(10), endsAt: at(10, 25), remainingMs: 0, task: { id: 't1', title: 'Write' },
    }
    await m.live.observe(snap)
    // The web view was suspended through the end; the ledger row arrives first.
    ledger.held.push(focusRow(1, at(10)))
    clock = at(10, 40)
    await m.drain.drain()
    expect(entryPosts(fake)).toHaveLength(1) // the live start only
    expect(fake.onTask('t1').map((e) => [e.startedAt, e.endedAt])).toEqual([[at(10), at(10, 25)]])
    expect(ledger.held).toEqual([])
  })

  it('a bare row goes to "Focus (no task)"', async () => {
    const fake = server()
    const ledger = ledgerOf([focusRow(1, at(12), { taskId: null, taskTitle: null })])
    await modules(fake, ledger).drain.drain()
    const host = hostId(fake, 'Focus (no task)')
    expect(fake.onTask(host)).toHaveLength(1)
    expect(fake.tasks.get(host)!.start).toBe('someday')
  })

  it('a 404 on the task moves the entry to the host with was:', async () => {
    const fake = server()
    const ledger = ledgerOf([focusRow(1, at(9), { taskId: 'gone', taskTitle: 'Old task' })])
    await modules(fake, ledger).drain.drain()
    const host = hostId(fake, 'Focus (no task)')
    expect(fake.onTask(host).map((e) => e.note)).toEqual(['pomodoro · completed · was: Old task'])
    expect(entryPosts(fake).map((c) => c.headers['Idempotency-Key'])).toEqual([
      `hupo-te-focus-${at(9)}`,
      `hupo-te-focus-${at(9)}`,
    ])
    expect(ledger.held).toEqual([])
  })

  it('a meditation row is an entry on Breathe and the habit log for its local date and zone', async () => {
    const fake = server()
    const ledger = ledgerOf([medRow(1, at(13), { outcome: 'ended', activeMs: 65_000 })])
    await modules(fake, ledger).drain.drain()
    const breathe = hostId(fake, 'Breathe')
    expect(fake.onTask(breathe).map((e) => [e.endedAt! - e.startedAt, e.note])).toEqual([[65_000, 'breathe · ended']])
    const log = fake.calls.find((c) => c.path === `/api/v1/habits/${breathe}/log`)!
    expect(log.body).toEqual({ state: 'done', date: '2026-12-09', timezone: 'America/New_York' })
    expect(entryPosts(fake)[0].headers['Idempotency-Key']).toBe(`hupo-te-meditation-${at(13)}`)
    expect(ledger.held).toEqual([])
  })

  it.each([
    ['no end date', { habit_paused: '2026-12-08..', habit_graduated_at: 5 }],
    ['a return date', { habit_paused: '2026-12-08..2026-12-20 7' }],
  ])('pause with %s, session, resume: one Breathe habit, and the pause goes on', async (_, pause) => {
    const fake = server()
    const m = modules(fake, ledgerOf([medRow(1, at(9))]))
    await m.drain.drain()
    const breathe = hostId(fake, 'Breathe')
    Object.assign(fake.tasks.get(breathe)!, pause)

    await modules(fake, ledgerOf([medRow(2, at(13))])).drain.drain()
    expect(fake.tasks.get(breathe)).toMatchObject(pause)

    Object.assign(fake.tasks.get(breathe)!, { habit_paused: '', habit_graduated_at: null })
    await modules(fake, ledgerOf([medRow(3, at(15))])).drain.drain()
    expect([...fake.tasks.values()].filter((t) => t.title === 'Breathe')).toHaveLength(1)
    expect(fake.onTask(breathe)).toHaveLength(3)
  })

  it('a second breathing session the same day: two entries, one done day', async () => {
    const fake = server()
    const ledger = ledgerOf([medRow(1, at(13)), medRow(2, at(15))])
    await modules(fake, ledger).drain.drain()
    const breathe = hostId(fake, 'Breathe')
    expect(fake.onTask(breathe)).toHaveLength(2)
    expect([...fake.habitDays.get(breathe)!]).toEqual(['2026-12-09'])
  })

  it('a 400 about the date (before the habit existed) is logged and the row still acked', async () => {
    const fake = server()
    fake.addTask({ title: 'Breathe', habit: true, recurrence: 'every day', since: '2026-12-10' })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const ledger = ledgerOf([medRow(1, at(13))])
    await modules(fake, ledger).drain.drain()
    expect(warn).toHaveBeenCalledWith('menubar: breathing day not logged', '2026-12-09', expect.stringContaining('date'))
    expect(ledger.held).toEqual([])
    warn.mockRestore()
  })

  const dayStartsAt = (dayStart: number) => localStorage.setItem(PREFS_KEY, JSON.stringify({ fetchedAt: 1, dayStart }))
  const loggedDates = (fake: ReturnType<typeof fakeOpenTodo>) =>
    fake.calls.filter((c) => c.path.endsWith('/log')).map((c) => (c.body as { date: string }).date)

  it.each([
    ['a 03:00 day start', 180, '2026-12-08'],
    ['a midnight day start', 0, '2026-12-09'],
  ])('a session at 00:30 with %s (%i minutes) counts for %s', async (_, dayStart, date) => {
    const fake = server()
    dayStartsAt(dayStart)
    fake.addTask({ title: 'Breathe', habit: true, recurrence: 'every day' })
    const ledger = ledgerOf([medRow(1, at(0, 30))])
    await modules(fake, ledger).drain.drain()
    expect(loggedDates(fake)).toEqual([date])
    expect(ledger.held).toEqual([])
  })

  it('ack only after 2xx: a 500 keeps the row and stops the drain', async () => {
    const fake = server()
    fake.setIntercept((c) => (c.method === 'POST' && c.path === '/api/v1/time-entries' ? { status: 500, body: {} } : undefined))
    const ledger = ledgerOf([focusRow(1, at(9)), focusRow(2, at(10))])
    await modules(fake, ledger).drain.drain()
    expect(ledger.ack).not.toHaveBeenCalled()
    expect(entryPosts(fake)).toHaveLength(1)
    expect(ledger.held.map((r) => r.seq)).toEqual([1, 2])
  })

  it('a 401 stops the drain and signs out', async () => {
    const fake = server()
    fake.setIntercept((c) =>
      c.path === '/api/v1/time-entries' ? { status: 401, body: { error: { code: 'unauthorized', message: 'x' } } } : undefined,
    )
    const out = vi.fn()
    const off = onUnauthorized(out)
    const ledger = ledgerOf([focusRow(1, at(9)), focusRow(2, at(10))])
    await modules(fake, ledger).drain.drain()
    off()
    expect(out).toHaveBeenCalledTimes(1)
    expect(entryPosts(fake)).toHaveLength(1)
    expect(ledger.ack).not.toHaveBeenCalled()
  })

  it('mid-drain failure, then a relaunch: nothing lost, nothing doubled', async () => {
    const fake = server()
    const rows = [focusRow(1, at(10)), focusRow(2, at(11)), focusRow(3, at(12), { taskId: null, taskTitle: null })]
    const ledger = ledgerOf(rows)
    let failRow2 = true
    fake.setIntercept((c) =>
      failRow2 && c.method === 'POST' && (c.body as { startedAt?: number })?.startedAt === at(11)
        ? { status: 503, body: {} }
        : undefined,
    )
    await modules(fake, ledger).drain.drain()
    expect(ledger.order).toEqual(['ack 1'])
    expect(ledger.held.map((r) => r.seq)).toEqual([2, 3])
    // The ack for row 1 is lost too (killed between write and ack): put it back.
    ledger.held.unshift(rows[0])
    failRow2 = false
    const before = fake.calls.length
    await modules(fake, ledger).drain.drain()
    const keys = fake.calls.slice(before).filter((c) => c.path === '/api/v1/time-entries').map((c) => c.headers['Idempotency-Key'])
    expect(keys).toEqual([entryKey(rows[0]), entryKey(rows[1]), entryKey(rows[2])])
    expect(fake.live()).toHaveLength(3)
    expect(ledger.held).toEqual([])
  })

  it('one drain at a time: two triggers make one request series', async () => {
    const fake = server()
    const ledger = ledgerOf([focusRow(1, at(9)), focusRow(2, at(10))])
    const { drain } = modules(fake, ledger)
    await Promise.all([drain.drain(), drain.drain()])
    expect(entryPosts(fake)).toHaveLength(2)
    expect(ledger.order).toEqual(['ack 1', 'ack 2'])
  })

  describe('accounts', () => {
    it('another account’s sign-in clears the ledger before any write', async () => {
      const fake = server()
      localStorage.setItem(OWNER_KEY, 'someone-else')
      localStorage.setItem('hup:mb:live', JSON.stringify({ focusStartedAt: 1, plannedEndAt: 2, taskId: 'x', segments: [] }))
      const ledger = ledgerOf([focusRow(1, at(9))])
      await modules(fake, ledger).drain.drain()
      expect(ledger.order).toEqual(['clear'])
      expect(entryPosts(fake)).toEqual([])
      expect(localStorage.getItem(OWNER_KEY)).toBe('u1')
      expect(localStorage.getItem('hup:mb:live')).toBeNull()
    })

    it('the same account: no clear', async () => {
      const fake = server()
      localStorage.setItem(OWNER_KEY, 'u1')
      const ledger = ledgerOf([focusRow(1, at(9))])
      await modules(fake, ledger).drain.drain()
      expect(ledger.clear).not.toHaveBeenCalled()
      expect(ledger.order).toEqual(['ack 1'])
    })

    it('no owner yet: the account adopts the ledger', async () => {
      const fake = server()
      const ledger = ledgerOf([focusRow(1, at(9))])
      await modules(fake, ledger).drain.drain()
      expect(ledger.clear).not.toHaveBeenCalled()
      expect(localStorage.getItem(OWNER_KEY)).toBe('u1')
    })
  })
})
