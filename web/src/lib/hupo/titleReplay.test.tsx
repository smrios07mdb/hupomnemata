// @vitest-environment happy-dom
// What the next start does with a title whose write a closing page cut off (OpenSpec change
// save-title-on-leave): a rename from another device and an edit cut off between its steps.
// The writes and the sync loop are real; only the server is made up.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { commitTitleEdit } from '../../app/titleEdit'
import { waitFor } from '../../ui/test-utils'
import { db, useDatabase } from '../db'
import { uuid } from '../ids'
import { createLabel } from '../labels'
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
async function cutOff(id: string, edit: EditPlan, step: { mock: { calls: unknown[] }; mockImplementationOnce: (f: () => never) => unknown; mockRestore: () => void }) {
  step.mockImplementationOnce(never as () => never)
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

  /** A project whose tasks a move copies, because someone else is in it. */
  async function sharedProject() {
    await db.meta.put({ key: 'userId', value: 'u-me' })
    const id = await ops.createProject({ name: 'Home' })
    await db.memberships.put({ projectId: id, role: 'owner', ownerId: 'u-me', members: [{ userId: 'u-ana', name: 'Ana', email: 'ana@example.com' }] } as never)
    return id
  }
  const live = async () => (await db.tasks.toArray()).filter((tk) => !tk.deleted_at)

  // Where the page dies: at the next step, or once a write is in the database but the call
  // that made it has not returned (it still records the undo step).
  const moments = {
    'before the next write': () => vi.spyOn(undoActions, 'titleEditUndoable'),
    'as soon as the move is saved': () => vi.spyOn(db.assistantUndo, 'put'),
  }

  describe.each(Object.entries(moments))('closed %s', (_, step) => {
    it('writes the title after the project move', async () => {
      const home = await ops.createProject({ name: 'Home' })
      const id = await ops.createTask({ title: 'Order the tiles' })
      await cutOff(id, plan({ title: 'Order the grey tiles', project_id: home }), step())
      expect(await task(id)).toMatchObject({ title: 'Order the tiles', project_id: home })
      await start()
      expect(await task(id)).toMatchObject({ title: 'Order the grey tiles', project_id: home })
      expect(noted()).toBeNull()
    })

    it('writes the title to the copy a move across sharing made', async () => {
      const home = await sharedProject()
      const id = await ops.createTask({ title: 'Order the tiles' })
      await ops.createTask({ title: 'Order the tiles', parent_id: id })
      await cutOff(id, plan({ title: 'Order the grey tiles', project_id: home }), step())
      expect((await task(id)).deleted_at).not.toBeNull()
      await start()
      expect((await live()).filter((tk) => !tk.parent_id)).toMatchObject([{ title: 'Order the grey tiles', project_id: home }])
      expect((await live()).filter((tk) => tk.parent_id)).toMatchObject([{ title: 'Order the tiles' }])
      expect(noted()).toBeNull()
    })
  })

  it('writes the repeat rule on the copy a move across sharing made', async () => {
    const home = await sharedProject()
    const id = await ops.createTask({ title: 'Water the plants' })
    await cutOff(id, plan({ title: 'Water the ferns', recurrence: 'every week', project_id: home }), vi.spyOn(ops, 'setRecurrence'))
    await start()
    expect(await live()).toMatchObject([{ title: 'Water the ferns', recurrence: 'every week', project_id: home }])
    expect(noted()).toBeNull()
  })

  it.each([
    ['before the repeat rule', () => vi.spyOn(ops, 'setRecurrence')],
    ['as soon as the title is saved', () => vi.spyOn(db.assistantUndo, 'put')],
  ])('writes the repeat rule when closed %s', async (_, step) => {
    const id = await ops.createTask({ title: 'Water the plants' })
    await cutOff(id, plan({ title: 'Water the ferns', recurrence: 'every week' }), step())
    expect(await task(id)).toMatchObject({ title: 'Water the ferns', recurrence: null })
    await start()
    expect((await task(id)).recurrence).toBe('every week')
    expect((await db.outbox.toArray()).filter((o) => o.entityId === id && o.value === 'Water the ferns')).toHaveLength(1)
    expect(noted()).toBeNull()
  })

  it('writes a label and a reminder once, then the repeat rule', async () => {
    const id = await ops.createTask({ title: 'Water the plants' })
    const edit: EditPlan = { patch: { title: 'Water the ferns', recurrence: 'every week' }, labels: ['garden'], reminders: [{ kind: 'offset', minutes: 30 }] }
    await cutOff(id, edit, vi.spyOn(ops, 'setRecurrence'))
    expect(await db.reminders.where('task_id').equals(id).toArray()).toHaveLength(1)
    await start()
    expect((await task(id)).recurrence).toBe('every week')
    expect((await task(id)).labels).toHaveLength(1)
    expect(await db.reminders.where('task_id').equals(id).toArray()).toHaveLength(1)
  })

  it.each([
    ['before the repeat rule', 'every week', () => vi.spyOn(ops, 'setRecurrence')],
    ['as soon as the title is saved', undefined, () => vi.spyOn(db.assistantUndo, 'put')],
  ] as const)('adds one reminder when the task had the typed label, closed %s', async (_, recurrence, step) => {
    const garden = await createLabel({ name: 'garden' })
    const id = await ops.createTask({ title: 'Water the plants', labels: [garden] })
    const edit: EditPlan = { patch: { title: 'Water the ferns', ...(recurrence ? { recurrence } : {}) }, labels: ['garden'], reminders: [{ kind: 'offset', minutes: 30 }] }
    await cutOff(id, edit, step())
    expect(await db.reminders.where('task_id').equals(id).toArray()).toHaveLength(1)
    await start()
    expect(await db.reminders.where('task_id').equals(id).toArray()).toHaveLength(1)
    expect((await db.outbox.toArray()).filter((o) => o.entityId === id && o.value === 'Water the ferns')).toHaveLength(1)
    expect(await task(id)).toMatchObject({ title: 'Water the ferns', labels: [garden], recurrence: recurrence ?? null })
    expect(noted()).toBeNull()
  })

  it('keeps a newer title made after a move', async () => {
    const home = await ops.createProject({ name: 'Home' })
    const id = await ops.createTask({ title: 'Order the tiles' })
    await cutOff(id, plan({ title: 'Order the grey tiles', project_id: home }), vi.spyOn(undoActions, 'titleEditUndoable'))
    await ops.updateTask(id, { title: 'Order the slate' })
    await start()
    expect((await task(id)).title).toBe('Order the slate')
    expect(noted()).toBeNull()
  })
})

describe('a note the build before made', () => {
  beforeEach(() => { offline() })

  const old = (id: string) => localStorage.setItem(UNSAVED_TITLES_KEY, JSON.stringify([
    { id, plan: plan({ title: 'Order the grey tiles' }), was: JSON.stringify(['Order the tiles']) },
  ]))

  it('is written while the task is as it was', async () => {
    const id = await ops.createTask({ title: 'Order the tiles' })
    old(id)
    await start()
    expect((await task(id)).title).toBe('Order the grey tiles')
    expect(noted()).toBeNull()
  })

  it('is dropped once the task was renamed', async () => {
    const id = await ops.createTask({ title: 'Order the slate' })
    old(id)
    await start()
    expect((await task(id)).title).toBe('Order the slate')
    expect(noted()).toBeNull()
  })
})
