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

  it('shows a line waiting to be merged, and refuses a version read before it arrived, whatever its time', async () => {
    const old = await version()
    // Only a note too full to merge keeps one. Its clock is older than the text's, as from a phone that was offline.
    const row = (await db.tasks.get(id))!
    await db.tasks.put({ ...row, appends: { late: 'from the phone' }, _clock: { ...row._clock, 'appends.late': { ts: 1, device: 'phone' } } } as typeof row)
    const task = (await getTask(await loadSnapshot(), { id }, now, 200)).task as unknown as { untrusted_text: { appended: unknown }; body_version: string }
    expect(task.untrusted_text.appended).toEqual([{ id: 'late', text: 'from the phone' }])
    expect(task.body_version).toMatch(new RegExp(`^${old.replace(/[.+]/g, '\\$&')}\\+[0-9a-f]{8}$`))
    await expect(rewrite({ base_version: old })).rejects.toMatchObject({ code: 'body_changed' })
  })
})
