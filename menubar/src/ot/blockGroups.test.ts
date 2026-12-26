import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  GROUPS_CACHE_KEY,
  clearCachedGroups,
  createGroup,
  createGroupsStore,
  deleteGroup,
  fromServer,
  isoDay,
  jsDay,
  listGroups,
  newGroupKey,
  patchGroup,
  readCachedGroups,
  toServer,
  type ServerGroup,
} from './blockGroups'
import { createClient } from './client'
import { fakeServer } from './fakeServer'

const S = 'https://hupomnemata.fly.dev'

const server = (over: Partial<ServerGroup> = {}): ServerGroup => ({
  id: 'g1',
  name: 'News',
  domains: ['example.com'],
  enabled: true,
  blockInFocus: true,
  blockOnSchedule: false,
  dailyLimitOn: false,
  scheduleDays: [1, 2, 3, 4, 5],
  scheduleFrom: '09:00',
  scheduleTo: '17:00',
  dailyLimitMinutes: 30,
  position: 1,
  createdAt: 1_765_000_000_000,
  updatedAt: 1_765_000_000_000,
  ...over,
})

describe('block groups over REST (Hupomnemata P8)', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => vi.restoreAllMocks())

  it('maps ISO weekdays to JS days at this one boundary, 7 ↔ 0', () => {
    expect([1, 2, 3, 4, 5, 6, 7].map(jsDay)).toEqual([1, 2, 3, 4, 5, 6, 0])
    expect([0, 1, 6].map(isoDay)).toEqual([7, 1, 6])
    const g = fromServer(server({ scheduleDays: [6, 7], position: 4 }), 'u1')
    expect(g.scheduleDays).toEqual([0, 6])
    expect(g.sortOrder).toBe(4)
    expect(g.userId).toBe('u1')
    expect(toServer({ scheduleDays: [0, 6] }).scheduleDays).toEqual([6, 7])
    expect(toServer({ enabled: false })).toEqual({ enabled: false })
  })

  it('lists, creates with the key, patches and deletes on the block-groups routes', async () => {
    const { calls, fetchImpl } = fakeServer((c) => {
      if (c.method === 'GET') return { body: { blockGroups: [server()] } }
      if (c.method === 'POST') return { status: 201, body: server({ id: 'g2', name: 'Social' }) }
      if (c.method === 'PATCH') return { body: server({ enabled: false }) }
      return { status: 204 }
    })
    const c = createClient(S, 'tok', fetchImpl)
    expect((await listGroups(c, 'u1')).map((g) => g.name)).toEqual(['News'])
    const key = newGroupKey()
    expect(key).toMatch(/^hupo-bg-[0-9a-f-]{36}$/)
    expect((await createGroup(c, 'u1', { name: 'Social', scheduleDays: [0] }, key)).id).toBe('g2')
    expect((await patchGroup(c, 'u1', 'g1', { enabled: false })).enabled).toBe(false)
    await deleteGroup(c, 'g1')
    expect(calls.map((x) => `${x.method} ${x.path}`)).toEqual([
      'GET /api/v1/block-groups',
      'POST /api/v1/block-groups',
      'PATCH /api/v1/block-groups/g1',
      'DELETE /api/v1/block-groups/g1',
    ])
    expect(calls[1].headers['Idempotency-Key']).toBe(key)
    expect(calls[1].body).toEqual({ name: 'Social', scheduleDays: [7] })
    expect(calls[2].body).toEqual({ enabled: false })
  })

  it('caches each read with its owner and answers the cache when the server fails', async () => {
    let fail = false
    const { calls, fetchImpl } = fakeServer((c) => {
      if (c.path === '/api/v1/me') return { body: { id: 'u1' } }
      if (fail) return { status: 503, body: { error: { code: 'unavailable', message: 'down' } } }
      return { body: { blockGroups: [server()] } }
    })
    const c = createClient(S, 'tok', fetchImpl)
    const store = createGroupsStore(c, async () => (await c.get<{ id: string }>('/api/v1/me')).id)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await store.read()).map((g) => g.id)).toEqual(['g1'])
    const cached = JSON.parse(localStorage.getItem(GROUPS_CACHE_KEY)!)
    expect(cached.owner).toBe('u1')
    expect(typeof cached.readAt).toBe('number')
    fail = true
    expect((await store.read()).map((g) => g.id)).toEqual(['g1'])
    expect(store.cached().map((g) => g.id)).toEqual(['g1'])
    // /me is read once per store.
    expect(calls.filter((x) => x.path === '/api/v1/me')).toHaveLength(1)
  })

  it('answers the last list when offline at launch, before /me answers', async () => {
    localStorage.setItem(
      GROUPS_CACHE_KEY,
      JSON.stringify({ readAt: 1, owner: 'u1', groups: [fromServer(server(), 'u1')] }),
    )
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('offline')
    }) as unknown as typeof fetch
    const c = createClient(S, 'tok', fetchImpl)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const store = createGroupsStore(c, async () => (await c.get<{ id: string }>('/api/v1/me')).id)
    expect((await store.read()).map((g) => g.id)).toEqual(['g1'])
  })

  it('a 401 is thrown, not answered from the cache', async () => {
    const { fetchImpl } = fakeServer((c) =>
      c.path === '/api/v1/me'
        ? { body: { id: 'u1' } }
        : { status: 401, body: { error: { code: 'unauthorized', message: 'no' } } },
    )
    const c = createClient(S, 'tok', fetchImpl)
    const store = createGroupsStore(c, async () => 'u1')
    await expect(store.read()).rejects.toMatchObject({ status: 401 })
  })

  it("another account's cache is cleared before this account reads", async () => {
    localStorage.setItem(
      GROUPS_CACHE_KEY,
      JSON.stringify({ readAt: 1, owner: 'old', groups: [fromServer(server(), 'old')] }),
    )
    expect(readCachedGroups('u2')).toEqual([])
    const { fetchImpl } = fakeServer(() => ({ status: 503, body: { error: { code: 'x', message: 'x' } } }))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const store = createGroupsStore(createClient(S, 'tok', fetchImpl), async () => 'u2')
    expect(await store.read()).toEqual([])
    expect(localStorage.getItem(GROUPS_CACHE_KEY)).toBeNull()
    clearCachedGroups()
  })

  it('sign-out (clearAccountData) clears the cached list', async () => {
    const { clearAccountData } = await import('./prefs')
    localStorage.setItem(GROUPS_CACHE_KEY, JSON.stringify({ readAt: 1, owner: 'u1', groups: [] }))
    clearAccountData()
    expect(localStorage.getItem(GROUPS_CACHE_KEY)).toBeNull()
  })

  it('shares one read between callers', async () => {
    let n = 0
    const { fetchImpl } = fakeServer(async () => {
      n++
      await new Promise((r) => setTimeout(r, 5))
      return { body: { blockGroups: [] } }
    })
    const store = createGroupsStore(createClient(S, 'tok', fetchImpl), async () => 'u1')
    await Promise.all([store.read(), store.read(), store.read()])
    expect(n).toBe(1)
  })
})

describe('buildConfig parity (P8)', () => {
  it('a server list gives the same rules as the old dashboard shape', async () => {
    const { buildConfig } = await import('../blocker')
    // The old dashboard's row (JS days, string times) and the server's answer
    // for the same group.
    const old = {
      id: 'g1',
      userId: 'u1',
      name: 'Social',
      domains: ['x.com', 'www.reddit.com'],
      enabled: true,
      blockInFocus: true,
      blockOnSchedule: true,
      scheduleDays: [0, 1, 6],
      scheduleFrom: '22:00',
      scheduleTo: '07:00',
      dailyLimitOn: true,
      dailyLimitMinutes: 20,
      sortOrder: 3,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    }
    const fromApi = fromServer(
      server({
        id: 'g1',
        name: 'Social',
        domains: ['x.com', 'www.reddit.com'],
        blockOnSchedule: true,
        scheduleDays: [1, 6, 7],
        scheduleFrom: '22:00',
        scheduleTo: '07:00',
        dailyLimitOn: true,
        dailyLimitMinutes: 20,
        position: 3,
      }),
      'u1',
    )
    const now = new Date(2026, 11, 13, 23, 30)
    expect(buildConfig(true, [fromApi], now)).toEqual(buildConfig(true, [old], now))
  })
})
