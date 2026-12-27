// OpenSpec change sync-keeps-every-change: comments over the server's limit wait
// on the device, and an updated app fetches the kinds it did not know. The server
// here is a small stand-in with the real rules: an op log, 60 new comments per
// minute, and a comment's later ops refused while the comment is unknown.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Op, Rejection } from '../types'

const MINUTE = 60_000
const server = {
  log: [] as Op[], ids: new Set<string>(), comments: [] as string[], windowStart: -Infinity, count: 0,
  knowsPastKinds: true, pageSize: 1000, asked: [] as unknown[], cursors: [] as number[], loseAnswer: false, uploads: [] as string[],
}

function allowComment(): boolean {
  if (Date.now() - server.windowStart > MINUTE) { server.windowStart = Date.now(); server.count = 0 }
  return ++server.count <= 60
}

function put(op: Op): void {
  server.ids.add(op.id)
  server.log.push({ ...op, seq: server.log.length + 1 })
}

const sync = vi.fn(async (...args: unknown[]) => {
  const [device, cursor, ops, , , , , past] = args as [string, number, Op[], number, number, unknown, boolean, { kinds: string[]; after: number } | undefined]
  server.asked.push(past)
  server.cursors.push(cursor)
  const rejected: Rejection[] = []
  const verdict = new Map<string, string>()
  const inBatch = new Set(ops.filter((o) => o.entity === 'comment' && o.field === 'author_id').map((o) => o.entityId))
  for (const op of ops) {
    if (server.ids.has(op.id)) continue
    let reason = ''
    if (op.entity === 'comment' && !server.comments.includes(op.entityId)) {
      if (!verdict.has(op.entityId)) verdict.set(op.entityId, !inBatch.has(op.entityId) ? 'forbidden' : allowComment() ? '' : 'rate_limited')
      reason = verdict.get(op.entityId)!
    }
    if (op.entity === 'attachment' && op.field === 'comment_id' && !server.comments.includes(op.value as string) && !inBatch.has(op.value as string)) reason = 'forbidden'
    if (reason) rejected.push({ id: op.id, reason })
    else put(op)
  }
  for (const [id, reason] of verdict) if (!reason) server.comments.push(id)
  if (server.loseAnswer) { server.loseAnswer = false; throw new Error('answer lost') }
  const res: Record<string, unknown> = {
    applied: 0, ops: server.log.filter((o) => o.seq! > cursor && o.device !== device), cursor: server.log.length, hasMore: false, serverTime: Date.now(), rejected,
  }
  if (past && server.knowsPastKinds) {
    const all = server.log.filter((o) => past.kinds.includes(o.entity) && o.seq! > past.after && o.seq! <= cursor)
    const page = all.slice(0, server.pageSize)
    res.pastKinds = { ops: page, after: page.at(-1)?.seq ?? past.after, more: all.length > page.length }
  }
  return res
})
vi.mock('../api', async (orig) => ({
  ...(await orig<typeof import('../api')>()),
  api: {
    sync: (...a: unknown[]) => sync(...a),
    calendarEvents: async () => ({ events: [], subscriptions: [] }),
    calendarFeedsSwitch: { get: async () => ({ enabled: true }) },
    calendarSyncSwitch: { get: async () => ({ enabled: false }) },
    listNotifications: async () => ({ notifications: [], unread: 0 }),
    me: async () => ({}),
    uploadAttachment: async (id: string) => {
      server.uploads.push(id)
      return { status: server.log.some((o) => o.entity === 'attachment' && o.entityId === id) ? 204 : 404 }
    },
  },
}))

import { clearLocalData, db, getMeta, setMeta, useDatabase } from '../db'
import { heldCount } from '../limits'
import { applyOps, mutate, mutateMany, resetDeviceId } from '../ops'
import { startSync, stopSync, syncNow, syncSnapshot } from '../sync'
import { ENTITIES } from '../types'

const { setImmediate: nextTask } = globalThis as unknown as { setImmediate: (fn: () => void) => void }
const settle = async (rounds = 60) => { for (let i = 0; i < rounds; i++) await new Promise<void>((r) => nextTask(r)) }
/** Moves the clock and lets the exchange that starts then finish. */
const tick = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); await settle(); await syncNow() }

