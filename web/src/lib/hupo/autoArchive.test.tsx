// @vitest-environment happy-dom
// The automatic archive never hides an open task (OpenSpec change
// `hupo-archive-open-tasks`): sub-projects count, it waits for a good sync, and
// Undo brings back what it took. The prompt and the sync loop are real; only the
// server is made up.
import 'fake-indexeddb/auto'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ArchivePrompt } from '../../app/ArchivePrompt'
import { click, render, waitFor } from '../../ui/test-utils'
import { archiveCandidates, AUTO_ARCHIVE_LAST_RUN_KEY, projectFinishedBy } from '../archive'
import { db, getMeta, useDatabase } from '../db'
import { archiveProject, createProject, createTask, resetDeviceId, setTaskCompleted } from '../ops'
import { stopSync, startSync, syncNow, syncSnapshot } from '../sync'
import type { Op } from '../types'

const server = vi.hoisted(() => ({ online: true, ops: [] as unknown[] }))
/** Every daily pass the app started, so a test can wait for it to end. */
const passes = vi.hoisted(() => [] as Promise<unknown>[])
vi.mock('../archive', async (orig) => {
  const real = await orig<typeof import('../archive')>()
  return {
    ...real,
    runAutoArchive: (...args: Parameters<typeof real.runAutoArchive>) => {
      const pass = real.runAutoArchive(...args)
      passes.push(pass)
      return pass
    },
  }
})
vi.mock('../api', async (orig) => ({
  ...(await orig<typeof import('../api')>()),
  api: {
    sync: async () => {
      if (!server.online) throw new Error('offline')
      return { applied: 0, ops: server.ops.splice(0), cursor: 5, hasMore: false, serverTime: Date.now() }
    },
    calendarEvents: async () => ({ events: [], subscriptions: [] }),
    calendarFeedsSwitch: { get: async () => ({ enabled: true }) },
    calendarSyncSwitch: { get: async () => ({ enabled: false }) },
    listNotifications: async () => ({ notifications: [], unread: 0 }),
  },
}))

const DAY = 86_400_000
let n = 0
beforeEach(() => {
  useDatabase(`hupo-archive-${Date.now()}-${n++}`)
  resetDeviceId()
  server.online = true
  server.ops = []
  passes.length = 0
  vi.stubGlobal('EventSource', class { addEventListener() {} removeEventListener() {} close() {} })
  vi.stubGlobal('fetch', async () => new Response('{}', { status: 404 }))
})
afterEach(() => {
  stopSync()
  vi.unstubAllGlobals()
})

const archived = async (id: string) => (await db.projects.get(id))?.archived
const passesEnded = () => act(async () => { await Promise.all(passes) })
async function decided() {
  await waitFor(() => passes.length > 0, 'a daily pass')
  await passesEnded()
}

/** A task completed `days` ago. */
async function done(projectId: string, days = 31): Promise<string> {
  const id = await createTask({ title: 'Done', project_id: projectId })
  await db.tasks.update(id, { completed_at: Date.now() - days * DAY })
  return id
}

/** A task another device added: its ops wait on the server, and it is not on this one. */
async function onThePhone(projectId: string): Promise<string> {
  await db.outbox.clear()
  const id = await createTask({ title: 'Call the plumber', project_id: projectId })
  server.ops = (await db.outbox.toArray()).map(({ local: _local, ...op }) => ({ ...op, device: 'phone' }) as Op)
  await db.outbox.clear()
  await db.tasks.delete(id)
  return id
}

const button = (root: ParentNode, name: string) => [...root.querySelectorAll('button')].find((b) => b.textContent === name)!

describe('open tasks in sub-projects', () => {
  it('keep the parent from the daily pass and the offer, at any depth', async () => {
    const home = await createProject({ name: 'Home' })
    const garden = await createProject({ name: 'Garden', parent_id: home })
    const shed = await createProject({ name: 'Shed', parent_id: garden })
    const own = await done(home)
    const open = await createTask({ title: 'Fix the roof', project_id: shed })
    const candidates = async () => archiveCandidates(await db.projects.toArray(), await db.tasks.toArray(), Date.now()).map((p) => p.id)
    expect(await candidates()).toEqual([])
    expect(await projectFinishedBy(own)).toBeNull()

    // Finished yesterday, two levels down: the tree has not been idle for 30 days.
    await db.tasks.update(open, { completed_at: Date.now() - DAY })
    expect(await candidates()).not.toContain(home)
    expect((await projectFinishedBy(own))?.id).toBe(home)

    await db.tasks.update(open, { completed_at: Date.now() - 31 * DAY })
    expect(await candidates()).toContain(home)
  })
})

