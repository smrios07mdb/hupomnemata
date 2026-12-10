/*
 * The running focus on the server (Hupomnemata P7). While a focus runs it is
 * the account's running time entry, so the web app and other devices see it.
 *
 * Each stretch of work is a segment: at focus start and at each resume,
 * `POST /api/v1/time-entries {taskId}` (the start form) with
 * `Idempotency-Key: hupo-tl-<focusStartedAt>-<n>`, n = 1, 2, … A pause or
 * the end closes the open segment with `PATCH /api/v1/time-entries/<id>
 * {endedAt}`, only while `/running` says that segment is the one running: a
 * timer started elsewhere meanwhile already closed it, and is left alone.
 * The time-entries stop endpoint is never called (it stops whatever runs).
 *
 * The state is the shell's snapshot compared with what is stored, never the
 * previous snapshot, so the same rule covers a missed event, a reload and a
 * killed app (crash recovery: a stored focus that is not the shell's current
 * one is closed at `min(now, plannedEndAt)`).
 *
 * `localStorage['hup:mb:live']` holds the current focus, written before each
 * request; `hup:mb:live-done` the last 50 finished ones, which the ledger
 * drain matches rows against. A close that failed keeps its `closeAt` and is
 * sent again before any later request. A start that failed keeps `id: null`.
 * Every step runs one at a time, in order.
 */
import { ApiError, type Client } from './client'
import type { Hosts } from './hosts'

export const LIVE_KEY = 'hup:mb:live'
export const LIVE_DONE_KEY = 'hup:mb:live-done'
export const LIVE_DONE_MAX = 50

export type Segment = {
  n: number
  key: string
  id: string | null
  closeAt: number | null
  closed: boolean
}

export type LiveFocus = {
  focusStartedAt: number
  plannedEndAt: number
  /** The task, or "Focus (no task)"'s id for a bare focus; null if unknown. */
  taskId: string | null
  segments: Segment[]
}

/** What the live controller reads of the shell's snapshot. */
export type LiveSnapshot = {
  phase: 'idle' | 'focus' | 'short_break' | 'long_break'
  paused: boolean
  startedAt: number | null
  endsAt: number | null
  remainingMs: number
  task: { id: string; title: string } | null
}

type RunningEntry = { id: string; taskId?: string; taskTitle?: string }

function readJSON<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function writeJSON(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage unavailable: kept in memory for this run.
  }
}

export function segmentKey(focusStartedAt: number, n: number): string {
  return `hupo-tl-${focusStartedAt}-${n}`
}

/** A 4xx a retry cannot fix (not 401, 408 or 429). */
function refused(e: unknown): boolean {
  return e instanceof ApiError && e.status >= 400 && e.status < 500 && ![401, 408, 429].includes(e.status)
}

export type Live = ReturnType<typeof createLive>

