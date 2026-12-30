// @vitest-environment happy-dom
// Hupomnemata: ticking a habit to avoid on a screen writes nothing, so no screen
// may show it as done: it says where slips are logged instead.
import 'fake-indexeddb/auto'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDaysISO, logicalToday } from '../../lib/dates'
import { db } from '../../lib/db'
import { readFocus } from '../../lib/focus/state'
import { createProject, createTask, mutate, resetDeviceId, updateTask } from '../../lib/ops'
import { setCurrentUserId } from '../../lib/sharing'
import { click, flush, key, render, waitFor } from '../../ui/test-utils'
import { actionToast, bulkToast, hideActionToast, hideBulkToast } from '../bulk/toastStore'
import { listState } from '../listActions'
import { departures$ } from '../motion'
import { FocusView } from '../focus/FocusView'
import { TaskListView } from '../TaskListView'
import { TriageView } from '../TriageView'
import { completeWithUndo } from '../undoable'

const message = 'Slips are logged in Habits.'
/** A plain note: no Undo, since nothing was written, and no error mark. */
const told = () => bulkToast()?.label === message && bulkToast()?.undoId === null && actionToast() === null

beforeEach(async () => {
  await db.delete()
  await db.open()
  resetDeviceId()
  hideActionToast()
  hideBulkToast()
  await setCurrentUserId('me')
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })))
})
afterEach(() => { vi.unstubAllGlobals() })

async function avoidHabit(project_id: string | null = null): Promise<string> {
  const id = await createTask({ title: 'No sweets', project_id, due: { date: addDaysISO(logicalToday(), -4) }, recurrence: 'every day' })
  await updateTask(id, { habit: true, habit_mode: 'avoid' })
  return id
}

const tick = () => document.querySelector<HTMLElement>('[aria-label="Complete No sweets"]')
/** The row draws the check before the write comes back, so its label alone does not say how it looks. */
const drawnDone = () => tick()!.querySelector('[data-check-mark]')!.childElementCount > 0

describe('ticking a habit to avoid on a screen', () => {
  it('leaves the list row open and says where slips are logged', async () => {
    const pid = await createProject({ name: 'Home' })
    const id = await avoidHabit(pid)
    const before = await db.tasks.get(id)
    const r = await render(<TaskListView route={{ view: 'project', id: pid }} />)
    await waitFor(() => tick() !== null)
    expect(drawnDone()).toBe(false)
    await click(tick()!)
    await waitFor(told)
    await flush()
    expect(drawnDone()).toBe(false)
    expect(departures$().size).toBe(0)
    expect(await db.tasks.get(id)).toEqual(before)
    await r.unmount()
  })

  it('shows the message in place of an earlier Undo offer', async () => {
    const other = await createTask({ title: 'Other' })
    const id = await avoidHabit()
    await completeWithUndo(other, true)
    expect(bulkToast()?.undoId).not.toBeNull()
    await completeWithUndo(id, true)
    expect(told()).toBe(true)
  })

  // A dated task is out of the Inbox, so Triage meets one only with a rule and no date.
  it.each(['the key', 'the list state'])('keeps the Triage card and announces no completion (%s)', async (how) => {
    const id = await createTask({ title: 'No sweets' })
    await mutate('task', id, { recurrence: 'every day', habit: true, habit_mode: 'avoid' })
    await createTask({ title: 'Next' })
    const r = await render(<TriageView />)
    const card = () => document.querySelector<HTMLInputElement>('[data-triage-title]')?.value
    await waitFor(() => card() === 'No sweets')
    if (how === 'the key') await key(document.body, 'c')
    else await act(async () => { await listState()!.toggleComplete(id, true) })
    await waitFor(told)
    await flush()
    expect(card()).toBe('No sweets')
    expect(document.body.textContent).not.toContain('Completed: No sweets.')
    await r.unmount()
  })

  it('does not end the Focus session as completed', async () => {
    const id = await avoidHabit()
    const r = await render(<FocusView id={id} />)
    await waitFor(() => document.querySelector('[data-focus-complete]') !== null)
    await click(document.querySelector<HTMLElement>('[data-focus-complete]')!)
    await waitFor(told)
    await flush()
    expect((await readFocus())?.ended?.kind).not.toBe('complete')
    await r.unmount()
  })
})
