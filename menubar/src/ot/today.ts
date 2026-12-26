/*
 * OpenTodo's Today rule, ported for the menu bar (Hupomnemata P6, D2).
 *
 * The same rule as the web app's `inToday`, `isStarted`, `overdueInToday` and
 * `hardDate` (web/src/lib/views.ts), `startMoment` (web/src/lib/startClock.ts), `todayList`, `withoutArchived`,
 * `assignedToSomeoneElse` and `groupToday` (web/src/lib/dayLists.ts),
 * `logicalDay`, `localDueOf` and `compareDue` (web/src/lib/dates.ts),
 * `readDayStart` (web/src/lib/userPrefs.ts) and `compareDueThenPriority`
 * (web/src/lib/ordering.ts). Nothing is imported from the web app: it pulls
 * in Dexie. `web/src/lib/hupo/today.cases.json` is run against both this
 * file and the web functions, so an upstream change to the rule fails there.
 *
 * Pure: the viewer's zone, the logical today and the clock are arguments.
 */

export type Due = { date: string; time?: string; tz?: string }

/** The task fields the menu bar reads (`GET /api/v1/tasks`). */
export type OtTask = {
  id: string
  title: string
  project_id: string | null
  parent_id?: string | null
  priority: number
  position: number
  due: Due | null
  deadline?: string | null
  start?: string | null
  /** `HH:MM` a dated `start` begins at. */
  start_time?: string | null
  evening?: boolean
  completed_at: number | null
  deleted_at?: number | null
  habit?: boolean
  habit_graduated_at?: number | null
  assignee_id?: string | null
  recurrence?: string | null
  estimate_minutes?: number | null
}

export type OtProject = {
  id: string
  name: string
  color?: string
  archived: boolean
  deleted_at?: number | null
}

// ---- the logical day ----

const pad = (n: number) => String(n).padStart(2, '0')

/** Local calendar date as YYYY-MM-DD (web `todayISO`). */
export function todayISO(now = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** `iso` plus `days` calendar days (web `addDaysISO`). */
export function addDaysISO(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  return todayISO(new Date(y, m - 1, d + days))
}

/**
 * `user_prefs.day_start` in minutes after midnight: `HH:MM` from 00:00 to
 * 06:00; anything else reads as 0 (web `readDayStart`).
 */
export function readDayStart(value: unknown): number {
  const m = /^(\d{2}):([0-5]\d)$/.exec(typeof value === 'string' ? value : '')
  if (!m) return 0
  const minutes = Number(m[1]) * 60 + Number(m[2])
  return minutes <= 360 ? minutes : 0
}

/** The logical day of an instant: its local date, or the day before while before `dayStart` (web `logicalDay`). */
export function logicalDay(ms: number, dayStart = 0): string {
  const d = new Date(ms)
  const iso = todayISO(d)
  return dayStart > 0 && d.getHours() * 60 + d.getMinutes() < dayStart ? addDaysISO(iso, -1) : iso
}

/** The local wall time as `HH:MM`. */
export function hhmmOf(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** The local wall minute `YYYY-MM-DDTHH:MM`, which timed starts are read against (web `wallMinute`). */
export function wallMinute(ms: number): string {
  const d = new Date(ms)
  return `${todayISO(d)}T${hhmmOf(d)}`
}

/** The Mac's IANA zone. */
export function deviceZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
}

// ---- zoned dues ----

const DAY_MS = 86_400_000
const formatters = new Map<string, Intl.DateTimeFormat>()

function formatter(zone: string): Intl.DateTimeFormat {
  let f = formatters.get(zone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    })
    formatters.set(zone, f)
  }
  return f
}

function wallOf(ms: number, zone: string): number[] {
  const out = [0, 0, 0, 0, 0, 0]
  const idx: Record<string, number> = { year: 0, month: 1, day: 2, hour: 3, minute: 4, second: 5 }
  for (const p of formatter(zone).formatToParts(new Date(ms))) {
    if (p.type in idx) out[idx[p.type]] = Number(p.value)
  }
  if (out[3] === 24) out[3] = 0
  return out
}

function offsetAt(ms: number, zone: string): number {
  const [y, m, d, hh, mm, ss] = wallOf(ms, zone)
  return Date.UTC(y, m - 1, d, hh, mm, ss) - Math.floor(ms / 1000) * 1000
}

/** The instant of wall time `date` `time` in `zone` (web `zonedInstant`). */
export function zonedInstant(date: string, time: string, zone: string): number {
  const [y, mo, d] = date.split('-').map(Number)
  const [hh, mm] = time.split(':').map(Number)
  const wall = Date.UTC(y, mo - 1, d, hh, mm)
  const before = offsetAt(wall - DAY_MS, zone)
  const after = offsetAt(wall + DAY_MS, zone)
  let best: number | null = null
  for (const o of [before, after]) {
    const c = wall - o
    if (offsetAt(c, zone) === o && (best === null || c < best)) best = c
  }
  if (best !== null) return best
  let lo = wall - after
  let hi = wall - before
  while (hi - lo > 1000) {
    const mid = lo + Math.floor((hi - lo) / 2000) * 1000
    if (offsetAt(mid, zone) === before) lo = mid
    else hi = mid
  }
  return hi
}

function isZoned(due: Due | null | undefined): due is Due & { time: string; tz: string } {
  return !!due && !!due.tz && !!due.time
}