export function createLive(deps: {
  client: Pick<Client, 'get' | 'create' | 'patch'>
  hosts: Pick<Hosts, 'get'>
  notify: (message: string) => void
  now?: () => number
}) {
  const { client, hosts, notify } = deps
  const now = deps.now ?? (() => Date.now())
  let chain: Promise<unknown> = Promise.resolve()

  /** Run `job` after every earlier one; its own result or error. */
  function enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = chain.then(job, job)
    chain = run.catch(() => {})
    return run
  }

  // The stored state, read at each step (another module may share storage).
  type Model = { live: LiveFocus | null; done: LiveFocus[] }
  function load(): Model {
    const live = readJSON<LiveFocus>(LIVE_KEY)
    const done = readJSON<LiveFocus[]>(LIVE_DONE_KEY)
    return { live: live && typeof live.focusStartedAt === 'number' ? live : null, done: Array.isArray(done) ? done : [] }
  }
  function save(m: Model): void {
    writeJSON(LIVE_KEY, m.live)
    writeJSON(LIVE_DONE_KEY, m.done.slice(-LIVE_DONE_MAX))
  }

  async function running(): Promise<RunningEntry | null> {
    const r = await client.get<{ entry: RunningEntry | null }>('/api/v1/time-entries/running')
    return r?.entry ?? null
  }

  /** Close `seg` at its `closeAt` if it is still the running entry. */
  async function close(m: Model, seg: Segment): Promise<void> {
    if (seg.closed || seg.closeAt === null) return
    if (seg.id) {
      const entry = await running()
      if (entry?.id === seg.id) {
        try {
          await client.patch(`/api/v1/time-entries/${encodeURIComponent(seg.id)}`, { endedAt: seg.closeAt })
        } catch (e) {
          if (!refused(e)) throw e
          console.error('menubar: segment close refused', e instanceof Error ? e.message : e)
        }
      }
    }
    seg.closed = true
    save(m)
  }

  /** Send every close still waiting, oldest first; throws on the first failure. */
  async function flush(m: Model): Promise<void> {
    for (const f of [...m.done, ...(m.live ? [m.live] : [])]) {
      for (const seg of f.segments) {
        if (!seg.closed && seg.closeAt !== null) await close(m, seg)
      }
    }
  }

  /** The focus is over: into the done list, its open segment closed at `at`. */
  async function finish(m: Model, f: LiveFocus, at: number): Promise<void> {
    for (const seg of f.segments) if (!seg.closed && seg.closeAt === null) seg.closeAt = at
    if (m.live === f) m.live = null
    m.done = [...m.done.filter((d) => d.focusStartedAt !== f.focusStartedAt), f].slice(-LIVE_DONE_MAX)
    save(m)
    for (const seg of f.segments) await close(m, seg)
  }

  async function startSegment(m: Model, f: LiveFocus): Promise<void> {
    const n = (f.segments[f.segments.length - 1]?.n ?? 0) + 1
    const seg: Segment = { n, key: segmentKey(f.focusStartedAt, n), id: null, closeAt: null, closed: false }
    f.segments.push(seg)
    save(m)
    try {
      if (!f.taskId) {
        f.taskId = await hosts.get('focus')
        save(m)
      }
      const other = await running()
      const mine = other && f.segments.some((s) => s.id === other.id)
      const e = await client.create<{ id: string }>('/api/v1/time-entries', { taskId: f.taskId }, seg.key)
      seg.id = e.id
      save(m)
      if (other && !mine) notify(`Stopped the timer on ${other.taskTitle || 'another task'}`)
    } catch (e) {
      // Not retried: the time is under-counted, never doubled.
      console.error('menubar: focus segment not started', e instanceof Error ? e.message : e)
    }
  }

  function open(f: LiveFocus): Segment | null {
    const last = f.segments[f.segments.length - 1]
    return last && !last.closed && last.closeAt === null ? last : null
  }

  async function step(s: LiveSnapshot): Promise<void> {
    const m = load()
    await flush(m)
    const inFocus = s.phase === 'focus' && s.startedAt !== null
    // A stored focus that is not the shell's current one is over.
    if (m.live && !(inFocus && s.startedAt === m.live.focusStartedAt)) {
      await finish(m, m.live, Math.min(now(), m.live.plannedEndAt))
    }
    if (!inFocus || s.startedAt === null) return
    let f = m.live
    if (!f) {
      // A paused focus never seen running is left to the ledger drain.
      if (s.paused || s.endsAt === null) return
      if (m.done.some((d) => d.focusStartedAt === s.startedAt)) return
      f = { focusStartedAt: s.startedAt, plannedEndAt: s.endsAt, taskId: s.task?.id ?? null, segments: [] }
      m.live = f
      await startSegment(m, f)
      return
    }
    if (!s.paused && s.endsAt !== null) {
      f.plannedEndAt = s.endsAt
      if (open(f)) save(m)
      else await startSegment(m, f)
    } else {
      f.plannedEndAt = now() + s.remainingMs
      const seg = open(f)
      if (seg) {
        seg.closeAt = now()
        save(m)
        await close(m, seg)
      } else save(m)
    }
  }

  return {
    /** A snapshot from the shell (an event or a read). Never rejects. */
    observe(s: LiveSnapshot): Promise<void> {
      return enqueue(() => step(s)).catch((e: unknown) =>
        console.error('menubar: live focus step failed', e instanceof Error ? e.message : e),
      )
    },
    /** Send the closes still waiting; rejects if one fails. */
    flush(): Promise<void> {
      return enqueue(() => flush(load()))
    },
    /**
     * For the ledger drain: the focus that started at `startedAt` ended at
     * `endedAt`. True when it has a segment with an id (no new entry is
     * needed); its segments still running as ours are closed. Rejects if a
     * close fails.
     */
    closeFor(startedAt: number, endedAt: number): Promise<boolean> {
      return enqueue(async () => {
        const m = load()
        const f = m.live?.focusStartedAt === startedAt ? m.live : m.done.find((d) => d.focusStartedAt === startedAt)
        if (!f || !f.segments.some((s) => s.id)) return false
        await finish(m, f, endedAt)
        return true
      })
    },
    /** Settles once every step asked for so far has run. */
    idle(): Promise<void> {
      return enqueue(async () => {})
    },
    /** Another account: forget this one's focuses. */
    reset(): void {
      writeJSON(LIVE_KEY, null)
      writeJSON(LIVE_DONE_KEY, null)
    },
  }
}
