/*
 * Stretching videos (`hupo-menubar-stretch`): per Mac, in the web view's
 * `localStorage['hup:mb:stretch']`. Only a video's 11-character id is kept;
 * the shell builds the YouTube address from it (`src-tauri/src/stretch.rs`),
 * so no pasted text is ever opened.
 */

export type StretchVideo = { id: string; name: string; minutes: number | null }

export const STRETCH_KEY = 'hup:mb:stretch'
export const NAME_MAX = 60
export const MINUTES_MAX = 600

/** The shell's own pattern (`watch_url`): nothing else is opened. */
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/
const HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be']

/**
 * The videos a Mac starts with, two each of about 5, 10 and 20 minutes. Each
 * was checked on youtube.com on 2026-12-22: public, this channel, this length.
 */
export const STARTING_VIDEOS: readonly StretchVideo[] = [
  { id: 'HtJv4Gv5HTQ', name: 'Full body cool down · Tom Peto', minutes: 6 },
  { id: 'whf9pRHbH0o', name: 'Stretching routine · Strength Side', minutes: 6 },
  { id: 'LOmgwJhVDEg', name: 'Standing reset · Yoga With Adriene', minutes: 10 },
  { id: 'yLDAHd_C7G0', name: 'Daily stretch · MadFit', minutes: 11 },
  { id: 'DCdKTMlatYw', name: 'Beginner routine · Tom Merrick', minutes: 20 },
  { id: 'KjednnUNNjA', name: 'Flexibility · Anna McNulty', minutes: 21 },
]

/**
 * The video a pasted link names, or `null`. Only `https` on youtube.com or
 * youtu.be, with no user name or port: `watch?v=`, `youtu.be/`, `shorts/`,
 * `live/`.
 */
export function videoId(input: string): string | null {
  const s = input.trim()
  // The URL parser would also take `https:youtube.com` and backslashes.
  if (!/^https:\/\//i.test(s) || s.includes('\\')) return null
  let url: URL
  try {
    url = new URL(s)
  } catch {
    return null
  }
  if (url.username || url.password || url.port) return null
  if (!HOSTS.includes(url.hostname)) return null
  const parts = url.pathname.split('/').slice(1)
  if (parts.at(-1) === '') parts.pop()
  let id: string | null | undefined = null
  if (url.hostname === 'youtu.be') {
    if (parts.length === 1) id = parts[0]
  } else if (parts.length === 1 && parts[0] === 'watch') {
    id = url.searchParams.get('v')
  } else if (parts.length === 2 && (parts[0] === 'shorts' || parts[0] === 'live')) {
    id = parts[1]
  }
  return id && VIDEO_ID.test(id) ? id : null
}

export function validName(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const t = v.trim()
  return t.length >= 1 && t.length <= NAME_MAX ? t : null
}

export function validMinutes(v: unknown): v is number {
  return Number.isInteger(v) && (v as number) >= 1 && (v as number) <= MINUTES_MAX
}

function readVideo(v: unknown): StretchVideo | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const name = validName(o.name)
  if (!name || typeof o.id !== 'string' || !VIDEO_ID.test(o.id)) return null
  return { id: o.id, name, minutes: validMinutes(o.minutes) ? o.minutes : null }
}

/** The stored list, an emptied one too; nothing stored: the starting videos. */
export function readStretch(): StretchVideo[] {
  try {
    const raw = localStorage.getItem(STRETCH_KEY)
    const stored: unknown = raw ? JSON.parse(raw) : null
    if (Array.isArray(stored)) {
      const out: StretchVideo[] = []
      for (const item of stored) {
        const v = readVideo(item)
        if (v && !out.some((o) => o.id === v.id)) out.push(v)
      }
      return out
    }
  } catch {
    // Unreadable or malformed: the starting videos stand.
  }
  return [...STARTING_VIDEOS]
}

export function saveStretch(list: StretchVideo[]): void {
  try {
    localStorage.setItem(STRETCH_KEY, JSON.stringify(list))
  } catch {
    // Storage unavailable: the list holds until restart.
  }
}

/** The list with the video at `from` one place up (-1) or down (+1). */
export function moveVideo(list: StretchVideo[], from: number, by: -1 | 1): StretchVideo[] {
  const to = from + by
  if (from < 0 || from >= list.length || to < 0 || to >= list.length) return list
  const next = [...list]
  ;[next[from], next[to]] = [next[to], next[from]]
  return next
}
