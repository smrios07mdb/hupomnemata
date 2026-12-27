// When the daily pass may run, and its Undo (OpenSpec change
// `hupo-archive-open-tasks`). A device that slept or is offline does not know about
// tasks added elsewhere, so the pass decides only on what a sync has just brought.
import { keepProject, runAutoArchive } from '../archive'
import { updateProject } from '../ops'
import { onSyncStatus, syncNow, syncSnapshot } from '../sync'
import type { Project } from '../types'

export interface AutoArchived {
  /** The finished projects, for the notice. */
  named: Project[]
  /** Every project the pass archived, sub-projects included. */
  taken: string[]
}

/** Syncs now; true only if that sync got through. */
async function freshSync(): Promise<boolean> {
  const asked = Date.now()
  await syncNow()
  const { state, lastSyncedAt } = syncSnapshot()
  return (state === 'idle' || state === 'limited') && (lastSyncedAt ?? 0) >= asked
}

/** Tries the daily pass after each good sync, never without one, and adds what it archived to the notice. Returns the unsubscribe. */
export function watchAutoArchive(setRun: (add: (prev: AutoArchived) => AutoArchived) => void): () => void {
  let seen: number | null = null
  let busy = false
  const check = () => {
    const at = syncSnapshot().lastSyncedAt
    if (busy || at === null || at === seen) return
    seen = at
    busy = true
    const taken = new Set<string>()
    void runAutoArchive(Date.now(), undefined, { ready: freshSync, taken })
      .then((named) => {
        if (named.length > 0) setRun((prev) => ({ named: [...prev.named, ...named], taken: [...prev.taken, ...taken] }))
      }, () => undefined)
      .finally(() => { busy = false })
  }
  check()
  return onSyncStatus(check)
}

/** Undo: everything the pass archived comes back, and the finished projects are left alone from now on. */
export async function undoAutoArchive({ named, taken }: AutoArchived): Promise<void> {
  // One after another: each keep rewrites the same skip list.
  for (const p of named) await keepProject(p.id)
  for (const id of taken) await updateProject(id, { archived: false })
}