const c = (i: number) => `c${String(i).padStart(3, '0')}`
const comment = (id: string) => mutate('comment', id, { task_id: 't1', author_id: 'me', body: `Comment ${id}`, parent_id: null, created_at: Date.now() } as never)
const names = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => c(from + i))

let n = 0
beforeEach(() => {
  useDatabase(`keeps-${Date.now()}-${n++}`)
  resetDeviceId()
  Object.assign(server, { log: [], ids: new Set(), comments: [], windowStart: -Infinity, count: 0, knowsPastKinds: true, pageSize: 1000, asked: [], cursors: [], loseAnswer: false, uploads: [] })
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }))
  vi.stubGlobal('navigator', { onLine: true })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] })
})
afterEach(() => {
  stopSync()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('comments over the limit wait on the device', () => {
  const write = async (from: number, to: number) => {
    await mutateMany(names(from, to).map((id) => ({ entity: 'comment' as const, entityId: id, patch: { task_id: 't1', author_id: 'me', body: `Comment ${id}`, parent_id: null, created_at: Date.now() } as never })))
  }

  it('sends 150 comments in three minutes, in order, none dropped or doubled', async () => {
    await write(1, 150)
    startSync()
    await tick(300)
    expect(server.comments).toEqual(names(1, 60))
    expect(await db.comments.count()).toBe(150)
    expect(await heldCount()).toBeGreaterThan(0)
    expect(syncSnapshot()).toMatchObject({ state: 'limited', rejected: null })
    await tick(61_000)
    expect(server.comments).toEqual(names(1, 120))
    await tick(61_000)
    await tick(1_000)
    expect(server.comments).toEqual(names(1, 150))
    expect(new Set(server.log.map((o) => o.id)).size).toBe(server.log.length)
    expect(server.log.filter((o) => o.field === 'body')).toHaveLength(150)
    expect([await heldCount(), await db.outbox.count(), await db.comments.count()]).toEqual([0, 0, 150])
    expect(syncSnapshot()).toMatchObject({ state: 'idle', rejected: null })
  })

  it('keeps a comment written while others wait behind them, and its edit, file and deletion with it', async () => {
    await write(1, 62)
    startSync()
    await tick(300)
    expect(server.comments).toHaveLength(60)
    await comment(c(63))
    await mutate('comment', c(61), { body: 'Edited while waiting' } as never)
    await mutate('attachment', 'a1', { task_id: 't1', comment_id: c(62), author_id: 'me', name: 'plan.pdf' } as never)
    await mutate('comment', c(62), { deleted_at: Date.now() } as never)
    await mutate('task', 't1', { title: 'Not held up' })
    await tick(300)
    expect(server.comments).toHaveLength(60)
    expect(server.log.some((o) => o.entity === 'task')).toBe(true)
    expect(syncSnapshot().rejected).toBeNull()
    // Another exchange within the minute changes nothing.
    await tick(5_000)
    expect(server.comments).toHaveLength(60)
    await tick(61_000)
    expect(server.comments).toEqual(names(1, 63))
    const last = (id: string, field: string) => server.log.filter((o) => o.entityId === id && o.field === field).at(-1)?.value
    expect(last(c(61), 'body')).toBe('Edited while waiting')
    expect(last(c(62), 'deleted_at')).toEqual(expect.any(Number))
    expect(last('a1', 'comment_id')).toBe(c(62))
    expect([await heldCount(), await db.outbox.count(), syncSnapshot().rejected]).toEqual([0, 0, null])
  })

  it('uploads a newer file on a task while the file of a waiting comment waits', async () => {
    const file = async (id: string, comment_id: string | null) => {
      await mutate('attachment', id, { task_id: 't1', comment_id, author_id: 'me', name: `${id}.png`, created_at: Date.now(), uploaded_at: null } as never)
      await db.attachmentBlobs.put({ id, blob: new Blob([id]), name: `${id}.png`, size: 2 })
    }
    await write(1, 61)
    startSync()
    await tick(300)
    await file('on-comment', c(61))
    vi.setSystemTime(Date.now() + 10)
    await file('on-task', null)
    await tick(300)
    await settle()
    expect(server.uploads).toEqual(['on-task'])
    await tick(5_000)
    expect(server.uploads).toEqual(['on-task'])
    await tick(61_000)
    await settle()
    expect(server.uploads).toEqual(['on-task', 'on-comment'])
    expect(await db.attachmentBlobs.count()).toBe(0)
  })

  it('sends the waiting comments once when an answer is lost, and after a restart', async () => {
    await write(1, 100)
    server.loseAnswer = true
    startSync()
    await tick(300)
    stopSync()
    startSync()
    await tick(300)
    expect(server.comments).toEqual(names(1, 60))
    await tick(61_000)
    await tick(1_000)
    expect(server.comments).toEqual(names(1, 100))
    expect(server.log.filter((o) => o.field === 'body')).toHaveLength(100)
  })
})

describe('kinds that are new in an app update', () => {
  const goal = (id: string, title: string) => ['title', 'created_at'].map((field, i): Op => ({ id: `${id}-${field}`, entity: 'goal', entityId: id, field, value: i ? 1 : title, ts: 10 + i, device: 'laptop' }))
  const task = (id: string): Op => ({ id: `${id}-title`, entity: 'task', entityId: id, field: 'title', value: id, ts: 5, device: 'laptop' })
  /** What a device running the app before the update holds: no goals, and a cursor past them. */
  const oldApp = async (known: string[] | null) => {
    ;[task('t1'), ...goal('g1', 'Run 10 km'), task('t2'), ...goal('g2', 'Read 12 books')].forEach(put)
    await applyOps(server.log.filter((o) => o.entity === 'task'))
    await setMeta('cursor', server.log.length)
    if (known) await setMeta('knownKinds', known)
  }
  const withoutGoals = ENTITIES.filter((e) => e !== 'goal')

  it.each([['recorded its kinds', withoutGoals], ['was built before kinds were recorded', null]])('fetches them once when the old app %s', async (_name, known) => {
    await oldApp(known as string[] | null)
    await syncNow()
    expect((await db.goals.toArray()).map((g) => g.title).sort()).toEqual(['Read 12 books', 'Run 10 km'])
    // Not a full reload: the cursor never went back.
    expect(Math.min(...server.cursors)).toBe(6)
    await syncNow()
    expect(server.asked.filter(Boolean)).toHaveLength(1)
    expect(await getMeta('knownKinds', null)).toEqual([...ENTITIES])
  })

  it('goes on page by page, also after a stop, with new changes in between', async () => {
    await oldApp(withoutGoals)
    server.pageSize = 1
    sync.mockImplementationOnce(sync.getMockImplementation()!).mockImplementationOnce(async () => { throw new Error('connection lost') })
    await syncNow()
    expect(await getMeta('pastKindsAfter', null)).toEqual({ kinds: ['goal'], after: 2 })
    goal('g3', 'Learn to swim').forEach(put)
    await syncNow()
    expect((await db.goals.toArray()).map((g) => g.title).sort()).toEqual(['Learn to swim', 'Read 12 books', 'Run 10 km'])
    // It never starts over; g3, which the pull brought too, is read again without harm.
    expect(server.asked.filter(Boolean).map((a) => (a as { after: number }).after)).toEqual([0, 2, 3, 5, 6, 7])
    expect(await getMeta('pastKindsAfter', null)).toBeNull()
  })

  it('a newer change made on this device wins over the past one', async () => {
    await oldApp(withoutGoals)
    await mutate('goal', 'g1', { title: 'Run a marathon' } as never)
    await syncNow()
    expect((await db.goals.get('g1'))?.title).toBe('Run a marathon')
    expect((await db.goals.get('g2'))?.title).toBe('Read 12 books')
  })

  it('syncs with an older server, and catches up once the server can answer', async () => {
    await oldApp(withoutGoals)
    server.knowsPastKinds = false
    await syncNow()
    expect(syncSnapshot().state).toBe('idle')
    server.knowsPastKinds = true
    await syncNow()
    expect(await db.goals.count()).toBe(2)
  })

  it('a new device never asks: its first copy has every kind', async () => {
    await oldApp(null)
    await clearLocalData()
    await syncNow()
    await syncNow()
    expect(await db.goals.count()).toBe(2)
    expect(server.asked.some(Boolean)).toBe(false)
  })
})
