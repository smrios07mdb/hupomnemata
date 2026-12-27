// Fork (hupo-note-writes): the on-device assistant's rewrite of a whole task note names the version it read.
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../db'
import { mutate, createTask } from '../ops'
import { loadSnapshot } from '../assistantDevice/data'
import { updateTasks } from '../assistantDevice/plan'
import { getTask } from '../assistantDevice/read'

let id = ''
const now = Date.UTC(2026, 11, 27)

const version = async () => ((await getTask(await loadSnapshot(), { id }, now, 200)).task as unknown as { body_version: string }).body_version
const rewrite = async (extra: Record<string, unknown>) =>
  updateTasks({ snap: await loadSnapshot(), now, overlay: [] }, { updates: [{ id, description: 'assistant', ...extra }] })

beforeEach(async () => {
  await db.tasks.clear()
  id = await createTask({ title: 'Paint the fence', description: 'first' })
})

describe('update_tasks on the device', () => {
  it('refuses a rewrite without the version read, and says what to send', async () => {
    await expect(rewrite({})).rejects.toMatchObject({ code: 'invalid_input', message: expect.stringContaining('needs base_version, the body_version get_task') })
  })

  it('refuses an old version and takes the current one', async () => {
    const old = await version()
    await mutate('task', id, { description: 'typed' })
    const current = await version()
    await expect(rewrite({ base_version: old })).rejects.toMatchObject({ code: 'body_changed', data: { id, kind: 'task', current_version: current } })
    expect((await rewrite({ base_version: current })).changes[0].patch).toEqual({ description: 'assistant' })
  })

  it('shows the text waiting to be merged in get_task', async () => {
    const task = async () => (await getTask(await loadSnapshot(), { id }, now, 200)).task as unknown as { untrusted_text: Record<string, unknown> }
    expect((await task()).untrusted_text).not.toHaveProperty('appended')
    await db.tasks.update(id, { appends: { a1: 'more', done: '' } })
    expect((await task()).untrusted_text.appended).toEqual([{ id: 'a1', text: 'more' }])
  })
})
