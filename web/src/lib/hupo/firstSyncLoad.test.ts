// A new device's first exchange must not wait for ./pastKinds: its full copy has
// every kind (OpenSpec change sync-keeps-every-change).
import { expect, it, vi } from 'vitest'

const load = vi.hoisted(() => ({ count: 0 }))
vi.mock('./pastKinds', async (orig) => {
  load.count++
  return orig()
})
vi.mock('../api', async (orig) => ({
  ...(await orig<typeof import('../api')>()),
  api: {
    sync: async () => ({ applied: 0, ops: [], cursor: 5, hasMore: false, serverTime: Date.now() }),
    listNotifications: async () => ({ notifications: [], unread: 0 }),
  },
}))

import { getMeta, setMeta, useDatabase } from '../db'
import { resetDeviceId } from '../ops'
import { syncNow } from '../sync'
import { ENTITIES } from '../types'

it('loads the catch-up only for a device that misses a kind', async () => {
  useDatabase(`first-load-${Date.now()}`)
  resetDeviceId()
  await syncNow()
  await syncNow()
  expect(await getMeta('cursor', 0)).toBe(5)
  expect(await getMeta('knownKinds', null)).toEqual([...ENTITIES])
  expect(load.count).toBe(0)
  await setMeta('knownKinds', ENTITIES.filter((e) => e !== 'goal'))
  await syncNow()
  expect(load.count).toBe(1)
})
