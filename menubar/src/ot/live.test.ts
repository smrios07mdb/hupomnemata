import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createClient } from './client'
import { fakeOpenTodo } from './fakeOpenTodo'
import { createHosts, HOSTS_KEY } from './hosts'
import { createLive, LIVE_DONE_KEY, LIVE_KEY, type LiveFocus, type LiveSnapshot } from './live'

const S = 1_800_000_000_000
const MIN = 60_000

let clock = S
const now = () => clock

function setup() {
  const fake = fakeOpenTodo({ now })
  const client = createClient('https://hupomnemata.fly.dev', 'tok', fake.fetchImpl)
  const hosts = createHosts({ client, today: () => '2027-01-15', now })
  const notify = vi.fn()
  const live = createLive({ client, hosts, notify, now })
  return { fake, client, hosts, live, notify }
}

function focus(over: Partial<LiveSnapshot> = {}): LiveSnapshot {
  return {
    phase: 'focus',
    paused: false,
    startedAt: S,
    endsAt: S + 25 * MIN,
    remainingMs: 0,
    task: { id: 't1', title: 'Write' },
    ...over,
  }
}
const paused = (remainingMs: number, over: Partial<LiveSnapshot> = {}) =>
  focus({ paused: true, endsAt: null, remainingMs, ...over })
const idle: LiveSnapshot = { phase: 'idle', paused: false, startedAt: null, endsAt: null, remainingMs: 0, task: null }
const brk = (at: number): LiveSnapshot => ({ ...idle, phase: 'short_break', startedAt: at, endsAt: at + 5 * MIN })

let fakes: ReturnType<typeof fakeOpenTodo>[] = []

beforeEach(() => {
  localStorage.clear()
  clock = S
  fakes = []
})
afterEach(() => {
  // The menu bar never stops "whatever runs".
  for (const f of fakes) expect(f.log().filter((l) => l.includes('/stop'))).toEqual([])
})

function world() {
  const w = setup()
  fakes.push(w.fake)
  const T = w.fake.addTask({ title: 'Write', id: 't1' } as never)
  return { ...w, T }
}

