// @vitest-environment happy-dom
// A Focus session and the workspace switcher (fork-only test, Hupomnemata): the
// session belongs to the person, so it runs on, with its time entry, while the
// device shows another workspace, and the Focus screen still shows its task.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { db } from '../../lib/db'
import { completeTask, createTask, mutate, resetDeviceId } from '../../lib/ops'
import { setCurrentUserId } from '../../lib/sharing'
import { FOCUS_DEFAULTS } from '../../lib/focus/prefs'
import { startSession } from '../../lib/focus/session'
import { readFocus } from '../../lib/focus/state'
import { useLiveTasks } from '../../lib/liveTasks'
import { switchTo } from '../../lib/workspaces'
import { flush, render, waitFor } from '../../ui/test-utils'
import { FocusView } from './FocusView'
import { resetFocusNotices, useFocusTimer } from './useFocusTimer'

const T0 = new Date(2026, 9, 14, 9, 0).getTime()

let task = ''
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(T0)
  await db.delete()
  await db.open()
  resetDeviceId()
  resetFocusNotices()
  await setCurrentUserId('u1')
  const ws = { color: null, icon: null, role: 'owner', created_at: 0, features: {} }
  await db.workspaces.bulkPut([{ ...ws, id: 'home', name: 'Personal', default: true }, { ...ws, id: 'work', name: 'Work', default: false }] as never)
  await switchTo('home')
  task = await createTask({ title: 'Write the report' })
})
afterEach(() => vi.useRealTimers())

function Engine() {
  useFocusTimer()
  const tasks = useLiveTasks()
  return <i data-here={tasks ? tasks.map((x) => x.title).join(',') : 'loading'} />
}
const here = () => document.querySelector('[data-here]')?.getAttribute('data-here')

it('switching the workspace leaves the session and its time entry running', async () => {
  const r = await render(<Engine />)
  await waitFor(() => here() === 'Write the report', 'the workspace of the task')
  const s = await startSession(task, FOCUS_DEFAULTS, T0)
  await flush()
  vi.setSystemTime(T0 + 10 * 60_000)
  await switchTo('work')
  await waitFor(() => here() === '', 'the other workspace')
  await flush()
  await flush()
  expect(await readFocus()).toMatchObject({ phase: 'work', taskId: task, entryId: s.entryId ?? expect.any(String) })
  expect((await db.timeEntries.toArray()).map((e) => e.ended_at)).toEqual([null])
  // Completed or trashed from there, the session still ends.
  await completeTask(task, { now: T0 + 11 * 60_000, today: '2026-10-14' })
  await waitFor(async () => (await readFocus())?.phase === 'done', 'the end')
  await r.unmount()
})

it('the Focus screen shows the running session’s task in another workspace', async () => {
  await startSession(task, FOCUS_DEFAULTS, T0)
  await switchTo('work')
  await mutate('user_prefs', 'me', { focus_sound: 'off' })
  const r = await render(<><Engine /><FocusView /></>)
  await waitFor(() => here() === '', 'the other workspace')
  await waitFor(() => r.container.querySelector('[data-focus-task] h2')?.textContent === 'Write the report', 'the session’s task')
  await r.unmount()
})
