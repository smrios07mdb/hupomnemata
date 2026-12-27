// @vitest-environment happy-dom
// What the next start does with a title whose write a closing page cut off (OpenSpec change
// save-title-on-leave): a rename from another device, an edit cut off between its steps, and
// two edits under way at once. The writes and the sync loop are real; only the server is made up.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { commitTitleEdit } from '../../app/titleEdit'
import { waitFor } from '../../ui/test-utils'
import { db, useDatabase } from '../db'
import { uuid } from '../ids'
import type { EditPlan } from '../nlp/edit'
import * as ops from '../ops'
import { stopSync, startSync } from '../sync'
import type { Op, Task } from '../types'
import * as undoActions from '../undoActions'
import { REPLAY_WAIT, saveNotedTitles, UNSAVED_TITLES_KEY } from './titleJournal'

const server = vi.hoisted(() => ({ ops: [] as unknown[] }))
vi.mock('../api', async (orig) => ({
  ...(await orig<typeof import('../api')>()),
  api: {
    sync: async () => ({ applied: 0, ops: server.ops.splice(0), cursor: 5, hasMore: false, serverTime: Date.now() }),
    calendarEvents: async () => ({ events: [], subscriptions: [] }),
    calendarFeedsSwitch: { get: async () => ({ enabled: true }) },
    calendarSyncSwitch: { get: async () => ({ enabled: false }) },
    listNotifications: async () => ({ notifications: [], unread: 0 }),
  },
}))

