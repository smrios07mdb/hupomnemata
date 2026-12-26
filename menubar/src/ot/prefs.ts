/*
 * What the menu bar keeps per Mac in `localStorage` (Hupomnemata P6): the
 * server URL, the account preferences read from the export, and the last
 * good task list for offline. Never the token (that is the Keychain's).
 * Every access is guarded: without storage the popover still works.
 */
import type { Client } from './client'
import { readDayStart, type OtProject, type OtTask } from './today'
import { clearCachedGroups } from './blockGroups'

export const SERVER_KEY = 'hup:mb:server'
export const PREFS_KEY = 'hup:mb:ot-prefs'
export const CACHE_KEY = 'hup:mb:ot-cache'

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function write(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage unavailable: kept until restart.
  }
}

export function readServer(): string | null {
  try {
    return localStorage.getItem(SERVER_KEY)
  } catch {
    return null
  }
}

export function saveServer(server: string): void {
  try {
    localStorage.setItem(SERVER_KEY, server)
  } catch {
    // Storage unavailable: asked again at the next start.
  }
}

// ---- account preferences (contract item 5) ----

/** The focus fields (P7 uses them), with the web app's defaults and bounds. */
export type FocusPrefs = {
  workMinutes: number
  shortBreakMinutes: number
  longBreakMinutes: number
  longBreakEvery: number
}

export const FOCUS_DEFAULTS: FocusPrefs = {
  workMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  longBreakEvery: 4,
}

/** web/src/lib/focus/prefs.ts FOCUS_BOUNDS. */
const BOUNDS = {
  focus_work_minutes: [1, 180],
  focus_short_break_minutes: [1, 180],
  focus_long_break_minutes: [1, 180],
  focus_long_break_every: [1, 12],
} as const

export type AccountPrefs = {
  /** When the export was read, Unix ms. */
  fetchedAt: number
  /** `user_prefs.day_start` in minutes after midnight. */
  dayStart: number
  focus: FocusPrefs
}

export const PREFS_DEFAULTS: AccountPrefs = {
  fetchedAt: 0,
  dayStart: 0,
  focus: FOCUS_DEFAULTS,
}

/** Read the export again after this long. */
export const PREFS_MAX_AGE_MS = 24 * 60 * 60 * 1000

type PrefsRow = Partial<Record<keyof typeof BOUNDS | 'day_start', unknown>>

function num(field: keyof typeof BOUNDS, v: unknown, fallback: number): number {
  const [min, max] = BOUNDS[field]
  return typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : fallback
}

/** The preferences a `user_prefs` row means; a missing row means the defaults. */
export function prefsFromRow(row: PrefsRow | null | undefined, fetchedAt: number): AccountPrefs {
  return {
    fetchedAt,
    dayStart: readDayStart(row?.day_start),
    focus: {
      workMinutes: num('focus_work_minutes', row?.focus_work_minutes, FOCUS_DEFAULTS.workMinutes),
      shortBreakMinutes: num('focus_short_break_minutes', row?.focus_short_break_minutes, FOCUS_DEFAULTS.shortBreakMinutes),
      longBreakMinutes: num('focus_long_break_minutes', row?.focus_long_break_minutes, FOCUS_DEFAULTS.longBreakMinutes),
      longBreakEvery: num('focus_long_break_every', row?.focus_long_break_every, FOCUS_DEFAULTS.longBreakEvery),
    },
  }
}

export function readAccountPrefs(): AccountPrefs {
  const p = read<AccountPrefs>(PREFS_KEY)
  if (!p || typeof p.fetchedAt !== 'number') return PREFS_DEFAULTS
  return prefsFromRow(
    {
      day_start: `${String(Math.floor(p.dayStart / 60)).padStart(2, '0')}:${String(p.dayStart % 60).padStart(2, '0')}`,
      focus_work_minutes: p.focus?.workMinutes,
      focus_short_break_minutes: p.focus?.shortBreakMinutes,
      focus_long_break_minutes: p.focus?.longBreakMinutes,
      focus_long_break_every: p.focus?.longBreakEvery,
    },
    p.fetchedAt,
  )
}

/**
 * Read `GET /api/v1/export` when forced (sign-in) or when the stored copy is
 * older than a day; keep `user_prefs[0]`. A failure keeps what is stored.
 */
export async function refreshAccountPrefs(
  client: Pick<Client, 'get'>,
  now: number,
  force = false,
): Promise<AccountPrefs> {
  const stored = readAccountPrefs()
  if (!force && stored.fetchedAt > 0 && now - stored.fetchedAt < PREFS_MAX_AGE_MS) return stored
  const exp = await client.get<{ user_prefs?: PrefsRow[] }>('/api/v1/export')
  const next = prefsFromRow(exp?.user_prefs?.[0], now)
  write(PREFS_KEY, next)
  return next
}

// ---- the offline copy ----

export type CachedToday = {
  server: string
  /** When it was read, Unix ms. */
  at: number
  me: { id: string; keepOpenSubtasks: boolean }
  /** Open tasks, and those completed this session, trimmed to what Today reads. */
  tasks: OtTask[]
  projects: OtProject[]
}

const TASK_FIELDS = [
  'id', 'title', 'project_id', 'parent_id', 'priority', 'position', 'due', 'deadline', 'start', 'start_time', 'evening',
  'completed_at', 'deleted_at', 'habit', 'habit_graduated_at', 'assignee_id', 'recurrence', 'estimate_minutes',
] as const

export function trimTask(t: OtTask): OtTask {
  const out: Record<string, unknown> = {}
  for (const k of TASK_FIELDS) if (t[k] !== undefined) out[k] = t[k]
  return out as OtTask
}

export function readCache(server: string): CachedToday | null {
  const c = read<CachedToday>(CACHE_KEY)
  return c && c.server === server && Array.isArray(c.tasks) ? c : null
}

export function saveCache(c: CachedToday): void {
  write(CACHE_KEY, c)
}

/** Signed out: the next account never sees this one's list. */
export function clearAccountData(): void {
  write(CACHE_KEY, null)
  write(PREFS_KEY, null)
  clearCachedGroups()
}
