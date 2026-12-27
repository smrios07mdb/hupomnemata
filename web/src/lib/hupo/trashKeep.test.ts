// Cleaning up a trashed project never erases a task nobody deleted
// (openspec/specs/hupo-trash-keeps-tasks): the server decides which live tasks
// stay, so the device keeps them until its next pull says where they went.
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../api', () => ({
  api: { purge: vi.fn(async () => ({})), emptyTrash: vi.fn(async () => ({})) },
  ApiError: class extends Error {},
  isNetworkError: () => false,
}))

import { db, useDatabase } from '../db'
import { occurrenceId } from '../ids'
import { applyOps, createProject, createTask, deleteProject, deleteTask, mutate, resetDeviceId } from '../ops'
import { createSection } from '../sections'
import { onPurgePull, purgeItems, removeLocally, visibleTaskSets } from '../trash'
import type { Op } from '../types'

let n = 0
beforeEach(() => {
  useDatabase(`hupo-trash-keep-${Date.now()}-${n++}`)
  resetDeviceId()
})

let sent = 0
const serverMove = (entityId: string, projectId: string | null, ts: number): Op => ({
  id: `server-${sent++}`, entity: 'task', entityId, field: 'project_id', value: projectId, ts: ts + 1, device: 'server:trash',
})
const clock = async (id: string) => (await db.tasks.get(id))!._clock!.project_id.ts
const visible = async () => (await visibleTaskSets()).every.map((t) => t.id).sort()

/** A trashed project as a device sees it after another device's offline task arrived. */
async function trashed() {
  const old = await createProject({ name: 'Old' })
  const next = await createProject({ name: 'New' })
  const series = await createTask({ title: 'Water', project_id: next })
  const completion = occurrenceId(series, '2026-10-01')
  await mutate('task', completion, { title: 'Water', project_id: old, series_id: series, occurrence_date: '2026-10-01', completed_at: 1 })
  const there = await createTask({ title: 'There', project_id: old })
  const binned = await createTask({ title: 'Binned', project_id: old })
  await deleteTask(binned)
  await createSection(old, 'Later')
  await deleteProject(old)
  const offline = await createTask({ title: 'Offline', project_id: old })
  return { old, next, series, completion, there, binned, offline }
}

describe('purging a trashed project (hupo)', () => {
  it('keeps the offline task and the past completion until the server says where they went', async () => {
    const t = await trashed()
    const pull = vi.fn()
    onPurgePull(pull)
    expect(await purgeItems([{ entity: 'project', id: t.old }])).toBe('done')
    onPurgePull(null)
    expect(await db.tasks.get(t.offline)).toBeDefined()
    expect(await db.tasks.get(t.completion)).toBeDefined()
    expect(pull).toHaveBeenCalledTimes(1)
    expect(await db.tasks.get(t.binned)).toBeUndefined()
    // Its tasks stay hidden meanwhile: the project stays until the answer.
    expect(await visible()).toEqual([t.series])

    // The next pull: the moves, then what the server purged (sync.ts order).
    await applyOps([serverMove(t.offline, null, await clock(t.offline)), serverMove(t.completion, t.next, await clock(t.completion))])
    await removeLocally([{ entity: 'project', entityId: t.old }, { entity: 'task', entityId: t.there }])

    expect((await db.tasks.get(t.offline))!.project_id).toBeNull()
    expect((await db.tasks.get(t.offline))!.title).toBe('Offline')
    expect((await db.tasks.get(t.completion))!.project_id).toBe(t.next)
    expect(await db.tasks.get(t.there)).toBeUndefined()
    expect(await db.projects.get(t.old)).toBeUndefined()
    expect(await visible()).toEqual([t.series, t.completion, t.offline].sort())
  })

  it('keeps the unsent ops of a task it has not sent yet', async () => {
    const t = await trashed()
    await purgeItems([{ entity: 'project', id: t.old }])
    const unsent = await db.outbox.filter((o) => o.entityId === t.offline).count()
    expect(unsent).toBeGreaterThan(0)
  })

  it('removes a project with no live task at once', async () => {
    const p = await createProject({ name: 'Empty' })
    await deleteProject(p)
    await purgeItems([{ entity: 'project', id: p }])
    expect(await db.projects.get(p)).toBeUndefined()
  })
})
