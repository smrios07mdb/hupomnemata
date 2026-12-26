/*
 * Pomodoro settings (chunk 94, D7; Hupomnemata P7). The four lengths are the
 * account's: `user_prefs` as `ot/prefs.ts` read it (sign-in, then at most
 * daily), with the web app's defaults, clamped into the shell's ranges
 * (`Config::validated` in `pomodoro.rs`), which rejects anything else. Only
 * `compact` stays per Mac, in `localStorage['hup:mb:pomodoro']`.
 *
 * Settings only: a running session's state is never stored here. Rust is the
 * only truth for that.
 */
import { readAccountPrefs, type FocusPrefs } from './ot/prefs'

export const POMODORO_KEY = 'hup:mb:pomodoro'

export type PomodoroConfig = {
  /** Minutes of focus. */
  focus: number
  /** Minutes of short break. */
  short: number
  /** Minutes of long break. */
  long: number
  /** A long break after every this-many focus sessions. */
  every: number
  /** Tray text in whole minutes (`17m`) instead of `16:48`. */
  compact: boolean
}

export const DEFAULT_POMODORO: PomodoroConfig = {
  focus: 25,
  short: 5,
  long: 15,
  every: 4,
  compact: false,
}

/** The shell's ranges (`Config::validated`). */
export const POMODORO_RANGE = {
  focus: [1, 180],
  short: [1, 60],
  long: [1, 90],
  every: [1, 12],
} as const

const RANGE = POMODORO_RANGE

function clamp(key: keyof typeof RANGE, v: number): number {
  const [min, max] = RANGE[key]
  return Math.min(max, Math.max(min, Math.round(v)))
}

/** The account's lengths in the shell's ranges (server 120 → 90 for a long break). */
export function lengthsFrom(focus: FocusPrefs): Omit<PomodoroConfig, 'compact'> {
  return {
    focus: clamp('focus', focus.workMinutes),
    short: clamp('short', focus.shortBreakMinutes),
    long: clamp('long', focus.longBreakMinutes),
    every: clamp('every', focus.longBreakEvery),
  }
}

function readCompact(): boolean {
  try {
    const raw = localStorage.getItem(POMODORO_KEY)
    const stored: unknown = raw ? JSON.parse(raw) : null
    if (stored && typeof stored === 'object') {
      const c = (stored as Record<string, unknown>).compact
      if (typeof c === 'boolean') return c
    }
  } catch {
    // Unreadable or malformed: the default stands.
  }
  return DEFAULT_POMODORO.compact
}

export function readPomodoroPrefs(): PomodoroConfig {
  return { ...lengthsFrom(readAccountPrefs().focus), compact: readCompact() }
}

/** Only `compact` is this Mac's to set; the lengths are the account's. */
export function savePomodoroPrefs(config: Pick<PomodoroConfig, 'compact'>): void {
  try {
    localStorage.setItem(POMODORO_KEY, JSON.stringify({ compact: config.compact }))
  } catch {
    // Storage unavailable: the setting holds until restart.
  }
}
