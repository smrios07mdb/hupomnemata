// Merges a note whose save a closing page cut off into the stored one (save-note-on-leave).
// Loaded only when there is one.
import { db, tableOf } from '../db'
import { loadRichText } from '../docfields'
import { mentionIds, sameIds } from '../editorNotes'
import { hlcSeed } from '../hlc'
import { foldNote, getDeviceId, mutate, mutationTables } from '../ops'
import type { Clock } from '../types'
import type { UnsavedNote } from './noteJournal'

interface NoteRow { notes_doc?: string; note_mentions?: string[]; _clock?: Clock }

/** When the note's text last changed, here or on another device. */
const changedAt = (row: NoteRow) => Math.max(0, ...Object.entries(row._clock ?? {})
  .filter(([field]) => field === 'notes_doc' || field === 'description' || field.startsWith('appends.')).map(([, c]) => c.ts))

export async function saveWhatIsLeft({ entity, id, doc, at }: UnsavedNote): Promise<void> {
  const rt = await loadRichText()
  await getDeviceId()
  await db.transaction('rw', mutationTables(), async () => {
    const stored = async () => (await tableOf(entity).get(id)) as NoteRow | undefined
    let row = await stored()
    // Nothing to do for a note that is gone, one this build cannot read, or a save that did finish.
    if (!row || !rt.isReadable(row.notes_doc) || !rt.adds(row.notes_doc ?? '', doc)) return
    // Stamped when it was typed, as an offline edit is, so a text another device wrote
    // later still wins when it arrives. One that is here already is folded in first.
    const late = changedAt(row) >= at
    if (late) {
      await foldNote(entity, id)
      row = (await stored()) ?? row
    } else hlcSeed(at)
    const merged = rt.mergeDocs(row.notes_doc ?? '', doc)
    const patch: Record<string, unknown> = { notes_doc: merged }
    if (entity === 'task') {
      const body = rt.decodeDoc(merged)
      const ids = body ? mentionIds(rt.toModel(rt.activeBody(body))) : []
      if (body && !sameIds(row.note_mentions, ids)) patch.note_mentions = ids
    }
    await mutate(entity, id, patch, late ? {} : { at })
  })
}