describe('the daily pass waits for a good sync', () => {
  it('does nothing offline, then archives once a sync gets through', async () => {
    const trip = await createProject({ name: 'Trip' })
    await done(trip)
    server.online = false
    const view = await render(<ArchivePrompt />)
    startSync()
    await waitFor(() => syncSnapshot().error !== null, 'the failed sync')
    await passesEnded()
    expect(await archived(trip)).toBe(false)
    expect(await getMeta(AUTO_ARCHIVE_LAST_RUN_KEY, 0)).toBe(0)

    server.online = true
    await act(() => syncNow())
    await waitFor(() => !!view.container.querySelector('[role=status]'), 'the notice')
    expect(await archived(trip)).toBe(true)
  })

  it('does not count a sync from before the laptop slept', async () => {
    const trip = await createProject({ name: 'Trip' })
    startSync()
    await act(() => syncNow())
    await done(trip)
    server.online = false
    await render(<ArchivePrompt />)
    await decided()
    expect(await archived(trip)).toBe(false)
  })

  it('receives the task added on the phone before it decides', async () => {
    const trip = await createProject({ name: 'Trip' })
    await done(trip)
    const call = await onThePhone(trip)
    await render(<ArchivePrompt />)
    startSync()
    await waitFor(async () => !!(await db.tasks.get(call)), 'the task from the phone')
    await decided()
    expect(await archived(trip)).toBe(false)
  })

  it('asks the server again when its last answer is already old', async () => {
    const trip = await createProject({ name: 'Trip' })
    startSync()
    await act(() => syncNow())
    await done(trip)
    const call = await onThePhone(trip)
    await render(<ArchivePrompt />)
    await waitFor(async () => !!(await db.tasks.get(call)), 'the task from the phone')
    await decided()
    expect(await archived(trip)).toBe(false)
  })
})

describe('Undo', () => {
  it('brings back everything the pass took, and nothing archived before it', async () => {
    const home = await createProject({ name: 'Home' })
    const garden = await createProject({ name: 'Garden', parent_id: home })
    const shed = await createProject({ name: 'Shed', parent_id: garden })
    const attic = await createProject({ name: 'Attic', parent_id: home })
    await archiveProject(attic)
    await done(home)
    await done(shed)

    const view = await render(<ArchivePrompt />)
    startSync()
    await waitFor(() => !!view.container.querySelector('[role=status]'), 'the notice')
    for (const id of [home, garden, shed]) expect(await archived(id)).toBe(true)

    await click(button(view.container, 'Undo'))
    await waitFor(async () => !(await archived(home)) && !(await archived(garden)) && !(await archived(shed)), 'all three back')
    expect(await archived(attic)).toBe(true)
  })

  it('keeps every restored project out of the next pass', async () => {
    const ids = [await createProject({ name: 'One' }), await createProject({ name: 'Two' }), await createProject({ name: 'Three' })]
    for (const id of ids) await done(id)
    const view = await render(<ArchivePrompt />)
    startSync()
    await waitFor(() => !!view.container.querySelector('[role=status]'), 'the notice')
    await click(button(view.container, 'Undo'))
    await waitFor(async () => (await getMeta<string[]>('autoArchiveSkip', [])).length === 3, 'all three on the skip list')
  })

  it('does not offer a sub-project its parent already took a second time', async () => {
    const home = await createProject({ name: 'Home' })
    const garden = await createProject({ name: 'Garden', parent_id: home })
    const task = await createTask({ title: 'Mow', project_id: garden })
    await setTaskCompleted(task, true)
    await db.tasks.update(task, { completed_at: Date.now() - 31 * DAY })
    await done(home)
    const view = await render(<ArchivePrompt />)
    startSync()
    await waitFor(() => !!view.container.querySelector('[role=status]'), 'the notice')
    await click(button(view.container, 'Undo'))
    await waitFor(async () => !(await archived(home)) && !(await archived(garden)), 'both back')
  })
})
