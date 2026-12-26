// The Tracked time step on the device (fork-only test, Hupomnemata), as
// internal/rules/hupo_times_test.go checks it on the server.
import 'fake-indexeddb/auto'
import { expect, it } from 'vitest'
import type { RoutineStep } from '../../types'
import { planRoutine, type RunWorld } from '.'
import type { Row } from './types'

const NOW = Date.UTC(2026, 9, 21, 12)
const task = (id: string, more: Row = {}): Row => ({ id, title: id, labels: [], priority: 4, project_id: null, parent_id: null, due: null, completed_at: null, deleted_at: null, position: 1, ...more })
const entry = (task_id: string, minutes: number): Row => ({ id: `e-${task_id}`, task_id, user_id: 'alice', started_at: NOW - 3 * 3_600_000, ended_at: NOW - 3 * 3_600_000 + minutes * 60_000, deleted_at: null })

it('leaves out the entries of a task in the Trash or in a project in the Trash', async () => {
  const world: RunWorld = {
    userId: 'alice', today: '2026-10-21', now: NOW, weekStart: 1, offset: 0, dayStart: '', labels: [], views: [], sections: [], memberships: new Map(), encrypted: true,
    projects: [{ id: 'gone', name: 'Gone', deleted_at: 5 }],
    tasks: [task('kept'), task('trashed', { deleted_at: 5 }), task('in-gone', { project_id: 'gone' })],
    timeEntries: [entry('kept', 10), entry('trashed', 20), entry('in-gone', 30)],
  }
  const steps = [
    { id: 'a', kind: 'tracked_time', in: { period: { literal: 'today' } } },
    { id: 'b', kind: 'notify', in: { text: { literal: { format: '{a} minutes' } } } },
  ] as unknown as RoutineStep[]
  const plan = await planRoutine(world, { id: 'r1', name: 'Hours', steps, trigger: { kind: 'manual' } }, { key: 'manual:1', runId: '1' })
  expect(plan.sides.map((s) => (s as { notice?: { text: string } }).notice?.text)).toEqual(['10 minutes'])
})
