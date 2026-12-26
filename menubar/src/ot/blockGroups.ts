/*
 * Block groups from the server (Hupomnemata P8, change hupo-site-block-groups):
 * `GET/POST /api/v1/block-groups`, `GET/PATCH/DELETE /api/v1/block-groups/{id}`.
 *
 * The server speaks ISO weekdays (1 = Monday … 7 = Sunday); the menu bar's
 * `BlockGroup`, `blocker.ts` and `blockSchedule.ts` keep JS days (0 = Sunday).
 * This file is the one place that maps them. `sortOrder` is the server's
 * `position`; `userId` is the signed-in account's `/me` id.
 *
 * Each successful list is cached in `hup:mb:block-groups` with its owner, so
 * the blocker keeps the last list it read when the server cannot be reached.
 * A cache of another account reads as empty.
 */
import type { BlockGroup } from '../lib/blockGroups'

import { ApiError, type Client } from './client'

export const GROUPS_CACHE_KEY = 'hup:mb:block-groups'

/** Read again every 5 minutes while the web view runs. */
export const REREAD_MS = 5 * 60 * 1000

/** A group as the server answers it. */
export type ServerGroup = {
  id: string
  name: string
  domains: string[]
  enabled: boolean
  blockInFocus: boolean
  blockOnSchedule: boolean
  dailyLimitOn: boolean
  scheduleDays: number[]
  scheduleFrom: string
  scheduleTo: string
  dailyLimitMinutes: number | null
  position: number
  createdAt: number
  updatedAt: number
}

/** The fields a create or a patch may send, in the menu bar's shape (JS days). */
export type GroupInput = Partial<
  Pick<
    BlockGroup,
    | 'name'
    | 'domains'
    | 'enabled'
    | 'blockInFocus'
    | 'blockOnSchedule'
    | 'dailyLimitOn'
    | 'scheduleDays'
    | 'scheduleFrom'
    | 'scheduleTo'
    | 'dailyLimitMinutes'
  >
>

/** ISO weekday (1–7) → JS day (0–6): 7 ↔ 0. */
export const jsDay = (iso: number): number => iso % 7
/** JS day (0–6) → ISO weekday (1–7). */
export const isoDay = (js: number): number => (js === 0 ? 7 : js)

export function fromServer(g: ServerGroup, userId: string): BlockGroup {
  return {
    id: g.id,
    userId,
    name: g.name,
    domains: [...g.domains],
    enabled: g.enabled,
    blockInFocus: g.blockInFocus,
    blockOnSchedule: g.blockOnSchedule,
    scheduleDays: g.scheduleDays.map(jsDay).sort((a, b) => a - b),
    scheduleFrom: g.scheduleFrom,
    scheduleTo: g.scheduleTo,
    dailyLimitOn: g.dailyLimitOn,
    dailyLimitMinutes: g.dailyLimitMinutes ?? 30,
    sortOrder: g.position,
    createdAt: new Date(g.createdAt).toISOString(),
    updatedAt: new Date(g.updatedAt).toISOString(),
  }
}

/** A create or patch body: only the fields given, days as ISO weekdays. */
export function toServer(input: GroupInput): Record<string, unknown> {
  const out: Record<string, unknown> = { ...input }
  if (input.scheduleDays) out.scheduleDays = input.scheduleDays.map(isoDay).sort((a, b) => a - b)
  return out
}

const BASE = '/api/v1/block-groups'

export async function listGroups(client: Client, userId: string): Promise<BlockGroup[]> {
  const r = await client.get<{ blockGroups: ServerGroup[] }>(BASE)
  return r.blockGroups.map((g) => fromServer(g, userId))
}

/** `key` is `hupo-bg-<uuid>`, made once per form so a retry reuses it. */
export async function createGroup(
  client: Client,
  userId: string,
  input: GroupInput,
  key: string,
): Promise<BlockGroup> {
  return fromServer(await client.create<ServerGroup>(BASE, toServer(input), key), userId)
}

export async function patchGroup(
  client: Client,
  userId: string,
  id: string,
  input: GroupInput,
): Promise<BlockGroup> {
  return fromServer(
    await client.patch<ServerGroup>(`${BASE}/${encodeURIComponent(id)}`, toServer(input)),
    userId,
  )
}

export async function deleteGroup(client: Client, id: string): Promise<void> {
  await client.del(`${BASE}/${encodeURIComponent(id)}`)
}

export const newGroupKey = (): string => `hupo-bg-${crypto.randomUUID()}`

type Cached = { readAt: number; owner: string; groups: BlockGroup[] }

/** The last list read for `owner`; another account's list reads as empty. */
export function readCachedGroups(owner: string): BlockGroup[] {
  try {
    const raw = localStorage.getItem(GROUPS_CACHE_KEY)
    if (!raw) return []
    const c = JSON.parse(raw) as Cached
    return c.owner === owner && Array.isArray(c.groups) ? c.groups : []
  } catch {
    return []
  }
}

export function writeCachedGroups(owner: string, groups: BlockGroup[], now = Date.now()): void {
  try {
    const c: Cached = { readAt: now, owner, groups }
    localStorage.setItem(GROUPS_CACHE_KEY, JSON.stringify(c))
  } catch (e) {
    console.error('menubar: block groups not cached', e)
  }
}

export function clearCachedGroups(): void {
  try {
    localStorage.removeItem(GROUPS_CACHE_KEY)
  } catch {
    // Nothing cached.
  }
}

/** The cached list's owner, or null. */
function cachedOwner(): string | null {
  try {
    const raw = localStorage.getItem(GROUPS_CACHE_KEY)
    return raw ? ((JSON.parse(raw) as Cached).owner ?? null) : null
  } catch {
    return null
  }
}

/**
 * One account's groups: `read` asks the server (one read at a time; a call
 * meanwhile shares it), caches a success and answers the list; when the
 * server cannot be reached or fails (network, 5xx, any error but 401) it
 * answers the cached list. A 401 is thrown (the client has already sent the
 * popover back to sign-in). `cached` answers the last list without a read.
 */
export type GroupsStore = {
  read: () => Promise<BlockGroup[]>
  cached: () => BlockGroup[]
  /** The signed-in account's `/me` id, once known. */
  owner: () => Promise<string>
}

export function createGroupsStore(client: Client, meId: () => Promise<string>): GroupsStore {
  let inFlight: Promise<BlockGroup[]> | null = null
  let owner: string | null = null

  async function ownerId(): Promise<string> {
    if (owner) return owner
    const id = await meId()
    // A cache of another account is gone before anything is read for this one.
    const prev = cachedOwner()
    if (prev !== null && prev !== id) clearCachedGroups()
    owner = id
    return id
  }

  async function once(): Promise<BlockGroup[]> {
    let id: string
    try {
      id = await ownerId()
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) throw e
      // Offline at launch: the last list read on this Mac. Sign-out clears
      // it, so it is this token's account.
      console.error('menubar: account not read, using the last block groups', e)
      const prev = cachedOwner()
      return prev === null ? [] : readCachedGroups(prev)
    }
    try {
      const groups = await listGroups(client, id)
      writeCachedGroups(id, groups)
      return groups
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) throw e
      console.error('menubar: block groups not read, using the last list', e)
      return readCachedGroups(id)
    }
  }

  return {
    read() {
      if (inFlight) return inFlight
      inFlight = once().finally(() => {
        inFlight = null
      })
      return inFlight
    },
    cached() {
      const id = owner ?? cachedOwner()
      return id === null ? [] : readCachedGroups(id)
    },
    owner: ownerId,
  }
}
