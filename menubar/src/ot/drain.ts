/*
 * The ledger drain (Hupomnemata P7). The shell keeps each finished focus and
 * breathing session (`sessions.rs`) until this has written it and answered
 * `sessions_ack([seq])`. Rows go oldest first; a row is acknowledged only
 * after every write for it answered 2xx. A 401 stops the drain (the client
 * signs out); any other failure stops it and keeps the row for the next
 * trigger. One drain runs at a time.
 *
 * - A focus row whose focus has a live segment with an id (`ot/live.ts`)
 *   writes no entry: its segments still running as ours close at the row's
 *   end. Partly failed segments under-count, never double.
 * - Any other focus row is one closed entry, startedAt + activeMs, on its
 *   task or "Focus (no task)"; a 404 on the task moves it to the host with
 *   `· was: <title>`.
 * - A meditation row is one closed entry on "Breathe", then the habit log
 *   for the row's local date. A 400 about the date (a day before the habit
 *   existed) is logged and the row still acknowledged.
 *
 * Keys derive from the row: `hupo-te-<kind>-<startedAt>`. Ledger rows carry
 * no uuid and `seq` restarts once the file empties, but only one focus and
 * one breathing session run at a time on a Mac, so kind + start is unique;
 * the server replays a key it has seen, so a retry after a quit or a kill
 * writes nothing twice.
 *
 * Before the first write of a sign-in, the account is compared with
 * `hup:mb:ledger-owner`: another account's rows are cleared, never written.
 */
import type { LedgerRow } from '../native'
import { ApiError, type Client, type Me } from './client'
import type { Hosts } from './hosts'
import type { Live } from './live'
import { deviceZone } from './today'

export const OWNER_KEY = 'hup:mb:ledger-owner'

export type Ledger = {
  pending: () => Promise<LedgerRow[]>
  ack: (seqs: number[]) => Promise<unknown>
  clear: () => Promise<void>
}

export function entryKey(row: Pick<LedgerRow, 'kind' | 'startedAt'>): string {
  return `hupo-te-${row.kind}-${row.startedAt}`
}

export function entryNote(row: Pick<LedgerRow, 'kind' | 'outcome'>): string {
  return `${row.kind === 'focus' ? 'pomodoro' : 'breathe'} · ${row.outcome}`
}

/** The Mac's local calendar date of `ms`, `YYYY-MM-DD`. */
export function localDate(ms: number): string {
  const d = new Date(ms)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

function readOwner(): string | null {
  try {
    return localStorage.getItem(OWNER_KEY)
  } catch {
    return null
  }
}

function saveOwner(id: string): void {
  try {
    localStorage.setItem(OWNER_KEY, id)
  } catch {
    // Storage unavailable: checked again next start.
  }
}

const isApi = (e: unknown, status: number, code?: string) =>
  e instanceof ApiError && e.status === status && (code === undefined || e.code === code)

export type Drain = ReturnType<typeof createDrain>

export function createDrain(deps: {
  client: Pick<Client, 'get' | 'create' | 'post'>
  ledger: Ledger
  live: Pick<Live, 'closeFor' | 'flush' | 'reset'>
  hosts: Pick<Hosts, 'get' | 'reset'>
  zone?: () => string
  /** Once the account is known to own the ledger (the live focus may start). */
  onOwner?: () => void
}) {
  const { client, ledger, live, hosts } = deps
  const zone = deps.zone ?? deviceZone
  let owner: Promise<void> | null = null
  let running: Promise<void> | null = null
  let again = false

  /** `/me`: a different user than the last to drain clears the ledger first. */
  function ensureOwner(): Promise<void> {
    owner ??= checkOwner().catch((e: unknown) => {
      owner = null
      throw e
    })
    return owner
  }

  async function checkOwner(): Promise<void> {
    const me = await client.get<Me>('/api/v1/me')
    const id = me?.user?.id
    if (!id) throw new Error('no user id from /me')
    const prev = readOwner()
    if (prev && prev !== id) {
      await ledger.clear()
      live.reset()
      hosts.reset()
    }
    saveOwner(id)
    deps.onOwner?.()
  }

  async function closedEntry(body: Record<string, unknown>, key: string): Promise<void> {
    await client.create('/api/v1/time-entries', body, key)
  }

  async function writeRow(row: LedgerRow): Promise<void> {
    const key = entryKey(row)
    const note = entryNote(row)
    const startedAt = row.startedAt
    const endedAt = row.startedAt + row.activeMs
    if (row.kind === 'focus') {
      if (await live.closeFor(row.startedAt, row.endedAt)) return
      if (!row.taskId) {
        await closedEntry({ taskId: await hosts.get('focus'), startedAt, endedAt, note }, key)
        return
      }
      try {
        await closedEntry({ taskId: row.taskId, startedAt, endedAt, note }, key)
      } catch (e) {
        if (!isApi(e, 404, 'not_found')) throw e
        const was = row.taskTitle || row.taskId
        await closedEntry({ taskId: await hosts.get('focus'), startedAt, endedAt, note: `${note} · was: ${was}` }, key)
      }
      return
    }
    const breathe = await hosts.get('breathe')
    await closedEntry({ taskId: breathe, startedAt, endedAt, note }, key)
    try {
      await client.post(`/api/v1/habits/${encodeURIComponent(breathe)}/log`, {
        state: 'done',
        date: localDate(row.startedAt),
        timezone: zone(),
      })
    } catch (e) {
      if (!(isApi(e, 400, 'invalid_input') && /date/i.test((e as Error).message))) throw e
      console.warn('menubar: breathing day not logged', localDate(row.startedAt), (e as Error).message)
    }
  }

  /** One pass; false when it stopped on a failure. */
  async function once(): Promise<boolean> {
    try {
      await ensureOwner()
      await live.flush()
      const rows = await ledger.pending()
      for (const row of rows) {
        await writeRow(row)
        await ledger.ack([row.seq])
      }
      return true
    } catch (e) {
      console.error('menubar: sessions not written', e instanceof Error ? e.message : e)
      return false
    }
  }

  function drain(): Promise<void> {
    if (running) {
      again = true
      return running
    }
    running = (async () => {
      let ok = true
      do {
        again = false
        ok = await once()
      } while (again && ok)
    })().finally(() => {
      running = null
    })
    return running
  }

  return {
    /** Write what the ledger holds. Never rejects. */
    drain,
    /** A drain given up on after `ms` (sign-out, quit). */
    drainWithin(ms: number): Promise<void> {
      return new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, ms)
        void drain().finally(() => {
          clearTimeout(timer)
          resolve()
        })
      })
    },
    /** Check the account now (before the live focus may write). */
    ensureOwner: () => ensureOwner(),
  }
}
