// Archiving a project archives everything under it, so the automatic archive asks
// about the whole tree (OpenSpec change `hupo-archive-open-tasks`).
import { db } from '../db'
import { archiveProject } from '../ops'
import { descendants } from '../tree'
import type { Project } from '../types'

/** The projects under `id`, at any depth, that archiving it would hide. */
export function hiddenWith(id: string, projects: Project[]): Project[] {
  const live = projects.filter((p) => !p.deleted_at)
  const under = descendants(id, live)
  return live.filter((p) => under.has(p.id) && !p.archived)
}

/** Archive a project and note in `taken` what that changed, so Undo restores exactly that. */
export async function archiveNoting(id: string, taken?: Set<string>): Promise<void> {
  // A parent earlier in the same pass may have taken it already.
  if (taken?.has(id)) return
  if (taken) {
    for (const p of hiddenWith(id, await db.projects.toArray())) taken.add(p.id)
    taken.add(id)
  }
  await archiveProject(id)
}