/** The due as seen in `zone`: a floating due as it is, a zoned one converted (web `localDueOf`). */
export function localDueOf(due: Due, zone: string): Due
export function localDueOf(due: Due | null | undefined, zone: string): Due | null
export function localDueOf(due: Due | null | undefined, zone: string): Due | null {
  if (!due) return null
  if (!isZoned(due)) return due
  try {
    const [y, m, d, hh, mm] = wallOf(zonedInstant(due.date, due.time, due.tz), zone)
    return { date: `${String(y).padStart(4, '0')}-${pad(m)}-${pad(d)}`, time: `${pad(hh)}:${pad(mm)}` }
  } catch {
    return { date: due.date, time: due.time }
  }
}

// ---- membership ----

type Dated = Pick<OtTask, 'completed_at' | 'due' | 'deadline' | 'start' | 'start_time'>

/** A start that has come: the date, and on the logical today its time too (web `isStarted`). */
export function isStarted(item: Pick<OtTask, 'start' | 'start_time'>, today: string, clock: string): boolean {
  const { start, start_time: time } = item
  if (!start || start === 'someday' || start > today) return false
  return !(start === today && time && `${start}T${time}` > clock)
}

function hardDate(task: Pick<OtTask, 'due' | 'deadline'>, today: string, zone: string): boolean {
  const deadline = task.deadline ?? null
  return (!!task.due && localDueOf(task.due, zone).date <= today) || (deadline !== null && deadline <= today)
}

/** Open, and due or deadline on or before today, or started (web `inToday`). */
export function inToday(item: Dated, today: string, zone: string, clock: string): boolean {
  if (item.completed_at) return false
  return hardDate(item, today, zone) || isStarted(item, today, clock)
}

/** The Earlier group: due before today, or deadline passed and not due today (web `overdueInToday`). */
export function overdueInToday(item: Dated, today: string, zone: string): boolean {
  const due = item.due ? localDueOf(item.due, zone).date : null
  const deadline = item.deadline ?? null
  return (due !== null && due < today) || (deadline !== null && deadline < today && due !== today)
}

/** Tasks of archived projects and graduated habits out (web `withoutArchived`). */
export function withoutArchived(tasks: readonly OtTask[], projects: readonly Pick<OtProject, 'id' | 'archived'>[]): OtTask[] {
  const hidden = new Set(projects.filter((p) => p.archived).map((p) => p.id))
  return tasks.filter((t) => t.habit_graduated_at == null && (!t.project_id || !hidden.has(t.project_id)))
}

/** Assigned to someone other than `me` (web `assignedToSomeoneElse`). */
export function assignedToSomeoneElse(task: Pick<OtTask, 'assignee_id'>, me: string | null | undefined): boolean {
  return !!me && !!task.assignee_id && task.assignee_id !== me
}

// ---- order ----

function compareDue(a: Due | null, b: Due | null, zone: string): number {
  if (!a && !b) return 0
  if (!a) return 1
  if (!b) return -1
  const la = localDueOf(a, zone)
  const lb = localDueOf(b, zone)
  if (la.date !== lb.date) return la.date < lb.date ? -1 : 1
  const ta = la.time ?? '99:99'
  const tb = lb.time ?? '99:99'
  return ta < tb ? -1 : ta > tb ? 1 : 0
}

/** Due date and time, then priority, then position, then id (web `compareDueThenPriority`). */
export function compareDueThenPriority(zone: string) {
  return (a: OtTask, b: OtTask): number =>
    compareDue(a.due, b.due, zone) || a.priority - b.priority || a.position - b.position || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}

export type TodayContext = {
  /** The logical today, `YYYY-MM-DD`. */
  today: string
  /** The viewer's zone, for zoned dues. */
  zone: string
  /** The local wall minute now (`wallMinute`). */
  clock: string
  /** The signed-in user's id. */
  me?: string | null
}

/**
 * Today as the web app lists it: deleted tasks, archived projects and
 * graduated habits out, then `todayList` (membership, assignee, order).
 * Habits are still in: the web app shows them as cards.
 */
export function todayList(tasks: readonly OtTask[], projects: readonly OtProject[], ctx: TodayContext): OtTask[] {
  const live = withoutArchived(tasks.filter((t) => !t.deleted_at), projects)
  return live
    .filter((t) => inToday(t, ctx.today, ctx.zone, ctx.clock) && !assignedToSomeoneElse(t, ctx.me))
    .sort(compareDueThenPriority(ctx.zone))
}

/**
 * The web app's Today groups in screen order (web `groupToday` without day
 * parts and without the Blocked group): Earlier, the day, This Evening.
 */
export function groupToday(list: readonly OtTask[], ctx: TodayContext): { earlier: OtTask[]; day: OtTask[]; evening: OtTask[] } {
  const earlier = list.filter((t) => overdueInToday(t, ctx.today, ctx.zone))
  const rest = list.filter((t) => !overdueInToday(t, ctx.today, ctx.zone))
  return { earlier, day: rest.filter((t) => !t.evening), evening: rest.filter((t) => t.evening) }
}

/** The menu bar's Today: the web list without habits (D3), grouped. */
export function menubarToday(tasks: readonly OtTask[], projects: readonly OtProject[], ctx: TodayContext) {
  return groupToday(todayList(tasks, projects, ctx).filter((t) => !t.habit), ctx)
}
