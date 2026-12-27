// Hupomnemata only (OpenSpec change sync-keeps-every-change, D1).
//
// applyOps skips ops of an entity kind this build does not know, and the cursor
// passes them. So the device records the kinds it knows. After an update that
// adds one, the sync loop asks once for the past ops of the new kinds only.
import { db, getMeta, setMeta } from '../db'
import { KNOWN_KINDS_META } from '../sync'
import { ENTITIES, type SyncResponse } from '../types'

const PROGRESS = 'pastKindsAfter'

/** The kinds that came after this fork's first build, for a device that recorded none yet. */
const SINCE_FIRST_BUILD: readonly string[] = ['goal', 'goal_link', 'goal_metric_entry', 'resurface']

/** The request: the kinds to catch up on, after the last page applied. */
export interface PastKinds { kinds: string[]; after: number }
type PastKindsPage = NonNullable<SyncResponse['pastKinds']>

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((k) => b.includes(k))

/** What to ask for with this exchange, or undefined when nothing is missing. The sync loop calls it past cursor 0 only. */
export async function pastKindsWanted(): Promise<PastKinds | undefined> {
  const known = await getMeta<string[] | null>(KNOWN_KINDS_META, null)
  const had = known ?? ENTITIES.filter((k) => !SINCE_FIRST_BUILD.includes(k))
  const kinds = ENTITIES.filter((k) => !had.includes(k))
  if (kinds.length === 0) {
    await finish()
    return undefined
  }
  const progress = await getMeta<PastKinds | null>(PROGRESS, null)
  return { kinds, after: progress && same(progress.kinds, kinds) ? progress.after : 0 }
}

/** Records an applied page. A server that does not answer (an older one) is asked again next time. */
export async function pastKindsApplied(asked: PastKinds | undefined, page: PastKindsPage | undefined): Promise<void> {
  if (!asked || !page) return
  if (page.more) await setMeta(PROGRESS, { kinds: asked.kinds, after: page.after })
  else await finish()
}

async function finish(): Promise<void> {
  await db.transaction('rw', db.meta, async () => {
    await setMeta(KNOWN_KINDS_META, [...ENTITIES])
    await db.meta.delete(PROGRESS)
  })
}

/** The answer's page, or undefined when it is missing or malformed: then nothing counts as applied. */
export function pageOf(v: unknown): PastKindsPage | undefined {
  if (typeof v !== 'object' || v === null) return undefined
  const p = v as PastKindsPage
  const ok = Array.isArray(p.ops) && p.ops.every((o) => typeof o === 'object' && o !== null) && Number.isFinite(p.after) && typeof p.more === 'boolean'
  return ok ? p : undefined
}
