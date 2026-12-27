// The first exchange loads ./strayAppends on demand. A slow load must not end a test's wait early.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const LOAD_MS = 300
const slow = vi.hoisted(() => ({ loaded: false, setTimeout: globalThis.setTimeout }))
vi.mock('./strayAppends', async (orig) => {
  await new Promise<void>((r) => slow.setTimeout(r, LOAD_MS))
  slow.loaded = true
  return orig()
})
vi.mock('../api', async (orig) => ({
  ...(await orig<typeof import('../api')>()),
  api: {
    sync: async (_device: string, _cursor: number, ops: unknown[]) =>
      ({ applied: ops.length, ops: [], cursor: 5, hasMore: false, serverTime: Date.now() }),
    calendarEvents: async () => ({ events: [], subscriptions: [] }),
    listNotifications: async () => ({ notifications: [], unread: 0 }),
  },
}))

import { until } from '../../test/hupoUntil'
import { useDatabase } from '../db'
import { createTask, resetDeviceId } from '../ops'
import { startSync, stopSync, syncSnapshot } from '../sync'

class QuietEventSource {
  static opened = false
  constructor() {
    QuietEventSource.opened = true
  }
  addEventListener() {}
  close() {}
}

beforeEach(() => {
  useDatabase(`first-exchange-${Date.now()}`)
  resetDeviceId()
  vi.stubGlobal('EventSource', QuietEventSource)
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

it('waits for the first exchange while its code loads slowly', async () => {
  await createTask({ title: 'Write the report' })
  startSync()
  await until(() => QuietEventSource.opened, 'the stream')
  await vi.advanceTimersByTimeAsync(0)
  expect(slow.loaded).toBe(false)
  await until(() => syncSnapshot().lastSyncedAt !== null, 'the first exchange')
  expect(slow.loaded).toBe(true)
  expect(syncSnapshot().pending).toBe(0)
})

it('still gives up on something that never happens', async () => {
  await expect(until(() => false, 'nothing', 20)).rejects.toThrow('timed out waiting for nothing')
})
