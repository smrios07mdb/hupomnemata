/*
 * A stateful stub of the OpenTodo routes the P7 sessions code uses, on top
 * of `fakeServer`: tasks (keyed creates, tombstones), time entries (keyed
 * creates that replay, the start form closing the running entry, PATCH,
 * `/running`), the habit log and `/me`. It behaves as
 * `internal/httpapi/hupo_timeentry_idempotency_test.go` pins the server.
 * Test-only.
 */
import { fakeServer, type Call } from './fakeServer'

type Answer = { status?: number; body?: unknown } | undefined

export type FakeTask = {
  id: string
  title: string
  completed_at: number | null
  deleted_at: number | null
  habit?: boolean
  habit_graduated_at?: number | null
  habit_paused?: string
  start?: string | null
  due?: { date: string } | null
  recurrence?: string | null
  project_id?: string | null
  created_at: number
  /** The first day a habit log may name. */
  since?: string
}

export type FakeEntry = {
  id: string
  taskId: string
  startedAt: number
  endedAt: number | null
  note: string
  deleted: boolean
}

const err = (status: number, code: string, message: string): Answer => ({
  status,
  body: { error: { code, message } },
})

export function fakeOpenTodo(opts: { userId?: string; now?: () => number } = {}) {
  const now = opts.now ?? (() => Date.now())
  const tasks = new Map<string, FakeTask>()
  const entries = new Map<string, FakeEntry>()
  const taskKeys = new Map<string, { id: string; body: string }>()
  const entryKeys = new Map<string, string>()
  const habitDays = new Map<string, Set<string>>()
  let seq = 0
  let userId = opts.userId ?? 'u1'
  /** Checked before every route: answer to fail or stall a call. */
  let intercept: ((c: Call) => Answer | Promise<Answer>) | null = null

  const nextId = (p: string) => `${p}${++seq}`

  function addTask(t: Partial<FakeTask> & { title: string }): FakeTask {
    const task: FakeTask = { id: nextId('t'), completed_at: null, deleted_at: null, created_at: now(), ...t }
    tasks.set(task.id, task)
    return task
  }

  function entryJSON(e: FakeEntry) {
    return {
      id: e.id,
      taskId: e.taskId,
      taskTitle: tasks.get(e.taskId)?.title ?? '',
      startedAt: e.startedAt,
      endedAt: e.endedAt,
      note: e.note,
      focus: null,
    }
  }

  function running(): FakeEntry | null {
    for (const e of entries.values()) if (!e.deleted && e.endedAt === null) return e
    return null
  }

  async function handle(c: Call): Promise<Answer> {
    const fail = intercept ? await intercept(c) : undefined
    if (fail) return fail
    const key = c.headers['Idempotency-Key']
    const body = (c.body ?? {}) as Record<string, unknown>
    let m: RegExpMatchArray | null
    if (c.method === 'GET' && c.path === '/api/v1/me') return { body: { user: { id: userId }, auth: { scope: 'full' } } }
    if (c.method === 'GET' && c.path === '/api/v1/tasks') {
      return { body: { tasks: [...tasks.values()].filter((t) => !t.deleted_at) } }
    }
    if (c.method === 'GET' && (m = c.path.match(/^\/api\/v1\/tasks\/([^/]+)$/))) {
      const t = tasks.get(decodeURIComponent(m[1]))
      return t && !t.deleted_at ? { body: t } : err(404, 'not_found', 'task not found')
    }
    if (c.method === 'POST' && c.path === '/api/v1/tasks') {
      if (key) {
        const prev = taskKeys.get(key)
        if (prev) {
          if (prev.body !== JSON.stringify(body)) return err(409, 'idempotency_conflict', 'key used with different content')
          return { status: 200, body: tasks.get(prev.id) }
        }
      }
      const t = addTask(body as Partial<FakeTask> & { title: string })
      if (key) taskKeys.set(key, { id: t.id, body: JSON.stringify(body) })
      return { status: 201, body: t }
    }
    if (c.method === 'GET' && c.path === '/api/v1/time-entries/running') {
      const r = running()
      return { body: { entry: r ? entryJSON(r) : null, serverTime: now() } }
    }
    if (c.method === 'POST' && c.path === '/api/v1/time-entries/stop') {
      const r = running()
      if (!r) return err(404, 'not_found', 'no time entry is running')
      r.endedAt = now()
      return { body: entryJSON(r) }
    }
    if (c.method === 'POST' && c.path === '/api/v1/time-entries') {
      const taskId = body.taskId as string | undefined
      const t = taskId ? tasks.get(taskId) : undefined
      if (!t || t.deleted_at) return err(404, 'not_found', 'task not found')
      if (key && entryKeys.has(key)) return { status: 200, body: entryJSON(entries.get(entryKeys.get(key)!)!) }
      const closed = typeof body.startedAt === 'number'
      const at = now()
      if (!closed) {
        const r = running()
        if (r) r.endedAt = at
      }
      const e: FakeEntry = {
        id: nextId('e'),
        taskId: t.id,
        startedAt: closed ? (body.startedAt as number) : at,
        endedAt: closed ? (body.endedAt as number) : null,
        note: (body.note as string) ?? '',
        deleted: false,
      }
      entries.set(e.id, e)
      if (key) entryKeys.set(key, e.id)
      return { status: 201, body: entryJSON(e) }
    }
    if (c.method === 'PATCH' && (m = c.path.match(/^\/api\/v1\/time-entries\/([^/]+)$/))) {
      const e = entries.get(decodeURIComponent(m[1]))
      if (!e || e.deleted) return err(404, 'not_found', 'time entry not found')
      if (typeof body.endedAt === 'number') {
        if (body.endedAt < e.startedAt) return err(400, 'invalid_input', 'endedAt, startedAt: endedAt must not be before startedAt')
        e.endedAt = body.endedAt
      }
      return { body: entryJSON(e) }
    }
    if (c.method === 'POST' && (m = c.path.match(/^\/api\/v1\/habits\/([^/]+)\/log$/))) {
      const t = tasks.get(decodeURIComponent(m[1]))
      if (!t || !t.habit) return err(404, 'not_found', 'habit not found')
      const date = body.date as string
      if (t.since && date < t.since) return err(400, 'invalid_input', `date: ${date} is before the habit's first day`)
      const days = habitDays.get(t.id) ?? new Set<string>()
      days.add(date)
      habitDays.set(t.id, days)
      return { body: { habit: { id: t.id }, days: [...days].map((d) => ({ date: d, state: 'done' })) } }
    }
    return undefined
  }

  const server = fakeServer(handle)
  return {
    ...server,
    tasks,
    entries,
    habitDays,
    addTask,
    /** Start an entry as another device would (no key). */
    startElsewhere(taskId: string): FakeEntry {
      const r = running()
      if (r) r.endedAt = now()
      const e: FakeEntry = { id: nextId('e'), taskId, startedAt: now(), endedAt: null, note: '', deleted: false }
      entries.set(e.id, e)
      return e
    },
    running,
    live: () => [...entries.values()].filter((e) => !e.deleted),
    onTask: (taskId: string) => [...entries.values()].filter((e) => !e.deleted && e.taskId === taskId),
    setIntercept(fn: typeof intercept) {
      intercept = fn
    },
    setUser(id: string) {
      userId = id
    },
    /** `METHOD path` of every request, in order. */
    log: () => server.calls.map((c) => `${c.method} ${c.path}`),
  }
}