const wait = REPLAY_WAIT.ms
let n = 0
beforeEach(() => {
  localStorage.clear()
  useDatabase(`hupo-title-replay-${Date.now()}-${n++}`)
  ops.resetDeviceId()
  server.ops = []
  vi.stubGlobal('EventSource', class { addEventListener() {} removeEventListener() {} close() {} })
  vi.stubGlobal('fetch', async () => new Response('{}', { status: 404 }))
})
afterEach(() => {
  stopSync()
  REPLAY_WAIT.ms = wait
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const offline = () => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
const start = () => saveNotedTitles(() => import('../../app/titleEdit'))
const task = async (id: string) => (await db.tasks.get(id)) as Task
const plan = (patch: EditPlan['patch']): EditPlan => ({ patch, labels: [], reminders: [] })
const noted = () => localStorage.getItem(UNSAVED_TITLES_KEY)
const never = () => new Promise<never>(() => {})

/** An edit whose page dies when it reaches the spied step: that step never ends, so the note stays. */
async function cutOff(id: string, edit: EditPlan, step: { mock: { calls: unknown[] }; mockImplementationOnce: (f: () => Promise<never>) => unknown; mockRestore: () => void }) {
  step.mockImplementationOnce(never)
  void commitTitleEdit(await task(id), edit, [])
  await waitFor(() => step.mock.calls.length > 0, 'the step to be reached')
  step.mockRestore()
}

/** A rename made on another device at `ts`, waiting on the server. */
const renamedElsewhere = (id: string, title: string, ts: number) => {
  server.ops = [{ id: uuid(), entity: 'task', entityId: id, field: 'title', value: title, ts, device: 'mac' } satisfies Op]
}
/** The phone is opened again a minute later. */
const aMinuteLater = () => {
  const now = Date.now.bind(Date)
  vi.spyOn(Date, 'now').mockImplementation(() => now() + 60_000)
}

describe('a rename that reaches the device after the start', () => {
  async function typedThenClosed() {
    const id = await ops.createTask({ title: 'Order the tiles' })
    await cutOff(id, plan({ title: 'Order the grey tiles' }), vi.spyOn(undoActions, 'titleUndoable'))
    return { id, typedAt: Date.now() }
  }

  it('stays when it was made after the title was typed', async () => {
    const { id, typedAt } = await typedThenClosed()
    renamedElsewhere(id, 'Order the slate', typedAt + 5)
    aMinuteLater()
    const replay = start()
    startSync()
    await replay
    await waitFor(async () => (await task(id)).title === 'Order the slate', 'the rename to arrive')
    expect((await task(id)).title).toBe('Order the slate')
    expect(noted()).toBeNull()
  })

  it('is replaced by the typed title when it was made before', async () => {
    const { id, typedAt } = await typedThenClosed()
    renamedElsewhere(id, 'Order the slate', typedAt - 10_000)
    aMinuteLater()
    const replay = start()
    startSync()
    await replay
    expect((await task(id)).title).toBe('Order the grey tiles')
  })

  it('is not waited for offline', async () => {
    const { id } = await typedThenClosed()
    offline()
    REPLAY_WAIT.ms = 3_600_000
    await start()
    expect((await task(id)).title).toBe('Order the grey tiles')
  })

  it('is waited for only so long when no sync gets through', async () => {
    const { id } = await typedThenClosed()
    REPLAY_WAIT.ms = 20
    await start()
    expect((await task(id)).title).toBe('Order the grey tiles')
  })
})

describe('an edit cut off between its steps', () => {
  beforeEach(() => { offline() })

  it('writes the title after the project move was done', async () => {
    const home = await ops.createProject({ name: 'Home' })
    const id = await ops.createTask({ title: 'Order the tiles' })
    await cutOff(id, plan({ title: 'Order the grey tiles', project_id: home }), vi.spyOn(undoActions, 'titleEditUndoable'))
    expect((await task(id)).project_id).toBe(home)
    await start()
    expect(await task(id)).toMatchObject({ title: 'Order the grey tiles', project_id: home })
    expect(noted()).toBeNull()
  })

  it('writes the title to the copy a move across sharing made', async () => {
    await db.meta.put({ key: 'userId', value: 'u-me' })
    const home = await ops.createProject({ name: 'Home' })
    await db.memberships.put({ projectId: home, role: 'owner', ownerId: 'u-me', members: [{ userId: 'u-ana', name: 'Ana', email: 'ana@example.com' }] } as never)
    const id = await ops.createTask({ title: 'Order the tiles' })
    await cutOff(id, plan({ title: 'Order the grey tiles', project_id: home }), vi.spyOn(undoActions, 'titleEditUndoable'))
    expect((await task(id)).deleted_at).not.toBeNull()
    await start()
    const live = (await db.tasks.toArray()).filter((tk) => !tk.deleted_at)
    expect(live).toMatchObject([{ title: 'Order the grey tiles', project_id: home }])
  })

  it('writes the repeat rule after the title was done', async () => {
    const id = await ops.createTask({ title: 'Water the plants' })
    await cutOff(id, plan({ title: 'Water the ferns', recurrence: 'every week' }), vi.spyOn(ops, 'setRecurrence'))
    expect((await task(id)).title).toBe('Water the ferns')
    await start()
    expect((await task(id)).recurrence).toBe('every week')
    expect((await db.outbox.toArray()).filter((o) => o.entityId === id && o.value === 'Water the ferns')).toHaveLength(1)
    expect(noted()).toBeNull()
  })
})

describe('a second edit of a title while the first is being written', () => {
  beforeEach(() => { offline() })

  /** Both writes under way: the first ends when released, the second never. */
  async function twoEdits() {
    const id = await ops.createTask({ title: 'Order the tiles' })
    const real = undoActions.titleUndoable
    let release = () => {}
    const spy = vi.spyOn(undoActions, 'titleUndoable')
      .mockImplementationOnce(async (taskId, title) => { await new Promise<void>((r) => { release = r }); return real(taskId, title) })
      .mockImplementationOnce(never)
    const first = commitTitleEdit(await task(id), plan({ title: 'Order the grey tiles' }), [])
    void commitTitleEdit(await task(id), plan({ title: 'Order the blue tiles' }), [])
    await waitFor(() => spy.mock.calls.length === 2, 'both writes')
    return { id, spy, finishFirst: async () => { release(); await first } }
  }

  it('is kept when the first one finishes', async () => {
    const { id, spy, finishFirst } = await twoEdits()
    aMinuteLater()
    await finishFirst()
    spy.mockRestore()
    await start()
    expect((await task(id)).title).toBe('Order the blue tiles')
    expect(noted()).toBeNull()
  })

  it('is written last when neither finished', async () => {
    const { id, spy } = await twoEdits()
    spy.mockRestore()
    await start()
    expect((await task(id)).title).toBe('Order the blue tiles')
    expect(noted()).toBeNull()
  })
})