describe('live focus (Hupomnemata P7)', () => {
  it('a start sends the keyed start form and shows as the running entry', async () => {
    const { fake, live } = world()
    await live.observe(focus())
    expect(fake.log()).toEqual(['GET /api/v1/time-entries/running', 'POST /api/v1/time-entries'])
    const post = fake.calls[1]
    expect(post.body).toEqual({ taskId: 't1' })
    expect(post.headers['Idempotency-Key']).toBe(`hupo-tl-${S}-1`)
    expect(fake.running()?.taskId).toBe('t1')
    const stored = JSON.parse(localStorage.getItem(LIVE_KEY)!) as LiveFocus
    expect(stored).toMatchObject({ focusStartedAt: S, plannedEndAt: S + 25 * MIN, taskId: 't1' })
    expect(stored.segments).toEqual([{ n: 1, key: `hupo-tl-${S}-1`, id: fake.running()!.id, closeAt: null, closed: false }])
    // The same snapshot again changes nothing.
    await live.observe(focus())
    expect(fake.calls).toHaveLength(2)
  })

  it('pause closes only its own segment; resume adds -2, then -3', async () => {
    const { fake, live } = world()
    await live.observe(focus())
    clock = S + 5 * MIN
    await live.observe(paused(20 * MIN))
    expect(fake.log().slice(2)).toEqual(['GET /api/v1/time-entries/running', `PATCH /api/v1/time-entries/${fake.onTask('t1')[0].id}`])
    expect(fake.calls[3].body).toEqual({ endedAt: S + 5 * MIN })
    expect(fake.running()).toBeNull()
    clock = S + 8 * MIN
    await live.observe(focus({ endsAt: S + 28 * MIN }))
    expect(fake.calls.at(-1)!.headers['Idempotency-Key']).toBe(`hupo-tl-${S}-2`)
    clock = S + 10 * MIN
    await live.observe(paused(18 * MIN))
    clock = S + 11 * MIN
    await live.observe(focus({ endsAt: S + 29 * MIN }))
    expect(fake.calls.at(-1)!.headers['Idempotency-Key']).toBe(`hupo-tl-${S}-3`)
    // The focus completes: the break starts at its scheduled end.
    clock = S + 29 * MIN + 400
    await live.observe(brk(S + 29 * MIN))
    const spans = fake.onTask('t1').map((e) => [e.startedAt - S, e.endedAt! - S])
    expect(spans).toEqual([
      [0, 5 * MIN],
      [8 * MIN, 10 * MIN],
      [11 * MIN, 29 * MIN],
    ])
    expect(localStorage.getItem(LIVE_KEY)).toBeNull()
    expect(JSON.parse(localStorage.getItem(LIVE_DONE_KEY)!)).toHaveLength(1)
  })

  it('a timer started elsewhere is closed by the start, with a toast', async () => {
    const { fake, live, notify } = world()
    const U = fake.addTask({ title: 'P7-U' })
    clock = S - 10 * MIN
    const other = fake.startElsewhere(U.id)
    clock = S
    await live.observe(focus())
    expect(other.endedAt).toBe(S)
    expect(fake.running()?.taskId).toBe('t1')
    expect(notify).toHaveBeenCalledWith('Stopped the timer on P7-U')
  })

  it('a timer started elsewhere during the focus is left running at the end', async () => {
    const { fake, live, notify } = world()
    const U = fake.addTask({ title: 'P7-U' })
    await live.observe(focus())
    clock = S + 3 * MIN
    const u2 = fake.startElsewhere(U.id)
    clock = S + 25 * MIN
    const before = fake.calls.length
    await live.observe(idle)
    expect(fake.log().slice(before)).toEqual(['GET /api/v1/time-entries/running'])
    expect(fake.running()?.id).toBe(u2.id)
    expect(fake.onTask('t1')[0].endedAt).toBe(S + 3 * MIN)
    expect(notify).not.toHaveBeenCalled()
  })

  it('a close that fails is sent again, with its original time, before the next request', async () => {
    const { fake, live } = world()
    await live.observe(focus())
    let failures = 1
    fake.setIntercept((c) => (c.method === 'PATCH' && failures-- > 0 ? { status: 503, body: {} } : undefined))
    clock = S + 5 * MIN
    await live.observe(paused(20 * MIN))
    expect(fake.running()).not.toBeNull()
    expect((JSON.parse(localStorage.getItem(LIVE_KEY)!) as LiveFocus).segments[0]).toMatchObject({ closeAt: S + 5 * MIN, closed: false })
    clock = S + 9 * MIN
    const before = fake.calls.length
    await live.observe(focus({ endsAt: S + 29 * MIN }))
    const id = fake.onTask('t1')[0].id
    expect(fake.log().slice(before)).toEqual([
      'GET /api/v1/time-entries/running',
      `PATCH /api/v1/time-entries/${id}`,
      'GET /api/v1/time-entries/running',
      'POST /api/v1/time-entries',
    ])
    expect(fake.calls[before + 1].body).toEqual({ endedAt: S + 5 * MIN })
    expect(fake.onTask('t1').map((e) => e.endedAt)).toEqual([S + 5 * MIN, null])
  })

  it('a start that fails keeps id null and is not retried', async () => {
    const { fake, live } = world()
    fake.setIntercept((c) => (c.method === 'POST' ? { status: 503, body: {} } : undefined))
    await live.observe(focus())
    fake.setIntercept(null)
    expect((JSON.parse(localStorage.getItem(LIVE_KEY)!) as LiveFocus).segments).toEqual([
      { n: 1, key: `hupo-tl-${S}-1`, id: null, closeAt: null, closed: false },
    ])
    const before = fake.calls.length
    await live.observe(focus())
    clock = S + 25 * MIN
    await live.observe(idle)
    expect(fake.calls.length).toBe(before)
    expect(fake.live()).toHaveLength(0)
  })

  it('a bare focus runs on "Focus (no task)"', async () => {
    const { fake, live } = world()
    await live.observe(focus({ task: null }))
    const host = [...fake.tasks.values()].find((t) => t.title === 'Focus (no task)')!
    expect(host.start).toBe('someday')
    expect(fake.running()?.taskId).toBe(host.id)
    expect(JSON.parse(localStorage.getItem(HOSTS_KEY)!)).toEqual({ focus: host.id })
  })

  describe('crash recovery', () => {
    async function orphan() {
      const w = world()
      await w.live.observe(focus())
      // The app is killed: a fresh controller on the same storage.
      const fresh = createLive({ client: w.client, hosts: w.hosts, notify: vi.fn(), now })
      return { ...w, fresh }
    }

    it('closes the orphan segment at the relaunch time', async () => {
      const { fake, fresh } = await orphan()
      clock = S + 7 * MIN
      await fresh.observe(idle)
      expect(fake.onTask('t1')[0].endedAt).toBe(S + 7 * MIN)
      expect(fake.running()).toBeNull()
      expect(localStorage.getItem(LIVE_KEY)).toBeNull()
    })

    it('never after the planned end', async () => {
      const { fake, fresh } = await orphan()
      clock = S + 90 * MIN
      await fresh.observe(idle)
      expect(fake.onTask('t1')[0].endedAt).toBe(S + 25 * MIN)
    })

    it('only while the segment is running as ours', async () => {
      const { fake, fresh } = await orphan()
      const U = fake.addTask({ title: 'P7-U' })
      clock = S + 4 * MIN
      const u = fake.startElsewhere(U.id)
      clock = S + 7 * MIN
      const before = fake.calls.length
      await fresh.observe(idle)
      expect(fake.log().slice(before)).toEqual(['GET /api/v1/time-entries/running'])
      expect(fake.onTask('t1')[0].endedAt).toBe(S + 4 * MIN)
      expect(fake.running()?.id).toBe(u.id)
    })

    it('a new focus in the shell closes the old one first', async () => {
      const { fake, fresh } = await orphan()
      clock = S + 40 * MIN
      await fresh.observe(focus({ startedAt: S + 40 * MIN, endsAt: S + 65 * MIN }))
      const spans = fake.onTask('t1').map((e) => [e.startedAt - S, e.endedAt === null ? null : e.endedAt - S])
      expect(spans).toEqual([
        [0, 25 * MIN],
        [40 * MIN, null],
      ])
    })
  })

  it('closeFor: no entry needed when a segment has an id; closes at the row’s end', async () => {
    const { fake, live } = world()
    await live.observe(focus())
    // The web view missed the end; the drain sees the ledger row first.
    clock = S + 30 * MIN
    expect(await live.closeFor(S, S + 25 * MIN)).toBe(true)
    expect(fake.onTask('t1')[0].endedAt).toBe(S + 25 * MIN)
    expect(await live.closeFor(S + 1, S + 2)).toBe(false)
  })
})
