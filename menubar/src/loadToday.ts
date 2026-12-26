/*
 * One Today read for the popover (Hupomnemata P6): `GET /api/v1/tasks` and
 * `GET /api/v1/projects`, filtered on the Mac with the web app's rule
 * (`ot/today.ts`). `/me` is read with each list, so a change of the
 * open-subtasks preference on another device reaches the next check-off. The
 * account preferences (`day_start`) come from the export at most once a day
 * (`ot/prefs.ts`).
 *
 * A good read is cached; when the server cannot be reached the cache is
 * shown and `offline` says so. A 401 is not offline: it throws, and the
 * client has already announced it (back to sign-in).
 */
import { ApiError, type Client, type Me } from './ot/client'
import {
  readAccountPrefs,
  readCache,
  refreshAccountPrefs,
  saveCache,
  trimTask,
  type CachedToday,
} from './ot/prefs'
import { deviceZone, logicalDay, wallMinute, type OtProject, type OtTask } from './ot/today'
import { buildTodayView, type TodayView } from './todayView'

export type TodayLoad = {
  view: TodayView
  offline: boolean
  /** The tasks the view was built from (subtasks for a check-off). */
  tasks: OtTask[]
  me: { id: string; keepOpenSubtasks: boolean }
  /** The logical today the view was built for. */
  today: string
}

export type TodaySource = {
  client: Pick<Client, 'get' | 'server'>
  /** The last one read, kept when only `/me` fails. */
  me: { id: string; keepOpenSubtasks: boolean } | null
  now?: () => number
  zone?: () => string
}

/** Not a server answer: the request never got one. */
function unreachable(e: unknown): boolean {
  return !(e instanceof ApiError) || e.status >= 500
}

function build(c: CachedToday, keep: ReadonlySet<string> | undefined, now: number, zone: string) {
  const today = logicalDay(now, readAccountPrefs().dayStart)
  return {
    today,
    view: buildTodayView({
      tasks: c.tasks,
      projects: c.projects,
      ctx: { today, zone, clock: wallMinute(now), me: c.me.id },
      keep,
    }),
  }
}

export async function loadToday(
  src: TodaySource,
  keep?: ReadonlySet<string>,
): Promise<TodayLoad> {
  const now = (src.now ?? Date.now)()
  const zone = (src.zone ?? deviceZone)()
  const { client } = src
  let fresh: CachedToday
  try {
    let me = src.me
    try {
      const m = await client.get<Me>('/api/v1/me')
      me = { id: m.user.id, keepOpenSubtasks: !!m.keep_open_subtasks }
      src.me = me
    } catch (e) {
      if (!me || !unreachable(e)) throw e
      console.error('menubar: account not read', e instanceof Error ? e.message : e)
    }
    // The day boundary; a failure keeps the stored value.
    await refreshAccountPrefs(client, now).catch((e: unknown) => {
      if (e instanceof ApiError && e.status === 401) throw e
      console.error('menubar: preferences not read', e instanceof Error ? e.message : e)
    })
    const [t, p] = await Promise.all([
      client.get<{ tasks: OtTask[] }>('/api/v1/tasks'),
      client.get<{ projects: OtProject[] }>('/api/v1/projects'),
    ])
    fresh = {
      server: client.server,
      at: now,
      me,
      // Open tasks, and those completed this session (shown struck).
      tasks: (t.tasks ?? [])
        .filter((x) => !x.deleted_at && (!x.completed_at || keep?.has(x.id)))
        .map(trimTask),
      projects: (p.projects ?? [])
        .filter((x) => !x.deleted_at)
        .map(({ id, name, color, archived }) => ({ id, name, color, archived })),
    }
    saveCache(fresh)
  } catch (e) {
    if (!unreachable(e)) throw e
    const cached = readCache(client.server)
    if (!cached) throw e
    const { view, today } = build(cached, keep, now, zone)
    return { view, offline: true, tasks: cached.tasks, me: src.me ?? cached.me, today }
  }
  const { view, today } = build(fresh, keep, now, zone)
  return { view, offline: false, tasks: fresh.tasks, me: fresh.me, today }
}
