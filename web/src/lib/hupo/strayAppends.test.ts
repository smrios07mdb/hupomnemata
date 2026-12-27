// Fork (hupo-note-writes): a sealed line an older app stored is opened and merged by the real
// sync loop, and waits, unread, while the key is missing.
import { beforeEach, expect, it, vi } from 'vitest'
import type { KeyRecord } from '../crypto'
import type { Op, Project } from '../types'

const { server } = vi.hoisted(() => ({ server: { log: [] as (Op & { seq: number })[], record: null as KeyRecord | null } }))

vi.mock('../api', () => ({
  ApiError: class extends Error {},
  api: {
    sync: async (device: string, cursor: number, ops: Op[]) => {
      for (const op of ops) if (!server.log.some((o) => o.id === op.id)) server.log.push({ ...structuredClone(op), seq: server.log.length + 1 })
      return { applied: ops.length, ops: server.log.filter((o) => o.seq > cursor && o.device !== device), cursor: server.log.length, hasMore: false, serverTime: Date.now(), rejected: [] }
    },
    encryptionKeys: async () => ({ keys: structuredClone(server.record) }),
    putEncryptionKeys: async (r: KeyRecord) => {
      server.record = { ...r, createdAt: 1, updatedAt: 1 }
      return { keys: structuredClone(server.record) }
    },
    listNotifications: async () => ({ notifications: [], unread: 0 }),
  },
}))

import { isEnvelope, ITERATION_LIMITS } from '../crypto'
import { db, useDatabase } from '../db'
import { currentKey, enableEncryption, loadEncryptionState, lock, unlock } from '../e2ee'
import { sealText } from '../e2eeEnvelope'
import { applyOps, mutateMany, planProject, resetDeviceId } from '../ops'
import { syncNow } from '../sync'
import { foldStrayAppends } from './strayAppends'

const PASS = 'correct horse battery staple'
ITERATION_LIMITS.min = 1000
let run = 0

beforeEach(async () => {
  server.log = []
  server.record = null
  useDatabase(`stray-appends-${++run}`)
  resetDeviceId()
  await loadEncryptionState()
})

const row = async (id: string) => (await db.projects.get(id)) as Project & Record<string, unknown>

/** A project with a sealed line under the plain key an older app keeps it by. */
async function strayLine(): Promise<string> {
  await enableEncryption(PASS, { iterations: 1000 })
  const { id, change } = await planProject({ name: 'Fence' })
  await mutateMany([change])
  await applyOps([{ id: 'd', entity: 'project', entityId: id, field: 'description', value: 'Plan.', ts: Date.now(), device: 'other' }])
  const ts = Date.now()
  const sealed = await sealText((await currentKey())!, 'project', id, 'appends.x1', 'added line', ts)
  const p = await row(id)
  await db.projects.put({ ...p, 'appends.x1': sealed, _clock: { ...p._clock, 'appends.x1': { ts, device: 'agent:t1' } } } as Project)
  return id
}

it('is merged on the next sync', async () => {
  const id = await strayLine()
  await syncNow()
  const p = await row(id)
  expect(p.description).toBe('Plan.\n\nadded line')
  expect(p['appends.x1']).toBeUndefined()
  expect(server.log.filter((o) => o.entityId === id && o.field === 'description').every((o) => isEnvelope(o.value))).toBe(true)
})

it('waits for the key', async () => {
  const id = await strayLine()
  await lock()
  await foldStrayAppends()
  expect((await row(id)).description).toBe('Plan.')
  expect(isEnvelope((await row(id))['appends.x1'])).toBe(true)
  await unlock(PASS, 'passphrase')
  await foldStrayAppends()
  expect((await row(id)).description).toBe('Plan.\n\nadded line')
})
