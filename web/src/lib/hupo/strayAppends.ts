// Fork (hupo-note-writes): an app from before project notes took appends keeps one it
// receives as a plain `appends.<id>` key of the project's row, and its cursor moves on. Once
// updated, the app folds that text into the note here, so nothing an assistant added is lost.
import { db } from '../db'
import { decryptIncoming } from '../e2eeSync'
import { UNDECRYPTABLE } from '../e2ee'
import { appendId, foldNote } from '../ops'
import type { Op, Project, RowEncryption } from '../types'

type Stored = Project & Record<string, unknown> & { _e2ee?: RowEncryption }

const strayKeys = (row: Stored) => Object.keys(row).filter((k) => appendId(k) !== null)

/** The databases already looked at since the app started: no other version writes such keys meanwhile. */
const done = new Set<string>()

export async function foldStrayAppends(): Promise<void> {
  const name = db.name
  if (done.has(name)) return
  const rows = ((await db.projects.toArray()) as Stored[]).filter((p) => strayKeys(p).length > 0)
  let left = false
  for (const row of rows) {
    const ops = strayKeys(row).filter((f) => typeof row[f] === 'string' && row[f]).map((f): Op => {
      const c = row._clock?.[f]
      return { id: f, entity: 'project', entityId: row.id, field: f, value: row[f], ts: c?.ts ?? 0, device: c?.device ?? '' }
    })
    const opened = await decryptIncoming(ops)
    await db.transaction('rw', db.projects, async () => {
      const now = (await db.projects.get(row.id)) as Stored | undefined
      if (!now) return
      const next: Stored = { ...now, appends: { ...now.appends } }
      const wire = { ...now._e2ee?.wire }
      for (const f of strayKeys(now)) {
        const op = opened.ops.find((o) => o.field === f)
        // Sealed and no key yet: stays as it is until the next start.
        if (op?.value === UNDECRYPTABLE) { left = true; continue }
        const id = appendId(f) as string
        if (next.appends![id] === undefined) next.appends![id] = typeof op?.value === 'string' ? op.value : ''
        const kind = opened.wire.get(f)?.kind
        if (kind) wire[f] = kind
        delete next[f]
      }
      if (Object.keys(wire).length) next._e2ee = { ...now._e2ee, wire, raw: now._e2ee?.raw ?? {} }
      await db.projects.put(next)
    })
    await foldNote('project', row.id)
  }
  if (!left) done.add(name)
}
