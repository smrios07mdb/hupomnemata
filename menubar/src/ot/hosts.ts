/*
 * The two standing tasks sessions are logged on (Hupomnemata P7, D10): a bare
 * focus goes to "Focus (no task)" (Someday, so out of Today and the Inbox),
 * a breathing session to the daily habit "Breathe". Found by exact title
 * among open tasks (a paused "Breathe" is still open), else created with a
 * fixed Idempotency-Key. Their ids are
 * kept in `localStorage['hup:mb:hosts']` and checked on each use, so a
 * deleted or completed host is found or made again.
 */
import { ApiError, type Client } from './client'

export const HOSTS_KEY = 'hup:mb:hosts'

export type HostKind = 'focus' | 'breathe'

export const HOST_TITLE: Record<HostKind, string> = {
  focus: 'Focus (no task)',
  breathe: 'Breathe',
}

export const HOST_KEY: Record<HostKind, string> = {
  focus: 'hupo-host-focus',
  breathe: 'hupo-host-breathe',
}

type HostTask = {
  id: string
  title?: string
  completed_at?: number | string | null
  deleted_at?: number | string | null
  habit?: boolean
  habit_graduated_at?: number | string | null
  habit_paused?: string
  created_at?: number | string | null
}

type Stored = Partial<Record<HostKind, string>>

function readStored(): Stored {
  try {
    const raw = localStorage.getItem(HOSTS_KEY)
    const v: unknown = raw ? JSON.parse(raw) : null
    return v && typeof v === 'object' ? (v as Stored) : {}
  } catch {
    return {}
  }
}

function store(kind: HostKind, id: string | null): void {
  try {
    const next = { ...readStored() }
    if (id) next[kind] = id
    else delete next[kind]
    localStorage.setItem(HOSTS_KEY, JSON.stringify(next))
  } catch {
    // Storage unavailable: found again next time.
  }
}

/**
 * A pause without an end hides the habit with `habit_graduated_at`;
 * `habit_paused` (`FROM..`) is what tells it from a graduated one.
 */
function pausedWithoutEnd(t: HostTask): boolean {
  return /^\d{4}-\d{2}-\d{2}\.\.$/.test(t.habit_paused ?? '')
}

/** Open, not deleted, the exact title; "Breathe" also a habit, not graduated (paused is fine). */
export function fits(kind: HostKind, t: HostTask | null | undefined): t is HostTask {
  if (!t || t.title !== HOST_TITLE[kind] || t.completed_at || t.deleted_at) return false
  return kind === 'focus' || (t.habit === true && (!t.habit_graduated_at || pausedWithoutEnd(t)))
}

export function hostBody(kind: HostKind, today: string): Record<string, unknown> {
  return kind === 'focus'
    ? { title: HOST_TITLE.focus, start: 'someday' }
    : { title: HOST_TITLE.breathe, recurrence: 'every day', due: { date: today }, habit: true }
}

function createdAt(t: HostTask): number {
  const v = t.created_at
  return typeof v === 'number' ? v : typeof v === 'string' ? Date.parse(v) || 0 : 0
}

export type Hosts = {
  /** The host's id: the stored one if it still fits, else found or created. */
  get(kind: HostKind): Promise<string>
  /** Another account: forget both. */
  reset(): void
}

export function createHosts(deps: {
  client: Pick<Client, 'get' | 'create'>
  /** The logical today, `YYYY-MM-DD` ("Breathe" is due from today). */
  today: () => string
  now?: () => number
}): Hosts {
  const { client } = deps
  const now = deps.now ?? (() => Date.now())
  const inFlight = new Map<HostKind, Promise<string>>()

  async function resolve(kind: HostKind): Promise<string> {
    const stored = readStored()[kind]
    if (stored) {
      try {
        const t = await client.get<HostTask>(`/api/v1/tasks/${encodeURIComponent(stored)}`)
        if (fits(kind, t)) return stored
      } catch (e) {
        if (!(e instanceof ApiError && e.status === 404)) throw e
      }
      store(kind, null)
    }
    const list = await client.get<{ tasks?: HostTask[] }>('/api/v1/tasks')
    const found = (list?.tasks ?? []).filter((t) => fits(kind, t)).sort((a, b) => createdAt(a) - createdAt(b))[0]
    if (found) {
      store(kind, found.id)
      return found.id
    }
    const body = hostBody(kind, deps.today())
    let made: HostTask | null = null
    try {
      made = await client.create<HostTask>('/api/v1/tasks', body, HOST_KEY[kind])
    } catch (e) {
      // The key's first task differs (an older due date): make a new one.
      if (!(e instanceof ApiError && e.status === 409)) throw e
    }
    // A replay of a host since deleted, completed or renamed: a fresh key.
    if (!fits(kind, made)) {
      made = await client.create<HostTask>('/api/v1/tasks', body, `${HOST_KEY[kind]}-${now()}`)
    }
    store(kind, made.id)
    return made.id
  }

  return {
    get(kind) {
      let p = inFlight.get(kind)
      if (!p) {
        p = resolve(kind).finally(() => inFlight.delete(kind))
        inFlight.set(kind, p)
      }
      return p
    },
    reset() {
      try {
        localStorage.removeItem(HOSTS_KEY)
      } catch {
        // Storage unavailable.
      }
    },
  }
}
