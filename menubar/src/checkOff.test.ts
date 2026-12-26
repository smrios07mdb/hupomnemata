import { describe, expect, it, vi } from 'vitest'

import { createCheckOff, openSubtasks, SAVE_FAILED } from './checkOff'
import type { OtTask } from './ot/today'

function task(id: string, extra: Partial<OtTask> = {}): OtTask {
  return {
    id,
    title: `Task ${id}`,
    project_id: null,
    parent_id: null,
    priority: 4,
    position: 0,
    due: { date: '2026-12-09' },
    deadline: null,
    start: null,
    evening: false,
    completed_at: null,
    deleted_at: null,
    ...extra,
  } as OtTask
}

const PARENT = task('p')
const SUB = task('s', { parent_id: 'p' })
const SUB_DONE = task('d', { parent_id: 'p', completed_at: 1 })
const GRANDCHILD = task('g', { parent_id: 's' })

function setup(opts: { keepOpen?: boolean; patch?: ReturnType<typeof vi.fn> } = {}) {
  const patch = opts.patch ?? vi.fn().mockResolvedValue({})
  const refresh = vi.fn().mockResolvedValue(undefined)
  const offerUndo = vi.fn()
  const showError = vi.fn()
  const c = createCheckOff({
    client: { patch } as never,
    tasks: () => [PARENT, SUB, SUB_DONE, GRANDCHILD],
    keepOpenSubtasks: () => opts.keepOpen ?? false,
    refresh,
    now: () => 1000,
    offerUndo,
    showError,
  })
  return { c, patch, refresh, offerUndo, showError }
}

describe('createCheckOff (Hupomnemata P6, D4)', () => {
  it('completes with completed_at now, keeps the row struck and offers Undo', async () => {
    const { c, patch, refresh, offerUndo } = setup({ keepOpen: true })
    await c.toggle(PARENT)
    expect(patch.mock.calls).toEqual([['/api/v1/tasks/p', { completed_at: 1000 }]])
    expect(refresh).toHaveBeenCalled()
    expect(offerUndo).toHaveBeenCalledWith('Task p', expect.any(Function))
    expect(c.getState().kept.has('p')).toBe(true)
    expect(c.getState().optimistic.size).toBe(0)
  })

  it('Undo sends completed_at null', async () => {
    const { c, patch, offerUndo } = setup({ keepOpen: true })
    await c.toggle(PARENT)
    patch.mockClear()
    offerUndo.mock.calls[0][1]()
    await vi.waitFor(() => expect(patch).toHaveBeenCalledWith('/api/v1/tasks/p', { completed_at: null }))
    await vi.waitFor(() => expect(c.getState().kept.has('p')).toBe(false))
  })

  it('keep_open_subtasks false: open subtasks complete with the parent and reopen on Undo', async () => {
    const { c, patch, offerUndo } = setup({ keepOpen: false })
    await c.toggle(PARENT)
    expect(patch.mock.calls.map((x) => x[0])).toEqual([
      '/api/v1/tasks/p',
      '/api/v1/tasks/s',
      '/api/v1/tasks/g',
    ])
    patch.mockClear()
    offerUndo.mock.calls[0][1]()
    await vi.waitFor(() => expect(patch).toHaveBeenCalledTimes(3))
    expect(patch.mock.calls.every((x) => (x[1] as { completed_at: null }).completed_at === null)).toBe(true)
    // The subtask that was already done is left alone.
    expect(patch.mock.calls.map((x) => x[0])).not.toContain('/api/v1/tasks/d')
  })

  it('keep_open_subtasks true: only the parent completes', async () => {
    const { c, patch } = setup({ keepOpen: true })
    await c.toggle(PARENT)
    expect(patch).toHaveBeenCalledTimes(1)
  })

  it('a recurring task completes with no Undo', async () => {
    const { c, patch, offerUndo } = setup({ keepOpen: true })
    await c.toggle(task('r', { recurrence: 'FREQ=DAILY' }))
    expect(patch).toHaveBeenCalledWith('/api/v1/tasks/r', { completed_at: 1000 })
    expect(offerUndo).not.toHaveBeenCalled()
    expect(c.getState().kept.has('r')).toBe(false)
  })

  it('a failed write puts the row back and shows an error', async () => {
    const patch = vi.fn().mockRejectedValue(new Error('offline'))
    const { c, offerUndo, showError } = setup({ keepOpen: true, patch })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await c.toggle(PARENT)
    expect(c.getState().optimistic.size).toBe(0)
    expect(c.getState().kept.has('p')).toBe(false)
    expect(offerUndo).not.toHaveBeenCalled()
    expect(showError).toHaveBeenCalledWith(SAVE_FAILED)
  })

  it('shows the new state while the write is in flight', async () => {
    let release = () => {}
    const patch = vi.fn(() => new Promise((r) => (release = () => r({}))))
    const { c } = setup({ keepOpen: true, patch })
    const p = c.toggle(PARENT)
    expect(c.getState().optimistic.get('p')).toBe(true)
    release()
    await p
    expect(c.getState().optimistic.size).toBe(0)
  })

  it('openSubtasks walks every open, live descendant', () => {
    expect(openSubtasks([PARENT, SUB, SUB_DONE, GRANDCHILD], 'p').map((t) => t.id)).toEqual([
      's',
      'g',
    ])
  })
})
