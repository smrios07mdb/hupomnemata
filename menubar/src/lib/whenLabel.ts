/*
 * The row's "when" chip and the clock text (copied from the old dashboard's
 * `src/lib/whenLabel.ts` at 427bcac, only what the menu bar uses). A due is
 * OpenTodo's `{date, time?}` already read in the Mac's zone; days are
 * counted from the logical today.
 */
export type WhenTone = 'late' | 'today' | 'soon' | 'later'
export type WhenLabel = { text: string; tone: WhenTone; long: string }

const LOCALE = 'en-US'
const DAY_MS = 24 * 60 * 60 * 1000

function fmt(at: Date, options: Intl.DateTimeFormatOptions, timeZone?: string): string {
  // Newer ICU puts U+202F before AM/PM; a plain space keeps labels stable.
  return new Intl.DateTimeFormat(LOCALE, { ...options, timeZone })
    .format(at)
    .replace(/ /g, ' ')
}

/** `9:05 AM` for an instant, in `timeZone` (the Mac's when omitted). */
export function timeText(at: Date, timeZone?: string): string {
  return fmt(at, { hour: 'numeric', minute: '2-digit' }, timeZone)
}

function keyToUtc(key: string): number {
  return Date.parse(`${key}T00:00:00.000Z`)
}

/** Noon UTC of a calendar day: formats as that day in UTC. */
function dayDate(key: string): Date {
  return new Date(keyToUtc(key) + DAY_MS / 2)
}

function toneFor(n: number): WhenTone {
  if (n < 0) return 'late'
  if (n === 0) return 'today'
  return n <= 6 ? 'soon' : 'later'
}

/** `Today` / `Tomorrow` / weekday / `Oct 24` / `3d late`, from a local due. */
export function dueLabel(due: { date: string; time?: string }, today: string): WhenLabel {
  const n = Math.round((keyToUtc(due.date) - keyToUtc(today)) / DAY_MS)
  const at = dayDate(due.date)
  const otherYear = due.date.slice(0, 4) !== today.slice(0, 4)
  const year = otherYear ? { year: 'numeric' as const } : {}
  let text: string
  if (n < 0) text = `${-n}d late`
  else if (n === 0) text = 'Today'
  else if (n === 1) text = 'Tomorrow'
  else if (n <= 6) text = fmt(at, { weekday: 'short' }, 'UTC')
  else text = fmt(at, { month: 'short', day: 'numeric', ...year }, 'UTC')
  let long = fmt(at, { weekday: 'long', month: 'long', day: 'numeric', ...year }, 'UTC')
  if (due.time) {
    const [hh, mm] = due.time.split(':').map(Number)
    long += `, ${fmt(new Date(Date.UTC(2000, 0, 1, hh, mm)), { hour: 'numeric', minute: '2-digit' }, 'UTC')}`
  }
  return { text, tone: toneFor(n), long }
}
